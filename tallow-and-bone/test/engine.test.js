import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../public/js/engine.js';
import { genFloor, Grid, key, W, H, areaCells, propDist, ROOMS, POOL } from '../public/js/map.js';
import { THEMES, ABILITIES } from '../public/js/data.js';
import { rngFrom, dist } from '../public/js/util.js';
import { playCampaign, table } from './bots.js';

test('every generated floor is fully reachable', () => {
  for (let seed = 1; seed <= 400; seed++) {
    for (const theme of [Object.keys(THEMES)[seed % 6]]) {
      const f = genFloor(seed, theme), g = new Grid(f);
      assert.equal(f.rooms.length, ROOMS);
      for (const [role, n] of [['start', 1], ['boss', 1], ['vault', 1], ['parley', 1]]) assert.equal(f.rooms.filter((r) => r.role === role).length, n, role);
      assert.ok(f.props.some((p) => p.type === 'stairs'));
      f.doors.forEach((d) => { g.open(d.id); assert.equal(d.cells.length, 2); });
      const s = f.rooms[f.start], seen = g.reach({ x: s.cx, y: s.cy }, 999, () => true);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g.walk(x, y)) assert.ok(seen.has(key(x, y)), `seed ${seed} tile ${x},${y}`);
      for (const p of f.props) assert.ok([...seen.values()].some((n) => propDist(p, n) <= 1), `seed ${seed} ${p.type}`);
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

test('keys and levers are always on the near side of what they open', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const f = genFloor(seed, Object.keys(THEMES)[seed % 6]), g = new Grid(f);
    for (const d of f.doors) if (d.kind === 'door') g.open(d.id);
    const s = f.rooms[f.start], seen = [...g.reach({ x: s.cx, y: s.cy }, 999, () => true).values()];
    for (const d of f.doors) if (d.kind === 'locked' || d.kind === 'gate') { const p = f.props.find((o) => o.door === d.id); assert.ok(p && seen.some((n) => propDist(p, n) <= 1), `seed ${seed} ${d.kind}`); }
    // Hidden doors hide something nobody needs.
    for (const d of f.doors) if (d.kind !== 'secret') g.open(d.id);
    const b = f.rooms[f.boss];
    assert.ok(g.reach({ x: s.cx, y: s.cy }, 999, () => true).has(key(b.cx, b.cy)), `seed ${seed} boss`);
  }
});

test('the town: every room, shop and person can be reached, and the seed never changes the streets', () => {
  const plan = (f) => JSON.stringify([f.rooms, f.doors, f.houses]);
  for (let seed = 1; seed <= 40; seed++) {
    const f = genFloor(seed, 'town'), g = new Grid(f), first = genFloor(1, 'town');
    assert.equal(plan(f), plan(first));
    for (const d of f.doors) g.open(d.id);
    const s = f.rooms[0], seen = g.reach({ x: s.cx, y: s.cy }, 999, () => true), near = (p) => [...seen.values()].some((n) => propDist(p, n) <= 1);
    for (const r of f.rooms) { assert.ok(seen.has(key(r.cx, r.cy)) || near({ x: r.cx, y: r.cy }), r.name); for (const [who, x, y] of r.npcs || []) assert.ok(near({ x, y }), who); }
    for (const p of f.props) if (!['tree', 'bush'].includes(p.type)) assert.ok(near(p), `${p.type} ${p.x},${p.y}`);
    for (const t of ['exit', 'fountain', 'board', 'well']) assert.ok(f.props.some((p) => p.type === t), t);
  }
});

test('buying, talking and what is opened in town survive a trip below', () => {
  const e = table(2, 9);
  e.enterTown();
  const u = e.s.units.h1, go = (m) => e.cmd('p1', { u: 'h1', ...m }), stand = (x, y) => { u.x = x; u.y = y; };
  assert.ok(e.s.g.gold >= 50);
  const nim = e.units.find((o) => o.who === 'peddler');
  assert.match(go({ c: 'act', k: 'buy', id: nim.id, item: 'potion' }), /closer/);
  stand(nim.x, nim.y + 1);
  assert.equal(go({ c: 'act', k: 'talk', id: nim.id }), null);
  const gold = e.s.g.gold, had = u.items.potion;
  assert.equal(go({ c: 'act', k: 'buy', id: nim.id, item: 'potion' }), null);
  assert.equal(u.items.potion, had + 1);
  assert.equal(e.s.g.gold, gold - 15);
  assert.match(go({ c: 'act', k: 'buy', id: nim.id, item: 'constructor' }), /sold out/);
  e.s.g.gold = 3;
  assert.match(go({ c: 'act', k: 'buy', id: nim.id, item: 'potion' }), /gold/);
  const d = e.floor.doors[0];
  stand(d.cells[0].x + 1, d.cells[0].y);
  assert.equal(go({ c: 'act', k: 'door', id: d.id }), null);
  assert.ok(e.units.some((o) => o.who === 'innkeeper'));
  const seed = e.s.g.floor.seed;
  e.startFloor({});
  assert.ok(!e.s.g.floor.town && !e.units.some((o) => o.who === 'innkeeper'));
  e.enterTown();
  assert.equal(e.s.g.floor.seed, seed);
  assert.ok(e.s.doors[d.id] && e.units.some((o) => o.who === 'innkeeper'));
  assert.equal(e.units.find((o) => o.who === 'peddler').shop.potion, 2);
});

test('locked, barred and hidden doors open only the right way', () => {
  const e = table(1, 21, { classes: ['rogue'] }), u = e.s.units.h1, go = (m) => e.cmd('p1', { u: 'h1', ...m }), by = (k) => e.floor.doors.find((d) => d.kind === k);
  const beside = (d) => { const c = d.cells[0]; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (e.floor.tiles[key(c.x + a, c.y + b)] === d.a) { u.x = c.x + a; u.y = c.y + b; } };
  const lock = by('locked'), gate = by('gate'), sec = by('secret');
  beside(gate); assert.match(go({ c: 'act', k: 'door', id: gate.id }), /lever/);
  assert.match(go({ c: 'act', k: 'door', id: gate.id, o: 'pick' }), /lever/);
  beside(sec); delete e.s.props[sec.id]; assert.match(go({ c: 'act', k: 'door', id: sec.id }), /Nothing/);
  beside(lock); assert.match(go({ c: 'act', k: 'door', id: lock.id }), /locked/);
  e.rng = () => 0;
  assert.equal(go({ c: 'act', k: 'door', id: lock.id, o: 'pick' }), null);
  assert.ok(!e.s.doors[lock.id]);
  assert.match(go({ c: 'act', k: 'door', id: lock.id, o: 'pick' }), /already tried/);
  const k = e.floor.props.find((p) => p.type === 'lever');
  e.s.rooms[k.room] ||= { name: 'x', role: 'fight' }; u.x = k.x; u.y = k.y; assert.equal(go({ c: 'act', k: 'lever', id: k.id }), null);
  assert.ok(e.s.props[gate.id].free);
});

test('shoving a foe into what fills the pool hurts it and leaves it on dry ground', () => {
  for (let seed = 1; seed < 400; seed++) {
    const e = table(1, seed, { classes: ['warlock'], plan: { theme: 'forge' } }), f = e.floor, k = f.mat.findIndex((m, i) => m === POOL && f.mat[i - 1] !== POOL && e.grid.walk((i - 1) % W, Math.floor(i / W)) && e.grid.walk((i - 2) % W, Math.floor(i / W)));
    if (k < 0) continue;
    const x = k % W, y = Math.floor(k / W), u = e.s.units.h1;
    u.x = x - 2; u.y = y;
    e.s.units.m99 = { id: 'm99', side: 'foe', kind: 'orc', name: 'Orc', x: x - 1, y, hp: 400, max: 400, tmp: 0, ac: 1, cond: [], st: {}, spd: 6, react: 1, plus: 0, hitUp: 0, dead: false };
    e.s.g.turn = { mode: 'fight', round: 1, side: 'heroes', idx: 0, order: [['h1'], ['m99']] };
    e.drain();
    e.rng = rngFrom(2);
    e.cmd('p1', { c: 'use', u: 'h1', ab: 'eldritch', t: 'm99' });
    const saw = e.drain().filter((i) => i.f).map((i) => i.f.t);
    if (!saw.includes('hit')) continue;
    assert.ok(saw.includes('splash'), saw.join());
    assert.ok(e.grid.walk(e.s.units.m99.x, e.s.units.m99.y));
    return;
  }
  assert.fail('no pool found');
});
