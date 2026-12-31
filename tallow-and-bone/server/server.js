// Serves the game and runs the tables. Everything lives in memory: a table disappears a few hours
// after the last player leaves, or when the server restarts.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Host } from '../public/js/host.js';
import { apiDM } from './claude.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const MAX_TABLES = +process.env.MAX_TABLES || 50;
const RULINGS_PER_MIN = +process.env.RULINGS_PER_MIN || 20; // per table; keeps API spend predictable
const IDLE_MS = 3 * 60 * 60 * 1000;
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

export function createServer({ dm = apiDM() } = {}) {
  const tables = new Map();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    if (url.pathname === '/api/config') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ server: true, dm: dm ? 'claude' : 'stock' }));
      return;
    }
    let file;
    try { file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname))); } catch { res.writeHead(400).end(); return; }
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': file.includes('vendor') ? 'public, max-age=604800' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' });
      res.end(body);
    } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); }
  });

  function openTable() {
    if (tables.size >= MAX_TABLES) return null;
    let code;
    do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (tables.has(code));
    const t = { code, socks: new Set(), keys: new Map(), rulings: [], idle: Date.now() };
    const tell = (msg) => { const s = JSON.stringify(msg); for (const w of t.socks) if (w.readyState === 1) w.send(s); };
    t.host = new Host({ send: (items) => tell({ items }), dm });
    tables.set(code, t);
    return t;
  }

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  wss.on('connection', (ws) => {
    let t = null, pid = null, budget = 40, last = Date.now();
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    const tell = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
    const hello = setTimeout(() => t || ws.close(), 10000);
    ws.on('message', (raw) => {
      const now = Date.now();
      budget = Math.min(40, budget + ((now - last) / 1000) * 15);
      last = now;
      if (--budget < 0) return;
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (!t) {
        if (!m.hello || !/^[0-9a-f]{24}$/.test(m.key)) return;
        clearTimeout(hello);
        const code = String(m.code || '').toUpperCase();
        const found = code ? tables.get(code) : openTable();
        if (!found) { tell({ gone: code ? `There is no table called ${code}. It may have closed.` : 'Every table is taken right now. Try again later.' }); ws.close(); return; }
        if (found.keys.size >= 24 && !found.keys.has(m.key)) { tell({ gone: 'That table is full.' }); ws.close(); return; }
        t = found;
        const first = !t.keys.size;
        if (!t.keys.has(m.key)) t.keys.set(m.key, 'p' + (t.keys.size + 1));
        pid = t.keys.get(m.key);
        ws.pid = pid;
        t.host.handle(pid, { c: 'join', name: m.name, host: first });
        tell({ you: pid, code: t.code });
        tell({ items: [t.host.snapshot()] });
        t.socks.add(ws);
        return;
      }
      if (m.c === 'left' || m.c === 'join') return;
      if (m.c === 'try') {
        t.rulings = t.rulings.filter((x) => now - x < 60000);
        if (t.rulings.length >= RULINGS_PER_MIN) { tell({ err: 'The dungeon master needs a breath. Try again in a minute.' }); return; }
        t.rulings.push(now);
      }
      const err = t.host.handle(pid, m);
      if (err) tell({ err });
    });
    ws.on('close', () => {
      clearTimeout(hello);
      if (!t) return;
      t.socks.delete(ws);
      t.idle = Date.now();
      if (![...t.socks].some((w) => w.pid === pid)) {
        t.host.handle(pid, { c: 'left' });
        passHost(t);
      }
    });
  });

  // If the host leaves, whoever has been here longest takes over.
  function passHost(t) {
    const players = Object.values(t.host.e.s.players), now = players.find((p) => p.host), next = players.find((p) => p.on);
    if (now && !now.on && next) {
      now.host = false; next.host = true;
      t.host.e.log('sys', `${next.name} is now hosting the table.`);
      t.host.pump();
    }
  }

  const beat = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
    for (const [code, t] of tables) if (!t.socks.size && Date.now() - t.idle > IDLE_MS) tables.delete(code);
  }, 30000);
  server.on('close', () => { clearInterval(beat); for (const ws of wss.clients) ws.terminate(); });
  server.tables = tables;
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 3000;
  const dm = apiDM();
  createServer({ dm }).listen(port, process.env.HOST || '0.0.0.0', () => {
    console.log(`Tallow & Bone is open at http://localhost:${port}`);
    console.log(dm ? 'Dungeon master: Claude' : 'Dungeon master: stock. Set ANTHROPIC_API_KEY to bring in Claude.');
  });
}
