import { Award, Flag, Snowflake, Sparkles, TriangleAlert, Info, Trophy } from 'lucide-react';
import { useUi } from '../store/store';
import { Button, Modal } from './ui';
import { LEVELS } from '../engine/game';

const ICON = {
  xp: <Sparkles className="size-5 text-xp" aria-hidden />,
  achievement: <Award className="size-5 text-milestone" aria-hidden />,
  quest: <Flag className="size-5 text-streak" aria-hidden />,
  freeze: <Snowflake className="size-5 text-brand" aria-hidden />,
  error: <TriangleAlert className="size-5 text-danger" aria-hidden />,
  info: <Info className="size-5 text-brand" aria-hidden />,
};

export function Celebrations() {
  const { toasts, dismiss, levelUp, clearLevelUp } = useUi();
  const reward = levelUp ? LEVELS[levelUp.level - 1]?.reward : undefined;
  return (
    <>
      {/* Top on phones; bottom-right on wider screens so toasts never cover the session's progress bar. */}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-3 sm:inset-x-auto sm:top-auto sm:right-4 sm:bottom-4 sm:w-96 sm:flex-col-reverse sm:items-end sm:px-0" aria-live="polite" role="status">
        {toasts.map((t) =>
          t.kind === 'xp' ? (
            <div key={t.id} className="animate-rise rounded-full bg-xp px-4 py-1.5 text-lg font-black text-navy-950 shadow-lg">
              {t.title}
            </div>
          ) : (
            <button
              key={t.id}
              onClick={() => dismiss(t.id)}
              className={`pointer-events-auto flex w-full max-w-sm animate-pop items-start gap-3 rounded-2xl border bg-white px-4 py-3 text-left shadow-xl dark:bg-navy-900 ${t.kind === 'error' ? 'border-red-300 dark:border-red-800' : t.kind === 'achievement' ? 'border-milestone' : 'border-slate-200 dark:border-navy-700'}`}
            >
              {ICON[t.kind]}
              <span>
                <span className="block font-extrabold">{t.title}</span>
                {t.body && <span className="block text-sm text-slate-600 dark:text-slate-300">{t.body}</span>}
              </span>
            </button>
          ),
        )}
      </div>
      <Modal open={!!levelUp} onClose={clearLevelUp} title="Level up!">
        <div className="grid justify-items-center gap-3 py-2 text-center">
          <div className="grid size-24 animate-unlock place-items-center rounded-full bg-gradient-to-br from-brand to-streak text-white">
            <Trophy className="size-12" aria-hidden />
          </div>
          <p className="text-2xl font-black">Level {levelUp?.level}: {levelUp?.name}</p>
          {reward && <p className="text-slate-600 dark:text-slate-300">Unlocked: {reward}. Pick it in Settings → Appearance.</p>}
          <Button onClick={clearLevelUp}>Keep Moving</Button>
        </div>
      </Modal>
    </>
  );
}
