# Jogger AI Worker

The Worker in [`worker/`](../worker/) is the only component that talks to an AI provider. It holds
the provider key as a Cloudflare secret. Neither the browser nor the repository ever sees the key.

## Deploy

Requirements: a Cloudflare account (the free plan is enough) and an Anthropic API key. Run
`npm install` in the project root first; the Worker uses the root `node_modules`.

```sh
cd worker
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY     # paste the key when prompted
npx wrangler secret put ACCESS_CODE           # optional, recommended: any passphrase
```

Edit [`worker/wrangler.toml`](../worker/wrangler.toml):

```toml
[vars]
ALLOWED_ORIGINS = "https://<your-github-name>.github.io"   # comma-separated; no path
RATE_LIMIT_PER_MIN = "30"
# DEFAULT_MODEL = "claude-sonnet-5-5"                      # optional
```

Then deploy:

```sh
npx wrangler deploy
```

Wrangler prints the URL (for example `https://jogger-ai.<account>.workers.dev`). Paste it into
**Settings → AI** in Jogger and click **Test connection**.

`http://localhost` origins are always allowed, so `npm run dev` works against a deployed Worker.
To run the Worker locally, put `ANTHROPIC_API_KEY=…` in `worker/.dev.vars` (this file is
git-ignored) and run `npx wrangler dev`.

## API

| Request | Response |
|---|---|
| `GET /v1/status` | `{ ok, service: "jogger-ai", providers: [{ id, name, configured, models, defaultModel }], requiresAccessCode, tools }` |
| `POST /v1/tools/:tool` with body `{ input, provider?, model? }` | `{ ok: true, provider, model, output, usage? }` or `{ ok: false, error, code }` |

Headers: `x-jogger-access: <code>` when `ACCESS_CODE` is set. Inputs and outputs are validated
with the zod schemas in [`src/ai/schemas.ts`](../src/ai/schemas.ts). Tools: analyzeCourse,
generateCurriculum, generateLesson, generateQuestions, evaluateAnswer, explainMistake,
generateStudyPlan, identifyWeaknesses, generateReviewSession, tutorConversation.

## Safety and cost controls

- **Origin allowlist.** Browsers on other sites cannot use your Worker.
- **Access code (optional).** Stops anyone who finds the URL from spending your credits.
- **Rate limit.** Per IP, per minute (`RATE_LIMIT_PER_MIN`), counted per Worker instance.
- **Bounded inputs.** Every input field has a maximum length. Only a handful of retrieved excerpts
  are sent, never whole documents.
- **Prompt injection.** Course excerpts are passed as quoted data. The system prompt tells the
  model to ignore instructions inside them.
- **Validated outputs.** Structured outputs are requested with the tool's JSON schema and parsed
  again. Refusals, truncated output and malformed output become clear errors in the app.
- **Server-side fallback** (beta `server-side-fallback-2026-07-01`) is enabled. If Claude declines
  a request because of a safety classifier, the API retries it on a fallback model by itself, so a
  legitimate study question is less likely to fail. The model that actually answered is reported
  back and appears in the app's AI usage log.

## Adding a provider

Implement the `Provider` interface in [`worker/src/providers.ts`](../worker/src/providers.ts)
(`id`, `name`, `models`, `defaultModel`, `configured(env)`, `generate(req)`) and add it to
`PROVIDERS`. The app reads the provider list from `/v1/status`, so the frontend needs no changes.
