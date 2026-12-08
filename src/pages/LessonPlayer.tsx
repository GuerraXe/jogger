import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowRight, BookOpen, Lightbulb, Link2, Sparkles, Target, Trophy, X } from 'lucide-react';
import { db } from '../db/db';
import type { AiLessonContent, Concept, Lesson, Question } from '../db/types';
import { buildSession, pickQuestion } from '../engine/selection';
import { completeLesson, recordAnswer, recordStudyTime, type Reward } from '../engine/progress';
import { aiReady, callTool, groundingFor } from '../ai/client';
import { hashString, rng, uid } from '../lib/util';
import { toastError, useSettings, useUi } from '../store/store';
import { QuestionCard, SourceCite, type Answered } from '../components/QuestionCard';
import { Badge, Button, Card, LinkButton, Notice, ProgressBar, Spinner } from '../components/ui';
import { useCourse } from './data';

type Step =
  | { kind: 'intro' | 'explain' | 'example' | 'apply' | 'connect'; concept: Concept }
  | { kind: 'check'; concept: Concept; question: Question; final?: boolean };

const WHY: Record<string, string> = {
  objective: 'It is one of the course’s stated learning objectives.',
  repeated: 'It comes up again and again in your material.',
  emphasized: 'Your material flags it as important.',
  practice: 'It appears in the practice problems.',
  bridge: 'It connects several units.',
  foundation: 'Later concepts build on it.',
};

function buildSteps(lesson: Lesson, concepts: Concept[], questions: Question[]): Step[] {
  const rand = rng(hashString(lesson.id + lesson.timesCompleted));
  const steps: Step[] = [];
  const used = new Set<string>();
  const list = lesson.conceptsCovered.map((id) => concepts.find((c) => c.id === id)).filter((c): c is Concept => !!c && !c.excluded);
  for (const c of list) {
    steps.push({ kind: 'intro', concept: c }, { kind: 'explain', concept: c });
    if (c.examples.length || c.steps?.length || c.formula) steps.push({ kind: 'example', concept: c });
    if (c.examples.length > 1) steps.push({ kind: 'apply', concept: c });
    const q = pickQuestion({ ...c, masteryState: 'introduced' }, questions, [], rand, { allowed: ['fill', 'mcq', 'truefalse', 'order'], exclude: used });
    if (q) {
      used.add(q.id);
      steps.push({ kind: 'check', concept: c, question: q });
    }
    if (c.prerequisites.length || c.related.length) steps.push({ kind: 'connect', concept: c });
  }
  const finals = buildSession(
    'lesson-check',
    { concepts: list.map((c) => ({ ...c, masteryState: 'learning' as const })), questions: questions.filter((q) => !used.has(q.id)), schedules: new Map(), attempts: [], misconceptions: [], now: Date.now(), rand },
    { conceptIds: list.map((c) => c.id) },
  ).slice(0, Math.min(4, Math.max(2, list.length)));
  for (const q of finals) steps.push({ kind: 'check', concept: list.find((c) => c.id === q.conceptId)!, question: q, final: true });
  return steps;
}

export default function LessonPlayer() {
  const { id, lessonId } = useParams();
  const data = useCourse(id);
  const settings = useSettings();
  const celebrate = useUi((s) => s.celebrate);
  const nav = useNavigate();
  const [i, setI] = useState(0);
  const [answered, setAnswered] = useState<Record<number, boolean>>({});
  const [reward, setReward] = useState<Reward>();
  const [score, setScore] = useState({ right: 0, total: 0 });
  const [aiBusy, setAiBusy] = useState(false);
  const sessionId = useMemo(() => uid('lesson'), []);
  const started = useRef(Date.now());

  const lesson = data?.lessons.find((l) => l.id === lessonId);
  const steps = useMemo(() => (data && lesson ? buildSteps(lesson, data.concepts, data.questions) : []), [data?.course.id, lesson?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (data === null) return <Spinner />;
  if (!data || !lesson) return <Notice tone="error">Lesson not found.</Notice>;
  const { course, concepts } = data;
  const aiOk = aiReady(settings) && course.aiConsent;
  const exit = () => nav(`/course/${course.id}`);

  if (reward) {
    const pct = score.total ? Math.round((score.right / score.total) * 100) : 100;
    return (
      <div className="grid animate-pop justify-items-center gap-5 py-10 text-center">
        <div className="grid size-28 place-items-center rounded-full bg-gradient-to-br from-xp to-milestone text-white shadow-lg">
          <Trophy className="size-14" aria-hidden />
        </div>
        <h1 className="text-3xl font-black">Lesson complete!</h1>
        <p className="text-lg text-slate-600 dark:text-slate-300">{lesson.title}</p>
        <div className="flex gap-3">
          <Card className="px-5 py-3">
            <p className="text-xs font-bold uppercase text-slate-500">XP</p>
            <p className="text-2xl font-black text-amber-600 dark:text-xp">+{reward.xp}</p>
          </Card>
          <Card className="px-5 py-3">
            <p className="text-xs font-bold uppercase text-slate-500">Accuracy</p>
            <p className="text-2xl font-black">{pct}%</p>
          </Card>
        </div>
        <p className="max-w-md text-slate-600 dark:text-slate-300">These concepts are now scheduled for review tomorrow. Spaced reviews are what make them stick. Keep Moving!</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="lg" onClick={exit}>
            Back to the map
          </Button>
          <LinkButton to={`/study/practice?course=${course.id}`} variant="secondary" size="lg">
            Practice more
          </LinkButton>
        </div>
      </div>
    );
  }

  if (!steps.length) return <Notice tone="warning">This lesson has no concepts. Add some in Edit.</Notice>;
  const step = steps[Math.min(i, steps.length - 1)];
  const c = step.concept;
  const ai = lesson.aiContent?.find((a) => a.conceptId === c.id);
  const canContinue = step.kind !== 'check' || answered[i];

  async function next() {
    if (i + 1 < steps.length) {
      setI(i + 1);
      return;
    }
    try {
      await recordStudyTime(Date.now() - started.current);
      const r = await completeLesson(lesson!.id);
      celebrate(r);
      setReward(r);
    } catch (e) {
      toastError(e);
    }
  }

  async function onAnswered(a: Answered) {
    if (step.kind !== 'check') return;
    const out = await recordAnswer({ question: step.question, mode: 'learn', sessionId, ...a });
    celebrate({ ...out.reward, xp: 0 });
    setAnswered((s) => ({ ...s, [i]: true }));
    setScore((s) => ({ right: s.right + (a.correctness >= 0.99 ? 1 : 0), total: s.total + 1 }));
    return out;
  }

  async function aiExplain(level: 'simpler' | 'deeper') {
    setAiBusy(true);
    try {
      const { excerpts } = await groundingFor(course.id, `${c.title} ${c.explanation}`, 4);
      const { output, model } = await callTool('generateLesson', {
        concept: { id: c.id, title: c.title, explanation: c.explanation.slice(0, 2000) },
        level,
        learnerState: c.masteryState,
        excerpts,
      });
      const entry: AiLessonContent = { conceptId: c.id, explanation: output.explanation + (output.addedBeyondSource ? `\n\nNot from your material: ${output.addedBeyondSource}` : ''), example: output.example, application: output.application, generatedAt: Date.now(), model };
      const fresh = await db.lessons.get(lesson!.id);
      await db.lessons.update(lesson!.id, { aiContent: [...(fresh?.aiContent ?? []).filter((x) => x.conceptId !== c.id), entry] });
    } catch (e) {
      toastError(e);
    } finally {
      setAiBusy(false);
    }
  }

  const titleFor = (cid: string) => concepts.find((x) => x.id === cid);

  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        <button onClick={exit} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800" aria-label="Leave lesson">
          <X className="size-6" />
        </button>
        <ProgressBar value={(i + (canContinue ? 1 : 0)) / steps.length} height="h-4" label="Lesson progress" />
      </div>
      <p className="-mt-3 text-sm font-bold uppercase tracking-wide text-slate-500">
        {lesson.title} · {step.kind === 'check' ? (step.final ? 'Lesson check' : 'Quick check') : c.title}
      </p>

      {step.kind === 'intro' && (
        <Card className="grid animate-slide gap-4 p-6">
          <Badge className="w-fit bg-brand-50 text-brand-700 dark:bg-navy-800 dark:text-brand-300">New concept</Badge>
          <h1 className="text-3xl font-black">{c.title}</h1>
          {c.flags.length > 0 && (
            <div>
              <p className="flex items-center gap-2 font-extrabold">
                <Target className="size-5 text-milestone" aria-hidden /> Why it matters
              </p>
              <ul className="mt-1 list-disc pl-6 text-slate-700 dark:text-slate-300">
                {c.flags.map((f) => (
                  <li key={f}>{WHY[f]}</li>
                ))}
              </ul>
            </div>
          )}
          {c.prerequisites.length > 0 && (
            <p className="text-slate-600 dark:text-slate-300">
              Builds on: <strong>{c.prerequisites.map((p) => titleFor(p)?.title).filter(Boolean).join(', ')}</strong>
            </p>
          )}
          {c.kind === 'procedure' && <p className="text-slate-600 dark:text-slate-300">This is a procedure with {c.steps?.length} steps: you will learn them in order.</p>}
        </Card>
      )}

      {step.kind === 'explain' && (
        <Card className="grid animate-slide gap-4 p-6">
          <p className="flex items-center gap-2 font-extrabold">
            <BookOpen className="size-5 text-brand" aria-hidden /> {c.title}
          </p>
          {c.kind === 'procedure' && c.steps ? (
            <ol className="list-decimal space-y-1 pl-6 text-lg">
              {c.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          ) : (
            <p className="text-lg leading-relaxed">{c.explanation}</p>
          )}
          {c.formula && <p className="rounded-xl bg-slate-100 px-4 py-3 font-mono text-lg dark:bg-navy-800">{c.formula}</p>}
          <SourceCite refs={c.sourceReferences} />
          {ai && (
            <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-900 dark:bg-violet-950/30">
              <p className="mb-1 flex items-center gap-2 text-sm font-bold text-violet-800 dark:text-violet-200">
                <Sparkles className="size-4" aria-hidden /> AI explanation ({ai.model})
              </p>
              <p className="prose-q">{ai.explanation}</p>
              <p className="mt-2 text-sm">
                <strong>Example:</strong> {ai.example}
              </p>
              <p className="mt-1 text-sm">
                <strong>In use:</strong> {ai.application}
              </p>
            </div>
          )}
          {aiOk && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" busy={aiBusy} onClick={() => aiExplain('simpler')} icon={<Sparkles className="size-4" />}>
                Explain more simply
              </Button>
              <Button variant="ghost" size="sm" disabled={aiBusy} onClick={() => aiExplain('deeper')}>
                Go deeper
              </Button>
            </div>
          )}
        </Card>
      )}

      {step.kind === 'example' && (
        <Card className="grid animate-slide gap-4 p-6">
          <p className="flex items-center gap-2 font-extrabold">
            <Lightbulb className="size-5 text-xp" aria-hidden /> Example
          </p>
          {c.examples[0] ? (
            <p className="text-lg leading-relaxed">{c.examples[0]}</p>
          ) : c.formula ? (
            <p className="text-lg">
              Use it like this: <span className="font-mono">{c.formula}</span>. Every symbol stands for a quantity in the definition above.
            </p>
          ) : (
            <p className="text-lg">Work through the steps in order; each step uses the result of the one before.</p>
          )}
          {c.examples[0] && <SourceCite refs={c.sourceReferences.slice(0, 1)} />}
        </Card>
      )}

      {step.kind === 'apply' && (
        <Card className="grid animate-slide gap-4 p-6">
          <p className="flex items-center gap-2 font-extrabold">
            <ArrowRight className="size-5 text-mastery" aria-hidden /> In context
          </p>
          <p className="text-slate-600 dark:text-slate-300">Here is how your material uses {c.title}:</p>
          <ul className="grid gap-2">
            {c.examples.slice(1, 3).map((e) => (
              <li key={e} className="rounded-xl bg-slate-50 p-3 dark:bg-navy-800">
                {e}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {step.kind === 'connect' && (
        <Card className="grid animate-slide gap-4 p-6">
          <p className="flex items-center gap-2 font-extrabold">
            <Link2 className="size-5 text-streak" aria-hidden /> How it connects
          </p>
          {c.prerequisites.map((p) => {
            const o = titleFor(p);
            return o ? (
              <p key={p}>
                <strong>{c.title}</strong> builds on <strong>{o.title}</strong>: {o.explanation}
              </p>
            ) : null;
          })}
          {c.related.map((p) => {
            const o = titleFor(p);
            return o ? (
              <p key={p}>
                Its description mentions <strong>{o.title}</strong>, which you will meet {o.lessonId === lesson.id ? 'in this lesson' : 'later'}.
              </p>
            ) : null;
          })}
        </Card>
      )}

      {step.kind === 'check' && (
        <QuestionCard
          key={`${step.question.id}-${i}`}
          question={step.question}
          concepts={concepts}
          courseId={course.id}
          aiAllowed={aiOk}
          onAnswered={onAnswered}
          onNext={next}
          nextLabel={i + 1 >= steps.length ? 'Finish lesson' : 'Continue'}
        />
      )}

      {step.kind !== 'check' && (
        <div className="flex justify-between gap-2">
          <Button variant="ghost" disabled={i === 0} onClick={() => setI(i - 1)}>
            Back
          </Button>
          <Button size="lg" onClick={next} autoFocus>
            {i + 1 >= steps.length ? 'Finish lesson' : 'Continue'}
          </Button>
        </div>
      )}
    </div>
  );
}
