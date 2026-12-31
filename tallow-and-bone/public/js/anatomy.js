// The parts figures are made of: a poseable skeleton, faces, hair, cloth, armour and weapons.
// Figures face +z. Their right hand is on the -x side.
import { add, sub, mul, mix, len, unit, cross, mv, euler, frame, noise, rough } from './sculpt.js';

export const STEEL = ['#a9b0b8', { metal: 0.85, rough: 0.36, edge: 1, vary: 0.05 }], IRON = ['#6d7178', { metal: 0.8, rough: 0.45, edge: 1 }], GOLD = ['#d9a441', { metal: 0.85, rough: 0.34, edge: 0.9, vary: 0.05 }];
export const BRONZE = ['#a9713f', { metal: 0.8, rough: 0.42, edge: 1 }], BLACK = ['#3a3b44', { metal: 0.7, rough: 0.4, edge: 1 }];
export const LEATHER = ['#6e4527', { rough: 0.6, edge: 0.7 }], DARKLEATHER = ['#40291c', { rough: 0.6, edge: 0.8 }], WOOD = ['#7a4f2c', { rough: 0.7, edge: 0.8, vary: 0.2 }], BONE = ['#e2d3ae', { rough: 0.6, edge: 0.4 }];
export const EYE = ['#e4dac8', { rough: 0.3, wash: 0.1, vary: 0 }], PUPIL = ['#1b1210', { rough: 0.25, wash: 0, vary: 0, edge: 0 }];
export const glow = (c) => [c, { glow: 1, rough: 0.35, wash: 0, vary: 0, edge: 0 }];
export const cloth = (c, o) => [c, { rough: 0.8, edge: 0.45, ...o }];
const cl = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.round(cl(parseInt(hex.slice(i, i + 2), 16) * k, 0, 255)).toString(16).padStart(2, '0')).join('');

// ---- skeleton --------------------------------------------------------------------------------
// Bend a two-bone limb so it reaches from a to b, with the joint pushed towards `way`.
function bend(a, b, l1, l2, way) {
  let d = sub(b, a), n = len(d);
  const max = (l1 + l2) * 0.995;
  if (n > max) { b = add(a, mul(d, max / n)); d = sub(b, a); n = max; }
  const x = (l1 * l1 - l2 * l2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), y = unit(d);
  const w = unit(sub(way, mul(y, way[0] * y[0] + way[1] * y[1] + way[2] * y[2])));
  return [add(add(a, mul(y, x)), mul(w, h)), b];
}
export const FRAMES = {
  human: { leg: 1, tor: 1, w: 1, bulk: 1, head: 1, gear: 1 }, elf: { leg: 1.08, tor: 1.03, w: 0.96, bulk: 0.9, head: 0.95, gear: 1 }, dwarf: { leg: 0.7, tor: 0.86, w: 1.14, bulk: 1.24, head: 1.12, gear: 0.93 },
  halfling: { leg: 0.7, tor: 0.76, w: 0.86, bulk: 0.88, head: 1.06, gear: 0.82 }, orc: { leg: 1, tor: 1.08, w: 1.14, bulk: 1.26, head: 1.06, gear: 1.08 },
};
export function rig(o) {
  const F = o.frame || FRAMES.human, hipY = 0.46;
  const J = ([x, y, z]) => [x * F.w, y < hipY ? y * F.leg : hipY * F.leg + (y - hipY) * F.tor, z * F.w];
  const hip = J(o.hip || [0, 0.46, 0]), chest = J(o.chest || [0, 0.655, 0]), head = J(o.head || [0, 0.915, 0.02]);
  const cr = euler(o.chestR || [0, 0, 0]), hr = euler(o.hipR || [0, 0, 0]), sw = (o.sw || 0.135) * F.w * (0.5 + 0.5 * F.bulk);
  const j = { F, hip, chest, head, cr, hr, headR: euler(o.headR || [0, 0, 0]), bulk: F.bulk * (o.bulk || 1), side: {} };
  for (const s of [-1, 1]) {
    const i = s < 0 ? 0 : 1, sh = add(chest, mv(cr, [s * sw, 0.068 * F.tor, -0.005])), th = add(hip, mv(hr, [s * 0.066 * F.w, -0.03, 0]));
    const f = o.feet?.[i] || [s * 0.105, 0, 0.02], foot = [f[0] * F.w, (f[1] || 0) + 0.045, f[2] * F.w], hand = J(o.hands?.[i] || [s * 0.2, 0.47, 0.09]);
    const arm = 0.158 * (0.35 + 0.65 * F.tor) * (o.arm || 1), leg = 0.232 * F.leg;
    const [el, ha] = bend(sh, hand, arm, arm * 0.96, o.elbow?.[i] || [s * 0.7, -0.6, -0.5]), [kn, an] = bend(th, foot, leg, leg * 0.98, o.knee?.[i] || [s * 0.35, 0, 1]);
    j.side[s] = { s, sh, el, hand: ha, th, kn, an, yaw: o.toes?.[i] ?? s * 0.35, fore: unit(sub(ha, el)) };
  }
  j.R = j.side[-1]; j.L = j.side[1];
  return j;
}

// ---- body ------------------------------------------------------------------------------------
export function legs(s, j, pants, boots, { r = 1, cuff = true } = {}) {
  const b = j.bulk * r;
  for (const q of [j.R, j.L]) {
    s.group(() => { s.paint(...pants).soft(0.03).skin(worn(pants)); s.limb(q.th, q.kn, 0.06 * b, 0.044 * b).limb(q.kn, q.an, 0.044 * b, 0.03 * b).ell(add(mix(q.kn, q.an, 0.35), [0, 0, -0.014]), [0.034 * b, 0.055, 0.036 * b]); s.skin(null); });
    if (boots) foot(s, j, q, boots, b, cuff);
  }
}
export function foot(s, j, q, boots, b, cuff = true) {
  s.at(q.an, [0, q.yaw, 0], () => {
    s.group(() => { s.paint(...boots).soft(0.025); s.limb([0, 0.01, -0.008], [0, -0.012, 0.075], 0.036 * b, 0.031 * b).ell([0, -0.02, -0.012], [0.034 * b, 0.025, 0.04]); if (cuff) s.limb([0, 0.01, 0], [0, 0.085, 0], 0.036 * b, 0.042 * b); });
    if (cuff) s.soft(0).ring([0, 0.085, 0], 0.038 * b, 0.013, null, 1.4);
    s.soft(0).box([0, -0.041, 0.028], [0.034 * b, 0.007, 0.066], null, 0.005);
  });
}
export function torso(s, j, mat, { chest = 1, belly = 0 } = {}) {
  const b = j.bulk;
  s.group(() => {
    s.paint(...mat).soft(0.06).skin(worn(mat));
    s.at(j.chest, j.cr, () => { s.ell([0, 0.012, 0], [0.122 * b * chest, 0.118 * j.F.tor, 0.088 * b * chest]).limb([-0.095 * b, 0.065, -0.004], [0.095 * b, 0.065, -0.004], 0.046 * b); });
    s.limb(j.chest, j.hip, 0.082 * b, 0.084 * b);
    s.at(j.hip, j.hr, () => s.ell([0, -0.005, 0], [0.098 * b, 0.066, 0.08 * b]));
    if (belly) s.ell(add(mix(j.chest, j.hip, 0.62), [0, 0, 0.03 * b]), [0.1 * b * belly, 0.1 * belly, 0.085 * b * belly]);
    s.skin(null);
  });
}
// A bare, muscled torso.
export function muscle(s, j, skin, k = 1) {
  const b = j.bulk;
  torso(s, j, skin, { chest: 1.04 });
  s.paint(...skin).soft(0.022);
  s.at(j.chest, j.cr, () => { s.both((x) => { s.ell([x * 0.054 * b, 0.028, 0.066 * b], [0.057 * b, 0.041, 0.034 * k], [0.15, x * 0.3, x * -0.12]); s.ell([x * 0.075 * b, 0.02, -0.06 * b], [0.05 * b, 0.075, 0.03]); }); });
  const up = sub(j.chest, j.hip), z = j.F.w;
  for (let r = 0; r < 3; r++) s.both((x) => s.ell(add(add(j.hip, mul(up, 0.62 - r * 0.2)), [x * 0.027 * z, 0, 0.078 * b - r * 0.002]), [0.026 * z, 0.019, 0.013]));
}
export function arms(s, j, sleeve, { hand, fore, r = 1, only } = {}) {
  const b = j.bulk * r;
  for (const q of [j.R, j.L]) {
    if (only && q.s !== only) continue;
    s.group(() => { const had = s.bump; if (!had) s.skin(worn(sleeve)); s.paint(...sleeve).soft(0.028); s.ball(q.sh, 0.05 * b).limb(q.sh, q.el, 0.044 * b, 0.036 * b).ell(mix(q.sh, q.el, 0.5), [0.045 * b, 0.05, 0.045 * b]); if (fore) s.paint(...fore).skin(had); s.limb(q.el, q.hand, 0.038 * b, 0.027 * b).ell(mix(q.el, q.hand, 0.3), [0.04 * b, 0.045, 0.04 * b], frame(q.fore)); s.skin(had); });
    if (hand) fist(s, q, hand, b);
  }
}
export function fist(s, q, mat, b = 1, dir) {
  const c = add(q.hand, mul(q.fore, 0.022));
  q.grip = c;
  s.group(() => {
    s.paint(...mat).soft(0.012);
    s.at(c, frame(dir || q.fore, [0, 0, 1]), () => { s.soft(0.02).ell([0, 0, -0.004], [0.031 * b, 0.034 * b, 0.029 * b]); s.soft(0.007); for (let i = 0; i < 4; i++) s.limb([-0.022 * b, (i - 1.5) * 0.0165 * b, 0.026 * b], [0.02 * b, (i - 1.5) * 0.0165 * b, 0.03 * b], 0.0115 * b); s.soft(0.008).limb([q.s * 0.024 * b, 0.018 * b, 0.0], [q.s * -0.002, 0.034 * b, 0.032 * b], 0.0115 * b); });
  });
}
export function openHand(s, q, mat, b = 1, dir) {
  q.grip = add(q.hand, mul(q.fore, 0.03));
  s.group(() => { s.paint(...mat).soft(0.012); s.at(add(q.hand, mul(q.fore, 0.018)), frame(dir || q.fore, [0, 1, 0]), () => { s.box([0, 0, 0], [0.027 * b, 0.028 * b, 0.014], null, 0.012); for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.0165 * b; s.tube([[x, 0.02, 0], [x * 1.35, 0.052, 0.004], [x * 1.5, 0.072, 0.018]], (t) => 0.0098 - t * 0.0015); } s.tube([[-q.s * 0.022, -0.008, 0.004], [-q.s * 0.05, 0.018, 0.018]], 0.0105); }); });
}

// ---- heads -----------------------------------------------------------------------------------
const strands = (n, amp = 0.0035, v = 14) => (x, y, z) => Math.sin(Math.atan2(x, z) * n + y * v + noise(x * 20, y * 20, z * 20) * 4) * amp;
// Everything inside headAt() is measured on a head about 0.2 tall, centred on the skull.
export const headAt = (s, j, fn, k = 1) => { s.face ||= s.world(j.head); return s.at(j.head, j.headR, fn, j.F.head * 1.05 * k); };
export function face(s, j, skin, o = {}) {
  const n = o.neck ?? 0.043;
  if (n) s.paint(...skin).soft(0.03).limb(add(j.chest, mv(j.cr, [0, 0.085, 0])), add(j.head, [0, -0.04, -0.012]), n * (0.6 + 0.4 * j.bulk), n * 0.9);
  headAt(s, j, () => s.group(() => {
    s.paint(...skin).soft(0.035);
    s.ell([0, 0.018, -0.008], [0.08, 0.088, 0.09]).ell([0, -0.04, 0.02], [0.056 * (o.jaw || 1), 0.05, 0.058 * (0.7 + 0.3 * (o.jaw || 1))]);
    s.soft(0.022).both((x) => s.ball([x * 0.047, -0.018, 0.058], 0.021));
    s.limb([-0.042, 0.027, 0.074], [0.042, 0.027, 0.074], 0.0135 * (o.brow || 1));
    s.soft(0.014).cut(() => s.both((x) => s.ell([x * 0.033, 0.004, 0.092], [0.021, 0.0145, 0.02])), true);
    s.soft(0.01).limb([0, 0.018, 0.084], [0, -0.02, 0.098 + 0.008 * (o.nose || 1)], 0.0085, 0.0135 * (o.nose || 1)).both((x) => s.ball([x * 0.011, -0.022, 0.092], 0.009 * (o.nose || 1)));
    s.paint(shade(skin[0], 0.62), { rough: 0.5 }).soft(0.004).cut(() => s.box([0, -0.0495, 0.084], [0.022 * (o.jaw || 1), 0.0028, 0.018], null, 0.002));
    s.paint(...skin).soft(0.01).limb([-0.013, -0.059, 0.074], [0.013, -0.059, 0.074], 0.0085);
    s.soft(0.008);
    if (o.ear === 'point') s.both((x) => s.tube([[x * 0.078, -0.008, 0], [x * 0.1, 0.022, -0.018], [x * 0.132, 0.068, -0.046]], (t) => 0.02 - t * 0.0125));
    else if (o.ear === 'wide') s.both((x) => s.tube([[x * 0.074, 0, 0.004], [x * 0.13, 0.03, -0.016], [x * 0.21, 0.05, -0.05]], (t) => 0.026 - t * 0.017));
    else s.both((x) => s.ell([x * 0.08, -0.004, -0.004], [0.013, 0.026, 0.018], [0, x * -0.3, 0]));
    if (o.tusks) { s.paint(...BONE).soft(0); s.both((x) => s.tube([[x * 0.022, -0.052, 0.08], [x * 0.029, -0.03, 0.094], [x * 0.028, -0.014, 0.094]], (t) => 0.0098 - t * 0.005)); }
    s.soft(0);
    if (o.eyes) { s.paint(...glow(o.eyes)); s.both((x) => s.ell([x * 0.033, 0.004, 0.078], [0.0145, 0.0085, 0.01], [0, 0, x * 0.25])); } else {
      s.paint(...EYE).both((x) => s.ell([x * 0.0325, 0.002, 0.0725], [0.0155, 0.0105, 0.0115]));
      s.paint(...PUPIL).both((x) => s.ell([x * 0.0315, 0.0015, 0.0825], [0.0082, 0.0092, 0.0036]));
      s.paint(shade(skin[0], 0.8), { rough: 0.55 }).soft(0.004).both((x) => s.limb([x * 0.015, 0.0135, 0.0835], [x * 0.052, 0.0105, 0.073], 0.0082));
    }
    if (o.browHair) { s.paint(...o.browHair); s.both((x) => s.limb([x * 0.014, 0.025, 0.0875], [x * 0.052, 0.034, 0.0745], 0.0075, 0.0045)); }
  }));
}
export function hair(s, j, color, style) {
  if (style === 'bald') return;
  const m = [color, { rough: 0.55, edge: 0.7 }];
  headAt(s, j, () => s.group(() => {
    s.paint(...m).soft(0.03).skin(strands(20));
    const cap = () => { s.ell([0, 0.034, -0.02], [0.092, 0.09, 0.094]); s.soft(0.012).cut(() => s.ell([0, -0.03, 0.09], [0.074, 0.088, 0.075]), true); s.soft(0.03); };
    if (style === 'mohawk') { s.skin(null); for (let i = 0; i < 7; i++) { const a = -0.55 + i * 0.42; s.limb([0, 0.02 + Math.cos(a) * 0.085, -0.01 - Math.sin(a) * -0.085 * -1], [0, 0.02 + Math.cos(a) * 0.15, -0.01 - Math.sin(a) * 0.145], 0.019, 0.011); } } else {
      cap();
      if (style === 'long') { s.limb([0, 0.01, -0.07], [0, -0.13, -0.085], 0.062, 0.05); s.both((x) => s.tube([[x * 0.07, 0.03, 0.02], [x * 0.092, -0.05, 0.012], [x * 0.084, -0.13, 0.014]], (t) => 0.026 - t * 0.012)); }
      if (style === 'tied') { s.skin(null).ball([0, 0.075, -0.1], 0.036).tube([[0, 0.07, -0.12], [0.012, 0.0, -0.16], [0.03, -0.1, -0.15]], (t) => 0.034 - t * 0.02); }
      if (style === 'curls') { s.skin(null).soft(0.012); for (let i = 0; i < 26; i++) { const a = i * 2.4, y = 1 - i / 17, r = Math.sqrt(Math.max(0, 1 - y * y)); if (y > -0.45 && !(Math.cos(a) * r > 0.55 && y < 0.5)) s.ball([Math.sin(a) * r * 0.088, 0.035 + y * 0.082, -0.016 + Math.cos(a) * r * 0.088], 0.027); } }
    }
    s.skin(null);
  }));
}
export function beard(s, j, color, style) {
  if (!style || style === 'none') return;
  const m = [color, { rough: 0.55, edge: 0.7 }];
  headAt(s, j, () => s.group(() => {
    s.paint(...m).soft(0.02).skin((x, y, z) => Math.sin(x * 260 + noise(x * 30, y * 18, z * 30) * 5) * 0.0032);
    s.both((x) => s.tube([[x * 0.074, 0.0, 0.026], [x * 0.062, -0.045, 0.055], [x * 0.02, -0.076, 0.078]], 0.019));
    s.both((x) => s.limb([x * 0.005, -0.034, 0.099], [x * 0.036, -0.05, 0.085], 0.0115, 0.008));
    if (style === 'short') s.ell([0, -0.08, 0.066], [0.036, 0.026, 0.03]);
    if (style === 'full') s.ell([0, -0.1, 0.07], [0.06, 0.06, 0.036]).ell([0, -0.15, 0.076], [0.04, 0.06, 0.026]);
    if (style === 'long') s.ell([0, -0.1, 0.07], [0.056, 0.06, 0.036]).tube([[0, -0.12, 0.078], [0.004, -0.21, 0.09], [-0.012, -0.3, 0.082]], (t) => 0.043 - t * 0.032);
    if (style === 'braids') { s.ell([0, -0.1, 0.07], [0.064, 0.055, 0.038]); s.skin(null).soft(0.008).both((x) => { for (let i = 0; i < 5; i++) s.ell([x * (0.03 + i * 0.004), -0.135 - i * 0.027, 0.086], [0.021 - i * 0.002, 0.017, 0.019], [0, 0, i % 2 ? 0.5 : -0.5]); }); s.paint(...GOLD).soft(0).both((x) => s.ring([x * 0.047, -0.258, 0.086], 0.013, 0.008, null, 1.6)); }
    s.skin(null);
  }));
}
export function hood(s, j, mat, { deep = 1, point = 1 } = {}) {
  headAt(s, j, () => s.group(() => {
    s.paint(...mat).soft(0.05).skin((x, y, z) => Math.sin(y * 60 + Math.abs(x) * 50 + z * 18) * 0.0022);
    s.ell([0, 0.024, -0.012], [0.11, 0.115, 0.118]).tube([[0, 0.085, -0.05], [0, 0.085, -0.12], [0, 0.055, -0.165]], (t) => (0.055 - t * 0.035) * (0.5 + point * 0.5));
    s.ell([0, -0.075, -0.028], [0.108, 0.07, 0.1]);
    s.soft(0.012).cut(() => { s.paint(shade(mat[0], 0.5), { rough: 0.9 }); s.ell([0, -0.012, 0.062], [0.075, 0.1, 0.1 * deep]).ell([0, 0.01, 0.0], [0.085, 0.095, 0.09]); });
    s.paint(...mat).skin(null).soft(0.01).tube(Array.from({ length: 11 }, (_, i) => { const a = 0.35 + (i / 10) * 5.58; return [Math.sin(a) * 0.084, -0.012 - Math.cos(a) * -0.108 * -1, 0.058 + Math.cos(a) * -0.03]; }), 0.0125);
  }));
}

// ---- cloth -----------------------------------------------------------------------------------
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// A hanging skirt or robe, from p downwards. Folds deepen towards the hem.
export function skirt(s, p, mat, { h, r0, r1, n = 7, amp = 0.02, sway = [0, 0], flat = 0.86, rag = 0, trim, seed = 0, open = 0, rot }) {
  const R = (t, a) => r0 + (r1 - r0) * t ** 0.85 + amp * (0.12 + 0.88 * t) * (1.15 - 2.1 * Math.abs(Math.sin((a * n + seed + t * 1.6) / 2)) ** 0.85 + 0.4 * Math.sin(a * (n * 2 - 3) + seed * 2 - t * 2));
  const f = (x, y, z) => {
    const t = cl(-y / h), X = x - sway[0] * t * t, Z = (z - sway[1] * t * t) / flat, a = Math.atan2(X, Z), q = Math.hypot(X, Z), hem = rag ? h * (1 - rag * noise(a * 5 + seed + 20, 3, seed) ** 1.5) : h;
    let d = (q - R(t, a)) * 0.72;
    if (open) d = Math.max(d, (open - Math.abs(a)) * q * 0.7);
    return Math.max(d, y - 0.01, (-hem - y) * 0.8);
  };
  const m = [mat[0], { ...mat[1] }];
  if (trim) { const o = s.world(p)[1], k = s.T.s; m[1].alt = trim; m[1].pat = (x, y) => (y < o - (h - 0.034) * k && y > o - (h - 0.012) * k ? 1 : 0); }
  s.paint(...m).form(p, Math.hypot(h, r1 + amp * 1.5 + Math.hypot(...sway)), f, rot);
}
// A cape hung from the shoulders at p, covering an arc behind the figure.
export function cape(s, p, mat, { h, r0 = 0.12, r1 = 0.24, arc = 1.35, arc1 = 1.15, n = 6, amp = 0.022, sway = [0, -0.05], thick = 0.014, rag = 0, trim, flat = 0.85, seed = 1, rot, lining } = {}) {
  const f = (x, y, z) => {
    const t = cl(-y / h), X = x - sway[0] * t * t, Z = (z - sway[1] * t * t) / flat, a = wrap(Math.atan2(X, Z) - Math.PI), q = Math.hypot(X, Z), hem = rag ? h * (1 - rag * noise(a * 6 + seed + 30, 5, seed) ** 1.5) : h * (1 - 0.05 * Math.cos(a * 2));
    const R = r0 + (r1 - r0) * t ** 0.8 + amp * (0.25 + 0.75 * t) * (Math.sin(a * n + seed + t) + 0.4 * Math.sin(a * (n * 2 + 1) - t * 2.5 + seed));
    return Math.max((Math.abs(q - R) - thick) * 0.7, (Math.abs(a) - (arc + (arc1 - arc) * t)) * Math.max(q, 0.05) * 0.8, y, (-hem - y) * 0.8);
  };
  const m = [mat[0], { ...mat[1] }];
  if (trim) { const o = s.world(p)[1], k = s.T.s; m[1].alt = trim; m[1].pat = (x, y) => (y < o - (h * 0.92 - 0.036) * k && y > o - (h * 0.92 - 0.016) * k ? 1 : 0); }
  s.paint(...m).form(p, Math.hypot(h, r1 + amp * 1.5 + Math.hypot(...sway)), f, rot);
  if (lining) return;
}
export function belt(s, j, mat = LEATHER, buckle = GOLD, r = 1, y = 0.02) {
  const b = j.bulk * r;
  s.at(j.hip, j.hr, () => {
    s.paint(...mat).soft(0).form([0, y, 0], 0.13 * b, (x, v, z) => { const q = Math.hypot(x / 0.103, z / 0.087) * 0.095 - 0.095 * b; return Math.max(Math.abs(q) - 0.011, Math.abs(v) - 0.017) * 0.9; });
    if (buckle) s.paint(...buckle).box([0, y, 0.09 * b], [0.021, 0.021, 0.009], null, 0.005).paint(...DARKLEATHER).cut(() => s.box([0, y, 0.098 * b], [0.011, 0.011, 0.006], null, 0.002));
  });
}
export function pouch(s, j, x, z = 0.05, r = 1) { s.at(j.hip, j.hr, () => { s.paint(...LEATHER).soft(0.01).box([x * r, -0.028, z], [0.027, 0.029, 0.02], [0, x * 6, 0], 0.013); s.paint(...DARKLEATHER).soft(0.004).box([x * r, -0.013, z + 0.004], [0.029, 0.015, 0.021], [0, x * 6, 0], 0.01); s.paint(...GOLD).soft(0).ball([x * r * 1.05, -0.024, z + 0.026], 0.0075); }); }
export function strap(s, j, mat = LEATHER, side = 1) {
  const b = j.bulk;
  s.at(j.chest, j.cr, () => s.paint(...mat).soft(0).form([0, 0, 0], 0.2, (x, y, z) => { const u = (x * side + (y + 0.02) * 1.15) / 1.52, q = Math.hypot(x / 0.13, (y - 0.01) / 0.16, z / 0.1) - b * 0.965; return Math.max(Math.abs(u) - 0.016, Math.abs(q) * 0.1 - 0.0085, y - 0.115) * 0.9; }));
}

// ---- armour ----------------------------------------------------------------------------------
export function pauldron(s, j, q, mat, trim, k = 1) {
  const b = j.bulk * k, out = unit(sub(q.el, q.sh)), r = frame(mix(out, [q.s * 0.7, 0.2, 0], 0.55), [0, 1, 0]);
  s.group(() => {
    for (let i = 0; i < 3; i++) {
      const c = add(q.sh, mul(out, i * 0.026 - 0.012)), a = 0.074 * b - i * 0.007;
      s.paint(...mat).soft(0).group(() => { s.soft(0).ell(c, [a, a * 0.95, a]); s.cut(() => s.box(add(c, mul(out, 0.07 + 0.012)), [0.2, 0.07, 0.2], frame(out), 0.001).ell(add(c, mul(out, 0.02)), [a - 0.014, a - 0.014, a - 0.014]), true); });
      if (i === 2 || i === 0) s.paint(...trim).ring(add(c, mul(out, 0.008)), a * 0.985, 0.0085, frame(out));
    }
    s.paint(...trim).ball(add(q.sh, mul(mv(r, [0, 1, 0]), 0.075 * b - 0.012)), 0.013);
  });
}
export function plateChest(s, j, mat, trim) {
  const b = j.bulk;
  s.at(j.chest, j.cr, () => {
    s.group(() => { s.paint(...mat).soft(0.03).ell([0, 0.01, 0.004], [0.135 * b, 0.125, 0.106 * b]).ell([0, -0.055, 0.002], [0.108 * b, 0.08, 0.092 * b]); s.soft(0.012).limb([0, 0.08, 0.088 * b], [0, -0.1, 0.09 * b], 0.014, 0.01); s.soft(0).cut(() => s.box([0, 0.165, 0], [0.2, 0.06, 0.2]), true); });
    s.paint(...trim).soft(0).ring([0, 0.103, 0], 0.078 * b, 0.012, null, 1.2);
    s.form([0, -0.094, 0.002], 0.14 * b, (x, y, z) => { const q = Math.hypot(x / 0.104, z / 0.089) * 0.096 - 0.096 * b; return Math.max(Math.abs(q) - 0.0095, Math.abs(y) - 0.0125) * 0.9; });
  });
}
export function tassets(s, j, mat, trim, n = 6) {
  const b = j.bulk;
  s.at(j.hip, j.hr, () => { for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * Math.PI * 2, x = Math.sin(a), z = Math.cos(a); for (let r = 0; r < 2; r++) s.paint(...(r ? mat : mat)).soft(0).box([x * (0.108 + r * 0.013) * b, -0.03 - r * 0.045, z * (0.094 + r * 0.013) * b], [0.043 * b, 0.03, 0.0095], [0.22, a, 0].map((v, q) => (q ? v : -v)), 0.007); s.paint(...trim).box([x * 0.128 * b, -0.104, z * 0.114 * b], [0.04 * b, 0.007, 0.0105], [-0.22, a, 0], 0.004); } });
}
export function greaves(s, j, mat, trim) {
  const b = j.bulk;
  for (const q of [j.R, j.L]) {
    s.paint(...mat).soft(0.012).limb(mix(q.kn, q.an, 0.12), mix(q.kn, q.an, 0.95), 0.05 * b, 0.041 * b).limb(mix(q.th, q.kn, 0.3), mix(q.th, q.kn, 0.86), 0.065 * b, 0.054 * b);
    s.paint(...trim).soft(0).ell(add(q.kn, [0, 0, 0.022]), [0.042 * b, 0.04, 0.036 * b]).paint(...mat).cone(add(q.kn, [0, 0, 0.056 * b]), 0.016, 0.003, 0.012, [Math.PI / 2, 0, 0]);
    foot(s, j, q, mat, b * 1.08, false);
  }
}
export function gauntlets(s, j, mat, trim, sides = [-1, 1]) {
  const b = j.bulk;
  for (const x of sides) { const q = j.side[x]; s.paint(...mat).soft(0.01).limb(mix(q.el, q.hand, 0.32), q.hand, 0.046 * b, 0.035 * b); s.paint(...trim).soft(0).ring(mix(q.el, q.hand, 0.3), 0.043 * b, 0.0095, frame(q.fore)); s.paint(...mat).ball(q.el, 0.044 * b); }
}
export const mail = rough(1, 0);
export const rings = (x, y, z) => (Math.sin(x * 210) * Math.sin(y * 210 + (Math.floor(x * 33.4) % 2 ? 1.6 : 0)) + Math.sin(z * 210)) * 0.0022;
// Pulls and creases in worn cloth.
export const creases = (x, y, z) => { const n = noise(x * 9 + 4, y * 7 + 4, z * 9 + 4); return -(Math.abs(Math.sin(y * 34 + Math.atan2(x, z + 0.001) * 1.6 + n * 9)) ** 0.7) * 0.0065 * noise(x * 6 + 1, y * 6 + 7, z * 6 + 2) * 1.6 + 0.003; };
const worn = (m) => (((m[1].rough ?? 0) >= 0.7 && !m[1].metal) || !Object.keys(m[1]).length ? creases : null);
export const fur = (x, y, z) => -Math.abs(Math.sin(noise(x * 34, y * 15, z * 34) * 9)) * 0.013 + 0.004;

// ---- weapons: the grip is at the origin and the weapon points up y -----------------------------
const blade = (s, y, L, w, t, tip = 0.07) => s.form([0, y + L / 2, 0], L / 2 + 0.02, (x, v, z) => { const e = cl((L / 2 - v) / tip), W = Math.max(0.004, w * Math.sqrt(e) * (1 - 0.18 * (v / L + 0.5))), u = Math.abs(x); return Math.max((u - W) * 0.8, Math.abs(z) - t * (1.05 - 0.42 * cl(u / w)) + (u < w * 0.2 && v < L * 0.25 ? 0.003 : 0), Math.abs(v) - L / 2); });
const wrapGrip = (s, a, b, r) => s.paint(...DARKLEATHER).skin((x, y) => Math.sin(y * 330 + x * 90) * 0.0022).limb([0, a, 0], [0, b, 0], r).skin(null);
export const ARMS = {
  sword(s, m = STEEL, L = 0.44, w = 0.031) { s.soft(0); wrapGrip(s, -0.045, 0.045, 0.0145); s.paint(...GOLD).tube([[-0.083, 0.066, 0], [-0.03, 0.053, 0], [0.03, 0.053, 0], [0.083, 0.066, 0]], (t) => 0.0125 + Math.abs(t - 0.5) * 0.008).ball([0, -0.062, 0], 0.021); s.paint(...m); blade(s, 0.055, L, w, 0.014, 0.09); },
  dagger(s, m = STEEL) { s.soft(0); wrapGrip(s, -0.03, 0.03, 0.0135); s.paint(...BRONZE).limb([-0.04, 0.04, 0], [0.04, 0.04, 0], 0.011).ball([0, -0.044, 0], 0.016); s.paint(...m); blade(s, 0.045, 0.19, 0.025, 0.0125, 0.13); },
  scimitar(s, m = IRON) { s.soft(0); wrapGrip(s, -0.035, 0.035, 0.0145); s.paint(...BRONZE).limb([-0.045, 0.045, 0], [0.045, 0.045, 0], 0.012); s.paint(...m).form([0, 0.22, 0], 0.24, (x, y, z) => { const t = cl((y + 0.18) / 0.36), c = 0.075 * t * t - 0.012, w = (0.021 + 0.026 * Math.sin(t * 2.5)) * Math.sqrt(cl((1 - t) / 0.22)) + 0.003; return Math.max((Math.abs(x - c) - w) * 0.8, Math.abs(z) - 0.0135 + 0.005 * cl(Math.abs(x - c) / w), Math.abs(y) - 0.18); }); },
  greataxe(s, m = STEEL, trim = GOLD) {
    s.soft(0).paint(...WOOD).limb([0, -0.3, 0], [0, 0.42, 0], 0.0165); wrapGrip(s, -0.2, -0.08, 0.02); s.paint(...trim).ring([0, 0.23, 0], 0.018, 0.009, null, 1.6).ring([0, -0.29, 0], 0.018, 0.011, null, 1.6).cone([0, 0.455, 0], 0.021, 0.003, 0.05).ring([0, 0.4, 0], 0.018, 0.009, null, 1.6);
    s.both((x) => s.paint(...m).group(() => { s.soft(0).form([x * 0.085, 0.315, 0], 0.17, (u, v, z) => { u *= x; const q = Math.hypot(u + 0.06, v) - 0.155, top = Math.abs(v) - 0.045 - Math.max(0, u + 0.075) * 0.62, e = 0.019 - 0.013 * cl((u + 0.06) / 0.15); return Math.max(q, top * 0.8, Math.abs(z) - e, -u - 0.09); }); s.cut(() => s.both((v) => s.ball([x * 0.06, 0.315 + v * 0.112, 0], 0.046)), true); }));
  },
  cleaver(s, m = IRON) { s.soft(0).paint(...WOOD).limb([0, -0.14, 0], [0, 0.3, 0], 0.0165); s.paint(...DARKLEATHER).ring([0, 0.2, 0], 0.017, 0.009, null, 2).ring([0, 0.24, 0], 0.017, 0.009, null, 2); s.paint(...m).group(() => { s.form([0.07, 0.25, 0], 0.17, (u, v, z) => { const q = Math.hypot(u + 0.07, v) - 0.16; return Math.max(q, Math.abs(v + u * 0.25) - 0.05 - Math.max(0, u + 0.05) * 0.55, Math.abs(z) - 0.018 + 0.01 * cl((u + 0.06) / 0.15), -u - 0.075); }); s.cut(() => s.ball([0.1, 0.155, 0], 0.026).ball([0.152, 0.27, 0], 0.013), true); }); },
  mace(s, m = STEEL) { s.soft(0).paint(...DARKLEATHER); wrapGrip(s, -0.06, 0.06, 0.016); s.paint(...IRON).limb([0, 0.05, 0], [0, 0.27, 0], 0.0145).paint(...GOLD).ring([0, 0.075, 0], 0.016, 0.0095).ball([0, -0.074, 0], 0.021).ring([0, 0.215, 0], 0.016, 0.0095); s.paint(...m).ball([0, 0.29, 0], 0.036); for (let i = 0; i < 6; i++) s.box([Math.sin(i * 1.047) * 0.046, 0.29, Math.cos(i * 1.047) * 0.046], [0.0085, 0.047, 0.026], [0, i * 1.047, 0], 0.005); s.paint(...GOLD).cone([0, 0.352, 0], 0.017, 0.004, 0.022); },
  halberd(s, m = STEEL) { s.soft(0).paint(...WOOD).limb([0, -0.42, 0], [0, 0.42, 0], 0.0165); s.paint(...GOLD).ring([0, 0.36, 0], 0.018, 0.009, null, 2); s.paint(...m); blade(s, 0.42, 0.21, 0.027, 0.014, 0.16); s.form([0.075, 0.44, 0], 0.13, (u, v, z) => Math.max(Math.hypot(u + 0.04, v) - 0.115, Math.abs(v) - 0.055 - (u + 0.06) * 0.3, Math.abs(z) - 0.0125, -u - 0.07)).tube([[-0.01, 0.44, 0], [-0.06, 0.44, 0], [-0.1, 0.415, 0]], (t) => 0.018 - t * 0.012); },
  club(s) { s.soft(0.012).skin(rough(26, 0.012)).paint(...WOOD).tube([[0, -0.1, 0], [0, 0.1, 0], [0.012, 0.28, 0], [0, 0.42, 0]], (t) => 0.02 + t * t * 0.05).skin(null).soft(0); s.paint(...IRON).ring([0.006, 0.24, 0], 0.049, 0.012, null, 1.8).ring([0.004, 0.37, 0], 0.066, 0.012, null, 1.8); for (let i = 0; i < 9; i++) { const a = i * 2.4, y = 0.29 + (i % 3) * 0.055, r = 0.05 + (y - 0.28) * 0.1; s.cone([Math.sin(a) * (r + 0.02), y, Math.cos(a) * (r + 0.02)], 0.014, 0.002, 0.024, frame([Math.sin(a), 0, Math.cos(a)])); } },
  spear(s) { s.soft(0).paint(...WOOD).limb([0, -0.35, 0], [0, 0.4, 0], 0.014).paint(...IRON); blade(s, 0.39, 0.14, 0.03, 0.013, 0.12); s.paint(...DARKLEATHER).ring([0, 0.38, 0], 0.015, 0.009, null, 2.5); },
  staff(s, gem = '#7fe3ff', top = 'claw') {
    s.soft(0.01).skin(rough(18, 0.007)).paint(...WOOD).tube([[0, -0.5, 0], [0.006, -0.2, 0.004], [-0.005, 0.1, 0], [0, 0.38, 0]], (t) => 0.015 + t * 0.005).skin(null).soft(0);
    s.paint(...GOLD).ring([0, 0.31, 0], 0.021, 0.009, null, 1.5).ring([0, -0.06, 0], 0.018, 0.009, null, 1.5);
    if (top === 'claw') { s.paint(...WOOD).soft(0.008); for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.4, x = Math.sin(a), z = Math.cos(a); s.tube([[0, 0.36, 0], [x * 0.052, 0.41, z * 0.052], [x * 0.058, 0.47, z * 0.058], [x * 0.03, 0.525, z * 0.03]], (t) => 0.0165 - t * 0.007); } s.soft(0).paint(...glow(gem)).form([0, 0.45, 0], 0.06, (x, y, z) => (Math.abs(x) + Math.abs(y) * 0.72 + Math.abs(z) - 0.043) * 0.62); }
    if (top === 'skull') { s.at([0, 0.44, 0], null, () => skull(s, BONE, gem), 0.62); s.paint(...BONE).both((x) => s.tube([[x * 0.04, 0.47, 0], [x * 0.09, 0.5, -0.01], [x * 0.1, 0.57, 0]], (t) => 0.015 - t * 0.009)); }
    if (top === 'sun') { s.paint(...GOLD).ring([0, 0.46, 0], 0.062, 0.0125, [Math.PI / 2, 0, 0]); for (let i = 0; i < 8; i++) { const a = i * 0.7854; s.cone([Math.sin(a) * 0.092, 0.46 + Math.cos(a) * 0.092, 0], 0.013, 0.002, 0.026, [0, 0, -a]); } s.paint(...glow(gem)).ball([0, 0.46, 0], 0.036); }
  },
};
// Bows and strings live in the hand's own frame: y along the stave, z towards the target.
export function bow(s, L = 0.34, wood = WOOD) { s.soft(0.006).paint(...wood).tube([[0, -L, -0.085], [0, -L * 0.88, -0.05], [0, -L * 0.45, 0.012], [0, 0, 0.004], [0, L * 0.45, 0.012], [0, L * 0.88, -0.05], [0, L, -0.085]], (t) => 0.0125 + 0.007 * (1 - Math.abs(t - 0.5) * 2)); s.soft(0); wrapGrip(s, -0.04, 0.04, 0.021); s.paint(...GOLD).ring([0, 0.05, 0.004], 0.019, 0.008).ring([0, -0.05, 0.004], 0.019, 0.008); }
export const line = (s, a, b, r = 0.0088, m = ['#efe6d0', { rough: 0.7, wash: 0.2 }]) => s.paint(...m).soft(0).limb(a, b, r);
export function arrow(s, a, b) { const d = unit(sub(b, a)); s.soft(0).paint('#c9a777').limb(a, b, 0.0088).paint(...STEEL).cone(add(b, mul(d, 0.015)), 0.018, 0.002, 0.028, frame(d)); s.paint('#e8e0cf'); for (let i = 0; i < 3; i++) s.at(add(a, mul(d, 0.035)), frame(d), () => s.box([Math.sin(i * 2.09) * 0.015, 0, Math.cos(i * 2.09) * 0.015], [0.0065, 0.03, 0.014], [0, i * 2.09, 0], 0.003)); }
export function shield(s, face, trim, { kind = 'heater', mark = 'cross', ink = '#efe3c8', k = 1 } = {}) {
  // Faces +z, centred on the origin.
  const W = 0.118 * k, H = 0.15 * k;
  const out = kind === 'round' ? (x, y) => Math.hypot(x, y) - W * 1.12 : (x, y) => { const u = Math.abs(x), v = -y; return v < 0 ? Math.max(u - W, -v - H * 0.72) : Math.max(Math.hypot(u + W * 0.62, v) - W * 1.62, 0 - 1); };
  const bow2 = (x) => -x * x * 1.7;
  const lay = (gap, t, z0) => (x, y, z) => Math.max(out(x, y) + gap, Math.abs(z - z0 - bow2(x) - (kind === 'round' ? -y * y * 1.7 : 0)) - t) * 0.85;
  s.soft(0).paint(...face).form([0, 0, 0], 0.24 * k, lay(0.008, 0.012, 0)).paint(...trim).form([0, 0, 0], 0.24 * k, (x, y, z) => Math.max(Math.abs(out(x, y) + 0.008) - 0.0115, Math.abs(z - 0.003 - bow2(x) - (kind === 'round' ? -y * y * 1.7 : 0)) - 0.0165) * 0.85);
  const m = (f) => s.paint(ink, { rough: 0.5, edge: 0.6 }).form([0, 0, 0], 0.22 * k, (x, y, z) => Math.max(f(x / k, y / k) * k, out(x, y) + 0.012, Math.abs(z - 0.012 - bow2(x) - (kind === 'round' ? -y * y * 1.7 : 0)) - 0.0065) * 0.85);
  if (mark === 'cross') m((x, y) => Math.min(Math.max(Math.abs(x) - 0.017, Math.abs(y) - 1), Math.max(Math.abs(y - 0.022) - 0.017, Math.abs(x) - 1)));
  if (mark === 'chevron') m((x, y) => Math.abs(y + Math.abs(x) * 0.8 - 0.02) - 0.021);
  if (mark === 'sun') { m((x, y) => { const a = Math.atan2(x, y), q = Math.hypot(x, y); return Math.min(q - 0.032, Math.max(q - 0.052 - 0.028 * Math.cos(a * 8), 0.041 - q)); }); }
  if (mark === 'boss' || kind === 'round') s.paint(...trim).ball([0, 0, 0.004], 0.034 * k);
}
export function quiver(s, j) {
  s.at(j.chest, j.cr, () => s.at([0.05, 0.02, -0.12], [0.1, 0, -0.42], () => { s.soft(0).paint(...LEATHER).cone([0, 0, 0], 0.034, 0.043, 0.13, null, 0.01).paint(...GOLD).ring([0, 0.115, 0], 0.041, 0.0095).ring([0, -0.1, 0], 0.034, 0.0095); for (let i = 0; i < 6; i++) { const a = i * 1.047, x = Math.sin(a) * 0.022, z = Math.cos(a) * 0.022; s.paint('#c9a777').limb([x, 0.1, z], [x * 1.3, 0.2 + (i % 2) * 0.02, z * 1.3], 0.0085).paint(i % 2 ? '#e8e0cf' : '#b6402f').box([x * 1.3, 0.2 + (i % 2) * 0.02, z * 1.3], [0.0065, 0.03, 0.016], [0, a, 0], 0.004); } }));
}
export function book(s, cover = '#5a2230', k = 1) { s.at([0, 0, 0], null, () => { s.soft(0).paint(cover, { rough: 0.55, edge: 0.8 }).box([0, 0, 0.017], [0.062, 0.082, 0.007], null, 0.004).box([0, 0, -0.017], [0.062, 0.082, 0.007], null, 0.004).cone([-0.062, 0, 0], 0.023, 0.023, 0.082).paint('#e6d8b4', { edge: 0.2 }).box([0.002, 0, 0], [0.056, 0.076, 0.014], null, 0.002).paint(...GOLD).box([0.05, 0.07, 0.018], [0.016, 0.016, 0.0085], null, 0.003).box([0.05, -0.07, 0.018], [0.016, 0.016, 0.0085], null, 0.003).ring([0, 0, 0.024], 0.026, 0.007, [Math.PI / 2, 0, 0]); }, k); }
export function flame(s, color, core = '#fff3c0', k = 1) { s.at([0, 0, 0], null, () => { s.soft(0.02).paint(...glow(color)); for (const [x, z, h, r] of [[0, 0, 0.15, 0.036], [0.026, 0.012, 0.095, 0.022], [-0.024, 0.014, 0.11, 0.023], [0.004, -0.026, 0.1, 0.022]]) s.tube([[x, 0, z], [x * 1.6 + 0.008, h * 0.45, z * 1.4], [x * 0.7 - 0.01, h, z]], (t) => r * (1 - t * 0.88)); s.soft(0).paint(...glow(core)).ell([0, 0.03, 0.022], [0.02, 0.032, 0.02]); }, k); }
export function skull(s, mat = BONE, eyes, k = 1) {
  s.group(() => {
    s.paint(...mat).soft(0.02).ell([0, 0.02, -0.012], [0.082 * k, 0.082, 0.092]).box([0, -0.035, 0.044], [0.043, 0.03, 0.036], null, 0.02).both((x) => s.limb([x * 0.054, -0.006, 0.054], [x * 0.076, 0.0, -0.01], 0.0125));
    s.limb([-0.045, 0.034, 0.07], [0.045, 0.034, 0.07], 0.0125);
    s.paint('#2a1c16', { rough: 0.9, wash: 0.4 }).soft(0.008).cut(() => { s.both((x) => s.ell([x * 0.033, 0.006, 0.086], [0.0225, 0.021, 0.03])); s.both((x) => s.ell([x * 0.007, -0.024, 0.09], [0.0085, 0.013, 0.014])); });
    s.soft(0.004).cut(() => { for (let i = -2; i < 3; i++) s.box([i * 0.0155, -0.053, 0.082], [0.0022, 0.011, 0.012], null, 0.001); });
    s.paint(...mat).soft(0.008).ell([0, -0.082, 0.042], [0.041, 0.0165, 0.036]).both((x) => s.limb([x * 0.037, -0.078, 0.036], [x * 0.064, -0.03, 0.0], 0.0115));
    if (eyes) s.paint(...glow(eyes)).soft(0).both((x) => s.ball([x * 0.033, 0.005, 0.063], 0.0125));
  });
}
export const wing = (s, mat, side, k = 1) => s.group(() => {
  const root = [side * 0.05, 0, 0], tips = [[side * 0.3, 0.27, -0.12], [side * 0.4, 0.08, -0.13], [side * 0.33, -0.1, -0.1], [side * 0.18, -0.17, -0.06]].map((p) => mul(p, k)), el = mul([side * 0.17, 0.2, -0.1], k);
  s.paint(...mat).soft(0.012).tube([root, el, tips[0]], (t) => 0.02 - t * 0.007);
  for (const t of tips.slice(1)) s.limb(el, t, 0.013, 0.0085);
  const all = [tips[0], ...tips.slice(1), root];
  s.paint(shade(mat[0], 0.75), { rough: 0.6, edge: 0.6 }).soft(0.01);
  for (let i = 0; i + 1 < all.length; i++) web(s, el, all[i], all[i + 1], 0.0085);
});
// A thin membrane across a triangle, slightly scooped along its outer edge.
export function web(s, a, b, c, t = 0.008) {
  const ab = sub(b, a), n = unit(cross(ab, sub(c, a))), u = unit(ab), v = cross(n, u), B = len(ab), C = [((c[0] - a[0]) * u[0] + (c[1] - a[1]) * u[1] + (c[2] - a[2]) * u[2]), ((c[0] - a[0]) * v[0] + (c[1] - a[1]) * v[1] + (c[2] - a[2]) * v[2])];
  const side = (x, y, ax, ay, bx, by) => { const l = Math.hypot(bx - ax, by - ay); return ((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / l; };
  const sg = C[1] >= 0 ? 1 : -1, mx = (B + C[0]) / 2, my = C[1] / 2, w = Math.hypot(C[0] - B, C[1]);
  s.form(a, Math.max(B, Math.hypot(...C)) + 0.02, (x, y, z) => { const e = Math.max(side(x, y, 0, 0, B, 0) * sg, side(x, y, B, 0, C[0], C[1]) * sg, side(x, y, C[0], C[1], 0, 0) * sg), hole = w * 0.42 - Math.hypot(x - mx * 1.16, y - my * 1.16); return Math.max(e, hole, Math.abs(z) - t); }, [u[0], v[0], n[0], u[1], v[1], n[1], u[2], v[2], n[2]]);
}
export { add, sub, mul, mix, len, unit, frame, noise, rough, euler, mv };
