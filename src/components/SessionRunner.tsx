import { useEffect, useMemo, useRef, useState } from 'react';
import { Timer, X } from 'lucide-react';
import type { Concept, Course, Question, StudyMode } from '../db/types';
import { recordAnswer, recordStudyTime } from '../engine/progress';
import { pickQuestion } from '../engine/selection';
import { rng, uid } from '../lib/util';
import { aiReady } from '../ai/client';
import { useSettings, useUi } from '../store/store';
import { QuestionCard, type Answered } from './QuestionCard';
import { Button, ProgressBar } from './ui';

export interface SessionResult {
  question: Question;
  correctness: number;
  confusedWithConceptId?: string;
}

export interface SessionSummaryData {
  sessionId: string;
  startedAt: number;
  results: SessionResult[];
  xp: number;
}

export interface SessionRunnerProps {
  queue: Question[];
  /** All questions available, for retesting a missed concept in another format. */
  pool: Question[];
  concepts: Concept[];
  courses: Course[];
  mode: StudyMode;
  allowHints?: boolean;
  strict?: boolean;
  requeueMisses?: boolean;
  /** Focus mode: session ends at this time; refill supplies more questions. */
  endsAt?: number;
  refill?: (used: Set<string>) => Question[];
  onExit: () => void;
  onComplete: (s: SessionSummaryData) => void;
  title?: string;
}

export function SessionRunner({ queue: initial, pool, concepts, courses, mode, allowHints = true, strict = false, requeueMisses = true, endsAt, refill, onExit, onComplete, title }: SessionRunnerProps) {
  const settings = useSettings();
  const celebrate = useUi((s) => s.celebrate);
  const sessionId = useMemo(() => uid('sess'), []);
  const startedAt = useMemo(() => Date.now(), []);
  const [queue, setQueue] = useState(initial);
  const [pos, setPos] = useState(0);
  const [results, setResults] = useState<SessionResult[]>([]);
  const [xp, setXp] = useState(0);
  const [now, setNow] = useState(Date.now());
  const used = useRef(new Set(initial.map((q) => q.id)));
  const lastTick = useRef(Date.now());
  const done = useRef(false);

  useEffect(() => {
    if (!endsAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [endsAt]);

  // Study time is counted while a session is open (capped per answer in progress.ts).
  useEffect(() => {
    return () => {
      void recordStudyTime(Date.now() - lastTick.current);
    };
  }, []);

  const finish = (res: SessionResult[], totalXp: number) => {
    if (done.current) return;
    done.current = true;
    onComplete({ sessionId, startedAt, results: res, xp: totalXp });
  };

  const q = queue[pos];
  const timeUp = !!endsAt && now >= endsAt;
  const course = courses.find((c) => c.id === q?.courseId);
  const aiAllowed = aiReady(settings) && !!course?.aiConsent;

  async function onAnswered(a: Answered) {
    const out = await recordAnswer({ question: q, mode, sessionId, ...a });
    lastTick.current = Date.now();
    celebrate({ ...out.reward, xp: 0 }); // XP shown inline on the card; toasts for quests/achievements
    setXp((x) => x + out.reward.xp);
    setResults((r) => [...r, { question: q, correctness: a.correctness, ...(a.confusedWithConceptId ? { confusedWithConceptId: a.confusedWithConceptId } : {}) }]);
    if (a.correctness < 0.5 && requeueMisses) {
      const concept = concepts.find((c) => c.id === q.conceptId);
      if (concept) {
        const retry = pickQuestion(concept, pool, [], rng(pos + 7), { exclude: used.current, avoidTypes: new Set([q.type, 'explain', 'flashcard']) });
        if (retry) {
          used.current.add(retry.id);
          setQueue((cur) => {
            const next = cur.slice();
            next.splice(Math.min(next.length, pos + 3), 0, retry);
            return next;
          });
        }
      }
    }
    return out;
  }

  function next() {
    const n = pos + 1;
    if (endsAt && Date.now() >= endsAt) return finish(results, xp);
    if (n >= queue.length) {
      if (refill && endsAt) {
        const more = refill(used.current);
        if (more.length) {
          more.forEach((m) => used.current.add(m.id));
          setQueue((cur) => [...cur, ...more]);
          setPos(n);
          return;
        }
      }
      return finish(results, xp);
    }
    setPos(n);
  }

  useEffect(() => {
    if (!q && !done.current) finish(results, xp);
  });

  if (!q) return null;
  const progress = endsAt ? 1 - Math.max(0, endsAt - now) / Math.max(1, endsAt - startedAt) : pos / queue.length;
  const remaining = endsAt ? Math.max(0, endsAt - now) : 0;

  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        <button
          onClick={() => {
            if (results.length === 0 || window.confirm('Leave this session? Answers so far are saved.')) {
              if (results.length) finish(results, xp);
              else onExit();
            }
          }}
          className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800"
          aria-label="Leave session"
        >
          <X className="size-6" />
        </button>
        <ProgressBar value={progress} label={title ?? 'Session progress'} height="h-4" />
        {endsAt ? (
          <span className={`flex items-center gap-1 font-black tabular-nums ${remaining < 60_000 ? 'text-milestone' : ''}`} aria-label="Time left">
            <Timer className="size-5" aria-hidden />
            {Math.floor(remaining / 60_000)}:{String(Math.floor((remaining % 60_000) / 1000)).padStart(2, '0')}
          </span>
        ) : (
          <span className="font-black tabular-nums text-slate-500">
            {Math.min(pos + 1, queue.length)}/{queue.length}
          </span>
        )}
      </div>
      {title && <p className="-mt-3 text-sm font-bold uppercase tracking-wide text-slate-500">{title}</p>}
      {timeUp && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">Time is up: finish this question to see your results.</p>}
      <QuestionCard
        key={`${q.id}-${pos}`}
        question={q}
        concepts={concepts}
        courseId={q.courseId}
        allowHints={allowHints}
        aiAllowed={aiAllowed}
        strict={strict}
        onAnswered={onAnswered}
        onNext={next}
        nextLabel={pos + 1 >= queue.length && !(endsAt && !timeUp) ? 'Finish' : 'Continue'}
      />
    </div>
  );
}

export function SessionEmpty({ onExit, children }: { onExit: () => void; children: React.ReactNode }) {
  return (
    <div className="grid justify-items-center gap-4 py-16 text-center">
      {children}
      <Button variant="secondary" onClick={onExit}>
        Back
      </Button>
    </div>
  );
}
