/**
 * Pages Function: forwards every /api/* request to the carbonseed-api Worker through the
 * service binding `API`. Same origin for the browser, so cookies work and no CORS is needed.
 * No business logic here. _routes.json limits Functions to /api/*.
 */
interface Env {
  API: Fetcher;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const headers = new Headers(request.headers);
  // Pass the client IP explicitly; the Worker rate-limits on it.
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('cf-connecting-ip', ip);
  return env.API.fetch(new Request(request, { headers }));
};
