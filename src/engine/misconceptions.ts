/**
 * Misconception tracking. A mistake becomes a recurring misconception when it
 * repeats: the same confusion twice, a procedure order error twice, or the same
 * concept missed three times. Recurring misconceptions get a targeted Fix-it
 * lesson, a retest in a different format and extra review. They resolve after
 * correct answers since then (2 after the Fix-it lesson, 3 without it).
 */
import type { Attempt, Concept, Misconception } from '../db/types';
import { contentWords, singular, truncate } from '../lib/text';
import { uid } from '../lib/util';

export const RECURRING = { confusion: 2, sequence: 2, gap: 3 } as const;

export function isRecurring(m: Misconception): boolean {
  return m.status === 'active' && m.count >= RECURRING[m.kind];
}

export interface MisconceptionUpdate {
  upserts: Misconception[];
  /** Became recurring with this attempt. */
  becameRecurring: Misconception[];
  resolved: Misconception[];
}

export function observeAttempt(existing: Misconception[], a: Attempt, titleOf: (id: string) => string): MisconceptionUpdate {
  const upserts: Misconception[] = [];
  const becameRecurring: Misconception[] = [];
  const resolved: Misconception[] = [];
  const active = existing.filter((m) => m.status === 'active' && m.conceptId === a.conceptId);

  if (a.correctness < 0.5) {
    let kind: Misconception['kind'] = 'gap';
    if (a.confusedWithConceptId) kind = 'confusion';
    else if (a.type === 'order') kind = 'sequence';
    const hit = active.find((m) => m.kind === kind && (kind !== 'confusion' || m.confusedWithConceptId === a.confusedWithConceptId));
    const title = titleOf(a.conceptId);
    const m: Misconception = hit
      ? { ...hit, count: hit.count + 1, lastSeenAt: a.timestamp, correctSince: 0 }
      : {
          id: uid('mis'),
          courseId: a.courseId,
          conceptId: a.conceptId,
          ...(a.confusedWithConceptId ? { confusedWithConceptId: a.confusedWithConceptId } : {}),
          kind,
          description:
            kind === 'confusion'
              ? `Confuses ${title} with ${titleOf(a.confusedWithConceptId!)}`
              : kind === 'sequence'
                ? `Mixes up the order of the steps in ${title}`
                : `Repeatedly misses ${title}`,
          count: 1,
          firstSeenAt: a.timestamp,
          lastSeenAt: a.timestamp,
          status: 'active',
          correctSince: 0,
        };
    upserts.push(m);
    if (m.count === RECURRING[m.kind]) becameRecurring.push(m);
    // Other active misconceptions on this concept lose their progress too.
    for (const o of active) if (o.id !== m.id && o.correctSince > 0) upserts.push({ ...o, correctSince: 0 });
    return { upserts, becameRecurring, resolved };
  }

  if (a.correctness >= 0.99) {
    for (const m of active) {
      const correctSince = m.correctSince + 1;
      const needed = m.remediatedAt ? 2 : 3;
      if (correctSince >= needed) {
        const r: Misconception = { ...m, correctSince, status: 'resolved', resolvedAt: a.timestamp };
        upserts.push(r);
        if (m.count >= RECURRING[m.kind]) resolved.push(r);
      } else upserts.push({ ...m, correctSince });
    }
  }
  return { upserts, becameRecurring, resolved };
}

/** Words that set two concepts apart, for contrast explanations. */
export function distinguishing(a: Concept, b: Concept, n = 4): { onlyA: string[]; onlyB: string[] } {
  const wa = contentWords(a.explanation).map(singular);
  const wb = contentWords(b.explanation).map(singular);
  const sa = new Set(wa);
  const sb = new Set(wb);
  const own = new Set([...contentWords(a.title), ...contentWords(b.title)].map(singular));
  const pick = (ws: string[], other: Set<string>) => [...new Set(ws.filter((w) => !other.has(w) && !own.has(w) && w.length > 3))].slice(0, n);
  return { onlyA: pick(wa, sb), onlyB: pick(wb, sa) };
}

export interface FixItCard {
  heading: string;
  body: string;
}

/** Deterministic corrective lesson content for a misconception. */
export function fixItLesson(m: Misconception, concept: Concept, other?: Concept): FixItCard[] {
  if (m.kind === 'confusion' && other) {
    const { onlyA, onlyB } = distinguishing(concept, other);
    return [
      {
        heading: 'What keeps going wrong',
        body: `You have mixed up ${concept.title} and ${other.title} ${m.count} times. They are related, but they are not the same thing.`,
      },
      { heading: concept.title, body: concept.explanation },
      { heading: other.title, body: other.explanation },
      {
        heading: 'How to tell them apart',
        body:
          onlyA.length || onlyB.length
            ? `${concept.title} is about ${onlyA.join(', ') || 'its own idea'}. ${other.title} is about ${onlyB.join(', ') || 'something else'}. Ask yourself which of these the question is describing.`
            : `Compare the two descriptions above word by word: look for what each one does or produces.`,
      },
      ...(concept.examples[0] ? [{ heading: `Example of ${concept.title}`, body: truncate(concept.examples[0], 300) }] : []),
    ];
  }
  if (m.kind === 'sequence' && concept.steps) {
    return [
      { heading: 'What keeps going wrong', body: `The order of the steps in ${concept.title} has slipped ${m.count} times.` },
      { heading: 'The correct order', body: concept.steps.map((s, i) => `${i + 1}. ${s}`).join('\n') },
      {
        heading: 'Why this order',
        body: `Each step needs the result of the step before it. Say the steps out loud and, for each one, name what it needs from the previous step: “${concept.steps[0]}” comes first because nothing has been prepared yet.`,
      },
    ];
  }
  return [
    { heading: 'What keeps going wrong', body: `${concept.title} has been missed ${m.count} times. Let's rebuild it from the source.` },
    { heading: concept.title, body: concept.explanation },
    ...concept.examples.slice(0, 2).map((e, i) => ({ heading: i ? 'In context' : 'Example', body: truncate(e, 300) })),
    { heading: 'Key ideas to remember', body: contentWords(concept.explanation).filter((w) => w.length > 4).slice(0, 6).join(' · ') },
  ];
}
