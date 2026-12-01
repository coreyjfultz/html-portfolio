// Subscriptions, product sales history, equipment search, duplicate customers and merge,
// the agreement audit, customer training on installs, email opens, and QuickBooks duplicate safety.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-office-'));
process.env.DATA_DIR = tmp;
// A pretend QuickBooks with a few customers and one invoice number already used.
const QBO_CUSTOMERS = [
  { Id: '10', DisplayName: 'John Smith', PrimaryEmailAddr: { Address: 'jsmith@example.com' }, Active: true },
  { Id: '11', DisplayName: 'Harbor Dental LLC', PrimaryPhone: { FreeFormNumber: '(555) 300-1000' }, Active: true },
  { Id: '12', DisplayName: 'Harbor Dental, LLC', Active: true },
  { Id: '13', DisplayName: 'Pat Jones', PrimaryEmailAddr: { Address: 'pat@example.com' }, Active: true },
];
let nextId = 500;
const posted = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', c => { b += c; });
  req.on('end', () => {
    const send = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x');
    const q = u.searchParams.get('query') || '';
    if (u.pathname.endsWith('/query')) {
      const exact = /from Customer where DisplayName = '(.*)'$/.exec(q);
      if (exact) return send({ QueryResponse: { Customer: QBO_CUSTOMERS.filter(c => c.DisplayName === exact[1].replace(/\\'/g, "'")) } });
      if (/from Customer/.test(q)) return send({ QueryResponse: { Customer: /startposition 1 /.test(q) ? QBO_CUSTOMERS : [] } });
      const dn = /from Invoice where DocNumber = '(.*)'/.exec(q);
      if (dn) return send({ QueryResponse: dn[1] === '7001' ? { Invoice: [{ Id: '900', CustomerRef: { value: '99' }, TotalAmt: 50 }] } : {} });
      if (/select DocNumber from Invoice/.test(q)) return send({ QueryResponse: /startposition 1 /.test(q) ? { Invoice: [{ DocNumber: '7001' }, { DocNumber: '6990' }, { DocNumber: 'WH-1' }] } : {} });
      return send({ QueryResponse: {} });
    }
    if (/\/customer$/.test(u.pathname)) { const body = JSON.parse(b); posted.push({ kind: 'customer', body }); return send({ Customer: { Id: String(nextId++), SyncToken: '0', DisplayName: body.DisplayName } }); }
    if (/\/invoice$/.test(u.pathname)) { posted.push({ kind: 'invoice', body: JSON.parse(b) }); return send({ Invoice: { Id: String(nextId++), SyncToken: '0' } }); }
    send({});
  });
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
Object.assign(process.env, { QBO_API_BASE: `http://127.0.0.1:${fake.address().port}`, QBO_SYNC_DELAY_MS: '100000', SMTP_HOST: 'json', MAIL_FROM: 'office@test.example' });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { encrypt } = await import('../server/security.js');
const { notifyIdle, sendEmail } = await import('../server/notify.js');
const { syncAll } = await import('../server/quickbooks.js');
const { normName, forgetQboCustomers } = await import('../server/qbodupes.js');
const { todayLocal } = await import('../server/resources.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); for (const k of ['QBO_API_BASE', 'QBO_SYNC_DELAY_MS', 'SMTP_HOST', 'MAIL_FROM']) delete process.env[k]; fs.rmSync(tmp, { recursive: true, force: true }); });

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
const owner = client(), sales = client(), tech = client(), acct = client();
const ids = {};
const month = todayLocal().slice(0, 7);

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Office Co' });
  await owner.put('/api/settings', { company_email: 'office@example.com', public_url: 'https://app.example.com', require_photos: '0', require_signature: '0', require_parts: '0' });
  ids.tech = (await owner.post('/api/r/technicians', { name: 'Ted Tech' })).data.id;
  for (const [c, name, email, role, extra] of [[sales, 'Sally Sales', 'sally@example.com', 'sales'], [tech, 'Ted Tech', 'ted@example.com', 'technician', { technician_id: ids.tech }], [acct, 'Ann Accounts', 'ann@example.com', 'accounting']]) {
    assert.equal((await owner.post('/api/users', { name, email, password: 'password123', role, ...extra })).status, 200);
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
  const mk = async b => (await owner.post('/api/r/customers', { type: 'residential', status: 'active', stage: 'active', ...b })).data.id;
  ids.a = await mk({ name: 'Smith, John', phone: '555-200-1000', email: 'jsmith@example.com', billing_address: '12 Oak Street', zip: '45501' });
  ids.b = await mk({ name: 'John Smith', phone: '(555) 200-1000', billing_address: '12 Oak St', zip: '45501', city: 'Springfield', notes: 'Gate code at office' });
  ids.c = await mk({ name: 'Harbor Dental', type: 'commercial', phone: '555-300-1000' });
  ids.d = await mk({ name: 'Johnny Jones', phone: '555-400-1000', email: 'pat@example.com' });
  ids.site = (await owner.post('/api/r/locations', { customer_id: ids.c, name: 'Main office', address: '1 Harbor Way', city: 'Springfield' })).data.id;
});

test('subscriptions: totals, last / this / next month, bulk days in advance', async () => {
  const rc = async b => (await owner.post('/api/r/recurring_charges', { start_month: month, ...b })).data;
  const m = await rc({ customer_id: ids.c, site_id: ids.site, description: 'Fire monitoring', products: 'Monthly Fire Monitoring', amount: 45, frequency: 'monthly', system_type: 'fire alarm' });
  await rc({ customer_id: ids.a, description: 'Alarm monitoring', products: 'Monitoring Indiana, Remote Access', amount: 30, frequency: 'quarterly', system_type: 'alarm' });
  await rc({ customer_id: ids.d, description: 'Cloud video', amount: 20, frequency: 'annual', system_type: 'camera' });
  const old = await rc({ customer_id: ids.d, description: 'Old plan', amount: 10, frequency: 'monthly', active: 0, cancel_date: '2025-01-31' });
  const d = (await acct.get('/api/subscriptions')).data;
  assert.equal(d.summary.live, 3);
  assert.equal(d.summary.rmr, 95);
  assert.equal(d.summary.annual, 1140);
  assert.equal(d.summary.average, 31.67);
  assert.equal(d.summary.this.amount, 45 + 90 + 240, 'all three bill this month (quarterly ×3, annual ×12)');
  assert.equal(d.summary.this.quarterly.count, 1);
  assert.equal(d.summary.next_month.amount, 45, 'only the monthly one next month');
  assert.equal(d.rows.find(r => r.id === old.id).status, 'canceled');
  assert.equal(d.rows.find(r => r.id === m.id).site_name, 'Main office');
  assert.equal((await tech.get('/api/subscriptions')).status, 403);
  assert.equal((await sales.post('/api/subscriptions/bulk', { ids: [m.id], days_in_advance: 5 })).status, 403);
  assert.equal((await acct.post('/api/subscriptions/bulk', { ids: d.rows.map(r => r.id), days_in_advance: 15 })).data.updated, 4);
  assert.equal(db.prepare('SELECT days_in_advance FROM recurring_charges WHERE id = ?').get(m.id).days_in_advance, 15);
});

test('product history: every invoice a product was sold on (linked lines, and older lines by SKU)', async () => {
  ids.item = (await owner.post('/api/r/inventory_items', { name: 'Smoke detector', sku: 'SD-200', unit_price: 60 })).data.id;
  const inv = (await owner.post('/api/r/invoices', { customer_id: ids.c, status: 'sent' })).data;
  await owner.post('/api/r/invoice_items', { invoice_id: inv.id, item_id: ids.item, description: 'Smoke detector', qty: 4, unit_price: 60 });
  const inv2 = (await owner.post('/api/r/invoices', { customer_id: ids.a, status: 'sent' })).data;
  await owner.post('/api/r/invoice_items', { invoice_id: inv2.id, description: 'Replace smoke detector SD-200 in hallway', qty: 1, unit_price: 75 });
  await owner.post('/api/r/invoice_items', { invoice_id: inv2.id, description: 'Labor', qty: 1, unit_price: 95 });
  const s = (await owner.get(`/api/inventory/${ids.item}/sales`)).data;
  assert.equal(s.invoices.length, 2);
  assert.equal(s.totals.qty, 5);
  assert.equal(s.totals.amount, 315);
  assert.equal(s.totals.customers, 2);
});

test('find equipment: customers with Alarm.com or an Alula communicator', async () => {
  await owner.post('/api/r/alarm_systems', { customer_id: ids.a, panel_brand: 'Honeywell', panel_model: 'Vista 20P', communicator_brand: 'Alarm.com' });
  await owner.post('/api/r/alarm_systems', { customer_id: ids.c, panel_brand: 'DSC', panel_model: 'Neo', communicator_brand: 'Alula Connect+', master_code: '1234' });
  const r = (await sales.get('/api/equipment-search?q=alarm.com')).data;
  assert.deepEqual(r.map(x => x.customer_id), [ids.a]);
  assert.equal(r[0].hits[0].value, 'Alarm.com');
  assert.equal((await sales.get('/api/equipment-search?q=alula')).data[0].customer_id, ids.c);
  assert.equal((await sales.get('/api/equipment-search?q=1234')).data.length, 0, 'codes are never searched');
  assert.equal((await sales.get('/api/equipment-search?q=vista 20')).data.length, 1);
});

test('duplicate customers: found by name, phone and address; "not duplicates" hides them; merge moves everything', async () => {
  let g = (await owner.get('/api/customers/duplicates')).data;
  const grp = g.find(x => x.customers.some(c => c.id === ids.a));
  assert.ok(grp, 'Smith, John / John Smith');
  assert.deepEqual(grp.customers.map(c => c.id).sort(), [ids.a, ids.b].sort());
  assert.ok(grp.reasons.includes('name') && grp.reasons.includes('phone') && grp.reasons.includes('address'));
  assert.equal((await sales.get('/api/customers/duplicates')).status, 403);
  const dash = (await owner.get('/api/dashboard')).data;
  assert.ok(dash.duplicates.count >= 1);

  // Give the duplicate some history, then merge it into the first.
  const job = (await owner.post('/api/r/service_calls', { customer_id: ids.b, title: 'Battery' })).data;
  const inv = (await owner.post('/api/r/invoices', { customer_id: ids.b, status: 'sent' })).data;
  await owner.post('/api/r/recurring_charges', { customer_id: ids.b, description: 'Extra', amount: 5 });
  const m = await owner.post('/api/customers/merge', { keep_id: ids.a, merge_id: ids.b });
  assert.equal(m.status, 200, JSON.stringify(m.data));
  assert.equal(db.prepare('SELECT customer_id FROM service_calls WHERE id = ?').get(job.id).customer_id, ids.a);
  assert.equal(db.prepare('SELECT customer_id FROM invoices WHERE id = ?').get(inv.id).customer_id, ids.a);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM recurring_charges WHERE customer_id = ?').get(ids.a).n, 2);
  assert.equal(db.prepare('SELECT 1 FROM customers WHERE id = ?').get(ids.b), undefined);
  const kept = db.prepare('SELECT * FROM customers WHERE id = ?').get(ids.a);
  assert.equal(kept.city, 'Springfield', 'blank fields filled from the duplicate');
  assert.match(kept.notes, /Gate code at office/);
  assert.match(kept.notes, /Also known as: John Smith/);
  g = (await owner.get('/api/customers/duplicates')).data;
  assert.ok(!g.some(x => x.customers.some(c => c.id === ids.b)));

  // Two different people sharing a phone: marked as not duplicates, not suggested again.
  const x = (await owner.post('/api/r/customers', { name: 'Johnny Jones Jr', phone: '555-400-1000', email: 'jj@example.com', status: 'active', stage: 'active' })).data.id;
  const y = (await owner.post('/api/r/customers', { name: 'Johnny Jones', phone: '555-400-9999', status: 'active', stage: 'active' })).data.id;
  g = (await owner.get('/api/customers/duplicates')).data;
  const pair = g.find(q => q.customers.some(c => c.id === y));
  assert.ok(pair);
  await owner.post('/api/customers/not-duplicates', { ids: pair.customers.map(c => c.id) });
  assert.ok(!(await owner.get('/api/customers/duplicates')).data.some(q => q.customers.some(c => c.id === y)));
  void x;
});

test('agreement audit: monitored customers with no signed agreement on file', async () => {
  let a = (await sales.get('/api/agreement-audit')).data;
  assert.deepEqual(a.map(r => r.id).sort(), [ids.a, ids.c].sort(), 'fire + alarm monitoring, not the camera-only customer');
  await owner.put(`/api/r/customers/${ids.c}`, { agreement_on_file: 1 });
  a = (await sales.get('/api/agreement-audit')).data;
  assert.deepEqual(a.map(r => r.id), [ids.a]);
  const rep = (await acct.get('/api/reports/run/agreement_audit')).data;
  assert.equal(rep.rows.length, 1);
});

test('installations need a tick that the customer was trained (owners/admins can waive it)', async () => {
  const job = (await owner.post('/api/r/service_calls', { customer_id: ids.c, title: 'Install 8 cameras', call_type: 'installation', technician_id: ids.tech, scheduled_start: `${todayLocal()}T08:00`, status: 'scheduled' })).data;
  let r = await tech.put(`/api/r/service_calls/${job.id}`, { status: 'completed' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /shown how to use the system/);
  await tech.put(`/api/r/service_calls/${job.id}`, { training_waived: 1 });
  assert.equal(db.prepare('SELECT training_waived FROM service_calls WHERE id = ?').get(job.id).training_waived, null, 'a technician can’t waive it (ignored)');
  r = await tech.put(`/api/r/service_calls/${job.id}`, { status: 'completed', customer_trained: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const job2 = (await owner.post('/api/r/service_calls', { customer_id: ids.c, title: 'Install panel', call_type: 'installation', technician_id: ids.tech, scheduled_start: `${todayLocal()}T13:00`, status: 'scheduled', training_waived: 1 })).data;
  assert.equal((await tech.put(`/api/r/service_calls/${job2.id}`, { status: 'completed' })).status, 200, 'waived by the office');
});

test('email opens: a tracking image marks the email opened on the customer’s communications', async () => {
  await sendEmail(db, { to: 'harbor@example.com', subject: 'Your invoice', text: 'Hello', customerId: ids.c });
  const n = db.prepare("SELECT id, open_token FROM notifications WHERE to_addr = 'harbor@example.com' ORDER BY id DESC LIMIT 1").get();
  assert.ok(n.open_token, 'tracked');
  const px = await fetch(`${base}/api/public/o/${n.open_token}.gif`);
  assert.equal(px.headers.get('content-type'), 'image/gif');
  await fetch(`${base}/api/public/o/${n.open_token}.gif`);
  const row = db.prepare('SELECT opened_at, open_count FROM notifications WHERE id = ?').get(n.id);
  assert.ok(row.opened_at);
  assert.equal(row.open_count, 2);
  const comms = (await owner.get(`/api/customers/${ids.c}/communications`)).data;
  assert.ok(comms.find(m => m.subject === 'Your invoice').opened_at);
  assert.equal((await fetch(`${base}/api/public/o/not-a-real-token-123456.gif`)).status, 200, 'unknown tokens still get an image');
});

test('QuickBooks: never a second copy of a customer or an invoice number', async () => {
  assert.equal(normName('Smith, John'), normName('john SMITH'));
  assert.equal(normName('Harbor Dental, LLC'), normName('Harbor Dental'));
  const set = db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of [['qbo_realm_id', '9130'], ['qbo_refresh', encrypt('ref')], ['qbo_access', encrypt('acc')], ['qbo_access_expires', String(Date.now() + 3600e3)], ['qbo_item_id', '1'], ['qbo_auto_sync', '0']]) set.run(k, v);
  forgetQboCustomers();
  db.prepare("UPDATE invoices SET status = 'void' WHERE status <> 'void'").run(); // start clean: only the invoices made here sync
  db.prepare("INSERT INTO qbo_map (entity, local_id, qbo_id) SELECT 'invoice', id, 'skip:test' FROM invoices").run();
  const inv = async (cust, total) => {
    const i = (await owner.post('/api/r/invoices', { customer_id: cust, status: 'sent' })).data;
    await owner.post('/api/r/invoice_items', { invoice_id: i.id, description: 'Service', qty: 1, unit_price: total });
    return i;
  };
  // "Smith, John" here = "John Smith" in QuickBooks: linked, not created.
  const i1 = await inv(ids.a, 100);
  // "Harbor Dental" matches two QuickBooks customers: held for a person.
  const i2 = await inv(ids.c, 200);
  // "Johnny Jones" has Pat Jones's email: held (maybe the same customer).
  const i3 = await inv(ids.d, 300);
  const r = await syncAll(db, { user: { name: 'test' } });
  assert.equal(posted.filter(p => p.kind === 'customer').length, 0, 'no customer created');
  assert.equal(db.prepare("SELECT qbo_id FROM qbo_map WHERE entity = 'customer' AND local_id = ?").get(ids.a).qbo_id, '10');
  assert.ok(posted.some(p => p.kind === 'invoice' && p.body.CustomerRef.value === '10'));
  assert.match(r.errors.join('\n'), /2 customers named like “Harbor Dental”/);
  assert.match(r.errors.join('\n'), /may already be in QuickBooks as “Pat Jones” \(same email\)/);
  // The office decides: Harbor → customer 11; Johnny is a different person (create new).
  const chk = (await acct.get('/api/qbo/duplicate-check')).data;
  assert.ok(chk.customers.to_review.some(c => c.id === ids.c));
  assert.ok(chk.qbo_duplicates.some(g => g.customers.length === 2), 'the two Harbor Dentals inside QuickBooks');
  assert.equal(chk.invoice_numbers.qbo_highest, 7001);
  assert.equal(chk.invoice_numbers.safe, false);
  await acct.post('/api/qbo/link-customer', { customer_id: ids.c, qbo_id: '11' });
  await acct.post('/api/qbo/link-customer', { customer_id: ids.d, create_new: true });
  const r2 = await syncAll(db, { user: { name: 'test' } });
  assert.equal(r2.errors.length, 0, r2.errors.join('\n'));
  assert.equal(posted.filter(p => p.kind === 'customer').length, 1, 'only Johnny was created');
  assert.ok(posted.some(p => p.kind === 'invoice' && p.body.CustomerRef.value === '11'));
  void i1; void i2; void i3;
  // An invoice number QuickBooks already uses for another invoice is stopped.
  db.prepare("UPDATE settings SET value = '7001' WHERE key = 'invoice_next_number'").run();
  const clash = await inv(ids.a, 50);
  const r3 = await syncAll(db, { user: { name: 'test' } });
  assert.match(r3.errors.join('\n'), /Invoice number 7001 is already used in QuickBooks/);
  assert.equal(posted.filter(p => p.kind === 'invoice' && p.body.DocNumber === '7001').length, 0);
  void clash;
  assert.equal((await owner.post('/api/qbo/invoice-number', { next: 100 })).status, 400, 'numbers only go up');
  assert.equal((await owner.post('/api/qbo/invoice-number', { next: 7002 })).data.next, 7002);
  await notifyIdle();
});
