import * as React from 'react';
import { motion } from 'motion/react';
import * as FlagIcons from 'country-flag-icons/react/3x2';
import {
  Settings,
  Globe,
  Search,
  Trash2,
  Check,
  AlertCircle,
  X,
  GripVertical,
  ArrowRight,
  ShieldCheck,
  Laptop,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  CreateCountryDto,
  GenericNames,
  GetCountryDto,
  GetDeviceSessionDto,
  GetPersonDto,
} from '../types';
import {
  getKnownCountries,
  KnownCountry,
} from '../utils/countries';
import { DeviceSessionsPanel } from './DeviceSessionsPanel';

type SettingsSection = 'countries' | 'devices';

const FLAG_COMPONENTS = FlagIcons as unknown as Record<
  string,
  React.ComponentType<React.SVGProps<SVGSVGElement>>
>;

function CountryFlag({
  code,
  className,
}: {
  code?: string | null;
  className?: string;
}) {
  const normalized = (code || '').trim().toUpperCase().replace(/-/g, '_');
  const FlagSvg = normalized ? FLAG_COMPONENTS[normalized] : undefined;

  if (FlagSvg) {
    return (
      <FlagSvg
        aria-hidden="true"
        className={cn(
          'h-4 w-6 rounded-[2px] border border-slate-200 dark:border-zinc-700 object-cover shrink-0 shadow-[0_1px_2px_rgba(0,0,0,0.06)]',
          className
        )}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-4 w-6 items-center justify-center rounded-[2px] border border-slate-200 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 shrink-0',
        className
      )}
    >
      <Globe className="h-3 w-3" />
    </span>
  );
}

interface SettingsViewProps {
  countries: GetCountryDto[];
  isLoadingCountries: boolean;
  countriesError: string | null;
  onAddCountry: (dto: CreateCountryDto) => Promise<boolean>;
  onRemoveCountry: (country: GetCountryDto) => Promise<boolean>;
  onRequestAuth: (action: () => void) => void;
  deviceSessions: GetDeviceSessionDto[];
  isLoadingDevices: boolean;
  hasLoadedDevices?: boolean;
  devicesError: string | null;
  onRefreshDevices: () => void;
  onRevokeDeviceSession: (sessionId: string) => Promise<boolean>;
  onAcceptDeviceSession?: (sessionId: string) => Promise<boolean>;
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

export function SettingsView({
  countries,
  isLoadingCountries,
  countriesError,
  onAddCountry,
  onRemoveCountry,
  onRequestAuth,
  deviceSessions,
  isLoadingDevices,
  hasLoadedDevices = false,
  devicesError,
  onRefreshDevices,
  onRevokeDeviceSession,
  onAcceptDeviceSession,
  allUsers = [],
  personIdNames = [],
  currentPersonId,
  currentSessionId,
  currentBrowserId,
  currentUserImageUrl,
  currentUserDisplayName,
  currentUserUsername,
  currentUserRoleName,
}: SettingsViewProps) {
  const [activeSection, setActiveSection] = React.useState<SettingsSection>('countries');

  // Countries state
  const [allCountriesSearch, setAllCountriesSearch] = React.useState('');
  const [draggedCountry, setDraggedCountry] = React.useState<KnownCountry | null>(null);
  const [isDropTargetActive, setIsDropTargetActive] = React.useState(false);
  const [pendingAddCountry, setPendingAddCountry] = React.useState<KnownCountry | null>(null);
  const [pendingRemoveCountry, setPendingRemoveCountry] = React.useState<GetCountryDto | null>(null);

  const allKnownCountries = React.useMemo(() => getKnownCountries(), []);

  const configuredCountryCodes = React.useMemo(() => {
    const codes = new Set<string>();
    (countries || []).forEach((c) => {
      if (c.countryCode) codes.add(c.countryCode.trim().toUpperCase());
    });
    return codes;
  }, [countries]);

  const configuredCountryNames = React.useMemo(() => {
    const names = new Set<string>();
    (countries || []).forEach((c) => {
      if (c.countryName) names.add(c.countryName.trim().toLowerCase());
    });
    return names;
  }, [countries]);

  // All countries NOT already in the allowed countries list
  const availableKnownCountries = React.useMemo(() => {
    return allKnownCountries.filter((c) => {
      const codeExists = configuredCountryCodes.has(c.countryCode.trim().toUpperCase());
      const nameExists = configuredCountryNames.has(c.countryName.trim().toLowerCase());
      return !codeExists && !nameExists;
    });
  }, [allKnownCountries, configuredCountryCodes, configuredCountryNames]);

  const filteredAvailableCountries = React.useMemo(() => {
    const q = allCountriesSearch.trim().toLowerCase();
    if (!q) return availableKnownCountries;
    return availableKnownCountries.filter(
      (c) =>
        c.countryName.toLowerCase().includes(q) ||
        c.countryCode.toLowerCase().includes(q)
    );
  }, [availableKnownCountries, allCountriesSearch]);

  const configuredCountriesSorted = React.useMemo(() => {
    return [...(countries || [])].sort((a, b) =>
      (a.countryName || '').localeCompare(b.countryName || '')
    );
  }, [countries]);

  // Drag-and-drop handlers
  const handleDragStartCountry = (
    e: React.DragEvent<HTMLDivElement>,
    country: KnownCountry
  ) => {
    setDraggedCountry(country);
    try {
      e.dataTransfer.setData('application/json', JSON.stringify(country));
      e.dataTransfer.setData('text/plain', country.countryCode);
      e.dataTransfer.effectAllowed = 'copyMove';
    } catch {
      // fallback relies on React state draggedCountry
    }
  };

  const handleDragEndCountry = () => {
    setDraggedCountry(null);
    setIsDropTargetActive(false);
  };

  const handleAllowedDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'copy';
    } catch {
      // ignore in restricted environments
    }
    if (!isDropTargetActive) {
      setIsDropTargetActive(true);
    }
  };

  const handleAllowedDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDropTargetActive(true);
  };

  const handleAllowedDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    const related = e.relatedTarget as Node | null;
    if (!related || !e.currentTarget.contains(related)) {
      setIsDropTargetActive(false);
    }
  };

  const handleAllowedDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDropTargetActive(false);

    let dropped: KnownCountry | null = draggedCountry;
    if (!dropped) {
      try {
        const rawJson = e.dataTransfer.getData('application/json');
        if (rawJson) {
          const parsed = JSON.parse(rawJson);
          if (parsed?.countryName && parsed?.countryCode) {
            dropped = {
              countryName: String(parsed.countryName),
              countryCode: String(parsed.countryCode).toUpperCase(),
            };
          }
        }
      } catch {
        // ignore invalid payload
      }
    }

    setDraggedCountry(null);
    if (!dropped) return;

    const alreadyAllowed =
      configuredCountryCodes.has(dropped.countryCode.trim().toUpperCase()) ||
      configuredCountryNames.has(dropped.countryName.trim().toLowerCase());
    if (alreadyAllowed) return;

    setPendingAddCountry(dropped);
  };

  const handleContinueAddCountry = () => {
    const target = pendingAddCountry;
    if (!target) return;
    setPendingAddCountry(null);
    onRequestAuth(() => {
      void onAddCountry({
        countryName: target.countryName,
        countryCode: target.countryCode,
      });
    });
  };

  const handleContinueRemoveCountry = () => {
    const target = pendingRemoveCountry;
    if (!target) return;
    setPendingRemoveCountry(null);
    onRequestAuth(() => {
      void onRemoveCountry(target);
    });
  };

  const activeDevicesCount = React.useMemo(
    () => (deviceSessions || []).filter((d) => !d.isRevoked).length,
    [deviceSessions]
  );

  const settingsSections: Array<{
    id: SettingsSection;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    count: number;
  }> = [
    {
      id: 'countries',
      label: 'Countries',
      description: 'Allowed countries & ISO codes',
      icon: Globe,
      count: countries.length,
    },
    {
      id: 'devices',
      label: 'Devices',
      description: 'Signed-in sessions & access',
      icon: Laptop,
      count: activeDevicesCount,
    },
  ];

  return (
    <motion.div
      key="settings"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-6"
    >
      {/* Page Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <Settings className="h-7 w-7 text-primary shrink-0" />
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-100">
              Settings
            </h1>
          </div>
          <p className="text-sm text-slate-500 dark:text-zinc-400">
            Configure allowed regional countries and monitor user device sessions.
          </p>
        </div>

        <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
          <Badge
            variant="secondary"
            className="h-7 px-3 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border-none font-bold text-[10px] uppercase tracking-wider tabular-nums shrink-0"
          >
            {countries.length} Allowed
          </Badge>
          <Badge
            variant="secondary"
            className="h-7 px-3 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border-none font-bold text-[10px] uppercase tracking-wider tabular-nums shrink-0"
          >
            {activeDevicesCount} Active
          </Badge>
        </div>
      </div>

      {/* Two-Column Settings Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 items-start">
        {/* Settings Items Navigation */}
        <nav
          aria-label="Settings sections"
          className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-card p-2 space-y-1"
        >
          {settingsSections.map((section) => {
            const isActive = activeSection === section.id;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => setActiveSection(section.id)}
                className={cn(
                  'w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer',
                  isActive
                    ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-900 hover:text-slate-900 dark:hover:text-zinc-100'
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <section.icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      isActive ? 'text-primary' : 'text-slate-400 dark:text-zinc-500'
                    )}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{section.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                      {section.description}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                  {section.count}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Active Settings Section Surface */}
        <section
          className={cn(
            activeSection === 'devices'
              ? 'bg-transparent border-0 rounded-none'
              : 'rounded-xl border border-slate-200 dark:border-zinc-800 bg-card overflow-hidden'
          )}
        >
          {activeSection === 'devices' ? (
            <DeviceSessionsPanel
              mode="all"
              sessions={deviceSessions}
              isLoading={isLoadingDevices}
              hasRetrieved={hasLoadedDevices}
              error={devicesError}
              onRefresh={onRefreshDevices}
              onRevokeSession={onRevokeDeviceSession}
              onAcceptSession={onAcceptDeviceSession}
              allUsers={allUsers}
              personIdNames={personIdNames}
              currentPersonId={currentPersonId}
              currentSessionId={currentSessionId}
              currentBrowserId={currentBrowserId}
              currentUserImageUrl={currentUserImageUrl}
              currentUserDisplayName={currentUserDisplayName}
              currentUserUsername={currentUserUsername}
              currentUserRoleName={currentUserRoleName}
            />
          ) : (
            <div>
            {/* Section Header with Global Icon and Drag Note */}
            <div className="flex flex-col gap-3 p-6 border-b border-slate-200 dark:border-zinc-800">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2.5">
                  <Globe className="h-5 w-5 text-primary shrink-0" />
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
                    Countries
                  </h2>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                  <span>{availableKnownCountries.length} available</span>
                  <Badge
                    variant="secondary"
                    className="h-7 px-3 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border-none font-bold text-[10px] uppercase tracking-wider tabular-nums shrink-0"
                  >
                    {countries.length} allowed
                  </Badge>
                </div>
              </div>

              {/* Drag-to-add Note */}
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 px-3.5 py-2.5 text-xs text-slate-600 dark:text-zinc-300">
                <GripVertical className="h-4 w-4 text-slate-400 dark:text-zinc-500 shrink-0" />
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-zinc-100">Note:</strong> Drag any country from the All Countries list on the left and drop it into the Allowed Countries list on the right to add it. Hover over an allowed country to delete it.
                </span>
              </div>
            </div>

            {/* Split Countries Container: Left = All Countries, Right = Allowed Countries */}
            <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-zinc-800">
              {/* Left Column: All Countries (excluding allowed countries) */}
              <div className="flex flex-col min-w-0">
                {/* Search bar at top of All Countries list */}
                <div className="p-4 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/40 dark:bg-zinc-900/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-zinc-300 truncate">
                      All Countries
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                      {filteredAvailableCountries.length} of {availableKnownCountries.length}
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-zinc-400 pointer-events-none z-10" />
                    <Input
                      type="text"
                      autoComplete="off"
                      value={allCountriesSearch}
                      onChange={(e) => setAllCountriesSearch(e.target.value)}
                      placeholder="Search all countries..."
                      className="pl-9 pr-8 h-9 text-sm bg-transparent"
                    />
                    {allCountriesSearch && (
                      <button
                        type="button"
                        onClick={() => setAllCountriesSearch('')}
                        aria-label="Clear country search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Draggable All Countries List */}
                <div className="max-h-[480px] overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {filteredAvailableCountries.length === 0 ? (
                    <div className="p-10 text-center space-y-2">
                      <Globe className="h-7 w-7 mx-auto text-slate-400 dark:text-zinc-500" />
                      <p className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        {allCountriesSearch
                          ? `No available countries match "${allCountriesSearch}"`
                          : 'All known countries have been added'}
                      </p>
                      {allCountriesSearch && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setAllCountriesSearch('')}
                        >
                          Clear search
                        </Button>
                      )}
                    </div>
                  ) : (
                    filteredAvailableCountries.map((country) => {
                      const isDraggingThis = draggedCountry?.countryCode === country.countryCode;
                      return (
                        <div
                          key={country.countryCode}
                          draggable
                          onDragStart={(e) => handleDragStartCountry(e, country)}
                          onDragEnd={handleDragEndCountry}
                          title="Drag to Allowed Countries on the right to add"
                          className={cn(
                            'group flex items-center justify-between gap-3 px-4 py-2.5 text-sm select-none cursor-grab active:cursor-grabbing transition-colors',
                            isDraggingThis
                              ? 'bg-primary/10 opacity-60'
                              : 'hover:bg-slate-50/90 dark:hover:bg-zinc-900/60'
                          )}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <GripVertical className="h-4 w-4 text-slate-300 group-hover:text-slate-500 dark:text-zinc-600 dark:group-hover:text-zinc-400 shrink-0 transition-colors" />
                            <CountryFlag code={country.countryCode} />
                            <span className="truncate font-medium text-slate-900 dark:text-zinc-100">
                              {country.countryName}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-zinc-500 opacity-0 group-hover:opacity-100 transition-opacity">
                              Drag
                              <ArrowRight className="h-3 w-3" />
                            </span>
                            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                              {country.countryCode}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Column: Allowed Countries (Drop Zone) */}
              <div
                onDragOver={handleAllowedDragOver}
                onDragEnter={handleAllowedDragEnter}
                onDragLeave={handleAllowedDragLeave}
                onDrop={handleAllowedDrop}
                className={cn(
                  'flex flex-col min-w-0 transition-colors',
                  isDropTargetActive && 'bg-emerald-50/60 dark:bg-emerald-950/20'
                )}
              >
                {/* Right Column Header */}
                <div className="p-4 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/40 dark:bg-zinc-900/30 flex items-center justify-between gap-2 min-h-[89px]">
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-zinc-300">
                      Allowed Countries
                    </span>
                    {draggedCountry && (
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        Drop &quot;{draggedCountry.countryName}&quot; here to add
                      </p>
                    )}
                  </div>

                  <Badge
                    variant="secondary"
                    className="h-7 px-3 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border-none font-bold text-[10px] uppercase tracking-wider tabular-nums shrink-0"
                  >
                    {configuredCountriesSorted.length} allowed
                  </Badge>
                </div>

                {/* Drop Target Cue Banner while Dragging */}
                {draggedCountry && (
                  <div
                    className={cn(
                      'mx-4 mt-3 rounded-lg border-2 border-dashed px-3.5 py-2.5 text-center text-xs font-medium transition-colors',
                      isDropTargetActive
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-slate-300 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-900/40 dark:text-zinc-300'
                    )}
                  >
                    Release to add {draggedCountry.countryName} ({draggedCountry.countryCode})
                  </div>
                )}

                {/* Allowed Countries List */}
                <div
                  className={cn(
                    'max-h-[480px] flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/80',
                    draggedCountry && isDropTargetActive && 'ring-2 ring-inset ring-emerald-500/40'
                  )}
                >
                  {isLoadingCountries ? (
                    <div className="divide-y divide-slate-200 dark:divide-zinc-800">
                      {Array.from({ length: 5 }).map((_, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between px-4 py-3 animate-pulse"
                        >
                          <div className="flex items-center gap-3">
                            <div className="h-5 w-5 rounded-full bg-slate-200 dark:bg-zinc-800" />
                            <div className="h-4 w-6 rounded bg-slate-200 dark:bg-zinc-800" />
                            <div className="h-4 w-36 rounded bg-slate-200 dark:bg-zinc-800" />
                          </div>
                          <div className="h-4 w-12 rounded bg-slate-200 dark:bg-zinc-800" />
                        </div>
                      ))}
                    </div>
                  ) : countriesError ? (
                    <div className="p-10 flex flex-col items-center justify-center text-center gap-2.5">
                      <AlertCircle className="h-8 w-8 text-red-500" />
                      <p className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        Unable to load countries
                      </p>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-xs">
                        {countriesError}
                      </p>
                    </div>
                  ) : configuredCountriesSorted.length === 0 ? (
                    <div className="p-12 flex flex-col items-center justify-center text-center gap-3">
                      <Globe className="h-9 w-9 text-slate-400 dark:text-zinc-500" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                          No allowed countries
                        </p>
                        <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-xs">
                          Drag a country from the All Countries list on the left and drop it here to add it.
                        </p>
                      </div>
                    </div>
                  ) : (
                    configuredCountriesSorted.map((country) => (
                      <div
                        key={country.id || `${country.countryCode}-${country.countryName}`}
                        className="group flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-slate-50/90 dark:hover:bg-zinc-900/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {/* Circular green badge with white check icon for backend country */}
                          <span
                            title="Allowed country"
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white shrink-0"
                          >
                            <Check className="h-3 w-3 stroke-[2.75]" />
                          </span>
                          <CountryFlag code={country.countryCode} />
                          <span className="truncate font-medium text-slate-900 dark:text-zinc-100">
                            {country.countryName}
                          </span>
                          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                            {country.countryCode}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPendingRemoveCountry(country)}
                            aria-label={`Delete ${country.countryName}`}
                            title={`Delete ${country.countryName}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:text-zinc-500 dark:hover:text-red-400 dark:hover:bg-red-950/40 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
            </div>
          )}
        </section>
      </div>

      {/* Add Country Confirmation Modal (opens on drop, leads to Auth Modal on Continue) */}
      <Dialog
        open={Boolean(pendingAddCountry)}
        onOpenChange={(open) => {
          if (!open) setPendingAddCountry(null);
        }}
      >
        <DialogContent className="sm:max-w-[440px] p-6 bg-card border border-slate-200 dark:border-zinc-800 rounded-2xl">
          <DialogHeader className="text-left space-y-2">
            <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-zinc-100">
              <ShieldCheck className="h-5 w-5 text-primary shrink-0" />
              Confirm Add Country
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400">
              You are about to add this country to the allowed countries list. Click Continue to authorize this change.
            </DialogDescription>
          </DialogHeader>

          {pendingAddCountry && (
            <div className="my-2 flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <CountryFlag code={pendingAddCountry.countryCode} />
                <span className="font-semibold text-sm text-slate-900 dark:text-zinc-100 truncate">
                  {pendingAddCountry.countryName}
                </span>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                {pendingAddCountry.countryCode}
              </span>
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button type="button" onClick={handleContinueAddCountry}>
              Continue
              <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove Country Confirmation Modal (leads to Auth Modal on Continue) */}
      <Dialog
        open={Boolean(pendingRemoveCountry)}
        onOpenChange={(open) => {
          if (!open) setPendingRemoveCountry(null);
        }}
      >
        <DialogContent className="sm:max-w-[440px] p-6 bg-card border border-slate-200 dark:border-zinc-800 rounded-2xl">
          <DialogHeader className="text-left space-y-2">
            <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-zinc-100">
              <Trash2 className="h-5 w-5 text-red-500 shrink-0" />
              Confirm Remove Country
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400">
              You are about to remove this country from the allowed countries list. Click Continue to authorize this change.
            </DialogDescription>
          </DialogHeader>

          {pendingRemoveCountry && (
            <div className="my-2 flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <CountryFlag code={pendingRemoveCountry.countryCode} />
                <span className="font-semibold text-sm text-slate-900 dark:text-zinc-100 truncate">
                  {pendingRemoveCountry.countryName}
                </span>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                {pendingRemoveCountry.countryCode}
              </span>
            </div>
          )}

          <DialogFooter className="pt-2 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingRemoveCountry(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleContinueRemoveCountry}
            >
              Continue
              <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
