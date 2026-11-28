// When Covenant Systems runs inside the Android / iPhone app (security-platform/mobile), the app adds a
// small native bridge (window.Capacitor). This module uses it for notifications and for
// "Change company"; in a normal browser everything here is switched off.
import { GET, POST, api } from './api.js';

const cap = window.Capacitor;
export const inApp = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() && cap.nativePromise);
export const platform = inApp ? cap.getPlatform() : 'web';
const call = (plugin, method, options = {}) => cap.nativePromise(plugin, method, options);
/** Call one of the app's own plugins (only inside the app). */
export const callNative = (plugin, method, options = {}) => inApp ? call(plugin, method, options) : Promise.reject(new Error('Not in the app'));
const TOKEN_KEY = 'so_app_push_token';
const saved = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
const remember = t => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } };

let configured = null;
async function serverReady() {
  if (configured === null) configured = !!(await GET('/api/push/device').catch(() => ({}))).configured;
  return configured;
}
async function appVersion() { try { return (await call('Company', 'get')).version || ''; } catch { return ''; } }
async function register(token) {
  await POST('/api/push/device', { token, platform, app_version: await appVersion() });
  remember(token);
}

/** 'on' | 'off' | 'blocked' | 'unsupported' (same answers as the browser version). */
export async function appPushState() {
  if (!(await serverReady())) return 'unsupported';
  const p = await call('FirebaseMessaging', 'checkPermissions').catch(() => null);
  if (!p) return 'unsupported';
  if (p.receive === 'denied') return 'blocked';
  return p.receive === 'granted' && saved() ? 'on' : 'off';
}
export async function enableAppPush() {
  const p = await call('FirebaseMessaging', 'requestPermissions');
  if (p.receive !== 'granted') throw new Error('Notifications were not allowed. Turn them on in your phone’s Settings → Apps → Covenant Systems → Notifications.');
  const { token } = await call('FirebaseMessaging', 'getToken');
  await register(token);
}
export async function disableAppPush() {
  const t = saved();
  if (t) await api('DELETE', `/api/push/device?token=${encodeURIComponent(t)}`).catch(() => {});
  remember(null);
  await call('FirebaseMessaging', 'deleteToken').catch(() => {});
}

/** Before signing out: stop this phone getting the next person's notifications. */
export async function appSignOut() {
  if (!inApp) return;
  const t = saved();
  if (t) await api('DELETE', `/api/push/device?token=${encodeURIComponent(t)}`).catch(() => {});
}

/** "Change company": forget the server address and go back to the app's first screen. */
export async function changeCompany() {
  await appSignOut();
  await call('Company', 'reset');
}
/** Android: a home-screen shortcut with the company's own name and icon. */
export async function addHomeShortcut(name) {
  let icon = '';
  try {
    const blob = await (await fetch('/api/public/icon', { cache: 'no-store' })).blob();
    icon = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(''); r.readAsDataURL(blob); });
  } catch { /* the app's own icon is used */ }
  return call('Company', 'addShortcut', { name, icon });
}
export async function appInfo() {
  try { return await call('Company', 'get'); } catch { return {}; }
}

let listening = false;
/** After sign-in: keep this phone's notification token current and open tapped notifications. */
export async function startApp() {
  if (!inApp) return;
  document.documentElement.classList.add('in-app');
  if (!listening) {
    listening = true;
    cap.addListener('FirebaseMessaging', 'notificationActionPerformed', ev => {
      const url = ev?.notification?.data?.url;
      // Notes carry addresses like "/#/chat/12"; open the screen they point at.
      if (typeof url === 'string' && url.startsWith('/')) location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : '#/';
    });
    cap.addListener('FirebaseMessaging', 'tokenReceived', ev => { if (ev?.token && saved()) register(ev.token).catch(() => {}); });
  }
  // Notifications were already allowed (or this is a new sign-in on the same phone): re-register.
  try {
    if (await serverReady() && (await call('FirebaseMessaging', 'checkPermissions')).receive === 'granted') {
      const { token } = await call('FirebaseMessaging', 'getToken');
      await register(token);
    }
  } catch { /* no Firebase in this build */ }
}
