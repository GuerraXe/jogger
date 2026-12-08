/**
 * Deterministic answer checking. Questions with a known answer are always
 * checked here, even when AI is available. Free-text answers get a keyword
 * rubric and then a self-assessment (or an AI evaluation when configured).
 */
import type { Concept, Question } from '../db/types';
import { conceptKey, editRatio, normalize, singular, contentWords } from '../lib/text';

export interface GradeResult {
  correctness: number; // 0..1
  correct: boolean;
  feedback: string;
  /** The answer matched a different concept: likely confusion. */
  confusedWithConceptId?: string;
  /** Free text: the learner (or AI) must judge the answer against the model answer. */
  needsJudgement?: boolean;
  keywordHits?: string[];
  keywordMisses?: string[];
  /** Accepted, but with a spelling slip. */
  typo?: boolean;
}

export function compact(s: string): string {
  return normalize(s).replace(/\b(the|a|an)\b/g, '').replace(/\s+/g, '');
}

/** Compare a typed answer with the accepted answers. */
export function matchText(response: string, accepted: string[]): { ok: boolean; typo: boolean } {
  const r = compact(response);
  if (!r) return { ok: false, typo: false };
  for (const a of accepted) {
    const e = compact(a);
    if (!e) continue;
    if (r === e) return { ok: true, typo: false };
    // Singular/plural forms.
    if (normalize(response).split(' ').map(singular).join('') === normalize(a).split(' ').map(singular).join('')) return { ok: true, typo: false };
    // Allow a small spelling slip on words of 5+ letters, never on short or numeric answers.
    if (e.length >= 5 && !/^\d+$/.test(e) && editRatio(r, e) >= 0.82) return { ok: true, typo: true };
  }
  return { ok: false, typo: false };
}

export function keywordRubric(response: string, keywords: string[]): { hits: string[]; misses: string[]; coverage: number } {
  const words = new Set(contentWords(response).map(singular));
  const text = normalize(response);
  const hits: string[] = [];
  const misses: string[] = [];
  for (const k of keywords) {
    const s = singular(k);
    const found = words.has(s) || text.includes(s) || [...words].some((w) => w.length >= 5 && s.length >= 5 && editRatio(w, s) >= 0.8);
    (found ? hits : misses).push(k);
  }
  return { hits, misses, coverage: keywords.length ? hits.length / keywords.length : 0 };
}

function findConfusion(response: string, q: Question, concepts: Concept[]): string | undefined {
  const key = conceptKey(response);
  if (!key) return undefined;
  const other = concepts.find((c) => c.id !== q.conceptId && (conceptKey(c.title) === key || editRatio(conceptKey(c.title), key) >= 0.88));
  return other?.id;
}

/**
 * Grades an answer. `response` encodings:
 *  - mcq / truefalse / mistake: choice id
 *  - order: JSON array of step texts
 *  - matching: JSON object { [left]: right }
 *  - everything else: the text typed
 */
export function grade(q: Question, response: string, concepts: Concept[] = []): GradeResult {
  switch (q.type) {
    case 'mcq':
    case 'truefalse':
    case 'mistake': {
      const ok = response === q.expectedAnswer;
      const picked = q.choices?.find((c) => c.id === response);
      const confused = !ok && picked?.conceptId && picked.conceptId !== q.conceptId ? picked.conceptId : undefined;
      return {
        correctness: ok ? 1 : 0,
        correct: ok,
        feedback: ok ? 'Correct.' : `Not quite. ${q.explanation}`,
        ...(confused ? { confusedWithConceptId: confused } : {}),
      };
    }
    case 'order': {
      let given: string[] = [];
      try {
        given = JSON.parse(response) as string[];
      } catch {
        /* empty */
      }
      const expected = q.expectedAnswer as string[];
      const inPlace = expected.filter((s, i) => given[i] === s).length;
      const ok = inPlace === expected.length;
      return {
        correctness: expected.length ? inPlace / expected.length : 0,
        correct: ok,
        feedback: ok ? 'Correct order.' : `${inPlace} of ${expected.length} steps in the right place. Correct order:\n${q.explanation}`,
      };
    }
    case 'matching': {
      let given: Record<string, string> = {};
      try {
        given = JSON.parse(response) as Record<string, string>;
      } catch {
        /* empty */
      }
      const pairs = q.pairs ?? [];
      let right = 0;
      let confused: string | undefined;
      for (const p of pairs) {
        if (given[p.left] === p.right) right++;
        else if (p.conceptId === q.conceptId) {
          const chosen = pairs.find((x) => x.right === given[p.left]);
          if (chosen) confused = chosen.conceptId;
        }
      }
      const ok = right === pairs.length && pairs.length > 0;
      return {
        correctness: pairs.length ? right / pairs.length : 0,
        correct: ok,
        feedback: ok ? 'All matched.' : `${right} of ${pairs.length} matched.\n${q.explanation}`,
        ...(confused ? { confusedWithConceptId: confused } : {}),
      };
    }
    case 'fill':
    case 'short': {
      const accepted = Array.isArray(q.expectedAnswer) ? q.expectedAnswer : [q.expectedAnswer];
      const { ok, typo } = matchText(response, accepted);
      const confused = ok ? undefined : findConfusion(response, q, concepts);
      const confusedTitle = confused ? concepts.find((c) => c.id === confused)?.title : undefined;
      return {
        correctness: ok ? 1 : 0,
        correct: ok,
        typo,
        feedback: ok
          ? typo
            ? `Accepted. Check the spelling: “${accepted[0]}”.`
            : 'Correct.'
          : confusedTitle
            ? `“${response.trim()}” is ${confusedTitle}, a different concept. The answer is “${accepted[0]}”. ${q.explanation}`
            : `The answer is “${accepted[0]}”. ${q.explanation}`,
        ...(confused ? { confusedWithConceptId: confused } : {}),
      };
    }
    case 'flashcard':
    case 'recall':
    case 'explain':
    case 'problem':
    case 'scenario': {
      const keywords = q.keywords ?? [];
      const { hits, misses, coverage } = keywordRubric(response, keywords);
      if (!response.trim()) {
        return { correctness: 0, correct: false, feedback: `No answer given. Model answer: ${q.expectedAnswer}`, keywordHits: [], keywordMisses: keywords };
      }
      return {
        correctness: coverage,
        correct: false,
        needsJudgement: true,
        keywordHits: hits,
        keywordMisses: misses,
        feedback: keywords.length
          ? `You mentioned ${hits.length} of ${keywords.length} key ideas. Compare with the model answer and rate yourself honestly.`
          : 'Compare with the model answer and rate yourself honestly.',
      };
    }
  }
}

/** Self-assessment after seeing the model answer. */
export type SelfRating = 'missed' | 'partly' | 'got-it' | 'easy';

export function fromSelfRating(r: SelfRating): { correctness: number; confidence: 1 | 2 | 3 } {
  switch (r) {
    case 'missed':
      return { correctness: 0, confidence: 1 };
    case 'partly':
      return { correctness: 0.5, confidence: 1 };
    case 'got-it':
      return { correctness: 1, confidence: 2 };
    case 'easy':
      return { correctness: 1, confidence: 3 };
  }
}
