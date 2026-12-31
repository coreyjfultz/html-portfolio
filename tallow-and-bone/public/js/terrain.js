// Dungeon tiles built stone by stone, the light map that gives them soft shadow and firelight, and
// the wooden table underneath.
import * as THREE from '../vendor/three.module.min.js';
import { noise } from './sculpt.js';
import { W, H, key, N8, GRASS, COBBLE, PLANK, DIRT, BRIDGE, POOL } from './map.js';

const OX = W / 2 - 0.5, OY = H / 2 - 0.5;
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// ---- stones ---------------------------------------------------------------------------------------
class Pile {
  constructor(seed) { this.p = []; this.n = []; this.c = []; this.f = []; this.i = []; this.r = rng(seed); this.t = [1, 1, 1]; this.g = [232, 0, 0]; }
  // Colour and finish (roughness, metal, glow) for what follows. Left alone, stones are grey and take the room's colour.
  tint(hex = '#ffffff', rough = 232, metal = 0, glow = 0) { this.t = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); this.g = [rough, metal, glow]; return this; }
  // Move everything added since `from` (a vertex count) with a turn about x or z and a shift.
  turn(from, axis, a, [dx, dy, dz]) { const c = Math.cos(a), s = Math.sin(a); for (const [l, k] of [[this.p, 1], [this.n, 0]]) for (let i = from * 3; i < l.length; i += 3) { let [x, y, z] = [l[i], l[i + 1], l[i + 2]]; if (axis === 'x') [y, z] = [y * c - z * s, y * s + z * c]; else [x, y] = [x * c - y * s, x * s + y * c]; l[i] = x + dx * k; l[i + 1] = y + dy * k; l[i + 2] = z + dz * k; } }
  get size() { return this.p.length / 3; }
  vert(p, n, tone) { this.p.push(...p); this.n.push(...n); for (const k of this.t) this.c.push(Math.round(255 * Math.min(1, Math.max(0, tone * k)))); this.c.push(255); this.f.push(...this.g, 255); return this.p.length / 3 - 1; }
  // A block with worn, bevelled edges.
  block([cx, cy, cz], [hx, hy, hz], { bevel = 0.022, wob = 0.012, yaw = 0, tone = 0.86, under = false } = {}) {
    const r = this.r, base = this.p.length / 3, at = {}, t = tone * (0.86 + r() * 0.2), C = Math.cos(yaw), S = Math.sin(yaw), tx = (r() - 0.5) * wob * 1.4, tz = (r() - 0.5) * wob * 1.4;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const j = [(r() - 0.5) * wob * 2, (r() - 0.5) * wob * 0.7 + (sy > 0 ? sx * tx + sz * tz : 0), (r() - 0.5) * wob * 2], b = bevel * (0.75 + r() * 0.8), dark = sy < 0 ? 0.55 : 1;
      const put = (k, x, y, z, n) => { const X = x + j[0], Z = z + j[2]; at[k + sx + sy + sz] = this.vert([cx + X * C + Z * S, cy + y + j[1], cz - X * S + Z * C], [n[0] * C + n[2] * S, n[1], -n[0] * S + n[2] * C], t * (k === 'y' && sy > 0 ? 1 : 0.86) * dark); };
      put('x', sx * hx, sy * (hy - b), sz * (hz - b), [sx, 0, 0]); put('y', sx * (hx - b), sy * hy, sz * (hz - b), [0, sy, 0]); put('z', sx * (hx - b), sy * (hy - b), sz * hz, [0, 0, sz]);
    }
    const P = (i) => this.p.slice(i * 3, i * 3 + 3), mid = [cx, cy, cz];
    const tri = (a, b, c) => { const A = P(a), B = P(b), D = P(c), u = B.map((v, i) => v - A[i]), w = D.map((v, i) => v - A[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const out = n[0] * (A[0] - mid[0]) + n[1] * (A[1] - mid[1]) + n[2] * (A[2] - mid[2]) > 0; this.i.push(a, out ? b : c, out ? c : b); };
    const quad = (a, b, c, d) => { tri(a, b, c); tri(b, d, c); }, g = (k, x, y, z) => at[k + x + y + z], pm = [-1, 1];
    for (const s of pm) { quad(g('x', s, -1, -1), g('x', s, 1, -1), g('x', s, -1, 1), g('x', s, 1, 1)); if (s > 0 || under) quad(g('y', -1, s, -1), g('y', 1, s, -1), g('y', -1, s, 1), g('y', 1, s, 1)); quad(g('z', -1, -1, s), g('z', 1, -1, s), g('z', -1, 1, s), g('z', 1, 1, s)); }
    for (const a of pm) for (const b of pm) { if (b > 0 || under) quad(g('x', a, b, -1), g('x', a, b, 1), g('y', a, b, -1), g('y', a, b, 1)); quad(g('x', a, -1, b), g('x', a, 1, b), g('z', a, -1, b), g('z', a, 1, b)); if (a > 0 || under) quad(g('y', -1, a, b), g('y', 1, a, b), g('z', -1, a, b), g('z', 1, a, b)); }
    for (const a of pm) for (const b of under ? pm : [1]) for (const c of pm) tri(g('x', a, b, c), g('y', a, b, c), g('z', a, b, c));
    return base;
  }
  // A lump of living rock.
  rock([cx, cy, cz], [hx, hy, hz], tone = 0.85) {
    const g = (Pile.ico ||= (() => { const q = new THREE.IcosahedronGeometry(1, 2).attributes.position, seen = new Map(), v = [], i = []; for (let k = 0; k < q.count; k++) { const p = [q.getX(k), q.getY(k), q.getZ(k)], s = p.map((x) => x.toFixed(3)).join(); if (!seen.has(s)) { seen.set(s, v.length); v.push(p); } i.push(seen.get(s)); } return { v, i }; })());
    const r = this.r, a = r() * 9, b = r() * 9, c = r() * 9, base = this.p.length / 3, t = tone * (0.84 + r() * 0.22);
    const pts = g.v.map(([x, y, z]) => { const k = 1 + 0.2 * Math.sin(x * 3.1 + a) * Math.sin(y * 3.7 + b) + 0.14 * Math.sin(z * 5.3 + c + x * 2), f = (v) => Math.sign(v) * Math.abs(v) ** 0.72; return [cx + f(x) * hx * k, cy + f(y) * hy * k, cz + f(z) * hz * k]; });
    const n = pts.map(() => [0, 0, 0]);
    for (let k = 0; k < g.i.length; k += 3) { const [A, B, D] = [g.i[k], g.i[k + 1], g.i[k + 2]], u = pts[B].map((v, q) => v - pts[A][q]), w = pts[D].map((v, q) => v - pts[A][q]), m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const o of [A, B, D]) for (let q = 0; q < 3; q++) n[o][q] += m[q]; this.i.push(base + A, base + B, base + D); }
    pts.forEach((p, k) => { const l = Math.hypot(...n[k]) || 1, h = (p[1] - cy + hy) / (2 * hy); this.vert(p, n[k].map((v) => v / l), t * (0.55 + 0.5 * h)); });
  }
  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('paint', new THREE.BufferAttribute(new Uint8Array(this.c), 4, true)); g.setAttribute('finish', new THREE.BufferAttribute(new Uint8Array(this.f), 4, true));
    g.setIndex(this.i);
    return g;
  }
}
// Each floor tile is one of a few cuttings: a single flagstone, a pair, a cross of cobbles, a patchwork.
const CUTS = [[[0, 0, 0.485, 0.485]], [[-0.245, 0, 0.235, 0.485], [0.245, 0, 0.235, 0.485]], [[-0.245, -0.245, 0.235, 0.235], [0.245, -0.245, 0.235, 0.235], [-0.245, 0.245, 0.235, 0.235], [0.245, 0.245, 0.235, 0.235]], [[-0.15, -0.2, 0.33, 0.28], [0.34, -0.2, 0.14, 0.28], [-0.3, 0.29, 0.18, 0.19], [0.19, 0.29, 0.29, 0.19]], [[0, -0.245, 0.485, 0.235], [-0.245, 0.245, 0.235, 0.235], [0.245, 0.245, 0.235, 0.235]]];
const made = {};
export function tiles(theme) {
  if (made[theme]) return made[theme];
  const cave = theme === 'cavern' || theme === 'wilds', rough = { crypt: 0.013, cavern: 0.034, keep: 0.02, forge: 0.014, temple: 0.007 }[theme] || 0.012, bevel = cave ? 0.05 : theme === 'temple' ? 0.014 : 0.022;
  const floor = (theme === 'temple' ? [0, 0, 2, 0] : theme === 'forge' ? [0, 1, 4, 0] : [0, 3, 2, 4, 1, 3]).map((c, i) => {
    const s = new Pile(77 + i * 131 + theme.length), k = cave ? 0.02 : 0;
    s.block([0, -0.21, 0], [0.499, 0.2, 0.499], { bevel: 0.004, wob: 0, tone: 0.26 });
    for (const [x, z, a, b] of CUTS[c]) s.block([x, 0.018 + (s.r() - 0.5) * rough * 0.9, z], [a - k, 0.052, b - k], { bevel, wob: rough, yaw: cave ? (s.r() - 0.5) * 0.12 : 0, tone: 0.88 });
    return s.done();
  });
  const wall = Array.from({ length: 5 }, (_, i) => {
    const s = new Pile(991 + i * 77 + theme.length * 13);
    if (theme === 'town') { // the city wall: taller, with battlements
      for (let q = 0, y = -0.41; q < 5; q++, y += 0.27) { const at = (q + i) % 2 ? 0.14 : -0.16; for (const [a, b] of [[-0.499, at], [at, 0.499]]) s.block([(a + b) / 2, y + 0.135, 0], [(b - a) / 2 - 0.006, 0.13, 0.46 + s.r() * 0.02], { bevel: 0.03, wob: 0.014, tone: 0.74 + s.r() * 0.16 }); }
      s.block([0, 0.97, 0], [0.499, 0.035, 0.5], { tone: 0.95, bevel: 0.02 });
      for (const x of [-0.25, 0.25]) for (const z of [-0.36, 0.36]) if (x > 0 || i % 2) s.block([x, 1.11, z], [0.17, 0.11, 0.1], { tone: 1, bevel: 0.03 });
      return s.done();
    }
    if (cave) { s.block([0, -0.1, 0], [0.47, 0.32, 0.47], { tone: 0.4, bevel: 0.08 }); for (let q = 0; q < 4; q++) s.rock([(q % 2 - 0.5) * 0.46 + (s.r() - 0.5) * 0.1, 0.02 + s.r() * 0.12, (Math.floor(q / 2) - 0.5) * 0.46 + (s.r() - 0.5) * 0.1], [0.33 + s.r() * 0.05, 0.42 + s.r() * 0.13, 0.33 + s.r() * 0.05]); return s.done(); }
    let y = -0.41;
    for (const [q, h] of [0.15, 0.125, 0.125].entries()) { const split = (q + i) % 2 ? 0.16 : -0.14; for (const [a, b] of [[-0.497, split], [split, 0.497]]) { s.block([(a + b) / 2, y + h, 0], [(b - a) / 2 - 0.008, h - 0.007, 0.482 + s.r() * 0.014], { bevel: bevel * 1.2, wob: rough * 0.7, tone: 0.78 + s.r() * 0.12 }); } y += h * 2; }
    const lost = theme === 'keep' && i === 2, sp = [[-0.5, -0.02], [-0.02, 0.5]];
    s.block([0, y + 0.02, 0], [0.47, 0.03, 0.47], { tone: 0.35 });
    for (const [q, [a, b]] of sp.entries()) { if (lost && q) { s.block([0.2, y + 0.08, 0.15], [0.12, 0.06, 0.16], { yaw: 0.6, wob: 0.03, tone: 1 }); continue; } s.block([(a + b) / 2, y + 0.085 + (s.r() - 0.5) * rough, 0], [(b - a) / 2 - 0.008, 0.062, 0.505], { bevel: bevel * 1.3, wob: rough, tone: 1.08 }); }
    return s.done();
  });
  return (made[theme] = { floor, wall });
}

// Ground that is not flagstones: turf, cobbles, boards, earth, bridges and the beds of streams.
export const HUE = { [GRASS]: ['#626f42', '#52633a', '#747a49'], [COBBLE]: ['#978b7e', '#85796d', '#a39788'], [PLANK]: ['#8f6440', '#845a39', '#99704a'], [DIRT]: ['#86694a', '#7a5f43', '#8f7353'], [BRIDGE]: ['#94683f', '#875d38', '#9d734b'], [POOL]: ['#4a4a42', '#424239', '#52524a'] };
export function ground(mat) {
  if (made['g' + mat]) return made['g' + mat];
  const slab = (s, y = 0.058, tone = 0.84) => s.block([0, y / 2 - 0.205, 0], [0.5, y / 2 + 0.205, 0.5], { bevel: 0.002, wob: 0, tone });
  return (made['g' + mat] = Array.from({ length: mat === PLANK ? 3 : 5 }, (_, i) => {
    const s = new Pile(3000 + mat * 97 + i * 31), R = (a, b) => a + (b - a) * s.r();
    if (mat === COBBLE) { slab(s, 0.02, 0.36); for (let a = 0; a < 4; a++) { const o = ((a + i) % 2) * 0.12 - 0.06; for (let b = 0; b < 4; b++) s.block([-0.375 + b * 0.25 + (Math.abs(-0.375 + b * 0.25 + o) < 0.42 ? o * 0.7 : 0), 0.028 + R(-0.008, 0.008), -0.375 + a * 0.25], [0.112 - s.r() * 0.012, 0.042, 0.112 - s.r() * 0.01], { bevel: 0.034, wob: 0.014, yaw: R(-0.08, 0.08), tone: R(0.78, 1.0) }); } }
    if (mat === PLANK) { slab(s, 0.02, 0.24); for (let a = 0; a < 4; a++) { const z = -0.375 + a * 0.25, cut = (a + i) % 3 === 0 ? R(-0.2, 0.2) : null; for (const [l, q] of cut === null ? [[-0.499, 0.499]] : [[-0.499, cut], [cut, 0.499]]) s.block([(l + q) / 2, 0.036, z], [(q - l) / 2 - (cut === null ? 0 : 0.004), 0.032, 0.119], { bevel: 0.01, wob: 0.004, tone: R(0.76, 1.0) }); } }
    if (mat === BRIDGE) { for (const z of [-0.36, 0.36]) s.block([0, -0.06, z], [0.499, 0.055, 0.05], { bevel: 0.012, tone: 0.55 }); for (let a = 0; a < 5; a++) s.block([-0.4 + a * 0.2, 0.034 + R(-0.006, 0.006), R(-0.02, 0.02)], [0.09, 0.034, 0.485 + R(-0.03, 0.015)], { bevel: 0.014, wob: 0.012, yaw: R(-0.03, 0.03), tone: R(0.76, 1.02) }); }
    if (mat === POOL) { s.block([0, -0.4, 0], [0.5, 0.05, 0.5], { bevel: 0.002, wob: 0, tone: 0.55 }); for (let q = 0; q < 4; q++) { const k = R(0.07, 0.16); s.rock([R(-0.36, 0.36), -0.35, R(-0.36, 0.36)], [k, k * 0.6, k], R(0.6, 0.95)); } }
    return s.done();
  }));
}
// Turf and earth: one continuous skin whose edges wander, so nothing green or brown ends in a square.
// `mat(x, y)` says what a tile is made of; loose ends spill a little over neighbouring flagstones.
export const SOFT = [GRASS, DIRT];
export function under(mat, x, y) { // what is really underfoot at a point, once the edges have wandered
  const u = x + (noise(x * 1.7 + 11, 3, y * 1.7 + 7) - 0.5) * 0.95 + (noise(x * 5.3 + 2, 9, y * 5.3 + 4) - 0.5) * 0.34, v = y + (noise(x * 1.7 + 41, 5, y * 1.7 + 17) - 0.5) * 0.95 + (noise(x * 5.3 + 21, 9, y * 5.3 + 34) - 0.5) * 0.34;
  const here = mat(Math.round(x), Math.round(y)), m = mat(Math.round(u), Math.round(v));
  return m < 0 || m === POOL || m === BRIDGE || m === PLANK ? here : m;
}
export function turf(cells, mat, hues) {
  const n = 8, p = [], c = [], f = [], idx = [], at = new Map(), col = {};
  for (const m of SOFT) col[m] = hues[m].map((q) => [1, 3, 5].map((i) => parseInt(q.slice(i, i + 2), 16)));
  const high = (x, y) => 0.074 + (noise(x * 2.3 + 5, 1, y * 2.3 + 5) - 0.5) * 0.03;
  const vert = (i, j, m) => {
    const k = `${i},${j},${m}`;
    if (at.has(k)) return at.get(k);
    const x = i / n - 0.5, y = j / n - 0.5, a = noise(x * 0.23 + 5, 1, y * 0.23 + 5), q = col[m], o = a > 0.5 ? q[1] : q[2], t = Math.min(1, Math.abs(a - 0.5) * 3), g = (0.86 + 0.3 * noise(x * 3.1, 4, y * 3.1)) * (i % n === 0 || j % n === 0 ? 0.88 : 1);
    p.push(x - OX + (noise(x * 7.1, 2, y * 7.1) - 0.5) * 0.2, high(x, y) + (m === GRASS ? 0.012 : 0), y - OY + (noise(x * 7.1 + 50, 2, y * 7.1) - 0.5) * 0.2); for (let z = 0; z < 3; z++) c.push(Math.max(0, Math.min(255, Math.round((q[0][z] * (1 - t) + o[z] * t) * g)))); c.push(255); f.push(240, 0, 0, 255);
    at.set(k, p.length / 3 - 1); return at.get(k);
  };
  for (const [x, y] of cells) { const own = mat(x, y); if (own === POOL || own === BRIDGE || own === PLANK) continue; for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { const m = under(mat, x - 0.5 + (a + 0.5) / n, y - 0.5 + (b + 0.5) / n); if (!SOFT.includes(m)) continue; const i = x * n + a, j = y * n + b, q = vert(i, j, m), w = vert(i + 1, j, m), e = vert(i, j + 1, m), z = vert(i + 1, j + 1, m); idx.push(q, e, w, w, e, z); } }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); g.setAttribute('paint', new THREE.BufferAttribute(new Uint8Array(c), 4, true)); g.setAttribute('finish', new THREE.BufferAttribute(new Uint8Array(f), 4, true)); g.computeBoundingSphere();
  return g;
}
// Stones along a bank, a bridge's handrail, a clump of grass: small pieces placed by the board.
export function trim(kind) {
  if (made[kind]) return made[kind];
  const s = new Pile(kind.length * 991 + kind.charCodeAt(0));
  if (kind === 'bank') for (let i = 0; i < 4; i++) { const k = 0.07 + s.r() * 0.05; s.rock([-0.38 + i * 0.25 + (s.r() - 0.5) * 0.08, 0.02 - s.r() * 0.05, 0.02 + (s.r() - 0.5) * 0.06], [k * 1.2, k * 0.8, k], 0.8 + s.r() * 0.3); }
  if (kind === 'pebble') { for (let i = 0; i < 4; i++) { const k = 0.022 + s.r() * 0.035; s.rock([(s.r() - 0.5) * 0.5, 0, (s.r() - 0.5) * 0.5], [k, k * 0.55, k * (0.7 + s.r() * 0.5)], 0.8 + s.r() * 0.3); } }
  if (kind === 'rail') { for (const x of [-0.44, 0.44]) s.block([x, 0.19, 0], [0.03, 0.2, 0.03], { bevel: 0.01, tone: 0.8 }); s.block([0, 0.34, 0], [0.499, 0.02, 0.022], { bevel: 0.008, tone: 0.95 }); }
  if (kind === 'blade') for (let i = 0; i < 9; i++) { const a = i * 2.4, d = 0.035 * Math.sqrt(i), h = 0.09 + s.r() * 0.09, w = 0.011, x = Math.sin(a) * d, z = Math.cos(a) * d, lx = Math.sin(a) * 0.05 + (s.r() - 0.5) * 0.04, lz = Math.cos(a) * 0.05, t = 0.8 + s.r() * 0.4, c = Math.cos(a * 1.7) * w, e = Math.sin(a * 1.7) * w; const v = [s.vert([x - c, 0, z - e], [0, 1, 0], t * 0.6), s.vert([x + c, 0, z + e], [0, 1, 0], t * 0.6), s.vert([x + lx, h, z + lz], [0, 1, 0], t * 1.15)]; s.i.push(v[0], v[1], v[2], v[0], v[2], v[1]); }
  if (kind === 'flower') { for (let i = 0; i < 5; i++) { const a = i * 1.257; s.rock([Math.sin(a) * 0.02, 0.15, Math.cos(a) * 0.02], [0.017, 0.007, 0.017], 1.2); } s.block([0, 0.075, 0], [0.004, 0.075, 0.004], { bevel: 0.001, wob: 0, tone: 0.35 }); }
  return (made[kind] = s.done());
}

// ---- houses ---------------------------------------------------------------------------------------
// Walls and roof are separate meshes, both centred on the plot, so a roof can lift away when someone goes in.
export function house(h) {
  const id = `h${h.x},${h.y}`;
  if (made[id]) return made[id];
  const s = new Pile(500 + h.x * 7 + h.y * 131), rich = h.role === 'chapel' || h.role === 'smith', TOP = h.low ? 0.86 : 1.2, wood = '#5c3d28', R = (a, b) => a + (b - a) * s.r();
  const at = (x, y) => [x - h.x - (h.w - 1) / 2, y - h.y - (h.h - 1) / 2], X = (h.w - 1) / 2, Z = (h.h - 1) / 2;
  s.tint('#6f665c').block([0, -0.17, 0], [h.w / 2 - 0.08, 0.22, h.h / 2 - 0.08], { bevel: 0.03, tone: 0.7 });
  // Each side is a run of one-tile bays; the one with the door is left open.
  const door = h.door && at(...h.door), sides = [[[-X, -Z], [1, 0], h.w - 1], [[-X, Z], [1, 0], h.w - 1], [[-X, -Z], [0, 1], h.h - 1], [[X, -Z], [0, 1], h.h - 1]];
  for (const [n, [[x0, z0], [dx, dz], len]] of sides.entries()) {
    const box = (u, y, hu, hy, ht, o = {}, off = 0) => s.block([x0 + dx * u + dz * off, y, z0 + dz * u + dx * off], dx ? [hu, hy, ht] : [ht, hy, hu], o), out = n % 2 ? 1 : -1;
    const gap = door && (dx ? Math.abs(door[1] - z0) < 0.1 : Math.abs(door[0] - x0) < 0.1) ? (dx ? door[0] - x0 : door[1] - z0) : -9;
    const runs = gap < -1 ? [[0, len]] : [[0, gap - 0.5], [gap + 0.5, len]];
    if (gap > -1) box(gap, TOP - 0.07, 0.5, 0.07, 0.13, { tone: 0.9 });
    for (const [a, b] of runs) {
      if (b - a < 0.05) continue;
      for (let u = a; u < b - 0.05; u += 0.5) { const e = Math.min(b, u + 0.5); s.tint(rich ? h.wall : '#857a6e'); for (let q = 0; q < (rich ? Math.round(TOP / 0.2) : 1); q++) box((u + e) / 2, 0.14 + q * 0.2, (e - u) / 2 - 0.006, rich ? 0.096 : 0.13, 0.15, { bevel: 0.022, wob: 0.012, tone: R(0.78, 1.02) }); }
      if (!rich) { s.tint(h.wall); box((a + b) / 2, 0.25 + (TOP - 0.25) / 2, (b - a) / 2, (TOP - 0.25) / 2, 0.1, { bevel: 0.01, wob: 0, tone: 0.98 }); s.tint(wood); box((a + b) / 2, 0.29, (b - a) / 2, 0.035, 0.135, { bevel: 0.01, tone: 0.95 }); }
      s.tint(wood); box((a + b) / 2, TOP - 0.03, (b - a) / 2, 0.04, 0.135, { bevel: 0.01, tone: 0.95 });
      const bays = Math.max(1, Math.round((b - a) / 1.35)), wide = (b - a) / bays;
      for (let q = 0; q <= bays; q++) if (!rich) box(Math.min(b - 0.05, Math.max(a + 0.05, a + q * wide)), TOP / 2 + 0.13, 0.05, TOP / 2 - 0.13, 0.14, { bevel: 0.012, tone: 1 });
      for (let q = 0; q < bays; q++) {
        const u = a + (q + 0.5) * wide;
        if (wide < 0.8 || h.low) continue;
        if ((q + n) % 2 || bays === 1) { s.tint(wood); box(u, 0.72, 0.24, 0.24, 0.13, { bevel: 0.02, tone: 0.8 }); s.tint(h.role === 'den' ? '#2a211c' : '#ffc061', 90, 0, h.role === 'den' ? 0 : 150); for (const g of [-0.1, 0.1]) box(u + g, 0.72, 0.085, 0.19, 0.142, { bevel: 0.004, wob: 0, tone: 0.95 }); s.tint(h.role === 'den' ? '#6d5138' : h.roof); if (!rich) for (const g of [-1, 1]) box(u + g * 0.31, 0.72, 0.065, 0.23, 0.03, { bevel: 0.01, tone: 1.1 }, out * 0.14); if (h.role === 'den') { s.tint('#7a5c3e'); box(u, 0.68, 0.33, 0.04, 0.02, { tone: 1 }, out * 0.16); box(u, 0.8, 0.31, 0.04, 0.02, { tone: 0.9 }, out * 0.17); } } else if (!rich) { const k = s.size; s.tint(wood).block([0, 0, 0], dx ? [0.035, 0.38, 0.12] : [0.12, 0.38, 0.035], { bevel: 0.01, tone: 0.95 }); s.turn(k, dx ? 'z' : 'x', (q % 2 ? 1 : -1) * 0.75, [x0 + dx * u, 0.72, z0 + dz * u]); }
      }
    }
  }
  if (!h.door) { s.tint('#5a3a24').block([0.4, 0.5, Z + 0.1], [0.3, 0.46, 0.06], { tone: 1 }); s.tint('#c9a24a', 90, 200).block([0.6, 0.5, Z + 0.17], [0.03, 0.03, 0.02], { bevel: 0.01 }); s.tint('#857a6e').block([0.4, 0.06, Z + 0.32], [0.42, 0.05, 0.2], { bevel: 0.02 }); }
  const body = s.done(), t = new Pile(900 + h.x), long = h.w >= h.h, half = (long ? h.h : h.w) / 2 + 0.12, run = (long ? h.w : h.h) / 2 + 0.1, rise = h.low ? 0.35 : Math.min(1.55, half * 0.46), len = Math.hypot(half, rise), a = Math.atan2(rise, half), rows = Math.round(len / 0.27);
  const T = (lo, hi) => lo + (hi - lo) * t.r();
  // Gables, then shingles row by row up each side, then the ridge.
  t.tint(rich ? h.wall : h.wall); for (const e of [-1, 1]) for (let q = 0; q < 5; q++) { const f = (q + 0.5) / 5, w = (half - 0.55) * (1 - f) + 0.02; t.block(long ? [e * (run - 0.62), TOP + rise * f * 0.94, 0] : [0, TOP + rise * f * 0.94, e * (run - 0.62)], long ? [0.09, (rise / 10) + 0.004, w] : [w, (rise / 10) + 0.004, 0.09], { bevel: 0.004, wob: 0, tone: 0.95 }); }
  for (const e of [-1, 1]) {
    const k = t.size; t.tint(wood).block(long ? [0, -0.05, (e * len) / 2] : [(e * len) / 2, -0.05, 0], long ? [run - 0.06, 0.03, len / 2] : [len / 2, 0.03, run - 0.06], { bevel: 0.01, tone: 0.8, under: true });
    t.tint(h.roof);
    for (let q = 0; q < rows; q++) { const d = len - (q + 0.5) * (len / rows), n = Math.round((run * 2) / 0.36), w = (run * 2) / n, off = (q % 2) * w * 0.5; for (let c = 0; c < n + (q % 2); c++) { const l = Math.max(-run, -run + c * w - off), m = Math.min(run, -run + (c + 1) * w - off), u = (l + m) / 2, j = T(-0.012, 0.012); if (m - l < 0.04) continue; t.block(long ? [u, 0.0 + j * 0.4, e * (d + j)] : [e * (d + j), 0.0 + j * 0.4, u], long ? [(m - l) / 2 - 0.008, 0.028, len / rows / 2 + 0.045] : [len / rows / 2 + 0.045, 0.028, (m - l) / 2 - 0.008], { bevel: 0.012, wob: 0.01, tone: T(0.76, 1.08) }); } }
    // Lay the side flat, then tip it down from the ridge.
    t.turn(k, long ? 'x' : 'z', long ? e * a : -e * a, [0, TOP + rise + 0.02, 0]);
  }
  t.tint(h.roof); for (let u = -run + 0.17; u < run; u += 0.34) t.block(long ? [u, TOP + rise + 0.05, 0] : [0, TOP + rise + 0.05, u], long ? [0.16, 0.05, 0.1] : [0.1, 0.05, 0.16], { bevel: 0.03, tone: T(0.95, 1.15) });
  if (!h.spire && !h.low) { const c = [long ? run * 0.55 : half * 0.4, long ? -half * 0.4 : -run * 0.55]; t.tint('#8a7d72'); for (let q = 0; q < 5; q++) t.block([c[0], TOP + rise * 0.45 + q * 0.2, c[1]], [0.2 - (q % 2) * 0.012, 0.098, 0.2 - (q % 2) * 0.012], { bevel: 0.022, tone: T(0.8, 1) }); t.tint('#5a4a42').block([c[0], TOP + rise * 0.45 + 1.0, c[1]], [0.23, 0.04, 0.23], { tone: 1 }); h = { ...h, smoke: [c[0], TOP + rise * 0.45 + 1.1, c[1]] }; }
  if (h.spire) { const e = long ? [-run + 0.9, 0] : [0, run - 1.1]; t.tint(h.wall); for (let q = 0; q < 7; q++) t.block([e[0], TOP + rise * 0.4 + q * 0.24, e[1]], [0.5 - (q % 2) * 0.012, 0.118, 0.5 - (q % 2) * 0.012], { bevel: 0.03, tone: T(0.82, 1) }); t.tint('#ffc061', 90, 0, 150); for (const [x, z] of [[0, 0.49], [0.49, 0], [-0.49, 0], [0, -0.49]]) t.block([e[0] + x, TOP + rise * 0.4 + 1.1, e[1] + z], [x ? 0.02 : 0.13, 0.22, z ? 0.02 : 0.13], { bevel: 0.01, wob: 0 }); t.tint(h.roof); for (let q = 0; q < 8; q++) t.block([e[0], TOP + rise * 0.4 + 1.66 + q * 0.15, e[1]], [0.6 * (1 - q / 8.3), 0.076, 0.6 * (1 - q / 8.3)], { bevel: 0.02, tone: T(0.85, 1.05) }); t.tint('#d9a441', 80, 210).block([e[0], TOP + rise * 0.4 + 2.95, e[1]], [0.02, 0.17, 0.02], { bevel: 0.004 }); t.block([e[0], TOP + rise * 0.4 + 2.98, e[1]], [0.09, 0.02, 0.02], { bevel: 0.004 }); }
  return (made[id] = { body, roof: t.done(), top: TOP + rise, smoke: h.smoke });
}

// ---- water, lava and the dark -------------------------------------------------------------------------
// One quad per wet tile. The light map's fourth channel says how close the bank is.
export const FLUID = { forge: [1, '#ff5a14', '#3a0d08'], crypt: [2, '#0b0a10', '#4a5068'], cavern: [0, '#1d6a6a', '#8ff0e0'], wilds: [0, '#2f6a66', '#d8f2e4'], town: [0, '#2c5668', '#d6e8ee'], keep: [0, '#34524e', '#c4d8cc'], temple: [0, '#241c3a', '#b49cf0'] };
export function fluid(theme, cells, map, clock) {
  const [mode, deep, edge] = FLUID[theme] || FLUID.keep, p = [], i = [];
  for (const [x, y] of cells) { const b = p.length / 3, X = x - OX, Z = y - OY, Y = mode === 2 ? -0.3 : -0.045; p.push(X - 0.5, Y, Z - 0.5, X + 0.5, Y, Z - 0.5, X + 0.5, Y, Z + 0.5, X - 0.5, Y, Z + 0.5); i.push(b, b + 2, b + 1, b, b + 3, b + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(i); g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({
    uniforms: { ...map.u, uT: clock, uDeep: { value: new THREE.Color(deep) }, uEdge: { value: new THREE.Color(edge) } }, transparent: mode !== 1, depthWrite: mode === 1,
    vertexShader: 'varying vec3 vW; void main() { vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
    fragmentShader: `uniform sampler2D uLit; uniform sampler2D uGrit; uniform vec4 uSize; uniform vec3 uWarm, uCool, uDeep, uEdge; uniform float uFire, uT; varying vec3 vW;
      float n(vec2 p) { return texture2D(uGrit, p).g; }
      void main() {
        vec4 lm = texture2D(uLit, (vW.xz + uSize.xy) * uSize.zw); float bank = lm.a; vec2 q = vW.xz * 0.11; vec3 c; float a = 1.0;
        ${mode === 1 ? `float f = n(q * 1.6 + vec2(uT * 0.006, uT * 0.004)) * 0.6 + n(q * 3.7 - vec2(uT * 0.009, 0.0)) * 0.4; float crust = smoothstep(0.62, 0.12, abs(f - 0.5) * 6.0 + bank * 0.3);
        c = mix(uEdge * 0.5, mix(uDeep * 1.15, vec3(1.9, 0.72, 0.16), smoothstep(0.6, 1.0, crust)), crust);`
    : mode === 2 ? `float f = n(q * 0.9 + vec2(uT * 0.004, uT * 0.002)) * n(q * 1.7 - vec2(uT * 0.003)) * 2.0; c = mix(uDeep, uEdge * 0.5, smoothstep(0.25, 0.9, f) * 0.55); a = 0.93;`
    : `vec2 d = vec2(n(q * 2.1 + vec2(uT * 0.011, uT * 0.02)) - n(q * 2.1 + vec2(0.02, uT * 0.02)), n(q * 2.6 + vec2(0.4, uT * 0.017)) - n(q * 2.6 + vec2(0.4, uT * 0.017 + 0.02)));
        vec3 nn = normalize(vec3(d.x * 2.4, 1.0, d.y * 2.4)), v = normalize(cameraPosition - vW), s = normalize(vec3(-10.0, 19.0, 8.0)); float fr = pow(1.0 - max(0.0, dot(nn, v)), 3.0);
        float rip = n(q * 3.0 + vec2(uT * 0.013, uT * 0.03)) + n(q * 5.0 - vec2(uT * 0.02, uT * 0.011)) - 1.0;
        c = uDeep * (0.62 + rip * 0.5) + uEdge * fr * 0.55 + vec3(1.0, 0.93, 0.8) * pow(max(0.0, dot(nn, normalize(s + v))), 160.0) * 1.6;
        float foam = smoothstep(0.62, 0.95, bank + rip * 0.35); c = mix(c, uEdge * 0.75, foam * 0.6); c *= mix(0.62, 1.0, lm.r); c += uDeep * (uWarm * lm.g + uCool * lm.b) * uFire * 1.4; a = mix(0.86, 0.94, foam);`}
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const o = new THREE.Mesh(g, m); o.userData.own = 1; o.renderOrder = 1;
  return o;
}

// ---- where you can go ----------------------------------------------------------------------------------
// A glowing line drawn around a set of tiles, with its corners rounded off, over a faint wash.
export class Outline {
  constructor(scene, color, y, strength = 1) {
    const c = document.createElement('canvas'); c.width = 4; c.height = 64;
    const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 64); for (const [t, o] of [[0, 0], [0.3, 0.07], [0.43, 0.26], [0.47, 1], [0.54, 1], [0.58, 0.3], [0.78, 0.08], [1, 0]]) g.addColorStop(t, `rgba(255,255,255,${o})`); x.fillStyle = g; x.fillRect(0, 0, 4, 64);
    const mat = (o) => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false, ...o });
    this.y = y; this.o = strength;
    this.mat = mat({ map: new THREE.CanvasTexture(c), opacity: strength, side: THREE.DoubleSide }); this.wash = mat({ opacity: 0.075 * strength });
    this.line = new THREE.Mesh(new THREE.BufferGeometry(), this.mat); this.fill = new THREE.Mesh(new THREE.BufferGeometry(), this.wash);
    for (const m of [this.line, this.fill]) { m.frustumCulled = false; m.renderOrder = 3; m.visible = false; scene.add(m); }
  }
  set(cells, color) {
    const list = cells.map((c) => [c.x ?? c[0], c.y ?? c[1]]), id = list.map((c) => key(...c)).sort((a, b) => a - b).join() ;
    if (color) { this.mat.color.set(color); this.wash.color.set(color); }
    if (id === this.id) return;
    this.id = id;
    this.line.visible = this.fill.visible = !!list.length;
    if (!list.length) return;
    const has = new Set(list.map((c) => key(...c))), on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && has.has(key(x, y)), next = new Map(), pt = (x, y) => `${x},${y}`;
    // Walk the edge with the tiles on the left, so every loop closes on itself.
    const edge = (a, b) => (next.get(pt(...a)) || next.set(pt(...a), []).get(pt(...a))).push(b);
    for (const [x, y] of list) { if (!on(x, y - 1)) edge([x, y], [x + 1, y]); if (!on(x + 1, y)) edge([x + 1, y], [x + 1, y + 1]); if (!on(x, y + 1)) edge([x + 1, y + 1], [x, y + 1]); if (!on(x - 1, y)) edge([x, y + 1], [x, y]); }
    const pos = [], uv = [], idx = [];
    for (const [k, outs] of next) while (outs.length) {
      let loop = [k.split(',').map(Number)], at = outs.pop(), dir = [at[0] - loop[0][0], at[1] - loop[0][1]];
      while (pt(...at) !== k) { loop.push(at); const o = next.get(pt(...at)); let j = 0; if (o.length > 1) j = o.findIndex((b) => (b[0] - at[0]) * -dir[1] + (b[1] - at[1]) * dir[0] > 0); const to = o.splice(Math.max(0, j), 1)[0]; dir = [to[0] - at[0], to[1] - at[1]]; at = to; }
      loop = loop.filter((p, i) => { const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length]; return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]); });
      // Round each corner by the same radius, however long its sides are.
      const pts = [];
      loop.forEach((p, i) => { const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length], u = (q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }, A = u(a), B = u(b), r = 0.42, s = -0.07 * Math.sign(A[0] * B[1] - A[1] * B[0]), c = [p[0] + (A[0] + B[0]) * s, p[1] + (A[1] + B[1]) * s]; /* a little inside the tiles */ for (let t = 0; t <= 6; t++) { const f = t / 6, w = (1 - f) ** 2, v = f ** 2; pts.push([c[0] + A[0] * r * w + B[0] * r * v, c[1] + A[1] * r * w + B[1] * r * v]); } });
      const n = pts.length, base = pos.length / 3;
      pts.forEach((p, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l; for (const e of [-1, 1]) { pos.push(p[0] - 0.5 - OX + nx * 0.17 * e, this.y, p[1] - 0.5 - OY + ny * 0.17 * e); uv.push(0, (e + 1) / 2); } const q = base + i * 2, z = base + ((i + 1) % n) * 2; idx.push(q, z, q + 1, q + 1, z, z + 1); });
    }
    const put = (m, P, U, I) => { m.geometry.dispose(); const g = (m.geometry = new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); if (U) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); };
    put(this.line, pos, uv, idx);
    const P = [], I = []; for (const [x, y] of list) { const b = P.length / 3, X = x - OX, Z = y - OY; P.push(X - 0.5, this.y - 0.004, Z - 0.5, X + 0.5, this.y - 0.004, Z - 0.5, X + 0.5, this.y - 0.004, Z + 0.5, X - 0.5, this.y - 0.004, Z + 0.5); I.push(b, b + 2, b + 1, b, b + 3, b + 2); }
    put(this.fill, P, null, I);
  }
}

// ---- surface --------------------------------------------------------------------------------------
// One tiling texture of pits, cracks and stains: height in red, tone in green.
let grit;
function detail() {
  if (grit) return grit;
  const n = 512, r = rng(4242), lattice = (m) => { const g = Array.from({ length: m * m }, r); return (x, y) => { const u = (x / n) * m, v = (y / n) * m, a = Math.floor(u), b = Math.floor(v), s = (t) => t * t * (3 - 2 * t), f = s(u - a), h = s(v - b), G = (i, j) => g[(j % m) * m + (i % m)]; return (G(a, b) * (1 - f) + G(a + 1, b) * f) * (1 - h) + (G(a, b + 1) * (1 - f) + G(a + 1, b + 1) * f) * h; }; };
  const L = [5, 13, 34, 90, 190].map(lattice), T = [4, 9, 21].map(lattice), px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const q = L.map((f) => f(x, y)), crack = Math.abs(q[0] * 0.42 + q[1] * 0.3 + q[2] * 0.22 + q[3] * 0.06 - 0.5) / Math.max(0.0001, (T[1](x, y) - 0.5) * 2.4), pit = q[3] > 0.74 ? (q[3] - 0.74) * 2.4 : 0;
    const h = 0.5 + (q[1] - 0.5) * 0.3 + (q[2] - 0.5) * 0.3 + (q[3] - 0.5) * 0.12 + (q[4] - 0.5) * 0.05 - pit * 0.6 - Math.max(0, 1 - crack / 0.009) * 0.24, t = 0.5 + (T[0](x, y) - 0.5) * 0.5 + (T[1](x, y) - 0.5) * 0.4 + (T[2](x, y) - 0.5) * 0.3, i = (y * n + x) * 4;
    px[i] = 255 * Math.min(1, Math.max(0, h)); px[i + 1] = 255 * Math.min(1, Math.max(0, t)); px[i + 3] = 255;
  }
  grit = new THREE.DataTexture(px, n, n); grit.wrapS = grit.wrapT = THREE.RepeatWrapping; grit.magFilter = THREE.LinearFilter; grit.minFilter = THREE.LinearMipmapLinearFilter; grit.generateMipmaps = true; grit.anisotropy = 4; grit.needsUpdate = true;
  return grit;
}

// ---- soft shadow and firelight, painted into a map of the floor ------------------------------------------
const Q = 8;
export class LightMap {
  constructor() {
    this.px = new Uint8Array(W * Q * H * Q * 4);
    this.tex = new THREE.DataTexture(this.px, W * Q, H * Q);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.u = { uLit: { value: this.tex }, uWarm: { value: new THREE.Color('#ffb060') }, uCool: { value: new THREE.Color('#6fd0ff') }, uFire: { value: 1 }, uGrit: { value: detail() }, uSize: { value: new THREE.Vector4(OX + 0.5, OY + 0.5, 1 / W, 1 / H) } };
  }
  // lights: { x, y, r, k, cool, room }; blocks: things standing on the floor, { x, y, r }
  bake(f, rooms, lights, blocks) {
    const { px } = this, inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H, open = (x, y) => inside(x, y) && f.tiles[key(x, y)] >= 0;
    px.fill(0);
    for (let i = 0; i < px.length; i += 4) px[i] = 255;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = f.tiles[key(x, y)]; if (!(t >= 0) || !rooms.has(t)) continue;
      const wet = f.mat[key(x, y)] === POOL || f.mat[key(x, y)] === BRIDGE, dry = wet ? N8.filter(([a, b]) => !inside(x + a, y + b) || !(f.mat[key(x + a, y + b)] === POOL || f.mat[key(x + a, y + b)] === BRIDGE)) : [];
      const near = N8.filter(([a, b]) => !open(x + a, y + b));
      for (let v = 0; v < Q; v++) for (let u = 0; u < Q; u++) {
        const px0 = (u + 0.5) / Q - 0.5, py0 = (v + 0.5) / Q - 0.5; let ao = 1;
        for (const [a, b] of near) { const d = Math.hypot(Math.max(0, Math.abs(px0 - a) - 0.5), Math.max(0, Math.abs(py0 - b) - 0.5)); ao = Math.min(ao, 0.42 + 0.58 * Math.min(1, d / 0.62) ** 0.7); }
        for (const o of blocks) if (Math.abs(o.x - x) < 2 && Math.abs(o.y - y) < 2) { const d = Math.hypot(o.x - x - px0, o.y - y - py0) - o.r; ao *= 0.5 + 0.5 * Math.min(1, Math.max(0, d / 0.3)); }
        const at = ((y * Q + v) * W * Q + x * Q + u) * 4;
        px[at] = 255 * ao;
        if (wet) { let e = 0; for (const [a, b] of dry) e = Math.max(e, 1 - Math.hypot(Math.max(0, Math.abs(px0 - a) - 0.5), Math.max(0, Math.abs(py0 - b) - 0.5)) / 0.7); px[at + 3] = 255 * e; }
      }
    }
    for (const l of lights) {
      const x0 = Math.max(0, Math.floor((l.x + 0.5 - l.r) * Q)), x1 = Math.min(W * Q - 1, Math.ceil((l.x + 0.5 + l.r) * Q)), y0 = Math.max(0, Math.floor((l.y + 0.5 - l.r) * Q)), y1 = Math.min(H * Q - 1, Math.ceil((l.y + 0.5 + l.r) * Q));
      for (let v = y0; v <= y1; v++) for (let u = x0; u <= x1; u++) {
        const d = Math.hypot((u + 0.5) / Q - 0.5 - l.x, (v + 0.5) / Q - 0.5 - l.y) / l.r; if (d >= 1) continue;
        const t = f.tiles[key(Math.floor(u / Q), Math.floor(v / Q))]; if (t >= 0 && t !== l.room) continue;
        const i = (v * W * Q + u) * 4 + (l.cool ? 2 : 1); px[i] = Math.min(255, px[i] + 255 * l.k * (1 - d * d) ** 2);
      }
    }
    this.tex.needsUpdate = true;
  }
}
// Adds the light map (and, for stone, the surface detail) to a painted material.
export function lit(mat, map, isStone) {
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    before(s, r);
    Object.assign(s.uniforms, map.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;').replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 w = vec4(transformed, 1.0); vec3 wn = objectNormal;
      #ifdef USE_INSTANCING
        w = instanceMatrix * w; wn = mat3(instanceMatrix) * wn;
      #endif
      vW = (modelMatrix * w).xyz; vWN = mat3(modelMatrix) * wn; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vWN; uniform sampler2D uLit; uniform sampler2D uGrit; uniform vec3 uWarm; uniform vec3 uCool; uniform float uFire; uniform vec4 uSize;`)
      .replace('diffuseColor.rgb *= vPaint;', isStone ? `diffuseColor.rgb *= vPaint;
        #ifdef USE_COLOR
          diffuseColor.rgb *= vColor;
        #endif
        vec3 wn = normalize(vWN), an = abs(wn); vec2 guv = (an.y > an.x && an.y > an.z ? vW.xz : an.x > an.z ? vW.zy : vW.xy) * 0.43;
        vec4 grit = texture2D(uGrit, guv); float edge = smoothstep(0.02, 0.2, 1.0 - max(an.x, max(an.y, an.z)));
        diffuseColor.rgb *= mix(0.62, 1.34, grit.g) * mix(0.7, 1.14, smoothstep(0.25, 0.62, grit.r)); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.55 + 0.012, edge * 0.75 * smoothstep(0.35, 0.6, grit.r));` : 'diffuseColor.rgb *= vPaint;')
      .replace('#include <normal_fragment_maps>', isStone ? `#include <normal_fragment_maps>
        { vec2 e = vec2(1.5 / 512.0, 0.0); float gu = texture2D(uGrit, guv + e.xy).r - texture2D(uGrit, guv - e.xy).r, gv = texture2D(uGrit, guv + e.yx).r - texture2D(uGrit, guv - e.yx).r;
          vec3 tu = an.x > an.z && an.x > an.y ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), tv = an.y > an.x && an.y > an.z ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
          normal = normalize(normal - (viewMatrix * vec4(tu * gu + tv * gv, 0.0)).xyz * 1.7); }` : '#include <normal_fragment_maps>')
      .replace('totalEmissiveRadiance += vPaint', `vec4 lm = texture2D(uLit, (vW.xz + uSize.xy) * uSize.zw); float up = clamp(vW.y, 0.0, 2.0); float soft = mix(lm.r, 1.0, smoothstep(0.05, 0.75, up));
        totalEmissiveRadiance += diffuseColor.rgb * (1.0 - 0.75 * vFin.y) * (uWarm * lm.g + uCool * lm.b * 0.7) * uFire * (1.0 - 0.32 * up) * vFin.w; totalEmissiveRadiance += vPaint`)
      .replace('float ao = vFin.w;', 'float ao = vFin.w * soft;');
  };
  const id = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => id + (isStone ? 'stone' : 'lit');
  return mat;
}

// ---- the table --------------------------------------------------------------------------------------
export function tabletop() {
  const c = document.createElement('canvas'), b = document.createElement('canvas'), n = 1024, r = rng(99); c.width = c.height = b.width = b.height = n;
  const x = c.getContext('2d'), h = b.getContext('2d'); h.fillStyle = '#999'; h.fillRect(0, 0, n, n);
  for (let i = 0; i < 6; i++) {
    const w = n / 6, X = i * w, base = ['#463021', '#4d3524', '#3f2a1c', '#523a28', '#483122', '#3b271a'][i];
    x.save(); x.beginPath(); x.rect(X, 0, w, n); x.clip(); x.fillStyle = base; x.fillRect(X, 0, w, n);
    const kx = X + w * (0.3 + r() * 0.4), ky = n * (0.2 + r() * 0.6), kn = r() < 0.6;
    for (let q = 0; q < 70; q++) { const x0 = X + r() * w, a = 6.283 / n, p = r() * 7, m = 3 + r() * 6; x.strokeStyle = r() < 0.65 ? `rgba(20,8,3,${0.06 + r() * 0.2})` : `rgba(190,120,70,${r() * 0.13})`; x.lineWidth = 0.6 + r() * 3.4; x.beginPath(); for (let y = 0; y <= n; y += 16) { let v = x0 + Math.sin(y * a + p) * m + Math.sin(y * a * 3 + p * 2) * 2; if (kn) { const d = Math.exp(-(((y - ky) / 70) ** 2)); v += Math.sign(v - kx) * d * 20 * Math.exp(-Math.abs(v - kx) / 46); } y ? x.lineTo(v, y) : x.moveTo(v, y); } x.stroke(); }
    if (kn) { const g = x.createRadialGradient(kx, ky, 2, kx, ky, 17); g.addColorStop(0, 'rgba(16,6,3,.9)'); g.addColorStop(1, 'rgba(16,6,3,0)'); x.fillStyle = g; x.beginPath(); x.ellipse(kx, ky, 11, 19, 0, 0, 7); x.fill(); }
    x.restore();
    x.fillStyle = 'rgba(8,3,2,.85)'; x.fillRect(X - 2, 0, 4, n); x.fillStyle = 'rgba(210,140,90,.12)'; x.fillRect(X + 2, 0, 2, n); h.fillStyle = '#222'; h.fillRect(X - 3, 0, 6, n);
  }
  for (let q = 0; q < 90; q++) { const a = r() * n, d = r() * n, l = 10 + r() * 80, t = r() * 7; x.strokeStyle = `rgba(${r() < 0.5 ? '220,160,110' : '10,4,2'},${0.05 + r() * 0.12})`; x.lineWidth = 0.6 + r(); x.beginPath(); x.moveTo(a, d); x.lineTo(a + Math.cos(t) * l, d + Math.sin(t) * l); x.stroke(); }
  const tex = (cv, col) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9); t.anisotropy = 8; if (col) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(170, 170).rotateX(-Math.PI / 2).rotateY(0.12), new THREE.MeshStandardMaterial({ map: tex(c, 1), bumpMap: tex(b), bumpScale: 1.4, roughness: 0.5, metalness: 0, envMapIntensity: 0.4, color: '#a8a19a' }));
  m.position.y = -0.43; m.receiveShadow = true;
  return m;
}
