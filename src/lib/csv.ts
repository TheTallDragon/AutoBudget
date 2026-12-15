/**
 * Read a CSV export from a bank.
 * Handles quoted fields, comma/semicolon/tab separators and simple headers.
 */

export type CsvTable = {
  headers: string[];
  rows: string[][];
};

export type ColumnMap = {
  date: number;
  description: number;
  /** Single signed amount column, -1 when the file uses debit/credit columns. */
  amount: number;
  debit: number;
  credit: number;
  balance: number;
};

export type StatementRow = {
  date: string;
  description: string;
  /** Signed minor units: negative is money out. */
  amount: number;
};

const MONTHS = [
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

function pickDelimiter(sample: string): string {
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestCount = -1;
  for (const candidate of candidates) {
    const count = sample.split(candidate).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = candidate;
    }
  }
  return best;
}

function splitRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] ?? '';
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (char === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell !== ''));
}

function looksLikeHeader(cells: string[]): boolean {
  const words = /date|desc|narrat|detail|memo|payee|reference|amount|debit|credit|balance|withdraw|deposit|particulars/i;
  const dateLike = cells.filter((cell) => parseStatementDate(cell, true) !== null).length;
  const wordLike = cells.filter((cell) => words.test(cell)).length;
  return wordLike > 0 && dateLike === 0;
}

export function parseCsv(input: string): CsvTable {
  const text = input.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/)[0] ?? '';
  const delimiter = pickDelimiter(firstLine);
  const grid = splitRows(text, delimiter);
  if (grid.length === 0) {
    return { headers: [], rows: [] };
  }
  const firstRow = grid[0] ?? [];
  if (looksLikeHeader(firstRow)) {
    return { headers: firstRow, rows: grid.slice(1) };
  }
  const width = Math.max(...grid.map((cells) => cells.length));
  const headers = Array.from({ length: width }, (_, index) => `Column ${index + 1}`);
  return { headers, rows: grid };
}

function roleOf(header: string): keyof ColumnMap | null {
  const value = header.toLowerCase();
  if (/balance|running/.test(value)) return 'balance';
  if (/debit|withdraw|money out|paid out|\bout\b|spent/.test(value)) return 'debit';
  if (/credit|deposit|money in|paid in|\bin\b|received/.test(value)) return 'credit';
  if (/amount|value/.test(value)) return 'amount';
  if (/date|posted|posting|when/.test(value)) return 'date';
  if (/desc|narrat|detail|memo|payee|reference|particulars|transaction|name/.test(value)) {
    return 'description';
  }
  return null;
}

/** Guess which column holds which field. Unfound fields are -1. */
export function guessColumns(table: CsvTable): ColumnMap {
  const map: ColumnMap = {
    date: -1,
    description: -1,
    amount: -1,
    debit: -1,
    credit: -1,
    balance: -1,
  };
  table.headers.forEach((header, index) => {
    const role = roleOf(header);
    if (role && map[role] === -1) {
      map[role] = index;
    }
  });
  if (map.description === -1) {
    // A text column that is not one of the known roles is probably the description.
    const index = table.headers.findIndex((_, cellIndex) => {
      const sample = table.rows[0]?.[cellIndex] ?? '';
      return sample !== '' && parseStatementDate(sample, true) === null && parseStatementAmount(sample) === null;
    });
    map.description = index;
  }
  return map;
}

export function detectDayFirst(values: string[]): boolean {
  let firstOverTwelve = 0;
  let secondOverTwelve = 0;
  for (const value of values) {
    // Accept dates with or without a year, for example 18/11 or 11/18.
    const match = value.trim().match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/);
    if (!match) continue;
    if (Number(match[1]) > 12) firstOverTwelve += 1;
    if (Number(match[2]) > 12) secondOverTwelve += 1;
  }
  if (secondOverTwelve > firstOverTwelve) return false;
  return true;
}

function fullYear(value: number): number {
  if (value > 999) return value;
  return value >= 70 ? 1900 + value : 2000 + value;
}

function buildDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Read a date cell. Returns YYYY-MM-DD or null. */
export function parseStatementDate(raw: string, dayFirst: boolean): string | null {
  const value = raw.trim().replace(/\s+\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  if (!value) return null;

  let match = value.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) {
    return buildDate(Number(match[1]), Number(match[2]), Number(match[3]));
  }

  match = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (match) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    return dayFirst
      ? buildDate(fullYear(Number(match[3])), second, first)
      : buildDate(fullYear(Number(match[3])), first, second);
  }

  match = value.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s,-]+(\d{2,4})$/);
  if (match) {
    const month = MONTHS.indexOf(match[2]!.slice(0, 3).toLowerCase());
    if (month === -1) return null;
    return buildDate(fullYear(Number(match[3])), month + 1, Number(match[1]));
  }

  match = value.match(/^([A-Za-z]{3,9})[\s-](\d{1,2})[\s,]+(\d{2,4})$/);
  if (match) {
    const month = MONTHS.indexOf(match[1]!.slice(0, 3).toLowerCase());
    if (month === -1) return null;
    return buildDate(fullYear(Number(match[3])), month + 1, Number(match[2]));
  }

  return null;
}

/** Read an amount cell as signed minor units. Handles 1,234.56, 1.234,56, (12.00) and 12.00-. */
export function parseStatementAmount(raw: string): number | null {
  let value = raw.trim().replace(/\s|\u00a0/g, '');
  if (!value) return null;

  let sign = 1;
  if (/^\(.*\)$/.test(value)) {
    sign = -1;
    value = value.slice(1, -1);
  }
  if (/^[-−]/.test(value)) {
    sign = -1;
    value = value.slice(1);
  }
  if (/[-−]$/.test(value)) {
    sign = -1;
    value = value.slice(0, -1);
  }
  if (/cr$/i.test(value)) {
    value = value.replace(/cr$/i, '');
  } else if (/dr$/i.test(value)) {
    sign = -1;
    value = value.replace(/dr$/i, '');
  }

  value = value.replace(/[^0-9.,]/g, '');
  if (!value) return null;

  const lastComma = value.lastIndexOf(',');
  const lastDot = value.lastIndexOf('.');
  let normalized = value;

  if (lastComma > lastDot) {
    // Comma is the decimal separator, unless it is a thousands group.
    if (/^\d{1,3}(,\d{3})+$/.test(value)) {
      normalized = value.replace(/,/g, '');
    } else {
      normalized = value.replace(/\./g, '').replace(/,/g, '.');
    }
  } else if (lastDot > -1) {
    if (/^\d{1,3}(\.\d{3})+$/.test(value)) {
      normalized = value.replace(/\./g, '');
    } else {
      normalized = value.replace(/,/g, '');
    }
  } else {
    normalized = value.replace(/,/g, '');
  }

  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount === 0) {
    return null;
  }
  return Math.round(amount * 100) * sign;
}

/** Turn table cells into statement rows with a date, description and signed amount. */
export function readStatementRows(
  table: CsvTable,
  map: ColumnMap,
  dayFirst: boolean
): { rows: StatementRow[]; invalid: number } {
  const rows: StatementRow[] = [];
  let invalid = 0;

  for (const cells of table.rows) {
    const date = map.date >= 0 ? parseStatementDate(cells[map.date] ?? '', dayFirst) : null;
    const descriptionRaw = map.description >= 0 ? (cells[map.description] ?? '') : '';
    const description = descriptionRaw.replace(/\s+/g, ' ').trim();

    let amount: number | null = null;
    if (map.amount >= 0) {
      amount = parseStatementAmount(cells[map.amount] ?? '');
    }
    if (amount === null && map.debit >= 0 && map.credit >= 0) {
      const debit = parseStatementAmount(cells[map.debit] ?? '');
      const credit = parseStatementAmount(cells[map.credit] ?? '');
      if (debit !== null) {
        amount = -Math.abs(debit);
      } else if (credit !== null) {
        amount = Math.abs(credit);
      }
    }
    if (amount === null && map.debit >= 0) {
      const debit = parseStatementAmount(cells[map.debit] ?? '');
      if (debit !== null) amount = -Math.abs(debit);
    }
    if (amount === null && map.credit >= 0) {
      const credit = parseStatementAmount(cells[map.credit] ?? '');
      if (credit !== null) amount = Math.abs(credit);
    }

    if (!date || amount === null) {
      invalid += 1;
      continue;
    }
    rows.push({ date, description, amount });
  }

  return { rows, invalid };
}

/** Short label of the date order found in the file. */
export function dateOrderLabel(dayFirst: boolean): string {
  return dayFirst ? 'day/month/year' : 'month/day/year';
}
