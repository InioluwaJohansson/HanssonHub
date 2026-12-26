import { API_BASE_URL } from '../config';
import { getDeviceSessionHeaders } from './deviceInfo';

export enum FilePriority {
  LOW = 0,
  NORMAL = 1,
  CHAT_IMAGE = 2,
  CHAT_MEDIA = 3,
  CRITICAL = 4,
}

export interface ResolveFileOptions {
  priority?: FilePriority;
  mimeTypeHint?: string;
  scopeKey?: string;
  forceRetry?: boolean;
}

interface QueuedFetchTask {
  key: string;
  resolvedUrl: string;
  priority: FilePriority;
  mimeTypeHint?: string;
  scopeKey?: string;
  seq: number;
  resolve: (value: string | undefined) => void;
}

const objectUrlCache = new Map<string, string>();
const inFlightPromises = new Map<string, Promise<string | undefined>>();
const pendingTasksMap = new Map<string, QueuedFetchTask>();
const pendingQueue: QueuedFetchTask[] = [];
type AuthenticatedFileCacheListener = (resolvedUrl: string, objectUrl: string) => void;
const cacheListeners = new Set<AuthenticatedFileCacheListener>();

export const subscribeAuthenticatedFileCache = (
  listener: AuthenticatedFileCacheListener
): (() => void) => {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
};

const notifyCacheListeners = (resolvedUrl: string, objectUrl: string): void => {
  cacheListeners.forEach((listener) => {
    try {
      listener(resolvedUrl, objectUrl);
    } catch {
      // Ignore listener errors so cache notifications continue
    }
  });
};

let activeBackgroundFetches = 0;
let activePriorityFetches = 0;
let sequenceCounter = 0;
let activeChatScopeKey: string | null = null;

const MAX_BACKGROUND_CONCURRENT = 3;
const MAX_PRIORITY_CONCURRENT = 5;
const MAX_TOTAL_CONCURRENT = 6;

const getApiBase = (): string => API_BASE_URL.replace(/\/$/, '');

const getBaseDomain = (): string =>
  getApiBase().replace(/\/Home_Security$/i, '').replace(/\/$/, '');

/**
 * Constructs the live HLS stream URL for a camera using API_BASE_URL:
 * `{API_BASE_URL}/Camera/{cameraId}/hls/live.m3u8`
 */
export const buildCameraLiveHlsUrl = (cameraId: string | number): string => {
  const rawId = String(cameraId ?? '').trim().replace(/^camera-/i, '');
  if (!rawId) return '';
  return `${getApiBase()}/Camera/${encodeURIComponent(rawId)}/hls/live.m3u8`;
};

/**
 * Returns true if the URL points to an authenticated backend HLS endpoint/resource
 * (`.m3u8`, `.ts`, `.m4s`, `.key`, or `/Camera/{id}/hls/...` on the configured backend origin).
 */
export const isAuthenticatedHlsUrl = (url?: string | null): boolean => {
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('data:')) return false;

  const trimmed = url.trim();
  if (!trimmed) return false;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const apiOrigin = new URL(getBaseDomain()).origin;
      if (parsed.origin !== apiOrigin) return false;
      const pathLower = parsed.pathname.toLowerCase();
      return (
        pathLower.includes('/hls/') ||
        pathLower.endsWith('.m3u8') ||
        pathLower.endsWith('.m3u') ||
        pathLower.endsWith('.ts') ||
        pathLower.endsWith('.m4s') ||
        pathLower.endsWith('.key')
      );
    } catch {
      return false;
    }
  }

  return /\/hls\//i.test(trimmed) || /\.(m3u8|m3u|ts|m4s|key)(\?|$)/i.test(trimmed);
};

/**
 * Resolves a camera live stream URL using API_BASE_URL and camera ID.
 * Moves away from legacy `/storage/` paths to `{API_BASE_URL}/Camera/{cameraId}/hls/live.m3u8`.
 */
export const resolveCameraUrl = (
  url?: string | null,
  cameraId?: string | number | null
): string => {
  const rawCamId =
    cameraId !== undefined && cameraId !== null
      ? String(cameraId).trim().replace(/^camera-/i, '')
      : '';
  const hasValidCamId = Boolean(rawCamId && rawCamId !== 'undefined' && rawCamId !== 'null');
  const trimmed = (url || '').trim().replace(/\\/g, '/');

  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }

  const apiBase = getApiBase();
  const baseDomain = getBaseDomain();

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const hlsMatch = parsed.pathname.match(/(\/Home_Security)?(\/Camera\/[^/]+\/hls\/.+)$/i);
      if (hlsMatch?.[2]) {
        return `${apiBase}${hlsMatch[2]}${parsed.search}`;
      }

      if (parsed.pathname.toLowerCase().includes('/storage/')) {
        return hasValidCamId ? buildCameraLiveHlsUrl(rawCamId) : '';
      }

      const apiOrigin = new URL(baseDomain).origin;
      if (parsed.origin === apiOrigin && hasValidCamId) {
        return buildCameraLiveHlsUrl(rawCamId);
      }

      return trimmed;
    } catch {
      if (hasValidCamId) return buildCameraLiveHlsUrl(rawCamId);
      return trimmed;
    }
  }

  if (trimmed) {
    const clean = trimmed.replace(/^\/+/, '');
    const relHlsMatch = clean.match(/^(?:Home_Security\/)?(Camera\/[^/]+\/hls\/.+)$/i);
    if (relHlsMatch?.[1]) {
      return `${apiBase}/${relHlsMatch[1]}`;
    }

    if (hasValidCamId) {
      if (/\.(m3u8|m3u)(\?|$)/i.test(clean) && !clean.includes('/') && !clean.startsWith('storage/')) {
        return `${apiBase}/Camera/${encodeURIComponent(rawCamId)}/hls/${clean}`;
      }
      return buildCameraLiveHlsUrl(rawCamId);
    }

    return '';
  }

  return hasValidCamId ? buildCameraLiveHlsUrl(rawCamId) : '';
};

/**
 * Resolves any fileId, storage path, relative path, or backend file pointer
 * to the authenticated `/Files/GetFileData?fileId=...` endpoint.
 * Leaves `data:`, `blob:`, and external public HTTP/HTTPS URLs untouched.
 * Note: Live stream URLs must NOT be passed here (use `resolveCameraUrl` for live streams).
 */
export const getFullImageUrl = (url: string | null | undefined): string | undefined => {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  const normalized = trimmed.replace(/\\/g, '/');
  if (normalized.startsWith('data:') || normalized.startsWith('blob:')) {
    return normalized;
  }

  const apiBase = getApiBase();
  const baseDomain = getBaseDomain();

  if (/^https?:\/\//i.test(normalized)) {
    try {
      const parsed = new URL(normalized);
      const pathLower = parsed.pathname.toLowerCase();

      if (pathLower.includes('/files/getfiledata')) {
        const fileId =
          parsed.searchParams.get('fileId') ??
          parsed.searchParams.get('fileid') ??
          parsed.searchParams.get('FileId');
        if (fileId) {
          return `${apiBase}/Files/GetFileData?fileId=${encodeURIComponent(fileId)}`;
        }
        return `${apiBase}/Files/GetFileData${parsed.search}`;
      }

      const apiOrigin = new URL(baseDomain).origin;
      if (parsed.origin === apiOrigin) {
        const remainder = parsed.pathname
          .replace(/^\/Home_Security\//i, '/')
          .replace(/^\/storage\//i, '')
          .replace(/^\/+/, '');
        if (remainder) {
          return `${apiBase}/Files/GetFileData?fileId=${encodeURIComponent(remainder)}`;
        }
      }

      return normalized;
    } catch {
      return normalized;
    }
  }

  const clean = normalized.replace(/^\/+/, '');
  if (!clean) return undefined;

  if (/^(Home_Security\/)?Files\/GetFileData/i.test(clean)) {
    const queryIdx = clean.indexOf('?');
    if (queryIdx !== -1) {
      const params = new URLSearchParams(clean.slice(queryIdx + 1));
      const fileId =
        params.get('fileId') ??
        params.get('fileid') ??
        params.get('FileId');
      if (fileId) {
        return `${apiBase}/Files/GetFileData?fileId=${encodeURIComponent(fileId)}`;
      }
      return `${apiBase}/Files/GetFileData${clean.slice(queryIdx)}`;
    }
    return `${apiBase}/Files/GetFileData`;
  }

  const filePointer = clean
    .replace(/^Home_Security\//i, '')
    .replace(/^storage\//i, '')
    .replace(/^\/+/, '');

  if (!filePointer) return undefined;
  return `${apiBase}/Files/GetFileData?fileId=${encodeURIComponent(filePointer)}`;
};

export const isProtectedFileUrl = (url?: string | null): boolean => {
  if (!url) return false;
  if (url.startsWith('data:') || url.startsWith('blob:')) return false;
  return /\/Files\/GetFileData/i.test(url);
};

export const inferMimeTypeFromAttachment = (
  fileName?: string | null,
  rawContentType?: string | null,
  category?: 'audio' | 'video' | 'image'
): string | undefined => {
  const ct = rawContentType?.trim().toLowerCase();
  if (ct && ct !== 'application/octet-stream' && ct !== 'binary/octet-stream') {
    if (category && !ct.includes('/') ) {
      return `${category}/${ct}`;
    }
    return ct;
  }

  const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'ogg') return category === 'video' ? 'video/ogg' : 'audio/ogg';
  if (ext === 'm4a' || ext === 'aac') return 'audio/mp4';
  if (ext === 'webm') return category === 'audio' ? 'audio/webm' : 'video/webm';
  if (ext === 'mp4') return category === 'audio' ? 'audio/mp4' : 'video/mp4';
  if (ext === 'mov') return 'video/quicktime';
  if (ext === 'mkv') return 'video/x-matroska';
  if (ext === 'avi') return 'video/x-msvideo';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'bmp') return 'image/bmp';

  if (category === 'audio') return 'audio/webm';
  if (category === 'video') return 'video/mp4';
  if (category === 'image') return 'image/jpeg';
  return undefined;
};

const ensurePlayableBlob = (blob: Blob, mimeTypeHint?: string): Blob => {
  const currentType = (blob.type || '').trim().toLowerCase();
  const isGeneric = !currentType || currentType === 'application/octet-stream' || currentType === 'binary/octet-stream';
  if (isGeneric && mimeTypeHint) {
    return new Blob([blob], { type: mimeTypeHint });
  }
  return blob;
};

export const getAuthCredentials = (): { token: string } => {
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') || '' : '';
  return { token };
};

export const getAuthenticatedRequestHeaders = (): Record<string, string> => {
  const { token } = getAuthCredentials();
  const headers: Record<string, string> = {
    ...getDeviceSessionHeaders(),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
};

const getCacheKey = (resolvedUrl: string, token: string): string =>
  `${resolvedUrl}::${token}`;

export const getCachedAuthenticatedFileUrl = (url?: string | null): string | undefined => {
  if (!url) return undefined;
  const resolved = getFullImageUrl(url) || url;
  if (!isProtectedFileUrl(resolved)) return resolved;
  const { token } = getAuthCredentials();
  if (!token) return undefined;
  return objectUrlCache.get(getCacheKey(resolved, token));
};

const MIME_EXTENSION_MAP: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi',
  'video/ogg': 'ogv',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'application/pdf': 'pdf',
};

const extractFileNameFromDisposition = (disposition?: string | null): string | undefined => {
  if (!disposition) return undefined;
  const utfMatch = disposition.match(/filename\*=UTF-8''([^;\n]+)/i);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      return utfMatch[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  const basicMatch = disposition.match(/filename=([^;\n]+)/i);
  if (basicMatch?.[1]) {
    return basicMatch[1].trim().replace(/^["']|["']$/g, '');
  }
  return undefined;
};

const ensureFileExtension = (fileName: string, mimeType?: string): string => {
  const cleanName = (fileName || 'download').trim() || 'download';
  const hasExt = /\.[a-zA-Z0-9]{1,8}$/.test(cleanName);
  if (hasExt) return cleanName;
  const baseMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  const ext = MIME_EXTENSION_MAP[baseMime];
  return ext ? `${cleanName}.${ext}` : cleanName;
};

export async function fetchAuthenticatedFileBlob(url: string, mimeTypeHint?: string): Promise<Blob> {
  const { blob } = await fetchAuthenticatedFileWithMeta(url, mimeTypeHint);
  return blob;
}

async function fetchAuthenticatedFileWithMeta(
  url: string,
  mimeTypeHint?: string
): Promise<{ blob: Blob; dispositionFileName?: string }> {
  const resolved = getFullImageUrl(url) || url;

  if (!isProtectedFileUrl(resolved)) {
    const res = await fetch(resolved, {
      referrerPolicy: 'strict-origin-when-cross-origin',
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch file (${res.status})`);
    }
    const dispositionFileName = extractFileNameFromDisposition(res.headers.get('content-disposition'));
    return {
      blob: ensurePlayableBlob(await res.blob(), mimeTypeHint),
      dispositionFileName,
    };
  }

  const { token } = getAuthCredentials();
  if (!token) {
    throw new Error('Authentication credentials are missing.');
  }

  const res = await fetch(resolved, {
    method: 'GET',
    headers: {
      accept: '*/*',
      Authorization: `Bearer ${token}`,
      ...getDeviceSessionHeaders(),
    },
    referrerPolicy: 'strict-origin-when-cross-origin',
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch file (${res.status})`);
  }

  const dispositionFileName = extractFileNameFromDisposition(res.headers.get('content-disposition'));
  return {
    blob: ensurePlayableBlob(await res.blob(), mimeTypeHint),
    dispositionFileName,
  };
}

export async function fetchAuthenticatedFileForDownload(
  url: string,
  fallbackFileName: string = 'download',
  mimeTypeHint?: string
): Promise<{ objectUrl: string; fileName: string; shouldRevoke: boolean }> {
  const resolved = getFullImageUrl(url) || url;

  const cachedObjectUrl = getCachedAuthenticatedFileUrl(resolved);
  if (cachedObjectUrl && cachedObjectUrl !== resolved) {
    try {
      const cachedRes = await fetch(cachedObjectUrl);
      const cachedBlob = await cachedRes.blob();
      return {
        objectUrl: cachedObjectUrl,
        fileName: ensureFileExtension(fallbackFileName, cachedBlob.type || mimeTypeHint),
        shouldRevoke: false,
      };
    } catch {
      // Fall through to live authenticated fetch if cached blob URL is no longer valid
    }
  }

  const { blob, dispositionFileName } = await fetchAuthenticatedFileWithMeta(resolved, mimeTypeHint);
  const effectiveName = ensureFileExtension(
    dispositionFileName || fallbackFileName,
    blob.type || mimeTypeHint
  );

  if (isProtectedFileUrl(resolved)) {
    const { token } = getAuthCredentials();
    if (token) {
      const key = getCacheKey(resolved, token);
      const objectUrl = URL.createObjectURL(blob);
      objectUrlCache.set(key, objectUrl);
      notifyCacheListeners(resolved, objectUrl);
      return {
        objectUrl,
        fileName: effectiveName,
        shouldRevoke: false,
      };
    }
  }

  return {
    objectUrl: URL.createObjectURL(blob),
    fileName: effectiveName,
    shouldRevoke: true,
  };
}

const isHighPriority = (priority: FilePriority): boolean => priority >= FilePriority.CHAT_IMAGE;

const pickNextTaskIndex = (): number => {
  if (pendingQueue.length === 0) return -1;

  const totalActive = activeBackgroundFetches + activePriorityFetches;
  if (totalActive >= MAX_TOTAL_CONCURRENT) return -1;

  let bestIndex = -1;
  for (let i = 0; i < pendingQueue.length; i++) {
    const task = pendingQueue[i];
    const high = isHighPriority(task.priority);

    if (high) {
      if (activePriorityFetches >= MAX_PRIORITY_CONCURRENT) continue;
    } else {
      if (activeBackgroundFetches >= MAX_BACKGROUND_CONCURRENT) continue;
    }

    if (bestIndex === -1) {
      bestIndex = i;
      continue;
    }

    const best = pendingQueue[bestIndex];
    if (task.priority > best.priority) {
      bestIndex = i;
    } else if (task.priority === best.priority) {
      // Prioritize items in the currently selected chat first; newest request wins among high-priority items
      const taskInActiveScope = Boolean(activeChatScopeKey && task.scopeKey === activeChatScopeKey);
      const bestInActiveScope = Boolean(activeChatScopeKey && best.scopeKey === activeChatScopeKey);
      if (taskInActiveScope !== bestInActiveScope) {
        if (taskInActiveScope) bestIndex = i;
      } else if (high ? task.seq > best.seq : task.seq < best.seq) {
        bestIndex = i;
      }
    }
  }

  return bestIndex;
};

const pumpQueue = (): void => {
  while (true) {
    const idx = pickNextTaskIndex();
    if (idx === -1) break;

    const [task] = pendingQueue.splice(idx, 1);
    pendingTasksMap.delete(task.key);

    const high = isHighPriority(task.priority);
    if (high) {
      activePriorityFetches += 1;
    } else {
      activeBackgroundFetches += 1;
    }

    (async () => {
      try {
        const blob = await fetchAuthenticatedFileBlob(task.resolvedUrl, task.mimeTypeHint);
        if (!blob || blob.size === 0) {
          task.resolve(undefined);
          return;
        }
        const objectUrl = URL.createObjectURL(blob);
        objectUrlCache.set(task.key, objectUrl);
        notifyCacheListeners(task.resolvedUrl, objectUrl);
        task.resolve(objectUrl);
      } catch {
        task.resolve(undefined);
      } finally {
        inFlightPromises.delete(task.key);
        if (high) {
          activePriorityFetches = Math.max(0, activePriorityFetches - 1);
        } else {
          activeBackgroundFetches = Math.max(0, activeBackgroundFetches - 1);
        }
        pumpQueue();
      }
    })();
  }
};

export function setActiveChatMediaScope(scopeKey: string | null): void {
  activeChatScopeKey = scopeKey;
  for (const task of pendingQueue) {
    if (task.scopeKey && task.scopeKey.startsWith('chat:') && task.scopeKey !== scopeKey && task.priority < FilePriority.CRITICAL) {
      task.priority = FilePriority.LOW;
    }
  }
  pumpQueue();
}

export function resolveAuthenticatedFileObjectUrl(
  url?: string | null,
  options: ResolveFileOptions = {}
): Promise<string | undefined> {
  if (!url) return Promise.resolve(undefined);
  const resolved = getFullImageUrl(url) || url;
  if (!isProtectedFileUrl(resolved)) return Promise.resolve(resolved);

  const { token } = getAuthCredentials();
  if (!token) return Promise.resolve(undefined);

  const key = getCacheKey(resolved, token);
  const cached = objectUrlCache.get(key);
  if (cached && !options.forceRetry) return Promise.resolve(cached);

  const priority = options.priority ?? FilePriority.NORMAL;

  const existingQueued = pendingTasksMap.get(key);
  if (existingQueued) {
    if (priority > existingQueued.priority) {
      existingQueued.priority = priority;
      existingQueued.seq = ++sequenceCounter;
    }
    if (options.mimeTypeHint && !existingQueued.mimeTypeHint) {
      existingQueued.mimeTypeHint = options.mimeTypeHint;
    }
    if (options.scopeKey) {
      existingQueued.scopeKey = options.scopeKey;
    }
    pumpQueue();
    return inFlightPromises.get(key)!;
  }

  const existingPromise = inFlightPromises.get(key);
  if (existingPromise) return existingPromise;

  const promise = new Promise<string | undefined>((resolve) => {
    const task: QueuedFetchTask = {
      key,
      resolvedUrl: resolved,
      priority,
      mimeTypeHint: options.mimeTypeHint,
      scopeKey: options.scopeKey,
      seq: ++sequenceCounter,
      resolve,
    };
    pendingTasksMap.set(key, task);
    pendingQueue.push(task);
    pumpQueue();
  });

  inFlightPromises.set(key, promise);
  return promise;
}

export function prefetchChatMedia(
  items: Array<{ url?: string | null; priority: FilePriority; mimeTypeHint?: string }>,
  chatId: number
): void {
  const scopeKey = `chat:${chatId}`;
  setActiveChatMediaScope(scopeKey);

  // Schedule highest priority (audio & video = CHAT_MEDIA) first, then images (CHAT_IMAGE)
  const ordered = [...items].sort((a, b) => b.priority - a.priority);
  for (const item of ordered) {
    if (!item.url) continue;
    const resolved = getFullImageUrl(item.url);
    if (!resolved || !isProtectedFileUrl(resolved)) continue;
    if (getCachedAuthenticatedFileUrl(resolved)) continue;
    void resolveAuthenticatedFileObjectUrl(resolved, {
      priority: item.priority,
      mimeTypeHint: item.mimeTypeHint,
      scopeKey,
    });
  }
}

export const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read file data'));
    reader.readAsDataURL(blob);
  });

export async function fetchFileAsDataUrl(
  url?: string | null,
  maxBytes?: number,
  mimeTypeHint?: string
): Promise<string | undefined> {
  if (!url) return undefined;
  if (url.startsWith('data:')) return url;
  try {
    const blob = await fetchAuthenticatedFileBlob(url, mimeTypeHint);
    if (!blob || blob.size === 0) return undefined;
    if (maxBytes && blob.size > maxBytes) return undefined;
    const dataUrl = await blobToDataUrl(blob);
    return dataUrl || undefined;
  } catch {
    return undefined;
  }
}

export function clearAuthenticatedFileCache(): void {
  activeChatScopeKey = null;
  while (pendingQueue.length > 0) {
    const task = pendingQueue.pop();
    if (task) {
      pendingTasksMap.delete(task.key);
      inFlightPromises.delete(task.key);
      task.resolve(undefined);
    }
  }
  objectUrlCache.forEach((objUrl) => {
    try {
      URL.revokeObjectURL(objUrl);
    } catch {
      // Ignore revoke errors
    }
  });
  objectUrlCache.clear();
  inFlightPromises.clear();
  pendingTasksMap.clear();
}

if (typeof window !== 'undefined') {
  window.addEventListener('auth-expired', () => {
    clearAuthenticatedFileCache();
  });
}
