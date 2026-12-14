import { addDays, addMonths, daysUntil } from './dates';
import type { Recurring, Tx } from './types';

export function advanceDate(date: string, frequency: Recurring['frequency']): string {
  return frequency === 'weekly' ? addDays(date, 7) : addMonths(date, 1);
}

/**
 * Due dates of a recurring item up to and including `today`, oldest first.
 * Every missed week or month gets one date. `nextDate` is the first due date after today.
 */
export function dueDates(
  item: Pick<Recurring, 'nextDate' | 'frequency'>,
  today: string
): { dates: string[]; nextDate: string } {
  const dates: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(item.nextDate)) {
    return { dates, nextDate: item.nextDate };
  }
  let next = item.nextDate;
  let guard = 0;
  while (next <= today && guard < 600) {
    dates.push(next);
    next = advanceDate(next, item.frequency);
    guard += 1;
  }
  return { dates, nextDate: next };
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

export function monthlyTotal(items: Recurring[]): { out: number; in: number } {
  const out = items
    .filter((item) => item.type === 'expense')
    .reduce((sum, item) => sum + (item.frequency === 'weekly' ? item.amount * 4 : item.amount), 0);
  const incoming = items
    .filter((item) => item.type === 'income')
    .reduce((sum, item) => sum + (item.frequency === 'weekly' ? item.amount * 4 : item.amount), 0);
  return { out, in: incoming };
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
    const signed = tx.type === 'income' ? tx.amount : -tx.amount;
    if (!balanceDate) {
      return total + signed;
    }
    if (tx.date > balanceDate) {
      return total + signed;
    }
    if (tx.date === balanceDate && tx.createdAt > balanceAt) {
      return total + signed;
    }
    return total;
  }, openingBalance);
}
