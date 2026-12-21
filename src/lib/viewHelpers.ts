import { getLocalParts, getTimezoneOffsetLabel } from './date.ts';
import type {
  Occurrence,
  PendingImpact,
  PendingItem,
  TimezoneId,
} from '../types/shift.ts';

export interface OccurrenceDateGroup {
  dateKey: string;
  dateLabel: string;
  offsetLabel: string;
  isPostMidnightGroup: boolean;
  items: Occurrence[];
}

const IMPACT_RANK: Record<PendingImpact, number> = {
  alto: 0,
  medio: 1,
  baixo: 2,
};

/**
 * Sorts open/operational pending items prioritizing high impact first, then earliest deadline.
 */
export function sortPendingByPriority(items: PendingItem[]): PendingItem[] {
  return items.slice().sort((a, b) => {
    const rankDiff = IMPACT_RANK[a.impact] - IMPACT_RANK[b.impact];
    if (rankDiff !== 0) return rankDiff;
    const deadlineDiff = a.deadlineIso.localeCompare(b.deadlineIso);
    if (deadlineDiff !== 0) return deadlineDiff;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Groups occurrences by their real calendar date in the explicit timezone while preserving order.
 */
export function groupOccurrencesByDate(
  occurrences: Occurrence[],
  timezone: TimezoneId,
  order: 'asc' | 'desc' = 'asc',
): OccurrenceDateGroup[] {
  const sorted = occurrences
    .slice()
    .sort((a, b) =>
      order === 'asc'
        ? a.occurredAtIso.localeCompare(b.occurredAtIso)
        : b.occurredAtIso.localeCompare(a.occurredAtIso),
    );

  const groups: OccurrenceDateGroup[] = [];
  for (const occ of sorted) {
    const tz = occ.timezone || timezone;
    const parts = getLocalParts(occ.occurredAtIso, tz);
    const offsetLabel = getTimezoneOffsetLabel(tz);
    let last = groups[groups.length - 1];
    if (!last || last.dateKey !== parts.dateKey) {
      last = {
        dateKey: parts.dateKey,
        dateLabel: parts.fullDate,
        offsetLabel,
        isPostMidnightGroup: occ.afterMidnight,
        items: [],
      };
      groups.push(last);
    } else if (occ.afterMidnight) {
      last.isPostMidnightGroup = true;
    }
    last.items.push(occ);
  }
  return groups;
}

/** Returns true when keyboard focus is inside a text input/editor or modal so shortcuts never hijack typing. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[role="dialog"]'));
}
