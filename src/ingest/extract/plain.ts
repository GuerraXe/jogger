import type { Block } from '../../db/types';

export interface ExtractResult {
  blocks: Block[];
  pageCount?: number;
  warnings: string[];
}

const BULLET = /^\s*(?:[-*•●◦▪‣–]|\(?[a-z]\)|\d{1,2}[.)])\s+/i;
const NUMBERED = /^\s*(?:\(?\d{1,2}[.)]|step\s+\d+[:.)]?)\s+/i;
const SECTION_NUMBER = /^(\d+(?:\.\d+){0,3})\.?\s+(\S.*)$/;

/** Pull **bold** / __bold__ terms out of markdown and return the cleaned text. */
function takeEmphasis(text: string): { text: string; emphasis: string[] } {
  const emphasis: string[] = [];
  const cleaned = text
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_m, a, b) => {
      const t = (a ?? b).trim();
      if (t.split(/\s+/).length <= 6) emphasis.push(t);
      return t;
    })
    .replace(/(?<![\w*])\*([^*\n]+)\*(?!\w)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  return { text: cleaned, emphasis };
}

function pushPara(blocks: Block[], lines: string[], extra: Partial<Block> = {}) {
  if (!lines.length) return;
  const { text, emphasis } = takeEmphasis(lines.join(' ').replace(/\s+/g, ' ').trim());
  if (text) blocks.push({ kind: 'para', text, ...(emphasis.length ? { emphasis } : {}), ...extra });
  lines.length = 0;
}

export function extractMarkdown(src: string): ExtractResult {
  const blocks: Block[] = [];
  const para: string[] = [];
  let inCode = false;
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\t/g, '    ');
    if (/^\s*```/.test(line)) {
      pushPara(blocks, para);
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      if (line.trim()) blocks.push({ kind: 'para', text: line.trim() });
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      pushPara(blocks, para);
      blocks.push({ kind: 'heading', level: h[1].length, text: takeEmphasis(h[2]).text });
      continue;
    }
    if (/^\s*$/.test(line) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      pushPara(blocks, para);
      continue;
    }
    if (/^\s*\|/.test(line)) {
      // table row: keep the cells as text
      pushPara(blocks, para);
      if (/^\s*\|?\s*:?-{2,}/.test(line)) continue;
      const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
      if (cells.length) blocks.push({ kind: 'para', text: cells.join(' — ') });
      continue;
    }
    if (BULLET.test(line)) {
      pushPara(blocks, para);
      const indent = (/^\s*/.exec(line)?.[0].length ?? 0) / 2;
      const { text, emphasis } = takeEmphasis(line.replace(BULLET, '').trim());
      blocks.push({
        kind: 'item',
        text,
        level: Math.floor(indent),
        numbered: NUMBERED.test(line),
        ...(emphasis.length ? { emphasis } : {}),
      });
      continue;
    }
    if (/^\s*>/.test(line)) {
      para.push(line.replace(/^\s*>\s?/, ''));
      continue;
    }
    para.push(line.trim());
  }
  pushPara(blocks, para);
  return { blocks, warnings: [] };
}

/** True when a line of plain text looks like a heading rather than prose. */
export function looksLikeHeading(line: string, next: string | undefined): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 80) return false;
  if (/[.,;:]$/.test(t) && !/^\d+(\.\d+)*\.?\s/.test(t)) return false;
  if (/[=]/.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.length > 12) return false;
  if (SECTION_NUMBER.test(t) && /[A-Za-z]/.test(t) && words.length <= 10) return true;
  if (/^(chapter|unit|module|part|section|lecture|week|topic|lesson)\s+\w+/i.test(t)) return true;
  if (t === t.toUpperCase() && /[A-Z]{3}/.test(t)) return true;
  const caps = words.filter((w) => /^[A-Z0-9]/.test(w)).length;
  const blankAfter = next === undefined || next.trim() === '';
  return blankAfter && caps / words.length >= 0.6 && !/[.!?]$/.test(t);
}

export function headingLevelFromNumber(t: string): number | undefined {
  const m = SECTION_NUMBER.exec(t.trim());
  if (!m) return undefined;
  return Math.min(3, m[1].split('.').length);
}

export function extractPlainText(src: string): ExtractResult {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  const para: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      pushPara(blocks, para);
      continue;
    }
    const prevBlank = i === 0 || !lines[i - 1].trim();
    if (prevBlank && looksLikeHeading(line, lines[i + 1])) {
      pushPara(blocks, para);
      const t = line.trim();
      const level = /^(chapter|unit|module|part)\b/i.test(t) ? 1 : (headingLevelFromNumber(t) ?? (t === t.toUpperCase() ? 1 : 2));
      blocks.push({ kind: 'heading', level, text: t });
      continue;
    }
    if (BULLET.test(line)) {
      pushPara(blocks, para);
      blocks.push({ kind: 'item', text: line.replace(BULLET, '').trim(), numbered: NUMBERED.test(line), level: 0 });
      continue;
    }
    para.push(line.trim());
  }
  pushPara(blocks, para);
  return { blocks, warnings: [] };
}

export { BULLET, NUMBERED };
