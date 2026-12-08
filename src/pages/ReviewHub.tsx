import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Brain, CalendarClock, Flame, RotateCcw, Sparkles, Wrench } from 'lucide-react';
import { db } from '../db/db';
import { RECALL_TYPES } from '../db/types';
import { STATE_LABEL } from '../engine/mastery';
import { isRecurring } from '../engine/misconceptions';
import { aiReady, callTool } from '../ai/client';
import { DAY, addDays, dayKey } from '../lib/util';
import { toastError, useSettings } from '../store/store';
import { Badge, Button, Card, Empty, LinkButton, PageHeader, SectionTitle, Spinner } from '../components/ui';

function useReviewData() {
  return useLiveQuery(
    async () => {
      const now = Date.now();
      const courses = (await db.courses.toArray()).filter((c) => c.status === 'active');
      const ids = courses.map((c) => c.id);
      const [concepts, schedules, miscs, days, recent] = await Promise.all([
        db.concepts.where('courseId').anyOf(ids).toArray(),
        db.schedules.where('courseId').anyOf(ids).toArray(),
        db.misconceptions.where('courseId').anyOf(ids).toArray(),
        db.activity.toArray(),
        db.attempts.where('timestamp').above(now - 30 * DAY).toArray(),
      ]);
      const live = new Set(concepts.filter((c) => !c.excluded).map((c) => c.id));
      const sched = schedules.filter((s) => live.has(s.conceptId));
      const due = sched.filter((s) => s.nextReviewAt <= now);
      const forecast = Array.from({ length: 7 }, (_, i) => {
        const end = new Date(addDays(dayKey(now), i + 1) + 'T00:00:00').getTime();
        const start = i === 0 ? 0 : new Date(addDays(dayKey(now), i) + 'T00:00:00').getTime();
        return { day: addDays(dayKey(now), i), count: sched.filter((s) => s.nextReviewAt >= start && s.nextReviewAt < end).length };
      });
      const recall = recent.filter((a) => RECALL_TYPES.has(a.type));
      // Review streak: consecutive days (ending today or yesterday) with at least one review.
      const reviewed = new Set(days.filter((d) => d.reviews > 0).map((d) => d.date));
      let streak = 0;
      let d = dayKey(now);
      if (!reviewed.has(d)) d = addDays(d, -1);
      while (reviewed.has(d)) {
        streak++;
        d = addDays(d, -1);
      }
      return {
        courses,
        concepts,
        due,
        forecast,
        streak,
        recall: { total: recall.length, right: recall.filter((a) => a.correctness >= 0.99).length },
        struggling: concepts
          .filter((c) => !c.excluded && (c.masteryState === 'needs-review' || (sched.find((s) => s.conceptId === c.id)?.lapses ?? 0) >= 2))
          .slice(0, 12),
        miscs: miscs.filter((m) => m.status === 'active' && isRecurring(m)),
        schedules: sched,
      };
    },
    [],
    null,
  );
}

export default function ReviewHub() {
  const data = useReviewData();
  const settings = useSettings();
  const [ai, setAi] = useState<{ ids: string[]; rationale: string; model: string }>();
  const [busy, setBusy] = useState(false);
  if (!data) return <Spinner />;
  const { courses, concepts, due, forecast, streak, recall, struggling, miscs } = data;
  const titleOf = (id: string) => concepts.find((c) => c.id === id)?.title ?? 'Concept';
  const aiCourses = courses.filter((c) => c.aiConsent);
  const max = Math.max(1, ...forecast.map((f) => f.count));

  async function aiOrder() {
    setBusy(true);
    try {
      const now = Date.now();
      const allowed = new Set(aiCourses.map((c) => c.id));
      const list = due
        .filter((s) => allowed.has(s.courseId))
        .slice(0, 200)
        .map((s) => {
          const c = concepts.find((x) => x.id === s.conceptId)!;
          return { id: c.id, title: c.title, state: c.masteryState, overdueDays: Math.max(0, Math.round((now - s.nextReviewAt) / DAY)), lapses: s.lapses };
        });
      const { output, model } = await callTool('generateReviewSession', { minutes: 15, concepts: list });
      const valid = output.conceptIds.filter((id) => list.some((c) => c.id === id));
      setAi({ ids: valid, rationale: output.rationale, model });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Review"
        subtitle="Spaced review keeps what you learned from fading. A little every day beats a lot once a week."
        actions={
          due.length > 0 && (
            <LinkButton to="/study/review?course=all" size="lg" icon={<RotateCcw className="size-5" />}>
              Review {due.length} now
            </LinkButton>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold uppercase text-slate-500">
            <RotateCcw className="size-4" aria-hidden /> Due now
          </p>
          <p className="text-4xl font-black">{due.length}</p>
        </Card>
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold uppercase text-slate-500">
            <Brain className="size-4" aria-hidden /> Recall success (30 days)
          </p>
          <p className="text-4xl font-black">{recall.total ? `${Math.round((recall.right / recall.total) * 100)}%` : '—'}</p>
          <p className="text-sm text-slate-500">
            {recall.right}/{recall.total} answered from memory
          </p>
        </Card>
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold uppercase text-slate-500">
            <Flame className="size-4" aria-hidden /> Review streak
          </p>
          <p className="text-4xl font-black">
            {streak} <span className="text-lg font-bold text-slate-500">day{streak === 1 ? '' : 's'}</span>
          </p>
        </Card>
      </div>

      {courses.length === 0 ? (
        <Empty icon={<RotateCcw className="size-10" />} title="No courses yet" action={<LinkButton to="/import">Import material</LinkButton>}>
          Reviews appear here once you have completed some lessons.
        </Empty>
      ) : (
        <>
          <section>
            <SectionTitle>By course</SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2">
              {courses.map((c) => {
                const n = due.filter((s) => s.courseId === c.id).length;
                return (
                  <Card key={c.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="size-3 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
                      <div className="min-w-0">
                        <p className="truncate font-bold">{c.title}</p>
                        <p className="text-sm text-slate-500">{n ? `${n} due` : 'All caught up'}</p>
                      </div>
                    </div>
                    <LinkButton to={`/study/review?course=${c.id}`} variant={n ? 'primary' : 'secondary'} size="sm">
                      {n ? 'Review' : 'Practise'}
                    </LinkButton>
                  </Card>
                );
              })}
            </div>
          </section>

          <section>
            <SectionTitle>
              <span className="flex items-center gap-2">
                <CalendarClock className="size-5" aria-hidden /> Next 7 days
              </span>
            </SectionTitle>
            <Card className="flex h-40 items-end gap-2 p-4" role="img" aria-label={`Reviews coming up: ${forecast.map((f) => `${f.day}: ${f.count}`).join(', ')}`}>
              {forecast.map((f, i) => (
                <div key={f.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-xs font-bold tabular-nums text-slate-500">{f.count || ''}</span>
                  <div className={`w-full rounded-t-md ${i === 0 ? 'bg-brand' : 'bg-brand/40'}`} style={{ height: `${(f.count / max) * 100}%`, minHeight: f.count ? 4 : 0 }} />
                  <span className="text-xs text-slate-500">{i === 0 ? 'Today' : new Date(f.day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' })}</span>
                </div>
              ))}
            </Card>
          </section>

          {(struggling.length > 0 || miscs.length > 0) && (
            <section>
              <SectionTitle>Struggling concepts</SectionTitle>
              <Card className="divide-y divide-slate-200 dark:divide-navy-700">
                {miscs.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 p-4">
                    <div>
                      <p className="flex items-center gap-2 font-bold">
                        <Wrench className="size-4 text-milestone" aria-hidden /> {titleOf(m.conceptId)}
                      </p>
                      <p className="text-sm text-slate-600 dark:text-slate-300">{m.description}</p>
                    </div>
                    <LinkButton to={`/course/${m.courseId}/fix/${m.id}`} size="sm" variant="secondary">
                      Fix it
                    </LinkButton>
                  </div>
                ))}
                {struggling.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3 p-4">
                    <p className="font-bold">{c.title}</p>
                    <Badge className="bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200">{STATE_LABEL[c.masteryState]}</Badge>
                  </div>
                ))}
              </Card>
            </section>
          )}

          {aiReady(settings) && aiCourses.length > 0 && due.length > 0 && (
            <section>
              <SectionTitle>AI review plan</SectionTitle>
              <Card className="grid gap-3 p-5">
                {!ai ? (
                  <>
                    <p className="text-slate-600 dark:text-slate-300">Ask the AI to pick the 15 minutes of reviews that matter most today. Only concept titles and review stats are sent, no text from your material.</p>
                    <Button variant="secondary" onClick={aiOrder} busy={busy} icon={<Sparkles className="size-4" />} className="w-fit">
                      Suggest a review plan
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="flex items-center gap-2 text-sm font-bold text-violet-700 dark:text-violet-300">
                      <Sparkles className="size-4" aria-hidden /> Suggested by {ai.model}
                    </p>
                    <p>{ai.rationale}</p>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{ai.ids.map(titleOf).join(' · ')}</p>
                    {ai.ids.length > 0 && (
                      <LinkButton to={`/study/review?course=all&concepts=${ai.ids.join(',')}`} className="w-fit">
                        Start this review
                      </LinkButton>
                    )}
                  </>
                )}
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  );
}
