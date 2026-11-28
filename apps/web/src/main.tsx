import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/600.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { AppProviders, AppRoutes } from './App';

const PRERENDERED = new Set(['/', '/pilot', '/privacy', '/terms']);
const container = document.getElementById('root')!;
const tree = (
  <StrictMode>
    <BrowserRouter>
      <AppProviders>
        <AppRoutes />
      </AppProviders>
    </BrowserRouter>
  </StrictMode>
);

// Prerendered public pages are hydrated; every other route starts from the empty SPA shell.
const path = window.location.pathname.replace(/\/+$/, '') || '/';
if (PRERENDERED.has(path) && container.hasChildNodes()) {
  hydrateRoot(container, tree);
} else {
  container.textContent = '';
  createRoot(container).render(tree);
}
