/**
 * Rule-based question generation. Every question is derived from the learner's
 * own material and keeps its source references. No AI needed.
 */
import type { Choice, Concept, Question, QuestionType, SourceRef } from '../db/types';
import { contentWords, maskTerm, normalize, sentences, similarity, singular, termRegex, truncate } from '../lib/text';
import { hashString, rng, shuffle } from '../lib/util';

const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'];

export interface PracticeItem {
  conceptId: string;
  prompt: string;
  answer?: string;
  source: SourceRef;
}

/** The concept's explanation with its own name hidden. */
export function clue(c: Concept, maxLen = 260): string {
  const first = c.kind === 'procedure' && c.steps ? c.steps.map((s, i) => `(${i + 1}) ${s}`).join(' ') : sentences(c.explanation)[0] ?? c.explanation;
  let t = maskTerm(first, c.title);
  for (const v of variants(c.title)) t = maskTerm(t, v);
  // "_____ is an algorithm..." reads better than "Gaussian elimination is ..." for recognition.
  return truncate(t, maxLen);
}

/** Alternative spellings accepted for a term: without parenthetical, acronym in parentheses. */
export function variants(title: string): string[] {
  const out = new Set<string>([title]);
  const paren = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(title);
  if (paren) {
    out.add(paren[1].trim());
    out.add(paren[2].trim());
  }
  out.add(title.replace(/^how to\s+/i, ''));
  return [...out].filter((v) => v.length >= 2);
}

export function keywordsFor(c: Concept, n = 6): string[] {
  const own = new Set(contentWords(c.title).map(singular));
  const counts = new Map<string, number>();
  const text = c.kind === 'procedure' && c.steps ? c.steps.join(' ') : c.explanation;
  for (const w of contentWords(text)) {
    const s = singular(w);
    if (own.has(s) || /^\d+$/.test(s)) continue;
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, n)
    .map(([w]) => w);
}

function pickDistractors(c: Concept, pool: Concept[], n: number, rand: () => number): Concept[] {
  const others = pool.filter((o) => o.id !== c.id && !o.excluded && normalize(o.title) !== normalize(c.title));
  const scored = others.map((o) => ({
    o,
    score:
      (o.unitId === c.unitId ? 2 : 0) +
      (o.kind === c.kind ? 1 : 0) +
      similarity(o.explanation, c.explanation) * 4 +
      similarity(o.title, c.title) * 2 +
      rand() * 0.8,
  }));
  scored.sort((a, b) => b.score - a.score);
  return shuffle(
    scored.slice(0, n + 2).map((s) => s.o),
    rand,
  ).slice(0, n);
}

function choices(items: { text: string; conceptId?: string; correct?: boolean }[], rand: () => number): { choices: Choice[]; answer: string } {
  const shuffled = shuffle(items, rand);
  let answer = '';
  const out = shuffled.map((it, i) => {
    if (it.correct) answer = LETTERS[i];
    return { id: LETTERS[i], text: it.text, ...(it.conceptId ? { conceptId: it.conceptId } : {}) };
  });
  return { choices: out, answer };
}

/** Plausible wrong versions of a formula, for "which is correct?" questions. */
export function mutateFormula(f: string): string[] {
  const out = new Set<string>();
  const swaps: [RegExp, string][] = [
    [/\+/, '−'],
    [/[−-]/, '+'],
    [/×|\*/, '/'],
    [/\//, '×'],
    [/≠/, '='],
    [/≤/, '≥'],
    [/≥/, '≤'],
    [/\^2|²/, '³'],
  ];
  const [lhs, ...rest] = f.split('=');
  const rhs = rest.join('=');
  for (const [re, rep] of swaps) {
    if (rhs && re.test(rhs)) out.add(`${lhs}=${rhs.replace(re, rep)}`);
  }
  // Swap two distinct single-letter variables on the right side.
  if (rhs) {
    const vars = [...new Set(rhs.match(/(?<![A-Za-z])[a-z](?![A-Za-z])/g) ?? [])];
    if (vars.length >= 2) {
      const [x, y] = vars;
      out.add(`${lhs}=${rhs.replace(new RegExp(`(?<![A-Za-z])[${x}${y}](?![A-Za-z])`, 'g'), (m) => (m === x ? y : x))}`);
    }
  }
  out.delete(f);
  return [...out].filter((m) => normalize(m) !== normalize(f) || m.replace(/\s/g, '') !== f.replace(/\s/g, ''));
}

export function generateQuestionsForConcept(c: Concept, pool: Concept[], practice: PracticeItem[] = []): Question[] {
  const rand = rng(hashString(c.id));
  const qs: Question[] = [];
  const base = { courseId: c.courseId, conceptId: c.id, sourceReferences: c.sourceReferences, origin: 'rules' as const };
  const mk = (type: QuestionType, n: number, q: Omit<Question, 'id' | 'type' | 'courseId' | 'conceptId' | 'sourceReferences' | 'origin'>): Question => ({
    id: `${c.id}:${type}:${n}`,
    type,
    ...base,
    ...q,
  });
  const src = c.sourceReferences[0];
  const where = src ? `${src.docName}, ${src.location}` : 'your material';
  const masked = clue(c);
  const firstLetterHint = `Starts with “${c.title.charAt(0).toUpperCase()}” (${c.title.split(/\s+/).length} word${c.title.includes(' ') ? 's' : ''}).`;
  const d = c.difficulty;
  const distractors = pickDistractors(c, pool, 3, rand);

  // Flashcard
  qs.push(
    mk('flashcard', 1, {
      difficulty: 1,
      prompt: c.kind === 'formula' && c.formula ? `What is the formula for ${c.title.replace(/^formula for\s+/i, '')}?` : c.title,
      expectedAnswer: c.kind === 'formula' && c.formula ? c.formula : c.explanation,
      explanation: c.explanation,
    }),
  );

  // Recognition: description -> term
  if (distractors.length >= 2 && c.kind !== 'formula') {
    const { choices: ch, answer } = choices(
      [{ text: c.title, correct: true, conceptId: c.id }, ...distractors.map((o) => ({ text: o.title, conceptId: o.id }))],
      rand,
    );
    qs.push(
      mk('mcq', 1, {
        difficulty: Math.min(d, 2) as 1 | 2,
        prompt: `Which term matches this description?\n\n“${masked}”`,
        expectedAnswer: answer,
        choices: ch,
        explanation: `${c.title}: ${c.explanation}`,
        hint: `Look at ${where}.`,
      }),
    );
    // term -> description
    const { choices: ch2, answer: a2 } = choices(
      [{ text: clue(c, 200), correct: true, conceptId: c.id }, ...distractors.map((o) => ({ text: clue(o, 200), conceptId: o.id }))],
      rand,
    );
    qs.push(
      mk('mcq', 2, {
        difficulty: d,
        prompt: `Which description fits “${c.title}”?`,
        expectedAnswer: a2,
        choices: ch2,
        explanation: `${c.title}: ${c.explanation}`,
        hint: `Look at ${where}.`,
      }),
    );
  }

  // True / false: one true, one false statement.
  if (distractors.length >= 1 && c.kind !== 'procedure') {
    const other = distractors[0];
    qs.push(
      mk('truefalse', 1, {
        difficulty: 1,
        prompt: `True or false?\n\n${c.title}: ${clue(c, 220)}`,
        expectedAnswer: 'true',
        choices: [
          { id: 'true', text: 'True' },
          { id: 'false', text: 'False' },
        ],
        explanation: `True. ${c.title}: ${c.explanation}`,
      }),
    );
    qs.push(
      mk('truefalse', 2, {
        difficulty: 2,
        prompt: `True or false?\n\n${c.title}: ${clue(other, 220)}`,
        expectedAnswer: 'false',
        choices: [
          { id: 'true', text: 'True', conceptId: other.id },
          { id: 'false', text: 'False' },
        ],
        explanation: `False. That describes ${other.title}. ${c.title}: ${c.explanation}`,
      }),
    );
  }

  // Fill in the blank: hide the term in a source sentence.
  const fillSource = [c.explanation, ...c.examples].map((s) => sentences(s)[0] ?? s).find((s) => termRegex(c.title).test(s) && s.length > c.title.length + 15);
  if (fillSource && c.kind !== 'formula') {
    qs.push(
      mk('fill', 1, {
        difficulty: Math.min(3, d + 1) as 1 | 2 | 3,
        prompt: `Fill in the blank:\n\n${truncate(maskTerm(fillSource, c.title), 300)}`,
        expectedAnswer: variants(c.title),
        explanation: `${c.title}: ${c.explanation}`,
        hint: firstLetterHint,
      }),
    );
  } else if (c.kind === 'definition' || c.kind === 'term') {
    // Fill a key word of the definition instead.
    const kw = keywordsFor(c, 3).find((k) => k.length >= 5);
    const sent = sentences(c.explanation)[0];
    if (kw && sent && new RegExp(`\\b${kw}`, 'i').test(sent)) {
      const word = new RegExp(`\\b(${kw}\\w*)`, 'i').exec(sent)![1];
      qs.push(
        mk('fill', 2, {
          difficulty: 2,
          prompt: `Fill in the blank about ${c.title}:\n\n${truncate(sent.replace(new RegExp(`\\b${word}\\b`, 'i'), '_____'), 300)}`,
          expectedAnswer: [word],
          explanation: c.explanation,
          hint: `Starts with “${word.charAt(0)}”.`,
        }),
      );
    }
  }

  // Short answer: produce the term from its description.
  if (c.kind !== 'formula' && c.kind !== 'procedure') {
    qs.push(
      mk('short', 1, {
        difficulty: Math.min(3, d + 1) as 1 | 2 | 3,
        prompt: `Type the term described here:\n\n“${masked}”`,
        expectedAnswer: variants(c.title),
        explanation: `${c.title}: ${c.explanation}`,
        hint: firstLetterHint,
      }),
    );
  }

  // Free recall / explain in your own words.
  const keywords = keywordsFor(c);
  qs.push(
    mk('recall', 1, {
      difficulty: Math.max(2, d) as 2 | 3,
      prompt:
        c.kind === 'procedure'
          ? `From memory, list the steps: ${c.title}.`
          : c.kind === 'formula'
            ? `Write the formula for ${c.title.replace(/^formula for\s+/i, '')} and say what it is used for.`
            : `Define “${c.title}” from memory.`,
      expectedAnswer: c.kind === 'formula' && c.formula ? `${c.formula}. ${c.explanation}` : c.explanation,
      explanation: c.explanation,
      keywords,
      hint: `A complete answer mentions ${keywords.length} key idea${keywords.length === 1 ? '' : 's'}.`,
    }),
  );
  qs.push(
    mk('explain', 1, {
      difficulty: 3,
      prompt: `Explain “${c.title}” in your own words, as if teaching a classmate.`,
      expectedAnswer: c.explanation + (c.examples[0] ? ` Example: ${c.examples[0]}` : ''),
      explanation: c.explanation,
      keywords,
    }),
  );

  // Identify the mistake: a statement pairing this term with another concept's description.
  if (distractors.length >= 2 && c.kind !== 'procedure' && c.kind !== 'formula') {
    const wrong = distractors[0];
    const { choices: ch, answer } = choices(
      [
        { text: `It describes ${wrong.title}, not ${c.title}.`, correct: true, conceptId: wrong.id },
        ...distractors.slice(1, 3).map((o) => ({ text: `It describes ${o.title}, not ${c.title}.`, conceptId: o.id })),
        { text: 'There is no mistake.', conceptId: c.id },
      ],
      rand,
    );
    qs.push(
      mk('mistake', 1, {
        difficulty: 3,
        prompt: `Find the mistake in this statement:\n\n“${c.title}: ${clue(wrong, 220)}”`,
        expectedAnswer: answer,
        choices: ch,
        explanation: `The description belongs to ${wrong.title}. ${c.title}: ${c.explanation}`,
      }),
    );
  }

  // Procedures: put the steps in order, and spot swapped steps.
  if (c.kind === 'procedure' && c.steps && c.steps.length >= 3) {
    qs.push(
      mk('order', 1, {
        difficulty: Math.max(2, d) as 2 | 3,
        prompt: `Put these steps in the right order: ${c.title}.`,
        expectedAnswer: c.steps,
        explanation: c.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'),
      }),
    );
    const i = Math.floor(rand() * (c.steps.length - 1));
    const swapped = c.steps.slice();
    [swapped[i], swapped[i + 1]] = [swapped[i + 1], swapped[i]];
    qs.push(
      mk('mistake', 2, {
        difficulty: 3,
        prompt: `Two neighbouring steps are swapped. Which step comes too early?\n\n${swapped.map((s, k) => `${k + 1}. ${s}`).join('\n')}`,
        expectedAnswer: String.fromCharCode(97 + i),
        choices: swapped.map((s, k) => ({ id: String.fromCharCode(97 + k), text: s })),
        explanation: `Correct order:\n${c.steps.map((s, k) => `${k + 1}. ${s}`).join('\n')}`,
      }),
    );
  }

  // Formulas: choose the correct version.
  if (c.kind === 'formula' && c.formula) {
    const wrongs = mutateFormula(c.formula).slice(0, 3);
    if (wrongs.length >= 2) {
      const { choices: ch, answer } = choices([{ text: c.formula, correct: true }, ...wrongs.map((w) => ({ text: w }))], rand);
      qs.push(
        mk('mcq', 3, {
          difficulty: 2,
          prompt: `Which is the correct formula: ${c.title}?`,
          expectedAnswer: answer,
          choices: ch,
          explanation: `${c.title}: ${c.formula}`,
          hint: `Look at ${where}.`,
        }),
      );
    }
  }

  // Matching: this concept plus three neighbours.
  if (distractors.length >= 3) {
    const set = [c, ...distractors.slice(0, 3)];
    qs.push(
      mk('matching', 1, {
        difficulty: 2,
        prompt: 'Match each term with its description.',
        expectedAnswer: set.map((x) => x.id),
        pairs: set.map((x) => ({ left: x.title, right: clue(x, 140), conceptId: x.id })),
        explanation: set.map((x) => `${x.title}: ${truncate(x.explanation, 160)}`).join('\n'),
      }),
    );
  }

  // Practice problems from the material itself.
  practice
    .filter((p) => p.conceptId === c.id)
    .forEach((p, i) => {
      const short = p.answer && p.answer.length <= 60;
      qs.push({
        id: `${c.id}:problem:${i + 1}`,
        type: short ? 'short' : 'problem',
        courseId: c.courseId,
        conceptId: c.id,
        difficulty: 3,
        prompt: p.prompt,
        expectedAnswer: p.answer ? (short ? [p.answer] : p.answer) : '',
        explanation: p.answer ? `Answer from your material: ${p.answer}` : 'No answer was given in your material. Compare your work with the explanation of the concept.',
        sourceReferences: [p.source],
        origin: 'source',
        ...(p.answer ? {} : { keywords: keywordsFor(c, 4) }),
      });
    });

  return qs;
}

export function generateCourseQuestions(concepts: Concept[], practice: PracticeItem[] = []): Question[] {
  const active = concepts.filter((c) => !c.excluded);
  return active.flatMap((c) => generateQuestionsForConcept(c, active, practice));
}
