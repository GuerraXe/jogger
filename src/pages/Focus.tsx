import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Timer } from 'lucide-react';
import type { Question } from '../db/types';
import { buildSession, type SessionKind } from '../engine/selection';
import { finishSession } from '../engine/progress';
import { rng } from '../lib/util';
import { toastError, useUi } from '../store/store';
import { SessionEmpty, SessionRunner, type SessionSummaryData } from '../components/SessionRunner';
import { SessionResults } from '../components/SessionResults';
import { Button, Card, Spinner } from '../components/ui';
import { loadStudyMaterial, useCourseSummaries, type StudyMaterial } from './data';

const LENGTHS = [
  { min: 15, name: 'Warm-up' },
  { min: 30, name: 'Sprint' },
  { min: 45, name: 'Long Run' },
];

const GOALS: { id: string; label: string; blurb: string; kind: SessionKind; strict?: boolean }[] = [
  { id: 'review', label: 'Clear my reviews', blurb: 'Due concepts first, then your weakest ones.', kind: 'review' },
  { id: 'weak', label: 'Fix weak spots', blurb: 'Questions weighted toward low mastery and misconceptions.', kind: 'practice' },
  { id: 'recall', label: 'Recall from memory', blurb: 'Typed answers only, no multiple choice.', kind: 'recall' },
  { id: 'exam', label: 'Exam simulation', blurb: 'Mixed units, no hints, no retries.', kind: 'practice', strict: true },
];

export default function Focus() {
  const [params] = useSearchParams();
  const summaries = useCourseSummaries();
  const nav = useNavigate();
  const celebrate = useUi((s) => s.celebrate);
  const [courseId, setCourseId] = useState(params.get('course') ?? 'all');
  const [minutes, setMinutes] = useState(30);
  const [goal, setGoal] = useState('review');
  const [material, setMaterial] = useState<StudyMaterial>();
  const [queue, setQueue] = useState<Question[]>();
  const [endsAt, setEndsAt] = useState<number>();
  const [done, setDone] = useState<SessionSummaryData>();
  const [loading, setLoading] = useState(false);
  const g = GOALS.find((x) => x.id === goal)!;

  useEffect(() => {
    if (!endsAt) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [endsAt]);

  async function start() {
    setLoading(true);
    try {
      const m = await loadStudyMaterial(courseId, Date.now());
      let q = buildSession(g.kind, m.input, { size: 12 });
      if (g.kind === 'review' && q.length < 6) {
        const ids = new Set(q.map((x) => x.id));
        q = [...q, ...buildSession('practice', { ...m.input, questions: m.input.questions.filter((x) => !ids.has(x.id)) }, { size: 12 - q.length })];
      }
      setMaterial(m);
      setQueue(q);
      setEndsAt(Date.now() + minutes * 60_000);
    } catch (e) {
      toastError(e);
    } finally {
      setLoading(false);
    }
  }

  const exit = () => nav(courseId !== 'all' ? `/course/${courseId}` : '/');

  if (done && material) {
    return (
      <SessionResults
        title={`${LENGTHS.find((l) => l.min === minutes)?.name ?? 'Focus'} finished`}
        icon={<Timer className="size-12" aria-hidden />}
        results={done.results}
        concepts={material.input.concepts}
        xp={done.xp}
        detailed={g.strict}
        extra={<p className="text-slate-600 dark:text-slate-300">{Math.round((Date.now() - done.startedAt) / 60_000)} minutes of focused study. Keep Moving!</p>}
        actions={
          <Button size="lg" onClick={exit}>
            Done
          </Button>
        }
      />
    );
  }

  if (queue && material && endsAt) {
    if (!queue.length)
      return (
        <SessionEmpty onExit={exit}>
          <h1 className="text-2xl font-black">Nothing to study yet</h1>
          <p className="text-slate-600 dark:text-slate-300">Complete a lesson first so Focus mode has questions to work with.</p>
        </SessionEmpty>
      );
    return (
      <SessionRunner
        queue={queue}
        pool={material.input.questions}
        concepts={material.input.concepts}
        courses={material.courses}
        mode="focus"
        endsAt={endsAt}
        allowHints={!g.strict}
        strict={!!g.strict}
        requeueMisses={!g.strict}
        title={`Focus · ${g.label}`}
        refill={(used) => buildSession('practice', { ...material.input, rand: rng(used.size + 1), questions: material.input.questions.filter((x) => !used.has(x.id)) }, { size: 8 })}
        onExit={exit}
        onComplete={async (s) => {
          const correct = s.results.filter((r) => r.correctness >= 0.99).length;
          try {
            const single = material.courses.length === 1 ? material.courses[0].id : undefined;
            const r = await finishSession({ sessionId: s.sessionId, mode: 'focus', ...(single ? { courseId: single } : {}), startedAt: s.startedAt, attempts: s.results.length, correct });
            celebrate(r);
            setDone({ ...s, xp: s.xp + r.xp });
          } catch (e) {
            toastError(e);
            setDone(s);
          }
        }}
      />
    );
  }

  if (summaries === null) return <Spinner />;
  const active = summaries.filter((s) => s.status === 'active');

  return (
    <Card className="mx-auto grid w-full max-w-xl gap-6 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-black">
          <Timer className="size-7 text-brand" aria-hidden /> Focus mode
        </h1>
        <p className="text-slate-600 dark:text-slate-300">A timed, distraction-free session. The questions keep coming until the clock runs out.</p>
      </div>
      <div className="grid gap-2">
        <label className="label" htmlFor="focus-course">
          Course
        </label>
        <select id="focus-course" className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
          <option value="all">All courses</option>
          {active.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="grid gap-2">
        <legend className="label">Length</legend>
        <div className="grid grid-cols-3 gap-2">
          {LENGTHS.map((l) => (
            <button
              key={l.min}
              type="button"
              onClick={() => setMinutes(l.min)}
              aria-pressed={minutes === l.min}
              className={`rounded-xl border-2 p-3 text-center font-bold transition ${minutes === l.min ? 'border-brand bg-brand-50 dark:bg-navy-800' : 'border-slate-200 dark:border-navy-700'}`}
            >
              <span className="block text-2xl font-black">{l.min}</span>
              <span className="text-sm text-slate-500">{l.name}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="label">Goal</legend>
        {GOALS.map((x) => (
          <label key={x.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 ${goal === x.id ? 'border-brand bg-brand-50 dark:bg-navy-800' : 'border-slate-200 dark:border-navy-700'}`}>
            <input type="radio" name="goal" value={x.id} checked={goal === x.id} onChange={() => setGoal(x.id)} className="mt-1" />
            <span>
              <span className="block font-bold">{x.label}</span>
              <span className="text-sm text-slate-500">{x.blurb}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex justify-between gap-2">
        <Button variant="ghost" onClick={exit}>
          Cancel
        </Button>
        <Button size="lg" onClick={start} busy={loading} disabled={!active.length}>
          Start {minutes}-minute session
        </Button>
      </div>
      {!active.length && <p className="text-sm text-slate-500">Build a course first.</p>}
    </Card>
  );
}
