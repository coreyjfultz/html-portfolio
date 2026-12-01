// QuickBooks real-time sync: changes reach QuickBooks within seconds, drafts included, deletes too.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-qbo-rt-'));
process.env.DATA_DIR = tmp;
const seen = [];
let nextId = 500, failInvoices = false;
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', c => { b += c; });
  req.on('end', () => {
    const send = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x');
    seen.push({ method: req.method, path: u.pathname, search: u.search, body: b && req.headers['content-type']?.includes('json') ? JSON.parse(b) : null, at: Date.now() });
    if (u.pathname.endsWith('/query')) return send({ QueryResponse: {} });
    if (/\/customer$/.test(u.pathname)) return send({ Customer: { Id: String(nextId++), SyncToken: '0' } });
    if (/\/invoice\/\d+$/.test(u.pathname)) return send({ Invoice: { Id: u.pathname.split('/').pop(), SyncToken: '1' } });
    if (/\/invoice$/.test(u.pathname)) {
      if (failInvoices) return send({ Fault: { Error: [{ Message: 'Service unavailable' }] } }, 503);
      return send({ Invoice: { Id: (b && JSON.parse(b).Id) || String(nextId++), SyncToken: '0' } });
    }
    if (/\/payment$/.test(u.pathname)) return send({ Payment: { Id: String(nextId++), SyncToken: '0' } });
    send({}, 404);
  });
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
Object.assign(process.env, { QBO_API_BASE: `http://127.0.0.1:${fake.address().port}`, QBO_SYNC_DELAY_MS: '100' });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { encrypt } = await import('../server/security.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); for (const k of ['QBO_API_BASE', 'QBO_SYNC_DELAY_MS']) delete process.env[k]; fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const headers = { cookie, 'X-Requested-With': 'SecureOps' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: u => call('DELETE', u) };
}
const owner = client();
const wait = ms => new Promise(r => setTimeout(r, ms));
const posts = () => seen.filter(s => s.method === 'POST' && /\/invoice$/.test(s.path));

test('setup: connected to QuickBooks', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Books Co' });
  const set = db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of [['qbo_realm_id', '9130'], ['qbo_refresh', encrypt('ref')], ['qbo_access', encrypt('acc')], ['qbo_access_expires', String(Date.now() + 3600e3)], ['qbo_item_id', '1']]) set.run(k, v);
  const st = (await owner.get('/api/qbo/status')).data;
  assert.equal(st.connected, true);
  assert.equal(st.auto_sync, true);
  assert.equal(st.sync_drafts, true);
});

test('a new invoice (even a draft) and its lines reach QuickBooks within seconds, as one', async () => {
  const cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Fast Freight', type: 'commercial', portal_invite: 0 })).data;
  const inv = (await owner.post('/api/r/invoices', { customer_id: cust.id, tax_rate: 0 })).data;
  assert.equal(inv.status, 'draft');
  await owner.post('/api/r/invoice_items', { invoice_id: inv.id, description: 'Service call', qty: 1, unit_price: 150 });
  await owner.post('/api/r/invoice_items', { invoice_id: inv.id, description: 'Parts', qty: 2, unit_price: 25 });
  await wait(600);
  const sent = posts().filter(p => p.body.DocNumber === String(inv.number));
  assert.equal(sent.length, 1, 'one create, with both lines (changes made together go together)');
  assert.equal(sent[0].body.Line.reduce((t, l) => t + l.Amount, 0), 200);
  // A change goes again, as an update
  await owner.post('/api/r/payments', { invoice_id: inv.id, amount: 200, date: '2026-12-01', method: 'check' });
  await wait(600);
  assert.ok(seen.some(s => s.method === 'POST' && /\/payment$/.test(s.path)), 'payment sent');
  // Deleting the draft... (only drafts can be deleted; make a fresh one)
  const d = (await owner.post('/api/r/invoices', { customer_id: cust.id })).data;
  await owner.post('/api/r/invoice_items', { invoice_id: d.id, description: 'Oops', qty: 1, unit_price: 10 });
  await wait(600);
  assert.ok(posts().some(p => p.body.DocNumber === String(d.number)));
  const del = await owner.del(`/api/r/invoices/${d.id}`);
  assert.equal(del.status, 200, JSON.stringify(del.data));
  await wait(400);
  assert.ok(seen.some(s => s.search.includes('operation=delete')), 'deleted in QuickBooks too');
});

test('with "send drafts" off, a draft waits until it is sent', async () => {
  await owner.put('/api/qbo/settings', { qbo_sync_drafts: false });
  const cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Slow Lane', type: 'commercial', portal_invite: 0 })).data;
  const inv = (await owner.post('/api/r/invoices', { customer_id: cust.id })).data;
  await owner.post('/api/r/invoice_items', { invoice_id: inv.id, description: 'Visit', qty: 1, unit_price: 80 });
  await wait(500);
  assert.ok(!posts().some(p => p.body.DocNumber === String(inv.number)));
  await owner.post(`/api/invoices/${inv.id}/status`, { status: 'sent' });
  await wait(500);
  assert.ok(posts().some(p => p.body.DocNumber === String(inv.number)));
  await owner.put('/api/qbo/settings', { qbo_sync_drafts: true });
});

test('if QuickBooks is down, the office is alerted and it goes through on a later try', async () => {
  failInvoices = true;
  const cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Retry Roofing', type: 'commercial', portal_invite: 0 })).data;
  const inv = (await owner.post('/api/r/invoices', { customer_id: cust.id, status: 'sent' })).data;
  await owner.post('/api/r/invoice_items', { invoice_id: inv.id, description: 'Visit', qty: 1, unit_price: 90 });
  await wait(600);
  const alert = db.prepare("SELECT * FROM alerts WHERE kind = 'qbo_sync'").get();
  assert.ok(alert, 'alert raised');
  assert.match(alert.body, /Service unavailable|503/);
  failInvoices = false;
  const r = (await owner.post('/api/qbo/sync')).data;
  assert.deepEqual(r.errors, []);
  assert.ok(posts().some(p => p.body.DocNumber === String(inv.number) && !p.body.Id));
});
