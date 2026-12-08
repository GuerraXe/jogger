/**
 * Adaptive question selection. Decides which concepts to practise, in which
 * format, and in what order, from mastery, schedules and misconceptions.
 */
import type { Attempt, Concept, Misconception, Question, QuestionType, ReviewSchedule, MasteryState } from '../db/types';
import { RECALL_TYPES } from '../db/types';
import { urgency } from './scheduler';

export type SessionKind = 'practice' | 'review' | 'recall' | 'boss' | 'remedial' | 'lesson-check';

export interface SelectionInput {
  concepts: Concept[];
  questions: Question[];
  schedules: Map<string, ReviewSchedule>;
  attempts: Attempt[];
  misconceptions: Misconception[];
  now: number;
  rand: () => number;
}

const FORMAT_PREFS: Record<MasteryState, QuestionType[]> = {
  unseen: ['mcq', 'truefalse', 'flashcard', 'matching', 'fill'],
  introduced: ['mcq', 'truefalse', 'fill', 'matching', 'flashcard', 'order'],
  learning: ['mcq', 'fill', 'truefalse', 'matching', 'order', 'short'],
  developing: ['fill', 'short', 'mistake', 'order', 'mcq', 'matching', 'recall'],
  'needs-review': ['short', 'recall', 'fill', 'order', 'mcq', 'mistake'],
  reliable: ['recall', 'short', 'mistake', 'explain', 'order', 'problem', 'scenario'],
  mastered: ['explain', 'recall', 'problem', 'scenario', 'mistake', 'short'],
};

const RECALL_ONLY: QuestionType[] = ['recall', 'short', 'fill', 'order', 'explain', 'problem'];

export interface PickOptions {
  exclude?: Set<string>; // question ids already used in this session
  avoidTypes?: Set<QuestionType>;
  allowed?: QuestionType[];
  lastType?: QuestionType;
  minDifficulty?: number;
}

/** Choose the best question for a concept given its state and history. */
export function pickQuestion(concept: Concept, questions: Question[], attempts: Attempt[], rand: () => number, opts: PickOptions = {}): Question | undefined {
  let pool = questions.filter((q) => q.conceptId === concept.id && !opts.exclude?.has(q.id));
  if (opts.allowed) pool = pool.filter((q) => opts.allowed!.includes(q.type));
  if (!pool.length) return undefined;
  const prefs = FORMAT_PREFS[concept.masteryState] ?? FORMAT_PREFS.learning;
  const mine = attempts.filter((a) => a.conceptId === concept.id);
  const correctTypes = new Set(mine.filter((a) => a.correctness >= 0.99).map((a) => a.type));
  const lastFail = [...mine].reverse().find((a) => a.correctness < 0.5);
  const scored = pool.map((q) => {
    const pi = prefs.indexOf(q.type);
    let s = pi >= 0 ? 10 - pi : 1;
    if (!correctTypes.has(q.type)) s += 2; // consistency across formats
    if (opts.avoidTypes?.has(q.type)) s -= 6; // retest in a different format
    if (lastFail && lastFail.type === q.type) s -= 3;
    if (opts.lastType === q.type) s -= 4; // variety
    if (opts.minDifficulty && q.difficulty < opts.minDifficulty) s -= 3;
    if (q.origin === 'ai' || q.origin === 'source') s += 1;
    const answered = mine.filter((a) => a.questionId === q.id).length;
    s -= answered * 0.7;
    return { q, s: s + rand() * 2 };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored[0].q;
}

function weakness(c: Concept, input: SelectionInput, activeMisc: Set<string>): number {
  const s = input.schedules.get(c.id);
  let w = (1 - c.masteryScore / 100) * 2 + Math.min(c.importance, 6) * 0.25;
  if (activeMisc.has(c.id)) w += 2.5;
  if (s && s.nextReviewAt <= input.now) w += 1 + Math.min(urgency(s, input.now), 3) * 0.3;
  if (c.masteryState === 'needs-review') w += 1;
  if (c.userImportance === 'important') w += 1;
  if (c.userImportance === 'irrelevant') w *= 0.2;
  return Math.max(0.05, w);
}

function weightedSample<T>(items: { item: T; w: number }[], n: number, rand: () => number): T[] {
  const pool = items.slice();
  const out: T[] = [];
  while (out.length < n && pool.length) {
    const total = pool.reduce((s, x) => s + x.w, 0);
    let r = rand() * total;
    let i = 0;
    for (; i < pool.length - 1; i++) {
      r -= pool[i].w;
      if (r <= 0) break;
    }
    out.push(pool[i].item);
    pool.splice(i, 1);
  }
  return out;
}

/** Reorders so the same concept and the same format don't come back to back when avoidable. */
export function interleave(qs: Question[]): Question[] {
  const rest = qs.slice();
  const out: Question[] = [];
  // Greedy, but take from the concept with the most questions left so none piles up at the end.
  const left = (cid: string) => rest.filter((q) => q.conceptId === cid).length;
  const best = (ok: (q: Question) => boolean) => {
    let bi = -1;
    for (let i = 0; i < rest.length; i++) if (ok(rest[i]) && (bi < 0 || left(rest[i].conceptId) > left(rest[bi].conceptId))) bi = i;
    return bi;
  };
  while (rest.length) {
    const prev = out[out.length - 1];
    let i = best((q) => !prev || (q.conceptId !== prev.conceptId && q.type !== prev.type));
    if (i < 0) i = best((q) => q.conceptId !== prev.conceptId);
    if (i < 0) i = best((q) => q.type !== prev.type);
    if (i < 0) i = 0;
    out.push(rest.splice(i, 1)[0]);
  }
  return out;
}

export interface BuildOptions {
  size?: number;
  unitId?: string;
  courseUnitOrder?: string[]; // unit ids in order, for boss battles
  conceptIds?: string[];
}

export function buildSession(kind: SessionKind, input: SelectionInput, opts: BuildOptions = {}): Question[] {
  const { rand } = input;
  const active = input.concepts.filter((c) => !c.excluded && input.questions.some((q) => q.conceptId === c.id));
  const activeMisc = new Set(input.misconceptions.filter((m) => m.status === 'active' && m.count >= 2).map((m) => m.conceptId));
  const used = new Set<string>();
  const out: Question[] = [];
  const add = (c: Concept, o: PickOptions = {}) => {
    const q = pickQuestion(c, input.questions, input.attempts, rand, { exclude: used, lastType: out[out.length - 1]?.type, ...o });
    if (q) {
      used.add(q.id);
      out.push(q);
    }
    return q;
  };

  switch (kind) {
    case 'review': {
      const due = active
        .filter((c) => {
          const s = input.schedules.get(c.id);
          return (s && s.nextReviewAt <= input.now) || activeMisc.has(c.id);
        })
        .sort((a, b) => {
          const sa = input.schedules.get(a.id);
          const sb = input.schedules.get(b.id);
          const ua = (activeMisc.has(a.id) ? 10 : 0) + (sa ? urgency(sa, input.now) : 0);
          const ub = (activeMisc.has(b.id) ? 10 : 0) + (sb ? urgency(sb, input.now) : 0);
          return ub - ua;
        })
        .slice(0, opts.size ?? 15);
      for (const c of due) add(c, { avoidTypes: new Set(['flashcard']) });
      return interleave(out);
    }
    case 'practice':
    case 'recall': {
      const studied = active.filter((c) => c.masteryState !== 'unseen');
      const candidates = studied.length >= 3 ? studied : active;
      const n = opts.size ?? 10;
      const chosen = weightedSample(
        candidates.map((c) => ({ item: c, w: weakness(c, input, activeMisc) })),
        n,
        rand,
      );
      // Fewer concepts than slots: go round again with a different format.
      let round = 0;
      while (out.length < n && round < 3) {
        for (const c of chosen) {
          if (out.length >= n) break;
          add(c, kind === 'recall' ? { allowed: RECALL_ONLY } : { avoidTypes: new Set(['explain']) });
        }
        round++;
      }
      return interleave(out);
    }
    case 'boss': {
      const unit = active.filter((c) => c.unitId === opts.unitId);
      const order = opts.courseUnitOrder ?? [];
      const idx = order.indexOf(opts.unitId ?? '');
      const earlier = active.filter((c) => order.indexOf(c.unitId) >= 0 && order.indexOf(c.unitId) < idx);
      const n = opts.size ?? Math.min(14, Math.max(8, unit.length + 3));
      const fromEarlier = Math.min(earlier.length, Math.round(n * 0.3));
      const bossTypes: QuestionType[] = ['mcq', 'fill', 'short', 'matching', 'order', 'mistake', 'truefalse', 'problem', 'scenario', 'recall'];
      const unitPick = weightedSample(
        unit.map((c) => ({ item: c, w: 1 + c.importance * 0.3 })),
        unit.length,
        rand,
      );
      // Make sure connection-testing formats appear.
      for (const t of ['matching', 'mistake', 'order'] as QuestionType[]) {
        const c = unitPick.find((x) => input.questions.some((q) => q.conceptId === x.id && q.type === t && !used.has(q.id)));
        if (c && out.length < n) add(c, { allowed: [t] });
      }
      let i = 0;
      while (out.length < n - fromEarlier && i < unitPick.length * 3) {
        add(unitPick[i % unitPick.length], { allowed: bossTypes, minDifficulty: 2 });
        i++;
      }
      for (const c of weightedSample(
        earlier.map((c) => ({ item: c, w: weakness(c, input, activeMisc) })),
        fromEarlier,
        rand,
      ))
        add(c, { allowed: bossTypes, minDifficulty: 2 });
      return interleave(out);
    }
    case 'remedial': {
      // Retest the confused concepts in formats they have not failed in.
      for (const id of opts.conceptIds ?? []) {
        const c = active.find((x) => x.id === id);
        if (!c) continue;
        const failed = new Set(input.attempts.filter((a) => a.conceptId === id && a.correctness < 0.5).map((a) => a.type));
        add(c, { avoidTypes: failed });
        add(c, { avoidTypes: new Set([...failed, ...out.map((q) => q.type)]) });
      }
      return interleave(out);
    }
    case 'lesson-check': {
      const ids = opts.conceptIds ?? [];
      for (const id of ids) {
        const c = active.find((x) => x.id === id);
        if (c) add(c, { allowed: ['mcq', 'fill', 'truefalse', 'order', 'matching', 'short'] });
      }
      // One more mixed pass for lessons with few concepts.
      if (out.length < 4)
        for (const id of ids) {
          const c = active.find((x) => x.id === id);
          if (c && out.length < 5) add(c, { allowed: ['short', 'fill', 'mcq', 'mistake', 'order', 'truefalse'] });
        }
      return interleave(out);
    }
  }
}

/** After a miss, the same concept comes back later in the session in another format. */
export function requeueAfterMiss(queue: Question[], position: number, missed: Question, input: SelectionInput, used: Set<string>): Question[] {
  const concept = input.concepts.find((c) => c.id === missed.conceptId);
  if (!concept) return queue;
  const q = pickQuestion(concept, input.questions, input.attempts, input.rand, { exclude: used, avoidTypes: new Set([missed.type, 'explain']) });
  if (!q) return queue;
  const next = queue.slice();
  const at = Math.min(next.length, position + 3);
  next.splice(at, 0, q);
  used.add(q.id);
  return next;
}

export function isRecall(type: QuestionType): boolean {
  return RECALL_TYPES.has(type);
}
