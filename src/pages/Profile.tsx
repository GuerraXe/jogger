import { useLiveQuery } from 'dexie-react-hooks';
import { Award, Flame, Lock, Snowflake, Star, Trophy } from 'lucide-react';
import { db } from '../db/db';
import { ACCENTS, ACHIEVEMENTS, LEVELS, MAX_FREEZES, displayedStreak, levelFor } from '../engine/game';
import { dayKey, relativeTime } from '../lib/util';
import { useProfile } from '../store/store';
import { Card, PageHeader, ProgressBar, SectionTitle } from '../components/ui';

export default function Profile() {
  const p = useProfile();
  const lvl = levelFor(p.xp);
  const recent = useLiveQuery(() => db.xpEvents.orderBy('timestamp').reverse().limit(12).toArray(), [], []);
  const owned = new Map(p.achievements.map((a) => [a.id, a.unlockedAt]));
  const streak = displayedStreak(p, dayKey());

  return (
    <div className="grid gap-8">
      <PageHeader title={p.name ? `${p.name}’s profile` : 'Your profile'} />

      <Card className="relative grid gap-4 overflow-hidden p-6 sm:grid-cols-[auto_1fr] sm:items-center">
        <div className="absolute -top-16 -right-16 size-56 rounded-full opacity-15" style={{ background: 'var(--accent)' }} aria-hidden />
        <div className="grid size-24 place-items-center rounded-full text-4xl font-black text-white shadow-lg" style={{ background: 'var(--accent)' }}>
          {lvl.level}
        </div>
        <div className="grid gap-2">
          <p className="text-sm font-bold uppercase text-slate-500">Level {lvl.level}</p>
          <h2 className="text-3xl font-black">
            {lvl.name}
            {lvl.level === LEVELS.length && <Star className="ml-2 inline size-7 fill-xp text-xp" aria-label="Master badge" />}
          </h2>
          <ProgressBar value={lvl.progress} color="bg-xp" label="Progress to next level" />
          <p className="text-sm text-slate-500">{lvl.next ? `${p.xp.toLocaleString()} / ${lvl.next.toLocaleString()} XP to ${LEVELS[lvl.level].name}` : `${p.xp.toLocaleString()} XP · top level reached`}</p>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold uppercase text-slate-500">
            <Flame className="size-4 text-streak" aria-hidden /> Daily Run streak
          </p>
          <p className="text-3xl font-black">{streak}</p>
          <p className="text-sm text-slate-500">Personal Best: {p.longestStreak} days</p>
        </Card>
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold uppercase text-slate-500">
            <Snowflake className="size-4 text-brand" aria-hidden /> Streak freezes
          </p>
          <p className="text-3xl font-black">
            {p.freezes}/{MAX_FREEZES}
          </p>
          <p className="text-sm text-slate-500">Earn one every 7 days in a row. Used automatically.</p>
        </Card>
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-bold uppercase text-slate-500">
            <Award className="size-4 text-milestone" aria-hidden /> Milestones
          </p>
          <p className="text-3xl font-black">
            {p.achievements.length}/{ACHIEVEMENTS.length}
          </p>
        </Card>
      </div>

      <section>
        <SectionTitle>Milestones</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ACHIEVEMENTS.map((a) => {
            const at = owned.get(a.id);
            return (
              <Card key={a.id} className={`flex items-start gap-3 p-4 ${at ? '' : 'opacity-60'}`}>
                <div className={`grid size-12 shrink-0 place-items-center rounded-2xl ${at ? 'bg-gradient-to-br from-xp to-milestone text-white' : 'bg-slate-100 text-slate-400 dark:bg-navy-800'}`}>
                  {at ? <Trophy className="size-6" aria-hidden /> : <Lock className="size-5" aria-hidden />}
                </div>
                <div>
                  <p className="font-extrabold">{a.title}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{a.description}</p>
                  {at && <p className="text-xs text-slate-500">Unlocked {relativeTime(at)}</p>}
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      <section>
        <SectionTitle>Levels and rewards</SectionTitle>
        <Card className="divide-y divide-slate-200 dark:divide-navy-700">
          {LEVELS.map((l, i) => {
            const accent = ACCENTS[i];
            const reached = lvl.level > i;
            return (
              <div key={l.name} className="flex items-center gap-3 p-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-full font-black text-white" style={{ background: reached ? accent?.color : '#94a3b8' }}>
                  {i + 1}
                </span>
                <div className="flex-1">
                  <p className="font-bold">{l.name}</p>
                  <p className="text-sm text-slate-500">
                    {l.xp.toLocaleString()} XP · {l.reward}
                  </p>
                </div>
                {!reached && <Lock className="size-4 text-slate-400" aria-label="Locked" />}
              </div>
            );
          })}
        </Card>
        <p className="mt-2 text-sm text-slate-500">Rewards are cosmetic. Pick your accent in Settings.</p>
      </section>

      {recent.length > 0 && (
        <section>
          <SectionTitle>Recent XP</SectionTitle>
          <Card className="divide-y divide-slate-200 dark:divide-navy-700">
            {recent.map((e) => (
              <div key={e.id} className="flex justify-between gap-3 px-4 py-2 text-sm">
                <span>{e.reason}</span>
                <span className="shrink-0 font-bold tabular-nums text-amber-600 dark:text-xp">
                  +{e.amount} <span className="font-normal text-slate-500">· {relativeTime(e.timestamp)}</span>
                </span>
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}
