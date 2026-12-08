/**
 * Local retrieval over a course's source documents (BM25). Used to send only
 * the few relevant excerpts to the AI (never whole documents), and as the
 * offline "search your material" fallback when AI is off.
 */
import type { Block, SourceDoc, SourceRef } from '../db/types';
import { contentWords, singular, truncate } from '../lib/text';
import type { Excerpt } from './schemas';

export interface Chunk {
  id: string;
  text: string;
  ref: SourceRef;
  terms: string[];
}

const CHUNK_CHARS = 900;

export function chunkDoc(doc: Pick<SourceDoc, 'id' | 'name' | 'blocks' | 'excluded'>): Chunk[] {
  if (doc.excluded) return [];
  const out: Chunk[] = [];
  let heading = '';
  let buf: Block[] = [];
  const flush = () => {
    if (!buf.length) return;
    const text = buf.map((b) => b.text).join('\n');
    const first = buf[0];
    const location = first.page ? `p. ${first.page}` : first.slide ? `slide ${first.slide}` : heading ? `§ ${heading}` : 'document';
    const body = heading ? `${heading}\n${text}` : text;
    out.push({
      id: `${doc.id}#${out.length}`,
      text: body,
      ref: {
        docId: doc.id,
        docName: doc.name,
        location,
        ...(first.page ? { page: first.page } : {}),
        ...(first.slide ? { slide: first.slide } : {}),
        ...(heading ? { section: heading } : {}),
        excerpt: truncate(text, 240),
      },
      terms: contentWords(body).map(singular),
    });
    buf = [];
  };
  for (const b of doc.blocks) {
    if (b.kind === 'heading') {
      flush();
      heading = b.text;
      continue;
    }
    const len = buf.reduce((s, x) => s + x.text.length, 0);
    const pageChange = buf.length && (buf[0].page !== b.page || buf[0].slide !== b.slide);
    if (len + b.text.length > CHUNK_CHARS || pageChange) flush();
    buf.push(b);
  }
  flush();
  return out;
}

export function search(chunks: Chunk[], query: string, k = 5): { chunk: Chunk; score: number }[] {
  const q = [...new Set(contentWords(query).map(singular))];
  if (!q.length || !chunks.length) return [];
  const N = chunks.length;
  const avg = chunks.reduce((s, c) => s + c.terms.length, 0) / N || 1;
  const df = new Map<string, number>();
  for (const c of chunks) for (const t of new Set(c.terms)) df.set(t, (df.get(t) ?? 0) + 1);
  const k1 = 1.4;
  const b = 0.75;
  const scored = chunks.map((c) => {
    const tf = new Map<string, number>();
    for (const t of c.terms) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * c.terms.length) / avg));
    }
    return { chunk: c, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, k);
}

/** Excerpts for an AI request, with ids S1..Sn, and the map back to sources. */
export function toExcerpts(hits: { chunk: Chunk }[]): { excerpts: Excerpt[]; refs: Map<string, SourceRef> } {
  const refs = new Map<string, SourceRef>();
  const excerpts = hits.map((h, i) => {
    const id = `S${i + 1}`;
    refs.set(id, h.chunk.ref);
    return { id, docName: h.chunk.ref.docName, location: h.chunk.ref.location, text: truncate(h.chunk.text, 3800) };
  });
  return { excerpts, refs };
}
