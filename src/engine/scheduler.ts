/**
 * Spaced repetition: SM-2 (SuperMemo 2, Wozniak 1990), applied per concept.
 *
 * Transparent rules:
 *  - Each answer becomes a grade 0..5 (see gradeFromAttempt).
 *  - Grade < 3 is a lapse: repetitions reset, the concept comes back in 10 minutes,
 *    then 1 day, and its ease drops.
 *  - Grade >= 3 grows the interval: 1 day, then 3 days, then interval × ease.
 *  - The interval only grows once per calendar day, so answering the same concept
 *    five times in a row cannot fake long-term memory. Lapses always count.
 *  - Recognition formats (multiple choice, true/false, matching) can grow the
 *    interval by at most ×1.5: recall formats are stronger evidence.
 */
import type { Attempt, QuestionType, ReviewSchedule } from '../db/types';
import { RECALL_TYPES } from '../db/types';
import { DAY, MINUTE, dayKey } from '../lib/util';

export const MIN_EASE = 1.3;
export const START_EASE = 2.5;
export const MAX_INTERVAL_DAYS = 180;

export function gradeFromAttempt(a: Pick<Attempt, 'correctness' | 'confidence' | 'hintsUsed'>): number {
  if (a.correctness >= 0.99) {
    if (a.hintsUsed > 0) return 3;
    if (a.confidence === 3) return 5;
    if (a.confidence === 2) return 4;
    return 3;
  }
  if (a.correctness >= 0.5) return 2;
  // A confident wrong answer is a stronger signal of a misconception than a guess.
  return a.confidence === 3 ? 0 : 1;
}

export function newSchedule(conceptId: string, courseId: string, now: number): ReviewSchedule {
  return { conceptId, courseId, nextReviewAt: now, interval: 0, repetitionCount: 0, difficulty: START_EASE, lapses: 0 };
}

export function updateSchedule(s: ReviewSchedule, grade: number, type: QuestionType, now: number): ReviewSchedule {
  const next: ReviewSchedule = { ...s, lastReviewedAt: now };
  const today = dayKey(now);
  if (grade < 3) {
    next.repetitionCount = 0;
    next.lapses = s.lapses + 1;
    next.difficulty = Math.max(MIN_EASE, s.difficulty - 0.2);
    next.interval = 0;
    next.nextReviewAt = now + 10 * MINUTE;
    next.lastGrowthDay = undefined;
    return next;
  }
  // Ease update (SM-2 formula).
  next.difficulty = Math.max(MIN_EASE, s.difficulty + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
  if (s.lastGrowthDay === today) {
    // Already credited today: keep the interval, but make sure it is at least tomorrow.
    next.nextReviewAt = Math.max(s.nextReviewAt, now + Math.max(1, s.interval) * DAY * 0.9);
    return next;
  }
  let interval: number;
  if (s.repetitionCount === 0) interval = 1;
  else if (s.repetitionCount === 1) interval = 3;
  else interval = Math.round(Math.max(s.interval, 1) * next.difficulty);
  if (!RECALL_TYPES.has(type)) interval = Math.min(interval, Math.max(1, Math.round(Math.max(s.interval, 1) * 1.5)));
  if (grade === 3) interval = Math.max(1, Math.round(interval * 0.8));
  interval = Math.min(MAX_INTERVAL_DAYS, interval);
  next.interval = interval;
  next.repetitionCount = s.repetitionCount + 1;
  next.nextReviewAt = now + interval * DAY;
  next.lastGrowthDay = today;
  return next;
}

export function isDue(s: ReviewSchedule, now: number): boolean {
  return s.nextReviewAt <= now;
}

/** How overdue a concept is relative to its interval (higher = more urgent). */
export function urgency(s: ReviewSchedule, now: number): number {
  const over = now - s.nextReviewAt;
  return over / (Math.max(s.interval, 0.25) * DAY);
}

/** A short human explanation of the schedule, shown in the UI. */
export function describeSchedule(s: ReviewSchedule, now: number): string {
  if (s.nextReviewAt <= now) return 'Due now';
  const ms = s.nextReviewAt - now;
  if (ms < DAY) return `Due in ${Math.max(1, Math.round(ms / (60 * MINUTE)))} h`;
  return `Due in ${Math.round(ms / DAY)} d (interval ${s.interval} d, ease ${s.difficulty.toFixed(2)})`;
}
