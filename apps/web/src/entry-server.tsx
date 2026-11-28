import { renderToString } from 'react-dom/server';

export const PRERENDER_ROUTES = ['/'];
export const spaHead = () => '<title>Carbonseed</title><meta name="robots" content="noindex" />';
export async function render(_url: string) {
  return { html: renderToString(<h1>Carbonseed</h1>), head: '<title>Carbonseed</title>' };
}
