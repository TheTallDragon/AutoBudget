/**
 * Read search text as an amount in minor units.
 * Accepts "12", "12.5", "12.50", "12,50", "1,234.56" and an optional currency sign.
 * Returns null when the text is not a plain amount, so names are not treated as numbers.
 */
export function parseSearchAmount(query: string): number | null {
  const cleaned = query.trim().replace(/[$€£₹₦\s]/g, '');
  if (!cleaned || !/^[0-9.,]+$/.test(cleaned)) {
    return null;
  }
  let text = cleaned;
  if (/^\d+,\d{1,2}$/.test(text)) {
    // Comma as a decimal mark, for example 12,50.
    text = text.replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(text)) {
    // Comma as a thousands mark, for example 1,234.56.
    text = text.replace(/,/g, '');
  } else if (text.includes(',')) {
    return null;
  }
  if (!/^\d+(\.\d{0,2})?$/.test(text)) {
    return null;
  }
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value * 100);
}

/** True when the query is empty, or matches one of the names or the exact amount. */
export function matchesSearch(query: string, names: string[], amountMinor: number): boolean {
  const text = query.trim().toLowerCase();
  if (!text) {
    return true;
  }
  if (names.some((name) => name.toLowerCase().includes(text))) {
    return true;
  }
  const amount = parseSearchAmount(text);
  return amount !== null && amountMinor === amount;
}
