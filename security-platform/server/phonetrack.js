// Phone location while on the clock (optional, off by default).
//
//  * The owner turns it on and picks which roles it applies to (Settings → Tracking & maps).
//  * Before their first tracked clock-in, each person reads and acknowledges the company's
//    location policy (again whenever the policy text changes).
//  * At clock-in the phone gets a tracking token tied to that time entry. The Android/iPhone app
//    sends its location with it every minute or so, even in a pocket; the browser version only
//    while the page is open.
//  * Nothing is accepted off the clock: clock-out (or an office edit that closes the entry, or
//    deactivating the person, or turning the feature off) ends the token and tells the phone to stop.
//  * Owners and administrators see live positions and a day's route; viewing a route is logged.
//  * History is deleted automatically after N days (30 by default).
import crypto from 'node:crypto';
import { getSettings } from './db.js';
import { HttpError, todayLocal } from './resources.js';
import { audit } from './security.js';
import { raiseAlert } from './alerts.js';
import { G } from '../public/js/schema.js';

const MANAGE = G.manage;
export const PING_PATH = '/api/inbound/phone-location';

export const DEFAULT_POLICY = `Location sharing while on the clock

While this feature is on, the company app shares your phone's location with the company while you are clocked in, about once a minute and more often while you are driving.

• It starts when you clock in and stops when you clock out. Nothing is collected while you are off the clock.
• While it is sharing, your phone shows a notice (Android: a "sharing your location" notification; iPhone: the location indicator).
• It is used to dispatch the closest technician, give customers accurate arrival times, keep you safe when working alone, and check time and travel records.
• Only owners and administrators can see it. Viewing someone's route is recorded in the activity log.
• Location history is deleted automatically after the number of days set by the company (30 days unless you are told otherwise).
• If you turn location off or leave your phone behind while on the clock, the office is told so they can check on you.

Questions about this policy: ask your supervisor or HR.`;

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const p2 = n => String(n).padStart(2, '0');
const stamp = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

export function trackingConfig(db) {
  const s = getSettings(db);
  const policy = (s.phone_tracking_policy || '').trim() || DEFAULT_POLICY;
  return {
    on: s.phone_tracking === '1',
    roles: String(s.phone_tracking_roles || 'technician').split(',').map(x => x.trim()).filter(Boolean),
    every: Math.min(600, Math.max(30, Number(s.phone_tracking_every) || 60)),
    keepDays: Math.min(365, Math.max(1, Number(s.phone_tracking_keep_days) || 30)),
    staleMin: Math.max(5, Number(s.phone_tracking_stale_min) || 15),
    policy, policyHash: sha(policy).slice(0, 16),
  };
}

/** Is this person's location collected while they're on the clock? */
export const isTracked = (db, user, cfg = trackingConfig(db)) => !!(cfg.on && user && cfg.roles.includes(user.role));

const openEntry = (db, userId) => db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND clock_out IS NULL ORDER BY id DESC LIMIT 1').get(userId);
const acked = (db, userId, cfg) => !!db.prepare('SELECT 1 FROM phone_track_acks WHERE user_id = ? AND policy_hash = ?').get(userId, cfg.policyHash);

/** Clock-in guard: a tracked person must have acknowledged the current policy first. */
export function requireTrackingAck(db, user) {
  const cfg = trackingConfig(db);
  if (!isTracked(db, user, cfg) || acked(db, user.id, cfg)) return;
  const e = new HttpError(409, 'Please read and accept the location policy before clocking in.');
  e.code = 'tracking_ack_required';
  throw e;
}

/** End every tracking token for this person (clock-out, deactivation, feature off). */
export function revokePhoneTracking(db, userId) {
  db.prepare("UPDATE phone_track_tokens SET revoked_at = datetime('now','localtime') WHERE user_id = ? AND revoked_at IS NULL").run(userId);
}

function lastPoint(db, userId, entryId) {
  return db.prepare(`SELECT lat, lng, acc, speed, heading, battery, at FROM phone_positions WHERE user_id = ? ${entryId ? 'AND entry_id = ?' : ''} ORDER BY at DESC LIMIT 1`)
    .get(...(entryId ? [userId, entryId] : [userId])) || null;
}
const minutesSince = t => t ? (Date.now() - new Date(t)) / 60000 : Infinity;

/** Everyone being tracked right now: on the clock, in a tracked role. */
export function trackedPeople(db) {
  const cfg = trackingConfig(db);
  if (!cfg.on) return [];
  const rows = db.prepare(`SELECT e.id AS entry_id, e.clock_in, u.id AS user_id, u.name, u.role, u.technician_id, t.color
    FROM time_entries e JOIN users u ON u.id = e.user_id LEFT JOIN technicians t ON t.id = u.technician_id
    WHERE e.clock_out IS NULL AND u.active = 1 ORDER BY u.name`).all().filter(r => cfg.roles.includes(r.role));
  return rows.map(r => {
    const last = lastPoint(db, r.user_id, r.entry_id);
    const tok = db.prepare('SELECT device, last_seen FROM phone_track_tokens WHERE user_id = ? AND entry_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1').get(r.user_id, r.entry_id);
    const age = minutesSince(last?.at);
    return { ...r, last, device: tok?.device || null, sharing: !!tok, status: !last ? 'none' : age > cfg.staleMin ? 'stale' : 'live', minutes_ago: Number.isFinite(age) ? Math.round(age) : null };
  });
}

/** technician_id → their phone's latest on-the-clock position (for ETAs on the live map). */
export function phonesByTechnician(db) {
  const out = new Map();
  for (const p of trackedPeople(db)) if (p.technician_id && p.last && p.status === 'live') out.set(p.technician_id, { ...p.last, source: 'phone' });
  return out;
}

/** Save the points a phone sent. Returns { ok, saved, every } or { stop: true, reason }. */
export function receivePing(db, token, body, device) {
  if (!token) throw new HttpError(401, 'Missing tracking token');
  const tok = db.prepare('SELECT * FROM phone_track_tokens WHERE token_hash = ?').get(sha(token));
  if (!tok || tok.revoked_at) return { stop: true, reason: 'ended' };
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(tok.user_id);
  const cfg = trackingConfig(db);
  const entry = user?.active ? openEntry(db, user.id) : null;
  const stop = reason => { revokePhoneTracking(db, tok.user_id); return { stop: true, reason }; };
  if (!user?.active) return stop('inactive');
  if (!isTracked(db, user, cfg)) return stop('off');
  if (!entry || entry.id !== tok.entry_id) return stop('clocked_out');

  const list = (Array.isArray(body?.points) ? body.points : [body]).slice(0, 500);
  const startMs = new Date(entry.clock_in).getTime() - 60e3;
  const nowMs = Date.now();
  const ins = db.prepare('INSERT INTO phone_positions (user_id, entry_id, lat, lng, acc, speed, heading, battery, at) VALUES (?,?,?,?,?,?,?,?,?)');
  let saved = 0;
  for (const p of list) {
    const lat = num(p?.lat, -90, 90), lng = num(p?.lng ?? p?.lon, -180, 180);
    if (lat == null || lng == null || (lat === 0 && lng === 0)) continue;
    let t = Number(p.time ?? p.timestamp);
    if (!Number.isFinite(t)) t = nowMs;
    if (t < 1e12) t *= 1000; // seconds → ms
    if (t < startMs || t > nowMs + 120e3) continue; // only while on the clock
    ins.run(user.id, entry.id, lat, lng, num(p.accuracy ?? p.acc, 0, 100000), num(p.speed, 0, 150), num(p.heading ?? p.bearing, 0, 360), num(p.battery, 0, 100), stamp(new Date(Math.min(t, nowMs))));
    saved++;
  }
  db.prepare("UPDATE phone_track_tokens SET last_seen = datetime('now','localtime'), device = COALESCE(?, device) WHERE id = ?").run(device || null, tok.id);
  return { ok: true, saved, every: cfg.every };
}

/** Every few minutes: tell the office about people on the clock whose phone isn't reporting. */
export function checkPhoneTracking(db) {
  const cfg = trackingConfig(db);
  if (!cfg.on) return;
  for (const p of trackedPeople(db)) {
    const since = p.last?.at || p.clock_in;
    if (minutesSince(since) < cfg.staleMin) continue;
    const link = `#/map?person=${p.user_id}&entry=${p.entry_id}`;
    if (!p.last) raiseAlert(db, { kind: 'phone_location_off', severity: 'info', link, dedupeHours: 24, roles: 'owner,admin',
      title: `${p.name} is on the clock but isn't sharing a location`,
      body: `Clocked in at ${p.clock_in.slice(11, 16)}. Location may be turned off, the app may not be open, or they clocked in from a computer.` });
    else raiseAlert(db, { kind: 'phone_location_stale', severity: 'info', link: `${link}&since=${p.last.at.slice(0, 16)}`, dedupeHours: 12, roles: 'owner,admin',
      title: `${p.name}'s location hasn't updated in ${p.minutes_ago} minutes`,
      body: `Last seen at ${p.last.at.slice(11, 16)}${p.last.battery != null ? ` with ${Math.round(p.last.battery)}% battery` : ''}. The phone may be off, out of signal, or location was turned off.` });
  }
}

/** Daily: delete history older than the company's limit. */
export function purgePhonePositions(db) {
  const cfg = trackingConfig(db);
  const cutoff = new Date(Date.now() - cfg.keepDays * 86400e3);
  const r = db.prepare('DELETE FROM phone_positions WHERE at < ?').run(stamp(cutoff));
  db.prepare("DELETE FROM phone_track_tokens WHERE revoked_at IS NOT NULL AND revoked_at < datetime('now','localtime','-30 days')").run();
  return r.changes;
}

export function registerPhoneTrackRoutes(r) {
  // ---- the employee's own view
  r('GET', '/api/tracking/me', G.all, ({ db, user }) => {
    const cfg = trackingConfig(db);
    const tracked = isTracked(db, user, cfg);
    const entry = openEntry(db, user.id);
    return {
      enabled: cfg.on, tracked, on_clock: !!entry, acknowledged: tracked ? acked(db, user.id, cfg) : true,
      policy: tracked ? cfg.policy : null, policy_hash: cfg.policyHash, every: cfg.every, keep_days: cfg.keepDays,
      last_at: tracked && entry ? lastPoint(db, user.id, entry.id)?.at || null : null,
    };
  });
  r('POST', '/api/tracking/me/ack', G.all, ({ db, user, body }) => {
    const cfg = trackingConfig(db);
    if (body.policy_hash && body.policy_hash !== cfg.policyHash) throw new HttpError(409, 'The policy was just changed. Please read it again.');
    if (!acked(db, user.id, cfg)) {
      db.prepare('INSERT INTO phone_track_acks (user_id, policy_hash, device) VALUES (?,?,?)').run(user.id, cfg.policyHash, String(body.device || '').slice(0, 60) || null);
      audit(db, user, 'accept location policy', 'users', user.id, `policy ${cfg.policyHash}`);
    }
    return { ok: true };
  });
  r('POST', '/api/tracking/me/start', G.all, ({ db, user, body }) => {
    const cfg = trackingConfig(db);
    if (!isTracked(db, user, cfg)) return { tracked: false };
    const entry = openEntry(db, user.id);
    if (!entry) throw new HttpError(409, 'You are not clocked in');
    if (!acked(db, user.id, cfg)) { const e = new HttpError(409, 'Please accept the location policy first.'); e.code = 'tracking_ack_required'; throw e; }
    revokePhoneTracking(db, user.id);
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO phone_track_tokens (user_id, entry_id, token_hash, device) VALUES (?,?,?,?)').run(user.id, entry.id, sha(token), String(body.device || '').slice(0, 60) || null);
    const company = getSettings(db).company_name || 'Covenant';
    return { tracked: true, token, path: PING_PATH, every: cfg.every,
      notification: { title: `${company}: on the clock`, text: 'Sharing your location until you clock out.' } };
  });
  r('POST', '/api/tracking/me/stop', G.all, ({ db, user }) => { revokePhoneTracking(db, user.id); return { ok: true }; });

  // ---- the phone sends its location here (token, no session: works in the background)
  r('POST', PING_PATH, null, ({ db, req, body }) => {
    const auth = String(req.headers.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : String(body?.token || '');
    return receivePing(db, token, body, String(req.headers['x-device'] || '').slice(0, 60));
  });

  // ---- owners/admins
  r('GET', '/api/tracking/people', MANAGE, ({ db }) => ({ on: trackingConfig(db).on, people: trackedPeople(db) }));
  r('GET', '/api/tracking/people/:id/route', MANAGE, ({ db, user, params, query }) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') ? query.date : todayLocal();
    const person = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(Number(params.id));
    if (!person) throw new HttpError(404, 'Not found');
    const points = db.prepare(`SELECT lat, lng, acc, speed, battery, at FROM phone_positions WHERE user_id = ? AND at >= ? AND at < ? ORDER BY at`)
      .all(person.id, `${date}T00:00:00`, `${date}T23:59:60`);
    const entries = db.prepare(`SELECT clock_in, clock_out FROM time_entries WHERE user_id = ? AND substr(clock_in,1,10) = ? ORDER BY clock_in`).all(person.id, date);
    audit(db, user, 'view location history', 'users', person.id, `${person.name} on ${date}`);
    return { person, date, points, entries, keep_days: trackingConfig(db).keepDays };
  });
}
