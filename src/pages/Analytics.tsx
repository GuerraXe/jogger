import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Activity, Brain, CalendarCheck, Clock, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { db } from '../db/db';
import { RECALL_TYPES, type Attempt } from '../db/types';
import { STATE_LABEL, STATE_RANK, computeMastery } from '../engine/mastery';
import { isRecurring } from '../engine/misconceptions';
import { unitLessons, unitMastery } from '../engine/courseState';
import { aiReady, callTool } from '../ai/client';
import { DAY, addDays, dayKey, formatDuration } from '../lib/util';
import { toastError, useSettings } from '../store/store';
import { BarChart, StatTile } from '../components/charts';
import { Button, Card, Empty, LinkButton, PageHeader, ProgressBar, SectionTitle, Spinner } from '../components/ui';

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

function useAnalytics(courseId: string) {
  return useLiveQuery(
    async () => {
      const now = Date.now();
      const courses = (await db.courses.toArray()).filter((c) => c.status === 'active');
      const ids = courseId === 'all' ? courses.map((c) => c.id) : [courseId];
      const [units, lessons, concepts, attempts, schedules, miscs, days] = await Promise.all([
        db.units.where('courseId').anyOf(ids).toArray(),
        db.lessons.where('courseId').anyOf(ids).toArray(),
        db.concepts.where('courseId').anyOf(ids).toArray(),
        db.attempts.where('courseId').anyOf(ids).toArray(),
        db.schedules.where('courseId').anyOf(ids).toArray(),
        db.misconceptions.where('courseId').anyOf(ids).toArray(),
        db.activity.toArray(),
      ]);
      units.sort((a, b) => a.order - b.order);
      const byConcept = new Map<string, Attempt[]>();
      for (const a of attempts) byConcept.set(a.conceptId, [...(byConcept.get(a.conceptId) ?? []), a]);
      const sched = new Map(schedules.map((s) => [s.conceptId, s]));

      // Improving / declining: mastery now versus a week ago.
      const changes = concepts
        .filter((c) => !c.excluded && byConcept.has(c.id))
        .map((c) => {
          const s = sched.get(c.id);
          const before = computeMastery(byConcept.get(c.id)!, { introduced: !!c.introducedAt && c.introducedAt <= now - 7 * DAY, ...(s ? { schedule: s } : {}), now: now - 7 * DAY });
          return { concept: c, before: before.score, delta: c.masteryScore - before.score, beforeState: before.state };
        });
      const improving = changes.filter((x) => x.delta >= 10).sort((a, b) => b.delta - a.delta).slice(0, 6);
      const declining = changes.filter((x) => x.delta <= -10 || (STATE_RANK[x.beforeState] >= STATE_RANK.developing && x.concept.masteryState === 'needs-review')).sort((a, b) => a.delta - b.delta).slice(0, 6);

      // Accuracy over the last 14 days.
      const daysList = Array.from({ length: 14 }, (_, i) => addDays(dayKey(now), i - 13));
      const accuracy = daysList.map((d) => {
        const list = attempts.filter((a) => dayKey(a.timestamp) === d);
        const right = list.filter((a) => a.correctness >= 0.99).length;
        return { day: d, total: list.length, right };
      });

      const recall = attempts.filter((a) => RECALL_TYPES.has(a.type));
      const recog = attempts.filter((a) => !RECALL_TYPES.has(a.type));
      const dayMap = new Map(days.map((d) => [d.date, d]));
      const last28 = Array.from({ length: 28 }, (_, i) => addDays(dayKey(now), i - 27));
      const weekMs = last28.slice(-7).reduce((s, d) => s + (dayMap.get(d)?.studyMs ?? 0), 0);
      const reachedReliable = changes.filter((x) => STATE_RANK[x.concept.masteryState] >= STATE_RANK.reliable && STATE_RANK[x.beforeState] < STATE_RANK.reliable).length;

      return {
        courses,
        units,
        lessons,
        concepts,
        attempts,
        miscs,
        improving,
        declining,
        accuracy,
        recall: { right: recall.filter((a) => a.correctness >= 0.99).length, total: recall.length },
        recog: { right: recog.filter((a) => a.correctness >= 0.99).length, total: recog.length },
        consistency: last28.map((d) => ({ day: d, reviews: dayMap.get(d)?.reviews ?? 0, ms: dayMap.get(d)?.studyMs ?? 0 })),
        weekMs,
        reachedReliable,
      };
    },
    [courseId],
    null,
  );
}

export default function Analytics() {
  const [courseId, setCourseId] = useState('all');
  const data = useAnalytics(courseId);
  const settings = useSettings();
  const [weak, setWeak] = useState<{ patterns: { title: string; concepts: string[]; explanation: string; fix: string }[]; summary: string; model: string }>();
  const [plan, setPlan] = useState<{ days: { date: string; focus: string; tasks: string[] }[]; advice: string; model: string }>();
  const [busy, setBusy] = useState('');
  const [minutes, setMinutes] = useState(30);

  if (!data) return <Spinner />;
  const course = data.courses.find((c) => c.id === courseId);
  const aiOk = aiReady(settings) && !!course?.aiConsent;
  const titleOf = (id?: string) => data.concepts.find((c) => c.id === id)?.title;

  async function aiWeak() {
    if (!course) return;
    setBusy('weak');
    try {
      const qs = new Map((await db.questions.where('courseId').equals(course.id).toArray()).map((q) => [q.id, q]));
      const mistakes = data!.attempts
        .filter((a) => a.correctness < 0.5)
        .slice(-60)
        .map((a) => ({ concept: titleOf(a.conceptId) ?? '?', question: (qs.get(a.questionId)?.prompt ?? '').slice(0, 600), answer: a.response.slice(0, 400), ...(a.confusedWithConceptId ? { confusedWith: titleOf(a.confusedWithConceptId) ?? '' } : {}) }));
      const { output, model } = await callTool('identifyWeaknesses', { courseTitle: course.title, mistakes, misconceptions: data!.miscs.filter(isRecurring).map((m) => m.description.slice(0, 300)).slice(0, 30) });
      setWeak({ ...output, model });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy('');
    }
  }

  async function aiPlan() {
    if (!course) return;
    setBusy('plan');
    try {
      const { output, model } = await callTool('generateStudyPlan', {
        courseTitle: course.title,
        today: dayKey(),
        ...(course.examDate ? { examDate: course.examDate } : {}),
        minutesPerDay: minutes,
        units: data!.units.slice(0, 40).map((u) => ({
          title: u.title,
          lessonsLeft: unitLessons(u, data!.lessons).filter((l) => l.timesCompleted === 0).length,
          mastery: Math.round(unitMastery(u, data!.concepts) * 100),
          weakConcepts: data!.concepts.filter((c) => c.unitId === u.id && !c.excluded && (c.masteryState === 'needs-review' || c.masteryState === 'learning')).map((c) => c.title).slice(0, 8),
        })),
      });
      setPlan({ ...output, model });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy('');
    }
  }

  if (!data.courses.length)
    return (
      <div className="grid gap-6">
        <PageHeader title="Progress" />
        <Empty icon={<Activity className="size-10" />} title="Nothing to show yet" action={<LinkButton to="/import">Import material</LinkButton>}>
          Your progress appears here as you study.
        </Empty>
      </div>
    );

  const answered = data.accuracy.reduce((s, d) => s + d.total, 0);
  const reviewDays = data.consistency.filter((d) => d.reviews > 0).length;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Progress"
        subtitle="Based on what you can demonstrate, not just time spent."
        actions={
          <select className="input w-auto" value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label="Course">
            <option value="all">All courses</option>
            {data.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile icon={<Clock className="size-4" aria-hidden />} label="Study time, 7 days" value={formatDuration(data.weekMs)} sub={`${data.reachedReliable} concept${data.reachedReliable === 1 ? '' : 's'} became reliable this week`} />
        <StatTile icon={<Brain className="size-4" aria-hidden />} label="Recall success" value={pct(data.recall.right, data.recall.total)} sub={`From memory · ${data.recall.total} answers`} />
        <StatTile icon={<Activity className="size-4" aria-hidden />} label="Recognition" value={pct(data.recog.right, data.recog.total)} sub={`Choosing an answer · ${data.recog.total} answers`} />
        <StatTile icon={<CalendarCheck className="size-4" aria-hidden />} label="Review days" value={`${reviewDays}/28`} sub="Days with at least one review" />
      </div>

      <section>
        <SectionTitle>Accuracy, last 14 days</SectionTitle>
        <Card className="p-5">
          {answered ? (
            <BarChart
              caption="Daily accuracy"
              max={100}
              data={data.accuracy.map((d) => ({
                label: new Date(d.day + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
                value: d.total ? Math.round((d.right / d.total) * 100) : 0,
                display: d.total ? `${Math.round((d.right / d.total) * 100)}% of ${d.total}` : 'no answers',
              }))}
            />
          ) : (
            <p className="text-slate-500">Answer some questions to see your accuracy over time.</p>
          )}
        </Card>
      </section>

      <section>
        <SectionTitle>Mastery by unit</SectionTitle>
        <Card className="grid gap-4 p-5">
          {data.units.map((u) => {
            const list = data.concepts.filter((c) => c.unitId === u.id && !c.excluded);
            if (!list.length) return null;
            const m = unitMastery(u, data.concepts);
            return (
              <div key={u.id} className="grid gap-1">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="truncate font-bold">
                    {courseId === 'all' && <span className="font-normal text-slate-500">{data.courses.find((c) => c.id === u.courseId)?.title} · </span>}
                    {u.title}
                  </span>
                  <span className="tabular-nums text-slate-500">
                    {Math.round(m * 100)}% · {list.filter((c) => STATE_RANK[c.masteryState] >= STATE_RANK.reliable).length}/{list.length} reliable
                  </span>
                </div>
                <ProgressBar value={m} color="bg-mastery" label={`${u.title} mastery`} />
              </div>
            );
          })}
        </Card>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="grid content-start gap-3 p-5">
          <h2 className="flex items-center gap-2 font-extrabold">
            <TrendingUp className="size-5 text-mastery" aria-hidden /> Improving this week
          </h2>
          {data.improving.length ? (
            <ul className="grid gap-1">
              {data.improving.map((x) => (
                <li key={x.concept.id} className="flex justify-between gap-2">
                  <span className="truncate">{x.concept.title}</span>
                  <span className="shrink-0 font-bold tabular-nums text-mastery">+{x.delta}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Nothing yet. Mastery grows with correct answers spread over several days.</p>
          )}
        </Card>
        <Card className="grid content-start gap-3 p-5">
          <h2 className="flex items-center gap-2 font-extrabold">
            <TrendingDown className="size-5 text-milestone" aria-hidden /> Slipping
          </h2>
          {data.declining.length ? (
            <ul className="grid gap-1">
              {data.declining.map((x) => (
                <li key={x.concept.id} className="flex justify-between gap-2">
                  <span className="truncate">{x.concept.title}</span>
                  <span className="shrink-0 text-sm font-bold text-milestone">{x.delta < 0 ? x.delta : STATE_LABEL[x.concept.masteryState]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Nothing is slipping. Keep Moving!</p>
          )}
          {data.declining.length > 0 && (
            <LinkButton to={`/study/review?course=${courseId}`} size="sm" variant="secondary" className="w-fit">
              Review now
            </LinkButton>
          )}
        </Card>
      </div>

      <section>
        <SectionTitle>Review consistency, last 28 days</SectionTitle>
        <Card className="p-5">
          <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-14" role="img" aria-label={`Reviewed on ${reviewDays} of the last 28 days`}>
            {data.consistency.map((d) => (
              <div
                key={d.day}
                title={`${d.day}: ${d.reviews} reviews, ${formatDuration(d.ms)}`}
                className={`aspect-square rounded-md ${d.reviews >= 10 ? 'bg-brand' : d.reviews > 0 ? 'bg-brand/45' : d.ms > 0 ? 'bg-brand/15' : 'bg-slate-100 dark:bg-navy-800'}`}
              />
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">Darker = more reviews that day. Faint = studied without reviewing.</p>
        </Card>
      </section>

      <section>
        <SectionTitle>AI coaching</SectionTitle>
        {!course ? (
          <Card className="p-5 text-slate-500">Choose a single course above to get AI coaching for it.</Card>
        ) : !aiOk ? (
          <Card className="p-5 text-slate-500">AI coaching needs an AI Worker (Settings → AI) and AI allowed for this course (course setup). Everything above works without it.</Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="grid content-start gap-3 p-5">
              <h3 className="font-extrabold">Mistake patterns</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">Sends your recent wrong answers (question, your answer, concept) to find what they have in common.</p>
              <Button variant="secondary" onClick={aiWeak} busy={busy === 'weak'} icon={<Sparkles className="size-4" />} className="w-fit" disabled={!data.attempts.some((a) => a.correctness < 0.5)}>
                Find patterns
              </Button>
              {weak && (
                <div className="grid gap-3">
                  <p>{weak.summary}</p>
                  {weak.patterns.map((p) => (
                    <div key={p.title} className="rounded-xl bg-slate-50 p-3 dark:bg-navy-800">
                      <p className="font-bold">{p.title}</p>
                      <p className="text-sm text-slate-500">{p.concepts.join(', ')}</p>
                      <p className="mt-1 text-sm">{p.explanation}</p>
                      <p className="mt-1 text-sm">
                        <strong>Fix:</strong> {p.fix}
                      </p>
                    </div>
                  ))}
                  <p className="text-xs text-slate-500">Generated by {weak.model}. AI analysis can be wrong.</p>
                </div>
              )}
            </Card>
            <Card className="grid content-start gap-3 p-5">
              <h3 className="font-extrabold">Study plan</h3>
              <label className="flex items-center gap-2 text-sm">
                Minutes per day
                <input type="number" className="input w-24 py-1" min={5} max={600} value={minutes} onChange={(e) => setMinutes(Math.max(5, Math.min(600, Number(e.target.value) || 30)))} />
              </label>
              <Button variant="secondary" onClick={aiPlan} busy={busy === 'plan'} icon={<Sparkles className="size-4" />} className="w-fit">
                Make a plan{course.examDate ? ` to ${course.examDate}` : ''}
              </Button>
              {plan && (
                <div className="grid gap-2">
                  <p>{plan.advice}</p>
                  <ol className="grid gap-2">
                    {plan.days.map((d) => (
                      <li key={d.date + d.focus} className="rounded-xl bg-slate-50 p-3 dark:bg-navy-800">
                        <p className="font-bold">
                          {d.date} · {d.focus}
                        </p>
                        <ul className="list-disc pl-5 text-sm">
                          {d.tasks.map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ol>
                  <p className="text-xs text-slate-500">Generated by {plan.model}.</p>
                </div>
              )}
            </Card>
          </div>
        )}
      </section>
    </div>
  );
}
