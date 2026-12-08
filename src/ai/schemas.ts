/**
 * The provider-independent AI contract. Each tool has an input schema (what the
 * app sends) and an output schema (what the model must return). The Worker asks
 * the model for exactly this JSON; the app validates it again and rejects
 * anything malformed. Shared by src/ and worker/.
 */
import { z } from 'zod';

/** A numbered excerpt of the learner's material. Models cite these ids. */
export const Excerpt = z.object({
  id: z.string().max(12),
  docName: z.string().max(200),
  location: z.string().max(80),
  text: z.string().max(4000),
});
export type Excerpt = z.infer<typeof Excerpt>;

const ConceptBrief = z.object({
  id: z.string().max(64),
  title: z.string().max(200),
  explanation: z.string().max(2000),
});

const Excerpts = z.array(Excerpt).max(40);

export const TUTOR_STYLES = ['patient', 'socratic', 'examiner', 'simplifier', 'coach'] as const;

// ------------------------------------------------------------------ tools

export const tools = {
  analyzeCourse: {
    description: 'Find important concepts in the excerpts that the outline is missing.',
    input: z.object({ courseTitle: z.string().max(200), knownConcepts: z.array(z.string().max(200)).max(300), excerpts: Excerpts }),
    output: z.object({
      concepts: z
        .array(
          z.object({
            title: z.string(),
            explanation: z.string(),
            sourceIds: z.array(z.string()),
            importance: z.enum(['core', 'supporting']),
          }),
        )
        .max(30),
      warnings: z.array(z.string()).max(10),
    }),
  },
  generateCurriculum: {
    description: 'Reorganise concepts into units and short lessons in a sensible teaching order.',
    input: z.object({
      courseTitle: z.string().max(200),
      objectives: z.array(z.string().max(400)).max(30),
      concepts: z.array(z.object({ id: z.string(), title: z.string(), unit: z.string(), prerequisites: z.array(z.string()) })).max(300),
    }),
    output: z.object({
      units: z
        .array(
          z.object({
            title: z.string(),
            description: z.string(),
            lessons: z.array(z.object({ title: z.string(), conceptIds: z.array(z.string()) })),
          }),
        )
        .max(30),
      rationale: z.string(),
    }),
  },
  generateLesson: {
    description: 'Explain one concept simply, with an example and an application, from the excerpts.',
    input: z.object({ concept: ConceptBrief, level: z.enum(['simpler', 'standard', 'deeper']), learnerState: z.string().max(40), excerpts: Excerpts }),
    output: z.object({
      explanation: z.string(),
      example: z.string(),
      application: z.string(),
      sourceIds: z.array(z.string()),
      addedBeyondSource: z.string(),
    }),
  },
  generateQuestions: {
    description: 'Write scenario and problem-solving questions with model answers for a concept.',
    input: z.object({ concept: ConceptBrief, count: z.number().int().min(1).max(5), excerpts: Excerpts }),
    output: z.object({
      questions: z
        .array(
          z.object({
            type: z.enum(['scenario', 'problem']),
            prompt: z.string(),
            modelAnswer: z.string(),
            keyPoints: z.array(z.string()).max(6),
            difficulty: z.number().int().min(1).max(3),
            sourceIds: z.array(z.string()),
          }),
        )
        .max(5),
    }),
  },
  evaluateAnswer: {
    description: 'Grade a free-text answer against the model answer and the source.',
    input: z.object({
      question: z.string().max(2000),
      modelAnswer: z.string().max(3000),
      keyPoints: z.array(z.string().max(200)).max(10),
      answer: z.string().max(4000),
      excerpts: Excerpts,
    }),
    output: z.object({
      score: z.number().min(0).max(1),
      verdict: z.enum(['correct', 'partial', 'incorrect']),
      feedback: z.string(),
      missing: z.array(z.string()).max(6),
      misconception: z.string(),
    }),
  },
  explainMistake: {
    description: 'Explain why an answer was wrong, targeting the specific misunderstanding.',
    input: z.object({
      question: z.string().max(2000),
      correctAnswer: z.string().max(2000),
      learnerAnswer: z.string().max(2000),
      concept: ConceptBrief,
      confusedWith: ConceptBrief.optional(),
      excerpts: Excerpts,
    }),
    output: z.object({ explanation: z.string(), tip: z.string(), sourceIds: z.array(z.string()) }),
  },
  generateStudyPlan: {
    description: 'Make a day-by-day study plan from progress and the exam date.',
    input: z.object({
      courseTitle: z.string().max(200),
      today: z.string().max(10),
      examDate: z.string().max(10).optional(),
      minutesPerDay: z.number().int().min(5).max(600),
      units: z.array(z.object({ title: z.string(), lessonsLeft: z.number(), mastery: z.number(), weakConcepts: z.array(z.string()) })).max(40),
    }),
    output: z.object({
      days: z.array(z.object({ date: z.string(), focus: z.string(), tasks: z.array(z.string()).max(6) })).max(60),
      advice: z.string(),
    }),
  },
  identifyWeaknesses: {
    description: 'Find patterns in the learner’s mistakes and suggest what to fix first.',
    input: z.object({
      courseTitle: z.string().max(200),
      mistakes: z.array(z.object({ concept: z.string(), question: z.string().max(600), answer: z.string().max(400), confusedWith: z.string().optional() })).max(60),
      misconceptions: z.array(z.string().max(300)).max(30),
    }),
    output: z.object({
      patterns: z.array(z.object({ title: z.string(), concepts: z.array(z.string()), explanation: z.string(), fix: z.string() })).max(8),
      summary: z.string(),
    }),
  },
  generateReviewSession: {
    description: 'Choose which due concepts to review first today and why.',
    input: z.object({
      minutes: z.number().int().min(5).max(180),
      concepts: z.array(z.object({ id: z.string(), title: z.string(), state: z.string(), overdueDays: z.number(), lapses: z.number() })).max(200),
    }),
    output: z.object({ conceptIds: z.array(z.string()).max(40), rationale: z.string() }),
  },
  tutorConversation: {
    description: 'Answer the learner as their tutor, grounded in the excerpts.',
    input: z.object({
      courseTitle: z.string().max(200),
      style: z.enum(TUTOR_STYLES),
      learnerSummary: z.string().max(1500),
      history: z.array(z.object({ role: z.enum(['user', 'tutor']), text: z.string().max(4000) })).max(20),
      message: z.string().max(2000),
      excerpts: Excerpts,
      practiceContext: z.string().max(1500).optional(),
    }),
    output: z.object({
      reply: z.string(),
      sourcedPoints: z.array(z.object({ point: z.string(), sourceIds: z.array(z.string()) })).max(8),
      beyondSource: z.string(),
      notInMaterial: z.boolean(),
      followUp: z.string(),
    }),
  },
} as const;

export type ToolName = keyof typeof tools;
export const TOOL_NAMES = Object.keys(tools) as ToolName[];
export type ToolInput<T extends ToolName> = z.infer<(typeof tools)[T]['input']>;
export type ToolOutput<T extends ToolName> = z.infer<(typeof tools)[T]['output']>;

/** Envelope the Worker returns for every tool call. */
export const ToolResponse = z.object({
  ok: z.literal(true),
  output: z.unknown(),
  provider: z.string(),
  model: z.string(),
  usage: z.object({ inputTokens: z.number(), outputTokens: z.number() }).optional(),
});

export const ErrorResponse = z.object({ ok: z.literal(false), error: z.string(), code: z.string() });

export const StatusResponse = z.object({
  ok: z.literal(true),
  service: z.literal('jogger-ai'),
  providers: z.array(z.object({ id: z.string(), name: z.string(), configured: z.boolean(), models: z.array(z.string()), defaultModel: z.string() })),
  requiresAccessCode: z.boolean(),
  tools: z.array(z.string()),
});
export type StatusResponse = z.infer<typeof StatusResponse>;
