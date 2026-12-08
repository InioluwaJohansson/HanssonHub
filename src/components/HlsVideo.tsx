import React from 'react';
import Hls from 'hls.js';
import { useAuthenticatedMediaState } from './AuthMedia';
import { FilePriority } from '../utils/fileAccess';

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

    const {
      url: effectiveSrc,
      isLoading,
      hasError,
      retry,
    } = useAuthenticatedMediaState(src, {
      priority: FilePriority.CRITICAL,
      mimeTypeHint,
    });

    React.useEffect(() => {
      onStateChangeRef.current?.({
        isLoading,
        hasError,
        retry: () => {
          void retry(FilePriority.CRITICAL);
        },
      });
    }, [isLoading, hasError, retry]);

    React.useEffect(() => {
      const video = localRef.current;
      if (!video) return;

      let hls: Hls | null = null;
      let cancelled = false;

      if (!effectiveSrc) {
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
        effLower.includes('m3u8') ||
        (!effLower.startsWith('blob:') &&
          (rawSrcHint.includes('.m3u8') || rawSrcHint.includes('.m3u')));

      const attemptAutoPlay = () => {
        if (!autoPlay || cancelled) return;
        video.play().catch((err) => {
          console.log('Autoplay prevented or deferred:', err);
        });
      };

      if (isHls && Hls.isSupported()) {
        hls = new Hls({
          maxMaxBufferLength: 10,
          enableWorker: true,
          lowLatencyMode: true,
        });
        hls.loadSource(effectiveSrc);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          attemptAutoPlay();
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR:
                hls?.startLoad();
                break;
              case Hls.ErrorTypes.MEDIA_ERROR:
                hls?.recoverMediaError();
                break;
              default:
                hls?.destroy();
                break;
            }
          }
        });
      } else {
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
        };
      }

      return () => {
        cancelled = true;
        if (hls) {
          hls.destroy();
        }
      };
    }, [effectiveSrc, src, autoPlay]);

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
        src={effectiveSrc || undefined}
        autoPlay={autoPlay}
        {...props}
      />
    );
  }
);

HlsVideo.displayName = 'HlsVideo';
