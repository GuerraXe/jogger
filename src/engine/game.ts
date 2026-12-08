/** Gamification rules: XP, levels, streaks, Daily Run quests and achievements. Pure functions. */
import type { ActivityDay, PlayerProfile } from '../db/types';
import { addDays, daysBetween, hashString, rng, shuffle } from '../lib/util';

// ------------------------------------------------------------------ XP

export const XP = {
  lessonComplete: 20,
  lessonRepeat: 5,
  answerEasy: 2,
  answerMedium: 5,
  hardRecall: 15,
  reviewSession: 25,
  bossBattle: 50,
  misconceptionFixed: 30,
  questBonus: 20,
  allQuestsBonus: 25,
  focusSession: 15,
} as const;

/** Per-answer XP. Repeating the same concept the same day earns nothing after 3 rewarded answers. */
export function answerXp(opts: { correct: boolean; difficulty: 1 | 2 | 3; recall: boolean; hintsUsed: number; rewardedToday: number }): number {
  if (!opts.correct || opts.rewardedToday >= 3) return 0;
  let xp: number = opts.difficulty === 1 ? XP.answerEasy : XP.answerMedium;
  if (opts.recall && opts.difficulty >= 3) xp = XP.hardRecall;
  if (opts.hintsUsed > 0) xp = Math.floor(xp / 2);
  return xp;
}

// ------------------------------------------------------------------ levels

export const LEVELS = [
  { name: 'Beginner', xp: 0, reward: 'Blue accent' },
  { name: 'Apprentice', xp: 250, reward: 'Teal accent' },
  { name: 'Scholar', xp: 1000, reward: 'Violet accent' },
  { name: 'Specialist', xp: 2500, reward: 'Coral accent' },
  { name: 'Expert', xp: 5000, reward: 'Gold accent' },
  { name: 'Master', xp: 10000, reward: 'Midnight accent and Master badge' },
] as const;

export const ACCENTS: { id: string; name: string; color: string; level: number }[] = [
  { id: 'blue', name: 'Blue', color: '#079FF0', level: 1 },
  { id: 'teal', name: 'Teal', color: '#16C79A', level: 2 },
  { id: 'violet', name: 'Violet', color: '#8B5CF6', level: 3 },
  { id: 'coral', name: 'Coral', color: '#FF6B4A', level: 4 },
  { id: 'gold', name: 'Gold', color: '#FFB020', level: 5 },
  { id: 'midnight', name: 'Midnight', color: '#3B4759', level: 6 },
];

export function levelFor(xp: number): { level: number; name: string; current: number; next?: number; progress: number } {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].xp) i++;
  const current = LEVELS[i].xp;
  const next = LEVELS[i + 1]?.xp;
  return { level: i + 1, name: LEVELS[i].name, current, next, progress: next ? (xp - current) / (next - current) : 1 };
}

// ------------------------------------------------------------------ streaks

export const MAX_FREEZES = 2;

/**
 * Called when the learner studies on `today`. Missed days are covered by streak
 * freezes when available; otherwise the streak restarts at 1. Nothing else is lost.
 * A freeze is earned for every 7 consecutive days (max 2 held).
 */
export function recordStudyDay(p: PlayerProfile, today: string): { profile: PlayerProfile; usedFreezes: number; earnedFreeze: boolean; broke: boolean } {
  const next = { ...p, frozenDates: [...p.frozenDates] };
  let usedFreezes = 0;
  let broke = false;
  if (p.lastStudyDate === today) return { profile: next, usedFreezes, earnedFreeze: false, broke };
  if (!p.lastStudyDate) next.currentStreak = 1;
  else {
    const gap = daysBetween(p.lastStudyDate, today);
    if (gap <= 0) return { profile: next, usedFreezes, earnedFreeze: false, broke };
    const missed = gap - 1;
    if (missed === 0) next.currentStreak = p.currentStreak + 1;
    else if (missed <= p.freezes) {
      usedFreezes = missed;
      next.freezes = p.freezes - missed;
      for (let i = 1; i <= missed; i++) next.frozenDates.push(addDays(p.lastStudyDate, i));
      next.currentStreak = p.currentStreak + 1;
    } else {
      next.currentStreak = 1;
      broke = p.currentStreak > 0;
    }
  }
  next.lastStudyDate = today;
  next.longestStreak = Math.max(next.longestStreak, next.currentStreak);
  let earnedFreeze = false;
  if (next.currentStreak > 0 && next.currentStreak % 7 === 0 && next.freezes < MAX_FREEZES) {
    next.freezes += 1;
    earnedFreeze = true;
  }
  return { profile: next, usedFreezes, earnedFreeze, broke };
}

/** The streak as it stands today (a gap that freezes can't cover shows 0, without changing stored data). */
export function displayedStreak(p: PlayerProfile, today: string): number {
  if (!p.lastStudyDate) return 0;
  const gap = daysBetween(p.lastStudyDate, today);
  if (gap <= 1) return p.currentStreak;
  return gap - 1 <= p.freezes ? p.currentStreak : 0;
}

// ------------------------------------------------------------------ quests

export interface QuestDef {
  id: string;
  title: string;
  target: number;
  progress: (d: ActivityDay) => number;
}

const QUEST_POOL: QuestDef[] = [
  { id: 'review15', title: 'Review 15 concepts', target: 15, progress: (d) => d.reviews },
  { id: 'review8', title: 'Review 8 concepts', target: 8, progress: (d) => d.reviews },
  { id: 'lessons2', title: 'Complete 2 new lessons', target: 2, progress: (d) => d.lessons },
  { id: 'lesson1', title: 'Complete a lesson', target: 1, progress: (d) => d.lessons },
  { id: 'comeback5', title: 'Get 5 previously missed questions right', target: 5, progress: (d) => d.comebacks },
  { id: 'comeback3', title: 'Get 3 previously missed questions right', target: 3, progress: (d) => d.comebacks },
  { id: 'focus1', title: 'Finish one Sprint or Long Run', target: 1, progress: (d) => d.focusSessions },
  { id: 'recall10', title: 'Answer 10 recall questions correctly', target: 10, progress: (d) => d.recallCorrect },
  { id: 'correct20', title: 'Answer 20 questions correctly', target: 20, progress: (d) => d.correct },
];

/** Three quests per day, chosen deterministically from the date. */
export function questsFor(date: string): QuestDef[] {
  const rand = rng(hashString('quests:' + date));
  const picked: QuestDef[] = [];
  const families = new Set<string>();
  for (const q of shuffle(QUEST_POOL, rand)) {
    const fam = q.id.replace(/\d+$/, '');
    if (families.has(fam)) continue;
    families.add(fam);
    picked.push(q);
    if (picked.length === 3) break;
  }
  return picked;
}

// ------------------------------------------------------------------ achievements

export interface AchievementStats {
  lessonsCompleted: number;
  coursesCreated: number;
  recallCorrect: number;
  comebacks: number;
  perfectBoss: boolean;
  bossesPassed: number;
  streak: number;
  longIntervalRecall: boolean;
  misconceptionsFixed: number;
  totalXp: number;
  masteredConcepts: number;
  focusSessions: number;
}

export const ACHIEVEMENTS: { id: string; title: string; description: string; test: (s: AchievementStats) => boolean }[] = [
  { id: 'first-steps', title: 'First Steps', description: 'Complete your first lesson.', test: (s) => s.lessonsCompleted >= 1 },
  { id: 'bookworm', title: 'Bookworm', description: 'Build your first course.', test: (s) => s.coursesCreated >= 1 },
  { id: 'recall-machine', title: 'Recall Machine', description: 'Answer 50 recall questions correctly.', test: (s) => s.recallCorrect >= 50 },
  { id: 'comeback', title: 'Comeback', description: 'Get right a concept you previously missed.', test: (s) => s.comebacks >= 1 },
  { id: 'perfectionist', title: 'Perfectionist', description: 'Finish a boss battle without a mistake.', test: (s) => s.perfectBoss },
  { id: 'consistency', title: 'Consistency', description: 'Keep a 7-day Daily Run streak.', test: (s) => s.streak >= 7 },
  { id: 'knowledge-keeper', title: 'Knowledge Keeper', description: 'Recall a concept correctly after 14+ days.', test: (s) => s.longIntervalRecall },
  { id: 'myth-buster', title: 'Myth Buster', description: 'Fix a recurring misconception.', test: (s) => s.misconceptionsFixed >= 1 },
  { id: 'milestone', title: 'Milestone', description: 'Pass your first boss battle.', test: (s) => s.bossesPassed >= 1 },
  { id: 'long-runner', title: 'Long Runner', description: 'Finish 5 Sprints or Long Runs.', test: (s) => s.focusSessions >= 5 },
  { id: 'first-mastery', title: 'Personal Best', description: 'Master your first concept.', test: (s) => s.masteredConcepts >= 1 },
  { id: 'xp-1000', title: 'Scholar Pace', description: 'Earn 1,000 XP.', test: (s) => s.totalXp >= 1000 },
];

export function newAchievements(stats: AchievementStats, have: { id: string }[]): string[] {
  const owned = new Set(have.map((a) => a.id));
  return ACHIEVEMENTS.filter((a) => !owned.has(a.id) && a.test(stats)).map((a) => a.id);
}
