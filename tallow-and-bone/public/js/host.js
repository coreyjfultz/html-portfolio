// Runs one table: feeds player commands to the engine, brings in the dungeon master when it is
// needed, and hands the resulting items to `send(items)`. Used by the browser host and the server.
import { Engine } from './engine.js';
import { StockDM, checkPlan, checkRuling } from './dm.js';
import { genFloor } from './map.js';
import { FLOORS } from './data.js';

const within = (ms, work) => {
  const ctl = new AbortController();
  let timer;
  return Promise.race([
    Promise.resolve().then(() => work(ctl.signal)),
    new Promise((_, no) => { timer = setTimeout(() => { ctl.abort(); no(new Error('timeout')); }, ms); }),
  ]).finally(() => clearTimeout(timer));
};

export class Host {
  constructor({ send, dm = null, saved = null, save = null, rng = Math.random, floorMs = 150000, ruleMs = 75000, beatGap = 25000 }) {
    this.e = new Engine(saved?.s || null, { rng });
    this.check = saved?.check || null;
    this.stock = new StockDM(rng);
    Object.assign(this, { send, dm, save, rng, floorMs, ruleMs, beatGap, lastBeat: 0, forging: null });
    if (this.e.s.g.phase === 'forging') this.e.s.g.phase = this.e.s.g.floor ? 'play' : 'lobby';
    this.setDM(dm);
    this.e.drain(); // everyone gets a snapshot when they connect
  }
  setDM(dm) {
    this.dm = dm;
    this.e.s.g.dm = dm ? 'claude' : 'stock';
    if (this.send) this.pump();
  }
  pump() {
    const items = this.e.drain();
    if (items.length) { this.send(items); this.save?.({ s: this.e.s, check: this.check }); }
    this.#narrate();
  }
  snapshot() { return this.e.snapshot(); }

  // Returns null or a reason to show the player who asked.
  handle(pid, m) {
    const e = this.e, me = e.s.players[pid];
    let err = null;
    try {
      if (m?.c === 'start') err = me?.host ? this.#start() : 'Only the host can start';
      else if (m?.c === 'descend') err = this.#descend(me);
      else if (m?.c === 'stockfloor') { if (me?.host && this.forging) this.forging.use(); }
      else if (m?.c === 'again') err = this.#again(me, m);
      else if (m?.c === 'try') err = this.#try(pid, m);
      else if (m?.c === 'roll') err = e.rollTry(pid, m.u);
      else err = e.cmd(pid, m);
    } catch (x) {
      console.error('table error', x);
      err = 'Something went wrong there. Try again.';
    }
    this.pump();
    return err;
  }

  #start() {
    if (this.e.s.g.phase !== 'lobby') return 'Already under way';
    if (!this.e.heroes.length) return 'Add at least one hero first';
    this.#forge(1);
    return null;
  }
  #descend(me) {
    if (!me) return 'Join the table first';
    if (!this.e.canDescend) return 'The way down is not open yet';
    const n = this.e.s.g.floor.n;
    if (n >= FLOORS) { this.e.finish(); return null; }
    this.#forge(n + 1);
    return null;
  }
  // After a defeat: try the same floor again as it was, or start over with the same heroes.
  #again(me, m) {
    if (!me?.host) return 'Only the host can do that';
    if (this.e.s.g.phase !== 'over') return 'The adventure is still going';
    const players = this.e.s.players;
    if (m.same && this.check && !this.e.s.g.won) {
      const back = JSON.parse(this.check.state);
      back.players = players;
      back.nlog = this.e.s.nlog;
      back.nid = Math.max(back.nid, this.e.s.nid);
      Object.assign(this.e.s, back);
      this.e.s.logs = {};
      this.e.startFloor(this.check.plan, this.check.seed);
      return null;
    }
    const heroes = this.e.heroes.map((h) => ({ pid: h.owner, cls: h.cls, anc: h.anc, name: h.name, color: h.color, fig: h.fig }));
    const { init, prompt } = this.e.s.g.opts;
    const fresh = new Engine(null, { rng: this.rng });
    fresh.s.players = players;
    fresh.s.nid = this.e.s.nid;
    fresh.s.nlog = this.e.s.nlog;
    fresh.s.g.opts = { init, prompt };
    fresh.s.g.dm = this.dm ? 'claude' : 'stock';
    fresh.sent = this.e.sent;
    this.e = fresh;
    for (const h of heroes) fresh.cmd(h.pid, { c: 'hero', ...h });
    return null;
  }

  async #forge(n) {
    const e = this.e, seed = 1 + Math.floor(this.rng() * 2 ** 31), layout = genFloor(seed);
    const story = Object.values(e.s.logs).filter((l) => ['title', 'dm', 'foe'].includes(l.k)).slice(-14).map((l) => l.t).join('\n');
    e.s.g.phase = 'forging';
    e.s.g.next = n;
    let raw = null;
    if (this.dm) {
      try {
        raw = await within(this.floorMs, (sig) => new Promise((ok, no) => {
          this.forging = { use: () => no(new Error('skipped')) };
          Promise.resolve(this.dm.floor(e, n, layout, story, sig)).then(ok, no);
          this.pump();
        }));
      } catch (x) {
        if (x?.message !== 'skipped') e.log('sys', 'The dungeon master lost their notes, so this floor comes from the old book.');
        this.#dmTrouble(x);
      }
      this.forging = null;
    }
    if (this.e !== e) return;
    const plan = checkPlan(raw || this.stock.floor(e, n, layout), layout);
    delete e.s.g.next;
    delete e.s.g.found;
    this.check = { state: JSON.stringify(e.s), plan, seed };
    (e.s.g.themes ||= []).push(plan.theme);
    e.startFloor(plan, seed);
    this.pump();
  }

  #try(pid, m) {
    const e = this.e, err = e.beginTry(pid, m);
    if (err) return err;
    const u = e.s.units[m.u], text = String(m.text).slice(0, 300);
    const brain = this.dm || this.stock;
    within(this.ruleMs, (sig) => brain.rule(e, u, text, sig))
      .catch((x) => { this.#dmTrouble(x); return this.stock.rule(e, u, text); })
      .then((raw) => {
        if (this.e !== e) return;
        const r = checkRuling(raw, e, u);
        const gives = (o) => o.effects.some((f) => f.do === 'item' || f.do === 'gold');
        if (gives(r.success) || gives(r.failure)) (e.s.g.found ||= []).push(e.roomOf(u));
        e.ruleTry(m.u, r);
        this.pump();
      })
      .catch((x) => { console.error('ruling failed', x); e.cancelTry(m.u, 'The moment passes. Try something else.'); this.pump(); });
    return null;
  }

  // Claude is gone for good (declined, no access): stop asking and say so once.
  #dmTrouble(x) {
    const dead = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'auth'];
    console.warn('dungeon master:', x?.code || x?.message || x);
    if (this.dm && dead.includes(x?.code)) {
      this.dm = null;
      this.e.s.g.dm = 'stock';
      this.e.log('sys', 'Claude is not available here, so the stock dungeon master takes the chair.');
    }
  }
  // Big moments get a line of narration, one at a time and never too often.
  #narrate() {
    const e = this.e, b = e.beat;
    if (!b) return;
    e.beat = null;
    const always = ['boss', 'lost', 'win', 'dead'].includes(b.k), now = Date.now();
    if (!this.dm || this.talking || (!always && now - this.lastBeat < this.beatGap)) return;
    this.talking = true;
    this.lastBeat = now;
    within(this.ruleMs, (sig) => this.dm.say(e, b, sig))
      .then((t) => { if (t && this.e === e) e.log('dm', t); })
      .catch((x) => this.#dmTrouble(x))
      .finally(() => { this.talking = false; if (this.e === e) this.pump(); });
  }
}
