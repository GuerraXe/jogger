import { BookOpen, PenLine, Upload } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useState } from 'react';
import { createManualCourse } from '../db/repo';
import { relativeTime } from '../lib/util';
import { Badge, Button, Card, Empty, LinkButton, Modal, PageHeader, ProgressBar, Spinner } from '../components/ui';
import { useCourseSummaries } from './data';

export default function Library() {
  const courses = useCourseSummaries();
  const nav = useNavigate();
  const [manual, setManual] = useState(false);
  const [title, setTitle] = useState('');

  return (
    <div>
      <PageHeader
        title="Courses"
        subtitle="Every course is built from your own material and stored in this browser."
        actions={
          <>
            <Button variant="secondary" onClick={() => setManual(true)} icon={<PenLine className="size-4" />}>
              Create by hand
            </Button>
            <LinkButton to="/import" icon={<Upload className="size-4" />}>
              Import material
            </LinkButton>
          </>
        }
      />
      {courses === null && <Spinner />}
      {courses?.length === 0 && (
        <Empty icon={<BookOpen className="size-8" />} title="No courses yet" action={<LinkButton to="/import">Import your first course</LinkButton>}>
          Upload PDFs, Word documents, slides, text or Markdown. Jogger extracts the concepts and builds lessons, practice and reviews.
        </Empty>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {courses?.map((c) => (
          <Card key={c.id} className="p-5">
            <div className="flex items-start gap-4">
              <div className="mt-1 size-3 shrink-0 rounded-full" style={{ background: c.color }} />
              <div className="min-w-0 flex-1">
                <Link to={c.status === 'draft' ? `/course/${c.id}/setup` : `/course/${c.id}`} className="text-lg font-black hover:underline">
                  {c.title}
                </Link>
                {c.status === 'draft' ? (
                  <p className="mt-1">
                    <Badge className="bg-amber-100 text-amber-900">Draft: review and confirm the plan</Badge>
                  </p>
                ) : (
                  <>
                    <ProgressBar value={c.stats.completion} className="mt-3" label={`${c.title} completion`} />
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                      <div>
                        <dt className="text-slate-500">Complete</dt>
                        <dd className="font-black">{Math.round(c.stats.completion * 100)}%</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Mastered</dt>
                        <dd className="font-black">
                          {c.stats.mastered}/{c.stats.concepts}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">To review</dt>
                        <dd className="font-black">{c.stats.due + c.stats.needsReview}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Last studied</dt>
                        <dd className="font-black">{c.lastStudiedAt ? relativeTime(c.lastStudiedAt) : 'never'}</dd>
                      </div>
                    </dl>
                  </>
                )}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {c.status === 'draft' ? (
                <LinkButton to={`/course/${c.id}/setup`} size="sm">
                  Review plan
                </LinkButton>
              ) : (
                <>
                  <LinkButton to={`/course/${c.id}`} size="sm">
                    Open map
                  </LinkButton>
                  {c.stats.due > 0 && (
                    <LinkButton to={`/study/review?course=${c.id}`} size="sm" variant="secondary">
                      Review {c.stats.due}
                    </LinkButton>
                  )}
                  <LinkButton to={`/course/${c.id}/setup`} size="sm" variant="ghost">
                    Edit
                  </LinkButton>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>
      <Modal open={manual} onClose={() => setManual(false)} title="Create a course by hand">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const id = await createManualCourse(title);
            setManual(false);
            nav(`/course/${id}/setup`);
          }}
        >
          <label className="label" htmlFor="ctitle">
            Course title
          </label>
          <input id="ctitle" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} />
          <p className="text-sm text-slate-500">You will add units, lessons and concepts on the next screen.</p>
          <Button type="submit">Create</Button>
        </form>
      </Modal>
    </div>
  );
}
