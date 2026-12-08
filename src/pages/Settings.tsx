import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bell, Bot, CheckCircle2, Database, Download, Monitor, Moon, Palette, Sun, Trash2, Upload, UserRound } from 'lucide-react';
import { db, saveSettings } from '../db/db';
import type { ThemePref } from '../db/types';
import { deleteAllData, updateCourse } from '../db/repo';
import { downloadJson, exportAll, importData } from '../db/backup';
import { ACCENTS, levelFor } from '../engine/game';
import { fetchStatus } from '../ai/client';
import type { StatusResponse } from '../ai/schemas';
import { dayKey, relativeTime } from '../lib/util';
import { applyTheme, toastError, useProfile, useSettings, useUi } from '../store/store';
import { Badge, Button, Card, Modal, Notice, PageHeader, SectionTitle, Toggle } from '../components/ui';

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section>
      <SectionTitle>
        <span className="flex items-center gap-2">
          {icon} {title}
        </span>
      </SectionTitle>
      <Card className="grid gap-5 p-5">{children}</Card>
    </section>
  );
}

export default function Settings() {
  const settings = useSettings();
  const profile = useProfile();
  const push = useUi((s) => s.push);
  const courses = useLiveQuery(() => db.courses.toArray(), [], []);
  const usage = useLiveQuery(() => db.aiUsage.orderBy('timestamp').reverse().limit(15).toArray(), [], []);
  const [endpoint, setEndpoint] = useState<string>();
  const [code, setCode] = useState<string>();
  const [status, setStatus] = useState<StatusResponse>();
  const [testing, setTesting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const file = useRef<HTMLInputElement>(null);
  const level = levelFor(profile.xp).level;

  const ep = endpoint ?? settings.aiEndpoint;
  const ac = code ?? settings.aiAccessCode;
  const provider = status?.providers.find((p) => p.id === settings.aiProvider) ?? status?.providers[0];

  async function setTheme(t: ThemePref) {
    await saveSettings({ theme: t });
    applyTheme(t);
  }

  async function test() {
    setTesting(true);
    setStatus(undefined);
    try {
      const s = await saveSettings({ aiEndpoint: ep.trim(), aiAccessCode: ac.trim() });
      const st = await fetchStatus(s);
      setStatus(st);
      push({ kind: 'info', title: 'Connected to your AI Worker' });
    } catch (e) {
      toastError(e);
    } finally {
      setTesting(false);
    }
  }

  async function onImport(f: File) {
    try {
      if (importMode === 'replace' && !window.confirm('Replace ALL data in this browser with the backup? This cannot be undone.')) return;
      const r = await importData(await f.text(), importMode);
      push({ kind: 'info', title: 'Backup imported', body: `${r.rows} records restored.` });
      applyTheme((await db.settings.get('settings'))?.theme ?? 'system');
    } catch (e) {
      toastError(e, 'That file is not a valid Jogger backup.');
    }
  }

  return (
    <div className="grid gap-8">
      <PageHeader title="Settings" />

      <Section icon={<UserRound className="size-5" aria-hidden />} title="You">
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="grid gap-1">
            <label className="label" htmlFor="name">
              Name
            </label>
            <input id="name" className="input" defaultValue={profile.name} maxLength={40} onBlur={(e) => void db.profile.put({ ...profile, name: e.target.value.trim() })} />
          </div>
          <div className="grid gap-1">
            <label className="label" htmlFor="goal">
              Daily Run goal (XP per day)
            </label>
            <select id="goal" className="input" value={profile.dailyGoal} onChange={(e) => void db.profile.put({ ...profile, dailyGoal: Number(e.target.value) })}>
              {[20, 50, 100, 150, 250].map((n) => (
                <option key={n} value={n}>
                  {n} XP {n === 20 ? '(casual)' : n === 50 ? '(regular)' : n === 100 ? '(serious)' : n === 150 ? '(intense)' : '(Long Run)'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Section>

      <Section icon={<Palette className="size-5" aria-hidden />} title="Appearance">
        <div className="grid gap-2">
          <span className="label">Theme</span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Theme">
            {(
              [
                ['system', 'System', Monitor],
                ['light', 'Light', Sun],
                ['dark', 'Dark', Moon],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                role="radio"
                aria-checked={settings.theme === id}
                onClick={() => void setTheme(id)}
                className={`flex items-center gap-2 rounded-xl border-2 px-4 py-2 font-bold ${settings.theme === id ? 'border-brand bg-brand-50 dark:bg-navy-800' : 'border-slate-200 dark:border-navy-700'}`}
              >
                <Icon className="size-4" aria-hidden /> {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-2">
          <span className="label">Accent (unlocked by level)</span>
          <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((a) => {
              const locked = level < a.level;
              return (
                <button
                  key={a.id}
                  role="radio"
                  aria-checked={profile.accent === a.id}
                  disabled={locked}
                  onClick={() => void db.profile.put({ ...profile, accent: a.id })}
                  title={locked ? `Unlocks at level ${a.level}` : a.name}
                  aria-label={`${a.name}${locked ? `, unlocks at level ${a.level}` : ''}`}
                  className={`size-10 rounded-full border-4 transition disabled:cursor-not-allowed disabled:opacity-30 ${profile.accent === a.id ? 'border-slate-900 dark:border-white' : 'border-transparent'}`}
                  style={{ background: a.color }}
                />
              );
            })}
          </div>
        </div>
        <Toggle checked={settings.reducedMotion} onChange={(v) => void saveSettings({ reducedMotion: v })} label="Reduce motion" description="Turns off celebrations and animations. Your system setting is respected either way." />
      </Section>

      <Section icon={<Bell className="size-5" aria-hidden />} title="Reminders">
        <Toggle
          checked={settings.reminders}
          onChange={async (v) => {
            if (v && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
              const p = await Notification.requestPermission();
              if (p !== 'granted') {
                toastError(new Error('Notifications are blocked for this site. Allow them in your browser settings.'));
                return;
              }
            }
            await saveSettings({ reminders: v });
          }}
          label="Daily Run reminder"
          description="A notification at your chosen time if you have not studied yet today. Works while Jogger is open or installed; browsers do not allow web apps to wake up on their own."
        />
        {settings.reminders && (
          <label className="flex items-center gap-3">
            <span className="label">Time</span>
            <input type="time" className="input w-auto" value={settings.reminderTime} onChange={(e) => void saveSettings({ reminderTime: e.target.value })} />
          </label>
        )}
      </Section>

      <Section icon={<Bot className="size-5" aria-hidden />} title="AI (optional)">
        <p className="text-slate-600 dark:text-slate-300">
          Jogger works fully without AI. To add AI explanations, grading, question generation and the tutor, deploy the small Cloudflare Worker in <code>worker/</code> (see the README) and paste its URL here.
          Your provider API key lives only in the Worker as a secret. It is never entered here and never stored in this browser.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1">
            <label className="label" htmlFor="ep">
              Worker URL
            </label>
            <input id="ep" className="input" placeholder="https://jogger-ai.your-name.workers.dev" value={ep} onChange={(e) => setEndpoint(e.target.value)} inputMode="url" autoComplete="off" />
          </div>
          <div className="grid gap-1">
            <label className="label" htmlFor="ac">
              Access code (if your Worker requires one)
            </label>
            <input id="ac" className="input" type="password" value={ac} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
            <p className="text-xs text-slate-500">This is a code you chose for your own Worker, not a provider API key. Never paste a provider key here.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={test} busy={testing} disabled={!/^https?:\/\//.test(ep.trim())}>
            Test connection
          </Button>
          {status && (
            <span className="flex items-center gap-1 text-sm font-bold text-mastery">
              <CheckCircle2 className="size-4" aria-hidden /> Connected
            </span>
          )}
        </div>
        {status && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <label className="label" htmlFor="prov">
                Provider
              </label>
              <select id="prov" className="input" value={settings.aiProvider} onChange={(e) => void saveSettings({ aiProvider: e.target.value, aiModel: '' })}>
                {status.providers.map((p) => (
                  <option key={p.id} value={p.id} disabled={!p.configured}>
                    {p.name}
                    {p.configured ? '' : ' (no key set on the Worker)'}
                  </option>
                ))}
              </select>
            </div>
            {provider && (
              <div className="grid gap-1">
                <label className="label" htmlFor="model">
                  Model
                </label>
                <select id="model" className="input" value={settings.aiModel} onChange={(e) => void saveSettings({ aiModel: e.target.value })}>
                  <option value="">Default ({provider.defaultModel})</option>
                  {provider.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}
        <Toggle
          checked={settings.aiEnabled}
          onChange={(v) => void saveSettings({ aiEnabled: v, aiEndpoint: ep.trim(), aiAccessCode: ac.trim() })}
          label="Use AI features"
          description="AI is also off for each course until you allow it there, because course excerpts are sent to your Worker."
        />
        {courses.length > 0 && (
          <div className="grid gap-2">
            <span className="label">AI allowed per course</span>
            {courses.map((c) => (
              <Toggle key={c.id} checked={c.aiConsent} onChange={(v) => void updateCourse(c.id, { aiConsent: v })} label={c.title} />
            ))}
          </div>
        )}
        {usage.length > 0 && (
          <details>
            <summary className="cursor-pointer font-bold">Recent AI requests ({usage.length})</summary>
            <ul className="mt-2 grid gap-1 text-sm">
              {usage.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-2">
                  <Badge className={u.ok ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200'}>{u.ok ? 'ok' : 'failed'}</Badge>
                  <span className="font-mono">{u.tool}</span>
                  <span className="text-slate-500">
                    {relativeTime(u.timestamp)}
                    {u.model ? ` · ${u.model}` : ''}
                    {u.inputTokens !== undefined ? ` · ${u.inputTokens} in / ${u.outputTokens ?? 0} out tokens` : ''}
                    {u.error ? ` · ${u.error}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Section>

      <Section icon={<Database className="size-5" aria-hidden />} title="Your data">
        <p className="text-slate-600 dark:text-slate-300">Everything is stored in this browser (IndexedDB). Export a backup to move to another device or browser.</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            icon={<Download className="size-4" />}
            onClick={async () => {
              try {
                downloadJson(await exportAll(), `jogger-backup-${dayKey()}.json`);
              } catch (e) {
                toastError(e);
              }
            }}
          >
            Export everything
          </Button>
          <Button variant="secondary" icon={<Upload className="size-4" />} onClick={() => file.current?.click()}>
            Import backup
          </Button>
          <label className="flex items-center gap-2 text-sm">
            <select className="input w-auto py-1.5 text-sm" value={importMode} onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')} aria-label="Import mode">
              <option value="merge">Merge with current data</option>
              <option value="replace">Replace current data</option>
            </select>
          </label>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            aria-label="Backup file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onImport(f);
              e.target.value = '';
            }}
          />
        </div>
        <p className="text-xs text-slate-500">Backups never include your Worker access code.</p>
        <div className="grid gap-1">
          <label className="label" htmlFor="maxmb">
            Largest file to import (MB)
          </label>
          <input id="maxmb" type="number" min={1} max={200} className="input w-28" value={settings.maxFileMb} onChange={(e) => void saveSettings({ maxFileMb: Math.max(1, Math.min(200, Number(e.target.value) || 25)) })} />
        </div>
        <div className="border-t border-slate-200 pt-4 dark:border-navy-700">
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setConfirmDelete(true)}>
            Delete all data
          </Button>
        </div>
      </Section>

      <p className="text-center text-sm text-slate-500">
        jogger · Keep your knowledge moving.
      </p>

      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete all data?">
        <div className="grid gap-4">
          <Notice tone="error">This removes every course, all progress, XP, streaks and settings from this browser. Export a backup first if you might want them back.</Notice>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                await deleteAllData();
                setConfirmDelete(false);
                applyTheme('system');
                push({ kind: 'info', title: 'All data deleted' });
              }}
            >
              Delete everything
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
