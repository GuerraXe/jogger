import { create } from 'zustand';
import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_PROFILE, DEFAULT_SETTINGS, db, emptyDay } from '../db/db';
import type { AppSettings, PlayerProfile, ThemePref } from '../db/types';
import type { Reward } from '../engine/progress';
import { dayKey, uid } from '../lib/util';

export interface Toast {
  id: string;
  kind: 'xp' | 'achievement' | 'info' | 'error' | 'quest' | 'freeze';
  title: string;
  body?: string;
}

interface UiState {
  toasts: Toast[];
  levelUp?: { level: number; name: string };
  push: (t: Omit<Toast, 'id'>) => void;
  dismiss: (id: string) => void;
  clearLevelUp: () => void;
  celebrate: (r: Partial<Reward> | undefined) => void;
}

export const useUi = create<UiState>((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = uid('t');
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...t, id }] }));
    setTimeout(() => get().dismiss(id), t.kind === 'error' ? 7000 : t.kind === 'achievement' ? 5500 : 3200);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clearLevelUp: () => set({ levelUp: undefined }),
  celebrate: (r) => {
    if (!r) return;
    const { push } = get();
    if (r.xp) push({ kind: 'xp', title: `+${r.xp} XP` });
    for (const q of r.questsCompleted ?? []) push({ kind: 'quest', title: 'Quest complete', body: q });
    for (const a of r.achievements ?? []) push({ kind: 'achievement', title: 'Milestone unlocked', body: a.title });
    if (r.earnedFreeze) push({ kind: 'freeze', title: 'Streak freeze earned', body: 'A missed day will not break your streak.' });
    if (r.usedFreezes) push({ kind: 'freeze', title: 'Streak saved', body: `${r.usedFreezes} streak freeze${r.usedFreezes > 1 ? 's' : ''} covered missed days.` });
    if (r.levelUp) set({ levelUp: r.levelUp });
  },
}));

export function toastError(e: unknown, fallback = 'Something went wrong.') {
  useUi.getState().push({ kind: 'error', title: e instanceof Error ? e.message : fallback });
}

export function useSettings(): AppSettings {
  return useLiveQuery(async () => ({ ...DEFAULT_SETTINGS, ...((await db.settings.get('settings')) ?? {}) }), [], DEFAULT_SETTINGS);
}

export function useProfile(): PlayerProfile {
  return useLiveQuery(async () => ({ ...DEFAULT_PROFILE, ...((await db.profile.get('me')) ?? {}) }), [], DEFAULT_PROFILE);
}

export function useToday() {
  const date = dayKey();
  return useLiveQuery(async () => ({ ...emptyDay(date), ...((await db.activity.get(date)) ?? {}) }), [date], emptyDay(date));
}

export function applyTheme(theme: ThemePref) {
  try {
    localStorage.setItem('jogger.theme', theme);
  } catch {
    /* private mode */
  }
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', !!dark);
}
