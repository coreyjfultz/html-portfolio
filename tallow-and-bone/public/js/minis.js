// Painted miniatures, built from simple shapes. Each mini is merged into one mesh with vertex
// colours, so a full table of them costs very few draw calls.
import * as THREE from '../vendor/three.module.min.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
const col = new THREE.Color();

class Kit {
  constructor() { this.pos = []; this.norm = []; this.color = []; }
  add(geo, color, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], sc = 1) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const [sx, sy, sz] = Array.isArray(sc) ? sc : [sc, sc, sc];
    g.applyMatrix4(M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz)));
    g.computeVertexNormals();
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    col.set(color);
    for (let i = 0; i < p.length; i += 3) {
      this.pos.push(p[i], p[i + 1], p[i + 2]);
      this.norm.push(n[i], n[i + 1], n[i + 2]);
      // Shade towards the feet, the way a wash settles into a painted model.
      const k = 0.72 + 0.28 * Math.min(1, Math.max(0, p[i + 1] / 0.9));
      this.color.push(col.r * k, col.g * k, col.b * k);
    }
    return this;
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}
const cyl = (a, b, h, n = 10) => new THREE.CylinderGeometry(a, b, h, n);
const ball = (r, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cone = (r, h, n = 10) => new THREE.ConeGeometry(r, h, n);
const ring = (r, t) => new THREE.TorusGeometry(r, t, 6, 16);
const STEEL = '#aab0b5', DARK = '#3b3a40', WOOD = '#7a5230', GOLD = '#d9a93f', LEATHER = '#6b4630', BONE = '#e4d9bd';
export const SKIN = { human: '#d9a47c', elf: '#e6bf9c', dwarf: '#c98d68', halfling: '#d8a070', orc: '#7f9a62' };

export const miniMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 });

// ---- gear ---------------------------------------------------------------------------------------
// The right hand sits at (0.21, 0.42, 0.12) and the left at (-0.21, 0.42, 0.12).
const GEAR = {
  sword: (k, c = STEEL, s = 1) => k.add(box(0.035, 0.42 * s, 0.012), c, [0.24, 0.66 + (s - 1) * 0.2, 0.16], [0.25, 0, -0.18]).add(box(0.13, 0.025, 0.03), GOLD, [0.215, 0.455, 0.12], [0.25, 0, -0.18]),
  dagger: (k) => k.add(box(0.028, 0.2, 0.012), STEEL, [0.23, 0.53, 0.2], [0.8, 0, -0.1]).add(box(0.07, 0.02, 0.025), DARK, [0.22, 0.45, 0.14], [0.8, 0, 0]),
  daggers: (k) => { GEAR.dagger(k); k.add(box(0.028, 0.2, 0.012), STEEL, [-0.23, 0.53, 0.2], [0.8, 0, 0.1]); },
  axe: (k) => k.add(cyl(0.016, 0.016, 0.66, 6), WOOD, [0.24, 0.55, 0.14], [0.1, 0, -0.12]).add(cyl(0.13, 0.13, 0.025, 3), STEEL, [0.33, 0.8, 0.17], [Math.PI / 2, 0.4, 0]).add(cyl(0.13, 0.13, 0.025, 3), STEEL, [0.21, 0.8, 0.17], [Math.PI / 2, -0.65, 0]),
  mace: (k) => { k.add(cyl(0.017, 0.017, 0.4, 6), WOOD, [0.24, 0.56, 0.15], [0.2, 0, -0.15]).add(ball(0.065, 8, 6), STEEL, [0.27, 0.78, 0.19]); for (let i = 0; i < 6; i++) k.add(cone(0.022, 0.05, 4), GOLD, [0.27 + Math.cos(i) * 0.065, 0.78 + (i % 2 ? 0.03 : -0.03), 0.19 + Math.sin(i) * 0.065], [Math.sin(i) * 1.5, 0, -Math.cos(i) * 1.5]); },
  shield: (k, c) => k.add(cyl(0.17, 0.17, 0.035, 12), c, [-0.25, 0.46, 0.2], [Math.PI / 2, 0, 0.25]).add(ball(0.045, 8, 6), GOLD, [-0.255, 0.46, 0.22]).add(ring(0.165, 0.015), STEEL, [-0.25, 0.46, 0.22], [0, 0, 0]),
  bow: (k) => k.add(new THREE.TorusGeometry(0.27, 0.016, 5, 14, Math.PI * 0.95), WOOD, [-0.17, 0.52, 0.2], [0, -0.35, Math.PI / 2]).add(cyl(0.004, 0.004, 0.53, 4), '#efe6d0', [-0.17, 0.52, 0.2]).add(cyl(0.008, 0.008, 0.36, 4), BONE, [-0.09, 0.52, 0.2], [0, 0.35, Math.PI / 2]),
  staff: (k, c) => k.add(cyl(0.017, 0.022, 0.92, 6), WOOD, [0.25, 0.48, 0.13], [0.05, 0, -0.04]).add(new THREE.IcosahedronGeometry(0.075, 0), c || '#7fd0ff', [0.27, 0.99, 0.15]).add(ring(0.085, 0.012), GOLD, [0.27, 0.95, 0.15], [Math.PI / 2, 0, 0]),
  halberd: (k) => k.add(cyl(0.017, 0.017, 1.12, 6), WOOD, [0.25, 0.58, 0.13]).add(cone(0.035, 0.18, 4), STEEL, [0.25, 1.2, 0.13]).add(cyl(0.12, 0.12, 0.022, 3), STEEL, [0.32, 1.02, 0.13], [Math.PI / 2, 0.5, 0]),
  club: (k) => k.add(cyl(0.085, 0.035, 0.62, 8), WOOD, [0.29, 0.72, 0.2], [0.35, 0, -0.35]).add(cone(0.03, 0.08, 4), BONE, [0.42, 0.93, 0.26], [0, 0, -1.2]).add(cone(0.03, 0.08, 4), BONE, [0.33, 0.93, 0.37], [1.3, 0, 0]),
  claws: (k) => { for (const s of [-1, 1]) for (let i = -1; i < 2; i++) k.add(cone(0.014, 0.11, 4), BONE, [s * 0.22 + i * 0.025, 0.4, 0.22], [1.7, 0, 0]); },
  lute: (k) => k.add(ball(0.13, 10, 8), '#b5702f', [0.02, 0.42, 0.2], [0, 0, 0], [1, 1.15, 0.5]).add(cyl(0.045, 0.045, 0.012, 10), DARK, [0.02, 0.42, 0.268], [Math.PI / 2, 0, 0]).add(box(0.035, 0.36, 0.025), DARK, [-0.17, 0.6, 0.2], [0, 0, 0.75]),
  tome: (k) => k.add(box(0.17, 0.22, 0.05), '#4a1c5c', [-0.24, 0.52, 0.2], [0.4, 0.35, 0]).add(box(0.05, 0.05, 0.06), '#b8ff6a', [-0.24, 0.53, 0.225], [0.4, 0.35, 0.78]).add(new THREE.IcosahedronGeometry(0.06, 0), '#b8ff6a', [0.24, 0.62, 0.2]),
  none: () => {},
};

function body(k, { skin, cloth, robe, bulk = 1, arms, belt = LEATHER, boots = DARK, head = 0.105 }) {
  if (robe) k.add(cyl(0.12 * bulk, 0.215 * bulk, 0.42, 12), cloth, [0, 0.21, 0]);
  else for (const s of [-1, 1]) k.add(cyl(0.055 * bulk, 0.05 * bulk, 0.26, 8), arms || cloth, [s * 0.075 * bulk, 0.19, 0], [s * 0.05, 0, s * 0.06]).add(box(0.085 * bulk, 0.07, 0.14), boots, [s * 0.085 * bulk, 0.035, 0.02]);
  k.add(cyl(0.155 * bulk, 0.115 * bulk, 0.28, 10), cloth, [0, 0.45, 0], [0, 0, 0], [1, 1, 0.78]);
  k.add(cyl(0.125 * bulk, 0.125 * bulk, 0.04, 10), belt, [0, 0.325, 0], [0, 0, 0], [1, 1, 0.82]);
  for (const s of [-1, 1]) {
    k.add(ball(0.06 * bulk, 8, 6), cloth, [s * 0.165 * bulk, 0.55, 0]);
    k.add(cyl(0.042 * bulk, 0.036 * bulk, 0.2, 7), arms || cloth, [s * 0.2 * bulk, 0.48, 0.05], [-0.6, 0, s * 0.12]);
    k.add(ball(0.04 * bulk, 7, 6), skin, [s * 0.21 * bulk, 0.42, 0.12]);
  }
  k.add(ball(head, 12, 10), skin, [0, 0.7, 0.01]);
}
const face = (k, c = '#1d1518') => { for (const s of [-1, 1]) k.add(ball(0.016, 6, 5), c, [s * 0.038, 0.715, 0.103]); };
const cape = (k, c, w = 1) => k.add(new THREE.CylinderGeometry(0.12 * w, 0.23 * w, 0.52, 10, 1, true, Math.PI * 0.62, Math.PI * 0.76), c, [0, 0.33, -0.015]).add(new THREE.CylinderGeometry(0.115 * w, 0.222 * w, 0.52, 10, 1, true, Math.PI * 0.62, Math.PI * 0.76).scale(-1, 1, 1), c, [0, 0.33, -0.015], [0, 0, 0]);
const hood = (k, c) => k.add(new THREE.SphereGeometry(0.128, 12, 9, Math.PI * 0.8, Math.PI * 1.4), c, [0, 0.71, -0.005]).add(cone(0.075, 0.13, 8), c, [0, 0.79, -0.075], [-0.9, 0, 0]);

const HEROES = {
  fighter(k, c, skin) { body(k, { skin, cloth: STEEL, arms: '#8a9096', belt: LEATHER }); k.add(cyl(0.118, 0.122, 0.14, 12), STEEL, [0, 0.735, 0.005]).add(ball(0.118, 12, 6), STEEL, [0, 0.8, 0.005], [0, 0, 0], [1, 0.55, 1]).add(box(0.15, 0.022, 0.03), DARK, [0, 0.725, 0.115]).add(box(0.03, 0.12, 0.2), c, [0, 0.89, -0.02]); cape(k, c); GEAR.sword(k); GEAR.shield(k, c); },
  barbarian(k, c, skin) { body(k, { skin, cloth: skin, arms: LEATHER, bulk: 1.14, belt: c }); face(k); k.add(ball(0.112, 10, 8), '#8c3a1e', [0, 0.735, -0.025], [0, 0, 0], [1, 1, 0.95]).add(cone(0.06, 0.15, 7), '#8c3a1e', [0, 0.6, 0.09], [Math.PI, 0, 0]).add(ring(0.15, 0.05), '#8d7a63', [0, 0.59, 0], [Math.PI / 2, 0, 0], [1, 0.85, 0.9]).add(box(0.05, 0.3, 0.02), c, [0.03, 0.46, 0.12], [0, 0, 0.6]); GEAR.axe(k); },
  rogue(k, c, skin) { body(k, { skin, cloth: '#46404d', arms: '#35303b' }); face(k); hood(k, c); cape(k, c, 0.95); k.add(box(0.17, 0.05, 0.05), '#2a252d', [0, 0.665, 0.08]); GEAR.daggers(k); },
  wizard(k, c, skin) { body(k, { skin, cloth: c, robe: 1, belt: GOLD }); face(k); k.add(cone(0.07, 0.22, 7), '#e9e6df', [0, 0.56, 0.085], [Math.PI - 0.15, 0, 0]).add(cyl(0.2, 0.21, 0.02, 14), c, [0, 0.78, 0]).add(cone(0.125, 0.34, 10), c, [0, 0.94, -0.02], [-0.16, 0, 0.1]).add(cyl(0.122, 0.126, 0.03, 12), GOLD, [0, 0.8, 0]); GEAR.staff(k, '#8fe3ff'); },
  cleric(k, c, skin) { body(k, { skin, cloth: '#ded6c4', arms: STEEL, robe: 1, belt: GOLD }); face(k); k.add(box(0.12, 0.42, 0.02), c, [0, 0.33, 0.165], [-0.13, 0, 0]).add(ball(0.112, 10, 8), '#5b3a26', [0, 0.735, -0.02]).add(ring(0.15, 0.013), GOLD, [0, 0.76, -0.12]); GEAR.mace(k); GEAR.shield(k, '#ded6c4'); },
  ranger(k, c, skin) { body(k, { skin, cloth: '#5d6a45', arms: LEATHER }); face(k); hood(k, c); cape(k, c); k.add(cyl(0.05, 0.045, 0.32, 8), LEATHER, [0.09, 0.55, -0.16], [0, 0, -0.35]); for (let i = 0; i < 3; i++) k.add(box(0.012, 0.09, 0.035), '#f2ead8', [0.13 + i * 0.025, 0.74, -0.17 + i * 0.012], [0, 0, -0.35]); GEAR.bow(k); },
  bard(k, c, skin) { body(k, { skin, cloth: c, arms: '#efe3cb' }); face(k); k.add(ball(0.11, 10, 8), '#a5642c', [0, 0.73, -0.025]).add(cyl(0.17, 0.17, 0.018, 14), c, [0.01, 0.785, 0], [0.08, 0, 0.14]).add(cyl(0.09, 0.11, 0.08, 12), c, [0.015, 0.825, -0.01], [0, 0, 0.14]).add(cone(0.028, 0.24, 5), '#f4eedd', [0.12, 0.9, -0.06], [-0.8, 0, -0.5]); cape(k, '#5a2336', 0.9); GEAR.lute(k); },
  warlock(k, c, skin) { body(k, { skin, cloth: '#2e2536', robe: 1, belt: c }); face(k, '#b8ff6a'); hood(k, '#2e2536'); cape(k, c); for (const s of [-1, 1]) k.add(cone(0.032, 0.18, 6), BONE, [s * 0.115, 0.85, -0.02], [-0.25, 0, -s * 0.55]); GEAR.tome(k); },
};
const BUILD = { human: [1, 1], elf: [1.05, 0.95], dwarf: [0.8, 1.13], halfling: [0.72, 0.86], orc: [1.09, 1.14] };

const LOOKS = {
  human(k, m) { body(k, { skin: m.col, cloth: m.gear === 'none' || m.gear === 'claws' ? '#5b5348' : '#6e4a34', arms: m.col, bulk: m.gear === 'axe' ? 1.2 : 1, belt: '#8c3a2a' }); face(k, '#ffd84a'); for (const s of [-1, 1]) k.add(cone(0.035, 0.14, 5), m.col, [s * 0.13, 0.73, 0], [0, 0, -s * 1.35]); if (m.gear === 'axe') { k.add(ball(0.11, 9, 6), '#2b2320', [0, 0.75, -0.03]); for (const s of [-1, 1]) k.add(cone(0.014, 0.06, 4), BONE, [s * 0.035, 0.655, 0.1]); } (GEAR[m.gear] || GEAR.none)(k); },
  bones(k, m) {
    const c = m.col;
    for (const s of [-1, 1]) k.add(cyl(0.022, 0.02, 0.3, 6), c, [s * 0.07, 0.17, 0]).add(box(0.05, 0.03, 0.12), c, [s * 0.07, 0.015, 0.02]).add(cyl(0.02, 0.018, 0.24, 6), c, [s * 0.18, 0.47, 0.05], [-0.6, 0, s * 0.15]).add(ball(0.03, 6, 5), c, [s * 0.21, 0.4, 0.12]).add(ball(0.035, 6, 5), c, [s * 0.14, 0.58, 0]);
    k.add(cyl(0.022, 0.022, 0.3, 6), c, [0, 0.45, 0]).add(box(0.15, 0.06, 0.08), c, [0, 0.33, 0]);
    for (let i = 0; i < 3; i++) k.add(ring(0.1 - i * 0.012, 0.014), c, [0, 0.56 - i * 0.06, 0], [Math.PI / 2, 0, 0], [1, 0.72, 1]);
    k.add(ball(0.095, 10, 8), c, [0, 0.72, 0]).add(box(0.1, 0.05, 0.09), c, [0, 0.645, 0.03]);
    for (const s of [-1, 1]) k.add(ball(0.027, 7, 5), '#241a17', [s * 0.036, 0.725, 0.078]);
    k.add(box(0.12, 0.22, 0.015), '#7a3030', [0, 0.23, 0.05]);
    (GEAR[m.gear] || GEAR.none)(k, '#b98f5a');
  },
  lich(k, m) { LOOKS.bones(k, { ...m, gear: 'none' }); k.add(cyl(0.13, 0.27, 0.46, 12), '#3a2a4a', [0, 0.23, -0.01]); cape(k, '#55306b', 1.35); for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; k.add(cone(0.022, 0.12, 4), GOLD, [Math.cos(a) * 0.085, 0.84, Math.sin(a) * 0.085]); } k.add(ring(0.087, 0.016), GOLD, [0, 0.79, 0], [Math.PI / 2, 0, 0]); GEAR.staff(k, '#a6ff8a'); },
  robe(k, m) { body(k, { skin: '#c9b6a0', cloth: m.col, robe: 1, belt: GOLD }); k.add(ball(0.1, 10, 8), '#1c1216', [0, 0.7, 0.025]); face(k, '#ffb44a'); hood(k, m.col); k.add(cone(0.135, 0.24, 10), m.col, [0, 0.85, -0.03], [-0.2, 0, 0]); if (GEAR[m.gear]) GEAR[m.gear](k, '#ff7a5a'); },
  beast(k, m) { k.add(ball(0.2, 12, 9), m.col, [0, 0.2, -0.06], [0, 0, 0], [0.85, 0.8, 1.35]).add(ball(0.12, 10, 8), m.col, [0, 0.25, 0.25], [0, 0, 0], [0.9, 0.85, 1.25]).add(cone(0.05, 0.12, 7), '#c99a8a', [0, 0.23, 0.4], [Math.PI / 2, 0, 0]); for (const s of [-1, 1]) { k.add(ball(0.05, 7, 6), '#c99a8a', [s * 0.08, 0.36, 0.2], [0, 0, 0], [1, 1, 0.4]).add(ball(0.018, 6, 5), '#ff5a4a', [s * 0.055, 0.29, 0.345]); for (const z of [-0.18, 0.12]) k.add(cyl(0.03, 0.022, 0.16, 6), m.col, [s * 0.12, 0.07, z]); } k.add(new THREE.TorusGeometry(0.17, 0.016, 5, 12, Math.PI * 0.9), '#c99a8a', [0, 0.17, -0.47], [0.3, Math.PI / 2, 0]); },
  spider(k, m) { k.add(ball(0.24, 12, 9), m.col, [0, 0.33, -0.2], [0, 0, 0], [1, 0.85, 1.15]).add(ball(0.14, 10, 8), m.col, [0, 0.27, 0.1]); k.add(box(0.05, 0.02, 0.2), '#e0563f', [0, 0.535, -0.2]).add(box(0.13, 0.02, 0.045), '#e0563f', [0, 0.535, -0.2]); for (const [x, y] of [[-0.05, 0.33], [0.05, 0.33], [-0.09, 0.29], [0.09, 0.29], [-0.025, 0.28], [0.025, 0.28]]) k.add(ball(0.021, 6, 5), '#ff5a4a', [x, y, 0.215]); for (const s of [-1, 1]) { k.add(cone(0.022, 0.1, 5), BONE, [s * 0.04, 0.18, 0.21], [Math.PI, 0, 0]); for (let i = 0; i < 4; i++) { const a = (i - 1.5) * 0.52; k.add(cyl(0.02, 0.024, 0.36, 5), m.col, [s * 0.24 * Math.cos(a), 0.41, 0.08 + 0.27 * Math.sin(a)], [0, -s * a, s * -1.0]).add(cyl(0.012, 0.02, 0.5, 5), m.col, [s * 0.44 * Math.cos(a), 0.26, 0.08 + 0.48 * Math.sin(a)], [0, -s * a, s * 0.38]); } } },
  shroom(k, m) { k.add(cyl(0.1, 0.15, 0.36, 10), '#e8dcc2', [0, 0.18, 0]).add(new THREE.SphereGeometry(0.29, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), m.col, [0, 0.35, 0], [0, 0, 0], [1, 0.95, 1]).add(cyl(0.285, 0.1, 0.05, 14), '#f1e4c8', [0, 0.335, 0]); for (let i = 0; i < 8; i++) { const a = i * 2.4, r = 0.07 + (i % 3) * 0.075; k.add(ball(0.033, 7, 5), '#fff3dc', [Math.cos(a) * r, 0.35 + Math.sqrt(Math.max(0, 0.082 - r * r)) * 0.95, Math.sin(a) * r]); } for (const s of [-1, 1]) k.add(ball(0.022, 6, 5), '#2a1a16', [s * 0.05, 0.25, 0.11]).add(cyl(0.03, 0.025, 0.16, 6), '#e8dcc2', [s * 0.17, 0.2, 0.05], [-0.5, 0, s * 0.9]); },
  imp(k, m) { body(k, { skin: m.col, cloth: m.col, arms: m.col, bulk: 0.9, belt: DARK, boots: '#5e1c10' }); face(k, '#ffe25a'); for (const s of [-1, 1]) { k.add(cone(0.03, 0.16, 5), '#3a1510', [s * 0.07, 0.84, 0], [0, 0, -s * 0.35]); k.add(new THREE.CircleGeometry(0.34, 5, 0, 1.7), '#7d2413', [s * 0.07, 0.5, -0.1], [0, s > 0 ? 0.35 : Math.PI - 0.35, 0.15]).add(new THREE.CircleGeometry(0.34, 5, 0, 1.7), '#7d2413', [s * 0.07, 0.5, -0.101], [Math.PI, s > 0 ? -0.35 : Math.PI + 0.35, -1.85]); } k.add(ball(0.06, 8, 6), '#ffb53a', [0.22, 0.5, 0.18]).add(cone(0.05, 0.13, 6), '#ff8a2a', [0.22, 0.58, 0.18]); },
  demon(k, m) { LOOKS.imp(k, m); k.add(box(0.36, 0.13, 0.22), '#2c2023', [0, 0.57, 0]).add(cyl(0.13, 0.12, 0.13, 8), '#2c2023', [0, 0.45, 0.01]); for (const s of [-1, 1]) k.add(cone(0.05, 0.18, 5), '#2c2023', [s * 0.21, 0.67, 0], [0, 0, -s * 0.5]); GEAR.sword(k, '#ff9a3a', 1.4); },
  ooze(k, m) { k.add(ball(0.36, 14, 10), m.col, [0, 0.19, 0], [0, 0, 0], [1, 0.72, 0.95]).add(ball(0.2, 12, 8), m.col, [0.12, 0.36, -0.04]).add(ball(0.13, 10, 8), m.col, [-0.22, 0.1, 0.2]); k.add(ball(0.07, 8, 6), BONE, [0.02, 0.36, 0.24]); for (const s of [-1, 1]) k.add(ball(0.019, 6, 5), '#24312a', [0.02 + s * 0.027, 0.37, 0.3]); k.add(box(0.02, 0.2, 0.012), STEEL, [-0.16, 0.46, 0.05], [0.2, 0, 0.5]); },
  armor(k, m) { body(k, { skin: '#15161a', cloth: m.col, arms: '#767c83', bulk: 1.16, belt: DARK, boots: '#5d6268' }); k.add(cyl(0.12, 0.13, 0.2, 8), m.col, [0, 0.73, 0]).add(cone(0.12, 0.1, 8), m.col, [0, 0.88, 0]).add(box(0.17, 0.028, 0.03), '#69e0ff', [0, 0.745, 0.115]); for (const s of [-1, 1]) k.add(ball(0.1, 9, 7), m.col, [s * 0.21, 0.59, 0]); GEAR.halberd(k); },
  wraith(k, m) { k.add(cone(0.24, 0.72, 9), m.col, [0, 0.42, 0], [Math.PI, 0, 0]).add(ball(0.19, 10, 8), m.col, [0, 0.72, 0], [0, 0, 0], [1.1, 0.8, 0.8]).add(ball(0.1, 10, 8), '#0d1018', [0, 0.87, 0.03]); k.add(new THREE.SphereGeometry(0.135, 12, 9, Math.PI * 0.8, Math.PI * 1.4), m.col, [0, 0.88, 0]); for (const s of [-1, 1]) { k.add(ball(0.02, 6, 5), '#a8f0ff', [s * 0.038, 0.885, 0.12]).add(cyl(0.05, 0.025, 0.34, 7), m.col, [s * 0.24, 0.66, 0.15], [-1.1, 0, s * 0.35]); for (let i = -1; i < 2; i++) k.add(cone(0.013, 0.12, 4), '#cfe6f5', [s * 0.3 + i * 0.03, 0.6, 0.35], [1.7, 0, 0]); } },
  ogre(k, m) { body(k, { skin: m.col, cloth: m.col, arms: '#54402c', bulk: 1.5, belt: '#8c3a2a', head: 0.115 }); k.add(ball(0.2, 12, 9), m.col, [0, 0.41, 0.07], [0, 0, 0], [1.05, 0.95, 0.9]); face(k, '#ffd84a'); for (const s of [-1, 1]) k.add(cone(0.02, 0.1, 5), BONE, [s * 0.05, 0.67, 0.115]).add(ball(0.11, 9, 7), '#4e4238', [s * 0.24, 0.6, 0]); k.add(ring(0.09, 0.02), GOLD, [0, 0.79, 0], [Math.PI / 2, 0, 0]); for (let i = 0; i < 5; i++) k.add(cone(0.02, 0.07, 4), GOLD, [Math.cos(i * 1.257) * 0.09, 0.82, Math.sin(i * 1.257) * 0.09]); GEAR.club(k); },
};

export function buildHero(u, mat) {
  const k = new Kit(), skin = SKIN[u.anc] || SKIN.human;
  (HEROES[u.cls] || HEROES.fighter)(k, u.color, skin);
  if (u.anc === 'elf' || u.anc === 'orc') for (const s of [-1, 1]) k.add(cone(0.026, 0.13, 5), skin, [s * 0.125, 0.725, -0.005], [0, 0, -s * 1.1]);
  if (u.anc === 'dwarf') k.add(cone(0.085, 0.2, 7), '#b5642c', [0, 0.57, 0.085], [Math.PI - 0.1, 0, 0]);
  const m = k.mesh(mat), [h, w] = BUILD[u.anc] || [1, 1];
  m.scale.set(w, h, w);
  return m;
}
export function buildFoe(m, mat) {
  const k = new Kit();
  (LOOKS[m.look] || LOOKS.human)(k, m);
  const mesh = k.mesh(mat);
  mesh.scale.setScalar(m.size || 1);
  return mesh;
}

// ---- scenery ------------------------------------------------------------------------------------
export function buildProp(type, pal, mat, rnd) {
  const k = new Kit(), st = pal.cap, dk = pal.wall;
  switch (type) {
    case 'pillar': k.add(cyl(0.42, 0.46, 0.16, 8), dk, [0, 0.08, 0]).add(cyl(0.29, 0.32, 1.05, 8), st, [0, 0.66, 0]).add(cyl(0.42, 0.33, 0.16, 8), dk, [0, 1.24, 0]).add(cyl(0.36, 0.38, 0.05, 8), st, [0, 1.34, 0]); break;
    case 'brazier': for (let i = 0; i < 3; i++) k.add(cyl(0.022, 0.03, 0.5, 5), '#2c2a2e', [Math.cos(i * 2.09) * 0.17, 0.24, Math.sin(i * 2.09) * 0.17], [Math.sin(i * 2.09) * -0.3, 0, Math.cos(i * 2.09) * 0.3]); k.add(cyl(0.28, 0.17, 0.17, 10), '#3b3739', [0, 0.52, 0]).add(ring(0.28, 0.022), GOLD, [0, 0.6, 0], [Math.PI / 2, 0, 0]); break;
    case 'barrel': k.add(cyl(0.24, 0.24, 0.3, 12), WOOD, [0, 0.42, 0]).add(cyl(0.24, 0.2, 0.28, 12), WOOD, [0, 0.14, 0]).add(ring(0.245, 0.018), '#45413f', [0, 0.36, 0], [Math.PI / 2, 0, 0]).add(ring(0.225, 0.018), '#45413f', [0, 0.12, 0], [Math.PI / 2, 0, 0]).add(cyl(0.2, 0.2, 0.02, 12), '#94683f', [0, 0.575, 0]); break;
    case 'crate': k.add(box(0.5, 0.5, 0.5), '#8d6640', [0, 0.25, 0], [0, rnd * 0.8, 0]).add(box(0.54, 0.07, 0.54), WOOD, [0, 0.46, 0], [0, rnd * 0.8, 0]).add(box(0.54, 0.07, 0.54), WOOD, [0, 0.06, 0], [0, rnd * 0.8, 0]).add(box(0.28, 0.28, 0.28), '#9a7148', [0.06, 0.64, 0.03], [0, rnd * 3, 0]); break;
    case 'coffin': k.add(box(0.5, 0.26, 0.92), dk, [0, 0.13, 0]).add(box(0.56, 0.08, 0.98), st, [0.05, 0.3, 0], [0, rnd * 0.25, 0.04]).add(box(0.07, 0.02, 0.5), dk, [0.05, 0.345, 0], [0, rnd * 0.25, 0.04]).add(box(0.28, 0.02, 0.07), dk, [0.05, 0.345, 0.12], [0, rnd * 0.25, 0.04]); break;
    case 'mushrooms': for (let i = 0; i < 4; i++) { const a = i * 1.9 + rnd * 6, r = 0.12 + i * 0.05, h = 0.52 - i * 0.1; k.add(cyl(0.035, 0.05, h, 7), '#e2d8c0', [Math.cos(a) * r, h / 2, Math.sin(a) * r]).add(new THREE.SphereGeometry(0.17 - i * 0.02, 10, 6, 0, 6.29, 0, 1.6), i % 2 ? '#7fd9c0' : pal.accent, [Math.cos(a) * r, h - 0.02, Math.sin(a) * r]); } break;
    case 'anvil': k.add(cyl(0.2, 0.23, 0.3, 9), WOOD, [0, 0.15, 0]).add(box(0.18, 0.1, 0.24), '#4a4c52', [0, 0.35, 0]).add(box(0.2, 0.1, 0.46), '#6c7077', [0, 0.45, 0]).add(cone(0.08, 0.22, 7), '#6c7077', [0, 0.45, 0.33], [Math.PI / 2, 0, 0]); break;
    case 'statue': k.add(box(0.56, 0.22, 0.56), dk, [0, 0.11, 0]); { const b = new Kit(); body(b, { skin: st, cloth: st, robe: 1, belt: dk }); hood(b, st); for (let i = 0; i < b.pos.length; i += 3) { b.pos[i + 1] = b.pos[i + 1] * 1.15 + 0.22; } k.pos.push(...b.pos); k.norm.push(...b.norm); k.color.push(...b.color); } break;
    case 'shelf': k.add(box(0.85, 1, 0.3), WOOD, [0, 0.5, 0]); for (let r = 0; r < 3; r++) { k.add(box(0.76, 0.24, 0.04), '#2a1d16', [0, 0.2 + r * 0.31, 0.145]); for (let i = 0; i < 8; i++) k.add(box(0.06, 0.15 + ((i * 7 + r * 3) % 4) * 0.02, 0.12), ['#8c3a3a', '#3a5a6b', '#6b6a3a', '#7a4a6a', '#c0a060'][(i + r * 2) % 5], [-0.32 + i * 0.09, 0.17 + r * 0.31, 0.12]); } break;
    case 'shrine': k.add(cyl(0.4, 0.45, 0.14, 8), dk, [0, 0.07, 0]).add(cyl(0.16, 0.22, 0.4, 8), st, [0, 0.33, 0]).add(cyl(0.33, 0.2, 0.14, 10), st, [0, 0.58, 0]).add(ring(0.33, 0.025), GOLD, [0, 0.65, 0], [Math.PI / 2, 0, 0]); break;
    case 'trap': k.add(box(0.86, 0.03, 0.86), '#5c5552', [0, 0.012, 0]); for (let i = 0; i < 9; i++) k.add(cone(0.045, 0.2, 5), STEEL, [((i % 3) - 1) * 0.26, 0.1, (Math.floor(i / 3) - 1) * 0.26]); break;
    case 'chest': k.add(box(0.62, 0.3, 0.4), WOOD, [0, 0.15, 0]); for (const x of [-0.24, 0.24]) k.add(box(0.06, 0.31, 0.42), GOLD, [x, 0.155, 0]); k.add(box(0.1, 0.12, 0.04), GOLD, [0, 0.24, 0.21]); break;
    case 'lid': k.add(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 10, 1, false, 0, Math.PI), '#8a5d36', [0, 0, 0.2], [0, 0, Math.PI / 2]); for (const x of [-0.24, 0.24]) k.add(new THREE.CylinderGeometry(0.208, 0.208, 0.06, 10, 1, false, 0, Math.PI), GOLD, [x, 0, 0.2], [0, 0, Math.PI / 2]); break;
    case 'gold': for (let i = 0; i < 16; i++) k.add(cyl(0.05, 0.05, 0.018, 8), GOLD, [Math.sin(i * 4.1) * 0.22, 0.27 + (i % 4) * 0.012, Math.cos(i * 2.7) * 0.12], [Math.sin(i) * 0.4, 0, Math.cos(i) * 0.4]); break;
    case 'door': k.add(box(0.98, 0.94, 0.13), '#76492a', [0, 0.47, 0]); for (let i = -1; i < 2; i++) k.add(box(0.02, 0.94, 0.14), '#4b2c18', [i * 0.24, 0.47, 0]); for (const y of [0.2, 0.74]) k.add(box(0.96, 0.08, 0.16), '#3d3b40', [0, y, 0]); k.add(ring(0.07, 0.018), GOLD, [0.34, 0.47, 0.09]).add(ring(0.07, 0.018), GOLD, [0.34, 0.47, -0.09]); break;
    case 'post': k.add(box(0.2, 1.2, 0.26), dk, [0, 0.6, 0]).add(box(0.28, 0.12, 0.34), st, [0, 1.24, 0]); break;
    case 'candle': { let y = 0; k.add(cyl(0.9, 1.05, 0.08, 16), '#8b7a4a', [0, 0.04, 0]); y = 0.9 + rnd * 1.4; k.add(cyl(0.42, 0.5, y, 14), '#efe2c2', [0, y / 2, 0]); for (let i = 0; i < 6; i++) k.add(ball(0.1, 7, 6), '#f4ead0', [Math.cos(i * 1.7) * 0.42, y * (0.35 + 0.1 * (i % 5)), Math.sin(i * 1.7) * 0.42], [0, 0, 0], [1, 2.4, 1]); k.add(cyl(0.025, 0.025, 0.2, 5), '#1d1512', [0, y + 0.08, 0]); break; }
    default: k.add(box(0.4, 0.4, 0.4), st, [0, 0.2, 0]);
  }
  return k.mesh(mat);
}
