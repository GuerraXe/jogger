// @vitest-environment node
import { BIOLOGY_PDF, makeDocx, makePdf, makePptx } from '../../test/fixtures';
import { analyzeDocuments } from '../analyze';
import { extractDocx, extractPptx } from './office';
import { extractPdfWith, type PdfjsLike } from './pdf';
import { extractMarkdown, extractPlainText } from './plain';
import { kindFromName } from './index';

async function nodePdfjs(): Promise<PdfjsLike> {
  return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsLike;
}

describe('PDF extraction', () => {
  it('keeps headings (by font size), paragraphs and page numbers, and drops page-number lines', async () => {
    const bytes = await makePdf(BIOLOGY_PDF.title, BIOLOGY_PDF.pages);
    const res = await extractPdfWith(await nodePdfjs(), bytes);
    expect(res.pageCount).toBe(2);
    const headings = res.blocks.filter((b) => b.kind === 'heading');
    expect(headings.map((h) => h.text)).toEqual(['Introduction to Cell Biology', 'Cell Structure', 'Organelles', 'Cell Division', 'Energy']);
    expect(headings[0].level).toBe(1);
    expect(headings[1].level).toBe(2);
    const para = res.blocks.find((b) => b.text.startsWith('Mitosis is'))!;
    expect(para.page).toBe(2);
    expect(para.text).toContain('genetically identical daughter cells');
    expect(res.blocks.some((b) => b.text === '1' || b.text === '2')).toBe(false);
  });

  it('builds a course from the PDF with page citations', async () => {
    const bytes = await makePdf(BIOLOGY_PDF.title, BIOLOGY_PDF.pages);
    const res = await extractPdfWith(await nodePdfjs(), bytes);
    const draft = analyzeDocuments([{ id: 'p', name: 'bio.pdf', kind: 'pdf', blocks: res.blocks, importance: 'normal', excluded: false }]);
    expect(draft.title).toBe('Introduction to Cell Biology');
    expect(draft.units.map((u) => u.title)).toEqual(['Cell Structure', 'Organelles', 'Cell Division', 'Energy']);
    const mitosis = draft.concepts.get('mitosi') ?? draft.concepts.get('mitosis');
    expect(mitosis?.sources[0]).toMatchObject({ docName: 'bio.pdf', page: 2, location: 'p. 2' });
    expect(draft.concepts.get('nucleu') ?? draft.concepts.get('nucleus')).toBeDefined();
  });

  it('reports scanned and unreadable PDFs clearly', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const empty = await PDFDocument.create();
    empty.addPage();
    const res = await extractPdfWith(await nodePdfjs(), await empty.save());
    expect(res.blocks).toHaveLength(0);
    expect(res.warnings[0]).toMatch(/scanned/);
    await expect(extractPdfWith(await nodePdfjs(), new TextEncoder().encode('not a pdf'))).rejects.toThrow(/could not be read/);
  });
});

describe('DOCX extraction', () => {
  it('reads heading styles (including localized ids), lists and bold terms', () => {
    const bytes = makeDocx([
      { style: 'Title', text: 'Economics 101' },
      { style: 'Kop1', text: 'Markets' },
      { text: ' is the quantity of a good that buyers want at each price.', bold: 'Demand' },
      { style: 'Heading2', text: 'Supply' },
      { text: 'Write the demand curve', list: true },
      { text: 'Write the supply curve', list: true },
      { text: 'Find where they cross', list: true },
    ]);
    const res = extractDocx(bytes);
    expect(res.blocks[0]).toMatchObject({ kind: 'heading', level: 1, text: 'Economics 101' });
    expect(res.blocks[1]).toMatchObject({ kind: 'heading', level: 1, text: 'Markets' });
    expect(res.blocks[2]).toMatchObject({ kind: 'para', emphasis: ['Demand'] });
    expect(res.blocks[3]).toMatchObject({ kind: 'heading', level: 2 });
    expect(res.blocks[4]).toMatchObject({ kind: 'item', numbered: true });
  });
  it('rejects files that are not zip archives', () => {
    expect(() => extractDocx(new Uint8Array([1, 2, 3]))).toThrow(/not a valid Office document/);
  });
});

describe('PPTX extraction', () => {
  it('reads slide titles and bullets with slide numbers, skipping slide-number placeholders', () => {
    const bytes = makePptx([
      { title: 'Thermodynamics', bullets: ['Heat & work'] },
      { title: 'Entropy', bullets: ['Entropy is a measure of disorder in a system.', 'It always increases in an isolated system.'] },
      { title: 'Enthalpy', bullets: ['Enthalpy is the total heat content of a system.', 'Measured in joules.'] },
    ]);
    const res = extractPptx(bytes);
    expect(res.pageCount).toBe(3);
    expect(res.blocks.filter((b) => b.kind === 'heading').map((b) => b.text)).toEqual(['Thermodynamics', 'Entropy', 'Enthalpy']);
    const ent = res.blocks.find((b) => b.text.startsWith('Entropy is'))!;
    expect(ent).toMatchObject({ slide: 2, kind: 'item' });
    expect(res.blocks.some((b) => b.text === 'Heat & work')).toBe(true);
    expect(res.blocks.some((b) => /^\d$/.test(b.text))).toBe(false);
    const draft = analyzeDocuments([{ id: 's', name: 'thermo.pptx', kind: 'pptx', blocks: res.blocks, importance: 'normal', excluded: false }]);
    expect(draft.concepts.get('entropy')?.sources[0]).toMatchObject({ slide: 2, location: 'slide 2' });
  });
});

describe('text and markdown', () => {
  it('detects plain-text headings and markdown structure', () => {
    const t = extractPlainText('CHAPTER 1: FORCES\n\n1.1 Newton\'s laws\n\nA force is a push or a pull on an object.\n\n- item one\n- item two');
    expect(t.blocks.map((b) => b.kind)).toEqual(['heading', 'heading', 'para', 'item', 'item']);
    expect(t.blocks[1].level).toBe(2);
    const m = extractMarkdown('# T\n\nSome **bold term** here.\n\n1. one\n2. two\n\n| a | b |\n|---|---|\n| x | y |');
    expect(m.blocks[1]).toMatchObject({ kind: 'para', text: 'Some bold term here.', emphasis: ['bold term'] });
    expect(m.blocks[2]).toMatchObject({ kind: 'item', numbered: true });
    expect(m.blocks.map((b) => b.text).slice(-2)).toEqual(['a — b', 'x — y']);
  });
  it('maps file names to kinds', () => {
    expect(kindFromName('Notes.PDF')).toBe('pdf');
    expect(kindFromName('a.markdown')).toBe('md');
    expect(kindFromName('a.doc')).toBeUndefined();
  });
});
