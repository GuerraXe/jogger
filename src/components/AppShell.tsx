import { NavLink, Outlet, useLocation } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, BookOpen, Flame, Home, MessageCircleQuestion, RotateCcw, Settings, Sparkles, Timer } from 'lucide-react';
import { useEffect } from 'react';
import { db } from '../db/db';
import { displayedStreak, levelFor } from '../engine/game';
import { dayKey } from '../lib/util';
import { useProfile } from '../store/store';
import { Celebrations } from './Celebrations';
import { useReminders } from './reminders';

export const asset = (p: string) => `${import.meta.env.BASE_URL}${p}`;

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/library', label: 'Courses', icon: BookOpen },
  { to: '/review', label: 'Review', icon: RotateCcw, badge: true },
  { to: '/focus', label: 'Focus', icon: Timer },
  { to: '/tutor', label: 'Tutor', icon: MessageCircleQuestion },
  { to: '/analytics', label: 'Progress', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];
const MOBILE = ['/', '/library', '/review', '/analytics', '/settings'];

export function useDueCount(): number {
  return useLiveQuery(async () => {
    const now = Date.now();
    const due = await db.schedules.where('nextReviewAt').belowOrEqual(now).toArray();
    if (!due.length) return 0;
    const excluded = new Set((await db.concepts.filter((c) => !!c.excluded).toArray()).map((c) => c.id));
    const active = new Set((await db.courses.toArray()).map((c) => c.id));
    return due.filter((s) => !excluded.has(s.conceptId) && active.has(s.courseId)).length;
  }, [], 0);
}

export function AppShell() {
  const profile = useProfile();
  const due = useDueCount();
  const streak = displayedStreak(profile, dayKey());
  const lvl = levelFor(profile.xp);
  const loc = useLocation();
  useReminders();
  useEffect(() => {
    document.querySelector('main')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[232px_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-slate-200 bg-white px-3 py-5 md:flex dark:border-navy-800 dark:bg-navy-900" aria-label="Main navigation">
        <NavLink to="/" className="mb-6 px-3" aria-label="Jogger home">
          <img src={asset('brand/jogger-lockup-horizontal.svg')} alt="jogger" className="h-9 dark:hidden" />
          <img src={asset('brand/jogger-lockup-horizontal-white.svg')} alt="jogger" className="hidden h-9 dark:block" />
        </NavLink>
        <nav className="grid gap-1">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 font-bold transition ${isActive ? 'bg-brand-50 text-brand-700 dark:bg-navy-800 dark:text-brand-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-navy-800'}`
              }
            >
              <n.icon className="size-5" aria-hidden />
              <span className="flex-1">{n.label}</span>
              {n.badge && due > 0 && <span className="rounded-full bg-milestone px-2 text-xs font-black text-white">{due}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto px-3 text-xs text-slate-500 dark:text-slate-400">Learn. Recall. Repeat.</div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur dark:border-navy-800 dark:bg-navy-950/90">
          <NavLink to="/" className="md:hidden" aria-label="Jogger home">
            <img src={asset('brand/jogger-symbol-blue.svg')} alt="" className="size-8" />
          </NavLink>
          <div className="hidden text-sm font-semibold text-slate-500 md:block dark:text-slate-400">Keep your knowledge moving.</div>
          <div className="flex items-center gap-2 sm:gap-4">
            <span className="flex items-center gap-1 font-black text-streak" title={`${streak}-day Daily Run streak`} aria-label={`${streak} day streak`}>
              <Flame className="size-5" aria-hidden /> {streak}
            </span>
            <span className="flex items-center gap-1 font-black text-amber-600 dark:text-xp" aria-label={`${profile.xp} XP`}>
              <Sparkles className="size-5" aria-hidden /> {profile.xp.toLocaleString()}
            </span>
            <NavLink to="/profile" className="rounded-full border-2 px-2.5 py-0.5 text-sm font-black" style={{ borderColor: 'var(--accent)' }} aria-label={`Level ${lvl.level}, ${lvl.name}. Open profile`}>
              Lv {lvl.level}
            </NavLink>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 pt-6 pb-28 outline-none sm:px-6 md:pb-12">
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden dark:border-navy-800 dark:bg-navy-900" aria-label="Main navigation">
        {NAV.filter((n) => MOBILE.includes(n.to)).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) => `relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-bold ${isActive ? 'text-brand-700 dark:text-brand-300' : 'text-slate-500 dark:text-slate-400'}`}
          >
            <n.icon className="size-6" aria-hidden />
            {n.label}
            {n.badge && due > 0 && <span className="absolute top-1 right-[22%] rounded-full bg-milestone px-1.5 text-[10px] font-black text-white">{due}</span>}
          </NavLink>
        ))}
      </nav>
      <Celebrations />
    </div>
  );
}

/** Full-screen layout for lessons and study sessions: no navigation, fewer distractions. */
export function FocusLayout() {
  return (
    <div className="min-h-screen">
      <main id="main" className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
        <Outlet />
      </main>
      <Celebrations />
    </div>
  );
}
