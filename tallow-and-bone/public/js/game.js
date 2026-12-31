// The table as one player sees it: plays the host's items back in order, turns clicks into
// commands, and puts the dice in the player's hand.
import { ABILITIES, CLASSES, ANCESTRIES, CONDITIONS, MONSTERS, BOSSES, LOOT, STAT_NAMES, FLOORS, abilitiesOf } from './data.js';
import { areaCells, pathTo, key, propDist, cellsOf } from './map.js';
import { attackEdge, hitBonus } from './engine.js';
import { parseDice, dist } from './util.js';
import { TYPE_COLORS, wx, wz } from './board.js';
import { Cards, MiniMap, bonus } from './cards.js';
import { ENCOUNTERS } from './encounters.js';
import { $, h, fill, icon, iconFor, play, settings } from './ui.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const signed = (n) => (n < 0 ? `− ${-n}` : `+ ${n}`);
const AVOID = ['trap'];
export const COST = { a: 'Action', b: 'Bonus', f: 'Free' };

export class Game {
  // send(command) · onPhase(g) is called when the table moves between lobby, play and the end
  constructor({ board, send, changed }) {
    Object.assign(this, { board, changed });
    // While an action plays out the hero waits for its outcome, so a second click can't misfire.
    this.send = (m) => { if (['use', 'act', 'end', 'roll', 'dsave'].includes(m.c)) this.sent = { u: m.u, till: Date.now() + 12000 }; send(m); };
    this.reset();
    this.queue = [];
    this.locks = new Map();
    this.pid = null;
    this.sel = null;      // the hero I am playing right now
    this.aim = null;      // the ability being aimed
    this.dice = null;     // dice in my hand, or thrown and waiting for the host's result
    this.hover = null;
    this.seen = 0;
    this.cards = new Cards(this);
    this.map = new MiniMap(this);
    this.#input();
    this.#hud();
  }
  reset() { this.s = { g: null, p: {}, u: {}, r: {}, d: {}, o: {}, l: {} }; }
  get g() { return this.s.g; }
  get units() { return Object.values(this.s.u); }
  get heroes() { return this.units.filter((u) => u.side === 'hero'); }
  get mine() { return this.heroes.filter((u) => u.owner === this.pid || (this.me?.host && !this.s.p[u.owner]?.on)); }
  get me() { return this.s.p[this.pid]; }
  get hero() { return this.s.u[this.sel]; }
  get playing() { return this.g?.phase === 'play'; }
  get fighting() { return this.g?.turn.mode === 'fight'; }
  active(u) { const t = this.g.turn; return this.playing && (t.mode === 'explore' || (t.order[t.idx] || []).includes(u.id)); }
  ready(u = this.hero) { return !!u && !(this.sent?.u === u.id && this.sent.till > Date.now()) && this.active(u) && !u.done && !u.down && !u.dead && !u.busy; }

  // ---- playing back what happened -------------------------------------------------------------
  take(items) { this.queue.push(...items); this.#run(); }
  async #run() {
    if (this.running) return;
    this.running = true;
    while (this.queue.length) {
      const n = this.queue.length;
      this.board.rush = n > 60 ? 4 : n > 24 ? 1.8 : 1;
      const it = this.queue.shift();
      try {
        if (it.snap) this.#snap(it.snap);
        else if (!this.g) continue; // nothing makes sense before the first snapshot
        else if (it.p) this.#patch(it.p);
        else if (it.f && n < 160 && document.visibilityState === 'visible') await this.#show(it.f);
        else if (it.f) this.#skip(it.f);
      } catch (e) { console.error('playback', e); }
    }
    this.running = false;
    this.sent = null; // everything the host has said has been shown
    this.refresh();
  }
  #snap(docs) {
    this.reset();
    this.sent = null;
    this.locks.clear();
    this.dropDice();
    this.#store(docs);
    this.seen = Math.max(0, ...Object.keys(this.s.l).map(Number));
    this.#build();
    this.#chronicle(true);
    this.changed(true);
    this.refresh();
    if (this.playing) this.frame(true);
  }
  #store(docs) {
    for (const [k, v] of Object.entries(docs)) {
      if (k === 'g') { this.s.g = v; continue; }
      const t = this.s[k[0]], id = k.slice(2);
      if (v === null) delete t[id]; else t[id] = v;
    }
  }
  #patch(docs) {
    const phase = this.g?.phase, run = this.g?.floor?.run;
    this.#store(docs);
    const newFloor = this.playing && this.g.floor?.run !== run;
    if (newFloor) this.#build();
    if (this.board.f && !this.lobby) {
      for (const [k, v] of Object.entries(docs)) {
        const id = k.slice(2);
        if (k[0] === 'u' && k[1] === ':') {
          if (!v) { if (!this.locks.has(id)) this.board.removeUnit(id); } else if (!this.board.units.has(id)) { if (!v.dead) { this.board.addUnit(v, { live: true }); if (v.side === 'foe') play('step'); } } else this.board.syncUnit(v);
        } else if (k[0] === 'o' && v) this.board.setProp(id, v, true);
        else if (k[0] === 'r' && v) this.board.reveal(+id, true);
      }
      this.board.marks.tele.set(this.g.tele?.cells || []);
    }
    if (docs.g?.hook?.theme && this.warm !== docs.g.hook.title) { this.warm = docs.g.hook.title; this.board.warm(docs.g.hook.theme, 2); } // sculpt the next place while they shop
    if (Object.keys(docs).some((k) => k[0] === 'l')) this.#chronicle();
    if (this.g.phase !== phase || this.g.phase === 'lobby') this.changed(false);
    this.refresh();
  }
  #build() {
    if (!this.playing && this.g?.phase !== 'over') return;
    if (!this.g.floor) return;
    this.lobby = false;
    this.cards.close();
    this.board.setFloor(this.g.floor.seed, this.g.floor.theme);
    for (const id of Object.keys(this.s.d)) this.board.grid.open(id);
    for (const id of Object.keys(this.s.r)) this.board.reveal(+id, false);
    for (const [id, o] of Object.entries(this.s.o)) this.board.setProp(id, o, false);
    for (const u of this.units) if (!u.dead) this.board.addUnit(u);
    this.board.marks.tele.set(this.g.tele?.cells || []);
    const h0 = this.mine[0] || this.heroes[0];
    if (h0) this.board.snapView({ yaw: 0, pitch: 0.95, d: this.board.w < this.board.h ? 17 : 15.5 });
    this.frame(true);
  }
  // Too far behind to animate: jump to the result.
  #skip(f) { if (f.t === 'door') this.board.openDoor(f.d, false); else if (f.t === 'reveal') this.board.reveal(f.r, false); else if (f.t === 'die' || f.t === 'flee') this.board.removeUnit(f.u); }

  frame(now) {
    const u = this.hero || this.mine[0] || this.heroes[0];
    if (!u || u.x < 0) return;
    if (now) this.board.snapView({ x: wx(u.x), z: wz(u.y) }); else this.board.focus(u.x, u.y);
  }
  // Move the camera only when what is happening is out of sight.
  #keep(id, low = 0) {
    const p = this.board.unitAt(id, 0.3), o = this.board.units.get(id), b = this.board;
    if (!p || this.dragging) return;
    const i = b.in, w = b.w - i.l - i.r, hh = b.h - i.t - i.b - low;
    if (p.x < i.l + w * 0.12 || p.x > i.l + w * 0.88 || p.y < i.t + hh * 0.14 || p.y > i.t + hh * 0.86) b.focus(o.x, o.y);
  }
  // Step back far enough to see my hero and the foes in play. Never zooms in on its own.
  #frameFight() {
    const b = this.board, u = this.hero || this.heroes[0], foes = this.units.filter((x) => x.side === 'foe');
    if (!u || !foes.length || !b.f) return;
    const close = foes.filter((x) => dist(x, u) <= 11), all = [u, ...(close.length ? close : foes.slice(0, 1))];
    const xs = all.map((o) => o.x), ys = all.map((o) => o.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    b.focus((x0 + x1) / 2, (y0 + y1) / 2 + 0.6);
    // The camera sees 0.69 tiles across the whole height of the screen for each unit it steps back.
    const need = Math.max((x1 - x0 + 2.6) / (b.w - b.in.l - b.in.r), ((y1 - y0 + 2.6) * 0.85) / (b.h - b.in.t - b.in.b)) * (b.h / 0.69);
    b.look({ d: Math.min(28, Math.max(Math.min(b.goal.d, 17), need)) });
  }
  async #free(...ids) { for (const id of ids) if (id && this.locks.has(id)) await this.locks.get(id); }
  async #settle() { await Promise.all([...this.locks.values()]); }
  #lock(id, p) { const q = p.finally(() => { if (this.locks.get(id) === q) { this.locks.delete(id); const u = this.s.u[id]; if (u) this.board.syncUnit(u); else this.board.removeUnit(id); } }); this.locks.set(id, q); return q; }
  name(id) { return this.s.u[id]?.name || 'Someone'; }
  #isMine(id) { const u = this.s.u[id]; return !!u && this.mine.includes(u); }

  async #show(f) {
    const b = this.board, u = this.s.u[f.u], pace = b.rush > 1 ? 0.45 : 1;
    await this.#free(f.u, f.to);
    switch (f.t) {
      case 'floor': this.#titleCard(); play('tiles'); await wait(500); break;
      case 'reveal': b.reveal(f.r, true); play('tiles'); { const r = b.f.rooms[f.r]; if (!this.fighting) b.focus(lerp(this.hero?.x ?? r.cx, r.cx, 0.6), lerp(this.hero?.y ?? r.cy, r.cy, 0.6)); } await wait(900 * pace); break;
      case 'door': b.openDoor(f.d, true); play('door'); await wait(420); break;
      case 'fight': await this.#settle(); this.#frameFight(); this.banner('Roll for initiative', 'fight'); play('fight'); await wait(1100); break;
      case 'turn': {
        await this.#settle();
        await wait(260 * pace);
        const who = f.u && this.s.u[f.u];
        if (f.side === 'foes') { if (!who) this.banner("The dungeon's turn", 'foes'); } else {
          const me = who ? this.#isMine(who.id) : this.mine.some((x) => !x.dead);
          this.banner(who ? (me ? `${who.name}, you're up` : `${who.name}'s turn`) : 'Your turn', 'heroes');
          if (me) { play('turn'); if (who) this.sel = who.id; this.#frameFight(); }
        }
        await wait(f.side === 'foes' ? 500 * pace : 200);
        break;
      }
      case 'move': {
        if (!b.units.has(f.u)) break;
        const slow = f.path.length <= 8 ? 165 : 1300 / f.path.length;
        if (f.u === this.sel || !this.#isMine(f.u)) { const [x, y] = f.path.at(-1); if (f.u === this.sel) b.focus(x, y); else if (u?.side === 'foe') this.#keep(f.u); }
        const steps = setInterval(() => play('step'), slow / (b.rush || 1));
        this.#lock(f.u, b.walk(f.u, f.path, slow).finally(() => clearInterval(steps)));
        break;
      }
      case 'shove': play('miss'); this.#lock(f.u, b.slide(f.u, f.path)); break;
      case 'blink': play('magic'); await b.blink(f.u, f.x, f.y); break;
      case 'cast': {
        const ab = ABILITIES[f.ab];
        this.#keep(f.u);
        if (ab.kind === 'attack' && !ab.area) break;
        // A thrown spell waits for its damage dice, which come next.
        if (ab.kind === 'save' || ab.kind === 'auto' || ab.area) {
          const next = this.queue.find((q) => q.f && q.f.t === 'dice');
          if ((ab.dmg || ab.heal) && ab.kind !== 'attack' && next && next.f.u === f.u) { this.queue.splice(this.queue.indexOf(next), 1); await this.#show(next.f); }
          const to = f.to ? this.s.u[f.to] : { x: f.x, y: f.y };
          if (to && dist(u, to) > 0) { play(ab.type === 'pierce' ? 'bow' : 'magic'); b.face(f.u, to); if (ab.kind !== 'attack' && ab.at !== 'dir') await b.shoot(f.u, f.to || to, ab.type || 'heal'); }
          if (f.cells && ab.kind !== 'attack') { play(ab.kind === 'heal' ? 'heal' : ab.kind === 'buff' ? 'magic' : 'boom'); await Promise.race([b.blast(f.cells, ab.kind === 'heal' || ab.kind === 'buff' ? 'heal' : ab.type || 'poison'), wait(330)]); }
        } else if (ab.kind === 'buff') { play('magic'); b.jolt(f.to || f.u, '#ffe08a'); }
        break;
      }
      case 'dice': await this.#damageDice(f, pace); break;
      case 'roll': await this.#roll(f, u, pace); break;
      case 'save': {
        const big = u?.side === 'hero';
        if (big) { this.#smallDie(f.u, 20, [f.v], 0, u.color); await wait(620 * pace); }
        this.float(f.u, `${STAT_NAMES[f.stat]} ${f.total} vs ${f.vs}`, f.ok ? 'good' : 'bad');
        await wait(big ? 380 * pace : 90);
        break;
      }
      case 'hit': {
        play(f.crit ? 'crit' : 'hit');
        this.float(f.u, String(f.n), f.crit ? 'crit' : 'dmg', TYPE_COLORS[f.ty]);
        b.setHp(f.u, f.hp);
        if (u) { u.hp = f.hp; this.refresh(); }
        b.jolt(f.u, TYPE_COLORS[f.ty] || '#fff');
        await wait(330 * pace);
        break;
      }
      case 'miss': play('miss'); this.float(f.u, f.s, 'dim'); await wait(300 * pace); break;
      case 'heal': play('heal'); this.float(f.u, `+${f.n}`, 'heal'); b.setHp(f.u, f.hp); if (u) b.spray(b.units.get(f.u)?.g.position.x || 0, 0.5, b.units.get(f.u)?.g.position.z || 0, '#8dffb0', 16, 1.8); await wait(300 * pace); break;
      case 'text': this.float(f.u, f.s, f.bad ? 'bad' : 'good'); await wait(200 * pace); break;
      case 'die': play('down'); this.#lock(f.u, b.die(f.u)); await wait(280 * pace); break;
      case 'flee': this.float(f.u, 'Flees', 'dim'); await b.die(f.u, true); break;
      case 'down': play('down'); this.float(f.u, 'Down!', 'bad'); if (u) b.syncUnit({ ...u, down: { s: 0, f: 0 }, hp: 0 }); await wait(500 * pace); break;
      case 'chest': b.setProp(f.o, { open: 1 }, true); play('loot'); await wait(420); break;
      case 'loot': play('loot'); this.float(f.u, LOOT[f.id].n, 'loot'); await wait(420 * pace); break;
      case 'trap': b.spray(wx(f.x), 0.2, wz(f.y), '#ffdf9a', 26, 3); play('crit'); this.float(f.u, 'Trap!', 'bad'); await wait(420); break;
      case 'smash': b.setProp(f.o, { gone: 1 }, true); play('hit'); await wait(260); break;
      case 'burst': play('boom'); await Promise.race([b.blast(this.#ring(f.x, f.y, f.r), f.ty), wait(260)]); break;
      case 'proj': { const to = f.at || this.s.u[f.to]; play('bow'); this.#keep(f.u); if (to) b.face(f.u, to); await b.shoot(f.u, f.at || f.to, f.ty); break; }
      case 'key': b.setProp(f.o, { gone: 1 }, true); play('loot'); this.float(f.u, 'Iron key', 'loot'); await wait(420 * pace); break;
      case 'secret': { const d = b.f.doors.find((x) => x.id === f.d); b.setDoor(f.d, { seen: 1 }, true); play('door'); this.toast('A hidden door'); if (d && !this.fighting && b.doors.has(f.d)) b.focus(d.cells[0].x, d.cells[0].y); await wait(700 * pace); break; }
      case 'lever': b.setProp(f.o, { used: 1 }, true); play('door'); this.toast('Somewhere, a gate comes loose'); await wait(600 * pace); break;
      case 'card': play(f.ok ? 'loot' : 'miss'); this.cards.tell(f); await wait(350 * pace); break;
      case 'mimic': b.setProp(f.o, { gone: 1 }, true); play('warn'); this.banner('It was not a chest', 'foes'); await wait(500); break;
      case 'splash': play('boom'); b.spray(wx(f.x), 0.15, wz(f.y), TYPE_COLORS[f.ty] || '#9fe0ee', 34, 3.4); this.float(f.u, f.ty === 'fire' ? 'Into the lava!' : 'Splash!', 'bad'); await wait(420 * pace); break;
      case 'spawn': break; // the figure itself arrives with the state that follows
      case 'warn': play('warn'); this.banner(f.n, 'foes'); this.#keep(f.u); await wait(700); break;
      case 'strike': this.#keep(f.u); this.banner(f.n, 'foes'); play('boom'); b.marks.tele.set([]); await Promise.race([b.blast(f.cells, f.ty), wait(480)]); break;
      case 'level': play('level'); this.float(f.u, `Level ${f.lvl}`, 'loot'); if (this.#isMine(f.u) && f.gained.length) this.toast(`${this.name(f.u)} learns ${f.gained.join(' and ')}.`); break;
      case 'rest': play('heal'); this.banner('The party rests', 'heroes'); await wait(500); break;
      case 'won': this.banner('The room falls quiet', 'heroes'); play('level'); await wait(500); break;
      case 'exit': this.toast(this.g.floor.n >= FLOORS ? 'The way out is open' : 'The way back to Harrow is open'); break;
      case 'ping': b.ping(f.x, f.y, this.heroes.find((x) => x.owner === f.pid)?.color || '#fff'); play('pick'); break;
      default:
    }
  }
  #ring(x, y, r) { const out = []; for (let j = y - r; j <= y + r; j++) for (let i = x - r; i <= x + r; i++) if (this.board.grid.floor(i, j)) out.push([i, j]); return out; }

  // ---- dice ---------------------------------------------------------------------------------------
  // Everyone else's rolls: a small die beside the mini.
  #smallDie(id, sides, values, best, color, r = 25) {
    const b = this.board, p = b.unitAt(id, 1.2);
    if (!p?.ok) return;
    const x = Math.max(60, Math.min(b.w - 60, p.x + 52)), y = Math.max(130, Math.min(b.h - 60, b.h - p.y + 18));
    b.dice.cast({ sides, values: values.slice(0, 8), color, x, y, r, best });
    play('dice');
  }
  async #roll(f, u, pace) {
    const b = this.board, best = f.d.length > 1 ? f.d.indexOf(f.v) : undefined, my = this.dice?.thrown && this.dice.u === f.u && this.dice.sides === 20;
    const foe = u?.side === 'foe';
    this.#keep(f.to || f.u);
    if (f.to && u) b.face(f.u, this.s.u[f.to] || u);
    if (my) { b.dice.land(f.d, best); play('dice'); this.#prompt(null); this.dice = null; await wait(620); } else {
      this.#smallDie(f.u, 20, f.d, best, foe ? '#7d1f2b' : u?.color || '#eadfc8', foe ? 22 : 27);
      await wait((foe ? 620 : 700) * pace);
    }
    const word = f.v === 20 ? (f.to ? 'Critical hit!' : 'Natural 20!') : f.v === 1 ? 'Natural 1' : f.to ? (f.ok ? 'Hit' : 'Miss') : f.ok ? 'Success' : 'Failure';
    if (!foe) this.#result(f, word); else this.float(f.u, `${f.total} vs ${f.vs}`, f.ok ? 'bad' : 'good');
    await wait((my ? 520 : 260) * pace);
    if (f.to) {
      if (f.rng > 1) { play(f.ty === 'pierce' || f.ty === 'blade' ? 'bow' : 'magic'); await b.shoot(f.u, f.to, f.ty); } else { b.lunge(f.u, f.to); await wait(130); }
    }
  }
  #result(f, word) {
    const el = $('result');
    fill(el, h('b', { class: f.ok ? 'good' : 'bad' }, word), h('span', {}, `${f.why}: ${f.v} ${f.m ? signed(f.m) : ''} = ${f.total} against ${f.vs}`), f.edge ? h('i', {}, f.edge > 0 ? 'Advantage: best of two' : 'Disadvantage: worst of two') : null);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }
  async #damageDice(f, pace) {
    const b = this.board, u = this.s.u[f.u], color = u?.color || '#eadfc8';
    if (this.dice?.thrown && this.dice.u === f.u) { b.dice.land(f.v); play('dice'); this.dice = null; this.#prompt(null); await wait(760); } else if (this.#isMine(f.u) && pace === 1 && !settings.auto) {
      // My hit: the damage dice are mine to throw as well. The number is already fixed, so a
      // slow hand never holds up the table for long.
      await new Promise((go) => {
        this.hold({ u: f.u, sides: f.d, count: f.v.length, title: 'Roll damage', sub: f.why, local: go });
        this.dice.timer = setTimeout(() => this.throwDice(), 3500);
      });
      b.dice.land(f.v); play('dice'); this.dice = null; this.#prompt(null);
      await wait(760);
    } else { this.#smallDie(f.u, f.d, f.v, undefined, color, 21); await wait(560 * pace); }
    this.float(f.u, `${f.n}`, 'dim');
  }
  // Put dice in this player's hand. `cmd` is sent when they throw.
  hold(o) {
    clearTimeout(this.dice?.timer);
    this.dice = { sides: 20, count: 1, ...o };
    const u = this.s.u[o.u];
    this.board.dice.hold({ sides: this.dice.sides, count: this.dice.count, color: u?.color || '#eadfc8', r: Math.min(46, this.board.w / 9) * (this.dice.count > 2 ? 0.72 : 1) });
    this.#prompt(this.dice);
    if (o.cmd?.t) this.#keep(o.cmd.t, 90);
    this.#marks();
    if (settings.auto) this.dice.timer = setTimeout(() => this.throwDice(), 450);
  }
  throwDice(vx = 0, vy = 260) {
    const d = this.dice;
    if (!d || d.thrown) return;
    clearTimeout(d.timer);
    d.thrown = true;
    this.board.dice.toss(vx, vy);
    play('dice');
    this.#prompt(null);
    if (d.local) { setTimeout(d.local, 260); return; }
    this.aim = null;
    this.send(d.cmd);
    d.timer = setTimeout(() => { if (this.dice === d) this.dropDice(); }, 9000);
    this.refresh();
  }
  dropDice() {
    const d = this.dice;
    clearTimeout(d?.timer);
    this.dice = null;
    this.board.dice.drop();
    this.#prompt(null);
    d?.local?.();
  }
  cancel() {
    if (this.dice && !this.dice.thrown && this.dice.free) this.dropDice();
    else if (this.aim) this.aim = null;
    this.armed = null; this.plan = null;
    this.refresh();
  }
  #prompt(d) {
    const el = $('prompt');
    el.hidden = !d;
    document.body.classList.toggle('rolling', !!d);
    if (!d) return;
    fill(el, h('strong', {}, d.title), h('span', {}, d.sub), d.notes?.length ? h('em', {}, d.notes.join(' · ')) : null,
      h('div', { class: 'row' }, h('button', { id: 'throw', class: 'primary', onclick: () => this.throwDice() }, icon('die'), d.count > 1 ? 'Throw the dice' : 'Throw the die'), d.free ? h('button', { id: 'nothrow', class: 'quiet', onclick: () => this.cancel() }, 'Take it back') : null));
  }
  // Rolls the game is waiting on: skill checks set by the DM and death saves.
  #offer() {
    if (!this.playing || this.dice || this.running) return;
    const u = this.mine.find((x) => x.busy === 'roll' && x.ask) || this.mine.find((x) => x.dsave && this.active(x) && !x.done);
    if (!u || this.asked === `${u.id}${this.g.turn.round}${u.busy}` && this.askedAt > Date.now() - 1500) return;
    this.asked = `${u.id}${this.g.turn.round}${u.busy}`; this.askedAt = Date.now();
    this.sel = u.id;
    this.#keep(u.id);
    if (u.busy === 'roll') {
      const m = bonus(u, u.ask.stat);
      this.hold({ u: u.id, title: u.ask.why || 'Skill check', sub: `${STAT_NAMES[u.ask.stat]}: d20 ${signed(m)}, needs ${u.ask.dc}`, cmd: { c: 'roll', u: u.id } });
    } else this.hold({ u: u.id, title: `${u.name}'s death save`, sub: `10 or higher holds on. ${u.down.s} of 3 saved, ${u.down.f} of 3 lost`, cmd: { c: 'dsave', u: u.id } });
  }

  // ---- choosing what to do -------------------------------------------------------------------------
  select(id) { if (this.sel !== id) { this.sel = id; this.aim = null; this.armed = null; play('pick'); } const u = this.hero; if (u && this.board.f) this.board.focus(u.x, u.y); this.refresh(); }
  reach(u) {
    const max = this.fighting ? u.mv : 400, sig = [u.id, u.x, u.y, max, this.units.map((o) => [o.x, o.y, o.dead ? 1 : 0]).join(), Object.keys(this.s.r).length, Object.keys(this.s.d).length, JSON.stringify(this.s.o)].join('|');
    if (this.reachSig === sig) return this.reachMap;
    this.reachSig = sig;
    if (u.cond.some((c) => c.id === 'restrained') || !max) return (this.reachMap = new Map());
    const who = new Map(this.units.filter((o) => !o.dead).map((o) => [key(o.x, o.y), o])), f = this.board.f;
    const shy = new Set(f.props.filter((p) => AVOID.includes(p.type) && this.s.o[p.id]?.seen && !this.s.o[p.id].gone).map((p) => key(p.x, p.y)));
    return (this.reachMap = this.board.grid.reach(u, max, (x, y) => { const o = who.get(key(x, y)); return !(o && o.side !== 'hero') && !!this.s.r[f.tiles[key(x, y)]] && !shy.has(key(x, y)); }));
  }
  at(x, y) { return this.units.find((u) => u.x === x && u.y === y && !u.dead); }
  usable(u, ab) {
    if (ab.item ? !(u.items[ab.id] > 0) : ab.uses && (u.uses[ab.id] || 0) >= ab.uses) return 'Spent until you rest';
    if (!this.ready(u)) return 'Not now';
    if (ab.cost === 'a' && !u.act) return 'No action left';
    if (ab.cost === 'b' && !u.bon) return 'No bonus action left';
    if (ab.surge && u.act) return 'Use your action first';
    if (!this.fighting && ab.kind !== 'heal' && ab.kind !== 'step' && ab.at !== 'self') return 'For use in a fight';
    return '';
  }
  // Can this ability be aimed at this unit or tile from where the hero stands (or from `from`)?
  inRange(u, ab, t, from = u) {
    const g = this.board.grid;
    if (ab.at === 'dir') return t.x !== from.x || t.y !== from.y;
    if (ab.at === 'foe' && t.side !== 'foe') return false;
    if (ab.at === 'ally' && (t.side !== 'hero' || t.dead || (ab.kind === 'heal' && t.hp >= t.max))) return false;
    if (dist(from, t) > ab.rng || (dist(from, t) > 0 && !g.los(from, t))) return false;
    if (ab.at === 'tile') return g.floor(t.x, t.y) && !!this.s.r[this.board.f.tiles[key(t.x, t.y)]] && (ab.kind !== 'step' || (g.walk(t.x, t.y) && !this.at(t.x, t.y)));
    return true;
  }
  odds(u, ab, t, from = u) {
    const k = { hit: hitBonus(u, ab), rng: ab.rng, adv: ab.adv }, e = attackEdge(this.units.map((x) => (x === u ? { ...u, x: from.x, y: from.y } : x)), from === u ? u : { ...u, x: from.x, y: from.y }, t, k);
    const p = Math.max(0.05, Math.min(0.95, (21 - (t.ac - k.hit)) / 20)), q = e.edge > 0 ? 1 - (1 - p) ** 2 : e.edge < 0 ? p * p : p;
    return { ...e, hit: k.hit, p: Math.round(q * 100) };
  }
  pickAbility(ab) {
    const u = this.hero, no = u && this.usable(u, ab);
    if (!u || no) { if (no) this.toast(no); return; }
    play('pick');
    this.armed = null;
    if (this.dice && !this.dice.thrown && this.dice.free) this.dropDice();
    if (this.aim === ab) { this.aim = null; this.refresh(); return; }
    this.aim = ab;
    this.refresh();
    if (ab.at === 'self') this.fire(ab, u);
  }
  // A target is chosen. Anything with dice goes into the player's hand first.
  fire(ab, t, extra) {
    const u = this.hero, cmd = { c: 'use', u: u.id, ab: ab.id };
    if (ab.at === 'foe' || ab.at === 'ally') cmd.t = t.id; else if (ab.at !== 'self') { cmd.x = t.x; cmd.y = t.y; }
    const grow = Math.floor((u.lvl - 1) / 2), basic = ab.basic && u.lvl >= 5 ? 1 : 0;
    const base = { u: u.id, cmd, free: true, ...extra };
    if (ab.kind === 'attack') {
      if (t && t.side === 'foe') {
        const o = this.odds(u, ab, t);
        this.hold({ ...base, count: o.edge ? 2 : 1, title: `${ab.n} at ${t.name}`, sub: `d20 ${signed(o.hit)} against armor class ${t.ac}. ${o.p}% to hit`, notes: [...o.adv.map((x) => `Advantage: ${x}`), ...o.dis.map((x) => `Disadvantage: ${x}`), ab.sneak && (o.edge > 0 || o.flank) ? 'Sneak attack ready' : ''].filter(Boolean) });
      } else {
        const hits = this.units.filter((x) => x.side === 'foe' && areaCells(this.board.grid, ab, u, t).some((c) => c.x === x.x && c.y === x.y));
        if (!hits.length) { this.toast('No foes in reach of that'); this.aim = null; this.refresh(); return; }
        this.hold({ ...base, title: ab.n, sub: `d20 ${signed(hitBonus(u, ab))} against each of ${hits.length} ${hits.length > 1 ? 'foes' : 'foe'}` });
      }
      return;
    }
    const spec = ab.dmg || ab.heal;
    if (!spec) { this.aim = null; this.send(cmd); this.refresh(); return; }
    const d = parseDice(spec), n = d.n + (ab.kind === 'save' ? basic || (ab.uses && ab.lv === 1 && u.lvl >= 4 ? 1 : 0) : ab.item ? 0 : grow);
    const dc = ab.dc || 8 + u.pb + (u.st[ab.stat] || 0);
    if (ab.kind === 'heal' && ab.at === 'self' && u.hp >= u.max) { this.toast(`${u.name} is already at full health`); this.aim = null; this.refresh(); return; }
    this.hold({ ...base, sides: d.d, count: n, title: ab.n + (t && t !== u && t.name ? ` on ${t.name}` : ''), sub: ab.kind === 'heal' ? 'Roll how much it heals' : ab.kind === 'auto' ? 'Never misses. Roll the damage' : `Roll the damage. Targets need ${dc} on ${STAT_NAMES[ab.save]} to ${ab.half ? 'halve it' : 'avoid it'}` });
  }
  // What a click on this tile or unit would do right now.
  intent(tile, unitId, thing) {
    const u = this.hero, b = this.board;
    if (!u || !this.playing || !b.f) return null;
    const t = unitId ? this.s.u[unitId] : tile && this.at(tile.x, tile.y);
    if (this.aim) {
      const ab = this.aim, spot = t || tile;
      if (!spot) return null;
      if (ab.at === 'foe' || ab.at === 'ally') return t && this.inRange(u, ab, t) ? { k: 'fire', ab, t } : { k: 'no', why: !t ? 'Pick a target' : ab.at === 'foe' && t.side !== 'foe' ? 'Pick a foe' : ab.at === 'ally' && t.side !== 'hero' ? 'Pick an ally' : ab.kind === 'heal' && t.hp >= t.max ? `${t.name} is unhurt` : 'Out of range or out of sight' };
      return this.inRange(u, ab, spot) ? { k: 'fire', ab, t: { x: spot.x, y: spot.y }, cells: ab.area ? areaCells(b.grid, ab, u, spot) : [spot] } : { k: 'no', why: 'Out of range or out of sight' };
    }
    if (t && this.mine.includes(t) && t !== u && !t.down) return { k: 'select', t };
    if (!this.ready(u)) return t ? { k: 'look', t } : null;
    const reach = this.reach(u);
    const near = (x, y, r) => { if (dist(u, { x, y }) <= r) return { d: 0, x: u.x, y: u.y }; return [...reach.values()].filter((n) => n.d && dist(n, { x, y }) <= r && !this.at(n.x, n.y)).sort((p, q) => p.d - q.d || Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0]; };
    if (t?.side === 'foe') {
      const list = abilitiesOf(u).filter((a) => a.basic && a.at === 'foe' && !this.usable(u, a));
      const score = (a) => (a.kind === 'attack' ? this.odds(u, a, t).p : 60) + (a.dmg ? parseDice(a.dmg).n * parseDice(a.dmg).d * 2 : 0);
      const now = list.filter((a) => this.inRange(u, a, t)).sort((p, q) => score(q) - score(p))[0];
      if (now) return { k: 'fire', ab: now, t };
      for (const a of list) {
        const n = [...reach.values()].filter((x) => x.d && !this.at(x.x, x.y) && this.inRange(u, a, t, x)).sort((p, q) => p.d - q.d)[0];
        if (n) return { k: 'go', n, ab: a, t, path: pathTo(n), then: () => { const v = this.s.u[t.id]; if (v && !this.usable(this.hero, a) && this.inRange(this.hero, a, v)) this.fire(a, v); } };
      }
      return { k: 'look', t };
    }
    // Go up to something, and then do `then` there.
    const visit = (n, label, then) => (n ? { k: n.d ? 'go' : 'act', n, label, path: n.d ? pathTo(n) : [], then } : { k: 'no', why: "Can't get there" });
    const act = (kind, id, x, y, r, label) => visit(near(x, y, r), label, () => this.send({ c: 'act', u: u.id, k: kind, id }));
    if (t?.down && t !== u) return act('revive', t.id, t.x, t.y, 1, `Help ${t.name} up`);
    if (t?.side === 'npc') return this.fighting ? { k: 'look', t } : visit(near(t.x, t.y, 2), t.shop ? `Trade with ${t.name}` : `Talk to ${t.name}`, () => { if (!t.met) this.send({ c: 'act', u: u.id, k: 'talk', id: t.id }); this.cards.open(t.id); });
    const on = (o) => cellsOf(o).some((c) => tile && c.x === tile.x && c.y === tile.y);
    const door = b.f.doors.find((d) => (thing ? d.id === thing : tile && d.cells.some((c) => c.x === tile.x && c.y === tile.y)) && this.shut(d));
    if (door) {
      if (this.fighting) return { k: 'no', why: 'Finish this fight first' };
      const st = this.s.o[door.id] || {}, stuck = ['locked', 'gate'].includes(door.kind) && !st.free, n = door.cells.map((p) => near(p.x, p.y, 1)).filter(Boolean).sort((p, q) => p.d - q.d)[0];
      const label = stuck ? (door.kind === 'gate' ? 'A barred gate' : 'A locked door') : door.house !== undefined ? 'Go in' : door.kind === 'gate' ? 'Open the gate' : st.free ? 'Unlock the door' : 'Open the door';
      return n ? visit(n, label, stuck ? () => this.cards.open(door.id) : () => this.send({ c: 'act', u: u.id, k: 'door', id: door.id })) : { k: 'no', why: "Can't reach that door" };
    }
    const p = b.f.props.find((o) => (thing ? o.id === thing : on(o)) && this.s.r[o.room] && !this.s.o[o.id]?.gone), w = p && this.#touch(p);
    if (w) {
      const beside = () => { if (propDist(p, u) <= 1) return { d: 0, x: u.x, y: u.y }; return [...reach.values()].filter((n) => n.d && propDist(p, n) <= 1 && !this.at(n.x, n.y)).sort((q, v) => q.d - v.d)[0]; };
      if (w.no) return { k: 'no', why: w.no };
      if (w.far) { const ok = (n) => dist(p, n) <= 8 && b.grid.los(n, p), n = ok(u) ? { d: 0, x: u.x, y: u.y } : [...reach.values()].filter((q) => q.d && ok(q) && !this.at(q.x, q.y)).sort((q, v) => q.d - v.d)[0]; return visit(n, w.label, w.then); }
      return visit(beside(), w.label, w.then);
    }
    if (!tile) return null;
    const n = reach.get(key(tile.x, tile.y));
    if (n?.d && (!t || (!this.fighting && t.side === 'hero'))) return { k: 'go', n, path: pathTo(n), label: p?.type === 'key' ? 'Take the key' : this.fighting ? `${n.d} of ${u.mv} tiles` : '' };
    return null;
  }
  // A door this table can see and has not opened.
  shut(d) { return !this.s.d[d.id] && this.board.doors.has(d.id) && (d.kind !== 'secret' || !!this.s.o[d.id]?.seen); }
  // What a hero can do with a piece of furniture right now, if anything.
  #touch(p) {
    const u = this.hero, st = this.s.o[p.id] || {}, fight = this.fighting, act = (k, label, more) => ({ label, then: () => this.send({ c: 'act', u: u.id, k, id: p.id }), ...more });
    switch (p.type) {
      case 'chest': return st.open ? null : act('chest', st.seen ? 'That chest is breathing' : 'Open the chest');
      case 'shrine': return st.used || fight ? null : act('shrine', 'Kneel at the shrine: heals everyone');
      case 'trap': return st.seen ? act('disarm', 'Disarm the trap: Dexterity, needs 12') : null;
      case 'lever': return st.used ? null : act('lever', 'Pull the lever');
      case 'barrel': case 'crate': return act('break', 'Break it open');
      case 'powder': return act('shoot', 'Set light to the powder: 3d6 to everything beside it', { far: 1, ...(u.act ? {} : { no: 'No action left this turn' }) });
      case 'stairs': case 'exit': return this.g.exit || this.g.floor.town ? { label: this.#onward(), then: () => this.send({ c: 'descend' }) } : { no: 'Sealed, for as long as the master of this floor is standing' };
      default: return !fight && ENCOUNTERS[p.type] && this.cards.look(p.id) ? { label: this.cards.look(p.id).n, then: () => this.cards.open(p.id) } : null;
    }
  }
  #onward() { const { n, town } = this.g.floor; return town ? (this.g.hook ? `Set out: ${this.g.hook.title}` : 'Set out') : n >= FLOORS ? 'Leave the dungeon' : 'Back to Harrow'; }
  // Everything in sight worth a click, for the glints on the board and for picking tall things.
  things() {
    const f = this.board.f;
    if (!this.playing || !f || !this.hero) return [];
    return [...f.props.filter((p) => this.s.r[p.room] && !this.s.o[p.id]?.gone && (p.type === 'key' || this.#touch(p))), ...f.doors.filter((d) => this.shut(d)).map((d) => ({ id: d.id, type: 'door', x: d.cells[0].x, y: d.cells[0].y, w: d.horiz ? 1 : d.cells.length, h: d.horiz ? d.cells.length : 1 }))];
  }
  // Do it. Walking somewhere to act carries on once the mini arrives.
  commit(i) {
    const u = this.hero;
    if (!i) return;
    if (i.k === 'select') return this.select(i.t.id);
    if (i.k === 'no') return this.toast(i.why);
    if (i.k === 'look') { if (this.fighting && this.ready(u) && i.t.side === 'foe') this.toast(u.act ? `${i.t.name} is out of reach this turn` : 'No action left this turn'); return; }
    if (this.dice) return;
    if (i.k === 'fire') return this.fire(i.ab, i.t);
    if (this.cards.at) this.cards.close();
    if (i.k === 'act') return i.then();
    if (i.k === 'go') {
      this.next = i.then ? { u: u.id, x: i.n.x, y: i.n.y, from: key(u.x, u.y), fn: i.then, till: Date.now() + 7000 } : null;
      this.send({ c: 'move', u: u.id, x: i.n.x, y: i.n.y });
    }
  }
  #follow() {
    const n = this.next;
    if (!n || this.running) return;
    const u = this.s.u[n.u];
    if (!u || Date.now() > n.till || this.sel !== n.u) { this.next = null; return; }
    // Stopped short, by a trap or a blade: whatever was planned no longer holds.
    if ((u.x !== n.x || u.y !== n.y) && key(u.x, u.y) !== n.from) { this.next = null; return; }
    if (u.x === n.x && u.y === n.y) { this.next = null; if (this.ready(u)) (this.locks.get(u.id) || Promise.resolve()).then(() => setTimeout(() => { if (this.ready(this.hero)) n.fn(); }, 60)); }
  }
  error(text) { this.next = null; this.sent = null; if (this.dice?.thrown && !this.dice.local) this.dropDice(); this.toast(text); this.refresh(); }

  // ---- mouse, touch and keys -------------------------------------------------------------------------
  #input() {
    const c = this.board.canvas, pts = new Map(), b = this.board;
    let start = null, pinch = null, flick = null, long = null;
    const xy = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }; };
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const p = xy(e);
      pts.set(e.pointerId, p);
      if (document.activeElement?.blur) document.activeElement.blur();
      if (pts.size === 2) { const [q, r] = [...pts.values()]; pinch = { d: Math.hypot(q.x - r.x, q.y - r.y), a: Math.atan2(q.y - r.y, q.x - r.x), x: (q.x + r.x) / 2, y: (q.y + r.y) / 2 }; start = null; clearTimeout(long); return; }
      if (this.dice && !this.dice.thrown && b.dice.hit(p.x, p.y)) { flick = [p]; return; }
      start = { ...p, btn: e.button, alt: e.altKey || e.shiftKey, touch: e.pointerType !== 'mouse', moved: false };
      if (start.touch && this.playing) long = setTimeout(() => { if (start && !start.moved) { const k = b.pick(p.x, p.y); if (k.tile) this.send({ c: 'ping', ...k.tile }); start = null; } }, 550);
    });
    c.addEventListener('pointermove', (e) => {
      const p = xy(e), last = pts.get(e.pointerId);
      if (flick) { flick.push(p); const s = b.dice.held; if (s) { s.drag = 1; s.x = p.x; s.y = b.h - p.y; } pts.set(e.pointerId, p); return; }
      if (last) pts.set(e.pointerId, p);
      if (pinch && pts.size === 2) {
        const [q, r] = [...pts.values()], d = Math.hypot(q.x - r.x, q.y - r.y), a = Math.atan2(q.y - r.y, q.x - r.x), x = (q.x + r.x) / 2, y = (q.y + r.y) / 2;
        b.zoom(pinch.d / d);
        let da = a - pinch.a; if (Math.abs(da) > 1) da = 0;
        b.goal.yaw += da; b.orbit(0, (y - pinch.y) * 0.5); b.pan(x - pinch.x, 0);
        pinch = { d, a, x, y };
        return;
      }
      if (start && last) {
        if (!start.moved && Math.hypot(p.x - start.x, p.y - start.y) > (start.touch ? 10 : 6)) { start.moved = true; clearTimeout(long); this.dragging = true; }
        if (start.moved && !this.locked) { if (start.btn === 0) b.pan(p.x - last.x, p.y - last.y); else b.orbit(p.x - last.x, p.y - last.y); }
        return;
      }
      if (e.pointerType === 'mouse') { this.mouse = p; this.#hoverAt(p); }
    });
    const up = (e) => {
      const p = xy(e);
      pts.delete(e.pointerId); clearTimeout(long); this.dragging = false;
      if (flick) { const a = flick[Math.max(0, flick.length - 5)], dt = Math.max(16, p.t - a.t) / 1000; flick = null; this.throwDice((p.x - a.x) / dt, -(p.y - a.y) / dt); return; }
      if (pts.size < 2) pinch = null;
      const s = start; start = null;
      if (!s || s.moved || e.type === 'pointercancel') return;
      if (s.btn === 2) return this.cancel();
      if (!this.playing) return;
      const k = b.pick(p.x, p.y, this.things());
      if (s.alt) { if (k.tile) this.send({ c: 'ping', ...k.tile }); return; }
      this.#click(k, s.touch);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { this.mouse = null; this.hover = null; this.#marks(); });
    c.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.locked) b.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022)); }, { passive: false });
    addEventListener('keydown', (e) => {
      if (!this.playing || e.ctrlKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase(), v = b.view, step = v.d * 0.09, move = (x, y) => b.pan(-x * step * 12, -y * step * 12);
      if (k === ' ' || (k === 'enter' && this.dice && document.activeElement === document.body)) { if (this.dice) { e.preventDefault(); this.throwDice(); } } else if (k === 'escape') { if (this.cards.at && !this.dice) this.cards.close(); else this.cancel(); }
      else if (k === 'q') b.goal.yaw += 0.4; else if (k === 'e') b.goal.yaw -= 0.4; else if (k === 'f') this.frame();
      else if (k === 'w' || k === 'arrowup') move(0, -1); else if (k === 's' || k === 'arrowdown') move(0, 1); else if (k === 'a' || k === 'arrowleft') move(-1, 0); else if (k === 'd' || k === 'arrowright') move(1, 0);
      else if (k === 'x') $('endturn')?.click(); else if (k === 't') { e.preventDefault(); this.openTalk(); } else if (k === 'tab') { const m = this.mine.filter((u) => !u.dead); if (m.length > 1) { e.preventDefault(); this.select(m[(m.indexOf(this.hero) + 1) % m.length].id); } } else if (/^[1-9]$/.test(k)) { const list = this.hand(); if (list[k - 1]) this.pickAbility(list[k - 1]); }
    });
  }
  #hoverAt(p) { this.hover = this.playing ? this.board.pick(p.x, p.y, this.things()) : null; this.#marks(); }
  #click(k, touch) {
    const i = this.intent(k.tile, k.unit, k.thing), sig = i && JSON.stringify([i.k, i.n?.x, i.n?.y, i.t?.id, i.t?.x, i.t?.y, i.ab?.id]);
    // On a touch screen there is no hover, so the first tap shows what will happen and the second does it.
    const show = touch && i && ((i.k === 'fire' && i.cells) || (i.k === 'go' && this.fighting));
    if (show && this.armed !== sig) { this.armed = sig; this.hover = k; this.#marks(); $('hint').textContent = 'Tap again to confirm'; return; }
    this.armed = null;
    if (touch) this.hover = i?.k === 'look' || (i?.t?.side === 'foe') ? k : null;
    this.commit(i);
    this.#marks();
  }

  // ---- what is drawn on the board -----------------------------------------------------------------------
  #marks() {
    const m = this.board.marks, u = this.hero, none = () => { for (const k of ['reach', 'range', 'area', 'path', 'end', 'foes', 'ally']) m[k].set([]); this.#tip(null); };
    if (!this.playing || !u || !this.board.f) { this.board.glints([]); return none(); }
    this.board.sel = this.sel;
    const held = this.dice && !this.dice.local, ready = this.ready(u) && !held;
    let reach = [], range = [], foes = [], ally = [], area = [], path = [], end = [];
    const i = !held && this.hover ? this.intent(this.hover.tile, this.hover.unit, this.hover.thing) : null;
    if (this.aim && ready) {
      const ab = this.aim, g = this.board.grid;
      if (ab.at === 'foe') foes = this.units.filter((t) => t.side === 'foe' && this.inRange(u, ab, t));
      if (ab.at === 'ally') ally = this.heroes.filter((t) => this.inRange(u, ab, t));
      if (ab.at !== 'self' && ab.at !== 'dir' && ab.rng > 0) for (let y = u.y - ab.rng; y <= u.y + ab.rng; y++) for (let x = u.x - ab.rng; x <= u.x + ab.rng; x++) if (g.floor(x, y) && this.s.r[this.board.f.tiles[key(x, y)]] && !g.shut.has(key(x, y)) && g.los(u, { x, y })) range.push({ x, y });
      if (i?.cells) { area = i.cells; m.area.mat.opacity = m.area.o; }
    } else if (ready) {
      const all = this.reach(u);
      reach = [...all.values()].filter((n) => this.fighting || n.d <= 7); // friends can be walked through, so one line goes round everything
      if (this.fighting && u.act) foes = this.units.filter((t) => t.side === 'foe' && abilitiesOf(u).some((a) => a.basic && !this.usable(u, a) && this.inRange(u, a, t)));
      if (i?.path?.length) { path = i.path.slice(0, -1); end = [i.path.at(-1)]; }
      if (i?.t?.side === 'foe' && i.ab) foes = [i.t];
    }
    if (held && this.dice.cmd.t) (this.s.u[this.dice.cmd.t]?.side === 'foe' ? foes : ally).push(this.s.u[this.dice.cmd.t]);
    m.reach.mat.opacity = this.fighting ? 1 : 0.38; m.reach.wash.opacity = this.fighting ? 0.09 : 0.03; m.reach.mat.color.set(this.fighting ? '#8fe4ff' : '#f6ecd8');
    this.board.glints(this.fighting ? [] : this.things().filter((p) => !['barrel', 'crate', 'trap', 'powder', 'door'].includes(p.type)));
    m.reach.set(reach); m.range.set(range); m.foes.set(foes.filter(Boolean)); m.ally.set(ally.filter(Boolean)); m.path.set(path); m.end.set(end);
    if (!this.board.anims.size || area.length) m.area.set(area, this.aim ? TYPE_COLORS[this.aim.type] || TYPE_COLORS.heal : undefined);
    this.board.canvas.style.cursor = !i ? '' : i.k === 'no' ? 'not-allowed' : i.k === 'look' ? 'help' : 'pointer';
    this.#tip(i);
  }
  // The card that follows the pointer: who this is and what a click does.
  #tip(i) {
    const el = $('tip'), k = this.hover, t = i?.t?.name ? i.t : k?.unit ? this.s.u[k.unit] : null;
    if (!k || this.dice || this.cards.at || (!t && !i?.label)) { el.hidden = true; return; }
    const m = t && (BOSSES[t.kind] || MONSTERS[t.kind]), u = this.hero, lines = [];
    if (t) {
      lines.push(this.face(t), h('b', {}, t.name));
      if (t.side !== 'npc') lines.push(h('span', {}, `${t.hp} of ${t.max} hit points, armor class ${t.ac}`));
      if (m?.resist?.length) lines.push(h('span', { class: 'dim' }, `Resists ${m.resist.join(', ')}`));
      for (const c of t.cond || []) lines.push(h('span', { class: CONDITIONS[c.id].bad ? 'bad' : 'good' }, `${CONDITIONS[c.id].n}: ${CONDITIONS[c.id].text}`));
      if (i?.ab && t.side === 'foe') { const o = i.ab.kind === 'attack' ? this.odds(u, i.ab, t, i.k === 'go' ? { ...u, x: i.n.x, y: i.n.y } : u) : null; lines.push(h('em', {}, `${i.k === 'go' ? 'Move, then ' + i.ab.n.toLowerCase() : i.ab.n}${o ? `: ${o.p}% to hit` : ''}`)); }
    }
    if (i?.label) lines.push(h('em', {}, i.label));
    fill(el, ...lines);
    el.hidden = false;
    const p = t && this.board.units.has(t.id) ? this.board.unitAt(t.id) : k.tile ? this.board.project(k.tile.x, k.tile.y, 0.3) : { x: 0, y: 0 };
    const w = el.offsetWidth, hh = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(this.board.w - w - 8, p.x - w / 2)) + 'px';
    el.style.top = Math.max(56, p.y - hh - 14) + 'px';
  }
  float(id, text, kind = '', color) {
    const p = this.board.unitAt(id, 1.15);
    if (!p?.ok) return;
    const stack = (this.floats ||= new Map()), n = stack.get(id) || 0;
    stack.set(id, n + 1);
    const e = h('div', { class: `float ${kind}`, style: { left: p.x + 'px', top: p.y - (n % 4) * 20 + 'px', ...(color ? { '--c': color } : {}) } }, text);
    $('floats').append(e);
    setTimeout(() => { e.remove(); stack.set(id, Math.max(0, stack.get(id) - 1)); }, 1500);
  }
  labels() {
    const box = $('labels'), want = this.playing || this.lobby ? [...this.board.units.values()].filter((o) => o.u.side !== 'foe') : [];
    this.tags ||= new Map();
    for (const [id, e] of this.tags) if (!want.some((o) => o.u.id === id)) { e.remove(); this.tags.delete(id); }
    for (const o of want) {
      let e = this.tags.get(o.u.id);
      if (!e) { e = h('div', { class: 'tag' }); box.append(e); this.tags.set(o.u.id, e); }
      const t = o.u.busy === 'think' ? `${o.u.name} …` : o.u.name;
      if (e.textContent !== t) e.textContent = t;
      e.style.setProperty('--c', o.u.color);
      const p = this.board.unitAt(o.u.id, -0.05);
      e.hidden = p.x > this.board.w - this.board.in.r;
      e.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y + 10).toFixed(1)}px) translate(-50%, 0)`;
    }
  }

  // In town every door has a name over it, until somebody goes in.
  signs() {
    const f = this.board.f, on = this.playing && f?.town ? f.houses.filter((o) => o.door) : [], box = $('labels');
    this.boards ||= new Map();
    if (this.boards.f !== f) { for (const e of this.boards.values()) e.remove(); this.boards.clear(); this.boards.f = f; }
    for (const o of on) {
      let e = this.boards.get(o.id);
      if (!e) { e = h('div', { class: 'sign' }, o.n); box.prepend(e); this.boards.set(o.id, e); }
      const p = this.board.project(o.door[0], o.door[1], this.s.r[o.room] ? 0.9 : 1.5), i = this.board.in;
      e.hidden = p.x < i.l + 40 || p.x > this.board.w - i.r - 40 || p.y < i.t || p.y > this.board.h - i.b + 40;
      e.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
    }
    if (!on.length && this.boards.size) { for (const e of this.boards.values()) e.remove(); this.boards.clear(); }
  }

  // ---- the frame around the board --------------------------------------------------------------------------
  toast(text) { const e = h('div', { class: 'toast', role: 'status' }, text); $('toasts').append(e); setTimeout(() => e.remove(), 3200); while ($('toasts').children.length > 3) $('toasts').firstChild.remove(); }
  banner(text, kind) { const e = $('banner'); e.textContent = text; e.className = kind; void e.offsetWidth; e.classList.add('on'); }
  #titleCard() {
    const f = this.g.floor, el = $('titlecard');
    fill(el, h('span', {}, f.town ? 'A walled town' : `Dungeon ${f.n} of ${FLOORS}`), h('h2', {}, f.title), h('p', {}, f.intro), h('button', { id: 'enter', class: 'primary', onclick: () => { el.hidden = true; } }, f.town ? 'Go in' : 'Enter'));
    el.hidden = false;
  }
  hand() {
    const u = this.hero;
    if (!u) return [];
    return [...abilitiesOf(u), ...Object.keys(u.items).filter((k) => u.items[k] > 0).map((k) => ABILITIES[k])];
  }
  #hud() {
    $('log').addEventListener('scroll', () => { const l = $('log'); this.pinned = l.scrollHeight - l.scrollTop - l.clientHeight > 60; });
    $('talk').addEventListener('submit', (e) => {
      e.preventDefault();
      const box = $('talktext'), text = box.value.trim(), say = $('talkmode').value === 'say';
      if (!text) return;
      if (say) this.send({ c: 'say', text });
      else {
        const u = this.hero;
        if (!u) return this.toast('You have no hero at this table');
        if (!this.ready(u)) return this.toast(u.busy ? 'The dungeon master is still deciding' : 'Wait for your turn');
        this.send({ c: 'try', u: u.id, text });
      }
      box.value = '';
      box.blur();
      if (matchMedia('(max-width: 899px)').matches) this.showLog(false);
    });
    $('talkmode').addEventListener('change', () => this.#talkHint());
    $('maptoggle').addEventListener('click', () => { const on = document.body.classList.toggle(innerWidth > 899 ? 'nomap' : 'bigmap'); $('maptoggle').setAttribute('aria-expanded', innerWidth > 899 ? !on : on); this.map.draw(); });
    $('logtoggle').addEventListener('click', () => this.showLog($('side').hidden || !$('side').classList.contains('open')));
  }
  showLog(on) { $('side').classList.toggle('open', on); $('logtoggle').setAttribute('aria-expanded', on); if (on) $('log').scrollTop = 1e9; }
  openTalk() { this.showLog(true); $('talktext').focus(); }
  #talkHint() { $('talktext').placeholder = $('talkmode').value === 'say' ? 'Talk to the table' : 'Kick the brazier over, bribe the goblin…'; }
  #chronicle(all) {
    const el = $('log'), ids = Object.keys(this.s.l).map(Number).sort((a, b) => a - b), fresh = all ? ids : ids.filter((i) => i > this.seen);
    if (all) el.replaceChildren();
    for (const i of fresh) {
      const l = this.s.l[i], who = l.who && (l.k === 'say' || l.k === 'npc' || l.k === 'foe' || l.k === 'try');
      const color = l.k === 'say' ? this.heroes.find((x) => x.owner === l.pid)?.color : l.k === 'try' ? this.s.u[l.u]?.color : null;
      el.append(h('p', { class: 'l-' + l.k, style: color ? { '--c': color } : {} }, who ? h('b', {}, l.k === 'try' ? `${l.who} tries: ` : `${l.who}: `) : null, l.t));
      if (!all && ['dm', 'npc', 'foe', 'say'].includes(l.k)) this.#caption(l);
    }
    while (el.children.length > 160) el.firstChild.remove();
    this.seen = Math.max(this.seen, ...ids);
    if (!this.pinned || all) el.scrollTop = el.scrollHeight;
  }
  // The DM's words also appear over the board, one line at a time, when the chronicle is closed.
  #caption(l) { (this.lines ||= []).push(l); if (this.lines.length > 4) this.lines.shift(); if (!this.speaking) this.#speak(); }
  async #speak() {
    this.speaking = true;
    const el = $('caption');
    while (this.lines.length) {
      const l = this.lines.shift();
      if (l.t === this.g.floor?.intro) continue; // it is on the title card
      fill(el, l.who ? h('b', {}, l.who) : null, h('span', {}, l.t));
      el.className = 'on ' + l.k;
      await wait(Math.min(9000, 1700 + l.t.length * 42) * (this.lines.length > 1 ? 0.6 : 1));
    }
    el.className = '';
    this.speaking = false;
  }

  refresh() {
    if (!this.g) return;
    if (this.playing) {
      const mine = this.mine;
      if (!mine.includes(this.hero) || this.hero.dead) this.sel = (mine.find((u) => this.ready(u)) || mine.find((u) => !u.dead) || mine[0])?.id || null;
      // Move on to the next hero I control once this one has nothing left to do.
      else if (this.fighting && this.hero.done && !this.dice && !this.running) { const n = mine.find((u) => this.ready(u)); if (n) { this.sel = n.id; this.aim = null; this.#frameFight(); } }
      if (this.aim && (!this.hero || this.usable(this.hero, this.aim))) this.aim = null;
    }
    this.#follow();
    this.#offer();
    if (this.dirty) return;
    this.dirty = true;
    requestAnimationFrame(() => { this.dirty = false; if (this.playing) { this.#party(); this.#top(); this.#panel(); this.map.draw(); } this.cards.draw(); this.#marks(); });
  }
  face(u, cls = 'face') { const src = this.board.portrait(u); return src ? h('img', { class: cls, src, alt: '', draggable: 'false' }) : h('span', { class: cls }); }
  #party() {
    fill($('party'), this.heroes.map((u) => {
      const k = Math.max(0, u.hp / u.max), mine = this.mine.includes(u), on = this.s.p[u.owner]?.on;
      const state = u.dead ? 'Fallen' : u.down ? 'Down' : u.busy === 'think' ? 'Improvising' : u.busy ? 'Rolling' : this.fighting && u.done ? 'Done' : this.fighting && this.active(u) ? 'Ready' : '';
      return h('button', { id: 'pc-' + u.id, class: `pc${u.id === this.sel ? ' sel' : ''}${u.dead || u.down ? ' out' : ''}${this.fighting && u.done ? ' done' : ''}`, style: { '--c': u.color }, 'aria-label': `${u.name}, ${CLASSES[u.cls].n}, ${u.hp} of ${u.max} hit points. ${state}`, onclick: () => { const v = this.s.u[u.id]; if (v) this.mine.includes(v) && !v.dead ? this.select(v.id) : this.board.focus(v.x, v.y); } },
        this.face(u), h('span', { class: 'nm' }, u.name), h('span', { class: 'own' }, mine ? CLASSES[u.cls].n : on === false ? 'Away' : this.s.p[u.owner]?.name),
        h('span', { class: 'bar' }, h('i', { class: k <= 0.25 ? 'low' : k <= 0.5 ? 'mid' : '', style: { width: k * 100 + '%' } })), h('span', { class: 'hp' }, `${u.hp}${u.tmp ? '+' + u.tmp : ''}/${u.max}`),
        state || u.cond.length ? h('span', { class: 'st' }, [state, ...u.cond.map((c) => CONDITIONS[c.id].n)].filter(Boolean).join(', ')) : null);
    }));
  }
  #top() {
    const g = this.g, t = g.turn, who = t.order.length > 2 && this.s.u[(t.order[t.idx] || [])[0]];
    $('where').textContent = g.floor.title;
    $('turn').textContent = !this.fighting ? (g.floor.town ? 'In town' : 'Exploring') : `Round ${t.round}, ${who ? who.name : t.side === 'foes' ? 'the dungeon' : 'heroes'}`;
    $('turn').className = !this.fighting ? '' : t.side;
    fill($('purse'), h('span', {}, `Level ${g.level}`), h('span', { class: 'gold' }, icon('coins'), String(g.gold), h('span', { class: 'vh' }, ' gold')));
    const boss = this.units.find((u) => u.boss);
    $('boss').hidden = !boss;
    if (boss) { $('bossname').textContent = boss.name; fill($('bossface'), this.face(boss)); $('bosshp').style.width = (100 * boss.hp) / boss.max + '%'; }
  }
  #panel() {
    const u = this.hero, g = this.g, host = this.me?.host;
    if (!u) { fill($('stats'), h('span', { class: 'nm' }, this.heroes.length ? 'You are watching this table' : '')); fill($('cards')); fill($('acts'), this.heroes.length < 8 ? h('button', { id: 'late', class: 'primary', onclick: () => this.changed('join') }, 'Join with a hero') : null); return; }
    const pip = (n, on, label) => h('span', { class: 'pip' + (on ? ' on' : '') }, label);
    const ready = this.ready(u);
    fill($('stats'), this.face(u), h('span', { class: 'nm', style: { '--c': u.color } }, u.name), h('span', { class: 'sub' }, `${ANCESTRIES[u.anc].n} ${CLASSES[u.cls].n.toLowerCase()} ${u.lvl}`), h('span', { class: 'sub' }, `${u.hp}/${u.max} hit points, armor class ${u.ac + u.relics.filter((r) => r === 'wardring').length}`),
      this.fighting ? h('span', { class: 'pips' }, pip(1, ready && u.act, u.act > 1 ? `${u.act} actions` : 'Action'), pip(1, ready && u.bon, 'Bonus'), pip(1, ready && u.mv, u.mv === 1 ? '1 tile' : `${u.mv} tiles`)) : null);
    const cards = this.hand().map((ab, n) => {
      const no = this.usable(u, ab), left = ab.item ? u.items[ab.id] : ab.uses ? ab.uses - (u.uses[ab.id] || 0) : 0, dice = ab.dmg || ab.heal;
      return h('button', { id: 'ab-' + ab.id, class: `card${this.aim === ab ? ' aim' : ''}${no ? ' off' : ''} c-${ab.cost}`, title: `${ab.text}${no ? ` (${no})` : ''}`, 'aria-pressed': this.aim === ab, onclick: () => this.pickAbility(ab) },
        h('span', { class: 'cost' }, COST[ab.cost], n < 9 ? h('kbd', {}, n + 1) : null), h('span', { class: 'pic', style: { '--t': TYPE_COLORS[ab.kind === 'heal' ? 'heal' : ab.type] || '#e8c987' } }, icon(iconFor(ab))), h('span', { class: 'nm' }, ab.n), h('span', { class: 'meta' }, [dice, ab.rng > 1 ? `${ab.rng} tiles` : ab.at === 'foe' ? 'melee' : ab.at === 'self' ? (ab.area ? 'around you' : 'self') : ''].filter(Boolean).join(', ')), left || ab.uses || ab.item ? h('span', { class: 'uses' }, `${left} left`) : null);
    });
    fill($('cards'), cards);
    const act = (id, ic, label, cmd, cls = '', off = false, title) => h('button', { id, 'data-u': u.id, class: cls, disabled: off, title, onclick: () => { if (this.dice && !this.dice.thrown && this.dice.free) this.dropDice(); this.aim = null; if (typeof cmd === 'function') cmd(); else this.send(cmd); } }, icon(ic), label);
    const acts = [];
    if (this.fighting) {
      acts.push(act('dash', 'boot', 'Dash', { c: 'act', u: u.id, k: 'dash' }, '', !ready || !u.act, 'Use your action to move again'), act('slip', 'slip', 'Disengage', { c: 'act', u: u.id, k: 'disengage' }, '', !ready || !u.act, 'Use your action to move without drawing attacks'));
      acts.push(act('endturn', 'check', 'End turn', { c: 'end', u: u.id }, 'primary', !ready));
      if (host && g.turn.side === 'heroes' && !this.mine.some((x) => this.ready(x)) && this.heroes.some((x) => this.active(x) && !x.done)) acts.push(act('force', 'flag', 'End the round', { c: 'force' }, 'quiet', false, 'Go on without the players who have not finished'));
    } else {
      const room = this.s.r[this.board.f?.tiles[key(u.x, u.y)]], looked = room?.looked?.includes(u.id);
      if (!g.floor.town) {
        acts.push(act('search', 'eye', looked ? 'Searched' : 'Search here', () => this.hold({ u: u.id, free: true, title: 'Search the room', sub: `Wisdom: d20 ${signed(bonus(u, 'wis'))}, needs 12`, cmd: { c: 'act', u: u.id, k: 'search' } }), '', !ready || !room || looked, 'Look for hidden doors, traps and loose stones. Once for each hero in each room'));
        acts.push(act('rest', 'camp', `Rest (${g.rests} left)`, { c: 'rest' }, '', !g.rests, 'Everyone heals and gets abilities back'));
      }
      if (g.exit || g.floor.town) acts.push(act('descend', g.floor.town ? 'gate' : 'stairs', g.floor.town ? 'Set out' : this.#onward(), { c: 'descend' }, 'primary', false, this.#onward()));
    }
    acts.push(act('improv', 'chat', 'Try anything', () => this.openTalk(), '', false, 'Describe something the cards do not cover. The dungeon master decides.'));
    fill($('acts'), acts);
    const busy = u.busy === 'think' ? 'The dungeon master is weighing it up' : u.down ? 'Down. Friends can help you up, or roll to hold on' : this.fighting && g.turn.side === 'foes' ? 'The dungeon is moving' : this.fighting && u.done ? 'Waiting for the others' : this.fighting && !this.active(u) ? 'Not your turn yet' : this.aim ? `${this.aim.text} ${this.aim.at === 'dir' ? 'Pick a direction.' : this.aim.at === 'tile' ? 'Pick a tile.' : 'Pick a target.'}` : this.fighting ? 'Click a lit tile to move, a ringed foe to attack, or play a card' : g.floor.town ? 'Click people to talk, doors to go in, and Set out when everyone is ready' : g.exit ? 'Take what is left, then leave when everyone is ready' : 'Click a tile to walk there, or anything that glints';
    $('hint').textContent = busy;
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
