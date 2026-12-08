/**
 * Jogger AI Worker (Cloudflare Workers). Holds the provider API key as a secret
 * and exposes the ten learning tools over a small JSON API:
 *
 *   GET  /v1/status              which providers are configured
 *   POST /v1/tools/:tool         { input, provider?, model? } -> { ok, output, provider, model, usage }
 *
 * Only origins in ALLOWED_ORIGINS may call it from a browser. Set ACCESS_CODE to
 * also require a shared code. See docs/WORKER.md.
 */
import { tools, TOOL_NAMES, type ToolName } from '../../src/ai/schemas';
import { buildPrompt } from './prompts';
import { PROVIDERS, ProviderError, type Env } from './providers';

const MAX_BODY = 256 * 1024;
const hits = new Map<string, { n: number; reset: number }>();

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const allowed = allowedOrigin(origin, env);
  return allowed
    ? {
        'Access-Control-Allow-Origin': allowed,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type, x-jogger-access',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' };
}

export function allowedOrigin(origin: string | null, env: Env): string | undefined {
  if (!origin) return undefined;
  const list = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (list.includes('*')) return origin;
  if (list.includes(origin)) return origin;
  // Local development is always allowed.
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return undefined;
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function fail(error: string, code: string, status: number, headers: Record<string, string>) {
  return json({ ok: false, error, code }, status, headers);
}

function rateLimited(ip: string, env: Env, now: number): boolean {
  const limit = Number(env.RATE_LIMIT_PER_MIN ?? 30) || 30;
  const h = hits.get(ip);
  if (!h || h.reset < now) {
    hits.set(ip, { n: 1, reset: now + 60_000 });
    return false;
  }
  h.n++;
  return h.n > limit;
}

export async function handle(req: Request, env: Env, now = Date.now()): Promise<Response> {
  const origin = req.headers.get('origin');
  const cors = corsHeaders(origin, env);
  const url = new URL(req.url);

  if (req.method === 'OPTIONS') return new Response(null, { status: allowedOrigin(origin, env) ? 204 : 403, headers: cors });
  if (origin && !allowedOrigin(origin, env)) return fail('This site is not allowed to use this AI Worker. Add it to ALLOWED_ORIGINS.', 'origin', 403, cors);
  if (env.ACCESS_CODE && req.headers.get('x-jogger-access') !== env.ACCESS_CODE) {
    return fail('Access code missing or wrong. Enter the code in Jogger’s AI settings.', 'access', 401, cors);
  }

  if (req.method === 'GET' && url.pathname === '/v1/status') {
    return json(
      {
        ok: true,
        service: 'jogger-ai',
        providers: PROVIDERS.map((p) => ({ id: p.id, name: p.name, configured: p.configured(env), models: p.models, defaultModel: p.defaultModel(env) })),
        requiresAccessCode: !!env.ACCESS_CODE,
        tools: TOOL_NAMES,
      },
      200,
      cors,
    );
  }

  const m = /^\/v1\/tools\/([A-Za-z]+)$/.exec(url.pathname);
  if (req.method !== 'POST' || !m) return fail('Not found.', 'not_found', 404, cors);
  const tool = m[1] as ToolName;
  if (!(TOOL_NAMES as string[]).includes(tool)) return fail(`Unknown tool "${m[1]}".`, 'unknown_tool', 404, cors);

  const ip = req.headers.get('cf-connecting-ip') ?? 'local';
  if (rateLimited(ip, env, now)) return fail('Too many requests. Wait a minute and try again.', 'rate_limited', 429, cors);

  const text = await req.text();
  if (text.length > MAX_BODY) return fail('Request too large.', 'too_large', 413, cors);
  let body: { input?: unknown; provider?: string; model?: string };
  try {
    body = JSON.parse(text);
  } catch {
    return fail('Body must be JSON.', 'bad_json', 400, cors);
  }
  const def = tools[tool];
  const parsed = def.input.safeParse(body.input);
  if (!parsed.success) return fail(`Invalid input for ${tool}: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`, 'bad_input', 400, cors);

  const provider = PROVIDERS.find((p) => p.id === (body.provider || 'anthropic'));
  if (!provider) return fail(`Unknown provider "${body.provider}".`, 'bad_provider', 400, cors);
  if (!provider.configured(env)) return fail(`${provider.name} is not configured on this Worker (missing API key secret).`, 'not_configured', 503, cors);
  const model = body.model && provider.models.includes(body.model) ? body.model : provider.defaultModel(env);

  const prompt = buildPrompt(tool, parsed.data as never);
  try {
    const res = await provider.run({ ...prompt, schema: def.output as never, model }, env);
    // Validate again: never pass on malformed output.
    const check = def.output.safeParse(res.output);
    if (!check.success) return fail('The model returned malformed output.', 'malformed', 502, cors);
    return json({ ok: true, output: check.data, provider: provider.id, model: res.model, usage: res.usage }, 200, cors);
  } catch (e) {
    if (e instanceof ProviderError) return fail(e.message, e.code, e.status, cors);
    return fail('Unexpected error in the AI Worker.', 'internal', 500, cors);
  }
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env);
  },
};
