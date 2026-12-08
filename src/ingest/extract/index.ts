import type { DocKind } from '../../db/types';
import { extractDocx, extractPptx } from './office';
import { extractPdfWith, loadBrowserPdfjs, type PdfjsLike } from './pdf';
import { extractMarkdown, extractPlainText, type ExtractResult } from './plain';

export type { ExtractResult };

export const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.pptx', '.txt', '.md', '.markdown'];

export function kindFromName(name: string): DocKind | undefined {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'pptx') return 'pptx';
  if (ext === 'txt' || ext === 'text') return 'txt';
  if (ext === 'md' || ext === 'markdown') return 'md';
  return undefined;
}

export async function extractBytes(kind: DocKind, data: Uint8Array, pdfjs?: PdfjsLike): Promise<ExtractResult> {
  switch (kind) {
    case 'pdf':
      return extractPdfWith(pdfjs ?? (await loadBrowserPdfjs()), data);
    case 'docx':
      return extractDocx(data);
    case 'pptx':
      return extractPptx(data);
    case 'md':
      return extractMarkdown(new TextDecoder().decode(data));
    case 'txt':
      return extractPlainText(new TextDecoder().decode(data));
  }
}
