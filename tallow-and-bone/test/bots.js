// Simple players, so the tests can run whole campaigns through the real command interface.
import { ABILITIES, CLASSES, ANCESTRIES, abilitiesOf } from '../public/js/data.js';
import { dist, rngFrom } from '../public/js/util.js';
import { areaCells, propDist } from '../public/js/map.js';
import { cardFor } from '../public/js/encounters.js';
import { Engine } from '../public/js/engine.js';

export function botTurn(e, h) {
  const go = (m) => e.cmd(h.owner, { u: h.id, ...m });
  if (h.busy === 'roll') return e.rollTry(h.owner, h.id);
  if (h.dsave) return go({ c: 'dsave' });
  if (h.down) return go({ c: 'end' });
  for (let i = 0; i < 12 && e.fighting && e.active(h) && !h.done && !h.down && !h.dead; i++) {
    const foes = e.foes.filter((f) => !f.dead).sort((a, b) => dist(h, a) - dist(h, b) || a.hp - b.hp);
    if (!foes.length) return;
    const tele = e.s.g.tele?.cells;
    if (tele?.some(([x, y]) => x === h.x && y === h.y) && h.mv) {
      const out = [...e.reachFor(h).values()].filter((n) => n.d && !e.at(n.x, n.y) && !tele.some(([x, y]) => x === n.x && y === n.y)).sort((a, b) => a.d - b.d)[0];
      if (out && !go({ c: 'move', x: out.x, y: out.y })) continue;
    }
    const hurt = e.heroes.filter((a) => !a.dead && (a.down || a.hp < a.max * 0.45)).sort((a, b) => (b.down ? 1 : 0) - (a.down ? 1 : 0) || a.hp - b.hp);
    const abs = [...abilitiesOf(h), ...Object.keys(h.items).map((k) => ABILITIES[k])];
    const ready = abs.filter((a) => (a.item || !a.uses || (h.uses[a.id] || 0) < a.uses) && (a.cost === 'a' ? h.act : a.cost === 'b' ? h.bon : 1));
    let did = false;
    for (const a of ready.filter((x) => x.kind === 'heal')) {
      const t = a.at === 'self' ? (h.hp < h.max / 2 ? h : null) : hurt.find((o) => dist(o, h) <= a.rng);
      if (t && !go({ c: 'use', ab: a.id, t: t.id, x: t.x, y: t.y })) { did = true; break; }
    }
    if (did) continue;
    const near = hurt.find((o) => o.down && dist(o, h) <= 1);
    if (near && h.act && !go({ c: 'act', k: 'revive', id: near.id })) continue;
    for (const a of ready.filter((x) => x.kind === 'buff' && x.cost !== 'f')) {
      const t = a.at === 'foe' ? foes.find((f) => dist(f, h) <= a.rng && !f.cond.some((c) => c.id === 'marked')) : a.at === 'ally' ? e.up.find((o) => o !== h && dist(o, h) <= a.rng) : h;
      if (a.id === 'cunning' && dist(foes[0], h) <= 1) continue;
      if (t && !h.cond.some((c) => c.id === a.cond?.id) && !go({ c: 'use', ab: a.id, t: t.id })) { did = true; break; }
    }
    if (did) continue;
    const hits = ready.filter((x) => ['attack', 'save', 'auto'].includes(x.kind)).sort((a, b) => (b.uses ? 1 : 0) - (a.uses ? 1 : 0) || a.rng - b.rng);
    for (const a of hits) {
      if (a.area) {
        const spots = a.at === 'self' ? [h] : foes.filter((f) => dist(f, h) <= a.rng && e.grid.los(h, f));
        const best = spots.map((s) => {
          const c = areaCells(e.grid, a, h, s), on = (o) => c.some((k) => k.x === o.x && k.y === o.y);
          return { s, v: foes.filter(on).length - (a.foesOnly ? 0 : 2 * e.up.filter((o) => o !== h && on(o)).length) };
        }).sort((p, q) => q.v - p.v)[0];
        if (best && best.v >= (a.lv >= 3 ? 2 : 1) && !go({ c: 'use', ab: a.id, x: best.s.x, y: best.s.y })) { did = true; break; }
      } else {
        const t = foes.find((f) => dist(f, h) <= a.rng && e.grid.los(h, f));
        if (t && !go({ c: 'use', ab: a.id, t: t.id })) { did = true; break; }
      }
    }
    if (did) continue;
    if (h.act && h.mv) {
      const melee = Math.max(...abs.filter((a) => a.basic).map((a) => a.rng)) < 7;
      const spots = [...e.reachFor(h).values()].filter((n) => n.d && !e.at(n.x, n.y));
      const best = spots.map((n) => ({ n, v: Math.min(...foes.map((f) => Math.abs(dist(n, f) - (melee ? 1 : 5)) + (e.grid.los(n, f) ? 0 : 6))) })).sort((a, b) => a.v - b.v || a.n.d - b.n.d)[0];
      if (best && !go({ c: 'move', x: best.n.x, y: best.n.y })) continue;
    }
    break;
  }
  if (e.fighting && e.active(h) && !h.done && !h.dead) go({ c: 'end' });
}

export function explore(e, { curious = false } = {}) {
  const lead = e.up[0];
  const go = (m) => e.cmd(lead.owner, { u: lead.id, ...m });
  const from = lead.x + ',' + lead.y + lead.hp;
  const to = (p, d = 1) => {
    if ((p.type ? propDist(p, lead) : dist(lead, p)) <= d) return true;
    const n = [...e.reachFor(lead, 400).values()].filter((o) => (p.type ? propDist(p, o) : dist(o, p)) <= d && !e.at(o.x, o.y)).sort((a, b) => a.d - b.d)[0];
    return n && !go({ c: 'move', x: n.x, y: n.y }) && !e.fighting;
  };
  if (e.heroes.some((h) => h.hp < h.max * 0.55 || h.dead) || e.heroes.filter((h) => Object.keys(h.uses).length > 2).length > e.heroes.length / 2) if (e.s.g.rests && !e.cmd(lead.owner, { c: 'rest' })) return 'rest';
  for (const p of e.floor.props) {
    if (!e.s.rooms[p.room]) continue;
    const st = e.s.props[p.id] || {};
    if (p.type === 'chest' && !st.open && !st.gone && to(p) && !go({ c: 'act', k: 'chest', id: p.id })) return 'chest';
    if (p.type === 'shrine' && !st.used && e.heroes.some((h) => h.hp < h.max / 2) && to(p) && !go({ c: 'act', k: 'shrine', id: p.id })) return 'shrine';
    if (p.type === 'key' && !st.gone && to(p, 0)) return 'key';
    if (p.type === 'lever' && !st.used && to(p) && !go({ c: 'act', k: 'lever', id: p.id })) return 'lever';
    if (!curious || st.gone) continue;
    if (['barrel', 'crate'].includes(p.type) && to(p) && !go({ c: 'act', k: 'break', id: p.id })) return 'break';
    const o = cardFor(p, st, lead, e.s.g.gold)?.opts.filter((x) => !x.off && x.once !== undefined || x.end);
    const pick = o?.filter((x) => !x.off)[Math.floor(e.rng() * o.filter((x) => !x.off).length)];
    if (pick && to(p) && !go({ c: 'act', k: 'use', id: p.id, o: pick.id })) return 'card';
  }
  if (curious) {
    if (!go({ c: 'act', k: 'search' })) return 'search';
    for (const t of e.units.filter((u) => u.side === 'npc')) {
      if (!t.met && to(t, 2) && !go({ c: 'act', k: 'talk', id: t.id })) return 'talk';
      const item = Object.keys(t.shop || {}).find((k) => t.shop[k] > 0);
      if (item && to(t, 2) && !go({ c: 'act', k: 'buy', id: t.id, item })) return 'buy';
      const x = cardFor(t, t, lead, e.s.g.gold)?.opts.find((q) => !q.off && q.once);
      if (x && to(t, 2) && !go({ c: 'act', k: 'use', id: t.id, o: x.id })) return 'card';
    }
  }
  const doors = e.floor.doors.filter((d) => !e.s.doors[d.id] && (e.s.rooms[d.a] || e.s.rooms[d.b]));
  doors.sort((a, b) => (a.b === e.floor.boss ? 1 : 0) - (b.b === e.floor.boss ? 1 : 0));
  for (const d of doors) {
    const st = e.s.props[d.id] || {};
    if (d.kind === 'secret' && !st.seen) continue;
    if (['locked', 'gate'].includes(d.kind) && !st.free) {
      if (curious) for (const o of d.kind === 'gate' ? ['lift'] : ['pick', 'force']) if (!st.tried?.[o]?.includes(lead.id) && d.cells.some((c) => to(c)) && !go({ c: 'act', k: 'door', id: d.id, o })) return 'lock';
      continue;
    }
    if (!d.cells.some((c) => to(c)) || go({ c: 'act', k: 'door', id: d.id })) continue;
    // Gather up behind whoever opened it, as players do.
    return 'door';
  }
  return from !== lead.x + ',' + lead.y + lead.hp ? 'moved' : null; // a trap can cut a walk short
}

export function gather(e) {
  const lead = e.up[0];
  for (const h of e.up.slice(1)) {
    if (dist(h, lead) <= 2) continue;
    const n = [...e.reachFor(h, 400).values()].filter((o) => o.d && !e.at(o.x, o.y)).sort((a, b) => dist(a, lead) - dist(b, lead) || a.d - b.d)[0];
    if (n) e.cmd(h.owner, { c: 'move', u: h.id, x: n.x, y: n.y });
  }
}

export function playCampaign(e, { max = 9000, each, curious, town } = {}) {
  let steps = 0, rounds = 0, fights = 0, was = false;
  while (e.s.g.phase === 'play') {
    if (++steps > max || e.s.g.turn.round > 150) throw new Error('stuck: ' + JSON.stringify({ turn: e.s.g.turn, foes: e.foes.length, heroes: e.heroes.map((h) => [h.name, h.hp, h.done, h.down, h.busy]) }));
    each?.(e);
    if (e.fighting) {
      if (!was) fights++;
      was = true;
      const r = e.s.g.turn.round;
      for (const h of [...e.heroes]) if (e.fighting && e.active(h) && !h.done && !h.dead) botTurn(e, h);
      if (!e.fighting || e.s.g.turn.round !== r) rounds++;
    } else {
      was = false;
      if (e.canDescend) { if (e.s.g.floor.n >= 3) e.finish(); else if (town && !e.s.g.floor.town) e.enterTown(); else if (!e.s.g.floor.town) e.startFloor({}); else if (!explore(e, { curious })) e.startFloor({}); continue; }
      gather(e);
      if (!explore(e, { curious }) && !e.fighting && !e.canDescend) throw new Error('nothing left to do on floor ' + e.s.g.floor.n);
    }
  }
  return { won: e.s.g.won, floor: e.s.g.floor.n, level: e.s.g.level, rounds, fights };
}

export function table(n, seed, opts = {}) {
  const e = new Engine(null, { rng: rngFrom(seed) });
  const cl = opts.classes || Object.keys(CLASSES), an = Object.keys(ANCESTRIES);
  for (let i = 0; i < n; i++) {
    const pid = 'p' + (i + 1);
    e.cmd(pid, { c: 'join', name: 'P' + i, host: i === 0 });
    const err = e.cmd(pid, { c: 'hero', cls: cl[(i * 3 + (opts.shift || 0)) % cl.length], anc: an[i % 5], name: 'Hero ' + i });
    if (err) throw new Error(err);
  }
  e.cmd('p1', { c: 'opts', init: opts.init || 'party' });
  e.startFloor(opts.plan || {}, seed);
  return e;
}

// Run whole campaigns for one party size and check the board stays legal after every step.
export function sweep(n, init, runs = 6) {
  const out = [];
  for (let k = 0; k < runs; k++) {
    const e = table(n, 1000 * n + k, { init, shift: k });
    out.push(playCampaign(e, {
      each: (x) => {
        const seen = new Set();
        for (const u of x.units) {
          if (u.dead) continue;
          const at = u.x + ',' + u.y;
          if (!(u.hp >= 0 && u.hp <= u.max)) throw new Error(`${u.name} hp ${u.hp}/${u.max}`);
          if (seen.has(at)) throw new Error(`two units on ${at}`);
          if (!x.grid.walk(u.x, u.y)) throw new Error(`${u.name} is inside something at ${at}`);
          seen.add(at);
        }
      },
    }));
  }
  return out;
}
