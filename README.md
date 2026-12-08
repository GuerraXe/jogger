# jogger

**Keep your knowledge moving.** Learn. Recall. Repeat.

![jogger](public/brand/jogger-lockup-horizontal.svg)

Jogger turns your own course material (PDF, Word, PowerPoint, text and Markdown) into an
adaptive learning game. It builds an editable curriculum with a source for every concept. You
then learn it in short lessons, practise in many question formats, recall from memory, review on
a spaced-repetition schedule, and clear each unit's boss battle. It tracks mastery from your whole
answer history and spots recurring misconceptions, then gives you a Fix-it lesson for each one.

Everything runs in the browser and works offline: processing, grading, scheduling and storage.
AI is optional. You can connect your own Cloudflare Worker for richer explanations, AI grading of
free-text answers, extra questions and a conversational tutor. Without it, every feature in the
definition of done still works.

> **Binding:** product naming and branding follow [BINDING_NAMING.md](BINDING_NAMING.md), which
> overrides any spec that conflicts with it.

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Scripts](#scripts)
- [Deploying to GitHub Pages](#deploying-to-github-pages)
- [AI configuration (optional)](#ai-configuration-optional)
- [Privacy](#privacy)
- [Troubleshooting](#troubleshooting)
- [Project layout](#project-layout)
- More: [Architecture](docs/ARCHITECTURE.md) · [AI Worker](docs/WORKER.md) · [Roadmap](docs/ROADMAP.md)

## Features

| Area | What you get |
|---|---|
| **Import** | Drag in PDF, DOCX, PPTX, TXT or Markdown files, or paste text. Each file can be marked important, low priority or excluded. Files are read on your device. Scanned PDFs (no text layer) are flagged. |
| **Curriculum** | Units → lessons → concepts (definitions, terms, formulas, procedures), each linked to the page, slide or section it came from. It also finds learning objectives, practice problems, prerequisites and a coverage report. You can edit, merge, move, add or delete anything before you start, and set an exam date. |
| **Learn** | Lessons walk through each concept: why it matters, explanation, example, application, a quick check and how it connects. A lesson check follows. |
| **Practice and Recall** | 12 question formats: multiple choice, true/false, fill-in, matching, flashcard, short answer, explain, spot-the-mistake, ordering, recall, scenario and problem. Grading tolerates typos and detects confusions. Free text is graded by a keyword rubric plus self-rating, or by AI if enabled. |
| **Review** | SM-2 spaced repetition per concept. Recognition-only success grows intervals less than recall does. A lapse brings the concept back within minutes. A review hub shows what is due and a 7-day forecast. |
| **Boss battles** | One per unit: no hints, mixed formats, about 30% of questions from earlier units. Score 80% to clear the unit and unlock the next. Personal Bests are tracked. |
| **Focus mode** | Distraction-free timed sessions: Warm-up (15 min), Sprint (30) or Long Run (45). Goals: clear reviews, fix weak spots, recall, or exam simulation. |
| **Mastery** | Seven states (Unseen, Introduced, Learning, Developing, Reliable, Mastered, Needs Review), computed from accuracy, difficulty, hints, recall versus recognition, consistency across formats, separate days and spacing. |
| **Misconceptions** | Repeated confusions between two concepts, steps out of order, or the same gap recurring become misconceptions. Each gets a deterministic Fix-it lesson and a targeted retest. |
| **Game layer** | XP with anti-farming limits, six levels with cosmetic accents, a Daily Run streak with earned freezes, three daily quests, and 12 Milestones (achievements). |
| **Progress** | Mastery by unit, accuracy over time, what is improving or slipping, recall versus recognition, study time versus demonstrated learning, and review consistency. |
| **Tutor** | With AI: a grounded tutor in 5 styles. It cites sources and separates "from your material" from "beyond your material". Without AI: a search over your material that shows the matching passages with citations. |
| **Data** | IndexedDB with versioned migrations. Export and import JSON backups (merge or replace). Delete everything in one click. |
| **App** | Installable PWA that works offline. Dark and light themes. Keyboard shortcuts (1–6 pick an option, Enter checks or continues). Screen-reader labels. Reduced motion. |

## Quick start

Requirements: Node.js 20 or newer.

```sh
npm install
npm run dev          # http://localhost:5180
```

To see it work without your own files, click **Import** and pick one of the **sample PDFs**: Cell Biology, Psychology of Memory and Learning, General Chemistry, or Microeconomics. Then click **Build my course**. They live in [`public/samples/`](public/samples/), so you can also download one and drag it in like any other file. **Try with sample notes** builds a Linear Algebra course from [`samples/linear-algebra-notes.md`](samples/linear-algebra-notes.md).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Type-check, then build the production site into `dist/` (with service worker) |
| `npm run preview` | Serve `dist/` locally, like GitHub Pages would |
| `npm run typecheck` | TypeScript only (app, worker, tests) |
| `npm test` | Unit, integration and UI tests (Vitest + fake IndexedDB) |
| `npm run test:e2e` | End-to-end test in a real browser (Playwright). It builds the site, uploads a PDF, takes lessons, reviews, fights a boss and exports. Locally it uses your installed Chrome. Set `PW_CHANNEL=chromium` to use Playwright's own browser (`npx playwright install chromium`). |
| `npm run samples` | Regenerate the demo PDFs in `public/samples/` from [`scripts/sample-content.mjs`](scripts/sample-content.mjs) |
| `npm run check:name` | Fails if the retired working title appears anywhere in the repo |

## Deploying to GitHub Pages

The build uses **relative asset paths** (`base: './'`) and **hash routing** (`#/course/…`). The same
`dist/` folder therefore works at `https://<user>.github.io/<repo>/`, at a custom domain root, or
in any subfolder, with no configuration and no 404 problems on refresh.

1. Push this project to a GitHub repository with `main` as the default branch.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push to `main`. [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs the name
   check, type check, unit tests and the Playwright test, then builds and deploys.
4. Your site is at `https://<user>.github.io/<repo>/`.

Optional: to force an absolute base path, add a repository variable `VITE_BASE` (for example
`/my-repo/`). Locally: `VITE_BASE=/my-repo/ npm run build`.

## AI configuration (optional)

Jogger never talks to an AI provider directly and never holds a provider API key. AI requests go
to a small [Cloudflare Worker](worker/) that **you** deploy. The key lives there as an encrypted
secret.

1. Deploy the Worker (full guide: [docs/WORKER.md](docs/WORKER.md)):
   ```sh
   cd worker
   npx wrangler login
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put ACCESS_CODE        # optional: a passphrase only you know
   # edit wrangler.toml: ALLOWED_ORIGINS = "https://<user>.github.io"
   npx wrangler deploy
   ```
2. In Jogger, open **Settings → AI**. Paste the Worker URL (and the access code if you set
   one), click **Test connection**, choose a model and turn on **Use AI features**.
3. Allow AI for each course. You can do this in the course's setup screen or in Settings. It is
   per course because short excerpts of that course's material are sent with requests.

The Worker exposes 10 tools with strict JSON schemas, shared with the app in
[`src/ai/schemas.ts`](src/ai/schemas.ts): analyzeCourse, generateCurriculum, generateLesson,
generateQuestions, evaluateAnswer, explainMistake, generateStudyPlan, identifyWeaknesses,
generateReviewSession and tutorConversation. Both the Worker and the browser validate every
response, and anything malformed is rejected rather than shown. The model is Claude
(`claude-opus-5-5` by default; Sonnet 5.5 and Haiku 5.5 can be chosen in Settings). The Worker
enables server-side fallback: if Claude declines a request for safety reasons, the API retries it
on a fallback model automatically. Adding another provider means writing one `Provider` in
[`worker/src/providers.ts`](worker/src/providers.ts). The app does not change.

## Privacy

- Course files are parsed **in your browser**. Nothing is uploaded unless you enable AI for a course.
- With AI enabled, only the **few most relevant excerpts** for a request, chosen locally by BM25
  search, are sent to *your* Worker. Whole documents are never sent.
- All progress lives in IndexedDB on this device. Backups never include your Worker access code.
- There is no analytics, tracking or account.

## Troubleshooting

| Problem | Fix |
|---|---|
| "No readable text" for a PDF | It is probably scanned (an image of text). Run it through OCR (for example "Make searchable PDF") and import it again, or paste the text. |
| `.doc` / `.ppt` not accepted | Save the file as `.docx` / `.pptx` first. |
| File is over the size limit | Raise it in **Settings → Your data**. |
| The curriculum looks wrong | Edit it on the setup screen: rename, move, merge or delete concepts, mark files as important or low priority, then **Re-analyse**. Headings help: Markdown `#`/`##`, Word heading styles and slide titles become units and lessons. |
| A unit or boss battle is locked | A unit opens when the previous boss battle is cleared; a boss battle opens when every lesson in its unit is done. To skip ahead, turn on **Unlock all units** in the course's Edit screen. |
| Nothing is due for review | Reviews are scheduled from your answers. Complete a lesson today and its concepts are due tomorrow. |
| AI: "This site is not allowed" | Add your site's origin (scheme and host, no path) to `ALLOWED_ORIGINS` in `worker/wrangler.toml` and redeploy. |
| AI: "Access code required" | Enter the same code you set with `wrangler secret put ACCESS_CODE`. |
| AI: "Could not reach the Worker" | Check the URL (it ends in `.workers.dev`) and that `npx wrangler deploy` succeeded. |
| AI buttons do not appear | AI must be on in Settings *and* allowed for that course. |
| Old version after an update | The service worker updates on the next load. Reload once more, or close every Jogger tab. |
| Data is gone | Browser storage is per browser and per site. Clearing site data deletes it. Export backups regularly. |
| Notifications do not appear | Allow notifications for the site. Browsers only show reminders while Jogger is open or installed. |

## Project layout

```
src/
  ingest/      file extraction (PDF, DOCX, PPTX, TXT, MD) and the curriculum analyser
  engine/      questions, grading, scheduler (SM-2), mastery, misconceptions,
               session selection, game layer, progress transactions
  ai/          shared AI schemas, local retrieval (BM25), browser client
  db/          Dexie schema and migrations, repository, backup/import
  pages/       screens (Dashboard, Import, CourseSetup, CourseMap, LessonPlayer,
               Study, FixIt, Focus, ReviewHub, Analytics, Tutor, Settings, Profile)
  components/  shell, question card, session runner, charts, UI kit
worker/        Cloudflare Worker for optional AI (provider plugins, prompts)
e2e/           Playwright end-to-end test
public/brand/  brand kit (regenerate with `node tools/brand/build.mjs --png`)
```

## Brand

The brand kit lives in [`public/brand/`](public/brand/README.md): logo, symbol, app icons,
wordmark, monochrome variants, favicon/PWA icons and color tokens.
