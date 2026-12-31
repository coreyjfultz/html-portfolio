// Every figure, prop and tile must sculpt into a sound mesh: no holes in the numbers, sitting on its base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../public/js/sculpt-worker.js';
import { SCENERY } from '../public/js/scenery.js';
import { FIG, SKINS, HEADGEAR, defaultFig, cleanFig } from '../public/js/look.js';
import { ANCESTRIES, CLASSES, COLORS, MONSTERS, BOSSES, THEMES } from '../public/js/data.js';

function sound(name, m, tall) {
  const n = m.pos.length / 3;
  assert.ok(n > 60, `${name}: only ${n} points`);
  assert.equal(m.norm.length, n * 4, name); assert.equal(m.col.length, n * 4, name); assert.equal(m.fin.length, n * 4, name);
  assert.ok(m.idx.length % 3 === 0 && m.idx.every((i) => i < n), `${name}: bad index`);
  assert.ok(m.pos.every(Number.isFinite) && m.norm.every(Number.isFinite), `${name}: not a number`);
  let lo = 9, hi = -9, wide = 0;
  for (let i = 0; i < n; i++) { lo = Math.min(lo, m.pos[i * 3 + 1]); hi = Math.max(hi, m.pos[i * 3 + 1]); wide = Math.max(wide, Math.hypot(m.pos[i * 3], m.pos[i * 3 + 2])); }
  if (tall) { assert.ok(lo > -0.1 && lo < 0.1, `${name}: floats at ${lo}`); assert.ok(hi > tall, `${name}: only ${hi} tall`); assert.ok(wide < 2.4, `${name}: ${wide} wide`); }
}
const classes = Object.keys(CLASSES), kin = Object.keys(ANCESTRIES);

test('every class and ancestry sculpts, with every look choice used', () => {
  let k = 0;
  for (const cls of classes) for (const anc of kin) {
    const fig = FIG.map((n, i) => Math.floor(k / (i + 1)) % n);
    sound(`${anc} ${cls} ${fig}`, build({ kind: 'hero', cls, anc, color: COLORS[k++ % COLORS.length], fig, voxel: 0.034 }), 0.5);
  }
});
test('heroes have a face for their portrait', () => {
  for (const cls of classes) { const m = build({ kind: 'hero', cls, anc: 'human', color: COLORS[0], fig: defaultFig(cls, 'human'), voxel: 0.04 }); assert.ok(m.face?.[1] > 0.5, cls); }
});
test('every monster and boss sculpts', () => { for (const foe of [...Object.keys(MONSTERS), ...Object.keys(BOSSES)]) sound(foe, build({ kind: 'foe', foe, theme: 'crypt', voxel: 0.034 }), 0.2); });
for (const theme of [...Object.keys(THEMES), 'town']) test(`every prop sculpts in the ${theme} palette`, () => { for (const type of SCENERY) sound(`${theme} ${type}`, build({ kind: 'prop', type, theme, v: 0, voxel: 0.034 })); });
test('trees, stalls and the like sculpt in every variety', () => { for (const type of ['tree', 'bush', 'boulder', 'stall', 'grave', 'urn', 'cocoon', 'table']) for (const v of [0, 1 / 3, 2 / 3, 1]) sound(`${type} ${v}`, build({ kind: 'prop', type, theme: 'wilds', v, voxel: 0.034 })); });
test('looks are checked before they are used', () => {
  for (const cls of classes) { assert.ok(HEADGEAR[cls]); for (const anc of kin) { assert.equal(SKINS[anc].length, FIG[0]); const d = defaultFig(cls, anc); assert.ok(d.every((v, i) => Number.isInteger(v) && v >= 0 && v < FIG[i])); for (const bad of [null, 'x', {}, [99, -1, 1.5, '2', NaN, null], []]) assert.deepEqual(cleanFig(bad, cls, anc), d); } }
  assert.deepEqual(cleanFig([1, 2, 3, 1, 1, 2, 9], 'bard', 'elf'), [1, 2, 3, 1, 1, 2]);
});
