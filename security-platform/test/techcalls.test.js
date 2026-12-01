// Technicians work the jobs the office books for them: they don't create, reschedule, reassign,
// cancel or delete service calls (unless the owner lets techs create them, e.g. for on-call).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-techcalls-'));
process.env.DATA_DIR = tmp;
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { todayLocal } = await import('../server/resources.js');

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
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: u => call('DELETE', u) };
}
const owner = client(), admin = client(), tech = client();
const ids = {};
const today = todayLocal();

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Tech Rules Co' });
  ids.t1 = (await owner.post('/api/r/technicians', { name: 'Tess' })).data.id;
  ids.t2 = (await owner.post('/api/r/technicians', { name: 'Tom' })).data.id;
  for (const [c, email, role, extra] of [[admin, 'admin@example.com', 'admin', {}], [tech, 'tess@example.com', 'technician', { technician_id: ids.t1 }]]) {
    const r = await owner.post('/api/users', { name: email.split('@')[0], email, password: 'password123', role, ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
  await owner.put('/api/settings', { readiness_required: '0' });
  ids.cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Becker Dental', type: 'commercial' })).data.id;
  const r = await admin.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Camera down', technician_id: ids.t1, scheduled_start: `${today}T09:00`, duration_hours: 1, status: 'scheduled', allow_conflict: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ids.call = r.data.id;
});

test('a technician cannot create a service call (by default)', async () => {
  const s = (await tech.get('/api/settings')).data;
  assert.equal(s.techs_create_calls, '0', 'techs can read the setting so the app can hide the buttons');
  const r = await tech.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Extra work', allow_conflict: true });
  assert.equal(r.status, 403);
  assert.match(r.data.error, /office/);
});

test('a technician works their job but cannot reschedule, reassign, cancel or delete it', async () => {
  const call = (await tech.get(`/api/r/service_calls/${ids.call}`)).data;
  // the whole record sent back unchanged (as the edit form does) is fine
  let r = await tech.put(`/api/r/service_calls/${ids.call}`, { ...call, notes: 'Gate code 1234' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await tech.put(`/api/r/service_calls/${ids.call}`, { status: 'in progress' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  for (const change of [{ scheduled_start: `${today}T14:00` }, { technician_id: ids.t2 }, { duration_hours: 3 }, { technician_id: null }]) {
    r = await tech.put(`/api/r/service_calls/${ids.call}`, { ...change, allow_conflict: true });
    assert.equal(r.status, 403, JSON.stringify(change));
    assert.match(r.data.error, /office/);
  }
  r = await tech.put(`/api/r/service_calls/${ids.call}`, { status: 'cancelled' });
  assert.equal(r.status, 403);
  r = await tech.put(`/api/r/service_calls/${ids.call}`, { status: 'on hold' });
  assert.equal(r.status, 200, 'putting a job on hold is still allowed');
  r = await tech.del(`/api/r/service_calls/${ids.call}`);
  assert.equal(r.status, 403);
  const after = (await owner.get(`/api/r/service_calls/${ids.call}`)).data;
  assert.equal(after.technician_id, ids.t1);
  assert.equal(after.scheduled_start, `${today}T09:00`);
});

test('the office still reschedules, reassigns and cancels', async () => {
  let r = await admin.put(`/api/r/service_calls/${ids.call}`, { scheduled_start: `${today}T15:00`, technician_id: ids.t2, allow_conflict: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await admin.put(`/api/r/service_calls/${ids.call}`, { status: 'cancelled' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
});

test('with "Technicians can create service calls" on, a tech can log one and it is theirs', async () => {
  assert.equal((await tech.put('/api/settings', { techs_create_calls: '1' })).status, 403, 'techs cannot flip the setting');
  assert.equal((await owner.put('/api/settings', { techs_create_calls: '1' })).status, 200);
  // (techs still only see customers on their schedule or with temporary access)
  assert.equal((await tech.post('/api/r/service_calls', { customer_id: ids.cust, title: 'x', allow_conflict: true })).status, 404);
  await admin.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Next week', technician_id: ids.t1, scheduled_start: `${today}T16:00`, duration_hours: 1, allow_conflict: true });
  const r = await tech.post('/api/r/service_calls', { customer_id: ids.cust, title: 'After-hours alarm', priority: 'emergency', allow_conflict: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.technician_id, ids.t1, 'assigned to the tech who made it');
  // still can't move it once booked
  const m = await tech.put(`/api/r/service_calls/${r.data.id}`, { technician_id: ids.t2 });
  assert.equal(m.status, 403);
  await owner.put('/api/settings', { techs_create_calls: '0' });
});
