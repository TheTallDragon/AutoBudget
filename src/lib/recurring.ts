import { addDays, addMonths, daysUntil } from './dates';
import type { Recurring, Settings, Tx } from './types';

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
