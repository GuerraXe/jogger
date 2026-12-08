/** Browser side of the AI integration: talks to your Worker, validates every response. */
import { db, getSettings } from '../db/db';
import type { AppSettings, SourceRef } from '../db/types';
import { uid } from '../lib/util';
import { chunkDoc, search, toExcerpts, type Chunk } from './retrieval';
import { ErrorResponse, StatusResponse, ToolResponse, tools, type Excerpt, type ToolInput, type ToolName, type ToolOutput } from './schemas';

export class AiError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message);
  }
}

export function aiReady(s: Pick<AppSettings, 'aiEnabled' | 'aiEndpoint'>): boolean {
  return s.aiEnabled && /^https?:\/\//.test(s.aiEndpoint.trim());
}

function base(s: AppSettings): string {
  return s.aiEndpoint.trim().replace(/\/+$/, '');
}

function headers(s: AppSettings): Record<string, string> {
  return { 'content-type': 'application/json', ...(s.aiAccessCode ? { 'x-jogger-access': s.aiAccessCode } : {}) };
}

export async function fetchStatus(s?: AppSettings): Promise<StatusResponse> {
  const settings = s ?? (await getSettings());
  if (!settings.aiEndpoint) throw new AiError('No Worker URL set.', 'not_configured');
  let res: Response;
  try {
    res = await fetch(`${base(settings)}/v1/status`, { headers: headers(settings) });
  } catch {
    throw new AiError('Could not reach the Worker. Check the URL and your connection.', 'network');
  }
  const body = await res.json().catch(() => null);
  const err = ErrorResponse.safeParse(body);
  if (err.success) throw new AiError(err.data.error, err.data.code);
  const ok = StatusResponse.safeParse(body);
  if (!ok.success) throw new AiError('That URL did not answer like a Jogger AI Worker.', 'bad_status');
  return ok.data;
}

/** Calls one AI tool. Throws AiError on any failure; never returns unvalidated data. */
export async function callTool<T extends ToolName>(tool: T, input: ToolInput<T>, opts: { signal?: AbortSignal } = {}): Promise<{ output: ToolOutput<T>; model: string }> {
  const s = await getSettings();
  if (!aiReady(s)) throw new AiError('AI is not set up. Add your Worker URL in Settings → AI.', 'not_configured');
  const inCheck = tools[tool].input.safeParse(input);
  if (!inCheck.success) throw new AiError(`Request too large or invalid (${inCheck.error.issues[0]?.path.join('.')}).`, 'bad_input');
  const log = async (entry: { ok: boolean; error?: string; model?: string; inputTokens?: number; outputTokens?: number }) => {
    await db.aiUsage.add({ id: uid('ai'), timestamp: Date.now(), tool, provider: s.aiProvider, ...entry }).catch(() => undefined);
  };
  let res: Response;
  try {
    res = await fetch(`${base(s)}/v1/tools/${tool}`, {
      method: 'POST',
      headers: headers(s),
      body: JSON.stringify({ input: inCheck.data, provider: s.aiProvider, ...(s.aiModel ? { model: s.aiModel } : {}) }),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new AiError('Cancelled.', 'aborted');
    await log({ ok: false, error: 'network' });
    throw new AiError('Could not reach your AI Worker. You can keep studying without AI.', 'network');
  }
  const body = await res.json().catch(() => null);
  const err = ErrorResponse.safeParse(body);
  if (err.success) {
    await log({ ok: false, error: err.data.code });
    throw new AiError(err.data.error, err.data.code);
  }
  const env = ToolResponse.safeParse(body);
  const out = env.success ? tools[tool].output.safeParse(env.data.output) : undefined;
  if (!env.success || !out?.success) {
    await log({ ok: false, error: 'malformed' });
    throw new AiError('The AI returned a response Jogger could not use. Nothing was changed.', 'malformed');
  }
  await log({ ok: true, model: env.data.model, ...(env.data.usage ? { inputTokens: env.data.usage.inputTokens, outputTokens: env.data.usage.outputTokens } : {}) });
  return { output: out.data as ToolOutput<T>, model: env.data.model };
}

// ------------------------------------------------------------------ grounding

const chunkCache = new Map<string, { at: number; chunks: Chunk[] }>();

export async function courseChunks(courseId: string): Promise<Chunk[]> {
  const docs = await db.docs.where('courseId').equals(courseId).toArray();
  const stamp = docs.reduce((s, d) => s + d.blocks.length + (d.excluded ? 1000 : 0), 0);
  const hit = chunkCache.get(courseId);
  if (hit && hit.at === stamp) return hit.chunks;
  const chunks = docs.flatMap(chunkDoc);
  chunkCache.set(courseId, { at: stamp, chunks });
  return chunks;
}

/** Retrieves the few most relevant excerpts. Only these leave the browser. */
export async function groundingFor(courseId: string, query: string, k = 5): Promise<{ excerpts: Excerpt[]; refs: Map<string, SourceRef> }> {
  return toExcerpts(search(await courseChunks(courseId), query, k));
}

export function citeIds(ids: string[], refs: Map<string, SourceRef>): SourceRef[] {
  const out: SourceRef[] = [];
  for (const id of ids) {
    const r = refs.get(id);
    if (r && !out.includes(r)) out.push(r);
  }
  return out;
}
