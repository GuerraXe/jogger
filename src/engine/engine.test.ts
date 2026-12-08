import type { Attempt, Concept, Misconception, Question } from '../db/types';
import { DAY, MINUTE, rng } from '../lib/util';
import { compact, fromSelfRating, grade, keywordRubric, matchText } from './grading';
import { answerXp, displayedStreak, levelFor, questsFor, recordStudyDay } from './game';
import { computeMastery } from './mastery';
import { fixItLesson, isRecurring, observeAttempt } from './misconceptions';
import { clue, generateQuestionsForConcept, mutateFormula } from './questions';
import { gradeFromAttempt, newSchedule, updateSchedule } from './scheduler';
import { buildSession, interleave, pickQuestion } from './selection';
import { DEFAULT_PROFILE } from '../db/db';

function concept(id: string, title: string, explanation: string, extra: Partial<Concept> = {}): Concept {
  return {
    id,
    courseId: 'k',
    unitId: 'u1',
    lessonId: 'l1',
    title,
    explanation,
    kind: 'definition',
    difficulty: 1,
    prerequisites: [],
    related: [],
    sourceReferences: [{ docId: 'd', docName: 'notes.pdf', location: 'p. 2', page: 2 }],
    importance: 1,
    flags: [],
    examples: [],
    order: 0,
    masteryState: 'unseen',
    masteryScore: 0,
    ...extra,
  };
}

const POOL = [
  concept('span', 'Span', 'The span is the set of all linear combinations of a given set of vectors.'),
  concept('basis', 'Basis', 'A basis is a linearly independent set of vectors whose span is the whole space.'),
  concept('dim', 'Dimension', 'Dimension is the number of vectors in any basis of a vector space.'),
  concept('det', 'Determinant', 'The determinant is a scalar value computed from a square matrix.', { unitId: 'u2' }),
  concept('ge', 'Gaussian elimination', 'Gaussian elimination is an algorithm that uses row operations.', {
    kind: 'procedure',
    steps: ['Write the augmented matrix', 'Create zeros below each pivot', 'Reach row echelon form', 'Back substitute'],
    difficulty: 2,
  }),
];

const t0 = new Date(2026, 0, 5, 10).getTime();

function attempt(conceptId: string, correctness: number, at: number, extra: Partial<Attempt> = {}): Attempt {
  return {
    id: Math.random().toString(36),
    questionId: `${conceptId}:short:1`,
    conceptId,
    courseId: 'k',
    type: 'short',
    difficulty: 2,
    timestamp: at,
    response: '',
    correctness,
    confidence: 2,
    hintsUsed: 0,
    responseTime: 5000,
    gradedBy: 'auto',
    mode: 'practice',
    sessionId: 's',
    ...extra,
  };
}

describe('question generation', () => {
  const qs = generateQuestionsForConcept(POOL[1], POOL);
  it('produces many formats, all citing the source', () => {
    const types = new Set(qs.map((q) => q.type));
    for (const t of ['flashcard', 'mcq', 'truefalse', 'fill', 'short', 'recall', 'explain', 'mistake', 'matching']) expect(types).toContain(t);
    for (const q of qs) expect(q.sourceReferences[0].docName).toBe('notes.pdf');
  });
  it('never reveals the term inside its own clue', () => {
    expect(clue(POOL[1])).not.toMatch(/basis/i);
    const short = qs.find((q) => q.type === 'short')!;
    expect(short.prompt).not.toMatch(/\bbasis\b/i);
  });
  it('builds valid multiple choice with the right answer among the options', () => {
    for (const q of qs.filter((x) => x.type === 'mcq' || x.type === 'mistake')) {
      expect(q.choices!.map((c) => c.id)).toContain(q.expectedAnswer);
      expect(new Set(q.choices!.map((c) => c.text)).size).toBe(q.choices!.length);
    }
  });
  it('makes ordering questions for procedures and formula variants', () => {
    const p = generateQuestionsForConcept(POOL[4], POOL);
    const order = p.find((q) => q.type === 'order')!;
    expect(order.expectedAnswer).toEqual(POOL[4].steps);
    expect(mutateFormula('F = m + a').length).toBeGreaterThan(0);
    expect(mutateFormula('E = mc^2')).toContain('E = mc³');
  });
  it('is deterministic per concept', () => {
    expect(generateQuestionsForConcept(POOL[1], POOL)).toEqual(qs);
  });
});

describe('grading', () => {
  const qs = generateQuestionsForConcept(POOL[1], POOL);
  const short = qs.find((q) => q.type === 'short')!;
  it('accepts exact, case-insensitive, plural and small typos, rejects others', () => {
    expect(grade(short, 'basis').correct).toBe(true);
    expect(grade(short, '  The Basis ').correct).toBe(true);
    expect(grade(short, 'bases').correct).toBe(false);
    expect(matchText('Gausian elimination', ['Gaussian elimination'])).toEqual({ ok: true, typo: true });
    expect(matchText('42', ['24']).ok).toBe(false);
    expect(compact('x = 1, y = 2')).toBe(compact('x=1,y=2'));
  });
  it('detects when a typed answer names another concept', () => {
    const r = grade(short, 'span', POOL);
    expect(r.correct).toBe(false);
    expect(r.confusedWithConceptId).toBe('span');
  });
  it('maps a wrong multiple-choice option to the concept it describes', () => {
    const mcq = qs.find((q) => q.type === 'mcq')!;
    const wrong = mcq.choices!.find((c) => c.id !== mcq.expectedAnswer)!;
    const r = grade(mcq, wrong.id);
    expect(r.correct).toBe(false);
    expect(r.confusedWithConceptId).toBe(wrong.conceptId);
  });
  it('scores ordering and matching with partial credit', () => {
    const order = generateQuestionsForConcept(POOL[4], POOL).find((q) => q.type === 'order')!;
    const steps = POOL[4].steps!;
    expect(grade(order, JSON.stringify(steps)).correct).toBe(true);
    const swapped = [steps[1], steps[0], steps[2], steps[3]];
    expect(grade(order, JSON.stringify(swapped)).correctness).toBe(0.5);
    const m = qs.find((q) => q.type === 'matching')!;
    const all = Object.fromEntries(m.pairs!.map((p) => [p.left, p.right]));
    expect(grade(m, JSON.stringify(all)).correct).toBe(true);
  });
  it('uses a keyword rubric and self-rating for free recall', () => {
    const rec = qs.find((q) => q.type === 'recall')!;
    const r = grade(rec, 'a set of vectors that is linearly independent and spans the space');
    expect(r.needsJudgement).toBe(true);
    expect(r.keywordHits!.length).toBeGreaterThan(2);
    expect(keywordRubric('nothing', ['vector']).coverage).toBe(0);
    expect(fromSelfRating('partly').correctness).toBe(0.5);
  });
});

describe('scheduler (SM-2)', () => {
  it('grows intervals 1 → 3 → ×ease, once per day', () => {
    let s = newSchedule('c', 'k', t0);
    s = updateSchedule(s, 4, 'short', t0);
    expect(s.interval).toBe(1);
    const again = updateSchedule(s, 5, 'short', t0 + MINUTE);
    expect(again.interval).toBe(1); // same day: no growth
    s = updateSchedule(s, 4, 'short', t0 + DAY);
    expect(s.interval).toBe(3);
    s = updateSchedule(s, 4, 'short', t0 + 4 * DAY);
    expect(s.interval).toBe(Math.round(3 * s.difficulty));
  });
  it('resets on a lapse and brings the concept back in 10 minutes', () => {
    let s = newSchedule('c', 'k', t0);
    s = updateSchedule(s, 5, 'short', t0);
    s = updateSchedule(s, 1, 'short', t0 + DAY);
    expect(s.repetitionCount).toBe(0);
    expect(s.nextReviewAt).toBe(t0 + DAY + 10 * MINUTE);
    expect(s.difficulty).toBeLessThan(2.5);
  });
  it('limits growth from recognition formats', () => {
    let s = { ...newSchedule('c', 'k', t0), repetitionCount: 3, interval: 10, difficulty: 2.5 };
    s = updateSchedule(s, 5, 'mcq', t0);
    expect(s.interval).toBe(15);
  });
  it('turns attempts into grades', () => {
    expect(gradeFromAttempt({ correctness: 1, confidence: 3, hintsUsed: 0 })).toBe(5);
    expect(gradeFromAttempt({ correctness: 1, confidence: 3, hintsUsed: 1 })).toBe(3);
    expect(gradeFromAttempt({ correctness: 0, confidence: 3, hintsUsed: 0 })).toBe(0);
  });
});

describe('mastery', () => {
  it('one correct answer is not mastery', () => {
    expect(computeMastery([attempt('c', 1, t0)], { now: t0 }).state).toBe('developing');
    expect(computeMastery([], { introduced: true }).state).toBe('introduced');
  });
  it('requires repeated success over spaced days for Mastered', () => {
    const days = [0, 1, 4, 12, 30];
    const as = days.map((d, i) => attempt('c', 1, t0 + d * DAY, { type: (['short', 'recall', 'fill', 'short', 'recall'] as const)[i] }));
    const m = computeMastery(as, { now: t0 + 30 * DAY });
    expect(m.state).toBe('mastered');
    // Same number of answers crammed into one day: not mastered.
    const crammed = days.map((_, i) => attempt('c', 1, t0 + i * MINUTE));
    expect(computeMastery(crammed, { now: t0 + DAY }).state).not.toBe('mastered');
  });
  it('hints and wrong answers lower the score; a lapse marks Needs Review', () => {
    const clean = computeMastery([attempt('c', 1, t0), attempt('c', 1, t0 + DAY)], { now: t0 + DAY });
    const hinted = computeMastery([attempt('c', 1, t0, { hintsUsed: 1 }), attempt('c', 1, t0 + DAY, { hintsUsed: 1 })], { now: t0 + DAY });
    expect(hinted.score).toBeLessThan(clean.score);
    const lapsed = computeMastery([attempt('c', 1, t0), attempt('c', 1, t0 + DAY), attempt('c', 1, t0 + 3 * DAY), attempt('c', 0, t0 + 4 * DAY)], { now: t0 + 4 * DAY });
    expect(lapsed.state).toBe('needs-review');
  });
});

describe('misconceptions', () => {
  const titles = (id: string) => POOL.find((c) => c.id === id)?.title ?? id;
  it('becomes recurring on the second confusion and resolves after correct answers', () => {
    let miscs: Misconception[] = [];
    const apply = (a: Attempt) => {
      const u = observeAttempt(miscs, a, titles);
      for (const m of u.upserts) miscs = [...miscs.filter((x) => x.id !== m.id), m];
      return u;
    };
    expect(apply(attempt('basis', 0, t0, { confusedWithConceptId: 'span' })).becameRecurring).toHaveLength(0);
    const second = apply(attempt('basis', 0, t0 + MINUTE, { confusedWithConceptId: 'span' }));
    expect(second.becameRecurring[0].description).toBe('Confuses Basis with Span');
    expect(isRecurring(miscs[0])).toBe(true);
    miscs = miscs.map((m) => ({ ...m, remediatedAt: t0 + 2 * MINUTE }));
    apply(attempt('basis', 1, t0 + 3 * MINUTE));
    const done = apply(attempt('basis', 1, t0 + 4 * MINUTE, { type: 'mcq' }));
    expect(done.resolved).toHaveLength(1);
    expect(miscs[0].status).toBe('resolved');
  });
  it('writes a targeted Fix-it lesson contrasting the two concepts', () => {
    const m = { kind: 'confusion', count: 2, conceptId: 'basis', confusedWithConceptId: 'span' } as Misconception;
    const cards = fixItLesson(m, POOL[1], POOL[0]);
    expect(cards.map((c) => c.heading)).toContain('How to tell them apart');
    expect(cards.some((c) => c.body.includes(POOL[0].explanation))).toBe(true);
  });
});

describe('gamification', () => {
  it('levels and anti-farming XP', () => {
    expect(levelFor(0).name).toBe('Beginner');
    expect(levelFor(1200).name).toBe('Scholar');
    expect(answerXp({ correct: true, difficulty: 3, recall: true, hintsUsed: 0, rewardedToday: 0 })).toBe(15);
    expect(answerXp({ correct: true, difficulty: 2, recall: false, hintsUsed: 0, rewardedToday: 3 })).toBe(0);
    expect(answerXp({ correct: false, difficulty: 2, recall: false, hintsUsed: 0, rewardedToday: 0 })).toBe(0);
  });
  it('streaks use freezes and never wipe other progress', () => {
    let p = { ...DEFAULT_PROFILE, xp: 500 };
    const days = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06', '2026-01-07'];
    for (const d of days) p = recordStudyDay(p, d).profile;
    expect(p.currentStreak).toBe(7);
    expect(p.freezes).toBe(1);
    const r = recordStudyDay(p, '2026-01-09'); // missed the 8th
    expect(r.usedFreezes).toBe(1);
    expect(r.profile.currentStreak).toBe(8);
    const broken = recordStudyDay(r.profile, '2026-01-15');
    expect(broken.profile.currentStreak).toBe(1);
    expect(broken.profile.longestStreak).toBe(8);
    expect(broken.profile.xp).toBe(500);
    expect(displayedStreak(r.profile, '2026-01-20')).toBe(0);
  });
  it('picks three distinct daily quests, stable for a date', () => {
    const q = questsFor('2026-03-01');
    expect(q).toHaveLength(3);
    expect(questsFor('2026-03-01').map((x) => x.id)).toEqual(q.map((x) => x.id));
    expect(new Set(q.map((x) => x.id.replace(/\d+$/, ''))).size).toBe(3);
  });
});

describe('adaptive selection', () => {
  const concepts = POOL.map((c) => ({ ...c, masteryState: 'learning' as const, masteryScore: 30, introducedAt: t0 }));
  const questions: Question[] = concepts.flatMap((c) => generateQuestionsForConcept(c, concepts));
  it('review includes due and misconception concepts only, most urgent first', () => {
    const schedules = new Map([
      ['span', { ...newSchedule('span', 'k', t0), nextReviewAt: t0 - DAY, interval: 1 }],
      ['basis', { ...newSchedule('basis', 'k', t0), nextReviewAt: t0 + 5 * DAY, interval: 6 }],
      ['dim', { ...newSchedule('dim', 'k', t0), nextReviewAt: t0 - 3 * DAY, interval: 1 }],
    ]);
    const misc: Misconception = { id: 'm', courseId: 'k', conceptId: 'det', kind: 'gap', description: '', count: 3, firstSeenAt: t0, lastSeenAt: t0, status: 'active', correctSince: 0 };
    const qs = buildSession('review', { concepts, questions, schedules, attempts: [], misconceptions: [misc], now: t0, rand: rng(1) });
    expect(new Set(qs.map((q) => q.conceptId))).toEqual(new Set(['span', 'dim', 'det']));
    expect(qs.every((q) => q.type !== 'flashcard')).toBe(true);
  });
  it('retests a failed concept in a different format', () => {
    const fail = attempt('basis', 0, t0, { type: 'mcq', questionId: 'basis:mcq:1' });
    const q = pickQuestion(concepts[1], questions, [fail], rng(2), { avoidTypes: new Set(['mcq']) });
    expect(q!.type).not.toBe('mcq');
  });
  it('weights weak concepts more in practice and varies formats', () => {
    const skewed = concepts.map((c) => (c.id === 'det' ? { ...c, masteryScore: 0 } : { ...c, masteryScore: 95, masteryState: 'reliable' as const }));
    let det = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const qs = buildSession('practice', { concepts: skewed, questions, schedules: new Map(), attempts: [], misconceptions: [], now: t0, rand: rng(seed) }, { size: 3 });
      if (qs.some((q) => q.conceptId === 'det')) det++;
    }
    expect(det).toBeGreaterThan(30);
    const mixed = interleave(concepts.flatMap((c) => questions.filter((q) => q.conceptId === c.id).slice(0, 3)));
    for (let i = 1; i < mixed.length; i++) expect(mixed[i].conceptId === mixed[i - 1].conceptId && mixed[i].type === mixed[i - 1].type).toBe(false);
  });
  it('boss battles mix earlier units and include connection formats', () => {
    const order = ['u1', 'u2'];
    const b = buildSession('boss', { concepts, questions, schedules: new Map(), attempts: [], misconceptions: [], now: t0, rand: rng(3) }, { unitId: 'u2', courseUnitOrder: order, size: 8 });
    expect(b.length).toBeGreaterThanOrEqual(4);
    expect(b.some((q) => q.conceptId === 'det')).toBe(true);
    expect(b.some((q) => q.conceptId !== 'det')).toBe(true);
    expect(b.every((q) => q.type !== 'flashcard')).toBe(true);
  });
});
