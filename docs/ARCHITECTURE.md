# Jogger architecture

Jogger is a static single-page app (React 19, TypeScript, Vite, Tailwind 4) that keeps all state
in IndexedDB. An optional Cloudflare Worker adds AI features. The app is fully usable without it.

```
 files ──► ingest/extract ──► Block[] ──► ingest/analyze ──► CourseDraft ──► db/repo (course, units,
                                                                            lessons, concepts, questions)
                                                                                   │
 learner ◄── pages ◄── engine/selection ◄── mastery · schedules · misconceptions ◄─┘
    │                                                        ▲
    └── answer ──► engine/grading ──► engine/progress (one transaction: attempt, SM-2 schedule,
                                       mastery, misconceptions, XP, streak, quests, milestones)

 optional:  pages ──► ai/client ──(excerpts from ai/retrieval)──► Worker ──► provider (Claude)
                         ▲  validates with ai/schemas (shared)  ◄──  validates with the same schemas
```

## Layers

| Layer | Responsibility | Notes |
|---|---|---|
| `ingest/extract` | Bytes to `Block[]` (heading, paragraph, list item, table row) with page, slide or section | PDF via pdf.js in a worker. Headings come from font size and numbering, and running headers and footers are removed. DOCX and PPTX are unzipped with fflate and their XML is read directly (styles, numbering, placeholders). |
| `ingest/analyze` | `Block[]` to curriculum | Special sections (objectives, practice, glossary, references). Definition patterns, emphasis, formulas, procedures, examples. Signals: repeated, bridge, objective, practice, foundation, emphasized. Also prerequisites, related concepts, importance, difficulty and coverage. Deterministic: the same input always gives the same course. |
| `engine/questions` | 12 formats from each concept | Distractors come from sibling concepts, so a wrong pick reveals a confusion. Question ids are stable (`concept:type:n`). |
| `engine/grading` | Response to correctness (0..1) | Typo tolerance (edit ratio), accepted variants, a keyword rubric for free text, and confusion detection. |
| `engine/scheduler` | SM-2 per concept | The interval grows at most once per day. Recognition success is capped at ×1.5. A lapse makes the concept due again in 10 minutes. |
| `engine/mastery` | Attempt history to one of 7 states and a 0–100 score | Recomputed from the full history, never from a single answer. |
| `engine/misconceptions` | Confusions, sequence errors and gaps | Recurring at 2 (confusion or sequence) or 3 (gap). Resolved after 2 correct answers following a Fix-it lesson, or 3 without one. |
| `engine/selection` | Builds sessions | Weighted sampling toward weakness, format preferences by mastery state, interleaving, and retesting a miss in a different format. Boss battles draw about 30% from earlier units. |
| `engine/game` | XP, levels, streak and freezes, quests, milestones | Anti-farming: at most 3 rewarded answers per concept per day. Quests are deterministic per date. |
| `engine/progress` | All writes for an answer, lesson or session in one Dexie transaction | Keeps progress consistent if the tab closes mid-way. |
| `db` | Dexie schema (`SCHEMA_VERSION = 2`) with upgrade functions; repository; backup | Export files carry `format` and `schemaVersion`. Import validates them with zod and refuses newer versions. |
| `ai` | Shared zod schemas for 10 tools, BM25 retrieval, fetch client | Every request and response is validated on both sides. Usage is logged locally (`aiUsage`). |
| `worker` | HTTP API `GET /v1/status`, `POST /v1/tools/:tool` | CORS allowlist, optional access code, per-IP rate limit, provider plugins, prompts that treat excerpts as data. |

## Routing and deployment

- Hash routing (`createHashRouter`) together with `base: './'` lets one build run under any path on
  GitHub Pages with no server rewrites.
- `vite-plugin-pwa` (generateSW) precaches the app shell, including the pdf.js worker, so import
  and study work offline. `public/manifest.webmanifest` uses relative URLs.
- Routes under `FocusLayout` (lessons, study sessions, Fix-it, Focus mode) hide navigation.

## Data model

See [`src/db/types.ts`](../src/db/types.ts). Main tables: `courses`, `docs` (extracted blocks, kept
for re-analysis and retrieval), `units`, `lessons`, `concepts`, `questions`, `attempts`,
`schedules`, `misconceptions`, `profile`, `activity` (per day), `xpEvents`, `sessions`,
`settings`, `aiUsage` and `tutor`.

## Testing

| Suite | What it covers |
|---|---|
| `src/ingest/**.test.ts` | Real PDF, DOCX and PPTX files generated in memory (pdf-lib, fflate) go through the real extractors and the analyser |
| `src/engine/engine.test.ts` | Grading, scheduling, mastery, misconceptions, selection and game rules |
| `src/engine/flow.test.ts` | The full learning loop against fake IndexedDB, including export and import |
| `src/test/ui.test.tsx` | Routes and pages rendered with Testing Library |
| `src/ai/client.test.ts`, `worker/src/worker.test.ts` | Schema validation, CORS, access code, rate limit, error envelopes (provider mocked) |
| `e2e/flow.spec.ts` | Playwright in a production build: PDF upload, curriculum, lessons, XP, next-day review, boss battle, export |
