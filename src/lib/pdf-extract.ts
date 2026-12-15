import { ensurePdfGlobals } from './pdf-polyfills';
import { extractPdfLines } from './pdf';
import { readPdfStatementRows, type PdfStatement } from './pdf-statement';

/**
 * Read text from a PDF with PDF.js, then fall back to the small built-in
 * reader. PDF.js handles bank fonts and character maps that the small reader
 * cannot. The fallback keeps older files working if PDF.js cannot load.
 */

type SmartItem = {
  str: string;
  x: number;
  y: number;
  fontSize: number;
};

type SmartExtract = {
  lines: string[];
  pages: number;
  reader: 'pdfjs' | 'basic';
  /** Why PDF.js could not start, when the basic reader was used instead. */
  error?: string;
};

type PageProgress = (pagesRead: number, totalPages: number) => void;

/** Stop waiting on PDF.js after this time and try the small reader instead. */
const PDF_READ_TIMEOUT_MS = 45_000;
const TIMEOUT_MESSAGE = 'The PDF reader took too long to answer.';

/** One time limit for the whole PDF.js read, so a slow PDF cannot stall for minutes. */
class ReadDeadline {
  private end: number;

  constructor(ms: number) {
    this.end = Date.now() + ms;
  }

  async run<T>(work: Promise<T>): Promise<T> {
    const ms = this.end - Date.now();
    if (ms <= 0) {
      throw new Error(TIMEOUT_MESSAGE);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(TIMEOUT_MESSAGE)), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new ReadDeadline(ms).run(promise);
}

function itemsToLines(pages: SmartItem[][]): string[] {
  const lines: string[] = [];

  for (const items of pages) {
    const sorted = items
      .filter((item) => item.str.trim() !== '')
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const groups: SmartItem[][] = [];

    for (const item of sorted) {
      const group = groups[groups.length - 1];
      const anchor = group?.[0];
      const tolerance = Math.max(2, Math.min(6, (anchor?.fontSize ?? 10) * 0.45));
      if (group && anchor && Math.abs(anchor.y - item.y) <= tolerance) {
        group.push(item);
      } else {
        groups.push([item]);
      }
    }

    for (const group of groups) {
      const text = group
        .sort((a, b) => a.x - b.x)
        .map((item) => item.str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text !== '') {
        lines.push(text);
      }
    }
  }

  return lines;
}

export async function extractPdfLinesSmart(
  data: Uint8Array,
  onPage?: PageProgress
): Promise<SmartExtract> {
  let pdfError = '';
  try {
    // Hermes lacks TextDecoder and TextEncoder. Add them before PDF.js loads.
    ensurePdfGlobals();
    // Load PDF.js only when a PDF is picked, so the app starts quickly.
    const deadline = new ReadDeadline(PDF_READ_TIMEOUT_MS);
    const { getDocumentProxy } = await import('unpdf');
    const pdf = await deadline.run(getDocumentProxy(new Uint8Array(data)));
    try {
      const totalPages = pdf.numPages;
      if (onPage) {
        // Show the page count while the first page is still loading.
        onPage(0, totalPages);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      const pages: SmartItem[][] = [];
      for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
        const page = await deadline.run(pdf.getPage(pageNumber));
        const content = await deadline.run(page.getTextContent());
        const items: SmartItem[] = [];
        for (const item of content.items) {
          if (!('str' in item) || item.str.trim() === '') continue;
          const transform = 'transform' in item ? item.transform : null;
          const c = transform?.[2] ?? 0;
          const d = transform?.[3] ?? 0;
          const e = transform?.[4] ?? 0;
          const f = transform?.[5] ?? 0;
          items.push({
            str: item.str,
            x: e,
            y: f,
            fontSize: Math.hypot(c, d) || item.height || 10,
          });
        }
        pages.push(items);
        page.cleanup();
        if (onPage) {
          onPage(pageNumber, totalPages);
          // Let the screen paint the new progress before the next page.
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      }
      const lines = itemsToLines(pages);
      if (lines.length > 0) {
        return {
          lines,
          pages: totalPages,
          reader: 'pdfjs',
        };
      }
    } finally {
      await withTimeout(pdf.loadingTask.destroy(), 5000).catch(() => undefined);
    }
  } catch (error) {
    // Use the small reader below.
    pdfError = error instanceof Error ? error.message : String(error);
  }

  const fallback = extractPdfLines(data);
  return {
    lines: fallback.lines,
    pages: fallback.streams,
    reader: 'basic',
    error: pdfError || undefined,
  };
}

export async function readPdfStatement(
  data: Uint8Array,
  onPage?: PageProgress
): Promise<{ extract: SmartExtract; parsed: PdfStatement }> {
  const extract = await extractPdfLinesSmart(data, onPage);
  let parsed = readPdfStatementRows(extract.lines);

  // If PDF.js read text but no rows, try the small reader before giving up.
  if (parsed.rows.length === 0 && extract.reader === 'pdfjs') {
    const fallback = extractPdfLines(data);
    const fallbackParsed = readPdfStatementRows(fallback.lines);
    if (fallbackParsed.rows.length > 0) {
      return {
        extract: {
          lines: fallback.lines,
          pages: fallback.streams,
          reader: 'basic',
          error: extract.error,
        },
        parsed: fallbackParsed,
      };
    }
  }

  return { extract, parsed };
}
