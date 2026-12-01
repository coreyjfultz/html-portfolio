// Sales workflow: phone required, estimate approval, purchase orders, lead assignment and
// notification, signed → needs scheduling, and the reporting agency on inspection reports.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-salesflow-'));
process.env.DATA_DIR = tmp;
Object.assign(process.env, { SMTP_HOST: 'json', MAIL_FROM: 'office@test.example' });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { notifyIdle } = await import('../server/notify.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); for (const k of ['SMTP_HOST', 'MAIL_FROM']) delete process.env[k]; fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const headers = { cookie, 'X-Requested-With': 'SecureOps' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const buf = Buffer.from(await res.arrayBuffer());
    let data = null; try { data = JSON.parse(buf.toString()); } catch { data = buf; }
    return { status: res.status, data, type: res.headers.get('content-type') };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), admin = client(), sales = client(), sales2 = client(), tech = client();
const ids = {};
const mailsTo = to => db.prepare("SELECT subject, body FROM notifications WHERE channel = 'email' AND to_addr = ?").all(to);

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Sales Co' });
  await owner.put('/api/settings', { company_email: 'office@example.com' });
  ids.techId = (await owner.post('/api/r/technicians', { name: 'Ted Tech' })).data.id;
  for (const [c, name, email, role, extra] of [[admin, 'Andy Admin', 'admin@example.com', 'admin'], [sales, 'Sally Sales', 'sally@example.com', 'sales'], [sales2, 'Sid Sales', 'sid@example.com', 'sales'], [tech, 'Ted Tech', 'ted@example.com', 'technician', { technician_id: ids.techId }]]) {
    assert.equal((await owner.post('/api/users', { name, email, password: 'password123', role, ...extra })).status, 200);
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
  ids.sally = db.prepare("SELECT id FROM users WHERE email = 'sally@example.com'").get().id;
  ids.sid = db.prepare("SELECT id FROM users WHERE email = 'sid@example.com'").get().id;
});

test('customers need a phone number; email is optional', async () => {
  const r = await owner.post('/api/r/customers', { name: 'No Phone Co', type: 'commercial', status: 'active', stage: 'active' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /Phone/);
  const ok = await owner.post('/api/r/customers', { name: 'Phone Only', type: 'residential', phone: '555-0101', status: 'active', stage: 'active' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await owner.put(`/api/r/customers/${ok.data.id}`, { phone: '' })).status, 400, 'can’t blank it later either');
  ids.cust = ok.data.id;
});

test('a new lead tells everyone in sales; assigning one tells that salesperson; round robin takes turns', async () => {
  const lead = (await owner.post('/api/r/customers', { name: 'Lead Larry', type: 'residential', phone: '555-0102', stage: 'lead', status: 'prospect', notes: 'Wants cameras' })).data;
  await notifyIdle();
  assert.ok(mailsTo('sally@example.com').some(m => /New lead: Lead Larry/.test(m.subject)));
  assert.ok(mailsTo('sid@example.com').some(m => /New lead: Lead Larry/.test(m.subject)));
  assert.equal(mailsTo('owner@example.com').filter(m => /New lead/.test(m.subject)).length, 0, 'only sales');
  await owner.put(`/api/r/customers/${lead.id}`, { salesperson_id: ids.sid });
  await notifyIdle();
  assert.ok(mailsTo('sid@example.com').some(m => /assigned to you: Lead Larry/.test(m.subject)));

  await owner.put('/api/settings', { lead_assign: 'round_robin' });
  const a = (await owner.post('/api/r/customers', { name: 'RR One', type: 'residential', phone: '555-0103', stage: 'lead' })).data;
  const b = (await owner.post('/api/r/customers', { name: 'RR Two', type: 'residential', phone: '555-0104', stage: 'lead' })).data;
  const c = (await owner.post('/api/r/customers', { name: 'RR Three', type: 'residential', phone: '555-0105', stage: 'lead' })).data;
  assert.deepEqual([a.salesperson_id, b.salesperson_id, c.salesperson_id], [ids.sally, ids.sid, ids.sally]);
  await notifyIdle();
  assert.ok(mailsTo('sid@example.com').some(m => /New lead assigned to you: RR Two/.test(m.subject)));
  assert.ok(!mailsTo('sid@example.com').some(m => /RR One/.test(m.subject)), 'only the assigned salesperson');
  await owner.put('/api/settings', { lead_assign: 'manual' });
});

test('estimates from sales wait for the owner; changes send them back; owners’ own don’t need approval', async () => {
  const p = (await sales.post('/api/r/proposals', { customer_id: ids.cust, kind: 'installation agreement', title: 'Fire panel upgrade' })).data;
  assert.equal(p.approval_status, 'needs approval');
  await sales.post('/api/r/proposal_items', { proposal_id: p.id, description: 'Addressable panel', qty: 1, unit_price: 2400 });
  assert.equal((await sales.post(`/api/proposals/${p.id}/send`, { email: false })).status, 409);
  assert.equal((await sales.post(`/api/proposals/${p.id}/in-person`)).status, 409);
  assert.ok(db.prepare("SELECT 1 FROM alerts WHERE kind = 'proposal_approval'").get(), 'the owner is alerted');
  const dash = (await owner.get('/api/dashboard')).data;
  assert.ok(dash.estimatesToApprove.some(x => x.id === p.id));
  assert.equal((await sales.get('/api/dashboard')).data.estimatesToApprove.length, 0);

  // Only the owner approves (by default) — not admin, not sales.
  assert.equal((await admin.post(`/api/proposals/${p.id}/approval`, { decision: 'approve' })).status, 403);
  assert.equal((await sales.post(`/api/proposals/${p.id}/approval`, { decision: 'approve' })).status, 403);
  assert.equal((await owner.post(`/api/proposals/${p.id}/approval`, { decision: 'changes' })).status, 400, 'say what to change');
  assert.equal((await owner.post(`/api/proposals/${p.id}/approval`, { decision: 'changes', note: 'Add the monitoring fee' })).status, 200);
  await notifyIdle();
  assert.ok(mailsTo('sally@example.com').some(m => /Changes needed/.test(m.subject) && /Add the monitoring fee/.test(m.body)));
  assert.equal((await sales.post(`/api/proposals/${p.id}/send`, { email: false })).status, 409);
  await sales.put(`/api/r/proposals/${p.id}`, { monthly_amount: 45 });
  assert.equal((await sales.post(`/api/proposals/${p.id}/resubmit`)).status, 200);
  assert.equal((await owner.post(`/api/proposals/${p.id}/approval`, { decision: 'approve' })).status, 200);
  await notifyIdle();
  assert.ok(mailsTo('sally@example.com').some(m => /Approved: P-/.test(m.subject)));

  // A price change after approval goes back to the owner.
  await sales.post('/api/r/proposal_items', { proposal_id: p.id, description: 'Programming', qty: 4, unit_price: 95 });
  assert.equal(db.prepare('SELECT approval_status FROM proposals WHERE id = ?').get(p.id).approval_status, 'needs approval');
  await owner.post(`/api/proposals/${p.id}/approval`, { decision: 'approve' });
  ids.p = p.id;

  const mine = (await owner.post('/api/r/proposals', { customer_id: ids.cust, title: 'Owner quote' })).data;
  assert.equal(mine.approval_status, null);
  // Admins can be approvers too, if the company wants.
  await owner.put('/api/settings', { proposal_approvers: 'owner,admin' });
  const p2 = (await sales.post('/api/r/proposals', { customer_id: ids.cust, title: 'Second' })).data;
  assert.equal((await admin.post(`/api/proposals/${p2.id}/approval`, { decision: 'approve' })).status, 200);
  await owner.put('/api/settings', { proposal_approval: '0' });
  assert.equal((await sales.post('/api/r/proposals', { customer_id: ids.cust, title: 'No approval' })).data.approval_status, null);
  await owner.put('/api/settings', { proposal_approval: '1', proposal_approvers: 'owner' });
});

test('purchase order: number and document on the proposal, carried to the install job and invoices, searchable', async () => {
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n% purchase order\n').toString('base64');
  assert.equal((await sales.post(`/api/proposals/${ids.p}/po`, { data: 'data:text/plain;base64,aGVsbG8=', name: 'x.txt' })).status, 400);
  assert.equal((await sales.post(`/api/proposals/${ids.p}/po`, { po_number: 'PO-7781', data: pdf, name: 'PO 7781.pdf' })).status, 200);
  const file = await sales.get(`/api/proposals/${ids.p}/po`);
  assert.equal(file.status, 200);
  assert.equal(file.type, 'application/pdf');
  assert.equal((await tech.get(`/api/proposals/${ids.p}/po`)).status, 403);

  const send = await sales.post(`/api/proposals/${ids.p}/send`, { email: false });
  assert.equal(send.status, 200, JSON.stringify(send.data));
  const token = send.data.url.split('/').pop();
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const signed = await client().post(`/api/public/proposals/${token}/sign`, { name: 'Pat Customer', image: PNG, agree: true });
  assert.equal(signed.status, 200, JSON.stringify(signed.data));
  const p = (await owner.get(`/api/r/proposals/${ids.p}`)).data;
  const job = (await owner.get(`/api/r/service_calls/${p.service_call_id}`)).data;
  assert.equal(job.po_number, 'PO-7781');
  assert.equal(job.proposal_id, ids.p);
  // The office hears about it and the job is on "Needs scheduling".
  assert.ok(db.prepare("SELECT 1 FROM alerts WHERE kind = 'proposal_signed' AND title LIKE '%schedule the install%'").get());
  const dash = (await owner.get('/api/dashboard')).data;
  const row = dash.toSchedule.find(x => x.id === job.id);
  assert.ok(row, 'needs scheduling');
  assert.equal(row.proposal_number, p.number);
  assert.equal(row.po_number, 'PO-7781');
  // Job → invoice keeps the PO; parts lines remember the product.
  ids.item = (await owner.post('/api/r/inventory_items', { name: 'Smoke detector', sku: 'SD-1', unit_price: 60, unit_cost: 22 })).data.id;
  db.prepare('INSERT INTO service_call_parts (service_call_id, item_id, qty, unit_price) VALUES (?,?,?,?)').run(job.id, ids.item, 3, 60);
  await owner.put(`/api/r/service_calls/${job.id}`, { status: 'completed', labor_hours: 2, labor_rate: 95, signature_waived: 1 });
  const inv = await owner.post(`/api/service_calls/${job.id}/invoice`);
  assert.equal(inv.status, 200, JSON.stringify(inv.data));
  assert.equal((await owner.get(`/api/r/invoices/${inv.data.id}`)).data.po_number, 'PO-7781');
  assert.equal(db.prepare('SELECT item_id FROM invoice_items WHERE invoice_id = ? AND description LIKE ?').get(inv.data.id, 'Smoke%').item_id, ids.item);
  // Find it all by the PO number
  for (const r of ['proposals', 'service_calls', 'invoices']) assert.ok((await owner.get(`/api/r/${r}?q=PO-7781`)).data.length >= 1, r);
});

test('the reporting agency on the site (or customer) is where inspection reports go by default', async () => {
  await owner.put(`/api/r/customers/${ids.cust}`, { report_agency: 'County Fire Marshal', report_agency_email: 'marshal@county.example' });
  const site = (await owner.post('/api/r/locations', { customer_id: ids.cust, name: 'Plant 2', report_agency: 'Compliance Engine', report_agency_email: 'reports@compliance.example' })).data;
  const a = (await owner.post('/api/inspections', { customer_id: ids.cust, report_type: 'extinguishers' })).data;
  const ra = (await owner.get(`/api/inspections/${a.id}`)).data;
  assert.equal(ra.ahj, 'County Fire Marshal');
  assert.equal(ra.ahj_email, 'marshal@county.example');
  const b = (await owner.post('/api/inspections', { customer_id: ids.cust, report_type: 'extinguishers', site_id: site.id })).data;
  const rb = (await owner.get(`/api/inspections/${b.id}`)).data;
  assert.equal(rb.ahj, 'Compliance Engine');
  assert.equal(rb.ahj_email, 'reports@compliance.example');
});
