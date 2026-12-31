import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { createServer } from '../server/server.js';
import { apiDM, SCHEMAS } from '../server/claude.js';
import { Host } from '../public/js/host.js';
import { RoomHost, RoomConn, newKey, pack } from '../public/js/net.js';
import { rngFrom } from '../public/js/util.js';
import { explore, botTurn } from './bots.js';

const wait = async (fn, ms = 6000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out waiting for ' + fn); await new Promise((r) => setTimeout(r, 10)); } };
const mirror = () => { const d = {}; return { d, items(list) { for (const i of list) { if (i.snap) { for (const k in d) delete d[k]; Object.assign(d, i.snap); } if (i.p) for (const [k, v] of Object.entries(i.p)) v === null ? delete d[k] : (d[k] = v); } } }; };

// A stand-in for the page's live room, including its habit of losing messages.
function fakeRoom(loss = 0, rng = Math.random) {
  const peers = new Map(), subs = [];
  let n = 0;
  const all = () => [...peers.values()];
  return {
    join() {
      const me = { peer: 'peer' + ++n, presence: {} }, topics = {}, watch = [];
      const view = (p) => ({ ...p, sameTab: p === me });
      const node = { me, watch, view };
      peers.set(me.peer, me); subs.push({ node, topics });
      const poke = (left = []) => { for (const s of subs) for (const w of s.node.watch) setTimeout(() => w({ peers: all().map(s.node.view), left: left.map(s.node.view), joined: [], updated: [] }), 1); };
      return {
        emit: async (t, data) => {
          assert.ok(Buffer.byteLength(JSON.stringify(data)) <= 4096, 'message over 4 KB');
          const copy = JSON.stringify(data);
          for (const s of subs) if (rng() >= loss) setTimeout(() => (s.topics[t] || []).forEach((f) => f({ topic: t, data: JSON.parse(copy), ...s.node.view(me) })), 1);
        },
        on: (t, f) => { (topics[t] ||= []).push(f); },
        presence: async (p) => {
          me.presence = { ...me.presence, ...JSON.parse(JSON.stringify(p)) };
          for (const k in me.presence) if (me.presence[k] === null) delete me.presence[k];
          assert.ok(Buffer.byteLength(JSON.stringify(me.presence)) <= 4096, 'presence over 4 KB');
          peers.set(me.peer, { ...me });
          Object.assign(me, peers.get(me.peer)); peers.set(me.peer, me);
          poke();
        },
        onPeers: (f) => { watch.push(f); poke(); return () => {}; },
        leave: async () => { peers.delete(me.peer); subs.splice(subs.findIndex((s) => s.node === node), 1); poke([me]); },
      };
    },
  };
}

test('messages are cut to fit and rejoin exactly', () => {
  const s = JSON.stringify({ a: 'é"\\'.repeat(9000), b: '骨'.repeat(4000) });
  const parts = pack(s);
  assert.equal(parts.join(''), s);
  for (const p of parts) assert.ok(Buffer.byteLength(JSON.stringify(p)) < 3600);
});

for (const loss of [0, 0.08]) {
  test(`eight players over the live room stay in step${loss ? ' while messages are being lost' : ''}`, async () => {
    const net = fakeRoom(loss, rngFrom(4)), lobby = net.join(), room = fakeRoom(loss, rngFrom(5));
    let rh;
    const host = new Host({ send: (i) => rh?.deliver(i), rng: rngFrom(8) });
    host.handle('p1', { c: 'join', name: 'Host', host: true });
    host.handle('p1', { c: 'hero', cls: 'fighter', anc: 'human', name: 'One' });
    rh = new RoomHost({ room: room.join(), lobby, host, code: 'TEST', name: 'x', gap: 2 });
    const players = [];
    for (let i = 0; i < 7; i++) {
      const m = mirror(), c = new RoomConn({ room: room.join(), key: newKey() });
      const p = { m, c, st: '', errs: [] };
      c.on({ items: m.items, err: (e) => p.errs.push(e), status: (s) => { p.st = s; } });
      c.open('Friend ' + i);
      players.push(p);
    }
    await wait(() => players.every((p) => p.st === 'open'), 15000);
    players.forEach((p, i) => p.c.send({ c: 'hero', cls: ['wizard', 'cleric', 'rogue', 'ranger', 'bard', 'warlock', 'barbarian'][i], anc: 'elf', name: 'F' + i }));
    await wait(() => host.e.heroes.length === 8, 15000);
    assert.equal(host.handle('p1', { c: 'start' }), null);
    await wait(() => host.e.s.g.phase === 'play');
    // Friends cannot make themselves host.
    players[0].c.send({ c: 'force', host: true });
    await wait(() => players[0].errs.length || loss);
    for (let i = 0; i < 30 && !host.e.fighting; i++) { explore(host.e); host.pump(); }
    for (const h of host.e.heroes) if (h.owner !== 'p1' && !h.down) players[+h.owner.slice(1) - 2]?.c.send({ c: 'end', u: h.id });
    for (let r = 0; r < 4; r++) { for (const h of [...host.e.heroes]) if (host.e.fighting && host.e.active(h) && !h.done && !h.dead) botTurn(host.e, h); host.pump(); }
    await wait(() => players.every((p) => JSON.stringify(sort(p.m.d)) === JSON.stringify(sort(host.snapshot().snap))), 20000);
    players[6].c.close();
    await wait(() => Object.values(host.e.s.players).some((p) => !p.on));
    for (const p of players) p.c.close();
    rh.close();
  });
}
const sort = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

test('server: create, join by code, reconnect with the same heroes, hand over hosting', async () => {
  const srv = createServer({ dm: null });
  await new Promise((r) => srv.listen(0, r));
  const { port } = srv.address();
  const dial = (hello) => { const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), m = mirror(), o = { ws, m, errs: [], say: (x) => ws.send(JSON.stringify(x)) }; ws.on('open', () => o.say({ hello: 1, ...hello })); ws.on('message', (r) => { const d = JSON.parse(r); if (d.you) Object.assign(o, d); if (d.items) m.items(d.items); if (d.err) o.errs.push(d.err); if (d.gone) o.gone = d.gone; }); return o; };
  const ka = newKey(), kb = newKey();
  const a = dial({ key: ka, name: 'Ana' });
  await wait(() => a.code && a.m.d.g);
  const b = dial({ key: kb, name: 'Ben', code: a.code.toLowerCase() });
  await wait(() => b.m.d.g);
  b.say({ c: 'hero', cls: 'rogue', anc: 'halfling', name: 'Pip' });
  a.say({ c: 'hero', cls: 'fighter', anc: 'dwarf', name: 'Dorn' });
  await wait(() => Object.keys(a.m.d).filter((k) => k.startsWith('u:')).length === 2);
  b.say({ c: 'start' });
  await wait(() => b.errs.includes('Only the host can start'));
  a.say({ c: 'start' });
  await wait(() => b.m.d.g.phase === 'play');
  a.ws.close();
  await wait(() => b.m.d['p:p2'].host);
  const a2 = dial({ key: ka, name: 'Ana', code: a.code });
  await wait(() => a2.m.d.g?.phase === 'play');
  assert.equal(a2.you, 'p1');
  const c = dial({ key: newKey(), name: 'x', code: 'ZZZZ' });
  await wait(() => c.gone);
  const got = (p) => new Promise((r) => http.get({ port, path: p }, (x) => { x.resume(); r(x.statusCode); }));
  assert.equal(await got('/'), 200);
  assert.notEqual(await got('/..%2fpackage.json'), 200);
  assert.notEqual(await got('/%2e%2e/server/server.js'), 200);
  srv.close();
});

test('Claude API: request shape, and a refusal is not mistaken for an answer', async () => {
  let sent;
  const reply = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"say":"A hush."}' }] };
  const client = { beta: { messages: { create: async (r) => { sent = r; return reply; } } } };
  const dm = apiDM(client), h = new Host({ send() {}, rng: rngFrom(3) });
  h.handle('p1', { c: 'join', name: 'A', host: true });
  h.handle('p1', { c: 'hero', cls: 'cleric', anc: 'human', name: 'Vi' });
  h.handle('p1', { c: 'start' });
  await wait(() => h.e.s.g.phase === 'play');
  assert.equal(await dm.say(h.e, { k: 'won' }), 'A hush.');
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.ok(sent.system[0].cache_control);
  reply.stop_reason = 'refusal';
  await assert.rejects(dm.say(h.e, { k: 'won' }));
  // Structured outputs need every object closed and every key required.
  const walk = (s) => { if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(walk); } s.items && walk(s.items); s.anyOf?.forEach(walk); };
  Object.values(SCHEMAS).forEach(walk);
});
