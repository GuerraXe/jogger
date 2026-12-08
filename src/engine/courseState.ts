/** Unlock rules and progress summaries for the course map. Pure functions. */
import type { Concept, Course, Lesson, Misconception, ReviewSchedule, Unit } from '../db/types';
import { STATE_RANK } from './mastery';

export function unitUnlocked(course: Course, units: Unit[], index: number): boolean {
  if (course.unlockAll || index === 0) return true;
  return !!units[index - 1]?.bossPassedAt;
}

export function unitLessons(unit: Unit, lessons: Lesson[]): Lesson[] {
  return unit.lessonIds.map((id) => lessons.find((l) => l.id === id)).filter((l): l is Lesson => !!l && l.conceptsCovered.length > 0);
}

/** Lessons open in order inside an unlocked unit; finished ones can always be replayed. */
export function lessonUnlocked(course: Course, units: Unit[], lessons: Lesson[], lesson: Lesson): boolean {
  const ui = units.findIndex((u) => u.id === lesson.unitId);
  if (ui < 0 || !unitUnlocked(course, units, ui)) return false;
  if (course.unlockAll) return true;
  const list = unitLessons(units[ui], lessons);
  const i = list.findIndex((l) => l.id === lesson.id);
  return i <= 0 || list[i - 1].timesCompleted > 0 || lesson.timesCompleted > 0;
}

export function bossUnlocked(course: Course, units: Unit[], lessons: Lesson[], unit: Unit): boolean {
  const ui = units.findIndex((u) => u.id === unit.id);
  if (!unitUnlocked(course, units, ui)) return false;
  const list = unitLessons(unit, lessons);
  return list.length > 0 && list.every((l) => l.timesCompleted > 0);
}

export function nextLesson(course: Course, units: Unit[], lessons: Lesson[]): Lesson | undefined {
  for (let i = 0; i < units.length; i++) {
    if (!unitUnlocked(course, units, i)) return undefined;
    const l = unitLessons(units[i], lessons).find((x) => x.timesCompleted === 0);
    if (l) return l;
  }
  return undefined;
}

/** The unit whose boss battle is ready and not yet passed, if any. */
export function pendingBoss(course: Course, units: Unit[], lessons: Lesson[]): Unit | undefined {
  return units.find((u) => !u.bossPassedAt && bossUnlocked(course, units, lessons, u));
}

export interface CourseStats {
  lessonsDone: number;
  lessonsTotal: number;
  completion: number; // 0..1, lessons + boss battles
  concepts: number;
  mastered: number;
  reliablePlus: number;
  needsReview: number;
  due: number;
  avgMastery: number; // 0..100
  activeMisconceptions: number;
}

export function courseStats(
  units: Unit[],
  lessons: Lesson[],
  concepts: Concept[],
  schedules: ReviewSchedule[],
  miscs: Misconception[],
  now = Date.now(),
): CourseStats {
  const active = concepts.filter((c) => !c.excluded);
  const real = units.flatMap((u) => unitLessons(u, lessons));
  const lessonsDone = real.filter((l) => l.timesCompleted > 0).length;
  const bosses = units.filter((u) => unitLessons(u, lessons).length > 0);
  const bossesDone = bosses.filter((u) => u.bossPassedAt).length;
  const ids = new Set(active.map((c) => c.id));
  return {
    lessonsDone,
    lessonsTotal: real.length,
    completion: real.length + bosses.length ? (lessonsDone + bossesDone) / (real.length + bosses.length) : 0,
    concepts: active.length,
    mastered: active.filter((c) => c.masteryState === 'mastered').length,
    reliablePlus: active.filter((c) => STATE_RANK[c.masteryState] >= STATE_RANK.reliable).length,
    needsReview: active.filter((c) => c.masteryState === 'needs-review').length,
    due: schedules.filter((s) => ids.has(s.conceptId) && s.nextReviewAt <= now).length,
    avgMastery: active.length ? Math.round(active.reduce((s, c) => s + c.masteryScore, 0) / active.length) : 0,
    activeMisconceptions: miscs.filter((m) => m.status === 'active' && ids.has(m.conceptId) && m.count >= 2).length,
  };
}

export function unitMastery(unit: Unit, concepts: Concept[]): number {
  const list = concepts.filter((c) => c.unitId === unit.id && !c.excluded);
  return list.length ? list.reduce((s, c) => s + c.masteryScore, 0) / list.length / 100 : 0;
}

/** Lessons per day needed to finish by the exam date (or in two weeks). */
export function suggestedPace(lessonsLeft: number, today: string, examDate?: string): { perDay: number; days: number } {
  let days = 14;
  if (examDate) {
    const d = Math.round((new Date(examDate).getTime() - new Date(today).getTime()) / 86_400_000);
    if (d > 0) days = Math.max(1, d - 1); // keep the last day for review
  }
  return { perDay: Math.max(1, Math.ceil(lessonsLeft / days)), days };
}
