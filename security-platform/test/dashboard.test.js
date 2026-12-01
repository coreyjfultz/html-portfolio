// Customizable dashboards (per person, role defaults) and the jobs map.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'secureops-dash-'));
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
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), acct = client(), tech = client(), tech2 = client(), hr = client(), acct2 = client();
const ids = {};
const today = todayLocal();

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Dash Co' });
  ids.t1 = (await owner.post('/api/r/technicians', { name: 'Tess', color: '#ff0000' })).data.id;
  ids.t2 = (await owner.post('/api/r/technicians', { name: 'Tom', color: '#00ff00' })).data.id;
  for (const [c, email, role, extra] of [[acct, 'acct@example.com', 'accounting', {}], [acct2, 'acct2@example.com', 'accounting', {}], [tech, 'tess@example.com', 'technician', { technician_id: ids.t1 }], [tech2, 'tom@example.com', 'technician', { technician_id: ids.t2 }], [hr, 'hr@example.com', 'hr', {}]]) {
    const r = await owner.post('/api/users', { name: email.split('@')[0], email, password: 'password123', role, ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
  const cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Becker Dental', type: 'commercial', service_address: '1 Main St', service_city: 'Springfield', service_state: 'OH', service_zip: '45501', lat: 39.92, lng: -83.81 })).data.id;
  const cust2 = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'No Address LLC', type: 'commercial' })).data.id;
  const mk = async (data) => { const r = await owner.post('/api/r/service_calls', { allow_conflict: true, ...data }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data.id; };
  ids.c1 = await mk({ customer_id: cust, title: 'Camera down', technician_id: ids.t1, scheduled_start: `${today}T09:00`, duration_hours: 1 });
  ids.c2 = await mk({ customer_id: cust, title: 'Keypad', technician_id: ids.t2, scheduled_start: `${today}T13:00`, duration_hours: 1 });
  ids.c3 = await mk({ customer_id: cust2, title: 'Survey', scheduled_start: `${today}T15:00`, duration_hours: 1 });
  ids.c4 = await mk({ customer_id: cust, title: 'Unscheduled repair' });
});

test('each role starts with a sensible layout; Needs attention is always first', async () => {
  const o = (await owner.get('/api/dashboard/layout')).data;
  assert.equal(o.cards[0], 'attention');
  assert.ok(o.cards.includes('numbers') && o.cards.includes('map') && o.cards.includes('ontest'));
  assert.equal(o.personal, false);
  const a = (await acct.get('/api/dashboard/layout')).data;
  assert.ok(a.cards.includes('billing') && a.cards.includes('overdue'));
  assert.ok(!a.cards.includes('ontest'), 'accounting does not start with accounts on test');
  const t = (await tech.get('/api/dashboard/layout')).data;
  assert.ok(t.cards.includes('map') && t.cards.includes('ontest'));
  assert.ok(!t.available.includes('billing') && !t.available.includes('overdue'), 'technicians cannot add billing cards');
  const h = (await hr.get('/api/dashboard/layout')).data;
  assert.deepEqual(h.cards, ['attention', 'clock', 'tasks']);
  assert.ok(!h.available.includes('schedule'));
});

test('everyone can customize their own; cards they may not see are dropped', async () => {
  const r = await tech.put('/api/dashboard/layout', { cards: ['map', 'billing', 'clock', 'map', 'nonsense'] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.cards, ['attention', 'map', 'clock']);
  assert.equal(r.data.personal, true);
  assert.deepEqual((await tech.get('/api/dashboard/layout')).data.cards, ['attention', 'map', 'clock']);
  // Hiding "Needs attention" isn't possible.
  assert.equal((await acct.put('/api/dashboard/layout', { cards: ['numbers'] })).data.cards[0], 'attention');
  const reset = await tech.put('/api/dashboard/layout', { reset: true });
  assert.equal(reset.data.personal, false);
  assert.ok(reset.data.cards.includes('ontest'));
});

test('owners set each role’s default; people who customized keep theirs', async () => {
  assert.equal((await acct.get('/api/dashboard/defaults')).status, 403);
  assert.equal((await acct.put('/api/dashboard/defaults', { role: 'accounting', cards: ['numbers'] })).status, 403);
  const d = (await owner.get('/api/dashboard/defaults')).data;
  assert.ok(d.roles.find(r => r.role === 'technician'));
  const r = await owner.put('/api/dashboard/defaults', { role: 'accounting', cards: ['overdue', 'numbers', 'map'] });
  assert.deepEqual(r.data.cards, ['attention', 'overdue', 'numbers', 'map']);
  // acct customized earlier (numbers only); acct2 didn't.
  assert.deepEqual((await acct.get('/api/dashboard/layout')).data.cards, ['attention', 'numbers']);
  assert.deepEqual((await acct2.get('/api/dashboard/layout')).data.cards, ['attention', 'overdue', 'numbers', 'map']);
  await owner.put('/api/dashboard/defaults', { role: 'accounting', reset: true });
  assert.ok((await acct2.get('/api/dashboard/layout')).data.cards.includes('billing'));
  // The defaults can't be changed through the general settings form.
  await owner.put('/api/settings', { dashboard_defaults: '{"accounting":["map"]}' });
  assert.ok((await acct2.get('/api/dashboard/layout')).data.cards.includes('billing'));
});

test('jobs map: the office sees every job with its position; techs only their own', async () => {
  const o = (await owner.get(`/api/jobs-map?from=${today}&to=${today}`)).data;
  assert.equal(o.calls.length, 3);
  const c1 = o.calls.find(c => c.id === ids.c1);
  assert.deepEqual(c1.point, { lat: 39.92, lng: -83.81 });
  assert.equal(c1.address, '1 Main St');
  assert.equal(c1.city, 'Springfield');
  assert.equal(c1.color, '#ff0000');
  assert.equal(o.missing, 1, 'the customer without coordinates is counted, not plotted');
  assert.equal(o.technicians.length, 2);
  assert.equal((await owner.get(`/api/jobs-map?from=${today}&technician_id=${ids.t2}`)).data.calls.length, 1);
  assert.equal((await owner.get(`/api/jobs-map?from=${today}&technician_id=none`)).data.calls.length, 1);
  assert.equal((await owner.get(`/api/jobs-map?from=${today}&unscheduled=1`)).data.calls.length, 4);
  const t = (await tech.get(`/api/jobs-map?from=${today}&technician_id=${ids.t2}&unscheduled=1`)).data;
  assert.deepEqual(t.calls.map(c => c.id), [ids.c1], 'a technician sees only their own scheduled jobs');
  assert.deepEqual(t.technicians, []);
  assert.equal((await hr.get('/api/jobs-map')).status, 403);
});

test('open emergencies show in Needs attention for the office and techs, not accounting', async () => {
  const r = await owner.post('/api/r/service_calls', { customer_id: (await owner.get(`/api/r/service_calls/${ids.c1}`)).data.customer_id, title: 'Panel in alarm', priority: 'emergency', technician_id: ids.t1, scheduled_start: `${today}T18:00`, duration_hours: 1, allow_conflict: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok((await owner.get('/api/dashboard')).data.emergencies >= 1);
  assert.ok((await tech.get('/api/dashboard')).data.emergencies >= 1, 'the assigned tech sees it');
  assert.equal((await acct.get('/api/dashboard')).data.emergencies, 0);
});
