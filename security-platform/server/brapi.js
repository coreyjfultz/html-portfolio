// BuildingReports Integration API: the request layer.
//
// Their API is REST with XML replies. One login gives a session, which is sent on every later
// request in the address (";jsessionid=…"). Every reply is <response success="…"> with a
// <responsedetail> (status and message) and then the objects asked for. An expired session is
// answered with an "Invalid Session" status: log in again and repeat the request once.
//
// Their limits, which this file enforces:
//  * a polling call (checking for new inspections) at most 4 times an hour, at random minutes and seconds
//    (the schedule lives in buildingreports.js);
//  * a loop of calls (one per building / inspection) at most 200 an hour, 2–5 seconds apart, randomly.
export const DEFAULT_BASE = 'https://api.buildingreports.com/api';

/** BuildingReports' apps, and the Covenant inspection type each one files as. */
export const APPS = {
  F1: { name: 'FireScan', type: 'fire_alarm' },
  P1: { name: 'SprinklerScan', type: 'sprinkler' },
  S1: { name: 'SuppressionScan', type: 'suppression' },
  E1: { name: 'SafetyScan', type: 'extinguishers' },
  C1: { name: 'SecurityScan', type: 'other' },
};

export class BrError extends Error {}
/** The hourly allowance is used up: stop here, carry on at the next sync. */
export class BudgetSpent extends Error {}

// ---------------------------------------------------------------- XML
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unent = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()];
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});
const tagEnd = (s, i) => {
  let q = '';
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '>') return i;
  }
  return -1;
};
const node = (tag, text = '') => ({ tag, name: tag.toLowerCase(), attrs: {}, children: [], text });

/** A small, forgiving XML reader: elements, attributes, text, entities, CDATA. Names are matched without case. */
export function parseXml(src) {
  const s = String(src ?? '');
  const root = node('#doc');
  const stack = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { top().text += unent(s.slice(i)); break; }
    if (lt > i) top().text += unent(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt); i = e < 0 ? s.length : e + 3; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); top().text += s.slice(lt + 9, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 3; continue; }
    const gt = tagEnd(s, lt + 1);
    if (gt < 0) break;
    const body = s.slice(lt + 1, gt);
    i = gt + 1;
    if (body[0] === '?' || body[0] === '!') continue;
    if (body[0] === '/') {
      const name = body.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === name) { stack.length = k; break; }
      continue;
    }
    const m = /^([^\s/>]+)([\s\S]*?)(\/?)\s*$/.exec(body);
    if (!m) continue;
    const n = node(m[1]);
    for (const a of m[2].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.attrs[a[1].toLowerCase()] = unent(a[2] ?? a[3]);
    top().children.push(n);
    if (!m[3]) stack.push(n);
  }
  return root;
}
export const kids = (n, name) => (n?.children || []).filter(c => c.name === name);
export const child = (n, name) => (n?.children || []).find(c => c.name === name) || null;
export const txt = (n, name) => (child(n, name)?.text || '').trim();
/** The first element with this name anywhere below n. */
export function find(n, name) {
  for (const c of n?.children || []) {
    if (c.name === name) return c;
    const d = find(c, name);
    if (d) return d;
  }
  return null;
}
/** A flat record (<inspection>, <device>, <building> from a list) as { field: text }. Nested objects stay as nodes. */
export const record = n => Object.fromEntries((n?.children || []).map(c => [c.name, c.children.length ? c : c.text.trim()]));

const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function toXml(n) {
  const attrs = Object.entries(n.attrs || {}).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  const inner = n.children.length ? n.children.map(toXml).join('') : esc(n.text.trim());
  return inner ? `<${n.tag}${attrs}>${inner}</${n.tag}>` : `<${n.tag}${attrs}/>`;
}
/** Build elements: el('device', el('scannumber', '0011')) */
export function el(tag, ...content) {
  const n = node(tag);
  for (const c of content.flat()) { if (c && typeof c === 'object') n.children.push(c); else if (c != null) n.text += String(c); }
  return n;
}

// ---------------------------------------------------------------- dates
/** 'yyyy-MM-dd …' or 'MM/dd/yyyy …' → 'yyyy-MM-dd' (or null). */
export function brDay(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}
/** The 'yyyy-MM-dd HH:mm:ss' form their date parameters take. */
export const brStamp = d => d.toISOString().slice(0, 19).replace('T', ' ');

// ---------------------------------------------------------------- transport and limits
const defaultTransport = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/xml, text/xml' }, body, signal: AbortSignal.timeout(90e3) });
  return { status: r.status, text: await r.text() };
};
const defaultSleep = ms => new Promise(r => setTimeout(r, ms));
let transport = defaultTransport;
let sleep = defaultSleep;
/** Tests swap in a fake BuildingReports and skip the waiting. */
export function setTransport(fn) { transport = fn || defaultTransport; }
export function setSleep(fn) { sleep = fn || defaultSleep; }

const PER_HOUR = 200;
const calls = []; // when each request went out, for the hourly allowance
let lastLoop = 0;
function spend() {
  const now = Date.now();
  while (calls.length && calls[0] < now - 3600e3) calls.shift();
  if (calls.length >= PER_HOUR) throw new BudgetSpent('BuildingReports allows 200 requests an hour, so the rest wait for the next sync');
  calls.push(now);
}
export const callsThisHour = () => { const now = Date.now(); return calls.filter(t => t >= now - 3600e3).length; };
export function resetAllowance() { calls.length = 0; lastLoop = 0; }
async function pace() {
  const wait = 2000 + Math.random() * 3000 - (Date.now() - lastLoop);
  if (wait > 0) await sleep(wait);
  lastLoop = Date.now();
}

function readReply({ status, text }, action) {
  const res = find(parseXml(text), 'response');
  if (!res) throw new BrError(`BuildingReports (${action}) sent an unexpected reply${status ? ` (HTTP ${status})` : ''}`);
  const d = child(res, 'responsedetail');
  const code = txt(d, 'error'), msg = txt(d, 'errormessage');
  if (res.attrs.success !== 'false' && (!code || /^2\d\d\b/.test(code))) return res;
  const e = new BrError(`BuildingReports (${action}): ${[code, msg].filter(Boolean).join(' — ') || 'request refused'}`);
  e.session = /^40[12]\b/.test(code) || /invalid session/i.test(`${code} ${msg}`);
  throw e;
}

// ---------------------------------------------------------------- the client
const sessions = new Map();
export const forgetSessions = () => sessions.clear();

/**
 * cfg = { base, userid, password, org }. `org` (optional) is the organization a partner login works in.
 * call(action, params, { loop }) sends one request; loop = true for one-per-record calls (paced 2–5 s).
 */
export function brClient(cfg) {
  const base = String(cfg.base || DEFAULT_BASE).replace(/\/+$/, '');
  const key = `${base}|${cfg.userid}|${cfg.org || ''}`;
  async function send(action, params, sid) {
    spend();
    const url = `${base}${sid ? `/;jsessionid=${encodeURIComponent(sid)}` : ''}?a=${encodeURIComponent(action)}`;
    const body = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
    return readReply(await transport(url, body), action);
  }
  async function login() {
    let res;
    try { res = await send('login', { userid: cfg.userid, password: cfg.password }); } catch (e) {
      if (e instanceof BrError) throw new BrError(`BuildingReports login failed — check the API user ID and password (${e.message.replace(/^BuildingReports \(login\): /, '')})`);
      throw e;
    }
    const sid = find(res, 'jsessionid')?.text.trim();
    if (!sid) throw new BrError('BuildingReports login didn’t return a session');
    if (cfg.org) await send('partnershipEmulate', { organizationid: cfg.org }, sid);
    sessions.set(key, sid);
    return sid;
  }
  async function call(action, params = {}, { loop = false } = {}) {
    if (loop) await pace();
    const sid = sessions.get(key) || await login();
    try { return await send(action, params, sid); } catch (e) {
      if (!e.session) throw e;
      sessions.delete(key);
      return send(action, params, await login());
    }
  }
  return { call, login: () => { sessions.delete(key); return login(); } };
}
