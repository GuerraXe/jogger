// @vitest-environment node
import { handle, allowedOrigin } from './index';
import { anthropicProvider, ProviderError, type Env } from './providers';
import { buildPrompt } from './prompts';
import { tools, TOOL_NAMES } from '../../src/ai/schemas';

const env: Env = { ANTHROPIC_API_KEY: 'test-key', ALLOWED_ORIGINS: 'https://me.github.io' };
const ORIGIN = { origin: 'https://me.github.io', 'content-type': 'application/json' };

const evalInput = {
  question: 'Define span.',
  modelAnswer: 'The set of all linear combinations of the vectors.',
  keyPoints: ['linear combinations'],
  answer: 'all combinations of the vectors',
  excerpts: [{ id: 'S1', docName: 'notes.pdf', location: 'p. 2', text: 'The span is the set of all linear combinations.' }],
};

afterEach(() => vi.restoreAllMocks());

describe('AI Worker', () => {
  it('reports status and providers without exposing the key', async () => {
    const res = await handle(new Request('https://w.dev/v1/status', { headers: ORIGIN }), env);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://me.github.io');
    expect(body.providers[0]).toMatchObject({ id: 'anthropic', configured: true, defaultModel: 'claude-opus-5-5' });
    expect(JSON.stringify(body)).not.toContain('test-key');
    expect(body.tools).toHaveLength(10);
  });

  it('rejects unknown origins, missing access codes and bad input', async () => {
    const r1 = await handle(new Request('https://w.dev/v1/status', { headers: { origin: 'https://evil.example' } }), env);
    expect(r1.status).toBe(403);
    expect(allowedOrigin('http://localhost:5173', env)).toBe('http://localhost:5173');
    const r2 = await handle(new Request('https://w.dev/v1/status', { headers: ORIGIN }), { ...env, ACCESS_CODE: 'abc' });
    expect(r2.status).toBe(401);
    const r3 = await handle(new Request('https://w.dev/v1/tools/evaluateAnswer', { method: 'POST', headers: ORIGIN, body: JSON.stringify({ input: { question: 1 } }) }), env);
    expect(r3.status).toBe(400);
    const r4 = await handle(new Request('https://w.dev/v1/tools/nope', { method: 'POST', headers: ORIGIN, body: '{}' }), env);
    expect(r4.status).toBe(404);
    const r5 = await handle(new Request('https://w.dev/v1/tools/evaluateAnswer', { method: 'POST', headers: ORIGIN, body: JSON.stringify({ input: evalInput }) }), {
      ALLOWED_ORIGINS: env.ALLOWED_ORIGINS,
    });
    expect(r5.status).toBe(503);
  });

  it('runs a tool through the provider and validates the output', async () => {
    const spy = vi.spyOn(anthropicProvider, 'run').mockResolvedValue({
      output: { score: 0.9, verdict: 'correct', feedback: 'Good.', missing: [], misconception: '' },
      model: 'claude-opus-5-5',
      usage: { inputTokens: 100, outputTokens: 20 },
    });
    const res = await handle(new Request('https://w.dev/v1/tools/evaluateAnswer', { method: 'POST', headers: ORIGIN, body: JSON.stringify({ input: evalInput }) }), env);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, provider: 'anthropic', model: 'claude-opus-5-5', output: { verdict: 'correct' } });
    const call = spy.mock.calls[0][0];
    expect(call.model).toBe('claude-opus-5-5');
    expect(call.effort).toBe('low');
    expect(call.user).toContain('<excerpt id="S1"');
  });

  it('turns malformed output and provider errors into clean JSON errors', async () => {
    vi.spyOn(anthropicProvider, 'run').mockResolvedValueOnce({ output: { score: 5 }, model: 'm', usage: { inputTokens: 1, outputTokens: 1 } });
    const bad = await handle(new Request('https://w.dev/v1/tools/evaluateAnswer', { method: 'POST', headers: ORIGIN, body: JSON.stringify({ input: evalInput }) }), env);
    expect(bad.status).toBe(502);
    expect((await bad.json()).code).toBe('malformed');
    vi.spyOn(anthropicProvider, 'run').mockRejectedValueOnce(new ProviderError('declined', 'refused', 422));
    const refused = await handle(new Request('https://w.dev/v1/tools/evaluateAnswer', { method: 'POST', headers: ORIGIN, body: JSON.stringify({ input: evalInput }) }), env);
    expect(refused.status).toBe(422);
  });

  it('has a prompt for every tool, and every tutor style changes behaviour', () => {
    for (const t of TOOL_NAMES) expect(tools[t].description.length).toBeGreaterThan(10);
    const styles = new Set(
      (['patient', 'socratic', 'examiner', 'simplifier', 'coach'] as const).map(
        (style) => buildPrompt('tutorConversation', { courseTitle: 'C', style, learnerSummary: '', history: [], message: 'hi', excerpts: [] }).system,
      ),
    );
    expect(styles.size).toBe(5);
  });
});
