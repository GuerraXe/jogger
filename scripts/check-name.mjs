#!/usr/bin/env node
/**
 * Fails if a retired working title of the product appears anywhere in the repo
 * (file contents or paths), in any spacing or casing. The pattern is assembled
 * from parts so this file does not contain a name itself.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// Earlier working titles, split into words. Any case, spacing or separator between the words matches.
const titles = [
  ['learn', 'quest'],
  ['recall', 'run'],
];
const pattern = new RegExp(titles.map((t) => t.join(String.raw`[\s_.-]*`)).join('|'), 'i');
const root = process.cwd();
const SKIP = new Set(['node_modules', 'dist', '.git', 'test-results', 'playwright-report', '.wrangler', 'dev-dist']);
const BINARY = /\.(png|jpe?g|gif|ico|webp|woff2?|ttf|otf|zip|pdf|docx|pptx)$/i;

const hits = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    const rel = relative(root, full);
    if (pattern.test(rel)) hits.push(`${rel} (path)`);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (!BINARY.test(name) && st.size < 5_000_000) {
      const lines = readFileSync(full, 'utf8').split('\n');
      lines.forEach((l, i) => pattern.test(l) && hits.push(`${rel}:${i + 1}`));
    }
  }
}
walk(root);
if (hits.length) {
  console.error(`Retired product name found in ${hits.length} place(s):\n` + hits.map((h) => '  ' + h).join('\n'));
  process.exit(1);
}
console.log('Name check passed: only "Jogger" is used.');
