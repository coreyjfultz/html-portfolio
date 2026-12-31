import test from 'node:test';
import assert from 'node:assert/strict';
import { Host } from '../public/js/host.js';
import { ClaudeDM, StockDM, checkPlan, checkRuling, tryScene } from '../public/js/dm.js';
import { genFloor } from '../public/js/map.js';
import { rngFrom, dist, parseDice } from '../public/js/util.js';
import { table, explore, botTurn } from './bots.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function fight(seed = 11, n = 4) {
  const e = table(n, seed);
  for (let i = 0; i < 40 && !e.fighting; i++) explore(e);
  assert.ok(e.fighting);
  return e;
}

test('a hostile or broken floor plan is trimmed to something playable', () => {
  const layout = genFloor(9);
  for (const raw of [null, 'hi', [], { rooms: 'x' }, { theme: '__proto__', boss: 7, rooms: [null, { id: 99 }, { id: 1, monsters: ['constructor', 'rat', 'spiderling', { }], name: '<img src=x onerror=alert(1)>', read: 5 }] }]) {
    const p = checkPlan(raw, layout);
    assert.equal(p.theme, undefined);
    assert.ok(!JSON.stringify(p).includes('<'));
    for (const r of Object.values(p.rooms)) for (const m of r.monsters) assert.equal(m, 'rat');
    const e = table(3, 9, { plan: p });
    assert.equal(e.s.g.phase, 'play');
  }
});

test('rulings cannot kill bosses outright, hit unknown targets or hand out hoards', () => {
  const e = fight(), u = e.up[0], foe = [...e.foes].sort((a, b) => dist(a, u) - dist(b, u))[0];
  const all = { say: 'x', effects: [
    { do: 'damage', who: foe.id, dice: '99d100', type: 'nuke' }, { do: 'damage', who: 'nobody', dice: '9d9' },
    { do: 'item', item: 'heartstone' }, { do: 'win' }, { do: 'item', item: 'potion' }, { do: 'gold', amount: 1e9 },
  ] };
  const r = checkRuling({ say: 'ok', check: { stat: 'str', dc: 99 }, success: all, failure: { effects: 'no' } }, e, u);
  assert.equal(r.check.dc, 20);
  assert.equal(r.success.effects.length, 1);
  const d = parseDice(r.success.effects[0].dice);
  assert.ok(d.n * d.d <= 14 + 4 * u.lvl);
  assert.equal(r.success.effects[0].type, 'blunt');
  foe.boss = 1;
  assert.deepEqual(checkRuling({ success: { effects: [{ do: 'flee', who: foe.id }] } }, e, u).success.effects, []);
  const gold = checkRuling({ success: { effects: [{ do: 'gold', amount: 1e9 }, { do: 'item', item: 'potion' }] } }, e, u);
  assert.deepEqual(gold.success.effects, [{ do: 'gold', amount: 40 }]);
});

test('improvising: the DM rules, the player rolls, the engine applies it', async () => {
  const seen = [];
  const dm = new ClaudeDM(async (kind, rules, scene) => {
    seen.push(kind);
    if (kind === 'floor') return { title: 'Test Vault', theme: 'keep', intro: 'Hello.', boss: { kind: 'warchief', name: 'Bob' }, rooms: [] };
    if (kind === 'narrate') return { say: 'Noted.' };
    const id = /(m\d+) /.exec(scene)?.[1];
    return { say: 'You heave.', cost: 'action', check: { stat: 'str', dc: 8, why: 'Heave' }, success: { say: 'It works.', effects: [{ do: 'damage', who: id, dice: '1d6', type: 'fire' }] }, failure: { say: 'No.', effects: [{ do: 'damage', who: id, dice: '1d4', type: 'fire' }] } };
  });
  const h = new Host({ send() {}, dm, rng: rngFrom(3) });
  h.handle('a', { c: 'join', name: 'Ana', host: true });
  h.handle('a', { c: 'hero', cls: 'fighter', anc: 'human', name: 'Bram' });
  assert.equal(h.handle('a', { c: 'start' }), null);
  assert.ok(h.e.s.g.floor.town, 'an adventure begins in town');
  await tick();
  assert.equal(h.e.s.g.hook.title, 'Test Vault'); // pinned to the notice board while they shop
  assert.equal(h.handle('a', { c: 'descend' }), null);
  await tick();
  assert.equal(h.e.s.g.floor.title, 'Test Vault');
  assert.ok(!h.e.s.g.hook);
  for (let i = 0; i < 40 && !h.e.fighting; i++) explore(h.e);
  const u = h.e.heroes[0], hp = () => h.e.foes.reduce((s, f) => s + f.hp, 0) + h.e.s.g.kills * 1000, before = hp();
  assert.equal(h.handle('a', { c: 'try', u: u.id, text: 'I heave the table at it' }), null);
  assert.equal(u.busy, 'think');
  assert.match(h.handle('a', { c: 'end', u: u.id }), /deciding/);
  await tick();
  assert.equal(u.busy, 'roll');
  assert.equal(u.act, 0);
  assert.equal(h.handle('b', { c: 'roll', u: u.id }), 'No roll needed');
  assert.equal(h.handle('a', { c: 'roll', u: u.id }), null);
  assert.equal(u.busy, false);
  assert.notEqual(hp(), before);
  assert.ok(seen.includes('floor') && seen.includes('try'));
});

test('if Claude fails or is refused, the stock DM keeps the game going', async () => {
  for (const code of ['not_granted', 'upstream_error']) {
    const h = new Host({ send() {}, dm: new ClaudeDM(async () => { throw { code, message: 'x' }; }), rng: rngFrom(3) });
    h.handle('a', { c: 'join', name: 'Ana', host: true });
    h.handle('a', { c: 'hero', cls: 'bard', anc: 'elf', name: 'Lute' });
    h.handle('a', { c: 'start' });
    h.handle('a', { c: 'descend' }); // before the floor is ready
    await tick();
    assert.equal(h.e.s.g.phase, 'play');
    assert.equal(h.dm === null, code === 'not_granted');
    assert.equal(h.handle('a', { c: 'try', u: h.e.heroes[0].id, text: 'search the walls' }), null);
    await tick();
    assert.equal(h.e.heroes[0].busy, 'roll');
  }
});

test('the scene sent to the DM lists only what exists', () => {
  const e = fight(), u = e.up[0], s = tryScene(e, u, 'I "quote" things');
  for (const [id] of s.matchAll(/\bm\d+\b/g)) assert.ok(e.s.units[id]);
  assert.ok(!s.includes('undefined'));
});

test('losing a floor can be replayed from its start, or restarted with the same heroes', async () => {
  const h = new Host({ send() {}, rng: rngFrom(5) });
  h.handle('a', { c: 'join', name: 'Ana', host: true });
  h.handle('a', { c: 'hero', cls: 'wizard', anc: 'elf', name: 'Zed' });
  h.handle('a', { c: 'start' });
  await tick();
  h.handle('a', { c: 'descend' });
  await tick();
  const title = h.e.s.g.floor.title;
  for (let i = 0; i < 40 && !h.e.fighting; i++) explore(h.e);
  for (let i = 0; i < 300 && h.e.s.g.phase === 'play'; i++) { const z = h.e.heroes[0]; if (h.e.fighting) h.handle('a', z.dsave ? { c: 'dsave', u: z.id } : { c: 'end', u: z.id }); else explore(h.e); }
  assert.equal(h.e.s.g.phase, 'over');
  const { run, seed } = h.e.s.g.floor;
  assert.equal(h.handle('a', { c: 'again', same: 1 }), null);
  assert.equal(h.e.s.g.floor.seed, seed);
  assert.notEqual(h.e.s.g.floor.run, run); // the same dungeon, but every screen must lay it out afresh
  assert.equal(h.e.s.g.phase, 'play');
  assert.equal(h.e.s.g.floor.title, title);
  assert.equal(h.e.s.g.floor.n, 1);
  assert.equal(h.e.heroes[0].hp, h.e.heroes[0].max);
  h.e.s.g.phase = 'over';
  assert.equal(h.handle('a', { c: 'again' }), null);
  assert.equal(h.e.s.g.phase, 'lobby');
  assert.equal(h.e.heroes[0].name, 'Zed');
});

test('stock DM always gives a usable ruling', () => {
  const e = fight(), dm = new StockDM(rngFrom(1));
  for (const t of ['what is this?', 'push it', 'tip the brazier over', 'dance', 'search', 'leap from the pillar', 'scare them']) {
    const r = checkRuling(dm.rule(e, e.up[0], t), e, e.up[0]);
    assert.ok(r.say);
  }
});

test('between floors the party is back in Harrow, and the last floor ends the story', async () => {
  const h = new Host({ send() {}, rng: rngFrom(8) }), e = () => h.e;
  h.handle('a', { c: 'join', name: 'Ana', host: true });
  h.handle('a', { c: 'hero', cls: 'cleric', anc: 'dwarf', name: 'Oda' });
  h.handle('a', { c: 'start' });
  for (let n = 1; n <= 3; n++) {
    assert.ok(e().s.g.floor.town);
    await tick();
    assert.equal(h.handle('a', { c: 'descend' }), null);
    await tick();
    assert.equal(e().s.g.floor.n, n);
    assert.ok(!e().s.g.floor.town);
    assert.ok(h.handle('a', { c: 'descend' }), 'no leaving before the boss is dead');
    e().s.g.exit = 1;
    assert.equal(h.handle('a', { c: 'descend' }), null);
  }
  assert.equal(e().s.g.phase, 'over');
  assert.ok(e().s.g.won);
});
