/** The demo PDFs in public/samples/ go through the real extractor and analyser and come out as usable courses. */
// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeDocuments } from './analyze';
import { extractPdfWith, type PdfjsLike } from './extract/pdf';

const dir = resolve(process.cwd(), 'public/samples');
const index = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8')) as { file: string; title: string }[];

describe.each(index)('sample $file', ({ file, title }) => {
  it('builds a full course', async () => {
    const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsLike;
    const res = await extractPdfWith(pdfjs, new Uint8Array(readFileSync(resolve(dir, file))));
    const draft = analyzeDocuments([{ id: 'd', name: file, kind: 'pdf', blocks: res.blocks, importance: 'normal', excluded: false }]);
    const concepts = [...draft.concepts.values()];
    const t = (k: string) => draft.concepts.get(k)?.title ?? k;
    console.log(
      `${file}: "${draft.title}" | ${draft.units.length} units | ${concepts.length} concepts | ${draft.objectives.length} objectives | ${draft.practice.length} problems\n` +
        draft.units.map((u) => `  ${u.title}: ${u.lessons.map((l) => `${l.title} [${l.conceptKeys.map(t).join(', ')}]`).join(' / ')}`).join('\n'),
    );
    expect(draft.title).toContain(title.split(':')[0]);
    expect(draft.units).toHaveLength(3);
    expect(concepts.length).toBeGreaterThanOrEqual(12);
    expect(draft.objectives.length).toBe(4);
    expect(draft.practice.length).toBe(4);
    expect(concepts.some((c) => c.kind === 'procedure')).toBe(true);
    expect(concepts.every((c) => c.sources.length > 0)).toBe(true);
  });
});
