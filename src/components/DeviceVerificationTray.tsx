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
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { DeviceTypeIcon } from './DeviceSessionsPanel';
import { AuthImg } from './AuthMedia';
import { getFullImageUrl } from '../utils/fileAccess';
import { GenericNames, GetDeviceSessionDto, GetPersonDto } from '../types';
import { formatUtcClock, parseUtcTimestamp } from '../utils/utcTime';

interface DeviceVerificationTrayProps {
  verifications: GetDeviceSessionDto[];
  onAccept: (sessionId: string) => Promise<boolean>;
  onRevoke: (sessionId: string) => Promise<boolean>;
  onDismiss: (sessionId: string) => void;
  allUsers?: GetPersonDto[];
  personIdNames?: GenericNames[];
  inline?: boolean;
}

function formatVerifyTime(value?: string | null): string {
  if (!value) return 'Just now';
  const ms = parseUtcTimestamp(value);
  if (Number.isNaN(ms)) return 'Just now';
  return `${formatUtcClock(ms)} UTC`;
}

function getInitials(name?: string | null): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

export function DeviceVerificationTray({
  verifications,
  onAccept,
  onRevoke,
  onDismiss,
  allUsers = [],
  personIdNames = [],
  inline = false,
}: DeviceVerificationTrayProps) {
  const [submittingMap, setSubmittingMap] = React.useState<Record<string, 'accept' | 'revoke'>>({});
  const [expandedMap, setExpandedMap] = React.useState<Record<string, boolean>>({});

  if (!verifications || verifications.length === 0) {
    return null;
  }

  const resolvePerson = (personId: number) => {
    const matchedUser = allUsers.find(
      (u) =>
        u.id === personId ||
        Number((u as any).personId) === personId ||
        u.getUserDto?.personId === personId
    );
    if (matchedUser) {
      const fullName = `${matchedUser.getPersonDetailsDto?.firstName || ''} ${matchedUser.getPersonDetailsDto?.lastName || ''}`.trim();
      const displayName = fullName || matchedUser.getUserDto?.userName || `User #${personId}`;
      return {
        displayName,
        username: matchedUser.getUserDto?.userName,
        imageUrl: matchedUser.getPersonDetailsDto?.imageUrl || null,
        initials: getInitials(displayName),
      };
    }

    const fallback = personIdNames.find((p) => p.id === personId);
    if (fallback?.name) {
      return {
        displayName: fallback.name,
        username: undefined,
        imageUrl: fallback.imageUrl || null,
        initials: getInitials(fallback.name),
      };
    }

    return null;
  };

  const toggleExpanded = (cardKey: string) => {
    setExpandedMap((prev) => ({
      ...prev,
      [cardKey]: !prev[cardKey],
    }));
  };

  const clearCardUiState = (cardKey: string) => {
    setExpandedMap((prev) => {
      if (!(cardKey in prev)) return prev;
      const next = { ...prev };
      delete next[cardKey];
      return next;
    });
  };

  const handleAction = async (sessionId: string, cardKey: string, action: 'accept' | 'revoke') => {
    if (!sessionId || submittingMap[sessionId]) return;
    setSubmittingMap((prev) => ({ ...prev, [sessionId]: action }));
    try {
      const ok = action === 'accept' ? await onAccept(sessionId) : await onRevoke(sessionId);
      if (ok) {
        clearCardUiState(cardKey);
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

  const handleDismissCard = (sessionId: string, cardKey: string) => {
    clearCardUiState(cardKey);
    onDismiss(sessionId);
  };

  return (
    <aside
      aria-live="assertive"
      aria-label="High priority device session verification notifications"
      className={cn(
        'flex flex-col gap-3 items-end pointer-events-none',
        inline
          ? 'w-full'
          : 'fixed bottom-6 right-6 z-[9999] w-[calc(100vw-3rem)] max-w-[340px]'
      )}
    >
      {verifications.map((session) => {
        const cardKey = session.sessionId || String(session.id);
        const busy = submittingMap[session.sessionId];
        // Newly received notifications start collapsed until explicitly expanded
        const isCollapsed = !expandedMap[cardKey];
        const title =
          session.deviceName ||
          session.deviceModel ||
          `${session.browserName || 'Browser'} on ${session.operatingSystem || 'Device'}`;
        const browserText = [session.browserName, session.browserVersion].filter(Boolean).join(' ');
        const person = session.personId > 0 ? resolvePerson(session.personId) : null;

        return (
          <div
            key={cardKey}
            role="alertdialog"
            aria-label="High priority verify device session"
            data-priority="high"
            className={cn(
              'pointer-events-auto w-full rounded-xl border-2 border-amber-500/80 dark:border-amber-500/70 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md text-slate-900 dark:text-zinc-100 shadow-xl ring-4 ring-amber-500/15 transition-all duration-200 ease-out hover:scale-[1.02] hover:shadow-[0_24px_48px_-12px_rgba(0,0,0,0.35)]',
              isCollapsed ? 'p-3' : 'p-4 space-y-3'
            )}
          >
            {/* Header (always visible, starts collapsed on arrival) */}
            <div className="flex items-start justify-between gap-2.5">
              <button
                type="button"
                onClick={() => toggleExpanded(cardKey)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                aria-expanded={!isCollapsed}
                title={isCollapsed ? 'Expand device verification alert' : 'Collapse device verification alert'}
              >
                <div className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 shrink-0">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 flex h-2.5 w-2.5"
                  >
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600" />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      High Priority
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold leading-tight truncate group-hover:text-primary transition-colors">
                    New Sign-In Detected
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                    {isCollapsed
                      ? [person?.displayName, title].filter(Boolean).join(' · ')
                      : 'Review and trust or revoke this device session.'}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleExpanded(cardKey)}
                  aria-label={isCollapsed ? 'Expand notification' : 'Collapse notification'}
                  aria-expanded={!isCollapsed}
                  title={isCollapsed ? 'Expand' : 'Collapse'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  {isCollapsed ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => handleDismissCard(session.sessionId, cardKey)}
                  aria-label="Dismiss device verification"
                  title="Dismiss"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-zinc-500 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {!isCollapsed && (
              <>
                {/* Device Details */}
                <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 p-3 space-y-2">
                  {person && (
                    <div className="flex items-center gap-2 pb-1.5 border-b border-slate-200/70 dark:border-zinc-800">
                      {person.imageUrl ? (
                        <AuthImg
                          src={getFullImageUrl(person.imageUrl)}
                          alt={person.displayName}
                          className="h-6 w-6 rounded-full object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                        />
                      ) : (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 dark:bg-zinc-800 text-[10px] font-semibold text-slate-700 dark:text-zinc-200 shrink-0">
                          {person.initials}
                        </span>
                      )}
                      <span className="text-xs font-medium text-slate-700 dark:text-zinc-200 truncate">
                        {person.displayName}
                        {person.username ? ` (@${person.username})` : ''}
                      </span>
                    </div>
                  )}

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

                {/* Persistent Action Buttons: Green / Red Borders with Transparent Background */}
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={Boolean(busy)}
                    onClick={() => void handleAction(session.sessionId, cardKey, 'accept')}
                    className="h-9 gap-1.5 text-xs bg-transparent dark:bg-transparent border-emerald-600 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 dark:hover:bg-emerald-500/15 hover:text-emerald-800 dark:hover:text-emerald-300"
                  >
                    {busy === 'accept' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                    Trust Device
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={Boolean(busy)}
                    onClick={() => void handleAction(session.sessionId, cardKey, 'revoke')}
                    className="h-9 gap-1.5 text-xs bg-transparent dark:bg-transparent border-red-600 dark:border-red-500 text-red-600 dark:text-red-400 hover:bg-red-500/10 dark:hover:bg-red-500/15 hover:text-red-700 dark:hover:text-red-300"
                  >
                    {busy === 'revoke' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Ban className="h-3.5 w-3.5" />
                    )}
                    Revoke Device
                  </Button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </aside>
  );
}
