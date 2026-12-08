import { db, saveSettings, useDatabase } from '../db/db';
import { AiError, callTool, fetchStatus } from './client';
import { chunkDoc, search, toExcerpts } from './retrieval';

let n = 0;
beforeEach(async () => {
  useDatabase(`ai-${++n}`);
  await saveSettings({ aiEnabled: true, aiEndpoint: 'https://ai.example.dev/' });
});
afterEach(() => vi.unstubAllGlobals());

const input = { question: 'q', modelAnswer: 'm', keyPoints: [], answer: 'a', excerpts: [] };

function stubFetch(body: unknown, status = 200) {
  const f = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', f);
  return f;
}

describe('AI client', () => {
  it('returns validated output and logs usage', async () => {
    const f = stubFetch({ ok: true, provider: 'anthropic', model: 'claude-opus-5-5', output: { score: 1, verdict: 'correct', feedback: 'ok', missing: [], misconception: '' }, usage: { inputTokens: 5, outputTokens: 3 } });
    const r = await callTool('evaluateAnswer', input);
    expect(r.output.verdict).toBe('correct');
    expect(f.mock.calls[0][0]).toBe('https://ai.example.dev/v1/tools/evaluateAnswer');
    const log = await db.aiUsage.toArray();
    expect(log[0]).toMatchObject({ ok: true, tool: 'evaluateAnswer', inputTokens: 5 });
  });

  it('rejects malformed model output gracefully', async () => {
    stubFetch({ ok: true, provider: 'anthropic', model: 'x', output: { score: 'high' } });
    await expect(callTool('evaluateAnswer', input)).rejects.toMatchObject({ code: 'malformed' });
    stubFetch({ hello: 'world' });
    await expect(callTool('evaluateAnswer', input)).rejects.toBeInstanceOf(AiError);
  });

  it('passes Worker errors through and handles network failure and disabled AI', async () => {
    stubFetch({ ok: false, error: 'Access code missing', code: 'access' }, 401);
    await expect(callTool('evaluateAnswer', input)).rejects.toThrow('Access code missing');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(callTool('evaluateAnswer', input)).rejects.toMatchObject({ code: 'network' });
    await expect(fetchStatus()).rejects.toMatchObject({ code: 'network' });
    await saveSettings({ aiEnabled: false });
    await expect(callTool('evaluateAnswer', input)).rejects.toMatchObject({ code: 'not_configured' });
  });
});

describe('retrieval', () => {
  it('finds the relevant chunk and keeps its citation', () => {
    const chunks = chunkDoc({
      id: 'd',
      name: 'bio.pdf',
      excluded: false,
      blocks: [
        { kind: 'heading', text: 'Cells', page: 1 },
        { kind: 'para', text: 'A cell is the basic unit of life.', page: 1 },
        { kind: 'heading', text: 'Energy', page: 2 },
        { kind: 'para', text: 'Mitochondria produce ATP for the cell through respiration.', page: 2 },
      ],
    });
    const hits = search(chunks, 'how do mitochondria make energy?', 2);
    expect(hits[0].chunk.ref).toMatchObject({ docName: 'bio.pdf', page: 2, section: 'Energy' });
    const { excerpts, refs } = toExcerpts(hits);
    expect(excerpts[0].id).toBe('S1');
    expect(refs.get('S1')!.location).toBe('p. 2');
  });
});
