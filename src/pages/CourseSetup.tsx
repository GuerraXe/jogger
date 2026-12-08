import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowUp, CircleAlert, Download, EyeOff, Info, Pencil, Plus, RefreshCw, Sparkles, Star, Trash2, TriangleAlert } from 'lucide-react';
import { db } from '../db/db';
import {
  addConcept,
  addLesson,
  addUnit,
  applyCurriculum,
  deleteConcept,
  deleteCourse,
  deleteLesson,
  deleteUnit,
  moveConcept,
  moveUnit,
  reanalyzeCourse,
  setDocImportance,
  updateConcept,
  updateCourse,
  updateLesson,
  updateUnit,
} from '../db/repo';
import { downloadJson, exportCourse } from '../db/backup';
import type { Concept, ConceptFlag, DocImportance } from '../db/types';
import { suggestedPace } from '../engine/courseState';
import { aiReady, callTool, citeIds, courseChunks } from '../ai/client';
import { toExcerpts } from '../ai/retrieval';
import { dayKey } from '../lib/util';
import { toastError, useSettings, useUi } from '../store/store';
import { Badge, Button, Card, Modal, Notice, PageHeader, ProgressBar, SectionTitle, Spinner, Toggle } from '../components/ui';
import { useCourse } from './data';
import type { ToolOutput } from '../ai/schemas';

const FLAG_LABEL: Record<ConceptFlag, string> = {
  objective: 'Objective',
  repeated: 'Repeated',
  emphasized: 'Emphasised',
  practice: 'In practice',
  bridge: 'Links units',
  foundation: 'Foundation',
};

function InlineEdit({ value, onSave, className = '', label }: { value: string; onSave: (v: string) => void; className?: string; label: string }) {
  const [v, setV] = useState(value);
  return (
    <input
      className={`w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 hover:border-slate-300 focus:border-brand focus:bg-white focus:outline-none dark:hover:border-navy-700 dark:focus:bg-navy-800 ${className}`}
      value={v}
      aria-label={label}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v.trim() && v !== value && onSave(v.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

interface ConceptForm {
  id?: string;
  lessonId: string;
  title: string;
  explanation: string;
  steps: string;
  formula: string;
}

export default function CourseSetup() {
  const { id } = useParams();
  const data = useCourse(id);
  const settings = useSettings();
  const nav = useNavigate();
  const push = useUi((s) => s.push);
  const docs = useLiveQuery(() => (id ? db.docs.where('courseId').equals(id).toArray() : []), [id]);
  const [form, setForm] = useState<ConceptForm>();
  const [busy, setBusy] = useState('');
  const [missed, setMissed] = useState<(ToolOutput<'analyzeCourse'>['concepts'][number] & { refs: Concept['sourceReferences'] })[]>();
  const [plan, setPlan] = useState<ToolOutput<'generateCurriculum'>>();

  if (data === null) return <Spinner />;
  if (!data) return <Notice tone="error">Course not found.</Notice>;
  const { course, units, lessons, concepts, stats } = data;
  const draft = course.status === 'draft';
  const ai = aiReady(settings);
  const problems = course.analysis.problems;
  const lessonsLeft = stats.lessonsTotal - stats.lessonsDone;
  const pace = suggestedPace(lessonsLeft, dayKey(), course.examDate);
  const conceptsOf = (lessonId: string) => {
    const l = lessons.find((x) => x.id === lessonId);
    return (l?.conceptsCovered ?? []).map((cid) => concepts.find((c) => c.id === cid)).filter((c): c is Concept => !!c);
  };

  const run = async (label: string, f: () => Promise<void>) => {
    setBusy(label);
    try {
      await f();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy('');
    }
  };

  async function saveForm() {
    if (!form) return;
    const steps = form.steps
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (form.id) {
      const c = concepts.find((x) => x.id === form.id)!;
      await updateConcept(form.id, {
        title: form.title.trim(),
        explanation: form.explanation.trim(),
        ...(c.kind === 'procedure' || steps.length ? { steps } : {}),
        ...(form.formula.trim() ? { formula: form.formula.trim() } : {}),
      });
      if (c.lessonId !== form.lessonId) await moveConcept(form.id, form.lessonId);
    } else {
      await addConcept(form.lessonId, { title: form.title, explanation: form.explanation, ...(steps.length >= 3 ? { steps } : {}), ...(form.formula.trim() ? { formula: form.formula.trim() } : {}) });
    }
    setForm(undefined);
  }

  async function findMissed() {
    const chunks = await courseChunks(course.id);
    if (!chunks.length) throw new Error('This course has no source documents to analyse.');
    // Spread excerpts across the material rather than only the first pages.
    const step = Math.max(1, Math.floor(chunks.length / 24));
    const picked = chunks.filter((_, i) => i % step === 0).slice(0, 24);
    const { excerpts, refs } = toExcerpts(picked.map((chunk) => ({ chunk })));
    const { output } = await callTool('analyzeCourse', { courseTitle: course.title, knownConcepts: concepts.map((c) => c.title).slice(0, 300), excerpts });
    const known = new Set(concepts.map((c) => c.title.toLowerCase()));
    setMissed(output.concepts.filter((c) => !known.has(c.title.toLowerCase())).map((c) => ({ ...c, refs: citeIds(c.sourceIds, refs) })));
    if (output.warnings.length) push({ kind: 'info', title: 'AI notes', body: output.warnings.join(' ') });
  }

  async function suggestStructure() {
    const unitTitle = new Map(units.map((u) => [u.id, u.title]));
    const { output } = await callTool('generateCurriculum', {
      courseTitle: course.title,
      objectives: course.analysis.objectives.slice(0, 30),
      concepts: concepts
        .filter((c) => !c.excluded)
        .slice(0, 300)
        .map((c) => ({ id: c.id, title: c.title, unit: unitTitle.get(c.unitId) ?? '', prerequisites: c.prerequisites.map((p) => concepts.find((x) => x.id === p)?.title ?? '').filter(Boolean) })),
    });
    setPlan(output);
  }

  const severityIcon = { error: <CircleAlert className="size-4 text-danger" aria-hidden />, warning: <TriangleAlert className="size-4 text-amber-500" aria-hidden />, info: <Info className="size-4 text-brand" aria-hidden /> };

  return (
    <div className="grid gap-6">
      <PageHeader
        title={draft ? 'Review your course plan' : 'Edit course'}
        subtitle={draft ? 'Jogger built this from your material. Rename, reorder, add, or exclude anything before you start.' : 'Changes apply right away. Your progress on each concept is kept.'}
        actions={
          <>
            <Button variant="ghost" icon={<Download className="size-4" />} onClick={async () => downloadJson(await exportCourse(course.id), `jogger-${course.title.replace(/\W+/g, '-').toLowerCase()}.json`)}>
              Export course
            </Button>
            {draft ? (
              <Button
                size="lg"
                disabled={!stats.concepts}
                onClick={async () => {
                  await updateCourse(course.id, { status: 'active' });
                  nav(`/course/${course.id}`);
                }}
              >
                Start learning
              </Button>
            ) : (
              <Button onClick={() => nav(`/course/${course.id}`)}>Back to course map</Button>
            )}
          </>
        }
      />

      <Card className="grid gap-4 p-5">
        <div>
          <label className="label" htmlFor="title">
            Course title
          </label>
          <input id="title" key={course.title} className="input text-xl font-black" defaultValue={course.title} onBlur={(e) => e.target.value.trim() && updateCourse(course.id, { title: e.target.value.trim() })} />
        </div>
        <div>
          <label className="label" htmlFor="desc">
            Description
          </label>
          <textarea id="desc" key={course.description} className="input" defaultValue={course.description} onBlur={(e) => updateCourse(course.id, { description: e.target.value })} />
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Units', units.length],
            ['Lessons', stats.lessonsTotal],
            ['Concepts', stats.concepts],
            ['Estimated workload', course.analysis.workloadMinutes >= 60 ? `${Math.round(course.analysis.workloadMinutes / 6) / 10} h` : `${course.analysis.workloadMinutes} min`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-slate-50 p-3 dark:bg-navy-800">
              <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">{k}</dt>
              <dd className="text-2xl font-black">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle>Documents and coverage</SectionTitle>
          {!course.analysis.coverage.length && <p className="text-sm text-slate-500">No documents: this course was created by hand.</p>}
          <ul className="grid gap-4">
            {course.analysis.coverage.map((cv) => {
              const doc = docs?.find((d) => d.id === cv.docId);
              return (
                <li key={cv.docId}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">{cv.docName}</span>
                    <span className="text-sm text-slate-500">{cv.concepts} concepts</span>
                  </div>
                  <ProgressBar value={cv.blocks ? cv.usedBlocks / cv.blocks : 0} className="mt-1" label={`Coverage of ${cv.docName}`} />
                  <p className="mt-1 text-xs text-slate-500">{cv.blocks ? `${Math.round((cv.usedBlocks / cv.blocks) * 100)}% of its text blocks were used` : doc?.excluded ? 'Excluded' : 'No text found'}</p>
                  {doc && draft && (
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                      <select className="input w-auto py-1 text-sm" value={doc.importance} onChange={(e) => setDocImportance(doc.id, { importance: e.target.value as DocImportance })} aria-label={`Importance of ${doc.name}`}>
                        <option value="normal">Normal</option>
                        <option value="important">Important</option>
                        <option value="irrelevant">Low priority</option>
                      </select>
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={doc.excluded} onChange={(e) => setDocImportance(doc.id, { excluded: e.target.checked })} /> Exclude
                      </label>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {draft && !!docs?.length && (
            <Button className="mt-4" variant="secondary" size="sm" busy={busy === 'reanalyze'} icon={<RefreshCw className="size-4" />} onClick={() => run('reanalyze', () => reanalyzeCourse(course.id))}>
              Re-analyse with these settings
            </Button>
          )}
          {!draft && <p className="mt-3 text-xs text-slate-500">Document settings are fixed once a course has started; edit concepts below instead.</p>}
        </Card>

        <Card className="p-5">
          <SectionTitle>Things to check</SectionTitle>
          {problems.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">No processing problems found.</p>
          ) : (
            <ul className="grid max-h-72 gap-2 overflow-y-auto pr-1">
              {problems.map((p, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  <span className="mt-0.5">{severityIcon[p.severity]}</span>
                  <span>{p.message}</span>
                </li>
              ))}
            </ul>
          )}
          {!!course.analysis.objectives.length && (
            <>
              <h3 className="mt-5 mb-2 font-extrabold">Learning objectives found</h3>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {course.analysis.objectives.slice(0, 8).map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <div>
          <SectionTitle>Suggested study schedule</SectionTitle>
          <p>
            {lessonsLeft === 0 ? (
              'All lessons done. Keep up your Daily Run reviews.'
            ) : (
              <>
                About <strong>{pace.perDay} lesson{pace.perDay === 1 ? '' : 's'} a day</strong> for {pace.days} days, plus the reviews Jogger schedules for you
                {course.examDate ? ', with the day before the exam kept for a mixed review.' : '.'}
              </>
            )}
          </p>
          <p className="mt-2 text-sm text-slate-500">Roughly {pace.perDay * 5 + 10} minutes a day including review.</p>
        </div>
        <div>
          <label className="label" htmlFor="exam">
            Exam date (optional)
          </label>
          <input id="exam" type="date" className="input" value={course.examDate ?? ''} onChange={(e) => updateCourse(course.id, { examDate: e.target.value || undefined })} />
          <div className="mt-3">
            <Toggle checked={course.unlockAll} onChange={(v) => updateCourse(course.id, { unlockAll: v })} label="Unlock all units" description="Skip ahead without passing boss battles (for review before an exam)." />
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle>AI assistance</SectionTitle>
        {!ai ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            AI is optional. Everything above was built without it. To let AI find missed concepts, explain things differently and grade written answers, set up your AI Worker in{' '}
            <a href="#/settings" className="font-bold text-brand-700 underline dark:text-brand-300">
              Settings
            </a>
            .
          </p>
        ) : (
          <div className="grid gap-3">
            <Toggle
              checked={course.aiConsent}
              onChange={(v) => updateCourse(course.id, { aiConsent: v })}
              label="Allow AI for this course"
              description="Short excerpts relevant to each request (not whole files) are sent to your AI Worker and its provider. You can turn this off at any time."
            />
            {course.aiConsent && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" icon={<Sparkles className="size-4" />} busy={busy === 'missed'} onClick={() => run('missed', findMissed)}>
                  Find concepts the outline missed
                </Button>
                {draft && (
                  <Button variant="secondary" icon={<Sparkles className="size-4" />} busy={busy === 'plan'} onClick={() => run('plan', suggestStructure)}>
                    Suggest a better structure
                  </Button>
                )}
              </div>
            )}
            {missed && (
              <div className="grid gap-2">
                <p className="text-sm font-bold">AI suggestions ({missed.length}). Add the ones you want:</p>
                {missed.length === 0 && <p className="text-sm text-slate-500">Nothing important seems to be missing.</p>}
                {missed.map((m) => (
                  <div key={m.title} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200 p-3 dark:border-navy-700">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        {m.title} <Badge className="bg-violet-100 text-violet-800">AI · {m.importance}</Badge>
                      </p>
                      <p className="text-sm">{m.explanation}</p>
                      <p className="text-xs text-slate-500">{m.refs.length ? `Cites ${m.refs.map((r) => `${r.docName} ${r.location}`).join(', ')}` : 'No citation given'}</p>
                    </div>
                    <select
                      className="input w-auto py-1 text-sm"
                      aria-label={`Add ${m.title} to lesson`}
                      defaultValue=""
                      onChange={async (e) => {
                        if (!e.target.value) return;
                        await addConcept(e.target.value, { title: m.title, explanation: m.explanation, sourceReferences: m.refs, importance: m.importance === 'core' ? 3 : 1 });
                        setMissed((x) => x?.filter((y) => y.title !== m.title));
                      }}
                    >
                      <option value="">Add to lesson…</option>
                      {lessons.map((l) => (
                        <option key={l.id} value={l.id}>
                          {units.find((u) => u.id === l.unitId)?.title} › {l.title}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      <section>
        <SectionTitle
          action={
            <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => run('unit', async () => void (await addUnit(course.id, `Unit ${units.length + 1}`)))}>
              Add unit
            </Button>
          }
        >
          Curriculum
        </SectionTitle>
        {stats.concepts === 0 && <Notice tone="warning">No concepts yet. Add concepts to a lesson below, or go back and import a document with definitions or headings.</Notice>}
        <div className="mt-3 grid gap-4">
          {units.map((u, ui) => (
            <Card key={u.id} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-navy-700 dark:bg-navy-800">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-700 font-black text-white">{ui + 1}</span>
                <div className="min-w-0 flex-1">
                  <InlineEdit value={u.title} onSave={(v) => updateUnit(u.id, { title: v })} className="text-lg font-black" label={`Unit ${ui + 1} title`} />
                  <InlineEdit value={u.description || 'Add a description'} onSave={(v) => updateUnit(u.id, { description: v })} className="text-sm text-slate-500" label={`Unit ${ui + 1} description`} />
                </div>
                <button className="rounded-lg p-1.5 hover:bg-white disabled:opacity-30 dark:hover:bg-navy-700" disabled={ui === 0} onClick={() => moveUnit(u.id, -1)} aria-label={`Move ${u.title} up`}>
                  <ArrowUp className="size-4" />
                </button>
                <button className="rounded-lg p-1.5 hover:bg-white disabled:opacity-30 dark:hover:bg-navy-700" disabled={ui === units.length - 1} onClick={() => moveUnit(u.id, 1)} aria-label={`Move ${u.title} down`}>
                  <ArrowDown className="size-4" />
                </button>
                <button
                  className="rounded-lg p-1.5 text-danger hover:bg-white dark:hover:bg-navy-700"
                  onClick={() => window.confirm(`Delete unit “${u.title}” and its concepts?`) && run('del', () => deleteUnit(u.id))}
                  aria-label={`Delete ${u.title}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div className="grid gap-4 p-4">
                {u.lessonIds.map((lid) => {
                  const l = lessons.find((x) => x.id === lid);
                  if (!l) return null;
                  const cs = conceptsOf(l.id);
                  return (
                    <div key={l.id}>
                      <div className="flex items-center gap-2">
                        <InlineEdit value={l.title} onSave={(v) => updateLesson(l.id, { title: v })} className="font-extrabold" label="Lesson title" />
                        <span className="shrink-0 text-xs text-slate-500">~{l.estimatedDuration} min</span>
                        <button className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800" onClick={() => setForm({ lessonId: l.id, title: '', explanation: '', steps: '', formula: '' })} aria-label={`Add concept to ${l.title}`}>
                          <Plus className="size-4" />
                        </button>
                        <button
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800"
                          onClick={() => window.confirm(`Delete lesson “${l.title}” and its concepts?`) && run('del', () => deleteLesson(l.id))}
                          aria-label={`Delete ${l.title}`}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                      <ul className="mt-2 grid gap-2">
                        {cs.map((c) => (
                          <li key={c.id} className={`rounded-xl border p-3 ${c.excluded ? 'hatch border-dashed border-slate-300 opacity-60 dark:border-navy-700' : 'border-slate-200 dark:border-navy-700'}`}>
                            <div className="flex flex-wrap items-start gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="font-bold">
                                  {c.title} {c.kind !== 'definition' && <Badge className="bg-slate-100 text-slate-600 dark:bg-navy-800 dark:text-slate-300">{c.kind}</Badge>}{' '}
                                  {c.userImportance === 'important' && <Badge className="bg-amber-100 text-amber-900">Important</Badge>}
                                  {c.userImportance === 'irrelevant' && <Badge className="bg-slate-200 text-slate-600">Low priority</Badge>}
                                  {c.excluded && <Badge className="bg-slate-200 text-slate-600">Excluded</Badge>}
                                </p>
                                <p className="line-clamp-2 text-sm text-slate-600 dark:text-slate-300">{c.explanation}</p>
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {c.flags.map((f) => (
                                    <Badge key={f} className="bg-brand-50 text-brand-700 dark:bg-navy-800 dark:text-brand-300">
                                      {FLAG_LABEL[f]}
                                    </Badge>
                                  ))}
                                  <span className="text-xs text-slate-500">{c.sourceReferences.map((r) => `${r.docName} ${r.location}`).slice(0, 2).join(' · ')}</span>
                                </div>
                              </div>
                              <div className="flex shrink-0 gap-1">
                                <button
                                  className={`rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-navy-800 ${c.userImportance === 'important' ? 'text-xp' : 'text-slate-400'}`}
                                  onClick={() => updateConcept(c.id, { userImportance: c.userImportance === 'important' ? undefined : 'important' }, false)}
                                  aria-label={`Mark ${c.title} important`}
                                  aria-pressed={c.userImportance === 'important'}
                                >
                                  <Star className="size-4" />
                                </button>
                                <button
                                  className={`rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-navy-800 ${c.excluded ? 'text-danger' : 'text-slate-400'}`}
                                  onClick={() => updateConcept(c.id, { excluded: !c.excluded })}
                                  aria-label={c.excluded ? `Include ${c.title}` : `Exclude ${c.title}`}
                                  aria-pressed={!!c.excluded}
                                >
                                  <EyeOff className="size-4" />
                                </button>
                                <button
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-navy-800"
                                  onClick={() => setForm({ id: c.id, lessonId: c.lessonId, title: c.title, explanation: c.explanation, steps: (c.steps ?? []).join('\n'), formula: c.formula ?? '' })}
                                  aria-label={`Edit ${c.title}`}
                                >
                                  <Pencil className="size-4" />
                                </button>
                                <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-danger dark:hover:bg-navy-800" onClick={() => window.confirm(`Delete “${c.title}”?`) && deleteConcept(c.id)} aria-label={`Delete ${c.title}`}>
                                  <Trash2 className="size-4" />
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                        {!cs.length && <li className="text-sm text-slate-500">No concepts in this lesson yet.</li>}
                      </ul>
                    </div>
                  );
                })}
                <Button variant="ghost" size="sm" className="justify-self-start" icon={<Plus className="size-4" />} onClick={() => run('lesson', async () => void (await addLesson(u.id, `Lesson ${u.lessonIds.length + 1}`)))}>
                  Add lesson
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <Card className="flex flex-wrap items-center justify-between gap-3 border-red-200 p-5 dark:border-red-900">
        <div>
          <p className="font-extrabold">Delete this course</p>
          <p className="text-sm text-slate-500">Removes its documents, concepts, questions and all progress on it from this browser.</p>
        </div>
        <Button
          variant="danger"
          onClick={async () => {
            if (!window.confirm(`Delete “${course.title}” and all its progress? This cannot be undone.`)) return;
            await deleteCourse(course.id);
            nav('/library');
          }}
        >
          Delete course
        </Button>
      </Card>

      <Modal open={!!form} onClose={() => setForm(undefined)} title={form?.id ? 'Edit concept' : 'Add concept'} wide>
        {form && (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run('form', saveForm);
            }}
          >
            <div>
              <label className="label" htmlFor="ct">
                Term or concept
              </label>
              <input id="ct" className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={120} />
            </div>
            <div>
              <label className="label" htmlFor="ce">
                Explanation or definition
              </label>
              <textarea id="ce" className="input min-h-28" value={form.explanation} onChange={(e) => setForm({ ...form, explanation: e.target.value })} required />
            </div>
            <div>
              <label className="label" htmlFor="cs">
                Steps, one per line (optional; 3 or more makes it a procedure)
              </label>
              <textarea id="cs" className="input min-h-20" value={form.steps} onChange={(e) => setForm({ ...form, steps: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="cf">
                Formula (optional)
              </label>
              <input id="cf" className="input font-mono" value={form.formula} onChange={(e) => setForm({ ...form, formula: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="cl">
                Lesson
              </label>
              <select id="cl" className="input" value={form.lessonId} onChange={(e) => setForm({ ...form, lessonId: e.target.value })}>
                {lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {units.find((u) => u.id === l.unitId)?.title} › {l.title}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" busy={busy === 'form'}>
              Save
            </Button>
          </form>
        )}
      </Modal>

      <Modal open={!!plan} onClose={() => setPlan(undefined)} title="AI-suggested structure" wide>
        {plan && (
          <div className="grid gap-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">{plan.rationale}</p>
            {plan.units.map((u, i) => (
              <div key={i} className="rounded-xl border border-slate-200 p-3 dark:border-navy-700">
                <p className="font-black">
                  {i + 1}. {u.title}
                </p>
                <p className="text-sm text-slate-500">{u.description}</p>
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {u.lessons.map((l, j) => (
                    <li key={j}>
                      <strong>{l.title}</strong>: {l.conceptIds.map((cid) => concepts.find((c) => c.id === cid)?.title).filter(Boolean).join(', ')}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="flex gap-2">
              <Button
                onClick={() =>
                  run('apply', async () => {
                    await applyCurriculum(course.id, plan.units);
                    setPlan(undefined);
                  })
                }
                busy={busy === 'apply'}
              >
                Use this structure
              </Button>
              <Button variant="secondary" onClick={() => setPlan(undefined)}>
                Keep mine
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
