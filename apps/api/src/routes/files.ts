import { Hono } from 'hono';
import { verifyFileSignature } from '../lib/crypto';
import { ApiError, dbNotConfigured, notFound } from '../lib/errors';
import { demoDocumentPdf } from '../services/pdf';
import { bucket, isDemoKey, safeFilename } from '../services/storage';
import type { AppEnv } from '../types';
import { signingSecret } from './company/documents';

const INLINE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

/**
 * GET /api/files/:kind/:id?i=&exp=&sig= — serves a private R2 object behind a short-lived HMAC signature
 * (issued by an authorised API call). The bucket itself is never public.
 */
export const fileRoutes = new Hono<AppEnv>().get('/:kind/:id', async (c) => {
  const db = c.get('db');
  if (!db) throw dbNotConfigured();
  const kind = c.req.param('kind');
  const id = c.req.param('id');
  const i = Number(c.req.query('i') ?? '0');
  const exp = Number(c.req.query('exp'));
  const sig = c.req.query('sig') ?? '';
  if (!['document', 'report'].includes(kind) || !(await verifyFileSignature(signingSecret(c.env), kind, id, i, exp, sig))) {
    throw new ApiError(403, 'link_expired', 'This link has expired. Go back and open the file again.');
  }

  let key: string;
  let filename: string;
  let mimeType: string;
  let demoBody: Uint8Array | null = null;
  if (kind === 'document') {
    const doc = await db.document.findUnique({ where: { id }, include: { extractions: { take: 1, orderBy: { createdAt: 'asc' }, select: { fields: true } } } });
    if (!doc) throw notFound('document');
    key = doc.r2Key;
    filename = doc.filename;
    mimeType = doc.mimeType;
    if (isDemoKey(key)) {
      demoBody = await demoDocumentPdf({ filename: doc.filename, kind: doc.kind, fields: (doc.extractions[0]?.fields as Record<string, unknown>) ?? null });
      mimeType = 'application/pdf';
      if (!filename.endsWith('.pdf')) filename += '.pdf';
    }
  } else {
    const report = await db.report.findUnique({ where: { id } });
    if (!report) throw notFound('report');
    const files = (report.files as { name: string; r2Key: string; mimeType: string }[]) ?? [];
    const f = files[i];
    if (!f) throw notFound('file');
    key = f.r2Key;
    filename = f.name;
    mimeType = f.mimeType;
  }

  const headers: Record<string, string> = {
    'Content-Type': mimeType,
    'Content-Disposition': `${INLINE.has(mimeType) ? 'inline' : 'attachment'}; filename="${safeFilename(filename)}"`,
    'Cache-Control': 'private, max-age=60',
    'X-Content-Type-Options': 'nosniff',
  };
  if (demoBody) return new Response(demoBody, { headers });
  const obj = await bucket(c.env).get(key);
  if (!obj) throw notFound('file');
  return new Response(obj.body, { headers: { ...headers, 'Content-Length': String(obj.size) } });
});
