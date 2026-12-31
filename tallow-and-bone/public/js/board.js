// The table: dungeon tiles, minis, light, effects and the camera. It knows nothing about rules;
// app.js tells it what to show.
import * as THREE from '../vendor/three.module.min.js';
import { THEMES, MONSTERS, BOSSES } from './data.js';
import { genFloor, Grid, W, H, key, N8 } from './map.js';
import { miniMat, buildHero, buildFoe, buildProp } from './minis.js';
import { Dice } from './dice.js';

const OX = W / 2 - 0.5, OY = H / 2 - 0.5;
export const wx = (x) => x - OX, wz = (y) => y - OY;
const ease = (t) => 1 - (1 - t) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;
export const TYPE_COLORS = { fire: '#ff8a2a', cold: '#9fe4ff', blunt: '#e8dcc4', blade: '#f4f0e6', pierce: '#f1e3c2', poison: '#a4e04a', necrotic: '#a070ff', radiant: '#ffe58a', psychic: '#ff7ac0', force: '#8fb4ff', thunder: '#c8d4ff', acid: '#b6f04a', web: '#ffffff', heal: '#8dffb0' };

function canvasTex(size, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}
const speckle = (base, amt, n) => (x, s) => {
  x.fillStyle = base; x.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * amt})`; const r = 0.5 + Math.random() * 2.2; x.fillRect(Math.random() * s, Math.random() * s, r, r); }
};
const glowTex = () => canvasTex(128, (x, s) => { const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, s, s); });

// A set of flat markers laid over tiles (reach, path, blast area).
class Marks {
  constructor(scene, tex, color, opacity, y, size = 1) {
    this.mat = new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, toneMapped: false });
    this.m = new THREE.InstancedMesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), this.mat, 700);
    this.m.count = 0; this.m.frustumCulled = false; this.m.renderOrder = 2; this.y = y; this.o = opacity;
    scene.add(this.m);
  }
  set(cells, color) {
    const t = new THREE.Matrix4();
    cells = cells.slice(0, 700);
    cells.forEach((c, i) => this.m.setMatrixAt(i, t.makeTranslation(wx(c.x ?? c[0]), this.y, wz(c.y ?? c[1]))));
    this.m.count = cells.length;
    this.m.instanceMatrix.needsUpdate = true;
    if (color) this.mat.color.set(color);
  }
}

export class Board {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.12;
    r.autoClear = false;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#150a0e');
    this.scene.fog = new THREE.Fog('#150a0e', 34, 74);
    this.cam = new THREE.PerspectiveCamera(38, 1, 0.1, 160);
    this.view = { x: 0, z: 0, yaw: 0, pitch: 0.92, d: 15 };
    this.goal = { ...this.view };
    this.mat = miniMat();
    this.units = new Map();
    this.rooms = new Map();
    this.props = new Map();
    this.doors = new Map();
    this.anims = new Set();
    this.dice = new Dice();
    this.time = 0;
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.#table();
    this.#lights();
    const tile = canvasTex(128, (x, s) => { x.fillStyle = 'rgba(255,255,255,.34)'; x.beginPath(); x.roundRect(9, 9, s - 18, s - 18, 14); x.fill(); x.lineWidth = 6; x.strokeStyle = 'rgba(255,255,255,.95)'; x.stroke(); });
    const dot = canvasTex(128, (x, s) => { x.fillStyle = '#fff'; x.beginPath(); x.arc(s / 2, s / 2, 17, 0, 7); x.fill(); });
    const spot = canvasTex(128, (x, s) => { x.strokeStyle = '#fff'; x.lineWidth = 9; x.beginPath(); x.arc(s / 2, s / 2, 44, 0, 7); x.stroke(); x.fillStyle = 'rgba(255,255,255,.3)'; x.fill(); });
    this.marks = {
      reach: new Marks(this.scene, tile, '#8fd8ff', 0.34, 0.085), range: new Marks(this.scene, tile, '#f3dca6', 0.13, 0.08), tele: new Marks(this.scene, tile, '#ff4a36', 0.6, 0.09),
      area: new Marks(this.scene, tile, '#ffb03a', 0.62, 0.1), path: new Marks(this.scene, dot, '#ffffff', 0.95, 0.105), end: new Marks(this.scene, spot, '#ffffff', 0.95, 0.11), foes: new Marks(this.scene, spot, '#ff5a45', 0.95, 0.112, 1.55), ally: new Marks(this.scene, spot, '#8dffb0', 0.95, 0.112, 1.55),
    };
    this.glow = glowTex();
    this.#sparks();
    this.resize();
  }

  // ---- furniture ----------------------------------------------------------------------------
  #table() {
    const felt = new THREE.Mesh(new THREE.CircleGeometry(37, 72).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: canvasTex(512, speckle('#3d1a27', 0.1, 26000), 9), roughness: 0.98 }));
    felt.position.y = -0.42;
    felt.receiveShadow = true;
    const wood = canvasTex(512, (x, s) => { x.fillStyle = '#5a3420'; x.fillRect(0, 0, s, s); for (let i = 0; i < 260; i++) { x.strokeStyle = `rgba(${Math.random() < 0.6 ? '28,12,6' : '180,112,66'},${Math.random() * 0.22})`; x.lineWidth = Math.random() * 3; const y = Math.random() * s; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(s / 3, y + Math.random() * 14 - 7, (s * 2) / 3, y + Math.random() * 14 - 7, s, y); x.stroke(); } });
    wood.wrapS = wood.wrapT = THREE.RepeatWrapping; wood.repeat.set(24, 1);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(38.4, 1.7, 14, 96).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.45 }));
    rim.scale.y = 0.7; rim.position.y = -0.3;
    this.scene.add(felt, rim);
  }
  #lights() {
    this.scene.add(new THREE.HemisphereLight('#e9e2f2', '#4a2a30', 1.05));
    const key = (this.key = new THREE.DirectionalLight('#ffeed8', 2.1));
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 60 });
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
    this.scene.add(key, key.target);
    this.candles = [[-27, -17], [28, -14], [-25, 19], [26, 20]].map(([x, z], i) => {
      const c = buildProp('candle', THEMES.crypt, this.mat, (i * 0.37) % 1);
      c.position.set(x, -0.42, z); c.scale.setScalar(1.7);
      c.geometry.computeBoundingBox();
      const top = c.geometry.boundingBox.max.y * 1.7;
      const l = new THREE.PointLight('#ffae5a', 170, 34, 1.7);
      l.position.set(x * 0.94, top + 1.4, z * 0.94);
      this.scene.add(c, l);
      const f = this.#flame(x, top + 0.1, z, 1.5, '#ffb45a');
      return { l, f, base: 170 };
    });
    this.fires = Array.from({ length: 4 }, () => { const l = new THREE.PointLight('#ff9a4a', 0, 9, 1.6); this.scene.add(l); return l; });
  }
  #flame(x, y, z, s, color, parent = this.scene) {
    this.glow ||= glowTex();
    const g = new THREE.Group();
    for (const [c, k, o] of [[color, 1.7, 0.5], ['#fff0c0', 0.55, 0.95]]) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.scale.set(k * s, k * s * 1.35, 1);
      g.add(m);
    }
    g.position.set(x, y, z);
    g.userData = { flame: Math.random() * 10, s };
    parent.add(g);
    (this.flames ||= new Set()).add(g);
    return g;
  }
  #sparks() {
    const n = 420;
    this.sp = { n, i: 0, p: Array.from({ length: n }, () => ({ life: 0 })), m: new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.06), new THREE.MeshBasicMaterial({ toneMapped: false }), n) };
    this.sp.m.frustumCulled = false;
    const z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) { this.sp.m.setMatrixAt(i, z); this.sp.m.setColorAt(i, new THREE.Color('#fff')); }
    this.scene.add(this.sp.m);
  }
  spray(x, y, z, color, count = 16, power = 2.6) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const k = this.sp.i++ % this.sp.n, a = Math.random() * 6.28, v = power * (0.4 + Math.random() * 0.8);
      this.sp.p[k] = { life: 0.45 + Math.random() * 0.4, x, y, z, vx: Math.cos(a) * v * 0.6, vy: 1.2 + Math.random() * power, vz: Math.sin(a) * v * 0.6, s: 0.6 + Math.random() };
      this.sp.m.setColorAt(k, c);
    }
    this.sp.m.instanceColor.needsUpdate = true;
  }

  // ---- animation helper: run fn(0..1) over ms, resolve when done -------------------------------
  tween(ms, fn, delay = 0) {
    return new Promise((done) => this.anims.add({ t: -delay / 1000, d: Math.max(0.001, ms / 1000), fn, done }));
  }

  // ---- the dungeon ----------------------------------------------------------------------------
  setFloor(seed, theme) {
    this.clear();
    this.f = genFloor(seed, theme);
    this.grid = new Grid(this.f);
    this.pal = THEMES[theme];
    this.stone ||= canvasTex(256, speckle('#ffffff', 0.16, 5200));
    this.floorMat = new THREE.MeshStandardMaterial({ map: this.stone, roughness: 0.92 });
    this.wallMat = new THREE.MeshStandardMaterial({ map: this.stone, roughness: 0.95 });
    this.walled = new Set();
    this.lit = [];
  }
  clear() {
    for (const g of this.rooms.values()) this.#toss(g);
    for (const id of [...this.units.keys()]) this.removeUnit(id);
    for (const p of this.props.values()) this.#toss(p.g);
    for (const d of this.doors.values()) this.#toss(d.g);
    for (const f of [...(this.flames || [])]) if (!this.candles.some((c) => c.f === f)) { f.parent?.remove(f); this.flames.delete(f); }
    this.rooms.clear(); this.props.clear(); this.doors.clear();
    for (const m of Object.values(this.marks)) m.set([]);
    this.f = null; this.lit = [];
  }
  #toss(g) { g.parent?.remove(g); g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }

  reveal(rid, live) {
    if (this.rooms.has(rid) || !this.f) return;
    const f = this.f, r = f.rooms[rid], g = new THREE.Group(), tiles = [], walls = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (f.tiles[key(x, y)] !== rid) continue;
      tiles.push([x, y]);
      for (const [dx, dy] of N8) {
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || f.tiles[k] >= 0 || this.walled.has(k)) continue;
        this.walled.add(k); walls.push([nx, ny]);
      }
    }
    const slab = new THREE.CylinderGeometry(0.665, 0.7, 0.1, 4).rotateY(Math.PI / 4), base = new THREE.BoxGeometry(1, 0.36, 1), wall = new THREE.BoxGeometry(1, 0.95, 1), capG = new THREE.CylinderGeometry(0.64, 0.7, 0.13, 4).rotateY(Math.PI / 4);
    const inst = (geo, mat, list, y, tint) => {
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)), c = new THREE.Color(), t = new THREE.Matrix4();
      m.count = list.length;
      list.forEach(([x, yy], i) => { m.setMatrixAt(i, t.makeTranslation(wx(x), y, wz(yy))); const v = ((x * 73 + yy * 151) % 97) / 97; m.setColorAt(i, c.set(tint(v)).multiplyScalar(0.92 + v * 0.16)); });
      m.castShadow = y > 0; m.receiveShadow = true; m.frustumCulled = false; m.userData = { list, y };
      g.add(m);
      return m;
    };
    const parts = [
      inst(slab, this.floorMat, tiles, 0.02, (v) => this.pal.floor[Math.floor(v * 3)]), inst(base, this.wallMat, tiles, -0.21, () => this.pal.wall),
      inst(wall, this.wallMat, walls, 0.09, () => this.pal.wall), inst(capG, this.wallMat, walls, 0.62, () => this.pal.cap),
    ];
    this.scene.add(g);
    this.rooms.set(rid, g);
    for (const p of f.props) if (p.room === rid && p.type !== 'trap') this.#addProp(p, live);
    for (const d of f.doors) if ((d.a === rid || d.b === rid) && !this.doors.has(d.id)) this.#addDoor(d, live);
    if (live && !this.still) {
      // Tiles are set down one after another, spreading from the doorway.
      const from = this.lastDoor || { x: r.cx, y: r.cy }, t = new THREE.Matrix4();
      this.tween(1150, (k) => {
        for (const m of parts) {
          m.userData.list.forEach(([x, y], i) => {
            const d = Math.min(0.62, Math.hypot(x - from.x, y - from.y) * 0.045), q = ease(Math.min(1, Math.max(0, (k - d) / 0.38)));
            t.makeScale(q || 0.0001, q || 0.0001, q || 0.0001).setPosition(wx(x), m.userData.y + (1 - q) * 3.2, wz(y));
            m.setMatrixAt(i, t);
          });
          m.instanceMatrix.needsUpdate = true;
        }
      });
    }
  }
  #addProp(p, live) {
    const g = new THREE.Group(), m = buildProp(p.type, this.pal, this.mat, ((p.x * 31 + p.y * 17) % 10) / 10);
    if (p.type === 'pillar') m.scale.y = 0.62; // broken off low enough to see who is behind
    g.add(m);
    g.position.set(wx(p.x), 0.07, wz(p.y));
    const r = this.f.rooms[p.room];
    // Turn things on the wall to face the room.
    if (['chest', 'shelf', 'anvil', 'statue', 'coffin'].includes(p.type)) g.rotation.y = p.y === r.y0 ? 0 : p.y === r.y1 ? Math.PI : p.x === r.x0 ? Math.PI / 2 : p.x === r.x1 ? -Math.PI / 2 : 0;
    const o = { p, g };
    if (p.type === 'chest') { o.lid = new THREE.Group(); o.lid.add(buildProp('lid', this.pal, this.mat, 0)); o.lid.position.set(0, 0.3, -0.2); g.add(o.lid); }
    if (p.type === 'brazier') { o.fire = this.#flame(0, 0.78, 0, 0.62, this.pal.light, g); this.lit.push(p); }
    if (p.type === 'shrine') { o.fire = this.#flame(0, 0.82, 0, 0.42, '#bfe8ff', g); }
    this.scene.add(g);
    this.props.set(p.id, o);
    if (live && !this.still) { g.scale.setScalar(0.001); this.tween(320, (k) => g.scale.setScalar(Math.max(0.001, ease(k))), 700 + Math.random() * 250); }
  }
  setProp(id, st, live) {
    let o = this.props.get(id);
    const p = this.f?.props.find((q) => q.id === id);
    if (!p || !this.rooms.has(p.room)) return;
    if (p.type === 'trap') {
      if (st.seen && !st.gone && !o) { this.#addProp(p, false); }
      if (st.gone && o) { this.#toss(o.g); this.props.delete(id); }
      return;
    }
    if (!o) return;
    if (st.open && !o.open) { o.open = 1; const gold = buildProp('gold', this.pal, this.mat, 0); o.g.add(gold); this.tween(live ? 420 : 1, (k) => { o.lid.rotation.x = -1.9 * ease(k); }); if (live) this.spray(wx(p.x), 0.5, wz(p.y), '#ffd45a', 26, 2.4); }
    if (st.used && o.fire) { this.flames.delete(o.fire); o.g.remove(o.fire); o.fire = null; }
    if (st.gone) {
      this.grid.removeProp(p);
      this.lit = this.lit.filter((q) => q !== p);
      if (o.fire) this.flames.delete(o.fire);
      this.props.delete(id);
      if (live) { this.spray(wx(p.x), 0.4, wz(p.y), '#caa57a', 30, 3); this.tween(260, (k) => o.g.scale.setScalar(Math.max(0.001, 1 - k))).then(() => this.#toss(o.g)); } else this.#toss(o.g);
    }
  }
  #addDoor(d) {
    const g = new THREE.Group(), [a, b] = d.cells, leaves = [];
    for (const [i, c] of [a, b].entries()) {
      const piv = new THREE.Group(), m = buildProp('door', this.pal, this.mat, 0), s = i ? 1 : -1;
      m.position.set(-s * 0.49, 0, 0);
      piv.add(m);
      if (d.horiz) { piv.position.set(wx(c.x), 0.07, wz(c.y) + s * 0.49); piv.rotation.y = -Math.PI / 2; } else piv.position.set(wx(c.x) + s * 0.49, 0.07, wz(c.y));
      piv.userData = { r0: piv.rotation.y, s: d.horiz ? -s : s };
      g.add(piv); leaves.push(piv);
      const post = buildProp('post', this.pal, this.mat, 0);
      post.position.set(wx(c.x) + (d.horiz ? 0 : s * 0.56), 0.07, wz(c.y) + (d.horiz ? s * 0.56 : 0));
      if (d.horiz) post.rotation.y = Math.PI / 2;
      g.add(post);
    }
    this.scene.add(g);
    this.doors.set(d.id, { d, g, leaves });
    if (this.grid.shut.size && !this.grid.shut.has(key(a.x, a.y))) this.openDoor(d.id, false);
  }
  openDoor(id, live) {
    const o = this.doors.get(id), d = this.f.doors.find((x) => x.id === id);
    this.grid.open(id);
    this.lastDoor = d.cells[0];
    if (!o || o.open) return;
    o.open = 1;
    this.tween(live ? 620 : 1, (k) => { for (const l of o.leaves) l.rotation.y = l.userData.r0 + l.userData.s * 1.45 * ease(k); });
  }

  // ---- minis ----------------------------------------------------------------------------------
  addUnit(u, { live = false, at } = {}) {
    if (this.units.has(u.id)) return this.units.get(u.id);
    const g = new THREE.Group(), tilt = new THREE.Group();
    const def = BOSSES[u.kind] || MONSTERS[u.kind] || { look: u.look || 'robe', col: u.color, size: 1 };
    const mini = u.side === 'hero' ? buildHero(u, this.mat) : buildFoe(def, this.mat);
    const s = u.side === 'hero' ? 1.12 : 1.12, big = def.boss || (def.size || 1) > 1.4 ? 1.12 : 1;
    mini.scale.multiplyScalar(s);
    mini.position.y = 0.07;
    tilt.add(mini);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.4 * big, 0.44 * big, 0.08, 28), new THREE.MeshStandardMaterial({ color: u.side === 'foe' ? '#2b1418' : '#1d191c', roughness: 0.5 }));
    base.position.y = 0.04; base.castShadow = true;
    tilt.add(base);
    const flat = (r0, r1, a, color, y) => { const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 44, 1, Math.PI / 2, a).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false })); m.position.y = y; return m; };
    const team = u.side === 'hero' ? u.color : u.side === 'npc' ? '#d9c48f' : '#c2362b';
    const rim = flat(0.33 * big, 0.395 * big, Math.PI * 2, team, 0.084);
    tilt.add(rim);
    const back = flat(0.45 * big, 0.53 * big, Math.PI * 2, '#1a0d10', 0.012), hp = flat(0.455 * big, 0.525 * big, Math.PI * 2, '#fff', 0.018);
    if (u.side !== 'npc') g.add(back, hp);
    g.add(tilt);
    const p = at || u;
    g.position.set(wx(p.x), 0.07, wz(p.y));
    this.scene.add(g);
    const o = { u, g, tilt, mini, hp, big, h: (def.size || 1) * (u.side === 'hero' ? 1 : 1), team, x: p.x, y: p.y, moving: 0, ph: Math.random() * 6 };
    mini.rotation.y = u.side === 'foe' ? Math.PI : 0;
    this.units.set(u.id, o);
    this.syncUnit(u, true);
    if (live && !this.still) { g.position.y = 4; this.tween(420, (k) => { g.position.y = 0.07 + 4 * (1 - k * k); }, u.side === 'foe' ? 850 + Math.random() * 350 : Math.random() * 300); }
    return o;
  }
  removeUnit(id) {
    const o = this.units.get(id);
    if (!o) return;
    this.units.delete(id);
    this.scene.remove(o.g);
    o.g.traverse((m) => { if (m.geometry) { m.geometry.dispose(); if (m.material !== this.mat) m.material.dispose(); } });
  }
  syncUnit(u, force) {
    const o = this.units.get(u.id);
    if (!o) return;
    const was = o.u;
    o.u = u;
    if (force || was.hp !== u.hp || was.max !== u.max) this.setHp(u.id, u.hp, u.max);
    if (!o.moving && (o.x !== u.x || o.y !== u.y)) { o.x = u.x; o.y = u.y; o.g.position.set(wx(u.x), 0.07, wz(u.y)); }
    const lie = !!(u.down || u.dead);
    if (lie !== !!o.lie) { o.lie = lie; const a = o.tilt.rotation.z; this.tween(force ? 1 : 420, (k) => { o.tilt.rotation.z = lerp(a, lie ? 1.45 : 0, ease(k)); o.tilt.position.y = lie ? 0.3 * ease(k) : 0; }); }
    if (u.cond) {
      const ghost = u.cond.some((c) => c.id === 'hidden');
      if (ghost !== !!o.ghost) { o.ghost = ghost; o.mini.material = ghost ? (this.ghostMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.4, roughness: 0.6 })) : this.mat; }
    }
  }
  setHp(id, hp, max) {
    const o = this.units.get(id);
    if (!o || o.u.side === 'npc') return;
    const k = Math.max(0, Math.min(1, hp / (max || o.u.max)));
    o.hp.geometry.dispose();
    o.hp.geometry = new THREE.RingGeometry(0.455 * o.big, 0.525 * o.big, 44, 1, Math.PI / 2, Math.max(0.001, Math.PI * 2 * k)).rotateX(-Math.PI / 2);
    o.hp.material.color.set(o.u.side === 'foe' ? '#ff5a45' : k > 0.5 ? '#8fe08a' : k > 0.25 ? '#ffc44a' : '#ff5a45');
  }
  face(id, to) {
    const o = this.units.get(id);
    if (!o || (to.x === o.x && to.y === o.y)) return;
    const a = Math.atan2(to.x - o.x, to.y - o.y), from = o.mini.rotation.y, d = Math.atan2(Math.sin(a - from), Math.cos(a - from));
    this.tween(140, (k) => { o.mini.rotation.y = from + d * k; });
  }
  // Walk tile by tile, hopping like a mini moved by hand.
  async walk(id, path, ms = 165) {
    const o = this.units.get(id);
    if (!o) return;
    o.moving++;
    for (const [x, y] of path) {
      this.face(id, { x, y });
      const a = [o.g.position.x, o.g.position.z];
      o.x = x; o.y = y;
      await this.tween(ms, (k) => { o.g.position.set(lerp(a[0], wx(x), k), 0.07 + Math.sin(k * Math.PI) * 0.24, lerp(a[1], wz(y), k)); });
    }
    o.moving--;
  }
  async slide(id, path) {
    const o = this.units.get(id);
    if (!o || !path.length) return;
    const [x, y] = path.at(-1), a = [o.g.position.x, o.g.position.z];
    o.moving++; o.x = x; o.y = y;
    await this.tween(130 + 70 * path.length, (k) => { o.g.position.set(lerp(a[0], wx(x), ease(k)), 0.07, lerp(a[1], wz(y), ease(k))); if (!o.lie) o.tilt.rotation.x = Math.sin(k * Math.PI) * -0.3; });
    o.moving--;
  }
  async blink(id, x, y) {
    const o = this.units.get(id);
    if (!o) return;
    o.moving++;
    this.spray(o.g.position.x, 0.5, o.g.position.z, '#a8d8ff', 26, 2);
    await this.tween(150, (k) => o.g.scale.setScalar(Math.max(0.01, 1 - k)));
    o.x = x; o.y = y; o.g.position.set(wx(x), 0.07, wz(y));
    this.spray(wx(x), 0.5, wz(y), '#a8d8ff', 26, 2);
    await this.tween(170, (k) => o.g.scale.setScalar(Math.max(0.01, k)));
    o.moving--;
  }
  lunge(id, to) {
    const o = this.units.get(id), t = this.units.get(to);
    if (!o || !t) return;
    this.face(id, t);
    const dx = t.x - o.x, dz = t.y - o.y, n = Math.hypot(dx, dz) || 1;
    return this.tween(300, (k) => { const s = Math.sin(k * Math.PI) * 0.42; o.tilt.position.x = (dx / n) * s; o.tilt.position.z = (dz / n) * s; });
  }
  jolt(id, color) {
    const o = this.units.get(id);
    if (!o) return;
    this.spray(o.g.position.x, 0.6 * o.h, o.g.position.z, color, 14);
    return this.tween(280, (k) => { o.mini.position.x = Math.sin(k * 26) * 0.07 * (1 - k); o.mini.position.z = Math.cos(k * 31) * 0.04 * (1 - k); });
  }
  async die(id, flee) {
    const o = this.units.get(id);
    if (!o) return;
    if (!flee) this.spray(o.g.position.x, 0.5, o.g.position.z, '#7a2430', 22, 3);
    const r = Math.random() < 0.5 ? 1 : -1;
    await this.tween(flee ? 350 : 520, (k) => { if (!flee) o.tilt.rotation.z = 1.5 * r * ease(Math.min(1, k * 1.7)); o.g.position.y = 0.07 - Math.max(0, k - 0.55) * 2; o.g.scale.setScalar(Math.max(0.01, 1 - Math.max(0, k - 0.6) * 2)); });
    this.removeUnit(id);
  }

  // ---- spells and arrows ----------------------------------------------------------------------
  shoot(from, to, type) {
    const a = this.units.get(from), b = to.g ? to : this.units.get(to) || { g: { position: new THREE.Vector3(wx(to.x), 0, wz(to.y)) }, h: 0.5 };
    if (!a || !b) return Promise.resolve();
    const color = TYPE_COLORS[type] || '#fff', arrow = type === 'pierce' || type === 'blade';
    const m = arrow ? new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 5).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color })) : this.#orb(color, 0.5);
    this.scene.add(m);
    const p = a.g.position, q = b.g.position, d = Math.hypot(p.x - q.x, p.z - q.z);
    const A = new THREE.Vector3(p.x, 0.65 * a.h, p.z), B = new THREE.Vector3(q.x, 0.6 * b.h, q.z);
    return this.tween(Math.max(120, d * 42), (k) => { m.position.lerpVectors(A, B, k); m.position.y += Math.sin(k * Math.PI) * d * 0.05; m.lookAt(B); if (!arrow && Math.random() < 0.6) this.spray(m.position.x, m.position.y, m.position.z, color, 1, 0.5); }).then(() => { this.scene.remove(m); });
  }
  #orb(color, s) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.scale.setScalar(s);
    return m;
  }
  blast(cells, type) {
    const color = TYPE_COLORS[type] || '#fff', c0 = cells[0] ? cells.reduce((s, c) => [s[0] + c[0] / cells.length, s[1] + c[1] / cells.length], [0, 0]) : [0, 0];
    const l = new THREE.PointLight(color, 60, 9, 1.4);
    l.position.set(wx(c0[0]), 1.2, wz(c0[1]));
    this.scene.add(l);
    for (const [x, y] of cells) setTimeout(() => this.spray(wx(x), 0.15, wz(y), color, 5, 2.8), Math.hypot(x - c0[0], y - c0[1]) * 45);
    this.marks.area.set(cells, color);
    return this.tween(520, (k) => { l.intensity = 60 * (1 - k); this.marks.area.mat.opacity = 0.9 * (1 - k); }).then(() => { this.scene.remove(l); l.dispose(); this.marks.area.set([]); this.marks.area.mat.opacity = this.marks.area.o; });
  }
  ping(x, y, color) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }));
    m.position.set(wx(x), 0.14, wz(y));
    this.scene.add(m);
    return this.tween(1500, (k) => { m.scale.setScalar(0.5 + ((k * 3) % 1) * 1.6); m.material.opacity = 1 - ((k * 3) % 1); }).then(() => this.#toss(m));
  }

  // ---- camera and picking -----------------------------------------------------------------------
  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.gl.setPixelRatio(this.q?.step ? [1, 1, 0.75, 0.75, 0.5][this.q.step] : Math.min(devicePixelRatio || 1, w < 700 ? 2 : 1.75));
    this.gl.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.fov = w < h ? 50 : 38;
    this.cam.updateProjectionMatrix();
    this.dice.size(w, h);
    this.inset(this.in);
  }
  // Panels cover part of the screen: centre the view on what is left.
  inset(o = { l: 0, r: 0, t: 0, b: 0 }) {
    this.in = o;
    this.cam.setViewOffset(this.w, this.h, (o.r - o.l) / 2, (o.b - o.t) / 2, this.w, this.h);
    this.dice.cx = (this.w - o.r + o.l) / 2;
    document.body.style.setProperty('--cx', this.dice.cx + 'px');
  }
  focus(x, y, d) { Object.assign(this.goal, { x: wx(x), z: wz(y) }); if (d) this.goal.d = d; }
  look(o) { Object.assign(this.goal, o); }
  snapView(o) { Object.assign(this.goal, o); Object.assign(this.view, o); }
  pan(dx, dy) {
    const k = (this.view.d / this.h) * 1.05, c = Math.cos(this.view.yaw), s = Math.sin(this.view.yaw);
    this.goal.x -= (dx * c + dy * s) * k; this.goal.z -= (-dx * s + dy * c) * k;
    this.goal.x = Math.max(-24, Math.min(24, this.goal.x)); this.goal.z = Math.max(-21, Math.min(21, this.goal.z));
    this.view.x = this.goal.x; this.view.z = this.goal.z;
  }
  orbit(dx, dy) { this.goal.yaw -= dx * 0.006; this.goal.pitch = Math.max(0.42, Math.min(1.5, this.goal.pitch + dy * 0.005)); }
  zoom(k) { this.goal.d = Math.max(5.5, Math.min(44, this.goal.d * k)); }
  project(x, y, h = 0) {
    const v = new THREE.Vector3(wx(x), h, wz(y)).project(this.cam);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, ok: v.z < 1 };
  }
  unitAt(id, h) { const o = this.units.get(id); if (!o) return null; const v = new THREE.Vector3(o.g.position.x, h ?? 1.05 * o.h + 0.25, o.g.position.z).project(this.cam); return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, ok: v.z < 1 }; }
  pick(px, py) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((px / this.w) * 2 - 1, 1 - (py / this.h) * 2), this.cam);
    const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.07), new THREE.Vector3());
    const tile = p ? { x: Math.round(p.x + OX), y: Math.round(p.z + OY) } : null;
    let best = null;
    for (const [id, o] of this.units) {
      const a = this.unitAt(id, 0.1), b = this.unitAt(id, 0.85 * o.h), r = ((this.h / this.view.d) * 0.52) * Math.max(0.75, o.h);
      const vx = b.x - a.x, vy = b.y - a.y, t = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / (vx * vx + vy * vy || 1)));
      const d = Math.hypot(px - a.x - vx * t, py - a.y - vy * t);
      if (d < r && (!best || d < best.d)) best = { id, d };
    }
    return { tile, unit: best && !(tile && best.d > 14 && ![...this.units.values()].some((o) => o.x === tile.x && o.y === tile.y && o.u.id === best.id) && best.d > ((this.h / this.view.d) * 0.36)) ? best.id : null };
  }

  // Weak graphics hardware: give up sharpness first, then shadows, until it runs smoothly.
  #ease(dt) {
    const q = (this.q ||= { n: 0, t: 0, step: 0 });
    if (dt > 1 || document.visibilityState !== 'visible') return;
    q.n++; q.t += dt;
    if (q.n < 24 && q.t < 2.5) return;
    const slow = q.t / q.n > 0.036;
    q.n = q.t = 0;
    if (!slow || q.step >= 4) return;
    q.step++;
    if (q.step === 3) { this.key.castShadow = false; return; }
    this.gl.setPixelRatio([1, 1, 0.75, 0.75, 0.5][q.step]);
    this.gl.setSize(this.w, this.h, false);
  }

  // ---- frame -------------------------------------------------------------------------------------
  frame(dt) {
    this.#ease(dt);
    dt = Math.min(dt, 0.2);
    this.time += dt;
    const T = this.time;
    for (const a of [...this.anims]) {
      a.t += dt * (this.rush || 1);
      if (a.t < 0) continue;
      const k = Math.min(1, a.t / a.d);
      a.fn(k);
      if (k === 1) { this.anims.delete(a); a.done(); }
    }
    const v = this.view, g = this.goal, k = 1 - Math.exp(-dt * 7);
    for (const p of ['x', 'z', 'yaw', 'pitch', 'd']) v[p] = lerp(v[p], g[p], k);
    const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
    this.cam.position.set(v.x + Math.sin(v.yaw) * cp * v.d, sp * v.d, v.z + Math.cos(v.yaw) * cp * v.d);
    this.cam.lookAt(v.x, 0.2, v.z);
    this.key.position.set(v.x - 9, 21, v.z + 7);
    this.key.target.position.set(v.x, 0, v.z);
    const fl = (s) => (this.still ? 1 : 0.86 + Math.sin(T * 9 + s) * 0.06 + Math.sin(T * 23 + s * 2) * 0.05);
    this.candles.forEach((c, i) => { c.l.intensity = c.base * fl(i * 2); });
    for (const f of this.flames || []) { const s = fl(f.userData.flame); f.scale.set(2 - s, s, 1); }
    const near = [...(this.lit || [])].sort((a, b) => Math.hypot(wx(a.x) - v.x, wz(a.y) - v.z) - Math.hypot(wx(b.x) - v.x, wz(b.y) - v.z));
    this.fires.forEach((l, i) => { const p = near[i]; if (!p) { l.intensity = 0; return; } l.color.set(this.pal.light); l.position.set(wx(p.x), 1.15, wz(p.y)); l.intensity = 15 * fl(i * 3.1); });
    if (this.marks.tele.m.count) this.marks.tele.mat.opacity = 0.62 + Math.sin(T * 5) * 0.25;
    for (const o of this.units.values()) if (!o.lie && !this.still) o.mini.position.y = 0.07 + (o.u.look === 'wraith' ? 0.08 + Math.sin(T * 2 + o.ph) * 0.05 : 0);
    if (this.sel && this.units.has(this.sel)) {
      const o = this.units.get(this.sel);
      this.ringM ||= (() => { const m = new THREE.Mesh(new THREE.RingGeometry(0.57, 0.65, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, toneMapped: false, depthWrite: false })); this.scene.add(m); return m; })();
      this.ringM.visible = true; this.ringM.position.set(o.g.position.x, 0.095, o.g.position.z); this.ringM.scale.setScalar(1 + Math.sin(T * 4) * 0.04);
    } else if (this.ringM) this.ringM.visible = false;
    const m4 = new THREE.Matrix4(), S = this.sp;
    let dirty = false;
    for (let i = 0; i < S.n; i++) {
      const p = S.p[i];
      if (p.life <= 0) continue;
      p.life -= dt; dirty = true;
      p.vy -= 9 * dt; p.x += p.vx * dt; p.y = Math.max(0.05, p.y + p.vy * dt); p.z += p.vz * dt;
      const s = p.life > 0 ? p.s * Math.min(1, p.life * 3) : 0;
      m4.makeScale(s, s, s).setPosition(p.x, p.y, p.z);
      S.m.setMatrixAt(i, m4);
    }
    if (dirty) S.m.instanceMatrix.needsUpdate = true;
    this.gl.clear();
    this.gl.render(this.scene, this.cam);
    if (this.dice.busy) { this.dice.update(dt); this.gl.clearDepth(); const bg = this.dice.scene; this.gl.render(bg, this.dice.cam); }
  }
}
