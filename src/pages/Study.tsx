import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Brain, PartyPopper, Swords } from 'lucide-react';
import type { StudyMode } from '../db/types';
import { buildSession, type SessionKind } from '../engine/selection';
import { BOSS_PASS, finishSession } from '../engine/progress';
import { toastError, useUi } from '../store/store';
import { SessionEmpty, SessionRunner, type SessionSummaryData } from '../components/SessionRunner';
import { SessionResults } from '../components/SessionResults';
import { Button, Card, Spinner } from '../components/ui';
import { loadStudyMaterial, type StudyMaterial } from './data';

const MODES: Record<string, { kind: SessionKind; mode: StudyMode; title: string; blurb: string }> = {
  review: { kind: 'review', mode: 'review', title: 'Review', blurb: 'Concepts due today, most urgent first.' },
  practice: { kind: 'practice', mode: 'practice', title: 'Practice', blurb: 'Mixed questions weighted toward your weak spots.' },
  recall: { kind: 'recall', mode: 'recall', title: 'Recall', blurb: 'Answer from memory, no options to choose from.' },
  boss: { kind: 'boss', mode: 'boss', title: 'Boss battle', blurb: 'No hints. Score 80% to clear the unit.' },
};

interface Done {
  data: SessionSummaryData;
  passed?: boolean;
  personalBest?: boolean;
}

export default function Study() {
  const { mode = 'practice' } = useParams();
  const [params] = useSearchParams();
  const courseParam = params.get('course');
  const unitId = params.get('unit') ?? undefined;
  const only = params.get('concepts');
  const nav = useNavigate();
  const celebrate = useUi((s) => s.celebrate);
  const cfg = MODES[mode];
  const [material, setMaterial] = useState<StudyMaterial>();
  const [queue, setQueue] = useState<ReturnType<typeof buildSession>>();
  const [run, setRun] = useState(0);
  const [done, setDone] = useState<Done>();
  const [started, setStarted] = useState(mode !== 'boss');

  useEffect(() => {
    if (!cfg) return;
    let live = true;
    setDone(undefined);
    setQueue(undefined);
    loadStudyMaterial(courseParam, Date.now())
      .then((m) => {
        if (!live) return;
        const unitOrder = m.units.map((u) => u.id);
        if (only) {
          const keep = new Set(only.split(','));
          m.input.concepts = m.input.concepts.filter((c) => keep.has(c.id));
        }
        const q = buildSession(cfg.kind, m.input, { ...(unitId ? { unitId } : {}), courseUnitOrder: unitOrder });
        setMaterial(m);
        setQueue(q);
      })
      .catch(toastError);
    return () => {
      live = false;
    };
  }, [mode, courseParam, unitId, only, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = () => nav(courseParam && courseParam !== 'all' ? `/course/${courseParam}` : '/');

  if (!cfg) return <SessionEmpty onExit={() => nav('/')}>Unknown study mode.</SessionEmpty>;
  if (!queue || !material) return <Spinner label="Building your session" />;
  const unit = unitId ? material.units.find((u) => u.id === unitId) : undefined;
  const singleCourse = material.courses.length === 1 ? material.courses[0] : undefined;

  if (done) {
    const boss = cfg.kind === 'boss';
    const score = done.data.results.length ? done.data.results.filter((r) => r.correctness >= 0.99).length / done.data.results.length : 0;
    return (
      <SessionResults
        title={boss ? (done.passed ? `${unit?.title ?? 'Unit'} cleared!` : 'Not this time') : `${cfg.title} done`}
        icon={boss ? <Swords className="size-12" aria-hidden /> : <PartyPopper className="size-12" aria-hidden />}
        results={done.data.results}
        concepts={material.input.concepts}
        xp={done.data.xp}
        detailed={boss}
        extra={
          boss && (
            <p className="max-w-md text-slate-600 dark:text-slate-300">
              {done.passed
                ? `Milestone reached with ${Math.round(score * 100)}%.${done.personalBest ? ' New Personal Best!' : ''} The next unit is open.`
                : `You scored ${Math.round(score * 100)}%; ${Math.round(BOSS_PASS * 100)}% clears the unit. Review the concepts below, then try again.`}
            </p>
          )
        }
        actions={
          <>
            <Button size="lg" onClick={back}>
              {singleCourse ? 'Back to the map' : 'Home'}
            </Button>
            <Button variant="secondary" size="lg" onClick={() => setRun((r) => r + 1)}>
              {boss && !done.passed ? 'Rematch' : 'Go again'}
            </Button>
          </>
        }
      />
    );
  }

  if (!queue.length) {
    return (
      <SessionEmpty onExit={back}>
        <Brain className="size-14 text-brand" aria-hidden />
        <h1 className="text-2xl font-black">{cfg.kind === 'review' ? 'Nothing is due' : 'Nothing to study yet'}</h1>
        <p className="max-w-md text-slate-600 dark:text-slate-300">
          {cfg.kind === 'review'
            ? 'You are caught up. Concepts come back here when they are due, so check in tomorrow. Keep Moving!'
            : material.courses.length
              ? 'Complete a lesson first so there is something to practise.'
              : 'Import some course material to get started.'}
        </p>
      </SessionEmpty>
    );
  }

  if (!started) {
    return (
      <Card className="mx-auto grid max-w-lg animate-pop justify-items-center gap-4 p-8 text-center">
        <div className="grid size-24 place-items-center rounded-full bg-gradient-to-br from-milestone to-streak text-white shadow-lg">
          <Swords className="size-12" aria-hidden />
        </div>
        <h1 className="text-3xl font-black">Boss: {unit?.title ?? 'Unit'}</h1>
        <ul className="grid gap-1 text-left text-slate-700 dark:text-slate-300">
          <li>• {queue.length} questions, including concepts from earlier units</li>
          <li>• No hints, no second chances during the battle</li>
          <li>• Score {Math.round(BOSS_PASS * 100)}% or more to clear the unit</li>
          <li>• Full feedback at the end</li>
        </ul>
        {unit?.bestBossScore !== undefined && <p className="text-sm text-slate-500">Personal Best: {Math.round(unit.bestBossScore * 100)}%</p>}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={back}>
            Not yet
          </Button>
          <Button size="lg" onClick={() => setStarted(true)} autoFocus>
            Start battle
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <SessionRunner
      key={run}
      queue={queue}
      pool={material.input.questions}
      concepts={material.input.concepts}
      courses={material.courses}
      mode={cfg.mode}
      title={cfg.kind === 'boss' ? `Boss: ${unit?.title ?? ''}` : `${cfg.title}${singleCourse ? ` · ${singleCourse.title}` : ''}`}
      allowHints={cfg.kind !== 'boss'}
      strict={cfg.kind === 'boss'}
      requeueMisses={cfg.kind !== 'boss'}
      onExit={back}
      onComplete={async (data) => {
        const correct = data.results.filter((r) => r.correctness >= 0.99).length;
        try {
          const r = await finishSession({
            sessionId: data.sessionId,
            mode: cfg.mode,
            ...(singleCourse ? { courseId: singleCourse.id } : {}),
            startedAt: data.startedAt,
            attempts: data.results.length,
            correct,
            ...(unitId ? { unitId } : {}),
            ...(cfg.kind === 'boss' ? { score: data.results.length ? correct / data.results.length : 0 } : {}),
          });
          celebrate(r);
          setDone({ data: { ...data, xp: data.xp + r.xp }, ...(r.passed !== undefined ? { passed: r.passed } : {}), ...(r.personalBest ? { personalBest: true } : {}) });
        } catch (e) {
          toastError(e);
          setDone({ data });
        }
      }}
    />
  );
}
