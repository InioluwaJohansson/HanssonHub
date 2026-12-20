import * as React from 'react';
import {
  Laptop,
  Monitor,
  Smartphone,
  Tablet,
  Cpu,
  ShieldCheck,
  ShieldAlert,
  Ban,
  CheckCircle2,
  Search,
  RefreshCw,
  Loader2,
  User as UserIcon,
  Globe,
  Clock,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { GenericNames, GetDeviceSessionDto, GetPersonDto } from '../types';

export function DeviceTypeIcon({
  deviceType,
  className,
}: {
  deviceType?: string | null;
  className?: string;
}) {
  const normalized = (deviceType || '').trim().toLowerCase();
  if (normalized.includes('mobile') || normalized.includes('phone')) {
    return <Smartphone className={cn('h-5 w-5', className)} aria-hidden="true" />;
  }
  if (normalized.includes('tablet') || normalized.includes('ipad')) {
    return <Tablet className={cn('h-5 w-5', className)} aria-hidden="true" />;
  }
  if (normalized.includes('laptop')) {
    return <Laptop className={cn('h-5 w-5', className)} aria-hidden="true" />;
  }
  if (normalized.includes('desktop') || normalized.includes('pc') || normalized.includes('mac') || normalized.includes('workstation')) {
    return <Monitor className={cn('h-5 w-5', className)} aria-hidden="true" />;
  }
  return <Cpu className={cn('h-5 w-5', className)} aria-hidden="true" />;
}

function formatSessionTimestamp(value?: string | null): string {
  if (!value) return 'Unknown';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type SessionFilter = 'all' | 'active' | 'trusted' | 'unverified' | 'revoked';

interface DeviceSessionsPanelProps {
  mode: 'all' | 'person';
  sessions: GetDeviceSessionDto[];
  isLoading: boolean;
  error: string | null;
  onRefresh: () => void;
  onRevokeSession: (sessionId: string) => Promise<boolean>;
  onAcceptSession?: (sessionId: string) => Promise<boolean>;
  allUsers?: GetPersonDto[];
  personIdNames?: GenericNames[];
  currentPersonId?: string | number | null;
  currentSessionId?: string | null;
  currentBrowserId?: string | null;
}

export function DeviceSessionsPanel({
  mode,
  sessions,
  isLoading,
  error,
  onRefresh,
  onRevokeSession,
  onAcceptSession,
  allUsers = [],
  personIdNames = [],
  currentPersonId,
  currentSessionId,
  currentBrowserId,
}: DeviceSessionsPanelProps) {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [filter, setFilter] = React.useState<SessionFilter>('all');
  const [pendingActionMap, setPendingActionMap] = React.useState<Record<string, 'revoke' | 'accept'>>({});

  const resolvePersonInfo = React.useCallback(
    (personId: number): { displayName: string; username?: string; roleName?: string } => {
      const matchedUser = allUsers.find(
        (u) =>
          u.id === personId ||
          Number((u as any).personId) === personId ||
          u.getUserDto?.personId === personId
      );
      if (matchedUser) {
        const fullName = `${matchedUser.getPersonDetailsDto?.firstName || ''} ${matchedUser.getPersonDetailsDto?.lastName || ''}`.trim();
        return {
          displayName: fullName || matchedUser.getUserDto?.userName || `User #${personId}`,
          username: matchedUser.getUserDto?.userName,
          roleName: matchedUser.getUserDto?.roleName,
        };
      }
      const fallback = personIdNames.find((p) => p.id === personId);
      if (fallback?.name) {
        return { displayName: fallback.name };
      }
      return { displayName: `User #${personId}` };
    },
    [allUsers, personIdNames]
  );

  const sortedSessions = React.useMemo(() => {
    return [...(sessions || [])].sort((a, b) => {
      const aRevoked = a.isRevoked ? 1 : 0;
      const bRevoked = b.isRevoked ? 1 : 0;
      if (aRevoked !== bRevoked) return aRevoked - bRevoked;
      const aTime = new Date(a.lastSeen || a.createdAt || 0).getTime();
      const bTime = new Date(b.lastSeen || b.createdAt || 0).getTime();
      return bTime - aTime;
    });
  }, [sessions]);

  const counts = React.useMemo(() => {
    const all = sortedSessions.length;
    const active = sortedSessions.filter((s) => !s.isRevoked).length;
    const trusted = sortedSessions.filter((s) => s.isTrusted && !s.isRevoked).length;
    const unverified = sortedSessions.filter((s) => !s.isTrusted && !s.isRevoked).length;
    const revoked = sortedSessions.filter((s) => s.isRevoked).length;
    return { all, active, trusted, unverified, revoked };
  }, [sortedSessions]);

  const filteredSessions = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedSessions.filter((s) => {
      if (filter === 'active' && s.isRevoked) return false;
      if (filter === 'revoked' && !s.isRevoked) return false;
      if (filter === 'trusted' && (!s.isTrusted || s.isRevoked)) return false;
      if (filter === 'unverified' && (s.isTrusted || s.isRevoked)) return false;

      if (!q) return true;
      const person = mode === 'all' ? resolvePersonInfo(s.personId) : null;
      const haystack = [
        s.deviceName,
        s.deviceModel,
        s.deviceType,
        s.browserName,
        s.browserVersion,
        s.operatingSystem,
        s.ipAddress,
        s.countryCode,
        s.sessionId,
        person?.displayName,
        person?.username,
        person?.roleName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [sortedSessions, filter, searchQuery, mode, resolvePersonInfo]);

  const handleRevokeClick = async (sessionId: string) => {
    if (!sessionId || pendingActionMap[sessionId]) return;
    setPendingActionMap((prev) => ({ ...prev, [sessionId]: 'revoke' }));
    try {
      await onRevokeSession(sessionId);
    } finally {
      setPendingActionMap((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
    }
  };

  const handleAcceptClick = async (sessionId: string) => {
    if (!sessionId || !onAcceptSession || pendingActionMap[sessionId]) return;
    setPendingActionMap((prev) => ({ ...prev, [sessionId]: 'accept' }));
    try {
      await onAcceptSession(sessionId);
    } finally {
      setPendingActionMap((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
    }
  };

  const filterTabs: Array<{ id: SessionFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'active', label: 'Active', count: counts.active },
    { id: 'trusted', label: 'Trusted', count: counts.trusted },
    { id: 'unverified', label: 'Unverified', count: counts.unverified },
    { id: 'revoked', label: 'Revoked', count: counts.revoked },
  ];

  return (
    <div>
      {/* Header & Summary */}
      <div className="flex flex-col gap-4 p-6 border-b border-slate-200 dark:border-zinc-800">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Laptop className="h-5 w-5 text-primary shrink-0" />
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
                {mode === 'all' ? 'All Device Sessions' : 'Linked Devices'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {mode === 'all'
                  ? 'Monitor signed-in devices across all users and revoke compromised credentials.'
                  : 'Review devices linked to your account and revoke any unrecognized sessions.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
              {counts.active} active · {counts.revoked} revoked
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={isLoading}
              className="h-8 gap-1.5 text-xs"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
              Refresh
            </Button>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-zinc-400 pointer-events-none z-10" />
            <Input
              type="text"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                mode === 'all'
                  ? 'Search by user, device, browser, OS, or IP...'
                  : 'Search by device, browser, OS, or IP...'
              }
              className="pl-9 pr-8 h-9 text-sm bg-transparent"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear device search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-zinc-900 overflow-x-auto">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums',
                  filter === tab.id
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                )}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sessions List */}
      <div className="divide-y divide-slate-200 dark:divide-zinc-800">
        {isLoading && sortedSessions.length === 0 ? (
          <div className="divide-y divide-slate-200 dark:divide-zinc-800">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 p-5 animate-pulse">
                <div className="flex items-center gap-4">
                  <div className="h-10 w-10 rounded-lg bg-slate-200 dark:bg-zinc-800" />
                  <div className="space-y-2">
                    <div className="h-4 w-48 rounded bg-slate-200 dark:bg-zinc-800" />
                    <div className="h-3 w-72 rounded bg-slate-200 dark:bg-zinc-800" />
                  </div>
                </div>
                <div className="h-8 w-28 rounded bg-slate-200 dark:bg-zinc-800" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <ShieldAlert className="h-8 w-8 mx-auto text-red-500" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Unable to load device sessions
              </p>
              <p className="text-xs text-slate-500 dark:text-zinc-400">{error}</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
              Try Again
            </Button>
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Laptop className="h-9 w-9 mx-auto text-slate-400 dark:text-zinc-500" />
            <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              No device sessions found
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {searchQuery || filter !== 'all'
                ? 'Try clearing your search or switching the status filter.'
                : 'Signed-in browser and device sessions will appear here.'}
            </p>
          </div>
        ) : (
          filteredSessions.map((session) => {
            const person = mode === 'all' ? resolvePersonInfo(session.personId) : null;
            const pendingAction = pendingActionMap[session.sessionId];
            const isCurrentSession =
              (currentSessionId && session.sessionId && session.sessionId === currentSessionId) ||
              (currentBrowserId && session.browserId && session.browserId === currentBrowserId);
            const canTrustOwnSession =
              !session.isRevoked &&
              !session.isTrusted &&
              Boolean(onAcceptSession) &&
              (mode === 'person' ||
                (currentPersonId !== undefined &&
                  currentPersonId !== null &&
                  String(session.personId) === String(currentPersonId)));

            const deviceTitle =
              session.deviceName ||
              session.deviceModel ||
              `${session.browserName || 'Unknown Browser'} (${session.deviceType || 'Device'})`;

            const browserLabel = [session.browserName, session.browserVersion]
              .filter(Boolean)
              .join(' ');

            return (
              <div
                key={session.sessionId || session.id}
                className={cn(
                  'flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between p-5 transition-colors hover:bg-slate-50/70 dark:hover:bg-zinc-900/40',
                  session.isRevoked && 'opacity-75'
                )}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  {/* Device Type Icon */}
                  <div
                    className={cn(
                      'flex h-10 w-10 items-center justify-center rounded-lg border shrink-0',
                      session.isRevoked
                        ? 'border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30 text-red-600 dark:text-red-400'
                        : session.isTrusted
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                        : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                    )}
                    title={`Device Type: ${session.deviceType || 'Unknown'}`}
                  >
                    <DeviceTypeIcon deviceType={session.deviceType} />
                  </div>

                  <div className="min-w-0 space-y-1.5">
                    {/* Primary Row: Device Name + Mapped Person (Owner) */}
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {deviceTitle}
                      </span>
                      {isCurrentSession && (
                        <span className="text-xs font-medium text-primary">
                          Current Session
                        </span>
                      )}
                      {mode === 'all' && person && (
                        <>
                          <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200">
                            <UserIcon className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-500 shrink-0" />
                            <span>{person.displayName}</span>
                            {person.username && (
                              <span className="text-slate-500 dark:text-zinc-400">
                                (@{person.username})
                              </span>
                            )}
                            {person.roleName && (
                              <span className="text-slate-500 dark:text-zinc-400">
                                — {person.roleName}
                              </span>
                            )}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Specs Row: Device Type, Browser, OS, Model */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-zinc-400">
                      <span>{session.deviceType || 'Unknown Type'}</span>
                      {session.deviceModel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{session.deviceModel}</span>
                        </>
                      )}
                      {browserLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{browserLabel}</span>
                        </>
                      )}
                      {session.operatingSystem && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{session.operatingSystem}</span>
                        </>
                      )}
                    </div>

                    {/* Status & Telemetry Row with Required Icons for IsTrusted and IsRevoked */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 font-medium',
                          session.isTrusted
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        )}
                      >
                        {session.isTrusted ? (
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        {session.isTrusted ? 'Trusted' : 'Unverified'}
                      </span>

                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 font-medium',
                          session.isRevoked
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-600 dark:text-zinc-300'
                        )}
                      >
                        {session.isRevoked ? (
                          <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        )}
                        {session.isRevoked ? 'Revoked' : 'Active'}
                      </span>

                      {(session.ipAddress || session.countryCode) && (
                        <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                          <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {[session.ipAddress, session.countryCode].filter(Boolean).join(' · ')}
                        </span>
                      )}

                      <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-zinc-400 tabular-nums">
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Last seen {formatSessionTimestamp(session.lastSeen || session.createdAt)}
                        {session.isRevoked && session.revokedAt
                          ? ` · Revoked ${formatSessionTimestamp(session.revokedAt)}`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0 sm:self-center">
                  {canTrustOwnSession && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={Boolean(pendingAction)}
                      onClick={() => handleAcceptClick(session.sessionId)}
                      className="h-8 gap-1.5 text-xs border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    >
                      {pendingAction === 'accept' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      )}
                      Trust Device
                    </Button>
                  )}

                  {!session.isRevoked ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={Boolean(pendingAction)}
                      onClick={() => handleRevokeClick(session.sessionId)}
                      className="h-8 gap-1.5 text-xs"
                    >
                      {pendingAction === 'revoke' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Ban className="h-3.5 w-3.5" />
                      )}
                      Revoke Device
                    </Button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 px-2">
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      Credentials Revoked
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
