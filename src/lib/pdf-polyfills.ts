/**
 * Small browser API fallbacks for Hermes on Android and iOS.
 *
 * PDF.js needs TextDecoder, TextEncoder and structuredClone before it loads.
 * Hermes does not provide them, so the PDF reader fails to start without these.
 */

type DecodeOptions = { fatal?: boolean; ignoreBOM?: boolean; stream?: boolean };

type DecoderInput = ArrayBuffer | ArrayBufferView;

type DecoderLike = {
  decode(input?: DecoderInput, options?: DecodeOptions): string;
};

type EncoderLike = {
  encode(input?: string): Uint8Array;
};

type CloneOptions = { transfer?: unknown[] };

type CloneFunction = <T>(value: T, options?: CloneOptions | null) => T;

type GlobalWithPdfApis = {
  TextDecoder?: new (encoding?: string, options?: DecodeOptions) => DecoderLike;
  TextEncoder?: new () => EncoderLike;
  structuredClone?: CloneFunction;
  navigator?: { platform: string; userAgent: string };
};

const WINDOWS_1252: Record<number, number> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};

function bytesFrom(input: DecoderInput): Uint8Array {
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

function decodeUtf8(bytes: Uint8Array, fatal: boolean): string {
  let output = '';
  let index = 0;

  while (index < bytes.length) {
    const first = bytes[index] ?? 0;
    index += 1;
    if (first < 0x80) {
      output += String.fromCharCode(first);
      continue;
    }

    let extra = 0;
    let codePoint = 0;
    if ((first & 0xe0) === 0xc0) {
      extra = 1;
      codePoint = first & 0x1f;
    } else if ((first & 0xf0) === 0xe0) {
      extra = 2;
      codePoint = first & 0x0f;
    } else if ((first & 0xf8) === 0xf0) {
      extra = 3;
      codePoint = first & 0x07;
    } else {
      if (fatal) throw new TypeError('Invalid UTF-8 data');
      output += '\ufffd';
      continue;
    }

    if (index + extra > bytes.length) {
      if (fatal) throw new TypeError('Invalid UTF-8 data');
      output += '\ufffd';
      break;
    }

    let valid = true;
    for (let step = 0; step < extra; step += 1) {
      const next = bytes[index] ?? 0;
      index += 1;
      if ((next & 0xc0) !== 0x80) {
        valid = false;
        break;
      }
      codePoint = (codePoint << 6) | (next & 0x3f);
    }

    if (
      !valid ||
      codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
      (extra === 1 && codePoint < 0x80) ||
      (extra === 2 && codePoint < 0x800) ||
      (extra === 3 && codePoint < 0x10000)
    ) {
      if (fatal) throw new TypeError('Invalid UTF-8 data');
      output += '\ufffd';
      continue;
    }

    if (codePoint <= 0xffff) {
      output += String.fromCharCode(codePoint);
    } else {
      const adjusted = codePoint - 0x10000;
      output += String.fromCharCode(0xd800 + (adjusted >> 10), 0xdc00 + (adjusted & 0x3ff));
    }
  }

  return output;
}

function decodeUtf16(bytes: Uint8Array, bigEndian: boolean, fatal: boolean): string {
  if (bytes.length % 2 === 1 && fatal) {
    throw new TypeError('Invalid UTF-16 data');
  }
  let output = '';
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1] ?? 0;
    const code = bigEndian ? (first << 8) | second : first | (second << 8);
    output += String.fromCharCode(code);
  }
  return output;
}

function decodeSingleByte(bytes: Uint8Array): string {
  let output = '';
  for (const byte of bytes) {
    output += String.fromCharCode(WINDOWS_1252[byte] ?? byte);
  }
  return output;
}

class FallbackTextDecoder implements DecoderLike {
  private encoding: string;
  private fatal: boolean;
  private ignoreBOM: boolean;

  constructor(encoding = 'utf-8', options: DecodeOptions = {}) {
    const label = encoding.trim().toLowerCase();
    if (label === 'utf-16' || label === 'utf-16le' || label === 'ucs-2') {
      this.encoding = 'utf-16le';
    } else if (label === 'utf-16be') {
      this.encoding = 'utf-16be';
    } else if (
      label === 'iso-8859-1' ||
      label === 'latin1' ||
      label === 'windows-1252' ||
      label === 'ascii' ||
      label === 'us-ascii'
    ) {
      this.encoding = 'windows-1252';
    } else {
      this.encoding = 'utf-8';
    }
    this.fatal = options.fatal === true;
    this.ignoreBOM = options.ignoreBOM === true;
  }

  decode(input?: DecoderInput, _options?: DecodeOptions): string {
    if (!input) {
      return '';
    }
    let bytes = bytesFrom(input);
    if (bytes.length === 0) {
      return '';
    }

    if (this.encoding === 'utf-8') {
      if (
        !this.ignoreBOM &&
        bytes.length >= 3 &&
        bytes[0] === 0xef &&
        bytes[1] === 0xbb &&
        bytes[2] === 0xbf
      ) {
        bytes = bytes.subarray(3);
      }
      return decodeUtf8(bytes, this.fatal);
    }

    if (this.encoding === 'utf-16le' || this.encoding === 'utf-16be') {
      let bigEndian = this.encoding === 'utf-16be';
      if (bytes.length >= 2) {
        if (bytes[0] === 0xff && bytes[1] === 0xfe) {
          bigEndian = false;
          bytes = bytes.subarray(2);
        } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
          bigEndian = true;
          bytes = bytes.subarray(2);
        }
      }
      return decodeUtf16(bytes, bigEndian, this.fatal);
    }

    return decodeSingleByte(bytes);
  }
}

class FallbackTextEncoder implements EncoderLike {
  encode(input = ''): Uint8Array {
    const bytes: number[] = [];
    for (let index = 0; index < input.length; index += 1) {
      let codePoint = input.charCodeAt(index);
      if (codePoint >= 0xd800 && codePoint <= 0xdbff && index + 1 < input.length) {
        const low = input.charCodeAt(index + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          codePoint = 0x10000 + ((codePoint - 0xd800) << 10) + (low - 0xdc00);
          index += 1;
        }
      }
      if (codePoint < 0x80) {
        bytes.push(codePoint);
      } else if (codePoint < 0x800) {
        bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
      } else if (codePoint < 0x10000) {
        bytes.push(
          0xe0 | (codePoint >> 12),
          0x80 | ((codePoint >> 6) & 0x3f),
          0x80 | (codePoint & 0x3f)
        );
      } else {
        bytes.push(
          0xf0 | (codePoint >> 18),
          0x80 | ((codePoint >> 12) & 0x3f),
          0x80 | ((codePoint >> 6) & 0x3f),
          0x80 | (codePoint & 0x3f)
        );
      }
    }
    return new Uint8Array(bytes);
  }
}

function cloneValue<T>(value: T, seen: Map<object, unknown>): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  const object = value as unknown as object;
  const existing = seen.get(object);
  if (existing !== undefined) {
    return existing as T;
  }

  if (value instanceof ArrayBuffer) {
    return value.slice(0) as unknown as T;
  }

  if (ArrayBuffer.isView(value)) {
    const view = value as unknown as {
      buffer: ArrayBuffer;
      byteOffset: number;
      byteLength: number;
      constructor: new (buffer: ArrayBuffer) => unknown;
    };
    const copy = new Uint8Array(view.byteLength);
    copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    if (value instanceof DataView) {
      return new DataView(copy.buffer) as unknown as T;
    }
    return new view.constructor(copy.buffer) as T;
  }

  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }

  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags) as unknown as T;
  }

  if (value instanceof Map) {
    const copy = new Map<unknown, unknown>();
    seen.set(object, copy);
    for (const [key, item] of value) {
      copy.set(cloneValue(key, seen), cloneValue(item, seen));
    }
    return copy as unknown as T;
  }

  if (value instanceof Set) {
    const copy = new Set<unknown>();
    seen.set(object, copy);
    for (const item of value) {
      copy.add(cloneValue(item, seen));
    }
    return copy as unknown as T;
  }

  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(object, copy);
    for (const item of value) {
      copy.push(cloneValue(item, seen));
    }
    return copy as unknown as T;
  }

  if (value instanceof Error) {
    const copy = new Error(value.message) as Error & Record<string, unknown>;
    copy.name = value.name;
    seen.set(object, copy);
    for (const key of Object.keys(value)) {
      copy[key] = cloneValue((value as unknown as Record<string, unknown>)[key], seen);
    }
    return copy as unknown as T;
  }

  const copy: Record<string, unknown> = {};
  seen.set(object, copy);
  for (const key of Object.keys(value)) {
    copy[key] = cloneValue((value as Record<string, unknown>)[key], seen);
  }
  return copy as unknown as T;
}

type MarkedClone = CloneFunction & { __pdfCloneSafe?: boolean };

/**
 * PDF.js sends messages with `structuredClone(value, null)`. Expo's phone polyfill
 * throws on a null second argument, which stops the PDF reader. Replace it with a
 * version that accepts null and falls back to our own clone when needed.
 */
function installStructuredClone(scope: GlobalWithPdfApis): void {
  const existing = scope.structuredClone as MarkedClone | undefined;
  if (existing?.__pdfCloneSafe) {
    return;
  }
  const fallback = <T>(value: T): T => cloneValue(value, new Map<object, unknown>());
  let wrapper: MarkedClone = fallback;
  if (typeof existing === 'function') {
    wrapper = <T>(value: T, options?: CloneOptions | null): T => {
      try {
        return existing(value, options == null ? undefined : options);
      } catch {
        return fallback(value);
      }
    };
  }
  wrapper.__pdfCloneSafe = true;
  scope.structuredClone = wrapper;
}

/** Add the browser APIs that PDF.js expects on Hermes. Safe to call more than once. */
export function ensurePdfGlobals(): void {
  const scope = globalThis as unknown as GlobalWithPdfApis;
  if (typeof scope.TextDecoder === 'undefined') {
    scope.TextDecoder = FallbackTextDecoder;
  }
  if (typeof scope.TextEncoder === 'undefined') {
    scope.TextEncoder = FallbackTextEncoder;
  }
  installStructuredClone(scope);
  if (typeof scope.navigator === 'undefined') {
    scope.navigator = { platform: '', userAgent: '' };
  }
}
