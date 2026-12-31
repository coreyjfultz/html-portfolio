// Small DOM helpers, the icon set and saved settings. Text always goes in as text, never as HTML.
import { ART } from './icons.js';

export const $ = (id) => document.getElementById(id);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) e.style.setProperty(p, x);
    else if (k === 'value' || k === 'checked' || k === 'disabled') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(3)) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
// Replace children without losing the scroll position or the keyboard focus. When nothing would
// change the old nodes stay, so a click that is half way through is never lost.
export function fill(el, ...kids) {
  // Never redraw under a pressed button: the click would be lost. Wait for the release.
  if (el.querySelector('button:active')) {
    if (!el.later) addEventListener('pointerup', () => setTimeout(() => { const k = el.later; el.later = null; if (k) fill(el, ...k); }), { once: true });
    el.later = kids;
    return;
  }
  el.later = null;
  const next = h('div', {}, kids);
  if (next.innerHTML === el.innerHTML && el.childNodes.length) return;
  const kept = [...el.querySelectorAll('input[id],textarea[id]')].filter((e) => e.type !== 'checkbox').map((e) => [e.id, e.value, e.selectionStart]);
  const id = document.activeElement && el.contains(document.activeElement) ? document.activeElement.id : '', top = el.scrollTop, left = el.scrollLeft;
  el.replaceChildren(...next.childNodes);
  el.scrollTop = top; el.scrollLeft = left;
  for (const [k, v] of kept) { const e = $(k); if (e && el.contains(e)) e.value = v; }
  if (id && $(id)) { $(id).focus({ preventScroll: true }); const c = kept.find((k) => k[0] === id); if (c) $(id).setSelectionRange(c[2], c[2]); }
}

const PATHS = {
  blade: 'M20 3l-9.5 9.5M20 3v4l-8 8-3-3 8-8zM5 13l6 6M8 16l-4.5 4.5',
  arrow: 'M4 20L20 4M14 4h6v6M4 20l1-5M4 20l5-1M7 17l-3-1M7 17l1 3',
  spell: 'M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3L3.5 11l6.3-2.2zM19 17v4M17 19h4',
  burst: 'M12 12m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22M5 5l2.4 2.4M16.6 16.6L19 19M19 5l-2.4 2.4M7.4 16.6L5 19',
  heal: 'M12 20.5C5 15.5 3 12 3 8.8A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 9 1.8c0 3.2-2 6.7-9 11.7zM12 9.5v6M9 12.5h6',
  shield: 'M12 3l7.5 2.5V11c0 5-3 8-7.5 10-4.5-2-7.5-5-7.5-10V5.5z',
  step: 'M5 20c0-7 3-10 8-10h5M14 5l5 5-5 5',
  item: 'M9.5 3h5M10.5 3v5L6 16.5A3 3 0 0 0 8.7 21h6.6a3 3 0 0 0 2.7-4.5L13.5 8V3M8 15h8',
  boot: 'M8 3v11H5v5h14v-2c0-2-2-3-5-3.5V3z',
  door: 'M6 21V4.5C6 3.7 6.7 3 7.5 3h9c.8 0 1.5.7 1.5 1.5V21M3.5 21h17M14.5 12v.5',
  camp: 'M12 3c3 4 5 5.5 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.5 1 2 2 2 0-3-.5-4.5 1-7zM4 21l16-3M4 18l16 3',
  stairs: 'M3 5h5v5h5v5h5v5h3',
  chat: 'M4 5h16v11H11l-5 4v-4H4z',
  sound: 'M4 9.5v5h4l5 4v-13l-5 4zM16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  mute: 'M4 9.5v5h4l5 4v-13l-5 4zM17 9.5l5 5M22 9.5l-5 5',
  menu: 'M4 6.5h16M4 12h16M4 17.5h16',
  book: 'M12 6c-2-1.5-5-2-8.5-2v14c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2V4C17 4 14 4.5 12 6zM12 6v14',
  die: 'M12 2.5l8.5 5v9l-8.5 5-8.5-5v-9zM12 7.5l5 8.5H7zM12 2.5v5M20.5 16.5L17 16M3.5 16.5L7 16',
  eye: 'M2.5 12C5 7.500 8.500 5.500 12 5.500s7 2 9.500 6.500c-2.500 4.500-6 6.500-9.500 6.500S5 16.500 2.500 12zM12 12m-2.800 0a2.800 2.800 0 1 0 5.600 0a2.800 2.800 0 1 0 -5.600 0',
  map: 'M3 6l6-2.500 6 2.500 6-2.500V18l-6 2.500L9 18l-6 2.500zM9 3.500V18M15 6v14.500',
  gate: 'M4 21V10a8 8 0 0 1 16 0v11M8 21V5M12 21V3M16 21V5M4 12h16M4 16.500h16',
  ring: 'M12 14.500m-6 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M9 8.800L8 5l4-2.500L16 5l-1 3.800', whetstone: 'M3 16l12-6 6 3-12 6zM3 16v2.500l6 3V19M21 13v2.500l-12 6M13 7l7-4',
  x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', flag: 'M6 21V4h12l-3 4 3 4H6', slip: 'M3 8h9a4 4 0 1 1 0 8H8M11 13l-3 3 3 3',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path');
  const art = ART[name];
  s.setAttribute('viewBox', art ? '0 0 512 512' : '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('ic'); if (art) s.classList.add('art');
  p.setAttribute('d', art || PATHS[name] || PATHS.x);
  s.append(p);
  return s;
}
export const iconFor = (ab) => (ART[ab.id] ? ab.id : ab.item ? 'item' : ab.area ? 'burst' : ab.kind === 'heal' ? 'heal' : ab.kind === 'step' ? 'step' : ab.kind === 'buff' ? 'shield' : ab.kind === 'attack' && ab.rng > 1 && ab.type === 'pierce' ? 'arrow' : ab.kind === 'attack' && ab.rng <= 1 ? 'blade' : 'spell');

export const store = {
  get(k, d) { try { const v = localStorage.getItem('tallow-' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { if (v === null) localStorage.removeItem('tallow-' + k); else localStorage.setItem('tallow-' + k, JSON.stringify(v)); return true; } catch { return false; } },
};
export const settings = Object.assign({ sound: true, auto: false }, store.get('settings', {}));
export const setSetting = (k, v) => { settings[k] = v; store.set('settings', settings); };

// ---- sound: everything is synthesised, so there is nothing to download ----------------------------
let ac, out, noise;
function audio() {
  if (!settings.sound) return null;
  if (!ac) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ac = new C();
    out = ac.createGain(); out.gain.value = 0.5; out.connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
export const wakeAudio = () => { audio(); };
function hiss(at, len, freq, q, vol, type = 'bandpass', to) {
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; s.loop = true;
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, at);
  if (to) f.frequency.exponentialRampToValueAtTime(to, at + len);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0005, at + len);
  s.connect(f).connect(g).connect(out);
  s.start(at, Math.random()); s.stop(at + len);
}
function tone(at, len, f0, f1, vol, type = 'sine') {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + len);
  g.gain.setValueAtTime(0.0005, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0005, at + len);
  o.connect(g).connect(out); o.start(at); o.stop(at + len);
}
const SOUNDS = {
  dice: (t) => { for (let i = 0; i < 5; i++) hiss(t + i * 0.085 * (1 + i * 0.12), 0.045, 2300 + Math.random() * 1200, 3, 0.55 - i * 0.07); },
  step: (t) => { hiss(t, 0.05, 700, 2, 0.32); tone(t, 0.05, 190, 90, 0.18); },
  tiles: (t) => { for (let i = 0; i < 12; i++) hiss(t + i * 0.055, 0.05, 500 + Math.random() * 700, 3, 0.28); },
  hit: (t) => { hiss(t, 0.12, 900, 0.8, 0.8, 'lowpass', 200); tone(t, 0.16, 150, 50, 0.6); },
  crit: (t) => { SOUNDS.hit(t); tone(t + 0.04, 0.5, 660, 640, 0.2, 'triangle'); tone(t + 0.04, 0.5, 990, 980, 0.14, 'triangle'); },
  miss: (t) => hiss(t, 0.18, 2600, 1.5, 0.22, 'bandpass', 900),
  bow: (t) => { tone(t, 0.09, 340, 120, 0.25, 'triangle'); hiss(t + 0.03, 0.2, 3200, 2, 0.16, 'bandpass', 1500); },
  magic: (t) => { tone(t, 0.32, 300, 900, 0.16, 'triangle'); hiss(t, 0.35, 1200, 1, 0.2, 'bandpass', 3800); },
  boom: (t) => { hiss(t, 0.7, 900, 0.5, 0.95, 'lowpass', 90); tone(t, 0.6, 90, 32, 0.8); },
  heal: (t) => [523, 659, 784].forEach((f, i) => tone(t + i * 0.09, 0.5, f, f, 0.15)),
  door: (t) => { hiss(t, 0.55, 260, 6, 0.8, 'bandpass', 420); tone(t + 0.5, 0.16, 90, 45, 0.5); },
  down: (t) => { tone(t, 0.7, 220, 70, 0.35, 'sawtooth'); tone(t, 0.5, 80, 40, 0.5); },
  turn: (t) => { tone(t, 0.5, 392, 392, 0.14, 'triangle'); tone(t + 0.12, 0.6, 587, 587, 0.13, 'triangle'); },
  fight: (t) => { [0, 0.2, 0.4].forEach((d) => { tone(t + d, 0.24, 110, 52, 0.75); hiss(t + d, 0.09, 320, 1, 0.4); }); },
  loot: (t) => [880, 1175, 1568].forEach((f, i) => tone(t + i * 0.06, 0.22, f, f, 0.09, 'triangle')),
  level: (t) => [392, 494, 587, 784].forEach((f, i) => tone(t + i * 0.12, 0.6, f, f, 0.15, 'triangle')),
  warn: (t) => { tone(t, 0.9, 70, 62, 0.5, 'sawtooth'); hiss(t, 0.9, 180, 1, 0.3, 'lowpass'); },
  pick: (t) => tone(t, 0.05, 700, 620, 0.08, 'triangle'),
};
export function play(name) { try { if (audio() && document.visibilityState === 'visible') SOUNDS[name](ac.currentTime + 0.005); } catch { /* sound is optional */ } }
