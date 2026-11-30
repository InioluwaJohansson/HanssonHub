import * as React from 'react';
import { motion } from 'motion/react';
import { Shield } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SplashScreenProps {
  theme: 'light' | 'dark';
  onComplete: () => void;
}

const APP_TITLE = 'Home Security';

function buildWavyCirclePath(
  cx: number,
  cy: number,
  baseRadius: number,
  amplitude: number,
  waves: number,
  steps = 180
): string {
  const points: string[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const r = baseRadius + amplitude * Math.sin(waves * theta);
    const x = cx + r * Math.cos(theta);
    const y = cy + r * Math.sin(theta);
    points.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return `${points.join(' ')} Z`;
}

const PRIMARY_WAVY_PATH = buildWavyCirclePath(110, 110, 82, 6.5, 10);
const SECONDARY_WAVY_PATH = buildWavyCirclePath(110, 110, 93, 4.5, 14);

export const SplashScreen: React.FC<SplashScreenProps> = ({ theme, onComplete }) => {
  const [typedCount, setTypedCount] = React.useState(0);
  const [isExiting, setIsExiting] = React.useState(false);
  const onCompleteRef = React.useRef(onComplete);

  React.useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  React.useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setTypedCount(APP_TITLE.length);
      const exitTimer = window.setTimeout(() => setIsExiting(true), 900);
      const doneTimer = window.setTimeout(() => onCompleteRef.current(), 1200);
      return () => {
        window.clearTimeout(exitTimer);
        window.clearTimeout(doneTimer);
      };
    }

    let current = 0;
    let intervalId: number | undefined;
    let exitTimer: number | undefined;
    let doneTimer: number | undefined;

    const startTimer = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        current += 1;
        setTypedCount(current);
        if (current >= APP_TITLE.length) {
          if (intervalId !== undefined) window.clearInterval(intervalId);
          exitTimer = window.setTimeout(() => {
            setIsExiting(true);
            doneTimer = window.setTimeout(() => {
              onCompleteRef.current();
            }, 380);
          }, 850);
        }
      }, 85);
    }, 220);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId !== undefined) window.clearInterval(intervalId);
      if (exitTimer !== undefined) window.clearTimeout(exitTimer);
      if (doneTimer !== undefined) window.clearTimeout(doneTimer);
    };
  }, []);

  const displayedText = APP_TITLE.slice(0, typedCount);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: isExiting ? 0 : 1 }}
      transition={{ duration: 0.36, ease: 'easeOut' }}
      className={cn(
        'fixed inset-0 z-[100] flex flex-col items-center justify-center select-none overflow-hidden transition-colors duration-200',
        theme === 'dark'
          ? 'bg-zinc-950 text-zinc-100'
          : 'bg-slate-50 text-slate-900'
      )}
      aria-label="Home Security startup splash screen"
    >
      {/* Subtle monochrome texture matching the app surfaces */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.045] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`
        }}
      />

      <div className="relative z-10 flex flex-col items-center justify-center gap-8 px-6">
        {/* Animated Circle with Wavy Borders & Shield Icon in the middle */}
        <motion.div
          initial={{ scale: 0.86, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="relative flex items-center justify-center h-56 w-56 sm:h-60 sm:w-60"
        >
          {/* Outer wavy circular border (counter-clockwise drift) */}
          <motion.svg
            viewBox="0 0 220 220"
            className="absolute inset-0 h-full w-full text-slate-900/20 dark:text-zinc-100/20"
            animate={{
              rotate: -360,
              scale: [1, 1.035, 1],
            }}
            transition={{
              rotate: { duration: 16, repeat: Infinity, ease: 'linear' },
              scale: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' },
            }}
            fill="none"
            aria-hidden="true"
          >
            <path
              d={SECONDARY_WAVY_PATH}
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 6"
            />
          </motion.svg>

          {/* Primary wavy circular border (clockwise drift & subtle undulation) */}
          <motion.svg
            viewBox="0 0 220 220"
            className="absolute inset-0 h-full w-full text-slate-900 dark:text-zinc-100"
            animate={{
              rotate: 360,
              scale: [0.985, 1.02, 0.985],
            }}
            transition={{
              rotate: { duration: 11, repeat: Infinity, ease: 'linear' },
              scale: { duration: 2.6, repeat: Infinity, ease: 'easeInOut' },
            }}
            fill="none"
            aria-hidden="true"
          >
            <path
              d={PRIMARY_WAVY_PATH}
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </motion.svg>

          {/* Inner circular badge framing the Shield icon at the center */}
          <motion.div
            initial={{ scale: 0.75, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.45, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              'relative flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center rounded-full border shadow-sm transition-colors',
              theme === 'dark'
                ? 'bg-zinc-900 border-zinc-800 text-zinc-100 shadow-black/40'
                : 'bg-white border-slate-200 text-slate-900 shadow-slate-900/10'
            )}
          >
            <motion.div
              animate={{ scale: [1, 1.05, 1] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
              className="flex items-center justify-center"
            >
              <Shield className="h-12 w-12 sm:h-14 sm:w-14 stroke-[2]" />
            </motion.div>
          </motion.div>
        </motion.div>

        {/* Typewriter-animated App Name below the wavy circle */}
        <div className="min-h-[2.75rem] flex items-center justify-center">
          <h1
            className={cn(
              'text-2xl sm:text-3xl font-black tracking-tight flex items-center',
              theme === 'dark' ? 'text-zinc-100' : 'text-slate-900'
            )}
          >
            <span className="whitespace-pre">{displayedText}</span>
            <motion.span
              aria-hidden="true"
              animate={{ opacity: [1, 0, 1] }}
              transition={{ duration: 0.75, repeat: Infinity, ease: 'steps(2, end)' }}
              className={cn(
                'inline-block ml-1 w-[2.5px] h-7 sm:h-8 rounded-full',
                theme === 'dark' ? 'bg-zinc-100' : 'bg-slate-900'
              )}
            />
          </h1>
        </div>
      </div>
    </motion.div>
  );
};
