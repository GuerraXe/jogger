/** Course-level persistence: build from a draft, edit the curriculum, delete. */
import { analyzeDocuments, type CourseDraft, type DocInput } from '../ingest/analyze';
import { generateCourseQuestions, type PracticeItem } from '../engine/questions';
import { clamp, uid } from '../lib/util';
import { db } from './db';
import type { Block, Concept, Course, DocKind, Lesson, Question, SourceDoc, Unit } from './types';

export const COURSE_COLORS = ['#079FF0', '#16C79A', '#8B5CF6', '#FF6B4A', '#FFB020', '#0070B8'];

export function lessonMinutes(conceptCount: number): number {
  return clamp(Math.round(conceptCount * 1.4 + 1.5), 3, 7);
}

export interface ImportedDoc {
  id: string;
  name: string;
  kind: DocKind;
  size: number;
  blocks: Block[];
  pageCount?: number;
  warnings: string[];
  importance?: SourceDoc['importance'];
  excluded?: boolean;
}

function practiceFromDraft(draft: CourseDraft, idOfKey: Map<string, string>): PracticeItem[] {
  return draft.practice
    .filter((p) => idOfKey.has(p.conceptKey))
    .map((p) => ({ conceptId: idOfKey.get(p.conceptKey)!, prompt: p.prompt, ...(p.answer ? { answer: p.answer } : {}), source: p.source }));
}

/** Writes units, lessons, concepts and questions for a course from an analysis draft. */
async function writeDraft(courseId: string, draft: CourseDraft, now: number): Promise<string[]> {
  const idOfKey = new Map<string, string>();
  for (const key of draft.concepts.keys()) idOfKey.set(key, uid('c'));
  const units: Unit[] = [];
  const lessons: Lesson[] = [];
  const concepts: Concept[] = [];
  let order = 0;
  draft.units.forEach((du, ui) => {
    const unitId = uid('u');
    const unit: Unit = { id: unitId, courseId, title: du.title, description: du.description, lessonIds: [], conceptIds: [], order: ui };
    du.lessons.forEach((dl, li) => {
      const lessonId = uid('l');
      const ids = dl.conceptKeys.map((k) => idOfKey.get(k)!);
      lessons.push({
        id: lessonId,
        courseId,
        unitId,
        title: dl.title,
        content: `In this lesson: ${dl.conceptKeys.map((k) => draft.concepts.get(k)!.title).join(', ')}.`,
        conceptsCovered: ids,
        estimatedDuration: lessonMinutes(ids.length),
        order: li,
        kind: 'standard',
        timesCompleted: 0,
      });
      unit.lessonIds.push(lessonId);
      for (const k of dl.conceptKeys) {
        const d = draft.concepts.get(k)!;
        concepts.push({
          id: idOfKey.get(k)!,
          courseId,
          unitId,
          lessonId,
          title: d.title,
          explanation: d.explanation,
          kind: d.kind,
          difficulty: d.difficulty,
          prerequisites: d.prerequisites.map((p) => idOfKey.get(p)!).filter(Boolean),
          related: d.related.map((p) => idOfKey.get(p)!).filter(Boolean),
          sourceReferences: d.sources,
          importance: d.importance,
          flags: [...d.flags],
          examples: d.examples,
          ...(d.formula ? { formula: d.formula } : {}),
          ...(d.steps ? { steps: d.steps } : {}),
          order: order++,
          ...(d.irrelevant ? { userImportance: 'irrelevant' as const } : {}),
          masteryState: 'unseen',
          masteryScore: 0,
        });
        unit.conceptIds.push(idOfKey.get(k)!);
      }
    });
    units.push(unit);
  });
  const questions = generateCourseQuestions(concepts, practiceFromDraft(draft, idOfKey));
  await db.units.bulkPut(units);
  await db.lessons.bulkPut(lessons);
  await db.concepts.bulkPut(concepts);
  await db.questions.bulkPut(questions);
  void now;
  return units.map((u) => u.id);
}

function analysisFromDraft(draft: CourseDraft, lessonsCount: number, conceptCount: number) {
  return {
    problems: draft.problems,
    coverage: draft.coverage,
    objectives: draft.objectives,
    // Lessons + a boss battle per unit + roughly three short reviews per concept.
    workloadMinutes: lessonsCount * 5 + draft.units.length * 8 + Math.round(conceptCount * 1.5),
  };
}

export async function createCourseFromDocs(docs: ImportedDoc[], now = Date.now()): Promise<string> {
  const courseId = uid('course');
  const docInputs: DocInput[] = docs.map((d) => ({
    id: d.id,
    name: d.name,
    kind: d.kind,
    blocks: d.blocks,
    importance: d.importance ?? 'normal',
    excluded: d.excluded ?? false,
    warnings: d.warnings,
  }));
  const draft = analyzeDocuments(docInputs);
  const count = await db.courses.count();
  await db.transaction('rw', [db.courses, db.docs, db.units, db.lessons, db.concepts, db.questions], async () => {
    await db.docs.bulkPut(
      docs.map((d) => ({
        id: d.id,
        courseId,
        name: d.name,
        kind: d.kind,
        size: d.size,
        ...(d.pageCount ? { pageCount: d.pageCount } : {}),
        importance: d.importance ?? 'normal',
        excluded: d.excluded ?? false,
        warnings: d.warnings,
        blocks: d.blocks,
        createdAt: now,
      })),
    );
    const unitIds = await writeDraft(courseId, draft, now);
    const lessonsCount = draft.units.reduce((s, u) => s + u.lessons.length, 0);
    const course: Course = {
      id: courseId,
      title: draft.title,
      description: draft.description,
      sourceFiles: docs.map((d) => ({ id: d.id, name: d.name, kind: d.kind, size: d.size })),
      unitIds,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      unlockAll: false,
      analysis: analysisFromDraft(draft, lessonsCount, draft.concepts.size),
      aiConsent: false,
      color: COURSE_COLORS[count % COURSE_COLORS.length],
    };
    await db.courses.put(course);
  });
  return courseId;
}

/** Re-runs analysis on a draft course after the learner changes document importance or exclusion. */
export async function reanalyzeCourse(courseId: string, now = Date.now()): Promise<void> {
  const course = await db.courses.get(courseId);
  if (!course) throw new Error('Course not found');
  if (course.status !== 'draft') throw new Error('Only courses that have not started can be re-analysed.');
  const docs = await db.docs.where('courseId').equals(courseId).toArray();
  const draft = analyzeDocuments(
    docs.map((d) => ({ id: d.id, name: d.name, kind: d.kind, blocks: d.blocks, importance: d.importance, excluded: d.excluded, warnings: d.warnings })),
  );
  await db.transaction('rw', [db.courses, db.units, db.lessons, db.concepts, db.questions], async () => {
    await clearCurriculum(courseId);
    const unitIds = await writeDraft(courseId, draft, now);
    const lessonsCount = draft.units.reduce((s, u) => s + u.lessons.length, 0);
    await db.courses.update(courseId, { unitIds, updatedAt: now, analysis: analysisFromDraft(draft, lessonsCount, draft.concepts.size) });
  });
}

async function clearCurriculum(courseId: string) {
  await db.units.where('courseId').equals(courseId).delete();
  await db.lessons.where('courseId').equals(courseId).delete();
  await db.concepts.where('courseId').equals(courseId).delete();
  await db.questions.where('courseId').equals(courseId).delete();
}

/** Manual course: an empty course with one unit and one lesson, ready for concepts. */
export async function createManualCourse(title: string, now = Date.now()): Promise<string> {
  const courseId = uid('course');
  const unitId = uid('u');
  const lessonId = uid('l');
  const count = await db.courses.count();
  await db.transaction('rw', [db.courses, db.units, db.lessons], async () => {
    await db.units.put({ id: unitId, courseId, title: 'Unit 1', description: '', lessonIds: [lessonId], conceptIds: [], order: 0 });
    await db.lessons.put({
      id: lessonId,
      courseId,
      unitId,
      title: 'Lesson 1',
      content: '',
      conceptsCovered: [],
      estimatedDuration: 3,
      order: 0,
      kind: 'standard',
      timesCompleted: 0,
    });
    await db.courses.put({
      id: courseId,
      title: title.trim() || 'My course',
      description: 'Created by hand.',
      sourceFiles: [],
      unitIds: [unitId],
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      unlockAll: false,
      analysis: { problems: [], coverage: [], objectives: [], workloadMinutes: 0 },
      aiConsent: false,
      color: COURSE_COLORS[count % COURSE_COLORS.length],
    });
  });
  return courseId;
}

export interface CourseBundle {
  course: Course;
  units: Unit[];
  lessons: Lesson[];
  concepts: Concept[];
  questions: Question[];
}

export async function loadCourse(courseId: string): Promise<CourseBundle | undefined> {
  const course = await db.courses.get(courseId);
  if (!course) return undefined;
  const [units, lessons, concepts, questions] = await Promise.all([
    db.units.where('courseId').equals(courseId).toArray(),
    db.lessons.where('courseId').equals(courseId).toArray(),
    db.concepts.where('courseId').equals(courseId).toArray(),
    db.questions.where('courseId').equals(courseId).toArray(),
  ]);
  units.sort((a, b) => a.order - b.order);
  lessons.sort((a, b) => a.order - b.order);
  concepts.sort((a, b) => a.order - b.order);
  return { course, units, lessons, concepts, questions };
}

/** Regenerates rule-based questions after edits. Questions from the material or AI are kept. */
export async function rebuildQuestions(courseId: string): Promise<void> {
  const concepts = await db.concepts.where('courseId').equals(courseId).toArray();
  const existing = await db.questions.where('courseId').equals(courseId).toArray();
  const ids = new Set(concepts.filter((c) => !c.excluded).map((c) => c.id));
  const keep = existing.filter((q) => q.origin !== 'rules' && ids.has(q.conceptId));
  const fresh = generateCourseQuestions(concepts);
  await db.transaction('rw', db.questions, async () => {
    await db.questions.where('courseId').equals(courseId).delete();
    await db.questions.bulkPut([...fresh, ...keep]);
  });
}

async function touch(courseId: string) {
  await db.courses.update(courseId, { updatedAt: Date.now() });
}

async function refreshLessonDurations(lessonIds: string[]) {
  for (const id of lessonIds) {
    const l = await db.lessons.get(id);
    if (l) await db.lessons.update(id, { estimatedDuration: lessonMinutes(l.conceptsCovered.length) });
  }
}

// ------------------------------------------------------------------ curriculum editing

export async function updateCourse(courseId: string, patch: Partial<Pick<Course, 'title' | 'description' | 'examDate' | 'unlockAll' | 'aiConsent' | 'status' | 'color'>>) {
  await db.courses.update(courseId, { ...patch, updatedAt: Date.now() });
}

export async function updateUnit(unitId: string, patch: Partial<Pick<Unit, 'title' | 'description'>>) {
  const u = await db.units.get(unitId);
  if (!u) return;
  await db.units.update(unitId, patch);
  await touch(u.courseId);
}

export async function updateLesson(lessonId: string, patch: Partial<Pick<Lesson, 'title'>>) {
  const l = await db.lessons.get(lessonId);
  if (!l) return;
  await db.lessons.update(lessonId, patch);
  await touch(l.courseId);
}

export async function updateConcept(
  conceptId: string,
  patch: Partial<Pick<Concept, 'title' | 'explanation' | 'excluded' | 'userImportance' | 'steps' | 'formula' | 'difficulty'>>,
  rebuild = true,
) {
  const c = await db.concepts.get(conceptId);
  if (!c) return;
  const next = { ...c, ...patch };
  if (patch.userImportance === 'important') next.importance = Math.max(c.importance, 1) + 2;
  await db.concepts.put(next);
  await touch(c.courseId);
  if (rebuild) await rebuildQuestions(c.courseId);
}

export async function moveConcept(conceptId: string, toLessonId: string) {
  const c = await db.concepts.get(conceptId);
  const to = await db.lessons.get(toLessonId);
  if (!c || !to || c.lessonId === toLessonId) return;
  await db.transaction('rw', [db.concepts, db.lessons, db.units, db.courses], async () => {
    const from = await db.lessons.get(c.lessonId);
    if (from) await db.lessons.update(from.id, { conceptsCovered: from.conceptsCovered.filter((x) => x !== conceptId) });
    await db.lessons.update(to.id, { conceptsCovered: [...to.conceptsCovered, conceptId] });
    if (from && from.unitId !== to.unitId) {
      const fu = await db.units.get(from.unitId);
      const tu = await db.units.get(to.unitId);
      if (fu) await db.units.update(fu.id, { conceptIds: fu.conceptIds.filter((x) => x !== conceptId) });
      if (tu) await db.units.update(tu.id, { conceptIds: [...tu.conceptIds, conceptId] });
    }
    await db.concepts.update(conceptId, { lessonId: to.id, unitId: to.unitId });
    await refreshLessonDurations([to.id, ...(from ? [from.id] : [])]);
    await touch(c.courseId);
  });
}

export async function addConcept(
  lessonId: string,
  data: { title: string; explanation: string; steps?: string[]; formula?: string; sourceReferences?: Concept['sourceReferences']; importance?: number },
): Promise<string> {
  const l = await db.lessons.get(lessonId);
  if (!l) throw new Error('Lesson not found');
  const id = uid('c');
  const maxOrder = (await db.concepts.where('courseId').equals(l.courseId).toArray()).reduce((m, c) => Math.max(m, c.order), -1);
  const concept: Concept = {
    id,
    courseId: l.courseId,
    unitId: l.unitId,
    lessonId,
    title: data.title.trim(),
    explanation: data.explanation.trim(),
    kind: data.steps?.length ? 'procedure' : data.formula ? 'formula' : 'definition',
    difficulty: data.steps?.length || data.formula ? 2 : 1,
    prerequisites: [],
    related: [],
    sourceReferences: data.sourceReferences?.length ? data.sourceReferences : [{ docId: 'manual', docName: 'Added by you', location: 'manual entry' }],
    importance: data.importance ?? 2,
    flags: [],
    examples: [],
    ...(data.steps?.length ? { steps: data.steps } : {}),
    ...(data.formula ? { formula: data.formula } : {}),
    order: maxOrder + 1,
    masteryState: 'unseen',
    masteryScore: 0,
  };
  await db.transaction('rw', [db.concepts, db.lessons, db.units, db.courses], async () => {
    await db.concepts.put(concept);
    await db.lessons.update(lessonId, { conceptsCovered: [...l.conceptsCovered, id] });
    const u = await db.units.get(l.unitId);
    if (u) await db.units.update(u.id, { conceptIds: [...u.conceptIds, id] });
    await refreshLessonDurations([lessonId]);
    await touch(l.courseId);
  });
  await rebuildQuestions(l.courseId);
  return id;
}

export async function deleteConcept(conceptId: string) {
  const c = await db.concepts.get(conceptId);
  if (!c) return;
  await db.transaction('rw', [db.concepts, db.lessons, db.units, db.questions, db.schedules, db.courses], async () => {
    await db.concepts.delete(conceptId);
    await db.questions.where('conceptId').equals(conceptId).delete();
    await db.schedules.delete(conceptId);
    const l = await db.lessons.get(c.lessonId);
    if (l) await db.lessons.update(l.id, { conceptsCovered: l.conceptsCovered.filter((x) => x !== conceptId) });
    const u = await db.units.get(c.unitId);
    if (u) await db.units.update(u.id, { conceptIds: u.conceptIds.filter((x) => x !== conceptId) });
    await touch(c.courseId);
  });
  await rebuildQuestions(c.courseId);
}

export async function addUnit(courseId: string, title: string): Promise<string> {
  const course = await db.courses.get(courseId);
  if (!course) throw new Error('Course not found');
  const unitId = uid('u');
  const lessonId = uid('l');
  await db.transaction('rw', [db.units, db.lessons, db.courses], async () => {
    await db.units.put({ id: unitId, courseId, title, description: '', lessonIds: [lessonId], conceptIds: [], order: course.unitIds.length });
    await db.lessons.put({ id: lessonId, courseId, unitId, title: 'Lesson 1', content: '', conceptsCovered: [], estimatedDuration: 3, order: 0, kind: 'standard', timesCompleted: 0 });
    await db.courses.update(courseId, { unitIds: [...course.unitIds, unitId], updatedAt: Date.now() });
  });
  return unitId;
}

export async function addLesson(unitId: string, title: string): Promise<string> {
  const u = await db.units.get(unitId);
  if (!u) throw new Error('Unit not found');
  const id = uid('l');
  await db.transaction('rw', [db.units, db.lessons], async () => {
    await db.lessons.put({ id, courseId: u.courseId, unitId, title, content: '', conceptsCovered: [], estimatedDuration: 3, order: u.lessonIds.length, kind: 'standard', timesCompleted: 0 });
    await db.units.update(unitId, { lessonIds: [...u.lessonIds, id] });
  });
  return id;
}

export async function deleteLesson(lessonId: string) {
  const l = await db.lessons.get(lessonId);
  if (!l) return;
  for (const cid of l.conceptsCovered) await deleteConcept(cid);
  const u = await db.units.get(l.unitId);
  await db.lessons.delete(lessonId);
  if (u) await db.units.update(u.id, { lessonIds: u.lessonIds.filter((x) => x !== lessonId) });
}

export async function deleteUnit(unitId: string) {
  const u = await db.units.get(unitId);
  if (!u) return;
  for (const lid of u.lessonIds) await deleteLesson(lid);
  await db.units.delete(unitId);
  const course = await db.courses.get(u.courseId);
  if (course) {
    const unitIds = course.unitIds.filter((x) => x !== unitId);
    await db.courses.update(course.id, { unitIds, updatedAt: Date.now() });
    const units = await db.units.bulkGet(unitIds);
    await Promise.all(units.map((x, i) => (x ? db.units.update(x.id, { order: i }) : null)));
  }
}

export async function moveUnit(unitId: string, dir: -1 | 1) {
  const u = await db.units.get(unitId);
  if (!u) return;
  const course = await db.courses.get(u.courseId);
  if (!course) return;
  const ids = course.unitIds.slice();
  const i = ids.indexOf(unitId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await db.transaction('rw', [db.units, db.courses], async () => {
    await db.courses.update(course.id, { unitIds: ids, updatedAt: Date.now() });
    await Promise.all(ids.map((id, k) => db.units.update(id, { order: k })));
  });
  // Concept order follows unit order (used for prerequisites and course flow).
  const lessons = await db.lessons.where('courseId').equals(course.id).toArray();
  const concepts = await db.concepts.where('courseId').equals(course.id).toArray();
  let order = 0;
  for (const id of ids) {
    const unitLessons = lessons.filter((l) => l.unitId === id).sort((a, b) => a.order - b.order);
    for (const l of unitLessons) for (const cid of l.conceptsCovered) {
      const c = concepts.find((x) => x.id === cid);
      if (c) await db.concepts.update(c.id, { order: order++ });
    }
  }
}

export async function setDocImportance(docId: string, patch: Partial<Pick<SourceDoc, 'importance' | 'excluded'>>) {
  await db.docs.update(docId, patch);
}

export async function deleteCourse(courseId: string) {
  await db.transaction(
    'rw',
    [db.courses, db.docs, db.units, db.lessons, db.concepts, db.questions, db.attempts, db.schedules, db.misconceptions, db.tutor, db.sessions],
    async () => {
      await db.courses.delete(courseId);
      for (const t of [db.docs, db.units, db.lessons, db.concepts, db.questions, db.attempts, db.schedules, db.misconceptions, db.tutor, db.sessions]) {
        await (t as typeof db.docs).where('courseId').equals(courseId).delete();
      }
    },
  );
}

export async function deleteAllData() {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear();
  });
  try {
    localStorage.removeItem('jogger.theme');
  } catch {
    /* ignore */
  }
}

/** Replaces the unit/lesson structure of a draft course (concepts and their progress are kept). */
export async function applyCurriculum(courseId: string, plan: { title: string; description: string; lessons: { title: string; conceptIds: string[] }[] }[]) {
  const course = await db.courses.get(courseId);
  if (!course) throw new Error('Course not found');
  if (course.status !== 'draft') throw new Error('The structure can only be replaced before you start the course.');
  const concepts = await db.concepts.where('courseId').equals(courseId).toArray();
  const known = new Set(concepts.map((c) => c.id));
  const placed = new Set<string>();
  const units: Unit[] = [];
  const lessons: Lesson[] = [];
  const updates = new Map<string, { unitId: string; lessonId: string; order: number }>();
  let order = 0;
  const addLessonTo = (unit: Unit, title: string, ids: string[]) => {
    const valid = ids.filter((id) => known.has(id) && !placed.has(id));
    if (!valid.length) return;
    const lessonId = uid('l');
    valid.forEach((id) => {
      placed.add(id);
      updates.set(id, { unitId: unit.id, lessonId, order: order++ });
    });
    lessons.push({ id: lessonId, courseId, unitId: unit.id, title, content: '', conceptsCovered: valid, estimatedDuration: lessonMinutes(valid.length), order: unit.lessonIds.length, kind: 'standard', timesCompleted: 0 });
    unit.lessonIds.push(lessonId);
    unit.conceptIds.push(...valid);
  };
  for (const pu of plan) {
    const unit: Unit = { id: uid('u'), courseId, title: pu.title, description: pu.description, lessonIds: [], conceptIds: [], order: units.length };
    for (const pl of pu.lessons) addLessonTo(unit, pl.title, pl.conceptIds);
    if (unit.lessonIds.length) units.push(unit);
  }
  const leftover = concepts.filter((c) => !placed.has(c.id)).map((c) => c.id);
  if (leftover.length) {
    const unit: Unit = { id: uid('u'), courseId, title: 'More topics', description: 'Concepts the new structure did not place.', lessonIds: [], conceptIds: [], order: units.length };
    for (let i = 0; i < leftover.length; i += 4) addLessonTo(unit, `More topics (${i / 4 + 1})`, leftover.slice(i, i + 4));
    units.push(unit);
  }
  if (!units.length) throw new Error('The proposed structure had no lessons.');
  await db.transaction('rw', [db.units, db.lessons, db.concepts, db.courses], async () => {
    await db.units.where('courseId').equals(courseId).delete();
    await db.lessons.where('courseId').equals(courseId).delete();
    await db.units.bulkPut(units);
    await db.lessons.bulkPut(lessons);
    for (const [id, u] of updates) await db.concepts.update(id, u);
    await db.courses.update(courseId, { unitIds: units.map((u) => u.id), updatedAt: Date.now() });
  });
}

export async function saveAiQuestions(questions: Question[]) {
  await db.questions.bulkPut(questions.map((q) => ({ ...q, origin: 'ai' as const })));
}
