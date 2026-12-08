import type { Block } from '../../db/types';
import type { ExtractResult } from './plain';
import { BULLET, NUMBERED, headingLevelFromNumber, looksLikeHeading } from './plain';

/** The slice of the pdf.js API we use; lets tests inject the Node build. */
export interface PdfjsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; useSystemFonts?: boolean }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
    }>;
    destroy(): Promise<void>;
  };
}

interface Line {
  page: number;
  text: string;
  size: number;
  y: number;
  gapBefore: number;
}

interface RawItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

function isTextItem(x: unknown): x is RawItem {
  return typeof x === 'object' && x !== null && typeof (x as RawItem).str === 'string' && Array.isArray((x as RawItem).transform);
}

/** Group a page's text items into visual lines. */
function pageLines(items: RawItem[], page: number): Line[] {
  const parts = items
    .filter((i) => i.str.trim() || i.str === ' ')
    .map((i) => ({
      str: i.str,
      x: i.transform[4],
      y: i.transform[5],
      w: i.width,
      size: Math.round((Math.hypot(i.transform[2], i.transform[3]) || i.height || 10) * 2) / 2,
    }));
  parts.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { y: number; size: number; parts: typeof parts }[] = [];
  for (const p of parts) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - p.y) <= Math.max(2, Math.min(last.size, p.size) * 0.45)) {
      last.parts.push(p);
      last.size = Math.max(last.size, p.size);
    } else lines.push({ y: p.y, size: p.size, parts: [p] });
  }
  const out: Line[] = [];
  let prevY: number | undefined;
  for (const l of lines) {
    l.parts.sort((a, b) => a.x - b.x);
    let text = '';
    let end: number | undefined;
    for (const p of l.parts) {
      if (end !== undefined && p.x - end > p.size * 0.15 && !text.endsWith(' ') && !p.str.startsWith(' ')) text += ' ';
      text += p.str;
      end = p.x + p.w;
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    out.push({ page, text, size: l.size, y: l.y, gapBefore: prevY === undefined ? 0 : prevY - l.y });
    prevY = l.y;
  }
  return out;
}

const PAGE_NUMBER = /^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i;

export async function extractPdfWith(pdfjs: PdfjsLike, data: Uint8Array): Promise<ExtractResult> {
  const warnings: string[] = [];
  let doc;
  // pdf.js takes ownership of the buffer, so give it a copy.
  const task = pdfjs.getDocument({ data: data.slice(), isEvalSupported: false, useSystemFonts: true });
  try {
    doc = await task.promise;
  } catch (e) {
    void task.destroy();
    const msg = e instanceof Error ? e.message : String(e);
    if (/password/i.test(msg)) throw new Error('This PDF is password-protected. Remove the password and try again.');
    throw new Error(`This PDF could not be read (${msg}).`);
  }
  const all: Line[] = [];
  let emptyPages = 0;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const lines = pageLines(content.items.filter(isTextItem), n);
      if (!lines.length) emptyPages++;
      all.push(...lines);
    }
  } finally {
    await task.destroy();
  }
  const pageCount = doc.numPages;
  if (emptyPages === pageCount) {
    warnings.push('No selectable text was found. This looks like a scanned PDF; Jogger cannot read text inside images (no OCR).');
    return { blocks: [], pageCount, warnings };
  }
  if (emptyPages) warnings.push(`${emptyPages} of ${pageCount} pages had no selectable text (scanned pages or images are skipped).`);

  // Running headers and footers: identical text on many pages.
  const freq = new Map<string, Set<number>>();
  for (const l of all) {
    const k = l.text.replace(/\d+/g, '#').toLowerCase();
    if (!freq.has(k)) freq.set(k, new Set());
    freq.get(k)!.add(l.page);
  }
  const repeated = (l: Line) => pageCount >= 3 && (freq.get(l.text.replace(/\d+/g, '#').toLowerCase())?.size ?? 0) >= Math.max(3, pageCount * 0.5);
  const lines = all.filter((l) => !PAGE_NUMBER.test(l.text) && !repeated(l));

  // Body size = most common size, weighted by characters.
  const weight = new Map<number, number>();
  for (const l of lines) weight.set(l.size, (weight.get(l.size) ?? 0) + l.text.length);
  const body = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  const headingSizes = [...new Set(lines.filter((l) => l.size >= body * 1.15 && l.text.length < 100).map((l) => l.size))].sort((a, b) => b - a);
  const levelOf = (size: number) => Math.min(3, headingSizes.indexOf(size) + 1);

  const blocks: Block[] = [];
  let para: string[] = [];
  let paraPage = 0;
  let paraKind: 'para' | 'item' = 'para';
  let paraNumbered = false;
  const flush = () => {
    if (para.length) {
      const text = para
        .join('\n')
        .replace(/(\w)-\n(\w)/g, '$1$2')
        .replace(/\n/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) blocks.push({ kind: paraKind, text, page: paraPage, ...(paraKind === 'item' ? { numbered: paraNumbered, level: 0 } : {}) });
    }
    para = [];
    paraKind = 'para';
    paraNumbered = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const words = l.text.split(' ').length;
    const big = l.size >= body * 1.15 && l.text.length < 100 && words <= 14;
    const numberedHeading =
      !big && l.size >= body * 0.98 && headingLevelFromNumber(l.text) !== undefined && looksLikeHeading(l.text, '') && words <= 10 && !/[.?!:]$/.test(l.text);
    if (big || numberedHeading) {
      flush();
      const prev = blocks[blocks.length - 1];
      // A heading that wraps onto a second line continues the previous heading.
      if (prev?.kind === 'heading' && prev.page === l.page && big && i > 0 && lines[i - 1].size === l.size && l.gapBefore < l.size * 1.6) {
        prev.text += ' ' + l.text;
      } else {
        blocks.push({ kind: 'heading', level: big ? levelOf(l.size) : Math.min(3, (headingLevelFromNumber(l.text) ?? 2) + (headingSizes.length ? 1 : 0)), text: l.text, page: l.page });
      }
      continue;
    }
    const bullet = BULLET.test(l.text);
    const newPara = !para.length || l.page !== paraPage || l.gapBefore > l.size * 1.75 || bullet;
    if (newPara) {
      flush();
      paraPage = l.page;
      if (bullet) {
        paraKind = 'item';
        paraNumbered = NUMBERED.test(l.text);
        para.push(l.text.replace(BULLET, ''));
        continue;
      }
    }
    para.push(l.text);
  }
  flush();
  return { blocks, pageCount, warnings };
}

let browserPdfjs: Promise<PdfjsLike> | undefined;

/** Loads pdf.js on demand in the browser, with its worker served from this site. */
export function loadBrowserPdfjs(): Promise<PdfjsLike> {
  browserPdfjs ??= (async () => {
    const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs as unknown as PdfjsLike;
  })();
  return browserPdfjs;
}
