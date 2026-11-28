// Phone location while on the clock (only when the company turned it on).
//
// In the Android / iPhone app the native tracker keeps sharing in the background (screen off,
// phone in a pocket). In a plain browser we can only share while the page is open.
import { html, openModal, toast, $ } from './ui.js';
import { GET, POST } from './api.js';
import { inApp, platform, callNative } from './native.js';

let web = null; // { watch, timer, url, token, every, queue }

/** The location policy screen. Resolves true once accepted. */
export function acceptPolicy(me) {
  return new Promise(resolve => {
    let done = false;
    const { el, close } = openModal({
      title: 'Location while on the clock', size: 'sm',
      body: html`<div class="policy-text">${me.policy}</div>
        <p class="small muted" style="margin-bottom:0">${inApp ? 'Your phone will ask to allow location. Choose “While using the app”.' : 'Your browser will ask to share your location.'}</p>`,
      foot: html`<button class="btn" data-close>Not now</button><button class="btn primary" data-ok>I understand — clock in</button>`,
    });
    $('[data-ok]', el).addEventListener('click', async e => {
      e.target.disabled = true;
      try {
        await POST('/api/tracking/me/ack', { policy_hash: me.policy_hash, device: inApp ? `${platform} app` : 'browser' });
        done = true; close(); resolve(true);
      } catch (err) { toast(err.message, 'error'); e.target.disabled = false; }
    });
    new MutationObserver((_, obs) => { if (!el.isConnected) { obs.disconnect(); if (!done) resolve(false); } }).observe(document.body, { childList: true });
  });
}

/** Start sharing (right after clocking in, or when the app opens while on the clock). */
export async function startSharing({ quiet = false } = {}) {
  let st;
  try { st = await POST('/api/tracking/me/start', { device: inApp ? `${platform} app` : 'browser' }); } catch { return null; }
  if (!st?.tracked) return null;
  const url = location.origin + st.path;
  if (inApp) {
    try {
      await callNative('Tracker', 'start', { url, token: st.token, every: st.every, title: st.notification.title, text: st.notification.text });
      stopWeb();
      return 'app';
    } catch (e) {
      if (e?.code === 'denied' || /permission/i.test(e?.message || '')) {
        if (!quiet) toast('Location isn’t allowed for this app, so the office will see that your location is off. Turn it on in your phone’s Settings → Apps → Covenant → Location.', 'error');
        return null;
      }
      // An older version of the app without background sharing: share while it's open instead.
    }
  }
  startWeb(url, st.token, st.every);
  return 'page';
}

/** Stop sharing (after clocking out or signing out). The server has already ended it. */
export async function stopSharing() {
  stopWeb();
  if (inApp) await callNative('Tracker', 'stop').catch(() => {});
}

/** When the app or page opens: carry on sharing if we're on the clock. */
export async function resumeSharing() {
  const me = await GET('/api/tracking/me').catch(() => null);
  if (!me?.tracked) { if (inApp) callNative('Tracker', 'stop').catch(() => {}); return; }
  if (me.on_clock && me.acknowledged) startSharing({ quiet: true });
  else stopSharing();
}

/** One line for the clock card: tells people their location is being shared. */
export function sharingNote(me) {
  if (!me?.tracked || !me.on_clock) return '';
  return html`<div class="small sharing-note">📍 Sharing your location until you clock out.
    ${!inApp ? html`<span class="muted">In a browser this only works while this page is open; the Covenant app shares in the background.</span>` : ''}</div>`;
}

// ---- browser fallback: only while the page is open
function startWeb(url, token, every) {
  stopWeb();
  if (!navigator.geolocation) return;
  web = { url, token, every, queue: [], last: 0 };
  web.watch = navigator.geolocation.watchPosition(p => {
    if (!web) return;
    web.queue.push({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading, time: p.timestamp });
    if (web.queue.length > 500) web.queue.shift();
    if (Date.now() - web.last > every * 900) flush();
  }, () => {}, { enableHighAccuracy: true, maximumAge: 30000 });
  web.timer = setInterval(flush, every * 1000);
}
async function flush() {
  if (!web || !web.queue.length) return;
  const w = web, batch = w.queue.splice(0, 200);
  w.last = Date.now();
  try {
    const r = await fetch(w.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${w.token}` }, body: JSON.stringify({ points: batch }) });
    const d = await r.json().catch(() => ({}));
    if (d.stop || r.status === 401) stopWeb();
  } catch { w.queue.unshift(...batch); }
}
function stopWeb() {
  if (!web) return;
  if (web.watch != null) navigator.geolocation.clearWatch(web.watch);
  clearInterval(web.timer);
  web = null;
}
