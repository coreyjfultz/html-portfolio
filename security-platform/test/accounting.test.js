// Expenses from QuickBooks, the budget (planned vs actual), and money in & out.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-accounting-'));
process.env.DATA_DIR = tmp;
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { encrypt } = await import('../server/security.js');
const { todayLocal } = await import('../server/resources.js');
const { guessCategory } = await import('../server/qboexpenses.js');

// ---- a pretend QuickBooks
const year = todayLocal().slice(0, 4);
const ym = todayLocal().slice(0, 7);
const day = d => `${ym}-${String(d).padStart(2, '0')}`;
let purchases = [], bills = [], deleted = [];
const queries = [];
const fake = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  res.setHeader('Content-Type', 'application/json');
  if (u.pathname.endsWith('/query')) {
    const q = u.searchParams.get('query');
    queries.push(q);
    const start = Number(/startposition (\d+)/.exec(q)?.[1] || 1);
    const list = (/from Purchase/.test(q) ? purchases : bills).slice(start - 1, start - 1 + 500);
    return res.end(JSON.stringify({ QueryResponse: { [/from Purchase/.test(q) ? 'Purchase' : 'Bill']: list } }));
  }
  if (u.pathname.endsWith('/cdc')) return res.end(JSON.stringify({ CDCResponse: [{ QueryResponse: [{ Purchase: deleted.map(id => ({ Id: id, status: 'Deleted' })) }] }] }));
  res.statusCode = 404; res.end('{}');
});

let server, base, db;
before(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  process.env.QBO_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); delete process.env.QBO_API_BASE; fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { cookie, 'X-Requested-With': 'SecureOps', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: u => call('DELETE', u) };
}
const owner = client(), acct = client(), tech = client();
const ids = {};

test('setup: a connected QuickBooks company', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Books Co' });
  for (const [c, email, role] of [[acct, 'ann@example.com', 'accounting'], [tech, 'ted@example.com', 'technician']]) {
    await owner.post('/api/users', { name: email.split('@')[0], email, password: 'password123', role });
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
  const set = db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  set.run('qbo_realm_id', '123'); set.run('qbo_refresh', encrypt('refresh')); set.run('qbo_access', encrypt('access')); set.run('qbo_access_expires', String(Date.now() + 3600e3));
  ids.cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Becker Dental', type: 'commercial' })).data.id;
});

test('categories are guessed from QuickBooks account names', () => {
  assert.equal(guessCategory('Automobile:Fuel'), 'Fuel');
  assert.equal(guessCategory('Job Materials'), 'Parts & equipment');
  assert.equal(guessCategory('Insurance - General Liability'), 'Insurance');
  assert.equal(guessCategory('Meals and Entertainment'), 'Other');
});

test('purchases and bills come in as expenses; a supplier invoice already here is matched, not doubled', async () => {
  // Received here first: a supplier invoice that became an expense.
  const local = (await acct.post('/api/r/expenses', { date: day(3), category: 'Parts & equipment', vendor: 'ADI Global Distribution', description: 'ADI invoice 5531', amount: 812.4 })).data;
  db.prepare("UPDATE expenses SET source = 'supplier invoice' WHERE id = ?").run(local.id);
  ids.local = local.id;
  purchases = [
    { Id: '11', TxnDate: day(2), TotalAmt: 64.18, PaymentType: 'CreditCard', EntityRef: { name: 'Shell' }, Line: [{ Amount: 64.18, DetailType: 'AccountBasedExpenseLineDetail', AccountBasedExpenseLineDetail: { AccountRef: { name: 'Automobile:Fuel' } } }] },
    { Id: '12', TxnDate: day(5), TotalAmt: 812.4, PaymentType: 'Check', DocNumber: '1044', EntityRef: { name: 'ADI Global' }, Line: [{ Amount: 812.4, DetailType: 'AccountBasedExpenseLineDetail', AccountBasedExpenseLineDetail: { AccountRef: { name: 'Job Materials' } } }] },
    { Id: '13', TxnDate: day(6), TotalAmt: 20, PaymentType: 'CreditCard', Credit: true, EntityRef: { name: 'Home Depot' }, PrivateNote: 'Returned drill bits', Line: [{ Amount: 20, DetailType: 'AccountBasedExpenseLineDetail', AccountBasedExpenseLineDetail: { AccountRef: { name: 'Tools' } } }] },
    { Id: '14', TxnDate: '2001-01-05', TotalAmt: 5, PaymentType: 'Cash', Line: [] }, // before the start date
  ];
  bills = [{ Id: '7', TxnDate: day(1), TotalAmt: 1450, DocNumber: 'INV-88', DueDate: day(28), VendorRef: { name: 'Acme Insurance' }, Line: [{ Amount: 1450, DetailType: 'AccountBasedExpenseLineDetail', AccountBasedExpenseLineDetail: { AccountRef: { name: 'Insurance' } } }] }];
  assert.equal((await tech.post('/api/qbo/expenses/import')).status, 403);
  const r = await acct.post('/api/qbo/expenses/import');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual({ added: r.data.added, linked: r.data.linked }, { added: 3, linked: 1 });
  const rows = db.prepare("SELECT * FROM expenses ORDER BY id").all();
  assert.equal(rows.length, 4, 'the ADI cost is counted once');
  const fuel = rows.find(e => e.qbo_id === 'Purchase:11');
  assert.equal(fuel.category, 'Fuel'); assert.equal(fuel.source, 'quickbooks'); assert.equal(fuel.payment_method, 'card'); assert.equal(fuel.vendor, 'Shell');
  assert.equal(rows.find(e => e.qbo_id === 'Purchase:13').amount, -20, 'card credits are negative');
  const bill = rows.find(e => e.qbo_id === 'Bill:7');
  assert.equal(bill.category, 'Insurance'); assert.match(bill.notes, /QuickBooks bill #INV-88/);
  const linked = rows.find(e => e.id === ids.local);
  assert.equal(linked.qbo_id, 'Purchase:12'); assert.equal(linked.source, 'supplier invoice');
  const st = (await acct.get('/api/qbo/status')).data.expenses;
  assert.equal(st.count, 3); assert.equal(st.linked, 1);
});

test('imported expenses: amounts change in QuickBooks; category and job can change here', async () => {
  const fuel = db.prepare("SELECT id FROM expenses WHERE qbo_id = 'Purchase:11'").get();
  assert.equal((await acct.put(`/api/r/expenses/${fuel.id}`, { amount: 99 })).status, 400);
  assert.equal((await acct.del(`/api/r/expenses/${fuel.id}`)).status, 400);
  assert.equal((await acct.put(`/api/r/expenses/${fuel.id}`, { category: 'Vehicle maintenance', notes: 'Truck 2' })).status, 200);
  // Changed in QuickBooks: next import updates the amount, keeps the category chosen here.
  purchases[0] = { ...purchases[0], TotalAmt: 70.5, Line: [{ ...purchases[0].Line[0], Amount: 70.5 }] };
  deleted = ['13'];
  const r = (await acct.post('/api/qbo/expenses/import')).data;
  assert.ok(r.updated >= 1); assert.equal(r.removed, 1);
  const after = db.prepare('SELECT * FROM expenses WHERE id = ?').get(fuel.id);
  assert.equal(after.amount, 70.5); assert.equal(after.category, 'Vehicle maintenance');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM expenses WHERE qbo_id = 'Purchase:13'").get().n, 0, 'deleted in QuickBooks → gone here');
  assert.ok(queries.some(q => /LastUpdatedTime >= /.test(q)), 'later imports only ask for changes');
});

test('QuickBooks accounts can be pointed at a different category', async () => {
  const accts = (await acct.get('/api/qbo/expense-accounts')).data;
  assert.ok(accts.find(a => a.account === 'Insurance' && a.category === 'Insurance'));
  const r = await acct.put('/api/qbo/expense-accounts', { account: 'Automobile:Fuel', category: 'Fuel' });
  assert.equal(r.status, 200);
  assert.equal((await acct.put('/api/qbo/expense-accounts', { account: 'Insurance', category: 'Snacks' })).status, 400);
});

test('budget: plan per month, compare with what actually happened', async () => {
  // Actual income this month: a sent service invoice and a monthly one.
  for (const [kind, price] of [['service', 400], ['monthly', 150]]) {
    const inv = (await owner.post('/api/r/invoices', { customer_id: ids.cust, kind, issue_date: day(4), status: 'sent' })).data;
    await owner.post('/api/r/invoice_items', { invoice_id: inv.id, description: kind, qty: 1, unit_price: price, taxable: 0 });
  }
  const m = Number(ym.slice(5)) - 1;
  const budget = { 'income:service': Array(12).fill(500), 'income:monthly': Array(12).fill(150), 'expense:Insurance': Array(12).fill(1200), 'expense:Fuel': Array(12).fill(100), 'nonsense': [1] };
  assert.equal((await tech.put('/api/budget', { year: Number(year), budget })).status, 403);
  assert.equal((await acct.put('/api/budget', { year: Number(year), budget })).status, 200);
  const b = (await acct.get(`/api/budget?year=${year}`)).data;
  assert.equal(b.budget['income:service'][m], 500);
  assert.equal(b.budget.nonsense, undefined);
  assert.equal(b.actual['income:service'][m], 400);
  assert.equal(b.actual['income:monthly'][m], 150);
  assert.equal(b.actual['expense:Insurance'][m], 1450);
  const s = (await acct.get(`/api/budget/summary?month=${ym}`)).data;
  assert.equal(s.has_budget, true);
  assert.equal(s.income.budget, 650); assert.equal(s.income.actual, 550);
  assert.ok(s.over.find(o => o.label === 'Insurance' && o.over === 250), JSON.stringify(s.over));
});

test('money in & out: invoices and expenses together, with where each came from', async () => {
  const l = (await acct.get(`/api/ledger?from=${ym}-01&to=${day(28)}`)).data;
  const ins = l.rows.filter(r => r.type === 'in'), outs = l.rows.filter(r => r.type === 'out');
  assert.equal(ins.length, 2);
  assert.ok(outs.find(r => r.source === 'quickbooks' && r.party === 'Shell'));
  assert.ok(outs.find(r => r.source === 'supplier invoice' && r.in_quickbooks));
  assert.equal(l.totals.in, 550);
  assert.equal(l.totals.net, Math.round((l.totals.in - l.totals.out) * 100) / 100);
  const onlyQb = (await acct.get(`/api/ledger?from=${ym}-01&to=${day(28)}&type=out&source=quickbooks`)).data;
  assert.ok(onlyQb.rows.every(r => r.source === 'quickbooks' && r.type === 'out'));
  assert.equal((await tech.get('/api/ledger')).status, 403);
});
