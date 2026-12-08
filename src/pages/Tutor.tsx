import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { MessageCircleQuestion, Search, Send, Sparkles, Trash2 } from 'lucide-react';
import { db, saveSettings } from '../db/db';
import type { TutorMessage, TutorStyle } from '../db/types';
import { aiReady, callTool, citeIds, courseChunks, groundingFor } from '../ai/client';
import { search } from '../ai/retrieval';
import { TUTOR_STYLES } from '../ai/schemas';
import { STATE_LABEL } from '../engine/mastery';
import { isRecurring } from '../engine/misconceptions';
import { truncate } from '../lib/text';
import { uid } from '../lib/util';
import { toastError, useSettings } from '../store/store';
import { SourceCite } from '../components/QuestionCard';
import { Button, Card, Empty, LinkButton, Notice, PageHeader, Spinner } from '../components/ui';

const STYLE_LABEL: Record<TutorStyle, { name: string; blurb: string }> = {
  patient: { name: 'Patient teacher', blurb: 'Step by step, no rush.' },
  socratic: { name: 'Socratic', blurb: 'Answers with guiding questions.' },
  examiner: { name: 'Strict examiner', blurb: 'Precise, tests you back.' },
  simplifier: { name: 'Simplifier', blurb: 'Plain words and analogies.' },
  coach: { name: 'Exam coach', blurb: 'What to know for the test.' },
};

export default function Tutor() {
  const { courseId } = useParams();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const settings = useSettings();
  const courses = useLiveQuery(async () => (await db.courses.toArray()).filter((c) => c.status === 'active'), [], null);
  const course = courses?.find((c) => c.id === courseId);
  const messages = useLiveQuery(async () => (courseId ? (await db.tutor.where('courseId').equals(courseId).sortBy('timestamp')) : []), [courseId], []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const aiOk = aiReady(settings) && !!course?.aiConsent;
  const asked = useRef(false);

  useEffect(() => end.current?.scrollIntoView({ block: 'end', behavior: settings.reducedMotion ? 'auto' : 'smooth' }), [messages.length, busy, settings.reducedMotion]);

  // ?q= prefills a question (e.g. "Ask the tutor about this concept").
  useEffect(() => {
    const q = params.get('q');
    if (q && !asked.current) {
      asked.current = true;
      setText(q);
      params.delete('q');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  if (courses === null) return <Spinner />;
  if (!courseId || !course) {
    return (
      <div className="grid gap-6">
        <PageHeader title="Tutor" subtitle="Ask questions about your course material. Answers cite where they come from." />
        {courses.length === 0 ? (
          <Empty icon={<MessageCircleQuestion className="size-10" />} title="No courses yet" action={<LinkButton to="/import">Import material</LinkButton>} />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {courses.map((c) => (
              <button key={c.id} onClick={() => nav(`/tutor/${c.id}`)} className="card flex items-center gap-3 p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="size-3 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
                <span className="font-bold">{c.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setText('');
    setBusy(true);
    const cid = course!.id;
    const user: TutorMessage = { id: uid('tm'), courseId: cid, role: 'user', text: message, timestamp: Date.now(), kind: aiOk ? 'ai' : 'search' };
    await db.tutor.add(user);
    try {
      if (aiOk) {
        const { excerpts, refs } = await groundingFor(cid, message, 5);
        const concepts = await db.concepts.where('courseId').equals(cid).toArray();
        const miscs = (await db.misconceptions.where('courseId').equals(cid).toArray()).filter((m) => m.status === 'active' && isRecurring(m));
        const weak = concepts.filter((c) => c.masteryState === 'needs-review' || c.masteryState === 'learning').slice(0, 10);
        const learnerSummary = truncate(
          [weak.length ? `Weak: ${weak.map((c) => `${c.title} (${STATE_LABEL[c.masteryState]})`).join(', ')}.` : 'No weak concepts recorded.', miscs.length ? `Recurring misconceptions: ${miscs.map((m) => m.description).join('; ')}` : ''].join(' '),
          1500,
        );
        const history = messages.slice(-10).map((m) => ({ role: m.role, text: truncate(m.text, 4000) }));
        const { output } = await callTool('tutorConversation', { courseTitle: course!.title, style: settings.tutorStyle, learnerSummary, history, message, excerpts });
        const cited = output.sourcedPoints.flatMap((p) => p.sourceIds);
        await db.tutor.add({
          id: uid('tm'),
          courseId: cid,
          role: 'tutor',
          text: output.reply + (output.followUp ? `\n\n${output.followUp}` : ''),
          timestamp: Date.now(),
          citations: citeIds(cited, refs),
          sourced: output.sourcedPoints.map((p) => p.point),
          ...(output.beyondSource ? { extra: output.beyondSource } : {}),
          notInMaterial: output.notInMaterial,
          kind: 'ai',
        });
      } else {
        const hits = search(await courseChunks(cid), message, 3);
        await db.tutor.add({
          id: uid('tm'),
          courseId: cid,
          role: 'tutor',
          text: hits.length ? 'Here is what your material says:' : 'I could not find anything about that in your material. Try other words, or a concept name from the course map.',
          timestamp: Date.now(),
          sourced: hits.map((h) => truncate(h.chunk.text, 600)),
          citations: hits.map((h) => h.chunk.ref),
          notInMaterial: !hits.length,
          kind: 'search',
        });
      }
    } catch (err) {
      toastError(err);
      setText(message);
      await db.tutor.delete(user.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <PageHeader
        title={`Tutor · ${course.title}`}
        subtitle={aiOk ? 'Answers are grounded in your material, with sources. Anything beyond it is labelled.' : 'AI is off, so the tutor searches your own material and shows the matching passages.'}
        actions={
          messages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              icon={<Trash2 className="size-4" />}
              onClick={async () => {
                if (window.confirm('Clear this conversation?')) await db.tutor.where('courseId').equals(course.id).delete();
              }}
            >
              Clear
            </Button>
          )
        }
      />

      {aiOk ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tutor style">
          {TUTOR_STYLES.map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={settings.tutorStyle === s}
              onClick={() => void saveSettings({ tutorStyle: s })}
              title={STYLE_LABEL[s].blurb}
              className={`rounded-full border-2 px-3 py-1 text-sm font-bold transition ${settings.tutorStyle === s ? 'border-brand bg-brand-50 text-brand-800 dark:bg-navy-800 dark:text-brand-200' : 'border-slate-200 text-slate-600 dark:border-navy-700 dark:text-slate-300'}`}
            >
              {STYLE_LABEL[s].name}
            </button>
          ))}
        </div>
      ) : (
        <Notice tone="info">
          <span className="flex items-start gap-2">
            <Search className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              For explanations in your own words, set up AI in <Link to="/settings" className="font-bold underline">Settings</Link> and allow it for this course.
            </span>
          </span>
        </Notice>
      )}

      <Card className="grid min-h-[50vh] content-start gap-4 p-4 sm:p-6" aria-live="polite">
        {messages.length === 0 && (
          <p className="py-10 text-center text-slate-500">
            Ask anything about {course.title}. For example: “What is the difference between {'…'}?” or “Explain this like I am new to it.”
          </p>
        )}
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="max-w-[85%] justify-self-end rounded-2xl rounded-br-sm bg-[#0070B8] px-4 py-2 text-white">
              {m.text}
            </div>
          ) : (
            <div key={m.id} className="grid max-w-[92%] gap-2 justify-self-start rounded-2xl rounded-bl-sm bg-slate-100 px-4 py-3 dark:bg-navy-800">
              {m.kind === 'ai' && (
                <p className="flex items-center gap-1 text-xs font-bold text-violet-700 dark:text-violet-300">
                  <Sparkles className="size-3.5" aria-hidden /> AI tutor
                </p>
              )}
              <p className="whitespace-pre-line">{m.text}</p>
              {m.notInMaterial && m.kind === 'ai' && <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">This is not covered in your material.</p>}
              {m.sourced && m.sourced.length > 0 && (
                <div className="grid gap-1.5">
                  {m.kind === 'ai' && <p className="text-xs font-bold uppercase text-slate-500">From your material</p>}
                  {m.sourced.map((s, i) => (
                    <p key={i} className={m.kind === 'search' ? 'rounded-lg border-l-4 border-brand bg-white p-2 text-sm dark:bg-navy-900' : 'text-sm'}>
                      {m.kind === 'ai' ? `• ${s}` : s}
                    </p>
                  ))}
                </div>
              )}
              {m.extra && (
                <div className="rounded-lg border border-dashed border-violet-300 p-2 text-sm dark:border-violet-800">
                  <p className="text-xs font-bold uppercase text-violet-700 dark:text-violet-300">Beyond your material</p>
                  {m.extra}
                </div>
              )}
              <SourceCite refs={m.citations ?? []} />
            </div>
          ),
        )}
        {busy && <Spinner label={aiOk ? 'Thinking' : 'Searching'} />}
        <div ref={end} />
      </Card>

      <form onSubmit={send} className="sticky bottom-20 flex gap-2 md:bottom-4">
        <label htmlFor="tutor-input" className="sr-only">
          Your question
        </label>
        <input id="tutor-input" className="input flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder={aiOk ? 'Ask your tutor…' : 'Search your material…'} maxLength={2000} autoComplete="off" />
        <Button type="submit" busy={busy} disabled={!text.trim()} icon={<Send className="size-4" />}>
          {aiOk ? 'Ask' : 'Search'}
        </Button>
      </form>
    </div>
  );
}
