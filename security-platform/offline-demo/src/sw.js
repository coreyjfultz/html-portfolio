// The offline demo's "server": the real Covenant Systems server code, running inside the phone's
// web view as a service worker. It answers every /api/ request the app makes, keeps its database
// (SQLite, compiled to WebAssembly) and files in memory, and saves them to the phone's storage
// after every change. Nothing leaves the phone.
import sqliteInit from '@sqlite.org/sqlite-wasm';
import wasmBinary from '@sqlite.org/sqlite-wasm/sqlite3.wasm';
import { setSqlite3, DatabaseSync } from '../shims/sqlite.js';
import { vfs } from '../shims/fs.js';
import { openDb, DB_PATH, DATA_DIR } from '../../server/db.js';
import { createServer } from '../../server/server.js';
import { runSeed } from '../../server/seed.js';
import { ASSETS, VERSION } from 'demo:assets';

const CACHE = `covenant-demo-${VERSION}`;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const STORE = 'covenant-demo';
const KEEP_FILES = ['secret.key']; // the encryption key survives "Reset demo data" (it's held in memory)

// ------------------------------------------------------------------ saved state (IndexedDB)
const idb = () => new Promise((resolve, reject) => {
  const r = indexedDB.open(STORE, 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
async function kv(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const t = db.transaction('kv', mode);
    const out = fn(t.objectStore('kv'));
    t.oncomplete = () => { db.close(); resolve(out?.result); };
    t.onerror = t.onabort = () => { db.close(); reject(t.error); };
  });
}
const loadState = () => kv('readonly', s => s.get('state'));
const saveStateNow = state => kv('readwrite', s => s.put(state, 'state'));
const clearState = () => kv('readwrite', s => s.delete('state'));

// ------------------------------------------------------------------ texts "sent" by the demo
const realFetch = self.fetch.bind(self);
let smsN = 0;
self.fetch = (input, init) => {
  const u = String(input?.url || input);
  if (u.startsWith('https://sms.demo.invalid/')) {
    return Promise.resolve(/Messages\.json$/.test(u) ? json({ sid: `SMdemo${Date.now()}${smsN++}`, status: 'queued' }, 201) : new Response('{}', { status: 404 }));
  }
  return realFetch(input, init);
};

// ------------------------------------------------------------------ cookies (a service worker can't set real ones)
const jar = new Map();
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
function takeCookies(list) {
  for (const c of [].concat(list || [])) {
    const [pair, ...attrs] = String(c).split(';');
    const i = pair.indexOf('=');
    const name = pair.slice(0, i).trim(), value = pair.slice(i + 1).trim();
    if (attrs.some(a => /^\s*max-age\s*=\s*0\s*$/i.test(a)) || value === '') jar.delete(name);
    else jar.set(name, value);
  }
}

// ------------------------------------------------------------------ start up
let sqlite3, db, handler, lastChanges = -1, fsDirty = false;
const totalChanges = () => sqlite3.capi.sqlite3_total_changes(db.raw.pointer);
vfs.onChange(() => { fsDirty = true; });

async function seed() {
  db = openDb();
  await runSeed();
  await new Promise(r => setTimeout(r, 50)); // let queued "sent" messages finish logging
}

async function boot() {
  sqlite3 = await sqliteInit({ wasmBinary, print: () => {}, printErr: m => console.warn(m) });
  setSqlite3(sqlite3);
  const saved = await loadState().catch(() => null);
  if (saved?.db) {
    vfs.load(saved.fs);
    new DatabaseSync(DB_PATH).importBytes(new Uint8Array(saved.db));
    db = openDb();
    for (const [k, v] of saved.cookies || []) jar.set(k, v);
  } else {
    await seed();
  }
  handler = createServer(db).handler;
  await persist(true);
}
let ready = null;
const whenReady = () => (ready ||= boot().catch(e => { ready = null; throw e; }));

// Save after anything changes (a little later, so a burst of requests saves once).
let saveTimer = null, saving = Promise.resolve();
function persist(now = false) {
  const changes = totalChanges();
  if (!now && changes === lastChanges && !fsDirty) return saving;
  clearTimeout(saveTimer);
  saving = new Promise(resolve => {
    saveTimer = setTimeout(async () => {
      lastChanges = totalChanges();
      fsDirty = false;
      try { await saveStateNow({ db: db.exportBytes(), fs: vfs.dump(), cookies: [...jar], at: Date.now(), version: VERSION }); }
      catch (e) { console.error('demo: could not save', e); }
      resolve();
    }, now ? 0 : 300);
  });
  return saving;
}

async function resetDemo() {
  const keep = KEEP_FILES.map(n => `${DATA_DIR}/${n}`).filter(p => vfs.dump().files.some(f => f[0] === p));
  const kept = vfs.dump().files.filter(f => keep.includes(f[0]));
  await clearState();
  vfs.wipe();
  for (const [p, data] of kept) vfs.put(p, data);
  jar.clear();
  db.wipe();
  await seed();
  handler = createServer(db).handler;
  await persist(true);
}

// ------------------------------------------------------------------ Node-style request / response for the server's handler
class FakeReq {
  constructor(method, url, headers, body) {
    Object.assign(this, { method, url, headers, body, socket: { remoteAddress: '127.0.0.1', encrypted: location.protocol === 'https:' }, connection: {} });
    this.handlers = {};
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  once(ev, fn) { return this.on(ev, fn); }
  emit(ev, ...a) { for (const fn of this.handlers[ev] || []) fn(...a); }
  destroy() { this.destroyed = true; }
  start() { if (this.body?.length) this.emit('data', this.body); this.emit('end'); }
}

class FakeRes {
  constructor(req) {
    this.req = req; this.statusCode = 200; this.headers = {}; this.headersSent = false; this.writableEnded = false; this.handlers = {};
    this.done = new Promise(r => { this.resolve = r; });
  }
  setHeader(k, v) { this.headers[k.toLowerCase()] = v; return this; }
  getHeader(k) { return this.headers[k.toLowerCase()]; }
  hasHeader(k) { return k.toLowerCase() in this.headers; }
  removeHeader(k) { delete this.headers[k.toLowerCase()]; }
  writeHead(status, a, b) {
    this.statusCode = status;
    const h = typeof a === 'object' ? a : b;
    if (h) for (const [k, v] of Object.entries(h)) this.setHeader(k, v);
    this.headersSent = true;
    return this;
  }
  flushHeaders() {}
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  once(ev, fn) { return this.on(ev, fn); }
  emit(ev, ...a) { for (const fn of this.handlers[ev] || []) fn(...a); }
  toBytes(c) { return typeof c === 'string' ? new TextEncoder().encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c); }
  respond(body) {
    takeCookies(this.headers['set-cookie']);
    const h = new Headers();
    for (const [k, v] of Object.entries(this.headers)) if (k !== 'set-cookie' && v != null) { try { h.set(k, String(v)); } catch { /* not allowed */ } }
    const status = this.statusCode || 200;
    this.resolve(new Response([101, 204, 205, 304].includes(status) ? null : body, { status, headers: h }));
  }
  // Streaming (live chat): the first write() starts the response.
  write(c) {
    if (!this.stream) {
      this.headersSent = true;
      this.stream = new ReadableStream({
        start: ctl => { this.ctl = ctl; },
        cancel: () => { this.closed = true; this.req.emit('close'); this.emit('close'); },
      });
      this.respond(this.stream);
    }
    if (c != null && !this.closed) { try { this.ctl.enqueue(this.toBytes(c)); } catch { /* reader gone */ } }
    return true;
  }
  end(c) {
    if (this.writableEnded) return this;
    this.writableEnded = true;
    this.headersSent = true;
    if (this.stream) { if (c != null) this.write(c); try { this.ctl.close(); } catch { /* closed */ } }
    else this.respond(c == null ? null : this.toBytes(c));
    this.emit('finish');
    this.emit('close');
    return this;
  }
  destroy() { if (!this.writableEnded) { this.statusCode = this.statusCode || 500; this.end(); } }
}

async function handleApi(request, url) {
  await whenReady();
  if (url.pathname === '/api/demo/ready') return json({ ok: true, version: VERSION });
  if (url.pathname === '/api/demo/reset' && request.method === 'POST') { await resetDemo(); return json({ ok: true }); }
  const headers = {};
  request.headers.forEach((v, k) => { headers[k] = v; });
  headers.host = url.host;
  headers.cookie = cookieHeader();
  const body = ['GET', 'HEAD'].includes(request.method) ? null : new Uint8Array(await request.arrayBuffer());
  const req = new FakeReq(request.method, url.pathname + url.search, headers, body);
  const res = new FakeRes(req);
  const run = Promise.resolve(handler(req, res));
  queueMicrotask(() => req.start());
  run.then(() => setTimeout(() => { if (!res.writableEnded && !res.stream) res.end(); }, 0), e => { console.error(e); if (!res.writableEnded) { res.statusCode = 500; res.end('{"error":"Something went wrong"}'); } })
    .finally(() => persist());
  return res.done;
}

// ------------------------------------------------------------------ the app's own files
const PAGE_ROUTES = [
  [/^\/sign\/[A-Za-z0-9_-]+$/, '/sign.html'],
  [/^\/report\/[A-Za-z0-9_-]+$/, '/report.html'],
  [/^\/survey\/[A-Za-z0-9_-]+$/, '/survey.html'],
  [/^\/portal(\/[^.]*)?$/, '/portal.html'],
];
const manifest = () => new Response(JSON.stringify({
  name: 'Covenant Systems demo', short_name: 'Covenant demo', start_url: '/', scope: '/', display: 'standalone',
  background_color: '#0f1b2d', theme_color: '#0f1b2d',
  icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
}), { headers: { 'Content-Type': 'application/manifest+json' } });

async function fromCache(path) {
  const cache = await caches.open(CACHE);
  let r = await cache.match(path);
  if (!r) {
    r = await fetch(path, { cache: 'no-store' });
    if (r.ok) await cache.put(path, r.clone());
  }
  return r;
}
async function handleStatic(url) {
  let p = url.pathname;
  if (p === '/manifest.webmanifest' || p === '/portal.webmanifest') return manifest();
  const known = ASSETS.includes(p);
  if (!known) {
    const route = PAGE_ROUTES.find(([re]) => re.test(p));
    if (route) p = route[1];
    else if (p === '/' || !/\.[a-z0-9]+$/i.test(p)) p = '/index.html';
    else return new Response('Not found', { status: 404 });
  }
  return fromCache(p);
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // map tiles etc. go to the internet when there is one
  if (url.pathname.startsWith('/api/')) {
    e.respondWith(handleApi(e.request, url).catch(err => json({ error: `Demo error: ${err.message}` }, 500)));
    if (e.request.method !== 'GET') e.waitUntil(new Promise(r => setTimeout(r, 400)).then(() => saving));
    return;
  }
  if (e.request.method !== 'GET') return;
  e.respondWith(handleStatic(url));
});

// Start the server as soon as the worker wakes, not on the first request.
whenReady().catch(e => console.error('demo: could not start', e));
