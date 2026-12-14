import type { CurrencyCode } from './types';

export type Currency = {
  code: CurrencyCode;
  symbol: string;
  name: string;
};

export const CURRENCIES: Currency[] = [
  { code: 'USD', symbol: '$', name: 'US dollar' },
  { code: 'EUR', symbol: '€', name: 'Euro' },
  { code: 'GBP', symbol: '£', name: 'British pound' },
  { code: 'INR', symbol: '₹', name: 'Indian rupee' },
  { code: 'NGN', symbol: '₦', name: 'Nigerian naira' },
  { code: 'KES', symbol: 'KSh', name: 'Kenyan shilling' },
  { code: 'ZAR', symbol: 'R', name: 'South African rand' },
  { code: 'AUD', symbol: 'A$', name: 'Australian dollar' },
  { code: 'CAD', symbol: 'C$', name: 'Canadian dollar' },
];

export function getCurrency(code: CurrencyCode): Currency {
  return CURRENCIES.find((item) => item.code === code) ?? CURRENCIES[0]!;
}

type FormatOptions = {
  /** Show a leading + for income. */
  plus?: boolean;
};

/** Format minor units as money, for example 123456 -> "$1,234.56". */
export function formatMoney(
  minor: number,
  code: CurrencyCode,
  options: FormatOptions = {}
): string {
  const { symbol } = getCurrency(code);
  const negative = minor < 0 || Object.is(minor, -0);
  const value = Math.abs(minor) / 100;
  const parts = value.toFixed(2).split('.');
  const whole = (parts[0] ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = parts[1] ?? '00';
  const sign = negative ? '-' : options.plus ? '+' : '';
  return `${sign}${symbol}${whole}.${fraction}`;
}

/**
 * Read typed text and return minor units.
 * Accepts "12", "12.5", "12.50" and "12,50". Returns null if invalid or zero.
 */
export function parseAmount(input: string): number | null {
  const cleaned = input.replace(/[^0-9.,]/g, '').replace(/,/g, '.');
  if (!cleaned || !/^\d*(\.\d{0,2})?$/.test(cleaned)) {
    return null;
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value * 100);
}

/** Like parseAmount, but allows zero and negative values (for balances). */
export function parseSignedAmount(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  const negative = /^-/.test(trimmed);
  const body = trimmed.replace(/^-/, '');
  if (/^0*(?:[.,]0{0,2})?$/.test(body)) {
    return 0;
  }
  const cents = parseAmount(body);
  if (cents === null) {
    return null;
  }
  return negative ? -cents : cents;
}

/** Turn minor units into text for an amount field: 1234 -> "12.34". */
export function centsToInput(minor: number): string {
  if (!minor) {
    return '';
  }
  return (minor / 100).toFixed(2);
}
