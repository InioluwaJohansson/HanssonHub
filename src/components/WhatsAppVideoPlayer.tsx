import * as React from 'react';
import { FastForward, Loader2, Pause, Play, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FilePriority } from '../utils/fileAccess';
import { useAuthenticatedMediaState } from './AuthMedia';

interface WhatsAppVideoPlayerProps {
  src?: string | null;
  autoPlay?: boolean;
  priority?: FilePriority;
  mimeTypeHint?: string;
  scopeKey?: string;
  preload?: 'none' | 'metadata' | 'auto';
  className?: string;
  videoClassName?: string;
  maxHeight?: number | string;
}

function formatVideoTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const WhatsAppVideoPlayer = React.memo(
  ({
    src,
    autoPlay = false,
    priority = FilePriority.CRITICAL,
    mimeTypeHint,
    scopeKey,
    preload = 'metadata',
    className,
    videoClassName,
    maxHeight,
  }: WhatsAppVideoPlayerProps) => {
    const videoRef = React.useRef<HTMLVideoElement | null>(null);
    const hideControlsTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const isHoldingSpeedRef = React.useRef(false);

    const { url: resolvedUrl, isLoading, hasError, retry } = useAuthenticatedMediaState(src, {
      priority,
      mimeTypeHint,
      scopeKey,
    });

    const [isPlaying, setIsPlaying] = React.useState(false);
    const [currentTime, setCurrentTime] = React.useState(0);
    const [duration, setDuration] = React.useState(0);
    const [isSpeedBoosted, setIsSpeedBoosted] = React.useState(false);
    const [showCenterIndicator, setShowCenterIndicator] = React.useState(true);
    const [showBar, setShowBar] = React.useState(true);
    const [isSeeking, setIsSeeking] = React.useState(false);

    const clearHideTimer = React.useCallback(() => {
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
        hideControlsTimerRef.current = null;
      }
    }, []);

    const scheduleHideOverlay = React.useCallback(() => {
      clearHideTimer();
      hideControlsTimerRef.current = setTimeout(() => {
        setShowCenterIndicator(false);
        if (!isHoldingSpeedRef.current) {
          setShowBar(false);
        }
      }, 2200);
    }, [clearHideTimer]);

    // Ensure default audio is always unmuted at 100% and reset state on source change
    React.useEffect(() => {
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setIsSpeedBoosted(false);
      isHoldingSpeedRef.current = false;
      setShowCenterIndicator(true);
      setShowBar(true);
      clearHideTimer();
    }, [resolvedUrl, clearHideTimer]);

    React.useEffect(() => {
      const video = videoRef.current;
      if (!video || !resolvedUrl) return;
      video.defaultMuted = false;
      video.muted = false;
      video.volume = 1;
      video.playbackRate = 1;

      if (autoPlay) {
        video.play().catch(() => {
          setShowCenterIndicator(true);
          setShowBar(true);
        });
      }
    }, [resolvedUrl, autoPlay]);

    // Guarantee playbackRate resets if pointer is released anywhere on window
    React.useEffect(() => {
      const stopSpeedBoost = () => {
        if (!isHoldingSpeedRef.current) return;
        isHoldingSpeedRef.current = false;
        setIsSpeedBoosted(false);
        const video = videoRef.current;
        if (video) {
          video.playbackRate = 1;
        }
      };
      window.addEventListener('pointerup', stopSpeedBoost);
      window.addEventListener('pointercancel', stopSpeedBoost);
      window.addEventListener('blur', stopSpeedBoost);
      return () => {
        window.removeEventListener('pointerup', stopSpeedBoost);
        window.removeEventListener('pointercancel', stopSpeedBoost);
        window.removeEventListener('blur', stopSpeedBoost);
        clearHideTimer();
      };
    }, [clearHideTimer]);

    const togglePlay = React.useCallback(
      (e?: React.MouseEvent | React.PointerEvent) => {
        e?.stopPropagation();
        const video = videoRef.current;
        if (!video) return;

        // Enforce 100% default volume with no mute control
        video.muted = false;
        video.volume = 1;

        if (video.paused || video.ended) {
          if (video.ended) {
            video.currentTime = 0;
          }
          video
            .play()
            .then(() => {
              setIsPlaying(true);
              setShowCenterIndicator(true);
              setShowBar(true);
              scheduleHideOverlay();
            })
            .catch(() => {
              setIsPlaying(false);
              setShowCenterIndicator(true);
              setShowBar(true);
            });
        } else {
          video.pause();
          setIsPlaying(false);
          setShowCenterIndicator(true);
          setShowBar(true);
          clearHideTimer();
        }
      },
      [clearHideTimer, scheduleHideOverlay]
    );

    const startSpeedBoost = React.useCallback(
      (e: React.PointerEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        e.preventDefault();
        const video = videoRef.current;
        if (!video) return;
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore pointer capture errors
        }
        isHoldingSpeedRef.current = true;
        setIsSpeedBoosted(true);
        setShowBar(true);
        clearHideTimer();
        video.muted = false;
        video.volume = 1;
        video.playbackRate = 2;
        if (video.paused && !video.ended) {
          video.play().catch(() => {});
        }
      },
      [clearHideTimer]
    );

    const endSpeedBoost = React.useCallback(
      (e?: React.PointerEvent<HTMLButtonElement>) => {
        e?.stopPropagation();
        if (!isHoldingSpeedRef.current) return;
        isHoldingSpeedRef.current = false;
        setIsSpeedBoosted(false);
        const video = videoRef.current;
        if (video) {
          video.playbackRate = 1;
          if (!video.paused) {
            scheduleHideOverlay();
          }
        }
      },
      [scheduleHideOverlay]
    );

    const handleSeekChange = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
      e.stopPropagation();
      const video = videoRef.current;
      const nextTime = Number(e.target.value);
      setCurrentTime(nextTime);
      if (video && Number.isFinite(nextTime)) {
        video.currentTime = nextTime;
      }
    }, []);

    const progressPercent = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

    return (
      <div
        data-video-control="true"
        className={cn(
          'relative flex items-center justify-center rounded-xl overflow-hidden bg-black/90 shadow-2xl border border-black/15 dark:border-white/15 select-none group/player',
          className
        )}
        style={maxHeight ? { maxHeight } : undefined}
        onMouseMove={() => {
          setShowBar(true);
          if (isPlaying && !isSeeking) {
            setShowCenterIndicator(true);
            scheduleHideOverlay();
          }
        }}
        onMouseLeave={() => {
          if (isPlaying && !isSeeking && !isSpeedBoosted) {
            setShowCenterIndicator(false);
            setShowBar(false);
          }
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
      >
        {resolvedUrl ? (
          <video
            ref={videoRef}
            src={resolvedUrl}
            playsInline
            preload={preload}
            className={cn('block max-w-full max-h-full object-contain cursor-pointer', videoClassName)}
            style={maxHeight ? { maxHeight } : undefined}
            onClick={togglePlay}
            onLoadedMetadata={(e) => {
              const video = e.currentTarget;
              video.defaultMuted = false;
              video.muted = false;
              video.volume = 1;
              if (Number.isFinite(video.duration)) {
                setDuration(video.duration);
              }
            }}
            onDurationChange={(e) => {
              if (Number.isFinite(e.currentTarget.duration)) {
                setDuration(e.currentTarget.duration);
              }
            }}
            onTimeUpdate={(e) => {
              if (!isSeeking) {
                setCurrentTime(e.currentTarget.currentTime);
              }
            }}
            onPlay={(e) => {
              e.currentTarget.muted = false;
              e.currentTarget.volume = 1;
              setIsPlaying(true);
              scheduleHideOverlay();
            }}
            onPause={() => {
              setIsPlaying(false);
              isHoldingSpeedRef.current = false;
              setIsSpeedBoosted(false);
              if (videoRef.current) {
                videoRef.current.playbackRate = 1;
              }
              setShowCenterIndicator(true);
              setShowBar(true);
              clearHideTimer();
            }}
            onEnded={() => {
              setIsPlaying(false);
              isHoldingSpeedRef.current = false;
              setIsSpeedBoosted(false);
              if (videoRef.current) {
                videoRef.current.playbackRate = 1;
              }
              setShowCenterIndicator(true);
              setShowBar(true);
              clearHideTimer();
            }}
          />
        ) : (
          <div className="flex items-center justify-center w-64 h-48 bg-zinc-900/90 text-white">
            {isLoading ? (
              <Loader2 className="h-7 w-7 animate-spin text-white/80" />
            ) : hasError ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void retry(FilePriority.CRITICAL);
                }}
                className="flex flex-col items-center gap-1.5 text-xs font-medium text-white/90 hover:text-white cursor-pointer"
              >
                <RefreshCw className="h-6 w-6" />
                <span>Tap to retry video</span>
              </button>
            ) : (
              <Loader2 className="h-7 w-7 animate-spin text-white/60" />
            )}
          </div>
        )}

        {/* Active 2x Speed Indicator Pill */}
        {isSpeedBoosted && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 rounded-full bg-black/70 backdrop-blur-md border border-emerald-400/50 px-3 py-1 text-[11px] font-bold text-white shadow-lg">
            <FastForward className="h-3.5 w-3.5 text-[#25d366] fill-[#25d366]" />
            <span>2× Speed</span>
          </div>
        )}

        {/* WhatsApp-style Centered Play / Pause Button */}
        {resolvedUrl && (
          <button
            type="button"
            data-video-control="true"
            aria-label={isPlaying ? 'Pause video' : 'Play video'}
            onClick={togglePlay}
            className={cn(
              'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex h-16 w-16 items-center justify-center rounded-full bg-black/50 hover:bg-black/65 backdrop-blur-md border border-white/25 text-white shadow-2xl transition-all duration-200 cursor-pointer active:scale-95',
              !isPlaying || showCenterIndicator
                ? 'opacity-100 scale-100'
                : 'opacity-0 scale-90 pointer-events-none'
            )}
          >
            {isPlaying ? (
              <Pause className="h-7 w-7 fill-white text-white" />
            ) : (
              <Play className="h-7 w-7 fill-white text-white translate-x-0.5" />
            )}
          </button>
        )}

        {/* Custom Bottom Controls (no fullscreen, no sound/mute button — default volume 100%) */}
        {resolvedUrl && (
          <div
            data-video-control="true"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-3 pb-2.5 pt-7 transition-opacity duration-200',
              !isPlaying || showBar || isSeeking || isSpeedBoosted
                ? 'opacity-100'
                : 'opacity-0 pointer-events-none'
            )}
          >
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={togglePlay}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-white" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-white translate-x-[0.5px]" />
                )}
              </button>

              <span className="text-[11px] font-medium text-white/90 tabular-nums shrink-0 min-w-[30px]">
                {formatVideoTime(currentTime)}
              </span>

              <div className="relative flex-1 flex items-center h-5">
                <div className="w-full h-1 rounded-full bg-white/30 overflow-hidden pointer-events-none">
                  <div
                    className="h-full bg-[#25d366] rounded-full transition-[width] duration-75"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <input
                  type="range"
                  aria-label="Seek video"
                  min={0}
                  max={duration || 0}
                  step={0.05}
                  value={Math.min(currentTime, duration || 0)}
                  onChange={handleSeekChange}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setIsSeeking(true);
                    clearHideTimer();
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    setIsSeeking(false);
                    if (isPlaying) scheduleHideOverlay();
                  }}
                  onTouchStart={(e) => {
                    e.stopPropagation();
                    setIsSeeking(true);
                    clearHideTimer();
                  }}
                  onTouchEnd={(e) => {
                    e.stopPropagation();
                    setIsSeeking(false);
                    if (isPlaying) scheduleHideOverlay();
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-[#25d366] shadow ring-2 ring-white/80 pointer-events-none"
                  style={{ left: `${progressPercent}%` }}
                />
              </div>

              <span className="text-[11px] font-medium text-white/75 tabular-nums shrink-0 min-w-[30px] text-right">
                {formatVideoTime(duration)}
              </span>

              <button
                type="button"
                aria-label="Hold to play at 2x speed"
                title="Hold for 2× speed"
                onPointerDown={startSpeedBoost}
                onPointerUp={endSpeedBoost}
                onPointerCancel={endSpeedBoost}
                onPointerLeave={endSpeedBoost}
                onContextMenu={(e) => e.preventDefault()}
                className={cn(
                  'shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 h-7 text-[11px] font-bold tracking-tight border transition-all duration-150 select-none touch-none cursor-pointer',
                  isSpeedBoosted
                    ? 'bg-[#25d366] border-[#25d366] text-zinc-950 scale-105 shadow-md'
                    : 'bg-white/15 hover:bg-white/25 border-white/25 text-white'
                )}
              >
                <FastForward className="h-3 w-3 fill-current" />
                <span>2×</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);
WhatsAppVideoPlayer.displayName = 'WhatsAppVideoPlayer';
