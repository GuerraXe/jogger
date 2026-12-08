/** UI smoke tests: real routes and pages against a fake IndexedDB. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../App';
import { db, useDatabase } from '../db/db';
import { loadCourse } from '../db/repo';
import { QuestionCard } from '../components/QuestionCard';
import type { Concept, Question } from '../db/types';

let n = 0;
afterEach(async () => {
  cleanup();
  await new Promise((r) => setTimeout(r, 100)); // let pending live queries settle before the db is swapped
});
beforeEach(() => {
  useDatabase(`ui-test-${++n}`);
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

function at(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

describe('pages', () => {
  it('shows the Daily Run on the home screen for a new learner', async () => {
    at('/');
    expect(await screen.findByRole('heading', { name: 'Your Daily Run' })).toBeInTheDocument();
  });

  it('builds a course from the sample notes and opens the setup screen', async () => {
    const router = at('/import');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /sample notes/i }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/course\/.+\/setup$/), { timeout: 10000 });
    const id = router.state.location.pathname.split('/')[2];
    const b = await loadCourse(id);
    expect(b?.units.length).toBeGreaterThanOrEqual(3);
    expect(await screen.findByRole('button', { name: /start learning/i })).toBeInTheDocument();
  });

  it('shows an empty review state when nothing is due', async () => {
    at('/study/review?course=all');
    expect(await screen.findByRole('heading', { name: /nothing is due/i })).toBeInTheDocument();
  });

  it('renders settings and saves the theme', async () => {
    at('/settings');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: /dark/i }));
    await waitFor(async () => expect((await db.settings.get('settings'))?.theme).toBe('dark'));
    expect(screen.getByText(/never stored in this browser/i)).toBeInTheDocument();
  });

  it('renders the profile with locked milestones', async () => {
    at('/profile');
    expect(await screen.findByText('First Steps')).toBeInTheDocument();
  });

  it('handles unknown routes', async () => {
    at('/nope');
    expect(await screen.findByRole('heading', { name: /off the track/i })).toBeInTheDocument();
  });
});

describe('QuestionCard', () => {
  const concept = { id: 'c1', title: 'Matrix' } as Concept;
  const q: Question = {
    id: 'q1',
    courseId: 'x',
    conceptId: 'c1',
    type: 'mcq',
    difficulty: 1,
    prompt: 'What is a rectangular array of numbers called?',
    choices: [
      { id: 'a', text: 'Matrix', conceptId: 'c1' },
      { id: 'b', text: 'Vector' },
      { id: 'c', text: 'Scalar' },
    ],
    expectedAnswer: 'a',
    explanation: 'A matrix is a rectangular array of numbers.',
    sourceReferences: [{ docId: 'd', docName: 'notes.md', location: 'Section 1' }],
    origin: 'rules',
  };

  it('grades a choice and shows feedback with the source', async () => {
    const onAnswered = vi.fn(async () => undefined);
    const onNext = vi.fn();
    render(
      <MemoryRouter>
        <QuestionCard question={q} concepts={[concept]} courseId="x" onAnswered={onAnswered} onNext={onNext} />
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: /vector/i }));
    const check = screen.queryByRole('button', { name: /^check/i });
    if (check) await user.click(check);
    await waitFor(() => expect(onAnswered).toHaveBeenCalled());
    const calls = onAnswered.mock.calls as unknown as [{ correctness: number }][];
    expect(calls[0][0].correctness).toBe(0);
    const region = document.body;
    expect(within(region).getAllByText(/rectangular array/i).length).toBeGreaterThan(0);
    expect(within(region).getByText(/notes\.md, Section 1/)).toBeInTheDocument();
  });
});
