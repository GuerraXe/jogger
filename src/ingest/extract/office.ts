import { unzipSync, strFromU8 } from 'fflate';
import type { Block } from '../../db/types';
import type { ExtractResult } from './plain';
import { BULLET, NUMBERED, headingLevelFromNumber } from './plain';

/**
 * DOCX and PPTX are zip archives of XML. We read the XML with small regular
 * expressions rather than a DOM so the same code runs in the browser, a worker
 * and Node tests.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(code);
    }
    return ENTITIES[e.toLowerCase()] ?? _m;
  });
}

function unzip(data: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(data);
  } catch {
    throw new Error('The file is not a valid Office document (it could not be unzipped).');
  }
}

// ---------------------------------------------------------------- DOCX

export function extractDocx(data: Uint8Array): ExtractResult {
  const files = unzip(data);
  const docXml = files['word/document.xml'];
  if (!docXml) throw new Error('This DOCX has no word/document.xml; it may be damaged.');
  const xml = strFromU8(docXml);
  const stylesXml = files['word/styles.xml'] ? strFromU8(files['word/styles.xml']) : '';

  // Map custom style ids to heading levels via their display names ("heading 1", "Title").
  const styleLevels = new Map<string, number>();
  for (const m of stylesXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const name = /<w:name w:val="([^"]+)"/.exec(m[2])?.[1]?.toLowerCase() ?? '';
    const lvl = /^heading\s*(\d)/.exec(name)?.[1];
    if (lvl) styleLevels.set(m[1], Number(lvl));
    else if (name === 'title') styleLevels.set(m[1], 1);
  }

  const blocks: Block[] = [];
  const warnings: string[] = [];
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  for (const pm of body.matchAll(/<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const p = pm[1] ?? '';
    const styleId = /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1];
    const isList = /<w:numPr>/.test(p);
    const ilvl = Number(/<w:ilvl w:val="(\d+)"/.exec(p)?.[1] ?? 0);
    let text = '';
    const emphasis: string[] = [];
    for (const rm of p.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
      const r = rm[1];
      const bold = /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(r) && !/<w:b w:val="(?:0|false|off)"/.test(r);
      let runText = '';
      for (const tm of r.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)) {
        runText += tm[1] !== undefined ? decodeXml(tm[1]) : ' ';
      }
      if (bold && runText.trim() && runText.trim().split(/\s+/).length <= 6) emphasis.push(runText.trim().replace(/[:.]$/, ''));
      text += runText;
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    let level = styleId ? styleLevels.get(styleId) : undefined;
    if (level === undefined && styleId) {
      const m = /^(?:heading|überschrift|titre)\s*(\d)$/i.exec(styleId) ?? /^Heading(\d)$/.exec(styleId);
      if (m) level = Number(m[1]);
      else if (/^title$/i.test(styleId)) level = 1;
    }
    if (level !== undefined) {
      blocks.push({ kind: 'heading', level: Math.min(level, 4), text });
    } else if (isList || BULLET.test(text)) {
      blocks.push({
        kind: 'item',
        text: text.replace(BULLET, ''),
        level: ilvl,
        numbered: NUMBERED.test(text) || (isList && /<w:numId w:val="\d+"/.test(p) && hasNumberedFormat(files, p)),
        ...(emphasis.length ? { emphasis } : {}),
      });
    } else {
      blocks.push({ kind: 'para', text, ...(emphasis.length ? { emphasis } : {}) });
    }
  }
  if (!blocks.length) warnings.push('No text was found in this document.');
  return { blocks, warnings };
}

let numberingCache: { xml: string; numbered: Set<string> } | undefined;
function hasNumberedFormat(files: Record<string, Uint8Array>, p: string): boolean {
  const numId = /<w:numId w:val="(\d+)"/.exec(p)?.[1];
  const raw = files['word/numbering.xml'];
  if (!numId || !raw) return false;
  const xml = strFromU8(raw);
  if (numberingCache?.xml !== xml) {
    const abstractFmt = new Map<string, string>();
    for (const a of xml.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
      abstractFmt.set(a[1], /<w:numFmt w:val="([^"]+)"/.exec(a[2])?.[1] ?? 'bullet');
    }
    const numbered = new Set<string>();
    for (const n of xml.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
      const abs = /<w:abstractNumId w:val="(\d+)"/.exec(n[2])?.[1];
      const fmt = abs ? abstractFmt.get(abs) : undefined;
      if (fmt && fmt !== 'bullet' && fmt !== 'none') numbered.add(n[1]);
    }
    numberingCache = { xml, numbered };
  }
  return numberingCache.numbered.has(numId);
}

// ---------------------------------------------------------------- PPTX

export function extractPptx(data: Uint8Array): ExtractResult {
  const files = unzip(data);
  const slideNames = Object.keys(files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
  if (!slideNames.length) throw new Error('This PPTX has no slides.');

  // Respect the presentation's slide order when available.
  const order = slideOrder(files);
  if (order.length === slideNames.length) slideNames.sort((a, b) => order.indexOf(a) - order.indexOf(b));

  const blocks: Block[] = [];
  const warnings: string[] = [];
  let emptySlides = 0;
  slideNames.forEach((name, i) => {
    const slide = i + 1;
    const xml = strFromU8(files[name]);
    let gotTitle = false;
    let gotAny = false;
    for (const sp of xml.matchAll(/<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/g)) {
      const shape = sp[1];
      const ph = /<p:ph\b([^>]*)\/?>/.exec(shape)?.[1] ?? '';
      const phType = /type="([^"]+)"/.exec(ph)?.[1];
      const isTitle = phType === 'title' || phType === 'ctrTitle';
      if (phType === 'sldNum' || phType === 'dt' || phType === 'ftr') continue;
      const paras: { text: string; lvl: number; emphasis: string[]; numbered: boolean }[] = [];
      for (const pm of shape.matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
        const p = pm[1] ?? pm[2] ?? '';
        const lvl = Number(/<a:pPr[^>]*lvl="(\d)"/.exec(p)?.[1] ?? 0);
        const numbered = /<a:buAutoNum/.test(p);
        const emphasis: string[] = [];
        let text = '';
        for (const rm of p.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)) {
          const t = [...rm[1].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((x) => decodeXml(x[1])).join('');
          if (/<a:rPr[^>]*\bb="1"/.test(rm[1]) && t.trim() && t.trim().split(/\s+/).length <= 6) emphasis.push(t.trim().replace(/[:.]$/, ''));
          text += t;
        }
        text = text.replace(/\s+/g, ' ').trim();
        if (text) paras.push({ text, lvl, emphasis, numbered });
      }
      if (!paras.length) continue;
      gotAny = true;
      if (isTitle && !gotTitle) {
        gotTitle = true;
        const t = paras.map((p) => p.text).join(' ');
        blocks.push({ kind: 'heading', level: phType === 'ctrTitle' ? 1 : (headingLevelFromNumber(t) ?? 2), text: t, slide });
      } else {
        for (const p of paras) {
          const isBullet = phType === 'body' || phType === undefined || p.lvl > 0;
          blocks.push({
            kind: isBullet && paras.length > 1 ? 'item' : 'para',
            text: p.text.replace(BULLET, ''),
            level: p.lvl,
            numbered: p.numbered || NUMBERED.test(p.text),
            slide,
            ...(p.emphasis.length ? { emphasis: p.emphasis } : {}),
          });
        }
      }
    }
    if (!gotAny) emptySlides++;
  });
  if (emptySlides) warnings.push(`${emptySlides} slide(s) had no text (images or diagrams are not read).`);
  return { blocks, pageCount: slideNames.length, warnings };
}

function slideOrder(files: Record<string, Uint8Array>): string[] {
  const pres = files['ppt/presentation.xml'];
  const rels = files['ppt/_rels/presentation.xml.rels'];
  if (!pres || !rels) return [];
  const relMap = new Map<string, string>();
  for (const m of strFromU8(rels).matchAll(/<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    relMap.set(m[1], 'ppt/' + m[2].replace(/^\.?\/?/, ''));
  }
  for (const m of strFromU8(rels).matchAll(/<Relationship\b[^>]*Target="([^"]+)"[^>]*Id="([^"]+)"/g)) {
    relMap.set(m[2], 'ppt/' + m[1].replace(/^\.?\/?/, ''));
  }
  return [...strFromU8(pres).matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)].map((m) => relMap.get(m[1]) ?? '').filter(Boolean);
}
