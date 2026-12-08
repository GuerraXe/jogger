import Dexie, { type EntityTable } from 'dexie';
import type {
  ActivityDay,
  AiUsageEntry,
  AppSettings,
  Attempt,
  Concept,
  Course,
  Lesson,
  Misconception,
  PlayerProfile,
  Question,
  ReviewSchedule,
  SourceDoc,
  StudySession,
  TutorMessage,
  Unit,
  XpEvent,
} from './types';

/**
 * Local-first database. Every schema change gets a new version() block with an
 * upgrade() function when existing rows need rewriting; never edit an old block.
 */
export const DB_NAME = 'jogger';
export const SCHEMA_VERSION = 2;

export class JoggerDB extends Dexie {
  courses!: EntityTable<Course, 'id'>;
  docs!: EntityTable<SourceDoc, 'id'>;
  units!: EntityTable<Unit, 'id'>;
  lessons!: EntityTable<Lesson, 'id'>;
  concepts!: EntityTable<Concept, 'id'>;
  questions!: EntityTable<Question, 'id'>;
  attempts!: EntityTable<Attempt, 'id'>;
  schedules!: EntityTable<ReviewSchedule, 'conceptId'>;
  misconceptions!: EntityTable<Misconception, 'id'>;
  profile!: EntityTable<PlayerProfile, 'id'>;
  activity!: EntityTable<ActivityDay, 'date'>;
  xpEvents!: EntityTable<XpEvent, 'id'>;
  sessions!: EntityTable<StudySession, 'id'>;
  settings!: EntityTable<AppSettings, 'id'>;
  aiUsage!: EntityTable<AiUsageEntry, 'id'>;
  tutor!: EntityTable<TutorMessage, 'id'>;

  constructor(name = DB_NAME) {
    super(name);
    this.version(1).stores({
      courses: 'id, updatedAt',
      docs: 'id, courseId',
      units: 'id, courseId, order',
      lessons: 'id, courseId, unitId, order',
      concepts: 'id, courseId, unitId, lessonId',
      questions: 'id, courseId, conceptId, type',
      attempts: 'id, courseId, conceptId, questionId, timestamp, sessionId',
      schedules: 'conceptId, courseId, nextReviewAt',
      misconceptions: 'id, courseId, conceptId, status',
      profile: 'id',
      activity: 'date',
      xpEvents: 'id, timestamp, courseId',
      sessions: 'id, courseId, startedAt',
      settings: 'id',
    });
    // v2: AI usage log and tutor conversations; backfill new course fields.
    this.version(2)
      .stores({
        aiUsage: 'id, timestamp',
        tutor: 'id, courseId, timestamp',
      })
      .upgrade(async (tx) => {
        await tx
          .table('courses')
          .toCollection()
          .modify((c: Partial<Course>) => {
            if (c.aiConsent === undefined) c.aiConsent = false;
            if (c.unlockAll === undefined) c.unlockAll = false;
            if (!c.color) c.color = '#079FF0';
          });
      });
  }
}

export let db = new JoggerDB();

/** Tests use a fresh database per case. */
export function useDatabase(name: string): JoggerDB {
  db.close();
  db = new JoggerDB(name);
  return db;
}

export const ALL_TABLES = [
  'courses',
  'docs',
  'units',
  'lessons',
  'concepts',
  'questions',
  'attempts',
  'schedules',
  'misconceptions',
  'profile',
  'activity',
  'xpEvents',
  'sessions',
  'settings',
  'aiUsage',
  'tutor',
] as const;

export type TableName = (typeof ALL_TABLES)[number];

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'settings',
  theme: 'system',
  aiEnabled: false,
  aiEndpoint: '',
  aiProvider: 'anthropic',
  aiModel: '',
  aiAccessCode: '',
  tutorStyle: 'patient',
  reminders: false,
  reminderTime: '19:00',
  reducedMotion: false,
  maxFileMb: 25,
};

export const DEFAULT_PROFILE: PlayerProfile = {
  id: 'me',
  name: '',
  xp: 0,
  level: 1,
  currentStreak: 0,
  longestStreak: 0,
  achievements: [],
  dailyGoal: 50,
  freezes: 0,
  frozenDates: [],
  accent: 'blue',
  onboarded: false,
};

export async function getSettings(): Promise<AppSettings> {
  return { ...DEFAULT_SETTINGS, ...((await db.settings.get('settings')) ?? {}) };
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = { ...(await getSettings()), ...patch, id: 'settings' as const };
  await db.settings.put(next);
  return next;
}

export async function getProfile(): Promise<PlayerProfile> {
  return { ...DEFAULT_PROFILE, ...((await db.profile.get('me')) ?? {}) };
}

export function emptyDay(date: string): ActivityDay {
  return {
    date,
    xp: 0,
    studyMs: 0,
    attempts: 0,
    correct: 0,
    recallAttempts: 0,
    recallCorrect: 0,
    reviews: 0,
    lessons: 0,
    focusSessions: 0,
    bossesPassed: 0,
    comebacks: 0,
    questsDone: [],
  };
}

export async function getDay(date: string): Promise<ActivityDay> {
  return { ...emptyDay(date), ...((await db.activity.get(date)) ?? {}) };
}
