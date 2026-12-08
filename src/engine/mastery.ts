/**
 * Mastery model. A concept's state comes from its whole attempt history, never
 * from a single answer.
 *
 * Evidence considered: correctness, question difficulty, hints, recall versus
 * recognition, consistency across formats, performance across separate days,
 * and the spacing between successful retrievals.
 *
 *   Unseen        no lesson, no attempts
 *   Introduced    seen in a lesson, not yet practised
 *   Learning      practised, score < 40
 *   Developing    score >= 40
 *   Reliable      score >= 65 and correct, unaided recall on 2+ separate days
 *   Mastered      score >= 85, unaided recall on 4+ days, retrieved after a gap of
 *                 7+ days, and the last 3 attempts correct
 *   Needs Review  was Developing or better, but is overdue by more than its
 *                 interval or the latest attempt failed
 */
import type { Attempt, MasteryState, ReviewSchedule } from '../db/types';
import { RECALL_TYPES } from '../db/types';
import { DAY, clamp, dayKey, daysBetween } from '../lib/util';

export interface MasteryResult {
  score: number; // 0..100
  state: MasteryState;
  successDays: number;
  maxGapDays: number;
  formatsCorrect: number;
  accuracy: number;
}

const DIFF_WEIGHT = { 1: 0.8, 2: 1, 3: 1.3 } as const;

export function computeMastery(
  attemptsIn: Attempt[],
  opts: { introduced?: boolean; schedule?: ReviewSchedule; now?: number } = {},
): MasteryResult {
  const now = opts.now ?? Date.now();
  const attempts = attemptsIn.filter((a) => a.timestamp <= now).sort((a, b) => a.timestamp - b.timestamp);
  if (!attempts.length) {
    return { score: 0, state: opts.introduced ? 'introduced' : 'unseen', successDays: 0, maxGapDays: 0, formatsCorrect: 0, accuracy: 0 };
  }

  // Recency-weighted accuracy: recent answers count more (half-life of 6 attempts).
  let num = 0;
  let den = 0;
  attempts.forEach((a, i) => {
    const recency = Math.pow(0.5, (attempts.length - 1 - i) / 6);
    const recall = RECALL_TYPES.has(a.type) ? 1 : 0.7;
    const aided = a.hintsUsed > 0 ? 0.5 : 1;
    const w = recency * DIFF_WEIGHT[a.difficulty] * recall;
    num += w * a.correctness * aided;
    den += w;
  });
  const accuracy = den ? num / den : 0;

  const strong = attempts.filter((a) => a.correctness >= 0.99 && a.hintsUsed === 0);
  const strongRecall = strong.filter((a) => RECALL_TYPES.has(a.type) || a.difficulty >= 2);
  const days = [...new Set(strongRecall.map((a) => dayKey(a.timestamp)))].sort();
  let maxGapDays = 0;
  for (let i = 1; i < days.length; i++) maxGapDays = Math.max(maxGapDays, daysBetween(days[i - 1], days[i]));
  const formatsCorrect = new Set(strong.map((a) => a.type)).size;

  let score =
    100 *
    (0.45 * accuracy + 0.2 * Math.min(days.length / 4, 1) + 0.15 * Math.min(formatsCorrect / 3, 1) + 0.2 * Math.min(maxGapDays / 14, 1));
  const last = attempts[attempts.length - 1];
  if (last.correctness < 0.5) score *= 0.75;
  score = Math.round(clamp(score, 0, 100));

  const last3 = attempts.slice(-3);
  let state: MasteryState;
  if (score >= 85 && days.length >= 4 && maxGapDays >= 7 && last3.length === 3 && last3.every((a) => a.correctness >= 0.99)) state = 'mastered';
  else if (score >= 65 && days.length >= 2) state = 'reliable';
  else if (score >= 40) state = 'developing';
  else state = 'learning';

  const s = opts.schedule;
  const rank = STATE_RANK[state];
  if (rank >= STATE_RANK.developing) {
    const overdue = s ? now - s.nextReviewAt > Math.max(1, s.interval) * DAY : false;
    if (overdue || last.correctness < 0.5) state = 'needs-review';
  }
  return { score, state, successDays: days.length, maxGapDays, formatsCorrect, accuracy };
}

export const STATE_RANK: Record<MasteryState, number> = {
  unseen: 0,
  introduced: 1,
  learning: 2,
  'needs-review': 2.5,
  developing: 3,
  reliable: 4,
  mastered: 5,
};

export const STATE_LABEL: Record<MasteryState, string> = {
  unseen: 'Unseen',
  introduced: 'Introduced',
  learning: 'Learning',
  developing: 'Developing',
  reliable: 'Reliable',
  mastered: 'Mastered',
  'needs-review': 'Needs Review',
};

/** Tailwind-friendly colour classes per state. */
export const STATE_COLOR: Record<MasteryState, string> = {
  unseen: 'bg-slate-300 dark:bg-slate-600',
  introduced: 'bg-sky-200 dark:bg-sky-900',
  learning: 'bg-sky-400',
  developing: 'bg-brand',
  reliable: 'bg-teal-500',
  mastered: 'bg-mastery',
  'needs-review': 'bg-milestone',
};
