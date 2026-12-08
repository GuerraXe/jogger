import { useEffect } from 'react';
import { db, getSettings } from '../db/db';
import { dayKey } from '../lib/util';

/**
 * Daily reminder. Jogger has no server, so it can only remind you while the app
 * (or the installed PWA) is open: once a day, after your chosen time, if you
 * have not studied yet.
 */
export function useReminders() {
  useEffect(() => {
    let last = '';
    const check = async () => {
      const s = await getSettings();
      if (!s.reminders || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const now = new Date();
      const today = dayKey(now);
      const [h, m] = s.reminderTime.split(':').map(Number);
      if (now.getHours() * 60 + now.getMinutes() < h * 60 + m) return;
      if (last === today || localStorage.getItem('jogger.reminded') === today) return;
      const day = await db.activity.get(today);
      if (day && day.xp > 0) return;
      const due = await db.schedules.where('nextReviewAt').belowOrEqual(Date.now()).count();
      last = today;
      localStorage.setItem('jogger.reminded', today);
      new Notification('Time for your Daily Run', {
        body: due ? `${due} concept${due === 1 ? '' : 's'} due for review. Keep Moving!` : 'A short Sprint keeps your knowledge moving.',
        icon: `${import.meta.env.BASE_URL}brand/pwa-192.png`,
      });
    };
    const t = setInterval(check, 60_000);
    void check();
    return () => clearInterval(t);
  }, []);
}
