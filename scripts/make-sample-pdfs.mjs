#!/usr/bin/env node
/**
 * Generates demo course PDFs in public/samples/ (served by the app, so the
 * Import screen can load them too). Real text-layer PDFs laid out like class
 * notes: title, learning objectives, units and lessons as headings,
 * definitions, a numbered procedure, a formula, examples, and practice
 * problems with answers.
 *
 *   node scripts/make-sample-pdfs.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { SAMPLES } from './sample-content.mjs';

const OUT = join(process.cwd(), 'public', 'samples');
const PAGE = { w: 612, h: 792, margin: 64 };
const SIZE = { title: 24, unit: 18, lesson: 14, body: 11 };
const INK = rgb(0.06, 0.09, 0.16);
const BLUE = rgb(0, 0.44, 0.72);

async function build(sample) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(sample.title);
  pdf.setSubject(sample.subtitle);
  pdf.setProducer('jogger sample generator');
  pdf.setCreator('jogger');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = PAGE.w - PAGE.margin * 2;
  let page;
  let y = 0;
  let pageNo = 0;

  const newPage = () => {
    page = pdf.addPage([PAGE.w, PAGE.h]);
    pageNo++;
    y = PAGE.h - PAGE.margin;
    page.drawText(sample.short, { x: PAGE.margin, y: PAGE.h - 36, size: 8, font, color: rgb(0.45, 0.5, 0.58) });
    page.drawText(`Page ${pageNo}`, { x: PAGE.w - PAGE.margin - 36, y: 32, size: 8, font, color: rgb(0.45, 0.5, 0.58) });
  };
  const need = (h) => {
    if (y - h < PAGE.margin) newPage();
  };
  const wrap = (text, f, size, max) => {
    const words = text.split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (f.widthOfTextAtSize(next, size) > max && line) {
        lines.push(line);
        line = w;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };
  const para = (text, { indent = 0, f = font, size = SIZE.body, gap = 8, color = INK, lead } = {}) => {
    const leadW = lead ? font.widthOfTextAtSize(lead + ' ', size) : 0;
    const lines = wrap(text, f, size, width - indent - leadW);
    need(lines.length * size * 1.45 + gap);
    lines.forEach((l, i) => {
      if (i === 0 && lead) page.drawText(lead, { x: PAGE.margin + indent, y, size, font, color });
      page.drawText(l, { x: PAGE.margin + indent + leadW, y, size, font: f, color });
      y -= size * 1.45;
    });
    y -= gap;
  };
  const heading = (text, size, color = INK, before = 10) => {
    need(size * 2 + 40);
    y -= before;
    page.drawText(text, { x: PAGE.margin, y, size, font: bold, color });
    y -= size * 1.6;
  };

  newPage();
  // Title block
  for (const line of wrap(sample.title, bold, SIZE.title, width)) {
    page.drawText(line, { x: PAGE.margin, y, size: SIZE.title, font: bold, color: INK });
    y -= SIZE.title * 1.3;
  }
  y -= SIZE.title * 0.1;
  para(sample.subtitle, { color: rgb(0.3, 0.36, 0.45), gap: 14 });

  heading('Learning Objectives', SIZE.unit, BLUE, 4);
  for (const o of sample.objectives) para(o, { indent: 10, lead: '•', gap: 4 });
  y -= 8;

  sample.units.forEach((unit, ui) => {
    heading(`Unit ${ui + 1}: ${unit.title}`, SIZE.unit, BLUE, 14);
    for (const lesson of unit.lessons) {
      heading(lesson.title, SIZE.lesson);
      for (const block of lesson.blocks) {
        if (typeof block === 'string') para(block);
        else if (block.steps) {
          if (block.intro) para(block.intro, { gap: 4 });
          block.steps.forEach((s, i) => para(s, { indent: 10, lead: `${i + 1}.`, gap: 3 }));
          y -= 6;
        } else if (block.formula) {
          para(block.formula, { f: bold, indent: 18, gap: 10 });
        } else if (block.bullets) {
          block.bullets.forEach((b) => para(b, { indent: 10, lead: '•', gap: 3 }));
          y -= 6;
        }
      }
    }
  });

  heading('Practice Problems', SIZE.unit, BLUE, 14);
  sample.practice.forEach((p, i) => {
    para(p.q, { lead: `${i + 1}.`, gap: 2 });
    para(`Answer: ${p.a}`, { indent: 14, color: rgb(0.25, 0.3, 0.38), gap: 10 });
  });

  return pdf.save();
}

mkdirSync(OUT, { recursive: true });
for (const s of SAMPLES) {
  const bytes = await build(s);
  writeFileSync(join(OUT, s.file), bytes);
  console.log(`${s.file}  ${(bytes.length / 1024).toFixed(1)} KB`);
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(SAMPLES.map(({ file, title, subtitle, subject }) => ({ file, title, subtitle, subject })), null, 2) + '\n');
console.log(`Wrote ${SAMPLES.length} PDFs to public/samples/`);
