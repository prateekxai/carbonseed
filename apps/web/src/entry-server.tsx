import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { AppProviders, AppRoutes, makeQueryClient } from './App';
import { PAGE_META, headTags, spaHeadTags } from './config/seo';

/** Public pages prerendered at build time (English). */
export const PRERENDER_ROUTES = ['/', '/pilot', '/privacy', '/terms'];

export function spaHead(): string {
  return spaHeadTags();
}

export async function render(url: string): Promise<{ html: string; head: string }> {
  const html = renderToString(
    <StaticRouter location={url}>
      <AppProviders client={makeQueryClient()}>
        <AppRoutes />
      </AppProviders>
    </StaticRouter>,
  );
  const meta = PAGE_META[url];
  if (!meta) throw new Error(`No PAGE_META for ${url}`);
  return { html, head: headTags(meta) };
}
