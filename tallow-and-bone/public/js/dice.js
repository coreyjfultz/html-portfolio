// The dice. They live in their own flat scene drawn over the board, measured in screen pixels,
// so a throw reads the same wherever the camera is.
import * as THREE from '../vendor/three.module.min.js';

const V = () => new THREE.Vector3();
function shape(sides) {
  if (sides === 4) return new THREE.TetrahedronGeometry(1.15);
  if (sides === 6) return new THREE.BoxGeometry(1.35, 1.35, 1.35);
  if (sides === 8) return new THREE.OctahedronGeometry(1.1);
  if (sides === 12) return new THREE.DodecahedronGeometry(1);
  if (sides === 20) return new THREE.IcosahedronGeometry(1);
  // d10: two five-sided caps point to point
  const pts = [], top = [0, 1.15, 0], bot = [0, -1.15, 0];
  const rim = Array.from({ length: 5 }, (_, i) => [Math.cos(i * 1.2566), 0, Math.sin(i * 1.2566)]);
  for (let i = 0; i < 5; i++) { const a = rim[i], b = rim[(i + 1) % 5]; pts.push(...top, ...b, ...a, ...bot, ...a, ...b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return g;
}
const GRID = 5;
function atlas(sides, fill, ink) {
  const c = document.createElement('canvas'), px = 128;
  c.width = c.height = GRID * px;
  const x = c.getContext('2d');
  x.fillStyle = fill; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `700 ${sides === 20 ? 46 : sides === 6 ? 78 : 54}px "Grenze Gotisch", Georgia, serif`;
  for (let i = 0; i < sides; i++) {
    const cx = ((i % GRID) + 0.5) * px, cy = (Math.floor(i / GRID) + 0.5) * px, t = String(i + 1);
    x.fillText(t, cx, cy + 3);
    if (t === '6' || t === '9') x.fillRect(cx - 12, cy + 27, 24, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const cache = {};
function model(sides) {
  if (cache[sides]) return cache[sides];
  let g = shape(sides);
  if (g.index) g = g.toNonIndexed();
  const p = g.attributes.position, faces = [], uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const v = [0, 1, 2].map((j) => V().fromBufferAttribute(p, i + j));
    const n = V().crossVectors(V().subVectors(v[1], v[0]), V().subVectors(v[2], v[0])).normalize();
    let f = faces.find((o) => o.n.dot(n) > 0.99);
    if (!f) faces.push(f = { n, v: [], at: [] });
    f.v.push(...v); f.at.push(i, i + 1, i + 2);
  }
  faces.forEach((f, k) => {
    const c = f.v.reduce((s, v) => s.add(v), V()).divideScalar(f.v.length);
    const up = V().subVectors(f.v[0], c);
    if (sides === 6) up.set(Math.abs(f.n.y) > 0.5 ? 0 : 0, Math.abs(f.n.y) > 0.5 ? 0 : 1, Math.abs(f.n.y) > 0.5 ? 1 : 0);
    up.addScaledVector(f.n, -up.dot(f.n)).normalize();
    const right = V().crossVectors(up, f.n);
    const rad = Math.max(...f.v.map((v) => v.distanceTo(c)));
    f.v.forEach((v, j) => {
      const d = V().subVectors(v, c), u = (d.dot(right) / rad) * 0.49 + 0.5, w = (d.dot(up) / rad) * 0.49 + 0.5;
      uv[f.at[j] * 2] = ((k % GRID) + u) / GRID;
      uv[f.at[j] * 2 + 1] = 1 - (Math.floor(k / GRID) + 1 - w) / GRID;
    });
    // The rotation that brings this face square to the viewer.
    f.q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, f.n)).invert();
  });
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return (cache[sides] = { g, faces });
}
const dark = (hex) => { const c = new THREE.Color(hex); return c.r * 0.35 + c.g * 0.5 + c.b * 0.15 > 0.3 ? '#1c1014' : '#fff6e2'; };

export class Dice {
  constructor() {
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(0, 1, 0, 1, -2000, 2000);
    this.scene.add(new THREE.AmbientLight('#ffe9d0', 1.5));
    const l = new THREE.DirectionalLight('#fff2dc', 3.2);
    l.position.set(-0.5, 1, 1.2);
    this.scene.add(l);
    this.sets = [];
    this.mats = new Map();
  }
  size(w, h) { this.w = w; this.h = h; Object.assign(this.cam, { left: 0, right: w, top: h, bottom: 0 }); this.cam.updateProjectionMatrix(); }
  #mat(sides, color) {
    const k = sides + color;
    if (!this.mats.has(k)) this.mats.set(k, new THREE.MeshStandardMaterial({ map: atlas(sides, color, dark(color)), roughness: 0.32, metalness: 0.05, flatShading: true }));
    return this.mats.get(k);
  }
  // Put dice in the player's hand. They hover until toss() is called.
  hold({ sides = 20, count = 1, color, r = 46 }) {
    this.drop();
    this.held = this.#make({ sides, count, color, r, x: this.cx, y: this.floor });
    this.held.mode = 'held';
    return this.held;
  }
  #make({ sides, count, color, r, x, y }) {
    const s = { sides, r, x, y, t: 0, mode: 'fly', dice: [] };
    const n = Math.min(count, 12), per = Math.min(n, 4);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(model(sides).g, this.#mat(sides, color));
      m.scale.setScalar(r);
      const row = Math.floor(i / per), inRow = Math.min(per, n - row * per);
      const d = { m, ox: ((i % per) - (inRow - 1) / 2) * r * 2.25, oy: -row * r * 2.15, spin: V().set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), w: 9 + Math.random() * 5 };
      m.quaternion.random();
      this.scene.add(m);
      s.dice.push(d);
    }
    this.sets.push(s);
    return s;
  }
  get floor() { return Math.max(210, this.h * 0.31); }
  toss(vx = 0, vy = 0) {
    const s = this.held;
    if (!s) return;
    this.held = null;
    s.mode = 'fly'; s.t = 0; s.x0 = s.x; s.y0 = s.y;
    s.dx = Math.max(-220, Math.min(220, vx * 0.25)); s.dy = Math.max(-40, Math.min(200, vy * 0.2 + 90));
    this.flying = s;
  }
  // A roll by someone else, or a follow-up roll: throw and land in one go.
  cast({ sides, values, color, x, y, r = 30, best }) {
    const s = this.#make({ sides, count: values.length, color, r, x, y });
    s.x0 = x - 60; s.y0 = y + 40; s.dx = 60; s.dy = -40; s.t = 0;
    this.#land(s, values, best);
    return s;
  }
  land(values, best) {
    const s = this.flying;
    if (!s) return false;
    this.flying = null;
    // Advantage decided on the host may add a die we weren't holding.
    while (s.dice.length < values.length) { const extra = this.#make({ sides: s.sides, count: 1, color: '#efe3cb', r: s.r, x: s.x, y: s.y }); this.sets.pop(); s.dice.push(extra.dice[0]); }
    while (s.dice.length > values.length) this.scene.remove(s.dice.pop().m);
    s.dice.forEach((d, i) => { d.ox = (i - (s.dice.length - 1) / 2) * s.r * 2.25; if (s.dice.length > 4) { d.ox = ((i % 4) - 1.5) * s.r * 2.25; d.oy = -Math.floor(i / 4) * s.r * 2.15; } });
    this.#land(s, values, best);
    return true;
  }
  #land(s, values, best) {
    s.land = Math.max(s.t, 0.25); s.vals = values; s.best = best;
    s.dice.forEach((d, i) => { const f = model(s.sides).faces[(values[i] ?? 1) - 1]; d.to = f ? f.q : d.m.quaternion.clone(); });
  }
  drop() { for (const s of [...this.sets]) if (s === this.held || s === this.flying) this.#kill(s); this.held = this.flying = null; }
  #kill(s) { for (const d of s.dice) this.scene.remove(d.m); this.sets.splice(this.sets.indexOf(s), 1); }
  get busy() { return this.sets.length > 0; }
  hit(px, py) { const s = this.held; return !!s && Math.hypot(px - s.x, this.h - py - s.y) < s.r * (1.6 + s.dice.length * 0.7); }

  update(dt) {
    const q = new THREE.Quaternion();
    for (const s of [...this.sets]) {
      s.t += dt;
      if (s.mode === 'held') {
        if (!s.drag) { s.x = this.cx; s.y = this.floor + Math.sin(s.t * 2.6) * 7; }
        for (const d of s.dice) { d.m.quaternion.premultiply(q.setFromAxisAngle(d.spin, dt * 1.3)); d.m.position.set(s.x + d.ox, s.y + d.oy, 0); }
        continue;
      }
      const done = s.land !== undefined ? s.t - s.land : -1, L = 0.55;
      const go = Math.min(1, s.t / (s.land !== undefined ? s.land + L : 0.9)), ease = 1 - (1 - go) ** 3;
      s.x = s.x0 + s.dx * ease; s.y = s.y0 + s.dy * ease;
      const hop = done >= 0 ? Math.abs(Math.sin(Math.min(1, done / L) * Math.PI * 2)) * (1 - Math.min(1, done / L)) : Math.abs(Math.sin(s.t * 8)) * 0.8;
      for (const [i, d] of s.dice.entries()) {
        if (done < 0) d.m.quaternion.premultiply(q.setFromAxisAngle(d.spin, dt * d.w));
        else if (done < L) { d.from ||= d.m.quaternion.clone(); const k = done / L, e2 = 1 - (1 - k) ** 3; d.m.quaternion.copy(d.from).slerp(d.to, e2).premultiply(q.setFromAxisAngle(d.spin, (1 - e2) * 5)); } else d.m.quaternion.copy(d.to);
        const lost = s.best !== undefined && s.vals.length > 1 && i !== s.best && done > L;
        const out = done > L + 0.9 ? Math.max(0, 1 - (done - L - 0.9) / 0.25) : 1;
        d.m.scale.setScalar(s.r * (lost ? 0.62 : 1) * (1 + hop * 0.18) * out);
        d.m.position.set(s.x + d.ox, s.y + d.oy + hop * s.r * 0.9, lost ? -200 : 0);
      }
      if (done > L + 1.15 || (s.land === undefined && s.t > 6)) { if (this.flying === s) this.flying = null; this.#kill(s); }
    }
  }
}
