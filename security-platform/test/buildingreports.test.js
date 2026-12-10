// BuildingReports: report pickup (email / upload, read by Claude — faked here), matching,
// filing effects, the review list, corrections, and the two-way API sync (against a fake BuildingReports API).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-br-'));
process.env.DATA_DIR = tmp;
process.env.SMTP_HOST = 'json';
delete process.env.ANTHROPIC_API_KEY;
const { openDb, getSettings, setSetting } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const br = await import('../server/buildingreports.js');
const brapi = await import('../server/brapi.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); br.setReportExtractor(null); brapi.setTransport(null); brapi.setSleep(null); fs.rmSync(tmp, { recursive: true, force: true }); });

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

test('settings: office-only, the pickup address and API password are secret', async () => {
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

test('the XML reader and how a BuildingReports inspection reads', () => {
  const doc = brapi.parseXml(`<?xml version="1.0"?><!-- c --><response success="true"><a x='1' Y="a &amp; b">A &amp; B<![CDATA[<raw>]]></a><b/><DeviceType> Smoke </DeviceType></response>`);
  const res = brapi.find(doc, 'response');
  assert.equal(res.attrs.success, 'true');
  assert.equal(brapi.child(res, 'a').text, 'A & B<raw>');
  assert.equal(brapi.child(res, 'a').attrs.y, 'a & b');
  assert.equal(brapi.txt(res, 'devicetype'), 'Smoke', 'names match without case');
  assert.equal(brapi.toXml(brapi.el('n', 'x < y & "z"')), '<n>x &lt; y &amp; &quot;z&quot;</n>');
  assert.equal(brapi.brDay('12/1/2026 1:28:32 PM'), '2026-12-01');
  assert.equal(brapi.brDay('2026-12-01 13:28:32'), '2026-12-01');
  const lights = br.fromApi('E1', { inspectionid: '9', buildingid: 'B', enddate: '2026-12-03 10:00:00', userid: 'x' },
    [{ devicetype: 'Exit sign', tested: '1', passed: '1' }, { devicetype: 'Emergency light', tested: '1', passed: '0', scannumber: '77', floor: '1', location: 'Hall', solution: 'Battery' }]);
  assert.equal(lights.report_type, 'emergency_lighting', 'SafetyScan without extinguishers is filed as emergency lighting');
  assert.equal(lights.result, 'deficiencies');
  assert.deepEqual(lights.deficiencies, [{ what: 'Emergency light failed', where: 'Hall, floor 1', note: 'Battery', scan: '77' }]);
  assert.equal(lights.devices_tested, 2);
  assert.equal(br.fromApi('F1', { inspectionid: '1', statusflag: 'GREEN', enddate: '2026-12-03' }).result, 'pass', 'no device list: the status flag decides');
  assert.equal(br.fromApi('F1', { inspectionid: '1', statusflag: 'BLUE', enddate: '2026-12-03' }).result, null, 'unknown: a person decides');
});

// A fake BuildingReports API, answering the way their specification describes.
function fakeBr(lakeside) {
  const st = { sid: '', logins: 0, calls: [], expireNext: false, edits: [], fixed: [], password: 'br-pass' };
  const ok = inner => ({ status: 200, text: `<?xml version="1.0" encoding="UTF-8"?><response success="true"><responsedetail><error>200 OK</error><errormessage/><count>0</count></responsedetail>${inner}</response>` });
  const fail = (code, msg = '') => ({ status: 200, text: `<response success="false"><responsedetail><error>${code}</error><errormessage>${msg}</errormessage><count>0</count></responsedetail></response>` });
  st.buildings = {
    'B-77': { name: 'Harbor Plaza', address: '1200 Commerce Street', city: 'Springfield', state: 'IL', zip: '62701', identifier: '', phone: '' },
    'B-88': { name: 'Rosies', address: '5 Main St', city: 'Shelbyville', state: '', zip: '62565', identifier: `customer-${ids.diner}`, phone: '(555) 0101' },
    'B-90': { name: 'Harbor Warehouse', address: '9 Dock Road', city: 'Springfield', state: 'IL', zip: '62702', identifier: `site-${ids.warehouse}`, phone: '' },
    'B-91': { name: 'Somewhere else', address: '1 Far Away Rd', city: 'Elsewhere', state: 'NY', zip: '10001', identifier: 'OTHER-5', phone: '' },
    'B-93': { name: 'Lakeside School', address: '40 Lake Avenue', city: 'Springfield', state: 'IL', zip: '62703', identifier: '', phone: '' },
  };
  const dev = (scan, type, passed, extra = '') => `<device><ScanNumber>${scan}</ScanNumber><DeviceType>${type}</DeviceType><Tested>1</Tested><Passed>${passed}</Passed>${extra}</device>`;
  st.inspections = {
    F1: [
      { inspectionid: '5001', buildingid: 'B-77', buildingname: 'Harbor Plaza', accountname: 'Harbor', userid: 'dana', startdate: '12/01/2026 8:00:00 AM', enddate: '12/01/2026 11:30:00 AM', synchronizeddate: '12/01/2026 11:45:00 AM', statusflag: 'RED' },
      { inspectionid: '5002', buildingid: 'B-404', buildingname: 'Mystery Tower', accountname: 'Nobody', userid: 'dana', startdate: '12/02/2026 9:00:00 AM', enddate: '12/02/2026 10:00:00 AM', synchronizeddate: '12/02/2026 10:05:00 AM', statusflag: 'GREEN' },
      { inspectionid: '5003', buildingid: 'B-77', buildingname: 'Harbor Plaza', accountname: 'Harbor', userid: 'dana', startdate: '12/03/2026 9:00:00 AM', enddate: '', synchronizeddate: '12/03/2026 9:30:00 AM', statusflag: 'YELLOW' },
    ],
    P1: [{ inspectionid: '6001', buildingid: 'B-93', buildingname: 'Lakeside School', accountname: 'Lakeside', userid: 'dana', startdate: '2026-12-02 13:00:00', enddate: '2026-12-02 14:00:00', synchronizeddate: '2026-12-02 14:10:00', statusflag: 'GREEN' }],
  };
  st.devices = {
    5001: dev('00112200', 'Smoke Detector', 1) + dev('00112233', 'Pull Station', 0, '<Floor>2</Floor><Location>Stair B</Location><Comment>Broken glass</Comment><Solution>Replace</Solution>'),
    5002: dev('9', 'Smoke Detector', 1),
    6001: dev('R1', 'Riser', 1),
  };
  const x = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  brapi.setTransport(async (url, body) => {
    const u = new URL(url);
    const a = u.searchParams.get('a');
    const p = Object.fromEntries(new URLSearchParams(body));
    const sid = /;jsessionid=([^/?]+)/.exec(u.pathname)?.[1] || null;
    st.calls.push({ a, p, sid, url });
    assert.equal(u.origin + u.pathname.replace(/\/;jsessionid=.*/, ''), 'https://api.example.test/api');
    if (a === 'login') {
      assert.equal(sid, null);
      if (p.userid !== 'covenant-api' || p.password !== st.password) return fail('401 Invalid Login', 'Invalid user ID or password');
      st.sid = `SID${++st.logins}`;
      return ok(`<jsessionid>${st.sid}</jsessionid>`);
    }
    if (st.expireNext || sid !== st.sid) { st.expireNext = false; st.sid = 'gone'; return fail('402 Invalid Session'); }
    if (a === 'buildingList') return ok(`<buildinglist>${Object.entries(st.buildings).map(([id, b]) => `<building><buildingid>${id}</buildingid><accountid>1</accountid><accountname>Acct</accountname><name>${x(b.name)}</name><identifier>${x(b.identifier)}</identifier><address>${x(b.address)}</address><address2/><city>${x(b.city)}</city><state>${x(b.state)}</state><zipcode>${b.zip}</zipcode><country>USA</country></building>`).join('')}</buildinglist>`);
    if (a === 'buildingInfo') {
      const b = st.buildings[p.buildingid];
      if (!b) return fail('404 Not Found', 'No such building');
      return ok(`<building><buildingid>${p.buildingid}</buildingid><accountid>1</accountid><occupancytype>Business</occupancytype><name>${x(b.name)}</name><identifier>${x(b.identifier)}</identifier><voicephone>${x(b.phone)}</voicephone><timezone/><address>${x(b.address)}</address><address2/><city>${x(b.city)}</city><state>${x(b.state)}</state><zipcode>${b.zip}</zipcode><contact><firstname>Pat</firstname><lastname>Lee</lastname></contact><notes><general>Gate code 1234 &amp; ring twice</general></notes></building>`);
    }
    if (a === 'buildingEdit') {
      const b = brapi.find(brapi.parseXml(p.xml), 'building');
      st.edits.push({ id: p.buildingid, name: p.name, xml: p.xml, b });
      Object.assign(st.buildings[p.buildingid], { identifier: brapi.txt(b, 'identifier'), address: brapi.txt(b, 'address'), phone: brapi.txt(b, 'voicephone'), zip: brapi.txt(b, 'zipcode') });
      return ok('<account><accountid>1</accountid></account>');
    }
    if (a === 'inspectionList') {
      assert.match(p.datefrom, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      return ok(`<inspectionlist>${(st.inspections[p.appid] || []).map(i => `<inspection>${Object.entries(i).map(([k, v]) => `<${k}>${x(v)}</${k}>`).join('')}</inspection>`).join('')}</inspectionlist>`);
    }
    if (a === 'deviceList') return ok(`<devicelist>${st.devices[p.inspid] || ''}</devicelist>`);
    if (a === 'userInfo') return ok(`<user><userid>${p.userid}</userid><firstname>Dana</firstname><lastname>Inspector</lastname></user>`);
    if (a === 'shareTokenInspectionSave') return ok(`<sharetokeninspection><id>1</id><appid>${p.appid}</appid><inspectionid>${p.inspectionid}</inspectionid><sharetoken><id>2</id><token>tok-${p.inspectionid}</token><requireslogin>${p.requireslogin}</requireslogin><enabled>true</enabled></sharetoken></sharetokeninspection>`);
    if (a === 'markDevicesAsFixed') { st.fixed.push(p); return ok('<devicelist><device><scannumber>00112233</scannumber></device></devicelist>'); }
    return fail('400 Bad Request', `unknown call ${a}`);
  });
  return st;
}

test('BuildingReports API: log in, link buildings, bring inspections in with every device, details out, repairs marked fixed', async () => {
  brapi.setSleep(async () => {});
  brapi.resetAllowance();
  ids.lakeside = (await owner.post('/api/r/customers', { name: 'Lakeside School', type: 'commercial', phone: '555-0144', service_address: '40 Lake Ave', service_city: 'Springfield', service_zip: '62703' })).data.id;
  ids.riser = (await owner.post('/api/r/fire_systems', { customer_id: ids.lakeside, system_type: 'sprinkler', location: 'Riser room' })).data.id;
  const fake = fakeBr();

  // Settings: user ID + password (stored encrypted), apps, link template.
  assert.equal((await owner.put('/api/buildingreports/settings', { report_link: 'http://x/{token}' })).status, 400);
  const r0 = await owner.put('/api/buildingreports/settings', { connector: 'api', api_base: 'https://api.example.test/api', account: 'covenant-api', api_key: 'wrong', apps: ['F1', 'P1', 'S1', 'E1', 'ZZ'], report_link: 'https://reports.example.test/share/{token}' });
  assert.ok(r0.data.queued >= 2, 'turning the API on queues every building with fire work');
  assert.notEqual(getSettings(db).br_api_key, 'wrong', 'stored encrypted');
  assert.equal(getSettings(db).br_apps, 'F1,P1,S1,E1');
  const bad = await owner.post('/api/buildingreports/test');
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /login failed — check the API user ID and password/);
  await owner.put('/api/buildingreports/settings', { api_key: 'br-pass' });
  assert.equal((await owner.post('/api/buildingreports/test')).data.ok, true);
  assert.equal((await tech.post('/api/buildingreports/sync')).status, 403);

  // First sync.
  fake.calls.length = 0;
  const r = await br.syncNow(db);
  assert.equal(fake.calls.filter(c => c.a === 'login').length, 0, 'the session from the test is reused');
  assert.equal(r.linked, 2, 'one by the Covenant ID on their record, one by address');
  assert.equal((await owner.get(`/api/r/locations/${ids.warehouse}`)).data.br_building_id, 'B-90');
  assert.equal((await owner.get(`/api/r/customers/${ids.lakeside}`)).data.br_building_id, 'B-93');
  assert.equal(r.received, 2);
  assert.equal(r.needs_review, 1);
  assert.equal(fake.calls.filter(c => c.a === 'inspectionList').length, 4, 'one check per app');
  assert.ok(!fake.calls.some(c => c.a === 'deviceList' && c.p.inspid === '5003'), 'an inspection still in progress waits');
  assert.equal(fake.calls.filter(c => c.a === 'userInfo').length, 1, 'each inspector looked up once');

  const fa = db.prepare("SELECT * FROM inspection_reports WHERE external_id = 'F1-5001'").get();
  assert.equal(fa.site_id, ids.plaza);
  assert.equal(fa.fire_system_id, ids.alarm);
  assert.equal(fa.result, 'deficiencies');
  assert.equal(fa.inspection_date, '2026-12-01');
  assert.equal(fa.inspector_name, 'Dana Inspector');
  assert.match(fa.notes, /2 devices tested, 1 failed/);
  assert.deepEqual(JSON.parse(fa.external_deficiencies), [{ what: 'Pull Station failed', where: 'Stair B, floor 2', note: 'Broken glass — Replace', scan: '00112233' }]);
  assert.equal(fa.external_url, 'https://reports.example.test/share/tok-5001');
  assert.deepEqual(JSON.parse(fa.external_meta), { app: 'F1', inspection_id: '5001', building_id: 'B-77' });
  assert.ok(fa.followup_call_id);
  assert.equal((await owner.get(`/api/r/fire_systems/${ids.alarm}`)).data.last_inspection, '2026-12-01');
  const sp = db.prepare("SELECT * FROM inspection_reports WHERE external_id = 'P1-6001'").get();
  assert.equal(sp.customer_id, ids.lakeside);
  assert.equal(sp.result, 'pass');
  assert.equal(sp.followup_call_id, null);
  assert.equal((await owner.get(`/api/r/fire_systems/${ids.riser}`)).data.last_inspection, '2026-12-02');
  const review = (await owner.get('/api/buildingreports/inbox?status=review')).data.filter(x => x.source === 'api');
  assert.equal(review.length, 1);
  assert.equal(review[0].extracted.id, 'F1-5002');
  assert.equal(review[0].extracted.address, undefined);

  // Details out: address, phone and our ID written on their building; their name, contact and notes kept.
  const plaza = fake.edits.find(e => e.id === 'B-77');
  assert.ok(plaza, 'plaza updated in BuildingReports');
  assert.equal(plaza.name, 'Harbor Plaza');
  assert.equal(brapi.txt(plaza.b, 'name'), 'Harbor Plaza');
  assert.equal(brapi.txt(plaza.b, 'identifier'), `site-${ids.plaza}`);
  assert.equal(brapi.txt(plaza.b, 'address'), '1200 Commerce St.');
  assert.equal(brapi.txt(plaza.b, 'voicephone'), '555-0100');
  assert.match(plaza.xml, /<contact><firstname>Pat<\/firstname><lastname>Lee<\/lastname><\/contact>/);
  assert.match(plaza.xml, /Gate code 1234 &amp; ring twice/);
  assert.equal(brapi.txt(fake.edits.find(e => e.id === 'B-93').b, 'identifier'), `customer-${ids.lakeside}`);
  assert.ok(!fake.edits.some(e => e.id === 'B-91'), 'a building that isn’t ours is left alone');
  assert.equal(fake.edits.filter(e => e.id === 'B-88').length, 0, 'nothing changed: no edit sent');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM br_queue').get().n, 0);

  const st = (await owner.get('/api/buildingreports/status')).data;
  assert.equal(st.their_unlinked, 1, 'B-91 isn’t one of ours');
  assert.equal(st.problem, null);
  assert.ok(st.poll_every >= 60, 'four apps: one check an hour at most');

  // The follow-up job is done → the failed device is marked fixed in BuildingReports (the session had expired: log in again once).
  const done = await owner.put(`/api/r/service_calls/${fa.followup_call_id}`, { status: 'completed', labor_hours: 1, resolution: 'Replaced pull station', override_reason: 'test' });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM br_fixes').get().n, 1);
  fake.expireNext = true;
  fake.calls.length = 0;
  const r2 = await br.syncNow(db);
  assert.equal(r2.fixed, 1);
  assert.ok(r2.next_check_minutes > 0, 'not time to check for inspections again yet');
  assert.equal(fake.calls.filter(c => c.a === 'inspectionList').length, 0);
  assert.equal(fake.calls.filter(c => c.a === 'login').length, 1);
  const fix = fake.fixed[0];
  assert.equal(fix.inspectionid, '5001');
  assert.equal(fix.buildingid, 'B-77');
  assert.match(fix.xml, /^<appid>F1<\/appid><buildingid>B-77<\/buildingid><inspectionid>5001<\/inspectionid><userid\/><devicelist><device><scannumber>00112233<\/scannumber><servicedate>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}<\/servicedate><\/device><\/devicelist>$/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM br_fixes').get().n, 0);

  // Next check: already-filed inspections are skipped without asking for their devices; a corrected one updates ours.
  fake.inspections.P1[0].synchronizeddate = '2026-12-04 08:00:00';
  fake.devices[6001] = `<device><ScanNumber>R1</ScanNumber><DeviceType>Riser</DeviceType><Tested>1</Tested><Passed>0</Passed></device>`;
  setSetting(db, 'br_last_poll', '');
  fake.calls.length = 0;
  const r3 = await br.syncNow(db);
  assert.equal(r3.updated, 1);
  assert.deepEqual(fake.calls.filter(c => c.a === 'deviceList').map(c => c.p.inspid), ['6001']);
  assert.equal(db.prepare("SELECT result FROM inspection_reports WHERE external_id = 'P1-6001'").get().result, 'deficiencies');

  // The office files the unmatched one by hand; its devices stay linked.
  const filed = await owner.post(`/api/buildingreports/inbox/${review[0].id}/import`, { customer_id: ids.lakeside, deficiencies: [] });
  assert.equal(filed.status, 200, JSON.stringify(filed.data));
  assert.deepEqual(JSON.parse(db.prepare('SELECT external_meta FROM inspection_reports WHERE id = ?').get(filed.data.id).external_meta).inspection_id, '5002');

  // Sync now from the screen runs in the background.
  setSetting(db, 'br_last_poll', String(Date.now()));
  const bg = await owner.post('/api/buildingreports/sync');
  assert.equal(bg.data.started, true);
  await br.syncNow(db);
  assert.ok((await owner.get('/api/buildingreports/status')).data.log.some(l => l.direction === 'sync' && /inspections? in/.test(l.summary)));
});

test('BuildingReports’ hourly allowance: requests stop at 200 and the rest wait', async () => {
  brapi.resetAllowance();
  const c = brapi.brClient({ base: 'https://api.example.test/api', userid: 'covenant-api', password: 'br-pass' });
  await c.login();
  for (let i = 1; i < 200; i++) await c.call('userInfo', { userid: 'u' });
  await assert.rejects(c.call('userInfo', { userid: 'u' }), brapi.BudgetSpent);
  brapi.resetAllowance();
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
