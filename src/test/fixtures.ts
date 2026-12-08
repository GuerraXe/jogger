/** Builds real PDF / DOCX / PPTX files in memory for tests and the e2e sample. */
import { strToU8, zipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';

export interface PdfSection {
  heading: string;
  paragraphs: string[];
}

export async function makePdf(title: string, sections: PdfSection[][]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  sections.forEach((pageSections, pi) => {
    const page = pdf.addPage([612, 792]);
    let y = 740;
    if (pi === 0) {
      page.drawText(title, { x: 56, y, size: 22, font: bold });
      y -= 40;
    }
    for (const s of pageSections) {
      page.drawText(s.heading, { x: 56, y, size: 16, font: bold });
      y -= 26;
      for (const p of s.paragraphs) {
        // naive wrap at ~90 chars
        const words = p.split(' ');
        let line = '';
        for (const w of words) {
          if ((line + ' ' + w).length > 88) {
            page.drawText(line.trim(), { x: 56, y, size: 11, font });
            y -= 15;
            line = '';
          }
          line += ' ' + w;
        }
        if (line.trim()) {
          page.drawText(line.trim(), { x: 56, y, size: 11, font });
          y -= 15;
        }
        y -= 9;
      }
      y -= 10;
    }
    page.drawText(String(pi + 1), { x: 300, y: 30, size: 9, font });
  });
  return pdf.save();
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function makeDocx(paras: { style?: string; text: string; bold?: string; list?: boolean }[]): Uint8Array {
  const body = paras
    .map((p) => {
      const pPr = p.style || p.list ? `<w:pPr>${p.style ? `<w:pStyle w:val="${p.style}"/>` : ''}${p.list ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}</w:pPr>` : '';
      const runs = p.bold
        ? `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${esc(p.bold)}</w:t></w:r><w:r><w:t xml:space="preserve">${esc(p.text)}</w:t></w:r>`
        : `<w:r><w:t xml:space="preserve">${esc(p.text)}</w:t></w:r>`;
      return `<w:p>${pPr}${runs}</w:p>`;
    })
    .join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  const numbering = `<?xml version="1.0"?><w:numbering xmlns:w="x"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'word/document.xml': strToU8(doc),
    'word/numbering.xml': strToU8(numbering),
    'word/styles.xml': strToU8('<?xml version="1.0"?><w:styles xmlns:w="x"><w:style w:type="paragraph" w:styleId="Kop1"><w:name w:val="heading 1"/></w:style></w:styles>'),
  });
}

export function makePptx(slides: { title: string; bullets: string[] }[]): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
  };
  slides.forEach((s, i) => {
    const bullets = s.bullets.map((b) => `<a:p><a:pPr lvl="0"/><a:r><a:rPr lang="en-US"/><a:t>${esc(b)}</a:t></a:r></a:p>`).join('');
    files[`ppt/slides/slide${i + 1}.xml`] = strToU8(
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>` +
        `<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${esc(s.title)}</a:t></a:r></a:p></p:txBody></p:sp>` +
        `<p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody>${bullets}</p:txBody></p:sp>` +
        `<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${i + 1}</a:t></a:r></a:p></p:txBody></p:sp>` +
        `</p:spTree></p:cSld></p:sld>`,
    );
  });
  return zipSync(files);
}

export const BIOLOGY_PDF: { title: string; pages: PdfSection[][] } = {
  title: 'Introduction to Cell Biology',
  pages: [
    [
      {
        heading: 'Cell Structure',
        paragraphs: [
          'A cell is the basic structural and functional unit of all living organisms. Every living thing is made of one or more cells.',
          'The nucleus is the membrane-bound organelle that contains the genetic material of the cell. It is a key topic for the exam.',
          'The cell membrane is a thin barrier that controls what enters and leaves the cell.',
        ],
      },
      {
        heading: 'Organelles',
        paragraphs: [
          'A mitochondrion is an organelle that produces energy for the cell through cellular respiration.',
          'A ribosome is a small structure that builds proteins from amino acids.',
        ],
      },
    ],
    [
      {
        heading: 'Cell Division',
        paragraphs: [
          'Mitosis is a type of cell division that produces two genetically identical daughter cells.',
          'Meiosis is a type of cell division that produces four sex cells with half the chromosomes.',
          'For example, skin cells divide by mitosis to heal a cut.',
        ],
      },
      {
        heading: 'Energy',
        paragraphs: [
          'Photosynthesis is the process by which plants turn light energy into chemical energy.',
          'ATP is the molecule that stores and carries energy inside cells.',
        ],
      },
    ],
  ],
};
