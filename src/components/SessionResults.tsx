import type { ReactNode } from 'react';
import { CheckCircle2, CircleAlert, Medal, XCircle } from 'lucide-react';
import type { Concept } from '../db/types';
import type { SessionResult } from './SessionRunner';
import { Card } from './ui';

export interface ConceptTally {
  concept: Concept;
  right: number;
  total: number;
  confusedWith?: Concept;
}

export function tallyByConcept(results: SessionResult[], concepts: Concept[]): ConceptTally[] {
  const map = new Map<string, ConceptTally>();
  for (const r of results) {
    const c = concepts.find((x) => x.id === r.question.conceptId);
    if (!c) continue;
    const t = map.get(c.id) ?? { concept: c, right: 0, total: 0 };
    t.total++;
    if (r.correctness >= 0.99) t.right++;
    if (r.confusedWithConceptId) {
      const o = concepts.find((x) => x.id === r.confusedWithConceptId);
      if (o) t.confusedWith = o;
    }
    map.set(c.id, t);
  }
  return [...map.values()].sort((a, b) => a.right / a.total - b.right / b.total);
}

export function SessionResults({
  title,
  icon,
  results,
  concepts,
  xp,
  extra,
  actions,
  detailed = false,
}: {
  title: string;
  icon?: ReactNode;
  results: SessionResult[];
  concepts: Concept[];
  xp: number;
  extra?: ReactNode;
  actions: ReactNode;
  detailed?: boolean;
}) {
  const right = results.filter((r) => r.correctness >= 0.99).length;
  const pct = results.length ? Math.round((right / results.length) * 100) : 0;
  const tally = tallyByConcept(results, concepts);
  const weak = tally.filter((t) => t.right < t.total);
  const strong = tally.filter((t) => t.right === t.total);
  return (
    <div className="grid animate-pop gap-6 py-4">
      <div className="grid justify-items-center gap-3 text-center">
        <div className="grid size-24 place-items-center rounded-full bg-gradient-to-br from-brand to-mastery text-white shadow-lg">{icon ?? <Medal className="size-12" aria-hidden />}</div>
        <h1 className="text-3xl font-black">{title}</h1>
        <div className="flex flex-wrap justify-center gap-3">
          <Card className="px-5 py-3">
            <p className="text-xs font-bold uppercase text-slate-500">Correct</p>
            <p className="text-2xl font-black">
              {right}/{results.length}
            </p>
          </Card>
          <Card className="px-5 py-3">
            <p className="text-xs font-bold uppercase text-slate-500">Accuracy</p>
            <p className="text-2xl font-black">{pct}%</p>
          </Card>
          <Card className="px-5 py-3">
            <p className="text-xs font-bold uppercase text-slate-500">XP</p>
            <p className="text-2xl font-black text-amber-600 dark:text-xp">+{xp}</p>
          </Card>
        </div>
        {extra}
      </div>

      {(weak.length > 0 || detailed) && (
        <Card className="grid gap-3 p-5">
          <h2 className="font-extrabold">{weak.length ? 'Worth another look' : 'Everything held up'}</h2>
          {weak.length === 0 && <p className="text-slate-600 dark:text-slate-300">No misses this time. These concepts move further out in your review schedule.</p>}
          <ul className="grid gap-2">
            {weak.map((t) => (
              <li key={t.concept.id} className="flex items-start gap-2">
                {t.right === 0 ? <XCircle className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden /> : <CircleAlert className="mt-0.5 size-5 shrink-0 text-amber-500" aria-hidden />}
                <span>
                  <strong>{t.concept.title}</strong>{' '}
                  <span className="text-slate-500">
                    ({t.right}/{t.total})
                  </span>
                  {t.confusedWith && <span className="block text-sm text-slate-600 dark:text-slate-300">Mixed up with {t.confusedWith.title}.</span>}
                  {detailed && <span className="block text-sm text-slate-600 dark:text-slate-300">{t.concept.explanation.slice(0, 220)}</span>}
                </span>
              </li>
            ))}
          </ul>
          {detailed && strong.length > 0 && (
            <p className="flex flex-wrap items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
              <CheckCircle2 className="size-4 text-mastery" aria-hidden /> Solid: {strong.map((t) => t.concept.title).join(', ')}
            </p>
          )}
        </Card>
      )}
      <div className="flex flex-wrap justify-center gap-2">{actions}</div>
    </div>
  );
}
