import { SITE } from './site';

export interface PageMeta {
  title: string;
  description: string;
  path: string;
}

const DESC =
  'Upload your bills or connect Tally. Carbonseed turns them into energy insights, CBAM-ready emissions per tonne, and an audit trail your verifier can check. For MSMEs in Uttar Pradesh.';

/** Static meta for prerendered public pages (English; crawlers see the English version). */
export const PAGE_META: Record<string, PageMeta> = {
  '/': {
    title: 'Carbonseed — Energy and carbon data your buyers and verifiers can trust',
    description: DESC,
    path: '/',
  },
  '/pilot': {
    title: 'Book a pilot — Carbonseed',
    description: 'Book a Carbonseed pilot for your unit in Kanpur, Lucknow or elsewhere in Uttar Pradesh. You upload, our team reviews.',
    path: '/pilot',
  },
  '/privacy': {
    title: 'Privacy policy (draft) — Carbonseed',
    description: 'How Carbonseed handles your company data. Draft.',
    path: '/privacy',
  },
  '/terms': {
    title: 'Terms of service (draft) — Carbonseed',
    description: 'Terms for using Carbonseed. Draft.',
    path: '/terms',
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** <head> tags for a prerendered page: title, description, canonical, Open Graph, Twitter. */
export function headTags(meta: PageMeta): string {
  const url = `${SITE.url}${meta.path === '/' ? '/' : meta.path}`;
  const image = `${SITE.url}${SITE.ogImage}`;
  return [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(meta.description)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE.name}" />`,
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(meta.description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:locale" content="en_IN" />`,
    `<meta property="og:locale:alternate" content="hi_IN" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(meta.title)}" />`,
    `<meta name="twitter:description" content="${esc(meta.description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
  ].join('\n    ');
}

/** Head for the SPA shell (logged-in app, admin, auth pages): not indexed. */
export function spaHeadTags(): string {
  return ['<title>Carbonseed</title>', '<meta name="robots" content="noindex" />', `<meta name="description" content="${esc(DESC)}" />`].join(
    '\n    ',
  );
}
