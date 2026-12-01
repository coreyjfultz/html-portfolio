// Time-off requests, approval, and scheduling blocks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'secureops-off-'));
process.env.DATA_DIR = tmp;
process.env.SMTP_HOST = 'json';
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
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { cookie, 'X-Requested-With': 'SecureOps', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), tess = client();
const ids = {};
const day = n => { const d = new Date(Date.now() + n * 864e5); const p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Off Co' });
  ids.tech = (await owner.post('/api/r/technicians', { name: 'Tess', phone: '555-201-0001' })).data.id;
  ids.user = (await owner.post('/api/users', { name: 'Tess Tech', email: 'tess@example.com', password: 'password123', role: 'technician', technician_id: ids.tech })).data.id;
  await tess.post('/api/auth/login', { email: 'tess@example.com', password: 'password123' });
  ids.cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Acme', type: 'commercial' })).data.id;
  ids.job = (await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Already booked', technician_id: ids.tech, scheduled_start: `${day(10)}T09:00`, duration_hours: 2 })).data.id;
});

test('a tech requests time off; the office sees the clash with a booked job and approves', async () => {
  assert.equal((await tess.post('/api/time-off', { kind: 'vacation', start_date: day(12), end_date: day(10) })).status, 400, 'end before start');
  const r = await tess.post('/api/time-off', { kind: 'vacation', start_date: day(10), end_date: day(12), note: 'Family trip' });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'pending');
  assert.equal(r.data.clashes.jobs.length, 1, 'the booked job is flagged');
  ids.req = r.data.id;
  assert.equal((await tess.post('/api/time-off', { kind: 'personal', start_date: day(11), end_date: day(11) })).status, 409, 'no overlapping requests');
  const alert = (await owner.get('/api/alerts')).data.find(a => a.kind === 'time_off');
  assert.match(alert.title, /Tess Tech requested time off/);
  assert.match(alert.body, /1 job\(s\) already booked/);
  assert.equal((await tess.post(`/api/time-off/${ids.req}/decide`, { decision: 'approve' })).status, 403, 'techs can’t approve');
  const list = (await owner.get('/api/time-off')).data;
  assert.equal(list.find(x => x.id === ids.req).clashes.jobs[0].title, 'Already booked');
  const d = (await owner.post(`/api/time-off/${ids.req}/decide`, { decision: 'approve', note: 'Enjoy!' })).data;
  assert.equal(d.status, 'approved');
  assert.equal(d.clashes.jobs.length, 1, 'reminds the office to reassign');
  assert.ok(!(await owner.get('/api/alerts')).data.some(a => a.kind === 'time_off'));
  await notifyIdle();
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE related_type = 'time_off' AND body LIKE '%was approved — Enjoy!%'").get(), 'the tech is told');
});

test('approved time off blocks booking (owners can override), shows on calendars, and who’s out', async () => {
  let r = await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'New job', technician_id: ids.tech, scheduled_start: `${day(11)}T13:00`, duration_hours: 1 });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /Tess Tech is off \(vacation\)/);
  assert.equal(r.data.canOverride, true);
  r = await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'New job', technician_id: ids.tech, scheduled_start: `${day(11)}T13:00`, duration_hours: 1, allow_conflict: true });
  assert.equal(r.status, 200, 'book anyway');
  assert.equal((await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'After', technician_id: ids.tech, scheduled_start: `${day(13)}T09:00` })).status, 200, 'fine the day after');
  const out = (await tess.get(`/api/time-off/out?from=${day(9)}&to=${day(14)}`)).data;
  assert.equal(out.length, 1);
  assert.equal(out[0].user_name, 'Tess Tech');
  assert.equal(out[0].note, undefined, 'everyone sees who’s out, not why');
  const token = db.prepare('SELECT calendar_token FROM technicians WHERE id = ?').get(ids.tech).calendar_token;
  const ics = await (await fetch(`${base}/api/cal/tech-${token}.ics`)).text();
  assert.match(ics, /SUMMARY:Time off \(vacation\)/);
  assert.match(ics, new RegExp(`DTSTART;VALUE=DATE:${day(10).replace(/-/g, '')}`));
});

test('part-day requests, denial, cancelling, and the office adding time off directly', async () => {
  const r = (await tess.post('/api/time-off', { kind: 'personal', all_day: false, starts_at: `${day(20)}T13:00`, ends_at: `${day(20)}T17:00`, note: 'Dentist' })).data;
  assert.equal(r.all_day, 0);
  await owner.post(`/api/time-off/${r.id}/decide`, { decision: 'deny', note: 'Big install that day' });
  assert.equal((await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Install', technician_id: ids.tech, scheduled_start: `${day(20)}T14:00` })).status, 200, 'denied requests don’t block');
  const mine = (await tess.get('/api/time-off')).data;
  assert.equal(mine.find(x => x.id === r.id).status, 'denied');
  assert.equal(mine.find(x => x.id === r.id).decision_note, 'Big install that day');
  // Cancel the approved vacation
  assert.equal((await tess.post(`/api/time-off/${ids.req}/cancel`)).status, 200);
  assert.equal((await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Now free', technician_id: ids.tech, scheduled_start: `${day(12)}T09:00` })).status, 200);
  // Office adds sick time for her, approved straight away
  const sick = (await owner.post('/api/time-off', { user_id: ids.user, kind: 'sick', start_date: day(30), end_date: day(30), approve: true })).data;
  assert.equal(sick.status, 'approved');
  assert.equal(sick.decided_by, 'Olivia Owner');
});

test('balances: yearly allowance + carryover − approved time off; requests over the balance are refused', async () => {
  const yr = Number(day(40).slice(0, 4));
  let b = (await tess.get(`/api/pto/balances?year=${yr}`)).data.balances;
  assert.equal(b.vacation.allowance, 80, 'company default');
  await owner.put(`/api/pto/allowances/${ids.user}`, { year: yr, vacation: 40, sick: 24, personal: 8, carry_vacation: 8, carry_sick: 0, carry_personal: 0 });
  b = (await tess.get(`/api/pto/balances?year=${yr}`)).data.balances;
  assert.deepEqual([b.vacation.total, b.sick.total], [48, 24]);
  // Find a Monday ~6 weeks out so the week is 5 workdays
  let mon = day(42); while (new Date(mon + 'T12:00:00').getDay() !== 1) mon = new Date(new Date(mon + 'T12:00:00').getTime() + 864e5).toISOString().slice(0, 10);
  const fri = new Date(new Date(mon + 'T12:00:00').getTime() + 4 * 864e5).toISOString().slice(0, 10);
  const sun = new Date(new Date(mon + 'T12:00:00').getTime() + 6 * 864e5).toISOString().slice(0, 10);
  const r = (await tess.post('/api/time-off', { kind: 'vacation', start_date: mon, end_date: sun })).data;
  assert.equal(r.hours, 40, 'weekends don’t count');
  b = (await tess.get(`/api/pto/balances?year=${yr}`)).data.balances;
  assert.deepEqual([b.vacation.pending, b.vacation.remaining, b.vacation.available], [40, 48, 8]);
  const nextMon = new Date(new Date(mon + 'T12:00:00').getTime() + 7 * 864e5).toISOString().slice(0, 10);
  const nextWed = new Date(new Date(mon + 'T12:00:00').getTime() + 9 * 864e5).toISOString().slice(0, 10);
  const over = await tess.post('/api/time-off', { kind: 'vacation', start_date: nextMon, end_date: nextWed });
  assert.equal(over.status, 400);
  assert.match(over.data.error, /24 hours of vacation time, and 8 hours are left/);
  await owner.post(`/api/time-off/${r.id}/decide`, { decision: 'approve' });
  b = (await tess.get(`/api/pto/balances?year=${yr}`)).data.balances;
  assert.deepEqual([b.vacation.used, b.vacation.remaining], [40, 8]);
  assert.equal((await tess.get('/api/pto/balances?all=1')).status, 403);
  assert.ok((await owner.get(`/api/pto/balances?all=1&year=${yr}`)).data.some(u => u.name === 'Tess Tech' && u.balances.vacation.used === 40));
  ids.fri = fri;
});

test('company holidays: US preset with observed dates, not counted as time off, on calendars, booking asks first', async () => {
  const pre = (await owner.get('/api/holidays/presets?year=2027')).data;
  assert.equal(pre.find(h => h.key === 'independence').date, '2027-07-05', 'July 4 2027 is a Sunday → observed Monday');
  assert.equal(pre.find(h => h.key === 'thanksgiving').date, '2027-11-25');
  assert.equal(pre.find(h => h.key === 'memorial').date, '2027-05-31');
  // A weekday after the vacation week booked above (a fixed offset can land inside it).
  const h = new Date(new Date(ids.fri + 'T12:00:00').getTime() + 4 * 864e5).toISOString().slice(0, 10);
  await owner.post('/api/holidays', { holidays: [{ date: h, name: 'Company picnic' }] });
  assert.equal((await tess.post('/api/holidays', { date: h, name: 'x' })).status, 403);
  assert.equal((await tess.get(`/api/holidays?from=${day(0)}&to=${day(60)}`)).data[0].name, 'Company picnic');
  const r = await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Holiday job', technician_id: ids.tech, scheduled_start: `${h}T10:00` });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /company holiday \(Company picnic\)/);
  assert.equal((await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Emergency', priority: 'emergency', technician_id: ids.tech, scheduled_start: `${h}T11:00`, allow_conflict: true })).status, 200);
  const token = db.prepare('SELECT calendar_token FROM technicians WHERE id = ?').get(ids.tech).calendar_token;
  assert.match(await (await fetch(`${base}/api/cal/tech-${token}.ics`)).text(), /SUMMARY:Company picnic — office closed/);
  // A holiday inside a vacation isn't charged
  const wd = new Date(h + 'T12:00:00').getDay();
  if (wd >= 1 && wd <= 5) {
    await owner.put(`/api/pto/allowances/${ids.user}`, { year: Number(h.slice(0, 4)), vacation: 200, sick: 0, personal: 0, carry_vacation: 0, carry_sick: 0, carry_personal: 0 });
    const v = (await tess.post('/api/time-off', { kind: 'vacation', start_date: h, end_date: h })).data;
    assert.equal(v.hours, 0);
  }
});
