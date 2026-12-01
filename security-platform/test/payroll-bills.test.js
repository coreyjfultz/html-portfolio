// Pay rates, monthly commission statements for payroll, and supplier bills paid through QuickBooks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-payroll-'));
process.env.DATA_DIR = tmp;
const seen = [];
let billBalance = 412.5;
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', c => { b += c; });
  req.on('end', () => {
    const send = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x');
    seen.push({ method: req.method, path: u.pathname, query: u.searchParams.get('query'), body: b && req.headers['content-type']?.includes('json') ? JSON.parse(b) : null });
    const q = u.searchParams.get('query') || '';
    if (/from Employee/.test(q)) return send({ QueryResponse: { Employee: [
      { Id: '55', DisplayName: 'Sally R. Sales', PrimaryEmailAddr: { Address: 'sally@example.com' }, Active: true },
      { Id: '56', DisplayName: 'Ted Tech', Active: true, CostRate: 31 }] } });
    if (/from Vendor/.test(q)) return send({ QueryResponse: {} });
    if (/from Bill/.test(q)) return send({ QueryResponse: { Bill: [{ Id: '900', Balance: billBalance }] } });
    if (/from Account/.test(q)) return send({ QueryResponse: { Account: [{ Id: '80', Name: 'Job Materials', AccountType: 'Cost of Goods Sold' }, { Id: '81', Name: 'Checking', AccountType: 'Bank' }] } });
    if (u.pathname.endsWith('/query')) return send({ QueryResponse: {} });
    if (/\/vendor$/.test(u.pathname)) return send({ Vendor: { Id: '700' } });
    if (/\/bill$/.test(u.pathname)) return send({ Bill: { Id: '900', SyncToken: '0' } });
    send({});
  });
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
Object.assign(process.env, { QBO_API_BASE: `http://127.0.0.1:${fake.address().port}`, QBO_SYNC_DELAY_MS: '100000', SMTP_HOST: 'json', MAIL_FROM: 'office@test.example' });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { encrypt } = await import('../server/security.js');
const { buildStatement } = await import('../server/commissions.js');
const { billReceived, syncBills } = await import('../server/vendorbills.js');
const { notifyIdle } = await import('../server/notify.js');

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
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), admin = client(), hr = client(), acct = client(), sales = client();
const ids = {};

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Pay Co' });
  ids.tech = (await owner.post('/api/r/technicians', { name: 'Ted Tech' })).data.id;
  for (const [name, email, role, extra] of [['Andy Admin', 'admin@example.com', 'admin'], ['Hana HR', 'hr@example.com', 'hr'], ['Ann Accounts', 'acct@example.com', 'accounting'], ['Sally Sales', 'sally@example.com', 'sales'], ['Ted Tech', 'ted@example.com', 'technician', { technician_id: ids.tech }]]) {
    assert.equal((await owner.post('/api/users', { name, email, password: 'password123', role, ...extra })).status, 200);
  }
  for (const [c, e] of [[admin, 'admin@example.com'], [hr, 'hr@example.com'], [acct, 'acct@example.com'], [sales, 'sally@example.com']]) await c.post('/api/auth/login', { email: e, password: 'password123' });
  ids.sally = db.prepare("SELECT id FROM users WHERE email = 'sally@example.com'").get().id;
  ids.ted = db.prepare("SELECT id FROM users WHERE email = 'ted@example.com'").get().id;
  const set = db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of [['qbo_realm_id', '9130'], ['qbo_refresh', encrypt('ref')], ['qbo_access', encrypt('acc')], ['qbo_access_expires', String(Date.now() + 3600e3)], ['qbo_item_id', '1']]) set.run(k, v);
});

test('pay rates: HR, owner and admins edit; accounting looks; others can’t; the tech’s cost per hour follows', async () => {
  assert.equal((await sales.get('/api/pay-rates')).status, 403);
  assert.equal((await acct.get('/api/pay-rates')).data.can_edit, false);
  assert.equal((await acct.put('/api/pay-rates', { user_id: ids.ted, rate: 30 })).status, 403);
  const r = await hr.put('/api/pay-rates', { user_id: ids.ted, pay_type: 'hourly', rate: 28, burden_pct: 25 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.cost, 35);
  assert.equal(db.prepare('SELECT hourly_cost FROM technicians WHERE id = ?').get(ids.tech).hourly_cost, 35, 'estimates use it');
  // Salary with the company default burden (20%): 62,400 / 2080 = 30 → 36
  const s = await admin.put('/api/pay-rates', { user_id: ids.sally, pay_type: 'salary', rate: 62400 });
  assert.equal(s.data.cost, 36);
  // The amount never goes into the activity log
  assert.ok(!db.prepare("SELECT detail FROM audit_log WHERE action = 'update pay rate'").all().some(a => /28|62400/.test(a.detail || '')));
  assert.equal((await sales.get('/api/r/technicians')).data[0].hourly_cost, undefined, 'still hidden from sales');
});

test('match with QuickBooks: links employees by email or name, takes the cost rate where asked', async () => {
  await hr.put('/api/pay-rates', { user_id: ids.ted, pay_type: 'hourly', rate: 28, burden_pct: 25, source: 'quickbooks' });
  const r = (await hr.post('/api/pay-rates/qbo-sync', {})).data;
  assert.equal(r.linked >= 2, true, JSON.stringify(r));
  const pr = (await owner.get('/api/pay-rates')).data.people;
  assert.equal(pr.find(p => p.user_id === ids.sally).pay.qbo_name, 'Sally R. Sales', 'matched by email');
  const ted = pr.find(p => p.user_id === ids.ted);
  assert.equal(ted.pay.qbo_name, 'Ted Tech');
  assert.equal(ted.pay.rate, 31, 'QuickBooks cost rate');
  assert.equal(db.prepare('SELECT hourly_cost FROM technicians WHERE id = ?').get(ids.tech).hourly_cost, 38.75);
  assert.equal(pr.find(p => p.user_id === ids.sally).pay.rate, 62400, 'entered pay is kept');
});

test('commission statement: made for last month, owner approves, accounting is told, paid in payroll', async () => {
  const cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Deal Diner', type: 'commercial', portal_invite: 0 })).data.id;
  for (const [amt, when] of [[300, '2026-11-10'], [150, '2026-11-20'], [99, '2026-12-01']]) {
    const p = (await owner.post('/api/r/proposals', { customer_id: cust, kind: 'installation agreement', title: `Deal ${amt}` })).data;
    const id = Number(db.prepare('INSERT INTO commissions (proposal_id, user_id, amount, status, earned_at, earn_on) VALUES (?,?,?,?,?,?)').run(p.id, ids.sally, amt, 'earned', `${when}T10:00`, 'signed').lastInsertRowid);
    ids[`c${amt}`] = id;
  }
  const st = buildStatement(db, '2026-11');
  assert.equal(st.total, 450, 'only what was earned by the end of November');
  assert.equal(buildStatement(db, '2026-11').id, st.id, 'once per month');
  assert.ok(db.prepare("SELECT 1 FROM alerts WHERE kind = 'commission_statement'").get());
  const detail = (await acct.get(`/api/commissions/statements/${st.id}`)).data;
  assert.equal(detail.people[0].qbo_name, 'Sally R. Sales', 'the name payroll knows');
  assert.equal((await sales.get('/api/commissions/statements')).status, 403);
  // Accounting can't pay it before the owner approves; only the owner approves
  assert.equal((await acct.post(`/api/commissions/statements/${st.id}/paid`, {})).status, 409);
  assert.equal((await admin.post(`/api/commissions/statements/${st.id}/approve`, {})).status, 403);
  // The owner moves one line to next month, then approves
  assert.equal((await owner.post(`/api/commissions/statements/${st.id}/remove`, { commission_id: ids.c150 })).status, 200);
  const ap = await owner.post(`/api/commissions/statements/${st.id}/approve`, {});
  assert.equal(ap.data.total, 300);
  await notifyIdle();
  const mails = db.prepare("SELECT to_addr, subject, body FROM notifications WHERE channel = 'email'").all();
  assert.ok(mails.some(m => m.to_addr === 'acct@example.com' && /add to payroll/.test(m.subject) && /Sally R\. Sales \(Sally Sales\): \$300\.00/.test(m.body)));
  assert.ok(mails.some(m => m.to_addr === 'sally@example.com' && /was approved: \$300\.00/.test(m.subject)));
  assert.equal((await acct.post(`/api/commissions/statements/${st.id}/paid`, { payroll_date: '2026-12-05' })).status, 200);
  assert.deepEqual({ ...db.prepare('SELECT status, paid_at FROM commissions WHERE id = ?').get(ids.c300) }, { status: 'paid', paid_at: '2026-12-05' });
  assert.equal(db.prepare('SELECT status, statement_id FROM commissions WHERE id = ?').get(ids.c150).statement_id, null, 'waits for next month');
  assert.equal(buildStatement(db, '2026-12').total, 249);
});

test('supplier bills: approval, then a QuickBooks bill, then paid when QuickBooks says so', async () => {
  assert.deepEqual((await acct.get('/api/qbo/accounts')).data.map(a => a.name), ['Job Materials'], 'expense-type accounts only');
  await owner.put('/api/qbo/settings', { qbo_bill_account: '80' });
  const exp = (await owner.post('/api/r/expenses', { date: '2026-11-28', category: 'Parts & equipment', vendor: 'ADI Global', description: 'Panels', amount: 412.5 })).data.id;
  const pi = Number(db.prepare("INSERT INTO purchase_invoices (vendor, invoice_number, invoice_date, status, source, total, expense_id, file_name) VALUES ('ADI Global', 'INV-77', '2026-11-28', 'received', 'upload', 412.5, ?, 'x.pdf')").run(exp).lastInsertRowid);
  billReceived(db, pi);
  assert.equal(db.prepare('SELECT pay_status FROM purchase_invoices WHERE id = ?').get(pi).pay_status, 'to approve');
  assert.ok(db.prepare("SELECT 1 FROM alerts WHERE kind = 'bill_approval'").get());
  assert.equal((await acct.post(`/api/receiving/${pi}/approve-bill`, {})).status, 403, 'owner/admin approve');
  assert.equal((await admin.post(`/api/receiving/${pi}/approve-bill`, {})).status, 200);
  await new Promise(r => setTimeout(r, 400));
  const row = db.prepare('SELECT * FROM purchase_invoices WHERE id = ?').get(pi);
  assert.equal(row.pay_status, 'in QuickBooks', row.pay_note || '');
  assert.equal(row.qbo_bill_id, '900');
  const bill = seen.find(s => s.method === 'POST' && /\/bill$/.test(s.path)).body;
  assert.equal(bill.VendorRef.value, '700');
  assert.equal(bill.DocNumber, 'INV-77');
  assert.equal(bill.DueDate, '2026-12-28', '30 days after the invoice date');
  assert.equal(bill.Line[0].AccountBasedExpenseLineDetail.AccountRef.value, '80');
  assert.equal(db.prepare('SELECT qbo_id FROM expenses WHERE id = ?').get(exp).qbo_id, 'bill:900', 'linked so the expense import won’t add it twice');
  assert.match((await acct.get('/api/bills')).data[0].qbo_link, /sandbox\.qbo\.intuit\.com\/app\/bill\?txnId=900/);
  // Paid in QuickBooks → paid here
  assert.equal((await syncBills(db)).paid, 0);
  billBalance = 0;
  assert.equal((await syncBills(db)).paid, 1);
  assert.equal(db.prepare('SELECT pay_status FROM purchase_invoices WHERE id = ?').get(pi).pay_status, 'paid');
  // Small bills can skip approval
  await owner.put('/api/settings', { bill_auto_approve_under: '50' });
  const small = Number(db.prepare("INSERT INTO purchase_invoices (vendor, invoice_number, invoice_date, status, source, total, file_name) VALUES ('Home Depot', 'R1', '2026-11-29', 'received', 'upload', 19.99, 'y.pdf')").run().lastInsertRowid);
  billReceived(db, small);
  assert.equal(db.prepare('SELECT approved_by FROM purchase_invoices WHERE id = ?').get(small).approved_by, 'Automatic');
});
