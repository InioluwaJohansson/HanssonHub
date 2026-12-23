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
  ArrowUpDown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { AuthImg } from './AuthMedia';
import { getFullImageUrl } from '../utils/fileAccess';
import { GenericNames, GetDeviceSessionDto, GetPersonDto, Role } from '../types';

function getRoleRank(role?: Role | number | null, roleName?: string | null): number {
  if (typeof role === 'number' && role >= Role.Owner && role <= Role.Visitor) {
    return role;
  }
  const normalized = (roleName || '').trim().toLowerCase();
  if (normalized === 'owner') return Role.Owner;
  if (normalized === 'wife') return Role.Wife;
  if (normalized === 'child') return Role.Child;
  if (normalized === 'relative') return Role.Relative;
  if (normalized === 'visitor') return Role.Visitor;
  return 99;
}

function formatRoleLabel(role?: Role | number | null, roleName?: string | null): string | undefined {
  if (roleName?.trim()) return roleName.trim();
  const rank = getRoleRank(role, roleName);
  if (rank === Role.Owner) return 'Owner';
  if (rank === Role.Wife) return 'Wife';
  if (rank === Role.Child) return 'Child';
  if (rank === Role.Relative) return 'Relative';
  if (rank === Role.Visitor) return 'Visitor';
  return undefined;
}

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

function SessionUserAvatar({
  imageUrl,
  displayName,
  initials,
}: {
  imageUrl?: string | null;
  displayName: string;
  initials: string;
}) {
  const [hasError, setHasError] = React.useState(false);
  const resolvedSrc = imageUrl?.trim() ? getFullImageUrl(imageUrl) : undefined;

  React.useEffect(() => {
    setHasError(false);
  }, [imageUrl]);

  return (
    <div className="h-9 w-9 rounded-full overflow-hidden border border-slate-200 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 flex items-center justify-center shrink-0 text-xs font-semibold text-slate-600 dark:text-zinc-300">
      {resolvedSrc && !hasError ? (
        <AuthImg
          src={resolvedSrc}
          alt={displayName}
          className="h-full w-full object-cover"
          onError={() => setHasError(true)}
        />
      ) : initials ? (
        <span>{initials}</span>
      ) : (
        <UserIcon className="h-4 w-4 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
      )}
    </div>
  );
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

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return '';
}

type SessionSortFilter = 'all' | 'active' | 'trusted' | 'unverified' | 'revoked';

interface DeviceSessionsPanelProps {
  mode: 'all' | 'person';
  sessions: GetDeviceSessionDto[];
  isLoading: boolean;
  hasRetrieved?: boolean;
  error: string | null;
  onRefresh: () => void;
  onRevokeSession: (sessionId: string) => Promise<boolean>;
  onAcceptSession?: (sessionId: string) => Promise<boolean>;
  allUsers?: GetPersonDto[];
  personIdNames?: GenericNames[];
  currentPersonId?: string | number | null;
  currentSessionId?: string | null;
  currentBrowserId?: string | null;
  currentUserImageUrl?: string | null;
  currentUserDisplayName?: string | null;
  currentUserUsername?: string | null;
  currentUserRoleName?: string | null;
}

export function DeviceSessionsPanel({
  mode,
  sessions,
  isLoading,
  hasRetrieved = false,
  error,
  onRefresh,
  onRevokeSession,
  onAcceptSession,
  allUsers = [],
  personIdNames = [],
  currentPersonId,
  currentSessionId,
  currentBrowserId,
  currentUserImageUrl,
  currentUserDisplayName,
  currentUserUsername,
  currentUserRoleName,
}: DeviceSessionsPanelProps) {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [sortFilter, setSortFilter] = React.useState<SessionSortFilter>('all');
  const [pendingActionMap, setPendingActionMap] = React.useState<Record<string, 'revoke' | 'accept'>>({});

  const resolvePersonInfo = React.useCallback(
    (personId: number): {
      personId: number;
      displayName: string;
      username?: string;
      roleName?: string;
      roleRank: number;
      imageUrl?: string | null;
      initials: string;
    } => {
      const matchedUser = allUsers.find(
        (u) =>
          u.id === personId ||
          Number((u as any).personId) === personId ||
          u.getUserDto?.personId === personId
      );
      if (matchedUser) {
        const fullName = `${matchedUser.getPersonDetailsDto?.firstName || ''} ${matchedUser.getPersonDetailsDto?.lastName || ''}`.trim();
        const displayName = fullName || matchedUser.getUserDto?.userName || `User #${personId}`;
        const roleRank = getRoleRank(matchedUser.getUserDto?.role, matchedUser.getUserDto?.roleName);
        return {
          personId,
          displayName,
          username: matchedUser.getUserDto?.userName,
          roleName: formatRoleLabel(matchedUser.getUserDto?.role, matchedUser.getUserDto?.roleName),
          roleRank,
          imageUrl: matchedUser.getPersonDetailsDto?.imageUrl || null,
          initials: computeInitials(displayName),
        };
      }

      const fallback = personIdNames.find((p) => p.id === personId);
      const isSelf =
        currentPersonId !== undefined &&
        currentPersonId !== null &&
        String(personId) === String(currentPersonId);

      if (isSelf && (currentUserDisplayName || currentUserUsername || currentUserImageUrl || currentUserRoleName)) {
        const displayName = currentUserDisplayName || currentUserUsername || fallback?.name || `User #${personId}`;
        const roleRank = getRoleRank(null, currentUserRoleName);
        return {
          personId,
          displayName,
          username: currentUserUsername || undefined,
          roleName: formatRoleLabel(null, currentUserRoleName),
          roleRank,
          imageUrl: currentUserImageUrl || fallback?.imageUrl || null,
          initials: computeInitials(displayName),
        };
      }

      if (fallback?.name) {
        return {
          personId,
          displayName: fallback.name,
          roleRank: 99,
          imageUrl: fallback.imageUrl || null,
          initials: computeInitials(fallback.name),
        };
      }

      if (mode === 'person' && (currentUserDisplayName || currentUserUsername || currentUserImageUrl || currentUserRoleName)) {
        const displayName = currentUserDisplayName || currentUserUsername || `User #${personId}`;
        const roleRank = getRoleRank(null, currentUserRoleName);
        return {
          personId,
          displayName,
          username: currentUserUsername || undefined,
          roleName: formatRoleLabel(null, currentUserRoleName),
          roleRank,
          imageUrl: currentUserImageUrl || null,
          initials: computeInitials(displayName),
        };
      }

      const displayName = `User #${personId}`;
      return {
        personId,
        displayName,
        roleRank: 99,
        imageUrl: null,
        initials: 'U',
      };
    },
    [allUsers, personIdNames, currentPersonId, currentUserDisplayName, currentUserUsername, currentUserRoleName, currentUserImageUrl, mode]
  );

  const sortedSessions = React.useMemo(() => {
    return [...(sessions || [])].sort((a, b) => {
      const personA = resolvePersonInfo(a.personId);
      const personB = resolvePersonInfo(b.personId);

      if (personA.roleRank !== personB.roleRank) {
        return personA.roleRank - personB.roleRank;
      }

      if (a.personId !== b.personId) {
        const nameCmp = personA.displayName.localeCompare(personB.displayName, undefined, {
          sensitivity: 'base',
        });
        if (nameCmp !== 0) return nameCmp;
        return a.personId - b.personId;
      }

      const aRevoked = a.isRevoked ? 1 : 0;
      const bRevoked = b.isRevoked ? 1 : 0;
      if (aRevoked !== bRevoked) return aRevoked - bRevoked;

      const aTime = new Date(a.lastSeen || a.createdAt || 0).getTime();
      const bTime = new Date(b.lastSeen || b.createdAt || 0).getTime();
      return bTime - aTime;
    });
  }, [sessions, resolvePersonInfo]);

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
      if (sortFilter === 'active' && s.isRevoked) return false;
      if (sortFilter === 'revoked' && !s.isRevoked) return false;
      if (sortFilter === 'trusted' && (!s.isTrusted || s.isRevoked)) return false;
      if (sortFilter === 'unverified' && (s.isTrusted || s.isRevoked)) return false;

      if (!q) return true;
      const person = resolvePersonInfo(s.personId);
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
        person.displayName,
        person.username,
        person.roleName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [sortedSessions, sortFilter, searchQuery, resolvePersonInfo]);

  const userSegments = React.useMemo(() => {
    const groups: Array<{
      personId: number;
      person: ReturnType<typeof resolvePersonInfo>;
      sessions: GetDeviceSessionDto[];
      activeCount: number;
    }> = [];
    const groupMap = new Map<number, (typeof groups)[number]>();

    for (const session of filteredSessions) {
      let group = groupMap.get(session.personId);
      if (!group) {
        group = {
          personId: session.personId,
          person: resolvePersonInfo(session.personId),
          sessions: [],
          activeCount: 0,
        };
        groupMap.set(session.personId, group);
        groups.push(group);
      }
      group.sessions.push(session);
      if (!session.isRevoked) {
        group.activeCount += 1;
      }
    }

    return groups;
  }, [filteredSessions, resolvePersonInfo]);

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

  const sortOptions: Array<{ id: SessionSortFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'active', label: 'Active', count: counts.active },
    { id: 'trusted', label: 'Trusted', count: counts.trusted },
    { id: 'unverified', label: 'Unverified', count: counts.unverified },
    { id: 'revoked', label: 'Revoked', count: counts.revoked },
  ];

  const activeSortOption = sortOptions.find((o) => o.id === sortFilter) || sortOptions[0];

  return (
    <div className={cn(mode === 'all' && 'bg-transparent')}>
      {/* Header: Title + Muted Active Count Badge, Subtext, then Search / Sort / Icon Refresh below towards the right */}
      <div
        className={cn(
          'flex flex-col gap-4 border-b border-slate-200 dark:border-zinc-800',
          mode === 'all' ? 'pb-5 pt-1' : 'p-6'
        )}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2.5">
              <Laptop className="h-5 w-5 text-primary shrink-0" />
              <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
                {mode === 'all' ? 'All Device Sessions' : 'Linked Devices'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {mode === 'all'
                ? 'Monitor signed-in devices across all users and trust or revoke credentials.'
                : 'Review devices linked to your account and trust or revoke any session.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Badge
              variant="secondary"
              className="h-8 px-4 rounded-full flex items-center gap-2 bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border-none font-bold text-[10px] uppercase tracking-wider tabular-nums shrink-0"
            >
              <Laptop className="h-3 w-3" />
              {counts.active} Active
            </Badge>
          </div>
        </div>

        {/* Search, Sort & Icon-Only Refresh aligned towards the right below the subtext */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2.5 w-full">
          <div className="relative w-full sm:w-80 md:w-96 lg:w-[440px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-zinc-400 pointer-events-none z-10" />
            <Input
              type="text"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                mode === 'all'
                  ? 'Search user, device, browser, OS, or IP...'
                  : 'Search device, browser, OS, or IP...'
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

          <div className="flex items-center justify-end gap-2.5 shrink-0">
            <div className="w-44">
              <Select
                value={sortFilter}
                onValueChange={(value) => setSortFilter((value || 'all') as SessionSortFilter)}
              >
                <SelectTrigger aria-label="Sort device sessions" className="h-9 text-xs font-medium">
                  <SelectValue>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-400" />
                      {activeSortOption.label} ({activeSortOption.count})
                    </span>
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {sortOptions.map((option) => (
                    <SelectItem key={option.id} value={option.id} className="text-xs tabular-nums">
                      {option.label} ({option.count})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {!hasRetrieved && !error && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={onRefresh}
                disabled={isLoading}
                aria-label="Refresh device sessions"
                title="Refresh device sessions"
                className="h-9 w-9 shrink-0"
              >
                <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Device Sessions Cards Grid (max 3 cards per row) */}
      <div className={cn(mode === 'all' ? 'pt-6 bg-transparent' : 'p-6')}>
        {isLoading && sortedSessions.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200 dark:border-zinc-800 p-4 space-y-4 animate-pulse"
              >
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-full bg-slate-200 dark:bg-zinc-800 shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-32 rounded bg-slate-200 dark:bg-zinc-800" />
                    <div className="h-3 w-24 rounded bg-slate-200 dark:bg-zinc-800" />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="h-3.5 w-48 rounded bg-slate-200 dark:bg-zinc-800" />
                  <div className="h-3 w-36 rounded bg-slate-200 dark:bg-zinc-800" />
                </div>
                <div className="h-8 w-full rounded bg-slate-200 dark:bg-zinc-800" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="py-10 text-center space-y-3">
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
          <div className="py-12 text-center space-y-2">
            <Laptop className="h-9 w-9 mx-auto text-slate-400 dark:text-zinc-500" />
            <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              No device sessions found
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {searchQuery || sortFilter !== 'all'
                ? 'Try clearing your search or switching the sort option.'
                : 'Signed-in browser and device sessions will appear here.'}
            </p>
          </div>
        ) : mode === 'all' ? (
          <div className="space-y-8">
            {userSegments.map((segment) => (
              <section key={`user-segment-${segment.personId}`} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-200/80 dark:border-zinc-800/80">
                  <div className="flex items-center gap-3 min-w-0">
                    <SessionUserAvatar
                      imageUrl={segment.person.imageUrl}
                      displayName={segment.person.displayName}
                      initials={segment.person.initials}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {segment.person.displayName}
                        </h3>
                        {segment.person.roleName && (
                          <Badge
                            variant="secondary"
                            className="h-5 px-2 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-none"
                          >
                            {segment.person.roleName}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                        {segment.person.username
                          ? `@${segment.person.username}`
                          : `Person #${segment.personId}`}
                      </p>
                    </div>
                  </div>

                  <Badge
                    variant="secondary"
                    className="h-7 px-3 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border-none font-bold text-[10px] uppercase tracking-wider tabular-nums shrink-0"
                  >
                    {segment.sessions.length} {segment.sessions.length === 1 ? 'Device' : 'Devices'}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {segment.sessions.map((session) => {
                    const person = segment.person;
                    const pendingAction = pendingActionMap[session.sessionId];
                    const isCurrentSession =
                      (currentSessionId && session.sessionId && session.sessionId === currentSessionId) ||
                      (currentBrowserId && session.browserId && session.browserId === currentBrowserId);

                    const isEffectivelyTrusted = Boolean(session.isTrusted && !session.isRevoked);
                    const showTrustButton =
                      !session.isTrusted &&
                      !session.isRevoked &&
                      Boolean(onAcceptSession);

                    const deviceTitle =
                      session.deviceName ||
                      session.deviceModel ||
                      `${session.browserName || 'Unknown Browser'} (${session.deviceType || 'Device'})`;

                    const browserLabel = [session.browserName, session.browserVersion]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <article
                        key={session.sessionId || session.id}
                        className={cn(
                          'flex flex-col justify-between gap-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-background/60 dark:bg-zinc-900/40 p-4 transition-all duration-200 ease-out hover:scale-[1.015] hover:shadow-lg hover:bg-slate-50/70 dark:hover:bg-zinc-900/70',
                          session.isRevoked && 'opacity-75'
                        )}
                      >
                        <div className="space-y-3.5 min-w-0">
                          {/* User Identity Row with Profile Picture + Device Type Icon */}
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <SessionUserAvatar
                                imageUrl={person.imageUrl}
                                displayName={person.displayName}
                                initials={person.initials}
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                                  {person.displayName}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                  {[
                                    person.username ? `@${person.username}` : null,
                                    person.roleName,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ') || `Person #${session.personId}`}
                                </div>
                              </div>
                            </div>

                            <div
                              className={cn(
                                'flex h-9 w-9 items-center justify-center rounded-lg border shrink-0',
                                session.isRevoked
                                  ? 'border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30 text-red-600 dark:text-red-400'
                                  : isEffectivelyTrusted
                                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                                  : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                              )}
                              title={`Device Type: ${session.deviceType || 'Unknown'}`}
                            >
                              <DeviceTypeIcon deviceType={session.deviceType} className="h-4 w-4" />
                            </div>
                          </div>

                          {/* Device Title & Hardware/Browser Specs */}
                          <div className="space-y-1 min-w-0 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                                {deviceTitle}
                              </h4>
                              {isCurrentSession && (
                                <span className="text-[11px] font-medium text-primary shrink-0">
                                  Current Session
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-600 dark:text-zinc-400">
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
                          </div>

                          {/* Status Indicators (Icons for IsTrusted & IsRevoked) + Location & Timestamps */}
                          <div className="space-y-1.5 text-xs">
                            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1.5 font-medium',
                                  isEffectivelyTrusted
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : session.isRevoked
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                )}
                              >
                                {isEffectivelyTrusted ? (
                                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                )}
                                {isEffectivelyTrusted ? 'Trusted' : session.isRevoked ? 'Not Trusted' : 'Unverified'}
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
                                  <CheckCircle2
                                    className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                {session.isRevoked ? 'Revoked' : 'Active'}
                              </span>
                            </div>

                            {(session.ipAddress || session.countryCode) && (
                              <div className="inline-flex items-center gap-1.5 text-slate-500 dark:text-zinc-400 font-mono tabular-nums truncate max-w-full">
                                <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {[session.ipAddress, session.countryCode].filter(Boolean).join(' · ')}
                                </span>
                              </div>
                            )}

                            <div className="flex items-start gap-1.5 text-slate-500 dark:text-zinc-400 tabular-nums">
                              <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>
                                Last seen {formatSessionTimestamp(session.lastSeen || session.createdAt)}
                                {session.isRevoked && session.revokedAt
                                  ? ` · Revoked ${formatSessionTimestamp(session.revokedAt)}`
                                  : ''}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Card Footer Actions: Green / Red Borders with Transparent Background */}
                        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-zinc-800/80">
                          {showTrustButton && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={Boolean(pendingAction)}
                              onClick={() => handleAcceptClick(session.sessionId)}
                              className="h-8 gap-1.5 text-xs bg-transparent dark:bg-transparent border-emerald-600 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 dark:hover:bg-emerald-500/15 hover:text-emerald-800 dark:hover:text-emerald-300"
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
                              variant="outline"
                              size="sm"
                              disabled={Boolean(pendingAction)}
                              onClick={() => handleRevokeClick(session.sessionId)}
                              className="h-8 gap-1.5 text-xs bg-transparent dark:bg-transparent border-red-600 dark:border-red-500 text-red-600 dark:text-red-400 hover:bg-red-500/10 dark:hover:bg-red-500/15 hover:text-red-700 dark:hover:text-red-300"
                            >
                              {pendingAction === 'revoke' ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Ban className="h-3.5 w-3.5" />
                              )}
                              Revoke Device
                            </Button>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                              Credentials Revoked
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredSessions.map((session) => {
              const person = resolvePersonInfo(session.personId);
              const pendingAction = pendingActionMap[session.sessionId];
              const isCurrentSession =
                (currentSessionId && session.sessionId && session.sessionId === currentSessionId) ||
                (currentBrowserId && session.browserId && session.browserId === currentBrowserId);

              // Once IsTrusted is true, the device is trusted unless IsRevoked is true.
              const isEffectivelyTrusted = Boolean(session.isTrusted && !session.isRevoked);

              // Do not show Trust Device button when IsTrusted is true (or when revoked).
              // Available for both Owner and regular user roles when !isTrusted && !isRevoked.
              const showTrustButton =
                !session.isTrusted &&
                !session.isRevoked &&
                Boolean(onAcceptSession);

              const deviceTitle =
                session.deviceName ||
                session.deviceModel ||
                `${session.browserName || 'Unknown Browser'} (${session.deviceType || 'Device'})`;

              const browserLabel = [session.browserName, session.browserVersion]
                .filter(Boolean)
                .join(' ');

              return (
                <article
                  key={session.sessionId || session.id}
                  className={cn(
                    'flex flex-col justify-between gap-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-background/60 dark:bg-zinc-900/40 p-4 transition-all duration-200 ease-out hover:scale-[1.015] hover:shadow-lg hover:bg-slate-50/70 dark:hover:bg-zinc-900/70',
                    session.isRevoked && 'opacity-75'
                  )}
                >
                  <div className="space-y-3.5 min-w-0">
                    {/* User Identity Row with Profile Picture + Device Type Icon */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SessionUserAvatar
                          imageUrl={person.imageUrl}
                          displayName={person.displayName}
                          initials={person.initials}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                            {person.displayName}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                            {[
                              person.username ? `@${person.username}` : null,
                              person.roleName,
                            ]
                              .filter(Boolean)
                              .join(' · ') || `Person #${session.personId}`}
                          </div>
                        </div>
                      </div>

                      <div
                        className={cn(
                          'flex h-9 w-9 items-center justify-center rounded-lg border shrink-0',
                          session.isRevoked
                            ? 'border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30 text-red-600 dark:text-red-400'
                            : isEffectivelyTrusted
                            ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                            : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                        )}
                        title={`Device Type: ${session.deviceType || 'Unknown'}`}
                      >
                        <DeviceTypeIcon deviceType={session.deviceType} className="h-4 w-4" />
                      </div>
                    </div>

                    {/* Device Title & Hardware/Browser Specs */}
                    <div className="space-y-1 min-w-0 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {deviceTitle}
                        </h3>
                        {isCurrentSession && (
                          <span className="text-[11px] font-medium text-primary shrink-0">
                            Current Session
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-600 dark:text-zinc-400">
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
                    </div>

                    {/* Status Indicators (Icons for IsTrusted & IsRevoked) + Location & Timestamps */}
                    <div className="space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 font-medium',
                            isEffectivelyTrusted
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : session.isRevoked
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          )}
                        >
                          {isEffectivelyTrusted ? (
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                          {isEffectivelyTrusted ? 'Trusted' : session.isRevoked ? 'Not Trusted' : 'Unverified'}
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
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          {session.isRevoked ? 'Revoked' : 'Active'}
                        </span>
                      </div>

                      {(session.ipAddress || session.countryCode) && (
                        <div className="inline-flex items-center gap-1.5 text-slate-500 dark:text-zinc-400 font-mono tabular-nums truncate max-w-full">
                          <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {[session.ipAddress, session.countryCode].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                      )}

                      <div className="flex items-start gap-1.5 text-slate-500 dark:text-zinc-400 tabular-nums">
                        <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          Last seen {formatSessionTimestamp(session.lastSeen || session.createdAt)}
                          {session.isRevoked && session.revokedAt
                            ? ` · Revoked ${formatSessionTimestamp(session.revokedAt)}`
                            : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Footer Actions: Green / Red Borders with Transparent Background */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-zinc-800/80">
                    {showTrustButton && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(pendingAction)}
                        onClick={() => handleAcceptClick(session.sessionId)}
                        className="h-8 gap-1.5 text-xs bg-transparent dark:bg-transparent border-emerald-600 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 dark:hover:bg-emerald-500/15 hover:text-emerald-800 dark:hover:text-emerald-300"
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
                        variant="outline"
                        size="sm"
                        disabled={Boolean(pendingAction)}
                        onClick={() => handleRevokeClick(session.sessionId)}
                        className="h-8 gap-1.5 text-xs bg-transparent dark:bg-transparent border-red-600 dark:border-red-500 text-red-600 dark:text-red-400 hover:bg-red-500/10 dark:hover:bg-red-500/15 hover:text-red-700 dark:hover:text-red-300"
                      >
                        {pendingAction === 'revoke' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Ban className="h-3.5 w-3.5" />
                        )}
                        Revoke Device
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        Credentials Revoked
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
