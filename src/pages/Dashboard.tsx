import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { BookOpen, Flame, Play, RotateCcw, Snowflake, Sparkles, Target, Timer, Trophy, Upload } from 'lucide-react';
import { db, getProfile } from '../db/db';
import { displayedStreak, levelFor, questsFor } from '../engine/game';
import { nextLesson } from '../engine/courseState';
import { addDays, dayKey, parseDayKey } from '../lib/util';
import { useProfile, useToday } from '../store/store';
import { asset, useDueCount } from '../components/AppShell';
import { Badge, Button, Card, LinkButton, ProgressBar, Ring, SectionTitle } from '../components/ui';
import { useCourseSummaries } from './data';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function Onboarding() {
  const [name, setName] = useState('');
  const save = async () => {
    const p = await getProfile();
    await db.profile.put({ ...p, name: name.trim(), onboarded: true });
  };
  return (
    <Card className="mb-6 overflow-hidden">
      <div className="grid gap-6 p-6 sm:grid-cols-[1fr_auto] sm:items-center">
        <div>
          <img src={asset('brand/jogger-lockup-horizontal.svg')} alt="jogger" className="mb-3 h-10 dark:hidden" />
          <img src={asset('brand/jogger-lockup-horizontal-white.svg')} alt="jogger" className="mb-3 hidden h-10 dark:block" />
          <h1 className="text-2xl font-black">Welcome to Jogger. Keep your knowledge moving.</h1>
          <ol className="mt-3 grid gap-1 text-slate-600 dark:text-slate-300">
            <li>1. Upload your course material (PDF, Word, PowerPoint, text or Markdown).</li>
            <li>2. Jogger builds units, lessons and questions from it, and you edit the plan.</li>
            <li>3. Learn. Recall. Repeat. Mistakes come back until you have fixed them.</li>
          </ol>
          <p className="mt-3 text-sm text-slate-500">Everything stays in this browser. No account needed.</p>
        </div>
        <form
          className="grid gap-2 sm:w-64"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="label" htmlFor="name">
            What should we call you? (optional)
          </label>
          <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" />
          <Button type="submit">Let&apos;s go</Button>
        </form>
      </div>
    </Card>
  );
}

export default function Dashboard() {
  const profile = useProfile();
  const today = useToday();
  const courses = useCourseSummaries();
  const due = useDueCount();
  const date = dayKey();
  const lvl = levelFor(profile.xp);
  const streak = displayedStreak(profile, date);
  const quests = questsFor(date);
  const week = useLiveQuery(async () => {
    const days = Array.from({ length: 7 }, (_, i) => addDays(date, i - 6));
    const rows = await db.activity.bulkGet(days);
    return days.map((d, i) => ({ date: d, xp: rows[i]?.xp ?? 0, attempts: rows[i]?.attempts ?? 0, correct: rows[i]?.correct ?? 0 }));
  }, [date]);
  const cont = useLiveQuery(async () => {
    const all = await db.courses.toArray();
    const sorted = all.filter((c) => c.status === 'active').sort((a, b) => (b.lastStudiedAt ?? 0) - (a.lastStudiedAt ?? 0));
    for (const c of sorted) {
      const units = (await db.units.where('courseId').equals(c.id).toArray()).sort((a, b) => a.order - b.order);
      const lessons = await db.lessons.where('courseId').equals(c.id).toArray();
      const l = nextLesson(c, units, lessons);
      if (l) return { course: c, lesson: l };
    }
    return null;
  }, []);
  const maxXp = Math.max(profile.dailyGoal, ...(week ?? []).map((d) => d.xp));
  const weekAttempts = (week ?? []).reduce((s, d) => s + d.attempts, 0);
  const weekCorrect = (week ?? []).reduce((s, d) => s + d.correct, 0);

  return (
    <div className="grid gap-6">
      {!profile.onboarded && <Onboarding />}

      <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="relative overflow-hidden p-6">
          <div className="absolute -top-10 -right-10 size-40 rounded-full opacity-15" style={{ background: 'var(--accent)' }} aria-hidden />
          <p className="font-semibold text-slate-500 dark:text-slate-400">{greeting()}{profile.name ? `, ${profile.name}` : ''}!</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">Your Daily Run</h1>
          <div className="mt-4 flex items-center gap-4">
            <Ring value={today.xp / Math.max(1, profile.dailyGoal)} size={76} stroke={8} color="#FFB020" label={`${today.xp} of ${profile.dailyGoal} XP today`}>
              <Sparkles className="size-6 text-xp" aria-hidden />
            </Ring>
            <div>
              <p className="text-2xl font-black">
                {today.xp} <span className="text-base font-bold text-slate-500">/ {profile.dailyGoal} XP</span>
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300">{today.xp >= profile.dailyGoal ? 'Daily goal reached. Personal Best pace!' : 'Keep Moving: a short Sprint gets you there.'}</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {cont ? (
              <LinkButton to={`/course/${cont.course.id}/lesson/${cont.lesson.id}`} size="lg" icon={<Play className="size-5" />}>
                Continue: {cont.lesson.title}
              </LinkButton>
            ) : courses?.length ? (
              <LinkButton to="/library" size="lg" icon={<BookOpen className="size-5" />}>
                Open a course
              </LinkButton>
            ) : (
              <LinkButton to="/import" size="lg" icon={<Upload className="size-5" />}>
                Upload course material
              </LinkButton>
            )}
            {due > 0 && (
              <LinkButton to="/study/review?course=all" variant="secondary" size="lg" icon={<RotateCcw className="size-5" />}>
                Review {due} due
              </LinkButton>
            )}
            <LinkButton to="/focus" variant="ghost" size="lg" icon={<Timer className="size-5" />}>
              Focus
            </LinkButton>
          </div>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-bold uppercase tracking-wide text-slate-500">Level {lvl.level}</p>
                <p className="text-xl font-black">{lvl.name}</p>
              </div>
              <Trophy className="size-8" style={{ color: 'var(--accent)' }} aria-hidden />
            </div>
            <ProgressBar value={lvl.progress} className="mt-3" color="bg-xp" label="Progress to next level" />
            <p className="mt-1 text-xs text-slate-500">{lvl.next ? `${profile.xp.toLocaleString()} / ${lvl.next.toLocaleString()} XP to the next level` : 'Top level reached'}</p>
          </Card>
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-bold uppercase tracking-wide text-slate-500">Daily Run streak</p>
                <p className="text-xl font-black text-streak">
                  {streak} day{streak === 1 ? '' : 's'}
                </p>
              </div>
              <Flame className="size-8 text-streak" aria-hidden />
            </div>
            <div className="mt-3 grid grid-cols-7 gap-1.5" aria-label="This week">
              {(week ?? []).map((d) => {
                const frozen = profile.frozenDates.includes(d.date);
                return (
                  <div key={d.date} className="grid justify-items-center gap-1 text-[11px] font-bold text-slate-500">
                    <span>{parseDayKey(d.date).toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
                    <span
                      className={`grid size-7 place-items-center rounded-full ${d.xp > 0 ? 'bg-streak text-white' : frozen ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 dark:bg-navy-800'}`}
                      title={`${d.date}: ${d.xp} XP${frozen ? ' (freeze used)' : ''}`}
                    >
                      {d.xp > 0 ? <Flame className="size-4" aria-label="studied" /> : frozen ? <Snowflake className="size-4" aria-label="freeze" /> : ''}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Longest {profile.longestStreak} · {profile.freezes} freeze{profile.freezes === 1 ? '' : 's'} saved. Missing a day never deletes progress.
            </p>
          </Card>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle>
            <span className="flex items-center gap-2">
              <Target className="size-5 text-streak" aria-hidden /> Daily quests
            </span>
          </SectionTitle>
          <ul className="grid gap-3">
            {quests.map((q) => {
              const p = Math.min(q.target, q.progress(today));
              const done = today.questsDone.includes(q.id);
              return (
                <li key={q.id}>
                  <div className="mb-1 flex justify-between gap-2 text-sm font-semibold">
                    <span className={done ? 'text-emerald-700 line-through dark:text-emerald-300' : ''}>{q.title}</span>
                    <span className="tabular-nums text-slate-500">
                      {p}/{q.target}
                    </span>
                  </div>
                  <ProgressBar value={p / q.target} color={done ? 'bg-mastery' : 'bg-streak'} label={q.title} />
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-slate-500">+20 XP per quest, +25 for all three.</p>
        </Card>
        <Card className="p-5">
          <SectionTitle>This week</SectionTitle>
          <div className="flex h-32 items-end gap-2" role="img" aria-label="XP earned per day this week">
            {(week ?? []).map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                <div className="w-full rounded-t-md bg-xp/90" style={{ height: `${Math.max(2, (d.xp / Math.max(1, maxXp)) * 100)}%` }} title={`${d.xp} XP`} />
                <span className="text-[11px] font-bold text-slate-500">{parseDayKey(d.date).toLocaleDateString(undefined, { weekday: 'short' })}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            {weekAttempts ? `${weekCorrect} of ${weekAttempts} answers correct (${Math.round((weekCorrect / weekAttempts) * 100)}%).` : 'No answers yet this week.'}{' '}
            <Link to="/analytics" className="font-bold text-brand-700 hover:underline dark:text-brand-300">
              See progress
            </Link>
          </p>
        </Card>
      </section>

      <section>
        <SectionTitle action={<LinkButton to="/import" variant="secondary" size="sm" icon={<Upload className="size-4" />}>New course</LinkButton>}>Your courses</SectionTitle>
        {courses && courses.length === 0 && (
          <Card className="p-6 text-center text-slate-600 dark:text-slate-300">
            No courses yet. Upload your notes, slides or textbook chapters and Jogger turns them into a learning game.
          </Card>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(courses ?? []).slice(0, 6).map((c) => (
            <Link key={c.id} to={c.status === 'draft' ? `/course/${c.id}/setup` : `/course/${c.id}`} className="card block p-5 transition hover:-translate-y-0.5 hover:shadow-md">
              <div className="mb-3 h-1.5 w-12 rounded-full" style={{ background: c.color }} />
              <p className="font-black">{c.title}</p>
              {c.status === 'draft' ? (
                <Badge className="mt-2 bg-amber-100 text-amber-900">Review the plan to start</Badge>
              ) : (
                <>
                  <ProgressBar value={c.stats.completion} className="mt-3" label={`${c.title} completion`} />
                  <p className="mt-2 text-xs text-slate-500">
                    {Math.round(c.stats.completion * 100)}% complete · {c.stats.mastered} mastered · {c.stats.due} due
                  </p>
                </>
              )}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
