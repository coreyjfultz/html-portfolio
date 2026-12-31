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
// One square per face, and the last square for the rounded edges. Dark jewel resin, gilded numbers.
function atlas(sides, fill) {
  const px = 160, n = GRID * px, c = document.createElement('canvas'), x = c.getContext('2d'), base = new THREE.Color(fill);
  const mix = (o, k) => base.clone().lerp(new THREE.Color(o), k).getStyle();
  c.width = c.height = n;
  x.fillStyle = mix('#0a0406', 0.42); x.fillRect(0, 0, n, n);
  for (let i = 0; i < 110; i++) { x.globalAlpha = 0.14 + Math.random() * 0.26; x.filter = `blur(${2 + Math.random() * 9}px)`; x.strokeStyle = [mix('#050203', 0.75), mix('#ffffff', 0.12), mix('#ffffff', 0.4)][i % 3]; x.lineWidth = 3 + Math.random() * 20; const a = Math.random() * n, b = Math.random() * n, q = () => (Math.random() - 0.5) * 300; x.beginPath(); x.moveTo(a, b); x.bezierCurveTo(a + q(), b + q(), a + q(), b + q(), a + q(), b + q()); x.stroke(); }
  x.globalAlpha = 1; x.filter = 'none';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `700 ${sides === 20 ? 60 : sides === 6 ? 100 : 70}px "Grenze Gotisch", Georgia, serif`;
  for (let i = 0; i < 25; i++) {
    const X = (i % GRID) * px, Y = Math.floor(i / GRID) * px, cx = X + px / 2, cy = Y + px / 2, t = String(i + 1);
    if (i === 24) { x.fillStyle = mix('#ffffff', 0.16); x.fillRect(X, Y, px, px); continue; }
    const v = x.createRadialGradient(cx, cy, px * 0.1, cx, cy, px * 0.52); v.addColorStop(0, 'rgba(255,255,255,.1)'); v.addColorStop(1, 'rgba(0,0,0,.34)'); x.fillStyle = v; x.fillRect(X, Y, px, px);
    if (i >= sides) continue;
    const put = (dx, dy, s) => { x.fillStyle = s; x.fillText(t, cx + dx, cy + 3 + dy); if (t === '6' || t === '9') x.fillRect(cx - 15 + dx, cy + (sides === 6 ? 45 : 32) + dy, 30, 5); };
    const g = x.createLinearGradient(0, cy - 34, 0, cy + 34); g.addColorStop(0, '#fff3c9'); g.addColorStop(0.55, '#eec470'); g.addColorStop(1, '#c98f3c');
    x.lineWidth = 7; x.lineJoin = 'round'; x.strokeStyle = 'rgba(12,4,4,.6)'; x.strokeText(t, cx, cy + 3);
    put(-1.5, -2.5, 'rgba(0,0,0,.75)'); put(1.5, 2, 'rgba(255,255,255,.28)'); put(0, 0, g);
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
  return (cache[sides] = { g: rounded(faces, uv), faces });
}
// Pull every face in a little and bridge the gaps. The bridges shade smoothly from one face to the
// next, so each edge and corner catches the light like a tumbled die.
function rounded(faces, uv) {
  const K = 0.87, pos = [], nor = [], tex = [], corners = new Map(), edges = new Map(), key = (v) => v.toArray().map((q) => Math.round(q * 1000)).join();
  const tri = (list, flat) => { // keep the winding facing out
    const n = V().crossVectors(V().subVectors(list[1].p, list[0].p), V().subVectors(list[2].p, list[0].p));
    for (const o of n.dot(list[0].p) < 0 ? [list[0], list[2], list[1]] : list) { pos.push(...o.p.toArray()); nor.push(...o.n.toArray()); tex.push(...(flat ? o.uv : [4.5 / GRID, 0.5 / GRID])); }
  };
  for (const f of faces) {
    const c = f.v.reduce((s, v) => s.add(v), V()).divideScalar(f.v.length), pts = new Map();
    f.v.forEach((v, j) => { const k = key(v); if (!pts.has(k)) pts.set(k, { k, v, uv: [uv[f.at[j] * 2], uv[f.at[j] * 2 + 1]] }); });
    const a = V().subVectors(f.v[0], c).normalize(), b = V().crossVectors(f.n, a), ang = (v) => Math.atan2(V().subVectors(v, c).dot(b), V().subVectors(v, c).dot(a));
    const ring = [...pts.values()].sort((p, q) => ang(p.v) - ang(q.v)).map((o) => ({ ...o, n: f.n, p: V().subVectors(o.v, c).multiplyScalar(K).add(c) }));
    for (let i = 1; i < ring.length - 1; i++) tri([ring[0], ring[i], ring[i + 1]], true);
    ring.forEach((o, i) => { const q = ring[(i + 1) % ring.length], e = [o.k, q.k].sort().join('|'); if (!edges.has(e)) edges.set(e, []); edges.get(e).push(o.k < q.k ? [o, q] : [q, o]); if (!corners.has(o.k)) corners.set(o.k, []); corners.get(o.k).push(o); });
  }
  for (const [s, t] of edges.values()) if (t) { tri([s[0], s[1], t[1]]); tri([s[0], t[1], t[0]]); }
  for (const list of corners.values()) {
    const ax = list[0].v.clone().normalize(), a = V().subVectors(list[0].p, list[0].v), b = V(); a.addScaledVector(ax, -a.dot(ax)).normalize(); b.crossVectors(ax, a);
    const ang = (o) => Math.atan2(V().subVectors(o.p, o.v).dot(b), V().subVectors(o.p, o.v).dot(a));
    list.sort((p, q) => ang(p) - ang(q));
    for (let i = 1; i < list.length - 1; i++) tri([list[0], list[i], list[i + 1]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  return g;
}
export class Dice {
  constructor(env) {
    this.scene = new THREE.Scene();
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.62;
    this.cam = new THREE.PerspectiveCamera(24, 1, 50, 9000);
    this.scene.add(new THREE.AmbientLight('#ffe9d0', 0.55));
    for (const [c, k, x, y, z] of [['#fff2dc', 3.8, -0.6, 1, 0.9], ['#ffb066', 1.6, 1, -0.4, 0.5]]) { const l = new THREE.DirectionalLight(c, k); l.position.set(x, y, z); this.scene.add(l); }
    const s = document.createElement('canvas'), x = s.getContext('2d'); s.width = s.height = 64;
    const v = x.createRadialGradient(32, 32, 4, 32, 32, 32); v.addColorStop(0, 'rgba(0,0,0,.8)'); v.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = v; x.fillRect(0, 0, 64, 64);
    this.shade = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(s), transparent: true, depthWrite: false, depthTest: false });
    this.sets = [];
    this.mats = new Map();
  }
  size(w, h) { this.w = w; this.h = h; this.cam.aspect = w / h; this.cam.position.set(w / 2, h / 2, h / 2 / Math.tan(Math.PI / 15)); this.cam.updateProjectionMatrix(); }
  #mat(sides, color) {
    const k = sides + color;
    if (!this.mats.has(k)) this.mats.set(k, new THREE.MeshPhysicalMaterial({ map: atlas(sides, color), roughness: 0.34, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.14 }));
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
    const n = Math.min(count, 12), per = Math.min(n, 4);
    const s = { sides, r, x, y, t: 0, mode: 'fly', dice: [], up: (Math.ceil(n / per) - 1) * r * 2.15 }; // room for the lower rows
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(model(sides).g, this.#mat(sides, color));
      m.scale.setScalar(r);
      const row = Math.floor(i / per), inRow = Math.min(per, n - row * per);
      const d = { m, ox: ((i % per) - (inRow - 1) / 2) * r * 2.25, oy: -row * r * 2.15, spin: V().set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), w: 9 + Math.random() * 5 };
      m.quaternion.random();
      d.sh = new THREE.Sprite(this.shade); d.sh.renderOrder = -1;
      this.scene.add(d.sh, m);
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
    while (s.dice.length > values.length) { const o = s.dice.pop(); this.scene.remove(o.m, o.sh); }
    s.dice.forEach((d, i) => { d.ox = (i - (s.dice.length - 1) / 2) * s.r * 2.25; if (s.dice.length > 4) { d.ox = ((i % 4) - 1.5) * s.r * 2.25; d.oy = -Math.floor(i / 4) * s.r * 2.15; } });
    this.#land(s, values, best);
    return true;
  }
  #land(s, values, best) {
    s.land = Math.max(s.t, 0.25); s.vals = values; s.best = best;
    s.dice.forEach((d, i) => { const f = model(s.sides).faces[(values[i] ?? 1) - 1]; d.to = f ? f.q : d.m.quaternion.clone(); });
  }
  #cast(d, up, k) { const r = d.m.scale.x; d.sh.position.set(d.m.position.x + r * (0.25 + up * 0.3), d.m.position.y - r * (0.35 + up * 1.1), 0); d.sh.scale.setScalar(Math.max(0.01, r * (3.1 + up * 0.8) * k)); }
  drop() { for (const s of [...this.sets]) if (s === this.held || s === this.flying) this.#kill(s); this.held = this.flying = null; }
  #kill(s) { for (const d of s.dice) this.scene.remove(d.m, d.sh); this.sets.splice(this.sets.indexOf(s), 1); }
  get busy() { return this.sets.length > 0; }
  hit(px, py) { const s = this.held; return !!s && Math.hypot(px - s.x, this.h - py - s.y) < s.r * (1.6 + s.dice.length * 0.7); }

  update(dt) {
    const q = new THREE.Quaternion();
    for (const s of [...this.sets]) {
      s.t += dt;
      if (s.mode === 'held') {
        if (!s.drag) { s.x = this.cx; s.y = this.floor + s.up + Math.sin(s.t * 2.6) * 7; }
        for (const d of s.dice) { d.m.quaternion.premultiply(q.setFromAxisAngle(d.spin, dt * 1.3)); d.m.position.set(s.x + d.ox, s.y + d.oy, 0); this.#cast(d, 0.5, 1); }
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
        this.#cast(d, hop, out);
      }
      if (done > L + 1.15 || (s.land === undefined && s.t > 6)) { if (this.flying === s) this.flying = null; this.#kill(s); }
    }
  }
}
