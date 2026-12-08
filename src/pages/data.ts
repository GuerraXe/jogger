import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { loadCourse, type CourseBundle } from '../db/repo';
import type { Course, Misconception, ReviewSchedule, Unit } from '../db/types';
import type { SelectionInput } from '../engine/selection';
import { rng } from '../lib/util';
import { courseStats, type CourseStats } from '../engine/courseState';

export interface FullCourse extends CourseBundle {
  schedules: ReviewSchedule[];
  misconceptions: Misconception[];
  stats: CourseStats;
}

/** Live course bundle; `null` while loading, `undefined` if not found. */
export function useCourse(id: string | undefined): FullCourse | null | undefined {
  return useLiveQuery(
    async () => {
      if (!id) return undefined;
      const b = await loadCourse(id);
      if (!b) return undefined;
      const [schedules, misconceptions] = await Promise.all([db.schedules.where('courseId').equals(id).toArray(), db.misconceptions.where('courseId').equals(id).toArray()]);
      return { ...b, schedules, misconceptions, stats: courseStats(b.units, b.lessons, b.concepts, schedules, misconceptions) };
    },
    [id],
    null,
  );
}

export interface CourseSummary {
  id: string;
  title: string;
  color: string;
  status: 'draft' | 'active';
  lastStudiedAt?: number;
  updatedAt: number;
  stats: CourseStats;
}

export function useCourseSummaries(): CourseSummary[] | null {
  return useLiveQuery(
    async () => {
      const courses = await db.courses.toArray();
      const out: CourseSummary[] = [];
      for (const c of courses) {
        const [units, lessons, concepts, schedules, miscs] = await Promise.all([
          db.units.where('courseId').equals(c.id).toArray(),
          db.lessons.where('courseId').equals(c.id).toArray(),
          db.concepts.where('courseId').equals(c.id).toArray(),
          db.schedules.where('courseId').equals(c.id).toArray(),
          db.misconceptions.where('courseId').equals(c.id).toArray(),
        ]);
        out.push({ id: c.id, title: c.title, color: c.color, status: c.status, ...(c.lastStudiedAt ? { lastStudiedAt: c.lastStudiedAt } : {}), updatedAt: c.updatedAt, stats: courseStats(units, lessons, concepts, schedules, miscs) });
      }
      return out.sort((a, b) => (b.lastStudiedAt ?? b.updatedAt) - (a.lastStudiedAt ?? a.updatedAt));
    },
    [],
    null,
  );
}

export interface StudyMaterial {
  courses: Course[];
  units: Unit[];
  input: SelectionInput;
}

/** Everything the session builder needs, for one course or every active course ('all'). */
export async function loadStudyMaterial(courseId: string | null, seed = Date.now()): Promise<StudyMaterial> {
  const all = await db.courses.toArray();
  const courses = all.filter((c) => c.status === 'active' && (!courseId || courseId === 'all' || c.id === courseId));
  const ids = courses.map((c) => c.id);
  const [units, concepts, questions, schedules, attempts, misconceptions] = await Promise.all([
    db.units.where('courseId').anyOf(ids).toArray(),
    db.concepts.where('courseId').anyOf(ids).toArray(),
    db.questions.where('courseId').anyOf(ids).toArray(),
    db.schedules.where('courseId').anyOf(ids).toArray(),
    db.attempts.where('courseId').anyOf(ids).toArray(),
    db.misconceptions.where('courseId').anyOf(ids).toArray(),
  ]);
  units.sort((a, b) => a.order - b.order);
  return {
    courses,
    units,
    input: { concepts, questions, schedules: new Map(schedules.map((s) => [s.conceptId, s])), attempts, misconceptions, now: Date.now(), rand: rng(seed) },
  };
}
