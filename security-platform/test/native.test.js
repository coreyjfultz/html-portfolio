// The phone apps: the public app-info check, device registration and FCM notifications.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'secureops-native-'));
process.env.DATA_DIR = tmp;

// A stand-in for Google: the OAuth token endpoint and FCM's send endpoint.
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyFile = path.join(tmp, 'fcm.json');
fs.writeFileSync(keyFile, JSON.stringify({ type: 'service_account', project_id: 'secureops-app', client_email: 'push@secureops-app.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
const google = { tokens: 0, sent: [], dead: new Set() };
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    if (req.url === '/token') {
      const jwt = new URLSearchParams(body).get('assertion');
      const [h, c, s] = jwt.split('.');
      const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, 'base64url'));
      const claims = JSON.parse(Buffer.from(c, 'base64url'));
      if (!ok || claims.scope !== 'https://www.googleapis.com/auth/firebase.messaging') { res.writeHead(401); return res.end('{}'); }
      google.tokens++;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ access_token: 'ya29.test', expires_in: 3600 }));
    }
    if (req.url === '/v1/projects/secureops-app/messages:send' && req.headers.authorization === 'Bearer ya29.test') {
      const { message } = JSON.parse(body);
      if (google.dead.has(message.token)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }));
      }
      google.sent.push(message);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ name: 'projects/secureops-app/messages/1' }));
    }
    res.writeHead(400); res.end('{}');
  });
});

const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { sendNative, resetFcm } = await import('../server/native.js');

let server, base, db;
before(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const g = `http://127.0.0.1:${fake.address().port}`;
  process.env.FCM_TOKEN_URL = `${g}/token`;
  process.env.FCM_API_BASE = g;
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); delete process.env.FCM_SERVICE_ACCOUNT_FILE; resetFcm(); fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { cookie, 'X-Requested-With': 'SecureOps', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), del: u => call('DELETE', u) };
}
const owner = client(), tech = client();
const TOKEN_A = 'fcm-token-android-' + 'a'.repeat(40), TOKEN_I = 'fcm-token-iphone-' + 'b'.repeat(40);
const wait = ms => new Promise(r => setTimeout(r, ms));

test('app-info answers the app’s address check, from any origin, without signing in', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Acme Alarm & Fire' });
  const r = await fetch(`${base}/api/public/app-info`, { headers: { Origin: 'https://localhost' } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  const j = await r.json();
  assert.equal(j.app, 'secureops');
  assert.equal(j.company, 'Acme Alarm & Fire');
  assert.equal(j.logo, false);
  assert.equal(j.app_notifications, false);
});

test('phones register and unregister their app token', async () => {
  const u = await owner.post('/api/users', { name: 'Tess Tech', email: 'tess@example.com', password: 'password123', role: 'technician' });
  assert.equal(u.status, 200, JSON.stringify(u.data));
  await tech.post('/api/auth/login', { email: 'tess@example.com', password: 'password123' });
  assert.equal((await tech.post('/api/push/device', { token: 'short' })).status, 400);
  assert.equal((await fetch(`${base}/api/push/device`, { method: 'POST', headers: { 'X-Requested-With': 'SecureOps', 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN_A }) })).status, 401);
  const r = await tech.post('/api/push/device', { token: TOKEN_A, platform: 'android', app_version: '1.0.0' });
  assert.equal(r.status, 200);
  assert.equal(r.data.configured, false);
  await tech.post('/api/push/device', { token: TOKEN_I, platform: 'ios' });
  // The same phone signing in as someone else moves the token to them.
  await owner.post('/api/push/device', { token: TOKEN_I, platform: 'ios' });
  const rows = db.prepare('SELECT u.email, d.platform FROM push_devices d JOIN users u ON u.id = d.user_id ORDER BY d.id').all();
  assert.deepEqual(rows.map(x => `${x.email}:${x.platform}`), ['tess@example.com:android', 'owner@example.com:ios']);
  await owner.del(`/api/push/device?token=${TOKEN_I}`);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_devices').get().n, 1);
});

test('without the Firebase key nothing is sent', async () => {
  const tess = db.prepare("SELECT id FROM users WHERE email = 'tess@example.com'").get().id;
  assert.equal(await sendNative(db, [tess], { title: 'Hi' }), 0);
  assert.equal(google.tokens, 0);
});

test('with the key: notes and chat messages go to the phone through FCM', async () => {
  process.env.FCM_SERVICE_ACCOUNT_FILE = keyFile;
  resetFcm();
  assert.equal((await (await fetch(`${base}/api/public/app-info`)).json()).app_notifications, true);
  const tess = db.prepare("SELECT id FROM users WHERE email = 'tess@example.com'").get().id;
  assert.equal(await sendNative(db, [tess], { title: 'New job', body: 'SC-1001 at 9:00', url: '/#/calls/1', tag: 'call-1' }), 1);
  const m = google.sent.at(-1);
  assert.equal(m.token, TOKEN_A);
  assert.deepEqual(m.notification, { title: 'New job', body: 'SC-1001 at 9:00' });
  assert.equal(m.data.url, '/#/calls/1');
  assert.equal(m.android.notification.tag, 'call-1');
  assert.equal(m.apns.headers['apns-collapse-id'], 'call-1');
  assert.equal(google.tokens, 1);
  // The access token is reused.
  await sendNative(db, [tess], { title: 'Again' });
  assert.equal(google.tokens, 1);

  // A chat message from the owner to Tess reaches her phone with the sender and text.
  const ch = await owner.post('/api/chat/channels', { kind: 'direct', user_id: tess });
  assert.equal(ch.status, 200, JSON.stringify(ch.data));
  const before = google.sent.length;
  await owner.post(`/api/chat/channels/${ch.data.id}/messages`, { body: 'Can you grab 2 panels from ADI?' });
  await wait(300);
  const chat = google.sent.slice(before).find(x => x.token === TOKEN_A);
  assert.ok(chat, 'chat message pushed');
  assert.equal(chat.notification.title, 'Olivia Owner');
  assert.equal(chat.notification.body, 'Can you grab 2 panels from ADI?');
  assert.equal(chat.data.url, `/#/chat/${ch.data.id}`);
});

test('an uninstalled app’s token is forgotten', async () => {
  const tess = db.prepare("SELECT id FROM users WHERE email = 'tess@example.com'").get().id;
  google.dead.add(TOKEN_A);
  assert.equal(await sendNative(db, [tess], { title: 'Anyone there?' }), 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_devices WHERE token = ?').get(TOKEN_A).n, 0);
});
