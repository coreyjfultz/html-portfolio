// The figures themselves: eight hero classes (with the look the player chose), every monster and
// every boss, each posed and painted on a scenic round base.
import { Sculpt, lin } from './sculpt.js';
import * as A from './anatomy.js';
import { SKINS, HAIRS, STYLES, cleanFig } from './look.js';
const { add, mul, mix, sub, unit, frame, noise, rough, euler, mv, ARMS, STEEL, IRON, GOLD, BRONZE, BLACK, LEATHER, DARKLEATHER, WOOD, BONE, glow, cloth, shade, headAt } = A;

// ---- the base ------------------------------------------------------------------------------------
export function base(s, r = 0.4, team = '#c2362b', ground = 'stone', seed = 1) {
  s.soft(0).skin(null);
  s.paint('#1c1719', { rough: 0.42, edge: 0.7, vary: 0.02 }).cone([0, 0.03, 0], r + 0.03, r, 0.031, null, 0.01);
  s.paint(team, { rough: 0.4, edge: 0.5, vary: 0.03, wash: 0.5 }).ring([0, 0.056, 0], r - 0.004, 0.0125, null, 0.8);
  const rnd = (i) => noise(i * 7.31 + seed * 3.7, 2.5, seed + 0.5), R = r - 0.022;
  const C = { stone: ['#8d8579', '#6f685e'], earth: ['#6b5038', '#4d3827'], ash: ['#4b4343', '#8a3c22'], temple: ['#a3928f', '#7b5f6b'], cave: ['#6c7566', '#4d5a4c'] }[ground] || ['#8d8579', '#6f685e'];
  s.paint(C[1], { rough: 0.95, vary: 0.3 }).skin(rough(17, 0.016)).cone([0, 0.05, 0], R, R - 0.004, 0.021, null, 0.008).skin(null);
  if (ground === 'stone' || ground === 'temple') {
    s.group(() => {
      s.paint(C[0], { rough: 0.85, vary: 0.22, edge: 0.8 }).skin(rough(24, 0.006));
      const g = 0.158;
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const x = (a + (b & 1) * 0.5) * g, z = b * g * 0.86; if (Math.hypot(x, z) < r + 0.03 && rnd(a * 9 + b) > 0.2) s.box([x, 0.058 + rnd(a + b * 13) * 0.012, z], [g * 0.43, 0.017, g * 0.37], [rnd(a) * 0.12 - 0.06, rnd(b * 3 + a) * 0.25 - 0.12, rnd(b) * 0.12 - 0.06], 0.012); }
      s.skin(null).soft(0).cut(() => s.form([0, 0.06, 0], 0.75, (x, y, z) => R - Math.hypot(x, z)), true);
    });
  } else s.group(() => { s.paint(C[0], { rough: 0.9, vary: 0.25, edge: 0.8 }).soft(0.01).skin(rough(22, 0.012)); for (let i = 0; i < 9; i++) { const a = i * 2.4 + seed, q = R * (0.5 + rnd(i) * 0.42), k = 0.02 + rnd(i + 40) * 0.035; s.box([Math.sin(a) * q, 0.066, Math.cos(a) * q], [k, k * 0.7, k * 0.8], [rnd(i) * 2, a, rnd(i + 3)], k * 0.4); } s.skin(null); });
  // a tuft or two, glued on last
  s.soft(0).paint(ground === 'ash' ? '#d8632c' : ground === 'cave' ? '#7fa06a' : '#8e9a4a', { rough: 0.9, vary: 0.3 });
  for (let q = 0; q < 2; q++) { const a = seed * 1.7 + q * 2.3 + 2.2, x = Math.sin(a) * R * 0.8, z = Math.cos(a) * R * 0.8; for (let i = 0; i < 8; i++) { const b = i * 2.4, w = 0.03 * rnd(i + q * 9); s.limb([x + Math.sin(b) * w * 0.7, 0.06, z + Math.cos(b) * w * 0.7], [x + Math.sin(b) * (w + 0.022), 0.1 + rnd(i * 3 + q) * 0.055, z + Math.cos(b) * (w + 0.022)], 0.0105, 0.004); } }
}
const TOP = 0.07; // where the soles stand

// ---- heroes ---------------------------------------------------------------------------------------
function helm(s, j, metal, plume, o = {}) {
  headAt(s, j, () => {
    s.group(() => {
      s.paint(...metal).soft(0.02).ell([0, 0.03, -0.004], [0.101, 0.104, 0.112]).cone([0, -0.045, 0.004], 0.088, 0.099, 0.06).cone([0, -0.04, 0.06], 0.05, 0.068, 0.056);
      s.soft(0.006).limb([0, 0.136, 0.0], [0, 0.03, 0.118], 0.014, 0.016).limb([0, 0.03, 0.118], [0, -0.085, 0.112], 0.016, 0.01);
      s.paint('#120d0d', { rough: 0.9, wash: 0 }).soft(0.003).cut(() => { s.both((x) => s.box([x * 0.045, 0.012, 0.11], [0.034, 0.0095, 0.05], [0, x * 0.45, x * -0.12], 0.004)); for (let i = 0; i < 3; i++) s.both((x) => s.ball([x * (0.028 + (i % 2) * 0.014), -0.032 - i * 0.02, 0.112], 0.0075)); });
    });
    s.soft(0).paint(...(o.trim || GOLD)).ring([0, 0.035, 0], 0.103, 0.0095, [0.1, 0, 0], 1.2);
    if (plume) s.group(() => { s.paint(plume, { rough: 0.75, edge: 0.7 }).soft(0.025).skin((x, y, z) => Math.sin(x * 160 + z * 70 + y * 30) * 0.004).tube([[0, 0.13, 0.03], [0, 0.205, -0.03], [0, 0.2, -0.12], [0, 0.08, -0.19], [0, -0.04, -0.2]], (t) => 0.028 + 0.02 * Math.sin(t * 3.1)).skin(null); });
  });
}
function tabard(s, j, color, w = 0.062, h = 0.3, trim) {
  const b = j.bulk, z = 0.088 * b + 0.012;
  const f = (sg) => (x, y, zz) => { const t = Math.min(1, Math.max(0, -y / h)); return Math.max(Math.abs(x) - w * (0.85 + 0.35 * t) * b, Math.abs(zz - sg * (0.03 * t + 0.012 * Math.sin(x * 60 + t * 4) * t)) - 0.0095, y, -h - y + Math.abs(x) * 0.5) * 0.85; };
  const o = s.world([0, j.hip[1] + 0.03, 0])[1];
  const m = cloth(color, trim ? { alt: trim, pat: (x, y) => (Math.abs(Math.abs(x - s.T.t[0]) - 0) > 9 ? 1 : 0) } : {});
  s.soft(0).paint(...m).form([j.hip[0], j.hip[1] + 0.03, j.hip[2] + z], 0.4, f(1)).form([j.hip[0], j.hip[1] + 0.03, j.hip[2] - z], 0.4, f(-1));
  return o;
}
const HERO = {
  fighter(s, c, L, k) {
    const j = k.rig({ hip: [0, 0.455, 0], chest: [0.005, 0.655, 0.015], chestR: [0.05, 0.32, 0], head: [0, 0.915, 0.035], headR: [0.05, 0.12, 0], hands: [[-0.265, 0.7, 0.05], [0.185, 0.575, 0.2]], feet: [[-0.135, 0, -0.07], [0.12, 0, 0.11]], hipR: [0, 0.2, 0], elbow: [[-0.8, -0.5, -0.4], [0.9, -0.5, -0.1]], toes: [-0.6, 0.15] });
    A.legs(s, j, ['#59524e', {}], null); A.greaves(s, j, L.metal, GOLD);
    A.torso(s, j, ['#5a5f66', { metal: 0.6, rough: 0.5 }]); A.tassets(s, j, L.metal, GOLD); tabard(s, j, c, 0.056, 0.29);
    A.plateChest(s, j, L.metal, GOLD); A.belt(s, j, LEATHER, GOLD, 1.08);
    A.arms(s, j, ['#5a5f66', { metal: 0.6, rough: 0.5 }]); A.gauntlets(s, j, L.metal, GOLD); s.both((x) => A.pauldron(s, j, j.side[x], L.metal, GOLD));
    A.fist(s, j.R, L.metal, 1.1 * j.bulk, [-0.22, 1, 0.12]); A.fist(s, j.L, L.metal, 1.1 * j.bulk);
    if (L.bare) { A.face(s, j, L.skin, L.face); A.hair(s, j, L.hair, L.style); A.beard(s, j, L.hair, L.beard); } else { s.paint(...L.metal).soft(0).limb(add(j.chest, [0, 0.1, 0]), j.head, 0.05 * j.bulk); helm(s, j, L.metal, c); if (L.beard === 'braids' || L.beard === 'full') A.beard(s, j, L.hair, L.beard); }
    A.cape(s, add(j.chest, [0, 0.105 * j.F.tor, -0.005]), cloth(c, {}), { h: j.chest[1] + 0.03, r0: 0.128 * j.bulk, r1: 0.235 * j.F.w, sway: [0.05, -0.09], arc: 1.2, arc1: 1.12, trim: '#e8c46a' });
    s.at(j.R.grip, frame([-0.22, 1, 0.12], [0.6, 0, 0.8]), () => ARMS.sword(s, L.metal === GOLD || L.metal === BRONZE ? STEEL : L.metal, 0.46, 0.034), k.gear);
    s.at(add(j.L.hand, [0.012, 0.02, 0.055]), [0.02, 0.35, 0.04], () => A.shield(s, cloth(c, { rough: 0.45, edge: 0.8 }), GOLD, { mark: 'cross' }), k.gear * 1.12);
  },
  barbarian(s, c, L, k) {
    const j = k.rig({ bulk: 1.12, hip: [0, 0.44, 0], chest: [0, 0.65, 0.025], chestR: [0.12, -0.28, 0], head: [0.005, 0.9, 0.065], headR: [0.08, 0.1, 0], hands: [[-0.22, 0.545, 0.16], [0.165, 0.71, 0.18]], feet: [[-0.17, 0, 0.1], [0.165, 0, -0.07]], elbow: [[-0.9, -0.5, -0.4], [0.9, -0.6, 0]], toes: [-0.3, 0.7] });
    A.legs(s, j, ['#6a4a34', { rough: 0.7 }], LEATHER); s.skin(A.fur).paint('#9a8160', { rough: 0.95, edge: 0.8 }).soft(0.01); for (const q of [j.R, j.L]) s.limb(mix(q.kn, q.an, 0.3), mix(q.kn, q.an, 0.62), 0.058 * j.bulk, 0.054 * j.bulk); s.skin(null);
    A.muscle(s, j, L.skin); A.arms(s, j, L.skin, { hand: L.skin, r: 1.14 });
    s.paint(...LEATHER).soft(0.008); for (const q of [j.R, j.L]) s.limb(mix(q.el, q.hand, 0.42), mix(q.el, q.hand, 0.88), 0.042 * j.bulk, 0.036 * j.bulk); s.paint(...L.metal).soft(0); for (const q of [j.R, j.L]) s.ring(mix(q.el, q.hand, 0.45), 0.043 * j.bulk, 0.009, frame(q.fore)).ring(mix(q.el, q.hand, 0.86), 0.037 * j.bulk, 0.009, frame(q.fore));
    A.skirt(s, add(j.hip, [0, 0.035, 0]), cloth(c, {}), { h: 0.2 * j.F.leg + 0.02, r0: 0.105 * j.bulk, r1: 0.155 * j.bulk, n: 6, amp: 0.014, rag: 0.4, trim: '#f0dcae' });
    A.belt(s, j, DARKLEATHER, null, 1.1, 0.03); s.at(add(j.hip, [0, 0.025, 0.1 * j.bulk]), [0.1, 0, 0], () => A.skull(s, BONE, null, 1), 0.42);
    A.strap(s, j, DARKLEATHER, -1);
    s.group(() => { s.paint('#8d7150', { rough: 0.95, edge: 0.9, vary: 0.25 }).soft(0.05).skin(A.fur); const up = add(j.chest, [0, 0.098, -0.02]); s.both((x) => s.ell(add(j.side[x].sh, [x * 0.004, 0.026, -0.006]), [0.082 * j.bulk, 0.058, 0.08 * j.bulk])); s.limb(add(up, [-0.09, -0.005, -0.035]), add(up, [0.09, -0.005, -0.035]), 0.062).ell(add(up, [0, -0.1, -0.075]), [0.11, 0.13, 0.04]); s.skin(null); });
    A.face(s, j, L.skin, { ...L.face, jaw: 1.12, brow: 1.2, neck: 0.055 }); A.hair(s, j, L.hair, L.style); A.beard(s, j, L.hair, L.beard);
    if (!L.bare) headAt(s, j, () => { s.paint(...L.metal).soft(0).ring([0, 0.052, -0.006], 0.092, 0.0125, [0.16, 0, 0], 1.3); s.paint(...BONE).both((x) => s.tube([[x * 0.088, 0.066, 0], [x * 0.145, 0.085, 0.01], [x * 0.175, 0.15, 0.03], [x * 0.165, 0.2, 0.05]], (t) => 0.027 - t * 0.021)); });
    const a = j.R.grip, b = j.L.grip, d = unit(sub(b, a));
    s.at(add(a, mul(d, 0.16)), frame(d, [0.1, 0.3, 1]), () => ARMS.greataxe(s, L.metal === GOLD || L.metal === BRONZE ? STEEL : L.metal, GOLD), k.gear * 1.12);
  },
  rogue(s, c, L, k) {
    const j = k.rig({ hip: [0, 0.415, -0.01], chest: [0.01, 0.6, 0.05], chestR: [0.32, 0.35, 0], head: [0.01, 0.84, 0.125], headR: [0.08, -0.05, 0], hipR: [0.1, 0.25, 0], hands: [[-0.235, 0.62, 0.17], [0.23, 0.47, 0.2]], feet: [[-0.15, 0, -0.14], [0.13, 0, 0.13]], elbow: [[-0.9, 0.1, -0.5], [0.8, -0.4, -0.7]], toes: [-0.8, 0.1] });
    A.legs(s, j, ['#3f3a44', {}], DARKLEATHER); A.torso(s, j, ['#54392a', { rough: 0.55, edge: 0.8 }]);
    A.skirt(s, add(j.hip, [0, 0.04, 0]), ['#54392a', { rough: 0.55, edge: 0.8 }], { h: 0.13, r0: 0.1 * j.bulk, r1: 0.135 * j.bulk, n: 5, amp: 0.01, open: 0.25 });
    A.arms(s, j, ['#4a4450', {}], { hand: DARKLEATHER, fore: DARKLEATHER }); A.strap(s, j, LEATHER, 1); A.strap(s, j, LEATHER, -1); A.belt(s, j, DARKLEATHER, L.metal, 1.04, 0.03); A.pouch(s, j, 0.095 * j.bulk, 0.045); A.pouch(s, j, -0.1 * j.bulk, 0.03);
    s.at(j.chest, j.cr, () => { for (let i = 0; i < 3; i++) s.at([0.045 - i * 0.032, -0.005 - i * 0.032 + 0.02, 0.1 * j.bulk], [0, 0, 0.85], () => { s.paint(...L.metal).soft(0).box([0, 0, 0], [0.0095, 0.03, 0.009], null, 0.003); }); });
    A.face(s, j, L.skin, L.face); A.beard(s, j, L.hair, L.beard === 'braids' ? 'full' : L.beard);
    if (L.bare) A.hair(s, j, L.hair, L.style); else { A.hood(s, j, cloth(c, {}), { deep: 0.95 }); headAt(s, j, () => s.paint('#2c2630', { rough: 0.85 }).soft(0.015).group(() => s.soft(0.02).ell([0, -0.043, 0.035], [0.068, 0.036, 0.068]).ell([0, -0.075, 0.01], [0.07, 0.04, 0.075]))); }
    A.cape(s, add(j.chest, [0, 0.085, -0.012]), cloth(c, {}), { h: j.chest[1] - 0.09, r0: 0.118 * j.bulk, r1: 0.215 * j.F.w, sway: [-0.1, -0.2], arc: 1.25, arc1: 1.0, rag: 0.35, n: 5, rot: [0.1, 0.15, 0] });
    s.at(j.R.grip, frame([-0.15, 0.55, 0.85], [0, 1, 0]), () => ARMS.dagger(s, STEEL), k.gear * 1.2); s.at(j.L.grip, frame([0.25, -0.1, 1], [0, 1, 0]), () => ARMS.dagger(s, STEEL), k.gear * 1.2);
  },
  wizard(s, c, L, k) {
    const j = k.rig({ hip: [0, 0.46, 0], chest: [0, 0.655, 0.0], chestR: [-0.02, -0.12, 0], head: [0, 0.905, 0.03], headR: [0.06, 0.1, 0.03], hands: [[-0.255, 0.6, 0.12], [0.24, 0.63, 0.2]], feet: [[-0.08, 0, 0.1], [0.09, 0, 0.05]], elbow: [[-0.7, -0.8, -0.3], [0.8, -0.9, -0.1]] });
    const robe = cloth(c, {}), dark = cloth(shade(c, 0.55), {});
    for (const q of [j.R, j.L]) A.foot(s, j, q, DARKLEATHER, 1, false);
    A.torso(s, j, robe); A.skirt(s, add(j.hip, [0, 0.08, 0]), robe, { h: j.hip[1] + 0.05, r0: 0.088 * j.bulk, r1: 0.215 * j.F.w, n: 7, amp: 0.021, trim: '#f0cf74', sway: [0.02, -0.03] });
    // an open over-robe
    A.cape(s, add(j.chest, [0, 0.1, 0]), dark, { h: j.chest[1] + 0.03, r0: 0.123 * j.bulk, r1: 0.262 * j.F.w, arc: 2.0, arc1: 2.3, n: 7, amp: 0.02, sway: [0.03, -0.06], trim: '#f0cf74', seed: 4 });
    s.group(() => s.paint(...dark).soft(0.03).limb(add(j.R.sh, [0, 0.02, 0]), add(j.L.sh, [0, 0.02, 0]), 0.056 * j.bulk).ell(add(j.chest, [0, 0.085, -0.02]), [0.1, 0.045, 0.085]));
    for (const q of [j.R, j.L]) { s.group(() => { s.paint(...dark).soft(0.03).limb(q.sh, q.el, 0.05 * j.bulk, 0.052).limb(q.el, mix(q.el, q.hand, 0.82), 0.05, 0.058).tube([mix(q.el, q.hand, 0.7), add(mix(q.el, q.hand, 0.78), [0, -0.1, -0.012])], (t) => 0.046 - t * 0.026); s.soft(0.008).cut(() => s.ell(add(mix(q.el, q.hand, 1.0), [0, -0.012, 0]), [0.044, 0.05, 0.044], frame(q.fore))); }); s.paint('#f0cf74', { rough: 0.5 }).soft(0).ring(mix(q.el, q.hand, 0.88), 0.049, 0.0085, frame(q.fore)); s.paint(...robe).limb(q.el, mix(q.el, q.hand, 0.95), 0.026); }
    A.fist(s, j.R, L.skin, 1, [0.02, 1, 0.05]); A.openHand(s, j.L, L.skin, 1.05, [0.25, 1, 0.25]);
    A.belt(s, j, LEATHER, L.metal, 1.06, 0.045); s.at(add(j.hip, [0.115 * j.bulk, -0.045, 0.06]), [0.1, 0.9, 0.1], () => A.book(s, '#6d2433', 0.72), k.gear); A.pouch(s, j, -0.1 * j.bulk, 0.05);
    A.face(s, j, L.skin, { ...L.face, nose: 1.25, browHair: [L.hair, {}] }); A.hair(s, j, L.hair, L.style === 'mohawk' && !L.bare ? 'long' : L.style); A.beard(s, j, L.hair, L.beard === 'full' ? 'long' : L.beard);
    if (!L.bare) headAt(s, j, () => { s.group(() => { s.paint(...robe).soft(0.014).skin((x, y, z) => Math.sin(y * 70 + Math.atan2(x, z) * 2) * 0.0028); s.form([0, 0.06, -0.005], 0.2, (x, y, z) => { const a = Math.atan2(x, z), q = Math.hypot(x, z), R = 0.178 + 0.012 * Math.sin(a * 3 + 1); return Math.max(q - R, Math.abs(y - 0.018 * Math.sin(a * 2 + 0.6) * (q / 0.17) + q * q * 0.9 - 0.012) - 0.0095) * 0.8; }); s.tube([[0, 0.065, -0.005], [0.004, 0.15, -0.012], [0.018, 0.235, -0.04], [0.05, 0.3, -0.09], [0.075, 0.305, -0.145]], (t) => 0.104 * (1 - t) ** 0.9 + 0.012); s.skin(null); }); s.paint(...DARKLEATHER).soft(0).ring([0.001, 0.088, -0.006], 0.098, 0.0145, null, 1.5).paint(...GOLD).box([0.02, 0.09, 0.093], [0.02, 0.019, 0.008], null, 0.004); });
    s.at(j.R.grip, frame([0.02, 1, 0.05]), () => ARMS.staff(s, '#7fe3ff', 'claw'), k.gear * 1.12);
    s.at(add(j.L.grip, [0.012, 0.07, 0.01]), null, () => A.flame(s, '#4fc4ff', '#e8fbff', 0.85), k.gear);
  },
  cleric(s, c, L, k) {
    const j = k.rig({ hip: [0, 0.455, 0], chest: [0, 0.65, 0.01], chestR: [0, 0.2, 0], head: [0, 0.905, 0.03], headR: [-0.02, 0.05, 0], hands: [[-0.27, 0.79, 0.09], [0.19, 0.55, 0.18]], feet: [[-0.11, 0, 0.0], [0.11, 0, 0.09]], elbow: [[-1, -0.6, 0], [0.9, -0.6, -0.2]] });
    const white = cloth('#e4dac4', { wash: 1.1 }), chain = ['#7d838b', { metal: 0.7, rough: 0.45, edge: 1 }];
    A.legs(s, j, chain, null); A.greaves(s, j, L.metal, GOLD); A.torso(s, j, chain); s.skin(A.rings); A.arms(s, j, chain); s.skin(null);
    A.skirt(s, add(j.hip, [0, 0.07, 0]), white, { h: j.hip[1] - 0.03, r0: 0.095 * j.bulk, r1: 0.205 * j.F.w, n: 6, amp: 0.019, trim: '#d9a441', sway: [0.02, -0.02] });
    s.at(j.chest, j.cr, () => s.paint(...white).soft(0.03).ell([0, 0.0, 0.002], [0.128 * j.bulk, 0.124, 0.1 * j.bulk]));
    const z = 0.1 * j.bulk; s.paint(...cloth(c, {})).soft(0).form([j.hip[0], j.hip[1] + 0.19, 0], 0.62, (x, y, zz) => { const t = Math.min(1, Math.max(0, -y / 0.5)); return Math.max(Math.abs(x) - 0.046 - t * 0.012, Math.abs(zz - z - 0.012 - Math.max(0, t - 0.32) * 0.15 - 0.008 * Math.sin(x * 50 + t * 6) * t) - 0.0095, y, -y - (j.hip[1] + 0.12) + Math.abs(x) * 0.4 - 0) * 0.8; });
    s.at(add(j.hip, [0, 0.0, z + 0.045]), [Math.PI / 2 - 0.12, 0, 0], () => { s.paint(...GOLD).cone([0, 0, 0], 0.03, 0.03, 0.007).both((x) => s.box([0, 0, x * 0.043], [0.007, 0.006, 0.013], null, 0.002).box([x * 0.043, 0, 0], [0.013, 0.006, 0.007], null, 0.002)); });
    A.belt(s, j, LEATHER, null, 1.12, 0.06); A.gauntlets(s, j, L.metal, GOLD); s.both((x) => A.pauldron(s, j, j.side[x], L.metal, GOLD, 0.94)); A.fist(s, j.R, L.metal, 1.05, [-0.1, 1, -0.05]); A.fist(s, j.L, L.metal, 1.05);
    A.cape(s, add(j.chest, [0, 0.1, -0.006]), cloth(c, {}), { h: j.chest[1] + 0.02, r0: 0.125 * j.bulk, r1: 0.24 * j.F.w, sway: [0.0, -0.08], trim: '#f0d27c', arc: 1.15, arc1: 1.05, seed: 2 });
    // a high collar with a gilded sun behind the head
    s.at(add(j.chest, [0, 0.115, -0.03]), [0.12, 0, 0], () => s.paint(...cloth(shade(c, 0.75), {})).soft(0).form([0, 0.045, 0], 0.16, (x, y, zz) => Math.max(Math.abs(Math.hypot(x, zz * 1.15) - 0.095 - y * 0.35) - 0.01, Math.abs(y) - 0.05, zz + 0.0 - 0.035) * 0.8));
    s.at(add(j.head, [0, 0.03, -0.125]), [0, 0, 0], () => { s.paint(...GOLD).soft(0).ring([0, 0, 0], 0.125, 0.0115, [Math.PI / 2, 0, 0]); for (let i = 0; i < 12; i++) { const a = i * 0.5236; if (Math.cos(a) > -0.8) s.cone([Math.sin(a) * 0.158, Math.cos(a) * 0.158, 0], 0.0145, 0.002, 0.026 + (i % 2) * 0.01, [0, 0, -a]); } }, j.F.head);
    A.face(s, j, L.skin, L.face); A.hair(s, j, L.hair, L.style); A.beard(s, j, L.hair, L.beard);
    if (!L.bare) headAt(s, j, () => { s.paint(...GOLD).soft(0).ring([0, 0.045, -0.004], 0.0945, 0.0095, [0.14, 0, 0], 1.6).paint(...glow('#ffe28a')).ball([0, 0.062, 0.092], 0.0125); });
    s.at(j.R.grip, frame([-0.1, 1, -0.05]), () => ARMS.mace(s, L.metal), k.gear * 1.15); s.at(add(j.L.hand, [0.012, 0.01, 0.058]), [0.04, 0.3, 0], () => A.shield(s, white, GOLD, { kind: 'round', mark: 'sun', ink: c }), k.gear * 1.05);
  },
  ranger(s, c, L, k) {
    const j = k.rig({ hip: [0, 0.45, 0], chest: [0, 0.65, 0.0], chestR: [0, -0.95, 0], hipR: [0, -0.5, 0], head: [0.0, 0.905, 0.025], headR: [0, 0.12, 0], hands: [[-0.09, 0.765, 0.0], [0.14, 0.745, 0.31]], feet: [[-0.12, 0, -0.1], [0.12, 0, 0.12]], elbow: [[-0.9, 0.1, -0.55], [0.5, -0.8, 0]], toes: [-1.1, 0.2] });
    const green = cloth(c, {}), tunic = cloth('#6a6f4a', {});
    A.legs(s, j, ['#5c4a36', {}], LEATHER); A.torso(s, j, tunic); A.skirt(s, add(j.hip, [0, 0.05, 0]), tunic, { h: 0.17, r0: 0.098 * j.bulk, r1: 0.15 * j.bulk, n: 6, amp: 0.012, trim: '#c9b071' });
    A.arms(s, j, tunic, { hand: L.skin, fore: LEATHER }); A.belt(s, j, LEATHER, L.metal, 1.06, 0.03); A.pouch(s, j, 0.1 * j.bulk, 0.03); A.strap(s, j, LEATHER, 1); s.paint(...LEATHER).soft(0.03).group(() => s.ell(add(j.L.sh, [0, 0.012, 0]), [0.064 * j.bulk, 0.05, 0.064 * j.bulk])); A.quiver(s, j);
    A.face(s, j, L.skin, L.face); A.beard(s, j, L.hair, L.beard);
    if (L.bare) A.hair(s, j, L.hair, L.style); else { headAt(s, j, () => s.paint(L.hair, { rough: 0.6 }).soft(0.02).group(() => s.both((x) => s.tube([[x * 0.05, 0.075, 0.07], [x * 0.078, 0.02, 0.045], [x * 0.076, -0.07, 0.045]], (t) => 0.018 - t * 0.008)))); A.hood(s, j, green); }
    A.cape(s, add(j.chest, [0, 0.09, 0]), green, { h: j.chest[1] - 0.01, r0: 0.128 * j.bulk, r1: 0.235 * j.F.w, sway: [-0.08, -0.13], arc: 1.3, arc1: 1.1, rot: [0, -0.35, 0], trim: '#e8dcae', n: 6 });
    const g = j.L.grip, to = [0.05, -0.02, 1];
    s.at(g, frame([0.16, 1, 0.0], to), () => { A.bow(s, 0.36); const h = [(j.R.grip[0] - g[0]) / k.gear, 0, 0]; }, k.gear);
    const tip = (y) => { const f = frame([0.16, 1, 0], to); return add(g, mul(mv(f, [0, y, -0.085]), k.gear)); };
    A.line(s, tip(0.36), j.R.grip); A.line(s, tip(-0.36), j.R.grip); A.arrow(s, j.R.grip, add(g, [0.012, 0.012, 0.09]));
  },
  bard(s, c, L, k) {
    const j = k.rig({ hip: [0.01, 0.455, 0], chest: [-0.005, 0.655, 0.0], chestR: [-0.06, 0.15, 0.06], head: [-0.015, 0.905, 0.02], headR: [-0.08, -0.15, 0.1], hands: [[-0.06, 0.565, 0.17], [0.235, 0.72, 0.17]], feet: [[-0.09, 0, 0.0], [0.15, 0, 0.12]], elbow: [[-1, -0.35, -0.2], [0.9, -0.8, 0]], toes: [-0.5, 0.5] });
    const coat = cloth(c, {}), cream = cloth('#efe2c6', {});
    A.legs(s, j, cloth(shade(c, 0.5), {}), LEATHER); A.torso(s, j, coat); A.skirt(s, add(j.hip, [0, 0.05, 0]), coat, { h: 0.19, r0: 0.098 * j.bulk, r1: 0.17 * j.bulk, n: 6, amp: 0.014, trim: '#f0cf74', open: 0.35 });
    for (const q of [j.R, j.L]) { s.group(() => { s.paint(...coat).soft(0.02).skin((x, y, z) => Math.sin(Math.atan2(x, z) * 9) * 0.005).ell(mix(q.sh, q.el, 0.32), [0.071 * j.bulk, 0.073, 0.071 * j.bulk]).skin(null); }); s.paint(...cream).soft(0.012).limb(mix(q.sh, q.el, 0.7), q.el, 0.043 * j.bulk, 0.036 * j.bulk).limb(q.el, q.hand, 0.036 * j.bulk, 0.035 * j.bulk); s.paint(...GOLD).soft(0).ring(mix(q.sh, q.el, 0.78), 0.046 * j.bulk, 0.0095, frame(sub(q.el, q.sh))); s.paint(...cream).ring(mix(q.el, q.hand, 0.92), 0.034 * j.bulk, 0.015, frame(q.fore)); A.fist(s, q, L.skin, 0.98); }
    s.at(j.chest, j.cr, () => { s.paint(...cream).soft(0.01).skin((x, y) => Math.sin(y * 170) * 0.005).ell([0, 0.045, 0.078 * j.bulk], [0.036, 0.075, 0.03]).skin(null); s.paint(...GOLD).soft(0); for (let i = 0; i < 3; i++) s.both((x) => s.ball([x * 0.05, 0.05 - i * 0.045, 0.088 * j.bulk], 0.0095)); });
    A.belt(s, j, DARKLEATHER, L.metal, 1.06, 0.03);
    A.face(s, j, L.skin, { ...L.face, browHair: [L.hair, {}] }); A.hair(s, j, L.hair, L.style); A.beard(s, j, L.hair, L.beard);
    if (!L.bare) headAt(s, j, () => s.at([0, 0.075, -0.005], [-0.1, 0, 0.2], () => { s.group(() => { s.paint(...coat).soft(0.02); s.form([0, 0, 0], 0.22, (x, y, z) => { const a = Math.atan2(x, z), q = Math.hypot(x, z); return Math.max(q - 0.175 + 0.02 * Math.cos(a * 2), Math.abs(y - 0.035 * Math.max(0, Math.sin(a)) * (q / 0.17) ** 2 - 0.006) - 0.0095) * 0.8; }); s.ell([0, 0.038, -0.004], [0.102, 0.05, 0.104]); }); s.paint(...GOLD).soft(0).ring([0, 0.022, -0.002], 0.1, 0.0115, null, 1.3); s.paint('#f7efdc', { rough: 0.8 }).soft(0.012).group(() => { s.tube([[0.092, 0.03, 0.02], [0.13, 0.13, -0.03], [0.1, 0.19, -0.13], [0.03, 0.17, -0.21]], (t) => 0.013 + 0.024 * Math.sin(t * 2.9)); }); }));
    A.cape(s, add(j.chest, [0, 0.095, -0.006]), cloth('#5a2338', {}), { h: 0.42 * j.F.tor, r0: 0.122 * j.bulk, r1: 0.225 * j.F.w, sway: [-0.09, -0.12], trim: '#f0cf74', arc: 1.15, arc1: 0.95 });
    // the lute, held across the body with its neck by the left hand
    const nb = j.L.grip, bd = add(j.R.grip, [0.02, -0.02, -0.005]), d = unit(sub(nb, bd));
    s.at(bd, frame(d, [0, 0.1, 1]), () => { s.group(() => { s.paint('#a8622a', { rough: 0.35, edge: 0.8 }).soft(0.012).skin((x, y, z) => Math.sin(Math.atan2(x, -z) * 12) * 0.0024).ell([0, -0.015, -0.012], [0.094, 0.115, 0.07]).skin(null).soft(0.003).cut(() => s.box([0, 0, 0.05], [0.2, 0.2, 0.045]), true); }); s.paint('#e2b978', { rough: 0.4 }).soft(0).form([0, -0.015, 0.006], 0.12, (x, y, z) => Math.max((Math.hypot(x / 0.091, y / 0.112) - 1) * 0.09, Math.abs(z) - 0.0085)); s.paint(...DARKLEATHER).cone([0, 0.012, 0.0125], 0.027, 0.027, 0.0075, [Math.PI / 2, 0, 0]); s.paint('#4a2a18', { rough: 0.4 }).box([0, 0.2, 0.008], [0.0155, 0.125, 0.0125], null, 0.004).box([0, 0.335, -0.018], [0.02, 0.036, 0.0125], [-0.85, 0, 0], 0.004).box([0, -0.075, 0.017], [0.034, 0.0075, 0.007], null, 0.002); s.paint(...GOLD).both((x) => { for (let i = 0; i < 2; i++) s.ball([x * 0.028, 0.325 + i * 0.025, -0.012 - i * 0.02], 0.0095); }); }, k.gear);
  },
  warlock(s, c, L, k) {
    const j = k.rig({ hip: [0, 0.46, 0], chest: [0, 0.655, 0.02], chestR: [0.12, 0.12, 0], head: [0, 0.895, 0.075], headR: [0.12, 0, 0], hands: [[-0.25, 0.7, 0.17], [0.215, 0.575, 0.2]], feet: [[-0.09, 0, 0.09], [0.09, 0, 0.03]], elbow: [[-1, -0.6, -0.1], [0.9, -0.7, -0.2]] });
    const robe = cloth('#352a40', { edge: 0.7 }), hi = cloth(c, {}), fel = '#a6ff4f';
    A.torso(s, j, robe); A.skirt(s, add(j.hip, [0, 0.08, 0]), robe, { h: j.hip[1] + 0.07, r0: 0.09 * j.bulk, r1: 0.215 * j.F.w, n: 7, amp: 0.024, rag: 0.24, sway: [-0.03, -0.05], seed: 3 });
    s.paint(...hi).soft(0).form([0, j.hip[1] + 0.05, 0], 0.5, (x, y, z) => { const t = Math.min(1, Math.max(0, -y / 0.42)); return Math.max(Math.abs(x) - 0.05 - 0.02 * t, Math.abs(z - 0.098 * j.bulk - 0.105 * t * j.F.w - 0.012 * Math.sin(x * 70 + t * 5) * t) - 0.011, y, -y - 0.3 * j.F.leg - 0.13 * noise(x * 40 + 5, 1, 1)) * 0.8; });
    A.arms(s, j, robe, {}); for (const q of [j.R, j.L]) s.group(() => { s.paint(...robe).soft(0.03).limb(q.el, mix(q.el, q.hand, 0.75), 0.044, 0.056).tube([mix(q.el, q.hand, 0.65), add(mix(q.el, q.hand, 0.7), [0, -0.115, -0.02])], (t) => 0.043 - t * 0.03); });
    A.openHand(s, j.R, L.skin, 1.05, [-0.2, 1, 0.3]); A.openHand(s, j.L, L.skin, 1.05, [0.1, 1, 0.55]);
    A.belt(s, j, DARKLEATHER, null, 1.08, 0.05); s.at(add(j.hip, [0, 0.045, 0.105 * j.bulk]), [0.1, 0, 0], () => A.skull(s, BONE, fel), 0.4); s.paint(...L.metal).both((x) => s.tube([[x * 0.04, j.hip[1] + 0.03, 0.1], [x * 0.09, j.hip[1] - 0.02, 0.1], [x * 0.115, j.hip[1] + 0.03, 0.03]], 0.0085));
    s.paint(...L.metal).soft(0); s.both((x) => { const q = j.side[x]; s.group(() => { s.soft(0.01).ell(add(q.sh, [x * 0.01, 0.02, 0]), [0.074 * j.bulk, 0.05, 0.072 * j.bulk]); for (let i = 0; i < 3; i++) s.tube([add(q.sh, [x * (0.02 + i * 0.022), 0.055 - i * 0.01, -0.01]), add(q.sh, [x * (0.05 + i * 0.035), 0.115 - i * 0.02, -0.02]), add(q.sh, [x * (0.055 + i * 0.045), 0.165 - i * 0.04, -0.04])], (t) => 0.018 - t * 0.014); }); });
    A.face(s, j, L.skin, { ...L.face, eyes: L.bare ? null : fel }); A.beard(s, j, L.hair, L.beard);
    if (L.bare) A.hair(s, j, L.hair, L.style); else A.hood(s, j, robe, { deep: 0.95, point: 0.6 });
    headAt(s, j, () => s.paint('#6b5a50', { rough: 0.5, edge: 1 }).soft(0).skin((x, y) => Math.sin(y * 210) * 0.0028).both((x) => s.tube([[x * 0.07, 0.085, 0.01], [x * 0.125, 0.125, -0.01], [x * 0.165, 0.09, -0.055], [x * 0.155, 0.03, -0.03], [x * 0.145, 0.0, 0.035]], (t) => 0.029 - t * 0.023)).skin(null));
    A.cape(s, add(j.chest, [0, 0.095, -0.008]), hi, { h: j.chest[1] + 0.03, r0: 0.122 * j.bulk, r1: 0.25 * j.F.w, sway: [0.09, -0.12], rag: 0.35, arc: 1.2, arc1: 1.1, seed: 6 });
    s.at(add(j.R.grip, [-0.012, 0.075, 0.03]), null, () => A.flame(s, '#6fe02a', '#f0ffc0', 1.05), k.gear);
    s.at(add(j.L.grip, [0.015, 0.105, 0.035]), [-0.75, -0.25, 0], () => { s.soft(0); s.both((x) => s.at([x * 0.052, 0, 0], [0, x * -0.38, 0], () => { s.paint('#4a1f5c', { rough: 0.5, edge: 0.8 }).box([0, 0, -0.011], [0.055, 0.075, 0.0085], null, 0.004).paint('#eadbb2', { edge: 0.2 }).box([-x * 0.002, 0, 0.007], [0.05, 0.069, 0.011], null, 0.004); s.paint(...glow(fel)); for (let i = 0; i < 3; i++) s.box([0, 0.036 - i * 0.034, 0.0185], [0.03 - i * 0.004, 0.0055, 0.004], [0, 0, 0.1 * i], 0.001); })); }, k.gear * 1.1);
  },
};
export function hero({ cls, anc, color, fig }) {
  color = shade(color, 0.86);
  const f = cleanFig(fig, cls, anc), F = A.FRAMES[anc] || A.FRAMES.human, s = new Sculpt(), sk = (SKINS[anc] || SKINS.human)[f[0]];
  const L = { skin: [sk, { rough: 0.55, edge: 0.35, vary: 0.06, wash: 0.85 }], hair: HAIRS[f[1]], style: STYLES.hair[f[2]], beard: STYLES.beard[f[3]], bare: f[4], metal: [STEEL, GOLD, BRONZE, BLACK][f[5]], face: { ear: anc === 'elf' ? 'point' : anc === 'orc' ? 'point' : anc === 'halfling' ? 'point' : 'round', tusks: anc === 'orc', jaw: anc === 'orc' ? 1.18 : anc === 'dwarf' ? 1.12 : anc === 'elf' ? 0.88 : 1, nose: anc === 'dwarf' ? 1.35 : anc === 'orc' ? 1.15 : 1, brow: anc === 'orc' ? 1.3 : 1 } };
  if (anc === 'halfling') L.face.ear = 'round';
  base(s, 0.4, shade(color, 1.16), 'stone', cls.length + anc.length);
  s.at([0, TOP, 0], null, () => (HERO[cls] || HERO.fighter)(s, color, L, { rig: (o) => A.rig({ ...o, frame: F }), gear: F.gear }), 1.1);
  return s;
}

// ---- monsters ----------------------------------------------------------------------------------------
const hide = (c, o) => [c, { rough: 0.58, edge: 0.45, vary: 0.14, wash: 1.1, ...o }];
const weapon = (s, j, gear, k = 1, dir = [-0.2, 1, 0.25]) => {
  if (gear === 'bow') { const g = j.L.grip || j.L.hand, to = [0, 0, 1], f = frame([0.15, 1, 0], to); s.at(g, f, () => A.bow(s, 0.3), k); const tip = (y) => add(g, mul(mv(f, [0, y, -0.085]), k)); A.line(s, tip(0.3), j.R.grip); A.line(s, tip(-0.3), j.R.grip); A.arrow(s, j.R.grip, add(g, [0, 0.012, 0.09])); return; }
  const f = ARMS[{ sword: 'scimitar', axe: 'cleaver', staff: 'staff', dagger: 'dagger', halberd: 'halberd', club: 'club' }[gear]];
  if (f) s.at(j.R.grip, frame(dir, [0.7, 0, 0.7]), () => f(s), k);
};
const archer = { chestR: [0, -0.9, 0], hipR: [0, -0.4, 0], hands: [[-0.09, 0.75, 0.03], [0.13, 0.73, 0.29]], elbow: [[-0.9, 0.1, -0.5], [0.5, -0.8, 0]] };
function bones(s, c, o = {}) {
  const m = [c, { rough: 0.62, edge: 0.6, wash: 1.25, vary: 0.12 }], j = A.rig({ hip: [0, 0.45, 0], chest: [0, 0.65, 0.02], chestR: [0.1, 0.25, 0], head: [0, 0.885, 0.06], hands: [[-0.26, 0.66, 0.14], [0.21, 0.5, 0.17]], feet: [[-0.12, 0, -0.06], [0.11, 0, 0.09]], ...o });
  for (const q of [j.R, j.L]) {
    s.group(() => { s.paint(...m).soft(0.014).limb(q.th, q.kn, 0.02, 0.0175).ball(q.kn, 0.0295).ball(q.th, 0.029).limb(q.kn, q.an, 0.019, 0.015).ball(q.an, 0.022).both((x) => s.limb(q.an, add(q.an, [Math.sin(q.yaw) * 0.09 + x * 0.018, -0.028, Math.cos(q.yaw) * 0.09]), 0.014, 0.0125)); });
    s.group(() => { s.paint(...m).soft(0.014).limb(q.sh, q.el, 0.0185, 0.0165).ball(q.sh, 0.031).ball(q.el, 0.024).limb(add(q.el, [0.008, 0, 0]), add(q.hand, [0.006, 0, 0]), 0.0135).limb(add(q.el, [-0.01, 0, 0]), add(q.hand, [-0.008, 0, 0]), 0.0125); });
    A.fist(s, q, m, 0.82);
  }
  s.group(() => {
    s.paint(...m).soft(0.012).tube([j.hip, mix(j.hip, j.chest, 0.5), add(j.chest, [0, 0, -0.035]), add(j.chest, [0, 0.1, -0.03]), add(j.head, [0, -0.06, -0.02])], 0.0205);
    s.at(j.hip, null, () => { s.both((x) => s.ell([x * 0.052, 0, 0.0], [0.045, 0.05, 0.026], [0.3, x * 0.5, x * 0.3])).ell([0, -0.035, 0.02], [0.03, 0.016, 0.02]); });
    s.at(j.chest, j.cr, () => { s.both((x) => s.limb([x * 0.012, 0.075, 0.07], [x * 0.13, 0.082, 0.0], 0.0145)); s.limb([0, 0.075, 0.078], [0, -0.05, 0.088], 0.0165); for (let i = 0; i < 5; i++) { const y = 0.055 - i * 0.034, w = 0.1 - Math.abs(i - 1.5) * 0.006; s.ring([0, y, 0.01], w, 0.0115, [0.28, 0, 0], 1.1); } s.both((x) => s.ell([x * 0.075, 0.03, -0.07], [0.042, 0.055, 0.0125])); });
  });
  return { j, m };
}
function goblin(s, m, o = {}) {
  const skin = hide(m.col), k = { head: 1.42, bulk: 0.86, leg: 0.86, tor: 0.86, w: 0.96, gear: 1 }, aim = m.gear === 'bow';
  const j = A.rig({ frame: k, hip: [0, 0.42, -0.02], chest: [0, 0.6, 0.05], chestR: [0.4, 0.2, 0], head: [0, 0.83, 0.155], headR: [0.02, 0, 0.06], hands: [[-0.28, 0.74, 0.12], [0.25, 0.52, 0.2]], feet: [[-0.15, 0, -0.06], [0.14, 0, 0.09]], elbow: [[-1, 0, -0.4], [0.9, -0.2, -0.6]], ...(aim ? { ...archer, chestR: [0.2, -0.8, 0] } : {}) });
  A.legs(s, j, hide(shade(m.col, 0.9)), null); for (const q of [j.R, j.L]) A.foot(s, j, q, skin, 1.1, false);
  A.torso(s, j, skin, { belly: 1.0 }); A.arms(s, j, skin, { hand: skin }); A.skirt(s, add(j.hip, [0, 0.04, 0]), cloth('#7a4a2e', {}), { h: 0.19, r0: 0.09, r1: 0.14, n: 5, amp: 0.014, rag: 0.55 });
  A.belt(s, j, DARKLEATHER, IRON, 1.02, 0.03); A.strap(s, j, LEATHER, 1); s.paint(...IRON).soft(0).group(() => { s.ell(add(j.R.sh, [-0.006, 0.014, 0]), [0.07, 0.05, 0.068]); s.soft(0.004); s.cone(add(j.R.sh, [-0.03, 0.065, 0]), 0.016, 0.002, 0.03, [0, 0, 0.4]); });
  A.face(s, j, skin, { ear: 'wide', nose: 2.0, jaw: 1.05, brow: 1.45, eyes: '#ffd23e' }); headAt(s, j, () => { s.paint(...BONE).soft(0); for (const x of [-0.02, -0.006, 0.009, 0.021]) s.cone([x, -0.045, 0.085], 0.0065, 0.002, 0.009, [x > 0 ? 0 : Math.PI, 0, 0]); s.paint(...LEATHER).soft(0.01).group(() => { s.soft(0.004).ell([0, 0.045, -0.018], [0.09, 0.075, 0.094]).cut(() => s.box([0, -0.03, 0.02], [0.2, 0.085, 0.2]), true); }); s.paint(...IRON).soft(0).ring([0, 0.052, -0.016], 0.09, 0.0105, [-0.05, 0, 0]).ball([0, 0.12, -0.02], 0.0145); });
  weapon(s, j, m.gear, 1.12, [-0.35, 1, 0.15]);
  if (!aim) s.at(add(j.L.hand, [0.02, 0, 0.05]), [0.05, 0.35, 0], () => { A.shield(s, ['#7c5433', { rough: 0.7, edge: 0.8 }], IRON, { kind: 'round', mark: 'boss' }); }, 0.95);
}
const LOOKS = {
  bones(s, m) {
    const aim = m.gear === 'bow', { j, m: b } = bones(s, m.col, aim ? archer : {});
    headAt(s, j, () => A.skull(s, b, '#ff9a3c'), 1.05);
    A.skirt(s, add(j.hip, [0, 0.02, 0]), cloth('#6e2f2c', { edge: 0.7 }), { h: 0.24, r0: 0.075, r1: 0.125, n: 5, amp: 0.016, rag: 0.7, seed: 2 }); s.paint(...DARKLEATHER).soft(0).ring(add(j.hip, [0, 0.025, 0]), 0.078, 0.0145, null, 1.3);
    if (!aim) { headAt(s, j, () => { s.paint(...BRONZE).soft(0.01).group(() => { s.soft(0.006).ell([0, 0.04, -0.014], [0.094, 0.082, 0.1]).cut(() => s.box([0, -0.03, 0.03], [0.2, 0.078, 0.2]), true); s.limb([0, 0.125, 0.02], [0, 0.1, -0.09], 0.0135); }).soft(0).ring([0, 0.05, -0.012], 0.095, 0.011, null); }); s.at(add(j.L.hand, [0.02, 0.0, 0.05]), [0.05, 0.35, 0.1], () => A.shield(s, ['#5d4a3a', { rough: 0.7, edge: 1 }], BRONZE, { kind: 'round', mark: 'boss' }), 1.05); } else A.quiver(s, j);
    weapon(s, j, m.gear, 1.15, [-0.3, 1, 0.3]);
  },
  lich(s, m) {
    const { j, m: b } = bones(s, m.col, { hip: [0, 0.48, 0], chest: [0, 0.69, 0], chestR: [0, 0.1, 0], head: [0, 0.945, 0.04], hands: [[-0.27, 0.66, 0.12], [0.27, 0.78, 0.2]], elbow: [[-0.8, -0.8, 0], [0.9, -0.6, 0]] });
    const robe = cloth('#3c2850', { edge: 0.8 });
    A.skirt(s, add(j.hip, [0, 0.07, 0]), robe, { h: 0.54, r0: 0.088, r1: 0.25, n: 8, amp: 0.028, rag: 0.3, sway: [0, -0.05], trim: '#d9a441' });
    A.cape(s, add(j.chest, [0, 0.12, 0]), cloth('#5b2d76', {}), { h: 0.8, r0: 0.14, r1: 0.31, arc: 1.75, arc1: 1.7, n: 8, amp: 0.028, sway: [0.03, -0.12], rag: 0.35, seed: 5 });
    s.both((x) => A.pauldron(s, j, j.side[x], BLACK, GOLD, 1.15)); s.paint(...GOLD).soft(0).ring(add(j.hip, [0, 0.055, 0]), 0.094, 0.0165, null, 1.4); s.at(add(j.hip, [0, 0.05, 0.1]), null, () => A.skull(s, GOLD, '#8dff6a'), 0.4);
    headAt(s, j, () => { A.skull(s, b, '#8dff6a'); s.paint(...GOLD).soft(0.006).group(() => { s.ring([0, 0.055, -0.01], 0.092, 0.0135, [0.05, 0, 0], 1.5); for (let i = 0; i < 9; i++) { const a = i * 0.698; s.limb([Math.sin(a) * 0.092, 0.06, -0.01 + Math.cos(a) * 0.092], [Math.sin(a) * 0.112, i % 2 ? 0.13 : 0.18, -0.01 + Math.cos(a) * 0.112], 0.0135, 0.005); } }); s.paint(...glow('#8dff6a')).soft(0).ball([0, 0.068, 0.088], 0.014); }, 1.12);
    s.at(j.R.grip, frame([-0.04, 1, 0.06]), () => ARMS.staff(s, '#8dff6a', 'skull'), 1.25); A.openHand(s, j.L, b, 1, [0.1, 1, 0.3]); s.at(add(j.L.grip, [0.01, 0.07, 0.02]), null, () => A.flame(s, '#58e04a', '#eaffd0', 0.95));
  },
  human(s, m) {
    if (m.size < 0.9) return goblin(s, m);
    if (m.gear === 'axe') return LOOKS.orc(s, m);
    return LOOKS.dead(s, m);
  },
  orc(s, m) {
    const skin = hide(m.col), j = A.rig({ frame: A.FRAMES.orc, bulk: 1.08, hip: [0, 0.44, 0], chest: [0, 0.64, 0.05], chestR: [0.25, 0.25, 0], head: [0, 0.855, 0.125], hands: [[-0.29, 0.8, 0.08], [0.27, 0.48, 0.17]], feet: [[-0.16, 0, -0.06], [0.15, 0, 0.1]], elbow: [[-1, -0.2, -0.3], [0.9, -0.4, -0.5]] });
    A.legs(s, j, cloth('#5a4632', {}), LEATHER); A.muscle(s, j, skin); A.arms(s, j, skin, { hand: skin, r: 1.1 });
    A.skirt(s, add(j.hip, [0, 0.04, 0]), cloth('#7c2f24', {}), { h: 0.23, r0: 0.11 * j.bulk, r1: 0.15 * j.bulk, n: 6, amp: 0.016, rag: 0.5 }); A.belt(s, j, DARKLEATHER, IRON, 1.1, 0.03); A.strap(s, j, LEATHER, 1); A.strap(s, j, LEATHER, -1);
    s.paint(...IRON).soft(0); for (const q of [j.L]) { A.pauldron(s, j, q, IRON, BRONZE, 1.08); s.paint(...IRON); for (let i = 0; i < 3; i++) s.cone(add(q.sh, [0.045 + i * 0.014, 0.07 - i * 0.028, 0]), 0.017, 0.002, 0.036, [0, 0, -0.5 - i * 0.4]); }
    s.group(() => { s.paint('#5b4634', { rough: 0.95, edge: 0.9 }).soft(0.03).skin(A.fur).ell(add(j.R.sh, [0, 0.02, 0]), [0.085, 0.055, 0.085]).ell(add(j.chest, [0, 0.09, -0.06]), [0.13, 0.05, 0.06]).skin(null); });
    A.face(s, j, skin, { tusks: 1, ear: 'point', jaw: 1.25, brow: 1.5, nose: 1.15, eyes: '#ffb52e', neck: 0.06 }); A.hair(s, j, '#1f1a1a', 'tied');
    for (const q of [j.R, j.L]) { s.paint(...LEATHER).soft(0.006).limb(mix(q.el, q.hand, 0.4), mix(q.el, q.hand, 0.88), 0.049 * 1.2, 0.041 * 1.15); s.paint(...IRON).soft(0).ring(mix(q.el, q.hand, 0.63), 0.056, 0.0095, frame(q.fore)); }
    weapon(s, j, 'axe', 1.35, [-0.35, 1, -0.15]); s.at(j.L.grip, frame([0.35, 0.25, 1], [0, 1, 0]), () => ARMS.dagger(s, IRON), 1.4);
  },
  dead(s, m) {
    const ghoul = m.gear === 'claws', skin = hide(m.col, { wash: 1.3 });
    const j = A.rig(ghoul ? { hip: [0, 0.38, -0.05], chest: [0, 0.55, 0.075], chestR: [0.75, 0.1, 0], head: [0.0, 0.7, 0.24], headR: [-0.05, 0.1, 0.12], hands: [[-0.25, 0.56, 0.32], [0.27, 0.3, 0.28]], feet: [[-0.15, 0, -0.1], [0.15, 0, 0.09]], elbow: [[-1, 0.4, -0.2], [1, 0.2, -0.4]], arm: 1.18 } : { hip: [0, 0.45, 0], chest: [0.015, 0.645, 0.03], chestR: [0.2, -0.15, 0.1], head: [0.03, 0.875, 0.085], headR: [0.15, 0.15, 0.3], hands: [[-0.13, 0.68, 0.34], [0.16, 0.6, 0.32]], feet: [[-0.12, 0, -0.08], [0.1, 0, 0.1]], elbow: [[-0.8, -0.6, 0], [0.8, -0.6, 0]] });
    A.legs(s, j, cloth('#4e463e', {}), null, { r: 0.9 }); for (const q of [j.R, j.L]) A.foot(s, j, q, skin, 0.95, false);
    A.torso(s, j, ghoul ? skin : cloth('#6b5c47', {}), { chest: ghoul ? 0.88 : 0.98 }); A.arms(s, j, skin, { r: ghoul ? 0.9 : 0.95 });
    if (ghoul) { s.paint(...skin).soft(0.012); s.at(j.chest, j.cr, () => { for (let i = 0; i < 4; i++) s.ring([0, 0.05 - i * 0.035, 0.0], 0.098 - i * 0.004, 0.0115, [0.2, 0, 0]); for (let i = 0; i < 5; i++) s.cone([0, 0.09 - i * 0.045, -0.088], 0.018, 0.003, 0.02, [-1.4, 0, 0]); }); } else { s.at(j.chest, j.cr, () => { s.paint('#7a2f2c', { rough: 0.4 }).soft(0.01).cut(() => s.ell([0.05, -0.03, 0.1], [0.045, 0.055, 0.04])); s.paint(...BONE).soft(0); for (let i = 0; i < 3; i++) s.limb([0.02, 0.0 - i * 0.027, 0.079], [0.085, -0.006 - i * 0.027, 0.068], 0.0095); }); }
    A.skirt(s, add(j.hip, [0, 0.05, 0]), cloth(ghoul ? '#5d4a3a' : '#6b5c47', {}), { h: ghoul ? 0.17 : 0.24, r0: 0.09, r1: 0.14, n: 5, amp: 0.015, rag: 0.75 });
    A.face(s, j, skin, { eyes: ghoul ? '#ff5a3a' : '#e8f29a', jaw: ghoul ? 1.15 : 1, brow: 1.25, nose: 0.75, ear: ghoul ? 'point' : 'round' }); headAt(s, j, () => { s.paint('#381517', { rough: 0.5 }).soft(0.008).cut(() => s.ell([0, -0.056, 0.082], [0.026, ghoul ? 0.024 : 0.018, 0.028])); s.paint(...BONE).soft(0); for (let i = -2; i < 3; i++) { s.cone([i * 0.0105, -0.041, 0.083], 0.0058, 0.002, 0.009, [Math.PI, 0, 0]); s.cone([i * 0.0105, -0.073, 0.079], 0.0058, 0.002, 0.009); } }); if (!ghoul) A.hair(s, j, '#4b4438', 'short');
    for (const q of [j.R, j.L]) { A.openHand(s, q, skin, 1.15, ghoul ? [0, -0.2, 1] : [0, 0.25, 1]); s.paint(...BONE).soft(0); if (ghoul) for (let i = 0; i < 4; i++) { const p = add(q.grip, [(i - 1.5) * 0.024, 0.006, 0.06]); s.tube([p, add(p, [0, -0.005, 0.04]), add(p, [0, -0.035, 0.07])], (t) => 0.0115 - t * 0.008); } }
  },
  robe(s, m) {
    const caster = m.gear === 'staff', npc = !m.gear, big = m.size > 1.3, robe = cloth(m.col, {}), dark = cloth(shade(m.col, 0.55), {}), eye = big ? '#ff8ad0' : '#ffb44a';
    const j = A.rig({ hip: [0, 0.455, 0], chest: [0, 0.65, 0.015], chestR: [0.08, 0.1, 0], head: [0, 0.895, 0.055], headR: [0.08, 0, 0], hands: caster ? [[-0.25, 0.62, 0.13], [0.24, big ? 0.82 : 0.68, 0.19]] : npc ? [[-0.035, 0.6, 0.19], [0.035, 0.6, 0.19]] : [[-0.26, 0.76, 0.14], [0.22, 0.52, 0.18]], feet: [[-0.09, 0, 0.08], [0.09, 0, 0.05]], elbow: [[-1, -0.6, -0.1], [1, -0.6, -0.1]] });
    for (const q of [j.R, j.L]) A.foot(s, j, q, DARKLEATHER, 1, false);
    A.torso(s, j, robe); A.skirt(s, add(j.hip, [0, 0.08, 0]), robe, { h: 0.5, r0: 0.09, r1: big ? 0.25 : 0.21, n: 7, amp: 0.022, trim: npc ? null : '#d9a441', sway: [0.01, -0.03] });
    for (const q of [j.R, j.L]) { s.group(() => { s.paint(...robe).soft(0.03).limb(q.sh, q.el, 0.05, 0.046).limb(q.el, mix(q.el, q.hand, 0.8), 0.046, 0.055).tube([mix(q.el, q.hand, 0.68), add(mix(q.el, q.hand, 0.74), [0, -0.09, -0.01])], (t) => 0.044 - t * 0.028); }); }
    if (!npc) { s.paint(...dark).soft(0).form([0, j.hip[1] + 0.1, 0], 0.62, (x, y, z) => { const t = Math.min(1, Math.max(0, -y / 0.48)); return Math.max(Math.abs(x) - 0.044 - 0.014 * t, Math.abs(z - 0.1 - 0.11 * t * (big ? 1.25 : 1)) - 0.0105, y, -y - 0.5) * 0.8; }); s.at([0, j.hip[1] - 0.05, 0.158 * (big ? 1.06 : 1)], [0.2, 0, 0], () => s.paint(...GOLD).ring([0, 0, 0], 0.026, 0.0085, [Math.PI / 2, 0, 0]).limb([0, 0.05, 0], [0, -0.05, 0], 0.0085)); }
    A.belt(s, j, npc ? LEATHER : DARKLEATHER, npc ? null : GOLD, 1.06, 0.06);
    A.face(s, j, npc ? hide('#d9a27a') : hide('#a99a8c'), npc ? {} : { eyes: eye }); if (npc) A.beard(s, j, '#d8d0c0', 'full');
    A.hood(s, j, npc ? cloth('#8a7a58', {}) : robe, { deep: npc ? 1 : 0.92, point: npc ? 0.8 : 1.15 });
    if (!npc) headAt(s, j, () => { s.paint(...GOLD).soft(0.004).group(() => { s.form([0, 0.0, 0.085], 0.12, (x, y, z) => Math.max(Math.hypot(x / 0.062, (y + 0.005) / 0.085) * 0.06 - 0.06, Math.abs(z + x * x * 4 + (y + 0.005) ** 2 * 2) - 0.0095)); s.limb([0, 0.05, 0.09], [0, -0.03, 0.1], 0.0095, 0.012); s.cut(() => s.both((x) => s.ell([x * 0.026, 0.006, 0.09], [0.0165, 0.0095, 0.03], [0, 0, x * 0.3])), true); }); s.paint(...glow(eye)).soft(0).both((x) => s.ell([x * 0.026, 0.006, 0.074], [0.0145, 0.009, 0.008])); });
    if (big) { A.cape(s, add(j.chest, [0, 0.11, 0]), cloth('#e2d3b4', {}), { h: 0.74, r0: 0.132, r1: 0.3, arc: 1.5, arc1: 1.4, n: 8, amp: 0.025, sway: [0, -0.1], trim: '#b3243c' }); headAt(s, j, () => { s.paint(...GOLD).soft(0.006).group(() => { s.ring([0, 0.05, -0.015], 0.118, 0.0125, null, 1.6); s.both((x) => s.tube([[x * 0.11, 0.06, 0], [x * 0.17, 0.14, -0.01], [x * 0.13, 0.25, -0.02]], (t) => 0.018 - t * 0.012)); s.limb([0, 0.06, 0.1], [0, 0.23, 0.06], 0.016, 0.006); }); s.paint(...glow('#ff6ab8')).soft(0).ball([0, 0.235, 0.058], 0.026); }); s.both((x) => A.pauldron(s, j, j.side[x], GOLD, BRONZE, 1.1)); }
    if (npc) { A.openHand(s, j.R, hide('#d9a27a'), 1, [0.1, 1, 0.3]); A.openHand(s, j.L, hide('#d9a27a'), 1, [-0.1, 1, 0.3]); return; }
    A.fist(s, j.R, hide('#a99a8c')); if (caster) { A.openHand(s, j.L, hide('#a99a8c'), 1, [0.1, 1, 0.2]); s.at(j.R.grip, frame([-0.03, 1, 0.05]), () => ARMS.staff(s, big ? '#ff6ab8' : '#c07aff', big ? 'sun' : 'skull'), 1.12); s.at(add(j.L.grip, [0, 0.07, 0.01]), null, () => A.flame(s, big ? '#ff4fa8' : '#a04dff', '#ffe9ff', 0.85)); } else { A.fist(s, j.L, hide('#a99a8c')); s.at(j.R.grip, frame([-0.1, 0.8, 0.6], [1, 0, 0]), () => ARMS.dagger(s, IRON), 1.4); s.at(j.L.grip, frame([0.2, 0.3, 1], [0, 1, 0]), () => ARMS.dagger(s, IRON), 1.2); }
  },
  beast(s, m) {
    const f = [m.col, { rough: 0.9, edge: 0.7, vary: 0.2 }], pink = hide('#c98f7f');
    s.group(() => { s.paint(...f).soft(0.07).skin(A.fur).ell([0, 0.2, -0.13], [0.145, 0.14, 0.19], [0.15, 0, 0]).ell([0, 0.22, 0.06], [0.118, 0.115, 0.15]).ell([0, 0.27, 0.23], [0.085, 0.08, 0.1], [0.25, 0, 0]); s.skin(null).soft(0.03).limb([0, 0.26, 0.27], [0, 0.225, 0.37], 0.052, 0.024); s.both((x) => { s.soft(0.03).skin(A.fur).ell([x * 0.1, 0.13, -0.17], [0.05, 0.085, 0.09]).limb([x * 0.085, 0.18, 0.1], [x * 0.105, 0.05, 0.15], 0.043, 0.024).skin(null); }); });
    s.both((x) => { s.paint(...pink).soft(0.01).group(() => { s.limb([x * 0.12, 0.03, -0.2], [x * 0.13, 0.018, -0.07], 0.024, 0.018).limb([x * 0.105, 0.035, 0.15], [x * 0.11, 0.018, 0.2], 0.0195, 0.015); for (let i = -1; i < 2; i++) s.limb([x * 0.11 + i * 0.01, 0.018, 0.2], [x * 0.11 + i * 0.022, 0.012, 0.24], 0.0105, 0.007).limb([x * 0.13 + i * 0.01, 0.018, -0.07], [x * 0.13 + i * 0.022, 0.012, -0.03], 0.0105, 0.007); s.ell([x * 0.075, 0.345, 0.17], [0.042, 0.046, 0.0125], [-0.2, x * 0.5, x * -0.3]); }); s.paint(...glow('#ff4a34')).soft(0).ball([x * 0.05, 0.295, 0.292], 0.0165); });
    s.paint(...pink).soft(0.01).ball([0, 0.228, 0.39], 0.017).skin((x, y) => Math.sin(y * 150) * 0.002).tube([[0, 0.17, -0.3], [0.06, 0.12, -0.39], [0.16, 0.09, -0.4], [0.24, 0.13, -0.33], [0.26, 0.2, -0.26]], (t) => 0.027 - t * 0.018).skin(null); s.paint(...BONE).soft(0).both((x) => s.limb([x * 0.009, 0.2, 0.36], [x * 0.007, 0.165, 0.37], 0.0085, 0.006)); s.paint('#e8dcc8').both((x) => { for (let i = 0; i < 2; i++) s.limb([x * 0.02, 0.23, 0.35], [x * (0.11 + i * 0.01), 0.25 - i * 0.045, 0.36], 0.0065); });
  },
  spider(s, m) {
    const big = m.size > 1.5, shell = [m.col, { rough: 0.42, edge: 0.9, vary: 0.15 }], leg = [shade(m.col, 0.8), { rough: 0.45, edge: 1 }], mk = '#e8573a';
    s.group(() => { s.paint(...shell).soft(0.03).skin((x, y, z) => -Math.abs(Math.sin(noise(x * 22, y * 22, z * 22) * 8)) * 0.007).ell([0, 0.36, -0.2], [0.185, 0.16, 0.215], [0.25, 0, 0]).skin(null).ell([0, 0.27, 0.07], [0.115, 0.085, 0.135]).ell([0, 0.27, 0.19], [0.075, 0.062, 0.055]); });
    s.paint(mk, { rough: 0.4 }).soft(0.01); for (const [y, z, w] of [[0.505, -0.13, 0.05], [0.523, -0.2, 0.032], [0.512, -0.28, 0.052]]) s.ell([0, y, z], [w, 0.012, 0.028], [z * -1 - 0.2, 0, 0]);
    if (big) { s.paint(...BONE).soft(0.012); for (let i = 0; i < 7; i++) { const a = -0.9 + i * 0.3; s.cone([Math.sin(a) * 0.16, 0.36 + Math.cos(a) * 0.145, -0.24], 0.02, 0.003, 0.045, frame([Math.sin(a), Math.cos(a), -0.3])); } s.paint('#e9e2d0', { rough: 0.8 }).soft(0.02).group(() => { for (const [x, z] of [[0.13, 0.27], [-0.2, 0.2], [0.05, 0.3], [-0.24, 0.11]]) s.ell([x, 0.03, z], [0.034, 0.042, 0.034]); }); }
    s.both((x) => {
      for (let i = 0; i < 4; i++) { const a = [0.62, 0.15, -0.35, -0.85][i], d = [Math.cos(a) * x, 0, Math.sin(a)], p = add([0, 0.27, 0.05], mul(d, 0.09)), k = add([0, 0.47 + (i % 3 ? 0 : 0.03), 0.05], mul(d, 0.27)), h = add([0, 0.2, 0.05], mul(d, 0.42)), f = add([0, 0.0, 0.05], mul(d, 0.47)); s.paint(...leg).group(() => { s.soft(0.014).limb(p, k, 0.024, 0.0215).ball(k, 0.0275).limb(k, h, 0.0215, 0.0165).limb(h, f, 0.0165, 0.009); s.soft(0.003); for (let n = 1; n < 4; n++) { const q = mix(k, h, n / 4); s.limb(q, add(q, [x * 0.03, 0.022, 0]), 0.0085, 0.004); } }); s.paint(mk, { rough: 0.5 }).soft(0).ball(k, 0.0235); }
      s.paint(...leg).soft(0.01).group(() => s.tube([[x * 0.035, 0.25, 0.23], [x * 0.05, 0.215, 0.285], [x * 0.03, 0.15, 0.285]], (t) => 0.028 - t * 0.02)); s.tube([[x * 0.06, 0.26, 0.2], [x * 0.1, 0.28, 0.29], [x * 0.085, 0.2, 0.36]], (t) => 0.017 - t * 0.006);
      s.paint(...glow('#ff5a3a')).soft(0); for (const [a, b, c, r] of [[0.022, 0.297, 0.238, 0.0155], [0.048, 0.31, 0.215, 0.012], [0.052, 0.275, 0.226, 0.0105], [0.02, 0.265, 0.246, 0.0095]]) s.ball([x * a, b, c], r);
    });
  },
  shroom(s, m) {
    const stem = hide('#e4d6b6', { rough: 0.8 }), cap = [m.col, { rough: 0.5, edge: 0.4, vary: 0.15 }];
    s.group(() => { s.paint(...stem).soft(0.05).skin((x, y, z) => Math.sin(Math.atan2(x, z) * 11 + y * 8) * 0.004).limb([0, 0.08, 0], [0.01, 0.34, 0.01], 0.13, 0.092).skin(null); s.both((x) => s.limb([x * 0.07, 0.09, 0.01], [x * 0.1, 0.03, 0.05], 0.05, 0.043)); s.soft(0.025).tube([[-0.09, 0.27, 0.03], [-0.19, 0.25, 0.09], [-0.24, 0.33, 0.14]], (t) => 0.035 - t * 0.01).tube([[0.09, 0.27, 0.03], [0.18, 0.2, 0.08], [0.21, 0.15, 0.16]], (t) => 0.035 - t * 0.01); s.limb([0, 0.21, 0.1], [0, 0.19, 0.135], 0.022); s.paint('#3a241c').soft(0.01).cut(() => { s.both((x) => s.ell([x * 0.045, 0.265, 0.105], [0.02, 0.026, 0.025], [0, 0, x * 0.35])); s.ell([0, 0.145, 0.125], [0.042, 0.017, 0.035]); }); });
    s.paint(...glow('#ffd04a')).soft(0).both((x) => s.ball([x * 0.045, 0.262, 0.094], 0.012));
    s.group(() => { s.paint(...cap).soft(0.02).skin(rough(12, 0.012)).ell([0.01, 0.42, 0], [0.265, 0.185, 0.265], [0.08, 0, -0.1]).skin(null); s.paint('#f0dfbd', { rough: 0.8 }).skin((x, y, z) => Math.sin(Math.atan2(x, z) * 26) * 0.007).cut(() => s.ell([0.01, 0.345, 0], [0.245, 0.11, 0.245], [0.08, 0, -0.1])); s.skin(null); s.paint('#fbeed2', { rough: 0.7 }).soft(0.01); for (let i = 0; i < 13; i++) { const a = i * 2.4, q = Math.sqrt((i + 0.5) / 13) * 0.95, x = Math.sin(a) * q, z = Math.cos(a) * q, y = Math.sqrt(1 - q * q); s.ell([0.01 + x * 0.262, 0.42 + y * 0.183, z * 0.262], [0.032 - (i % 3) * 0.006, 0.0165, 0.032 - (i % 3) * 0.006], frame([x, y * 1.4 + 0.1, z])); } });
    s.paint(...cap).soft(0.012); for (const [x, z, h] of [[0.27, -0.13, 0.13], [-0.24, 0.23, 0.1], [0.3, 0.02, 0.08]]) { s.paint(...stem).limb([x, 0, z], [x, h, z], 0.018, 0.014); s.paint(...cap).group(() => { s.ell([x, h + 0.01, z], [0.045, 0.034, 0.045]); s.cut(() => s.box([x, h - 0.02, z], [0.06, 0.02, 0.06])); }); }
  },
  imp(s, m, king) {
    const skin = hide(m.col, { rough: 0.5 }), dark = [shade(m.col, 0.45), { rough: 0.45, edge: 0.9 }], j = A.rig(king ? { bulk: 1.3, sw: 0.155, hip: [0, 0.47, 0], chest: [0, 0.68, 0.03], chestR: [0.1, 0.25, 0], head: [0, 0.92, 0.09], hands: [[-0.31, 0.72, 0.13], [0.3, 0.6, 0.2]], feet: [[-0.16, 0, -0.03], [0.16, 0, 0.1]], elbow: [[-1, -0.5, -0.2], [1, -0.6, -0.2]] } : { frame: { head: 1.3, bulk: 0.85, leg: 0.9, tor: 0.9, w: 0.95, gear: 1 }, hip: [0, 0.4, -0.02], chest: [0, 0.585, 0.05], chestR: [0.35, -0.15, 0], head: [0, 0.81, 0.14], hands: [[-0.26, 0.72, 0.18], [0.25, 0.5, 0.2]], feet: [[-0.15, 0, 0.09], [0.14, 0, -0.07]], elbow: [[-1, 0, -0.3], [1, -0.2, -0.5]] });
    A.legs(s, j, dark, null); for (const q of [j.R, j.L]) { s.paint(...BLACK).soft(0.01).group(() => s.at(q.an, [0, q.yaw, 0], () => s.both((x) => s.limb([x * 0.012, -0.01, 0], [x * 0.026, -0.03, 0.065], 0.028 * j.bulk, 0.017)))); }
    A.muscle(s, j, skin); A.arms(s, j, skin, { hand: skin, r: king ? 1.12 : 0.95 }); A.skirt(s, add(j.hip, [0, 0.04, 0]), king ? BLACK : cloth('#2f2224', {}), { h: king ? 0.26 : 0.16, r0: 0.09 * j.bulk, r1: 0.135 * j.bulk, n: 6, amp: 0.013, rag: 0.4 }); A.belt(s, j, DARKLEATHER, GOLD, 1.05, 0.035);
    A.face(s, j, skin, { eyes: '#ffe45a', ear: 'wide', jaw: 1.1, brow: 1.4, nose: 1.1, neck: 0.05 }); headAt(s, j, () => { s.paint(...BONE).soft(0); for (let i = -2; i < 3; i++) s.cone([i * 0.0095, -0.046, 0.086], 0.0058, 0.002, 0.0095, [i % 2 ? 0 : Math.PI, 0, 0]); s.paint(...dark).skin((x, y) => Math.sin(y * 200) * 0.0025).both((x) => s.tube([[x * 0.05, 0.08, 0.035], [x * 0.095, 0.14, 0.03], [x * 0.105, 0.22, -0.01], [x * (king ? 0.06 : 0.075), 0.29, -0.05]], (t) => (king ? 0.034 : 0.025) - t * 0.021)).skin(null); });
    s.at(add(j.chest, [0, 0.04, -0.085]), [king ? 0.05 : 0.25, 0, 0], () => s.both((x) => A.wing(s, dark, x, king ? 1.12 : 0.92)));
    s.paint(...skin).soft(0.01).tube([add(j.hip, [0, -0.02, -0.07]), [0.05, 0.28, -0.2], [0.16, 0.17, -0.27], [0.25, 0.22, -0.24]], (t) => 0.024 - t * 0.012); s.paint(...dark).soft(0).cone([0.275, 0.25, -0.225], 0.032, 0.003, 0.035, [0.3, 0, -0.7]);
    if (king) {
      A.plateChest(s, j, BLACK, GOLD); s.both((x) => { A.pauldron(s, j, j.side[x], BLACK, GOLD, 1.15); s.paint(...BLACK); for (let i = 0; i < 3; i++) s.cone(add(j.side[x].sh, [x * (0.04 + i * 0.03), 0.1 - i * 0.028, 0]), 0.021, 0.002, 0.05, [0, 0, -x * (0.35 + i * 0.4)]); }); A.gauntlets(s, j, BLACK, GOLD);
      s.paint(...glow('#ff7a1e')).soft(0); s.at(j.chest, j.cr, () => s.limb([-0.03, 0.04, 0.138], [0.02, -0.02, 0.14], 0.011).limb([0.02, -0.02, 0.14], [-0.01, -0.07, 0.128], 0.0095).limb([0.02, -0.02, 0.14], [0.06, 0.02, 0.125], 0.0095));
      s.at(j.R.grip, frame([-0.25, 1, 0.15], [0.6, 0, 0.8]), () => ARMS.sword(s, glow('#ff8a2a'), 0.56, 0.044), 1.3); s.at(add(j.L.grip, [0, 0.03, 0.01]), null, () => A.flame(s, '#ff6a1a', '#ffe9a0', 1.1));
      headAt(s, j, () => { s.paint(...GOLD).soft(0.004).group(() => { s.ring([0, 0.06, -0.004], 0.094, 0.0125, null, 1.4); for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.5; s.cone([Math.sin(a) * 0.096, 0.095, -0.004 + Math.cos(a) * 0.096], 0.0125, 0.002, 0.035); } }); });
    } else s.at(add(j.R.grip, [-0.01, 0.035, 0.02]), null, () => A.flame(s, '#ff7a1e', '#fff0b0', 1.0));
  },
  demon(s, m) { LOOKS.imp(s, m, true); },
  ooze(s, m) {
    const goo = [m.col, { rough: 0.16, edge: 0.5, vary: 0.2, wash: 0.8 }];
    s.group(() => { s.paint(...goo).soft(0.09).skin(rough(7, 0.03)).ell([0, 0.1, 0], [0.35, 0.13, 0.33]).ell([0.02, 0.25, -0.05], [0.23, 0.2, 0.21]).ell([-0.06, 0.42, -0.04], [0.13, 0.13, 0.13]).skin(null); s.soft(0.05).tube([[0.14, 0.3, 0.06], [0.27, 0.36, 0.15], [0.31, 0.29, 0.26]], (t) => 0.062 - t * 0.032).tube([[-0.16, 0.28, 0.08], [-0.28, 0.33, 0.12], [-0.36, 0.42, 0.14]], (t) => 0.055 - t * 0.028).limb([0.2, 0.06, 0.2], [0.3, 0.02, 0.27], 0.07, 0.04); s.soft(0.02); for (let i = 0; i < 9; i++) { const a = i * 2.4; s.ball([Math.sin(a) * 0.25, 0.14 + (i % 4) * 0.07, Math.cos(a) * 0.2], 0.03 + (i % 3) * 0.012); } s.paint(shade(m.col, 0.35), { rough: 0.2 }).soft(0.02).cut(() => s.ell([-0.03, 0.3, 0.17], [0.075, 0.045, 0.06])); });
    s.at([0.09, 0.19, 0.25], [-0.2, 0.4, 0.5], () => A.skull(s, BONE), 0.85); s.at([-0.13, 0.13, 0.27], [0.3, 0, 0.9], () => s.paint(...BONE).soft(0.008).limb([0, -0.08, 0], [0, 0.08, 0], 0.016).both((x) => s.ball([x * 0.013, 0.08, 0], 0.018).ball([x * 0.013, -0.08, 0], 0.018))); s.at([0.1, 0.4, -0.02], [0.35, 0, -0.5], () => ARMS.sword(s, IRON, 0.3), 0.95); s.paint(...glow('#f4ffb0')).soft(0).ball([-0.1, 0.47, 0.075], 0.022).ball([-0.02, 0.45, 0.083], 0.017).ball([-0.06, 0.4, 0.09], 0.012);
  },
  armor(s, m) {
    const pl = [m.col, { metal: 0.85, rough: 0.4, edge: 1 }], j = A.rig({ bulk: 1.18, sw: 0.15, hip: [0, 0.47, 0], chest: [0, 0.685, 0.01], chestR: [0.02, 0.15, 0], head: [0, 0.935, 0.035], hands: [[-0.25, 0.64, 0.14], [0.24, 0.5, 0.1]], feet: [[-0.13, 0, 0], [0.13, 0, 0.07]] });
    s.paint('#17181d', { rough: 0.9 }).soft(0.02); A.legs(s, j, ['#17181d', {}], null); A.greaves(s, j, pl, BRONZE); A.torso(s, j, ['#17181d', {}]); A.tassets(s, j, pl, BRONZE); A.plateChest(s, j, pl, BRONZE); A.arms(s, j, ['#17181d', {}]); A.gauntlets(s, j, pl, BRONZE); s.both((x) => A.pauldron(s, j, j.side[x], pl, BRONZE, 1.18)); A.fist(s, j.R, pl, 1.2); A.fist(s, j.L, pl, 1.2); tabard(s, j, '#2f5566', 0.055, 0.3);
    s.limb(add(j.chest, [0, 0.1, 0]), j.head, 0.045); helm(s, j, pl, null, { trim: BRONZE }); headAt(s, j, () => s.paint(...glow('#6ae6ff')).soft(0).both((x) => s.box([x * 0.043, 0.012, 0.09], [0.028, 0.008, 0.012], [0, x * 0.45, x * -0.12], 0.003))); s.paint(...glow('#6ae6ff')).ball(add(j.chest, [0.015, 0.02, 0.118]), 0.0165);
    s.at(j.R.grip, frame([-0.03, 1, 0.03], [0.5, 0, 0.8]), () => ARMS.halberd(s, STEEL), 1.18);
  },
  wraith(s, m) {
    const sh = cloth(m.col, { edge: 0.8 }), dk = cloth(shade(m.col, 0.6), {}), j = A.rig({ hip: [0, 0.5, -0.03], chest: [0, 0.7, 0.04], chestR: [0.35, 0, 0], head: [0, 0.91, 0.14], headR: [0.12, 0, 0.06], hands: [[-0.27, 0.72, 0.3], [0.29, 0.56, 0.3]], elbow: [[-1, 0.1, 0], [1, 0.1, 0]], arm: 1.15 });
    A.torso(s, j, sh); A.skirt(s, add(j.hip, [0, 0.12, 0.02]), sh, { h: 0.56, r0: 0.095, r1: 0.13, n: 6, amp: 0.035, rag: 0.65, sway: [0.16, -0.2], seed: 2 }); A.cape(s, add(j.chest, [0, 0.09, -0.01]), dk, { h: 0.66, r0: 0.13, r1: 0.27, n: 7, amp: 0.035, rag: 0.7, sway: [0.2, -0.28], arc: 1.6, arc1: 1.3, seed: 8 });
    for (const q of [j.R, j.L]) { s.group(() => { s.paint(...sh).soft(0.03).limb(q.sh, q.el, 0.05, 0.047).limb(q.el, mix(q.el, q.hand, 0.7), 0.047, 0.056).tube([mix(q.el, q.hand, 0.6), add(mix(q.el, q.hand, 0.62), [q.s * 0.02, -0.17, -0.05])], (t) => 0.045 - t * 0.036); }); const b = hide('#cfd8dc'); s.paint(...b).soft(0).limb(q.el, q.hand, 0.0165); A.openHand(s, q, b, 1.15, [q.s * 0.1, 0.15, 1]); for (let i = 0; i < 4; i++) { const p = add(q.grip, [(i - 1.5) * 0.024, 0.006, 0.062]); s.tube([p, add(p, [0, 0, 0.045]), add(p, [0, -0.03, 0.08])], (t) => 0.0105 - t * 0.006); } }
    headAt(s, j, () => { s.paint('#0c0f16', { rough: 1, wash: 0 }).soft(0).ell([0, 0, 0.0], [0.075, 0.09, 0.075]); s.paint(...glow('#8ff0ff')).both((x) => s.ell([x * 0.03, 0.01, 0.073], [0.0175, 0.0105, 0.011], [0, 0, x * 0.35])); }); A.hood(s, j, sh, { deep: 0.95, point: 1.3 });
    // the clear peg a floating figure stands on
    s.paint('#39424e', { rough: 0.15 }).soft(0.015).limb([0.06, 0, -0.1], [0.05, 0.2, -0.08], 0.02, 0.018);
  },
  ogre(s, m) {
    const skin = hide(m.col), j = A.rig({ frame: { ...A.FRAMES.orc, head: 0.92, leg: 0.84 }, bulk: 1.36, sw: 0.165, hip: [0, 0.45, 0], chest: [0, 0.66, 0.045], chestR: [0.2, 0.2, 0], head: [0, 0.87, 0.145], hands: [[-0.33, 0.7, 0.14], [0.31, 0.5, 0.2]], feet: [[-0.17, 0, -0.03], [0.17, 0, 0.1]], elbow: [[-1, -0.4, -0.3], [1, -0.4, -0.4]] });
    A.legs(s, j, cloth('#5a4430', {}), LEATHER, { r: 1.05 }); A.torso(s, j, skin, { belly: 1.35 }); s.paint(...skin).soft(0.02).cut(() => s.ball(add(mix(j.chest, j.hip, 0.7), [0, -0.01, 0.185]), 0.014), true); A.arms(s, j, skin, { hand: skin, r: 1.15 });
    A.skirt(s, add(j.hip, [0, 0.01, 0]), cloth('#8a3324', {}), { h: 0.24, r0: 0.14 * 1.2, r1: 0.215, n: 7, amp: 0.018, rag: 0.4, trim: '#d9a441' }); s.at(add(j.hip, [0, 0.0, 0]), [0.1, 0, 0], () => { s.paint(...DARKLEATHER).soft(0).ring([0, 0.01, 0.01], 0.172, 0.022, null, 1.5); s.at([0, 0.0, 0.19], null, () => A.skull(s, BONE), 0.6); s.at([0.12, -0.02, 0.14], [0, 0.7, 0], () => A.skull(s, BONE), 0.42); s.at([-0.12, -0.02, 0.14], [0, -0.7, 0], () => A.skull(s, BONE), 0.42); });
    s.group(() => { s.paint('#4d3f33', { rough: 0.95, edge: 0.9 }).soft(0.05).skin(A.fur).both((x) => s.ell(add(j.side[x].sh, [0, 0.035, -0.01]), [0.115, 0.07, 0.11])).ell(add(j.chest, [0, 0.1, -0.09]), [0.17, 0.09, 0.08]).skin(null); }); A.pauldron(s, j, j.L, IRON, BRONZE, 1.0); s.paint(...IRON).soft(0); for (let i = 0; i < 3; i++) s.cone(add(j.L.sh, [0.06 + i * 0.03, 0.095 - i * 0.035, 0]), 0.022, 0.002, 0.05, [0, 0, -0.5 - i * 0.35]);
    A.face(s, j, skin, { tusks: 1, jaw: 1.4, brow: 1.7, nose: 1.8, ear: 'point', eyes: '#ffcf3a', neck: 0.07 }); headAt(s, j, () => { s.paint(...GOLD).soft(0.004).group(() => { s.ring([0, 0.07, -0.006], 0.084, 0.0125, [0.05, 0, 0], 1.6); for (let i = 0; i < 8; i++) { const a = i * 0.785; s.cone([Math.sin(a) * 0.087, 0.1, -0.006 + Math.cos(a) * 0.087], 0.0135, 0.003, 0.03); } }); });
    for (const q of [j.R, j.L]) s.paint(...IRON).soft(0).cone(mix(q.el, q.hand, 0.65), 0.066, 0.058, 0.04, frame(q.fore), 0.01);
    s.at(j.R.grip, frame([-0.4, 1, 0.1]), () => ARMS.club(s), 1.4);
  },
  treant(s, m) {
    const wood = [m.col, { rough: 0.85, edge: 0.95, vary: 0.25, wash: 1.3 }], leaf = ['#7a8f3f', { rough: 0.9, edge: 0.7, vary: 0.35 }], rust = ['#b8652f', { rough: 0.9, edge: 0.7, vary: 0.35 }], bark = (x, y, z) => -Math.abs(Math.sin(Math.atan2(x, z) * 6 + noise(x * 14 + 3, y * 6 + 3, z * 14 + 3) * 7)) * 0.014;
    s.paint(...wood).skin(bark).soft(0.045).group(() => {
      s.tube([[0, 0.24, 0], [0.01, 0.45, 0.01], [-0.01, 0.68, 0.03]], (t) => 0.125 + Math.sin(t * 3) * 0.02);
      for (const x of [-1, 1]) { s.tube([[x * 0.06, 0.28, 0], [x * 0.14, 0.17, x * 0.05], [x * 0.17, 0.02, x * 0.08 + 0.02]], (t) => 0.075 - t * 0.012); for (let i = 0; i < 4; i++) { const a = i * 1.3 + x; s.limb([x * 0.17, 0.04, x * 0.08 + 0.02], [x * 0.17 + Math.sin(a) * 0.1, 0.0, x * 0.08 + 0.02 + Math.cos(a) * 0.1], 0.03, 0.01); } }
      s.tube([[0.1, 0.6, 0.02], [0.24, 0.66, 0.05], [0.34, 0.5, 0.14], [0.35, 0.34, 0.24]], (t) => 0.06 - t * 0.02).tube([[-0.1, 0.62, 0.02], [-0.26, 0.72, 0.02], [-0.35, 0.9, 0.09], [-0.3, 1.04, 0.16]], (t) => 0.06 - t * 0.022);
      for (let i = -1; i < 3; i++) { s.limb([0.35, 0.34, 0.24], [0.33 + i * 0.05, 0.2 + Math.abs(i - 0.5) * 0.02, 0.29 + (i % 2) * 0.03], 0.022, 0.007); s.limb([-0.3, 1.04, 0.16], [-0.34 + i * 0.055, 1.17, 0.18 + (i % 2) * 0.04], 0.022, 0.007); }
      for (const [x, y, z, h] of [[-0.09, 0.76, -0.04, 0.2], [0.08, 0.77, -0.05, 0.24], [0.0, 0.78, -0.08, 0.16]]) s.tube([[x, y - 0.06, z], [x * 1.7, y + h * 0.5, z], [x * 2.6, y + h, z - 0.03]], (t) => 0.036 - t * 0.02);
      s.soft(0.02).limb([-0.1, 0.67, 0.12], [-0.02, 0.63, 0.15], 0.026).limb([0.1, 0.67, 0.12], [0.02, 0.63, 0.15], 0.026).limb([0, 0.62, 0.14], [0.005, 0.54, 0.185], 0.024, 0.03);
      s.soft(0.012).cut(() => { s.ell([-0.055, 0.605, 0.14], [0.033, 0.024, 0.04]).ell([0.055, 0.605, 0.14], [0.033, 0.024, 0.04]); s.form([0, 0.46, 0.14], 0.12, (x, y, z) => Math.max(Math.abs(y - x * x * 5 + Math.sin(x * 120) * 0.008) - 0.02, Math.abs(x) - 0.08, Math.abs(z) - 0.06)); });
    });
    s.skin(null).soft(0).paint(...glow('#ffb03a')).ball([-0.055, 0.605, 0.125], 0.016).ball([0.055, 0.605, 0.125], 0.016); s.face = s.world([0, 0.58, 0.1]);
    s.skin(rough(18, 0.05)).soft(0.03); for (const [i, [x, y, z, r]] of [[-0.2, 0.98, -0.06, 0.12], [0.2, 1.03, -0.06, 0.13], [0.0, 0.98, -0.12, 0.12], [-0.05, 1.09, -0.07, 0.1], [0.23, 0.68, 0, 0.075], [-0.24, 0.75, -0.02, 0.07]].entries()) s.paint(...(i % 3 === 1 ? rust : leaf)).ell([x, y, z], [r, r * 0.75, r]);
    s.paint('#7f9440', { rough: 1, vary: 0.4 }).ell([0, 0.36, 0.12], [0.07, 0.09, 0.03]).ell([0.08, 0.5, -0.1], [0.06, 0.1, 0.04]).skin(null);
    if (m.boss) { s.soft(0).paint(...glow('#ffb03a')).limb([-0.03, 0.4, 0.135], [0.01, 0.33, 0.14], 0.011).limb([0.01, 0.33, 0.14], [-0.015, 0.27, 0.13], 0.01); s.at([0.2, 0.83, 0.02], [0, 0.6, 0], () => A.skull(s, BONE), 0.6); }
  },
  mimic(s, m) {
    const w = [m.col, { rough: 0.7, edge: 0.85, vary: 0.2, wash: 1.2 }], gum = ['#b0384a', { rough: 0.3, edge: 0.4 }], grain = (x, y, z) => Math.sin(y * 90 + noise(x * 5, y * 3, z * 5) * 12) * 0.003;
    s.group(() => { s.paint(...w).skin(grain).box([0, 0.24, 0], [0.31, 0.15, 0.21], null, 0.02).skin(null).paint(...gum).cut(() => s.box([0, 0.36, 0.01], [0.27, 0.12, 0.17], null, 0.03)); });
    s.at([0, 0.4, -0.2], [-0.85, 0, 0], () => { const half = (r, q) => (x, y, z) => Math.max(Math.hypot(y * 1.1, z) - r, Math.abs(x) - q, -y); s.group(() => { s.paint(...w).skin(grain).form([0, 0, 0.2], 0.42, half(0.21, 0.31)).skin(null).paint(...gum).cut(() => s.form([0, -0.02, 0.2], 0.4, half(0.17, 0.27))); }); s.paint(...BRONZE); for (const x of [-0.27, 0, 0.27]) s.form([x, 0, 0.2], 0.3, (X, y, z) => Math.max(Math.abs(Math.hypot(y * 1.1, z) - 0.216) - 0.011, Math.abs(X) - 0.028, -y)); s.paint(...BONE); for (let i = 0; i < 9; i++) s.cone([-0.26 + i * 0.065, -0.045, 0.385 - (i % 2) * 0.012], 0.004, 0.026, 0.055); for (const x of [-1, 1]) for (let i = 0; i < 4; i++) s.cone([x * 0.285, -0.04, 0.05 + i * 0.09], 0.004, 0.022, 0.045); s.paint(...glow('#ffe45a')).ball([-0.1, 0.1, 0.335], 0.05).ball([0.1, 0.1, 0.335], 0.05).paint('#1a0f0c').ell([-0.1, 0.095, 0.38], [0.011, 0.034, 0.012]).ell([0.1, 0.095, 0.38], [0.011, 0.034, 0.012]); });
    s.paint(...BRONZE); for (const x of [-0.27, 0.27]) s.box([x, 0.24, 0.21], [0.028, 0.155, 0.012], null, 0.004); s.paint(...BONE); for (let i = 0; i < 8; i++) s.cone([-0.23 + i * 0.066, 0.42, 0.195 - (i % 2) * 0.01], 0.025, 0.004, 0.05); for (const x of [-1, 1]) for (let i = 0; i < 3; i++) s.cone([x * 0.285, 0.41, -0.08 + i * 0.1], 0.022, 0.004, 0.042);
    s.paint(...gum).soft(0.02).tube([[0, 0.3, 0.02], [0.03, 0.42, 0.16], [0.08, 0.36, 0.31], [0.16, 0.2, 0.37], [0.13, 0.1, 0.42], [0.04, 0.09, 0.44]], (t) => 0.056 - t * 0.022).soft(0.03).paint('#7a3a44', { rough: 0.4 }); for (const [x, z] of [[-0.24, 0.16], [0.24, 0.16], [-0.24, -0.15], [0.24, -0.15]]) { s.tube([[x, 0.13, z], [x * 1.35, 0.07, z * 1.4], [x * 1.45, 0.015, z * 1.7]], (t) => 0.05 - t * 0.012); }
    s.face = s.world([0, 0.5, 0.05]);
  },
};
export function foe(m, ground) {
  const s = new Sculpt(), k = m.size || 1, big = m.boss || k > 1.4;
  base(s, (big ? 0.5 : 0.4), m.boss ? '#d9a441' : m.gear === undefined && m.look === 'robe' ? '#d9c48f' : '#8f1f1c', ground, (m.look || 'x').length + (m.gear || '').length);
  s.at([0, TOP - 0.004, 0], null, () => (LOOKS[m.look] || LOOKS.human)(s, m), (m.look === 'spider' && big ? k * 0.74 : k) * 1.06);
  return s;
}
