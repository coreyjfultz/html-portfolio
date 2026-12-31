// Dungeon furniture and the clutter on the game table, sculpted with the same tools as the figures.
import { Sculpt } from './sculpt.js';
import * as A from './anatomy.js';
import { PROPS2 } from './scenery2.js';
import { shade, glow, cloth, noise, rough, frame, WOOD, IRON, STEEL, GOLD, BRONZE, BONE, LEATHER, DARKLEATHER } from './anatomy.js';

const stone = (c, o) => [c, { rough: 0.9, edge: 0.85, vary: 0.2, wash: 1.1, ...o }];
const plank = (c = '#7b5030', o) => [c, { rough: 0.72, edge: 0.8, vary: 0.18, wash: 1.2, ...o }];
const chip = rough(9, 0.022), pit = rough(26, 0.008);
const worn = (x, y, z) => chip(x, y, z) + pit(x, y, z);
const grain = (x, y, z) => Math.sin(x * 90 + noise(x * 6 + 3, y * 3 + 3, z * 6 + 3) * 14) * 0.0028;
const grainY = (x, y, z) => Math.sin((x + z) * 95 + noise(x * 5 + 3, y * 2 + 3, z * 5 + 3) * 12) * 0.003;
const PI = Math.PI;

export const PROPS = {
  pillar(s, p) {
    s.skin(worn).paint(...stone(p.wall)).soft(0).box([0, 0.07, 0], [0.4, 0.075, 0.4], null, 0.03).paint(...stone(p.cap)).cone([0, 0.18, 0], 0.34, 0.3, 0.05, null, 0.02);
    s.group(() => { s.paint(...stone(p.cap)).soft(0.01).form([0, 0.6, 0], 0.55, (x, y, z) => { const a = Math.atan2(x, z), q = Math.hypot(x, z); return Math.max(q - 0.265 + 0.02 * Math.abs(Math.sin(a * 5)) ** 0.6 * -1 + 0.012, Math.abs(y) - 0.42 + 0.17 * noise(x * 5 + 9, 2, z * 5 + 4) + (x + z) * 0.12) * 0.85; }); s.cut(() => { s.ring([0, 0.5, 0], 0.29, 0.016); }); });
    s.paint(...stone(p.cap)).box([0.33, 0.05, 0.31], [0.08, 0.06, 0.07], [0.3, 0.5, 0.2], 0.02).box([-0.36, 0.04, 0.26], [0.05, 0.045, 0.06], [0.1, 1, 0.3], 0.015).skin(null);
    s.paint(p.moss, { rough: 1, vary: 0.4 }).skin(rough(30, 0.02)).soft(0.03).group(() => s.ell([0.12, 0.16, 0.27], [0.12, 0.03, 0.05]).ell([-0.24, 0.14, 0.2], [0.08, 0.025, 0.06])).skin(null);
  },
  brazier(s, p) {
    s.soft(0.01).paint(...IRON);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5, S = Math.sin(a), C = Math.cos(a); s.tube([[S * 0.12, 0.48, C * 0.12], [S * 0.13, 0.3, C * 0.13], [S * 0.2, 0.12, C * 0.2], [S * 0.27, 0.03, C * 0.27], [S * 0.33, 0.045, C * 0.33]], (t) => 0.026 - t * 0.006); }
    s.ring([0, 0.2, 0], 0.17, 0.013).group(() => { s.ell([0, 0.62, 0], [0.29, 0.2, 0.29]).cut(() => { s.box([0, 0.75, 0], [0.4, 0.13, 0.4]); s.ell([0, 0.64, 0], [0.25, 0.16, 0.25]); }); });
    s.paint(...BRONZE).soft(0).ring([0, 0.62, 0], 0.288, 0.022).paint(...IRON); for (let i = 0; i < 8; i++) { const a = i * 0.785; s.cone([Math.sin(a) * 0.29, 0.67, Math.cos(a) * 0.29], 0.02, 0.004, 0.045); }
    s.paint('#2a1a16', { rough: 1 }).skin(rough(16, 0.03)).ell([0, 0.56, 0], [0.23, 0.08, 0.23]).skin(null); s.paint('#ff7a2a', { glow: 0.55, rough: 1, vary: 0.5 }); for (let i = 0; i < 9; i++) s.ball([Math.sin(i * 2.4) * 0.05 * (i % 4), 0.62 + (i % 3) * 0.012, Math.cos(i * 2.4) * 0.05 * (i % 4)], 0.034);
  },
  barrel(s) {
    s.group(() => { s.paint(...plank('#855632')).soft(0).form([0, 0.29, 0], 0.4, (x, y, z) => { const a = Math.atan2(x, z), q = Math.hypot(x, z); return Math.max(q - 0.245 + y * y * 0.62 + 0.012 * Math.abs(Math.cos(a * 7)) ** 14, Math.abs(y) - 0.28) * 0.85 + Math.sin(a * 70) * 0.0014; }); s.cut(() => s.cone([0, 0.57, 0], 0.17, 0.175, 0.03)); });
    s.paint(...IRON); for (const [y, r] of [[0.08, 0.222], [0.2, 0.245], [0.39, 0.245], [0.51, 0.222]]) s.ring([0, y, 0], r, 0.013, null, 1.9);
    s.paint(...DARKLEATHER).cone([0, 0.3, 0.243], 0.03, 0.024, 0.02, [PI / 2, 0, 0]);
  },
  crate(s, p, v) {
    const crate = (c, h, y) => s.at(c, [0, y, 0], () => { s.paint(...plank('#94683f')).skin(grain); for (let i = -1; i < 2; i++) { const o = i * h * 0.6; s.box([o, 0, 0], [h * 0.28, h * 0.9, h * 0.93], null, 0.006); } s.paint(...plank('#6b4527')); for (const Y of [-1, 1]) for (const Z of [-1, 1]) { s.box([0, Y * h * 0.86, Z * h * 0.92], [h, h * 0.14, h * 0.1], null, 0.008); s.box([Z * h * 0.92, 0, Y * h * 0.92], [h * 0.12, h * 0.95, h * 0.12], null, 0.008); s.box([Z * h * 0.92, Y * h * 0.86, 0], [h * 0.1, h * 0.14, h], null, 0.008); } for (const Z of [-1, 1]) s.box([0, 0, Z * h * 0.95], [h * 0.1, h * 1.08, h * 0.06], [0, 0, 0.78], 0.006); s.skin(null).paint(...IRON); for (const x of [-1, 1]) for (const y1 of [-1, 1]) s.ball([x * h * 0.86, y1 * h * 0.86, h * 1.01], 0.013); });
    crate([-0.02, 0.24, -0.02], 0.24, v * 0.7 - 0.3); crate([0.07, 0.61, 0.0], 0.13, v * 2.4);
    s.paint(...cloth('#a98d5f', {})).skin(rough(14, 0.02)).soft(0.03).group(() => s.ell([0.24, 0.1, 0.27], [0.11, 0.1, 0.09]).ball([0.24, 0.21, 0.27], 0.035)).skin(null).paint(...LEATHER).ring([0.24, 0.185, 0.27], 0.035, 0.012);
  },
  coffin(s, p, v) {
    const hex = (h, w, l) => (x, y, z) => Math.max(Math.abs(x) - w * (z > 0.18 * l ? 1 - (z - 0.18 * l) * 0.55 : 1 + (z - 0.18 * l) * 0.42), Math.abs(z) - l, Math.abs(y) - h) * 0.9;
    s.skin(worn).paint(...stone(p.wall)).form([0, 0.14, 0], 0.6, hex(0.14, 0.27, 0.47)).skin(pit);
    s.at([0.05, 0.31, 0.0], [0, v * 0.24, 0.06], () => { s.group(() => { s.paint(...stone(p.cap)).soft(0.015).form([0, 0, 0], 0.62, hex(0.045, 0.3, 0.49)).form([0, 0.045, 0], 0.55, hex(0.025, 0.24, 0.42)); s.soft(0.03).ell([0, 0.08, 0.02], [0.105, 0.05, 0.3]).ball([0, 0.105, 0.0 - 0.3], 0.07).limb([-0.1, 0.1, -0.16], [0.02, 0.13, -0.06], 0.03).limb([0.1, 0.1, -0.16], [-0.02, 0.13, -0.04], 0.03); s.soft(0.005).box([0, 0.14, 0.08], [0.014, 0.014, 0.2], null, 0.004).box([0, 0.14, -0.07], [0.06, 0.014, 0.014], null, 0.004); }); });
    s.skin(null).paint(...BONE).soft(0.01).group(() => s.limb([-0.26, 0.27, 0.1], [-0.31, 0.2, 0.13], 0.018).ball([-0.31, 0.19, 0.13], 0.026));
  },
  mushrooms(s, p, v) {
    for (let i = 0; i < 6; i++) { const a = i * 1.9 + v * 6, r = 0.08 + i * 0.045, h = 0.55 - i * 0.08, x = Math.cos(a) * r, z = Math.sin(a) * r, R = 0.17 - i * 0.018, c = i % 2 ? '#58c9ae' : p.accent; s.paint('#d9cdb0', { rough: 0.8, edge: 0.4 }).soft(0.02).tube([[x * 0.6, 0, z * 0.6], [x * 0.9, h * 0.5, z * 0.9], [x, h, z]], (t) => 0.042 - t * 0.016 - i * 0.002); s.group(() => { s.paint(c, { rough: 0.4, glow: 0.22, vary: 0.2 }).ell([x, h, z], [R, R * 0.72, R], [Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25]).paint('#efe0bd', { glow: 0.15 }).cut(() => s.ell([x, h - R * 0.45, z], [R * 0.95, R * 0.55, R * 0.95], [Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25])); }); s.paint(...glow(i % 2 ? '#d6fff2' : '#fff0d0')); for (let q = 0; q < 4; q++) s.ell([x + Math.sin(q * 1.7 + i) * R * 0.55, h + R * 0.55, z + Math.cos(q * 1.7 + i) * R * 0.55], [0.018, 0.01, 0.018]); }
    s.paint(p.moss, { rough: 1, vary: 0.4 }).skin(rough(26, 0.025)).ell([0, 0, 0], [0.33, 0.05, 0.3]).skin(null);
  },
  anvil(s) {
    s.paint(...plank('#6d4529')).skin(grainY).cone([0, 0.15, 0], 0.235, 0.2, 0.15, null, 0.02).skin(null).paint(...IRON).ring([0, 0.24, 0], 0.213, 0.014, null, 1.7);
    s.paint('#585d66', { metal: 0.8, rough: 0.4, edge: 1 }).soft(0.02).group(() => { s.box([0, 0.33, 0], [0.11, 0.03, 0.15], null, 0.01).box([0, 0.39, 0], [0.06, 0.05, 0.09], null, 0.01).box([0, 0.47, -0.02], [0.095, 0.05, 0.21], null, 0.01).cone([0, 0.475, 0.28], 0.075, 0.012, 0.12, [PI / 2, 0, 0]); });
    s.at([0.05, 0.545, -0.05], [0, 0.9, PI / 2], () => s.paint(...WOOD).limb([0, -0.18, 0], [0, 0.12, 0], 0.017).paint(...IRON).box([0, 0.14, 0], [0.036, 0.04, 0.075], null, 0.006)); s.at([-0.02, 0.535, 0.1], [PI / 2, 0.4, 0], () => s.paint(...glow('#ff7a2a')).box([0, 0, 0], [0.018, 0.13, 0.01], null, 0.003));
  },
  statue(s, p) {
    const st = stone(p.cap), dk = stone(p.wall);
    s.skin(worn).paint(...dk).box([0, 0.1, 0], [0.29, 0.1, 0.29], null, 0.02).paint(...st).box([0, 0.225, 0], [0.235, 0.035, 0.235], null, 0.012).skin(pit);
    s.at([0, 0.25, 0], null, () => { const j = A.rig({ hip: [0, 0.46, 0], chest: [0, 0.65, 0], head: [0, 0.89, 0.04], headR: [0.18, 0, 0], hands: [[-0.035, 0.55, 0.19], [0.035, 0.5, 0.19]], feet: [[-0.09, 0, 0.04], [0.09, 0, 0.04]] }); A.torso(s, j, st); A.skirt(s, A.add(j.hip, [0, 0.08, 0]), st, { h: 0.54, r0: 0.09, r1: 0.19, n: 7, amp: 0.022 }); A.arms(s, j, st, { hand: st }); s.paint(...st).ell(j.head, [0.075, 0.09, 0.08]); A.hood(s, j, st, { deep: 0.95 }); A.cape(s, A.add(j.chest, [0, 0.1, 0]), st, { h: 0.72, r0: 0.128, r1: 0.23, n: 6 }); s.at([0, 0.28, 0.21], [PI, 0, 0], () => { s.skin(pit).paint(...st).box([0, -0.02, 0], [0.026, 0.28, 0.0125], null, 0.004).box([0, -0.24, 0], [0.1, 0.018, 0.02], null, 0.005).box([0, -0.32, 0], [0.016, 0.07, 0.016], null, 0.005); }); }, 0.98);
    s.skin(rough(30, 0.02)).paint(p.moss, { rough: 1, vary: 0.4 }).ell([-0.14, 0.26, 0.2], [0.09, 0.022, 0.05]).ell([0.2, 0.2, -0.05], [0.07, 0.03, 0.12]).skin(null);
  },
  shelf(s, p, v) {
    const w = plank('#6f4527'); s.paint(...w).skin(grainY); for (const x of [-1, 1]) s.box([x * 0.41, 0.52, 0], [0.032, 0.52, 0.15], null, 0.008); s.box([0, 0.52, -0.135], [0.4, 0.5, 0.014], null, 0.004).skin(grain); for (const y of [0.05, 0.36, 0.67, 1.0]) s.box([0, y, 0], [0.4, 0.022, 0.15], null, 0.006); s.box([0, 1.05, 0.005], [0.47, 0.028, 0.175], null, 0.01).skin(null);
    const C = ['#8c3434', '#34586b', '#66683a', '#75456a', '#b08d4a', '#3f6a55', '#a2592f']; for (let r = 0; r < 3; r++) { let x = -0.36; for (let i = 0; x < 0.32; i++) { const n = noise(i * 3.7 + r * 11 + v * 40, 1.5, 2.5), t = 0.022 + n * 0.018, h = 0.09 + noise(i * 5.1, r * 7 + 2, v * 9) * 0.045; if (n > 0.78) { x += 0.07; continue; } s.paint(C[(i * 3 + r * 2) % 7], { rough: 0.55, edge: 0.9 }).box([x + t, 0.075 + r * 0.31 + h, 0.02], [t * 0.92, h, 0.1], [0, 0, n > 0.62 ? 0.14 : 0], 0.005); s.paint(...GOLD).box([x + t, 0.075 + r * 0.31 + h * 1.4, 0.121], [t * 0.7, 0.007, 0.007], null, 0.002); x += t * 2 + 0.004 + (n > 0.62 ? 0.03 : 0); } }
    s.at([0.2, 1.12, 0.02], [0, 0.4, 0], () => A.skull(s, BONE), 0.7); s.paint('#e8dcb8', { rough: 0.6 }).cone([-0.22, 1.13, 0.02], 0.035, 0.03, 0.05).paint(...glow('#ffd08a')).ell([-0.22, 1.215, 0.02], [0.013, 0.028, 0.013]);
  },
  shrine(s, p) {
    s.skin(worn).paint(...stone(p.wall)).cone([0, 0.06, 0], 0.43, 0.4, 0.06, null, 0.02).paint(...stone(p.cap)).cone([0, 0.15, 0], 0.31, 0.29, 0.035, null, 0.012).skin(pit).soft(0.03).group(() => { s.cone([0, 0.34, 0], 0.17, 0.12, 0.17).ell([0, 0.6, 0], [0.34, 0.17, 0.34]); s.soft(0.006).cut(() => { s.box([0, 0.82, 0], [0.5, 0.19, 0.5]); s.ell([0, 0.66, 0], [0.275, 0.12, 0.275]); }); }).skin(null);
    s.paint('#4aa8d8', { glow: 0.35, rough: 0.1 }).cone([0, 0.585, 0], 0.255, 0.265, 0.012); s.paint(...GOLD).ring([0, 0.632, 0], 0.318, 0.021); for (let i = 0; i < 6; i++) { const a = i * 1.047; s.at([Math.sin(a) * 0.318, 0.55, Math.cos(a) * 0.318], [0, a, 0], () => s.paint(...GOLD).ell([0, 0, 0], [0.028, 0.034, 0.014]).paint(...glow('#8fdcff')).ball([0, 0, 0.01], 0.014)); }
    s.paint('#e8dcb8', { rough: 0.6 }); for (const [x, z, h] of [[0.3, 0.2, 0.07], [0.35, 0.1, 0.045], [-0.32, 0.18, 0.055]]) s.cone([x, 0.12 + h, z], 0.032, 0.028, h); s.paint(...glow('#ffd08a')); for (const [x, z, h] of [[0.3, 0.2, 0.07], [0.35, 0.1, 0.045], [-0.32, 0.18, 0.055]]) s.ell([x, 0.15 + h * 2, z], [0.012, 0.026, 0.012]);
  },
  trap(s) { s.paint(...IRON).skin(pit).box([0, 0.012, 0], [0.43, 0.014, 0.43], null, 0.006).skin(null); s.paint(...BRONZE); for (const x of [-1, 1]) for (const z of [-1, 1]) s.ball([x * 0.37, 0.03, z * 0.37], 0.026); for (let i = 0; i < 9; i++) { const x = ((i % 3) - 1) * 0.25, z = (Math.floor(i / 3) - 1) * 0.25; s.paint('#1a1414', {}).cone([x, 0.026, z], 0.055, 0.055, 0.006).paint(...STEEL).cone([x, 0.13, z], 0.034, 0.003, 0.11); s.paint('#7a1f1c', { rough: 0.3 }).cone([x, 0.21, z], 0.011, 0.004, 0.03); } },
  chest(s) {
    s.group(() => { s.paint(...plank('#7d4d29')).skin((x, y, z) => grain(y, x, z) - 0.007 * Math.abs(Math.cos(y * 32)) ** 16).box([0, 0.16, 0], [0.31, 0.15, 0.2], null, 0.015).skin(null).paint('#24150e').cut(() => s.box([0, 0.25, 0], [0.275, 0.14, 0.165])); });
    s.paint(...BRONZE); for (const x of [-0.27, 0, 0.27]) { s.box([x, 0.16, 0.198], [0.028, 0.155, 0.012], null, 0.004); s.box([x, 0.16, -0.198], [0.028, 0.155, 0.012], null, 0.004); } for (const x of [-1, 1]) { s.box([x * 0.31, 0.29, 0], [0.012, 0.018, 0.205], null, 0.004).box([x * 0.31, 0.03, 0], [0.012, 0.022, 0.205], null, 0.004).ring([x * 0.325, 0.18, 0], 0.045, 0.011, [0, 0, PI / 2]); for (const z of [-1, 1]) s.ball([x * 0.29, 0.02, z * 0.18], 0.032); } s.box([0, 0.03, 0.205], [0.31, 0.018, 0.01], null, 0.003).box([0, 0.295, 0.205], [0.31, 0.013, 0.01], null, 0.003);
    s.paint(...GOLD).box([0, 0.225, 0.217], [0.05, 0.055, 0.014], null, 0.008).paint('#120c0a').ball([0, 0.235, 0.232], 0.013).box([0, 0.21, 0.232], [0.006, 0.02, 0.008]);
  },
  lid(s) {
    const half = (r, w) => (x, y, z) => Math.max(Math.hypot(y * 1.12, z) - r, Math.abs(x) - w, -y);
    s.group(() => { s.paint(...plank('#7d4d29')).skin((x, y, z) => -0.007 * Math.abs(Math.cos(Math.atan2(y, z - 0.2) * 5)) ** 16 + Math.sin(y * 80 + x * 5) * 0.002).form([0, 0, 0.2], 0.42, half(0.205, 0.31)).skin(null).paint('#24150e').cut(() => s.form([0, -0.01, 0.2], 0.4, half(0.165, 0.275))); });
    s.paint(...BRONZE); for (const x of [-0.27, 0, 0.27]) s.form([x, 0, 0.2], 0.3, (X, y, z) => Math.max(Math.abs(Math.hypot(y * 1.12, z) - 0.212) - 0.011, Math.abs(X) - 0.028, -y)); s.box([0, 0.012, 0.408], [0.31, 0.014, 0.01], null, 0.003); s.paint(...GOLD).box([0, -0.01, 0.42], [0.034, 0.04, 0.012], null, 0.006);
  },
  gold(s) { s.paint(...GOLD).skin(rough(22, 0.02)).ell([0, 0.24, 0], [0.26, 0.07, 0.15]).skin(null); for (let i = 0; i < 26; i++) s.cone([Math.sin(i * 4.1) * 0.21, 0.295 + (i % 4) * 0.01, Math.cos(i * 2.7) * 0.115], 0.036, 0.036, 0.0085, [Math.sin(i) * 0.6, 0, Math.cos(i) * 0.6]); s.paint('#d0314a', { rough: 0.12, glow: 0.25 }).ball([0.1, 0.33, 0.05], 0.032).paint('#3a9ae0', { rough: 0.12, glow: 0.25 }).ball([-0.11, 0.33, -0.02], 0.028).paint('#4ad07a', { rough: 0.12, glow: 0.25 }).ball([0.0, 0.34, 0.07], 0.024); },
  door(s) {
    s.group(() => { for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.196; s.paint(...plank(['#7a4a29', '#6f4224', '#85532f'][i % 3])).skin(grainY).soft(0).box([x, 0.52 - Math.abs(i - 2) * 0.012, 0], [0.094, 0.51, 0.05], null, 0.012); } });
    s.skin(pit).paint(...IRON); for (const y of [0.2, 0.8]) for (const z of [-1, 1]) { s.box([0, y, z * 0.056], [0.485, 0.042, 0.014], null, 0.005); for (let i = 0; i < 5; i++) s.ball([(i - 2) * 0.196, y, z * 0.072], 0.02); s.cone([-0.3, y, z * 0.06], 0.075, 0.075, 0.01, [PI / 2, 0, 0]); } s.skin(null);
    for (const z of [-1, 1]) s.paint(...BRONZE).box([0.33, 0.52, z * 0.056], [0.045, 0.07, 0.012], null, 0.006).ring([0.33, 0.48, z * 0.082], 0.062, 0.014, [PI / 2, 0, 0]);
  },
  post(s, p) { s.skin(worn).paint(...stone(p.wall)); for (let i = 0; i < 4; i++) s.box([(i % 2) * 0.012, 0.14 + i * 0.275, 0], [0.12 - (i % 2) * 0.012, 0.13, 0.17 - (i % 2) * 0.02], [0, (i % 2) * 0.05, 0], 0.025); s.paint(...stone(p.cap)).box([0, 1.16, 0], [0.165, 0.06, 0.215], null, 0.025).skin(pit).cone([0, 1.28, 0], 0.12, 0.05, 0.06, [0, 0.78, 0], 0.02).skin(null); },
  // small dressing, scattered along the walls
  sconce(s, p) { s.paint(...IRON).box([0, 0, 0.012], [0.035, 0.09, 0.014], null, 0.006).tube([[0, -0.03, 0.02], [0, -0.06, 0.09], [0, 0.0, 0.13]], 0.014).cone([0, 0.03, 0.13], 0.025, 0.05, 0.03).ring([0, 0.058, 0.13], 0.05, 0.01); s.paint(...WOOD).cone([0, 0.09, 0.13], 0.024, 0.03, 0.05).paint('#1b1210').ell([0, 0.145, 0.13], [0.036, 0.03, 0.036]).paint(...glow(p.light)).ell([0, 0.17, 0.13], [0.028, 0.035, 0.028]); },
  banner(s, p) { s.paint(...BRONZE).limb([-0.21, 0, 0.05], [0.21, 0, 0.05], 0.014).ball([-0.22, 0, 0.05], 0.024).ball([0.22, 0, 0.05], 0.024); s.paint(p.accent, { rough: 0.85, edge: 0.6 }).form([0, 0, 0.05], 0.6, (x, y, z) => Math.max(Math.abs(x) - 0.17, y - 0.005, -y - 0.42 - Math.abs(x) * 0.55 + 0.12 * noise(x * 24 + 5, 1, 1), Math.abs(z - 0.012 * Math.sin(x * 34) * Math.min(1, -y * 4)) - 0.012) * 0.8); s.at([0, -0.17, 0.07], [PI / 2, 0, 0], () => s.paint(...GOLD).ring([0, 0, 0], 0.06, 0.011).box([0, 0, 0], [0.01, 0.008, 0.1], null, 0.003).box([0, 0, 0], [0.1, 0.008, 0.01], null, 0.003)); },
  rubble(s, p, v) { s.skin(worn); for (let i = 0; i < 8; i++) { const a = i * 2.4 + v * 6, r = 0.04 + i * 0.026, k = 0.075 - i * 0.006; s.paint(...stone(i % 2 ? p.wall : p.cap)).box([Math.sin(a) * r, k * 0.6, Math.cos(a) * r], [k, k * 0.7, k * 0.85], [a, a * 2, a * 3], k * 0.3); } s.skin(null); },
  bones(s, p, v) { s.at([0.02, 0.055, 0.02], [-0.5, v * 5, 0.3], () => A.skull(s, BONE), 0.62); s.paint(...BONE).soft(0.01); for (let i = 0; i < 4; i++) { const a = i * 1.7 + v * 6, x = Math.sin(a) * 0.13, z = Math.cos(a) * 0.13, dx = Math.cos(a * 2) * 0.075, dz = Math.sin(a * 2) * 0.075; s.group(() => s.limb([x - dx, 0.02, z - dz], [x + dx, 0.022, z + dz], 0.0125).ball([x - dx, 0.022, z - dz], 0.021).ball([x + dx, 0.024, z + dz], 0.021)); } },
  tuft(s, p, v) { s.paint(p.moss, { rough: 1, vary: 0.4 }).skin(rough(26, 0.02)).ell([0, 0, 0], [0.13, 0.028, 0.11]).skin(null); for (let i = 0; i < 16; i++) { const a = i * 2.4 + v, r = 0.018 * Math.sqrt(i) * 1.4; s.paint(i % 3 ? p.moss : shade(p.moss, 1.3), { rough: 0.9 }).limb([Math.sin(a) * r, 0, Math.cos(a) * r], [Math.sin(a) * (r + 0.045), 0.08 + (i % 5) * 0.018, Math.cos(a) * (r + 0.045)], 0.012, 0.005); } },
  // ---- on the table, outside the dungeon
  candle(s, p, v) { const h = 0.55 + v * 0.7; s.paint(...BRONZE).cone([0, 0.04, 0], 0.5, 0.56, 0.035, null, 0.02).ring([0, 0.085, 0], 0.54, 0.035).tube([[0.52, 0.08, 0], [0.72, 0.16, 0], [0.7, 0.3, 0], [0.5, 0.12, 0]], 0.032); s.paint('#ecdcb4', { rough: 0.45, edge: 0.3, vary: 0.06, wash: 0.5 }).soft(0.06).group(() => { s.cone([0, 0.08 + h, 0], 0.25, 0.23, h, null, 0.05).cut(() => s.ell([0, 0.1 + h * 2, 0], [0.16, 0.07, 0.16])); s.ell([0, 0.1, 0], [0.36, 0.06, 0.34]); for (let i = 0; i < 8; i++) { const a = i * 0.83 + v * 3, L = h * (0.4 + 0.9 * noise(i * 3.1, v * 7, 2)); s.limb([Math.sin(a) * 0.23, 0.08 + h * 2 - 0.04, Math.cos(a) * 0.23], [Math.sin(a) * 0.255, 0.08 + h * 2 - L, Math.cos(a) * 0.255], 0.03, 0.045); } }); s.paint('#1d1512').soft(0).limb([0, h * 2, 0], [0.01, 0.2 + h * 2, 0.01], 0.018); },
  mug(s) { s.group(() => { s.paint(...plank('#7b4d2a')).form([0, 0.5, 0], 0.75, (x, y, z) => { const a = Math.atan2(x, z), q = Math.hypot(x, z); return Math.max(q - 0.4 + y * 0.06 + 0.014 * Math.abs(Math.cos(a * 6)) ** 12, Math.abs(y) - 0.5) * 0.85; }).cut(() => s.cone([0, 0.62, 0], 0.32, 0.33, 0.42)); s.soft(0.03).tube([[0.36, 0.8, 0], [0.66, 0.78, 0], [0.68, 0.35, 0], [0.38, 0.25, 0]], 0.062); }); s.paint(...IRON).ring([0, 0.16, 0], 0.42, 0.022, null, 2.2).ring([0, 0.84, 0], 0.385, 0.022, null, 2.2); s.paint('#f3e3bd', { rough: 0.7, vary: 0.05 }).skin(rough(7, 0.06)).ell([0, 0.94, 0], [0.32, 0.12, 0.32]).ball([0.28, 0.93, 0.16], 0.09).skin(null); },
  tome(s) { s.soft(0); for (const x of [-1, 1]) s.at([x * 0.62, 0.1, 0], [0, 0, x * 0.05], () => { s.paint('#5a1f2a', { rough: 0.5, edge: 0.9 }).box([0, -0.055, 0], [0.64, 0.03, 0.86], null, 0.02); s.group(() => { s.paint('#e6d6ac', { rough: 0.85, edge: 0.3, vary: 0.1 }).form([0, 0.04, 0], 1.05, (X, y, z) => Math.max(Math.abs(X) - 0.6, Math.abs(z) - 0.8, Math.abs(y - 0.05 * Math.cos((X * x + 0.6) * 2.4)) - 0.075) * 0.85 + Math.sin(y * 260) * 0.002); }); s.paint(...GOLD); for (const z of [-1, 1]) s.box([x * 0.6, -0.05, z * 0.82], [0.055, 0.04, 0.055], null, 0.01); }); s.paint('#3a2620', { rough: 0.9, edge: 0 }); for (const x of [-1, 1]) for (let i = 0; i < 9; i++) if (x > 0 || i < 4 || i > 7) s.box([x * 0.62 + (i % 3) * 0.02, 0.17 + (x * 0) , -0.6 + i * 0.145], [0.42 - (i % 4) * 0.05, 0.05, 0.012]); s.paint('#a3312f', { rough: 0.7 }).box([0.02, 0.16, 0.5], [0.05, 0.02, 0.62], [0.05, 0, 0], 0.01); },
  screen(s) { for (const [x, z, r] of [[-1.85, 0.36, 0.5], [0, 0, 0], [1.85, 0.36, -0.5]]) s.at([x, 0.75, z], [0, r, 0], () => { s.paint(...plank('#5f3a22')).skin(grain).box([0, 0, 0], [1.0, 0.75, 0.05], null, 0.03).skin(null).paint(...GOLD); for (const X of [-1, 1]) for (const Y of [-1, 1]) s.box([X * 0.93, Y * 0.68, 0], [0.1, 0.1, 0.066], null, 0.02); s.at([0, 0, 0.06], [PI / 2, 0, 0], () => s.ring([0, 0, 0], 0.36, 0.028).ring([0, 0, 0], 0.27, 0.014)); s.at([0, 0.02, 0.07], null, () => A.skull(s, GOLD), 2.6); }); },
  coins(s) { s.paint(...GOLD); for (let i = 0; i < 26; i++) { const st = i % 3, n = Math.floor(i / 3); if (n < 6 - st * 1.5) s.cone([st * 0.4 - 0.4 + Math.sin(i * 9) * 0.02, 0.03 + n * 0.052, (st % 2) * 0.3 + Math.cos(i * 7) * 0.02], 0.17, 0.17, 0.024, null, 0.008); else s.cone([Math.sin(i * 2.4) * 0.75, 0.026, Math.cos(i * 2.4) * 0.6 + 0.1], 0.17, 0.17, 0.024, null, 0.008); } },
};
Object.assign(PROPS, PROPS2);
export const SCENERY = Object.keys(PROPS);
const MOSS = { wilds: '#7f9440', town: '#7d9148', crypt: '#76804a', cavern: '#5f9a78', keep: '#7f9440', forge: '#7a4a34', temple: '#8a7f58' };
export function prop(type, theme, v = 0) {
  const s = new Sculpt();
  PROPS[type](s, { ...theme.pal, moss: MOSS[theme.id] || '#76804a' }, v);
  return s;
}
