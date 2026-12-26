import * as React from 'react';
import {
  FilePriority,
  getCachedAuthenticatedFileUrl,
  getFullImageUrl,
  isProtectedFileUrl,
  resolveAuthenticatedFileObjectUrl,
  subscribeAuthenticatedFileCache,
} from '../utils/fileAccess';

export interface AuthMediaOptions {
  priority?: FilePriority;
  mimeTypeHint?: string;
  scopeKey?: string;
}

export interface AuthMediaState {
  url: string | undefined;
  isLoading: boolean;
  hasError: boolean;
  retry: (overridePriority?: FilePriority) => Promise<string | undefined>;
}

export function useAuthenticatedMediaState(
  src?: string | null,
  options: AuthMediaOptions = {}
): AuthMediaState {
  const { priority = FilePriority.NORMAL, mimeTypeHint, scopeKey } = options;

  const normalizedSrc = React.useMemo(() => {
    if (!src) return undefined;
    return getFullImageUrl(src) || src;
  }, [src]);

  const [resolvedUrl, setResolvedUrl] = React.useState<string | undefined>(() => {
    if (!normalizedSrc) return undefined;
    if (!isProtectedFileUrl(normalizedSrc)) return normalizedSrc;
    return getCachedAuthenticatedFileUrl(normalizedSrc);
  });

  const [isLoading, setIsLoading] = React.useState<boolean>(() => {
    if (!normalizedSrc) return false;
    if (!isProtectedFileUrl(normalizedSrc)) return false;
    return !getCachedAuthenticatedFileUrl(normalizedSrc);
  });

  const [hasError, setHasError] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    setHasError(false);

    if (!normalizedSrc) {
      setResolvedUrl(undefined);
      setIsLoading(false);
      return;
    }

    if (!isProtectedFileUrl(normalizedSrc)) {
      setResolvedUrl(normalizedSrc);
      setIsLoading(false);
      return;
    }

    const cached = getCachedAuthenticatedFileUrl(normalizedSrc);
    const unsubscribe = subscribeAuthenticatedFileCache((updatedUrl, objectUrl) => {
      if (!active) return;
      if (updatedUrl === normalizedSrc && objectUrl) {
        setResolvedUrl(objectUrl);
        setIsLoading(false);
        setHasError(false);
      }
    });

    if (cached) {
      setResolvedUrl(cached);
      setIsLoading(false);
      return () => {
        active = false;
        unsubscribe();
      };
    }

    setResolvedUrl(undefined);
    setIsLoading(true);
    resolveAuthenticatedFileObjectUrl(normalizedSrc, {
      priority,
      mimeTypeHint,
      scopeKey,
    }).then((objUrl) => {
      if (!active) return;
      if (objUrl) {
        setResolvedUrl(objUrl);
        setIsLoading(false);
        setHasError(false);
      } else {
        const lateCached = getCachedAuthenticatedFileUrl(normalizedSrc);
        if (lateCached) {
          setResolvedUrl(lateCached);
          setIsLoading(false);
          setHasError(false);
        } else {
          setIsLoading(false);
          setHasError(true);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [normalizedSrc, priority, mimeTypeHint, scopeKey]);

  const retry = React.useCallback(
    async (overridePriority: FilePriority = FilePriority.CRITICAL) => {
      if (!normalizedSrc) return undefined;
      if (!isProtectedFileUrl(normalizedSrc)) {
        setResolvedUrl(normalizedSrc);
        setIsLoading(false);
        setHasError(false);
        return normalizedSrc;
      }

      const cached = getCachedAuthenticatedFileUrl(normalizedSrc);
      if (cached) {
        setResolvedUrl(cached);
        setIsLoading(false);
        setHasError(false);
        return cached;
      }

      setHasError(false);
      setIsLoading(true);
      const objUrl = await resolveAuthenticatedFileObjectUrl(normalizedSrc, {
        priority: overridePriority,
        mimeTypeHint,
        scopeKey,
        forceRetry: true,
      });
      setResolvedUrl(objUrl);
      setIsLoading(false);
      if (!objUrl) {
        setHasError(true);
      }
      return objUrl;
    },
    [normalizedSrc, mimeTypeHint, scopeKey]
  );

  return { url: resolvedUrl, isLoading, hasError, retry };
}

export function useAuthenticatedMediaUrl(
  src?: string | null,
  options: AuthMediaOptions = {}
): string | undefined {
  return useAuthenticatedMediaState(src, options).url;
}

export interface AuthImgProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  priority?: FilePriority;
  mimeTypeHint?: string;
  scopeKey?: string;
}

export const AuthImg = React.forwardRef<HTMLImageElement, AuthImgProps>(
  ({ src, priority = FilePriority.NORMAL, mimeTypeHint, scopeKey, ...props }, ref) => {
    const resolvedSrc = useAuthenticatedMediaUrl(src, { priority, mimeTypeHint, scopeKey });
    return <img ref={ref} src={resolvedSrc || undefined} {...props} />;
  }
);

AuthImg.displayName = 'AuthImg';

export interface AuthVideoProps extends React.VideoHTMLAttributes<HTMLVideoElement> {
  priority?: FilePriority;
  mimeTypeHint?: string;
  scopeKey?: string;
}

export const AuthVideo = React.forwardRef<HTMLVideoElement, AuthVideoProps>(
  ({ src, priority = FilePriority.CHAT_MEDIA, mimeTypeHint, scopeKey, autoPlay, ...props }, ref) => {
    const localRef = React.useRef<HTMLVideoElement | null>(null);
    const resolvedSrc = useAuthenticatedMediaUrl(src, { priority, mimeTypeHint, scopeKey });

    React.useEffect(() => {
      const video = localRef.current;
      if (!video || !resolvedSrc) return;
      if (video.currentSrc === resolvedSrc && video.readyState >= 1) return;
      video.load();
      if (autoPlay) {
        video.play().catch(() => {});
      }
    }, [resolvedSrc, autoPlay]);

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
        src={resolvedSrc || undefined}
        autoPlay={autoPlay}
        {...props}
      />
    );
  }
);

AuthVideo.displayName = 'AuthVideo';
