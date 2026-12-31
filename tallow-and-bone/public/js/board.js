// The table: dungeon tiles, minis, light, effects and the camera. It knows nothing about rules;
// app.js tells it what to show.
import * as THREE from '../vendor/three.module.min.js';
import { THEMES, MONSTERS, BOSSES } from './data.js';
import { genFloor, Grid, W, H, key, N8 } from './map.js';
import { Dice } from './dice.js';
import { paintMat, studio } from './paint.js';
import { cast, ready, melt, FINE, heroSpec, foeSpec, propSpec } from './forge.js';
import { tiles, LightMap, lit, tabletop } from './terrain.js';
import { Post } from './post.js';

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
const glowTex = () => canvasTex(128, (x, s) => { const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, s, s); });

// A lick of flame, drawn once and flickered by the frame loop.
const flameTex = () => canvasTex(128, (x, s) => {
  for (const [w, hh, c, b] of [[30, 58, 'rgba(255,96,20,.55)', 12], [21, 46, 'rgba(255,170,50,.9)', 7], [11, 28, 'rgba(255,250,215,1)', 5]]) { x.filter = `blur(${b}px)`; x.fillStyle = c; x.beginPath(); x.moveTo(s / 2, s - 14 - hh * 1.6); x.bezierCurveTo(s / 2 + w * 0.5, s - 14 - hh, s / 2 + w, s - 22 - hh * 0.3, s / 2 + w * 0.8, s - 26); x.quadraticCurveTo(s / 2, s - 4, s / 2 - w * 0.8, s - 26); x.bezierCurveTo(s / 2 - w, s - 22 - hh * 0.3, s / 2 - w * 0.4, s - 14 - hh, s / 2, s - 14 - hh * 1.6); x.fill(); }
});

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
    const r = (this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.autoClear = false;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b0706');
    this.scene.fog = new THREE.Fog('#0b0706', 30, 78);
    this.scene.environment = this.env = studio(r);
    this.scene.environmentIntensity = 0.42;
    this.post = new Post(r);
    this.map = new LightMap();
    this.cam = new THREE.PerspectiveCamera(38, 1, 0.1, 160);
    this.view = { x: 0, z: 0, yaw: 0, pitch: 0.92, d: 15, h: 0.2 };
    this.goal = { ...this.view };
    this.mat = lit(paintMat({}, 1.9), this.map);
    this.stoneMat = lit(paintMat({}, 1), this.map, true);
    this.plain = paintMat({}, 1.9);
    this.units = new Map();
    this.rooms = new Map();
    this.props = new Map();
    this.doors = new Map();
    this.anims = new Set();
    this.dice = new Dice(this.env);
    this.time = 0;
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.#table();
    this.#lights();
    const tile = canvasTex(128, (x, s) => { const v = x.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s * 0.66); v.addColorStop(0, 'rgba(255,255,255,.1)'); v.addColorStop(1, 'rgba(255,255,255,.55)'); x.fillStyle = v; x.beginPath(); x.roundRect(9, 9, s - 18, s - 18, 14); x.fill(); x.lineWidth = 5; x.strokeStyle = 'rgba(255,255,255,.95)'; x.stroke(); });
    const dot = canvasTex(128, (x, s) => { x.fillStyle = '#fff'; x.beginPath(); x.arc(s / 2, s / 2, 17, 0, 7); x.fill(); });
    const spot = canvasTex(128, (x, s) => { x.strokeStyle = '#fff'; x.lineWidth = 9; x.beginPath(); x.arc(s / 2, s / 2, 44, 0, 7); x.stroke(); x.fillStyle = 'rgba(255,255,255,.3)'; x.fill(); });
    this.marks = {
      reach: new Marks(this.scene, tile, '#9fdcff', 0.3, 0.085), range: new Marks(this.scene, tile, '#f3dca6', 0.13, 0.08), tele: new Marks(this.scene, tile, '#ff4a36', 0.6, 0.09),
      area: new Marks(this.scene, tile, '#ffb03a', 0.62, 0.1), path: new Marks(this.scene, dot, '#ffffff', 0.95, 0.105), end: new Marks(this.scene, spot, '#ffffff', 0.95, 0.11), foes: new Marks(this.scene, spot, '#ff5a45', 0.95, 0.112, 1.55), ally: new Marks(this.scene, spot, '#8dffb0', 0.95, 0.112, 1.55),
    };
    this.glow = glowTex();
    this.#sparks();
    this.resize();
  }

  // ---- furniture ----------------------------------------------------------------------------
  #table() {
    this.scene.add(tabletop());
    const put = (type, v, x, z, r, k) => { const m = new THREE.Mesh(new THREE.BufferGeometry(), this.plain); m.position.set(x, -0.42, z); m.rotation.y = r; m.scale.setScalar(k); m.castShadow = m.receiveShadow = true; m.visible = false; this.scene.add(m); cast(propSpec(type, 'crypt', v, 0.04), 2).then((g) => { m.geometry = g; m.visible = true; }, () => {}); };
    put('mug', 0, 25, -14.5, 0.6, 2.3); put('tome', 0, -25.5, 2, 0.35, 2.4); put('screen', 0, 0, -23.5, 0, 2.6); put('coins', 0, 24.5, 6, 0.4, 1.7); put('coins', 0, -23.5, 14, 2, 1.4); put('mug', 0, -26, -9, 2.6, 2.2); put('tome', 0, 25, 17, -0.5, 2);
  }
  #lights() {
    this.hemi = new THREE.HemisphereLight('#cdd6f2', '#4a2f26', 0.5);
    this.scene.add(this.hemi);
    const key = (this.key = new THREE.DirectionalLight('#ffe6c4', 2.5));
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 60 });
    key.shadow.bias = -0.0005; key.shadow.normalBias = 0.022; key.shadow.radius = 3;
    const back = (this.back = new THREE.DirectionalLight('#9db4ea', 0.55));
    this.scene.add(key, key.target, back, back.target);
    // Candles stand around the board. Two of them are real lights; every one leaves a pool of light on the wood.
    this.candles = [[-24, -15, 0.7], [23.5, -8, 0.2], [-24.5, 9, 0.35], [22.5, 12.5, 0.9]].map(([x, z, v], i) => {
      const k = 1.9, top = -0.42 + (0.2 + 2 * (0.55 + v * 0.7)) * k, m = new THREE.Mesh(new THREE.BufferGeometry(), this.plain);
      m.position.set(x, -0.42, z); m.scale.setScalar(k); m.rotation.y = i * 2; m.castShadow = m.receiveShadow = true;
      cast(propSpec('candle', 'crypt', v, 0.04), 1).then((g) => { m.geometry = g; }, () => {});
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: (this.glow ||= glowTex()), color: '#e8964e', transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false }));
      pool.position.set(x, -0.4, z);
      const l = i % 3 ? null : new THREE.PointLight('#ffbe80', 60, 30, 1.7);
      if (l) { l.position.set(x * 0.95, top + 1.2, z * 0.95); this.scene.add(l); }
      this.scene.add(m, pool);
      return { l, f: this.#flame(x, top + 0.42, z, 1.5, '#ffb45a'), base: 60 };
    });
    const spare = (d) => { const l = new THREE.PointLight('#ff9a4a', 0, d, 1.5); this.scene.add(l); return l; };
    this.fires = [spare(7), spare(7)];
    this.flash = spare(10); // spells borrow this one, so the number of lights never changes
  }
  #flame(x, y, z, s, color, parent = this.scene) {
    this.glow ||= glowTex(); this.lick ||= flameTex();
    const g = new THREE.Group();
    for (const [map, c, k, tall, o, up] of [[this.glow, color, 2.1, 1, 0.13, 0], [this.lick, '#ffffff', 1, 1.25, 1, 0.14]]) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.material.color.set(c).multiplyScalar(map === this.lick ? 2 : 1);
      m.scale.set(k * s, k * s * tall, 1); m.position.y = up * s;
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
    this.theme = theme;
    this.map.u.uWarm.value.set(this.pal.light);
    this.map.u.uCool.value.set(theme === 'cavern' ? '#5fe0c0' : '#7fd0ff');
    this.walled = new Set();
    this.lit = [];
    this.extras = [];
    for (const t of ['door', 'post', 'chest', 'lid', 'brazier', 'rubble', 'bones', 'tuft', 'sconce', 'banner']) cast(propSpec(t, theme), 2).catch(() => {});
  }
  clear() {
    for (const g of this.rooms.values()) this.#toss(g);
    for (const id of [...this.units.keys()]) this.removeUnit(id);
    for (const p of this.props.values()) this.#toss(p.g);
    for (const d of this.doors.values()) this.#toss(d.g);
    for (const f of [...(this.flames || [])]) if (!this.candles.some((c) => c.f === f)) { f.parent?.remove(f); this.flames.delete(f); }
    this.rooms.clear(); this.props.clear(); this.doors.clear();
    for (const m of Object.values(this.marks)) m.set([]);
    this.f = null; this.lit = []; this.extras = [];
  }
  // Cast geometry is shared and kept; only one-off shapes and instance buffers are released.
  #toss(g) { g.parent?.remove(g); g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.userData.own) o.geometry.dispose(); }); }
  #piece(type, v = 0, theme = this.theme) {
    const m = new THREE.Mesh(ready(propSpec(type, theme, v)) || new THREE.BufferGeometry(), this.mat), at = this.f;
    m.castShadow = m.receiveShadow = true;
    if (!m.geometry.attributes.position) { m.visible = false; cast(propSpec(type, theme, v)).then((g) => { if (this.f === at) { m.geometry = g; m.visible = true; } }, () => {}); }
    return m;
  }

  reveal(rid, live) {
    if (this.rooms.has(rid) || !this.f) return;
    const f = this.f, r = f.rooms[rid], g = new THREE.Group(), tiles_ = [], walls = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (f.tiles[key(x, y)] !== rid) continue;
      tiles_.push([x, y]);
      for (const [dx, dy] of N8) {
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || f.tiles[k] >= 0 || this.walled.has(k)) continue;
        this.walled.add(k); walls.push([nx, ny]);
      }
    }
    const set = tiles(this.theme), t = new THREE.Matrix4(), c = new THREE.Color(), parts = [];
    const hash = (x, y, n) => ((x * 73856093) ^ (y * 19349663) ^ (n * 83492791) ^ (this.f.seed * 2654435)) >>> 0;
    const put = (m, i, o, q = 1) => { t.makeRotationY(o.r).scale(new THREE.Vector3(q, q, q)).setPosition(wx(o.x), (1 - q) * 3.2, wz(o.y)); m.setMatrixAt(i, t); };
    const lay = (cuts, list, tint) => cuts.forEach((geo, n) => {
      const mine = list.filter(([x, y]) => hash(x, y, 1) % cuts.length === n).map(([x, y]) => ({ x, y, r: (hash(x, y, 2) % 4) * (Math.PI / 2) }));
      if (!mine.length) return;
      const m = new THREE.InstancedMesh(geo, this.stoneMat, mine.length);
      mine.forEach((o, i) => { put(m, i, o); const v = (hash(o.x, o.y, 3) % 97) / 97; m.setColorAt(i, c.set(tint(v)).multiplyScalar(0.9 + v * 0.22)); });
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.userData.list = mine;
      g.add(m); parts.push(m);
    });
    lay(set.floor, tiles_, (v) => this.pal.floor[Math.floor(v * 3)]);
    const capCol = c.clone().set(this.pal.wall).lerp(new THREE.Color(this.pal.cap), 0.2).getStyle();
    lay(set.wall, walls, () => capCol);
    this.#dress(rid, tiles_, walls, hash, g, live);
    this.scene.add(g);
    this.rooms.set(rid, g);
    for (const p of f.props) if (p.room === rid && p.type !== 'trap') this.#addProp(p, live);
    for (const d of f.doors) if ((d.a === rid || d.b === rid) && !this.doors.has(d.id)) this.#addDoor(d, live);
    if (live && !this.still) {
      // Tiles are set down one after another, spreading from the doorway.
      const from = this.lastDoor || { x: r.cx, y: r.cy };
      this.tween(1150, (k) => {
        for (const m of parts) {
          m.userData.list.forEach((o, i) => { const d = Math.min(0.62, Math.hypot(o.x - from.x, o.y - from.y) * 0.045); put(m, i, o, ease(Math.min(1, Math.max(0, (k - d) / 0.38))) || 0.0001); });
          m.instanceMatrix.needsUpdate = true;
        }
      });
    }
    this.#bake();
  }
  // Small things along the walls: torches, banners, rubble, old bones, moss.
  #dress(rid, floor, walls, hash, g, live) {
    const isFloor = (x, y) => this.f.tiles[key(x, y)] === rid, taken = new Set(this.f.props.map((p) => key(p.x, p.y))), at = {}, hung = [];
    for (const [d, ax] of [[this.f.doors, 0]]) for (const o of d) for (const c of o.cells) taken.add(key(c.x, c.y));
    const add = (type, x, y, h, r, k = 1) => (at[type] ||= []).push({ x, y, h, r, k });
    const far = (x, y, n) => hung.every((o) => Math.hypot(o.x - x, o.y - y) >= n);
    for (const [x, y] of walls) {
      const side = [[0, 1, 0], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]].find(([a, b]) => isFloor(x + a, y + b) && !taken.has(key(x + a, y + b)));
      if (!side || !far(x, y, 3.6)) continue;
      const [a, b, r] = side, n = hash(x, y, 5) % 10, type = n < 6 ? 'sconce' : n < 8 && this.theme !== 'cavern' ? 'banner' : null;
      if (!type) continue;
      hung.push({ x, y });
      const px = x + a * 0.5, py = y + b * 0.5;
      add(type, px, py, type === 'sconce' ? 0.42 : 0.66, r);
      if (type === 'sconce') { this.extras.push({ x: x + a * 0.8, y: y + b * 0.8, r: 2.9, k: 0.62, room: rid }); const f = this.#flame(wx(px + a * 0.14), 0.7, wz(py + b * 0.14), 0.3, this.pal.light, g); if (live && !this.still) { f.visible = false; this.tween(1100, (k) => { if (k === 1) f.visible = true; }); } }
    }
    for (const [x, y] of floor) {
      if (taken.has(key(x, y)) || hash(x, y, 7) % 100 > 26) continue;
      const w = N8.filter(([a, b]) => a && b && !isFloor(x + a, y) && !isFloor(x, y + b))[0] || N8.filter(([a, b]) => !(a && b) && !isFloor(x + a, y + b))[0];
      if (!w || !(this.f.tiles[key(x + w[0], y + w[1])] < 0)) continue;
      add(['rubble', 'tuft', 'bones', 'tuft', 'rubble'][hash(x, y, 8) % 5], x + w[0] * 0.31, y + w[1] * 0.31, 0.066, (hash(x, y, 9) % 63) / 10, 0.7 + (hash(x, y, 10) % 40) / 100);
    }
    for (const [type, list] of Object.entries(at)) cast(propSpec(type, this.theme), 1).then((geo) => {
      if (this.rooms.get(rid) !== g) return;
      const m = new THREE.InstancedMesh(geo, this.mat, list.length), q = new THREE.Matrix4();
      const set = (s) => { list.forEach((o, i) => m.setMatrixAt(i, q.makeRotationY(o.r).scale(new THREE.Vector3(1, 1, 1).multiplyScalar(o.k * s)).setPosition(wx(o.x), o.h, wz(o.y)))); m.instanceMatrix.needsUpdate = true; };
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
      if (live && !this.still) { set(0.0001); this.tween(300, (k) => set(Math.max(0.0001, ease(k))), 900); } else set(1);
      g.add(m);
    }, () => {});
  }
  #bake() {
    if (!this.f) return;
    const L = [...this.extras], B = [];
    for (const { p, used } of this.props.values()) {
      if (p.type === 'brazier') L.push({ x: p.x, y: p.y, r: 4.6, k: 0.95, room: p.room });
      if (p.type === 'shrine' && !used) L.push({ x: p.x, y: p.y, r: 3.2, k: 0.7, cool: 1, room: p.room });
      if (p.type === 'mushrooms') L.push({ x: p.x, y: p.y, r: 2.6, k: 0.5, cool: 1, room: p.room });
      if (p.type !== 'trap') B.push({ x: p.x, y: p.y, r: { brazier: 0.12, coffin: 0.3, barrel: 0.2, anvil: 0.16, mushrooms: 0.12, chest: 0.22 }[p.type] || 0.3 });
    }
    this.map.bake(this.f, this.rooms, L, B);
  }
  #addProp(p, live) {
    const g = new THREE.Group(), m = this.#piece(p.type, ((p.x * 31 + p.y * 17) % 3) / 3);
    g.add(m);
    g.position.set(wx(p.x), 0.07, wz(p.y));
    const r = this.f.rooms[p.room];
    // Turn things on the wall to face the room.
    if (['chest', 'shelf', 'anvil', 'statue', 'coffin'].includes(p.type)) g.rotation.y = p.y === r.y0 ? 0 : p.y === r.y1 ? Math.PI : p.x === r.x0 ? Math.PI / 2 : p.x === r.x1 ? -Math.PI / 2 : 0;
    const o = { p, g };
    if (p.type === 'chest') { o.lid = new THREE.Group(); o.lid.add(this.#piece('lid')); o.lid.position.set(0, 0.305, -0.2); g.add(o.lid); }
    if (p.type === 'brazier') { o.fire = this.#flame(0, 0.86, 0, 0.72, this.pal.light, g); this.lit.push(p); }
    if (p.type === 'shrine') { o.fire = this.#flame(0, 0.7, 0, 0.5, '#8fdcff', g); o.fire.children[1].visible = false; }
    this.scene.add(g);
    this.props.set(p.id, o);
    if (live && !this.still) { g.scale.setScalar(0.001); this.tween(320, (k) => g.scale.setScalar(Math.max(0.001, ease(k))), 700 + Math.random() * 250); }
  }
  setProp(id, st, live) {
    let o = this.props.get(id);
    const p = this.f?.props.find((q) => q.id === id);
    if (!p || !this.rooms.has(p.room)) return;
    if (p.type === 'trap') {
      if (st.seen && !st.gone && !o) this.#addProp(p, false);
      if (st.gone && o) { this.#toss(o.g); this.props.delete(id); }
      return;
    }
    if (!o) return;
    if (st.open && !o.open) { o.open = 1; o.g.add(this.#piece('gold')); this.tween(live ? 420 : 1, (k) => { o.lid.rotation.x = -1.9 * ease(k); }); if (live) this.spray(wx(p.x), 0.5, wz(p.y), '#ffd45a', 26, 2.4); }
    if (st.used && o.fire) { this.flames.delete(o.fire); o.g.remove(o.fire); o.fire = null; o.used = 1; this.#bake(); }
    if (st.gone) {
      this.grid.removeProp(p);
      this.lit = this.lit.filter((q) => q !== p);
      if (o.fire) this.flames.delete(o.fire);
      this.props.delete(id);
      this.#bake();
      if (live) { this.spray(wx(p.x), 0.4, wz(p.y), '#caa57a', 30, 3); this.tween(260, (k) => o.g.scale.setScalar(Math.max(0.001, 1 - k))).then(() => this.#toss(o.g)); } else this.#toss(o.g);
    }
  }
  #addDoor(d) {
    const g = new THREE.Group(), [a, b] = d.cells, leaves = [];
    for (const [i, c] of [a, b].entries()) {
      const piv = new THREE.Group(), m = this.#piece('door'), s = i ? 1 : -1;
      m.position.set(-s * 0.49, 0, 0);
      piv.add(m);
      if (d.horiz) { piv.position.set(wx(c.x), 0.07, wz(c.y) + s * 0.49); piv.rotation.y = -Math.PI / 2; } else piv.position.set(wx(c.x) + s * 0.49, 0.07, wz(c.y));
      piv.userData = { r0: piv.rotation.y, s: d.horiz ? -s : s };
      g.add(piv); leaves.push(piv);
      const post = this.#piece('post');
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
  addUnit(u, { live = false, at, hollow = false } = {}) {
    if (this.units.has(u.id)) return this.units.get(u.id);
    const g = new THREE.Group(), tilt = new THREE.Group();
    const def = BOSSES[u.kind] || MONSTERS[u.kind] || { look: u.look || 'robe', col: u.color, size: 1 };
    const spec = u.side === 'hero' ? heroSpec(u) : foeSpec(u.kind, this.theme), big = def.boss || (def.size || 1) > 1.4 ? 1.22 : 1;
    const mini = new THREE.Group(), mesh = new THREE.Mesh(ready(spec) || new THREE.BufferGeometry(), this.mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mini.add(mesh); tilt.add(mini);
    const flat = (r0, r1, a, color, y) => { const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48, 1, Math.PI / 2, a).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })); m.position.y = y; m.userData.own = 1; return m; };
    const team = u.side === 'hero' ? u.color : u.side === 'npc' ? '#d9c48f' : '#c2362b';
    const back = flat(0.45 * big, 0.525 * big, Math.PI * 2, '#0d0707', 0.012), hp = flat(0.462 * big, 0.513 * big, Math.PI * 2, '#fff', 0.018);
    if (u.side !== 'npc' && !hollow) g.add(back, hp);
    g.add(tilt);
    const p = at || u;
    g.position.set(wx(p.x), 0.07, wz(p.y));
    this.scene.add(g);
    const o = { u, g, tilt, mini, mesh, hp, back, big, h: (def.size || 1) * (u.side === 'hero' ? 1 : 1), team, x: p.x, y: p.y, moving: 0, ph: Math.random() * 6 };
    mini.rotation.y = u.side === 'foe' ? Math.PI : 0;
    this.units.set(u.id, o);
    this.syncUnit(u, true);
    // A figure still being cast joins the table when it is ready.
    const waits = !mesh.geometry.attributes.position;
    if (hollow) { g.visible = false; mesh.geometry = new THREE.BufferGeometry(); return o; } // resculpt() fills it in
    if (waits) { g.visible = false; cast(spec).then((q) => { mesh.geometry = q; }, () => {}).then(() => { g.visible = true; if (live && !this.still && this.units.get(u.id) === o && !o.moving) { this.tween(380, (k) => { o.tilt.position.y = 3 * (1 - k * k); }); } }); }
    if (live && !this.still && !waits) { g.position.y = 4; this.tween(420, (k) => { g.position.y = 0.07 + 4 * (1 - k * k); }, u.side === 'foe' ? 850 + Math.random() * 350 : Math.random() * 300); }
    return o;
  }
  removeUnit(id) {
    const o = this.units.get(id);
    if (!o) return;
    this.units.delete(id);
    this.scene.remove(o.g);
    o.g.traverse((m) => { if (m.userData.own) { m.geometry.dispose(); m.material.dispose(); } });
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
      if (ghost !== !!o.ghost) { o.ghost = ghost; o.mesh.material = ghost ? (this.ghostMat ||= lit(paintMat({ transparent: true, opacity: 0.4 }, 1.9), this.map)) : this.mat; }
    }
  }
  setHp(id, hp, max) {
    const o = this.units.get(id);
    if (!o || o.u.side === 'npc') return;
    const k = Math.max(0, Math.min(1, hp / (max || o.u.max)));
    o.hp.geometry.dispose();
    o.hp.geometry = new THREE.RingGeometry(0.462 * o.big, 0.513 * o.big, 48, 1, Math.PI / 2, Math.max(0.001, Math.PI * 2 * k)).rotateX(-Math.PI / 2);
    o.hp.visible = o.back.visible = o.u.side === 'foe' || k < 1; // unhurt heroes need no gauge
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
  // A soft lamp in front of the figure being made; null puts it out.
  lamp(at) { const l = this.flash; l.intensity = at ? 2.6 : 0; if (at) { l.color.set('#ffe0c0'); l.position.set(wx(at.x) + 0.55, 1.05, wz(at.y) + 1.5); } }
  blast(cells, type) {
    const color = TYPE_COLORS[type] || '#fff', c0 = cells[0] ? cells.reduce((s, c) => [s[0] + c[0] / cells.length, s[1] + c[1] / cells.length], [0, 0]) : [0, 0];
    const l = this.flash;
    l.color.set(color); l.position.set(wx(c0[0]), 1.2, wz(c0[1]));
    for (const [x, y] of cells) setTimeout(() => this.spray(wx(x), 0.15, wz(y), color, 5, 2.8), Math.hypot(x - c0[0], y - c0[1]) * 45);
    this.marks.area.set(cells, color);
    return this.tween(520, (k) => { l.intensity = 45 * (1 - k); this.marks.area.mat.opacity = 0.9 * (1 - k); }).then(() => { this.marks.area.set([]); this.marks.area.mat.opacity = this.marks.area.o; });
  }
  ping(x, y, color) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }));
    m.userData.own = 1;
    m.position.set(wx(x), 0.14, wz(y));
    this.scene.add(m);
    return this.tween(1500, (k) => { m.scale.setScalar(0.5 + ((k * 3) % 1) * 1.6); m.material.opacity = 1 - ((k * 3) % 1); }).then(() => this.#toss(m));
  }

  // The creator's close-up: a quick rough cast first, then the finely sculpted one.
  async resculpt(id, hero) {
    const o = this.units.get(id), fine = heroSpec(hero, FINE);
    if (!o || o.want === JSON.stringify(fine)) return;
    const mine = (o.want = JSON.stringify(fine)), old = o.fine, on = () => this.units.get(id) === o && o.want === mine;
    const show = (g) => { o.mesh.geometry = g; o.g.visible = true; };
    if (!ready(fine)) { const g = await cast(heroSpec(hero, 0.024)).catch(() => null); if (!on()) return; if (g) show(g); if (!this.still) this.tween(240, (k) => { const s = 1 + Math.sin(k * Math.PI) * 0.05; o.mini.scale.set(2 - s, s, 2 - s); }); }
    const g = await cast(fine).catch(() => null);
    if (!on()) { if (this.units.get(id)?.fine !== fine) melt(fine); return; }
    if (g) show(g);
    o.fine = fine;
    if (old) melt(old);
  }
  // A framed picture of a figure, as an image address. Drawn once and kept.
  portrait(u) {
    const spec = u.side === 'hero' ? heroSpec(u) : foeSpec(u.kind, 'crypt'), k = JSON.stringify(spec);
    this.faces ||= new Map();
    if (!this.faces.has(k)) {
      const o = { url: '' };
      this.faces.set(k, o);
      cast(spec, 1).then((g) => { (this.sitters ||= []).push({ g, o, color: u.side === 'hero' ? u.color : '#a83a2a' }); }, () => {});
    }
    return this.faces.get(k).url;
  }
  #sit() {
    const s = this.sitters?.shift();
    if (!s) return;
    const S = (this.salon ||= (() => {
      const scene = new THREE.Scene(), mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.plain), cam = new THREE.PerspectiveCamera(22, 1, 0.05, 20);
      scene.environment = this.env; scene.environmentIntensity = 0.75; scene.background = new THREE.Color();
      for (const [c, k, x, y, z] of [['#ffe8cc', 3.1, -2, 3, 4], ['#8fb0ff', 2, 3, 2, -3], ['#ffb070', 1, -3, 0.5, -2]]) { const l = new THREE.DirectionalLight(c, k); l.position.set(x, y, z); scene.add(l); }
      scene.add(mesh);
      return { scene, mesh, cam };
    })());
    S.mesh.geometry = s.g;
    s.g.computeBoundingBox();
    const b = s.g.boundingBox, tall = b.max.y - b.min.y, f = s.g.userData.face, at = f ? new THREE.Vector3(f[0], f[1] - 0.02, f[2]) : new THREE.Vector3(0, b.min.y + tall * 0.56, 0), d = f ? Math.max(1.55, (f[1] - 0.07) * 1.95) : Math.max(tall, 0.7) * 3.2;
    S.scene.background.set(s.color).multiplyScalar(0.16);
    S.cam.position.set(at.x + d * 0.3, at.y + d * 0.14, at.z + d * 0.94); S.cam.lookAt(at);
    const n = 192, px = this.post.snap(S.scene, S.cam, n), c = document.createElement('canvas'), x = c.getContext('2d'), im = x.createImageData(n, n);
    c.width = c.height = n;
    for (let y = 0; y < n; y++) im.data.set(px.subarray((n - 1 - y) * n * 4, (n - y) * n * 4), y * n * 4);
    x.putImageData(im, 0, 0);
    c.toBlob((q) => { if (q) { s.o.url = URL.createObjectURL(q); this.onportrait?.(); } });
  }

  // ---- camera and picking -----------------------------------------------------------------------
  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.#fit();
    this.cam.aspect = w / h;
    this.cam.fov = w < h ? 50 : 38;
    this.cam.updateProjectionMatrix();
    this.dice.size(w, h);
    this.inset(this.in);
  }
  // How much to draw: sharpness, smoothing and effects for the current quality step.
  #fit() {
    const st = this.q?.step || 0, r = [Math.min(devicePixelRatio || 1, this.w < 700 ? 2 : 1.75), 1, 0.75, 0.75, 0.5][st];
    this.gl.setPixelRatio(r); this.gl.setSize(this.w, this.h, false);
    if (st < 4) this.post.size(Math.round(this.w * r), Math.round(this.h * r), st < 2 ? 4 : 0);
  }
  // Panels cover part of the screen: centre the view on what is left.
  inset(o = { l: 0, r: 0, t: 0, b: 0 }) {
    this.in = o;
    this.cam.setViewOffset(this.w, this.h, (o.r - o.l) / 2, (o.b - o.t) / 2, this.w, this.h);
    this.dice.cx = (this.w - o.r + o.l) / 2;
    this.post.out.uniforms.c0.value.set(this.dice.cx / this.w, 1 - (this.h - o.b + o.t) / 2 / this.h);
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
    this.#fit();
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
    for (const p of ['x', 'z', 'yaw', 'pitch', 'd', 'h']) v[p] = lerp(v[p], g[p], k);
    const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
    this.cam.position.set(v.x + Math.sin(v.yaw) * cp * v.d, v.h - 0.2 + sp * v.d, v.z + Math.cos(v.yaw) * cp * v.d);
    this.cam.lookAt(v.x, v.h, v.z);
    this.key.position.set(v.x - 10, 19, v.z + 8);
    this.key.target.position.set(v.x, 0, v.z);
    this.back.position.set(v.x + 8, 9, v.z - 12); this.back.target.position.copy(this.key.target.position);
    const fl = (s) => (this.still ? 1 : 0.86 + Math.sin(T * 9 + s) * 0.06 + Math.sin(T * 23 + s * 2) * 0.05);
    this.candles.forEach((c, i) => { if (c.l) c.l.intensity = c.base * fl(i * 2); });
    this.map.u.uFire.value = 1.25 * fl(1);
    for (const f of this.flames || []) { const s = fl(f.userData.flame); f.scale.set(2 - s, s, 1); }
    const near = [...(this.lit || [])].sort((a, b) => Math.hypot(wx(a.x) - v.x, wz(a.y) - v.z) - Math.hypot(wx(b.x) - v.x, wz(b.y) - v.z));
    this.fires.forEach((l, i) => { const p = near[i]; if (!p) { l.intensity = 0; return; } l.color.set(this.pal.light); l.position.set(wx(p.x), 1.15, wz(p.y)); l.intensity = 4 * fl(i * 3.1); });
    if (this.marks.tele.m.count) this.marks.tele.mat.opacity = 0.62 + Math.sin(T * 5) * 0.25;
    if (this.sel && this.units.has(this.sel)) {
      const o = this.units.get(this.sel);
      this.ringM ||= (() => { const m = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.61, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, toneMapped: false, depthWrite: false })); this.scene.add(m); return m; })();
      this.ringM.visible = true; this.ringM.position.set(o.g.position.x, 0.095, o.g.position.z); this.ringM.scale.setScalar(o.big * (1 + Math.sin(T * 4) * 0.03));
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
    this.#sit();
    if ((this.q?.step || 0) < 4) this.post.render(this.scene, this.cam); else { this.gl.setRenderTarget(null); this.gl.clear(); this.gl.render(this.scene, this.cam); }
    if (this.dice.busy) { this.dice.update(dt); if ((this.q?.step || 0) < 4) this.post.over(this.dice.scene, this.dice.cam); else { this.gl.clearDepth(); this.gl.render(this.dice.scene, this.dice.cam); } }
  }
}
