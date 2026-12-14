import { inflate } from 'pako';

import {
  detectDayFirst,
  parseStatementAmount,
  parseStatementDate,
  type StatementRow,
} from './csv';

/**
 * Read text from a text based PDF.
 * This is a small reader, not a renderer: it looks inside content streams,
 * decodes the text operators and groups the text into visual lines.
 */

export type PdfTextItem = {
  text: string;
  x: number;
  y: number;
};

export type PdfExtract = {
  lines: string[];
  streams: number;
};

const MAX_CONTENT_LENGTH = 8 * 1024 * 1024;

function toLatin1(bytes: Uint8Array): string {
  let output = '';
  const chunk = 8192;
  for (let index = 0; index < bytes.length; index += chunk) {
    const slice = bytes.subarray(index, Math.min(index + chunk, bytes.length));
    output += String.fromCharCode.apply(null, Array.from(slice));
  }
  return output;
}

function inflateBytes(raw: Uint8Array): Uint8Array | null {
  if (raw.length === 0 || raw.length > 64 * 1024 * 1024) {
    return null;
  }
  for (const rawMode of [false, true]) {
    try {
      return inflate(raw, { raw: rawMode });
    } catch {
      // Try the other mode.
    }
  }
  return null;
}

/** Decode a PDF ASCII85 stream. */
function ascii85Decode(input: Uint8Array): Uint8Array {
  const text = toLatin1(input).replace(/\s/g, '').replace(/^<~/, '').replace(/~>$/, '');
  const out: number[] = [];
  let tuple: number[] = [];
  const flush = (pad: boolean) => {
    if (tuple.length === 0) return;
    const size = tuple.length;
    while (tuple.length < 5) tuple.push(84);
    let value = 0;
    for (const part of tuple) value = value * 85 + part;
    const bytes = [
      (value >>> 24) & 255,
      (value >>> 16) & 255,
      (value >>> 8) & 255,
      value & 255,
    ];
    out.push(...bytes.slice(0, pad ? size - 1 : 4));
    tuple = [];
  };
  for (const char of text) {
    if (char === 'z' && tuple.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    const code = char.charCodeAt(0);
    if (code < 33 || code > 117) continue;
    tuple.push(code - 33);
    if (tuple.length === 5) flush(false);
  }
  flush(true);
  return new Uint8Array(out);
}

function asciiHexDecode(input: Uint8Array): Uint8Array {
  const hex = toLatin1(input).replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let index = 0; index < out.length; index += 1) {
    out[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

function decodeStream(raw: Uint8Array, filter: string): Uint8Array | null {
  const names = Array.from(filter.matchAll(/\/([A-Za-z0-9]+)/g)).map((match) => match[1] ?? '');
  let bytes: Uint8Array | null = raw;
  for (const name of names) {
    if (!bytes) return null;
    if (name === 'ASCII85Decode') {
      bytes = ascii85Decode(bytes);
    } else if (name === 'ASCIIHexDecode') {
      bytes = asciiHexDecode(bytes);
    } else if (name === 'FlateDecode') {
      bytes = inflateBytes(bytes);
    } else if (name === 'LZWDecode' || name === 'DCTDecode' || name === 'JPXDecode' || name === 'CCITTFaxDecode') {
      return null;
    }
  }
  return bytes;
}

function decodeHexString(raw: string): string {
  const hex = raw.replace(/[^0-9a-fA-F]/g, '');
  const bytes: number[] = [];
  for (let index = 0; index + 1 < hex.length; index += 2) {
    bytes.push(parseInt(hex.slice(index, index + 2), 16));
  }
  // Two byte codes with a zero high byte are common in simple fonts.
  if (bytes.length >= 2 && bytes.length % 2 === 0 && bytes.every((_, i) => i % 2 === 1 || bytes[i] === 0)) {
    let text = '';
    for (let index = 0; index + 1 < bytes.length; index += 2) {
      text += String.fromCharCode(((bytes[index] ?? 0) << 8) | (bytes[index + 1] ?? 0));
    }
    return text;
  }
  return String.fromCharCode(...bytes);
}

const ESCAPES: Record<string, string> = {
  n: '\n',
  r: '\r',
  t: '\t',
  b: '\b',
  f: '\f',
  '(': '(',
  ')': ')',
  '\\': '\\',
};

function readLiteralString(content: string, start: number): { value: string; next: number } {
  let value = '';
  let depth = 1;
  let index = start + 1;
  while (index < content.length) {
    const char = content[index] ?? '';
    if (char === '\\') {
      const nextChar = content[index + 1] ?? '';
      if (nextChar === '\n') {
        index += 2;
      } else if (nextChar === '\r') {
        index += nextChar && content[index + 2] === '\n' ? 3 : 2;
      } else if (/[0-7]/.test(nextChar)) {
        let octal = '';
        let cursor = index + 1;
        while (cursor < content.length && octal.length < 3 && /[0-7]/.test(content[cursor] ?? '')) {
          octal += content[cursor];
          cursor += 1;
        }
        value += String.fromCharCode(parseInt(octal, 8));
        index = cursor;
      } else {
        value += ESCAPES[nextChar] ?? nextChar;
        index += 2;
      }
      continue;
    }
    if (char === '(') {
      depth += 1;
      value += char;
      index += 1;
      continue;
    }
    if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        return { value, next: index + 1 };
      }
      value += char;
      index += 1;
      continue;
    }
    value += char;
    index += 1;
  }
  return { value, next: content.length };
}

function findArrayEnd(content: string, start: number): number {
  let depth = 1;
  let index = start + 1;
  while (index < content.length) {
    const char = content[index] ?? '';
    if (char === '(') {
      index = readLiteralString(content, index).next;
      continue;
    }
    if (char === '<' && content[index + 1] !== '<') {
      const end = content.indexOf('>', index);
      index = end === -1 ? content.length : end + 1;
      continue;
    }
    if (char === '[') {
      depth += 1;
    } else if (char === ']') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
    index += 1;
  }
  return content.length;
}

function arrayText(inner: string): string {
  let text = '';
  let index = 0;
  while (index < inner.length) {
    const char = inner[index] ?? '';
    if (char === '(') {
      const literal = readLiteralString(inner, index);
      text += literal.value;
      index = literal.next;
      continue;
    }
    if (char === '<' && inner[index + 1] !== '<') {
      const end = inner.indexOf('>', index);
      if (end === -1) break;
      text += decodeHexString(inner.slice(index + 1, end));
      index = end + 1;
      continue;
    }
    index += 1;
  }
  return text;
}

type Operand =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'array'; value: string };

const WORD_STOP = /[\s()[\]<>/{}%]/;

export function parseContentStream(content: string): PdfTextItem[] {
  const items: PdfTextItem[] = [];
  let x = 0;
  let y = 0;
  let leading = 12;
  let operands: Operand[] = [];
  let index = 0;

  const emit = (text: string) => {
    const clean = text
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/\u00a0/g, ' ');
    if (clean.trim() !== '') {
      items.push({ text: clean, x, y });
    }
  };

  const lastNumber = (offset = 0): number | undefined => {
    const numbers = operands.filter((operand) => operand.kind === 'number');
    return numbers[numbers.length - 1 - offset]?.value;
  };
  const lastString = (): string | undefined => {
    for (let cursor = operands.length - 1; cursor >= 0; cursor -= 1) {
      const operand = operands[cursor];
      if (operand?.kind === 'string') return operand.value;
      if (operand?.kind === 'array') return operand.value;
    }
    return undefined;
  };

  while (index < content.length) {
    const char = content[index] ?? '';
    if (/\s|\u0000/.test(char)) {
      index += 1;
      continue;
    }
    if (char === '%') {
      while (index < content.length && content[index] !== '\n') index += 1;
      continue;
    }
    if (char === '(') {
      const literal = readLiteralString(content, index);
      operands.push({ kind: 'string', value: literal.value });
      index = literal.next;
      continue;
    }
    if (char === '<') {
      if (content[index + 1] === '<') {
        index += 2;
        continue;
      }
      const end = content.indexOf('>', index);
      if (end === -1) break;
      operands.push({ kind: 'string', value: decodeHexString(content.slice(index + 1, end)) });
      index = end + 1;
      continue;
    }
    if (char === '[') {
      const end = findArrayEnd(content, index);
      operands.push({ kind: 'array', value: arrayText(content.slice(index + 1, end)) });
      index = end + 1;
      continue;
    }
    if (char === ']' || char === '>' || char === '{' || char === '}') {
      index += 1;
      continue;
    }
    if (char === '/') {
      const start = index + 1;
      index = start;
      while (index < content.length && !WORD_STOP.test(content[index] ?? '')) index += 1;
      operands.push({ kind: 'string', value: '' });
      continue;
    }
    if (char === '"' || char === "'") {
      const string = lastString();
      if (typeof string === 'string' && string !== '') {
        y -= leading;
        emit(string);
      }
      operands = [];
      index += 1;
      continue;
    }
    if (char === '-' || char === '+' || char === '.' || /[0-9]/.test(char)) {
      const match = /^[-+]?[0-9]*\.?[0-9]+/.exec(content.slice(index, index + 32));
      if (match) {
        operands.push({ kind: 'number', value: Number(match[0]) });
        index += match[0].length;
        continue;
      }
    }

    const start = index;
    while (index < content.length && !WORD_STOP.test(content[index] ?? '') && content[index] !== "'") {
      index += 1;
    }
    const operator = content.slice(start, index);
    if (operator === '') {
      index = start + 1;
      continue;
    }

    switch (operator) {
      case 'BT':
      case 'ET':
        operands = [];
        break;
      case 'Tm': {
        const e = lastNumber(1);
        const f = lastNumber(0);
        if (typeof e === 'number' && typeof f === 'number') {
          x = e;
          y = f;
        }
        operands = [];
        break;
      }
      case 'Td':
      case 'TD': {
        const tx = lastNumber(1);
        const ty = lastNumber(0);
        if (typeof tx === 'number' && typeof ty === 'number') {
          x += tx;
          y += ty;
        }
        operands = [];
        break;
      }
      case 'T*':
        y -= leading;
        operands = [];
        break;
      case 'TL': {
        const value = lastNumber(0);
        if (typeof value === 'number') {
          leading = value;
        }
        operands = [];
        break;
      }
      case 'Tj': {
        const string = lastString();
        if (typeof string === 'string') {
          emit(string);
        }
        operands = [];
        break;
      }
      case 'TJ': {
        const string = lastString();
        if (typeof string === 'string') {
          emit(string);
        }
        operands = [];
        break;
      }
      default:
        operands = [];
        break;
    }
  }

  return items;
}

/** Group text items into visual lines, top to bottom. */
export function itemsToLines(items: PdfTextItem[]): string[] {
  const sorted = [...items].sort((a, b) => b.y - a.y);
  const groups: PdfTextItem[][] = [];
  for (const item of sorted) {
    const group = groups[groups.length - 1];
    const anchor = group?.[0];
    if (group && anchor && Math.abs(anchor.y - item.y) <= 4) {
      group.push(item);
    } else {
      groups.push([item]);
    }
  }
  return groups
    .map((group) =>
      group
        .sort((a, b) => a.x - b.x)
        .map((item) => item.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((line) => line !== '');
}

export function extractPdfLines(data: Uint8Array): PdfExtract {
  const text = toLatin1(data);
  const lines: string[] = [];
  let streams = 0;
  let index = 0;

  while (index < text.length) {
    const streamAt = text.indexOf('stream', index);
    if (streamAt === -1) break;
    const afterWord = text.slice(streamAt + 6, streamAt + 8);
    const eol = afterWord.startsWith('\r\n') ? 2 : afterWord.startsWith('\n') || afterWord.startsWith('\r') ? 1 : 0;
    if (eol === 0) {
      index = streamAt + 6;
      continue;
    }
    const dataStart = streamAt + 6 + eol;
    const endAt = text.indexOf('endstream', dataStart);
    if (endAt === -1) break;
    const dictStart = text.lastIndexOf('<<', streamAt);
    const dict = dictStart >= 0 ? text.slice(dictStart, streamAt) : '';
    index = endAt + 9;

    if (/\/Subtype\s*\/Image/i.test(dict)) {
      continue;
    }

    const filter = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/i.exec(dict)?.[1] ?? '';
    let raw = data.subarray(dataStart, endAt);
    while (raw.length > 0) {
      const last = raw[raw.length - 1];
      if (last === 0x0a || last === 0x0d || last === 0x20) {
        raw = raw.subarray(0, raw.length - 1);
      } else {
        break;
      }
    }

    const decoded = filter === '' ? raw : decodeStream(raw, filter);
    if (!decoded) {
      continue;
    }
    const content = toLatin1(decoded);
    if (content.length > MAX_CONTENT_LENGTH) {
      continue;
    }
    if (!/\bBT\b/.test(content) || !/(Tj|TJ)/.test(content)) {
      continue;
    }
    streams += 1;
    lines.push(...itemsToLines(parseContentStream(content)));
  }

  return { lines, streams };
}

/* ------------------------------------------------------------------ */
/* Statement lines                                                     */
/* ------------------------------------------------------------------ */

export type PdfStatement = {
  rows: StatementRow[];
  skipped: number;
  dayFirst: boolean;
  lineCount: number;
  /** True when a running balance column told us which way money moved. */
  balanceFound: boolean;
};

const MONTH_WORD = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';

const DATE_AT_START = new RegExp(
  `^(?:(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})` +
    `|(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{2,4})` +
    `|(\\d{1,2})\\s+(${MONTH_WORD})[a-z]*\\s+(\\d{2,4})` +
    `|(${MONTH_WORD})[a-z]*\\s+(\\d{1,2}),?\\s+(\\d{2,4}))`,
  'i'
);

const MONEY_TOKEN = /(?:[-−(]\s*)?(?:\d[\d.,]*[.,]\d{2})\)?(?:\s?(?:CR|DR))?/gi;

type LineRow = {
  date: string;
  description: string;
  amount: number;
  explicitSign: number;
  balance: number | null;
};

function isIncomeWords(description: string): boolean {
  return /salary|payroll|wage|credit|deposit|refund|reversal|interest|received|transfer in/i.test(
    description
  );
}

/** Read statement rows from text lines taken from a PDF. */
export function readPdfStatementRows(lines: string[]): PdfStatement {
  const dateTexts: string[] = [];
  const preliminary: LineRow[] = [];
  let skipped = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (line.length < 8) {
      continue;
    }
    const dateMatch = DATE_AT_START.exec(line);
    if (!dateMatch) {
      continue;
    }
    dateTexts.push(dateMatch[0]);

    const rest = line.slice(dateMatch[0].length).trim();
    const tokens: { value: number; text: string; index: number }[] = [];
    MONEY_TOKEN.lastIndex = 0;
    let match = MONEY_TOKEN.exec(rest);
    while (match) {
      const value = parseStatementAmount(match[0]);
      if (value !== null) {
        tokens.push({ value, text: match[0], index: match.index });
      }
      match = MONEY_TOKEN.exec(rest);
    }
    if (tokens.length === 0) {
      skipped += 1;
      continue;
    }

    const description = rest
      .slice(0, tokens[0]?.index ?? rest.length)
      .replace(/[·•*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (/opening balance|balance (brought|carried) forward|statement total/i.test(description)) {
      continue;
    }

    const last = tokens[tokens.length - 1];
    const hasBalance = tokens.length >= 2;
    const balance = hasBalance ? (last?.value ?? null) : null;
    const candidates = hasBalance ? tokens.slice(0, -1) : tokens;
    const chosen = candidates.find((token) => token.value !== 0) ?? candidates[0];
    if (!chosen) {
      skipped += 1;
      continue;
    }
    const raw = chosen.text;
    const explicitSign = /CR/i.test(raw) ? 1 : /DR/i.test(raw) || /[-−(]/.test(raw) ? -1 : 0;

    preliminary.push({
      date: dateMatch[0],
      description: description || 'Imported entry',
      amount: Math.abs(chosen.value),
      explicitSign,
      balance,
    });
  }

  const dayFirst = detectDayFirst(dateTexts);

  // Balance columns tell us which way the money moved.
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
    const iso = parseStatementDate(row.date, dayFirst);
    if (!iso) {
      skipped += 1;
      continue;
    }

    let sign = row.explicitSign;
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
      date: iso,
      description: row.description.slice(0, 90),
      amount: sign * row.amount,
    });
  }

  return {
    rows,
    skipped,
    dayFirst,
    lineCount: lines.length,
    balanceFound: preliminary.some((row) => row.balance !== null),
  };
}
