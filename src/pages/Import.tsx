import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { CheckCircle2, ClipboardPaste, FileText, FlaskConical, Loader2, ShieldCheck, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { createCourseFromDocs, type ImportedDoc } from '../db/repo';
import type { DocImportance, DocKind } from '../db/types';
import { ACCEPTED_EXTENSIONS, extractBytes, kindFromName } from '../ingest/extract';
import { onCourseCreated } from '../engine/progress';
import { uid } from '../lib/util';
import { useSettings, useUi } from '../store/store';
import { Button, Card, Modal, Notice, PageHeader } from '../components/ui';
import { asset } from '../components/AppShell';
import sampleNotes from '../../samples/linear-algebra-notes.md?raw';

interface Pending {
  id: string;
  file: File;
  kind?: DocKind;
  importance: DocImportance;
  excluded: boolean;
  status: 'ready' | 'reading' | 'done' | 'error';
  message?: string;
}

interface SamplePdf {
  file: string;
  title: string;
  subtitle: string;
  subject: string;
}

const KIND_LABEL: Record<DocKind, string> = { pdf: 'PDF', docx: 'Word', pptx: 'PowerPoint', txt: 'Text', md: 'Markdown' };

function fmtSize(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export default function Import() {
  const settings = useSettings();
  const celebrate = useUi((s) => s.celebrate);
  const nav = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Pending[]>([]);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [paste, setPaste] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const maxBytes = settings.maxFileMb * 1024 * 1024;
  const [samples, setSamples] = useState<SamplePdf[]>([]);
  const [loadingSample, setLoadingSample] = useState('');

  useEffect(() => {
    fetch(asset('samples/index.json'))
      .then((r) => (r.ok ? r.json() : []))
      .then((list: SamplePdf[]) => setSamples(Array.isArray(list) ? list : []))
      .catch(() => setSamples([]));
  }, []);

  async function addSample(sp: SamplePdf) {
    setLoadingSample(sp.file);
    try {
      const res = await fetch(asset(`samples/${sp.file}`));
      if (!res.ok) throw new Error('Could not load the sample (are you offline?).');
      add([new File([await res.blob()], sp.file, { type: 'application/pdf' })]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the sample.');
    } finally {
      setLoadingSample('');
    }
  }

  function add(list: FileList | File[]) {
    const next: Pending[] = [];
    for (const file of Array.from(list)) {
      const kind = kindFromName(file.name);
      next.push({
        id: uid('doc'),
        file,
        ...(kind ? { kind } : {}),
        importance: 'normal',
        excluded: false,
        status: !kind || file.size > maxBytes ? 'error' : 'ready',
        ...(!kind
          ? { message: 'Unsupported type. Use PDF, DOCX, PPTX, TXT or Markdown. (Older .doc/.ppt files: save as .docx/.pptx first.)' }
          : file.size > maxBytes
            ? { message: `Larger than the ${settings.maxFileMb} MB limit (change it in Settings).` }
            : {}),
      });
    }
    setFiles((f) => [...f, ...next]);
    setError('');
  }

  const patch = (id: string, p: Partial<Pending>) => setFiles((f) => f.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const usable = files.filter((f) => f.status !== 'error');

  async function build(docsOverride?: ImportedDoc[]) {
    setBusy(true);
    setError('');
    try {
      const docs: ImportedDoc[] = docsOverride ?? [];
      if (!docsOverride) {
        for (const f of usable) {
          if (f.excluded) {
            docs.push({ id: f.id, name: f.file.name, kind: f.kind!, size: f.file.size, blocks: [], warnings: [], importance: f.importance, excluded: true });
            continue;
          }
          patch(f.id, { status: 'reading' });
          setStage(`Reading ${f.file.name}…`);
          try {
            const bytes = new Uint8Array(await f.file.arrayBuffer());
            const res = await extractBytes(f.kind!, bytes);
            docs.push({ id: f.id, name: f.file.name, kind: f.kind!, size: f.file.size, blocks: res.blocks, ...(res.pageCount ? { pageCount: res.pageCount } : {}), warnings: res.warnings, importance: f.importance });
            patch(f.id, { status: 'done', message: `${res.blocks.length} text blocks${res.pageCount ? ` from ${res.pageCount} ${f.kind === 'pptx' ? 'slides' : 'pages'}` : ''}${res.warnings.length ? ` · ${res.warnings[0]}` : ''}` });
          } catch (e) {
            patch(f.id, { status: 'error', message: e instanceof Error ? e.message : 'Could not read this file.' });
          }
        }
      }
      const readable = docs.filter((d) => d.excluded || d.blocks.length);
      if (!readable.some((d) => !d.excluded)) {
        setError('None of the files had readable text. Check the messages next to each file.');
        return;
      }
      setStage('Finding concepts, definitions and procedures…');
      await new Promise((r) => setTimeout(r, 30));
      const id = await createCourseFromDocs(docs);
      celebrate(await onCourseCreated());
      nav(`/course/${id}/setup`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Processing failed.');
    } finally {
      setBusy(false);
      setStage('');
    }
  }

  const textDoc = (name: string, text: string): ImportedDoc => {
    const bytes = new TextEncoder().encode(text);
    return { id: uid('doc'), name, kind: 'md', size: bytes.length, blocks: [], warnings: [] };
  };

  async function buildFromText(name: string, text: string) {
    const doc = textDoc(name, text);
    const res = await extractBytes('md', new TextEncoder().encode(text));
    await build([{ ...doc, blocks: res.blocks, warnings: res.warnings }]);
  }

  return (
    <div className="grid gap-6">
      <PageHeader title="Import course material" subtitle="Add everything for one course: notes, slides, readings, study guides, practice problems." />

      <Notice tone="info">
        <span className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <strong>Your files are processed on this device.</strong> Nothing is uploaded. If you later allow AI for this course, only short excerpts relevant to each request are sent to the AI Worker you
            configured, never whole documents.
          </span>
        </span>
      </Notice>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length) add(e.dataTransfer.files);
        }}
        className={`grid justify-items-center gap-3 rounded-[18px] border-2 border-dashed p-10 text-center transition ${drag ? 'border-brand bg-brand-50 dark:bg-navy-800' : 'border-slate-300 bg-white dark:border-navy-700 dark:bg-navy-900'}`}
      >
        <Upload className="size-10 text-brand" aria-hidden />
        <p className="text-lg font-black">Drag files here</p>
        <p className="text-sm text-slate-500">PDF, DOCX, PPTX, TXT, Markdown · up to {settings.maxFileMb} MB each</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => input.current?.click()} icon={<FileText className="size-4" />}>
            Choose files
          </Button>
          <Button variant="secondary" onClick={() => setPaste(true)} icon={<ClipboardPaste className="size-4" />}>
            Paste text
          </Button>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPTED_EXTENSIONS.join(',')}
          className="sr-only"
          aria-label="Choose course files"
          data-testid="file-input"
          onChange={(e) => {
            if (e.target.files) add(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {files.length > 0 && (
        <Card className="divide-y divide-slate-200 dark:divide-navy-700">
          {files.map((f) => (
            <div key={f.id} className="grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="flex min-w-0 items-start gap-3">
                {f.status === 'reading' ? (
                  <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-brand" aria-label="reading" />
                ) : f.status === 'done' ? (
                  <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-mastery" aria-label="done" />
                ) : f.status === 'error' ? (
                  <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-label="problem" />
                ) : (
                  <FileText className="mt-0.5 size-5 shrink-0 text-slate-400" aria-hidden />
                )}
                <div className="min-w-0">
                  <p className="truncate font-bold">{f.file.name}</p>
                  <p className="text-xs text-slate-500">
                    {f.kind ? KIND_LABEL[f.kind] : 'Unknown'} · {fmtSize(f.file.size)}
                  </p>
                  {f.message && <p className={`text-sm ${f.status === 'error' ? 'text-danger' : 'text-slate-600 dark:text-slate-300'}`}>{f.message}</p>}
                </div>
              </div>
              {f.status !== 'error' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor={`imp-${f.id}`}>
                    Importance of {f.file.name}
                  </label>
                  <select id={`imp-${f.id}`} className="input w-auto py-1.5 text-sm" value={f.importance} onChange={(e) => patch(f.id, { importance: e.target.value as DocImportance })} disabled={busy}>
                    <option value="normal">Normal</option>
                    <option value="important">Important</option>
                    <option value="irrelevant">Low priority</option>
                  </select>
                  <label className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={f.excluded} onChange={(e) => patch(f.id, { excluded: e.target.checked })} disabled={busy} /> Exclude
                  </label>
                  <button className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} disabled={busy} aria-label={`Remove ${f.file.name}`}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
              )}
              {f.status === 'error' && (
                <button className="justify-self-start rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 sm:justify-self-end dark:hover:bg-navy-800" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} aria-label={`Remove ${f.file.name}`}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          ))}
        </Card>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      {busy && (
        <p className="flex items-center gap-2 font-semibold text-brand-700 dark:text-brand-300" role="status">
          <Loader2 className="size-5 animate-spin" aria-hidden /> {stage || 'Working…'}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={() => build()} disabled={!usable.some((f) => !f.excluded)} busy={busy}>
          Build my course
        </Button>
        <Button variant="ghost" onClick={() => buildFromText('linear-algebra-notes.md', sampleNotes)} disabled={busy} icon={<FlaskConical className="size-4" />}>
          Try with sample notes (Linear Algebra)
        </Button>
      </div>
      {samples.length > 0 && (
        <section className="grid gap-3" aria-labelledby="samples-title">
          <h2 id="samples-title" className="text-lg font-black">
            No files handy? Try a sample PDF
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {samples.map((sp) => (
              <button
                key={sp.file}
                type="button"
                onClick={() => addSample(sp)}
                disabled={busy || !!loadingSample || files.some((f) => f.file.name === sp.file)}
                className="card flex items-start gap-3 p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md disabled:translate-y-0 disabled:opacity-60"
              >
                {loadingSample === sp.file ? <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-brand" aria-hidden /> : <FileText className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />}
                <span>
                  <span className="block text-xs font-bold uppercase tracking-wide text-slate-500">{sp.subject}</span>
                  <span className="block font-bold">{sp.title}</span>
                  <span className="block text-sm text-slate-600 dark:text-slate-300">{sp.subtitle}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="text-sm text-slate-500">A sample is added to the list above like any uploaded file. Then click <strong>Build my course</strong>.</p>
        </section>
      )}

      <p className="text-sm text-slate-500">
        Tip: mark the syllabus or study guide as <strong>Important</strong>. Learning objectives, repeated topics, emphasised material and practice problems get priority automatically.
      </p>

      <Modal open={paste} onClose={() => setPaste(false)} title="Paste text" wide>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setPaste(false);
            void buildFromText(`${pasteTitle.trim() || 'Pasted notes'}.md`, pasteTitle.trim() ? `# ${pasteTitle.trim()}\n\n${pasteText}` : pasteText);
          }}
        >
          <label className="label" htmlFor="ptitle">
            Title
          </label>
          <input id="ptitle" className="input" value={pasteTitle} onChange={(e) => setPasteTitle(e.target.value)} maxLength={120} />
          <label className="label" htmlFor="ptext">
            Notes (Markdown headings like “## Topic” help Jogger build units)
          </label>
          <textarea id="ptext" className="input min-h-64 font-mono text-sm" value={pasteText} onChange={(e) => setPasteText(e.target.value)} required />
          <Button type="submit">Build course</Button>
        </form>
      </Modal>
    </div>
  );
}
