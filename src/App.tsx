import { Suspense, lazy, useEffect, type ReactNode } from 'react';
import { createHashRouter, isRouteErrorResponse, RouterProvider, useRouteError } from 'react-router';
import { ACCENTS } from './engine/game';
import { refreshAllMastery } from './engine/progress';
import { applyTheme, useProfile, useSettings } from './store/store';
import { AppShell, FocusLayout } from './components/AppShell';
import { Notice, Spinner } from './components/ui';
import Dashboard from './pages/Dashboard';

const Library = lazy(() => import('./pages/Library'));
const Import = lazy(() => import('./pages/Import'));
const CourseSetup = lazy(() => import('./pages/CourseSetup'));
const CourseMap = lazy(() => import('./pages/CourseMap'));
const LessonPlayer = lazy(() => import('./pages/LessonPlayer'));
const Study = lazy(() => import('./pages/Study'));
const FixIt = lazy(() => import('./pages/FixIt'));
const Focus = lazy(() => import('./pages/Focus'));
const ReviewHub = lazy(() => import('./pages/ReviewHub'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Tutor = lazy(() => import('./pages/Tutor'));
const Settings = lazy(() => import('./pages/Settings'));
const Profile = lazy(() => import('./pages/Profile'));
const NotFound = lazy(() => import('./pages/NotFound'));

const s = (n: ReactNode) => <Suspense fallback={<Spinner />}>{n}</Suspense>;

function RouteError() {
  const err = useRouteError();
  const msg = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : err instanceof Error ? err.message : 'Unknown error';
  return (
    <div className="mx-auto grid max-w-lg gap-4 p-8">
      <Notice tone="error">
        <strong>Something went wrong.</strong> {msg}
      </Notice>
      <p className="text-slate-600 dark:text-slate-300">Your data is safe in this browser. Try going back to the home screen.</p>
      <a href="#/" className="font-bold text-brand-700 underline dark:text-brand-300">
        Home
      </a>
    </div>
  );
}

export const routes = [
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <Dashboard /> },
      { path: '/library', element: s(<Library />) },
      { path: '/import', element: s(<Import />) },
      { path: '/course/:id', element: s(<CourseMap />) },
      { path: '/course/:id/setup', element: s(<CourseSetup />) },
      { path: '/review', element: s(<ReviewHub />) },
      { path: '/analytics', element: s(<Analytics />) },
      { path: '/tutor', element: s(<Tutor />) },
      { path: '/tutor/:courseId', element: s(<Tutor />) },
      { path: '/settings', element: s(<Settings />) },
      { path: '/profile', element: s(<Profile />) },
      { path: '*', element: s(<NotFound />) },
    ],
  },
  {
    element: <FocusLayout />,
    errorElement: <RouteError />,
    children: [
      { path: '/course/:id/lesson/:lessonId', element: s(<LessonPlayer />) },
      { path: '/course/:id/fix/:miscId', element: s(<FixIt />) },
      { path: '/study/:mode', element: s(<Study />) },
      { path: '/focus', element: s(<Focus />) },
    ],
  },
];

const router = createHashRouter(routes);

/** Keeps theme, accent and motion preferences applied to the document. */
function Preferences() {
  const settings = useSettings();
  const profile = useProfile();
  useEffect(() => applyTheme(settings.theme), [settings.theme]);
  useEffect(() => {
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => applyTheme('system');
    mq?.addEventListener('change', on);
    return () => mq?.removeEventListener('change', on);
  }, [settings.theme]);
  useEffect(() => {
    const a = ACCENTS.find((x) => x.id === profile.accent) ?? ACCENTS[0];
    document.documentElement.style.setProperty('--accent', a.color);
  }, [profile.accent]);
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', settings.reducedMotion);
  }, [settings.reducedMotion]);
  return null;
}

export default function App() {
  useEffect(() => {
    // Mastery states such as "Needs Review" depend on the clock.
    void refreshAllMastery().catch(() => undefined);
  }, []);
  return (
    <>
      <Preferences />
      <RouterProvider router={router} />
    </>
  );
}
