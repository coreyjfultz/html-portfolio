// Signing in person on a salesperson's device, and the signed PDF copy.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-signing-'));
process.env.DATA_DIR = tmp;
process.env.SMTP_HOST = 'json';
process.env.MAIL_FROM = 'office@test.example';
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { PDFDocument } = await import('pdf-lib');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); delete process.env.SMTP_HOST; delete process.env.MAIL_FROM; });

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { cookie, 'X-Requested-With': 'SecureOps', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, type, disposition: res.headers.get('content-disposition'), data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), sales = client(), tech = client(), stranger = client();
const ids = {};
const wait = () => new Promise(r => setTimeout(r, 400));

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Covenant Test Co' });
  await owner.put('/api/settings', { company_email: 'office@test.example', company_phone: '(555) 555-0100', company_address: '1 Main St, Springfield, OH', proposal_terms: 'Monitoring is provided 24/7 by our UL-listed central station.\n\nEither party may cancel with 30 days written notice after the initial term. “Quotes” and — dashes — are fine. Emoji 🚨 are dropped.' });
  for (const [c, email, role, extra] of [[sales, 'sam@example.com', 'sales', {}], [tech, 'ted@example.com', 'technician', {}]]) {
    const r = await owner.post('/api/users', { name: email.split('@')[0], email, password: 'password123', role, ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
  ids.cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Becker Dental', type: 'commercial', email: 'dana@becker.example', contact_name: 'Dana Becker', billing_address: '9 Oak Ave', city: 'Springfield', state: 'OH', zip: '45501' })).data.id;
  const p = (await sales.post('/api/r/proposals', { customer_id: ids.cust, kind: 'monitoring agreement', title: 'Burglary & fire monitoring', monthly_amount: 39.95, monthly_description: '24/7 alarm monitoring', term_months: 36, intro: 'Monitoring of the existing panel.' })).data;
  ids.p = p.id;
  await sales.post('/api/r/proposal_items', { proposal_id: p.id, description: 'Cellular communicator', qty: 1, unit_price: 149, taxable: 0 });
  assert.equal((await owner.post(`/api/proposals/${p.id}/approval`, { decision: 'approve' })).status, 200);
});

test('"Sign in person" opens the signing screen without emailing anything', async () => {
  assert.equal((await tech.post(`/api/proposals/${ids.p}/in-person`)).status, 403, 'technicians cannot');
  const r = await sales.post(`/api/proposals/${ids.p}/in-person`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.url, /^\/sign\/[A-Za-z0-9_-]{30,}\?in_person=1&back=/);
  ids.token = r.data.url.split('/sign/')[1].split('?')[0];
  const p = (await owner.get(`/api/r/proposals/${ids.p}`)).data;
  assert.equal(p.status, 'viewed');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE subject LIKE '%ready for your signature%'").get().n, 0, 'nothing emailed');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'open for in-person signing'").get().n, 1);
});

test('an unsigned preview PDF is available to the office, not the public', async () => {
  const pdf = await owner.get(`/api/proposals/${ids.p}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.type, 'application/pdf');
  assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await stranger.get(`/api/public/proposals/${ids.token}/pdf`)).status, 404, 'no public PDF until signed');
  assert.equal((await tech.get(`/api/proposals/${ids.p}/pdf`)).status, 403);
});

test('signed on the salesperson\'s device: recorded as in person, PDF made once and emailed', async () => {
  const r = await sales.post(`/api/public/proposals/${ids.token}/sign`, { name: 'Dana Becker', title: 'Owner', email: 'dana@becker.example', image: PNG, agree: true, in_person: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const p = (await owner.get(`/api/r/proposals/${ids.p}`)).data;
  assert.equal(p.status, 'signed');
  assert.equal(p.signed_method, 'in person');
  assert.equal(p.signed_in_person_with, 'sam');
  await wait();
  const row = db.prepare('SELECT signed_pdf_key FROM proposals WHERE id = ?').get(ids.p);
  assert.ok(row.signed_pdf_key, 'PDF stored at signing');
  const mails = db.prepare("SELECT to_addr, subject, body, status FROM notifications WHERE channel = 'email' AND subject LIKE '%Signed%'").all();
  const toCustomer = mails.find(m => m.to_addr === 'dana@becker.example');
  assert.ok(toCustomer, JSON.stringify(mails));
  assert.equal(toCustomer.status, 'sent');
  assert.match(toCustomer.body, /\[Attached: monitoring-agreement-P\d+-signed\.pdf\]/);
  const office = mails.find(m => m.to_addr === 'office@test.example');
  assert.match(office.body, /in person with sam/);
  assert.match(office.body, /\[Attached: /);

  // The same file every time, for the office and for the customer's link.
  const a = await owner.get(`/api/proposals/${ids.p}/pdf`);
  const b = await stranger.get(`/api/public/proposals/${ids.token}/pdf`);
  assert.equal(b.status, 200);
  assert.match(b.disposition, /attachment; filename="monitoring-agreement-P\d+-signed\.pdf"/);
  assert.ok(a.data.equals(b.data));
  const doc = await PDFDocument.load(a.data);
  assert.match(doc.getTitle(), /Monitoring agreement P-\d+: Burglary & fire monitoring/);
  assert.match(doc.getSubject(), /Signed by Dana Becker/);
  assert.ok(doc.getPageCount() >= 1);
});

test('signed through the emailed link (no employee signed in) is recorded as a link signature', async () => {
  // Made by the owner: no approval needed.
  const p2 = (await owner.post('/api/r/proposals', { customer_id: ids.cust, kind: 'proposal', title: 'Two cameras' })).data;
  await owner.post('/api/r/proposal_items', { proposal_id: p2.id, description: 'Camera', qty: 2, unit_price: 250 });
  const sent = (await owner.post(`/api/proposals/${p2.id}/send`, { email: false })).data;
  const token = sent.url.split('/').pop();
  // Even if the page claims "in person", without an employee's sign-in it isn't.
  const r = await stranger.post(`/api/public/proposals/${token}/sign`, { name: 'Dana Becker', image: PNG, agree: true, in_person: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const p = (await owner.get(`/api/r/proposals/${p2.id}`)).data;
  assert.equal(p.signed_method, 'link');
  assert.equal(p.signed_in_person_with, null);
});

test('signed documents can\'t be reopened for in-person signing; signed PDFs are backed up', async () => {
  assert.equal((await sales.post(`/api/proposals/${ids.p}/in-person`)).status, 409);
  const { FILE_DIRS } = await import('../server/backup.js');
  assert.ok(FILE_DIRS.includes('documents'));
});
