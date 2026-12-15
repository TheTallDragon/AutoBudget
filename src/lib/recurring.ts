import { addDays, addMonths, daysUntil, monthKeyOf } from './dates';
import type { Frequency, Recurring, Settings, Tx } from './types';

export const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Biweekly' },
  { value: 'yearly', label: 'Yearly' },
];

/** True for a real calendar day like 2026-12-14. */
export function isCalendarDay(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return false;
  }
  const [year, month, day] = iso.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return false;
  }
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
  );
}

/** First due day after `today` when the series starts on `start`, for example an entry date. */
export function firstDueAfter(start: string, frequency: Frequency, today: string): string {
  let next = advanceDate(start, frequency);
  let guard = 0;
  while (next <= today && guard < 600) {
    const after = advanceDate(next, frequency);
    if (after <= next) {
      break;
    }
    next = after;
    guard += 1;
  }
  return next;
}

/** The next `count` due days of an item, starting with `nextDate`. */
export function nextDates(
  item: Pick<Recurring, 'nextDate' | 'frequency'>,
  count = 2
): string[] {
  const dates: string[] = [];
  if (!isCalendarDay(item.nextDate)) {
    return dates;
  }
  let next = item.nextDate;
  for (let index = 0; index < count; index += 1) {
    dates.push(next);
    const after = advanceDate(next, item.frequency);
    if (after <= next) {
      break;
    }
    next = after;
  }
  return dates;
}

/** Due days of a recurring item that fall in the given month (YYYY-MM), soonest first. */
export function occurrencesInMonth(
  item: Pick<Recurring, 'nextDate' | 'frequency'>,
  month: string
): string[] {
  const dates: string[] = [];
  if (!isCalendarDay(item.nextDate)) {
    return dates;
  }
  let next = item.nextDate;
  let guard = 0;
  while (monthKeyOf(next) < month && guard < 600) {
    const after = advanceDate(next, item.frequency);
    if (after <= next) {
      return [];
    }
    next = after;
    guard += 1;
  }
  while (monthKeyOf(next) === month && guard < 600) {
    dates.push(next);
    const after = advanceDate(next, item.frequency);
    if (after <= next) {
      break;
    }
    next = after;
    guard += 1;
  }
  return dates;
}

/** Due days of a recurring item between `start` and `end`, both included, soonest first. */
export function occurrencesBetween(
  item: Pick<Recurring, 'nextDate' | 'frequency'>,
  start: string,
  end: string
): string[] {
  const dates: string[] = [];
  if (!isCalendarDay(item.nextDate) || !isCalendarDay(start) || !isCalendarDay(end) || start > end) {
    return dates;
  }
  let next = item.nextDate;
  let guard = 0;
  while (next < start && guard < 600) {
    const after = advanceDate(next, item.frequency);
    if (after <= next) {
      return dates;
    }
    next = after;
    guard += 1;
  }
  while (next <= end && guard < 600) {
    dates.push(next);
    const after = advanceDate(next, item.frequency);
    if (after <= next) {
      break;
    }
    next = after;
    guard += 1;
  }
  return dates;
}

/** Every planned recurring date between `start` and `end`, with totals for that range. */
export function plannedBetween(
  items: Recurring[],
  start: string,
  end: string
): {
  out: number;
  in: number;
  occurrences: { item: Recurring; date: string }[];
} {
  const occurrences: { item: Recurring; date: string }[] = [];
  let out = 0;
  let incoming = 0;
  for (const item of items) {
    for (const date of occurrencesBetween(item, start, end)) {
      occurrences.push({ item, date });
      if (item.type === 'expense') {
        out += item.amount;
      } else {
        incoming += item.amount;
      }
    }
  }
  occurrences.sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    return a.item.name < b.item.name ? -1 : 1;
  });
  return { out, in: incoming, occurrences };
}

/** Total planned recurring money out and in for one month (YYYY-MM). */
export function plannedInMonth(
  items: Recurring[],
  month: string
): { out: number; in: number } {
  let out = 0;
  let incoming = 0;
  for (const item of items) {
    const count = occurrencesInMonth(item, month).length;
    if (count === 0) {
      continue;
    }
    if (item.type === 'expense') {
      out += item.amount * count;
    } else {
      incoming += item.amount * count;
    }
  }
  return { out, in: incoming };
}

export function advanceDate(date: string, frequency: Recurring['frequency']): string {
  switch (frequency) {
    case 'weekly':
      return addDays(date, 7);
    case 'biweekly':
      return addDays(date, 14);
    case 'yearly':
      return addMonths(date, 12);
    default:
      return addMonths(date, 1);
  }
}

/** Short label for a payment frequency, for example "Biweekly". */
export function frequencyLabel(frequency: Recurring['frequency']): string {
  switch (frequency) {
    case 'weekly':
      return 'Weekly';
    case 'biweekly':
      return 'Biweekly';
    case 'yearly':
      return 'Yearly';
    default:
      return 'Monthly';
  }
}

/**
 * Due dates of a recurring item up to and including `today`, oldest first.
 * Every missed week or month gets one date. `nextDate` is the first due date after today.
 * A stored date that is not a real day gives no dates, so bad data cannot flood entries.
 */
export function dueDates(
  item: Pick<Recurring, 'nextDate' | 'frequency'>,
  today: string
): { dates: string[]; nextDate: string } {
  const dates: string[] = [];
  if (!isCalendarDay(item.nextDate) || !isCalendarDay(today)) {
    return { dates, nextDate: item.nextDate };
  }
  let next = item.nextDate;
  let guard = 0;
  while (next <= today && guard < 600) {
    const after = advanceDate(next, item.frequency);
    if (!isCalendarDay(after) || after <= next) {
      return { dates: [], nextDate: item.nextDate };
    }
    dates.push(next);
    next = after;
    guard += 1;
  }
  return { dates, nextDate: next };
}

/**
 * Split recurring items into the ones that must be logged up to `today` and the
 * updated list with next due dates moved on.
 */
export function planDueRecurring(
  items: Recurring[],
  today: string
): { recurring: Recurring[]; due: { item: Recurring; dates: string[] }[] } {
  const due: { item: Recurring; dates: string[] }[] = [];
  const recurring = items.map((item) => {
    const { dates, nextDate } = dueDates(item, today);
    if (dates.length === 0) {
      return item;
    }
    due.push({ item, dates });
    return { ...item, nextDate };
  });
  return { recurring, due };
}

/** Recurring items due in the next `days` days, soonest first. Past due items come first. */
export function upcoming(items: Recurring[], days = 30): Recurring[] {
  return items
    .filter((item) => daysUntil(item.nextDate) <= days)
    .sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1));
}

export function totalOf(items: Recurring[], type: Recurring['type']): number {
  return items
    .filter((item) => item.type === type)
    .reduce((sum, item) => sum + item.amount, 0);
}

/** Average cost of one payment in a month, in minor units. */
function monthlyShare(item: Recurring): number {
  switch (item.frequency) {
    case 'weekly':
      return (item.amount * 52) / 12;
    case 'biweekly':
      return (item.amount * 26) / 12;
    case 'yearly':
      return item.amount / 12;
    default:
      return item.amount;
  }
}

export function monthlyTotal(items: Recurring[]): { out: number; in: number } {
  const out = items
    .filter((item) => item.type === 'expense')
    .reduce((sum, item) => sum + monthlyShare(item), 0);
  const incoming = items
    .filter((item) => item.type === 'income')
    .reduce((sum, item) => sum + monthlyShare(item), 0);
  return { out: Math.round(out), in: Math.round(incoming) };
}

/** True when an entry is counted in the balance shown on Home. */
export function affectsBalance(
  tx: Pick<Tx, 'date' | 'createdAt'>,
  settings: Pick<Settings, 'balanceDate' | 'balanceAt'>
): boolean {
  if (!settings.balanceDate) {
    return true;
  }
  if (tx.date > settings.balanceDate) {
    return true;
  }
  return tx.date === settings.balanceDate && tx.createdAt > settings.balanceAt;
}

/**
 * Balance saved on `balanceDate`, changed by entries recorded after it was saved.
 * Older entries are already part of the number the user typed in.
 */
export function computeBalance(
  txs: Tx[],
  openingBalance: number,
  balanceDate: string,
  balanceAt: number
): number {
  return txs.reduce((total, tx) => {
    if (!affectsBalance(tx, { balanceDate, balanceAt })) {
      return total;
    }
    return total + (tx.type === 'income' ? tx.amount : -tx.amount);
  }, openingBalance);
}
