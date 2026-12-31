// A small digital sculpting kit. A model is a list of soft shapes (balls, limbs, boxes, cloth)
// that melt into each other; cast() turns the list into a painted mesh the way a hobby painter
// would finish it: base coat, dark wash in the recesses, light drybrush on the edges.
// Nothing here needs a browser, so it runs in workers and in tests.

// ---- small maths ---------------------------------------------------------------------------
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => mul(a, 1 / (len(a) || 1));
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mm = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
export const mv = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
// Turn by [pitch, yaw, roll]: roll first, then pitch, then yaw.
export function euler([x = 0, y = 0, z = 0]) {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return mm(mm([cy, 0, sy, 0, 1, 0, -sy, 0, cy], [1, 0, 0, 0, cx, -sx, 0, sx, cx]), [cz, -sz, 0, sz, cz, 0, 0, 0, 1]);
}
// A frame whose y axis runs along `y` and whose z axis leans towards `z`.
export function frame(y, z = [0, 0, 1]) {
  const Y = unit(y);
  let X = cross(Y, z);
  if (len(X) < 1e-4) X = cross(Y, [1, 0, 0.01]);
  X = unit(X);
  const Z = cross(X, Y);
  return [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]];
}
const rotOf = (r) => (!r ? ID : r.length === 9 ? r : euler(r));

const HASH = new Float32Array(4096);
{ let s = 1234567; for (let i = 0; i < 4096; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; HASH[i] = ((s >>> 8) & 0xffff) / 65535; } }
export function noise(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  let u = x - X, v = y - Y, w = z - Z;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const g = (a, b, c) => HASH[(Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & 4095];
  const a = g(X, Y, Z), b = g(X + 1, Y, Z), c = g(X, Y + 1, Z), d = g(X + 1, Y + 1, Z), e = g(X, Y, Z + 1), f = g(X + 1, Y, Z + 1), p = g(X, Y + 1, Z + 1), q = g(X + 1, Y + 1, Z + 1);
  const m = a + (b - a) * u, n = c + (d - c) * u, o = e + (f - e) * u, r = p + (q - p) * u;
  const s = m + (n - m) * v, t = o + (r - o) * v;
  return s + (t - s) * w;
}
export const rough = (freq, amp) => (x, y, z) => (noise(x * freq + 9, y * freq + 9, z * freq + 9) + 0.5 * noise(x * freq * 2.1, y * freq * 2.1, z * freq * 2.1) - 0.75) * amp;

export const lin = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); };

const BALL = 0, ELL = 1, LIMB = 2, BOX = 3, CONE = 4, RING = 5, FN = 6, PUSH = 7, POP = 8;

export class Sculpt {
  constructor() { this.ops = []; this.mats = []; this.seen = new Map(); this.T = { r: ID, t: [0, 0, 0], s: 1 }; this.k = 0; this.m = 0; this.cutting = false; this.bump = null; }
  // ---- state: paint, softness, position ----
  paint(color, o = {}) {
    const id = color + JSON.stringify(o, (k, v) => (typeof v === 'function' ? String(v) : v));
    if (!this.seen.has(id)) { this.seen.set(id, this.mats.length); this.mats.push({ c: lin(color), rough: o.rough ?? 0.62, metal: o.metal ?? 0, glow: o.glow ?? 0, edge: o.edge ?? 0.5, wash: o.wash ?? 1, vary: o.vary ?? 0.1, pat: o.pat || null, alt: o.alt ? lin(o.alt) : null }); }
    this.m = this.seen.get(id);
    return this;
  }
  soft(k) { this.k = k; return this; }
  skin(f) { this.bump = f; return this; } // surface detail for the shapes that follow
  at(p, rot, fn, s = 1) {
    const was = this.T;
    this.T = { r: mm(was.r, rotOf(rot)), t: this.world(p), s: was.s * s };
    fn(this);
    this.T = was;
    return this;
  }
  world(p) { return add(this.T.t, mul(mv(this.T.r, p), this.T.s)); }
  // Shapes inside a group melt together; the group as a whole joins the rest with softness k.
  group(fn, k = 0) { this.#op({ t: PUSH }); const w = this.k; fn(this); this.k = w; this.#op({ t: POP, k: k * this.T.s }); return this; }
  // Shapes inside cut() are carved away. Pass keep to leave the paint as it was.
  cut(fn, keep = false) { const w = this.cutting, m = this.m; this.cutting = keep ? 2 : 1; fn(this); this.cutting = w; this.m = m; return this; }
  both(fn) { fn(1); fn(-1); return this; }

  #op(o) { this.ops.push({ t: o.t, cut: o.t < PUSH ? +this.cutting : 0, k: o.k ?? this.k * this.T.s, m: this.m, s: this.T.s, a: o.a || 0, b: o.b || 0, c: o.c || 0, d: o.d || 0, r: o.r || ID, x: o.x || 0, y: o.y || 0, z: o.z || 0, bx: o.x || 0, by: o.y || 0, bz: o.z || 0, br: (o.br || 0) * this.T.s, f: o.f || null, bump: o.t < PUSH ? this.bump : null }); return this; }
  #shape(t, p, rot, br, a, b, c, d, f) { const w = this.world(p); return this.#op({ t, x: w[0], y: w[1], z: w[2], r: mm(this.T.r, rotOf(rot)), br, a, b, c, d, f }); }
  // ---- shapes ----
  ball(p, r) { return this.#shape(BALL, p, null, r, r); }
  ell(p, [x, y, z], rot) { return this.#shape(ELL, p, rot, Math.max(x, y, z), x, y, z); }
  limb(a, b, r1, r2 = r1) { const least = 0.0092 / this.T.s; r1 = Math.max(r1, least); r2 = Math.max(r2, least); const d = sub(b, a), h = len(d); if (h < 1e-4) return this.ball(a, r1); this.#shape(LIMB, a, frame(d), 0, h, r1, r2); const o = this.ops.at(-1), c = this.world(mix(a, b, 0.5)); o.bx = c[0]; o.by = c[1]; o.bz = c[2]; o.br = (h / 2 + Math.max(r1, r2)) * this.T.s; return this; }
  tube(pts, r) { for (let i = 1; i < pts.length; i++) { const f = (j) => (typeof r === 'function' ? r(j / (pts.length - 1)) : r); this.limb(pts[i - 1], pts[i], f(i - 1), f(i)); } return this; }
  box(p, [x, y, z], rot, round = 0.008) { return this.#shape(BOX, p, rot, Math.hypot(x, y, z), x, y, z, Math.min(round, x, y, z)); }
  cone(p, r1, r2, h, rot, round = 0.006) { return this.#shape(CONE, p, rot, Math.hypot(Math.max(r1, r2), h), r1, r2, h, round); } // h is half the height
  ring(p, R, r, rot, tall = 1) { return this.#shape(RING, p, rot, R + r * Math.max(1, tall), R, r, tall); }
  form(p, br, f, rot) { return this.#shape(FN, p, rot, br, 0, 0, 0, 0, f); }
}

// ---- casting -------------------------------------------------------------------------------
let MAT = 0;
const stackD = new Float64Array(16), stackM = new Int32Array(16);
function field(list, n, px, py, pz) {
  let d = 1e3, m = 0, sp = 0;
  for (let i = 0; i < n; i++) {
    const o = list[i], t = o.t;
    let v, vm = o.m;
    if (t === PUSH) { stackD[sp] = d; stackM[sp++] = m; d = 1e3; continue; }
    if (t === POP) { v = d; vm = m; d = stackD[--sp]; m = stackM[sp]; if (v > 900) continue; } else {
      const r = o.r, is = 1 / o.s, dx = (px - o.x) * is, dy = (py - o.y) * is, dz = (pz - o.z) * is;
      const x = r[0] * dx + r[3] * dy + r[6] * dz, y = r[1] * dx + r[4] * dy + r[7] * dz, z = r[2] * dx + r[5] * dy + r[8] * dz;
      if (t === BALL) v = Math.sqrt(x * x + y * y + z * z) - o.a;
      else if (t === ELL) {
        const a = x / o.a, b = y / o.b, c = z / o.c, k0 = Math.sqrt(a * a + b * b + c * c), e = a / o.a, f = b / o.b, g = c / o.c;
        v = k0 < 1e-5 ? -Math.min(o.a, o.b, o.c) : (k0 * (k0 - 1)) / Math.sqrt(e * e + f * f + g * g);
      } else if (t === LIMB) {
        const q = Math.sqrt(x * x + z * z), h = o.a, b = (o.b - o.c) / h, a = Math.sqrt(Math.max(0, 1 - b * b)), k = -q * b + y * a;
        v = k < 0 ? Math.sqrt(q * q + y * y) - o.b : k > a * h ? Math.sqrt(q * q + (y - h) * (y - h)) - o.c : q * a + y * b - o.b;
      } else if (t === BOX) {
        const e = o.d, a = Math.abs(x) - o.a + e, b = Math.abs(y) - o.b + e, c = Math.abs(z) - o.c + e;
        const A = a > 0 ? a : 0, B = b > 0 ? b : 0, C = c > 0 ? c : 0;
        v = Math.sqrt(A * A + B * B + C * C) + Math.min(0, Math.max(a, b, c)) - e;
      } else if (t === CONE) {
        const e = o.d, h = o.c - e, r1 = Math.max(0.0005, o.a - e), r2 = Math.max(0.0005, o.b - e), q = Math.sqrt(x * x + z * z);
        const cax = q - Math.min(q, y < 0 ? r1 : r2), cay = Math.abs(y) - h, k2x = r2 - r1, k2y = 2 * h;
        const u = clamp(((r2 - q) * k2x + (h - y) * k2y) / (k2x * k2x + k2y * k2y)), cbx = q - r2 + k2x * u, cby = y - h + k2y * u;
        v = (cbx < 0 && cay < 0 ? -1 : 1) * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby)) - e;
      } else if (t === RING) { const q = Math.sqrt(x * x + z * z) - o.a, w = y / o.c; v = (Math.sqrt(q * q + w * w) - o.b) * (o.c < 1 ? o.c : 1); } else v = o.f(x, y, z);
      if (o.bump) v += o.bump(x, y, z);
      v *= o.s;
    }
    const k = o.k;
    if (o.cut) {
      if (k > 0) { const h = Math.max(k - Math.abs(d + v), 0) / k; if (-v > d && o.cut === 1) m = vm; d = Math.max(d, -v) + h * h * k * 0.25; } else if (-v > d) { d = -v; if (o.cut === 1) m = vm; }
    } else if (k > 0) { const h = Math.max(k - Math.abs(d - v), 0) / k; if (v < d) { m = vm; d = v; } d -= h * h * k * 0.25; } else if (v < d) { d = v; m = vm; }
  }
  MAT = m;
  return d;
}

const B = 8;
const enc = (v) => { v = clamp(v); return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); };
// Turn a sculpt into { pos, norm, col, fin, idx }. `voxel` is the finest detail that survives.
export function cast(s, voxel = 0.018, { floor = -1 } = {}) {
  const ops = s.ops, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const o of ops) if (o.t < PUSH && !o.cut) { const e = o.br + o.k * 0.5 + 0.004; lo[0] = Math.min(lo[0], o.bx - e); lo[1] = Math.min(lo[1], o.by - e); lo[2] = Math.min(lo[2], o.bz - e); hi[0] = Math.max(hi[0], o.bx + e); hi[1] = Math.max(hi[1], o.by + e); hi[2] = Math.max(hi[2], o.bz + e); }
  if (floor > -1) lo[1] = Math.max(lo[1], floor);
  const nb = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i] + voxel * 3) / voxel / B)), n = nb.map((v) => v * B);
  const [nx, ny, nz] = n, ox = lo[0] - voxel * 1.5, oy = lo[1] - voxel * 1.5, oz = lo[2] - voxel * 1.5;
  const F = new Float32Array(nx * ny * nz).fill(1), cell = new Int32Array(nx * ny * nz).fill(-1);
  const rad = B * voxel * 0.87, near = rad + 0.075, lists = new Array(nb[0] * nb[1] * nb[2]);
  const at = (i, j, k) => i + nx * (j + ny * k);
  const scratch = [];
  for (let c = 0; c < nb[2]; c++) for (let b = 0; b < nb[1]; b++) for (let a = 0; a < nb[0]; a++) {
    const cx = ox + (a + 0.5) * B * voxel, cy = oy + (b + 0.5) * B * voxel, cz = oz + (c + 0.5) * B * voxel;
    let m = 0;
    for (let i = 0; i < ops.length; i++) {
      const o = ops[i];
      if (o.t >= PUSH) { if (o.t === POP && m && scratch[m - 1].t === PUSH) m--; else scratch[m++] = o; continue; }
      const x = cx - o.bx, y = cy - o.by, z = cz - o.bz, r = near + o.br + o.k;
      if (x * x + y * y + z * z < r * r) scratch[m++] = o;
    }
    if (!m) continue;
    const list = scratch.slice(0, m), d = field(list, m, cx, cy, cz), i0 = a * B, j0 = b * B, k0 = c * B;
    if (Math.abs(d) > rad * 1.45) { if (d < 0) for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) F.fill(-1, at(i0, j0 + j, k0 + k), at(i0, j0 + j, k0 + k) + B); continue; }
    lists[a + nb[0] * (b + nb[1] * c)] = list;
    for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) F[at(i0 + i, j0 + j, k0 + k)] = field(list, m, ox + (i0 + i) * voxel, oy + (j0 + j) * voxel, oz + (k0 + k) * voxel);
  }
  const P = [], N = [], C = [], X = [], I = [];
  const E = voxel * 0.75, tet = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
  const c8 = new Float32Array(8);
  let count = 0;
  for (let c = 0; c < nb[2]; c++) for (let b = 0; b < nb[1]; b++) for (let a = 0; a < nb[0]; a++) {
    const list = lists[a + nb[0] * (b + nb[1] * c)];
    if (!list) continue;
    const m = list.length;
    for (let k = c * B; k < c * B + B && k < nz - 1; k++) for (let j = b * B; j < b * B + B && j < ny - 1; j++) for (let i = a * B; i < a * B + B && i < nx - 1; i++) {
      const g = at(i, j, k);
      let neg = 0;
      for (let q = 0; q < 8; q++) { const v = F[g + (q & 1) + (q & 2 ? nx : 0) + (q & 4 ? nx * ny : 0)]; c8[q] = v; if (v < 0) neg++; }
      if (!neg || neg === 8) continue;
      let sx = 0, sy = 0, sz = 0, hits = 0;
      for (let q = 0; q < 8; q++) for (let e = 0; e < 3; e++) {
        const w = q ^ (1 << e);
        if (w < q || c8[q] < 0 === c8[w] < 0) continue;
        const t = c8[q] / (c8[q] - c8[w]);
        sx += (q & 1) + (e === 0 ? t : 0); sy += ((q >> 1) & 1) + (e === 1 ? t : 0); sz += ((q >> 2) & 1) + (e === 2 ? t : 0); hits++;
      }
      let x = ox + (i + sx / hits) * voxel, y = oy + (j + sy / hits) * voxel, z = oz + (k + sz / hits) * voxel, gx, gy, gz, bend;
      // Pull the point onto the true surface, then read its slope.
      for (let pass = 0; pass < 2; pass++) {
        const d0 = field(list, m, x, y, z);
        gx = gy = gz = bend = 0;
        for (const t of tet) { const d = field(list, m, x + t[0] * E, y + t[1] * E, z + t[2] * E); gx += t[0] * d; gy += t[1] * d; gz += t[2] * d; bend += d; }
        const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
        gx /= l; gy /= l; gz /= l;
        if (pass) { bend = (bend / 4 - d0) / E; break; }
        const step = clamp(d0, -voxel * 0.6, voxel * 0.6);
        x -= gx * step; y -= gy * step; z -= gz * step;
      }
      // How boxed in is this spot? Used for the wash and for soft shadow.
      let occ = 0, w = 1;
      for (const h of [0.016, 0.036, 0.075]) { occ += w * clamp((h - field(list, m, x + gx * h, y + gy * h, z + gz * h)) / h); w *= 0.8; }
      occ = clamp(occ / 2.1);
      field(list, m, x - gx * voxel * 0.12, y - gy * voxel * 0.12, z - gz * voxel * 0.12);
      const M = s.mats[MAT];
      let base = M.c;
      if (M.pat) { const q = M.pat(x, y, z); if (q > 0) base = mix(M.c, M.alt || [0, 0, 0], Math.min(1, q)); }
      const v = 1 + (noise(x * 13, y * 13, z * 13) - 0.5) * 2 * M.vary + (noise(x * 47, y * 47, z * 47) - 0.5) * M.vary;
      const hollow = clamp(occ * 0.95 + clamp(-bend * 2.2, 0, 0.7)) * M.wash, light = clamp(bend * 2.4) * M.edge * (0.55 + 0.45 * gy) * (1 - occ), top = 0.84 + 0.2 * gy;
      const f = v * top;
      for (let q = 0; q < 3; q++) {
        let u = base[q] * f;
        u *= 1 - hollow * [0.66, 0.74, 0.76][q];
        u += (u * 0.75 + [0.075, 0.068, 0.055][q]) * light;
        C.push(enc(M.glow ? base[q] : u));
      }
      C.push(255);
      X.push(Math.round(255 * clamp(M.rough + hollow * 0.2 * (1 - M.rough))), Math.round(255 * M.metal), Math.round(255 * M.glow), Math.round(255 * (1 - occ * 0.85)));
      P.push(x, y, z); N.push(Math.round(gx * 127), Math.round(gy * 127), Math.round(gz * 127), 0);
      cell[g] = count++;
    }
  }
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const q = (u, v) => { const e = P[u * 3] - P[v * 3], f = P[u * 3 + 1] - P[v * 3 + 1], g = P[u * 3 + 2] - P[v * 3 + 2]; return e * e + f * f + g * g; };
    if (flip) { const t = b; b = d; d = t; }
    if (q(a, c) < q(b, d)) I.push(a, b, c, a, c, d); else I.push(b, c, d, b, d, a);
  };
  for (let c = 0; c < nb[2]; c++) for (let b = 0; b < nb[1]; b++) for (let a = 0; a < nb[0]; a++) {
    if (!lists[a + nb[0] * (b + nb[1] * c)]) continue;
    for (let k = Math.max(1, c * B); k < c * B + B && k < nz - 1; k++) for (let j = Math.max(1, b * B); j < b * B + B && j < ny - 1; j++) for (let i = Math.max(1, a * B); i < a * B + B && i < nx - 1; i++) {
      const g = at(i, j, k), v = F[g] < 0, Y = nx, Z = nx * ny;
      if (v !== F[g + 1] < 0) quad(cell[g - Y - Z], cell[g - Z], cell[g], cell[g - Y], !v);
      if (v !== F[g + Y] < 0) quad(cell[g - 1 - Z], cell[g - 1], cell[g], cell[g - Z], !v);
      if (v !== F[g + Z] < 0) quad(cell[g - 1 - Y], cell[g - Y], cell[g], cell[g - 1], !v);
    }
  }
  return { pos: new Float32Array(P), norm: new Int8Array(N), col: new Uint8Array(C), fin: new Uint8Array(X), idx: count > 65535 ? new Uint32Array(I) : new Uint16Array(I) };
}
