/** Text helpers shared by extraction, analysis and grading. Pure functions, no DOM. */

export const STOPWORDS = new Set(
  (
    'a an the and or but if then else of to in on at by for with from into onto over under as is are was were be been being ' +
    'this that these those it its it\'s they them their there here which who whom whose what when where why how ' +
    'can could may might must shall should will would do does did done have has had having not no nor so such than too very ' +
    'also any all each every some most more many much few other another same both either neither one two three ' +
    'we you your our us he she his her i me my mine yours ours etc e.g i.e via per about above below between among ' +
    'up down out off again further once only own just because while during before after through upon within without'
  ).split(/\s+/),
);

/** Lowercase, strip diacritics and punctuation, collapse whitespace. */
export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalized form used to decide whether two concept titles are the same concept. */
export function conceptKey(title: string): string {
  return normalize(title)
    .replace(/^(the|a|an)\s+/, '')
    .split(' ')
    .map(singular)
    .join(' ');
}

export function singular(w: string): string {
  if (w.length <= 3) return w;
  if (/(ss|us|is)$/.test(w)) return w;
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
  if (/(ches|shes|xes|ses)$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

export function tokens(s: string): string[] {
  return normalize(s).split(' ').filter(Boolean);
}

export function contentWords(s: string): string[] {
  return tokens(s).filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

/** Jaccard similarity of content-word sets (0..1). */
export function similarity(a: string, b: string): number {
  const A = new Set(contentWords(a).map(singular));
  const B = new Set(contentWords(b).map(singular));
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter || 1);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 1 = identical, 0 = nothing in common. */
export function editRatio(a: string, b: string): number {
  const len = Math.max(a.length, b.length);
  return len === 0 ? 1 : 1 - levenshtein(a, b) / len;
}

/** Split prose into sentences, keeping abbreviations like "e.g." intact. */
export function sentences(text: string): string[] {
  const protectedText = text
    .replace(/\b(e\.g|i\.e|etc|vs|cf|Dr|Mr|Mrs|Ms|Prof|Fig|Eq|No)\./gi, (m) => m.replace(/\./g, '\u0000'))
    .replace(/(\d)\.(\d)/g, '$1\u0000$2');
  return protectedText
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((s) => s.replace(/\u0000/g, '.').trim())
    .filter((s) => s.length > 0);
}

export function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut) + '…';
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Regex matching a whole term (case-insensitive, optional plural). */
export function termRegex(term: string, flags = 'gi'): RegExp {
  const body = escapeRegExp(term.trim()).replace(/\s+/g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?:s|es)?(?![\\p{L}\\p{N}])`, flags + (flags.includes('u') ? '' : 'u'));
}

export function countMentions(text: string, term: string): number {
  if (!term.trim()) return 0;
  return (text.match(termRegex(term)) ?? []).length;
}

/** Replace every mention of the term with a blank. */
export function maskTerm(text: string, term: string, blank = '_____'): string {
  return text.replace(termRegex(term), blank);
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && STOPWORDS.has(w) && w.length < 4 ? w : capitalize(w)))
    .join(' ');
}
