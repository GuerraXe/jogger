/** End-to-end learning loop against a real (fake-indexeddb) database. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { db, getDay, getProfile, useDatabase } from '../db/db';
import { createCourseFromDocs, loadCourse, updateConcept, moveConcept, reanalyzeCourse, setDocImportance, deleteCourse, addConcept, createManualCourse } from '../db/repo';
import { exportAll, importData } from '../db/backup';
import { extractMarkdown } from '../ingest/extract/plain';
import { DAY, MINUTE, dayKey, rng } from '../lib/util';
import { grade } from './grading';
import { BOSS_PASS, completeLesson, finishSession, recordAnswer, refreshAllMastery } from './progress';
import { buildSession } from './selection';

const md = readFileSync(resolve(process.cwd(), 'samples/linear-algebra-notes.md'), 'utf8');
let n = 0;

async function makeCourse() {
  const { blocks } = extractMarkdown(md);
  return createCourseFromDocs([{ id: 'doc1', name: 'linear-algebra-notes.md', kind: 'md', size: md.length, blocks, warnings: [] }]);
}

async function input(courseId: string, now: number) {
  const b = (await loadCourse(courseId))!;
  return {
    concepts: b.concepts,
    questions: b.questions,
    schedules: new Map((await db.schedules.toArray()).map((s) => [s.conceptId, s])),
    attempts: await db.attempts.toArray(),
    misconceptions: await db.misconceptions.toArray(),
    now,
    rand: rng(7),
  };
}

beforeEach(() => {
  useDatabase(`test-${++n}`);
});

describe('course creation and editing', () => {
  it('stores a draft course with units, lessons, concepts, questions and sources', async () => {
    const id = await makeCourse();
    const b = (await loadCourse(id))!;
    expect(b.course.status).toBe('draft');
    expect(b.units.map((u) => u.title)).toEqual(['Systems of Equations', 'Matrices', 'Vector Spaces']);
    expect(b.concepts.length).toBeGreaterThan(10);
    expect(b.questions.length).toBeGreaterThan(b.concepts.length * 5);
    expect(b.questions.some((q) => q.origin === 'source')).toBe(true);
    for (const l of b.lessons) expect(l.estimatedDuration).toBeGreaterThanOrEqual(3);
    expect(b.course.analysis.workloadMinutes).toBeGreaterThan(0);
  });

  it('edits rebuild questions; moving concepts updates lessons; exclusion removes questions', async () => {
    const id = await makeCourse();
    let b = (await loadCourse(id))!;
    const basis = b.concepts.find((c) => c.title === 'Basis')!;
    await updateConcept(basis.id, { title: 'Basis (vector space)' });
    b = (await loadCourse(id))!;
    expect(b.questions.find((q) => q.conceptId === basis.id && q.type === 'flashcard')!.prompt).toBe('Basis (vector space)');
    const target = b.lessons[0];
    await moveConcept(basis.id, target.id);
    b = (await loadCourse(id))!;
    expect(b.lessons[0].conceptsCovered).toContain(basis.id);
    expect(b.concepts.find((c) => c.id === basis.id)!.unitId).toBe(target.unitId);
    await updateConcept(basis.id, { excluded: true });
    expect(await db.questions.where('conceptId').equals(basis.id).count()).toBe(0);
  });

  it('re-analyses a draft when a document is excluded, and supports manual courses', async () => {
    const id = await makeCourse();
    await setDocImportance('doc1', { excluded: true });
    await reanalyzeCourse(id);
    const b = (await loadCourse(id))!;
    expect(b.concepts).toHaveLength(0);
    expect(b.course.analysis.problems.some((p) => p.severity === 'error')).toBe(true);

    const m = await createManualCourse('Biology');
    const mb = (await loadCourse(m))!;
    await addConcept(mb.lessons[0].id, { title: 'Mitosis', explanation: 'Mitosis is cell division that produces two identical cells.' });
    await addConcept(mb.lessons[0].id, { title: 'Meiosis', explanation: 'Meiosis is cell division that produces four sex cells.' });
    const after = (await loadCourse(m))!;
    expect(after.concepts).toHaveLength(2);
    expect(after.questions.filter((q) => q.type === 'short')).toHaveLength(2);
  });
});

describe('the learning loop', () => {
  it('lesson → answers → XP → mastery → misconception → review → boss → export', async () => {
    const id = await makeCourse();
    const t = new Date(2026, 2, 2, 9).getTime();
    const b = (await loadCourse(id))!;
    const lesson = b.lessons.find((l) => l.unitId === b.units[2].id)!; // Vector spaces: Span & independence
    const r1 = await completeLesson(lesson.id, t);
    expect(r1.xp).toBeGreaterThanOrEqual(20);
    expect((await getProfile()).currentStreak).toBe(1);
    const introduced = await db.concepts.bulkGet(lesson.conceptsCovered);
    expect(introduced.every((c) => c!.masteryState === 'introduced')).toBe(true);

    // Correct answer earns XP and moves the concept along.
    const span = b.concepts.find((c) => c.title === 'Span')!;
    const shortQ = b.questions.find((q) => q.conceptId === span.id && q.type === 'short')!;
    const g = grade(shortQ, 'span', b.concepts);
    const out = await recordAnswer({ question: shortQ, response: 'span', correctness: g.correctness, confidence: 2, hintsUsed: 0, responseTime: 4000, gradedBy: 'auto', mode: 'practice', sessionId: 's1', now: t + MINUTE });
    expect(out.reward.xp).toBeGreaterThan(0);
    expect(out.concept!.masteryState).not.toBe('introduced');

    // Repeatedly confusing Basis with Span becomes a recurring misconception.
    const basis = b.concepts.find((c) => c.title === 'Basis')!;
    const bq = b.questions.find((q) => q.conceptId === basis.id && q.type === 'short')!;
    let last;
    for (let i = 0; i < 2; i++) {
      const gr = grade(bq, 'Span', b.concepts);
      expect(gr.confusedWithConceptId).toBe(span.id);
      last = await recordAnswer({ question: bq, response: 'Span', correctness: 0, confidence: 2, hintsUsed: 0, responseTime: 3000, gradedBy: 'auto', mode: 'practice', sessionId: 's1', confusedWithConceptId: gr.confusedWithConceptId, now: t + (2 + i) * MINUTE });
    }
    expect(last!.newMisconception?.description).toBe('Confuses Basis with Span');
    expect(last!.reward.xp).toBe(0);

    // The missed concept is due again soon and shows up in review, in a different format.
    const later = t + 30 * MINUTE;
    const review = buildSession('review', await input(id, later));
    expect(review.map((q) => q.conceptId)).toContain(basis.id);
    const remedial = buildSession('remedial', await input(id, later), { conceptIds: [basis.id] });
    expect(remedial.every((q) => q.type !== 'short')).toBe(true);

    // Correct answers later fix the misconception (bonus XP) and count as a comeback.
    const other = remedial[0];
    const fix1 = await recordAnswer({ question: other, response: String(other.expectedAnswer), correctness: 1, confidence: 2, hintsUsed: 0, responseTime: 3000, gradedBy: 'auto', mode: 'review', sessionId: 's2', now: later });
    expect(fix1.comeback).toBe(true);
    const qs = b.questions.filter((q) => q.conceptId === basis.id && q.type !== other.type);
    await recordAnswer({ question: qs[0], response: 'x', correctness: 1, confidence: 2, hintsUsed: 0, responseTime: 3000, gradedBy: 'auto', mode: 'review', sessionId: 's2', now: later + MINUTE });
    const fix3 = await recordAnswer({ question: qs[1], response: 'x', correctness: 1, confidence: 2, hintsUsed: 0, responseTime: 3000, gradedBy: 'auto', mode: 'review', sessionId: 's2', now: later + 2 * MINUTE });
    expect(fix3.resolvedMisconceptions).toHaveLength(1);
    expect(fix3.reward.reasons.some((r) => r.includes('fixed'))).toBe(true);
    const day = await getDay(dayKey(t));
    expect(day.comebacks).toBeGreaterThanOrEqual(1);

    // Next day: the lesson's concepts are scheduled for review.
    await refreshAllMastery(id, t + DAY + MINUTE);
    const tomorrow = buildSession('review', await input(id, t + DAY + MINUTE));
    expect(tomorrow.length).toBeGreaterThan(0);

    // Boss battle pass unlocks (bossPassedAt) and awards XP.
    const boss = await finishSession({ sessionId: 'boss1', mode: 'boss', courseId: id, unitId: b.units[0].id, startedAt: t, attempts: 10, correct: 9, score: 0.9 }, t + DAY);
    expect(boss.passed).toBe(true);
    expect(0.9).toBeGreaterThanOrEqual(BOSS_PASS);
    expect((await db.units.get(b.units[0].id))!.bossPassedAt).toBeDefined();
    const ach = (await getProfile()).achievements.map((a) => a.id);
    expect(ach).toEqual(expect.arrayContaining(['first-steps', 'comeback', 'myth-buster', 'milestone']));

    // Export, wipe, import: everything comes back.
    const file = await exportAll();
    const attempts = await db.attempts.count();
    const xp = (await getProfile()).xp;
    useDatabase(`test-${++n}`);
    const res = await importData(JSON.stringify(file), 'replace');
    expect(res.rows).toBeGreaterThan(0);
    expect(await db.attempts.count()).toBe(attempts);
    expect((await getProfile()).xp).toBe(xp);
    await expect(importData('{"app":"other"}', 'merge')).rejects.toThrow(/not a Jogger export/);

    await deleteCourse(id);
    expect(await db.concepts.count()).toBe(0);
    expect(await db.attempts.count()).toBe(0);
  });

  it('does not award XP for farming the same concept', async () => {
    const id = await makeCourse();
    const b = (await loadCourse(id))!;
    const q = b.questions.find((x) => x.type === 'short')!;
    let total = 0;
    const t = new Date(2026, 2, 3, 9).getTime();
    for (let i = 0; i < 8; i++) {
      const r = await recordAnswer({ question: q, response: 'x', correctness: 1, confidence: 2, hintsUsed: 0, responseTime: 1000, gradedBy: 'auto', mode: 'practice', sessionId: 's', now: t + i * MINUTE });
      total += r.reward.reasons.filter((x) => x.includes('correct answer')).length;
    }
    expect(total).toBe(3);
  });
});
