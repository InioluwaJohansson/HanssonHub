import React from 'react';
import Hls from 'hls.js';
import { useAuthenticatedMediaState } from './AuthMedia';
import {
  FilePriority,
  getAuthenticatedRequestHeaders,
  isAuthenticatedHlsUrl,
  isProtectedFileUrl,
} from '../utils/fileAccess';

export interface HlsVideoMediaState {
  isLoading: boolean;
  hasError: boolean;
  retry: () => void;
}

export interface HlsVideoProps extends React.VideoHTMLAttributes<HTMLVideoElement> {
  src?: string;
  mimeTypeHint?: string;
  onMediaStateChange?: (state: HlsVideoMediaState) => void;
}

export const HlsVideo = React.forwardRef<HTMLVideoElement, HlsVideoProps>(
  ({ src, mimeTypeHint, onMediaStateChange, autoPlay, ...props }, ref) => {
    const localRef = React.useRef<HTMLVideoElement | null>(null);
    const onStateChangeRef = React.useRef(onMediaStateChange);
    onStateChangeRef.current = onMediaStateChange;

    const [hlsLoading, setHlsLoading] = React.useState(false);
    const [hlsError, setHlsError] = React.useState(false);
    const [hlsAttemptKey, setHlsAttemptKey] = React.useState(0);
    const [authRevision, setAuthRevision] = React.useState(0);

    // Recordings (`/Files/GetFileData`) are downloaded as authenticated blobs;
    // Live HLS streams (`/Camera/{id}/hls/live.m3u8`) pass straight through for streaming via hls.js.
    const {
      url: effectiveSrc,
      isLoading: mediaLoading,
      hasError: mediaError,
      retry: retryMedia,
    } = useAuthenticatedMediaState(src, {
      priority: FilePriority.CRITICAL,
      mimeTypeHint,
    });

    // Recreate HLS player when JWT token is refreshed/updated in session storage
    React.useEffect(() => {
      if (typeof window === 'undefined') return;
      const handleAuthChange = () => {
        setAuthRevision((prev) => prev + 1);
      };
      const handleStorage = (e: StorageEvent) => {
        if (e.key === 'token') {
          setAuthRevision((prev) => prev + 1);
        }
      };
      window.addEventListener('auth-token-updated', handleAuthChange);
      window.addEventListener('storage', handleStorage);
      return () => {
        window.removeEventListener('auth-token-updated', handleAuthChange);
        window.removeEventListener('storage', handleStorage);
      };
    }, []);

    const handleRetry = React.useCallback(() => {
      if (isProtectedFileUrl(src)) {
        void retryMedia(FilePriority.CRITICAL);
      } else {
        setHlsError(false);
        setHlsLoading(true);
        setHlsAttemptKey((prev) => prev + 1);
      }
    }, [src, retryMedia]);

    React.useEffect(() => {
      onStateChangeRef.current?.({
        isLoading: mediaLoading || hlsLoading,
        hasError: mediaError || hlsError,
        retry: handleRetry,
      });
    }, [mediaLoading, mediaError, hlsLoading, hlsError, handleRetry]);

    React.useEffect(() => {
      const video = localRef.current;
      if (!video) return;

      let hls: Hls | null = null;
      let cancelled = false;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      let networkRecoveryAttempts = 0;
      let mediaRecoveryAttempts = 0;

      if (!effectiveSrc) {
        setHlsLoading(false);
        setHlsError(false);
        video.pause();
        video.removeAttribute('src');
        video.load();
        return;
      }

      const rawSrcHint = (src || '').toLowerCase();
      const effLower = effectiveSrc.toLowerCase();
      const isHls =
        effLower.includes('.m3u8') ||
        effLower.includes('.m3u') ||
        /\/hls\//i.test(effLower) ||
        (!effLower.startsWith('blob:') &&
          (rawSrcHint.includes('.m3u8') ||
            rawSrcHint.includes('.m3u') ||
            /\/hls\//i.test(rawSrcHint)));

      const attemptAutoPlay = () => {
        if (!autoPlay || cancelled) return;
        video.play().catch((err) => {
          console.log('Autoplay prevented or deferred:', err);
        });
      };

      const applyAuthHeadersToXhr = (xhr: XMLHttpRequest, requestUrl: string) => {
        if (!isAuthenticatedHlsUrl(requestUrl) && !isAuthenticatedHlsUrl(effectiveSrc)) {
          return;
        }
        const headers = getAuthenticatedRequestHeaders();
        if (headers['Authorization']) {
          xhr.setRequestHeader('Authorization', headers['Authorization']);
        }
        if (headers['X-Browser-Id']) {
          xhr.setRequestHeader('X-Browser-Id', headers['X-Browser-Id']);
        }
      };

      const buildAuthenticatedFetchRequest = (
        context: { url: string },
        initParams: RequestInit
      ): Request => {
        if (!isAuthenticatedHlsUrl(context.url) && !isAuthenticatedHlsUrl(effectiveSrc)) {
          return new Request(context.url, initParams);
        }
        const headers = new Headers(initParams?.headers);
        const authHeaders = getAuthenticatedRequestHeaders();
        if (authHeaders['Authorization']) {
          headers.set('Authorization', authHeaders['Authorization']);
        }
        if (authHeaders['X-Browser-Id']) {
          headers.set('X-Browser-Id', authHeaders['X-Browser-Id']);
        }
        return new Request(context.url, { ...initParams, headers });
      };

      if (isHls && Hls.isSupported()) {
        setHlsLoading(true);
        setHlsError(false);

        hls = new Hls({
          maxMaxBufferLength: 10,
          enableWorker: true,
          lowLatencyMode: true,
          liveSyncDurationCount: 3,
          liveMaxLatencyDurationCount: 6,
          manifestLoadingMaxRetry: 4,
          fragLoadingMaxRetry: 4,
          xhrSetup: (xhr, requestUrl) => {
            applyAuthHeadersToXhr(xhr, requestUrl);
          },
          fetchSetup: (context, initParams) =>
            buildAuthenticatedFetchRequest(context, initParams),
        });

        hls.loadSource(effectiveSrc);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (cancelled) return;
          networkRecoveryAttempts = 0;
          setHlsLoading(false);
          setHlsError(false);
          attemptAutoPlay();
        });

        hls.on(Hls.Events.FRAG_LOADED, () => {
          if (cancelled) return;
          networkRecoveryAttempts = 0;
          setHlsLoading(false);
          setHlsError(false);
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (cancelled || !data.fatal) return;

          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            if (data.response?.code === 401) {
              setHlsLoading(false);
              setHlsError(true);
              hls?.destroy();
              hls = null;
              return;
            }
            if (networkRecoveryAttempts < 3) {
              networkRecoveryAttempts += 1;
              setHlsLoading(true);
              retryTimer = setTimeout(() => {
                if (!cancelled && hls) {
                  hls.startLoad();
                }
              }, 1000 * networkRecoveryAttempts);
            } else {
              setHlsLoading(false);
              setHlsError(true);
              hls?.destroy();
              hls = null;
            }
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            if (mediaRecoveryAttempts < 2) {
              mediaRecoveryAttempts += 1;
              hls?.recoverMediaError();
            } else {
              setHlsLoading(false);
              setHlsError(true);
              hls?.destroy();
              hls = null;
            }
          } else {
            setHlsLoading(false);
            setHlsError(true);
            hls?.destroy();
            hls = null;
          }
        });

        const handleOnline = () => {
          if (cancelled) return;
          networkRecoveryAttempts = 0;
          setHlsError(false);
          setHlsLoading(true);
          if (hls) {
            hls.startLoad();
          } else {
            setHlsAttemptKey((prev) => prev + 1);
          }
        };

        window.addEventListener('online', handleOnline);

        return () => {
          cancelled = true;
          window.removeEventListener('online', handleOnline);
          if (retryTimer) clearTimeout(retryTimer);
          video.pause();
          if (hls) {
            hls.destroy();
            hls = null;
          }
          video.removeAttribute('src');
          video.load();
        };
      } else {
        setHlsLoading(false);
        setHlsError(false);
        video.src = effectiveSrc;
        video.load();
        const handleCanPlay = () => {
          attemptAutoPlay();
        };
        video.addEventListener('canplay', handleCanPlay, { once: true });
        attemptAutoPlay();

        return () => {
          cancelled = true;
          video.removeEventListener('canplay', handleCanPlay);
          video.pause();
          video.removeAttribute('src');
          video.load();
        };
      }
    }, [effectiveSrc, src, autoPlay, authRevision, hlsAttemptKey]);

    return (
      <video
        ref={(el) => {
          localRef.current = el;
          if (ref) {
            if (typeof ref === 'function') {
              ref(el);
            } else {
              (ref as React.MutableRefObject<HTMLVideoElement | null>).current = el;
            }
          }
        }}
        autoPlay={autoPlay}
        {...props}
      />
    );
  }
);

HlsVideo.displayName = 'HlsVideo';
