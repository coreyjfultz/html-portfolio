import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../public/js/engine.js';
import { genFloor, Grid, key, W, H, areaCells } from '../public/js/map.js';
import { THEMES, ABILITIES } from '../public/js/data.js';
import { rngFrom, dist } from '../public/js/util.js';
import { playCampaign, table } from './bots.js';

test('every generated floor is fully reachable', () => {
  for (let seed = 1; seed <= 400; seed++) {
    for (const theme of [Object.keys(THEMES)[seed % 5]]) {
      const f = genFloor(seed, theme), g = new Grid(f);
      assert.equal(f.rooms.length, 7);
      f.doors.forEach((d) => { g.open(d.id); assert.equal(d.cells.length, 2); });
      const s = f.rooms[f.start], seen = g.reach({ x: s.cx, y: s.cy }, 999, () => true);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g.walk(x, y)) assert.ok(seen.has(key(x, y)), `seed ${seed} tile ${x},${y}`);
      for (const p of f.props) if (p.type !== 'trap') assert.ok([...seen.values()].some((n) => dist(n, p) <= 1), `seed ${seed} ${p.type}`);
    }
  }
});

test('closed doors block sight and movement', () => {
  const f = genFloor(7), g = new Grid(f), d = f.doors[0];
  assert.equal(g.walk(d.cells[0].x, d.cells[0].y), false);
  assert.equal(g.see(d.cells[0].x, d.cells[0].y), false);
  g.open(d.id);
  assert.equal(g.walk(d.cells[0].x, d.cells[0].y), true);
});

test('turn rules: movement is limited in a fight, and only on your turn', () => {
  const e = table(2, 42);
  const h = e.s.units.h1;
  assert.match(e.cmd('p2', { c: 'move', u: 'h1', x: h.x + 1, y: h.y }), /Not your hero/);
  assert.match(e.cmd('p1', { c: 'use', u: 'h1', ab: 'longsword', t: 'm9' }), /Nothing to fight/);
  assert.match(e.cmd('p1', { c: 'use', u: 'h1', ab: 'fireball' }), /doesn't have that/);
});

test('fireball hurts friends, whirling steel does not', () => {
  assert.ok(!ABILITIES.fireball.foesOnly && ABILITIES.whirl.foesOnly);
  const f = genFloor(3), g = new Grid(f), r = f.rooms[0];
  const c = areaCells(g, ABILITIES.fireball, { x: r.cx, y: r.cy }, { x: r.cx + 1, y: r.cy });
  assert.ok(c.length > 9 && c.length <= 25);
});

test('a player who drops out never blocks the table', () => {
  const e = table(3, 77);
  e.cmd('p2', { c: 'left' });
  e.cmd('p3', { c: 'left' });
  // p1 now plays alone; heroes 2 and 3 are skipped (or driven by the host).
  assert.equal(e.cmd('p1', { c: 'move', u: 'h2', x: e.s.units.h2.x, y: e.s.units.h2.y }) !== 'Not your hero', true);
  assert.doesNotThrow(() => playCampaign(e));
});

test('patches rebuild exactly the state the engine holds', () => {
  const e = table(4, 5);
  const mirror = {};
  const feed = () => { for (const it of e.drain()) if (it.p) for (const [k, v] of Object.entries(it.p)) v === null ? delete mirror[k] : (mirror[k] = v); };
  feed();
  playCampaign(e, { each: feed });
  feed();
  assert.deepEqual(mirror, e.snapshot().snap);
});

test('a saved table resumes', () => {
  const e = table(4, 5);
  const e2 = new Engine(JSON.parse(JSON.stringify(e.s)), { rng: rngFrom(1) });
  assert.deepEqual(e2.snapshot(), e.snapshot());
  playCampaign(e2);
});
