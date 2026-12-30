// Credit memos, write-offs, late fees, past-due reminders and customer statements.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-collections-'));
process.env.DATA_DIR = tmp;
// Pretend QuickBooks (used by the last test only).
const qboSeen = [];
let nextId = 900;
const fakeQbo = http.createServer((req, res) => {
  let b = ''; req.on('data', c => { b += c; });
  req.on('end', () => {
    const send = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x');
    qboSeen.push({ method: req.method, path: u.pathname, search: u.search, body: b ? JSON.parse(b) : null });
    if (u.pathname.endsWith('/query')) return send({ QueryResponse: {} });
    if (/\/customer$/.test(u.pathname)) return send({ Customer: { Id: String(nextId++), SyncToken: '0' } });
    if (/\/invoice\/\d+$/.test(u.pathname)) return send({ Invoice: { Id: u.pathname.split('/').pop(), SyncToken: '1' } });
    if (/\/invoice$/.test(u.pathname)) return send({ Invoice: { Id: (b && JSON.parse(b).Id) || String(nextId++), SyncToken: '0' } });
    if (/\/payment\/\d+$/.test(u.pathname)) return send({ Payment: { Id: u.pathname.split('/').pop(), SyncToken: '0' } });
    if (/\/payment$/.test(u.pathname)) return send({ Payment: { Id: String(nextId++), SyncToken: '0' } });
    if (/\/creditmemo\/\d+$/.test(u.pathname)) return send({ CreditMemo: { Id: u.pathname.split('/').pop(), SyncToken: '0' } });
    if (/\/creditmemo$/.test(u.pathname)) return send({ CreditMemo: { Id: String(nextId++), SyncToken: '0' } });
    res.writeHead(404); res.end('{}');
  });
});
await new Promise(r => fakeQbo.listen(0, '127.0.0.1', r));
Object.assign(process.env, { SMTP_HOST: 'json', MAIL_FROM: 'office@test.example', QBO_API_BASE: `http://127.0.0.1:${fakeQbo.address().port}`, QBO_SYNC_DELAY_MS: '60000' });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { todayLocal, addDays } = await import('../server/resources.js');
const { runCollections, lateFeesDue, remindersDue } = await import('../server/collections.js');
const { statementData, runAutoStatements } = await import('../server/statements.js');
const { notifyIdle } = await import('../server/notify.js');
const { syncAll } = await import('../server/quickbooks.js');
const { encrypt } = await import('../server/security.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fakeQbo.close(); for (const k of ['SMTP_HOST', 'MAIL_FROM', 'QBO_API_BASE', 'QBO_SYNC_DELAY_MS']) delete process.env[k]; fs.rmSync(tmp, { recursive: true, force: true }); });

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
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: u => call('DELETE', u) };
}
const owner = client();
const today = todayLocal();
const ok = r => { assert.ok(r.status < 300, JSON.stringify(r.data)); return r.data; };

async function customer(name, extra = {}) {
  return ok(await owner.post('/api/r/customers', { name, phone: '555-0100', email: `${name.toLowerCase().replace(/\W+/g, '.')}@example.com`, portal_invite: 0, ...extra }));
}
async function invoice(customerId, amount, { issue = today, due, status = 'sent' } = {}) {
  const inv = ok(await owner.post('/api/r/invoices', { customer_id: customerId, issue_date: issue, due_date: due || addDays(issue, 30), tax_rate: 0 }));
  ok(await owner.post('/api/r/invoice_items', { invoice_id: inv.id, description: 'Monitoring', qty: 1, unit_price: amount }));
  if (status !== 'draft') db.prepare('UPDATE invoices SET status = ? WHERE id = ?').run(status, inv.id);
  return ok(await owner.get(`/api/r/invoices/${inv.id}`));
}
const inv = async id => ok(await owner.get(`/api/r/invoices/${id}`));

test('setup', async () => {
  ok(await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Collect Co' }));
  ok(await owner.put('/api/settings', { company_email: 'office@collect.example' }));
});

test('a credit memo is used on the oldest open invoice; the rest stays on the account', async () => {
  const c = await customer('Acme Dental', { type: 'commercial' });
  const a = await invoice(c.id, 100, { issue: addDays(today, -40) });
  const b = await invoice(c.id, 80, { issue: addDays(today, -10) });
  const cr = ok(await owner.post('/api/credits', { customer_id: c.id, amount: 150, reason: 'Billing error' }));
  assert.match(cr.number, /^CM-\d+/);
  assert.deepEqual(cr.used.map(u => u.amount), [100, 50]);
  assert.equal((await inv(a.id)).status, 'paid');
  assert.equal((await inv(a.id)).balance, 0);
  assert.equal((await inv(b.id)).status, 'partial');
  assert.equal((await inv(b.id)).balance, 30);
  const cust = ok(await owner.get(`/api/r/customers/${c.id}`));
  assert.equal(cust.balance, 30);
  assert.equal(cust.credit_available, 0);
  // A reason is required, and the amount must be positive.
  assert.equal((await owner.post('/api/credits', { customer_id: c.id, amount: 10 })).status, 400);
  assert.equal((await owner.post('/api/credits', { customer_id: c.id, amount: 0, reason: 'x' })).status, 400);
  // Credits are not payments: nothing collected.
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payments WHERE customer_id = ?').get(c.id).n, 0);
});

test('left-over credit pays toward the next invoice when it is sent; unapply and void put it back', async () => {
  const c = await customer('Bea Homeowner');
  const cr = ok(await owner.post('/api/credits', { customer_id: c.id, amount: 40, reason: 'Goodwill' }));
  assert.equal(cr.remaining, 40);
  assert.equal(ok(await owner.get(`/api/r/customers/${c.id}`)).credit_available, 40);
  const d = await invoice(c.id, 25, { status: 'draft' });
  assert.equal(d.status, 'draft'); // drafts are left alone
  ok(await owner.post(`/api/invoices/${d.id}/status`, { status: 'sent' }));
  let i = await inv(d.id);
  assert.equal(i.status, 'paid');
  assert.equal(i.credited, 25);
  const credits = ok(await owner.get(`/api/customers/${c.id}/credits`));
  assert.equal(credits.available, 15);
  // Take it back off the invoice: owed again, credit available again.
  const app = credits.credits[0].applications[0];
  ok(await owner.del(`/api/credit-applications/${app.id}`));
  i = await inv(d.id);
  assert.equal(i.status, 'sent');
  assert.equal(i.balance, 25);
  assert.equal(ok(await owner.get(`/api/customers/${c.id}/credits`)).available, 40);
  // Use it by hand, then void the credit: the invoice is owed again and nothing is available.
  ok(await owner.post(`/api/credits/${cr.id}/apply`, { invoice_id: d.id, amount: 10 }));
  assert.equal((await inv(d.id)).balance, 15);
  assert.equal((await owner.post(`/api/credits/${cr.id}/apply`, { invoice_id: d.id, amount: 100 })).status, 400); // more than is left/owed
  ok(await owner.post(`/api/credits/${cr.id}/void`, { reason: 'Entered twice' }));
  assert.equal((await inv(d.id)).balance, 25);
  assert.equal(ok(await owner.get(`/api/customers/${c.id}/credits`)).available, 0);
});

test('write-off closes an invoice with a reason; voiding the invoice cancels it', async () => {
  const c = await customer('Gone Away LLC', { type: 'commercial' });
  const i = await invoice(c.id, 300, { issue: addDays(today, -120) });
  ok(await owner.post('/api/r/payments', { invoice_id: i.id, amount: 100, method: 'check', date: addDays(today, -100) }));
  assert.equal((await owner.post(`/api/invoices/${i.id}/write-off`, {})).status, 400); // reason needed
  const wo = ok(await owner.post(`/api/invoices/${i.id}/write-off`, { reason: 'Customer won’t pay' }));
  assert.equal(wo.amount, 200);
  assert.match(wo.number, /^WO-/);
  let x = await inv(i.id);
  assert.equal(x.status, 'paid');
  assert.equal(x.balance, 0);
  assert.equal(x.written_off, 200); // shown as Written off (tag and stamp), not Paid
  assert.equal(x.display_status, 'written off');
  // Revenue still counts the sale; the write-off report shows it.
  const rep = ok(await owner.get(`/api/reports/run/write_offs?from=${addDays(today, -1)}&to=${today}`));
  assert.ok(rep.rows.some(r => r.customer === 'Gone Away LLC' && r.amount === 200 && r.reason === 'Customer won’t pay'));
  // A write-off is not available credit.
  assert.equal(ok(await owner.get(`/api/customers/${c.id}/credits`)).available, 0);
  // Void the write-off: owed again.
  ok(await owner.post(`/api/credits/${wo.id}/void`, {}));
  x = await inv(i.id);
  assert.equal(x.balance, 200);
  assert.equal(x.written_off, 0);
  assert.notEqual(x.display_status, 'written off');
  // Write off again, then voiding the invoice (its payments moved off first) cancels the write-off.
  const wo2 = ok(await owner.post(`/api/invoices/${i.id}/write-off`, { reason: 'Small balance', amount: 50 }));
  assert.equal((await inv(i.id)).balance, 150);
  db.prepare('DELETE FROM payments WHERE invoice_id = ?').run(i.id);
  ok(await owner.post(`/api/invoices/${i.id}/status`, { status: 'void' }));
  assert.ok(db.prepare('SELECT voided_at FROM credit_memos WHERE id = ?').get(wo2.id).voided_at);
});

test('late fees: after the grace period, monthly up to the maximum, never twice a day; waive takes the line off', async () => {
  ok(await owner.put('/api/settings', { late_fees: '1', late_fee_type: 'percent', late_fee_percent: '1.5', late_fee_min: '5', late_fee_grace_days: '10', late_fee_repeat: 'monthly', late_fee_max: '2', late_fee_min_balance: '10' }));
  const c = await customer('Slow Payer Inc', { type: 'commercial' });
  const late = await invoice(c.id, 1000, { issue: addDays(today, -60), due: addDays(today, -30) });
  const fresh = await invoice(c.id, 1000, { issue: addDays(today, -35), due: addDays(today, -5) }); // still in grace
  const skip = await customer('No Fees Please', { no_late_fees: 1 });
  await invoice(skip.id, 500, { issue: addDays(today, -60), due: addDays(today, -30) });
  const due = lateFeesDue(db, today);
  assert.ok(due.some(f => f.invoice_id === late.id && f.amount === 15));
  assert.ok(!due.some(f => f.invoice_id === fresh.id));
  assert.ok(!due.some(f => f.customer === 'No Fees Please'));
  await runCollections(db, { today });
  let x = await inv(late.id);
  assert.equal(x.total, 1015);
  const items = ok(await owner.get(`/api/r/invoice_items?invoice_id=${late.id}`));
  assert.ok(items.some(i => /^Late fee/.test(i.description) && i.unit_price === 15));
  await runCollections(db, { today }); // same day again: nothing new
  assert.equal((await inv(late.id)).total, 1015);
  // A month later: a second fee on the new balance (1.5% of 1015); then the maximum stops it.
  const next = addDays(today, 31);
  assert.equal(lateFeesDue(db, next).find(f => f.invoice_id === late.id).amount, 15.23);
  await runCollections(db, { today: next });
  assert.equal((await inv(late.id)).total, 1030.23);
  assert.ok(!lateFeesDue(db, addDays(today, 70)).some(f => f.invoice_id === late.id));
  // Waive the second: the line comes off.
  const extras = ok(await owner.get(`/api/invoices/${late.id}/extras`));
  assert.equal(extras.late_fees.length, 2);
  ok(await owner.post(`/api/late-fees/${extras.late_fees[1].id}/waive`, { reason: 'First time' }));
  x = await inv(late.id);
  assert.equal(x.total, 1015);
  // The invoice that was in its grace period got its first fee in that later run; add one by hand too.
  assert.equal((await inv(fresh.id)).total, 1015);
  ok(await owner.post(`/api/invoices/${fresh.id}/late-fee`, { amount: 25 }));
  assert.equal((await inv(fresh.id)).total, 1040);
  // The report lists them, waived included.
  const rep = ok(await owner.get(`/api/reports/run/late_fees?from=${today}&to=${next}`));
  const mine = rep.rows.filter(r => r.customer === 'Slow Payer Inc');
  assert.equal(mine.length, 4);
  assert.equal(mine.filter(r => /^Waived/.test(r.status)).length, 1);
  ok(await owner.put('/api/settings', { late_fees: '0' }));
});

test('past-due reminders: one message per customer on each reminder day, never repeated', async () => {
  ok(await owner.put('/api/settings', { past_due_reminders: '1', past_due_days: '3,15,30' }));
  const c = await customer('Remind Me Co', { type: 'commercial' });
  const a = await invoice(c.id, 120, { issue: addDays(today, -50), due: addDays(today, -20) });
  const b = await invoice(c.id, 60, { issue: addDays(today, -34), due: addDays(today, -4) });
  const due = remindersDue(db, today).find(r => r.customer === 'Remind Me Co');
  assert.deepEqual(due.invoices.map(i => [i.id, i.stage]), [[a.id, 15], [b.id, 3]]);
  db.prepare('DELETE FROM notifications').run();
  await runCollections(db, { today });
  await notifyIdle();
  const mails = db.prepare("SELECT to_addr, subject, body FROM notifications WHERE channel = 'email' AND to_addr = 'remind.me.co@example.com'").all();
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /Past due: \$180\.00/);
  assert.match(mails[0].body, new RegExp(`Invoice #${a.number}`));
  assert.match(mails[0].body, new RegExp(`Invoice #${b.number}`));
  // Run again: already reminded at these stages.
  assert.ok(!remindersDue(db, today).some(r => r.customer === 'Remind Me Co'));
  // 5 days later neither has reached its next stage; 11 days later a is at 31 days (stage 30) and b at 15.
  assert.ok(!remindersDue(db, addDays(today, 5)).some(r => r.customer === 'Remind Me Co'));
  const later = remindersDue(db, addDays(today, 11)).find(r => r.customer === 'Remind Me Co');
  assert.deepEqual(later.invoices.map(i => [i.id, i.stage]), [[a.id, 30], [b.id, 15]]);
  // The office's summary email.
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE to_addr = 'office@collect.example' AND subject LIKE 'Collections:%'").get());
  // By hand from the invoice.
  const r = ok(await owner.post(`/api/invoices/${a.id}/remind`));
  assert.match(r.via, /email/);
  ok(await owner.put('/api/settings', { past_due_reminders: '0' }));
});

test('statement: balance forward, activity with running balance, aging; PDF, email, public link', async () => {
  const c = await customer('Statement Shop', { type: 'commercial' });
  const sep = await invoice(c.id, 100, { issue: '2026-09-15', due: '2026-10-15' });
  ok(await owner.post('/api/r/payments', { invoice_id: sep.id, amount: 100, method: 'check', reference: '1001', date: '2026-09-20' }));
  const oct = await invoice(c.id, 200, { issue: '2026-10-05', due: '2026-11-04' });
  ok(await owner.post('/api/r/payments', { invoice_id: oct.id, amount: 50, method: 'card', date: '2026-10-12' }));
  ok(await owner.post('/api/credits', { customer_id: c.id, amount: 25, reason: 'Service issue', date: '2026-10-20' }));
  const d = statementData(db, c.id, '2026-10-01', '2026-10-31');
  assert.equal(d.opening, 0);
  assert.equal(d.invoiced, 200);
  assert.equal(d.paid, 50);
  assert.equal(d.credited, 25);
  assert.equal(d.closing, 125);
  assert.deepEqual(d.lines.map(l => l.balance), [200, 150, 125]);
  assert.equal(d.aging.current, 125);
  assert.equal(d.past_due, 0);
  // As of the end of November the October invoice is past due.
  const nov = statementData(db, c.id, '2026-11-01', '2026-11-30');
  assert.equal(nov.opening, 125);
  assert.equal(nov.closing, 125);
  assert.equal(nov.aging.d30, 125);
  assert.equal(nov.past_due, 125);
  // Preview and PDF.
  assert.equal(ok(await owner.get(`/api/customers/${c.id}/statement?from=2026-10-01&to=2026-10-31`)).closing, 125);
  const pdf = await owner.get(`/api/customers/${c.id}/statement/pdf?from=2026-10-01&to=2026-10-31`);
  assert.equal(pdf.type, 'application/pdf');
  assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
  // Save and email it.
  db.prepare('DELETE FROM notifications').run();
  const sent = ok(await owner.post(`/api/customers/${c.id}/statement`, { from: '2026-10-01', to: '2026-10-31' }));
  assert.equal(sent.sent_to, 'statement.shop@example.com');
  await notifyIdle();
  const mail = db.prepare("SELECT subject, body FROM notifications WHERE to_addr = 'statement.shop@example.com'").get();
  assert.match(mail.subject, /statement — \$125\.00 due/);
  assert.match(mail.body, /\[Attached: Statement-Statement-Shop-2026-10-31\.pdf\]/);
  const token = db.prepare('SELECT token FROM customer_statements WHERE id = ?').get(sent.id).token;
  const pub = await client().get(`/api/public/statement/${token}`);
  assert.equal(pub.type, 'application/pdf');
  assert.equal((await client().get('/api/public/statement/nope')).status, 404);
  assert.ok(ok(await owner.get('/api/statements')).some(s => s.id === sent.id && s.closing === 125));
});

test('automatic statements go out on the statement day to customers who owe at least the minimum', async () => {
  ok(await owner.put('/api/settings', { auto_statements: '1', statement_day: '1', statement_min_balance: '1' }));
  db.prepare('DELETE FROM notifications').run();
  const r = await runAutoStatements(db, { today: '2026-11-01' });
  assert.deepEqual(r.period, { from: '2026-10-01', to: '2026-10-31' });
  assert.ok(r.sent.includes('Statement Shop'));
  assert.ok(!r.sent.includes('Bea Homeowner')); // owes nothing
  const again = await runAutoStatements(db, { today: '2026-11-01' });
  assert.equal(again.sent.length, 0); // once per period
  assert.equal((await runAutoStatements(db, { today: '2026-11-02' })).period, null); // not the statement day
  ok(await owner.put('/api/settings', { auto_statements: '0' }));
});

test('QuickBooks: a credit memo goes over and is linked to the invoice it was used on', async () => {
  const set = db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of [['qbo_realm_id', '9130'], ['qbo_refresh', encrypt('ref')], ['qbo_access', encrypt('acc')], ['qbo_access_expires', String(Date.now() + 3600e3)], ['qbo_item_id', '1'], ['qbo_auto_sync', '0']]) set.run(k, v);
  const c = await customer('Books Credit LLC', { type: 'commercial' });
  const i = await invoice(c.id, 90);
  const cr = ok(await owner.post('/api/credits', { customer_id: c.id, amount: 30, reason: 'Billing error' }));
  qboSeen.length = 0;
  const res = await syncAll(db, {});
  assert.deepEqual(res.errors.filter(e => /Books Credit|CM-/.test(e)), []);
  const memo = qboSeen.find(s => s.method === 'POST' && /\/creditmemo$/.test(s.path) && s.body.DocNumber === cr.number);
  assert.ok(memo, 'credit memo sent');
  assert.equal(memo.body.Line[0].Amount, 30);
  const link = qboSeen.find(s => s.method === 'POST' && /\/payment$/.test(s.path) && s.body.TotalAmt === 0);
  assert.ok(link, 'credit linked with a $0 payment');
  assert.deepEqual(link.body.Line.map(l => l.LinkedTxn[0].TxnType).sort(), ['CreditMemo', 'Invoice']);
  // Voiding it here removes the link and the memo in QuickBooks.
  qboSeen.length = 0;
  ok(await owner.post(`/api/credits/${cr.id}/void`, {}));
  await syncAll(db, {});
  assert.ok(qboSeen.some(s => /\/payment$/.test(s.path) && s.search.includes('operation=delete')));
  assert.ok(qboSeen.some(s => /\/creditmemo$/.test(s.path) && s.search.includes('operation=delete')));
  assert.equal((await inv(i.id)).balance, 90);
});
