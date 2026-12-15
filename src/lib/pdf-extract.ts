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
};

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

export async function extractPdfLinesSmart(data: Uint8Array): Promise<SmartExtract> {
  try {
    // Load PDF.js only when a PDF is picked, so the app starts quickly.
    const { extractTextItems } = await import('unpdf');
    const result = await extractTextItems(new Uint8Array(data));
    const lines = itemsToLines(
      result.items.map((page) =>
        page.map((item) => ({
          str: item.str,
          x: item.x,
          y: item.y,
          fontSize: item.fontSize,
        }))
      )
    );
    if (lines.length > 0) {
      return {
        lines,
        pages: result.totalPages,
        reader: 'pdfjs',
      };
    }
  } catch {
    // Use the small reader below.
  }

  const fallback = extractPdfLines(data);
  return {
    lines: fallback.lines,
    pages: fallback.streams,
    reader: 'basic',
  };
}

export async function readPdfStatement(
  data: Uint8Array
): Promise<{ extract: SmartExtract; parsed: PdfStatement }> {
  const extract = await extractPdfLinesSmart(data);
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
        },
        parsed: fallbackParsed,
      };
    }
  }

  return { extract, parsed };
}
