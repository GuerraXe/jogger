/** Jogger domain model. Everything is stored locally in IndexedDB (see db.ts). */

export type DocKind = 'pdf' | 'docx' | 'pptx' | 'txt' | 'md';

/** Where a piece of knowledge came from. Kept through every generation stage. */
export interface SourceRef {
  docId: string;
  docName: string;
  /** Human-readable location, e.g. "p. 3", "slide 4", "§ Matrices". */
  location: string;
  page?: number;
  slide?: number;
  section?: string;
  excerpt?: string;
}

/** One structural block of extracted text. */
export interface Block {
  kind: 'heading' | 'para' | 'item';
  text: string;
  level?: number; // heading level (1 = top) or list indent level
  numbered?: boolean;
  page?: number;
  slide?: number;
  /** Terms the source itself emphasised (bold, **markdown**). */
  emphasis?: string[];
}

export interface Segment {
  id: string;
  docId: string;
  text: string;
  ref: SourceRef;
  headingPath: string[];
}

export type DocImportance = 'normal' | 'important' | 'irrelevant';

export interface SourceDoc {
  id: string;
  courseId: string;
  name: string;
  kind: DocKind;
  size: number;
  pageCount?: number;
  importance: DocImportance;
  excluded: boolean;
  warnings: string[];
  blocks: Block[];
  createdAt: number;
}

export type ConceptKind = 'definition' | 'term' | 'formula' | 'procedure';
export type ConceptFlag = 'objective' | 'repeated' | 'emphasized' | 'practice' | 'bridge' | 'foundation';

export type MasteryState = 'unseen' | 'introduced' | 'learning' | 'developing' | 'reliable' | 'mastered' | 'needs-review';

export interface Concept {
  id: string;
  courseId: string;
  unitId: string;
  lessonId: string;
  title: string;
  explanation: string;
  kind: ConceptKind;
  difficulty: 1 | 2 | 3;
  prerequisites: string[];
  related: string[];
  sourceReferences: SourceRef[];
  importance: number;
  flags: ConceptFlag[];
  /** Supporting sentences from the material (examples, usage in context). */
  examples: string[];
  formula?: string;
  steps?: string[];
  order: number;
  excluded?: boolean;
  /** Learner marked it important / irrelevant. */
  userImportance?: 'important' | 'irrelevant';
  /** Cached result of the mastery model (recomputed after each attempt). */
  masteryState: MasteryState;
  masteryScore: number;
  introducedAt?: number;
}

export interface Unit {
  id: string;
  courseId: string;
  title: string;
  description: string;
  lessonIds: string[];
  conceptIds: string[];
  order: number;
  bossPassedAt?: number;
  bestBossScore?: number;
}

export interface AiLessonContent {
  conceptId: string;
  explanation: string;
  example: string;
  application: string;
  generatedAt: number;
  model: string;
}

export interface Lesson {
  id: string;
  courseId: string;
  unitId: string;
  title: string;
  content: string;
  conceptsCovered: string[];
  estimatedDuration: number; // minutes
  order: number;
  kind: 'standard' | 'remedial';
  completedAt?: number;
  timesCompleted: number;
  aiContent?: AiLessonContent[];
}

export type QuestionType =
  | 'mcq'
  | 'truefalse'
  | 'fill'
  | 'matching'
  | 'flashcard'
  | 'short'
  | 'explain'
  | 'mistake'
  | 'order'
  | 'recall'
  | 'scenario'
  | 'problem';

/** Formats where the learner produces the answer rather than recognising it. */
export const RECALL_TYPES: ReadonlySet<QuestionType> = new Set(['fill', 'short', 'explain', 'recall', 'order', 'problem', 'scenario', 'flashcard']);

export interface Choice {
  id: string;
  text: string;
  /** The concept this option actually describes, for misconception detection. */
  conceptId?: string;
}

export interface Question {
  id: string;
  courseId: string;
  conceptId: string;
  type: QuestionType;
  difficulty: 1 | 2 | 3;
  prompt: string;
  /** mcq/tf/mistake: correct choice id; fill/short: accepted answers; order: steps in order; explain/recall: model answer. */
  expectedAnswer: string | string[];
  choices?: Choice[];
  pairs?: { left: string; right: string; conceptId: string }[];
  explanation: string;
  hint?: string;
  sourceReferences: SourceRef[];
  origin: 'rules' | 'ai' | 'source';
  /** Key ideas a free-text answer should mention (deterministic rubric). */
  keywords?: string[];
}

export type GradedBy = 'auto' | 'self' | 'ai';

export type StudyMode = 'learn' | 'practice' | 'recall' | 'review' | 'boss' | 'focus' | 'remedial';

export interface Attempt {
  id: string;
  questionId: string;
  conceptId: string;
  courseId: string;
  type: QuestionType;
  difficulty: 1 | 2 | 3;
  timestamp: number;
  response: string;
  correctness: number; // 0..1
  confidence: 1 | 2 | 3; // guessing / think so / sure
  hintsUsed: number;
  responseTime: number; // ms
  gradedBy: GradedBy;
  mode: StudyMode;
  sessionId: string;
  confusedWithConceptId?: string;
}

export interface ReviewSchedule {
  conceptId: string;
  courseId: string;
  nextReviewAt: number;
  interval: number; // days
  repetitionCount: number;
  difficulty: number; // SM-2 ease factor (1.3 .. 3.0); lower = harder
  lapses: number;
  lastReviewedAt?: number;
  lastGrowthDay?: string;
}

export interface Misconception {
  id: string;
  courseId: string;
  conceptId: string;
  confusedWithConceptId?: string;
  kind: 'confusion' | 'sequence' | 'gap';
  description: string;
  count: number;
  firstSeenAt: number;
  lastSeenAt: number;
  status: 'active' | 'resolved';
  remediatedAt?: number;
  correctSince: number; // correct answers since remediation
  resolvedAt?: number;
}

export interface PlayerProfile {
  id: 'me';
  name: string;
  xp: number;
  level: number;
  currentStreak: number;
  longestStreak: number;
  lastStudyDate?: string;
  achievements: { id: string; unlockedAt: number }[];
  dailyGoal: number; // XP per day
  freezes: number;
  frozenDates: string[];
  accent: string;
  onboarded: boolean;
}

export interface ActivityDay {
  date: string; // YYYY-MM-DD
  xp: number;
  studyMs: number;
  attempts: number;
  correct: number;
  recallAttempts: number;
  recallCorrect: number;
  reviews: number;
  lessons: number;
  focusSessions: number;
  bossesPassed: number;
  comebacks: number;
  questsDone: string[];
}

export interface XpEvent {
  id: string;
  timestamp: number;
  amount: number;
  reason: string;
  courseId?: string;
  conceptId?: string;
}

export interface StudySession {
  id: string;
  courseId?: string;
  mode: StudyMode;
  startedAt: number;
  endedAt?: number;
  attempts: number;
  correct: number;
}

export interface ProcessingProblem {
  severity: 'info' | 'warning' | 'error';
  message: string;
  docId?: string;
  ref?: SourceRef;
}

export interface CourseAnalysis {
  problems: ProcessingProblem[];
  coverage: { docId: string; docName: string; blocks: number; usedBlocks: number; concepts: number }[];
  workloadMinutes: number;
  objectives: string[];
}

export interface Course {
  id: string;
  title: string;
  description: string;
  sourceFiles: { id: string; name: string; kind: DocKind; size: number }[];
  unitIds: string[];
  status: 'draft' | 'active';
  createdAt: number;
  updatedAt: number;
  lastStudiedAt?: number;
  unlockAll: boolean;
  analysis: CourseAnalysis;
  examDate?: string;
  /** Learner agreed that excerpts of this course may be sent to their AI backend. */
  aiConsent: boolean;
  color: string;
}

export type ThemePref = 'system' | 'light' | 'dark';
export type TutorStyle = 'patient' | 'socratic' | 'examiner' | 'simplifier' | 'coach';

export interface AppSettings {
  id: 'settings';
  theme: ThemePref;
  aiEnabled: boolean;
  aiEndpoint: string;
  aiProvider: string;
  aiModel: string;
  /** Optional code that your own Worker requires (not a provider key). Kept in this browser only. */
  aiAccessCode: string;
  tutorStyle: TutorStyle;
  reminders: boolean;
  reminderTime: string; // HH:MM
  reducedMotion: boolean;
  maxFileMb: number;
}

export interface AiUsageEntry {
  id: string;
  timestamp: number;
  tool: string;
  ok: boolean;
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  error?: string;
}

export interface TutorMessage {
  id: string;
  courseId: string;
  role: 'user' | 'tutor';
  text: string;
  timestamp: number;
  citations?: SourceRef[];
  sourced?: string[];
  extra?: string;
  notInMaterial?: boolean;
  kind: 'ai' | 'search';
}
