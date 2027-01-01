import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Globe, Play } from 'lucide-react';
import { cn } from '../lib/utils';

interface LinkPreviewData {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  domain: string;
  author?: string;
  type?: 'x' | 'youtube' | 'article';
}

const previewMemoryCache = new Map<string, LinkPreviewData>();
const previewInFlight = new Map<string, Promise<LinkPreviewData | null>>();

const URL_REGEX = /(https?:\/\/[^\s<>"{}|\\^`[\]]+)/gi;
const TRAILING_PUNCT_REGEX = /[.,;:!?'")\]}]+$/;

function sanitizeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function getSafeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return url;
  }
}

function splitTextAndUrls(text: string): Array<{ kind: 'text' | 'url'; value: string; href?: string }> {
  const segments: Array<{ kind: 'text' | 'url'; value: string; href?: string }> = [];
  let lastIndex = 0;
  URL_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = URL_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', value: text.slice(lastIndex, match.index) });
    }

    let rawUrl = match[0];
    let trailing = '';
    const punctMatch = rawUrl.match(TRAILING_PUNCT_REGEX);
    if (punctMatch) {
      trailing = punctMatch[0];
      rawUrl = rawUrl.slice(0, -trailing.length);
    }

    const safeHref = sanitizeHttpUrl(rawUrl);
    if (safeHref) {
      segments.push({ kind: 'url', value: rawUrl, href: safeHref });
      if (trailing) {
        segments.push({ kind: 'text', value: trailing });
      }
    } else {
      segments.push({ kind: 'text', value: match[0] });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: 'text', value: text.slice(lastIndex) });
  }

  return segments;
}

async function fetchLinkPreview(url: string): Promise<LinkPreviewData | null> {
  const cached = previewMemoryCache.get(url);
  if (cached) return cached;

  const existing = previewInFlight.get(url);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const response = await fetch(`/api/link-preview?url=${encodeURIComponent(url)}`);
      if (!response.ok) return null;
      const data = (await response.json()) as LinkPreviewData;
      if (!data || typeof data.domain !== 'string') return null;

      const safePreview: LinkPreviewData = {
        url: sanitizeHttpUrl(data.url) || url,
        domain: data.domain,
        siteName: typeof data.siteName === 'string' ? data.siteName : data.domain,
        title: typeof data.title === 'string' ? data.title : undefined,
        description: typeof data.description === 'string' ? data.description : undefined,
        image: typeof data.image === 'string' ? sanitizeHttpUrl(data.image) || undefined : undefined,
        author: typeof data.author === 'string' ? data.author : undefined,
        type: data.type,
      };
      previewMemoryCache.set(url, safePreview);
      return safePreview;
    } catch {
      return null;
    } finally {
      previewInFlight.delete(url);
    }
  })();

  previewInFlight.set(url, promise);
  return promise;
}

function stopBubbleGesture(e: React.SyntheticEvent) {
  e.stopPropagation();
}

export function ChatMessageContent({
  content,
  isMe,
  hasAttachments,
}: {
  content: string;
  isMe: boolean;
  hasAttachments?: boolean;
}) {
  const segments = useMemo(() => splitTextAndUrls(content), [content]);
  const primaryUrl = useMemo(() => segments.find((s) => s.kind === 'url')?.href || null, [segments]);

  const [preview, setPreview] = useState<LinkPreviewData | null>(() =>
    primaryUrl ? previewMemoryCache.get(primaryUrl) || null : null
  );
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
    if (!primaryUrl) {
      setPreview(null);
      return;
    }

    const cached = previewMemoryCache.get(primaryUrl);
    if (cached) {
      setPreview(cached);
      return;
    }

    let cancelled = false;
    setPreview({
      url: primaryUrl,
      domain: getSafeDomain(primaryUrl),
      siteName: getSafeDomain(primaryUrl),
    });

    fetchLinkPreview(primaryUrl).then((result) => {
      if (!cancelled && result) {
        setPreview(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [primaryUrl]);

  const previewHref = preview?.url ? sanitizeHttpUrl(preview.url) : primaryUrl;
  const showPreviewImage = Boolean(preview?.image && !imageError);

  return (
    <div className={cn('min-w-0 max-w-full', hasAttachments ? 'mt-2' : 'mt-0')}>
      <p className="text-[14.5px] leading-[1.4] text-[#111b21] dark:text-zinc-100 whitespace-pre-wrap break-words [overflow-wrap:anywhere] min-w-0 max-w-full">
        {segments.map((seg, i) =>
          seg.kind === 'url' && seg.href ? (
            <a
              key={`${i}-${seg.href}`}
              href={seg.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={stopBubbleGesture}
              onMouseDown={stopBubbleGesture}
              onTouchStart={stopBubbleGesture}
              className={cn(
                'underline decoration-current/60 underline-offset-2 hover:decoration-current break-all transition-colors',
                isMe
                  ? 'text-[#027eb5] dark:text-[#7dd3fc]'
                  : 'text-[#027eb5] dark:text-[#53bdeb]'
              )}
            >
              {seg.value}
            </a>
          ) : (
            <React.Fragment key={i}>{seg.value}</React.Fragment>
          )
        )}
      </p>

      {primaryUrl && preview && previewHref && (
        <a
          href={previewHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={stopBubbleGesture}
          onMouseDown={stopBubbleGesture}
          onTouchStart={stopBubbleGesture}
          className={cn(
            'mt-2 block w-full min-w-0 max-w-full rounded-lg overflow-hidden border transition-colors no-underline group/preview',
            isMe
              ? 'bg-black/[0.06] dark:bg-black/25 border-black/10 dark:border-white/10 hover:bg-black/[0.09] dark:hover:bg-black/35'
              : 'bg-black/[0.04] dark:bg-black/25 border-black/10 dark:border-white/10 hover:bg-black/[0.07] dark:hover:bg-black/35'
          )}
        >
          {showPreviewImage && (
            <div className="relative w-full max-h-48 overflow-hidden bg-black/10 dark:bg-zinc-900">
              <img
                src={preview.image}
                alt={preview.title || preview.domain}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setImageError(true)}
                className="w-full max-h-48 object-cover block"
              />
              {preview.type === 'youtube' && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                  <div className="h-10 w-10 rounded-full bg-black/65 text-white flex items-center justify-center">
                    <Play className="h-5 w-5 fill-white ml-0.5" />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="px-2.5 py-2 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#54656f] dark:text-zinc-400 min-w-0">
              <Globe className="h-3 w-3 shrink-0 opacity-75" />
              <span className="truncate">{preview.siteName || preview.domain}</span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0 ml-auto opacity-60 group-hover/preview:opacity-100 transition-opacity" />
            </div>

            {preview.title && (
              <p className="mt-0.5 text-[12.5px] font-semibold leading-snug text-[#111b21] dark:text-zinc-100 line-clamp-2 break-words [overflow-wrap:anywhere]">
                {preview.title}
              </p>
            )}

            {preview.description && (
              <p className="mt-0.5 text-[11.5px] leading-snug text-[#54656f] dark:text-zinc-300/85 line-clamp-3 break-words [overflow-wrap:anywhere]">
                {preview.description}
              </p>
            )}

            {!preview.title && !preview.description && (
              <p className="mt-0.5 text-[11.5px] leading-snug text-[#54656f] dark:text-zinc-300/85 truncate">
                {previewHref}
              </p>
            )}
          </div>
        </a>
      )}
    </div>
  );
}
