/** JSON export/import of courses and progress, for moving between browsers or machines. */
import { z } from 'zod';
import { ALL_TABLES, SCHEMA_VERSION, db, type TableName } from './db';

export const EXPORT_FORMAT = 1;

export interface ExportFile {
  app: 'jogger';
  format: number;
  schemaVersion: number;
  exportedAt: string;
  scope: 'all' | 'course';
  tables: Partial<Record<TableName, unknown[]>>;
}

const COURSE_TABLES: TableName[] = ['courses', 'docs', 'units', 'lessons', 'concepts', 'questions', 'attempts', 'schedules', 'misconceptions', 'tutor', 'sessions'];

function tableOf(name: TableName) {
  return db.table(name);
}

export async function exportAll(): Promise<ExportFile> {
  const tables: ExportFile['tables'] = {};
  for (const name of ALL_TABLES) {
    let rows = await tableOf(name).toArray();
    // The optional Worker access code stays in this browser.
    if (name === 'settings') rows = rows.map((r: Record<string, unknown>) => ({ ...r, aiAccessCode: '' }));
    tables[name] = rows;
  }
  return { app: 'jogger', format: EXPORT_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), scope: 'all', tables };
}

export async function exportCourse(courseId: string): Promise<ExportFile> {
  const tables: ExportFile['tables'] = {};
  for (const name of COURSE_TABLES) {
    tables[name] = name === 'courses' ? await tableOf(name).where('id').equals(courseId).toArray() : await tableOf(name).where('courseId').equals(courseId).toArray();
  }
  return { app: 'jogger', format: EXPORT_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), scope: 'course', tables };
}

const FileSchema = z.object({
  app: z.literal('jogger'),
  format: z.number().int().min(1),
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  scope: z.enum(['all', 'course']),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

const KEY_OF: Record<TableName, string> = {
  courses: 'id', docs: 'id', units: 'id', lessons: 'id', concepts: 'id', questions: 'id', attempts: 'id',
  schedules: 'conceptId', misconceptions: 'id', profile: 'id', activity: 'date', xpEvents: 'id', sessions: 'id',
  settings: 'id', aiUsage: 'id', tutor: 'id',
};

export interface ImportResult {
  rows: number;
  tables: string[];
}

/**
 * Imports a Jogger export. 'replace' wipes local data first; 'merge' adds or
 * overwrites rows by id and keeps everything else. Unknown tables are ignored.
 */
export async function importData(json: string, mode: 'replace' | 'merge'): Promise<ImportResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const res = FileSchema.safeParse(parsed);
  if (!res.success) throw new Error('This is not a Jogger export file.');
  const file = res.data;
  if (file.format > EXPORT_FORMAT || file.schemaVersion > SCHEMA_VERSION) {
    throw new Error('This export was made by a newer version of Jogger. Update the app (reload the page) and try again.');
  }
  const names = Object.keys(file.tables).filter((n): n is TableName => (ALL_TABLES as readonly string[]).includes(n));
  for (const n of names) {
    const key = KEY_OF[n];
    if (file.tables[n].some((r) => typeof r[key] !== 'string')) throw new Error(`The export is damaged: rows in "${n}" are missing their ${key}.`);
  }
  let rows = 0;
  await db.transaction('rw', db.tables, async () => {
    if (mode === 'replace') for (const t of db.tables) await t.clear();
    for (const n of names) {
      let data = file.tables[n];
      if (n === 'settings' && mode === 'merge') continue; // keep this browser's settings
      if (n === 'profile' && mode === 'merge') {
        const mine = await db.profile.get('me');
        const theirs = data[0] as Record<string, unknown> | undefined;
        if (mine && theirs) {
          data = [{ ...mine, xp: Math.max(mine.xp, Number(theirs.xp) || 0), longestStreak: Math.max(mine.longestStreak, Number(theirs.longestStreak) || 0) }];
        }
      }
      await tableOf(n).bulkPut(data);
      rows += data.length;
    }
  });
  return { rows, tables: names };
}

export function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
