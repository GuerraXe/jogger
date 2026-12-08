import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Wrench, X } from 'lucide-react';
import { db } from '../db/db';
import { fixItLesson } from '../engine/misconceptions';
import { buildSession } from '../engine/selection';
import { finishSession, markRemediated } from '../engine/progress';
import { rng } from '../lib/util';
import { toastError, useUi } from '../store/store';
import { SessionRunner, type SessionSummaryData } from '../components/SessionRunner';
import { SessionResults } from '../components/SessionResults';
import { SourceCite } from '../components/QuestionCard';
import { Button, Card, Notice, ProgressBar, Spinner } from '../components/ui';
import { useCourse } from './data';

export default function FixIt() {
  const { id, miscId } = useParams();
  const data = useCourse(id);
  const nav = useNavigate();
  const celebrate = useUi((s) => s.celebrate);
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<'cards' | 'quiz' | 'done'>('cards');
  const [summary, setSummary] = useState<SessionSummaryData>();
  const m = data?.misconceptions.find((x) => x.id === miscId);
  const concept = data?.concepts.find((c) => c.id === m?.conceptId);
  const other = data?.concepts.find((c) => c.id === m?.confusedWithConceptId);
  const cards = useMemo(() => (m && concept ? fixItLesson(m, concept, other) : []), [m?.id, concept?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [queue, setQueue] = useState<ReturnType<typeof buildSession>>([]);

  if (data === null) return <Spinner />;
  if (!data || !m || !concept) return <Notice tone="error">This misconception no longer exists.</Notice>;
  const exit = () => nav(`/course/${data.course.id}`);

  async function startQuiz() {
    try {
      await markRemediated(m!.id);
      const ids = [concept!.id, ...(other ? [other.id] : [])];
      const attempts = await db.attempts.where('conceptId').anyOf(ids).toArray();
      const q = buildSession(
        'remedial',
        { concepts: data!.concepts, questions: data!.questions, schedules: new Map(data!.schedules.map((s) => [s.conceptId, s])), attempts, misconceptions: data!.misconceptions, now: Date.now(), rand: rng(Date.now()) },
        { conceptIds: ids },
      );
      setQueue(q);
      setPhase(q.length ? 'quiz' : 'done');
    } catch (e) {
      toastError(e);
    }
  }

  if (phase === 'done') {
    return (
      <SessionResults
        title="Fix-it complete"
        icon={<Wrench className="size-12" aria-hidden />}
        results={summary?.results ?? []}
        concepts={data.concepts}
        xp={summary?.xp ?? 0}
        extra={<p className="max-w-md text-slate-600 dark:text-slate-300">Get {concept.title} right twice more in later sessions and this misconception is marked as fixed.</p>}
        actions={
          <Button size="lg" onClick={exit}>
            Back to the map
          </Button>
        }
      />
    );
  }

  if (phase === 'quiz') {
    return (
      <SessionRunner
        queue={queue}
        pool={data.questions}
        concepts={data.concepts}
        courses={[data.course]}
        mode="remedial"
        title={`Fix-it: ${concept.title}`}
        onExit={exit}
        onComplete={async (s) => {
          try {
            const r = await finishSession({ sessionId: s.sessionId, mode: 'remedial', courseId: data.course.id, startedAt: s.startedAt, attempts: s.results.length, correct: s.results.filter((x) => x.correctness >= 0.99).length });
            celebrate(r);
          } catch (e) {
            toastError(e);
          }
          setSummary(s);
          setPhase('done');
        }}
      />
    );
  }

  const card = cards[i];
  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        <button onClick={exit} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800" aria-label="Leave fix-it lesson">
          <X className="size-6" />
        </button>
        <ProgressBar value={(i + 1) / (cards.length + 1)} height="h-4" color="bg-milestone" label="Fix-it progress" />
      </div>
      <p className="-mt-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-500">
        <Wrench className="size-4" aria-hidden /> Fix-it lesson · {concept.title}
      </p>
      <Card className="grid animate-slide gap-3 p-6" key={i}>
        <h1 className="text-2xl font-black">{card.heading}</h1>
        <p className="whitespace-pre-line text-lg leading-relaxed">{card.body}</p>
        {card.heading === concept.title && <SourceCite refs={concept.sourceReferences} />}
        {other && card.heading === other.title && <SourceCite refs={other.sourceReferences} />}
      </Card>
      <div className="flex justify-between gap-2">
        <Button variant="ghost" disabled={i === 0} onClick={() => setI(i - 1)}>
          Back
        </Button>
        {i + 1 < cards.length ? (
          <Button size="lg" onClick={() => setI(i + 1)} autoFocus>
            Continue
          </Button>
        ) : (
          <Button size="lg" onClick={startQuiz} autoFocus>
            Test me
          </Button>
        )}
      </div>
    </div>
  );
}
