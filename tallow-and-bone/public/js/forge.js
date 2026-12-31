// Casts figures and scenery off the main thread and keeps every finished piece, so the tenth goblin
// costs nothing. Falls back to casting here, a piece at a time, where workers are not available.
import { geometry } from './paint.js';
import { cleanFig } from './look.js';
import { COARSE } from './scenery2.js';
import { PROPS } from './scenery.js';

const done = new Map(), wait = new Map(), queue = [];
let pool, local;
const small = Math.min(screen.width, screen.height) < 600 || (navigator.deviceMemory || 8) < 4;
export const FINE = small ? 0.0125 : 0.0095, PLAY = small ? 0.022 : 0.0165;

function start() {
  pool = [];
  const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  for (let i = 0; i < n; i++) {
    try {
      const w = { w: new Worker(new URL('./sculpt-worker.js', import.meta.url), { type: 'module' }), job: null };
      w.w.onmessage = ({ data }) => { const j = w.job; w.job = null; if (data.err) j.fail(new Error(data.err)); else j.ok(data.m); next(); };
      w.w.onerror = (e) => { e.preventDefault?.(); pool = pool.filter((o) => o !== w); w.w.terminate(); if (w.job) queue.unshift(w.job); w.job = null; next(); };
      pool.push(w);
    } catch { break; }
  }
}
function next() {
  if (!pool) start();
  queue.sort((a, b) => a.pri - b.pri || a.n - b.n);
  if (!pool.length) return here();
  for (const w of pool) if (!w.job && queue.length) { w.job = queue.shift(); w.w.postMessage(w.job.spec); }
}
async function here() {
  if (local) return;
  local = true;
  const { build } = await import('./sculpt-worker.js');
  while (queue.length) { const j = queue.shift(); await new Promise((r) => setTimeout(r, 20)); try { j.ok(build(j.spec)); } catch (e) { j.fail(e); } }
  local = false;
}
let count = 0;
// spec: { kind: 'hero' | 'foe' | 'prop', ... , voxel }. pri: 0 on screen now, 1 soon, 2 someday.
export function cast(spec, pri = 0) {
  const k = JSON.stringify(spec);
  if (done.has(k)) return Promise.resolve(done.get(k));
  if (wait.has(k)) { const w = wait.get(k); w.job.pri = Math.min(w.job.pri, pri); return w.p; }
  const job = { spec, pri, n: count++ }, p = new Promise((ok, fail) => { job.ok = ok; job.fail = fail; }).then((m) => { const g = geometry(m); g.userData.face = m.face; done.set(k, g); wait.delete(k); return g; }, (e) => { wait.delete(k); console.error('casting failed', k, e); throw e; });
  wait.set(k, { job, p });
  queue.push(job);
  next();
  return p;
}
export const ready = (spec) => done.get(JSON.stringify(spec));
// Previews are large and one-off: let go of them again.
export function melt(spec) { const k = JSON.stringify(spec), g = done.get(k); if (g) { g.dispose(); done.delete(k); } }
export const heroSpec = (h, voxel = PLAY) => ({ kind: 'hero', cls: h.cls, anc: h.anc, color: h.color, fig: cleanFig(h.fig, h.cls, h.anc), voxel });
export const foeSpec = (kind, theme, voxel = PLAY) => ({ kind: 'foe', foe: kind, theme: theme || 'crypt', voxel });
export const propSpec = (type, theme, v = 0, voxel = Math.max(small ? 0.026 : 0.019, COARSE[type] || 0)) => ({ kind: 'prop', type, theme, v: PROPS[type]?.length > 2 ? v : 0, voxel }); // most things come in one variety
export const busy = () => queue.length + (pool || []).filter((w) => w.job).length;
