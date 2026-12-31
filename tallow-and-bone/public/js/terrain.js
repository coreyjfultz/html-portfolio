// Dungeon tiles built stone by stone, the light map that gives them soft shadow and firelight, and
// the wooden table underneath.
import * as THREE from '../vendor/three.module.min.js';
import { W, H, key, N8 } from './map.js';

const OX = W / 2 - 0.5, OY = H / 2 - 0.5;
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// ---- stones ---------------------------------------------------------------------------------------
class Pile {
  constructor(seed) { this.p = []; this.n = []; this.c = []; this.f = []; this.i = []; this.r = rng(seed); }
  vert(p, n, tone) { this.p.push(...p); this.n.push(...n); const v = Math.round(255 * Math.min(1, Math.max(0, tone))); this.c.push(v, v, v, 255); this.f.push(232, 0, 0, 255); return this.p.length / 3 - 1; }
  // A block with worn, bevelled edges.
  block([cx, cy, cz], [hx, hy, hz], { bevel = 0.022, wob = 0.012, yaw = 0, tone = 0.86 } = {}) {
    const r = this.r, base = this.p.length / 3, at = {}, t = tone * (0.86 + r() * 0.2), C = Math.cos(yaw), S = Math.sin(yaw), tx = (r() - 0.5) * wob * 1.4, tz = (r() - 0.5) * wob * 1.4;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const j = [(r() - 0.5) * wob * 2, (r() - 0.5) * wob * 0.7 + (sy > 0 ? sx * tx + sz * tz : 0), (r() - 0.5) * wob * 2], b = bevel * (0.75 + r() * 0.8), dark = sy < 0 ? 0.55 : 1;
      const put = (k, x, y, z, n) => { const X = x + j[0], Z = z + j[2]; at[k + sx + sy + sz] = this.vert([cx + X * C + Z * S, cy + y + j[1], cz - X * S + Z * C], [n[0] * C + n[2] * S, n[1], -n[0] * S + n[2] * C], t * (k === 'y' && sy > 0 ? 1 : 0.86) * dark); };
      put('x', sx * hx, sy * (hy - b), sz * (hz - b), [sx, 0, 0]); put('y', sx * (hx - b), sy * hy, sz * (hz - b), [0, sy, 0]); put('z', sx * (hx - b), sy * (hy - b), sz * hz, [0, 0, sz]);
    }
    const P = (i) => this.p.slice(i * 3, i * 3 + 3), mid = [cx, cy, cz];
    const tri = (a, b, c) => { const A = P(a), B = P(b), D = P(c), u = B.map((v, i) => v - A[i]), w = D.map((v, i) => v - A[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const out = n[0] * (A[0] - mid[0]) + n[1] * (A[1] - mid[1]) + n[2] * (A[2] - mid[2]) > 0; this.i.push(a, out ? b : c, out ? c : b); };
    const quad = (a, b, c, d) => { tri(a, b, c); tri(b, d, c); }, g = (k, x, y, z) => at[k + x + y + z], pm = [-1, 1];
    for (const s of pm) { quad(g('x', s, -1, -1), g('x', s, 1, -1), g('x', s, -1, 1), g('x', s, 1, 1)); if (s > 0) quad(g('y', -1, s, -1), g('y', 1, s, -1), g('y', -1, s, 1), g('y', 1, s, 1)); quad(g('z', -1, -1, s), g('z', 1, -1, s), g('z', -1, 1, s), g('z', 1, 1, s)); }
    for (const a of pm) for (const b of pm) { quad(g('x', a, b, -1), g('x', a, b, 1), g('y', a, b, -1), g('y', a, b, 1)); quad(g('x', a, -1, b), g('x', a, 1, b), g('z', a, -1, b), g('z', a, 1, b)); quad(g('y', -1, a, b), g('y', 1, a, b), g('z', -1, a, b), g('z', 1, a, b)); }
    for (const a of pm) for (const b of pm) for (const c of pm) tri(g('x', a, b, c), g('y', a, b, c), g('z', a, b, c));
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
  const cave = theme === 'cavern', rough = { crypt: 0.013, cavern: 0.034, keep: 0.02, forge: 0.014, temple: 0.007 }[theme] || 0.012, bevel = cave ? 0.05 : theme === 'temple' ? 0.014 : 0.022;
  const floor = (theme === 'temple' ? [0, 0, 2, 0] : theme === 'forge' ? [0, 1, 4, 0] : [0, 3, 2, 4, 1, 3]).map((c, i) => {
    const s = new Pile(77 + i * 131 + theme.length), k = cave ? 0.02 : 0;
    s.block([0, -0.21, 0], [0.499, 0.2, 0.499], { bevel: 0.004, wob: 0, tone: 0.26 });
    for (const [x, z, a, b] of CUTS[c]) s.block([x, 0.018 + (s.r() - 0.5) * rough * 0.9, z], [a - k, 0.052, b - k], { bevel, wob: rough, yaw: cave ? (s.r() - 0.5) * 0.12 : 0, tone: 0.88 });
    return s.done();
  });
  const wall = Array.from({ length: 5 }, (_, i) => {
    const s = new Pile(991 + i * 77 + theme.length * 13);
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
    const { px } = this, open = (x, y) => x >= 0 && y >= 0 && x < W && y < H && f.tiles[key(x, y)] >= 0;
    px.fill(0);
    for (let i = 0; i < px.length; i += 4) px[i] = 255;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = f.tiles[key(x, y)]; if (!(t >= 0) || !rooms.has(t)) continue;
      const near = N8.filter(([a, b]) => !open(x + a, y + b));
      for (let v = 0; v < Q; v++) for (let u = 0; u < Q; u++) {
        const px0 = (u + 0.5) / Q - 0.5, py0 = (v + 0.5) / Q - 0.5; let ao = 1;
        for (const [a, b] of near) { const d = Math.hypot(Math.max(0, Math.abs(px0 - a) - 0.5), Math.max(0, Math.abs(py0 - b) - 0.5)); ao = Math.min(ao, 0.42 + 0.58 * Math.min(1, d / 0.62) ** 0.7); }
        for (const o of blocks) if (Math.abs(o.x - x) < 2 && Math.abs(o.y - y) < 2) { const d = Math.hypot(o.x - x - px0, o.y - y - py0) - o.r; ao *= 0.5 + 0.5 * Math.min(1, Math.max(0, d / 0.3)); }
        px[((y * Q + v) * W * Q + x * Q + u) * 4] = 255 * ao;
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
