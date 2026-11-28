// The Android / iPhone apps (security-platform/mobile).
//
// - /api/public/app-info lets the app's "company address" screen confirm it found a Covenant Systems
//   server, and show the company's name and logo.
// - Phones running the app register a Firebase Cloud Messaging (FCM) token; notifyPush() then
//   sends app notifications through FCM, alongside the browser Web Push it already does.
//
// FCM belongs to whoever publishes the app: they make one Firebase project for the app and give
// each company's server its service-account key (FCM_SERVICE_ACCOUNT_FILE). Without it, the app
// still works; it just can't receive notifications.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { G } from '../public/js/schema.js';
import { getSettings } from './db.js';
import { HttpError } from './resources.js';

const TOKEN_URL = () => process.env.FCM_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const API_BASE = () => process.env.FCM_API_BASE || 'https://fcm.googleapis.com';

let account; // { project_id, client_email, private_key } or null
let cached = { token: null, exp: 0 };

/** The app publisher's Firebase service account, or null when app notifications aren't set up. */
export function fcmAccount() {
  if (account !== undefined) return account;
  account = null;
  const file = process.env.FCM_SERVICE_ACCOUNT_FILE;
  if (!file) return account;
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j.project_id && j.client_email && j.private_key) account = { project_id: j.project_id, client_email: j.client_email, private_key: j.private_key };
    else console.error('FCM_SERVICE_ACCOUNT_FILE is not a Firebase service-account key (project_id, client_email, private_key)');
  } catch (e) { console.error('FCM_SERVICE_ACCOUNT_FILE:', e.message); }
  return account;
}
export function resetFcm() { account = undefined; cached = { token: null, exp: 0 }; } // tests

const b64u = b => Buffer.from(b).toString('base64url');
async function accessToken(acc) {
  if (cached.token && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64u(JSON.stringify({
    iss: acc.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: TOKEN_URL(), iat: now, exp: now + 3600 }))}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), acc.private_key);
  const res = await fetch(TOKEN_URL(), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64u(sig)}` }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error(`Firebase sign-in failed (${res.status}) ${j.error_description || j.error || ''}`.trim());
  cached = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return cached.token;
}

/**
 * Send `note` ({ title, body, url, tag }) to the users' phones that have the app.
 * Returns a promise (tests wait on it); callers normally don't.
 */
export async function sendNative(db, userIds, note) {
  const acc = fcmAccount();
  if (!acc || !userIds?.length || !note?.title) return 0;
  const devices = db.prepare(`SELECT * FROM push_devices WHERE user_id IN (${userIds.map(() => '?').join(',')})`).all(...userIds);
  if (!devices.length) return 0;
  let token;
  try { token = await accessToken(acc); } catch (e) { console.error('app notifications:', e.message); return 0; }
  let sent = 0;
  await Promise.all(devices.map(async d => {
    const message = {
      token: d.token,
      notification: { title: String(note.title).slice(0, 120), body: String(note.body || '').slice(0, 240) },
      data: { url: String(note.url || '/'), ...(note.tag ? { tag: String(note.tag) } : {}) },
      android: { priority: 'high', notification: { ...(note.tag ? { tag: String(note.tag) } : {}), default_sound: true } },
      apns: { headers: { 'apns-priority': '10', ...(note.tag ? { 'apns-collapse-id': String(note.tag).slice(0, 64) } : {}) }, payload: { aps: { sound: 'default' } } },
    };
    try {
      const res = await fetch(`${API_BASE()}/v1/projects/${encodeURIComponent(acc.project_id)}/messages:send`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message }) });
      if (res.ok) { sent++; return; }
      const j = await res.json().catch(() => ({}));
      const code = j.error?.details?.find(x => x.errorCode)?.errorCode || j.error?.status;
      // The app was uninstalled or the token was replaced: forget this phone.
      if (res.status === 404 || code === 'UNREGISTERED' || (res.status === 400 && code === 'INVALID_ARGUMENT')) db.prepare('DELETE FROM push_devices WHERE id = ?').run(d.id);
      else if (res.status === 401) cached = { token: null, exp: 0 };
    } catch { /* offline: try next time */ }
  }));
  return sent;
}

export function registerNativeRoutes(r) {
  // Public and readable from the app's own screen (a different origin), so it allows any origin.
  // It only says "this is Covenant Systems" and the company's name; nothing private.
  r('GET', '/api/public/app-info', null, ({ db, res }) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const s = getSettings(db);
    return { app: 'secureops', company: s.company_name || 'Covenant Systems', logo: !!s.logo_key, icon: !!s.icon_key, app_notifications: !!fcmAccount() };
  });
  r('GET', '/api/push/device', G.all, () => ({ configured: !!fcmAccount() }));
  r('POST', '/api/push/device', G.all, ({ db, user, body }) => {
    const token = String(body.token || '').trim();
    if (!/^[\w:.-]{20,4096}$/.test(token)) throw new HttpError(400, 'Invalid device token');
    const platform = ['android', 'ios'].includes(body.platform) ? body.platform : 'android';
    db.prepare(`INSERT INTO push_devices (user_id, token, platform, app_version) VALUES (?,?,?,?)
      ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform, app_version = excluded.app_version, last_seen = datetime('now','localtime')`)
      .run(user.id, token, platform, String(body.app_version || '').slice(0, 20));
    return { ok: true, configured: !!fcmAccount() };
  });
  r('DELETE', '/api/push/device', G.all, ({ db, user, query }) => {
    db.prepare('DELETE FROM push_devices WHERE user_id = ? AND token = ?').run(user.id, String(query.token || ''));
    return { ok: true };
  });
}
