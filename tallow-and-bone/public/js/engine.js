// The rules. One Engine instance runs a table: it takes commands from players, changes the
// state, and queues what happened as an ordered list of items:
//   { f: {...} }  something to show (a move, a roll, a hit)
//   { p: {...} }  changed state documents, keyed "g", "u:h1", "r:3" (null means removed)
// It never touches the network, the clock or the DOM, so the browser host, the server and the
// tests all run exactly the same game.
import { rollDice, parseDice, int, pick, dist, shuffle } from './util.js';
import {
  ABILITIES, CLASSES, ANCESTRIES, CONDITIONS, MONSTERS, BOSSES, THEMES, LOOT, STAT_NAMES,
  COLORS, MAX_HEROES, MAX_LEVEL, FLOORS, SPEED, abilitiesOf,
} from './data.js';
import { genFloor, Grid, areaCells, pathTo, key, propDist, POOL } from './map.js';
import { PEOPLE, cardFor } from './encounters.js';
import { cleanFig } from './look.js';

const WEAPON = ['blade', 'pierce', 'blunt'];
const LOG_KEEP = 60;
const FIGHTS = ['fight', 'vault', 'boss', 'store', 'den'];
// Falling into what fills a theme's pools.
const HAZARD = { crypt: ['2d6', 'blunt', 'the drop'], forge: ['3d6', 'fire', 'lava'], temple: ['1d6', 'cold', 'black water'] };
const DOOR_TRY = { pick: ['dex', 13, 'Pick the lock'], force: ['str', 15, 'Force the door'], lift: ['str', 18, 'Lift the gate'] };
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);

// Who has the upper hand. Shared with the screen, which shows the odds before a throw.
export function attackEdge(units, u, t, k) {
  const has = (o, ...ids) => o.cond.some((c) => ids.includes(c.id));
  const adv = [], dis = [], near = dist(u, t) <= 1;
  if (k.adv) adv.push('reckless');
  if (has(t, 'stunned', 'asleep', 'restrained', 'exposed')) adv.push(`${t.name} is open`);
  if (has(t, 'prone')) (near ? adv : dis).push(near ? `${t.name} is prone` : 'prone and far away');
  if (has(u, 'hidden')) adv.push('hidden');
  if (has(u, 'poisoned', 'frightened', 'restrained', 'rattled')) dis.push(`${u.name} is hampered`);
  if (k.rng > 1 && units.some((e) => e.side !== u.side && e.side !== 'npc' && !e.dead && !e.down && dist(e, u) <= 1 && !has(e, 'stunned', 'asleep'))) dis.push('foe too close to aim');
  if (k.pack && units.some((a) => a !== u && a.side === u.side && !a.dead && dist(a, t) <= 1)) adv.push('pack');
  const flank = units.some((a) => a !== u && a.side === u.side && !a.dead && !a.down && dist(a, t) <= 1);
  return { edge: adv.length && dis.length ? 0 : adv.length ? 1 : dis.length ? -1 : 0, adv, dis, flank };
}
export const hitBonus = (u, ab) => (u.st[ab.stat] ?? 0) + u.pb + u.relics.filter((r) => r === 'keenedge').length;

export class Engine {
  constructor(saved = null, { rng = Math.random } = {}) {
    this.rng = rng;
    this.out = [];
    this.sent = {};
    this.s = saved || {
      g: { phase: 'lobby', opts: { init: 'party', prompt: '' }, turn: { mode: 'explore', round: 0, side: 'heroes', idx: 0, order: [] }, level: 1, clears: 0, rests: 2, gold: 0, kills: 0, floor: null },
      players: {}, units: {}, rooms: {}, doors: {}, props: {}, logs: {}, secrets: {}, nid: 1, nlog: 1,
    };
    if (this.s.g.floor) this.#build();
    if (saved) for (const u of Object.values(this.s.units)) u.busy = false;
  }

  // ---- output -------------------------------------------------------------------------------
  docs() {
    const s = this.s, d = { g: s.g };
    for (const [k, v] of Object.entries(s.players)) d['p:' + k] = v;
    for (const [k, v] of Object.entries(s.units)) d['u:' + k] = v;
    for (const [k, v] of Object.entries(s.rooms)) d['r:' + k] = v;
    for (const k of Object.keys(s.doors)) d['d:' + k] = 1;
    for (const [k, v] of Object.entries(s.props)) d['o:' + k] = v;
    for (const [k, v] of Object.entries(s.logs)) d['l:' + k] = v;
    return d;
  }
  flush() {
    const now = {}, patch = {};
    let any = false;
    for (const [k, v] of Object.entries(this.docs())) {
      now[k] = JSON.stringify(v);
      if (now[k] !== this.sent[k]) { patch[k] = JSON.parse(now[k]); any = true; }
    }
    for (const k of Object.keys(this.sent)) if (!(k in now)) { patch[k] = null; any = true; }
    this.sent = now;
    if (any) this.out.push({ p: patch });
  }
  snapshot() { return { snap: JSON.parse(JSON.stringify(this.docs())) }; }
  drain() { this.flush(); const o = this.out; this.out = []; return o; }
  fx(t, o = {}) { this.out.push({ f: { t, ...o } }); }
  // Roll dice everyone can see. Returns the total.
  #throw(u, spec, why, o = {}) {
    const r = rollDice(this.rng, spec, o), sides = parseDice(spec).d;
    this.fx('dice', { u: u.id, d: sides, v: r.dice.slice(0, 12), n: r.total + (o.plus || 0), why });
    return r.total;
  }
  log(kind, text, o = {}) {
    const id = this.s.nlog++;
    this.s.logs[id] = { k: kind, t: text, ...o };
    delete this.s.logs[id - LOG_KEEP];
    return id;
  }

  // ---- lookups ------------------------------------------------------------------------------
  get units() { return Object.values(this.s.units); }
  get heroes() { return this.units.filter((u) => u.side === 'hero'); }
  get foes() { return this.units.filter((u) => u.side === 'foe'); }
  get up() { return this.heroes.filter((h) => !h.down && !h.dead); }
  get fighting() { return this.s.g.turn.mode === 'fight'; }
  at(x, y) { return this.units.find((u) => u.x === x && u.y === y && !u.dead); }
  has(u, id) { return u.cond.find((c) => c.id === id); }
  mod(u, stat) { return u.st[stat] ?? 0; }
  dc(u, stat) { return 8 + u.pb + this.mod(u, stat); }
  roomOf(u) { return this.floor.tiles[key(u.x, u.y)]; }
  active(u) {
    const t = this.s.g.turn;
    if (this.s.g.phase !== 'play') return false;
    return t.mode === 'explore' || (t.order[t.idx] || []).includes(u.id);
  }

  // ---- commands from players ----------------------------------------------------------------
  // Returns null when accepted, or a short reason the player can read.
  cmd(pid, m) {
    const s = this.s, g = s.g, me = s.players[pid];
    if (!m || typeof m !== 'object') return 'Bad command';
    if (m.c === 'join') {
      if (!me) s.players[pid] = { id: pid, name: clean(m.name, 20) || 'Player', on: true, host: !!m.host };
      else { me.on = true; if (m.name) me.name = clean(m.name, 20) || me.name; }
      return null;
    }
    if (!me) return 'Join the table first';
    if (m.c === 'left') { me.on = false; this.#maybeAdvance(); return null; }
    if (m.c === 'say') {
      const text = clean(m.text, 280);
      if (text) this.log('say', text, { who: me.name, pid });
      return null;
    }
    if (m.c === 'ping') { this.fx('ping', { x: m.x | 0, y: m.y | 0, pid }); return null; }
    if (m.c === 'hero') return this.#addHero(pid, m);
    if (m.c === 'unhero') {
      const u = s.units[m.u];
      if (!u || (u.owner !== pid && !me.host)) return 'Not your hero';
      if (g.phase !== 'lobby') return 'The party has already set out';
      delete s.units[m.u];
      return null;
    }
    if (m.c === 'opts') {
      if (!me.host) return 'Only the host can change this';
      if (g.phase !== 'lobby') return 'Too late to change this';
      if (['party', 'classic'].includes(m.init)) g.opts.init = m.init;
      if (typeof m.prompt === 'string') g.opts.prompt = clean(m.prompt, 400);
      return null;
    }
    if (m.c === 'force') {
      if (!me.host) return 'Only the host can do that';
      if (this.fighting) { for (const id of g.turn.order[g.turn.idx] || []) if (s.units[id] && !s.units[id].busy) s.units[id].done = true; this.#maybeAdvance(); }
      return null;
    }
    if (g.phase !== 'play') return 'The adventure has not started';
    if (m.c === 'rest') return this.#rest();
    const u = s.units[m.u];
    if (!u || u.side !== 'hero') return 'Choose a hero';
    // The host may play heroes whose player has dropped out.
    if (u.owner !== pid && !(me.host && !s.players[u.owner]?.on)) return 'Not your hero';
    if (u.dead) return `${u.name} has fallen`;
    if (!this.active(u)) return 'Not your turn yet';
    if (m.c === 'dsave') return this.#deathSave(u);
    if (m.c === 'end') { if (u.busy) return 'The dungeon master is still deciding'; u.done = true; this.#maybeAdvance(); return null; }
    if (u.down) return `${u.name} is down`;
    if (u.done) return `${u.name} has ended their turn`;
    if (u.busy) return 'The dungeon master is still deciding';
    let r;
    switch (m.c) {
      case 'move': r = this.#cmdMove(u, m); break;
      case 'use': r = this.#cmdUse(u, m); break;
      case 'act': r = this.#cmdAct(u, m); break;
      default: r = 'Unknown command';
    }
    if (!r) this.#after();
    return r;
  }

  // ---- heroes -------------------------------------------------------------------------------
  #addHero(pid, m) {
    const g = this.s.g, cls = CLASSES[m.cls], anc = ANCESTRIES[m.anc];
    if (!cls || !anc) return 'Pick a class and an ancestry';
    const old = m.u && this.s.units[m.u];
    if (old && (old.owner !== pid || g.phase !== 'lobby')) return 'That hero cannot be changed';
    if (!old && this.heroes.length >= MAX_HEROES) return `The table is full (${MAX_HEROES} heroes)`;
    if (g.phase === 'over') return 'This adventure is over';
    const taken = this.heroes.filter((h) => h !== old).map((h) => h.color);
    const color = COLORS.includes(m.color) && !taken.includes(m.color) ? m.color : COLORS.find((c) => !taken.includes(c)) || COLORS[0];
    const id = old ? old.id : 'h' + this.s.nid++;
    const u = {
      id, side: 'hero', kind: 'hero', owner: pid, name: clean(m.name, 18) || cls.n, cls: m.cls, anc: m.anc, color, fig: cleanFig(m.fig, m.cls, m.anc),
      lvl: 1, st: { ...cls.st }, pb: 2, x: -1, y: -1, tmp: 0, cond: [], uses: {}, items: { potion: 1 }, relics: [],
      mv: 0, act: 0, bon: 0, react: 1, done: false, busy: false, down: null, dead: false, spd: SPEED + (m.anc === 'elf' ? 1 : 0), ac: cls.ac,
    };
    u.max = this.#maxHp(u);
    u.hp = u.max;
    this.s.units[id] = u;
    if (g.phase === 'play') { // someone arrived late: drop them in beside the party
      while (u.lvl < g.level) this.#levelUp(u, true);
      const spot = this.#spotNear(this.up[0] && this.up.find((h) => h !== u && h.x >= 0));
      if (!spot) { delete this.s.units[id]; return 'No room to join right now'; }
      Object.assign(u, spot);
      this.#refresh(u);
      u.done = this.fighting;
      if (this.fighting) { const t = g.turn, grp = t.order.find((o) => o.some((i) => this.s.units[i]?.side === 'hero')); if (g.opts.init === 'party' && grp) grp.push(id); else t.order.push([id]); }
      this.log('sys', `${u.name} the ${cls.n.toLowerCase()} joins the party.`);
      this.fx('arrive', { u: id });
    }
    return null;
  }
  #maxHp(u) {
    const c = CLASSES[u.cls];
    return c.hd + u.st.con + 4 + (u.lvl - 1) * (Math.floor(c.hd / 2) + 1 + u.st.con) + (u.anc === 'dwarf' ? 5 : 0) + 8 * u.relics.filter((r) => r === 'heartstone').length;
  }
  #levelUp(u, quiet) {
    if (u.lvl >= MAX_LEVEL) return;
    u.lvl++;
    u.pb = u.lvl >= 5 ? 3 : 2;
    if (u.lvl === 4) { const m = CLASSES[u.cls].main; u.st[m]++; u.st.con++; }
    const max = this.#maxHp(u);
    if (!u.dead) u.hp += u.down ? 0 : max - u.max;
    u.max = max;
    if (!quiet) {
      const gained = abilitiesOf(u).filter((a) => a.lv === u.lvl).map((a) => a.n);
      this.fx('level', { u: u.id, lvl: u.lvl, gained });
    }
  }
  #refresh(u) {
    u.mv = u.spd; u.act = 1; u.bon = 1; u.react = 1; u.done = false;
  }
  #spotNear(o, max = 6) {
    if (!o) return null;
    for (const n of this.grid.reach(o, max, () => true).values()) if (n.d && !this.at(n.x, n.y) && !this.#trapAt(n.x, n.y)) return { x: n.x, y: n.y };
    return null;
  }

  // ---- town ---------------------------------------------------------------------------------
  // Harrow is one place: what was opened, looted or bought out stays that way between visits.
  enterTown() {
    const s = this.s, g = s.g, n = g.floor?.n || 0, was = s.town, first = !was;
    if (first) g.gold += 20 + 15 * this.heroes.length;
    g.floor = { n, run: s.nlog, seed: was?.seed || int(this.rng, 1, 2 ** 31), theme: 'town', town: 1, title: 'Harrow', boss: '',
      intro: first ? 'A walled town on a cold river, with a chapel nobody remembers building and a gate that is kept shut at night. The notice on the board is three days old, and nobody else has answered it.' : 'The gate opens before you knock. Lamps, woodsmoke, and a bed that does not move. Harrow has kept your place at the fire.' };
    g.phase = 'play';
    for (const u of this.units) if (u.side !== 'hero') delete s.units[u.id];
    Object.assign(s, { rooms: was?.rooms || {}, doors: was?.doors || {}, props: was?.props || {}, secrets: {}, plan: null });
    this.#build();
    g.rests = 1;
    delete g.exit; delete g.tele; delete g.found;
    g.turn = { mode: 'explore', round: 0, side: 'heroes', idx: 0, order: [] };
    for (const h of this.heroes) { h.dead = false; h.down = null; h.dsave = false; h.uses = {}; h.hp = h.max; }
    this.#seat();
    this.log('title', 'Harrow', { n: 0 });
    this.log('dm', g.floor.intro);
    this.flush();
    this.fx('floor', { n });
    this.#reveal(0);
    if (!first) for (const id of Object.keys(s.rooms)) this.#people(this.floor.rooms[id]);
    this.flush();
  }
  #seat() {
    const start = this.floor.rooms[this.floor.start];
    const spots = [...this.grid.reach({ x: start.cx, y: start.cy }, 6, () => true).values()].filter((p) => this.floor.tiles[key(p.x, p.y)] === start.id && !this.#trapAt(p.x, p.y));
    for (const [i, h] of this.heroes.entries()) {
      if (h.dead || h.down) { h.dead = false; h.down = null; h.hp = Math.ceil(h.max / 2); }
      h.x = spots[i].x; h.y = spots[i].y; h.cond = h.cond.filter((c) => !CONDITIONS[c.id].bad);
      this.#refresh(h);
    }
  }
  #people(r) {
    for (const [who, x, y] of r.npcs || []) {
      const p = PEOPLE[who], id = 'n' + this.s.nid++, at = this.at(x, y) ? this.#spotNear({ x, y }, 3) || { x, y } : { x, y };
      this.s.units[id] = { id, side: 'npc', kind: 'npc', who, name: p.n, about: p.about, body: p.body, color: p.body.color, x: at.x, y: at.y, hp: 10, max: 10, tmp: 0, ac: 10, cond: [], st: {}, met: false, ...(p.shop ? { shop: { ...p.shop } } : {}) };
      this.fx('spawn', { u: id });
    }
  }

  // ---- floors -------------------------------------------------------------------------------
  // `plan` is the dungeon master's design, already checked by dm.js. Everything in it is optional.
  startFloor(plan = {}, seed = int(this.rng, 1, 2 ** 31)) {
    const s = this.s, g = s.g;
    const n = (g.floor?.n || 0) + 1;
    if (g.floor?.town) s.town = { seed: g.floor.seed, rooms: s.rooms, doors: s.doors, props: s.props };
    const theme = THEMES[plan.theme] ? plan.theme : pick(this.rng, Object.keys(THEMES));
    // run: a second try at the same dungeon is still a new board
    g.floor = { n, run: s.nlog, seed, theme, title: plan.title || THEMES[theme].n, intro: plan.intro || '', boss: plan.boss?.name || '' };
    g.phase = 'play';
    for (const u of this.units) if (u.side !== 'hero') delete s.units[u.id];
    Object.assign(s, { rooms: {}, doors: {}, props: {}, secrets: {}, plan });
    this.#build();
    for (const r of this.floor.rooms) {
      const p = plan.rooms?.[r.id] || {};
      s.secrets[r.id] = p.secret || '';
    }
    g.rests = 2;
    delete g.exit;
    delete g.tele;
    g.turn = { mode: 'explore', round: 0, side: 'heroes', idx: 0, order: [] };
    const start = this.floor.rooms[this.floor.start];
    this.#seat();
    this.log('title', g.floor.title, { n });
    if (g.floor.intro) this.log('dm', g.floor.intro);
    this.flush(); // the new map has to be known before anything happens on it
    this.fx('floor', { n });
    this.#reveal(start.id);
    this.flush();
  }
  #build() {
    const g = this.s.g.floor;
    this.floor = genFloor(g.seed, g.theme);
    this.grid = new Grid(this.floor);
    for (const id of Object.keys(this.s.doors)) this.grid.open(id);
    for (const p of this.floor.props) if (this.s.props[p.id]?.gone && !p.soft) this.grid.removeProp(p);
  }
  #reveal(rid) {
    const s = this.s, r = this.floor.rooms[rid];
    if (s.rooms[rid]) return;
    const p = s.plan?.rooms?.[rid] || {};
    s.rooms[rid] = { name: r.name || p.name || { start: 'The way in', parley: 'A quiet chamber', vault: 'The strongroom', boss: 'The heart of it', fight: 'A guarded hall', cache: 'A forgotten closet', event: 'A strange chamber' }[r.role], role: r.role };
    if (rid || !this.s.g.floor.town) this.log('room', s.rooms[rid].name);
    if (p.read) this.log('dm', p.read);
    this.fx('reveal', { r: rid });
    if (FIGHTS.includes(r.role)) this.#populate(r, p);
    if (r.npcs) this.#people(r);
    if (r.role === 'parley') {
      const npc = p.npc || {};
      const spot = this.#spotNear({ x: r.cx, y: r.cy }, 3) || { x: r.cx, y: r.cy };
      const id = 'n' + s.nid++;
      const w = PEOPLE.wanderer;
      s.units[id] = { id, side: 'npc', kind: 'npc', who: 'wanderer', name: npc.name || w.n, about: npc.about || 'You came down here on purpose? Take this, and look at what I have left.', body: w.body, color: w.body.color, shop: { ...w.shop }, gift: 1, x: spot.x, y: spot.y, hp: 10, max: 10, tmp: 0, ac: 10, cond: [], st: {}, met: false };
      this.fx('spawn', { u: id });
    }
  }
  #scale() { return { n: Math.max(1, this.heroes.length), f: this.s.g.floor.n }; }
  #spawn(kind, spot, o = {}) {
    const boss = BOSSES[kind], m = boss || MONSTERS[kind], n = this.#scale().n, f = Math.max(1, this.#scale().f);
    const id = 'm' + this.s.nid++;
    const hp = boss ? Math.round((12 + 21 * n) * (1 + 0.5 * (f - 1))) : Math.round(m.hp * 0.9 * (1 + 0.35 * (f - 1)));
    const u = {
      id, side: 'foe', kind, name: o.name || m.n, boss: boss ? 1 : 0, look: m.look, color: m.col, x: spot.x, y: spot.y, hp, max: hp, tmp: 0,
      ac: m.ac + (f - 1), cond: [], st: { ...m.st }, spd: m.spd, react: 1, cd: 0, plus: f - 1, hitUp: f - 1, dead: false, undead: m.undead ? 1 : 0,
    };
    this.s.units[id] = u;
    this.fx('spawn', { u: id });
    return u;
  }
  #populate(r, plan) {
    const { n } = this.#scale(), theme = this.s.g.floor.theme;
    if (r.role !== 'store') this.s.g.big = 1; // rats teach nobody anything
    const spots = shuffle(this.rng, this.#freeIn(r)).sort((a, b) => this.#nearestHero(b) - this.#nearestHero(a));
    const pool = Object.keys(MONSTERS).filter((k) => MONSTERS[k].tags.includes(theme));
    // Small parties lose action economy fast, so they face a little less per head.
    const ease = [0, 0.36, 0.56, 0.63, 0.72, 0.83, 0.92, 1, 1.08][n];
    let budget = n * ease * { fight: 0.78 + 0.1 * Math.min(3, r.depth), vault: 0.95, boss: 0.3, store: 0.7, den: 0.95 }[r.role];
    if (r.role === 'boss') {
      const kind = BOSSES[plan.bossKind] ? plan.bossKind : Object.keys(BOSSES).find((k) => BOSSES[k].theme === theme);
      const b = this.#spawn(kind, spots.shift(), { name: this.s.plan?.boss?.name });
      b.cd = 1;
      if (this.s.plan?.boss?.taunt) this.log('foe', this.s.plan.boss.taunt, { who: b.name });
    }
    const wish = (r.role === 'store' ? ['rat'] : r.role === 'den' ? ['bandit'] : plan.monsters || []).filter((k) => MONSTERS[k] && MONSTERS[k].tags.length);
    const kinds = wish.length ? wish : shuffle(this.rng, pool).slice(0, 3);
    let i = 0, guard = 0;
    while (budget > 0.2 && spots.length && guard++ < 40) {
      let k = kinds[i++ % kinds.length];
      if (MONSTERS[k].w > budget + 0.35) k = [...kinds, ...pool].filter((x) => MONSTERS[x].w <= budget + 0.35).sort((a, b) => MONSTERS[b].w - MONSTERS[a].w)[0];
      if (!k) break;
      this.#spawn(k, spots.shift());
      budget -= MONSTERS[k].w;
    }
  }
  #freeIn(r) {
    const out = [];
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (this.floor.tiles[key(x, y)] === r.id && this.grid.walk(x, y) && !this.at(x, y) && !this.#trapAt(x, y)) out.push({ x, y });
    return out;
  }
  #nearestHero(p) { return Math.min(...this.up.map((h) => dist(h, p)), 99); }

  // ---- turns --------------------------------------------------------------------------------
  #startFight() {
    const g = this.s.g;
    if (this.fighting || !this.foes.length) return;
    let order;
    if (g.opts.init === 'classic') {
      const rolls = [...this.heroes, ...this.foes].map((u) => ({ id: u.id, v: int(this.rng, 1, 20) + this.mod(u, 'dex') })).sort((a, b) => b.v - a.v);
      order = rolls.map((r) => [r.id]);
      this.log('sys', 'Initiative: ' + rolls.map((r) => `${this.s.units[r.id].name} ${r.v}`).join(', '));
    } else order = [this.heroes.map((h) => h.id), this.foes.map((f) => f.id)];
    g.turn = { mode: 'fight', round: 1, side: 'heroes', idx: -1, order };
    for (const h of this.heroes) h.react = 1;
    this.fx('fight', {});
    this.log('sys', 'Roll for initiative!');
    this.flush();
    this.#nextTurn();
  }
  #nextTurn() {
    const g = this.s.g, t = g.turn;
    for (const id of t.order[t.idx] || []) if (this.s.units[id]?.side === 'hero') this.#tick(this.s.units[id], true);
    for (let guard = 0; guard < 400 && this.fighting; guard++) {
      if (++t.idx >= t.order.length) { t.idx = 0; t.round++; }
      const group = t.order[t.idx].map((id) => this.s.units[id]).filter((u) => u && !u.dead);
      if (!group.length) continue;
      if (group[0].side === 'foe') {
        t.side = 'foes';
        this.fx('turn', { side: 'foes', round: t.round, u: t.order.length > 2 ? group[0].id : null });
        this.flush();
        for (const f of group) {
          if (this.s.units[f.id]) this.#foeTurn(f);
          this.flush();
          if (this.#checkEnd()) return;
        }
        if (this.#sweep()) return;
      } else {
        t.side = 'heroes';
        this.fx('turn', { side: 'heroes', round: t.round, u: t.order.length > 2 ? group[0].id : null });
        for (const h of group) this.#startHero(h);
        if (this.#checkEnd()) return;
        this.flush();
        if (!this.#anyoneHere() || group.some((h) => !h.done && this.s.players[h.owner]?.on !== false)) return;
        for (const h of group) this.#tick(h, true);
      }
    }
  }
  #startHero(h) {
    this.#refresh(h);
    this.#tick(h, false);
    if (h.down) { h.mv = h.act = h.bon = 0; h.dsave = true; return; }
    this.#tickStart(h);
    if (h.down) { h.done = true; return; }
    if (this.has(h, 'stunned') || this.has(h, 'asleep')) {
      this.fx('text', { u: h.id, s: this.has(h, 'stunned') ? 'Stunned' : 'Asleep' });
      h.done = true;
    }
    if (this.has(h, 'restrained')) h.mv = 0;
    if (this.has(h, 'prone')) { h.mv = Math.floor(h.mv / 2); this.#uncond(h, 'prone'); }
  }
  #tickStart(u) {
    if (this.has(u, 'burning')) this.#hurt(u, rollDice(this.rng, '1d6').total, 'fire', null, { why: 'burning' });
  }
  // Helpful effects count down as your turn starts, harmful ones as it ends, so a one-round
  // effect always covers the turn it was meant for.
  #tick(u, bad) {
    for (const c of u.cond) if (!!CONDITIONS[c.id].bad === bad && c.id !== 'exposed') c.n--;
    if (!bad) this.#uncond(u, 'exposed');
    u.cond = u.cond.filter((c) => c.n > 0);
  }
  #anyoneHere() { return Object.values(this.s.players).some((p) => p.on); }
  #maybeAdvance() {
    const t = this.s.g.turn;
    if (this.s.g.phase !== 'play' || !this.fighting || t.side !== 'heroes' || !this.#anyoneHere()) return;
    const group = (t.order[t.idx] || []).map((id) => this.s.units[id]).filter((h) => h && !h.dead);
    if (group.some((h) => h.busy)) return;
    const waiting = group.filter((h) => !h.done && this.s.players[h.owner]?.on !== false);
    if (waiting.length) return;
    for (const h of group) if (h.dsave) this.#deathSave(h, true);
    if (this.#checkEnd()) return;
    this.#nextTurn();
  }
  #after() {
    this.flush();
    if (this.#checkEnd() || this.#sweep()) return;
    if (!this.fighting) for (const h of this.heroes) if (!h.down && !h.dead) { h.mv = h.spd; h.act = 1; h.bon = 1; h.react = 1; h.done = false; if (!this.foes.length) h.cond = h.cond.filter((c) => !['restrained', 'prone', 'stunned'].includes(c.id)); }
    if (!this.fighting && this.foes.length) this.#startFight();
    for (const h of this.heroes) if (this.fighting && this.active(h) && !h.down && !h.busy && !h.act && !h.bon && !h.mv) h.done = true;
    this.#maybeAdvance();
  }
  // Is the fight won?
  #sweep() {
    if (!this.fighting || this.foes.length) return false;
    const g = this.s.g;
    g.turn = { mode: 'explore', round: 0, side: 'heroes', idx: 0, order: [] };
    const big = this.s.g.big || this.bossDown;
    g.big = 0;
    if (big) g.clears++;
    for (const h of this.heroes) {
      if (h.down) { h.down = null; h.hp = 1; h.dsave = false; this.fx('text', { u: h.id, s: 'Back up' }); }
      h.cond = h.cond.filter((c) => !CONDITIONS[c.id].bad && !['disengaged'].includes(c.id));
      h.tmp = 0;
      if (!h.dead) this.#refresh(h);
    }
    for (const r of Object.values(this.s.rooms)) r.cleared = 1;
    this.fx('won', {});
    this.log('sys', 'The room falls quiet.');
    this.beat = { k: 'won' };
    if (big && g.clears % 2 === 0 && g.level < MAX_LEVEL) {
      g.level++;
      for (const h of this.heroes) this.#levelUp(h);
      this.log('sys', `The party reaches level ${g.level}.`);
    }
    if (this.bossDown) {
      this.bossDown = false;
      g.exit = 1;
      this.beat = { k: 'boss' };
      this.fx('exit', {});
      this.log('sys', g.floor.n >= FLOORS ? 'The last of them is dead. The way out is open.' : 'Behind it a stair climbs back to daylight. Harrow is an hour away.');
    }
    this.flush();
    return true;
  }
  #checkEnd() {
    if (this.s.g.phase !== 'play') return true;
    if (this.up.length || !this.heroes.length) return false;
    this.s.g.phase = 'over';
    this.s.g.won = false;
    this.beat = { k: 'lost' };
    this.fx('lost', {});
    this.log('sys', 'The last torch gutters out. The party has fallen.');
    this.flush();
    return true;
  }

  // ---- movement -----------------------------------------------------------------------------
  // Heroes walk through each other but never through foes. Known traps are avoided unless clicked.
  reachFor(u, max = u.mv) {
    const who = new Map(this.units.filter((o) => !o.dead).map((o) => [key(o.x, o.y), o]));
    const shy = new Set(this.floor.props.filter((p) => p.type === 'trap' && this.s.props[p.id]?.seen && !this.s.props[p.id].gone).map((p) => key(p.x, p.y)));
    return this.grid.reach(u, max, (x, y) => {
      const o = who.get(key(x, y));
      if (o && o.side !== u.side) return false;
      if (!this.s.rooms[this.floor.tiles[key(x, y)]]) return false;
      return !(u.side === 'hero' && shy.has(key(x, y)));
    });
  }
  #cmdMove(u, m) {
    const x = m.x | 0, y = m.y | 0;
    if (this.has(u, 'restrained')) return `${u.name} is held fast`;
    const n = this.reachFor(u, this.fighting ? u.mv : 400).get(key(x, y));
    if (!n || !n.d) return this.fighting && !u.mv ? 'No movement left' : "Can't reach that tile";
    const other = this.at(x, y), from = { x: u.x, y: u.y };
    if (other && (this.fighting || other.side !== 'hero')) return 'Someone is standing there';
    this.#walk(u, pathTo(n));
    // Out of combat, walking onto a friend trades places, so nobody can plug a corridor.
    if (other && u.x === x && u.y === y) { other.x = from.x; other.y = from.y; this.fx('move', { u: other.id, path: [[from.x, from.y]] }); }
    return null;
  }
  #walk(u, path) {
    let leg = [];
    const show = () => { if (leg.length) this.fx('move', { u: u.id, path: leg }); leg = []; };
    for (const p of path) {
      if (this.fighting) {
        const slips = this.has(u, 'disengaged') || (u.side === 'foe' && (MONSTERS[u.kind]?.nimble));
        if (!slips) for (const e of this.units) {
          if (e.side === u.side || e.side === 'npc' || e.dead || e.down || !e.react || dist(e, u) > 1 || dist(e, p) <= 1) continue;
          if (['stunned', 'asleep'].some((c) => this.has(e, c)) || (u.side === 'hero' && this.has(u, 'hidden'))) continue;
          const strike = this.#meleeOf(e);
          if (!strike) continue;
          show();
          e.react = 0;
          this.fx('text', { u: e.id, s: 'Opening!' });
          this.#attack(e, u, strike, { reaction: 1 });
          if (u.dead || u.down) { this.#settle(u); return; }
        }
      }
      u.x = p.x; u.y = p.y;
      leg.push([p.x, p.y]);
      if (this.fighting) u.mv = Math.max(0, u.mv - 1);
      if (u.side === 'hero') {
        this.#spotTraps(u, show);
        this.#pickUp(u, show);
        const t = this.#trapAt(u.x, u.y);
        if (t) { show(); this.#springTrap(t, u); this.#settle(u); return; }
      }
    }
    show();
  }
  // Someone stopped short while passing through a friend: slide them to the nearest free tile.
  #settle(u) {
    if (u.dead || !this.units.some((o) => o !== u && !o.dead && o.x === u.x && o.y === u.y)) return;
    const s = this.#spotNear(u);
    if (s) { u.x = s.x; u.y = s.y; this.fx('shove', { u: u.id, path: [[s.x, s.y]] }); }
  }
  #meleeOf(u) {
    if (u.side === 'hero') { const a = abilitiesOf(u).find((x) => x.basic && x.rng === 1 && x.kind === 'attack'); return a && this.#heroStrike(u, a); }
    const m = BOSSES[u.kind] || MONSTERS[u.kind];
    return this.#foeStrike(u, m);
  }
  #trapAt(x, y) { return this.floor.props.find((p) => p.type === 'trap' && p.x === x && p.y === y && !this.s.props[p.id]?.gone); }
  #spotTraps(u, show) {
    const sense = 10 + this.mod(u, 'wis') + (u.cls === 'rogue' ? 5 : 0) + (u.anc === 'elf' ? 3 : 0);
    if (sense < 12) return;
    for (const p of this.floor.props) {
      if (p.type !== 'trap' || this.s.props[p.id] || dist(p, u) > (sense >= 14 ? 3 : 2) || !this.grid.los(u, p)) continue;
      show();
      this.s.props[p.id] = { seen: 1 };
      this.fx('text', { u: u.id, s: 'Trap spotted' });
      this.log('sys', `${u.name} spots a trap.`);
    }
    if (sense >= 14) for (const d of this.floor.doors) if (d.kind === 'secret' && !this.s.props[d.id]?.seen && d.cells.some((c) => dist(c, u) <= 1)) { show(); this.#uncover(d, u); }
  }
  #uncover(d, u) {
    this.s.props[d.id] = { ...this.s.props[d.id], seen: 1 };
    this.fx('secret', { d: d.id, u: u?.id });
    this.log('sys', `${u ? u.name + ' finds' : 'There is'} a door that did not want to be found.`);
  }
  #pickUp(u, show) {
    const p = this.floor.props.find((o) => o.type === 'key' && o.x === u.x && o.y === u.y && !this.s.props[o.id]?.gone);
    if (!p) return;
    show();
    this.s.props[p.id] = { gone: 1 };
    this.s.props[p.door] = { ...this.s.props[p.door], free: 1 };
    this.fx('key', { o: p.id, u: u.id });
    this.log('loot', `${u.name} picks up an iron key. Somewhere there is a lock to match.`);
  }
  #springTrap(p, u) {
    this.s.props[p.id] = { seen: 1, gone: 1 };
    this.fx('trap', { x: p.x, y: p.y, u: u.id });
    this.log('sys', `${u.name} steps on a trap.`);
    const saved = this.#save(u, 'dex', 13, 'Dodge the trap');
    const dmg = rollDice(this.rng, `${1 + this.s.g.floor.n}d6`).total;
    this.#hurt(u, saved ? Math.floor(dmg / 2) : dmg, 'pierce', null, { why: 'trap' });
  }

  // ---- using abilities ----------------------------------------------------------------------
  #cmdUse(u, m) {
    const ab = ABILITIES[m.ab];
    if (!ab) return 'Unknown ability';
    if (ab.item ? !(u.items[ab.id] > 0) : !abilitiesOf(u).includes(ab)) return `${u.name} doesn't have that`;
    if (ab.uses && (u.uses[ab.id] || 0) >= ab.uses) return `${ab.n} is spent until you rest`;
    if (ab.cost === 'a' && !u.act) return 'No action left this turn';
    if (ab.cost === 'b' && !u.bon) return 'No bonus action left this turn';
    if (!this.fighting && ab.kind !== 'heal' && ab.kind !== 'step' && ab.at !== 'self') return 'Nothing to fight here';
    let tgt = ab.at === 'self' ? u : null, at = null;
    if (ab.at === 'foe' || ab.at === 'ally') {
      tgt = this.s.units[m.t];
      if (!tgt || tgt.dead || tgt.side !== (ab.at === 'foe' ? 'foe' : 'hero')) return ab.at === 'foe' ? 'Pick a foe' : 'Pick an ally';
      if (dist(u, tgt) > ab.rng) return 'Out of range';
      if (tgt !== u && !this.grid.los(u, tgt)) return "Can't see them from here";
      at = tgt;
    } else if (ab.at === 'tile' || ab.at === 'dir') {
      at = { x: m.x | 0, y: m.y | 0 };
      if (at.x === u.x && at.y === u.y && ab.at === 'dir') return 'Pick a direction';
      if (!this.grid.floor(at.x, at.y) && ab.at === 'tile') return 'Pick a floor tile';
      if (ab.at === 'tile' && dist(u, at) > ab.rng) return 'Out of range';
      if (ab.at === 'tile' && !this.grid.los(u, at)) return "Can't see that tile";
      if (ab.kind === 'step' && (!this.grid.walk(at.x, at.y) || this.at(at.x, at.y) || !this.s.rooms[this.floor.tiles[key(at.x, at.y)]])) return "Can't stand there";
    }
    if (ab.kind === 'heal' && !ab.area && tgt.hp >= tgt.max) return `${tgt.name} is already at full health`;
    if (ab.surge && u.act) return 'Use your action first';

    if (ab.cost === 'a') u.act--;
    if (ab.cost === 'b') u.bon--;
    if (ab.item) { if (!--u.items[ab.id]) delete u.items[ab.id]; } else if (ab.uses) u.uses[ab.id] = (u.uses[ab.id] || 0) + 1;

    let hits = tgt ? [tgt] : [];
    if (ab.area) {
      const cells = areaCells(this.grid, ab, u, at || u);
      hits = this.units.filter((o) => !o.dead && o.side !== 'npc' && cells.some((c) => c.x === o.x && c.y === o.y));
      if (ab.foesOnly) hits = hits.filter((o) => o.side === 'foe');
      if (ab.alliesOnly) hits = hits.filter((o) => o.side === 'hero');
      if (ab.at === 'self' && ab.kind === 'save') hits = hits.filter((o) => o !== u);
      this.fx('cast', { u: u.id, ab: ab.id, x: (at || u).x, y: (at || u).y, cells: cells.map((c) => [c.x, c.y]) });
    } else this.fx('cast', { u: u.id, ab: ab.id, to: tgt?.id });
    this.log('act', `${u.name} uses ${ab.n}${tgt && tgt !== u ? ' on ' + tgt.name : ''}.`, { u: u.id });

    const heroDice = ab.basic && u.lvl >= 5 ? 1 : 0;
    if (ab.kind === 'attack') {
      for (const t of hits) if (!t.dead) this.#attack(u, t, this.#heroStrike(u, ab));
      if (ab.selfCond) this.#cond(u, ab.selfCond, u);
    } else if (ab.kind === 'auto') {
      this.#hurt(tgt, this.#throw(u, ab.dmg, ab.n, { extra: Math.floor((u.lvl - 1) / 2) }) + this.#markDmg(u, tgt), ab.type, u);
    } else if (ab.kind === 'save') {
      const dc = ab.dc || this.dc(u, ab.stat);
      const base = ab.dmg ? this.#throw(u, ab.dmg, ab.n, { extra: heroDice || (ab.uses && ab.lv === 1 && u.lvl >= 4 ? 1 : 0) }) : 0;
      let drained = 0;
      for (const t of hits) {
        if (t.dead) continue;
        const ok = this.#save(t, ab.save, dc, ab.n);
        let d = ok ? (ab.half ? Math.floor(base / 2) : 0) : base;
        if (ab.type === 'radiant' && t.undead) d *= 2;
        if (d) d += ab.basic ? this.#markDmg(u, t) : 0;
        if (d) drained += this.#hurt(t, d, ab.type, u);
        else if (ok) this.fx('miss', { u: t.id, s: 'Resists' });
        if (!ok && !t.dead) {
          if (ab.push) this.#push(t, u, ab.push);
          if (ab.cond && !t.dead) this.#cond(t, ab.cond, u);
        }
      }
      if (ab.type === 'fire' && ab.area) { const cs = areaCells(this.grid, ab, u, at || u); for (const p of this.floor.props) if (p.type === 'powder' && cs.some((c) => c.x === p.x && c.y === p.y)) this.#blow(p, u); }
      if (ab.drain && drained) this.#heal(u, Math.floor(drained / 2));
    } else if (ab.kind === 'heal') {
      const plus = (ab.stat ? this.mod(u, ab.stat) : 0) + (ab.addLevel ? u.lvl : 0);
      const amt = this.#throw(u, ab.heal, ab.n, { extra: ab.item ? 0 : Math.floor((u.lvl - 1) / 2), plus }) + plus;
      for (const t of hits) this.#heal(t, amt);
    } else if (ab.kind === 'buff') {
      for (const t of hits) {
        if (ab.cond) this.#cond(t, ab.cond, u);
        if (ab.tmp) { t.tmp = Math.max(t.tmp, ab.tmp + u.lvl * 2); this.fx('text', { u: t.id, s: `+${t.tmp} shield` }); }
        if (ab.move) u.mv += ab.move;
        if (ab.surge) { u.act++; this.fx('text', { u: u.id, s: '+1 action' }); }
      }
    } else if (ab.kind === 'step') {
      this.fx('blink', { u: u.id, x: at.x, y: at.y });
      u.x = at.x; u.y = at.y;
      const t = this.#trapAt(u.x, u.y);
      if (t) this.#springTrap(t, u);
    }
    if (ab.kind !== 'buff' && ab.kind !== 'heal') this.#uncond(u, 'hidden');
    return null;
  }
  #heroStrike(u, ab) {
    const edge = u.relics.filter((r) => r === 'keenedge').length;
    return {
      n: ab.n, hit: hitBonus(u, ab), dmg: ab.dmg, extra: ab.basic && u.lvl >= 5 ? 1 : 0,
      plus: (ab.noMod ? 0 : this.mod(u, ab.stat)) + edge, type: ab.type, rng: ab.rng, adv: ab.adv, sneak: ab.sneak, push: ab.push, ab: ab.id,
    };
  }
  #foeStrike(u, m) {
    return { n: 'attack', hit: m.hit + u.hitUp, dmg: m.dmg, extra: 0, plus: u.plus, type: m.type, rng: m.rng || 1, onHit: m.onHit, push: m.push, drain: m.drain, pack: m.pack };
  }
  #markDmg(u, t) {
    const c = this.has(t, 'marked');
    return c && c.src === u.id ? rollDice(this.rng, '1d6').total : 0;
  }

  // ---- dice ---------------------------------------------------------------------------------
  #d20(u, edge) {
    const one = () => { let v = int(this.rng, 1, 20); if (v === 1 && u.anc === 'halfling') v = int(this.rng, 1, 20); return v; };
    const a = one();
    if (!edge) return { d: [a], v: a };
    const b = one();
    return { d: [a, b], v: edge > 0 ? Math.max(a, b) : Math.min(a, b) };
  }
  // Bless and inspiration add dice to a roll; inspiration is spent doing it.
  #boost(u) {
    let b = 0;
    if (this.has(u, 'blessed')) b += int(this.rng, 1, 4);
    if (this.has(u, 'inspired')) { b += int(this.rng, 1, 6); this.#uncond(u, 'inspired'); }
    return b;
  }
  #attack(u, t, k, o = {}) {
    if (t.dead) return;
    const { edge, flank } = attackEdge(this.units, u, t, k);
    const roll = this.#d20(u, edge), bonus = k.hit + this.#boost(u), total = roll.v + bonus;
    const ac = this.acOf(t);
    const crit = roll.v === 20, hit = crit || (roll.v !== 1 && total >= ac);
    this.#uncond(u, 'rattled');
    this.fx('roll', { u: u.id, to: t.id, d: roll.d, v: roll.v, m: bonus, total, vs: ac, ok: hit, crit, edge, why: k.n, ab: k.ab, rng: k.rng, ty: k.type });
    if (!hit) { this.fx('miss', { u: t.id, s: 'Miss' }); this.log('roll', `${u.name} misses ${t.name} (${total} vs ${ac}).`); return; }
    let dmg = (u.side === 'hero' ? this.#throw(u, k.dmg, k.n, { crit, extra: k.extra, plus: k.plus }) : rollDice(this.rng, k.dmg, { crit, extra: k.extra }).total) + k.plus;
    if (k.sneak && (edge > 0 || flank)) { dmg += rollDice(this.rng, `${1 + Math.floor(u.lvl / 2)}d6`, { crit }).total; this.fx('text', { u: u.id, s: 'Sneak attack' }); }
    if (u.side === 'hero') dmg += this.#markDmg(u, t);
    if (this.has(u, 'raging')) dmg += 2;
    if (this.has(u, 'envenomed')) { dmg += rollDice(this.rng, '3d6').total; this.#uncond(u, 'envenomed'); }
    const done = this.#hurt(t, dmg, k.type, u, { crit, total, ac });
    if (k.drain && done) this.#heal(u, Math.floor(done / 2));
    if (t.dead || t.down) return;
    if (k.push) this.#push(t, u, k.push);
    if (k.onHit && !this.has(t, k.onHit.id) && !this.#save(t, k.onHit.save, k.onHit.dc + (this.s.g.floor.n - 1), CONDITIONS[k.onHit.id].n)) this.#cond(t, k.onHit, u);
  }
  acOf(u) { return u.ac + (u.relics ? u.relics.filter((r) => r === 'wardring').length : 0); }
  #save(u, stat, dc, why) {
    const c = CLASSES[u.cls];
    const roll = this.#d20(u, 0);
    const m = this.mod(u, stat) + (c?.saves.includes(stat) ? u.pb : 0) + (u.anc === 'human' ? 1 : 0) + (u.boss ? 3 : 0) + this.#boost(u);
    const ok = roll.v === 20 || (roll.v !== 1 && roll.v + m >= dc);
    this.fx('save', { u: u.id, v: roll.v, m, total: roll.v + m, vs: dc, ok, stat, why });
    return ok;
  }
  #hurt(t, amt, type, src, o = {}) {
    if (t.dead || t.side === 'npc') return 0;
    const m = MONSTERS[t.kind];
    if (m?.resist?.includes(type)) amt = Math.floor(amt / 2);
    if (this.has(t, 'raging') && WEAPON.includes(type)) amt = Math.floor(amt / 2);
    if (t.anc === 'dwarf' && type === 'poison') amt = Math.floor(amt / 2);
    amt = Math.max(1, Math.round(amt));
    const soak = Math.min(t.tmp, amt);
    t.tmp -= soak;
    const before = t.hp;
    t.hp = Math.max(0, t.hp - (amt - soak));
    this.#uncond(t, 'asleep');
    this.fx('hit', { u: t.id, n: amt, ty: type, crit: o.crit ? 1 : 0, hp: t.hp, by: src?.id });
    this.log('dmg', o.why ? `${t.name} takes ${amt} ${type} damage (${o.why}).` : `${src ? src.name : 'Something'} ${o.crit ? 'critically hits' : 'hits'} ${t.name} for ${amt}${o.total ? ` (${o.total} vs ${o.ac})` : ''}.`);
    if (o.crit && src?.side === 'hero') this.beat = { k: 'crit', a: src.name, b: t.name };
    if (t.down) { t.down.f += o.crit ? 2 : 1; if (t.down.f >= 3) this.#die(t); return before - t.hp; }
    if (t.hp <= 0) this.#drop(t, src);
    return Math.max(before - t.hp, 0);
  }
  #drop(t, src) {
    if (t.side === 'hero') {
      if (t.anc === 'orc' && !t.uses.grit) { t.uses.grit = 1; t.hp = 1; this.fx('text', { u: t.id, s: 'Refuses to fall' }); return; }
      t.down = { s: 0, f: 0 };
      t.cond = [];
      t.busy = false;
      t.mv = t.act = t.bon = 0;
      if (this.fighting && this.s.g.turn.side === 'heroes') t.done = true;
      this.fx('down', { u: t.id });
      this.log('sys', `${t.name} goes down!`);
      this.beat = { k: 'down', a: t.name, b: src?.name };
      return;
    }
    const m = MONSTERS[t.kind];
    if (m?.relentless && !t.rose && this.rng() < 0.4) { t.rose = 1; t.hp = Math.ceil(t.max / 4); this.fx('text', { u: t.id, s: 'Gets back up' }); return; }
    this.#die(t, src);
  }
  #die(t, src) {
    t.dead = true;
    this.fx('die', { u: t.id });
    if (t.side === 'hero') {
      t.down = null; t.dsave = false; t.done = true;
      this.log('sys', `${t.name} is dead. A long rest or the next floor will bring them back.`);
      this.beat = { k: 'dead', a: t.name };
      return;
    }
    this.s.g.kills++;
    this.s.g.gold += int(this.rng, 1, 6) * (t.boss ? 20 : 1);
    if (t.boss) {
      this.bossDown = true;
      this.s.g.tele = null;
      this.log('sys', `${t.name} is slain!`);
      for (const f of this.foes) if (f !== t && !f.dead) { f.dead = true; this.fx('die', { u: f.id }); delete this.s.units[f.id]; }
    }
    delete this.s.units[t.id];
    const b = MONSTERS[t.kind]?.burst;
    if (b) {
      this.fx('burst', { x: t.x, y: t.y, r: 1, ty: b.type });
      for (const u of this.units.filter((o) => o.side === 'hero' && !o.dead && !o.down && dist(o, t) <= 1)) {
        if (!this.#save(u, b.save, b.dc, 'Spores')) { this.#hurt(u, rollDice(this.rng, b.dmg).total, b.type, null, { why: 'spores' }); if (!u.down) this.#cond(u, b.cond, t); }
      }
    }
  }
  #heal(t, n) {
    if (t.dead || n <= 0) return;
    const was = t.down;
    t.hp = Math.min(t.max, t.hp + n);
    if (was) { t.down = null; t.dsave = false; t.cond = []; this.log('sys', `${t.name} is back up.`); }
    this.fx('heal', { u: t.id, n, hp: t.hp, up: was ? 1 : 0 });
    if (was && this.active(t) && this.fighting) { t.done = false; t.act = 1; t.bon = 1; t.mv = Math.floor(t.spd / 2); }
  }
  #cond(t, c, src) {
    if (t.dead || t.down || !CONDITIONS[c.id]) return;
    if (t.boss && ['stunned', 'asleep', 'restrained'].includes(c.id)) c = { id: 'rattled', n: 1 };
    const old = this.has(t, c.id);
    if (old) { old.n = Math.max(old.n, c.n); old.src = src?.id; } else t.cond.push({ id: c.id, n: c.n, src: src?.id });
    if (c.id === 'restrained' && t.side === 'hero') t.mv = 0;
    this.fx('text', { u: t.id, s: CONDITIONS[c.id].n, bad: CONDITIONS[c.id].bad ? 1 : 0 });
  }
  #uncond(t, id) { t.cond = t.cond.filter((c) => c.id !== id); }
  #push(t, from, n) {
    if (t.boss) n = Math.min(n, 1);
    const dx = Math.sign(t.x - from.x), dy = Math.sign(t.y - from.y), path = [];
    let { x, y } = t;
    for (let i = 0; i < n; i++) {
      if ((!dx && !dy) || !this.grid.step(x, y, x + dx, y + dy) || this.at(x + dx, y + dy)) break;
      x += dx; y += dy;
      path.push([x, y]);
    }
    const over = this.floor.mat[key(x + dx, y + dy)] === POOL && (dx || dy) && path.length < n;
    if (over) {
      const [dice, type, why] = HAZARD[this.floor.theme] || ['1d6', 'cold', 'cold water'];
      if (path.length) { t.x = x; t.y = y; this.fx('shove', { u: t.id, path }); }
      this.fx('splash', { u: t.id, x: x + dx, y: y + dy, ty: type });
      this.#hurt(t, rollDice(this.rng, dice).total, type, from.id ? from : null, { why });
      if (!t.dead) this.#cond(t, { id: 'prone', n: 1 }, from);
      return;
    }
    if (!path.length) {
      // Slammed into something solid.
      if ((dx || dy) && !this.at(x + dx, y + dy)) this.#hurt(t, rollDice(this.rng, '1d4').total, 'blunt', null, { why: 'slammed into a wall' });
      return;
    }
    t.x = x; t.y = y;
    this.fx('shove', { u: t.id, path });
    const trap = this.#trapAt(x, y);
    if (trap) this.#springTrap(trap, t);
  }
  #deathSave(u, auto) {
    if (!u.down || !u.dsave) return 'No roll needed';
    u.dsave = false;
    u.done = true;
    const v = int(this.rng, 1, 20);
    this.fx('roll', { u: u.id, d: [v], v, m: 0, total: v, vs: 10, ok: v >= 10, why: 'Death save', crit: v === 20 });
    if (v === 20) { this.#heal(u, 1); u.done = false; this.log('sys', `${u.name} gasps awake!`); }
    else if (v >= 10) {
      if (++u.down.s >= 3) { this.#heal(u, 1); this.log('sys', `${u.name} steadies and stands.`); }
      else this.log('sys', `${u.name} holds on (${u.down.s} of 3).`);
    } else {
      u.down.f += v === 1 ? 2 : 1;
      if (u.down.f >= 3) this.#die(u); else this.log('sys', `${u.name} is slipping away (${u.down.f} of 3).`);
    }
    if (!auto) { this.flush(); this.#maybeAdvance(); }
    return null;
  }

  // ---- interacting with the dungeon ---------------------------------------------------------
  #cmdAct(u, m) {
    const s = this.s;
    if (m.k === 'dash') { if (!u.act) return 'No action left this turn'; u.act--; u.mv += u.spd; this.fx('text', { u: u.id, s: 'Dash' }); return null; }
    if (m.k === 'disengage') { if (!u.act) return 'No action left this turn'; u.act--; this.#cond(u, { id: 'disengaged', n: 1 }, u); return null; }
    if (m.k === 'door') {
      const d = this.floor.doors.find((o) => o.id === m.id);
      if (!d || s.doors[d.id]) return 'Already open';
      const st = s.props[d.id] || {};
      if (d.kind === 'secret' && !st.seen) return 'Nothing there';
      if (!d.cells.some((c) => dist(c, u) <= 1)) return 'Stand beside the door to open it';
      if (this.fighting) return 'Finish this fight first';
      if ((d.kind === 'locked' || d.kind === 'gate') && !st.free) {
        const how = DOOR_TRY[m.o];
        if (!how || (d.kind === 'gate') !== (m.o === 'lift')) return d.kind === 'gate' ? 'The gate is barred. There must be a lever' : 'It is locked';
        if (st.tried?.[m.o]?.includes(u.id)) return `${u.name} has already tried that`;
        const ok = this.check(u, ...how);
        s.props[d.id] = { ...st, ...(ok ? { free: 1 } : {}), tried: { ...st.tried, [m.o]: [...(st.tried?.[m.o] || []), u.id] } };
        if (!ok) { if (m.o === 'pick') this.log('sys', 'The lock does not budge.'); else this.#hurt(u, rollDice(this.rng, '1d4').total, 'blunt', null, { why: 'a stubborn door' }); return null; }
      }
      s.doors[d.id] = 1;
      this.grid.open(d.id);
      this.fx('door', { d: d.id });
      this.log('sys', d.kind === 'gate' ? 'The gate sinks into the floor.' : `${u.name} opens the door.`);
      for (const r of [d.a, d.b]) this.#reveal(r);
      return null;
    }
    if (m.k === 'search') return this.#search(u);
    if (m.k === 'revive') {
      const t = s.units[m.id];
      if (!t?.down) return "They don't need help";
      if (dist(u, t) > 1) return 'Stand beside them to help';
      if (!u.act) return 'No action left this turn';
      u.act--;
      this.log('act', `${u.name} pulls ${t.name} back to their feet.`);
      this.#heal(t, 1 + Math.max(0, this.mod(u, 'wis')));
      return null;
    }
    if (m.k === 'talk') {
      const t = s.units[m.id];
      if (t?.side !== 'npc' || dist(u, t) > 2) return 'Get closer to talk';
      if (t.met) return null; // the screen shows what they offer
      t.met = true;
      const lines = PEOPLE[t.who]?.lines || [];
      this.log('npc', lines.length ? lines[Math.min(s.g.floor.n, lines.length - 1)] : t.about || 'Take this. It will do you more good than me.', { who: t.name });
      if (t.gift) this.#give(u, 'potion');
      return null;
    }
    if (m.k === 'buy') {
      const t = s.units[m.id], it = Object.hasOwn(LOOT, String(m.item)) ? LOOT[m.item] : null;
      if (t?.side !== 'npc' || !it || !(t.shop?.[m.item] > 0)) return 'That is sold out';
      if (dist(u, t) > 2) return 'Get closer to trade';
      if (this.fighting) return 'Finish this fight first';
      if (s.g.gold < it.cost) return 'Not enough gold';
      s.g.gold -= it.cost;
      t.shop[m.item]--;
      this.#give(u, m.item);
      return null;
    }
    if (m.k === 'use' && s.units[m.id]?.side === 'npc') {
      const t = s.units[m.id];
      if (dist(u, t) > 2) return 'Get closer to talk';
      return this.#encounter(u, t, t, m.o);
    }
    const p = this.floor.props.find((o) => o.id === m.id);
    if (!p || !s.rooms[p.room] || s.props[p.id]?.gone) return 'Nothing there';
    if (m.k === 'shoot' && p.type === 'powder') {
      if (!u.act) return 'No action left this turn';
      if (propDist(p, u) > 8 || !this.grid.los(u, p)) return 'Out of range or out of sight';
      u.act--;
      this.log('act', `${u.name} sets light to the powder keg.`);
      this.fx('proj', { u: u.id, at: { x: p.x, y: p.y }, ty: 'fire' });
      this.#blow(p, u);
      return null;
    }
    if (propDist(p, u) > 1) return 'Get closer';
    if (m.k === 'use') {
      const st = (s.props[p.id] ||= {}), r = this.#encounter(u, p, st, m.o);
      if (!Object.keys(st).length) delete s.props[p.id];
      return r;
    }
    if (m.k === 'lever' && p.type === 'lever') {
      if (s.props[p.id]?.used) return 'It is already down';
      s.props[p.id] = { used: 1 };
      s.props[p.door] = { ...s.props[p.door], free: 1 };
      this.fx('lever', { o: p.id });
      this.log('sys', `${u.name} hauls the lever down. Somewhere below, iron grinds against iron.`);
      return null;
    }
    if (m.k === 'break' && ['barrel', 'crate'].includes(p.type)) {
      if (this.fighting && !u.act) return 'No action left this turn';
      if (this.fighting) u.act--;
      s.props[p.id] = { gone: 1 };
      this.grid.removeProp(p);
      this.fx('smash', { o: p.id });
      const v = this.rng();
      if (v < 0.12) this.#give(u, 'potion'); else if (v < 0.5) this.#gold(int(this.rng, 2, 9)); else if (v < 0.58 && !this.fighting && !s.g.floor.town) { this.log('sys', 'Something was living in there.'); this.#spawn('rat', p); } else this.log('sys', 'Staves and dust.');
      return null;
    }
    const st = s.props[p.id] || {};
    if (m.k === 'chest' && p.type === 'chest') {
      if (st.open) return 'Already emptied';
      if (p.mimic) {
        s.props[p.id] = { gone: 1 };
        this.grid.removeProp(p);
        this.fx('mimic', { o: p.id });
        this.log('sys', 'The chest opens itself. It has a great many teeth.');
        this.#spawn('mimic', p).name = 'Mimic';
        return null;
      }
      s.props[p.id] = { ...st, open: 1 };
      this.fx('chest', { o: p.id });
      this.#loot(u);
      return null;
    }
    if (m.k === 'shrine' && p.type === 'shrine') {
      if (st.used) return 'The shrine has gone quiet';
      if (this.fighting) return 'Finish this fight first';
      s.props[p.id] = { ...st, used: 1 };
      this.log('sys', `${u.name} kneels at the shrine. Warmth passes through the party.`);
      for (const h of this.heroes) { if (h.dead) { h.dead = false; h.down = { s: 0, f: 0 }; Object.assign(h, this.#spotNear(u) || {}); } this.#heal(h, Math.ceil(h.max / 2)); }
      return null;
    }
    if (m.k === 'disarm' && p.type === 'trap') {
      if (st.gone) return 'Already dealt with';
      if (!u.act) return 'No action left this turn';
      u.act--;
      if (this.check(u, 'dex', 12, 'Disarm the trap')) { s.props[p.id] = { seen: 1, gone: 1 }; this.log('sys', `${u.name} disarms the trap.`); } else this.#springTrap(p, u);
      return null;
    }
    return 'Nothing to do there';
  }
  // One option on an encounter card. `st` is where its progress is kept.
  #encounter(u, o, st, id) {
    if (this.fighting) return 'Finish this fight first';
    const s = this.s, card = cardFor(o, st, u, s.g.gold), x = card?.opts.find((q) => q.id === id);
    if (!x) return 'Nothing to do there';
    if (x.off) return x.off;
    if (x.gold) s.g.gold -= x.gold;
    if (x.once) ((st.tried ||= {})[id] ||= []).push(u.id);
    const ok = !x.check || this.check(u, x.check[0], x.check[1], x.n), outs = ok ? x.ok : x.bad;
    if (ok ? x.end : x.endbad) st.done = 1;
    let v = this.rng() * outs.reduce((t, q) => t + q[0], 0);
    const [, say, effects] = outs.find((q) => (v -= q[0]) < 0) || outs[0];
    this.log(o.who ? 'npc' : 'dm', say, o.who ? { who: o.name } : {});
    this.fx('card', { o: o.id, ok: ok ? 1 : 0, say });
    for (const e of effects) this.#boon(u, o, ...e);
    return null;
  }
  #boon(u, o, k, a, b, c) {
    const all = (who) => (who === 'all' ? this.heroes.filter((h) => !h.dead) : [u]);
    if (k === 'gold') this.#gold(int(this.rng, a, b));
    else if (k === 'item') this.#give(u, a || pick(this.rng, ['potion', 'potion', 'firebomb', 'scrollice']));
    else if (k === 'relic') this.#give(u, a || pick(this.rng, ['keenedge', 'wardring', 'heartstone', 'boots']));
    else if (k === 'heal') for (const h of all(b)) this.#heal(h, Math.ceil(h.max * a));
    else if (k === 'hurt') this.#hurt(u, Math.min(rollDice(this.rng, a).total, Math.max(1, u.hp - 1)), b, null, { why: 'a bad idea' }); // curiosity stings, but does not kill
    else if (k === 'cond') for (const h of all(c)) this.#cond(h, { id: a, n: b }, null);
    else if (k === 'shield') for (const h of all(b)) { h.tmp = Math.max(h.tmp, a); this.fx('text', { u: h.id, s: `+${a} shield` }); }
    else if (k === 'rests') { this.s.g.rests++; this.log('sys', 'The party can rest here one more time.'); } else if (k === 'spawn') for (let i = 0; i < b; i++) { const at = this.#spotNear(o, 3); if (at) this.#spawn(a, at); } else if (k === 'secrets') {
      const d = this.floor.doors.find((q) => q.kind === 'secret' && !this.s.props[q.id]?.seen);
      if (d && this.s.rooms[d.a]) this.#uncover(d); else if (d) { this.s.props[d.id] = { ...this.s.props[d.id], seen: 1 }; this.log('sys', `There is a hidden door near ${this.s.plan?.rooms?.[d.a]?.name || 'another room'}. You will know it when you see it.`); }
      for (const p of this.floor.props) if (p.type === 'trap' && !this.s.props[p.id]) this.s.props[p.id] = { seen: 1 };
    }
  }
  #gold(n) { this.s.g.gold += n; this.log('loot', `The party gains ${n} gold.`); }
  #search(u) {
    const rid = this.roomOf(u), r = this.floor.rooms[rid], st = this.s.rooms[rid];
    if (this.s.g.floor.town) return 'Harrow has nothing to hide. Officially';
    if (st.looked?.includes(u.id)) return `${u.name} has already searched here`;
    if (this.fighting) { if (!u.act) return 'No action left this turn'; u.act--; }
    (st.looked ||= []).push(u.id);
    if (!this.check(u, 'wis', 12, 'Search the room')) { this.log('dm', 'Dust, shadows, and a growing sense of being watched.'); return null; }
    let any = false;
    for (const d of this.floor.doors) if (d.kind === 'secret' && (d.a === rid || d.b === rid) && !this.s.props[d.id]?.seen) { this.#uncover(d, u); any = true; }
    for (const p of this.floor.props) if (p.room === rid && !this.s.props[p.id] && (p.type === 'trap' || p.mimic)) { this.s.props[p.id] = { seen: 1 }; any = true; this.log('sys', p.mimic ? 'That chest is breathing.' : `${u.name} spots a trap.`); }
    if (r.stash && !st.found) { st.found = 1; any = true; this.log('dm', 'A loose stone, and a hollow behind it.'); if (this.rng() < 0.35) this.#give(u, 'potion'); else this.#gold(int(this.rng, 6, 18)); }
    if (!any) this.log('dm', 'Nothing is hidden here. You would swear to it.');
    return null;
  }
  // A powder keg goes up, and takes its neighbours with it.
  #blow(p, by) {
    if (this.s.props[p.id]?.gone) return;
    this.s.props[p.id] = { gone: 1 };
    this.grid.removeProp(p);
    this.fx('smash', { o: p.id });
    this.fx('burst', { x: p.x, y: p.y, r: 1, ty: 'fire' });
    const dmg = rollDice(this.rng, '3d6').total + 2 * (Math.max(1, this.s.g.floor.n) - 1);
    for (const t of this.units.filter((o) => !o.dead && o.side !== 'npc' && dist(o, p) <= 1)) {
      const ok = this.#save(t, 'dex', 13, 'Blast');
      this.#hurt(t, ok ? Math.floor(dmg / 2) : dmg, 'fire', by, { why: 'the blast' });
      if (!ok && !t.dead && !t.down) this.#cond(t, { id: 'burning', n: 2 }, by);
    }
    for (const q of this.floor.props) if (q.type === 'powder' && q !== p && dist(q, p) <= 1) this.#blow(q, by);
  }
  #give(u, id) {
    const it = LOOT[id];
    if (it.use) u.items[id] = (u.items[id] || 0) + 1;
    else {
      u.relics.push(id);
      if (id === 'boots') u.spd++;
      if (id === 'heartstone') { const m = this.#maxHp(u); u.hp += m - u.max; u.max = m; }
    }
    this.fx('loot', { u: u.id, id });
    this.log('loot', `${u.name} takes ${it.n.toLowerCase()}${it.text ? ` (${it.text})` : ''}.`);
  }
  #loot(u) {
    const n = int(this.rng, 6, 20) * Math.max(1, this.s.g.floor.n);
    this.s.g.gold += n;
    this.log('loot', `The chest holds ${n} gold.`);
    const bag = Object.entries(LOOT).flatMap(([k, v]) => Array(v.w).fill(k));
    const rolls = this.heroes.length >= 5 ? 2 : 1;
    for (let i = 0; i < rolls; i++) {
      // Spread the good things around: extra finds go to whoever has the least.
      const who = i ? [...this.up].sort((a, b) => a.relics.length - b.relics.length)[0] : u;
      this.#give(who, pick(this.rng, bag));
    }
  }
  #rest() {
    const g = this.s.g;
    if (this.fighting || this.foes.length) return 'Not while there are foes about';
    if (g.rests <= 0) return 'No safe place left to rest on this floor';
    g.rests--;
    for (const h of this.heroes) {
      if (h.dead) { h.dead = false; h.down = null; h.hp = 0; const s = this.#spotNear(this.up[0]); if (s) Object.assign(h, s); this.log('sys', `${h.name} stirs. Not dead after all.`); }
      h.down = null; h.dsave = false;
      h.uses = {};
      h.cond = [];
      h.hp = Math.min(h.max, h.hp + Math.ceil(h.max * 0.6));
      this.#refresh(h);
      this.fx('heal', { u: h.id, n: Math.ceil(h.max * 0.6), hp: h.hp });
    }
    this.fx('rest', {});
    this.log('sys', 'The party rests. Wounds close and abilities return.');
    this.flush();
    return null;
  }
  // Called by the host once the next floor is designed.
  get canDescend() { return this.s.g.phase === 'play' && !this.fighting && !!(this.s.g.exit || this.s.g.floor.town); }
  finish() {
    this.s.g.phase = 'over';
    this.s.g.won = true;
    this.beat = { k: 'win' };
    this.fx('win', {});
    this.log('sys', 'Out into the cold morning, alive.');
  }

  // ---- foes ---------------------------------------------------------------------------------
  #foeTurn(f) {
    if (f.dead) return;
    const m = BOSSES[f.kind] || MONSTERS[f.kind];
    f.mv = f.spd;
    f.react = 1;
    this.#tick(f, false);
    this.#tickStart(f);
    if (f.dead) return;
    const lost = ['stunned', 'asleep'].find((c) => this.has(f, c));
    if (lost) { this.fx('text', { u: f.id, s: CONDITIONS[lost].n }); this.#tick(f, true); return; }
    if (this.has(f, 'prone')) { f.mv = Math.floor(f.mv / 2); this.#uncond(f, 'prone'); }
    if (this.has(f, 'restrained')) f.mv = 0;
    if (f.boss) this.#bossSpecial(f, m);
    if (this.up.length) {
      const swings = f.boss ? 1 + Math.floor(this.heroes.length / 3) : 1;
      for (let i = 0; i < swings && this.up.length && !f.dead; i++) this.#foeAct(f, m, i);
    }
    if (!f.dead) this.#tick(f, true);
  }
  #bossSpecial(f, m) {
    const g = this.s.g;
    if (g.tele && g.tele.by === f.id) {
      const t = m.tele, cells = g.tele.cells;
      g.tele = null;
      this.fx('strike', { u: f.id, cells, ty: t.type, n: t.n });
      this.log('foe', `${t.n}!`, { who: f.name });
      const base = rollDice(this.rng, t.dmg).total + f.plus * 3;
      for (const h of this.up.filter((o) => cells.some(([x, y]) => x === o.x && y === o.y))) {
        const ok = this.#save(h, t.save, 13 + f.hitUp, t.n);
        this.#hurt(h, ok ? Math.floor(base / 2) : base, t.type, f);
        if (!ok && t.cond && !h.down && !h.dead) this.#cond(h, t.cond, f);
      }
      f.cd = 2;
      this.flush();
      return;
    }
    if (--f.cd <= 0) {
      const mark = [...this.up].sort((a, b) => this.up.filter((o) => dist(o, b) <= 2).length - this.up.filter((o) => dist(o, a) <= 2).length)[0];
      if (mark) {
        const spots = [mark];
        if (this.heroes.length >= 5) { const far = this.up.find((o) => dist(o, mark) > 3); if (far) spots.push(far); }
        const cells = new Map();
        for (const s of spots) for (const c of areaCells(this.grid, { at: 'tile', area: { s: 'burst', r: m.tele.r } }, f, s)) cells.set(key(c.x, c.y), [c.x, c.y]);
        g.tele = { by: f.id, n: m.tele.n, cells: [...cells.values()] };
        this.fx('warn', { u: f.id, n: m.tele.n });
        this.log('foe', `${f.name} gathers power. The marked tiles are not safe.`);
      }
    }
    if (f.hp < f.max / 2 && !f.called) {
      f.called = 1;
      const k = 1 + Math.floor(this.heroes.length / 3);
      this.log('foe', `${f.name} calls for help.`);
      this.beat = { k: 'half', a: f.name };
      for (let i = 0; i < k; i++) {
        const spot = this.#spotNear(f, 4);
        if (!spot) break;
        const a = this.#spawn(m.summon, spot);
        const t = g.turn, grp = t.order.find((o) => o.includes(f.id));
        if (t.order.length > 2) t.order.splice(t.order.indexOf(grp) + 1, 0, [a.id]); else grp.push(a.id);
      }
      this.flush();
    }
  }
  #foeAct(f, m, i) {
    let targets = this.up.filter((h) => !this.has(h, 'hidden'));
    if (!targets.length) return;
    const range = m.rng || 1;
    // Prefer someone close and hurt; bosses spread their swings around.
    const score = (h) => dist(f, h) + (h.hp / h.max) * 2 + this.rng() * 1.5 + (f.boss && f.lastHit === h.id ? 3 : 0);
    targets = targets.map((h) => ({ h, s: score(h) })).sort((a, b) => a.s - b.s).map((o) => o.h);
    const inReach = (p, h) => dist(p, h) <= range && this.grid.los(p, h);
    if (m.web && !f.webbed && !i) {
      const t = targets.find((h) => dist(f, h) > 1 && dist(f, h) <= 6 && this.grid.los(f, h));
      if (t) {
        f.webbed = 1;
        this.fx('proj', { u: f.id, to: t.id, ty: 'web' });
        this.log('act', `${f.name} spits a web at ${t.name}.`);
        if (!this.#save(t, 'dex', 12, 'Web')) this.#cond(t, { id: 'restrained', n: 1 }, f);
        return;
      }
    }
    const spots = [...this.reachFor(f, f.mv).values()].filter((n) => !n.d || !this.at(n.x, n.y));
    let best = null;
    for (const [rank, h] of targets.entries()) {
      for (const n of spots) {
        if (!inReach(n, h)) continue;
        const crowd = range > 1 ? this.up.filter((o) => dist(o, n) <= 1).length * 4 - Math.min(dist(n, h), range) * 0.3 : 0;
        const c = rank * 1.5 + n.d * 0.4 + crowd;
        if (!best || c < best.c) best = { c, n, h };
      }
    }
    if (!best) {
      // Nobody in reach: close in as far as movement allows.
      const wide = this.grid.reach(f, 400, (x, y) => { const o = this.at(x, y); return !o || o.side === 'foe' || o.side === 'npc'; });
      const goal = targets.map((h) => [...wide.values()].filter((n) => dist(n, h) <= 1).sort((a, b) => a.d - b.d)[0]).filter(Boolean).sort((a, b) => a.d - b.d)[0];
      if (!goal || !f.mv) return;
      let path = pathTo(goal).slice(0, f.mv);
      while (path.length && this.at(path.at(-1).x, path.at(-1).y)) path.pop();
      if (path.length) this.#walk(f, path);
      return;
    }
    if (best.n.d) this.#walk(f, pathTo(best.n));
    if (f.dead || !inReach(f, best.h) || best.h.down) return;
    f.lastHit = best.h.id;
    this.#attack(f, best.h, this.#foeStrike(f, m));
  }

  // ---- hooks for the dungeon master ---------------------------------------------------------
  // A skill check that shows its roll. Used for traps and for the DM's rulings.
  check(u, stat, dc, why) {
    const roll = this.#d20(u, 0);
    const main = CLASSES[u.cls]?.saves.includes(stat) || CLASSES[u.cls]?.main === stat;
    const m = this.mod(u, stat) + (main ? u.pb : 0) + (u.anc === 'human' ? 1 : 0) + this.#boost(u);
    const ok = roll.v === 20 || (roll.v !== 1 && roll.v + m >= dc);
    this.fx('roll', { u: u.id, d: roll.d, v: roll.v, m, total: roll.v + m, vs: dc, ok, crit: roll.v === 20, why: why || STAT_NAMES[stat] });
    this.log('roll', `${u.name} rolls ${STAT_NAMES[stat]}: ${roll.v + m} vs ${dc}, ${ok ? 'success' : 'failure'}.`);
    return ok;
  }
  // A player tries something the rules don't list. Marks the hero busy while the DM thinks.
  beginTry(pid, m) {
    const u = this.s.units[m.u], me = this.s.players[pid];
    const text = clean(m.text, 300);
    if (this.s.g.phase !== 'play' || !me) return 'The adventure has not started';
    if (!u || u.side !== 'hero' || u.owner !== pid) return 'Choose a hero';
    if (!text) return 'Say what you want to try';
    if (u.dead || u.down) return `${u.name} can't act right now`;
    if (!this.active(u) || u.done) return 'Not your turn yet';
    if (u.busy) return 'The dungeon master is still deciding';
    if (this.fighting && !u.act) return 'Improvising takes your action, and it is spent';
    u.busy = 'think';
    this.log('try', text, { who: u.name, u: u.id });
    return null;
  }
  // The DM has answered. If a check is needed the player rolls it themselves.
  ruleTry(uid, r) {
    const u = this.s.units[uid];
    if (!u || u.busy !== 'think') return;
    if (r.say) this.log('dm', r.say);
    if (u.down || u.dead) { u.busy = false; return this.#maybeAdvance(); }
    if (this.fighting && r.cost !== 'free' && u.act) u.act--;
    if (r.check) {
      u.busy = 'roll';
      u.ask = { stat: r.check.stat, dc: r.check.dc, why: clean(r.check.why, 60) };
      (this.pending ||= {})[uid] = r;
    } else { u.busy = false; this.#applyAll(u, r.success); this.#after(); }
  }
  rollTry(pid, uid) {
    const u = this.s.units[uid], r = this.pending?.[uid];
    if (!u || u.busy !== 'roll' || (u.owner !== pid && !this.s.players[pid]?.host)) return 'No roll needed';
    const { stat, dc, why } = u.ask;
    u.busy = false;
    delete u.ask;
    if (!r) return null;
    delete this.pending[uid];
    const out = this.check(u, stat, dc, why) ? r.success : r.failure;
    this.#applyAll(u, out);
    this.#after();
    return null;
  }
  cancelTry(uid, why) {
    const u = this.s.units[uid];
    if (!u?.busy) return;
    u.busy = false;
    delete u.ask;
    this.log('sys', why);
    this.#maybeAdvance();
  }
  #applyAll(u, out) {
    if (!out) return;
    if (out.say) this.log('dm', out.say);
    for (const e of out.effects || []) this.#effect(u, e);
  }
  // Every effect the DM can cause goes through the same rules as everything else.
  #effect(u, e) {
    const t = this.s.units[e.who];
    switch (e.do) {
      case 'damage': if (t && !t.dead) this.#hurt(t, rollDice(this.rng, e.dice).total, e.type, u); break;
      case 'heal': if (t?.side === 'hero') this.#heal(t, rollDice(this.rng, e.dice).total); break;
      case 'condition': if (t && t.side !== 'npc') this.#cond(t, { id: e.id, n: e.rounds }, u); break;
      case 'push': if (t && t !== u && t.side !== 'npc' && !t.dead) this.#push(t, u, e.tiles); break;
      case 'item': this.#give(u, e.item); break;
      case 'gold': this.s.g.gold += e.amount; this.log('loot', `The party gains ${e.amount} gold.`); break;
      case 'flee': if (t?.side === 'foe' && !t.boss) { t.dead = true; this.fx('flee', { u: t.id }); this.log('sys', `${t.name} runs for it.`); delete this.s.units[t.id]; } break;
      case 'smash': {
        const p = this.floor.props.find((o) => o.id === e.prop);
        if (p && this.s.rooms[p.room] && !p.soft && !['chest', 'shrine', 'lever', 'stairs', 'exit', 'fountain', 'forge'].includes(p.type)) { this.s.props[p.id] = { gone: 1 }; this.grid.removeProp(p); this.fx('smash', { o: p.id }); }
        break;
      }
      case 'reveal':
        for (const d of this.floor.doors) if (d.kind === 'secret' && this.s.rooms[d.a] && !this.s.props[d.id]?.seen && d.a === this.roomOf(u)) this.#uncover(d, u);
        for (const p of this.floor.props) if (p.type === 'trap' && this.s.rooms[p.room] && !this.s.props[p.id]) this.s.props[p.id] = { seen: 1 };
        this.fx('text', { u: u.id, s: 'Traps revealed' });
        break;
    }
  }
}
