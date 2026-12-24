/**
 * Parses backend timestamps strictly as UTC when no timezone suffix is present.
 */
export function parseUtcTimestamp(dateInput?: string | Date | number | null): number {
  if (dateInput === null || dateInput === undefined || dateInput === '') return NaN;
  if (typeof dateInput === 'number') return dateInput;
  if (dateInput instanceof Date) return dateInput.getTime();

  let str = String(dateInput).trim();
  if (!str) return NaN;

  const hasTimezone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(str);
  if (!hasTimezone) {
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(str)) {
      str = `${str.replace(' ', 'T')}Z`;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      str = `${str}T00:00:00Z`;
    }
  }

  return new Date(str).getTime();
}

export function parseUtcTimestampOrNow(dateInput?: string | Date | number | null): number {
  const ms = parseUtcTimestamp(dateInput);
  return Number.isNaN(ms) ? Date.now() : ms;
}

export function toUtcDate(dateInput?: string | Date | number | null): Date {
  return new Date(parseUtcTimestamp(dateInput));
}

export function formatUtcRelativeTime(dateInput?: string | Date | number | null): string {
  if (dateInput === null || dateInput === undefined || dateInput === '') return '';
  const ms = parseUtcTimestamp(dateInput);
  if (Number.isNaN(ms)) return String(dateInput);

  const diffInSeconds = Math.floor((Date.now() - ms) / 1000);
  if (diffInSeconds < 5) {
    return 'just now';
  }
  if (diffInSeconds < 60) {
    return `${diffInSeconds}s ago`;
  }
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) {
    return `${diffInMinutes} ${diffInMinutes === 1 ? 'min' : 'mins'} ago`;
  }
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) {
    return `${diffInHours} ${diffInHours === 1 ? 'hr' : 'hrs'} ago`;
  }
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 30) {
    return `${diffInDays} ${diffInDays === 1 ? 'day' : 'days'} ago`;
  }
  const diffInMonths = Math.floor(diffInDays / 30);
  if (diffInMonths < 12) {
    return `${diffInMonths} ${diffInMonths === 1 ? 'month' : 'months'} ago`;
  }
  const diffInYears = Math.floor(diffInDays / 365);
  return `${diffInYears} ${diffInYears === 1 ? 'year' : 'years'} ago`;
}

export function formatUtcClock(dateInput?: string | Date | number | null, includeSeconds = false): string {
  if (dateInput === null || dateInput === undefined || dateInput === '') return '';
  const ms = parseUtcTimestamp(dateInput);
  if (Number.isNaN(ms)) return '';
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: false,
    timeZone: 'UTC',
  });
}

export function formatUtcDateTime(dateInput?: string | Date | number | null): string {
  if (dateInput === null || dateInput === undefined || dateInput === '') return '';
  const ms = parseUtcTimestamp(dateInput);
  if (Number.isNaN(ms)) return '';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
}

export function formatUtcDate(dateInput?: string | Date | number | null, includeYear = true): string {
  if (dateInput === null || dateInput === undefined || dateInput === '') return '';
  const ms = parseUtcTimestamp(dateInput);
  if (Number.isNaN(ms)) return '';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

