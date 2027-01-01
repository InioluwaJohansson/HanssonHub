import express from "express";
import { createServer, request as httpRequest } from "http";
import { request as httpsRequest } from "https";
import { lookup as dnsLookup } from "dns/promises";
import { isIP } from "net";
import { Server } from "socket.io";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

interface LinkPreviewResult {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  domain: string;
  author?: string;
  type?: "x" | "youtube" | "article";
}

const LINK_PREVIEW_CACHE_MAX = 200;
const LINK_PREVIEW_TTL_OK_MS = 10 * 60 * 1000;
const LINK_PREVIEW_TTL_MISS_MS = 2 * 60 * 1000;
const LINK_PREVIEW_MAX_BYTES = 256 * 1024;
const LINK_PREVIEW_TIMEOUT_MS = 6000;
const LINK_PREVIEW_MAX_REDIRECTS = 3;

const linkPreviewCache = new Map<string, { data: LinkPreviewResult; expiresAt: number }>();

function setLinkPreviewCache(key: string, data: LinkPreviewResult, ttlMs: number) {
  if (linkPreviewCache.size >= LINK_PREVIEW_CACHE_MAX) {
    const oldestKey = linkPreviewCache.keys().next().value;
    if (oldestKey) linkPreviewCache.delete(oldestKey);
  }
  linkPreviewCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const version = isIP(ip);
  if (version === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (version === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true;
    if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) return true;
    if (ip.startsWith("ff")) return true;
    if (ip.startsWith("::ffff:")) {
      const tail = ip.slice(7);
      if (isIP(tail) === 4) {
        return isPrivateOrReservedIpv4(tail);
      }
      const hexGroups = tail.split(":");
      if (hexGroups.length === 2) {
        const hi = parseInt(hexGroups[0], 16);
        const lo = parseInt(hexGroups[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isPrivateOrReservedIpv4(v4);
        }
      }
      return true;
    }
    return false;
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!lower) return true;
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata.google.internal"
  ) {
    return true;
  }
  return false;
}

async function resolvePublicAddress(url: URL): Promise<{ address: string; family: number }> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Unsupported protocol");
  }
  if (url.username || url.password) {
    throw new Error("Credentials in URL not allowed");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new Error("Unsupported port");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedHostname(hostname)) {
    throw new Error("Host not allowed");
  }
  if (isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error("Private address not allowed");
    }
    return { address: hostname, family: isIP(hostname) };
  }
  const records = await dnsLookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error("DNS resolution failed");
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error("Resolved to private address");
    }
  }
  return { address: records[0].address, family: records[0].family };
}

function fetchSafeUrl(
  initialUrl: string,
  redirectsLeft = LINK_PREVIEW_MAX_REDIRECTS
): Promise<{ finalUrl: URL; contentType: string; body: string; statusCode: number }> {
  return (async () => {
    const parsedUrl = new URL(initialUrl);
    const resolved = await resolvePublicAddress(parsedUrl);

    return await new Promise<{ finalUrl: URL; contentType: string; body: string; statusCode: number }>(
      (resolve, reject) => {
        const requester = parsedUrl.protocol === "https:" ? httpsRequest : httpRequest;
        const req = requester(
          parsedUrl,
          {
            method: "GET",
            timeout: LINK_PREVIEW_TIMEOUT_MS,
            lookup: (_host, opts, callback) => {
              if (opts && opts.all) {
                callback(null, [{ address: resolved.address, family: resolved.family }] as any);
              } else {
                callback(null, resolved.address, resolved.family);
              }
            },
            headers: {
              "User-Agent": "Mozilla/5.0 (compatible; LinkPreviewBot/1.0)",
              Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.1",
              "Accept-Language": "en-US,en;q=0.9",
            },
          },
          (upstreamRes) => {
            const statusCode = upstreamRes.statusCode || 0;
            const location = upstreamRes.headers.location;
            if (statusCode >= 300 && statusCode < 400 && location) {
              upstreamRes.resume();
              if (redirectsLeft <= 0) {
                return reject(new Error("Too many redirects"));
              }
              try {
                const nextUrl = new URL(location, parsedUrl).toString();
                return fetchSafeUrl(nextUrl, redirectsLeft - 1).then(resolve, reject);
              } catch (err) {
                return reject(err);
              }
            }

            const contentType = String(upstreamRes.headers["content-type"] || "").toLowerCase();
            if (
              !contentType.includes("text/html") &&
              !contentType.includes("application/xhtml+xml") &&
              !contentType.includes("application/json")
            ) {
              upstreamRes.resume();
              return resolve({ finalUrl: parsedUrl, contentType, body: "", statusCode });
            }

            const chunks: Buffer[] = [];
            let totalBytes = 0;
            let settled = false;

            const finish = () => {
              if (settled) return;
              settled = true;
              resolve({
                finalUrl: parsedUrl,
                contentType,
                body: Buffer.concat(chunks).toString("utf8"),
                statusCode,
              });
            };

            upstreamRes.on("data", (chunk: Buffer | string) => {
              if (settled) return;
              const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              const remaining = LINK_PREVIEW_MAX_BYTES - totalBytes;
              if (remaining <= 0) {
                upstreamRes.destroy();
                finish();
                return;
              }
              chunks.push(buf.length > remaining ? buf.subarray(0, remaining) : buf);
              totalBytes += Math.min(buf.length, remaining);
              if (totalBytes >= LINK_PREVIEW_MAX_BYTES) {
                upstreamRes.destroy();
                finish();
              }
            });

            upstreamRes.on("end", finish);
            upstreamRes.on("error", (err) => {
              if (settled) return;
              settled = true;
              reject(err);
            });
          }
        );

        req.on("timeout", () => {
          req.destroy(new Error("Link preview request timed out"));
        });
        req.on("error", reject);
        req.end();
      }
    );
  })();
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function cleanPlainText(input: string, maxLen: number): string {
  const decoded = decodeHtmlEntities(
    input
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/p>/gi, " ")
      .replace(/<[^>]*>/g, "")
  );
  const normalized = decoded.replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  return normalized.length > maxLen ? `${normalized.slice(0, maxLen - 1).trim()}…` : normalized;
}

function extractMetaContent(html: string, keys: string[]): string {
  const metaTagRegex = /<meta\b[^>]*>/gi;
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  const lowerKeys = new Set(keys.map((k) => k.toLowerCase()));
  let match: RegExpExecArray | null;

  while ((match = metaTagRegex.exec(html)) !== null) {
    const tag = match[0];
    let keyName = "";
    let contentVal = "";
    attrRegex.lastIndex = 0;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRegex.exec(tag)) !== null) {
      const attrName = (attrMatch[1] || "").toLowerCase();
      const attrVal = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
      if (attrName === "property" || attrName === "name") {
        keyName = attrVal.trim().toLowerCase();
      } else if (attrName === "content") {
        contentVal = attrVal;
      }
    }
    if (keyName && lowerKeys.has(keyName) && contentVal.trim()) {
      return contentVal.trim();
    }
  }
  return "";
}

function sanitizeImageUrl(rawImage: string, baseUrl: URL): string | undefined {
  if (!rawImage) return undefined;
  try {
    const decoded = decodeHtmlEntities(rawImage.trim());
    const resolved = new URL(decoded, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return undefined;
    if (resolved.username || resolved.password) return undefined;
    const hostname = resolved.hostname.replace(/^\[|\]$/g, "");
    if (isBlockedHostname(hostname)) return undefined;
    if (isIP(hostname) && isPrivateOrReservedIp(hostname)) return undefined;
    return resolved.toString();
  } catch {
    return undefined;
  }
}

function getCleanDomain(url: URL): string {
  return url.hostname.replace(/^www\./i, "").toLowerCase();
}

function extractYouTubeId(url: URL): string | null {
  const host = getCleanDomain(url);
  if (host === "youtu.be") {
    const id = url.pathname.replace(/^\/+/, "").split("/")[0];
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "m.youtube.com") {
    const v = url.searchParams.get("v");
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})/);
    return match ? match[1] : null;
  }
  return null;
}

const getDirname = () => {
  try {
    if (typeof __dirname !== "undefined") return __dirname;
    if (typeof import.meta !== "undefined" && import.meta.url) {
      return path.dirname(fileURLToPath(import.meta.url));
    }
  } catch {
    // Fallback to process.cwd()
  }
  return process.cwd();
};
const currentDir = getDirname();

async function startServer() {
  const app = express();
  app.disable("x-powered-by");

  // Security headers compatible with iframe preview hosting
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (req.path.startsWith("/api/")) {
      res.setHeader("X-Frame-Options", "DENY");
    }
    next();
  });

  app.use(express.json({ limit: "50mb" }));
  
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });

  const PORT = Number(process.env.PORT) || 3000;

  // In-memory chat history
  const messages: any[] = [
    {
      id: "1",
      userId: "system",
      userName: "Home Security",
      text: "Welcome to the home chat! This is a secure space for your family.",
      timestamp: new Date().toISOString(),
      type: "text"
    }
  ];

  io.on("connection", (socket) => {
    console.log("A user connected:", socket.id);

    // Send history
    socket.emit("chat:history", messages);

    socket.on("chat:message", (msg) => {
      const newMessage = {
        ...msg,
        timestamp: msg.timestamp || new Date().toISOString()
      };
      messages.push(newMessage);
      io.emit("chat:message", newMessage);
    });

    socket.on("disconnect", () => {
      console.log("User disconnected:", socket.id);
    });
  });

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/link-preview", async (req, res) => {
    const rawUrl = req.query.url;
    if (typeof rawUrl !== "string" || !rawUrl.trim() || rawUrl.length > 2048) {
      return res.status(400).json({ error: "Invalid URL" });
    }

    let parsedInput: URL;
    try {
      parsedInput = new URL(rawUrl.trim());
      if (parsedInput.protocol !== "http:" && parsedInput.protocol !== "https:") {
        return res.status(400).json({ error: "Unsupported URL scheme" });
      }
      if (parsedInput.username || parsedInput.password) {
        return res.status(400).json({ error: "Invalid URL" });
      }
      if (isBlockedHostname(parsedInput.hostname)) {
        return res.status(400).json({ error: "Host not allowed" });
      }
    } catch {
      return res.status(400).json({ error: "Invalid URL" });
    }

    const cacheKey = parsedInput.toString();
    const cached = linkPreviewCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json(cached.data);
    }

    const domain = getCleanDomain(parsedInput);
    const fallback: LinkPreviewResult = {
      url: cacheKey,
      domain,
      siteName: domain,
      type: domain === "x.com" || domain === "twitter.com" ? "x" : "article",
    };

    try {
      // Special safe handling for X/Twitter status links via official oEmbed endpoint
      if (domain === "x.com" || domain === "twitter.com") {
        const statusMatch = parsedInput.pathname.match(
          /^\/(?:[A-Za-z0-9_]+\/status|i\/web\/status)\/(\d+)/
        );
        if (statusMatch) {
          const statusId = statusMatch[1];
          const oembedUrl = `https://publish.twitter.com/oembed?omit_script=true&url=${encodeURIComponent(
            `https://x.com/i/status/${statusId}`
          )}`;
          const oembedRes = await fetchSafeUrl(oembedUrl);
          if (oembedRes.statusCode >= 200 && oembedRes.statusCode < 300 && oembedRes.body) {
            const json = JSON.parse(oembedRes.body);
            const author = typeof json.author_name === "string" ? cleanPlainText(json.author_name, 80) : "";
            const htmlSnippet = typeof json.html === "string" ? json.html : "";
            const pMatch = htmlSnippet.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
            const description = pMatch ? cleanPlainText(pMatch[1], 280) : "";
            const preview: LinkPreviewResult = {
              url: cacheKey,
              domain: "x.com",
              siteName: "X (formerly Twitter)",
              title: author ? `Post by ${author}` : "X Post",
              author: author || undefined,
              description: description || undefined,
              type: "x",
            };
            setLinkPreviewCache(cacheKey, preview, LINK_PREVIEW_TTL_OK_MS);
            return res.json(preview);
          }
        }
      }

      // Special safe handling for YouTube video links via official oEmbed endpoint
      const youtubeId = extractYouTubeId(parsedInput);
      if (youtubeId) {
        const ytOembedUrl = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
          `https://www.youtube.com/watch?v=${youtubeId}`
        )}`;
        try {
          const ytRes = await fetchSafeUrl(ytOembedUrl);
          if (ytRes.statusCode >= 200 && ytRes.statusCode < 300 && ytRes.body) {
            const json = JSON.parse(ytRes.body);
            const preview: LinkPreviewResult = {
              url: cacheKey,
              domain: "youtube.com",
              siteName: "YouTube",
              title: typeof json.title === "string" ? cleanPlainText(json.title, 160) : "YouTube Video",
              description: typeof json.author_name === "string" ? cleanPlainText(json.author_name, 100) : undefined,
              image:
                sanitizeImageUrl(
                  typeof json.thumbnail_url === "string"
                    ? json.thumbnail_url
                    : `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`,
                  parsedInput
                ),
              type: "youtube",
            };
            setLinkPreviewCache(cacheKey, preview, LINK_PREVIEW_TTL_OK_MS);
            return res.json(preview);
          }
        } catch {
          // Fall back to standard OG metadata fetch below
        }
      }

      const fetched = await fetchSafeUrl(cacheKey);
      if (!fetched.body || fetched.statusCode < 200 || fetched.statusCode >= 400) {
        setLinkPreviewCache(cacheKey, fallback, LINK_PREVIEW_TTL_MISS_MS);
        return res.json(fallback);
      }

      const headEnd = fetched.body.toLowerCase().indexOf("</head>");
      const metaScope = headEnd !== -1 ? fetched.body.slice(0, headEnd + 7) : fetched.body;

      const ogTitle = extractMetaContent(metaScope, ["og:title", "twitter:title"]);
      const titleTagMatch = metaScope.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const rawTitle = ogTitle || (titleTagMatch ? titleTagMatch[1] : "");
      const title = cleanPlainText(rawTitle, 160);

      const rawDesc = extractMetaContent(metaScope, [
        "og:description",
        "twitter:description",
        "description",
      ]);
      const description = cleanPlainText(rawDesc, 260);

      const rawSiteName = extractMetaContent(metaScope, ["og:site_name"]);
      const siteName = cleanPlainText(rawSiteName, 80) || getCleanDomain(fetched.finalUrl);

      const rawImage = extractMetaContent(metaScope, [
        "og:image:secure_url",
        "og:image",
        "twitter:image:src",
        "twitter:image",
      ]);
      const image = sanitizeImageUrl(rawImage, fetched.finalUrl);

      const preview: LinkPreviewResult = {
        url: cacheKey,
        domain: getCleanDomain(fetched.finalUrl),
        siteName,
        title: title || undefined,
        description: description || undefined,
        image,
        type: youtubeId ? "youtube" : domain === "x.com" || domain === "twitter.com" ? "x" : "article",
      };

      const hasRichMeta = Boolean(preview.title || preview.description || preview.image);
      setLinkPreviewCache(
        cacheKey,
        preview,
        hasRichMeta ? LINK_PREVIEW_TTL_OK_MS : LINK_PREVIEW_TTL_MISS_MS
      );
      return res.json(preview);
    } catch {
      setLinkPreviewCache(cacheKey, fallback, LINK_PREVIEW_TTL_MISS_MS);
      return res.json(fallback);
    }
  });

  app.post("/api/assistant/ask", async (req, res) => {
    try {
      const { question, context } = req.body || {};
      if (!question || typeof question !== "string" || !question.trim()) {
        return res.json({ answer: "I didn't hear a question. How can I help you?" });
      }

      if (process.env.GEMINI_API_KEY) {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const systemPrompt = "You are Friday, a smart, helpful, friendly female AI smart home and personal assistant. Answer the user's question clearly, politely, and concisely (in 1 to 3 short sentences suitable for text-to-speech voice output). Do NOT use markdown, bullet points, asterisks, or complex symbols.";
        const fullPrompt = context ? `${systemPrompt}\nContext: ${context}\n\nUser Question: ${question}` : `${systemPrompt}\n\nUser Question: ${question}`;

        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: fullPrompt,
        });

        const answer = response.text?.trim()?.replace(/[*#_~`]/g, '');
        if (answer) {
          return res.json({ answer });
        }
      }

      // Smart fallback responses when Gemini key is not set
      const qLower = question.toLowerCase();
      if (qLower.includes("time") || qLower.includes("clock")) {
        const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        return res.json({ answer: `The current time is ${timeStr}.` });
      }
      if (qLower.includes("date") || qLower.includes("day is it") || qLower.includes("today")) {
        const dateStr = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
        return res.json({ answer: `Today is ${dateStr}.` });
      }
      if (qLower.includes("who are you") || qLower.includes("your name")) {
        return res.json({ answer: "I am Friday, your personal AI assistant." });
      }
      if (qLower.includes("how are you")) {
        return res.json({ answer: "I'm doing wonderfully, thank you! How can I help you today?" });
      }

      return res.json({ answer: `I heard you ask: "${question}". I'm here to assist with all your smart home devices, calls, messages, and questions.` });
    } catch (error) {
      console.error("Assistant ask endpoint error:", error);
      return res.json({ answer: "I am here to help you. What would you like to know?" });
    }
  });

  app.post("/api/transcribe", async (req, res) => {
    try {
      const { audioUrl } = req.body || {};

      if (process.env.GEMINI_API_KEY && audioUrl && typeof audioUrl === "string") {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        let base64Data = "";
        let mimeType = "audio/webm";

        if (audioUrl.startsWith("data:")) {
          const parts = audioUrl.split(",");
          const mimeMatch = parts[0].match(/:(.*?);/);
          if (mimeMatch && mimeMatch[1]) mimeType = mimeMatch[1];
          base64Data = parts[1] || "";
        } else {
          const targetUrl = audioUrl.startsWith("http://") || audioUrl.startsWith("https://") 
            ? audioUrl 
            : `http://127.0.0.1:3000${audioUrl.startsWith('/') ? '' : '/'}${audioUrl}`;
          const audioRes = await fetch(targetUrl);
          if (audioRes.ok) {
            const arrayBuffer = await audioRes.arrayBuffer();
            base64Data = Buffer.from(arrayBuffer).toString("base64");
            const contentType = audioRes.headers.get("content-type");
            if (contentType) mimeType = contentType;
          }
        }

        if (base64Data) {
          const cleanMimeType = mimeType.split(";")[0].trim() || "audio/webm";
          const response = await ai.models.generateContent({
            model: "gemini-3.6-flash",
            contents: [
              {
                role: "user",
                parts: [
                  {
                    inlineData: {
                      mimeType: cleanMimeType,
                      data: base64Data
                    }
                  },
                  {
                    text: "Please transcribe this spoken voice message accurately word-for-word. Provide ONLY the transcribed text without extra formatting, quotes, commentary, or preamble. If there are no clear spoken words or you are unable to transcribe it, respond with: Unable to transcribe message"
                  }
                ]
              }
            ]
          });

          let transcribedText = response.text?.trim();
          if (transcribedText) {
            if ((transcribedText.startsWith('"') && transcribedText.endsWith('"')) ||
                (transcribedText.startsWith("'") && transcribedText.endsWith("'"))) {
              transcribedText = transcribedText.slice(1, -1).trim();
            }
            if (transcribedText) {
              return res.json({ text: transcribedText });
            }
          }
        }
      }

      return res.json({ text: "Unable to transcribe message" });
    } catch (error) {
      console.error("Transcription endpoint error:", error);
      return res.json({ text: "Unable to transcribe message" });
    }
  });

  // PWA Service Worker and Manifest routes with proper headers
  app.get("/sw.js", (req, res) => {
    const swPath = path.join(process.cwd(), process.env.NODE_ENV === "production" ? "dist" : "public", "sw.js");
    res.setHeader("Content-Type", "application/javascript");
    res.setHeader("Service-Worker-Allowed", "/");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.sendFile(swPath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).end();
      }
    });
  });

  app.get(["/manifest.json", "/manifest.webmanifest"], (req, res) => {
    const manifestPath = path.join(process.cwd(), process.env.NODE_ENV === "production" ? "dist" : "public", "manifest.json");
    res.setHeader("Content-Type", "application/manifest+json");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(manifestPath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).end();
      }
    });
  });


  // Vite middleware (loaded after port 3000 binds so startup health checks succeed immediately)
  let initVite: (() => Promise<any>) | null = null;
  if (process.env.NODE_ENV !== "production") {
    let viteServerPromise: Promise<any> | null = null;
    initVite = () => {
      if (!viteServerPromise) {
        viteServerPromise = import("vite")
          .then(({ createServer: createViteServer }) =>
            createViteServer({
              server: {
                middlewareMode: true,
                hmr: false,
                ws: false,
              },
              appType: "spa",
            })
          )
          .catch((err) => {
            viteServerPromise = null;
            console.error("Failed to initialize Vite middleware:", err);
            throw err;
          });
      }
      return viteServerPromise;
    };

    app.use(async (req, res, next) => {
      try {
        const vite = await initVite!();
        return vite.middlewares(req, res, next);
      } catch (err) {
        return next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
    if (initVite) {
      initVite().catch(() => {});
    }
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
