import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Error with a stable machine-readable code. Rendered as { error, message } by the app error handler. */
export class ApiError extends Error {
  constructor(
    public readonly status: ContentfulStatusCode,
    public readonly code: string,
    message?: string,
    public readonly details?: unknown,
  ) {
    super(message ?? code);
  }
}

export const notFound = (what = 'resource') => new ApiError(404, 'not_found', `${what} not found`);
export const forbidden = (message = 'You do not have permission to do this.') => new ApiError(403, 'forbidden', message);
export const unauthorized = () => new ApiError(401, 'unauthorized', 'Please log in.');
export const badRequest = (code: string, message?: string, details?: unknown) => new ApiError(400, code, message, details);
export const conflict = (code: string, message?: string) => new ApiError(409, code, message);
export const tooManyRequests = () => new ApiError(429, 'rate_limited', 'Too many attempts. Please wait a minute and try again.');
export const dbNotConfigured = () =>
  new ApiError(
    503,
    'database_not_configured',
    'The database is not configured yet. Run `npm run db:setup` and `npm run cf:connect-db` (see docs/REPORT.md).',
  );
