/**
 * Integration tests against a running API (wrangler dev --env test) and a throwaway local database.
 * Run via `npm run db:test-local`, which creates the database, seeds it and starts the Worker.
 */
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, API, Client, DEMO_PASSWORD, companyId, ready, sql, uniquePdf, upload, waitForJob } from './helpers';

const d = describe.skipIf(!ready);

let fasteners = '';
let tannery = '';
const admin = new Client();
const owner = new Client(); // Demo Fasteners owner
const compliance = new Client();
const operator = new Client();
const viewer = new Client();
const tanneryOwner = new Client();

beforeAll(async () => {
  if (!ready) return;
  fasteners = await companyId('Demo Fasteners');
  tannery = await companyId('Demo Tannery');
});

d('health and seed', () => {
  it('reports the database as ok', async () => {
    const r = await new Client().get('/api/health');
    expect(r.json).toMatchObject({ status: 'ok', database: 'ok' });
  });

  it('seed super_admin logs in and its unpeppered seed hash is upgraded to the peppered algorithm', async () => {
    const before = await sql<{ passwordAlgo: string }>('SELECT "passwordAlgo" FROM users WHERE email = $1', [ADMIN.email]);
    expect(before[0]!.passwordAlgo).toBe('pbkdf2-sha256');
    const me = await admin.login(ADMIN.email, ADMIN.password);
    expect(me.user.platformRole).toBe('super_admin');
    const after = await sql<{ passwordAlgo: string; passwordIterations: number }>('SELECT "passwordAlgo", "passwordIterations" FROM users WHERE email = $1', [ADMIN.email]);
    expect(after[0]).toEqual({ passwordAlgo: 'pbkdf2-sha256+hmac-pepper', passwordIterations: 100000 });
    // still logs in after the upgrade
    await new Client().login(ADMIN.email, ADMIN.password);
  });

  it('demo users log in', async () => {
    await owner.login('owner@demo-fasteners.example', DEMO_PASSWORD);
    await compliance.login('compliance@demo-fasteners.example', DEMO_PASSWORD);
    await operator.login('operator@demo-fasteners.example', DEMO_PASSWORD);
    await viewer.login('viewer@demo-fasteners.example', DEMO_PASSWORD);
    await tanneryOwner.login('owner@demo-tannery.example', DEMO_PASSWORD);
  });

  it('session cookie is HttpOnly, Secure, SameSite=Lax and only its hash is stored', async () => {
    const c = new Client();
    const res = await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.9.9.9' },
      body: JSON.stringify({ email: 'viewer@demo-fasteners.example', password: DEMO_PASSWORD }),
    });
    const cookie = res.headers.getSetCookie().find((x) => x.startsWith('cs_session='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Domain=/i);
    const token = cookie.split(';')[0]!.split('=')[1]!;
    const rows = await sql('SELECT 1 FROM sessions WHERE "tokenHash" = $1', [token]);
    expect(rows).toHaveLength(0); // raw token never stored
    void c;
  });
});

d('signup → admin approval → access', () => {
  const user = new Client();
  const email = `asha.${Date.now()}@example.com`;
  let id = '';
  it('signup creates a pending company that cannot be used yet', async () => {
    const r = await user.post('/api/auth/signup', { name: 'Asha Verma', email, password: 'long-enough-password', companyName: `Verma Castings ${Date.now()}`, city: 'Lucknow', sector: 'castings' });
    expect(r.status).toBe(201);
    id = r.json.company.id;
    expect(r.json.company.status).toBe('pending');
    expect((await user.get(`/api/c/${id}`)).status).toBe(200);
    expect((await user.get(`/api/c/${id}/documents`)).json.error).toBe('company_pending');
  });
  it('only platform users can approve', async () => {
    expect((await user.post(`/api/admin/companies/${id}/approve`, { status: 'pilot' })).status).toBe(403);
    expect((await admin.post(`/api/admin/companies/${id}/approve`, { status: 'pilot' })).status).toBe(200);
    expect((await user.get(`/api/c/${id}/documents`)).status).toBe(200);
  });
  it('duplicate email is refused', async () => {
    const r = await new Client().post('/api/auth/signup', { name: 'Asha Verma', email, password: 'long-enough-password', companyName: 'X Y', city: 'Lucknow', sector: 'castings' });
    expect(r.status).toBe(409);
  });
});

d('company scoping and roles', () => {
  it('members of one company cannot see another (404, not 403)', async () => {
    expect((await tanneryOwner.get(`/api/c/${fasteners}`)).status).toBe(404);
    expect((await tanneryOwner.get(`/api/c/${fasteners}/activity`)).status).toBe(404);
  });
  it('operator uploads but cannot approve; viewer cannot upload', async () => {
    const pending = await compliance.get(`/api/c/${fasteners}/extractions?status=pending`);
    const any = pending.json[0];
    expect((await operator.post(`/api/c/${fasteners}/extractions/${any.id}/approve`, { edits: [] })).status).toBe(403);
    const fd = upload(uniquePdf('viewer'), 'bill.pdf', { kind: 'electricity_bill' });
    expect((await viewer.req('POST', `/api/c/${fasteners}/documents`, fd)).status).toBe(403);
  });
  it('platform view-as is read-only and every request is audit-logged', async () => {
    const before = await sql<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE chain = $1 AND action = 'admin.view_as'", [tannery]);
    expect((await admin.get(`/api/c/${tannery}`)).status).toBe(200);
    expect((await admin.patch(`/api/c/${tannery}/settings`, { pfThreshold: 0.8 })).status).toBe(403);
    const after = await sql<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE chain = $1 AND action = 'admin.view_as'", [tannery]);
    expect(after[0]!.n).toBeGreaterThanOrEqual(before[0]!.n + 2);
  });
  it('cross-origin writes are blocked', async () => {
    const r = await owner.req('POST', '/api/auth/logout', undefined, { headers: { origin: 'https://evil.example' } });
    expect(r.status).toBe(403);
  });
});

d('upload → queue → review → activity data', () => {
  let extractionId = '';
  it('operator uploads a bill; the queue consumer extracts it', async () => {
    const fd = upload(uniquePdf('nov bill'), 'KESCo-bill-2026-11.pdf', { kind: 'electricity_bill', periodStart: '2026-11-01', periodEnd: '2026-11-30' });
    const r = await operator.req('POST', `/api/c/${fasteners}/documents`, fd);
    expect(r.status).toBe(201);
    expect(r.json.sha256).toMatch(/^[0-9a-f]{64}$/);
    const job = await waitForJob(operator, fasteners, r.json.jobId);
    expect(job.status).toBe('succeeded');
    extractionId = job.result.extractionId;
    const ex = await compliance.get(`/api/c/${fasteners}/extractions/${extractionId}`);
    expect(ex.json).toMatchObject({ status: 'pending', provider: 'mock', docType: 'electricity_bill' });
    expect(ex.json.fileUrl).toMatch(/^\/api\/files\/document\//);
    const file = await fetch(`${API}${ex.json.fileUrl}`);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    const tampered = await fetch(`${API}${ex.json.fileUrl.replace(/sig=[^&]+/, 'sig=x')}`);
    expect(tampered.status).toBe(403);
  });
  it('the same file cannot be uploaded twice', async () => {
    const blob = uniquePdf('dup');
    expect((await operator.req('POST', `/api/c/${fasteners}/documents`, upload(blob, 'a.pdf', { kind: 'evidence' }))).status).toBe(201);
    expect((await operator.req('POST', `/api/c/${fasteners}/documents`, upload(blob, 'b.pdf', { kind: 'evidence' }))).status).toBe(409);
  });
  it('rejects disguised files', async () => {
    const fake = new Blob(['<html>not a pdf</html>'], { type: 'application/pdf' });
    const r = await operator.req('POST', `/api/c/${fasteners}/documents`, upload(fake, 'bill.pdf', { kind: 'electricity_bill' }));
    expect(r.status).toBe(400);
    expect(r.json.error).toBe('file_type_mismatch');
  });
  it('edits need a reason; approval stores a correction and creates activity data', async () => {
    const noReason = await compliance.post(`/api/c/${fasteners}/extractions/${extractionId}/approve`, { edits: [{ field: 'unitsKwh', value: 90000, reason: '' }] });
    expect(noReason.status).toBe(400);
    const ok = await compliance.post(`/api/c/${fasteners}/extractions/${extractionId}/approve`, { edits: [{ field: 'unitsKwh', value: 90000, reason: 'Matches meter reading on page 2' }] });
    expect(ok.status).toBe(200);
    const [corr] = await sql<{ oldValue: unknown; newValue: unknown; reason: string }>('SELECT "oldValue", "newValue", reason FROM corrections WHERE "extractionId" = $1', [extractionId]);
    expect(corr!.newValue).toBe(90000);
    expect(corr!.reason).toMatch(/meter/);
    const [act] = await sql<{ quantity: number }>('SELECT quantity FROM activity_data WHERE "extractionId" = $1', [extractionId]);
    expect(act!.quantity).toBe(90000);
    // the original extraction fields are untouched
    const [ex] = await sql<{ fields: { unitsKwh: number } }>('SELECT fields FROM extractions WHERE id = $1', [extractionId]);
    expect(ex!.fields.unitsKwh).not.toBe(90000);
    expect((await compliance.post(`/api/c/${fasteners}/extractions/${extractionId}/approve`, {})).status).toBe(409);
  });
  it('corrections create a new version instead of editing', async () => {
    const [act] = await sql<{ id: string }>('SELECT id FROM activity_data WHERE "extractionId" = $1', [extractionId]);
    const r = await owner.post(`/api/c/${fasteners}/activity/${act!.id}/correct`, { quantity: 91000, reason: 'Revised bill received' });
    expect(r.status).toBe(200);
    const rows = await sql<{ id: string; quantity: number; supersedesId: string | null }>('SELECT id, quantity, "supersedesId" FROM activity_data WHERE "extractionId" = $1 ORDER BY "createdAt"', [extractionId]);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.quantity).toBe(90000);
    expect(rows[1]).toMatchObject({ quantity: 91000, supersedesId: act!.id });
  });
  it('Tally XML and meter CSV imports produce pending extractions', async () => {
    const xml = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE><VOUCHER VCHTYPE="Purchase"><DATE>20261110</DATE><VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME><VOUCHERNUMBER>P-${Date.now()}</VOUCHERNUMBER><ALLLEDGERENTRIES.LIST><LEDGERNAME>Diesel Purchase</LEDGERNAME><AMOUNT>9000</AMOUNT></ALLLEDGERENTRIES.LIST><ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>HSD</STOCKITEMNAME><ACTUALQTY>100 Ltr</ACTUALQTY><AMOUNT>-9000</AMOUNT></ALLINVENTORYENTRIES.LIST></VOUCHER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
    const t = await operator.req('POST', `/api/c/${fasteners}/documents`, upload(new Blob([xml], { type: 'text/xml' }), 'daybook.xml', { kind: 'tally_export' }));
    expect(t.status).toBe(201);
    expect((await waitForJob(operator, fasteners, t.json.jobId)).result).toMatchObject({ matched: 1 });
    const csv = `date,meter_id,kwh,max_demand_kva,power_factor\n2026-11-01,M1,1000,300,0.95\n2026-11-02,M1,1100,320,0.94\n# ${Date.now()}\n`;
    const m = await operator.req('POST', `/api/c/${fasteners}/documents`, upload(new Blob([csv], { type: 'text/csv' }), 'meter.csv', { kind: 'meter_csv' }));
    const job = await waitForJob(operator, fasteners, m.json.jobId);
    expect(job.result).toMatchObject({ summaries: 1, errors: 1 });
  });
  it('manual entry requires evidence from the same company', async () => {
    const base = { kind: 'production', category: 'production', quantity: 12, unit: 't', periodStart: '2026-11-01', periodEnd: '2026-11-30' };
    expect((await operator.post(`/api/c/${fasteners}/manual`, base)).status).toBe(400);
    const ev = await operator.req('POST', `/api/c/${fasteners}/documents`, upload(uniquePdf('register'), 'register.pdf', { kind: 'evidence' }));
    const [prod] = await sql<{ id: string }>('SELECT id FROM products WHERE "companyId" = $1 AND "isMain" = true', [fasteners]);
    const r = await operator.post(`/api/c/${fasteners}/manual`, { ...base, productId: prod!.id, evidenceDocumentId: ev.json.id });
    expect(r.status).toBe(201);
    const tanEv = await tanneryOwner.req('POST', `/api/c/${tannery}/documents`, upload(uniquePdf('other co'), 'x.pdf', { kind: 'evidence' }));
    expect((await operator.post(`/api/c/${fasteners}/manual`, { ...base, productId: prod!.id, evidenceDocumentId: tanEv.json.id })).status).toBe(400);
  });
});

d('calculation runs and locking', () => {
  let runId = '';
  it('creates a hashed run for September and moves it draft → reviewed → locked', async () => {
    const r = await owner.post(`/api/c/${fasteners}/calculations`, { periodStart: '2026-09-01', periodEnd: '2026-09-30' });
    expect(r.status).toBe(201);
    runId = r.json.id;
    expect(r.json.hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await owner.post(`/api/c/${fasteners}/calculations/${runId}/lock`)).json.error).toBe('invalid_state');
    expect((await compliance.post(`/api/c/${fasteners}/calculations/${runId}/review`)).status).toBe(200);
    expect((await compliance.post(`/api/c/${fasteners}/calculations/${runId}/lock`)).status).toBe(403); // owner only
    expect((await owner.post(`/api/c/${fasteners}/calculations/${runId}/lock`)).status).toBe(200);
    const detail = await owner.get(`/api/c/${fasteners}/calculations/${runId}`);
    expect(detail.json).toMatchObject({ status: 'locked', hashValid: true });
    expect(detail.json.outputs.totals.total).toBeGreaterThan(0);
  });
  it('a period with open reviews cannot be locked', async () => {
    const r = await owner.post(`/api/c/${fasteners}/calculations`, { periodStart: '2026-10-01', periodEnd: '2026-10-31' });
    await owner.post(`/api/c/${fasteners}/calculations/${r.json.id}/review`);
    const lock = await owner.post(`/api/c/${fasteners}/calculations/${r.json.id}/lock`);
    expect(lock.status).toBe(409);
    expect(lock.json.error).toBe('reviews_open');
  });
  it('locked periods refuse later corrections', async () => {
    const [act] = await sql<{ id: string }>(`SELECT a.id FROM activity_data a WHERE a."companyId" = $1 AND a."periodStart" = '2026-09-01' AND NOT EXISTS (SELECT 1 FROM activity_data b WHERE b."supersedesId" = a.id) LIMIT 1`, [fasteners]);
    const r = await owner.post(`/api/c/${fasteners}/activity/${act!.id}/correct`, { quantity: 1, reason: 'should be refused' });
    expect(r.status).toBe(409);
    expect(r.json.error).toBe('period_locked');
  });
  it('emissions view uses demo factors only for the demo company and flags it', async () => {
    const r = await owner.get(`/api/c/${fasteners}/emissions?from=2026-04-01&to=2027-03-31`);
    expect(r.json.totals.total).toBeGreaterThan(0);
    expect(r.json.byCn.length).toBeGreaterThan(0);
    expect(r.json.flags.map((f: { code: string }) => f.code)).toContain('factor_demo');
    const ins = await owner.get(`/api/c/${fasteners}/insights?from=2026-04-01&to=2027-03-31`);
    expect(ins.json.insights.map((i: { code: string }) => i.code)).toEqual(expect.arrayContaining(['pf_low', 'demand_exceeded', 'tariff_change']));
  });
});

d('reports', () => {
  it('generates a verification pack whose manifest matches its files', async () => {
    const r = await owner.post(`/api/c/${fasteners}/reports`, { type: 'verification_pack', periodStart: '2026-09-01', periodEnd: '2026-09-30' });
    expect(r.status).toBe(201);
    expect((await waitForJob(owner, fasteners, r.json.jobId)).status).toBe('succeeded');
    const url = await owner.get(`/api/c/${fasteners}/reports/${r.json.id}/url?i=0`);
    const zip = new Uint8Array(await (await fetch(`${API}${url.json.url}`)).arrayBuffer());
    const files = unzipSync(zip);
    const manifest = JSON.parse(strFromU8(files['manifest.json']!)) as { files: { path: string; sha256: string }[] };
    expect(manifest.files.length).toBeGreaterThan(5);
    for (const f of manifest.files) {
      const digest = Buffer.from(await crypto.subtle.digest('SHA-256', files[f.path]!)).toString('hex');
      expect(digest, f.path).toBe(f.sha256);
    }
    expect(JSON.parse(strFromU8(files['audit/chain_verification.json']!)).ok).toBe(true);
  });
  it('viewer can download but not generate', async () => {
    expect((await viewer.post(`/api/c/${fasteners}/reports`, { type: 'cbam_pack', periodStart: '2026-09-01', periodEnd: '2026-09-30' })).status).toBe(403);
    expect((await viewer.get(`/api/c/${fasteners}/reports`)).status).toBe(200);
  });
});

d('guests, leads and invites', () => {
  it('owner invites a time-limited verifier scoped to one site and period', async () => {
    const [site] = await sql<{ id: string }>('SELECT id FROM sites WHERE "companyId" = $1', [fasteners]);
    const inv = await owner.post(`/api/c/${fasteners}/invites`, { role: 'verifier', siteId: site!.id, periodStart: '2026-06-01', periodEnd: '2026-06-30', accessDays: 14 });
    expect(inv.status).toBe(201);
    const token = inv.json.inviteUrl.split('/invite/')[1];
    const guest = new Client();
    const acc = await guest.post(`/api/invites/${token}/accept`, { name: 'Vera Verifier', email: `verifier.${Date.now()}@example.com`, password: 'verifier-password-1' });
    expect(acc.status).toBe(200);
    const act = await guest.get(`/api/c/${fasteners}/activity`);
    expect(act.status).toBe(200);
    for (const row of act.json) expect(row.periodStart.slice(0, 7)).toBe('2026-06');
    expect((await guest.req('POST', `/api/c/${fasteners}/documents`, upload(uniquePdf('g'), 'g.pdf', { kind: 'evidence' }))).status).toBe(403);
    // the invite link is single-use
    expect((await new Client().post(`/api/invites/${token}/accept`, { name: 'X Y', email: 'x@example.com', password: 'another-password-1' })).status).toBe(404);
  });
  it('pilot lead → admin converts it to a company with an owner invite', async () => {
    const lead = await new Client().post('/api/leads', { name: 'Ravi Kumar', company: `Kumar Wires ${Date.now()}`, city: 'Kanpur', sector: 'wire', phone: '9876543210', email: `ravi.${Date.now()}@example.com`, needs: ['cbam', 'energy'], whatsappOptIn: true });
    expect(lead.status).toBe(201);
    const conv = await admin.post(`/api/admin/leads/${lead.json.id}/convert`, { status: 'pilot', pilotEndDate: '2027-02-28' });
    expect(conv.status).toBe(201);
    const token = conv.json.inviteUrl.split('/invite/')[1];
    const newOwner = new Client();
    const info = await newOwner.get(`/api/invites/${token}`);
    expect(info.json.role).toBe('owner');
    expect((await newOwner.post(`/api/invites/${token}/accept`, { name: 'Ravi Kumar', password: 'ravi-password-123' })).status).toBe(200);
    expect((await newOwner.get(`/api/c/${conv.json.companyId}`)).json.access.role).toBe('owner');
  });
  it('admin reset link sets a new password and revokes sessions', async () => {
    const c = new Client();
    await c.login('viewer@demo-fasteners.example', DEMO_PASSWORD);
    const [u] = await sql<{ id: string }>("SELECT id FROM users WHERE email = 'viewer@demo-fasteners.example'");
    const link = await admin.post(`/api/admin/users/${u!.id}/reset-link`);
    const token = link.json.resetUrl.split('/reset/')[1];
    expect((await new Client().post(`/api/auth/reset/${token}`, { password: 'brand-new-password-1' })).status).toBe(200);
    expect((await c.get('/api/auth/session')).json.user).toBeNull();
    await new Client().login('viewer@demo-fasteners.example', 'brand-new-password-1');
  });
});

d('audit trail integrity', () => {
  it('every company chain verifies', async () => {
    for (const id of [fasteners, tannery]) {
      const r = await (id === tannery ? tanneryOwner : owner).get(`/api/c/${id}/audit/verify`);
      expect(r.json.ok, id).toBe(true);
      expect(r.json.checked).toBeGreaterThan(5);
    }
    expect((await admin.get('/api/admin/audit/verify?chain=platform')).json.ok).toBe(true);
  });
  it('the database refuses UPDATE and DELETE on audit_events', async () => {
    await expect(sql("UPDATE audit_events SET action = 'tampered' WHERE seq = (SELECT min(seq) FROM audit_events)")).rejects.toThrow(/append-only/);
    await expect(sql('DELETE FROM audit_events')).rejects.toThrow(/append-only/);
    await expect(sql('TRUNCATE audit_events')).rejects.toThrow(/append-only/);
  });
});

d('rate limits and reminders', () => {
  it('blocks the 11th login attempt for one account within a minute (before hashing)', async () => {
    const email = `nobody.${Date.now()}@example.com`;
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await new Client().post('/api/auth/login', { email, password: 'wrong-password-x' })).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });
  it('the cron trigger creates SPCB consent and pilot reminders', async () => {
    const res = await fetch(`${API}/__scheduled?cron=30+2+*+*+*`);
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 1500));
    const rows = await sql<{ kind: string }>('SELECT kind FROM reminders WHERE "companyId" IN ($1, $2)', [fasteners, tannery]);
    expect(rows.map((r) => r.kind)).toEqual(expect.arrayContaining(['spcb_consent_expiry', 'pilot_end']));
  });
});
