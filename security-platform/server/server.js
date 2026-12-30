import { loadRoles } from './roles.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, getSettings } from './db.js';
import { sessionUser, purgeSessions } from './security.js';
import { HttpError, list, get, create, update, remove, reveal, getDef, canRead } from './resources.js';
import { buildRoutes } from './routes.js';
import { setBaseUrl } from './notify.js';
import { clientIp, isHttps, requestOrigin } from './net.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self)',
};
// Map tiles come from the configured tile server (OpenStreetMap by default).
let cspCache = { tiles: null, value: '' };
function csp(db) {
  const tiles = getSettings(db).map_tiles || '';
  if (cspCache.tiles !== tiles) {
    let host = '';
    try { const u = new URL(tiles.replace(/\{[a-z]\}/g, 'a')); host = `${u.protocol}//${u.host.replace(/^a\./, '*.')}`; } catch { /* no map tiles */ }
    cspCache = { tiles, value: `default-src 'self'; img-src 'self' data: blob: ${host} https://*.tile.openstreetmap.org https://api.twilio.com; media-src 'self' https://api.twilio.com https://*.twilio.com; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` };
  }
  return cspCache.value;
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map(c => c.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      req.rawBody = Buffer.concat(chunks).toString('utf8'); // needed to verify webhook signatures
      if (/application\/x-www-form-urlencoded/.test(req.headers['content-type'] || '')) return resolve(Object.fromEntries(new URLSearchParams(req.rawBody)));
      try { resolve(JSON.parse(req.rawBody)); } catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// The company's name and icon on every page: browser tab, bookmarks, "Add to Home Screen".
function brandPage(text, file, s) {
  const name = s.company_name || 'Covenant Systems';
  const icon = s.icon_key ? `/api/public/icon?v=${s.icon_key.slice(0, 8)}` : null;
  const page = path.basename(file);
  text = text.replace(/<title>([\s\S]*?)<\/title>/, (_, t) => `<title>${page === 'index.html' ? escHtml(name) : `${t} · ${escHtml(name)}`}</title>`);
  if (page === 'index.html' || page === 'portal.html') text = text.replace('</title>', `</title>\n  <meta name="apple-mobile-web-app-title" content="${escHtml(name)}">`);
  if (icon) {
    text = text.replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${icon}">`).replace(/<link rel="apple-touch-icon"[^>]*>/, `<link rel="apple-touch-icon" href="${icon}">`);
    if (!text.includes('rel="apple-touch-icon"')) text = text.replace(`<link rel="icon" href="${icon}">`, `<link rel="icon" href="${icon}">\n  <link rel="apple-touch-icon" href="${icon}">`);
  }
  return text;
}

// "Install app" / "Add to Home Screen" uses the company's name and icon.
function manifest(s, portal) {
  const name = s.company_name || 'Covenant Systems';
  // The label under a home-screen icon fits about 13 characters: use whole words that fit.
  let short = '';
  for (const w of name.split(/\s+/)) { if ((short ? `${short} ${w}` : w).length > 13) break; short = short ? `${short} ${w}` : w; }
  short = short.replace(/(\s+(&|and|of|the|[-–—,+]))+$/i, '');
  const icon = s.icon_key ? `/api/public/icon?v=${s.icon_key.slice(0, 8)}` : null;
  const type = s.icon_key?.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
  return {
    name: portal ? `${name} — Customer portal` : name,
    short_name: short || name.slice(0, 12),
    description: portal ? `Your account with ${name}: invoices, service and payments.` : `${name} — powered by Covenant Systems`,
    start_url: portal ? '/portal' : '/', scope: portal ? '/portal' : '/',
    display: 'standalone', background_color: '#0f1b2d', theme_color: '#0f1b2d',
    icons: icon ? [{ src: icon, sizes: '512x512', type, purpose: 'any' }, { src: icon, sizes: '192x192', type, purpose: 'any' }] : [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}

function serveStatic(req, res, pathname, db) {
  if (pathname === '/manifest.webmanifest' || pathname === '/portal.webmanifest') {
    res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify(manifest(getSettings(db), pathname === '/portal.webmanifest')));
  }
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(pathname)));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  if (/^\/sign\/[A-Za-z0-9_-]+$/.test(pathname)) file = path.join(PUBLIC, 'sign.html');
  else if (/^\/report\/[A-Za-z0-9_-]+$/.test(pathname)) file = path.join(PUBLIC, 'report.html');
  else if (/^\/survey\/[A-Za-z0-9_-]+$/.test(pathname)) file = path.join(PUBLIC, 'survey.html');
  else if (/^\/portal(\/.*)?$/.test(pathname) && !path.extname(pathname)) file = path.join(PUBLIC, 'portal.html');
  else if (pathname === '/' || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(pathname)) { res.writeHead(404); return res.end('Not found'); }
    file = path.join(PUBLIC, 'index.html');
  }
  const ext = path.extname(file);
  if (ext === '.html') {
    const text = brandPage(fs.readFileSync(file, 'utf8'), file, getSettings(db));
    res.writeHead(200, { 'Content-Type': MIME[ext], 'Cache-Control': 'no-cache' });
    return res.end(text);
  }
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300',
  });
  fs.createReadStream(file).pipe(res);
}

export function createServer(db) {
  loadRoles(db);
  const routes = buildRoutes();
  const secureCookies = process.env.COOKIE_SECURE === '1';

  return http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    res.setHeader('Content-Security-Policy', csp(db));
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;

    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      return serveStatic(req, res, pathname, db);
    }

    try {
      // CSRF defence: state-changing API calls must come from our own JS (custom
      // header cannot be sent cross-site without a CORS preflight, which we never allow).
      const inbound = pathname.startsWith('/api/inbound/') || pathname === '/api/stripe/webhook';
      if (req.method !== 'GET' && !inbound && req.headers['x-requested-with'] !== 'SecureOps') throw new HttpError(403, 'Missing request header');

      const cookies = parseCookies(req.headers.cookie);
      const token = cookies.sid;
      const user = sessionUser(db, token);
      const query = Object.fromEntries(url.searchParams);
      const big = inbound || pathname === '/api/receiving/upload' || pathname === '/api/import/upload' || pathname === '/api/pay/documents' || /\/(photos|signature|sign|logo|icon|file)$/.test(pathname);
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req, big ? 40_000_000 : 1_000_000) : {};
      const https = secureCookies || isHttps(req);
      const setCookie = t => res.setHeader('Set-Cookie', t
        ? `sid=${t}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${14 * 86400}${https ? '; Secure' : ''}`
        : `sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${https ? '; Secure' : ''}`);
      const ip = clientIp(req);
      if (req.headers.host) setBaseUrl(requestOrigin(req));

      for (const rt of routes) {
        if (rt.method !== req.method) continue;
        const m = pathname.match(rt.re);
        if (!m) continue;
        if (rt.roles) { // staff-only route
          if (!user) throw new HttpError(401, 'Please sign in');
          if (!rt.roles.includes(user.role)) throw new HttpError(403, 'Your role does not have access to this');
        }
        const params = Object.fromEntries(rt.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const out = await rt.handler({ db, user, params, query, body, req, res, token, setCookie, ip });
        if (out !== undefined) sendJson(res, 200, out);
        return;
      }

      // Generic CRUD: /api/r/:resource[/:id[/reveal]]
      const m = pathname.match(/^\/api\/r\/([a-z_]+)(?:\/(\d+))?(?:\/(reveal))?$/);
      if (!m) throw new HttpError(404, 'Not found');
      if (!user) throw new HttpError(401, 'Please sign in');
      const [, name, id, action] = m;
      const def = getDef(name);
      if (!canRead(def, user)) throw new HttpError(403, 'Your role does not have access to this');
      let out;
      if (action === 'reveal' && req.method === 'POST') out = reveal(db, name, id, body.field, user);
      else if (req.method === 'GET' && !id) out = list(db, name, query, user);
      else if (req.method === 'GET') out = get(db, name, id, user);
      else if (req.method === 'POST' && !id) out = create(db, name, body, user);
      else if (req.method === 'PUT' && id) out = update(db, name, id, body, user);
      else if (req.method === 'DELETE' && id) out = remove(db, name, id, user);
      else throw new HttpError(405, 'Method not allowed');
      sendJson(res, 200, out);
    } catch (e) {
      const status = e.status || 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) sendJson(res, status, { error: status === 500 ? 'Something went wrong on the server' : e.message, ...(e.code ? { code: e.code, canOverride: !!e.canOverride } : {}) });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openDb();
  purgeSessions(db);
  setInterval(() => purgeSessions(db), 6 * 3600e3).unref();
  // Monitoring accounts automatically come off test when their test time is up.
  import('./monitoring.js').then(m => setInterval(() => m.expireTests(db).catch(e => console.error('expireTests', e)), 60e3).unref());
  // Weekly truck count reminders / overdue flags.
  import('./truckstock.js').then(m => setInterval(() => { try { m.truckCountReminders(db); } catch (e) { console.error('truck counts', e); } }, 3600e3).unref());
  // On-call shift reminders.
  import('./phone.js').then(m => setInterval(() => { try { m.onCallReminders(db); } catch (e) { console.error('on-call', e); } }, 3600e3).unref());
  // Vehicle GPS positions from the tracking provider, and map coordinates for new addresses.
  import('./tracking.js').then(m => {
    const every = Math.max(1, Number(getSettings(db).tracking_poll_minutes) || 2) * 60e3;
    setInterval(() => m.pollPositions(db).catch(e => console.error('tracking', e)), every).unref();
    setInterval(() => m.geocodeMissing(db).catch(e => console.error('geocode', e)), 10 * 60e3).unref();
  });
  // Weekly published gas prices (job truck costs), checked daily when turned on.
  import('./jobcost.js').then(m => { const tick = () => m.refreshGasPrices(db).catch(e => { if (!/not using/.test(e.message)) console.error('gas prices', e.message); }); setTimeout(tick, 90e3).unref(); setInterval(tick, 24 * 3600e3).unref(); });
  // QuickBooks: retry anything that didn't sync (real-time sync happens as things change).
  import('./quickbooks.js').then(m => m.scheduleSyncRetry(db));
  // Commission statements each month; supplier bills to/from QuickBooks; employees from QuickBooks.
  import('./commissions.js').then(m => m.scheduleStatements(db));
  import('./vendorbills.js').then(m => m.scheduleBillSync(db));
  import('./payrates.js').then(m => m.schedulePaySync(db));
  // Automatic billing: create, send and collect recurring invoices once a day (when turned on).
  import('./autobill.js').then(m => m.scheduleAutoBilling(db));
  // Late fees, past-due reminders and monthly statements, once a day (each only when turned on).
  import('./collections.js').then(m => m.scheduleCollections(db));
  import('./scheduling.js').then(m => m.scheduleScheduling(db));
  // Commissions that became due; early each month, alerts for sales bases that were missed.
  import('./commissions.js').then(m => m.scheduleGoalAlerts(db));
  // Expenses from QuickBooks (purchases and bills), hourly while connected.
  import('./qboexpenses.js').then(m => m.scheduleExpenseImport(db));
  // Phone location while on the clock: tell the office when a phone stops reporting; delete old history.
  import('./phonetrack.js').then(m => {
    const safe = f => () => { try { f(db); } catch (e) { console.error('phone tracking', e); } };
    safe(m.purgePhonePositions)();
    setInterval(safe(m.checkPhoneTracking), 5 * 60e3).unref();
    setInterval(safe(m.purgePhonePositions), 6 * 3600e3).unref();
  });
  // Customer satisfaction surveys a couple of hours after each job.
  import('./tasks.js').then(m => { const tick = () => { try { m.runRecurring(db); m.taskReminders(db); } catch (e) { console.error('tasks', e); } }; tick(); setInterval(tick, 15 * 60e3).unref(); });
  import('./surveys.js').then(m => setInterval(() => { try { m.sendDueSurveys(db); } catch (e) { console.error('surveys', e); } }, 5 * 60e3).unref());
  // BuildingReports: two-way sync every few minutes when the API is connected.
  import('./buildingreports.js').then(m => m.scheduleBrSync(db));
  // Nightly backups (database + uploaded files), kept for BACKUP_KEEP days.
  import('./backup.js').then(m => m.scheduleBackups(db));
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const server = createServer(db);
  server.listen(port, host, () => console.log(`Covenant Systems running at http://localhost:${port}`));
  // Stop cleanly (docker stop, systemd, Ctrl-C): finish requests, write the database out.
  let stopping = false;
  const stop = sig => {
    if (stopping) return;
    stopping = true;
    console.log(`${sig}: shutting down`);
    server.close(() => { try { db.close(); } catch { /* already closed */ } process.exit(0); });
    server.closeIdleConnections?.();
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}
