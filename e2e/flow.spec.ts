/**
 * The definition-of-done flow in a real browser: upload a PDF, confirm the
 * curriculum, take a lesson, answer questions, earn XP, review the next day,
 * fight a boss battle, and export the data.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { BIOLOGY_PDF, makePdf } from '../src/test/fixtures';

const DAY = 86_400_000;

/** Answers whatever question is on screen, then continues. Returns false when no question is showing. */
async function answerOne(page: Page): Promise<boolean> {
  const check = page.getByRole('button', { name: /^Check/ });
  if (!(await check.isVisible().catch(() => false))) {
    const flip = page.getByRole('button', { name: 'Flip card' });
    if (await flip.isVisible().catch(() => false)) await flip.click();
    else return false;
  } else {
    const radios = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
    if (await radios.count()) await radios.first().click();
    for (const box of await page.getByPlaceholder(/Type your answer|Write your answer/).all()) await box.fill('a guess about the concept');
    for (const sel of await page.locator('main select').all()) {
      const opts = await sel.locator('option').all();
      if (opts.length > 1) await sel.selectOption({ index: 1 });
    }
    if (await check.isEnabled()) await check.click();
  }
  const rate = page.getByRole('button', { name: /^(Got it|Good)$/ });
  if (await rate.first().isVisible({ timeout: 1500 }).catch(() => false)) await rate.first().click();
  const next = page.getByRole('button', { name: /^(Continue|Finish|Finish lesson)$/ });
  await next.first().click({ timeout: 5000 }).catch(() => undefined);
  return true;
}

async function driveUntil(page: Page, done: RegExp, max = 60) {
  for (let i = 0; i < max; i++) {
    if (await page.getByRole('heading', { name: done }).isVisible().catch(() => false)) return;
    const cont = page.getByRole('button', { name: /^(Continue|Finish lesson)$/ });
    if (!(await page.getByRole('button', { name: /^Check/ }).isVisible().catch(() => false)) && (await cont.first().isVisible().catch(() => false))) {
      await cont.first().click({ timeout: 5000 }).catch(() => undefined);
      continue;
    }
    if (!(await answerOne(page))) await page.waitForTimeout(200);
  }
  await expect(page.getByRole('heading', { name: done })).toBeVisible();
}

test('upload → curriculum → lesson → XP → review → boss → export', async ({ page }, info) => {
  // 1. Upload a real PDF.
  const pdf = await makePdf(BIOLOGY_PDF.title, BIOLOGY_PDF.pages);
  await page.goto('./#/import');
  await page.getByTestId('file-input').setInputFiles({ name: 'biology.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
  await expect(page.getByText('biology.pdf', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Build my course' }).click();

  // 2. Review and confirm the generated curriculum.
  await expect(page).toHaveURL(/#\/course\/.+\/setup/, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: /start learning/i })).toBeVisible();
  await page.getByRole('button', { name: /start learning/i }).click();
  await expect(page).toHaveURL(/#\/course\/[^/]+$/);

  const courseUrl = page.url();

  // 3. Take lessons until the first unit's boss battle opens.
  for (let i = 0; i < 8; i++) {
    // Wait for the map to render one of the two outcomes before deciding: checking
    // the boss link instantly races the render and then waits forever for a
    // Start/Replay CTA that never appears once the unit is finished.
    const boss = page.getByRole('link', { name: /^Boss battle for/ }).first();
    const nextLesson = page.getByRole('link', { name: /^(Start|Replay): / }).first();
    await expect(boss.or(nextLesson).first()).toBeVisible({ timeout: 15_000 });
    if (await boss.isVisible()) break;
    await nextLesson.click();
    await expect(page).toHaveURL(/\/lesson\//);
    await driveUntil(page, /Lesson complete!/);
    await page.getByRole('button', { name: 'Back to the map' }).click();
    await expect(page).toHaveURL(/#\/course\/[^/]+$/);
  }

  // 4. XP was earned and shows in the header.
  await expect(page.locator('header').getByLabel(/ XP$/)).not.toHaveAccessibleName('0 XP');

  // 5. Next day: concepts are due for review.
  // Simulate two days passing by moving every review date into the past.
  await page.evaluate(
    (shift) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('jogger');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('schedules', 'readwrite');
          const store = tx.objectStore('schedules');
          store.openCursor().onsuccess = (e) => {
            const cur = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
            if (!cur) return;
            cur.update({ ...cur.value, nextReviewAt: cur.value.nextReviewAt - shift, lastReviewedAt: (cur.value.lastReviewedAt ?? 0) - shift });
            cur.continue();
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    2 * DAY,
  );
  await page.goto('./#/review');
  await page.getByRole('link', { name: /Review \d+ now/ }).click();
  await driveUntil(page, /Review done/);
  await page.getByRole('button', { name: /Back to the map|Home/ }).click();

  // 6. Boss battle.
  await page.goto(courseUrl);
  await page.getByRole('link', { name: /^Boss battle for/ }).first().click();
  await page.getByRole('button', { name: 'Start battle' }).click();
  await driveUntil(page, /cleared!|Not this time/);

  // 7. Export everything.
  await page.goto('./#/settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export everything' }).click();
  const file = await download;
  const path = info.outputPath('backup.json');
  await file.saveAs(path);
  const json = JSON.parse(await readFile(path, 'utf8'));
  expect(json.app).toBe('jogger');
  expect(json.tables.courses.length).toBe(1);
  expect(json.tables.attempts.length).toBeGreaterThan(0);
});
