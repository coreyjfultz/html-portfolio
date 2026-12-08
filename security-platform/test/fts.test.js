// FTS GPS (Forward Thinking Systems): the provider slot, and matching trucks by VIN.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-fts-'));
process.env.DATA_DIR = tmp;
const { openDb, getSettings } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const tracking = await import('../server/tracking.js');

let server, base, db, cookie = '';
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { tracking.setFtsClient(null); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { cookie, 'X-Requested-With': 'SecureOps', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  return { status: res.status, data: await res.json().catch(() => null) };
};

test('FTS: waits for FTS’s API details, then fills the live map, matching trucks by VIN', async () => {
  await call('POST', '/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Fire Co' });
  const van = (await call('POST', '/api/r/vehicles', { unit_name: 'Van 7', vin: '1ftbw3xm5hkb12345' })).data.id;
  const truck = (await call('POST', '/api/r/vehicles', { unit_name: 'Truck 2', tracker_id: 'T-2' })).data.id;
  await call('PUT', '/api/settings', { tracking_provider: 'fts', fts_username: 'fireco', fts_password: 'pw-secret' });
  assert.equal(getSettings(db).fts_password === 'pw-secret', false, 'password stored encrypted');
  assert.equal((await call('GET', '/api/settings')).data.fts_password, undefined);
  const setup = (await call('GET', '/api/tracking/setup')).data;
  assert.equal(setup.providers.fts.label, 'FTS GPS (Forward Thinking Systems)');
  assert.equal(setup.fts_ready, false);
  const waiting = (await call('POST', '/api/tracking/refresh')).data;
  assert.match(waiting.error, /ask FTS support for API access/);

  let seen;
  tracking.setFtsClient(async cfg => {
    seen = cfg;
    return [
      { id: 'fts-881', name: 'UNIT 7', vin: '1FTBW3XM5HKB12345', lat: 39.92, lng: -83.81, speed: 34, heading: 90, time: '2026-12-08T15:04:00Z' },
      { id: 'T-2', name: 'Truck 2', lat: 39.95, lng: -83.80, speed: 0 },
      { id: 'fts-999', name: 'Unknown', vin: 'XXXXXXXXXXXXXXXXX', lat: 1, lng: 1 },
    ];
  });
  const r = (await call('POST', '/api/tracking/refresh')).data;
  assert.equal(r.error, null);
  assert.equal(r.count, 2, 'the unknown truck is ignored');
  assert.equal(seen.username, 'fireco');
  assert.equal(seen.password, 'pw-secret');
  const pos = (await call('GET', `/api/vehicles/${van}/location`)).data;
  assert.deepEqual([pos.lat, pos.lng, pos.speed_mph, pos.source], [39.92, -83.81, 34, 'fts']);
  assert.equal((await call('GET', `/api/vehicles/${truck}/location`)).data.lat, 39.95, 'tracker ID still works');
});

test('VIN matching works for pushed positions too', async () => {
  const v = (await call('POST', '/api/r/vehicles', { unit_name: 'Van 9', vin: '2C4RC1BG0HR123456' })).data.id;
  const r = await fetch(`${base}/api/inbound/tracking/${getSettings(db).tracking_token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ VIN: '2c4rc1bg0hr123456', lat: 40, lng: -84 }]) });
  assert.equal((await r.json()).stored, 1);
  assert.equal((await call('GET', `/api/vehicles/${v}/location`)).data.lat, 40);
});
