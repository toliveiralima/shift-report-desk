import { TIMEZONE_OPTIONS, type TimezoneId } from '../types/shift.ts';

export function getTimezoneOffsetLabel(timezone: TimezoneId): string {
  const match = TIMEZONE_OPTIONS.find((t) => t.id === timezone);
  return match ? match.shortOffset : 'UTC-3';
}

export function getTimezoneOffsetString(timezone: TimezoneId): string {
  switch (timezone) {
    case 'America/Sao_Paulo':
      return '-03:00';
    case 'America/Manaus':
      return '-04:00';
    case 'UTC':
      return '+00:00';
  }
}

export function getTimezoneDisplayLabel(timezone: TimezoneId): string {
  const match = TIMEZONE_OPTIONS.find((t) => t.id === timezone);
  return match ? match.label : 'America/Sao_Paulo (UTC-3)';
}

/** Extracts YYYY-MM-DD and HH:mm parts in the explicit target timezone. */
export function getLocalParts(
  iso: string,
  timezone: TimezoneId,
): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  dateKey: string;
  shortDate: string;
  fullDate: string;
  time: string;
} {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return {
      year: '0000',
      month: '00',
      day: '00',
      hour: '00',
      minute: '00',
      dateKey: '0000-00-00',
      shortDate: '--/--',
      fullDate: '--/--/----',
      time: '--:--',
    };
  }

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const pick = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? '00';

  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  let hour = pick('hour');
  if (hour === '24') hour = '00';
  const minute = pick('minute');

  return {
    year,
    month,
    day,
    hour,
    minute,
    dateKey: `${year}-${month}-${day}`,
    shortDate: `${day}/${month}`,
    fullDate: `${day}/${month}/${year}`,
    time: `${hour}:${minute}`,
  };
}

/** Formats an ISO instant as "DD/MM/YYYY HH:mm (UTC-3)" or "DD/MM · HH:mm (UTC-3)". */
export function formatTimestamp(
  iso: string,
  timezone: TimezoneId,
  variant: 'full' | 'compact' | 'short' = 'full',
): string {
  const p = getLocalParts(iso, timezone);
  const offset = getTimezoneOffsetLabel(timezone);
  if (variant === 'compact') {
    return `${p.shortDate} · ${p.time} (${offset})`;
  }
  if (variant === 'short') {
    return `${p.shortDate} ${p.time}`;
  }
  return `${p.fullDate} ${p.time} (${offset})`;
}

/** Formats a shift range unambiguously, showing both dates when crossing midnight. */
export function formatShiftRange(
  startIso: string,
  endIso: string,
  timezone: TimezoneId,
  compact = false,
): string {
  const start = getLocalParts(startIso, timezone);
  const end = getLocalParts(endIso, timezone);
  const offset = getTimezoneOffsetLabel(timezone);
  if (compact) {
    return `${start.shortDate} ${start.time} → ${end.shortDate} ${end.time} (${offset})`;
  }
  return `${start.fullDate} ${start.time} → ${end.fullDate} ${end.time} (${offset})`;
}

/** Checks whether a shift spans across calendar midnight in the given timezone. */
export function doesCrossMidnight(
  startIso: string,
  endIso: string,
  timezone: TimezoneId,
): boolean {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return false;
  }
  const startDate = getLocalParts(startIso, timezone).dateKey;
  const endDate = getLocalParts(endIso, timezone).dateKey;
  return startDate !== endDate;
}

/** Checks whether an occurrence timestamp fell on a subsequent calendar day than shift start. */
export function isAfterMidnightInShift(
  occurredAtIso: string,
  shiftStartIso: string,
  timezone: TimezoneId,
): boolean {
  const occDate = getLocalParts(occurredAtIso, timezone).dateKey;
  const startDate = getLocalParts(shiftStartIso, timezone).dateKey;
  return occDate > startDate;
}

/** Converts an ISO instant to HTML datetime-local input value in explicit timezone. */
export function toDatetimeLocalValue(iso: string, timezone: TimezoneId): string {
  const p = getLocalParts(iso, timezone);
  if (p.year === '0000') return '';
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Converts a datetime-local string ("YYYY-MM-DDTHH:mm") interpreted in explicit timezone to ISO UTC. */
export function fromDatetimeLocalValue(
  localValue: string,
  timezone: TimezoneId,
): string | null {
  const trimmed = localValue.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const offset = getTimezoneOffsetString(timezone);
  const candidate = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00${offset}`;
  const date = new Date(candidate);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/** Parses Brazilian deadline format "DD/MM/YYYY HH:mm" or datetime-local string in timezone. */
export function parseDeadlineInput(
  input: string,
  timezone: TimezoneId,
): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // ISO datetime-local
  const isoLocal = fromDatetimeLocalValue(trimmed, timezone);
  if (isoLocal) return isoLocal;

  // Brazilian DD/MM/YYYY HH:mm
  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/.exec(trimmed);
  if (brMatch) {
    const [, dd, mm, yyyy, hh, min] = brMatch;
    return fromDatetimeLocalValue(`${yyyy}-${mm}-${dd}T${hh}:${min}`, timezone);
  }

  return null;
}

export function formatDeadlineInput(iso: string, timezone: TimezoneId): string {
  const p = getLocalParts(iso, timezone);
  if (p.year === '0000') return '';
  return `${p.fullDate} ${p.time}`;
}

export function isDeadlineOverdue(
  deadlineIso: string,
  referenceIso: string = new Date().toISOString(),
): boolean {
  const d = new Date(deadlineIso).getTime();
  const r = new Date(referenceIso).getTime();
  if (Number.isNaN(d) || Number.isNaN(r)) return false;
  return d < r;
}

/** Adds days to a local date key "YYYY-MM-DD" without DST drift. */
export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}
