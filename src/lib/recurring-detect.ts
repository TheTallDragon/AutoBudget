import { dateFromISO, todayISO } from './dates';
import { guessCategory, type PreviewRow } from './import';
import { advanceDate } from './recurring';
import type { Frequency, Recurring, Tx, TxType } from './types';

export type RecurringCandidate = {
  key: string;
  name: string;
  type: TxType;
  /** Typical amount in minor units. */
  amount: number;
  categoryId: string;
  frequency: Frequency;
  /** Next due day, YYYY-MM-DD, never in the past. */
  nextDate: string;
  /** Dates of the payments, oldest first. */
  dates: string[];
  /** True when the dates follow a weekly or monthly pattern. */
  likely: boolean;
  /** True when a matching payment is already in the recurring list. */
  existing: boolean;
  /** True when at least one payment in this group comes from the file being imported. */
  inFile: boolean;
  /** Short line for the checklist, for example "Monthly · seen 3 times". */
  detail: string;
};

type Obs = { date: string; amount: number; description: string; isNew: boolean };

const NOISE_WORDS = new Set([
  'pos',
  'card',
  'debit',
  'credit',
  'purchase',
  'payment',
  'paym',
  'direct',
  'dd',
  'visa',
  'mastercard',
  'contactless',
  'com',
  'co',
  'net',
  'org',
  'io',
  'www',
  'ltd',
  'limited',
  'inc',
  'llc',
  'plc',
  'gmbh',
  'ref',
  'txn',
  'transaction',
  'online',
  'internet',
  'gbp',
  'usd',
  'eur',
  'uk',
  'usa',
]);

const WEEKLY_MIN = 5;
const WEEKLY_MAX = 10;
const MONTHLY_MIN = 23;
const MONTHLY_MAX = 38;
const DAY_MS = 86400000;

/** Lowercase name with store numbers, reference codes and filler words removed. */
export function merchantKey(description: string): string {
  // Letters and numbers from every script, so names like КИЇВСТАР or 東京ガス stay apart.
  const tokens = description
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const hasDigit = (token: string) => /\p{N}/u.test(token);
  const words = tokens.filter((token) => !hasDigit(token) && token.length > 1);
  // Tokens with digits are store numbers or reference codes (for example P123).
  const kept = words.filter((token) => !NOISE_WORDS.has(token));
  const key = (kept.length > 0 ? kept : words.length > 0 ? words : tokens).join(' ');
  return key.slice(0, 40) || 'unknown';
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  return Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

function amountLimit(amount: number): number {
  return Math.max(50, Math.round(amount * 0.1));
}

function amountsClose(a: number, b: number): boolean {
  return Math.abs(a - b) <= amountLimit(Math.max(a, b));
}

function daysBetween(from: string, to: string): number {
  return Math.round((dateFromISO(to).getTime() - dateFromISO(from).getTime()) / DAY_MS);
}

function classify(dates: string[]): { frequency: Frequency; likely: boolean; detail: string } {
  const count = dates.length;
  if (count <= 1) {
    return { frequency: 'monthly', likely: false, detail: 'Seen once' };
  }
  const gaps: number[] = [];
  for (let index = 1; index < dates.length; index += 1) {
    gaps.push(daysBetween(dates[index - 1] ?? '', dates[index] ?? ''));
  }
  const weekly = gaps.every((gap) => gap >= WEEKLY_MIN && gap <= WEEKLY_MAX);
  const monthly = gaps.every((gap) => gap >= MONTHLY_MIN && gap <= MONTHLY_MAX);
  const times = `seen ${count} times`;
  if (weekly) {
    return { frequency: 'weekly', likely: true, detail: `Weekly · ${times}` };
  }
  if (monthly) {
    return { frequency: 'monthly', likely: true, detail: `Monthly · ${times}` };
  }
  const frequency: Frequency = median(gaps) <= 14 ? 'weekly' : 'monthly';
  return { frequency, likely: false, detail: `Seen ${count} times · dates are not regular` };
}

function nextDueDate(lastDate: string, frequency: Frequency): string {
  const today = todayISO();
  let next = advanceDate(lastDate, frequency);
  let guard = 0;
  while (next < today && guard < 500) {
    next = advanceDate(next, frequency);
    guard += 1;
  }
  return next;
}

/**
 * Find repeating debits and credits.
 * Looks at every entry in `newRows` (the file being imported) plus `txs` (all
 * months already in the app), so month-by-month imports still reveal patterns.
 * Each candidate groups payments with the same name and about the same amount.
 */
export function detectRecurring(
  txs: Tx[],
  newRows: PreviewRow[],
  recurring: Recurring[]
): RecurringCandidate[] {
  type Bucket = { key: string; type: TxType; obs: Obs[] };
  const buckets = new Map<string, Bucket>();
  const add = (description: string, type: TxType, amount: number, date: string, isNew: boolean) => {
    if (amount <= 0 || !date) {
      return;
    }
    const key = merchantKey(description);
    const bucketKey = `${type}|${key}`;
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = { key, type, obs: [] };
      buckets.set(bucketKey, bucket);
    }
    bucket.obs.push({ date, amount, description, isNew });
  };
  for (const tx of txs) {
    add(tx.note, tx.type, tx.amount, tx.date, false);
  }
  for (const row of newRows) {
    add(row.description, row.type, row.amount, row.date, true);
  }

  const candidates: RecurringCandidate[] = [];
  for (const bucket of buckets.values()) {
    const sorted = [...bucket.obs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    // Split the name into groups of payments with about the same amount.
    const clusters: Obs[][] = [];
    for (const item of sorted) {
      let best: Obs[] | null = null;
      let bestDiff = Infinity;
      for (const cluster of clusters) {
        const mid = median(cluster.map((entry) => entry.amount));
        const diff = Math.abs(item.amount - mid);
        if (diff <= amountLimit(mid) && diff < bestDiff) {
          best = cluster;
          bestDiff = diff;
        }
      }
      if (best) {
        best.push(item);
      } else {
        clusters.push([item]);
      }
    }

    for (const cluster of clusters) {
      const hasNew = cluster.some((entry) => entry.isNew);
      // Old one-off entries that are not in this file stay out of the checklist.
      if (!hasNew && cluster.length < 2) {
        continue;
      }
      const dates = cluster.map((entry) => entry.date).sort();
      const pattern = classify(dates);
      const amount = median(cluster.map((entry) => entry.amount));
      const latest = cluster[cluster.length - 1] ?? cluster[0];
      if (!latest) {
        continue;
      }
      const name = latest.description.replace(/\s+/g, ' ').trim().slice(0, 48) || 'Imported payment';
      const candidate: RecurringCandidate = {
        key: `${bucket.type}|${bucket.key}|${amount}`,
        name,
        type: bucket.type,
        amount,
        categoryId: guessCategory(name, bucket.type),
        frequency: pattern.frequency,
        nextDate: nextDueDate(latest.date, pattern.frequency),
        dates,
        likely: pattern.likely,
        existing: false,
        inFile: hasNew,
        detail: pattern.detail,
      };
      candidate.existing = recurring.some(
        (item) =>
          item.type === candidate.type &&
          amountsClose(item.amount, candidate.amount) &&
          merchantKey(item.name) === bucket.key
      );
      candidates.push(candidate);
    }
  }

  return candidates.sort((a, b) => {
    if (a.existing !== b.existing) {
      return a.existing ? 1 : -1;
    }
    if (a.likely !== b.likely) {
      return a.likely ? -1 : 1;
    }
    if (a.dates.length !== b.dates.length) {
      return b.dates.length - a.dates.length;
    }
    return a.name.localeCompare(b.name);
  });
}
