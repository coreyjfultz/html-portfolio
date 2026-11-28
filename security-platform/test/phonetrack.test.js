// Optional phone location while on the clock.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-phonetrack-'));
process.env.DATA_DIR = tmp;
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { checkPhoneTracking, purgePhonePositions, DEFAULT_POLICY } = await import('../server/phonetrack.js');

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
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, headers: { cookie, 'X-Requested-With': 'SecureOps', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: u => call('DELETE', u) };
}
// What the phone app does in the background: no cookie, no app header, just the token.
const ping = async (token, body) => {
  const res = await fetch(base + '/api/inbound/phone-location', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), 'X-Device': 'Pixel 8' }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const owner = client(), tech = client(), acct = client();
const ids = {};

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Track Co' });
  ids.t1 = (await owner.post('/api/r/technicians', { name: 'Tess', color: '#ff0000' })).data.id;
  for (const [c, email, role, extra] of [[tech, 'tess@example.com', 'technician', { technician_id: ids.t1 }], [acct, 'acct@example.com', 'accounting', {}]]) {
    const r = await owner.post('/api/users', { name: email.split('@')[0], email, password: 'password123', role, ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    ids[role] = r.data.id;
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
});

test('off by default: nothing changes at clock-in', async () => {
  const me = (await tech.get('/api/tracking/me')).data;
  assert.equal(me.enabled, false);
  assert.equal(me.tracked, false);
  assert.equal((await tech.post('/api/timeclock/in', {})).status, 200);
  assert.equal((await tech.post('/api/tracking/me/start', {})).data.tracked, false);
  assert.equal((await tech.post('/api/timeclock/out', {})).status, 200);
});

test('turned on for technicians: read and accept the policy before clocking in', async () => {
  assert.equal((await tech.put('/api/settings', { phone_tracking: '1' })).status, 403, 'only the owner/admin turns it on');
  assert.equal((await owner.put('/api/settings', { phone_tracking: '1', phone_tracking_roles: 'technician' })).status, 200);
  const me = (await tech.get('/api/tracking/me')).data;
  assert.equal(me.tracked, true);
  assert.equal(me.acknowledged, false);
  assert.equal(me.policy, DEFAULT_POLICY);
  const blocked = await tech.post('/api/timeclock/in', {});
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, 'tracking_ack_required');
  assert.equal((await tech.post('/api/tracking/me/ack', { policy_hash: me.policy_hash })).status, 200);
  assert.equal((await tech.get('/api/tracking/me')).data.acknowledged, true);
  // accounting isn't a tracked role
  assert.equal((await acct.get('/api/tracking/me')).data.tracked, false);
  assert.equal((await acct.post('/api/timeclock/in', {})).status, 200);
  await acct.post('/api/timeclock/out', {});
});

test('on the clock the phone gets a token and sends its location in the background', async () => {
  assert.equal((await tech.post('/api/timeclock/in', {})).status, 200);
  const st = (await tech.post('/api/tracking/me/start', { device: 'Pixel 8' })).data;
  assert.equal(st.tracked, true);
  assert.ok(st.token && st.path === '/api/inbound/phone-location');
  ids.token = st.token;
  const now = Date.now();
  const r = await ping(st.token, { points: [
    { lat: 39.92, lng: -83.81, accuracy: 12, speed: 13.4, battery: 81, time: now - 30e3 },
    { lat: 39.93, lng: -83.80, accuracy: 9, time: now },
    { lat: 39.90, lng: -83.82, time: now - 3 * 3600e3 }, // before clock-in: dropped
    { lat: 'x', lng: 5 }, // junk: dropped
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.saved, 2);
  assert.equal(r.data.every, 60);
  assert.deepEqual((await ping('not-a-token', { lat: 1, lng: 1 })).data, { stop: true, reason: 'ended' });
  assert.equal((await ping('', { lat: 1, lng: 1 })).status, 401);
});

test('owners see who is on the clock and where; others cannot; viewing a route is logged', async () => {
  const p = (await owner.get('/api/tracking/people')).data;
  const tess = p.people.find(x => x.user_id === ids.technician);
  assert.equal(tess.status, 'live');
  assert.equal(tess.last.lat, 39.93);
  assert.equal(tess.device, 'Pixel 8');
  assert.equal((await acct.get('/api/tracking/people')).status, 403);
  assert.equal((await tech.get('/api/tracking/people')).status, 403);
  const live = (await owner.get('/api/tracking/live')).data;
  assert.equal(live.phone_tracking, true);
  assert.equal(live.team.find(t => t.technician_id === ids.t1).location.lat, 39.93, 'tech card uses the phone when there is no truck GPS');
  const route = (await owner.get(`/api/tracking/people/${ids.technician}/route`)).data;
  assert.equal(route.points.length, 2);
  assert.equal(route.entries.length, 2);
  const log = db.prepare("SELECT * FROM audit_log WHERE action = 'view location history'").all();
  assert.equal(log.length, 1);
  assert.match(log[0].detail, /tess/);
  assert.equal((await tech.get(`/api/tracking/people/${ids.technician}/route`)).status, 403);
});

test('the office is told when a phone on the clock stops reporting', async () => {
  db.prepare("UPDATE phone_positions SET at = datetime(at, '-40 minutes')").run();
  checkPhoneTracking(db);
  checkPhoneTracking(db); // no duplicate
  const a = db.prepare("SELECT * FROM alerts WHERE kind = 'phone_location_stale'").all();
  assert.equal(a.length, 1);
  assert.match(a[0].title, /tess's location hasn't updated in \d+ minutes/);
});

test('clocking out ends sharing: the phone is told to stop and nothing more is saved', async () => {
  assert.equal((await tech.post('/api/timeclock/out', {})).status, 200);
  const r = await ping(ids.token, { lat: 39.95, lng: -83.7, time: Date.now() });
  assert.equal(r.data.stop, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM phone_positions WHERE lat = 39.95').get().n, 0);
  assert.equal((await tech.post('/api/tracking/me/start', {})).status, 409, 'not on the clock');
  assert.equal((await owner.get('/api/tracking/people')).data.people.length, 0);
});

test('the office closing an open time entry also ends sharing', async () => {
  await tech.post('/api/timeclock/in', {});
  const tok = (await tech.post('/api/tracking/me/start', {})).data.token;
  assert.equal((await ping(tok, { lat: 39.9, lng: -83.8 })).data.saved, 1);
  const open = db.prepare('SELECT id FROM time_entries WHERE user_id = ? AND clock_out IS NULL').get(ids.technician);
  const e = await owner.put(`/api/timeclock/entries/${open.id}`, { clock_out: new Date(Date.now() + 60e3).toISOString().slice(0, 16), reason: 'Forgot to clock out' });
  assert.equal(e.status, 200, JSON.stringify(e.data));
  assert.equal((await ping(tok, { lat: 39.9, lng: -83.8 })).data.stop, true);
});

test('turning it off stops phones; a changed policy has to be accepted again', async () => {
  await tech.post('/api/timeclock/in', {});
  const tok = (await tech.post('/api/tracking/me/start', {})).data.token;
  await owner.put('/api/settings', { phone_tracking: '0' });
  assert.deepEqual((await ping(tok, { lat: 39.9, lng: -83.8 })).data, { stop: true, reason: 'off' });
  await tech.post('/api/timeclock/out', {});
  await owner.put('/api/settings', { phone_tracking: '1', phone_tracking_policy: 'New wording.' });
  const me = (await tech.get('/api/tracking/me')).data;
  assert.equal(me.acknowledged, false);
  assert.equal(me.policy, 'New wording.');
  assert.equal((await tech.post('/api/timeclock/in', {})).data.code, 'tracking_ack_required');
});

test('history older than the limit is deleted', () => {
  const n = db.prepare('SELECT COUNT(*) AS n FROM phone_positions').get().n;
  db.prepare("INSERT INTO phone_positions (user_id, lat, lng, at) VALUES (?, 1, 1, datetime('now','localtime','-31 days'))").run(ids.technician);
  assert.equal(purgePhonePositions(db), 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM phone_positions').get().n, n);
});
