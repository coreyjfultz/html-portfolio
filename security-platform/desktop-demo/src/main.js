// Covenant Systems demo for Windows: the real server, the web app and the demo company in one
// .exe. Double-click it: it starts the server on this computer, fills in the demo company the
// first time, and opens the app in the web browser. Close the window to stop it.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { openDb } from '../../server/db.js';
import { createServer } from '../../server/server.js';
import { purgeSessions } from '../../server/security.js';
import { runSeed } from '../../server/seed.js';

const { home, sea } = globalThis.__covenantDemo;
const DATA = process.env.DATA_DIR;
const PORTS = [3210, 3211, 3212, 3213, 3214, 3215];
const KEEP = new Set(['secret.key']); // survives "Reset demo data" (the server holds it in memory)
const line = (s = '') => console.log(s);

let db = null, listener = null, busy = null;

async function prepare() {
  db = openDb();
  purgeSessions(db);
  if (db.prepare('SELECT COUNT(*) AS n FROM customers').get().n === 0) {
    line('  Setting up the demo company (first time only, a few seconds)…');
    await runSeed(db);
  }
  const srv = createServer(db);
  listener = srv.listeners('request')[0];
}

async function reset() {
  try { db.close(); } catch { /* already closed */ }
  for (const f of fs.readdirSync(DATA)) if (!KEEP.has(f)) fs.rmSync(path.join(DATA, f), { recursive: true, force: true });
  await prepare();
  line(`  ${new Date().toLocaleTimeString()}  Demo data reset.`);
}

const sendJson = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };

const server = http.createServer(async (req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/api/demo/ping') return sendJson(res, 200, { covenantDemo: true });
  if (p === '/api/demo/ready') return sendJson(res, 200, { ok: true });
  if (p === '/api/demo/reset') {
    if (req.method !== 'POST' || req.headers['x-requested-with'] !== 'SecureOps') return sendJson(res, 403, { error: 'Not allowed' });
    busy = reset();
    try { await busy; sendJson(res, 200, { ok: true }); } catch (e) { console.error(e); sendJson(res, 500, { error: e.message }); } finally { busy = null; }
    return;
  }
  if (busy) await busy.catch(() => {});
  listener(req, res);
});

// Is a Covenant demo already running on this port (opened twice)?
const isOurs = port => new Promise(resolve => {
  const r = http.get({ host: '127.0.0.1', port, path: '/api/demo/ping', timeout: 1500 }, res => {
    let body = '';
    res.on('data', c => { body += c; });
    res.on('end', () => { try { resolve(!!JSON.parse(body).covenantDemo); } catch { resolve(false); } });
  });
  r.on('error', () => resolve(false));
  r.on('timeout', () => { r.destroy(); resolve(false); });
});
const listen = port => new Promise(resolve => {
  const onErr = e => { server.off('listening', onOk); resolve(e.code === 'EADDRINUSE' ? 'busy' : e); };
  const onOk = () => { server.off('error', onErr); resolve('ok'); };
  server.once('error', onErr);
  server.once('listening', onOk);
  server.listen(port, '127.0.0.1');
});

function openBrowser(url) {
  if (process.env.COVENANT_DEMO_NO_BROWSER) return;
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch { /* open it by hand */ }
}

function waitForKey() {
  // Keep the window open long enough to read an error after a double-click.
  if (!process.stdin.isTTY) return;
  line('Press Enter to close.');
  process.stdin.resume();
  process.stdin.once('data', () => process.exit(1));
}

async function main() {
  process.title = 'Covenant Systems demo';
  line('');
  line('  Covenant Systems — demo');
  line('  ───────────────────────');
  let port = null;
  for (const p of PORTS) {
    if (await isOurs(p)) {
      const url = `http://localhost:${p}/`;
      line(`  The demo is already running: ${url}`);
      line('  Opening it in your browser. (You can close this window.)');
      openBrowser(url);
      setTimeout(() => process.exit(0), 3000);
      return;
    }
  }
  await prepare();
  for (const p of PORTS) {
    const r = await listen(p);
    if (r === 'ok') { port = p; break; }
    if (r !== 'busy') throw r;
  }
  if (!port) throw new Error(`Ports ${PORTS[0]}–${PORTS.at(-1)} are all in use by other programs.`);
  const url = `http://localhost:${port}/`;
  line('');
  line(`  Running at  ${url}`);
  line('  It opens in your web browser. If it doesn’t, type that address into Chrome or Edge.');
  line('');
  line('  Sign in: tap a person on the sign-in screen (password for everyone: demo1234).');
  line(`  Customer portal: ${url}portal`);
  line('');
  line('  Keep this window open while you use the demo. Close it to stop.');
  line(`  Demo data is kept in: ${home}`);
  if (!sea) line('  (running from the build folder, not the .exe)');
  line('');
  openBrowser(url);
}

process.on('uncaughtException', e => { console.error('\n  Something went wrong:', e?.message || e); });
main().catch(e => { console.error('\n  The demo could not start:', e?.message || e); waitForKey(); });
