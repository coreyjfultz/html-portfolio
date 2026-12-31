// The table: dungeon tiles, minis, light, effects and the camera. It knows nothing about rules;
// app.js tells it what to show.
import * as THREE from '../vendor/three.module.min.js';
import { MONSTERS, BOSSES, LIGHTS, palette } from './data.js';
import { PEOPLE } from './encounters.js';
import { genFloor, Grid, W, H, key, N4, N8, BARE, GRASS, DIRT, BRIDGE, POOL } from './map.js';
import { Dice } from './dice.js';
import { paintMat, studio } from './paint.js';
import { cast, ready, melt, FINE, heroSpec, foeSpec, propSpec } from './forge.js';
import { tiles, ground, turf, under, trim, house, fluid, HUE, SOFT, Outline, LightMap, lit, tabletop } from './terrain.js';
import { noise } from './sculpt.js';
import { Post } from './post.js';

const OX = W / 2 - 0.5, OY = H / 2 - 0.5;
export const wx = (x) => x - OX, wz = (y) => y - OY;
const ease = (t) => 1 - (1 - t) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;
const shade = (p) => (p.v !== undefined ? p.v / 3 : ((p.x * 31 + p.y * 17) % 3) / 3); // which variety of a thing this is
const PLANTS = ['tree', 'bush', 'toadstool']; // drawn together, not one by one
const TALL = { shelf: 1.1, statue: 1.3, rack: 0.9, cage: 1.3, door: 1, stairs: 0.9, exit: 1.7, board: 1.1, well: 1.1, fountain: 1.3, oracle: 1.2, cocoon: 1.3, forge: 1.2, altar: 0.8 };
// Things that stand with their back to a wall, and things that shed light: reach, strength, 1 for the cool kind.
const FACING = ['chest', 'shelf', 'anvil', 'statue', 'coffin', 'oracle', 'altar', 'rack', 'hearth', 'forge', 'stairs', 'bed', 'cage', 'counter', 'grave', 'lever', 'exit', 'board'];
const SHINE = { brazier: [4.6, 0.95], shrine: [3.2, 0.7, 1], mushrooms: [2.6, 0.5, 1], lamp: [3.9, 0.95], hearth: [4.6, 1], forge: [4, 1], camp: [3, 0.6], candles: [2.8, 0.6], altar: [2.6, 0.5], oracle: [3, 0.7, 1], stairs: [3.4, 0.8], stall: [2.6, 0.5], cauldron: [2, 0.5], fountain: [2.2, 0.25, 1], key: [1.5, 0.6] };
const FIRES = { brazier: [0, 0.86, 0, 0.72], hearth: [0, 0.3, 0.02, 0.62], forge: [0, 0.72, 0.05, 0.6], camp: [0, 0.2, 0, 0.42], cauldron: [0, 0.12, 0.05, 0.3], lamp: [0, 1.4, 0, 0.62], stall: [0.7, 0.84, 0.36, 0.3] };
const FOOT = { brazier: 0.12, coffin: 0.3, barrel: 0.2, anvil: 0.16, mushrooms: 0.12, chest: 0.22, lamp: 0.06, candles: 0.1, tree: 0.1, urn: 0.14, powder: 0.16, rack: 0.2, bush: 0.2 };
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
let starTex;
const star = () => {
  if (starTex) return starTex;
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = 64;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g;
  x.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, r = i % 2 ? 6 : 31; x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } x.fill(); x.beginPath(); x.arc(32, 32, 12, 0, 7); x.fill();
  return (starTex = new THREE.CanvasTexture(c));
};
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
      reach: new Outline(this.scene, '#8fe4ff', 0.098), range: new Outline(this.scene, '#f3dca6', 0.092, 0.6), tele: new Marks(this.scene, tile, '#ff4a36', 0.6, 0.09),
      area: new Marks(this.scene, tile, '#ffb03a', 0.62, 0.1), path: new Marks(this.scene, dot, '#ffffff', 0.95, 0.105), end: new Marks(this.scene, spot, '#ffffff', 0.95, 0.11), foes: new Marks(this.scene, spot, '#ff5a45', 0.95, 0.112, 1.55), ally: new Marks(this.scene, spot, '#8dffb0', 0.95, 0.112, 1.55),
    };
    this.glow = glowTex();
    this.clock = { value: 0 };
    this.#sparks();
    this.#motes();
    this.resize();
  }

  // ---- furniture ----------------------------------------------------------------------------
  #table() {
    this.scene.add(tabletop());
    const put = (type, v, x, z, r, k) => { const m = new THREE.Mesh(new THREE.BufferGeometry(), this.plain); m.position.set(x, -0.42, z); m.rotation.y = r; m.scale.setScalar(k); m.castShadow = m.receiveShadow = true; m.visible = false; this.scene.add(m); cast(propSpec(type, 'crypt', v, 0.04), 2).then((g) => { m.geometry = g; m.visible = true; }, () => {}); };
    put('mug', 0, 32, -14.5, 0.6, 2.3); put('tome', 0, -32.5, 2, 0.35, 2.4); put('screen', 0, 0, -23.5, 0, 2.6); put('coins', 0, 31.5, 6, 0.4, 1.7); put('coins', 0, -30.5, 14, 2, 1.4); put('mug', 0, -33, -9, 2.6, 2.2); put('tome', 0, 32, 17, -0.5, 2);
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
    this.candles = [[-31, -15, 0.7], [30.5, -8, 0.2], [-31.5, 9, 0.35], [30, 12.5, 0.9]].map(([x, z, v], i) => {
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
  // Dust in the lamplight, embers over lava, fireflies in the woods.
  #motes() {
    const n = 90, p = new Float32Array(n * 3), g = new THREE.BufferGeometry();
    for (let i = 0; i < n; i++) { p[i * 3] = Math.random(); p[i * 3 + 1] = Math.random(); p[i * 3 + 2] = Math.random(); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const u = { uT: this.clock, uC: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color() }, uK: { value: 0 }, uH: { value: 600 }, uRise: { value: 0 } };
    this.mote = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uT, uH, uRise; uniform vec3 uC; varying float vA; void main() { vec3 r = position; float s = r.x * 40.0;
        vec3 q = vec3(r.x * 20.0 + sin(uT * 0.23 + s) * 0.9, r.y * 2.6, r.z * 20.0 + cos(uT * 0.19 + s * 1.7) * 0.9); q.y = 0.2 + mod(q.y + uT * uRise * (0.4 + r.x), 2.6);
        q.xz = mod(q.xz - uC.xz + 10.0, 20.0) - 10.0 + uC.xz; vA = (0.35 + 0.65 * max(0.0, sin(uT * (0.7 + r.z) + s * 3.0))) * smoothstep(10.0, 6.0, length(q.xz - uC.xz)) * smoothstep(2.8, 2.0, q.y);
        vec4 m = viewMatrix * vec4(q, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = uH * (0.045 + 0.035 * r.y) / -m.z; }`,
      fragmentShader: 'uniform vec3 uCol; uniform float uK; varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(uCol * uK, vA * pow(max(0.0, 1.0 - d), 2.2)); }' }));
    this.mote.frustumCulled = false; this.mote.renderOrder = 4; this.mote.visible = false;
    this.scene.add(this.mote);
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
    this.pal = palette(theme);
    { const L = LIGHTS[theme] || LIGHTS.crypt; this.key.color.set(L.sun); this.key.intensity = L.k; this.hemi.color.set(L.sky); this.hemi.groundColor.set(L.ground); this.hemi.intensity = L.h; const out = ['town', 'wilds'].includes(theme); this.scene.background.set(out ? '#14131c' : '#0b0706'); this.scene.fog.color.copy(this.scene.background); }
    { const [c, k, up] = { crypt: ['#ffd9a0', 0.5, 0.02], cavern: ['#7ff0d8', 1.6, 0.05], keep: ['#ffd9a0', 0.5, 0.02], forge: ['#ff7a2a', 2.2, 0.35], temple: ['#c8a0ff', 1.3, 0.06], wilds: ['#e6ff8a', 2, 0.03], town: ['#ffd08a', 0.9, 0.03] }[theme] || ['#ffd9a0', 0.5, 0.02], m = this.mote.material.uniforms; m.uCol.value.set(c); m.uK.value = k; m.uRise.value = up; this.mote.visible = !this.still; }
    this.theme = theme;
    this.map.u.uWarm.value.set(this.pal.light);
    this.map.u.uCool.value.set(['cavern', 'wilds'].includes(theme) ? '#5fe0c0' : '#7fd0ff');
    this.walled = new Set();
    this.lit = [];
    this.extras = [];
    if (theme === 'town') for (const x of this.f.rooms) for (const [who] of x.npcs || []) cast(heroSpec(PEOPLE[who].body), x.id ? 2 : 0).catch(() => {});
    this.warm(theme, 2);
    for (const p of this.f.props) cast(propSpec(p.type, theme, shade(p)), p.room === this.f.start ? 1 : 3).catch(() => {});
  }
  // Sculpt what a place of this kind always needs, before anybody gets there.
  warm(theme, pri) {
    for (const t of ['door', 'post', 'chest', 'lid', 'brazier', 'rubble', 'bones', 'tuft', 'sconce', 'banner', 'tree', 'bush', 'toadstool'].filter((t) => ['town', 'wilds'].includes(theme) ? !['sconce', 'banner', 'bones'].includes(t) && t !== 'toadstool' : theme === 'cavern' ? !['tree', 'bush'].includes(t) : !PLANTS.includes(t))) cast(propSpec(t, theme), pri).catch(() => {});
  }
  clear() {
    for (const g of this.rooms.values()) this.#toss(g);
    for (const id of [...this.units.keys()]) this.removeUnit(id);
    for (const p of this.props.values()) this.#toss(p.g);
    for (const d of this.doors.values()) this.#toss(d.g);
    for (const f of [...(this.flames || [])]) if (!this.candles.some((c) => c.f === f)) { f.parent?.remove(f); this.flames.delete(f); }
    for (const o of (this.homes || new Map()).values()) for (const m of [o.body, o.roof]) this.scene.remove(m);
    this.homes = new Map(); this.plants = new Map(); for (const p of this.puffs || []) { p.life = 0; p.m.visible = false; }
    this.mote.visible = false;
    this.rooms.clear(); this.props.clear(); this.doors.clear();
    for (const m of Object.values(this.marks)) m.set([]);
    this.f = null; this.lit = []; this.extras = [];
  }
  // Cast geometry is shared and kept; only one-off shapes and instance buffers are released.
  #toss(g) { g.parent?.remove(g); g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.userData.turf) o.geometry.dispose(); else if (o.userData.own) { o.geometry.dispose(); o.material.dispose?.(); } }); }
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
        if (f.houses.some((h) => nx >= h.x && nx < h.x + h.w && ny >= h.y && ny < h.y + h.h)) continue; // houses bring their own walls
        this.walled.add(k); walls.push([nx, ny]);
      }
    }
    const set = tiles(this.theme), t = new THREE.Matrix4(), c = new THREE.Color(), parts = [];
    const hash = (x, y, n) => ((x * 73856093) ^ (y * 19349663) ^ (n * 83492791) ^ (this.f.seed * 2654435)) >>> 0;
    const put = (m, i, o, q = 1) => { t.makeRotationY(o.r).scale(new THREE.Vector3(q, q, q)).setPosition(wx(o.x), (1 - q) * 3.2, wz(o.y)); m.setMatrixAt(i, t); };
    // Big rooms are cut into blocks, so that what is off screen costs nothing.
    const lay = (cuts, list, tint, flat = false) => cuts.forEach((geo, n) => {
      const packs = new Map();
      for (const [x, y, q] of list) if (hash(x, y, 1) % cuts.length === n) { const k = list.length > 220 ? Math.floor(x / 11) * 99 + Math.floor(y / 9) : 0; (packs.get(k) || packs.set(k, []).get(k)).push({ x, y, r: q ?? (hash(x, y, 2) % 4) * (Math.PI / 2) }); }
      for (const mine of packs.values()) {
        const m = new THREE.InstancedMesh(geo, this.stoneMat, mine.length);
        mine.forEach((o, i) => { put(m, i, o); const v = (hash(o.x, o.y, 3) % 97) / 97; m.setColorAt(i, c.set(tint(v, o)).multiplyScalar(0.9 + v * 0.22)); });
        m.castShadow = !flat; m.receiveShadow = true; m.computeBoundingSphere(); m.boundingSphere.radius += 2; m.userData.list = mine;
        g.add(m); parts.push(m);
      }
    });
    // In a cavern the floor is bare earth with rock showing through.
    const cave = this.theme === 'cavern', mat = (x, y) => { const k = key(x, y); return !(f.tiles[k] >= 0) || x < 0 || x >= W ? -1 : f.mat[k] === BARE && cave ? (noise(x * 0.42 + 3, 2, y * 0.42 + f.seed % 50) > 0.46 ? DIRT : BARE) : f.mat[k]; };
    const wet = tiles_.filter(([x, y]) => mat(x, y) === POOL || mat(x, y) === BRIDGE), spans = new Map();
    // Which way each bridge runs: east to west when the water passes north and south of it.
    for (const [x, y] of wet) if (mat(x, y) === BRIDGE && !spans.has(key(x, y))) { const all = [[x, y]], o = { ns: 0 }; spans.set(key(x, y), o); for (const [a, b] of all) for (const [dx, dy] of N4) { const m = mat(a + dx, b + dy), k = key(a + dx, b + dy); if (m === POOL) o.ns += dy ? 1 : -1; if (m === BRIDGE && !spans.has(k)) { spans.set(k, o); all.push([a + dx, b + dy]); } } }
    const across = (x, y) => (spans.get(key(x, y))?.ns || 0) >= 0, kinds = new Map(), needs = (m, c) => (kinds.get(m) || kinds.set(m, []).get(m)).push(c);
    for (const [x, y] of tiles_) {
      const m = mat(x, y);
      if (m === BRIDGE) needs(m, [x, y, across(x, y) ? 0 : Math.PI / 2]); else if (m === 3) needs(m, [x, y, 0]); else if (m === POOL) needs(m, [x, y]);
      else { const seen = new Set(); for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) seen.add(under(mat, x + i * 0.23, y + j * 0.23)); for (const q of seen) if (!SOFT.includes(q)) needs(q, [x, y]); }
    }
    const hues = { ...HUE, ...(cave ? { [DIRT]: ['#5f5647', '#514a3f', '#5c6650'] } : {}), ...(this.theme === 'forge' ? { [POOL]: ['#3a201a', '#3a201a', '#3a201a'] } : {}) };
    for (const [m, list] of kinds) lay(m === BARE ? set.floor : ground(m), list, (v) => (m === BARE ? this.pal.floor : hues[m])[Math.floor(v * 3)], true);
    const soft = [];
    { const packs = new Map(); for (const c_ of tiles_) { const k = tiles_.length > 220 ? Math.floor(c_[0] / 14) * 99 + Math.floor(c_[1] / 12) : 0; (packs.get(k) || packs.set(k, []).get(k)).push(c_); } for (const cs of packs.values()) { const q = turf(cs, mat, hues); if (!q) continue; const m = new THREE.Mesh(q, this.stoneMat); m.receiveShadow = true; m.userData.turf = 1; g.add(m); soft.push(m); } }
    if (wet.length) g.add(fluid(this.theme, wet, this.map, this.clock));
    this.#banks(tiles_, wet, mat, across, hash, g);
    if (rid === 0) for (const h of f.houses) this.#house(h);
    const capCol = c.clone().set(this.pal.wall).lerp(new THREE.Color(this.pal.cap), 0.2).getStyle();
    lay(set.wall, walls, () => capCol);
    this.#dress(rid, tiles_, walls, hash, g, live);
    this.scene.add(g);
    this.rooms.set(rid, g);
    for (const p of f.props) if (p.room === rid && p.type !== 'trap' && !PLANTS.includes(p.type)) this.#addProp(p, live);
    if (r.house !== undefined) this.#lift(r.house, live);
    for (const d of f.doors) if ((d.a === rid || d.b === rid) && !this.doors.has(d.id)) this.#addDoor(d, live);
    if (live && !this.still) {
      // Tiles are set down one after another, spreading from the doorway.
      const from = this.lastDoor || { x: r.cx, y: r.cy };
      this.tween(1150, (k) => {
        for (const m of soft) m.position.y = -0.5 * (1 - ease(Math.min(1, k * 1.3)));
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
    const add = (type, x, y, h, r, k = 1, v = 0, id) => (at[type + '|' + v] ||= []).push({ x, y, h, r, k, id });
    const far = (x, y, n) => hung.every((o) => Math.hypot(o.x - x, o.y - y) >= n);
    if (!['town', 'wilds'].includes(this.theme)) for (const [x, y] of walls) {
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
      if (taken.has(key(x, y)) || this.f.mat[key(x, y)] >= 3 || hash(x, y, 7) % 100 > 26) continue;
      const w = N8.filter(([a, b]) => a && b && !isFloor(x + a, y) && !isFloor(x, y + b))[0] || N8.filter(([a, b]) => !(a && b) && !isFloor(x + a, y + b))[0];
      if (!w || !(this.f.tiles[key(x + w[0], y + w[1])] < 0)) continue;
      add(['rubble', 'tuft', 'bones', 'tuft', 'rubble'][hash(x, y, 8) % 5], x + w[0] * 0.31, y + w[1] * 0.31, 0.066, (hash(x, y, 9) % 63) / 10, 0.7 + (hash(x, y, 10) % 40) / 100);
    }
    const wild = this.theme === 'wilds', open = (x, y) => this.f.tiles[key(x, y)] >= 0;
    // Woods: the rocks round a clearing grow trees, kept low where they would hide the ground behind them.
    if (wild) for (const [x, y] of walls) { const n = hash(x, y, 6) % 100, low = open(x, y - 1) || open(x, y - 2); if (n < (low ? 55 : 80)) add(low ? 'bush' : 'tree', x + ((n % 7) - 3) * 0.05, y + ((n % 5) - 2) * 0.05, low ? 0.34 : 0.22, n * 0.7, low ? 0.95 : 1.05 + (n % 9) * 0.05, n % 3); }
    // Caverns: toadstools as tall as houses crowd the walls and light them from below.
    if (this.theme === 'cavern') for (const [x, y] of walls) { const n = hash(x, y, 6) % 100, low = open(x, y - 1) || open(x, y - 2); if (n >= (low ? 5 : 22) || !far(x, y, 1.4)) continue; hung.push({ x, y }); add('toadstool', x, y, low ? 0.2 : 0.3, n, low ? 0.6 : 1.1 + (n % 7) * 0.09, n % 3); const s = [[0, 1], [1, 0], [-1, 0], [0, -1]].find(([a, b]) => isFloor(x + a, y + b)); if (s) this.extras.push({ x: x + s[0] * 0.8, y: y + s[1] * 0.8, r: 2.8, k: 0.5, cool: 1, room: rid }); }
    for (const p of this.f.props) if (p.room === rid && PLANTS.includes(p.type)) { const n = hash(p.x, p.y, 6) % 100; add(p.type, p.x, p.y, 0.05, n * 0.7, 0.9 + (n % 9) * 0.035, n % 3, p.id); }
    for (const [name, list] of Object.entries(at)) { const [type, v] = name.split('|'); cast(propSpec(type, this.theme, (+v || 0) / 3), 1).then((geo) => {
      if (this.rooms.get(rid) !== g) return;
      const m = new THREE.InstancedMesh(geo, this.mat, list.length), q = new THREE.Matrix4();
      const set = (s) => { list.forEach((o, i) => m.setMatrixAt(i, q.makeRotationY(o.r).scale(new THREE.Vector3(1, 1, 1).multiplyScalar(o.k * s)).setPosition(wx(o.x), o.h, wz(o.y)))); m.instanceMatrix.needsUpdate = true; };
      set(1); m.castShadow = m.receiveShadow = true; m.computeBoundingSphere();
      list.forEach((o, i) => { if (o.id) { if (this.grid.gone.has(key(o.x, o.y))) m.setMatrixAt(i, q.makeScale(0, 0, 0)); this.plants.set(o.id, { m, i }); } });
      if (live && !this.still) { set(0.0001); this.tween(300, (k) => set(Math.max(0.0001, ease(k))), 900); } 
      g.add(m);
    }, () => {}); }
  }
  // Stones along the water, handrails on the bridges, grass and flowers on the turf.
  #banks(floor, wet, mat, across, hash, g) {
    const put = (kind, list, tint) => {
      const packs = new Map();
      for (const o of list) { const k = list.length > 300 ? Math.floor(o.x / 14) * 99 + Math.floor(o.y / 12) : 0; (packs.get(k) || packs.set(k, []).get(k)).push(o); }
      for (const mine of packs.values()) {
        const m = new THREE.InstancedMesh(trim(kind), this.stoneMat, mine.length), t = new THREE.Matrix4(), c = new THREE.Color();
        mine.forEach((o, i) => { m.setMatrixAt(i, t.makeRotationY(o.r).scale(new THREE.Vector3(o.k || 1, o.k || 1, o.k || 1)).setPosition(wx(o.x), o.h ?? 0.06, wz(o.y))); m.setColorAt(i, c.set(tint(o))); });
        m.receiveShadow = true; m.castShadow = kind === 'rail'; m.computeBoundingSphere(); g.add(m);
      }
    };
    const banks = [], rails = [], blades = [], flowers = [];
    for (const [x, y] of wet) for (const [dx, dy] of N4) {
      const k = key(x + dx, y + dy), t = this.f.tiles[k], m = this.f.mat[k];
      if (!(t >= 0)) continue;
      if (mat(x, y) === POOL && m !== POOL && m !== BRIDGE && this.theme !== 'crypt') banks.push({ x: x + dx * 0.47, y: y + dy * 0.47, r: dx ? Math.PI / 2 : 0, h: 0 });
      if (mat(x, y) === BRIDGE && m === POOL && !!dy === across(x, y)) rails.push({ x: x + dx * 0.44, y: y + dy * 0.44, r: dx ? Math.PI / 2 : 0, h: 0.05 });
    }
    const stones = [];
    for (const [x, y] of floor) for (let i = 0; i < 7; i++) {
      const a = hash(x, y, 21 + i), o = { x: x + ((a % 97) / 97 - 0.5) * 0.98, y: y + ((a % 89) / 89 - 0.5) * 0.98, r: a % 7, v: a % 5 };
      if ([POOL, BRIDGE, 3].includes(mat(x, y))) continue;
      const m = under(mat, o.x, o.y);
      if (m === GRASS) { if (a % 47 === 0) flowers.push({ ...o, v: a % 4 }); else blades.push({ ...o, k: 0.75 + (a % 13) / 16 }); } else if (m === DIRT && i < 3) stones.push({ ...o, k: 0.7 + (a % 11) / 12 });
    }
    if (stones.length) put('pebble', stones, (o) => [this.pal.wall, this.pal.cap, '#8a7a62', '#75685a', '#9a8a70'][o.v]);
    if (banks.length) put('bank', banks, () => this.pal.cap);
    if (rails.length) put('rail', rails, () => '#8a6038');
    if (blades.length) put('blade', blades, (o) => ['#778c45', '#6a803e', '#87944d', '#98954f', '#5f773a'][o.v]);
    if (flowers.length) put('flower', flowers, (o) => ['#f4e2a0', '#e88a6a', '#e8e4f4', '#d8a0d8'][o.v]);
  }
  #house(h) {
    const q = house(h), o = { h, body: new THREE.Mesh(q.body, this.stoneMat), roof: new THREE.Mesh(q.roof, this.stoneMat), smoke: q.smoke, top: q.top };
    for (const m of [o.body, o.roof]) { m.position.set(wx(h.x + (h.w - 1) / 2), 0, wz(h.y + (h.h - 1) / 2)); m.castShadow = m.receiveShadow = true; m.geometry.computeBoundingSphere(); this.scene.add(m); }
    this.homes.set(h.id, o);
  }
  // Someone went in: take the roof off and cut the walls down so everyone can see.
  #lift(id, live) {
    const o = this.homes.get(id);
    if (!o || o.open) return;
    o.open = 1;
    // A lean-to against the wall loses its roof as well, or it would hide this room.
    for (const q of this.homes.values()) if (q !== o && q.h.low && q.h.x < o.h.x + o.h.w && q.h.x + q.h.w > o.h.x && q.h.y < o.h.y + o.h.h && q.h.y + q.h.h > o.h.y) this.#lift(q.h.id, live);
    const low = o.h.low ? 0.75 : 0.62;
    if (!live || this.still) { o.roof.visible = false; o.body.scale.y = low; return; }
    this.tween(900, (k) => { const e = k * k; o.roof.position.y = e * 7; o.roof.rotation.z = e * 0.25; o.roof.scale.setScalar(1 - 0.7 * e); o.body.scale.y = 1 - (1 - low) * ease(k); if (k === 1) o.roof.visible = false; });
  }
  #bake() {
    if (!this.f) return;
    const L = [...this.extras], B = [];
    for (const { p, used } of this.props.values()) {
      const s = SHINE[p.type], cx = p.x + ((p.w || 1) - 1) / 2, cy = p.y + ((p.h || 1) - 1) / 2;
      if (s && !(p.type === 'shrine' && used)) L.push({ x: cx, y: cy, r: s[0], k: s[1], cool: s[2], room: p.room });
      if (!p.soft) for (let i = 0; i < (p.w || 1); i++) B.push({ x: p.x + i, y: cy, r: (FOOT[p.type] || 0.3) * (p.h || 1) });
    }
    for (const p of this.f.props) if (PLANTS.includes(p.type) && this.rooms.has(p.room)) B.push({ x: p.x, y: p.y, r: FOOT[p.type] });
    this.map.bake(this.f, this.rooms, L, B);
  }
  #addProp(p, live) {
    const g = new THREE.Group(), m = this.#piece(p.type, shade(p));
    g.add(m);
    if (p.type === 'fountain' && p.w) m.scale.setScalar(2.1);
    g.position.set(wx(p.x + ((p.w || 1) - 1) / 2), 0.07, wz(p.y + ((p.h || 1) - 1) / 2));
    const wall = (x, y) => !(this.f.tiles[key(p.x + x, p.y + y)] >= 0);
    // Turn things on the wall to face the room.
    if (FACING.includes(p.type) && !(p.w > 1)) g.rotation.y = wall(0, -1) ? 0 : wall(-1, 0) ? Math.PI / 2 : wall(1, 0) ? -Math.PI / 2 : wall(0, 1) ? Math.PI : 0;
    else if (['barrel', 'crate', 'log', 'boulder', 'cart', 'table', 'mushrooms'].includes(p.type) && this.theme !== 'town') g.rotation.y = ((p.x * 13 + p.y * 7) % 8) * 0.785;
    const o = { p, g };
    if (p.type === 'chest') { o.lid = new THREE.Group(); o.lid.add(this.#piece('lid')); o.lid.position.set(0, 0.305, -0.2); g.add(o.lid); }
    if (FIRES[p.type]) { const [a, b, c, k] = FIRES[p.type]; o.fire = this.#flame(a, b, c, k, this.pal.light, g); if (!['cauldron', 'stall', 'lamp'].includes(p.type)) this.lit.push(p); if (['lamp', 'stall'].includes(p.type)) o.fire.children[1].visible = false; }
    if (p.type === 'lever') { o.arm = new THREE.Group(); o.arm.add(this.#piece('arm')); o.arm.position.y = 0.28; o.arm.rotation.x = -0.7; g.add(o.arm); }
    if (p.type === 'exit') m.position.set(0, 0, -0.32);
    if (p.type === 'shrine') { o.fire = this.#flame(0, 0.7, 0, 0.5, '#8fdcff', g); o.fire.children[1].visible = false; }
    this.scene.add(g);
    this.props.set(p.id, o);
    if (live && !this.still) { g.scale.setScalar(0.001); this.tween(320, (k) => g.scale.setScalar(Math.max(0.001, ease(k))), 700 + Math.random() * 250); }
  }
  setProp(id, st, live) {
    let o = this.props.get(id);
    const p = this.f?.props.find((q) => q.id === id);
    if (!p) { this.setDoor(id, st, live); return; }
    if (!this.rooms.has(p.room)) return;
    if (PLANTS.includes(p.type)) { if (st.gone && !this.grid.gone.has(key(p.x, p.y))) { this.grid.removeProp(p); const at = this.plants?.get(id); if (at) { at.m.setMatrixAt(at.i, new THREE.Matrix4().makeScale(0, 0, 0)); at.m.instanceMatrix.needsUpdate = true; } if (live) this.spray(wx(p.x), 0.7, wz(p.y), '#8aa04c', 34, 3); } return; }
    if (p.type === 'trap') {
      if (st.seen && !st.gone && !o) this.#addProp(p, false);
      if (st.gone && o) { this.#toss(o.g); this.props.delete(id); }
      return;
    }
    if (!o) return;
    if (st.open && !o.open) { o.open = 1; o.g.add(this.#piece('gold')); this.tween(live ? 420 : 1, (k) => { o.lid.rotation.x = -1.9 * ease(k); }); if (live) this.spray(wx(p.x), 0.5, wz(p.y), '#ffd45a', 26, 2.4); }
    if (st.used && o.arm && !o.down) { o.down = 1; this.tween(live ? 500 : 1, (k) => { o.arm.rotation.x = -0.7 + 1.4 * ease(k); }); }
    if (st.done && !o.done && ['camp', 'cocoon', 'urn', 'cage'].includes(p.type) && live) { o.done = 1; this.spray(wx(p.x), 0.5, wz(p.y), '#e8dcc4', 20, 2.4); }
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
    const g = new THREE.Group(), leaves = [], n = d.cells.length, o = { d, g, leaves };
    this.scene.add(g);
    this.doors.set(d.id, o);
    const open = this.grid.shut.size && !this.grid.shut.has(key(d.cells[0].x, d.cells[0].y));
    if (d.kind === 'secret' && !open) { // looks like any other bit of wall, until someone looks properly
      const set = tiles(this.theme).wall, col = new THREE.Color(this.pal.wall).lerp(new THREE.Color(this.pal.cap), 0.2);
      o.wall = d.cells.map((c, i) => { const m = new THREE.InstancedMesh(set[(c.x * 7 + c.y * 3 + i) % set.length], this.stoneMat, 1); m.setMatrixAt(0, new THREE.Matrix4().makeRotationY(i * Math.PI)); m.setColorAt(0, col); m.position.set(wx(c.x), 0, wz(c.y)); m.castShadow = m.receiveShadow = true; g.add(m); return m; });
      return;
    }
    this.#hang(o);
    if (open) this.openDoor(d.id, false);
  }
  #hang({ d, g, leaves }) {
    const n = d.cells.length;
    for (const [i, c] of d.cells.entries()) {
      const piv = new THREE.Group(), gate = d.kind === 'gate', m = this.#piece(gate ? 'gate' : 'door'), s = i ? 1 : -1, off = gate ? 0 : 0.49;
      m.position.set(-s * off, 0, 0);
      piv.add(m);
      if (d.horiz) { piv.position.set(wx(c.x), 0.07, wz(c.y) + s * off); piv.rotation.y = -Math.PI / 2; } else piv.position.set(wx(c.x) + s * off, 0.07, wz(c.y));
      piv.userData = { r0: piv.rotation.y, s: d.horiz ? -s : s, gate };
      if (d.kind === 'locked' && i === n - 1) { const k = this.#piece('lock'); for (const z of [-1, 1]) { const q = z < 0 ? k : this.#piece('lock'); q.position.set(n > 1 ? -s * 0.98 : -s * 0.16, 0.5, z * 0.1); q.rotation.y = z < 0 ? Math.PI : 0; piv.add(q); } }
      g.add(piv); leaves.push(piv);
      for (const e of n > 1 ? [s] : [-1, 1]) {
        const post = this.#piece('post');
        post.position.set(wx(c.x) + (d.horiz ? 0 : e * 0.56), 0.07, wz(c.y) + (d.horiz ? e * 0.56 : 0));
        if (d.horiz) post.rotation.y = Math.PI / 2;
        if (d.house !== undefined) post.scale.set(0.7, 0.92, 0.7);
        g.add(post);
      }
    }
  }
  // What is known about a door: a hidden one found, a lock undone.
  setDoor(id, st, live) {
    const o = this.doors.get(id);
    if (o?.wall && st.seen) { for (const m of o.wall) { o.g.remove(m); m.dispose(); } o.wall = null; this.#hang(o); if (live) for (const c of o.d.cells) this.spray(wx(c.x), 0.5, wz(c.y), '#cfc4ae', 30, 2.6); }
  }
  openDoor(id, live) {
    const o = this.doors.get(id), d = this.f.doors.find((x) => x.id === id);
    this.grid.open(id);
    this.lastDoor = d.cells[0];
    if (!o || o.open) return;
    if (o.wall) this.setDoor(id, { seen: 1 }, false);
    o.open = 1;
    this.tween(live ? (d.kind === 'gate' ? 1100 : 620) : 1, (k) => { for (const l of o.leaves) { if (l.userData.gate) l.position.y = 0.07 - 1.16 * ease(k); else l.rotation.y = l.userData.r0 + l.userData.s * 1.45 * ease(k); } });
  }

  // ---- minis ----------------------------------------------------------------------------------
  addUnit(u, { live = false, at, hollow = false } = {}) {
    if (this.units.has(u.id)) return this.units.get(u.id);
    const g = new THREE.Group(), tilt = new THREE.Group();
    const def = BOSSES[u.kind] || MONSTERS[u.kind] || { look: u.look || 'robe', col: u.color, size: 1 };
    const spec = u.body ? heroSpec(u.body) : u.side === 'hero' ? heroSpec(u) : foeSpec(u.kind, this.theme), big = def.boss || (def.size || 1) > 1.4 ? 1.22 : 1;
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
    mini.rotation.y = u.side === 'foe' ? Math.PI : u.side === 'npc' ? ((u.x * 5 + u.y * 3) % 7) * 0.2 - 0.6 : 0;
    this.units.set(u.id, o);
    this.syncUnit(u, true);
    // A figure still being cast joins the table when it is ready.
    const waits = !mesh.geometry.attributes.position;
    if (hollow) { g.visible = false; mesh.geometry = new THREE.BufferGeometry(); return o; } // resculpt() fills it in
    if (waits) { g.visible = false; cast(spec, -1).then((q) => { mesh.geometry = q; }, () => {}).then(() => { g.visible = true; if (live && !this.still && this.units.get(u.id) === o && !o.moving) { this.tween(380, (k) => { o.tilt.position.y = 3 * (1 - k * k); }); } }); }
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
    const spec = u.body ? heroSpec(u.body) : u.side === 'hero' ? heroSpec(u) : foeSpec(u.kind, 'crypt'), k = JSON.stringify(spec);
    this.faces ||= new Map();
    if (!this.faces.has(k)) {
      const o = { url: '' };
      this.faces.set(k, o);
      cast(spec, 1).then((g) => { (this.sitters ||= []).push({ g, o, color: u.side === 'foe' ? '#a83a2a' : u.color }); }, () => {});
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

  // Chimneys, while the roofs are still on.
  #smoke(dt) {
    if (this.still) return;
    this.puffs ||= [];
    this.puffAt = (this.puffAt || 0) - dt;
    if (this.puffAt < 0) {
      this.puffAt = 0.16;
      const all = [...this.homes.values()].filter((o) => o.smoke && !o.open), o = all[Math.floor(Math.random() * all.length)];
      let p = this.puffs.find((q) => q.life <= 0);
      if (!p && this.puffs.length < 60) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: '#8f8a92', transparent: true, depthWrite: false })); this.scene.add(m); this.puffs.push((p = { m, life: 0 })); }
      if (o && p) { p.life = 4.5; p.x = o.body.position.x + o.smoke[0]; p.y = o.smoke[1]; p.z = o.body.position.z + o.smoke[2]; p.s = 0.8 + Math.random() * 0.5; }
    }
    for (const p of this.puffs) { p.m.visible = p.life > 0; if (p.life <= 0) continue; p.life -= dt; const k = 1 - p.life / 4.5; p.m.position.set(p.x + k * k * 1.3, p.y + k * 1.9, p.z - k * 0.3); p.m.scale.setScalar((0.35 + k * 1.3) * p.s); p.m.material.opacity = 0.2 * Math.min(1, k * 6) * (1 - k); }
  }

  // A slow spark over whatever is worth a click.
  glints(list) {
    this.gl_ ||= [];
    list.forEach((p, i) => {
      let m = this.gl_[i];
      if (!m) { m = new THREE.Sprite(new THREE.SpriteMaterial({ map: star(), color: new THREE.Color('#ffd98a').multiplyScalar(2.6), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); this.scene.add(m); this.gl_.push(m); }
      m.visible = true;
      m.userData = { h: (TALL[p.type] || 0.6) + 0.35, s: p.x * 1.7 + p.y * 2.9 };
      m.position.set(wx(p.x + ((p.w || 1) - 1) / 2), m.userData.h, wz(p.y + ((p.h || 1) - 1) / 2));
    });
    for (let i = list.length; i < this.gl_.length; i++) this.gl_[i].visible = false;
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
    this.goal.x = Math.max(3 - W / 2, Math.min(W / 2 - 3, this.goal.x)); this.goal.z = Math.max(1 - H / 2, Math.min(H / 2 - 1, this.goal.z));
    this.view.x = this.goal.x; this.view.z = this.goal.z;
  }
  orbit(dx, dy) { this.goal.yaw -= dx * 0.006; this.goal.pitch = Math.max(0.42, Math.min(1.5, this.goal.pitch + dy * 0.005)); }
  zoom(k) { this.goal.d = Math.max(5.5, Math.min(44, this.goal.d * k)); }
  project(x, y, h = 0) {
    const v = new THREE.Vector3(wx(x), h, wz(y)).project(this.cam);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, ok: v.z < 1 };
  }
  unitAt(id, h) { const o = this.units.get(id); if (!o) return null; const v = new THREE.Vector3(o.g.position.x, h ?? 1.05 * o.h + 0.25, o.g.position.z).project(this.cam); return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, ok: v.z < 1 }; }
  pick(px, py, things = []) {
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
    // Things stand up from the board, so a click on the top of one should count as a click on it.
    let thing = null;
    const z = this.h / this.view.d;
    for (const p of best ? [] : things) {
      const cx = p.x + ((p.w || 1) - 1) / 2, cy = p.y + ((p.h || 1) - 1) / 2;
      if (tile && tile.x >= p.x && tile.x < p.x + (p.w || 1) && tile.y >= p.y && tile.y < p.y + (p.h || 1)) { thing = { id: p.id, d: -1 }; break; }
      const a = this.project(cx, cy, 0.1), b = this.project(cx, cy, TALL[p.type] || 0.6), t = Math.max(0, Math.min(1, ((px - a.x) * (b.x - a.x) + (py - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1)));
      const d = Math.hypot(px - a.x - (b.x - a.x) * t, py - a.y - (b.y - a.y) * t);
      if (d < z * 0.42 * (0.6 + 0.4 * (p.w || 1)) && (!thing || d < thing.d)) thing = { id: p.id, d };
    }
    return { tile, thing: thing?.id || null, unit: best && !(tile && best.d > 14 && ![...this.units.values()].some((o) => o.x === tile.x && o.y === tile.y && o.u.id === best.id) && best.d > ((this.h / this.view.d) * 0.36)) ? best.id : null };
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
    this.clock.value = this.still ? 3 : T;
    for (const a of [...this.anims]) {
      a.t += dt * (this.rush || 1);
      if (a.t < 0) continue;
      const k = Math.min(1, a.t / a.d);
      a.fn(k);
      if (k === 1) { this.anims.delete(a); a.done(); }
    }
    const v = this.view, g = this.goal, k = 1 - Math.exp(-dt * 7);
    for (const p of ['x', 'z', 'yaw', 'pitch', 'd', 'h']) v[p] = lerp(v[p], g[p], k);
    { const m = this.mote.material.uniforms; m.uC.value.set(v.x, 0, v.z); m.uH.value = this.gl.domElement.height; }
    for (const m of this.gl_ || []) if (m.visible) { const { h, s } = m.userData, k = 0.5 + 0.5 * Math.sin(this.still ? s : T * 1.6 + s); m.position.y = h + k * 0.07; m.scale.setScalar(0.42 + 0.2 * k); m.material.opacity = 0.45 + 0.55 * k; m.material.rotation = this.still ? 0 : T * 0.25 + s; }
    if (this.homes?.size) this.#smoke(dt);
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
