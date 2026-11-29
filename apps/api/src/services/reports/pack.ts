import { canonicalJson, sha256Hex, verifyAuditChain, type StoredAuditEvent } from '@carbonseed/shared';
import { zipSync, strToU8 } from 'fflate';
import type { Env } from '../../env';
import type { Db } from '../../lib/db';
import { toCsv } from '../../parsers/csv';
import { demoDocumentPdf } from '../pdf';
import { getObjectBytes, isDemoKey, safeFilename } from '../storage';
import { ymd, type ReportData } from './data';
import type { GeneratedFile } from './generators';

const MAX_EVIDENCE_BYTES = 60 * 1024 * 1024;

/**
 * Verification pack (ZIP): approved data as CSV, evidence files, calculation runs, the audit log with a chain
 * check, and a SHA-256 manifest (manifest.json + MANIFEST.sha256 in `sha256sum` format).
 */
export async function verificationPack(db: Db, env: Env, d: ReportData, start: Date, end: Date): Promise<GeneratedFile[]> {
  const companyId = d.company.id;
  const files: Record<string, Uint8Array> = {};
  const add = (path: string, content: string | Uint8Array) => (files[path] = typeof content === 'string' ? strToU8(content) : content);

  const [allActivity, extractions, corrections, runs, audit] = await Promise.all([
    db.activityData.findMany({ where: { companyId, periodStart: { gte: start, lte: end } }, orderBy: { periodStart: 'asc' }, include: { supersededBy: { select: { id: true } } } }),
    db.extraction.findMany({ where: { companyId, periodStart: { lte: end }, periodEnd: { gte: start } }, orderBy: { createdAt: 'asc' } }),
    db.correction.findMany({ where: { companyId }, orderBy: { createdAt: 'asc' } }),
    db.calculationRun.findMany({ where: { companyId, periodStart: { lte: end }, periodEnd: { gte: start } }, orderBy: { createdAt: 'asc' } }),
    db.auditEvent.findMany({ where: { chain: companyId }, orderBy: { seq: 'asc' } }),
  ]);
  const userIds = [...new Set([...extractions.map((e) => e.reviewerId), ...corrections.map((c) => c.userId), ...audit.map((a) => a.actorUserId)].filter(Boolean))] as string[];
  const users = await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } });
  const who = (id: string | null) => (id ? (users.find((u) => u.id === id)?.email ?? id) : '');
  const exIds = new Set(extractions.map((e) => e.id));
  const actIds = new Set(allActivity.map((a) => a.id));

  add(
    'data/activity_data.csv',
    toCsv([
      ['id', 'kind', 'category', 'quantity', 'unit', 'cost_inr', 'period_start', 'period_end', 'process', 'product_id', 'site_id', 'source', 'data_quality', 'document_id', 'extraction_id', 'supersedes_id', 'current', 'approved_by', 'created_at'],
      ...allActivity.map((a) => [a.id, a.kind, a.category, a.quantity, a.unit, a.costInr, ymd(a.periodStart), ymd(a.periodEnd), a.process, a.productId, a.siteId, a.source, a.dataQuality, a.documentId, a.extractionId, a.supersedesId, a.supersededBy ? 'no' : 'yes', who(a.approvedById), a.createdAt.toISOString()]),
    ]),
  );
  add(
    'data/extractions.csv',
    toCsv([
      ['id', 'document_id', 'source', 'provider', 'doc_type', 'status', 'overall_confidence', 'period_start', 'period_end', 'reviewer', 'reviewed_at', 'reject_reason', 'fields_json'],
      ...extractions.map((e) => [e.id, e.documentId, e.source, e.provider, e.docType, e.status, e.overallConfidence, ymd(e.periodStart), ymd(e.periodEnd), who(e.reviewerId), e.reviewedAt?.toISOString() ?? '', e.rejectReason, canonicalJson(e.fields)]),
    ]),
  );
  add(
    'data/corrections.csv',
    toCsv([
      ['id', 'extraction_id', 'activity_data_id', 'field', 'old_value', 'new_value', 'reason', 'by', 'at'],
      ...corrections
        .filter((c) => (c.extractionId && exIds.has(c.extractionId)) || (c.activityDataId && actIds.has(c.activityDataId)))
        .map((c) => [c.id, c.extractionId, c.activityDataId, c.field, canonicalJson(c.oldValue), canonicalJson(c.newValue), c.reason, who(c.userId), c.createdAt.toISOString()]),
    ]),
  );
  add(
    'data/emission_factors.csv',
    toCsv([['id', 'key', 'name', 'version', 'value', 'unit', 'scope', 'source', 'url', 'valid_from', 'demo'], ...d.factorVersions.map((f) => [f.id, f.key, f.name, f.version, f.value, f.unit, f.scope, f.sourceName, f.sourceUrl, f.validFrom, f.isDemo ? 'yes' : 'no'])]),
  );
  add('data/results.json', JSON.stringify({ run: d.run, totals: d.outputs.totals, byProduct: d.outputs.byProduct, byCn: d.outputs.byCn, byCategory: d.outputs.byCategory, flags: d.outputs.flags }, null, 2));
  for (const run of runs) {
    add(`calculation_runs/${run.id}.json`, JSON.stringify({ id: run.id, status: run.status, periodStart: ymd(run.periodStart), periodEnd: ymd(run.periodEnd), siteId: run.siteId, hash: run.hash, createdAt: run.createdAt, reviewedAt: run.reviewedAt, lockedAt: run.lockedAt, inputSnapshot: run.inputSnapshot, factorVersions: run.factorVersions, outputs: run.outputs }, null, 2));
  }

  const stored: StoredAuditEvent[] = audit.map((e) => ({
    seq: e.seq,
    chain: e.chain,
    companyId: e.companyId,
    actorUserId: e.actorUserId,
    actorRole: e.actorRole,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId,
    data: e.data,
    ip: e.ip,
    createdAt: e.createdAt.toISOString(),
    prevHash: e.prevHash,
    hash: e.hash,
  }));
  const chain = await verifyAuditChain(stored);
  add('audit/audit_log.csv', toCsv([['seq', 'created_at', 'actor', 'role', 'action', 'entity_type', 'entity_id', 'data_json', 'prev_hash', 'hash'], ...stored.map((e) => [e.seq, e.createdAt, who(e.actorUserId), e.actorRole, e.action, e.entityType, e.entityId, canonicalJson(e.data), e.prevHash, e.hash])]));
  add('audit/audit_log.jsonl', stored.map((e) => JSON.stringify(e)).join('\n') + '\n');
  add(
    'audit/chain_verification.json',
    JSON.stringify(
      { ...chain, algorithm: 'hash = SHA-256(prevHash + "\\n" + canonicalJson(event without seq/prevHash/hash)); genesis prevHash = 64 zeros', headHash: stored.at(-1)?.hash ?? null },
      null,
      2,
    ),
  );

  // evidence: documents behind activity data in the period
  const docIds = [...new Set(allActivity.map((a) => a.documentId).filter(Boolean))] as string[];
  const docs = await db.document.findMany({ where: { id: { in: docIds }, companyId }, include: { extractions: { take: 1, orderBy: { createdAt: 'asc' }, select: { fields: true } } } });
  let evidenceBytes = 0;
  const skipped: string[] = [];
  const evidenceIndex: (string | number | null)[][] = [['document_id', 'filename', 'kind', 'sha256_recorded', 'path_in_pack', 'note']];
  for (const doc of docs) {
    const path = `evidence/${doc.id.slice(0, 8)}-${safeFilename(doc.filename)}${isDemoKey(doc.r2Key) && !doc.filename.endsWith('.pdf') ? '.pdf' : ''}`;
    let bytes: Uint8Array | null;
    let note = '';
    if (isDemoKey(doc.r2Key)) {
      bytes = await demoDocumentPdf({ filename: doc.filename, kind: doc.kind, fields: (doc.extractions[0]?.fields as Record<string, unknown>) ?? null });
      note = 'demo placeholder (no uploaded file)';
    } else {
      bytes = await getObjectBytes(env, doc.r2Key);
      if (bytes && (await sha256Hex(bytes)) !== doc.sha256) note = 'WARNING: stored file hash differs from upload hash';
    }
    if (!bytes || evidenceBytes + bytes.byteLength > MAX_EVIDENCE_BYTES) {
      skipped.push(doc.filename);
      evidenceIndex.push([doc.id, doc.filename, doc.kind, doc.sha256, '', bytes ? 'not included: pack size limit' : 'missing from storage']);
      continue;
    }
    evidenceBytes += bytes.byteLength;
    add(path, bytes);
    evidenceIndex.push([doc.id, doc.filename, doc.kind, doc.sha256, path, note]);
  }
  add('evidence/index.csv', toCsv(evidenceIndex));

  add(
    'README.txt',
    [
      `Carbonseed verification pack — ${d.company.name}`,
      `Period: ${ymd(start)} to ${ymd(end)}`,
      `Generated: ${new Date().toISOString()}`,
      `Calculation: ${d.run ? `${d.run.id} (${d.run.status}) sha256 ${d.run.hash}` : 'live data, no locked run for this exact period'}`,
      `Audit chain: ${chain.ok ? `intact (${chain.checked} events)` : `BROKEN at seq ${chain.firstBrokenSeq}`}`,
      '',
      d.reportTemplates.verification_pack?.readme ?? '',
      '',
      'Contents:',
      '  data/            approved activity data (all versions), extractions, corrections, factors, results',
      '  calculation_runs/ each run with input snapshot, factor versions, outputs and hash',
      '  audit/           append-only audit log and chain verification',
      '  evidence/        source documents (see evidence/index.csv)',
      '  manifest.json, MANIFEST.sha256  SHA-256 of every file (check with: sha256sum -c MANIFEST.sha256)',
      skipped.length ? `\nNot included (size limit or missing): ${skipped.join(', ')}` : '',
      '',
      'This pack supports verification; it is not a verification statement.',
    ].join('\n'),
  );

  const manifest: { path: string; sha256: string; bytes: number }[] = [];
  for (const [path, bytes] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) manifest.push({ path, sha256: await sha256Hex(bytes), bytes: bytes.byteLength });
  add('manifest.json', JSON.stringify({ company: d.company.name, periodStart: ymd(start), periodEnd: ymd(end), files: manifest }, null, 2));
  add('MANIFEST.sha256', manifest.map((m) => `${m.sha256}  ${m.path}`).join('\n') + '\n');

  const zip = zipSync(files, { level: 6 });
  return [{ name: `verification-pack_${ymd(start)}_${ymd(end)}.zip`, mimeType: 'application/zip', bytes: zip }];
}
