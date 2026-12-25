import * as React from 'react';
import { ApplianceType, Device, UtilityComponent } from '../types';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Switch } from './ui/switch';
import { Slider } from './ui/slider';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { HlsVideo } from './HlsVideo';
import { resolveCameraUrl } from '../utils/fileAccess';
import { WaterTank } from './WaterTank';
import { 
  Lightbulb, 
  LightbulbOff,
  Lock, 
  Unlock, 
  DoorOpen,
  DoorClosed,
  Power, 
  Thermometer, 
  Camera, 
  Tv, 
  Coffee, 
  Wind,
  Droplets,
  Sun,
  ChevronRight,
  Trash2,
  Edit3,
  AppWindow as WindowIcon,
  Maximize2,
  Radio,
  Zap,
  Flame,
  Sprout,
  ShieldAlert,
  Clock,
  Waves
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'motion/react';

interface DeviceCardProps {
  key?: string | number;
  device: Device;
  onToggle: (id: string) => void;
  onValueChange?: (id: string, value: number) => void;
  onValueChangeEnd?: (id: string, value: number) => void;
  onStatusChange?: (id: string, status: string) => void;
  onDoorAction?: (id: string, action: 'lock'|'unlock'|'open'|'close') => void;
  onDelete?: (id: string, type?: string) => void;
  onEdit?: (id: string, type?: string) => void;
  onClick?: (device: Device) => void;
  onUtilityComponentChange?: (id: string, componentId: number) => void;
  emergencyOptions?: { id: number; name: string }[];
  variant?: 'default' | 'summary';
  countdownEndAt?: number;
  canUpdate?: boolean;
  shakeKey?: number;
}

const DEFAULT_EMERGENCY_OPTIONS: { id: number; name: string }[] = [
  { id: UtilityComponent.EmergencyNone, name: 'EmergencyNone' },
  { id: UtilityComponent.EmergencyMild, name: 'EmergencyMild' },
  { id: UtilityComponent.EmergencySevere, name: 'EmergencySevere' },
  { id: UtilityComponent.EmergencyCritical, name: 'EmergencyCritical' },
];

const getIcon = (device: Device) => {
  const { type, status, value } = device;
  const isActive = status === 'on' || status === 'unlocked' || status === 'active' || status === 'open';
  const isLocked = status === 'locked' || status === 'open-locked';
  const color = isActive ? 'text-yellow-500' : 'text-muted-foreground';
  
  switch (type) {
    case 'light':
      if (status === 'off' || value === 0) return <LightbulbOff className="h-5 w-5 text-muted-foreground transition-colors duration-500 ease-in-out" />;
      if (value && value < 33) return <Lightbulb className="h-5 w-5 text-yellow-500/50 transition-colors duration-500 ease-in-out" />;
      if (value && value < 66) return <Lightbulb className="h-5 w-5 text-yellow-500/80 transition-colors duration-500 ease-in-out" />;
      return <Lightbulb className="h-5 w-5 text-yellow-500 transition-colors duration-500 ease-in-out" />;
    case 'door':
      if (isLocked) return <Lock className="h-5 w-5 text-red-500 transition-colors duration-500 ease-in-out" />;
      if (status === 'open') return <DoorOpen className="h-5 w-5 text-green-500 transition-colors duration-500 ease-in-out" />;
      return <Unlock className="h-5 w-5 text-yellow-500 transition-colors duration-500 ease-in-out" />;
    case 'window':
      if (status === 'locked') return <Lock className="h-5 w-5 text-red-500 transition-colors duration-500 ease-in-out" />;
      if (status === 'open') return <WindowIcon className="h-5 w-5 text-green-500 transition-colors duration-500 ease-in-out" />;
      return <WindowIcon className="h-5 w-5 text-muted-foreground transition-colors duration-500 ease-in-out" />;
    case 'appliance':
      return <Power className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", color)} />;
    case 'utility': {
      const ut = Number(device.utilityType || 1);
      const compId = Number(device.utilityComponent);
      const compName = String(device.utilityComponentName ?? device.utilityComponent ?? '').trim().toLowerCase().replace(/\s+/g, '');
      if (ut === 2 && (compId === UtilityComponent.SwimmingPool || compName === 'swimmingpool')) {
        return <Waves className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", isActive ? "text-sky-500" : "text-muted-foreground")} />;
      }
      if (ut === 2) return <Droplets className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", isActive ? "text-sky-500" : "text-muted-foreground")} />;
      if (ut === 3) return <Flame className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", isActive ? "text-orange-500" : "text-muted-foreground")} />;
      if (ut === 4) return <Wind className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", isActive ? "text-cyan-500" : "text-muted-foreground")} />;
      if (ut === 5) return <Radio className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", isActive ? "text-indigo-500" : "text-muted-foreground")} />;
      if (ut === 6) return <Sprout className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", isActive ? "text-emerald-500" : "text-muted-foreground")} />;
      if (ut === 7) return <ShieldAlert className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", isActive ? "text-rose-500" : "text-muted-foreground")} />;
      return <Zap className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", color)} />;
    }
    case 'camera':
      return <Camera className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", color)} />;
    case 'external' as any:
      return <Radio className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", color)} />;
    case 'speaker':
      return <Tv className={cn("h-5 w-5 transition-colors duration-500 ease-in-out", color)} />;
    default:
      return <Power className="h-5 w-5 transition-colors duration-500 ease-in-out" />;
  }
};

const formatUtilitySubLabel = (raw?: string | number | null): string => {
  if (raw === undefined || raw === null || raw === '') return '';
  return raw.toString().replace(/([a-z])([A-Z])/g, '$1 $2').trim();
};

const formatCountdownDuration = (totalSeconds: number): string => {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
};

export function UtilityCountdown({
  timeOut,
  isActive,
  endAt,
  className,
}: {
  timeOut?: number | null;
  isActive: boolean;
  endAt?: number;
  className?: string;
}) {
  const timeoutMins = Number(timeOut ?? 0);
  const localEndAtRef = React.useRef<number | null>(null);
  const prevStateRef = React.useRef<{ isActive: boolean; timeoutMins: number }>({
    isActive: false,
    timeoutMins: 0,
  });

  if (isActive && timeoutMins > 0) {
    if (
      endAt === undefined &&
      (!prevStateRef.current.isActive ||
        prevStateRef.current.timeoutMins !== timeoutMins ||
        localEndAtRef.current === null)
    ) {
      localEndAtRef.current = Date.now() + Math.round(timeoutMins * 60 * 1000);
    }
  } else {
    localEndAtRef.current = null;
  }
  prevStateRef.current = { isActive, timeoutMins };

  const targetEndAt = endAt ?? localEndAtRef.current;

  const computeRemaining = React.useCallback(() => {
    if (!isActive || timeoutMins <= 0 || !targetEndAt) return null;
    return Math.max(0, Math.ceil((targetEndAt - Date.now()) / 1000));
  }, [isActive, timeoutMins, targetEndAt]);

  const [remainingSeconds, setRemainingSeconds] = React.useState<number | null>(computeRemaining);

  React.useEffect(() => {
    const initial = computeRemaining();
    setRemainingSeconds(initial);
    if (!isActive || timeoutMins <= 0 || !targetEndAt) return;

    const timer = setInterval(() => {
      const next = Math.max(0, Math.ceil((targetEndAt - Date.now()) / 1000));
      setRemainingSeconds(next);
      if (next <= 0) {
        clearInterval(timer);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isActive, timeoutMins, targetEndAt, computeRemaining]);

  if (!(timeoutMins > 0)) return null;

  if (isActive && remainingSeconds !== null) {
    return (
      <span className={cn("inline-flex items-center gap-1 font-mono font-semibold text-primary tabular-nums", className)}>
        <Clock className="h-3 w-3 animate-pulse" />
        {formatCountdownDuration(remainingSeconds)}
      </span>
    );
  }

  return (
    <span className={cn("inline-flex items-center gap-0.5 font-mono text-muted-foreground", className)}>
      <Clock className="h-3 w-3" />
      {timeoutMins} min
    </span>
  );
}

export function DeviceCard({ device, onToggle, onValueChange, onValueChangeEnd, onStatusChange, onDoorAction, onDelete, onEdit, onClick, onUtilityComponentChange, emergencyOptions, variant = 'default', countdownEndAt, canUpdate = true, shakeKey = 0 }: DeviceCardProps) {
  const isActive = device.status === 'on' || device.status === 'unlocked' || device.status === 'active' || device.status === 'open';
  const isLocked = device.status === 'locked' || device.status === 'open-locked';
  const isOpen = device.status === 'open' || device.status === 'open-locked';
  const isSummary = variant === 'summary';

  const [mainShakeNonce, setMainShakeNonce] = React.useState(0);
  const [lockShakeNonce, setLockShakeNonce] = React.useState(0);
  const [openShakeNonce, setOpenShakeNonce] = React.useState(0);

  const prevStateRef = React.useRef({
    status: device.status,
    isLocked,
    isOpen,
    value: device.value,
    name: device.name,
    applianceType: device.applianceType,
    shakeKey,
  });
  const lastDirectLockTriggerRef = React.useRef<number>(0);
  const lastDirectOpenTriggerRef = React.useRef<number>(0);

  React.useEffect(() => {
    const prev = prevStateRef.current;
    const now = Date.now();
    const lockedChanged = prev.isLocked !== isLocked;
    const openChanged = prev.isOpen !== isOpen;
    const shakeKeyChanged = prev.shakeKey !== shakeKey && shakeKey > 0;
    const otherChanged =
      prev.status !== device.status ||
      prev.value !== device.value ||
      prev.name !== device.name ||
      prev.applianceType !== device.applianceType;

    if (lockedChanged && now - lastDirectLockTriggerRef.current > 400) {
      setLockShakeNonce(n => n + 1);
      setMainShakeNonce(n => n + 1);
    } else if (openChanged && now - lastDirectOpenTriggerRef.current > 400) {
      setOpenShakeNonce(n => n + 1);
      setMainShakeNonce(n => n + 1);
    } else if ((otherChanged && !lockedChanged && !openChanged) || (shakeKeyChanged && now - lastDirectLockTriggerRef.current > 400 && now - lastDirectOpenTriggerRef.current > 400)) {
      setMainShakeNonce(n => n + 1);
    }

    prevStateRef.current = {
      status: device.status,
      isLocked,
      isOpen,
      value: device.value,
      name: device.name,
      applianceType: device.applianceType,
      shakeKey,
    };
  }, [device.status, isLocked, isOpen, device.value, device.name, device.applianceType, shakeKey]);
  const utilityTypeNum = Number(device.utilityType || 1);
  const isElectricityUtility =
    device.type === 'utility' &&
    (utilityTypeNum === 1 ||
      String(device.utilityType ?? '').trim().toLowerCase() === 'electricity' ||
      String(device.utilityTypeName ?? '').trim().toLowerCase() === 'electricity');
  const isWaterUtility =
    device.type === 'utility' &&
    (utilityTypeNum === 2 ||
      String(device.utilityType ?? '').trim().toLowerCase() === 'water' ||
      String(device.utilityTypeName ?? '').trim().toLowerCase() === 'water');
  const isWaterPumpUtility =
    isWaterUtility &&
    (Number(device.utilityComponent) === UtilityComponent.WaterPump ||
      String(device.utilityComponentName ?? '').trim().toLowerCase().replace(/\s+/g, '') === 'waterpump' ||
      String(device.utilityComponent ?? '').trim().toLowerCase().replace(/\s+/g, '') === 'waterpump');
  const isSwimmingPoolUtility =
    isWaterUtility &&
    (Number(device.utilityComponent) === UtilityComponent.SwimmingPool ||
      String(device.utilityComponentName ?? '').trim().toLowerCase().replace(/\s+/g, '') === 'swimmingpool' ||
      String(device.utilityComponent ?? '').trim().toLowerCase().replace(/\s+/g, '') === 'swimmingpool');
  const hideWaterTankDisplay = isWaterPumpUtility || isSwimmingPoolUtility;
  const hasHvacMetrics =
    device.type === 'utility' &&
    utilityTypeNum === 4 &&
    [device.voltageLevel, device.currentLevel, device.powerConsumptionToday].some(
      (v) => v !== undefined && v !== null
    );
  const formatMetric2Dec = (val?: number | null) => {
    const num = Number(val ?? 0);
    return Number.isFinite(num) ? num.toFixed(2) : '0.00';
  };

  const handleDoorAction = (action: 'lock' | 'unlock' | 'open' | 'close') => {
    if (!canUpdate || (device.type !== 'door' && device.type !== 'window') || isSummary) return;
    
    if ((action === 'open' || action === 'close') && isLocked) {
      return;
    }

    if (action === 'lock' || action === 'unlock') {
      lastDirectLockTriggerRef.current = Date.now();
      setLockShakeNonce(n => n + 1);
      setMainShakeNonce(n => n + 1);
    } else {
      lastDirectOpenTriggerRef.current = Date.now();
      setOpenShakeNonce(n => n + 1);
      setMainShakeNonce(n => n + 1);
    }

    if (onDoorAction) {
      onDoorAction(device.id, action);
      return;
    }

    if (action === 'lock') {
      // Always close and lock as requested
      onStatusChange?.(device.id, 'locked');
    } else if (action === 'unlock') {
      if (isOpen) {
        onStatusChange?.(device.id, 'open');
      } else {
        onStatusChange?.(device.id, 'unlocked');
      }
    } else if (action === 'open') {
      if (isLocked) {
        onStatusChange?.(device.id, 'open-locked');
      } else {
        onStatusChange?.(device.id, 'open');
      }
    } else if (action === 'close') {
      if (isLocked) {
        onStatusChange?.(device.id, 'locked');
      } else {
        onStatusChange?.(device.id, 'unlocked');
      }
    }
  };

  const getOpenCloseLabel = () => {
    if (device.status === 'open-locked') return 'Open';
    return isOpen ? 'Close' : 'Open';
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.2 }}
    >
      <Card 
        className={cn(
          "group relative overflow-hidden transform-gpu will-change-transform transition-[transform,box-shadow,background-color,border-color,color] duration-300 ease-out hover:scale-[1.02] active:scale-[0.995] hover:shadow-xl dark:hover:shadow-2xl dark:hover:shadow-black/50 border",
          (device.type === 'door' || device.type === 'window') && isLocked
            ? "border-red-500/30 bg-red-500/5 dark:border-red-500/25 dark:bg-red-500/10"
            : isActive
              ? "border-primary/50 bg-primary/5"
              : "bg-card",
          onClick ? "cursor-pointer" : ""
        )}
        onClick={() => {
          onClick?.(device);
        }}
      >
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              key={`main-icon-${mainShakeNonce}`}
              className={cn("inline-flex items-center justify-center shrink-0 transition-colors duration-500 ease-in-out", mainShakeNonce > 0 && "animate-icon-bounce")}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={`${device.type}-${device.status}-${isActive ? 'active' : 'idle'}-${isLocked ? 'locked' : 'unlocked'}`}
                  initial={{ opacity: 0, scale: 0.72, y: 2 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.72, y: -2 }}
                  transition={{ type: "spring", stiffness: 460, damping: 14, mass: 0.7 }}
                  className="inline-flex items-center justify-center"
                >
                  {getIcon(device)}
                </motion.span>
              </AnimatePresence>
            </span>
            <div className="flex flex-col min-w-0">
              <CardTitle className="text-sm font-medium leading-none truncate">
                {device.name}
              </CardTitle>
              {device.doorType && !/^\d+$/.test(device.doorType.toString()) && (
                <span className="mt-1 text-[8px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {device.doorType}
                </span>
              )}
              {device.type === 'appliance' && (device.applianceTypeName || device.applianceType !== undefined) && (
                <span className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {device.applianceTypeName ||
                    (Number(device.applianceType) === ApplianceType.HVAC ||
                    String(device.applianceType).toLowerCase() === 'hvac'
                      ? 'HVAC'
                      : 'Generic')}
                </span>
              )}
              {device.type === 'utility' && (device.utilityTypeName || device.utilityComponentName) && (
                <div className="mt-1 flex flex-col gap-0.5 min-w-0">
                  {device.utilityTypeName && (
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground truncate">
                      {formatUtilitySubLabel(device.utilityTypeName)}
                    </span>
                  )}
                  {device.utilityComponentName && (
                    <span className="text-[10px] font-medium text-muted-foreground/80 truncate">
                      {formatUtilitySubLabel(device.utilityComponentName)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          {!isSummary && (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              {(device.type === 'door' || device.type === 'window') ? (
                <Button 
                  variant="ghost" 
                  size="icon" 
                  disabled={!canUpdate}
                  className={cn(
                    "h-8 w-8 transition-[background-color,color] duration-300 ease-in-out",
                    isLocked ? "text-red-500 hover:bg-red-500/10" : "text-green-500 hover:bg-green-500/10",
                    !canUpdate && "opacity-50 cursor-not-allowed"
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (canUpdate) handleDoorAction(isLocked ? 'unlock' : 'lock');
                  }}
                >
                  <span
                    key={`hdr-lock-icon-${lockShakeNonce}`}
                    className={cn("inline-flex items-center justify-center transition-colors duration-500 ease-in-out", lockShakeNonce > 0 && "animate-icon-bounce")}
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={isLocked ? 'hdr-locked' : 'hdr-unlocked'}
                        initial={{ opacity: 0, scale: 0.72, rotate: isLocked ? -12 : 12 }}
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, scale: 0.72, rotate: isLocked ? 12 : -12 }}
                        transition={{ type: "spring", stiffness: 460, damping: 14, mass: 0.7 }}
                        className="inline-flex items-center justify-center"
                      >
                        {isLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </Button>
              ) : (
                <Switch 
                  checked={isActive} 
                  disabled={!canUpdate}
                  onCheckedChange={() => {
                    if (canUpdate) onToggle(device.id);
                  }}
                />
              )}
            </div>
          )}
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <Badge variant={isActive ? "default" : "secondary"} className="text-[10px] uppercase tracking-wider shrink-0 transition-colors duration-300 ease-in-out">
              {device.status.replace('-', ' ')}
            </Badge>
            {device.value !== undefined && (!isActive || isSummary) && (
              <span className="text-xs font-mono text-muted-foreground">
                {`${device.value}%`}
              </span>
            )}
            {device.type === 'utility' && !isSummary && (isElectricityUtility || isWaterPumpUtility || hasHvacMetrics) && (
              <>
                <span className="text-[11px] font-mono font-semibold text-foreground/90 whitespace-nowrap">
                  {formatMetric2Dec(device.voltageLevel)}V
                </span>
                <span className="text-[11px] font-mono font-semibold text-foreground/90 whitespace-nowrap">
                  {formatMetric2Dec(device.currentLevel)}A
                </span>
                <span className="text-[11px] font-mono font-semibold text-foreground/90 whitespace-nowrap">
                  {formatMetric2Dec(device.powerConsumptionToday)} kWh
                </span>
              </>
            )}
            {device.type === 'utility' && device.timeOut !== undefined && device.timeOut !== null && device.timeOut > 0 && (
              <div className="flex items-center gap-2 text-[10px] font-mono text-muted-foreground shrink-0">
                <UtilityCountdown
                  timeOut={device.timeOut}
                  isActive={isActive}
                  endAt={countdownEndAt}
                />
              </div>
            )}

            {(device.type === 'door' || device.type === 'window') && !isSummary && (
              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <Button 
                  variant="outline" 
                  size="icon" 
                  disabled={!canUpdate}
                  className={cn(
                    "h-8 w-8 transition-[background-color,border-color,color,box-shadow] duration-300 ease-in-out rounded-lg border flex items-center justify-center shadow-sm",
                    isLocked 
                      ? "border-green-200 bg-green-50 text-green-700 hover:bg-green-100 dark:border-green-800/70 dark:bg-green-950/40 dark:text-green-400" 
                      : "border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-400",
                    !canUpdate && "opacity-40 cursor-not-allowed border-gray-200 bg-gray-50 text-gray-400"
                  )}
                  onClick={(e) => { e.stopPropagation(); if (canUpdate) handleDoorAction(isLocked ? 'unlock' : 'lock'); }}
                  title={isLocked ? 'Unlock' : 'Lock'}
                >
                  <span
                    key={`btn-lock-icon-${lockShakeNonce}`}
                    className={cn("inline-flex items-center justify-center transition-colors duration-500 ease-in-out", lockShakeNonce > 0 && "animate-icon-bounce")}
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={isLocked ? 'btn-locked' : 'btn-unlocked'}
                        initial={{ opacity: 0, scale: 0.72, rotate: isLocked ? -12 : 12 }}
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, scale: 0.72, rotate: isLocked ? 12 : -12 }}
                        transition={{ type: "spring", stiffness: 460, damping: 14, mass: 0.7 }}
                        className="inline-flex items-center justify-center"
                      >
                        {isLocked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </Button>
                <Button 
                  variant="outline" 
                  size="icon" 
                  disabled={isLocked || !canUpdate}
                  className={cn(
                    "h-8 w-8 transition-[background-color,border-color,color,opacity,box-shadow] duration-500 ease-in-out rounded-lg border flex items-center justify-center shadow-sm",
                    isOpen
                      ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                      : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-400",
                    (isLocked || !canUpdate) && "opacity-40 cursor-not-allowed border-gray-200 bg-gray-50 text-gray-400"
                  )}
                  onClick={(e) => { e.stopPropagation(); if (canUpdate) handleDoorAction(isOpen ? 'close' : 'open'); }}
                  title={isOpen ? 'Close' : 'Open'}
                >
                  <span
                    key={`btn-open-icon-${openShakeNonce}`}
                    className={cn("inline-flex items-center justify-center transition-colors duration-500 ease-in-out", openShakeNonce > 0 && "animate-icon-bounce")}
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={isOpen ? 'btn-open' : 'btn-closed'}
                        initial={{ opacity: 0, scale: 0.72, y: 2 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.72, y: -2 }}
                        transition={{ type: "spring", stiffness: 460, damping: 14, mass: 0.7 }}
                        className="inline-flex items-center justify-center"
                      >
                        {device.type === 'door' ? (
                          isOpen ? <DoorOpen className="h-4 w-4" /> : <DoorClosed className="h-4 w-4" />
                        ) : (
                          isOpen ? <WindowIcon className="h-4 w-4" /> : <WindowIcon className="h-4 w-4 opacity-40" />
                        )}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </Button>
              </div>
            )}
          </div>
            
            {device.type === 'utility' && !isSummary && (() => {
              const ut = Number(device.utilityType || 1);
              if (ut === 2 && !hideWaterTankDisplay) {
                return (
                  <div className="pt-2 border-t border-border/50">
                    <WaterTank
                      currentWaterLevel={device.currentWaterLevel}
                      minWaterLevel={device.minWaterLevel}
                      maxWaterLevel={device.maxWaterLevel}
                      size="sm"
                    />
                  </div>
                );
              }
              if (ut === 7) {
                const options = emergencyOptions && emergencyOptions.length > 0 ? emergencyOptions : DEFAULT_EMERGENCY_OPTIONS;
                const rawComp = device.utilityComponent;
                let compId = options[0]?.id ?? UtilityComponent.EmergencyNone;
                if (rawComp !== undefined && rawComp !== null && String(rawComp) !== '') {
                  const numeric = Number(rawComp);
                  if (!Number.isNaN(numeric) && options.some(o => Number(o.id) === numeric)) {
                    compId = numeric;
                  } else {
                    const str = String(rawComp).trim().toLowerCase();
                    const matchedOpt = options.find(
                      (o) => o.name.toLowerCase() === str || formatUtilitySubLabel(o.name).toLowerCase() === str
                    );
                    if (matchedOpt) compId = Number(matchedOpt.id);
                  }
                }
                const selectedOpt = options.find((o) => Number(o.id) === compId) || options[0];
                const severityTextClass = !isActive
                  ? "text-muted-foreground font-medium"
                  : compId === UtilityComponent.EmergencyCritical
                  ? "text-red-600 dark:text-red-400 font-semibold"
                  : compId === UtilityComponent.EmergencySevere
                  ? "text-orange-600 dark:text-orange-400 font-semibold"
                  : compId === UtilityComponent.EmergencyMild
                  ? "text-amber-600 dark:text-amber-400 font-semibold"
                  : "text-muted-foreground font-medium";
                const severityDotClass = !isActive
                  ? "bg-muted-foreground/50"
                  : compId === UtilityComponent.EmergencyCritical
                  ? "bg-red-500"
                  : compId === UtilityComponent.EmergencySevere
                  ? "bg-orange-500"
                  : compId === UtilityComponent.EmergencyMild
                  ? "bg-amber-500"
                  : "bg-slate-400";
                const actionsCount = device.actionIds?.length || 0;
                return (
                  <div
                    className="flex items-center justify-between gap-3 pt-2 border-t border-border/50"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <div
                      className="flex-1 min-w-0 max-w-[185px]"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <Select
                        value={compId.toString()}
                        disabled={!canUpdate}
                        onValueChange={(val) => {
                          if (!canUpdate || val === null || val === undefined) return;
                          const nextCompId = parseInt(String(val), 10);
                          if (!Number.isNaN(nextCompId)) {
                            onUtilityComponentChange?.(device.id, nextCompId);
                          }
                        }}
                      >
                        <SelectTrigger
                          size="sm"
                          aria-label={`${device.name} emergency severity`}
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          className={cn(
                            "h-7 text-xs pl-1.5 pr-1.5",
                            canUpdate ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                            severityTextClass
                          )}
                        >
                          <SelectValue placeholder="Select severity">
                            <span className="flex items-center gap-1.5 truncate">
                              <span className={cn("h-2 w-2 rounded-full shrink-0", severityDotClass)} />
                              <span className="truncate">{formatUtilitySubLabel(selectedOpt?.name || 'EmergencyNone')}</span>
                            </span>
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent
                          align="start"
                          sideOffset={4}
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                        >
                          {options.map((opt) => {
                            const optId = Number(opt.id);
                            const optDot =
                              optId === UtilityComponent.EmergencyCritical
                                ? "bg-red-500"
                                : optId === UtilityComponent.EmergencySevere
                                ? "bg-orange-500"
                                : optId === UtilityComponent.EmergencyMild
                                ? "bg-amber-500"
                                : "bg-slate-400";
                            return (
                              <SelectItem
                                key={opt.id}
                                value={opt.id.toString()}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span className="flex items-center gap-2">
                                  <span className={cn("h-2 w-2 rounded-full shrink-0", optDot)} />
                                  <span>{formatUtilitySubLabel(opt.name)}</span>
                                </span>
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </div>
                    <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                      {actionsCount} {actionsCount === 1 ? 'Action' : 'Actions'}
                    </span>
                  </div>
                );
              }
              return null;
            })()}

            {device.value !== undefined && isActive && device.type === 'light' && !isSummary && (
              <div className="pt-2 space-y-2" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <div className="flex items-center gap-1">
                    <Sun className="h-3 w-3" />
                    <span>Intensity</span>
                  </div>
                  <span>{device.value}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  disabled={!canUpdate}
                  value={device.value}
                  onChange={(e) => { e.stopPropagation(); if (canUpdate) onValueChange?.(device.id, parseInt(e.target.value)); }}
                  onMouseUp={(e) => { e.stopPropagation(); if (canUpdate) onValueChangeEnd?.(device.id, device.value || 0); }}
                  onTouchEnd={(e) => { e.stopPropagation(); if (canUpdate) onValueChangeEnd?.(device.id, device.value || 0); }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn(
                    "w-full h-2 bg-muted rounded-lg appearance-none accent-primary",
                    canUpdate ? "cursor-pointer" : "cursor-not-allowed opacity-60"
                  )}
                />
              </div>
            )}

            {device.type === 'camera' && (
              <div 
                className="relative mt-2 aspect-video overflow-hidden rounded-xl bg-slate-900 cursor-pointer group/camera border border-slate-800 shadow-inner"
                onClick={(e) => {
                  e.stopPropagation();
                  onClick?.(device);
                }}
              >
                <div className="absolute inset-0 z-10 flex items-center justify-center opacity-0 group-hover/camera:opacity-100 transition-opacity bg-black/40 backdrop-blur-[1px]">
                  <div className="rounded-full bg-white/20 p-3 backdrop-blur-md shadow-lg border border-white/20">
                    <Maximize2 className="h-6 w-6 text-white" />
                  </div>
                </div>
                <div className="absolute top-2 left-2 z-10 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 backdrop-blur-md border border-white/10">
                  <div className={cn("h-1.5 w-1.5 rounded-full", isActive ? "bg-red-500 animate-pulse" : "bg-slate-400")} />
                  <span className="text-[8px] font-bold text-white uppercase tracking-wider font-mono">
                    {isActive ? "Live Feed" : "Camera Standby"}
                  </span>
                </div>
                {(() => {
                  const rawUrl = device.liveStreamUrl || device.streamPath;
                  const feedUrl = resolveCameraUrl(rawUrl, device.id) || "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4";
                  return (
                    <HlsVideo 
                      src={feedUrl} 
                      autoPlay 
                      muted 
                      loop 
                      playsInline 
                      className="h-full w-full object-cover opacity-90 group-hover/camera:scale-105 transition-transform duration-500 pointer-events-none" 
                    />
                  );
                })()}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
