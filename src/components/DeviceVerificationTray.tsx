import * as React from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Ban,
  CheckCircle2,
  X,
  Loader2,
  Globe,
  Clock,
} from 'lucide-react';
import { Button } from './ui/button';
import { DeviceTypeIcon } from './DeviceSessionsPanel';
import { GetDeviceSessionDto } from '../types';

interface DeviceVerificationTrayProps {
  verifications: GetDeviceSessionDto[];
  onAccept: (sessionId: string) => Promise<boolean>;
  onRevoke: (sessionId: string) => Promise<boolean>;
  onDismiss: (sessionId: string) => void;
}

function formatVerifyTime(value?: string | null): string {
  if (!value) return 'Just now';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Just now';
  return d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DeviceVerificationTray({
  verifications,
  onAccept,
  onRevoke,
  onDismiss,
}: DeviceVerificationTrayProps) {
  const [submittingMap, setSubmittingMap] = React.useState<Record<string, 'accept' | 'revoke'>>({});

  if (!verifications || verifications.length === 0) {
    return null;
  }

  const handleAction = async (sessionId: string, action: 'accept' | 'revoke') => {
    if (!sessionId || submittingMap[sessionId]) return;
    setSubmittingMap((prev) => ({ ...prev, [sessionId]: action }));
    try {
      const ok = action === 'accept' ? await onAccept(sessionId) : await onRevoke(sessionId);
      if (ok) {
        onDismiss(sessionId);
      }
    } finally {
      setSubmittingMap((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
    }
  };

  return (
    <aside
      aria-live="assertive"
      aria-label="Device session verification notifications"
      className="fixed bottom-4 left-4 z-[90] flex flex-col gap-3 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
    >
      {verifications.map((session) => {
        const busy = submittingMap[session.sessionId];
        const title =
          session.deviceName ||
          session.deviceModel ||
          `${session.browserName || 'Browser'} on ${session.operatingSystem || 'Device'}`;
        const browserText = [session.browserName, session.browserVersion].filter(Boolean).join(' ');

        return (
          <div
            key={session.sessionId || session.id}
            role="alertdialog"
            aria-label="Verify device session"
            className="pointer-events-auto rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 shadow-2xl p-4 space-y-3"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 shrink-0">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold leading-tight">
                    New Sign-In Detected
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Confirm whether this device session is you.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => onDismiss(session.sessionId)}
                aria-label="Dismiss device verification"
                title="Dismiss"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-zinc-500 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Device Details */}
            <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 p-3 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                <DeviceTypeIcon
                  deviceType={session.deviceType}
                  className="h-4 w-4 text-slate-600 dark:text-zinc-300 shrink-0"
                />
                <span className="truncate">{title}</span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-zinc-400">
                {session.deviceType && <span>{session.deviceType}</span>}
                {browserText && (
                  <>
                    {session.deviceType && <span aria-hidden="true">·</span>}
                    <span>{browserText}</span>
                  </>
                )}
                {session.operatingSystem && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{session.operatingSystem}</span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-zinc-400 pt-0.5 tabular-nums">
                {(() => {
                  const isEffectivelyTrusted = Boolean(session.isTrusted && !session.isRevoked);
                  return (
                    <span className="inline-flex items-center gap-1">
                      {isEffectivelyTrusted ? (
                        <ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <ShieldAlert className="h-3 w-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      )}
                      {isEffectivelyTrusted ? 'Trusted' : session.isRevoked ? 'Not Trusted' : 'Unverified'}
                    </span>
                  );
                })()}

                <span className="inline-flex items-center gap-1">
                  {session.isRevoked ? (
                    <Ban className="h-3 w-3 text-red-600 dark:text-red-400" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  )}
                  {session.isRevoked ? 'Revoked' : 'Pending'}
                </span>

                {(session.ipAddress || session.countryCode) && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Globe className="h-3 w-3" aria-hidden="true" />
                    {[session.ipAddress, session.countryCode].filter(Boolean).join(' · ')}
                  </span>
                )}

                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {formatVerifyTime(session.lastSeen || session.createdAt)}
                </span>
              </div>
            </div>

            {/* Persistent Action Buttons */}
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <Button
                type="button"
                size="sm"
                disabled={Boolean(busy)}
                onClick={() => void handleAction(session.sessionId, 'accept')}
                className="h-9 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {busy === 'accept' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                Yes, it is me
              </Button>

              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={Boolean(busy)}
                onClick={() => void handleAction(session.sessionId, 'revoke')}
                className="h-9 gap-1.5 text-xs"
              >
                {busy === 'revoke' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Ban className="h-3.5 w-3.5" />
                )}
                Revoke Device
              </Button>
            </div>
          </div>
        );
      })}
    </aside>
  );
}
