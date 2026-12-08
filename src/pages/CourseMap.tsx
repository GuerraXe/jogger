import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { Brain, Check, Crown, Dumbbell, Lock, MessageCircleQuestion, Pencil, RotateCcw, Sparkles, Star, Swords, Timer, Wrench } from 'lucide-react';
import { bossUnlocked, lessonUnlocked, nextLesson, unitLessons, unitMastery, unitUnlocked } from '../engine/courseState';
import { STATE_COLOR, STATE_LABEL, STATE_RANK } from '../engine/mastery';
import { isRecurring } from '../engine/misconceptions';
import { saveAiQuestions } from '../db/repo';
import type { MasteryState, Question } from '../db/types';
import { aiReady, callTool, citeIds, groundingFor } from '../ai/client';
import { describeSchedule } from '../engine/scheduler';
import { toastError, useSettings, useUi } from '../store/store';
import { Badge, Button, Card, LinkButton, Notice, ProgressBar, Ring, SectionTitle, Spinner } from '../components/ui';
import { useCourse } from './data';

const OFFSETS = [0, 56, 84, 56, 0, -56, -84, -56];
const STATES: MasteryState[] = ['mastered', 'reliable', 'developing', 'learning', 'needs-review', 'introduced', 'unseen'];

export default function CourseMap() {
  const { id } = useParams();
  const data = useCourse(id);
  const settings = useSettings();
  const push = useUi((s) => s.push);
  const [genBusy, setGenBusy] = useState(false);

  if (data === null) return <Spinner />;
  if (!data) return <Notice tone="error">Course not found.</Notice>;
  const { course, units, lessons, concepts, stats, misconceptions, schedules } = data;
  if (course.status === 'draft') return <Navigate to={`/course/${course.id}/setup`} replace />;
  const next = nextLesson(course, units, lessons);
  const recurring = misconceptions.filter(isRecurring);
  const ai = aiReady(settings) && course.aiConsent;
  const now = Date.now();

  async function generateAiQuestions() {
    setGenBusy(true);
    try {
      const weak = concepts
        .filter((c) => !c.excluded && STATE_RANK[c.masteryState] >= STATE_RANK.introduced)
        .sort((a, b) => a.masteryScore - b.masteryScore)
        .slice(0, 3);
      if (!weak.length) throw new Error('Finish a lesson first: AI questions are made for concepts you have started.');
      const made: Question[] = [];
      for (const c of weak) {
        const { excerpts, refs } = await groundingFor(course.id, `${c.title} ${c.explanation}`, 4);
        const { output } = await callTool('generateQuestions', { concept: { id: c.id, title: c.title, explanation: c.explanation.slice(0, 2000) }, count: 2, excerpts });
        output.questions.forEach((q, i) => {
          made.push({
            id: `${c.id}:ai:${Date.now()}:${i}`,
            courseId: course.id,
            conceptId: c.id,
            type: q.type,
            difficulty: Math.min(3, Math.max(1, q.difficulty)) as 1 | 2 | 3,
            prompt: q.prompt,
            expectedAnswer: q.modelAnswer,
            explanation: q.modelAnswer,
            keywords: q.keyPoints,
            sourceReferences: citeIds(q.sourceIds, refs).length ? citeIds(q.sourceIds, refs) : c.sourceReferences,
            origin: 'ai',
          });
        });
      }
      await saveAiQuestions(made);
      push({ kind: 'info', title: `${made.length} AI questions added`, body: 'They appear in practice and boss battles, marked “AI-generated”.' });
    } catch (e) {
      toastError(e);
    } finally {
      setGenBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-bold uppercase tracking-wide text-slate-500">Course map</p>
            <h1 className="text-3xl font-black tracking-tight">{course.title}</h1>
            <p className="mt-1 text-slate-600 dark:text-slate-300">
              {Math.round(stats.completion * 100)}% complete · {stats.reliablePlus}/{stats.concepts} concepts reliable or better
            </p>
          </div>
          {next && (
            <LinkButton to={`/course/${course.id}/lesson/${next.id}`} size="lg">
              {next.timesCompleted ? 'Replay' : 'Start'}: {next.title}
            </LinkButton>
          )}
        </div>

        <div className="grid gap-10">
          {units.map((u, ui) => {
            const open = unitUnlocked(course, units, ui);
            const ls = unitLessons(u, lessons);
            const bossOpen = bossUnlocked(course, units, lessons, u);
            const m = unitMastery(u, concepts);
            if (!ls.length) return null;
            return (
              <section key={u.id} aria-label={`Unit ${ui + 1}: ${u.title}`}>
                <div className={`rounded-[18px] p-5 text-white shadow-md ${open ? '' : 'grayscale'}`} style={{ background: open ? `linear-gradient(135deg, ${course.color}, #0070B8)` : '#6B7A90' }}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold uppercase tracking-wide opacity-90">Unit {ui + 1}</p>
                      <h2 className="text-2xl font-black">{u.title}</h2>
                      {u.description && <p className="mt-1 text-sm opacity-90">{u.description}</p>}
                    </div>
                    <Ring value={m} size={64} stroke={7} color="#FFFFFF" label={`Unit mastery ${Math.round(m * 100)}%`}>
                      <span className="text-sm font-black">{Math.round(m * 100)}%</span>
                    </Ring>
                  </div>
                  {!open && (
                    <p className="mt-3 flex items-center gap-2 text-sm font-semibold">
                      <Lock className="size-4" aria-hidden /> Pass the previous boss battle to unlock (or turn on “Unlock all units” in Edit).
                    </p>
                  )}
                </div>

                <ol className="mt-6 grid justify-items-center gap-5">
                  {ls.map((l, li) => {
                    const avail = lessonUnlocked(course, units, lessons, l);
                    const done = l.timesCompleted > 0;
                    const isNext = next?.id === l.id;
                    const lm = l.conceptsCovered.reduce((s, cid) => s + (concepts.find((c) => c.id === cid)?.masteryScore ?? 0), 0) / Math.max(1, l.conceptsCovered.length) / 100;
                    const allMastered = l.conceptsCovered.every((cid) => concepts.find((c) => c.id === cid)?.masteryState === 'mastered');
                    const node = (
                      <span
                        className={`relative grid size-[72px] place-items-center rounded-full border-4 transition ${
                          done
                            ? allMastered
                              ? 'border-mastery bg-mastery text-white shadow-[0_5px_0_#0e8c6c]'
                              : 'border-brand bg-brand text-white shadow-[0_5px_0_#0587d0]'
                            : avail
                              ? `border-brand bg-white text-brand-700 shadow-[0_5px_0_#cdebfd] dark:bg-navy-900 ${isNext ? 'animate-unlock' : ''}`
                              : 'border-slate-300 bg-slate-200 text-slate-400 dark:border-navy-700 dark:bg-navy-800'
                        }`}
                      >
                        {done ? allMastered ? <Crown className="size-8" aria-hidden /> : <Check className="size-8" aria-hidden /> : avail ? <Star className="size-8" aria-hidden /> : <Lock className="size-7" aria-hidden />}
                        {done && (
                          <span className="absolute -right-2 -bottom-2 rounded-full bg-white p-0.5 dark:bg-navy-900">
                            <Ring value={lm} size={28} stroke={4} color="#16C79A" label={`Mastery ${Math.round(lm * 100)}%`} />
                          </span>
                        )}
                      </span>
                    );
                    return (
                      <li key={l.id} style={{ transform: `translateX(${OFFSETS[li % OFFSETS.length]}px)` }} className="grid justify-items-center gap-1.5 text-center">
                        {avail ? (
                          <Link to={`/course/${course.id}/lesson/${l.id}`} aria-label={`${l.title}: ${done ? 'completed, replay' : 'start lesson'}`} className="rounded-full">
                            {node}
                          </Link>
                        ) : (
                          <span aria-label={`${l.title}: locked`}>{node}</span>
                        )}
                        <span className="max-w-44 text-sm leading-tight font-bold">{l.title}</span>
                        <span className="text-xs text-slate-500">~{l.estimatedDuration} min</span>
                      </li>
                    );
                  })}
                  <li className="grid justify-items-center gap-1.5 pt-2 text-center">
                    {bossOpen ? (
                      <Link
                        to={`/study/boss?course=${course.id}&unit=${u.id}`}
                        className={`grid size-24 place-items-center rounded-3xl border-4 text-white ${u.bossPassedAt ? 'border-amber-500 bg-xp shadow-[0_6px_0_#b77a0c]' : 'animate-unlock border-milestone bg-milestone shadow-[0_6px_0_#c4462b]'}`}
                        aria-label={`Boss battle for ${u.title}${u.bossPassedAt ? ', passed: rematch' : ''}`}
                      >
                        {u.bossPassedAt ? <Crown className="size-10" aria-hidden /> : <Swords className="size-10" aria-hidden />}
                      </Link>
                    ) : (
                      <span className="grid size-24 place-items-center rounded-3xl border-4 border-slate-300 bg-slate-200 text-slate-400 dark:border-navy-700 dark:bg-navy-800" aria-label="Boss battle locked">
                        <Swords className="size-10" aria-hidden />
                      </span>
                    )}
                    <span className="font-black">Boss battle</span>
                    <span className="text-xs text-slate-500">{u.bossPassedAt ? `Passed · best ${Math.round((u.bestBossScore ?? 0) * 100)}%` : bossOpen ? 'Score 80% to pass' : 'Finish every lesson to unlock'}</span>
                  </li>
                </ol>
              </section>
            );
          })}
        </div>
      </div>

      <aside className="grid content-start gap-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
        <Card className="grid gap-2 p-4">
          <p className="text-sm font-bold uppercase tracking-wide text-slate-500">Train</p>
          <LinkButton to={`/study/review?course=${course.id}`} variant={stats.due ? 'primary' : 'secondary'} icon={<RotateCcw className="size-4" />}>
            Review {stats.due ? `(${stats.due} due)` : ''}
          </LinkButton>
          <LinkButton to={`/study/practice?course=${course.id}`} variant="secondary" icon={<Dumbbell className="size-4" />}>
            Practice
          </LinkButton>
          <LinkButton to={`/study/recall?course=${course.id}`} variant="secondary" icon={<Brain className="size-4" />}>
            Recall
          </LinkButton>
          <LinkButton to={`/focus?course=${course.id}`} variant="secondary" icon={<Timer className="size-4" />}>
            Focus session
          </LinkButton>
          <div className="mt-1 flex flex-wrap gap-2">
            <LinkButton to={`/tutor/${course.id}`} variant="ghost" size="sm" icon={<MessageCircleQuestion className="size-4" />}>
              Tutor
            </LinkButton>
            <LinkButton to={`/course/${course.id}/setup`} variant="ghost" size="sm" icon={<Pencil className="size-4" />}>
              Edit
            </LinkButton>
          </div>
          {ai && (
            <Button variant="ghost" size="sm" busy={genBusy} onClick={generateAiQuestions} icon={<Sparkles className="size-4" />}>
              AI: add scenario questions
            </Button>
          )}
        </Card>

        {recurring.length > 0 && (
          <Card className="border-milestone p-4">
            <SectionTitle>
              <span className="flex items-center gap-2">
                <Wrench className="size-5 text-milestone" aria-hidden /> Fix-it list
              </span>
            </SectionTitle>
            <ul className="grid gap-2">
              {recurring.map((m) => (
                <li key={m.id} className="rounded-xl bg-orange-50 p-3 text-sm dark:bg-orange-950/30">
                  <p className="font-bold">{m.description}</p>
                  <p className="text-xs text-slate-500">
                    Seen {m.count} times{m.remediatedAt ? ` · ${m.correctSince}/2 correct since the Fix-it lesson` : ''}
                  </p>
                  <LinkButton to={`/course/${course.id}/fix/${m.id}`} size="sm" variant="secondary" className="mt-2">
                    {m.remediatedAt ? 'Retest' : 'Fix it'}
                  </LinkButton>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="p-4">
          <SectionTitle>Concept mastery</SectionTitle>
          <div className="mb-3 flex h-3 overflow-hidden rounded-full" role="img" aria-label="Concepts by mastery state">
            {STATES.map((s) => {
              const n = concepts.filter((c) => !c.excluded && c.masteryState === s).length;
              return n ? <div key={s} className={STATE_COLOR[s]} style={{ width: `${(n / Math.max(1, stats.concepts)) * 100}%` }} title={`${STATE_LABEL[s]}: ${n}`} /> : null;
            })}
          </div>
          <ul className="grid gap-2">
            {concepts
              .filter((c) => !c.excluded)
              .map((c) => {
                const s = schedules.find((x) => x.conceptId === c.id);
                return (
                  <li key={c.id} className="text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{c.title}</span>
                      <Badge className={`${STATE_COLOR[c.masteryState]} shrink-0 text-white`}>{STATE_LABEL[c.masteryState]}</Badge>
                    </div>
                    <ProgressBar value={c.masteryScore / 100} height="h-1.5" className="mt-1" color="bg-mastery" label={`${c.title} mastery`} />
                    {s && <p className="mt-0.5 text-[11px] text-slate-500">{describeSchedule(s, now)}</p>}
                  </li>
                );
              })}
          </ul>
        </Card>
      </aside>
    </div>
  );
}
