// The company's own name, logo and icon on the web app, the customer portal and the phone app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'secureops-brand-'));
process.env.DATA_DIR = tmp;
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

let cookie = '';
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, redirect: 'manual', headers: { cookie, 'X-Requested-With': 'SecureOps', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  return res;
};
const json = async (...a) => (await call(...a)).json();
// A 2 x 2 PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNgYGD4z8DAwMDAwMDAAAANBAEBtbUiYAAAAABJRU5ErkJggg==';

test('before any branding: Covenant Systems name and shield', async () => {
  await call('POST', '/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Acme Alarm & Fire' });
  const icon = await call('GET', '/api/public/icon');
  assert.equal(icon.status, 302);
  assert.equal(icon.headers.get('location'), '/icons/icon-512.png');
  const st = await json('GET', '/api/auth/state');
  assert.equal(st.icon, null);
  const m = await json('GET', '/manifest.webmanifest');
  assert.equal(m.name, 'Acme Alarm & Fire');
  assert.ok(m.icons.some(i => i.src === '/icons/icon-512.png'));
  // Pages carry the company name (escaped) even before an icon exists.
  const page = await (await call('GET', '/')).text();
  assert.match(page, /<title>Acme Alarm &amp; Fire<\/title>/);
  assert.match(page, /apple-mobile-web-app-title" content="Acme Alarm &amp; Fire"/);
});

test('upload a company icon: tab, home screen, menu, portal and app use it', async () => {
  const r = await json('POST', '/api/settings/icon', { data: PNG });
  assert.ok(r.icon);
  const img = await call('GET', '/api/public/icon');
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  // The phone app's own screen (another origin) may show it.
  assert.equal(img.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.equal(img.headers.get('access-control-allow-origin'), '*');

  const st = await json('GET', '/api/auth/state');
  assert.equal(st.icon, r.icon);
  const m = await json('GET', '/manifest.webmanifest');
  assert.equal(m.name, 'Acme Alarm & Fire');
  assert.equal(m.short_name, 'Acme Alarm');
  assert.ok(m.icons.every(i => i.src === `/api/public/icon?v=${r.icon}`));
  const pm = await json('GET', '/portal.webmanifest');
  assert.equal(pm.name, 'Acme Alarm & Fire — Customer portal');
  assert.equal(pm.start_url, '/portal');

  const page = await (await call('GET', '/')).text();
  assert.match(page, new RegExp(`<link rel="icon" href="/api/public/icon\\?v=${r.icon}">`));
  assert.match(page, new RegExp(`<link rel="apple-touch-icon" href="/api/public/icon\\?v=${r.icon}">`));
  const portal = await (await call('GET', '/portal')).text();
  assert.match(portal, /<title>Customer portal · Acme Alarm &amp; Fire<\/title>/);
  assert.match(portal, /rel="manifest" href="\/portal.webmanifest"/);
  // Public pages (signing, reports) get the icon too, and gain a home-screen icon tag.
  const sign = await (await call('GET', '/sign/abc')).text();
  assert.match(sign, /<title>Review &amp; sign · Acme Alarm &amp; Fire<\/title>/);
  assert.match(sign, /apple-touch-icon/);

  const portalState = await json('GET', '/api/portal/state');
  assert.equal(portalState.company.icon, r.icon);
  const info = await json('GET', '/api/public/app-info');
  assert.equal(info.icon, true);
});

test('the image keys can’t be set through the general settings form', async () => {
  const before = (await json('GET', '/api/auth/state')).icon;
  await call('PUT', '/api/settings', { icon_key: '../../secret.key', logo_key: '../x', company_phone: '555-0100' });
  assert.equal((await json('GET', '/api/auth/state')).icon, before);
  const s = await json('GET', '/api/settings');
  assert.equal(s.company_phone, '555-0100');
  assert.equal('icon_key' in s, false);
});

test('only office managers change the icon; removing it goes back to the shield', async () => {
  const other = await fetch(`${base}/api/settings/icon`, { method: 'POST', headers: { 'X-Requested-With': 'SecureOps', 'Content-Type': 'application/json' }, body: JSON.stringify({ data: PNG }) });
  assert.equal(other.status, 401);
  assert.equal((await call('POST', '/api/settings/icon', { data: 'data:text/plain;base64,aGVsbG8=' })).status, 400);
  await call('DELETE', '/api/settings/icon');
  assert.equal((await call('GET', '/api/public/icon')).status, 302);
  assert.equal((await json('GET', '/api/auth/state')).icon, null);
});
