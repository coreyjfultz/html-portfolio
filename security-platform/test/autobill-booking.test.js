// Automatic billing (invoices ahead of the month, email/mail, autopay with retries) and online booking.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-autobill-'));
process.env.DATA_DIR = tmp;
// Pretend Stripe: customer "cus_ok" pays, "cus_bad" is declined.
const charges = [];
const fake = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    const u = new URL(req.url, 'http://x');
    if (u.pathname.endsWith('/payment_methods')) return res.end(JSON.stringify({ data: [{ id: 'pm_1', type: 'card', card: { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 } }] }));
    if (/^\/v1\/customers\/cus_/.test(u.pathname)) return res.end(JSON.stringify({ invoice_settings: { default_payment_method: 'pm_1' } }));
    if (u.pathname === '/v1/payment_intents') {
      const p = new URLSearchParams(body); charges.push(Object.fromEntries(p));
      if (p.get('customer') === 'cus_bad') { res.statusCode = 402; return res.end(JSON.stringify({ error: { message: 'Your card was declined.' } })); }
      return res.end(JSON.stringify({ id: `pi_${charges.length}`, status: 'succeeded', amount_received: Number(p.get('amount')) }));
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
Object.assign(process.env, { SMTP_HOST: 'json', MAIL_FROM: 'office@test.example', STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_API_BASE: `http://127.0.0.1:${fake.address().port}` });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { runAutoBilling, invoicesToCreate, chargeDue } = await import('../server/autobill.js');
const { openSlots } = await import('../server/booking.js');
const { notifyIdle } = await import('../server/notify.js');
const { hashPassword } = await import('../server/security.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); for (const k of ['SMTP_HOST', 'MAIL_FROM', 'STRIPE_SECRET_KEY', 'STRIPE_API_BASE']) delete process.env[k]; fs.rmSync(tmp, { recursive: true, force: true }); });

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
const owner = client(), portal = client();
const ids = {};

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Bill Co' });
  await owner.put('/api/settings', { company_email: 'office@billco.example', public_url: 'https://app.billco.example', tax_rate: '0' });
  const mk = async (name, extra) => (await owner.post('/api/r/customers', { phone: '555-0100', name, type: 'residential', status: 'active', email: `${name.split(' ')[0].toLowerCase()}@example.com`, phone: '5550100000', ...extra })).data.id;
  ids.auto = await mk('Amy Auto', { autopay: 1 });
  ids.bad = await mk('Bob Bounce', { autopay: 1 });
  ids.mail = await mk('Meg Mail', { invoice_delivery: 'mail' });
  ids.email = await mk('Eli Email', {});
  db.prepare("UPDATE customers SET stripe_customer_id = 'cus_ok' WHERE id = ?").run(ids.auto);
  db.prepare("UPDATE customers SET stripe_customer_id = 'cus_bad' WHERE id = ?").run(ids.bad);
  for (const [c, amt, freq, start, days] of [[ids.auto, 30, 'monthly', '2027-01', 10], [ids.bad, 40, 'monthly', '2027-01', 10], [ids.mail, 25, 'monthly', '2027-01', 30], [ids.email, 100, 'quarterly', '2027-01', null]]) {
    const r = await owner.post('/api/r/recurring_charges', { customer_id: c, description: 'Monitoring', amount: amt, frequency: freq, start_month: start, days_in_advance: days, active: 1 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
});

test('nothing happens while it is off; the preview shows what would', async () => {
  const r = await runAutoBilling(db, { today: '2026-12-25' });
  assert.equal(r.skipped, 'Automatic billing is off');
  const pv = (await owner.get('/api/billing/auto/preview')).data;
  assert.ok(Array.isArray(pv.invoices));
  assert.equal((await owner.post('/api/billing/auto/run', {})).status, 400);
});

test('invoices are created N days before the month, and sent by email or mail', async () => {
  await owner.put('/api/settings', { auto_billing: '1', bill_days_ahead: '5' });
  // 30 days ahead of January 1st is December 2nd (as in WorkHorse's "next create day").
  assert.deepEqual(invoicesToCreate(db, '2026-12-01').map(x => x.customer.id), []);
  assert.deepEqual(invoicesToCreate(db, '2026-12-02').map(x => x.customer.id), [ids.mail]);
  // Dec 22: 10-day ones too, but not the default (5 days) quarterly one.
  assert.deepEqual(invoicesToCreate(db, '2026-12-22').map(x => x.customer.id).sort(), [ids.auto, ids.bad, ids.mail].sort());
  const r = await runAutoBilling(db, { today: '2026-12-27' });
  await notifyIdle();
  assert.equal(r.created.length, 4);
  const inv = c => db.prepare("SELECT * FROM invoices WHERE customer_id = ? AND kind = 'monthly' AND period = '2027-01'").get(c);
  assert.equal(inv(ids.auto).due_date, '2027-01-01');
  assert.equal(inv(ids.email).total, 300, 'quarterly: 3 months');
  const mails = db.prepare("SELECT to_addr, subject, body FROM notifications WHERE channel = 'email'").all();
  assert.ok(mails.some(m => m.to_addr === 'eli@example.com' && /pay/i.test(m.body) && m.body.includes('/api/public/pay/')), 'pay link');
  assert.ok(mails.some(m => m.to_addr === 'amy@example.com' && /charged to the card or bank account on file on 2027-01-01/.test(m.body)), 'autopay notice');
  assert.ok(!mails.some(m => m.to_addr === 'meg@example.com' && /^Invoice/.test(m.subject)), 'mail customers are not emailed the invoice');
  assert.ok(r.mail.length === 1);
  assert.ok(mails.some(m => m.to_addr === 'office@billco.example' && /Invoices created: 4/.test(m.body)), 'office summary');
  // Running again the same day changes nothing
  assert.equal((await runAutoBilling(db, { today: '2026-12-27' })).created.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM payments").get().n, 0, 'autopay waits for the due date');
});

test('autopay on the due date; declines are retried, then the office takes over', async () => {
  let r = await runAutoBilling(db, { today: '2027-01-01' });
  await notifyIdle();
  assert.equal(r.paid.length, 1);
  assert.equal(r.paid[0].customer, 'Amy Auto');
  assert.equal(db.prepare("SELECT status FROM invoices WHERE customer_id = ? AND period = '2027-01'").get(ids.auto).status, 'paid');
  assert.equal(r.declined.length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM alerts WHERE kind = 'autopay'").get().n, 1);
  const sms = db.prepare("SELECT body FROM notifications WHERE channel = 'sms' AND body LIKE '%couldn%'").get();
  assert.ok(sms, 'customer texted');
  const mail = db.prepare("SELECT body FROM notifications WHERE to_addr = 'bob@example.com' AND subject LIKE 'Payment declined%'").get();
  assert.match(mail.body, /Your card was declined/);
  assert.match(mail.body, /try again on Monday, January 4/);
  assert.match(mail.body, /portal#\/payment-methods/);
  // Not again until the retry day
  assert.equal((await runAutoBilling(db, { today: '2027-01-03' })).declined.length, 0);
  assert.equal((await runAutoBilling(db, { today: '2027-01-04' })).declined.length, 1);
  r = await runAutoBilling(db, { today: '2027-01-08' });
  assert.equal(r.gave_up.length, 1, 'third try is the last');
  assert.equal((await runAutoBilling(db, { today: '2027-01-20' })).declined.length + (await runAutoBilling(db, { today: '2027-01-21' })).gave_up.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM autopay_attempts WHERE result = 'failed'").get().n, 3);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'autopay failed'").get().n, 3, 'shows in the declines report');
  assert.equal(charges.length, 4);
});

test('the manual monthly run still works the same way', async () => {
  const pv = (await owner.post('/api/invoices/generate-monthly', { period: '2027-02', dry_run: true })).data;
  // Meg's February invoice was already made automatically (30 days ahead); the others are next.
  assert.deepEqual(pv.customers.map(c => c.name).sort(), ['Amy Auto', 'Bob Bounce']);
  assert.equal(chargeDue({ start_month: '2027-01', frequency: 'quarterly' }, '2027-04'), true);
  assert.equal(chargeDue({ start_month: '2027-01', frequency: 'quarterly' }, '2027-03'), false);
});

// ------------------------------------------------------------------ booking
test('online booking: open times from office hours, jobs, time off and holidays', async () => {
  // Off unless turned on: no times offered, customers just request.
  assert.equal((await owner.get('/api/settings')).data.online_booking, '0');
  await owner.put('/api/settings', { online_booking: '1', office_days: '1,2,3,4,5', office_open: '08:00', office_close: '16:00', booking_slot_hours: '2', booking_notice_hours: '0', booking_days: '10', booking_mode: 'confirm' });
  const t1 = (await owner.post('/api/r/technicians', { name: 'Ted One' })).data.id;
  ids.t1 = t1;
  db.prepare("DELETE FROM portal_users WHERE email = 'eli@example.com'").run();
  db.prepare("INSERT INTO portal_users (customer_id, name, email, password_hash, email_verified) VALUES (?, 'Eli Email', 'eli@example.com', ?, 1)").run(ids.email, hashPassword('portal-pass-1'));
  assert.equal((await portal.post('/api/portal/login', { email: 'eli@example.com', password: 'portal-pass-1' })).status, 200);
  let bk = (await portal.get('/api/portal/booking')).data;
  assert.equal(bk.on, true);
  const day = bk.days[0];
  assert.equal(day.slots.length > 0, true);
  assert.ok(bk.days.every(d => ![0, 6].includes(new Date(`${d.date}T12:00`).getDay())), 'office days only');
  // A job for the only technician takes that time away
  const slot = day.slots.at(-1);
  await owner.post('/api/r/service_calls', { customer_id: ids.auto, title: 'Busy', technician_id: t1, scheduled_start: slot.start, duration_hours: 2, status: 'scheduled' });
  bk = (await portal.get('/api/portal/booking')).data;
  assert.ok(!bk.days.find(d => d.date === day.date)?.slots.some(s => s.start === slot.start));
  // A holiday removes the day; time off removes the technician
  const day2 = bk.days.at(-1).date;
  db.prepare("INSERT INTO company_holidays (date, name) VALUES (?, 'Test day')").run(day2);
  assert.ok(!(await portal.get('/api/portal/booking')).data.days.some(d => d.date === day2));
  const uid = db.prepare('SELECT id FROM users LIMIT 1').get().id;
  const day3 = bk.days.at(-2).date;
  db.prepare("INSERT INTO time_off (user_id, technician_id, kind, starts_at, ends_at, all_day, status) VALUES (?,?, 'vacation', ?, ?, 1, 'approved')").run(uid, t1, day3, day3);
  assert.ok(!openSlots(db, ids.email).some(d => d.date === day3));
});

test('booking: held for the office to confirm, then instant mode assigns a technician', async () => {
  const bk = (await portal.get('/api/portal/booking')).data;
  const s1 = bk.days[1].slots[0];
  const r = await portal.post('/api/portal/book', { title: 'Keypad beeping', call_type: 'service', system_type: 'alarm', start: s1.start });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.confirmed, false);
  const c = db.prepare('SELECT * FROM service_calls WHERE number = ?').get(r.data.number);
  assert.equal(c.status, 'new');
  assert.equal(c.scheduled_start, s1.start);
  assert.equal(c.technician_id, null);
  // The held time is no longer offered (one technician)
  assert.ok(!(await portal.get('/api/portal/booking')).data.days[1].slots.some(s => s.start === s1.start));
  assert.equal((await portal.post('/api/portal/book', { title: 'Again', call_type: 'service', start: s1.start })).status, 409);
  await notifyIdle();
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE subject LIKE 'We received your booking%'").get());
  assert.ok(db.prepare("SELECT 1 FROM alerts WHERE title LIKE 'Booked online%'").get());
  // Instant
  await owner.put('/api/settings', { booking_mode: 'instant' });
  const s2 = (await portal.get('/api/portal/booking')).data.days[2].slots[0];
  const r2 = (await portal.post('/api/portal/book', { title: 'Camera offline', call_type: 'service', system_type: 'camera', start: s2.start })).data;
  assert.equal(r2.confirmed, true);
  assert.equal(r2.technician, 'Ted');
  assert.equal(db.prepare('SELECT status, technician_id FROM service_calls WHERE number = ?').get(r2.number).technician_id, ids.t1);
  // The customer can cancel what they booked
  const list = (await portal.get('/api/portal/service-calls')).data;
  const mine = list.find(x => x.number === r2.number);
  assert.equal(mine.can_cancel, true);
  assert.equal((await portal.post(`/api/portal/service-calls/${mine.id}/cancel`, {})).status, 200);
  assert.equal(db.prepare('SELECT status FROM service_calls WHERE id = ?').get(mine.id).status, 'cancelled');
  // Turned off: no times offered
  await owner.put('/api/settings', { online_booking: '0' });
  assert.equal((await portal.get('/api/portal/booking')).data.days.length, 0);
});
