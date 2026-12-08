import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Offline support. The service worker caches the app shell; your data stays in IndexedDB.
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true }));
}
