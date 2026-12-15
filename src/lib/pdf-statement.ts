import {
  detectDayFirst,
  parseStatementAmount,
  parseStatementDate,
  type StatementRow,
} from './csv';

/**
 * Read transactions from the text lines of a bank statement PDF.
 *
 * Bank PDFs often print dates without a year ("11/18"). The year comes from
 * the statement period, so rows that cross New Year still get the right year.
 * Section headings such as "Deposit / Credit Activity" tell us which way the
 * money moved, even when the amount has no sign.
 */

export type PdfStatement = {
  rows: StatementRow[];
  skipped: number;
  dayFirst: boolean;
  /** True when a running balance column told us which way money moved. */
  balanceFound: boolean;
};

type Period = { from: string; to: string };

type DateMatch =
  | { kind: 'iso'; text: string; year: number; month: number; day: number }
  | { kind: 'numeric'; text: string; first: number; second: number; year: number | null }
  | { kind: 'dayMonth'; text: string; day: number; month: number; year: number | null }
  | { kind: 'monthDay'; text: string; month: number; day: number; year: number | null };

type MoneyToken = { value: number; text: string; index: number };

type LineRow = {
  date: string;
  description: string;
  amount: number;
  explicitSign: number;
  balance: number | null;
  section: Section;
};

type Section = 'credit' | 'debit' | null;

const MONTH_WORDS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

const MONTH_WORD = MONTH_WORDS.join('|');

const ISO_DATE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/;
const NUMERIC_DATE = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?!\d)/;
const DAY_MONTH = new RegExp(
  `^(\\d{1,2})\\s+(${MONTH_WORD})[a-z]*\\.?(?:\\s+(\\d{2,4}))?(?!\\w)`,
  'i'
);
const MONTH_DAY = new RegExp(
  `^(${MONTH_WORD})[a-z]*\\.?\\s+(\\d{1,2})(?:,?\\s+(\\d{2,4}))?(?!\\w)`,
  'i'
);

const MONEY_TOKEN = /(?:[-−(]\s*)?(?:\d[\d.,]*[.,]\d{2})\)?(?:\s?(?:CR|DR))?/gi;

function fullYear(value: number): number {
  if (value > 999) return value;
  return value >= 70 ? 1900 + value : 2000 + value;
}

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function monthNumber(word: string): number {
  return MONTH_WORDS.indexOf(word.slice(0, 3).toLowerCase()) + 1;
}

function matchDateAtStart(line: string): DateMatch | null {
  let match = ISO_DATE.exec(line);
  if (match) {
    return {
      kind: 'iso',
      text: match[0],
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
    };
  }

  match = NUMERIC_DATE.exec(line);
  if (match) {
    return {
      kind: 'numeric',
      text: match[0],
      first: Number(match[1]),
      second: Number(match[2]),
      year: match[3] ? fullYear(Number(match[3])) : null,
    };
  }

  match = DAY_MONTH.exec(line);
  if (match) {
    const month = monthNumber(match[2] ?? '');
    if (month > 0) {
      return {
        kind: 'dayMonth',
        text: match[0],
        day: Number(match[1]),
        month,
        year: match[3] ? fullYear(Number(match[3])) : null,
      };
    }
  }

  match = MONTH_DAY.exec(line);
  if (match) {
    const month = monthNumber(match[1] ?? '');
    if (month > 0) {
      return {
        kind: 'monthDay',
        text: match[0],
        month,
        day: Number(match[2]),
        year: match[3] ? fullYear(Number(match[3])) : null,
      };
    }
  }

  return null;
}

/** Find "Statement Activity From: 11/10/26 to 12/08/26" and similar lines. */
function findPeriod(lines: string[], dayFirst: boolean): Period | null {
  for (const line of lines) {
    const match =
      /(?:statement\s+(?:activity|period)|period)[^0-9]{0,40}(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})\s*(?:to|through|until|[-–—])\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})/i.exec(
        line
      );
    if (!match) continue;
    const from = parseStatementDate(match[1] ?? '', dayFirst);
    const to = parseStatementDate(match[2] ?? '', dayFirst);
    if (from && to && from <= to) {
      return { from, to };
    }
  }
  return null;
}

/** A date without a year takes its year from the statement period. */
function resolveNoYear(month: number, day: number, period: Period | null): string | null {
  if (period) {
    const startYear = Number(period.from.slice(0, 4));
    const endYear = Number(period.to.slice(0, 4));
    for (const year of Array.from(new Set([startYear, endYear]))) {
      const iso = isoDate(year, month, day);
      if (iso && iso >= period.from && iso <= period.to) {
        return iso;
      }
    }
    const startMonth = Number(period.from.slice(5, 7));
    const year = startYear === endYear ? startYear : month >= startMonth ? startYear : endYear;
    return isoDate(year, month, day);
  }

  // No period in the file: keep dates near today, so a December statement
  // imported in January does not land in the wrong year.
  const now = new Date();
  const year = month > now.getMonth() + 1 ? now.getFullYear() - 1 : now.getFullYear();
  return isoDate(year, month, day);
}

function resolveDate(match: DateMatch, dayFirst: boolean, period: Period | null): string | null {
  if (match.kind === 'numeric' && match.year === null) {
    const month = dayFirst ? match.second : match.first;
    const day = dayFirst ? match.first : match.second;
    return resolveNoYear(month, day, period);
  }
  if (match.kind === 'dayMonth' && match.year === null) {
    return resolveNoYear(match.month, match.day, period);
  }
  if (match.kind === 'monthDay' && match.year === null) {
    return resolveNoYear(match.month, match.day, period);
  }
  return parseStatementDate(match.text, dayFirst);
}

function moneyTokens(rest: string): MoneyToken[] {
  const tokens: MoneyToken[] = [];
  MONEY_TOKEN.lastIndex = 0;
  let match = MONEY_TOKEN.exec(rest);
  while (match) {
    const value = parseStatementAmount(match[0]);
    if (value !== null) {
      tokens.push({ value, text: match[0], index: match.index });
    }
    match = MONEY_TOKEN.exec(rest);
  }
  return tokens;
}

function cleanDescription(value: string): string {
  return value
    .replace(/\bX{4,}\d*\b/gi, ' ')
    .replace(/[·•*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSummary(description: string): boolean {
  return /^(beginning|ending|average|low)\s+balance|balance\s+(brought|carried)\s+forward|statement\s+total|total\s+(fees|debits|credits|overdraft|return)|credits?\s*\(\+\)|debits?\s*\(-\)/i.test(
    description
  );
}

function isIncomeWords(description: string): boolean {
  return /salary|payroll|wage|credit|deposit|refund|reversal|interest|received|transfer in|merchandise ret/i.test(
    description
  );
}

/** Which way money moved in a section, or "end" for a summary section. */
function sectionOf(line: string): Section | 'end' | undefined {
  if (matchDateAtStart(line)) {
    return undefined;
  }
  const lower = line.toLowerCase();
  if (
    /balance activity|overdraft|return fees|fee summary|in the event of errors|important information|disclosures?/.test(
      lower
    )
  ) {
    return 'end';
  }
  if (
    /(deposit|credit)/.test(lower) &&
    /(activity|transactions|details)/.test(lower) &&
    !/balance/.test(lower)
  ) {
    return 'credit';
  }
  if (
    /(withdraw|debit|atm|purchase|pos|card|check)/.test(lower) &&
    /(activity|transactions|details)/.test(lower)
  ) {
    return 'debit';
  }
  // Generic headings need a word such as "activity" or a sign. This stops a
  // wrapped description like "PURCHASE RETURN CONTINUED" from changing signs.
  const headingWords = /activity|transactions|summary|details|\(\+\)|\(-\)/.test(lower);
  if (headingWords && /^(deposits?|credits?)\b/.test(lower) && lower.length < 80) {
    return 'credit';
  }
  if (
    headingWords &&
    /^(withdrawals?|debits?|purchases?|charges?)\b/.test(lower) &&
    lower.length < 80
  ) {
    return 'debit';
  }
  return undefined;
}

/** Read statement rows from text lines taken from a PDF. */
export function readPdfStatementRows(lines: string[]): PdfStatement {
  const dateTexts: string[] = [];
  const candidates: {
    line: string;
    match: DateMatch;
    rest: string;
    tokens: MoneyToken[];
    section: Section;
  }[] = [];
  let section: Section = null;
  let sectionsSeen = 0;
  let skipped = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (line.length < 6) {
      continue;
    }
    // Page footers can sit beside the last row on a page. They are not entries.
    if (
      /page\s+\d+\s+of\s+\d+|online statement period|customer information|privacy notice|statement activity from/i.test(
        line
      )
    ) {
      continue;
    }

    const heading = sectionOf(line);
    if (heading === 'end') {
      section = null;
      continue;
    }
    if (heading === 'credit' || heading === 'debit') {
      section = heading;
      sectionsSeen += 1;
      continue;
    }

    const match = matchDateAtStart(line);
    if (!match) {
      continue;
    }
    dateTexts.push(match.text);

    const rest = line.slice(match.text.length).trim();
    const tokens = moneyTokens(rest);
    if (tokens.length === 0) {
      skipped += 1;
      continue;
    }
    candidates.push({ line, match, rest, tokens, section });
  }

  let dayFirst = detectDayFirst(dateTexts);
  let period = findPeriod(lines, dayFirst);
  if (!period) {
    const alternate = findPeriod(lines, !dayFirst);
    if (alternate) {
      period = alternate;
      dayFirst = !dayFirst;
    }
  }

  // A balance column is common in PDF statements. When most rows have two
  // amounts, the last one is the running balance and the one before it is the
  // transaction amount.
  const withBalance = candidates.filter((row) => row.tokens.length >= 2).length;
  const hasBalanceColumn = candidates.length > 0 && withBalance / candidates.length >= 0.5;

  const preliminary: LineRow[] = [];
  for (const candidate of candidates) {
    // When the file has section headings, rows outside them are summaries
    // such as the balance activity table, not transactions.
    if (sectionsSeen > 0 && candidate.section === null) {
      continue;
    }
    // A balance activity line holds several dates and balances. Amounts use a
    // dot, so only slash and hyphen dates count here.
    if (
      sectionsSeen === 0 &&
      (candidate.line.match(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g)?.length ?? 0) > 1
    ) {
      continue;
    }

    const amountToken =
      hasBalanceColumn && candidate.tokens.length >= 2
        ? candidate.tokens[candidate.tokens.length - 2]
        : candidate.tokens[candidate.tokens.length - 1];
    if (!amountToken) {
      skipped += 1;
      continue;
    }
    const balanceToken =
      hasBalanceColumn && candidate.tokens.length >= 2
        ? candidate.tokens[candidate.tokens.length - 1]
        : null;

    const description = cleanDescription(candidate.rest.slice(0, amountToken.index));
    if (isSummary(description)) {
      continue;
    }

    const iso = resolveDate(candidate.match, dayFirst, period);
    if (!iso) {
      skipped += 1;
      continue;
    }

    const raw = amountToken.text;
    const explicitSign = /CR/i.test(raw) ? 1 : /DR/i.test(raw) || /[-−(]/.test(raw) ? -1 : 0;

    preliminary.push({
      date: iso,
      description: description || 'Imported entry',
      amount: Math.abs(amountToken.value),
      explicitSign,
      balance: balanceToken?.value ?? null,
      section: candidate.section,
    });
  }

  // A balance column tells us which way the money moved when there is no
  // section heading and no sign.
  let forwardMatches = 0;
  let backwardMatches = 0;
  for (let index = 1; index < preliminary.length; index += 1) {
    const previous = preliminary[index - 1];
    const current = preliminary[index];
    if (!previous || !current || previous.balance === null || current.balance === null) {
      continue;
    }
    if (Math.abs(current.balance - previous.balance - current.amount) <= 1) {
      forwardMatches += 1;
    }
    if (Math.abs(previous.balance - current.balance - current.amount) <= 1) {
      backwardMatches += 1;
    }
  }
  const useBackward = backwardMatches > forwardMatches;

  const rows: StatementRow[] = [];
  for (let index = 0; index < preliminary.length; index += 1) {
    const row = preliminary[index];
    if (!row) continue;

    let sign = row.explicitSign;
    if (sign === 0 && row.section) {
      sign = row.section === 'credit' ? 1 : -1;
    }
    if (sign === 0 && row.balance !== null) {
      const neighbour = useBackward ? preliminary[index + 1] : preliminary[index - 1];
      if (neighbour && neighbour.balance !== null) {
        const delta = useBackward
          ? neighbour.balance - row.balance
          : row.balance - neighbour.balance;
        if (Math.abs(Math.abs(delta) - row.amount) <= 1) {
          sign = delta >= 0 ? 1 : -1;
        }
      }
    }
    if (sign === 0) {
      sign = isIncomeWords(row.description) ? 1 : -1;
    }

    rows.push({
      date: row.date,
      description: row.description.slice(0, 90),
      amount: sign * row.amount,
    });
  }

  return {
    rows,
    skipped,
    dayFirst,
    balanceFound: hasBalanceColumn || preliminary.some((row) => row.balance !== null),
  };
}
