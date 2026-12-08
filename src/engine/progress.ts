/**
 * The one place where learning events change stored progress. Each function
 * runs in a single IndexedDB transaction so progress is never half-saved.
 */
import { db, getDay, getProfile } from '../db/db';
import type { ActivityDay, Attempt, Concept, GradedBy, Misconception, PlayerProfile, Question, StudyMode } from '../db/types';
import { RECALL_TYPES } from '../db/types';
import { DAY, dayKey, uid } from '../lib/util';
import { ACHIEVEMENTS, XP, answerXp, levelFor, newAchievements, questsFor, recordStudyDay } from './game';
import { computeMastery, STATE_RANK } from './mastery';
import { isRecurring, observeAttempt } from './misconceptions';
import { gradeFromAttempt, newSchedule, updateSchedule } from './scheduler';

export interface Reward {
  xp: number;
  reasons: string[];
  levelUp?: { level: number; name: string };
  achievements: { id: string; title: string }[];
  questsCompleted: string[];
  earnedFreeze?: boolean;
  usedFreezes?: number;
}

function emptyReward(): Reward {
  return { xp: 0, reasons: [], achievements: [], questsCompleted: [] };
}

const TABLES = () => [db.attempts, db.schedules, db.concepts, db.misconceptions, db.profile, db.activity, db.xpEvents, db.courses, db.lessons, db.units, db.sessions];

/** Adds XP, keeps the streak, checks quests and achievements. Call inside a transaction. */
async function award(reward: Reward, amount: number, reason: string, now: number, courseId?: string, conceptId?: string) {
  if (amount <= 0) return;
  reward.xp += amount;
  reward.reasons.push(`+${amount} XP ${reason}`);
  await db.xpEvents.add({ id: uid('xp'), timestamp: now, amount, reason, ...(courseId ? { courseId } : {}), ...(conceptId ? { conceptId } : {}) });
  const p = await getProfile();
  const before = levelFor(p.xp);
  const after = levelFor(p.xp + amount);
  await db.profile.put({ ...p, xp: p.xp + amount, level: after.level });
  if (after.level > before.level) reward.levelUp = { level: after.level, name: after.name };
  const day = await getDay(dayKey(now));
  await db.activity.put({ ...day, xp: day.xp + amount });
}

async function bumpDay(now: number, patch: (d: ActivityDay) => Partial<ActivityDay>) {
  const day = await getDay(dayKey(now));
  await db.activity.put({ ...day, ...patch(day) });
}

/** Marks today as a study day (streak) once per day. */
async function markStudied(reward: Reward, now: number) {
  const p = await getProfile();
  const res = recordStudyDay(p, dayKey(now));
  if (res.profile.lastStudyDate !== p.lastStudyDate || res.profile.currentStreak !== p.currentStreak) {
    await db.profile.put(res.profile);
    if (res.earnedFreeze) reward.earnedFreeze = true;
    if (res.usedFreezes) reward.usedFreezes = res.usedFreezes;
  }
}

async function checkQuests(reward: Reward, now: number) {
  const date = dayKey(now);
  const quests = questsFor(date);
  let day = await getDay(date);
  for (const q of quests) {
    if (day.questsDone.includes(q.id) || q.progress(day) < q.target) continue;
    day = { ...day, questsDone: [...day.questsDone, q.id] };
    await db.activity.put(day);
    reward.questsCompleted.push(q.title);
    await award(reward, XP.questBonus, `quest: ${q.title}`, now);
    day = await getDay(date);
    if (quests.every((x) => day.questsDone.includes(x.id)) && !day.questsDone.includes('all')) {
      day = { ...day, questsDone: [...day.questsDone, 'all'] };
      await db.activity.put(day);
      await award(reward, XP.allQuestsBonus, 'for all three Daily Run quests', now);
      day = await getDay(date);
    }
  }
}

export async function achievementStats(now = Date.now()) {
  const [profile, courses, lessons, days, concepts, miscs] = await Promise.all([
    getProfile(),
    db.courses.count(),
    db.lessons.toArray(),
    db.activity.toArray(),
    db.concepts.toArray(),
    db.misconceptions.toArray(),
  ]);
  const sum = (f: (d: ActivityDay) => number) => days.reduce((s, d) => s + f(d), 0);
  const units = await db.units.toArray();
  const recallAttempts = await db.attempts.filter((a) => a.correctness >= 0.99 && RECALL_TYPES.has(a.type)).toArray();
  // A correct recall 14+ days after the previous attempt on that concept.
  let longIntervalRecall = false;
  const byConcept = new Map<string, number[]>();
  for (const a of await db.attempts.orderBy('timestamp').toArray()) {
    const prev = byConcept.get(a.conceptId);
    if (prev && a.correctness >= 0.99 && RECALL_TYPES.has(a.type) && a.timestamp - prev[prev.length - 1] >= 14 * DAY) longIntervalRecall = true;
    byConcept.set(a.conceptId, [...(prev ?? []), a.timestamp]);
  }
  void now;
  return {
    lessonsCompleted: lessons.filter((l) => l.timesCompleted > 0).length,
    coursesCreated: courses,
    recallCorrect: recallAttempts.length,
    comebacks: sum((d) => d.comebacks),
    perfectBoss: units.some((u) => u.bestBossScore === 1),
    bossesPassed: units.filter((u) => u.bossPassedAt).length,
    streak: profile.currentStreak,
    longIntervalRecall,
    misconceptionsFixed: miscs.filter((m) => m.status === 'resolved' && m.count >= 2).length,
    totalXp: profile.xp,
    masteredConcepts: concepts.filter((c) => c.masteryState === 'mastered').length,
    focusSessions: sum((d) => d.focusSessions),
  };
}

async function checkAchievements(reward: Reward, now: number) {
  const stats = await achievementStats(now);
  const p = await getProfile();
  const fresh = newAchievements(stats, p.achievements);
  if (!fresh.length) return;
  await db.profile.put({ ...p, achievements: [...p.achievements, ...fresh.map((id) => ({ id, unlockedAt: now }))] });
  for (const id of fresh) reward.achievements.push({ id, title: ACHIEVEMENTS.find((a) => a.id === id)!.title });
}

/** Recomputes the cached mastery state for one concept. */
export async function refreshMastery(conceptId: string, now = Date.now()): Promise<Concept | undefined> {
  const c = await db.concepts.get(conceptId);
  if (!c) return undefined;
  const attempts = await db.attempts.where('conceptId').equals(conceptId).toArray();
  const schedule = await db.schedules.get(conceptId);
  const m = computeMastery(attempts, { introduced: !!c.introducedAt, ...(schedule ? { schedule } : {}), now });
  if (m.state !== c.masteryState || m.score !== c.masteryScore) {
    await db.concepts.update(conceptId, { masteryState: m.state, masteryScore: m.score });
  }
  return { ...c, masteryState: m.state, masteryScore: m.score };
}

export interface AnswerInput {
  question: Question;
  response: string;
  correctness: number;
  confidence: 1 | 2 | 3;
  hintsUsed: number;
  responseTime: number;
  gradedBy: GradedBy;
  mode: StudyMode;
  sessionId: string;
  confusedWithConceptId?: string;
  now?: number;
}

export interface AnswerOutcome {
  attempt: Attempt;
  reward: Reward;
  concept?: Concept;
  previousState?: Concept['masteryState'];
  comeback: boolean;
  newMisconception?: Misconception;
  resolvedMisconceptions: Misconception[];
}

export async function recordAnswer(input: AnswerInput): Promise<AnswerOutcome> {
  const now = input.now ?? Date.now();
  const q = input.question;
  const attempt: Attempt = {
    id: uid('a'),
    questionId: q.id,
    conceptId: q.conceptId,
    courseId: q.courseId,
    type: q.type,
    difficulty: q.difficulty,
    timestamp: now,
    response: input.response.slice(0, 4000),
    correctness: Math.max(0, Math.min(1, input.correctness)),
    confidence: input.confidence,
    hintsUsed: input.hintsUsed,
    responseTime: Math.max(0, Math.round(input.responseTime)),
    gradedBy: input.gradedBy,
    mode: input.mode,
    sessionId: input.sessionId,
    ...(input.confusedWithConceptId ? { confusedWithConceptId: input.confusedWithConceptId } : {}),
  };
  const reward = emptyReward();
  let comeback = false;
  let newMisconception: Misconception | undefined;
  let resolved: Misconception[] = [];
  let concept: Concept | undefined;
  let previousState: Concept['masteryState'] | undefined;

  await db.transaction('rw', TABLES(), async () => {
    const prior = await db.attempts.where('conceptId').equals(q.conceptId).toArray();
    const before = await db.concepts.get(q.conceptId);
    previousState = before?.masteryState;
    await db.attempts.add(attempt);

    // Schedule
    const sched = (await db.schedules.get(q.conceptId)) ?? newSchedule(q.conceptId, q.courseId, now);
    await db.schedules.put(updateSchedule(sched, gradeFromAttempt(attempt), q.type, now));

    // Introduced by practice even without a lesson.
    if (before && !before.introducedAt) await db.concepts.update(q.conceptId, { introducedAt: now });
    concept = await refreshMastery(q.conceptId, now);

    // Comeback: correct after the previous attempt on this concept was wrong.
    const last = prior.sort((a, b) => b.timestamp - a.timestamp)[0];
    if (attempt.correctness >= 0.99 && last && last.correctness < 0.5) comeback = true;

    // Misconceptions
    const miscs = await db.misconceptions.where('conceptId').equals(q.conceptId).toArray();
    const titles = new Map((await db.concepts.where('courseId').equals(q.courseId).toArray()).map((c) => [c.id, c.title]));
    const upd = observeAttempt(miscs, attempt, (id) => titles.get(id) ?? 'another concept');
    if (upd.upserts.length) await db.misconceptions.bulkPut(upd.upserts);
    newMisconception = upd.becameRecurring[0];
    resolved = upd.resolved;
    if (newMisconception) {
      // Recurring mistake: bring the concept back soon.
      const s = await db.schedules.get(q.conceptId);
      if (s) await db.schedules.put({ ...s, nextReviewAt: Math.min(s.nextReviewAt, now + 10 * 60_000) });
    }

    // Activity counters
    const recall = RECALL_TYPES.has(q.type);
    const ok = attempt.correctness >= 0.99;
    const isReview = input.mode === 'review' || (input.mode === 'focus' && sched.repetitionCount > 0);
    await bumpDay(now, (d) => ({
      attempts: d.attempts + 1,
      correct: d.correct + (ok ? 1 : 0),
      recallAttempts: d.recallAttempts + (recall ? 1 : 0),
      recallCorrect: d.recallCorrect + (recall && ok ? 1 : 0),
      reviews: d.reviews + (isReview ? 1 : 0),
      comebacks: d.comebacks + (comeback ? 1 : 0),
      studyMs: d.studyMs + Math.min(attempt.responseTime, 5 * 60_000),
    }));

    // XP (anti-farming: at most three rewarded answers per concept per day; boss XP is awarded at the end).
    if (input.mode !== 'boss') {
      const today = dayKey(now);
      const rewardedToday = (await db.xpEvents.where('timestamp').aboveOrEqual(new Date(today).getTime() - DAY).toArray()).filter(
        (e) => e.conceptId === q.conceptId && dayKey(e.timestamp) === today,
      ).length;
      await award(reward, answerXp({ correct: ok, difficulty: q.difficulty, recall, hintsUsed: input.hintsUsed, rewardedToday }), 'correct answer', now, q.courseId, q.conceptId);
    }
    for (const m of resolved) await award(reward, XP.misconceptionFixed, `fixed: ${m.description}`, now, q.courseId);

    await markStudied(reward, now);
    await db.courses.update(q.courseId, { lastStudiedAt: now, status: 'active' });
    await checkQuests(reward, now);
    await checkAchievements(reward, now);
  });

  return { attempt, reward, ...(concept ? { concept } : {}), ...(previousState ? { previousState } : {}), comeback, ...(newMisconception ? { newMisconception } : {}), resolvedMisconceptions: resolved };
}

/** Lesson finished: concepts become Introduced, XP for the first completion. */
export async function completeLesson(lessonId: string, now = Date.now()): Promise<Reward> {
  const reward = emptyReward();
  await db.transaction('rw', TABLES(), async () => {
    const l = await db.lessons.get(lessonId);
    if (!l) throw new Error('Lesson not found');
    const first = l.timesCompleted === 0;
    await db.lessons.update(lessonId, { timesCompleted: l.timesCompleted + 1, completedAt: l.completedAt ?? now });
    for (const cid of l.conceptsCovered) {
      const c = await db.concepts.get(cid);
      if (c && !c.introducedAt) await db.concepts.update(cid, { introducedAt: now });
      if (!(await db.schedules.get(cid))) {
        // First review tomorrow.
        await db.schedules.put({ ...newSchedule(cid, l.courseId, now), nextReviewAt: now + DAY });
      }
      await refreshMastery(cid, now);
    }
    if (first) await bumpDay(now, (d) => ({ lessons: d.lessons + 1 }));
    await award(reward, first ? XP.lessonComplete : XP.lessonRepeat, first ? `lesson complete: ${l.title}` : 'lesson replay', now, l.courseId);
    if (l.kind === 'remedial') await db.misconceptions.where('conceptId').anyOf(l.conceptsCovered).modify((m) => {
      if (m.status === 'active') m.remediatedAt = now;
    });
    await markStudied(reward, now);
    await db.courses.update(l.courseId, { lastStudiedAt: now, status: 'active' });
    await checkQuests(reward, now);
    await checkAchievements(reward, now);
  });
  return reward;
}

/** Fix-it lesson done for a misconception (does not need a stored lesson). */
export async function markRemediated(misconceptionId: string, now = Date.now()) {
  await db.misconceptions.update(misconceptionId, { remediatedAt: now });
}

export interface SessionSummary {
  sessionId: string;
  mode: StudyMode;
  courseId?: string;
  startedAt: number;
  attempts: number;
  correct: number;
  unitId?: string;
  score?: number; // boss: fraction correct
}

export const BOSS_PASS = 0.8;

export async function finishSession(s: SessionSummary, now = Date.now()): Promise<Reward & { passed?: boolean; personalBest?: boolean }> {
  const reward: Reward & { passed?: boolean; personalBest?: boolean } = emptyReward();
  await db.transaction('rw', TABLES(), async () => {
    await db.sessions.put({ id: s.sessionId, ...(s.courseId ? { courseId: s.courseId } : {}), mode: s.mode, startedAt: s.startedAt, endedAt: now, attempts: s.attempts, correct: s.correct });
    if (s.mode === 'review' && s.attempts >= 5) await award(reward, XP.reviewSession, 'review session complete', now, s.courseId);
    if (s.mode === 'focus' && s.attempts >= 5) {
      await award(reward, XP.focusSession, 'focus session complete', now, s.courseId);
      await bumpDay(now, (d) => ({ focusSessions: d.focusSessions + 1 }));
    }
    if (s.mode === 'boss' && s.unitId) {
      const u = await db.units.get(s.unitId);
      const score = s.score ?? 0;
      if (u) {
        const passed = score >= BOSS_PASS;
        reward.passed = passed;
        reward.personalBest = u.bestBossScore !== undefined && score > u.bestBossScore;
        await db.units.update(u.id, {
          bestBossScore: Math.max(u.bestBossScore ?? 0, score),
          ...(passed && !u.bossPassedAt ? { bossPassedAt: now } : {}),
        });
        if (passed) {
          await award(reward, u.bossPassedAt ? Math.round(XP.bossBattle / 5) : XP.bossBattle, u.bossPassedAt ? 'boss rematch' : `boss defeated: ${u.title}`, now, s.courseId);
          await bumpDay(now, (d) => ({ bossesPassed: d.bossesPassed + 1 }));
        }
      }
    }
    await checkQuests(reward, now);
    await checkAchievements(reward, now);
  });
  return reward;
}

/** Called when a course is first built. */
export async function onCourseCreated(now = Date.now()): Promise<Reward> {
  const reward = emptyReward();
  await db.transaction('rw', TABLES(), async () => {
    await checkAchievements(reward, now);
  });
  return reward;
}

export async function recordStudyTime(ms: number, now = Date.now()) {
  if (ms <= 0) return;
  await bumpDay(now, (d) => ({ studyMs: d.studyMs + Math.min(ms, 2 * 60 * 60_000) }));
}

/** Recompute mastery for every concept (states like Needs Review depend on the clock). */
export async function refreshAllMastery(courseId?: string, now = Date.now()) {
  const concepts = courseId ? await db.concepts.where('courseId').equals(courseId).toArray() : await db.concepts.toArray();
  const attempts = courseId ? await db.attempts.where('courseId').equals(courseId).toArray() : await db.attempts.toArray();
  const schedules = new Map((await db.schedules.toArray()).map((s) => [s.conceptId, s]));
  const byConcept = new Map<string, Attempt[]>();
  for (const a of attempts) byConcept.set(a.conceptId, [...(byConcept.get(a.conceptId) ?? []), a]);
  const changed: Concept[] = [];
  for (const c of concepts) {
    const s = schedules.get(c.id);
    const m = computeMastery(byConcept.get(c.id) ?? [], { introduced: !!c.introducedAt, ...(s ? { schedule: s } : {}), now });
    if (m.state !== c.masteryState || m.score !== c.masteryScore) changed.push({ ...c, masteryState: m.state, masteryScore: m.score });
  }
  if (changed.length) await db.concepts.bulkPut(changed);
}

export function recurringMisconceptions(miscs: Misconception[]): Misconception[] {
  return miscs.filter(isRecurring);
}

export function improved(prev: Concept['masteryState'] | undefined, next: Concept['masteryState'] | undefined): boolean {
  if (!prev || !next) return false;
  return STATE_RANK[next] > STATE_RANK[prev] && STATE_RANK[next] >= STATE_RANK.reliable;
}

export type { PlayerProfile };
