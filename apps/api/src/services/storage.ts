import { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from '@carbonseed/shared';
import type { Env } from '../env';
import { badRequest } from '../lib/errors';

export interface UploadCheck {
  mimeType: string;
  ext: string;
}

/** Normalise a filename for storage keys and Content-Disposition. */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.normalize('NFKD').replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, ' ').trim();
  return (cleaned || 'file').slice(-120);
}

const startsWith = (b: Uint8Array, sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.slice(from, to));

/** Check declared type, extension and magic bytes agree. Throws 400 on mismatch. */
export function checkUpload(filename: string, declaredType: string, bytes: Uint8Array): UploadCheck {
  if (bytes.byteLength === 0) throw badRequest('empty_file', 'The file is empty.');
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw badRequest('file_too_large', `Files must be under ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
  const ext = (filename.match(/\.[a-z0-9]+$/i)?.[0] ?? '').toLowerCase();
  let mime = declaredType.split(';')[0]!.trim().toLowerCase();
  // Browsers report CSV/XML inconsistently; trust the extension for text formats.
  if (ext === '.csv') mime = 'text/csv';
  if (ext === '.xml') mime = 'application/xml';
  if (ext === '.xlsx') mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (ext === '.heic') mime = 'image/heic';
  const allowedExts = ALLOWED_UPLOAD_TYPES[mime];
  if (!allowedExts || !allowedExts.includes(ext)) {
    throw badRequest('file_type_not_allowed', 'Upload a PDF, photo (JPG, PNG, WEBP, HEIC), CSV, Excel or Tally XML file.');
  }
  const ok = (() => {
    switch (mime) {
      case 'application/pdf':
        return ascii(bytes, 0, 5) === '%PDF-';
      case 'image/png':
        return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]);
      case 'image/jpeg':
        return startsWith(bytes, [0xff, 0xd8, 0xff]);
      case 'image/webp':
        return ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP';
      case 'image/heic':
        return ascii(bytes, 4, 8) === 'ftyp';
      case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
        return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
      case 'application/vnd.ms-excel':
        return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]) || isText(bytes);
      default:
        return isText(bytes); // csv / xml
    }
  })();
  if (!ok) throw badRequest('file_type_mismatch', 'The file contents do not match its type.');
  return { mimeType: mime, ext };
}

function isText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.byteLength, 4096);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return false;
  return true;
}

export function documentKey(companyId: string, documentId: string, filename: string): string {
  return `companies/${companyId}/documents/${documentId}/${safeFilename(filename)}`;
}

export function reportKey(companyId: string, reportId: string, filename: string): string {
  return `companies/${companyId}/reports/${reportId}/${safeFilename(filename)}`;
}

export async function putObject(env: Env, key: string, bytes: Uint8Array | ArrayBuffer, contentType: string, meta: Record<string, string> = {}) {
  await env.FILES.put(key, bytes, { httpMetadata: { contentType }, customMetadata: meta });
}

export async function getObjectBytes(env: Env, key: string): Promise<Uint8Array | null> {
  const obj = await env.FILES.get(key);
  if (!obj) return null;
  return new Uint8Array(await obj.arrayBuffer());
}

export const isDemoKey = (key: string) => key.startsWith('demo/');
