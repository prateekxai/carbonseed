/**
 * Prerender the public pages to static HTML after `vite build` (for SEO), and write the SPA shell.
 *   /        -> dist/index.html
 *   /pilot   -> dist/pilot.html     (Pages serves /pilot from pilot.html)
 *   /privacy -> dist/privacy.html
 *   /terms   -> dist/terms.html
 *   app routes -> dist/spa.html (empty shell, noindex), wired up in public/_redirects
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const template = await fs.readFile(path.join(dist, 'index.html'), 'utf8');
const { render, PRERENDER_ROUTES, spaHead } = await import(pathToFileURL(path.join(root, 'dist-ssr/entry-server.js')).href);

const fill = (head, html) => template.replace('<!--app-head-->', head).replace('<!--app-html-->', html);

for (const route of PRERENDER_ROUTES) {
  const { html, head } = await render(route);
  const file = route === '/' ? 'index.html' : `${route.slice(1)}.html`;
  await fs.writeFile(path.join(dist, file), fill(head, html));
  console.log(`prerendered ${route.padEnd(9)} -> dist/${file} (${Math.round(html.length / 1024)} KB of markup)`);
}
await fs.writeFile(path.join(dist, 'spa.html'), fill(spaHead(), ''));
console.log('wrote SPA shell   -> dist/spa.html');
await fs.rm(path.join(root, 'dist-ssr'), { recursive: true, force: true });
