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

/**
 * Lowercase name with store numbers, reference codes and filler words removed.
 * Keeps letters and numbers from every script, so names like КИЇВСТАР or 東京ガス stay apart.
 */
export function merchantKey(description: string): string {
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
