import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeDocuments, matchDefinition, looksLikeFormula, type DocInput } from './analyze';
import { extractMarkdown, extractPlainText } from './extract/plain';

const sample = readFileSync(resolve(process.cwd(), 'samples/linear-algebra-notes.md'), 'utf8');

function doc(id: string, name: string, text: string, kind: 'md' | 'txt' = 'md'): DocInput {
  const { blocks } = kind === 'md' ? extractMarkdown(text) : extractPlainText(text);
  return { id, name, kind, blocks, importance: 'normal', excluded: false };
}

describe('matchDefinition', () => {
  it.each([
    ['A basis is a linearly independent set of vectors whose span is the whole space.', 'Basis'],
    ['Gaussian elimination is an algorithm that uses row operations.', 'Gaussian elimination'],
    ['The span is the set of all linear combinations of a given set of vectors.', 'Span'],
    ['A square matrix with no inverse is called singular.', 'Singular'],
    ['Entropy refers to the disorder of a system.', 'Entropy'],
    ['Photosynthesis: the process by which plants turn light into chemical energy.', 'Photosynthesis'],
  ])('finds the term in %s', (sentence, term) => {
    expect(matchDefinition(sentence, true)?.term).toBe(term);
  });

  it.each([
    'This is a great example of elimination.',
    'It is the most important technique in this course.',
    'There are three steps to follow.',
    'The second step is a check of the pivots.',
    'Order matters: in general AB is not equal to BA.',
  ])('rejects non-definitions: %s', (sentence) => {
    expect(matchDefinition(sentence, false)).toBeUndefined();
  });
});

describe('looksLikeFormula', () => {
  it('detects equations but not prose with an equals sign', () => {
    expect(looksLikeFormula('F = ma')).toBe(true);
    expect(looksLikeFormula('A⁻¹ = (1/(ad − bc)) [d −b; −c a]')).toBe(true);
    expect(looksLikeFormula('The result = whatever the students and teachers decide to write about here')).toBe(false);
  });
});

describe('analyzeDocuments on the sample notes', () => {
  const draft = analyzeDocuments([doc('d1', 'linear-algebra-notes.md', sample)]);
  const titles = [...draft.concepts.values()].map((c) => c.title);

  it('builds units from the headings, skipping objectives and practice sections', () => {
    expect(draft.title).toBe('Linear Algebra: Course Notes');
    expect(draft.units.map((u) => u.title)).toEqual(['Systems of Equations', 'Matrices', 'Vector Spaces']);
  });

  it('extracts definitions, the procedure and the formula with sources', () => {
    for (const t of ['Linear system', 'Gaussian elimination', 'Pivot position', 'Row echelon form', 'Reduced row echelon form', 'Matrix multiplication', 'Inverse matrix', 'Determinant', 'Span', 'Basis', 'Dimension']) {
      expect(titles).toContain(t);
    }
    const proc = [...draft.concepts.values()].find((c) => c.kind === 'procedure')!;
    expect(proc.steps).toHaveLength(4);
    expect(proc.title.toLowerCase()).toContain('gaussian elimination');
    const formula = [...draft.concepts.values()].find((c) => c.kind === 'formula')!;
    expect(formula.formula).toContain('ad − bc');
    const ge = draft.concepts.get('gaussian elimination')!;
    expect(ge.sources[0]).toMatchObject({ docId: 'd1', section: 'Gaussian elimination' });
  });

  it('flags objectives and emphasis, and links prerequisites', () => {
    const ge = draft.concepts.get('gaussian elimination')!;
    expect(ge.flags.has('objective')).toBe(true);
    expect(ge.flags.has('emphasized')).toBe(true);
    expect(ge.related).toContain('row echelon form');
    const basis = draft.concepts.get('basis')!;
    expect(basis.prerequisites).toContain('span');
    expect(ge.importance).toBeGreaterThan(draft.concepts.get('dimension')!.importance);
  });

  it('links practice problems with answers and keeps lessons short', () => {
    expect(draft.practice.length).toBe(2);
    expect(draft.practice[0].answer).toBe('x = 1, y = 2');
    for (const u of draft.units) for (const l of u.lessons) expect(l.conceptKeys.length).toBeLessThanOrEqual(4);
    expect(draft.coverage[0].usedBlocks / draft.coverage[0].blocks).toBeGreaterThan(0.6);
  });
});

describe('analyzeDocuments across documents', () => {
  it('merges repeated concepts, reports conflicting definitions and respects exclusion', () => {
    const a = doc('a', 'a.md', '# Biology\n\n## Cells\n\nA cell is the basic unit of life.\n\n## Energy\n\nATP is the energy currency of the cell.');
    const b = doc('b', 'b.md', '# Biology 2\n\n## Cells\n\nA cell is a small prison room in a jail building.');
    const c = { ...doc('c', 'c.md', '# Other\n\n## Topic\n\nA widget is a small gadget.'), excluded: true };
    const draft = analyzeDocuments([a, b, c]);
    const cell = draft.concepts.get('cell')!;
    expect(cell.flags.has('repeated')).toBe(true);
    expect(cell.sources.map((s) => s.docId)).toEqual(['a', 'b']);
    expect(draft.problems.some((p) => p.message.includes('Possible conflict') && p.message.includes('Cell'))).toBe(true);
    expect(draft.concepts.has('widget')).toBe(false);
    expect(draft.units.filter((u) => u.title === 'Cells')).toHaveLength(1);
  });

  it('handles a plain text file with no headings as one unit', () => {
    const t = doc('t', 'chem_notes.txt', 'An atom is the smallest unit of a chemical element.\n\nA molecule is a group of atoms bonded together.\n\nAn ion is an atom with a net electric charge.', 'txt');
    const draft = analyzeDocuments([t]);
    expect(draft.units).toHaveLength(1);
    expect(draft.units[0].title).toBe('Chem Notes');
    expect(draft.concepts.size).toBe(3);
  });

  it('reports an error when nothing can be extracted', () => {
    const draft = analyzeDocuments([doc('x', 'x.md', 'hello')]);
    expect(draft.problems.some((p) => p.severity === 'error')).toBe(true);
  });
});
