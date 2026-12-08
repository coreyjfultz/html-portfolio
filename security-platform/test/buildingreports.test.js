// BuildingReports: report pickup (email / upload, read by Claude — faked here), matching,
// filing effects, the review list, corrections, and the two-way API sync (fake connector).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-br-'));
process.env.DATA_DIR = tmp;
process.env.SMTP_HOST = 'json';
delete process.env.ANTHROPIC_API_KEY;
const { openDb, getSettings } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const br = await import('../server/buildingreports.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); br.setReportExtractor(null); br.setApiConnector(null); fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, headers: { cookie, 'X-Requested-With': 'SecureOps', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, type, data: type.includes('json') ? await res.json().catch(() => null) : await res.text() };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), tech = client();
const ids = {};

// The fake "Claude": each test PDF carries its answer as JSON after the header.
const pdf = facts => Buffer.from(`%PDF-1.4\n${JSON.stringify(facts)}\n%%EOF`).toString('base64');
br.setReportExtractor(async doc => JSON.parse(doc.data.toString('utf8').split('\n')[1]));
const REPORT = {
  is_inspection_report: true, report_number: 'BR-1001', building_id: 'B-77', building_name: 'Harbor Plaza', customer_name: 'Harbor Holdings',
  address: '1200 Commerce Street', city: 'Springfield', state: 'IL', zip: '62701', inspection_date: '2026-11-20', report_type: 'fire_alarm',
  inspector_name: 'Dana Inspector', result: 'deficiencies', devices_tested: 48, devices_failed: 2,
  deficiencies: [{ what: 'Smoke detector failed', where: '2nd floor hallway', note: 'Replace' }, { what: 'Pull station damaged', where: 'Lobby', note: '' }],
  summary: 'Annual fire alarm test. Two devices failed.',
};
const email = (facts, extra = {}) => ({ From: 'Reports <noreply@buildingreports.com>', Subject: 'Inspection report', TextBody: 'Attached.',
  Attachments: [{ Name: 'report.pdf', ContentType: 'application/pdf', Content: pdf(facts) }, { Name: 'logo.png', ContentType: 'image/png', Content: 'iVBORw0KGgo=' }], ...extra });
async function settle() {
  for (let i = 0; i < 50; i++) {
    if (!db.prepare("SELECT 1 FROM br_inbox WHERE status = 'processing'").get()) return;
    await new Promise(r => setTimeout(r, 20));
  }
  throw new Error('reports still processing');
}
const pickup = () => `/api/inbound/buildingreports/${getSettings(db).br_inbound_token}`;

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Fire Co' });
  ids.tech = (await owner.post('/api/r/technicians', { name: 'Fred Fire' })).data.id;
  await owner.post('/api/users', { name: 'Fred', email: 'fred@example.com', password: 'password123', role: 'technician', technician_id: ids.tech });
  await tech.post('/api/auth/login', { email: 'fred@example.com', password: 'password123' });
  ids.harbor = (await owner.post('/api/r/customers', { name: 'Harbor Holdings', type: 'commercial', phone: '555-0100' })).data.id;
  ids.plaza = (await owner.post('/api/r/locations', { customer_id: ids.harbor, name: 'Harbor Plaza', address: '1200 Commerce St.', city: 'Springfield', state: 'IL', zip: '62701' })).data.id;
  ids.warehouse = (await owner.post('/api/r/locations', { customer_id: ids.harbor, name: 'Warehouse', address: '9 Dock Rd', city: 'Springfield', zip: '62702' })).data.id;
  ids.alarm = (await owner.post('/api/r/fire_systems', { customer_id: ids.harbor, site_id: ids.plaza, system_type: 'fire alarm', location: 'Main panel', last_inspection: '2025-11-01' })).data.id;
  ids.diner = (await owner.post('/api/r/customers', { name: 'Rosie’s Diner', type: 'commercial', phone: '555-0101', billing_address: '5 Main St', city: 'Shelbyville', zip: '62565' })).data.id;
  ids.ext = (await owner.post('/api/r/extinguishers', { customer_id: ids.diner, tag_number: 'A1', location: 'Kitchen', ext_type: 'ABC dry chemical', size: '10 lb', manufacture_date: '2022-01-01', last_annual: '2025-10-01' })).data.id;
  ids.job = (await owner.post('/api/r/service_calls', { customer_id: ids.harbor, site_id: ids.plaza, title: 'Annual fire alarm inspection', call_type: 'inspection', scheduled_start: '2026-11-20T09:00' })).data.id;
});

test('settings: office-only, the pickup address is secret, the API waits for BuildingReports’ spec', async () => {
  assert.equal((await tech.get('/api/buildingreports/status')).status, 403);
  assert.equal((await tech.get('/api/buildingreports/inbox')).status, 403);
  const st = (await owner.get('/api/buildingreports/status')).data;
  assert.equal(st.enabled, false);
  assert.match(st.pickup_url, /\/api\/inbound\/buildingreports\/[A-Za-z0-9_-]{30,}$/);
  assert.equal((await tech.get('/api/settings')).data.br_inbound_token, undefined, 'technicians never see the pickup token');
  assert.equal((await owner.get('/api/settings')).data.br_api_key, undefined, 'the API key is never sent back');
  await owner.put('/api/buildingreports/settings', { enabled: true, connector: 'email', followup: true });
  assert.equal((await owner.put('/api/buildingreports/settings', { api_base: 'http://insecure.example' })).status, 400);
});

test('an emailed report is read, matched by address and filed: dates, job link, follow-up job, building ID learned, PDF kept', async () => {
  assert.equal((await owner.post('/api/inbound/buildingreports/wrong-token', email(REPORT))).status, 404);
  const r = await owner.post(pickup(), email(REPORT));
  assert.equal(r.data.received, 1, 'only the PDF, not the logo');
  await settle();
  const box = (await owner.get('/api/buildingreports/inbox?status=imported')).data;
  assert.equal(box.length, 1);
  assert.match(box[0].note, /matched by address/);
  const rep = (await owner.get(`/api/inspections/${box[0].report_id}`)).data;
  assert.equal(rep.source, 'buildingreports');
  assert.equal(rep.external_id, 'BR-1001');
  assert.equal(rep.customer_id, ids.harbor);
  assert.equal(rep.site_id, ids.plaza);
  assert.equal(rep.fire_system_id, ids.alarm);
  assert.equal(rep.service_call_id, ids.job, 'linked to the scheduled inspection job');
  assert.equal(rep.result, 'deficiencies');
  assert.equal(rep.deficiency_list.length, 2);
  assert.equal(rep.items.length, 0, 'no empty checklist for a BuildingReports report');
  assert.ok(rep.has_pdf && rep.pdf_key === undefined);
  assert.match(rep.notes, /48 devices tested, 2 failed/);
  assert.equal((await owner.get(`/api/r/fire_systems/${ids.alarm}`)).data.last_inspection, '2026-11-20');
  const job = (await owner.get(`/api/r/service_calls/${rep.followup_call_id}`)).data;
  assert.match(job.description, /Smoke detector failed \(2nd floor hallway\) — Replace/);
  assert.equal(job.status, 'new');
  assert.equal((await owner.get(`/api/r/locations/${ids.plaza}`)).data.br_building_id, 'B-77', 'next report matches by building ID');
  const file = await owner.get(`/api/inspections/${rep.id}/pdf`);
  assert.equal(file.status, 200);
  assert.match(file.type, /application\/pdf/);
  assert.match(file.data, /^%PDF/);
  const token = db.prepare('SELECT token FROM inspection_reports WHERE id = ?').get(rep.id).token;
  const pub = await fetch(`${base}/api/public/report/${token}/pdf`);
  assert.equal(pub.status, 200);
  assert.equal((await (await fetch(`${base}/api/public/report/${token}`)).json()).has_pdf, true);
  ids.report = rep.id;
  // Corrections happen in BuildingReports, not here.
  assert.equal((await owner.post(`/api/inspections/${rep.id}/reopen`, { reason: 'x' })).status, 409);
});

test('the same report again is a duplicate; a corrected one updates ours in place', async () => {
  await owner.post(pickup(), email(REPORT));
  await settle();
  assert.equal((await owner.get('/api/buildingreports/inbox?status=duplicate')).data.length, 1);
  await owner.post(pickup(), email({ ...REPORT, deficiencies: [REPORT.deficiencies[0]] }));
  await settle();
  const rep = (await owner.get(`/api/inspections/${ids.report}`)).data;
  assert.equal(rep.deficiency_list.length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM inspection_reports WHERE source = 'buildingreports'").get().n, 1);
});

test('a report that can’t be matched waits for the office, who files it (extinguishers move on)', async () => {
  const facts = { ...REPORT, report_number: 'BR-2002', building_id: '', building_name: 'Rosie Diner LLC', customer_name: '', address: '77 Nowhere Ln', zip: '', report_type: 'extinguishers', result: 'pass', deficiencies: [], inspection_date: '2026-11-21' };
  await owner.post(pickup(), email(facts));
  await settle();
  const waiting = (await owner.get('/api/buildingreports/inbox?status=review')).data;
  assert.equal(waiting.length, 1);
  assert.match(waiting[0].note, /No single customer or site at 77 Nowhere Ln/);
  assert.equal((await tech.post(`/api/buildingreports/inbox/${waiting[0].id}/import`, { customer_id: ids.diner })).status, 403);
  const r = await owner.post(`/api/buildingreports/inbox/${waiting[0].id}/import`, { customer_id: ids.diner, building_id: 'B-88' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.followup_call_id, null);
  const ext = (await owner.get(`/api/r/extinguishers/${ids.ext}`)).data;
  assert.equal(ext.last_annual, '2026-11-21');
  assert.equal((await owner.get(`/api/r/customers/${ids.diner}`)).data.br_building_id, 'B-88');
  assert.equal((await owner.post(`/api/buildingreports/inbox/${waiting[0].id}/import`, { customer_id: ids.diner })).status, 409, 'filed once');
  assert.equal((await owner.get(`/api/extinguishers/${ids.ext}/history`)).data[0].note, 'Annual inspection recorded in BuildingReports');
});

test('upload and the "not a report" / missing-key paths', async () => {
  assert.equal((await owner.post('/api/buildingreports/upload', { files: [{ name: 'x.png', type: 'image/png', data: 'iVBORw0KGgo=' }] })).status, 400);
  const up = await owner.post('/api/buildingreports/upload', { files: [{ name: 'menu.pdf', type: 'application/pdf', data: pdf({ is_inspection_report: false, deficiencies: [] }) }] });
  assert.equal(up.data.ids.length, 1);
  await settle();
  assert.equal(db.prepare('SELECT status FROM br_inbox WHERE id = ?').get(up.data.ids[0]).status, 'not a report');
  br.setReportExtractor(null); // the real reader, with no Claude key: the office types it in
  const up2 = await owner.post('/api/buildingreports/upload', { files: [{ name: 'r.pdf', type: 'application/pdf', data: pdf(REPORT) }] });
  await settle();
  const row = db.prepare('SELECT status, note FROM br_inbox WHERE id = ?').get(up2.data.ids[0]);
  assert.equal(row.status, 'needs review');
  assert.match(row.note, /no Claude API key/);
  br.setReportExtractor(async doc => JSON.parse(doc.data.toString('utf8').split('\n')[1]));
  assert.equal((await owner.post(`/api/buildingreports/inbox/${up2.data.ids[0]}/dismiss`)).data.ok, true);
});

test('matching rules: building ID first, address needs the ZIP to agree, name as a last resort', () => {
  assert.deepEqual(br.matchBuilding(db, { building_id: 'B-77' }), { customer_id: ids.harbor, site_id: ids.plaza, how: 'building ID' });
  assert.equal(br.matchBuilding(db, { address: '1200 Commerce St', zip: '99999' }), null);
  assert.equal(br.matchBuilding(db, { address: '9 Dock Road', zip: '62702' }).site_id, ids.warehouse);
  assert.equal(br.matchBuilding(db, { customer_name: 'Rosie’s Diner' }).customer_id, ids.diner);
  assert.equal(br.normAddr('1200 N. Commerce Street, Suite 4'), '1200 n commerce st 4');
});

test('two-way API sync: buildings out (IDs saved), inspections in, unmatched ones to review', async () => {
  const r0 = await owner.put('/api/buildingreports/settings', { connector: 'api', api_base: 'https://api.example.test', api_key: 'k-123', account: 'FIRECO' });
  assert.ok(r0.data.queued >= 2, 'turning the API on queues every building with fire work');
  assert.equal(getSettings(db).br_api_key === 'k-123', false, 'stored encrypted');
  const waiting = await owner.post('/api/buildingreports/sync');
  assert.equal(waiting.status, 409);
  assert.match(waiting.data.error, /API specification/);
  const pushed = [];
  br.setApiConnector({
    async pushBuilding(cfg, b) { assert.equal(cfg.key, 'k-123'); pushed.push(b); return { id: b.br_id || `NEW-${b.local_id}` }; },
    async fetchInspections(cfg, since) {
      assert.equal(since, '');
      return [
        { id: 'BR-3003', building_id: 'B-77', inspection_date: '2026-12-01', report_type: 'sprinkler', result: 'pass', deficiencies: [], updated_at: '2026-12-01T15:00:00Z' },
        { id: 'BR-3004', building_id: 'B-404', address: '1 Unknown Way', inspection_date: '2026-12-02', report_type: 'fire_alarm', result: 'fail', deficiencies: ['Panel trouble'], updated_at: '2026-12-02T10:00:00Z' },
      ];
    },
    async fetchPdf() { return Buffer.from('%PDF-1.4\nfake\n%%EOF'); },
  });
  const r = (await owner.post('/api/buildingreports/sync')).data;
  assert.equal(r.received, 1);
  assert.equal(r.needs_review, 1);
  assert.ok(r.sent >= 2);
  const plaza = pushed.find(b => b.site_id === ids.plaza);
  assert.equal(plaza.br_id, 'B-77');
  assert.equal(plaza.systems[0].type, 'fire alarm');
  assert.equal(plaza.address, '1200 Commerce St.');
  assert.equal(getSettings(db).br_last_pull, '2026-12-02T10:00:00Z');
  const sprinkler = db.prepare("SELECT * FROM inspection_reports WHERE external_id = 'BR-3003'").get();
  assert.equal(sprinkler.site_id, ids.plaza);
  assert.ok(sprinkler.pdf_key);
  const review = (await owner.get('/api/buildingreports/inbox?status=review')).data.find(x => x.source === 'api');
  assert.equal(review.extracted.id, 'BR-3004');
  // A change to a customer, site or system queues that building again.
  await owner.put(`/api/r/locations/${ids.warehouse}`, { site_contact: 'Sam' });
  assert.ok(db.prepare("SELECT 1 FROM br_queue WHERE entity = 'locations' AND local_id = ?").get(ids.warehouse));
  const st = (await owner.get('/api/buildingreports/status')).data;
  assert.equal(st.api_ready, true);
  assert.ok(st.log.some(l => l.direction === 'sync'));
});

test('buildings CSV for loading into BuildingReports', async () => {
  await owner.put(`/api/r/customers/${ids.harbor}`, { contact_name: '=HYPERLINK("x")' });
  const csv = await owner.get('/api/buildingreports/export.csv');
  assert.equal(csv.status, 200);
  const lines = csv.data.trim().split('\r\n');
  assert.match(lines[0], /^Covenant ID,BuildingReports building ID,/);
  assert.ok(lines.some(l => l.startsWith('site-') && l.includes('B-77') && l.includes('fire alarm — Main panel')));
  assert.ok(lines.some(l => l.startsWith(`customer-${ids.diner},B-88`) && l.includes('extinguishers (1)')));
  assert.ok(!csv.data.includes(',=HYPERLINK'), 'formulas are neutralised');
});
