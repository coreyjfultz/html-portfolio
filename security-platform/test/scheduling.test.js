// Technician reminders, the morning list, the 15-day heads-up, automatic inspection work orders,
// and the dashboard's inspections card.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-scheduling-'));
process.env.DATA_DIR = tmp;
Object.assign(process.env, { SMTP_HOST: 'json', MAIL_FROM: 'office@test.example' });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { notifyIdle } = await import('../server/notify.js');
const { addDays, todayLocal } = await import('../server/resources.js');
const { sendJobReminders, sendDaySummaries, runInspectionPlanner } = await import('../server/scheduling.js');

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
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), tech = client();
const ids = {};
const pad = n => String(n).padStart(2, '0');
const stamp = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Sched Co' });
  await owner.put('/api/settings', { company_email: 'office@example.com', require_photos: '0', require_signature: '0', require_parts: '0', tech_reminder_sms: '1' });
  ids.tech = (await owner.post('/api/r/technicians', { name: 'Ted Tech', phone: '555-0199' })).data.id;
  assert.equal((await owner.post('/api/users', { name: 'Ted Tech', email: 'ted@example.com', password: 'password123', role: 'technician', technician_id: ids.tech })).status, 200);
  await tech.post('/api/auth/login', { email: 'ted@example.com', password: 'password123' });
  ids.cust = (await owner.post('/api/r/customers', { name: 'Harbor Plaza', type: 'commercial', phone: '555-0100', status: 'active', stage: 'active' })).data.id;
});

test('technicians get a reminder about an hour before each job, once; rescheduling resets it', async () => {
  const soon = stamp(new Date(Date.now() + 40 * 60e3));
  const later = stamp(new Date(Date.now() + 5 * 3600e3));
  const a = (await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Panel trouble', technician_id: ids.tech, scheduled_start: soon, status: 'scheduled' })).data;
  const b = (await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Camera aim', technician_id: ids.tech, scheduled_start: later, status: 'scheduled' })).data;
  assert.equal(sendJobReminders(db).sent, 1, 'only the job within the hour');
  assert.ok(db.prepare('SELECT tech_reminded_at FROM service_calls WHERE id = ?').get(a.id).tech_reminded_at);
  assert.equal(db.prepare('SELECT tech_reminded_at FROM service_calls WHERE id = ?').get(b.id).tech_reminded_at, null);
  assert.equal(sendJobReminders(db).sent, 0, 'never twice');
  await notifyIdle();
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE channel = 'sms' AND related_type = 'tech_reminder' AND related_id = ?").get(a.id), 'texted too (setting on)');
  // Moved to an hour from now → reminded again for the new time.
  await owner.put(`/api/r/service_calls/${a.id}`, { scheduled_start: stamp(new Date(Date.now() + 50 * 60e3)) });
  assert.equal(db.prepare('SELECT tech_reminded_at FROM service_calls WHERE id = ?').get(a.id).tech_reminded_at, null);
  assert.equal(sendJobReminders(db).sent, 1);
  await owner.put('/api/settings', { tech_reminders: '0' });
  await owner.put(`/api/r/service_calls/${b.id}`, { scheduled_start: stamp(new Date(Date.now() + 20 * 60e3)) });
  assert.equal(sendJobReminders(db).sent, 0, 'can be turned off');
  await owner.put('/api/settings', { tech_reminders: '1' });
});

test('the morning list goes to each technician with jobs today', async () => {
  const r = sendDaySummaries(db, todayLocal());
  assert.equal(r.sent, 1);
  await notifyIdle();
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE channel = 'email' AND to_addr = 'ted@example.com' AND subject LIKE 'Your jobs today%'").get());
  assert.equal(sendDaySummaries(db, addDays(todayLocal(), 40)).sent, 0, 'nothing that day, nothing sent');
});

test('inspections: heads-up 15 days ahead, a work order a week ahead (once), done → next due date', async () => {
  const today = todayLocal();
  const far = (await owner.post('/api/r/fire_systems', { customer_id: ids.cust, system_type: 'fire alarm', location: 'Building A', next_inspection: addDays(today, 12), inspection_interval_months: 12 })).data;
  const near = (await owner.post('/api/r/fire_systems', { customer_id: ids.cust, system_type: 'fire alarm', location: 'Building B', next_inspection: addDays(today, 5), inspection_interval_months: 6 })).data;
  const way = (await owner.post('/api/r/fire_systems', { customer_id: ids.cust, system_type: 'fire alarm', location: 'Building C', next_inspection: addDays(today, 60) })).data;
  assert.ok(far.id && near.id && way.id);
  const r1 = runInspectionPlanner(db, { today });
  assert.equal(r1.noticed.length, 2, 'both within 15 days, not the one in 60');
  assert.equal(r1.created.length, 1, 'only the one within a week gets a work order');
  const job = (await owner.get(`/api/r/service_calls/${r1.created[0].service_call_id}`)).data;
  assert.equal(job.status, 'new');
  assert.equal(job.technician_id, null);
  assert.equal(job.call_type, 'inspection');
  assert.match(job.description, /Automatic work order/);
  await notifyIdle();
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE to_addr = 'office@example.com' AND subject LIKE 'Coming due in the next 15 days: 2%'").get());
  assert.ok(db.prepare("SELECT 1 FROM alerts WHERE kind = 'inspections_coming'").get());
  // Running again changes nothing.
  const r2 = runInspectionPlanner(db, { today });
  assert.equal(r2.noticed.length + r2.created.length, 0);
  // Six days later Building A comes inside the week: it joins the open inspection job (one visit).
  const r3 = runInspectionPlanner(db, { today: addDays(today, 6) });
  assert.equal(r3.created.length, 0);
  assert.equal(r3.joined, 1);
  assert.match(db.prepare('SELECT description FROM service_calls WHERE id = ?').get(r1.created[0].service_call_id).description, /Also due/);
  // Dashboard: next 30 days, with the work order.
  const dash = (await owner.get('/api/dashboard')).data;
  const row = dash.inspections.find(m => m.ids[0] === near.id);
  assert.equal(row.work_order.service_call_id, job.id);
  assert.equal(dash.toSchedule.some(x => x.id === job.id), true, 'under Needs scheduling');
  assert.equal(dash.inspections.some(m => m.ids[0] === way.id), false);
  // Completing the job sets the next due date from the interval.
  await owner.put(`/api/r/service_calls/${job.id}`, { technician_id: ids.tech, scheduled_start: `${today}T09:00`, status: 'scheduled' });
  const done = await tech.put(`/api/r/service_calls/${job.id}`, { status: 'completed', no_parts_used: true });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const sys = (await owner.get(`/api/r/fire_systems/${near.id}`)).data;
  assert.equal(sys.last_inspection, today);
  assert.ok(sys.next_inspection > addDays(today, 170), `6 months on, got ${sys.next_inspection}`);
  const sysA = (await owner.get(`/api/r/fire_systems/${far.id}`)).data;
  assert.equal(sysA.last_inspection, today, 'the joined system is done too');
});

test('inspections: overdue ones are listed apart from what is coming due, with the year when it is not this year', async () => {
  const today = todayLocal();
  const lastYear = `${Number(today.slice(0, 4)) - 1}-05-01`;
  const old = (await owner.post('/api/r/fire_systems', { customer_id: ids.cust, system_type: 'fire alarm', location: 'Warehouse D', next_inspection: lastYear })).data;
  const soon = (await owner.post('/api/r/fire_systems', { customer_id: ids.cust, system_type: 'fire alarm', location: 'Annex E', next_inspection: addDays(today, 3) })).data;
  assert.ok(old.id && soon.id);
  const r = runInspectionPlanner(db, { today });
  assert.equal(r.noticed.length, 2);
  const alert = db.prepare("SELECT title, body FROM alerts WHERE kind = 'inspections_overdue' ORDER BY id DESC").get();
  assert.equal(alert.title, '1 inspection / service overdue');
  assert.match(alert.body, /Warehouse D/);
  assert.match(alert.body, new RegExp(`May 1, ${lastYear.slice(0, 4)}`), 'shows the year');
  assert.match(alert.body, /(months|years?) overdue/);
  assert.doesNotMatch(alert.body, /Annex E/, 'the upcoming one is not in the overdue alert');
  await notifyIdle();
  const mail = db.prepare("SELECT subject, body FROM notifications WHERE to_addr = 'office@example.com' AND subject LIKE 'Coming due in the next 15 days: 1 inspection & service (and 1 overdue)' ORDER BY id DESC").get();
  assert.ok(mail, 'one email with both');
  const [due, late] = mail.body.split('Already overdue');
  assert.match(due, /Annex E/);
  assert.doesNotMatch(due, /Warehouse D/);
  assert.match(late, /Warehouse D/);
});

test('dispatch board data: who is out shows for the dates asked', async () => {
  const userId = db.prepare("SELECT id FROM users WHERE email = 'ted@example.com'").get().id;
  const d = addDays(todayLocal(), 3);
  const r = await owner.post('/api/time-off', { user_id: userId, kind: 'vacation', start_date: d, end_date: addDays(d, 2), all_day: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const id = r.data.id;
  if (r.data.status !== 'approved') await owner.post(`/api/time-off/${id}/decide`, { decision: 'approve' });
  const out = (await tech.get(`/api/time-off/out?from=${addDays(d, 1)}&to=${addDays(d, 1)}`)).data;
  assert.ok(out.some(o => o.technician_id === ids.tech), 'shows as out');
  const none = (await tech.get(`/api/time-off/out?from=${addDays(d, 10)}&to=${addDays(d, 10)}`)).data;
  assert.equal(none.length, 0);
});
