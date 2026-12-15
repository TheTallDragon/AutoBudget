import type { NewTx, Tx, TxType } from './types';
import type { StatementRow } from './csv';
import { merchantKey } from './merchant';

export type PreviewRow = StatementRow & {
  type: TxType;
  categoryId: string;
  matched: boolean;
};

export type ImportPreview = {
  rows: PreviewRow[];
  fresh: PreviewRow[];
  matched: number;
  invalid: number;
  debits: number;
  credits: number;
  from: string;
  to: string;
};

const CATEGORY_KEYWORDS: { categoryId: string; words: RegExp }[] = [
  {
    categoryId: 'groceries',
    words: /tesco|sainsbury|asda|aldi|lidl|morrisons|waitrose|walmart|costco|kroger|supermarket|grocer|market basket|spar|coop/i,
  },
  {
    categoryId: 'food',
    words: /restaurant|cafe|coffee|starbucks|mcdonald|burger|pizza|kfc|subway|takeaway|deliveroo|uber eats|doordash|bakery|deli|\bpub\b|\bbar\b/i,
  },
  {
    categoryId: 'transport',
    words: /uber|lyft|bolt|taxi|\bbus\b|\btrain\b|\brail\b|\bmetro\b|\btfl\b|fuel|petrol|shell|esso|\bbp\b|gas station|parking|congestion|oyster|airline|flight|ryanair|easyjet/i,
  },
  {
    categoryId: 'bills',
    words: /electric|water|sewer|gas bill|internet|broadband|mobile|phone|vodafone|verizon|at&t|\bo2\b|\bee\b|\brent\b|mortgage|insurance|council|utility|\bsky\b|virgin/i,
  },
  {
    categoryId: 'fun',
    words: /netflix|spotify|disney|prime video|cinema|movie|theatre|steam|playstation|xbox|gym|fitness|ticketmaster|game/i,
  },
  {
    categoryId: 'shopping',
    words: /amazon|ebay|argos|ikea|h&m|zara|asos|\bshop\b|\bstore\b|retail|fashion|\bboots\b|target/i,
  },
  {
    categoryId: 'health',
    words: /pharmacy|chemist|clinic|dentist|dental|hospital|doctor|optical|vision|prescription|health/i,
  },
];

export function guessCategory(description: string, type: TxType): string {
  if (type === 'income') {
    if (/salary|payroll|wage|employer|pay\b/i.test(description)) {
      return 'salary';
    }
    if (/refund|reversal|return/i.test(description)) {
      return 'other-income';
    }
    if (/gift|birthday/i.test(description)) {
      return 'gift';
    }
    if (/invoice|client|freelance|consult/i.test(description)) {
      return 'freelance';
    }
    return 'other-income';
  }
  for (const entry of CATEGORY_KEYWORDS) {
    if (entry.words.test(description)) {
      return entry.categoryId;
    }
  }
  return 'other-expense';
}

export function normalizeDescription(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 28);
}

function keyOf(date: string, amount: number, description: string): string {
  return `${date}|${amount}|${normalizeDescription(description)}`;
}

function dayNumber(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return Number.NaN;
  }
  return Math.round(Date.UTC(year, month - 1, day) / 86400000);
}

/** Days apart that still count as the same payment for auto-logged recurring entries. */
const AUTO_POSTED_DAY_GAP = 3;

/**
 * Compare statement rows with recorded entries.
 * An entry counts as already recorded when the day, amount and description match.
 * Entries the app logged from a recurring payment also match when the day is close,
 * the amount is the same and the merchant words match (bank text often differs).
 */
export function buildPreview(
  rows: StatementRow[],
  invalid: number,
  existing: Tx[]
): ImportPreview {
  // Counts, not sets: a statement can hold the same purchase more than once.
  const recorded = new Map<string, number>();
  const recordedByAmount = new Map<string, number>();
  const autoPosted: { key: string; signed: number; date: string; used: boolean }[] = [];
  const count = (map: Map<string, number>, key: string) => {
    map.set(key, (map.get(key) ?? 0) + 1);
  };
  const take = (map: Map<string, number>, key: string): boolean => {
    const left = map.get(key) ?? 0;
    if (left <= 0) {
      return false;
    }
    map.set(key, left - 1);
    return true;
  };
  for (const tx of existing) {
    const signed = tx.type === 'income' ? tx.amount : -tx.amount;
    count(recorded, keyOf(tx.date, signed, tx.note));
    count(recordedByAmount, `${tx.date}|${signed}`);
    if (tx.source === 'recurring') {
      autoPosted.push({ key: merchantKey(tx.note), signed, date: tx.date, used: false });
    }
  }

  const matchesAutoPosted = (date: string, signed: number, description: string): boolean => {
    const rowKey = merchantKey(description);
    if (rowKey === 'unknown') {
      return false;
    }
    const rowDay = dayNumber(date);
    const hit = autoPosted.find((entry) => {
      if (entry.used || entry.signed !== signed || entry.key !== rowKey) {
        return false;
      }
      const gap = Math.abs(dayNumber(entry.date) - rowDay);
      return Number.isFinite(gap) && gap <= AUTO_POSTED_DAY_GAP;
    });
    if (!hit) {
      return false;
    }
    hit.used = true;
    return true;
  };

  const preview: PreviewRow[] = [];
  let matched = 0;
  let debits = 0;
  let credits = 0;
  let from = '';
  let to = '';

  for (const row of rows) {
    const key = keyOf(row.date, row.amount, row.description);
    // Try the loose recurring match first so one auto-logged entry is only used once.
    const already =
      matchesAutoPosted(row.date, row.amount, row.description) ||
      take(recorded, key) ||
      (row.description.length === 0 && take(recordedByAmount, `${row.date}|${row.amount}`));

    if (already) {
      matched += 1;
      continue;
    }

    const type: TxType = row.amount < 0 ? 'expense' : 'income';
    const abs = Math.abs(row.amount);
    if (type === 'expense') {
      debits += abs;
    } else {
      credits += abs;
    }
    from = !from || row.date < from ? row.date : from;
    to = !to || row.date > to ? row.date : to;

    preview.push({
      ...row,
      type,
      amount: abs,
      categoryId: guessCategory(row.description, type),
      matched: false,
    });
  }

  return {
    rows: preview,
    fresh: preview,
    matched,
    invalid,
    debits,
    credits,
    from: from || to,
    to: to || from,
  };
}

export function previewToNewTxs(rows: PreviewRow[]): NewTx[] {
  return rows.map((row) => ({
    type: row.type,
    amount: row.amount,
    categoryId: row.categoryId,
    note: row.description.slice(0, 80) || 'Imported entry',
    date: row.date,
    source: 'import',
  }));
}
