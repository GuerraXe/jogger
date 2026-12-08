/**
 * Deterministic course analysis: turns extracted document blocks into a
 * knowledge map (concepts with sources, flags, prerequisites) and an editable
 * curriculum (units > lessons > concepts). Works with no AI at all; AI can later
 * refine the draft, but this is always the baseline.
 */
import type { Block, ConceptFlag, ConceptKind, DocImportance, DocKind, ProcessingProblem, SourceRef } from '../db/types';
import {
  STOPWORDS,
  conceptKey,
  contentWords,
  countMentions,
  normalize,
  sentences,
  similarity,
  singular,
  titleCase,
  truncate,
} from '../lib/text';

export interface DocInput {
  id: string;
  name: string;
  kind: DocKind;
  blocks: Block[];
  importance: DocImportance;
  excluded: boolean;
  warnings?: string[];
}

export interface DraftConcept {
  key: string;
  title: string;
  explanation: string;
  kind: ConceptKind;
  sources: SourceRef[];
  examples: string[];
  formula?: string;
  steps?: string[];
  flags: Set<ConceptFlag>;
  importance: number;
  difficulty: 1 | 2 | 3;
  prerequisites: string[]; // keys
  related: string[]; // keys
  docIds: Set<string>;
  definitions: { docId: string; docName: string; text: string }[];
  irrelevant: boolean;
}

export interface DraftLesson {
  title: string;
  conceptKeys: string[];
}

export interface DraftUnit {
  title: string;
  description: string;
  lessons: DraftLesson[];
}

export interface DraftProblem {
  prompt: string;
  answer?: string;
  conceptKey: string;
  source: SourceRef;
}

export interface CourseDraft {
  title: string;
  description: string;
  units: DraftUnit[];
  concepts: Map<string, DraftConcept>;
  problems: ProcessingProblem[];
  coverage: { docId: string; docName: string; blocks: number; usedBlocks: number; concepts: number }[];
  objectives: string[];
  practice: DraftProblem[];
}

// ------------------------------------------------------------------ patterns

const PRACTICE_TITLE = /\b(practice|exercises?|homework|problem sets?|problems|review questions|self[- ]check|quiz|worksheet|questions)\b/i;
const OBJECTIVE_TITLE = /\b(learning )?(objectives?|outcomes|goals|aims)\b|by the end of this/i;
const GLOSSARY_TITLE = /\b(glossary|key terms|vocabulary|definitions|terminology)\b/i;
const SKIP_TITLE = /\b(references|bibliography|acknowledg(e)?ments|further reading|table of contents|contents|index|about the author|copyright|appendix [a-z]$)\b/i;
const GENERIC_TITLE =
  /^(introduction|intro|overview|summary|conclusions?|recap|review|examples?|notes?|background|motivation|preface|outline|agenda|key points|takeaways|discussion|wrap[- ]up|next steps|questions\??|thank you|part \w+|chapter \w+|unit \w+|module \w+|lecture \w+|week \w+|section \w+|lesson \w+)$/i;
const OBJECTIVE_SENTENCE = /\b(students?|you|learners?)\s+(will|should|must)\s+(be able to|understand|know|learn)\b/i;
const EMPHASIS_WORDS = /\b(important|key|crucial|essential|remember|note that|must know|on the exam|will be tested|critical|fundamental|central)\b/i;
const EXAMPLE_WORDS = /\b(for example|for instance|e\.g\.|such as|consider|example:|suppose)\b/i;

const BAD_TERM_START = new Set([
  'this', 'that', 'these', 'those', 'it', 'there', 'here', 'each', 'one', 'which', 'what', 'such', 'all', 'some', 'both',
  'every', 'for', 'our', 'we', 'you', 'they', 'he', 'she', 'its', 'his', 'her', 'their', 'first', 'second', 'third', 'next', 'last',
  'final', 'following', 'another', 'other', 'many', 'most', 'much', 'more', 'less', 'no', 'not', 'if', 'when', 'while', 'then',
  'so', 'thus', 'hence', 'therefore', 'however', 'also', 'note', 'example', 'answer', 'solution', 'hint', 'step', 'figure',
  'table', 'see', 'question', 'result', 'goal', 'aim', 'purpose', 'idea', 'reason', 'problem', 'difference', 'main', 'only',
  'same', 'key', 'important', 'remember', 'warning', 'tip', 'source', 'today', 'now', 'why', 'how', 'where', 'who', 'my',
]);

const DEF_LEAD = /^(?:(?:an?|the|any|one|some)\b|defined as\b|called\b|known as\b|said to be\b|a set\b|the set\b|the process\b|the study\b|when\b|how\b|what\b)/i;

function cleanHeading(t: string): string {
  return t
    .replace(/^(?:\d+(?:\.\d+)*\.?|[IVXLC]+\.|[A-Z]\.)\s+/, '')
    .replace(/^(?:chapter|unit|module|part|section|lecture|week|topic|lesson)\s+[\w.]+\s*[:.–—-]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function plausibleTerm(term: string): boolean {
  const t = term.trim().replace(/^["“'(]+|["”')]+$/g, '');
  if (t.length < 3 || t.length > 60) return false;
  const words = t.split(/\s+/);
  if (words.length > 6) return false;
  if (!/^[\p{L}]/u.test(t)) return false;
  const first = words[0].toLowerCase();
  const lastWord = words[words.length - 1].toLowerCase();
  if (BAD_TERM_START.has(first)) return false;
  if (STOPWORDS.has(lastWord) && lastWord.length < 5) return false;
  if (/[.!?;]/.test(t)) return false;
  if (/\b(is|are|was|were|has|have|can|will|does|do)\b/i.test(t)) return false;
  if (/^\d/.test(t)) return false;
  return true;
}

function stripArticle(t: string): string {
  return t.replace(/^(?:an?|the)\s+/i, '').replace(/^["“'(]+|["”')]+$/g, '').trim();
}

/** Formats a term for display without destroying acronyms or proper nouns. */
function displayTerm(t: string): string {
  const s = stripArticle(t);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const FORMULA_LINE = /^[^=≠≤≥<>]{1,60}(=|≠|≤|≥)[^=]{1,120}$/;
export function looksLikeFormula(s: string): boolean {
  const t = s.trim();
  if (t.length > 160 || !FORMULA_LINE.test(t)) return false;
  const words = t.split(/\s+/).filter((w) => /^[a-z]{4,}$/i.test(w) && !/^(where|then|with|det|log|sin|cos|tan|exp|lim|max|min|sum|rank|span|trace)$/i.test(w));
  return words.length <= 4;
}

export interface DefinitionHit {
  term: string;
  definition: string;
  kind: ConceptKind;
  formula?: string;
}

/** Recognises a definition in a sentence or glossary line. */
export function matchDefinition(sentence: string, allowColon: boolean): DefinitionHit | undefined {
  const s = sentence.trim().replace(/\s+/g, ' ');
  if (s.length < 12) return undefined;

  // "Term: definition" / "Term — definition" (glossary style).
  if (allowColon) {
    const m = /^([^:—–]{2,60}?)\s*(?::|—|–|\s-\s)\s*(.{6,})$/.exec(s);
    if (m && plausibleTerm(m[1])) {
      const term = m[1].trim();
      const rest = m[2].trim();
      if (looksLikeFormula(rest)) return { term: displayTerm(term), definition: rest, kind: 'formula', formula: rest };
      if (rest.split(/\s+/).length >= 3) return { term: displayTerm(term), definition: rest.replace(/^[a-z]/, (c) => c.toUpperCase()), kind: 'definition' };
    }
  }

  // "X is called Y." / "X is known as Y."
  const called = /^(.{10,}?)\s+(?:is|are)\s+(?:called|known as|termed|referred to as|named)\s+(?:an?\s+|the\s+)?["“]?([^,.;"”]{2,50}?)["”]?\s*\.?$/i.exec(s);
  if (called && plausibleTerm(called[2])) {
    return { term: displayTerm(called[2]), definition: s, kind: 'definition' };
  }

  // "A matrix is called invertible if ..." defines the adjective, not the subject.
  const calledIf = /^.{2,60}?\s+(?:is|are)\s+(?:called|said to be|known as)\s+["“]?([^,.;"”]{2,40}?)["”]?\s+(?:if|when|whenever|provided|exactly when|precisely when)\b.{4,}$/i.exec(s);
  if (calledIf && plausibleTerm(calledIf[1])) {
    return { term: displayTerm(calledIf[1]), definition: s, kind: 'definition' };
  }

  // "X is a/an/the ...", "X refers to ...", "X means ...", "X is defined as ..."
  const isDef = /^(.{2,60}?)(?:,\s*(?:also\s+)?(?:called|known as)\s+[^,]{2,40},)?\s+(is|are|refers to|refer to|means|denotes|describes|is defined as|are defined as)\s+(.{8,})$/i.exec(s);
  if (isDef) {
    const term = stripArticle(isDef[1]);
    const verb = isDef[2].toLowerCase();
    const rest = isDef[3];
    const leadOk = verb === 'is' || verb === 'are' ? DEF_LEAD.test(rest) && !/^(?:an?|the)\s+(?:example|way|good|great|bad|important|key|common|simple|easy)\b/i.test(rest) : true;
    if (leadOk && plausibleTerm(term) && !/\bused\b/.test(rest.slice(0, 12))) {
      return { term: displayTerm(term), definition: s, kind: 'definition' };
    }
  }
  return undefined;
}

// ------------------------------------------------------------------ sections

interface Section {
  doc: DocInput;
  path: string[]; // cleaned heading titles, outermost first
  levels: number[];
  blocks: { block: Block; index: number }[];
  special?: 'practice' | 'objective' | 'glossary' | 'skip';
}

function refFor(doc: DocInput, block: Block, path: string[], excerpt?: string): SourceRef {
  const section = path[path.length - 1];
  const location = block.page ? `p. ${block.page}` : block.slide ? `slide ${block.slide}` : section ? `§ ${section}` : 'document';
  return {
    docId: doc.id,
    docName: doc.name,
    location,
    ...(block.page ? { page: block.page } : {}),
    ...(block.slide ? { slide: block.slide } : {}),
    ...(section ? { section } : {}),
    ...(excerpt ? { excerpt: truncate(excerpt, 240) } : {}),
  };
}

function splitSections(doc: DocInput): Section[] {
  const out: Section[] = [];
  const stack: { level: number; title: string }[] = [];
  let cur: Section = { doc, path: [], levels: [], blocks: [] };
  out.push(cur);
  doc.blocks.forEach((block, index) => {
    if (block.kind === 'heading') {
      const level = block.level ?? 2;
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, title: cleanHeading(block.text) || block.text });
      cur = { doc, path: stack.map((s) => s.title), levels: stack.map((s) => s.level), blocks: [{ block, index }] };
      out.push(cur);
    } else cur.blocks.push({ block, index });
  });
  for (const s of out) {
    if (s.path.some((t) => SKIP_TITLE.test(t))) s.special = 'skip';
    else if (s.path.some((t) => OBJECTIVE_TITLE.test(t))) s.special = 'objective';
    else if (s.path.some((t) => GLOSSARY_TITLE.test(t))) s.special = 'glossary';
    else if (s.path.some((t) => PRACTICE_TITLE.test(t) && t.split(/\s+/).length <= 5)) s.special = 'practice';
  }
  return out;
}

function sectionText(s: Section): string {
  return s.blocks
    .filter((b) => b.block.kind !== 'heading')
    .map((b) => b.block.text)
    .join(' ');
}

function docTitleFromName(name: string): string {
  return titleCase(
    name
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

// ------------------------------------------------------------------ main

export function analyzeDocuments(docsIn: DocInput[]): CourseDraft {
  const docs = docsIn.filter((d) => !d.excluded);
  const problems: ProcessingProblem[] = [];
  for (const d of docsIn) for (const w of d.warnings ?? []) problems.push({ severity: 'warning', message: `${d.name}: ${w}`, docId: d.id });
  for (const d of docsIn.filter((x) => x.excluded)) problems.push({ severity: 'info', message: `${d.name} was excluded and not processed.`, docId: d.id });

  const concepts = new Map<string, DraftConcept>();
  const usedBlocks = new Set<string>();
  const objectives: string[] = [];
  const practiceRaw: { text: string; answer?: string; ref: SourceRef }[] = [];
  const glossaryKeys = new Set<string>();

  // Draft units are keyed by normalized title so documents covering the same topic merge.
  const units: { title: string; key: string; lessons: { title: string; key: string; conceptKeys: string[]; text: string }[]; text: string }[] = [];
  const findUnit = (title: string) => {
    const hit = units.find((u) => u.key === normalize(title) || similarity(u.title, title) >= 0.7);
    if (hit) return hit;
    const u = { title, key: normalize(title), lessons: [] as (typeof units)[number]['lessons'], text: '' };
    units.push(u);
    return u;
  };
  const findLesson = (u: (typeof units)[number], title: string) => {
    const hit = u.lessons.find((l) => l.key === normalize(title) || similarity(l.title, title) >= 0.75);
    if (hit) return hit;
    const l = { title, key: normalize(title), conceptKeys: [] as string[], text: '' };
    u.lessons.push(l);
    return l;
  };

  let courseTitle = '';
  let courseIntro = '';

  const addConcept = (
    hit: DefinitionHit,
    doc: DocInput,
    ref: SourceRef,
    lesson: (typeof units)[number]['lessons'][number] | undefined,
    blockId: string,
    emphasized: boolean,
  ): DraftConcept | undefined => {
    const key = conceptKey(hit.term);
    if (!key || key.length < 2) return undefined;
    usedBlocks.add(blockId);
    let c = concepts.get(key);
    if (c) {
      if (!c.sources.some((s) => s.docId === ref.docId && s.location === ref.location)) c.sources.push(ref);
      if (!c.docIds.has(doc.id)) c.docIds.add(doc.id);
      if (hit.kind === 'definition' || hit.kind === 'formula') {
        c.definitions.push({ docId: doc.id, docName: doc.name, text: hit.definition });
        // A real definition beats a heading-derived summary.
        if (c.kind === 'term' && hit.kind === 'definition') {
          c.kind = 'definition';
          c.explanation = hit.definition;
        }
      }
      if (emphasized) c.flags.add('emphasized');
      return c;
    }
    c = {
      key,
      title: hit.term,
      explanation: hit.definition,
      kind: hit.kind,
      sources: [ref],
      examples: [],
      ...(hit.formula ? { formula: hit.formula } : {}),
      flags: new Set(emphasized ? ['emphasized'] : []),
      importance: 1,
      difficulty: 1,
      prerequisites: [],
      related: [],
      docIds: new Set([doc.id]),
      definitions: hit.kind === 'term' ? [] : [{ docId: doc.id, docName: doc.name, text: hit.definition }],
      irrelevant: doc.importance === 'irrelevant',
    };
    concepts.set(key, c);
    if (lesson) lesson.conceptKeys.push(key);
    return c;
  };

  let runIntro: string | undefined;
  for (const doc of docs) {
    const sections = splitSections(doc);
    const headingCounts = new Map<number, number>();
    for (const s of sections) {
      if (!s.levels.length || s.special) continue;
      const lv = s.levels[s.levels.length - 1];
      headingCounts.set(lv, (headingCounts.get(lv) ?? 0) + 1);
    }
    const levels = [...headingCounts.keys()].sort((a, b) => a - b);
    let unitLevel = levels.find((l) => (headingCounts.get(l) ?? 0) >= 2);
    const titleHeading = sections.find((s) => s.levels.length && (unitLevel === undefined || s.levels[s.levels.length - 1] < unitLevel));
    const docTitle = titleHeading ? titleHeading.path[titleHeading.path.length - 1] : docTitleFromName(doc.name);
    if (!courseTitle) courseTitle = docTitle;
    let lessonLevel = unitLevel === undefined ? undefined : levels.find((l) => l > unitLevel!);
    let singleUnit = false;
    if (unitLevel === undefined) singleUnit = true;
    else if (lessonLevel === undefined && (headingCounts.get(unitLevel) ?? 0) > 8) {
      // A flat run of many headings (e.g. slide titles): one unit, headings as lessons.
      singleUnit = true;
      lessonLevel = unitLevel;
      unitLevel = undefined;
    }

    for (const s of sections) {
      if (s.special === 'skip') {
        problems.push({ severity: 'info', message: `${doc.name}: skipped "${s.path[s.path.length - 1]}" (reference material).`, docId: doc.id });
        continue;
      }
      const at = (lv: number | undefined) => {
        if (lv === undefined) return undefined;
        const i = s.levels.findIndex((x) => x >= lv);
        return i >= 0 ? s.path[i] : undefined;
      };
      const unitTitle = singleUnit ? docTitle : (at(unitLevel) ?? s.path[0] ?? docTitle);
      const lessonTitle = at(lessonLevel) ?? (unitTitle === docTitle && !singleUnit ? 'Overview' : unitTitle);
      const isTitleOnly = !singleUnit && unitLevel !== undefined && (!s.levels.length || s.levels[s.levels.length - 1] < unitLevel);

      if (s.special === 'objective') {
        for (const { block, index } of s.blocks) {
          if (block.kind === 'heading') continue;
          for (const sent of block.kind === 'item' ? [block.text] : sentences(block.text)) {
            if (sent.length > 8) objectives.push(sent.replace(/^[-•*]\s*/, ''));
          }
          usedBlocks.add(`${doc.id}:${index}`);
        }
        continue;
      }
      if (s.special === 'practice') {
        let last: (typeof practiceRaw)[number] | undefined;
        for (const { block, index } of s.blocks) {
          if (block.kind === 'heading') continue;
          const ans = /^(?:answer|solution|ans\.?)\s*[:.-]\s*(.+)$/i.exec(block.text);
          if (ans && last) last.answer = ans[1].trim();
          else if (block.text.length > 15) {
            last = { text: block.text, ref: refFor(doc, block, s.path, block.text) };
            practiceRaw.push(last);
          }
          usedBlocks.add(`${doc.id}:${index}`);
        }
        continue;
      }

      // A short intro under the document title (a subtitle or course blurb) describes the course; it is not a lesson.
      if (s === titleHeading && isTitleOnly && !singleUnit) {
        const body = s.blocks.filter((b) => b.block.kind !== 'heading');
        if (body.length <= 2 && body.every((b) => b.block.text.length < 400)) {
          if (!courseIntro) courseIntro = body.map((b) => b.block.text).join(' ');
          for (const b of body) usedBlocks.add(`${doc.id}:${b.index}`);
          continue;
        }
      }

      const unit = s.special === 'glossary' ? undefined : findUnit(unitTitle);
      const lesson = unit && !isTitleOnly ? findLesson(unit, lessonTitle) : unit && isTitleOnly && s.blocks.length > 1 ? findLesson(unit, 'Overview') : undefined;
      const text = sectionText(s);
      if (unit) unit.text += ' ' + text;
      if (lesson) lesson.text += ' ' + text;

      // Procedures: runs of 3+ numbered items.
      let run: { block: Block; index: number }[] = [];
      const flushRun = (introText: string | undefined) => {
        if (run.length >= 3) {
          const steps = run.map((r) => r.block.text.replace(/^step\s*\d+\s*[:.)-]?\s*/i, '').trim());
          let title = '';
          const intro = introText?.trim();
          if (intro) {
            const m = /(?:to|how to)\s+(.{3,60}?)(?:,|:|\s+follow|\s+do|\s+use|$)/i.exec(intro) ?? /^(.{3,60}?)\s*(?:steps|procedure|algorithm|method)?\s*:$/i.exec(intro);
            if (m) title = /how to|^to\b/i.test(intro) ? `How to ${m[1].replace(/^how to\s+/i, '')}` : m[1];
          }
          if (!title) title = `${s.path[s.path.length - 1] ?? docTitle}: steps`;
          const first = run[0];
          const c = addConcept(
            { term: displayTerm(title), definition: `${intro ? intro + ' ' : ''}${steps.map((st, i) => `(${i + 1}) ${st}`).join(' ')}`, kind: 'procedure' },
            doc,
            refFor(doc, first.block, s.path, steps.join(' → ')),
            lesson,
            `${doc.id}:${first.index}`,
            false,
          );
          if (c && !c.steps) {
            c.kind = 'procedure';
            c.steps = steps;
          }
          for (const r of run) usedBlocks.add(`${doc.id}:${r.index}`);
        }
        run = [];
      };

      let prevText: string | undefined;
      let lastConcept: DraftConcept | undefined;
      const conceptsBefore = concepts.size;
      for (const { block, index } of s.blocks) {
        if (block.kind === 'heading') continue;
        const blockId = `${doc.id}:${index}`;
        const isStep = (block.kind === 'item' && block.numbered) || /^step\s*\d+\b/i.test(block.text);
        if (isStep) {
          run.push({ block, index });
          continue;
        }
        if (run.length) flushRun(runIntro);
        const parts = block.kind === 'item' ? [block.text] : sentences(block.text);
        for (const sent of parts) {
          const emph = EMPHASIS_WORDS.test(sent);
          if (OBJECTIVE_SENTENCE.test(sent)) objectives.push(sent);
          const hit = matchDefinition(sent, block.kind === 'item' || parts.length === 1 || s.special === 'glossary');
          if (hit) {
            const c = addConcept(hit, doc, refFor(doc, block, s.path, sent), lesson, blockId, emph);
            if (c && s.special === 'glossary') glossaryKeys.add(c.key);
            lastConcept = c ?? lastConcept;
            continue;
          }
          if (looksLikeFormula(sent)) {
            const named = /^(.{3,50}?)\s*[:]\s*(.+)$/.exec(sent);
            const lhs = sent.split(/=|≠|≤|≥/)[0].trim();
            const intro = prevText && /:\s*$/.test(prevText) ? prevText.replace(/:\s*$/, '') : undefined;
            const introName = intro ? /(?:the\s+)?([\w\s-]{3,40}?)\s+(?:is|are|formula|equation|rule)\b/i.exec(intro)?.[1] : undefined;
            const title = named && plausibleTerm(named[1]) ? displayTerm(named[1]) : introName && plausibleTerm(introName) ? displayTerm(introName) : `Formula for ${lhs}`;
            const formula = named ? named[2].trim() : sent.trim();
            const c = addConcept(
              { term: title, definition: intro ? `${intro}: ${formula}` : formula, kind: 'formula', formula },
              doc,
              refFor(doc, block, s.path, sent),
              lesson,
              blockId,
              emph,
            );
            if (c && !c.formula) c.formula = formula;
            lastConcept = c ?? lastConcept;
            continue;
          }
          // Terms the author emphasised (bold) inside a sentence.
          const emphTerms = (block.emphasis ?? []).filter((t) => plausibleTerm(t) && sent.includes(t));
          let consumed = false;
          for (const t of emphTerms) {
            if (concepts.has(conceptKey(t))) continue;
            if (sent.length < 30) continue;
            addConcept({ term: displayTerm(t), definition: sent, kind: 'definition' }, doc, refFor(doc, block, s.path, sent), lesson, blockId, true);
            consumed = true;
          }
          if (consumed) continue;
          // Examples and context for already-known concepts.
          const mentioned = [...concepts.values()].filter((c) => countMentions(sent, c.title) > 0);
          const target = EXAMPLE_WORDS.test(sent) ? (mentioned[0] ?? lastConcept) : undefined;
          if (target && target.examples.length < 4 && !target.examples.includes(sent) && sent !== target.explanation) {
            target.examples.push(sent);
            usedBlocks.add(blockId);
          } else {
            for (const c of mentioned) {
              if (c.examples.length < 3 && sent.length > 40 && sent !== c.explanation && !c.examples.includes(sent)) {
                c.examples.push(sent);
                usedBlocks.add(blockId);
                break;
              }
            }
          }
          if (emph) for (const c of mentioned) c.flags.add('emphasized');
          // "It is the most important technique…" right after a definition.
          if (emph && !mentioned.length && lastConcept && /^(it|this|these|they)\b/i.test(sent)) lastConcept.flags.add('emphasized');
        }
        prevText = block.text;
        runIntro = block.text;
      }
      if (run.length) flushRun(runIntro);
      runIntro = undefined;

      // A specific lesson heading names a topic: make it a concept if nothing defined it.
      const heading = s.path[s.path.length - 1];
      const headingBlock = s.blocks[0]?.block.kind === 'heading' ? s.blocks[0] : undefined;
      if (
        heading &&
        lesson &&
        concepts.size === conceptsBefore &&
        s.levels.length &&
        !GENERIC_TITLE.test(heading) &&
        heading.split(/\s+/).length <= 7 &&
        text.length > 40 &&
        !concepts.has(conceptKey(heading)) &&
        plausibleTermLoose(heading)
      ) {
        const sum = sentences(text).slice(0, 2).join(' ');
        addConcept(
          { term: heading, definition: truncate(sum, 420), kind: 'term' },
          doc,
          refFor(doc, headingBlock?.block ?? s.blocks[s.blocks.length - 1].block, s.path, sum),
          lesson,
          `${doc.id}:${headingBlock?.index ?? s.blocks[0]?.index ?? 0}`,
          false,
        );
        if (headingBlock) usedBlocks.add(`${doc.id}:${headingBlock.index}`);
      }
    }
  }
  // Glossary terms join the lesson where the term is discussed most.
  for (const key of glossaryKeys) {
    const c = concepts.get(key)!;
    const placed = units.some((u) => u.lessons.some((l) => l.conceptKeys.includes(key)));
    if (placed) continue;
    let best: { l: (typeof units)[number]['lessons'][number]; n: number } | undefined;
    for (const u of units) for (const l of u.lessons) {
      const n = countMentions(l.text, c.title);
      if (!best || n > best.n) best = { l, n };
    }
    if (best) best.l.conceptKeys.push(key);
    else {
      const u = findUnit('Key Terms');
      findLesson(u, 'Key Terms').conceptKeys.push(key);
    }
  }

  // ---------------------------------------------------------- cross-document signals
  const allText = docs.map((d) => d.blocks.map((b) => b.text).join(' ')).join(' ');
  const unitOfKey = new Map<string, number>();
  units.forEach((u, ui) => u.lessons.forEach((l) => l.conceptKeys.forEach((k) => unitOfKey.set(k, ui))));
  const orderOf = new Map<string, number>();
  let ord = 0;
  for (const u of units) for (const l of u.lessons) for (const k of l.conceptKeys) orderOf.set(k, ord++);

  for (const c of concepts.values()) {
    if (c.docIds.size >= 2) c.flags.add('repeated');
    const mentions = countMentions(allText, c.title);
    if (mentions >= 5) c.flags.add('repeated');
    const unitsMentioning = units.filter((u) => countMentions(u.text, c.title) > 0).length;
    if (unitsMentioning >= 2) c.flags.add('bridge');
    if (objectives.some((o) => mentionsConcept(o, c.title))) c.flags.add('objective');
    for (const p of practiceRaw) if (mentionsConcept(p.text, c.title)) c.flags.add('practice');

    // Conflicting definitions across documents.
    const defs = c.definitions.filter((d) => d.text.length > 20);
    for (let i = 1; i < defs.length; i++) {
      if (defs[i].docId !== defs[0].docId && similarity(defs[0].text, defs[i].text) < 0.2) {
        problems.push({
          severity: 'warning',
          message: `Possible conflict: "${c.title}" is described differently in ${defs[0].docName} and ${defs[i].docName}. Check which one your course uses.`,
          docId: defs[i].docId,
        });
        break;
      }
    }
    if (c.explanation.length < 25) problems.push({ severity: 'info', message: `The description of "${c.title}" is very short; consider editing it.` });
  }

  // Prerequisites: earlier concepts named in a later concept's explanation.
  const list = [...concepts.values()].filter((c) => orderOf.has(c.key));
  for (const c of list) {
    const myOrder = orderOf.get(c.key)!;
    for (const other of list) {
      if (other === c) continue;
      if (!mentionsConcept(c.explanation + ' ' + (c.steps ?? []).join(' '), other.title)) continue;
      if (orderOf.get(other.key)! < myOrder) {
        if (c.prerequisites.length < 4) c.prerequisites.push(other.key);
      } else if (c.related.length < 4) c.related.push(other.key);
    }
  }
  const dependents = new Map<string, number>();
  for (const c of list) for (const p of c.prerequisites) dependents.set(p, (dependents.get(p) ?? 0) + 1);
  for (const c of list) {
    if ((dependents.get(c.key) ?? 0) >= 2) c.flags.add('foundation');
    const docBoost = [...c.docIds].some((id) => docs.find((d) => d.id === id)?.importance === 'important') ? 2 : 0;
    c.importance = c.irrelevant
      ? 0
      : 1 +
        (c.flags.has('objective') ? 2 : 0) +
        (c.flags.has('repeated') ? 1 : 0) +
        (c.flags.has('emphasized') ? 1 : 0) +
        (c.flags.has('practice') ? 1 : 0) +
        (c.flags.has('bridge') ? 1 : 0) +
        (c.flags.has('foundation') ? 1 : 0) +
        docBoost;
    const words = c.explanation.split(/\s+/).length;
    let d = 1;
    if (c.kind === 'formula' || c.kind === 'procedure') d++;
    if (c.prerequisites.length >= 2 || words > 45) d++;
    c.difficulty = Math.min(3, d) as 1 | 2 | 3;
  }

  // ---------------------------------------------------------- final curriculum
  const draftUnits: DraftUnit[] = [];
  for (const u of units) {
    const lessons: DraftLesson[] = [];
    for (const l of u.lessons) {
      const keys = [...new Set(l.conceptKeys)].filter((k) => concepts.has(k));
      if (!keys.length) continue;
      // Keep lessons short (3–7 minutes): at most 4 concepts each.
      const parts = Math.ceil(keys.length / 4);
      for (let p = 0; p < parts; p++) {
        const chunk = keys.slice(Math.floor((p * keys.length) / parts), Math.floor(((p + 1) * keys.length) / parts));
        lessons.push({ title: parts > 1 ? `${l.title} (${p + 1}/${parts})` : l.title, conceptKeys: chunk });
      }
    }
    if (!lessons.length) continue;
    const top = lessons.flatMap((l) => l.conceptKeys).map((k) => concepts.get(k)!).sort((a, b) => b.importance - a.importance).slice(0, 3);
    draftUnits.push({ title: u.title, description: top.length ? `Covers ${top.map((c) => c.title).join(', ')}${lessons.length > 1 ? ' and more' : ''}.` : '', lessons });
  }
  // Remove concepts that never made it into a lesson.
  const placedKeys = new Set(draftUnits.flatMap((u) => u.lessons.flatMap((l) => l.conceptKeys)));
  for (const k of [...concepts.keys()]) if (!placedKeys.has(k)) concepts.delete(k);
  for (const c of concepts.values()) {
    c.prerequisites = c.prerequisites.filter((k) => concepts.has(k));
    c.related = c.related.filter((k) => concepts.has(k));
  }

  // Practice problems attach to the concept they mention most.
  const practice: DraftProblem[] = [];
  for (const p of practiceRaw) {
    let best: { c: DraftConcept; n: number } | undefined;
    for (const c of concepts.values()) {
      const n = countMentions(p.text, c.title);
      if (n > 0 && (!best || n > best.n || (n === best.n && c.title.length > best.c.title.length))) best = { c, n };
    }
    if (!best) {
      // No concept named outright ("How many neutrons does carbon-14 have?"): link to the
      // concept whose title and explanation share the most content words with the problem.
      const words = new Set(contentWords(`${p.text} ${p.answer ?? ''}`).map(singular));
      let top = 0;
      for (const c of concepts.values()) {
        const titleHits = contentWords(c.title).map(singular).filter((w) => words.has(w)).length;
        const bodyHits = new Set(contentWords(c.explanation).map(singular).filter((w) => words.has(w))).size;
        const score = titleHits * 3 + bodyHits;
        if (score > top && (titleHits > 0 || bodyHits >= 2)) {
          top = score;
          best = { c, n: 0 };
        }
      }
    }
    if (best) practice.push({ prompt: p.text, ...(p.answer ? { answer: p.answer } : {}), conceptKey: best.c.key, source: p.ref });
  }
  if (practiceRaw.length > practice.length)
    problems.push({ severity: 'info', message: `${practiceRaw.length - practice.length} practice item(s) could not be linked to a concept and were not used.` });

  for (const o of objectives) {
    if (![...concepts.values()].some((c) => mentionsConcept(o, c.title))) problems.push({ severity: 'info', message: `Objective not linked to any concept: "${truncate(o, 90)}"` });
  }

  const coverage = docsIn.map((d) => {
    const contentBlocks = d.blocks.filter((b) => b.kind !== 'heading').length;
    let used = 0;
    d.blocks.forEach((b, i) => {
      if (b.kind !== 'heading' && usedBlocks.has(`${d.id}:${i}`)) used++;
    });
    const n = [...concepts.values()].filter((c) => c.docIds.has(d.id)).length;
    if (!d.excluded && n === 0)
      problems.push({ severity: 'warning', message: `${d.name}: no concepts were recognised. It may contain mostly images, tables or unstructured notes.`, docId: d.id });
    return { docId: d.id, docName: d.name, blocks: contentBlocks, usedBlocks: used, concepts: n };
  });

  if (!concepts.size) problems.push({ severity: 'error', message: 'No concepts could be extracted. Add a document with definitions or headings, or build the course manually.' });

  const nDocs = docs.length;
  return {
    title: courseTitle || 'New course',
    description: (courseIntro ? courseIntro + ' ' : '') + `Built from ${nDocs} document${nDocs === 1 ? '' : 's'}: ${docs.map((d) => d.name).join(', ')}.`,
    units: draftUnits,
    concepts,
    problems,
    coverage,
    objectives: [...new Set(objectives)],
    practice,
  };
}

function mentionsConcept(text: string, title: string): boolean {
  if (countMentions(text, title) > 0) return true;
  // Multi-word titles: all content words present nearby is close enough for objectives.
  const words = contentWords(title);
  if (words.length < 2) return false;
  const n = normalize(text);
  return words.every((w) => n.includes(w));
}

function plausibleTermLoose(t: string): boolean {
  return /^[\p{L}]/u.test(t) && !/[?!]$/.test(t) && t.length >= 3;
}
