import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, BookMarked, Check, Lightbulb, MessageCircleQuestion, Sparkles, X } from 'lucide-react';
import { Link } from 'react-router';
import type { Concept, GradedBy, Question, SourceRef } from '../db/types';
import { fromSelfRating, grade, type GradeResult, type SelfRating } from '../engine/grading';
import type { AnswerOutcome } from '../engine/progress';
import { hashString, rng, shuffle } from '../lib/util';
import { callTool, groundingFor, AiError } from '../ai/client';
import { Badge, Button } from './ui';

export interface Answered {
  response: string;
  correctness: number;
  confidence: 1 | 2 | 3;
  hintsUsed: number;
  responseTime: number;
  gradedBy: GradedBy;
  confusedWithConceptId?: string;
}

const TYPE_LABEL: Record<Question['type'], string> = {
  mcq: 'Multiple choice',
  truefalse: 'True or false',
  fill: 'Fill in the blank',
  matching: 'Matching',
  flashcard: 'Flashcard',
  short: 'Short answer',
  explain: 'Explain it',
  mistake: 'Find the mistake',
  order: 'Put in order',
  recall: 'Recall',
  scenario: 'Scenario',
  problem: 'Problem',
};

export function SourceCite({ refs, className = '' }: { refs: SourceRef[]; className?: string }) {
  if (!refs.length) return null;
  const shown = refs.slice(0, 3);
  return (
    <p className={`flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400 ${className}`}>
      <BookMarked className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>
        Source: {shown.map((r) => `${r.docName}, ${r.location}`).join(' · ')}
        {refs.length > 3 ? ` (+${refs.length - 3} more)` : ''}
      </span>
    </p>
  );
}

function OrderInput({ q, value, onChange, disabled }: { q: Question; value: string[]; onChange: (v: string[]) => void; disabled: boolean }) {
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = value.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  void q;
  return (
    <ol className="grid gap-2" aria-label="Steps, in your chosen order">
      {value.map((s, i) => (
        <li key={s} className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white p-2 dark:border-navy-700 dark:bg-navy-800">
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-sm font-black text-brand-700 dark:bg-navy-700 dark:text-brand-300">{i + 1}</span>
          <span className="flex-1">{s}</span>
          <button type="button" className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-navy-700" onClick={() => move(i, -1)} disabled={disabled || i === 0} aria-label={`Move “${s}” up`}>
            <ArrowUp className="size-4" />
          </button>
          <button type="button" className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-navy-700" onClick={() => move(i, 1)} disabled={disabled || i === value.length - 1} aria-label={`Move “${s}” down`}>
            <ArrowDown className="size-4" />
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * Matching: the descriptions are listed once, in full, under letters; each term
 * picks a letter. (Native selects truncated long descriptions.) Once checked,
 * each row shows whether it was right and which letter was correct.
 */
function MatchingInput({ q, value, onChange, disabled, reveal }: { q: Question; value: Record<string, string>; onChange: (v: Record<string, string>) => void; disabled: boolean; reveal: boolean }) {
  const rights = useMemo(() => shuffle((q.pairs ?? []).map((p) => p.right), rng(hashString(q.id + 'r'))), [q]);
  const letter = (r: string) => String.fromCharCode(65 + rights.indexOf(r));
  const used = new Set(Object.values(value));
  return (
    <div className="grid gap-4">
      <ol className="grid gap-2 rounded-2xl border border-slate-200 bg-white p-3 dark:border-navy-700 dark:bg-navy-900" aria-label="Descriptions">
        {rights.map((r) => (
          <li key={r} className={`flex items-start gap-3 rounded-xl px-2 py-1.5 transition ${used.has(r) && !reveal ? 'opacity-60' : ''}`}>
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-sm font-black text-brand-700 dark:bg-navy-800 dark:text-brand-300">{letter(r)}</span>
            <span className="leading-snug">{r}</span>
          </li>
        ))}
      </ol>
      <div className="grid gap-2">
        {(q.pairs ?? []).map((p) => {
          const picked = value[p.left];
          const ok = reveal && picked === p.right;
          return (
            <div
              key={p.left}
              className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border-2 px-4 py-2.5 ${
                reveal ? (ok ? 'border-mastery bg-emerald-50 dark:bg-emerald-950/40' : 'border-danger bg-red-50 dark:bg-red-950/40') : 'border-slate-200 bg-white dark:border-navy-700 dark:bg-navy-900'
              }`}
            >
              <span className="min-w-32 flex-1 font-bold">{p.left}</span>
              <div className="flex items-center gap-1.5">
                <div className="flex gap-1.5" role="radiogroup" aria-label={`Match for ${p.left}`}>
                  {rights.map((r) => {
                    const on = picked === r;
                    const isAnswer = reveal && r === p.right;
                    return (
                      <button
                        key={r}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={`${letter(r)}: ${r}`}
                        title={r}
                        disabled={disabled}
                        onClick={() => onChange({ ...value, [p.left]: r })}
                        className={`grid size-9 place-items-center rounded-xl border-2 text-sm font-black transition ${
                          isAnswer
                            ? 'border-mastery bg-mastery text-white'
                            : on
                              ? reveal
                                ? 'border-danger bg-danger text-white'
                                : 'border-brand-700 bg-brand-700 text-white'
                              : 'border-slate-200 text-slate-600 hover:border-brand-300 disabled:hover:border-slate-200 dark:border-navy-700 dark:text-slate-300'
                        }`}
                      >
                        {letter(r)}
                      </button>
                    );
                  })}
                </div>
                {reveal && (ok ? <Check className="size-5 shrink-0 text-mastery" aria-label="correct" /> : <X className="size-5 shrink-0 text-danger" aria-label={`wrong; the answer is ${letter(p.right)}`} />)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface QuestionCardProps {
  question: Question;
  concepts: Concept[];
  allowHints?: boolean;
  aiAllowed?: boolean;
  courseId: string;
  /** Records the answer; returns the outcome to show (XP, misconception). */
  onAnswered: (a: Answered) => Promise<AnswerOutcome | void>;
  onNext: () => void;
  nextLabel?: string;
  /** Boss battles: no immediate model answer for free text. */
  strict?: boolean;
}

export function QuestionCard({ question: q, concepts, allowHints = true, aiAllowed = false, courseId, onAnswered, onNext, nextLabel = 'Continue', strict = false }: QuestionCardProps) {
  const started = useRef(Date.now());
  const [text, setText] = useState('');
  const [choice, setChoice] = useState('');
  const [order, setOrder] = useState<string[]>([]);
  const [matching, setMatching] = useState<Record<string, string>>({});
  const [confidence, setConfidence] = useState<1 | 2 | 3>(2);
  const [hints, setHints] = useState(0);
  const [eliminated, setEliminated] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false); // flashcards
  const [graded, setGraded] = useState<GradeResult>();
  const [final, setFinal] = useState<{ correctness: number; by: GradedBy; feedback?: string; missing?: string[] }>();
  const [outcome, setOutcome] = useState<AnswerOutcome | undefined>();
  const [busy, setBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string>();
  const [aiErr, setAiErr] = useState<string>();
  const nextRef = useRef<HTMLButtonElement>(null);
  const concept = concepts.find((c) => c.id === q.conceptId);

  useEffect(() => {
    started.current = Date.now();
    setText('');
    setChoice('');
    setMatching({});
    setConfidence(2);
    setHints(0);
    setEliminated([]);
    setRevealed(false);
    setGraded(undefined);
    setFinal(undefined);
    setOutcome(undefined);
    setAiNote(undefined);
    setAiErr(undefined);
    if (q.type === 'order') {
      const steps = q.expectedAnswer as string[];
      let s = shuffle(steps, rng(hashString(q.id)));
      if (s.every((x, i) => x === steps[i])) s = [...steps].reverse();
      setOrder(s);
    }
  }, [q]);

  useEffect(() => {
    if (final) nextRef.current?.focus();
  }, [final]);

  const isChoice = q.type === 'mcq' || q.type === 'truefalse' || q.type === 'mistake';
  const isFree = q.type === 'recall' || q.type === 'explain' || q.type === 'problem' || q.type === 'scenario';
  const showConfidence = isChoice || q.type === 'fill' || q.type === 'short' || q.type === 'order' || q.type === 'matching';

  const response = (): string => {
    if (isChoice) return choice;
    if (q.type === 'order') return JSON.stringify(order);
    if (q.type === 'matching') return JSON.stringify(matching);
    return text;
  };
  const canSubmit = isChoice ? !!choice : q.type === 'matching' ? Object.keys(matching).length === (q.pairs?.length ?? 0) : q.type === 'order' ? true : q.type === 'flashcard' ? true : text.trim().length > 0;

  async function finish(correctness: number, by: GradedBy, conf: 1 | 2 | 3, g?: GradeResult, extra?: { feedback?: string; missing?: string[] }) {
    setBusy(true);
    setFinal({ correctness, by, ...extra });
    try {
      const out = await onAnswered({
        response: q.type === 'flashcard' ? '(flashcard)' : response(),
        correctness,
        confidence: conf,
        hintsUsed: hints,
        responseTime: Date.now() - started.current,
        gradedBy: by,
        ...(g?.confusedWithConceptId ? { confusedWithConceptId: g.confusedWithConceptId } : {}),
      });
      setOutcome(out || undefined);
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    if (!canSubmit || graded) return;
    const g = grade(q, response(), concepts);
    setGraded(g);
    if (!g.needsJudgement) void finish(g.correctness, 'auto', confidence, g);
  }

  function selfRate(r: SelfRating) {
    const { correctness, confidence: c } = fromSelfRating(r);
    void finish(correctness, 'self', c, graded);
  }

  async function aiEvaluate() {
    setBusy(true);
    setAiErr(undefined);
    try {
      const { excerpts } = await groundingFor(courseId, `${concept?.title ?? ''} ${q.prompt}`, 4);
      const { output } = await callTool('evaluateAnswer', {
        question: q.prompt.slice(0, 2000),
        modelAnswer: String(q.expectedAnswer).slice(0, 3000),
        keyPoints: (q.keywords ?? []).slice(0, 10),
        answer: text.slice(0, 4000),
        excerpts,
      });
      setBusy(false);
      await finish(output.score >= 0.85 ? 1 : output.score >= 0.4 ? 0.5 : 0, 'ai', 2, graded, {
        feedback: output.feedback + (output.misconception ? ` Misunderstanding: ${output.misconception}` : ''),
        missing: output.missing,
      });
    } catch (e) {
      setBusy(false);
      setAiErr(e instanceof AiError ? e.message : 'AI evaluation failed. Rate yourself instead.');
    }
  }

  async function aiWhy() {
    if (!concept) return;
    setBusy(true);
    setAiErr(undefined);
    try {
      const other = graded?.confusedWithConceptId ? concepts.find((c) => c.id === graded.confusedWithConceptId) : undefined;
      const { excerpts } = await groundingFor(courseId, `${concept.title} ${other?.title ?? ''}`, 4);
      const correct = isChoice ? (q.choices?.find((c) => c.id === q.expectedAnswer)?.text ?? '') : Array.isArray(q.expectedAnswer) ? q.expectedAnswer.join(' → ') : q.expectedAnswer;
      const given = isChoice ? (q.choices?.find((c) => c.id === choice)?.text ?? '') : response();
      const { output } = await callTool('explainMistake', {
        question: q.prompt.slice(0, 2000),
        correctAnswer: correct.slice(0, 2000),
        learnerAnswer: given.slice(0, 2000),
        concept: { id: concept.id, title: concept.title, explanation: concept.explanation.slice(0, 2000) },
        ...(other ? { confusedWith: { id: other.id, title: other.title, explanation: other.explanation.slice(0, 2000) } } : {}),
        excerpts,
      });
      setAiNote(`${output.explanation}\n\nTip: ${output.tip}`);
    } catch (e) {
      setAiErr(e instanceof AiError ? e.message : 'Could not get an AI explanation.');
    } finally {
      setBusy(false);
    }
  }

  function takeHint() {
    setHints((h) => h + 1);
    if (isChoice && q.choices) {
      const wrong = q.choices.filter((c) => c.id !== q.expectedAnswer && !eliminated.includes(c.id));
      if (wrong.length > 1) setEliminated((e) => [...e, wrong[0].id]);
    }
  }

  // Keyboard: 1-6 pick a choice, Enter submits / continues.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (final && !busy && e.key === 'Enter' && tag !== 'BUTTON') {
        e.preventDefault();
        onNext();
        return;
      }
      if (!graded && isChoice && /^[1-6]$/.test(e.key) && tag !== 'INPUT') {
        const c = q.choices?.[Number(e.key) - 1];
        if (c && !eliminated.includes(c.id)) setChoice(c.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const correct = final ? final.correctness >= 0.99 : undefined;
  const confusedTitle = graded?.confusedWithConceptId ? concepts.find((c) => c.id === graded.confusedWithConceptId)?.title : undefined;
  const locked = !!graded;

  let input: ReactNode = null;
  if (isChoice) {
    input = (
      <div className="grid gap-2" role="radiogroup" aria-label="Answer choices">
        {q.choices!.map((c, i) => {
          const picked = choice === c.id;
          const isRight = locked && c.id === q.expectedAnswer;
          const isWrongPick = locked && picked && c.id !== q.expectedAnswer;
          const gone = eliminated.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={picked}
              disabled={locked || gone}
              onClick={() => setChoice(c.id)}
              className={`flex items-start gap-3 rounded-2xl border-2 px-4 py-3 text-left font-semibold transition ${
                isRight
                  ? 'border-mastery bg-emerald-50 dark:bg-emerald-950/40'
                  : isWrongPick
                    ? 'animate-shake border-danger bg-red-50 dark:bg-red-950/40'
                    : picked
                      ? 'border-brand bg-brand-50 dark:bg-navy-800'
                      : 'border-slate-200 bg-white hover:border-brand-300 dark:border-navy-700 dark:bg-navy-900'
              } ${gone ? 'opacity-30 line-through' : ''}`}
            >
              <kbd className="grid size-6 shrink-0 place-items-center rounded-md border border-slate-300 text-xs text-slate-500 dark:border-navy-700">{i + 1}</kbd>
              <span className="flex-1">{c.text}</span>
              {isRight && <Check className="size-5 text-mastery" aria-label="correct answer" />}
              {isWrongPick && <X className="size-5 text-danger" aria-label="your answer" />}
            </button>
          );
        })}
      </div>
    );
  } else if (q.type === 'order') {
    input = <OrderInput q={q} value={order} onChange={setOrder} disabled={locked} />;
  } else if (q.type === 'matching') {
    input = <MatchingInput q={q} value={matching} onChange={setMatching} disabled={locked} reveal={locked} />;
  } else if (q.type === 'flashcard') {
    input = revealed ? (
      <div className="animate-slide rounded-2xl border-2 border-brand-300 bg-brand-50 p-4 dark:border-brand-800 dark:bg-navy-800">
        <p className="prose-q">{String(q.expectedAnswer)}</p>
      </div>
    ) : (
      <p className="text-slate-500 dark:text-slate-400">Say the answer to yourself first, then flip the card.</p>
    );
  } else if (isFree) {
    input = (
      <textarea
        className="input min-h-36"
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={locked}
        placeholder="Write your answer from memory…"
        aria-label="Your answer"
      />
    );
  } else {
    input = (
      <input
        className="input text-lg"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        }}
        disabled={locked}
        placeholder="Type your answer"
        aria-label="Your answer"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
    );
  }

  return (
    <div className="grid gap-5">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Badge className="bg-brand-50 text-brand-700 dark:bg-navy-800 dark:text-brand-300">{TYPE_LABEL[q.type]}</Badge>
          {q.origin === 'ai' && <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200">AI-generated</Badge>}
          {q.origin === 'source' && <Badge className="bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200">From your material</Badge>}
          {/* The concept's title is deliberately not shown here: for "which term…" questions it is the answer. */}
        </div>
        <h2 className="prose-q text-xl font-bold leading-snug sm:text-2xl">{q.prompt}</h2>
      </div>

      {input}

      {!graded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {showConfidence && (
              <div className="flex rounded-xl border border-slate-300 p-0.5 text-sm dark:border-navy-700" role="radiogroup" aria-label="How sure are you?">
                {(['Guessing', 'Think so', 'Sure'] as const).map((l, i) => (
                  <button
                    key={l}
                    type="button"
                    role="radio"
                    aria-checked={confidence === i + 1}
                    onClick={() => setConfidence((i + 1) as 1 | 2 | 3)}
                    className={`rounded-lg px-2.5 py-1 font-semibold ${confidence === i + 1 ? 'bg-brand-700 text-white' : 'text-slate-600 dark:text-slate-300'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
            {allowHints && (q.hint || isChoice) && q.type !== 'flashcard' && (
              <Button variant="ghost" size="sm" onClick={takeHint} icon={<Lightbulb className="size-4" />} disabled={isChoice ? eliminated.length >= (q.choices?.length ?? 0) - 2 && hints > 0 : hints > 0}>
                Hint{hints ? ` (${hints})` : ''}
              </Button>
            )}
          </div>
          {q.type === 'flashcard' ? (
            !revealed ? (
              <Button onClick={() => setRevealed(true)} className="ml-auto">Flip card</Button>
            ) : null
          ) : (
            <Button onClick={submit} disabled={!canSubmit} size="lg" className="ml-auto">
              Check
            </Button>
          )}
        </div>
      )}
      {hints > 0 && q.hint && !graded && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">💡 {q.hint}</p>}

      {q.type === 'flashcard' && revealed && !final && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="How well did you know it?">
          <Button variant="danger" onClick={() => selfRate('missed')} disabled={busy}>Again</Button>
          <Button variant="secondary" onClick={() => selfRate('partly')} disabled={busy}>Hard</Button>
          <Button variant="success" onClick={() => selfRate('got-it')} disabled={busy}>Good</Button>
          <Button variant="primary" onClick={() => selfRate('easy')} disabled={busy}>Easy</Button>
        </div>
      )}

      {graded?.needsJudgement && !final && (
        <div className="grid animate-slide gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-navy-700 dark:bg-navy-900">
          {!strict && (
            <>
              <p className="text-sm font-bold uppercase tracking-wide text-slate-500">Model answer</p>
              <p className="prose-q">{String(q.expectedAnswer)}</p>
            </>
          )}
          {!!q.keywords?.length && (
            <p className="text-sm">
              {graded.feedback}{' '}
              {!!graded.keywordHits?.length && <span className="text-emerald-700 dark:text-emerald-300">Mentioned: {graded.keywordHits.join(', ')}. </span>}
              {!strict && !!graded.keywordMisses?.length && <span className="text-slate-500">Not mentioned: {graded.keywordMisses.join(', ')}.</span>}
            </p>
          )}
          {aiErr && <p className="text-sm text-danger">{aiErr}</p>}
          <div className="flex flex-wrap gap-2">
            {aiAllowed && (
              <Button variant="secondary" onClick={aiEvaluate} busy={busy} icon={<Sparkles className="size-4" />}>
                Grade with AI
              </Button>
            )}
            {strict && !aiAllowed && <p className="text-sm text-slate-500">Rate your answer honestly; boss battles do not show the model answer until the end.</p>}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Rate your answer">
            <Button variant="danger" onClick={() => selfRate('missed')} disabled={busy}>I missed it</Button>
            <Button variant="secondary" onClick={() => selfRate('partly')} disabled={busy}>Partly</Button>
            <Button variant="success" onClick={() => selfRate('got-it')} disabled={busy}>Got it</Button>
            <Button variant="primary" onClick={() => selfRate('easy')} disabled={busy}>Easy</Button>
          </div>
        </div>
      )}

      {final && (
        <div
          className={`grid animate-slide gap-3 rounded-2xl border-2 p-4 ${correct ? 'border-mastery bg-emerald-50 dark:bg-emerald-950/30' : final.correctness >= 0.5 ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/30' : 'border-danger bg-red-50 dark:bg-red-950/30'}`}
          role="status"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-lg font-black">
              {correct ? (graded?.typo ? 'Accepted (check spelling)' : 'Correct!') : final.correctness >= 0.5 ? 'Partly right' : 'Not quite'}
            </p>
            {final.by === 'self' && <Badge className="bg-slate-200 text-slate-700 dark:bg-navy-700 dark:text-slate-200">Self-checked</Badge>}
            {final.by === 'ai' && <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200">Graded by AI</Badge>}
            {outcome && outcome.reward.xp > 0 && <Badge className="bg-xp text-navy-950">+{outcome.reward.xp} XP</Badge>}
            {outcome?.comeback && <Badge className="bg-milestone text-white">Comeback!</Badge>}
          </div>
          {final.feedback && <p>{final.feedback}</p>}
          {!!final.missing?.length && <p className="text-sm">Missing: {final.missing.join('; ')}</p>}
          {!correct && graded && !graded.needsJudgement && q.type !== 'matching' && <p className="prose-q">{graded.feedback.replace(/^Not quite\. /, '')}</p>}
          {!correct && graded && q.type === 'matching' && <p>{graded.feedback.split('\n')[0]} The correct letters are marked in green above.</p>}
          {!correct && graded?.needsJudgement && strict && <p className="prose-q text-sm">Model answer: {String(q.expectedAnswer)}</p>}
          {correct && !graded?.needsJudgement && q.type !== 'flashcard' && <p className="prose-q text-sm text-slate-700 dark:text-slate-300">{q.explanation}</p>}
          {confusedTitle && !correct && (
            <p className="text-sm font-semibold">
              You mixed this up with <em>{confusedTitle}</em>. Jogger will contrast the two for you.
            </p>
          )}
          {outcome?.newMisconception && (
            <p className="rounded-xl bg-white/70 px-3 py-2 text-sm font-semibold dark:bg-navy-900/70">
              Recurring mistake spotted: {outcome.newMisconception.description}. A Fix-it lesson is ready on the course map, and this concept will come back sooner.
            </p>
          )}
          {!!outcome?.resolvedMisconceptions.length && <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200">Misconception fixed: {outcome.resolvedMisconceptions[0].description}. Personal Best!</p>}
          {aiNote && <p className="prose-q rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-navy-900/70">{aiNote}</p>}
          {aiErr && <p className="text-sm text-danger">{aiErr}</p>}
          <SourceCite refs={q.sourceReferences} />
          <div className="flex flex-wrap justify-end gap-2">
            {!correct && aiAllowed && !aiNote && (
              <Button variant="secondary" onClick={aiWhy} busy={busy} icon={<Sparkles className="size-4" />}>
                Why was I wrong?
              </Button>
            )}
            {!correct && !aiAllowed && concept && (
              <Link to={`/tutor/${courseId}?q=${encodeURIComponent(`Explain ${concept.title}`)}`} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-bold text-brand-700 hover:underline dark:text-brand-300">
                <MessageCircleQuestion className="size-4" /> Look it up
              </Link>
            )}
            <Button ref={nextRef} onClick={onNext} disabled={busy} size="lg">
              {nextLabel}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
