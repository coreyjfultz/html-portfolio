// The card on the table for whatever the hero has stopped at: a strange altar, a shopkeeper, a
// locked door. Also the little map. Both only show; the rules live in engine.js and encounters.js.
import { ABILITIES, LOOT, STAT_NAMES, CLASSES } from './data.js';
import { cardFor } from './encounters.js';
import { propDist, key, W, H, GRASS, COBBLE, PLANK, DIRT, BRIDGE, POOL } from './map.js';
import { dist } from './util.js';
import { $, h, fill, icon, iconFor, play } from './ui.js';

const signed = (n) => (n < 0 ? `− ${-n}` : `+ ${n}`);
export const bonus = (u, stat) => (u.st[stat] || 0) + (CLASSES[u.cls].saves.includes(stat) || CLASSES[u.cls].main === stat ? u.pb : 0) + (u.anc === 'human' ? 1 : 0);
export const chance = (u, stat, dc) => Math.round(Math.max(0.05, Math.min(0.95, (21 - (dc - bonus(u, stat))) / 20)) * 100);
const DOORS = {
  locked: { n: 'A locked door', text: 'Iron-bound oak, and a lock somebody has looked after. The key will not be far away.', opts: [{ id: 'pick', n: 'Pick the lock', check: ['dex', 13] }, { id: 'force', n: 'Put a shoulder to it', check: ['str', 15] }] },
  gate: { n: 'A barred gate', text: 'A portcullis, thick as your wrist. There is a chain in the wall, so there must be a lever at the end of it.', opts: [{ id: 'lift', n: 'Lift it with your bare hands', check: ['str', 18] }] },
};

export class Cards {
  constructor(game) { this.game = game; this.at = null; this.said = null; }
  // What this hero would see on the card for a prop, a person or a door, or null for nothing.
  look(id, u = this.game.hero) {
    const { s, board } = this.game, f = board.f, g = s.g;
    if (!u || !f) return null;
    const who = s.u[id];
    if (who) return who.side === 'npc' ? { ...(cardFor(who, who, u, g.gold) || { n: who.name, text: who.about, opts: [] }), who, far: dist(who, u) > 2 } : null;
    const d = f.doors.find((x) => x.id === id), st = s.o[id] || {};
    if (d) {
      if (s.d[id] || st.free || !DOORS[d.kind]) return null;
      const c = DOORS[d.kind];
      return { ...c, door: d, far: !d.cells.some((x) => dist(x, u) <= 1), opts: c.opts.map((x) => ({ ...x, off: st.tried?.[x.id]?.includes(u.id) ? `${u.name} has tried` : '' })) };
    }
    const p = f.props.find((x) => x.id === id);
    if (!p || !s.r[p.room]) return null;
    let c = cardFor(p, st, u, g.gold);
    if (p.type === 'board' && f.town) {
      c ||= { n: 'The notice board', text: 'Lost cat. Found cat. Found a different cat.', opts: [] };
      c = { ...c, more: g.hook ? [g.hook.title, g.hook.intro] : ['By order of the council', 'The clerk is still writing the next notice. The ink is wet. Come back in a moment.'] };
    }
    return c && { ...c, prop: p, far: propDist(p, u) > 1 };
  }
  open(id) { this.at = id; this.said = null; play('tiles'); this.draw(); this.game.refresh(); }
  close() { this.at = null; this.said = null; this.draw(); }
  // The host says how it went.
  tell(f) { if (this.at === f.o) { this.said = { ok: f.ok, say: f.say }; this.draw(); } }
  choose(c, x) {
    const g = this.game, u = g.hero, id = this.at, cmd = c.door ? { c: 'act', u: u.id, k: 'door', id, o: x.id } : { c: 'act', u: u.id, k: 'use', id, o: x.id };
    if (x.off || g.dice || !g.ready(u)) return;
    this.said = null;
    if (!x.check) { g.send(cmd); return; }
    const [stat, dc] = x.check;
    g.hold({ u: u.id, cmd, free: true, title: x.n, sub: `${STAT_NAMES[stat]}: d20 ${signed(bonus(u, stat))}, needs ${dc}. ${chance(u, stat, dc)}% chance` });
  }
  draw() {
    const el = $('card'), g = this.game, u = g.hero, c = this.at && g.playing && !g.fighting && this.look(this.at);
    if (this.at && !this.said && (!c || c.far)) this.at = null;
    if (!this.at || (!c && !this.said)) { el.hidden = true; this.at = null; return; }
    if (c && !c.far) this.last = c; // when it is over there is still something to read
    const k = c && !c.far ? c : { ...this.last, opts: [], who: null, over: 1 }, busy = !g.ready(u) || !!g.dice || !!g.running;
    const opt = (x) => h('li', {}, h('button', { id: 'opt-' + x.id, disabled: busy || !!x.off, onclick: () => this.choose(k, x) }, h('span', { class: 'nm' }, x.n),
      h('span', { class: 'odds' }, x.off ? x.off : [x.gold ? h('span', { class: 'cost' }, icon('coins'), String(x.gold)) : null, x.check ? `${STAT_NAMES[x.check[0]]}, ${chance(u, ...x.check)}%` : null])));
    const shop = k.who?.shop && Object.entries(k.who.shop).map(([id, n]) => {
      const it = LOOT[id], ab = ABILITIES[id], no = n < 1 ? 'Sold out' : it.cost > g.g.gold ? 'Not enough gold' : '';
      return h('li', { class: 'ware' }, icon(ab ? iconFor(ab) : { keenedge: 'whetstone', wardring: 'ring', boots: 'boot', heartstone: 'heal' }[id] || 'item'), h('span', { class: 'nm' }, it.n), h('span', { class: 'what' }, [`${(it.text || ab?.text || '').replace(/\.$/, '')}.`, n > 0 ? `${n} left.` : ''].join(' ')),
        h('button', { id: 'buy-' + id, disabled: busy || !!no, 'aria-label': `Buy ${it.n} for ${it.cost} gold${no ? `. ${no}` : ''}`, title: no || null, onclick: () => { g.send({ c: 'act', u: u.id, k: 'buy', id: this.at, item: id }); } }, n < 1 ? 'Sold out' : [icon('coins'), String(it.cost)]));
    });
    fill(el, h('div', { class: 'top' }, k.who ? g.face(k.who) : null, h('h2', {}, k.n), h('button', { id: 'cardx', class: 'quiet', 'aria-label': 'Close', onclick: () => this.close() }, icon('x'))),
      this.said ? null : h('p', { class: 'text' }, k.text),
      k.more && !this.said ? h('div', { class: 'notice' }, h('b', {}, k.more[0]), h('p', {}, k.more[1])) : null,
      this.said ? h('p', { class: 'said ' + (this.said.ok ? 'yes' : 'no') }, this.said.say) : null,
      shop?.length ? [h('h3', {}, 'For sale'), h('ul', { class: 'wares' }, shop)] : null,
      k.opts.length ? h('ul', { class: 'opts' }, k.opts.map(opt)) : null,
      h('div', { class: 'foot' }, shop?.length ? h('span', { class: 'gold' }, icon('coins'), `${g.g.gold} gold in the purse`) : null, h('button', { id: 'cardout', class: k.opts.length || shop?.length ? 'quiet' : 'primary', onclick: () => this.close() }, k.over || !k.opts.length ? 'Carry on' : 'Leave it')));
    el.hidden = false;
  }
}

// ---- the map ----------------------------------------------------------------------------------------
const INK = { [GRASS]: '#5f7040', [COBBLE]: '#8d7f6c', [PLANK]: '#7e5a38', [DIRT]: '#76603f', [BRIDGE]: '#a37a4a' };
const WET = { forge: '#d9581e', crypt: '#0b0a10' };
export class MiniMap {
  constructor(game) {
    this.game = game; this.c = $('map');
    this.c.addEventListener('click', (e) => { const r = this.c.getBoundingClientRect(), v = this.view; if (!v) return; game.board.focus(v.x + ((e.clientX - r.left) / r.width) * v.w, v.y + ((e.clientY - r.top) / r.height) * v.h); });
  }
  draw() {
    const { s, board } = this.game, f = board.f;
    if (!f || !this.c.offsetWidth) return;
    // The whole sheet at first, so its size gives nothing away.
    const w = this.c.offsetWidth, d = Math.min(2, devicePixelRatio || 1), hh = Math.round((w * H) / W), z = (w * d) / W, x = this.c.getContext('2d');
    if (this.c.width !== Math.round(w * d)) { this.c.width = Math.round(w * d); this.c.height = Math.round(hh * d); }
    this.view = { x: -0.5, y: -0.5, w: W, h: H };
    x.clearRect(0, 0, this.c.width, this.c.height);
    const box = (a, b, c, e, col) => { x.fillStyle = col; x.fillRect(a * z, b * z, c * z + 0.6, e * z + 0.6); };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = key(i, j), t = f.tiles[k];
      if (!(t >= 0) || !s.r[t]) continue;
      const m = f.mat[k];
      box(i, j, 1, 1, m === POOL ? WET[f.theme] || '#3b7480' : INK[m] || '#8a7d6b');
    }
    for (const o of f.houses) if (!s.r[o.room]) box(o.x, o.y, o.w, o.h, o.roof);
    for (const q of f.doors) {
      const st = s.o[q.id] || {};
      if ((!s.r[q.a] && !s.r[q.b]) || (q.kind === 'secret' && !st.seen && !s.d[q.id])) continue;
      for (const c of q.cells) box(c.x, c.y, 1, 1, s.d[q.id] ? '#8a7d6b' : ['locked', 'gate'].includes(q.kind) && !st.free ? '#ff8465' : '#ffcb6b');
    }
    const dot = (a, b, r, col, edge = '#120a06') => { x.beginPath(); x.arc((a + 0.5) * z, (b + 0.5) * z, r * d, 0, 7); x.fillStyle = col; x.fill(); x.lineWidth = d; x.strokeStyle = edge; x.stroke(); };
    for (const p of f.props) if (s.r[p.room] && ['stairs', 'exit', 'key', 'lever'].includes(p.type) && !s.o[p.id]?.gone && !s.o[p.id]?.used) dot(p.x + ((p.w || 1) - 1) / 2, p.y, 3, '#fff3dc');
    for (const u of this.game.units) if (!u.dead) { if (u.side === 'hero') dot(u.x, u.y, 4, u.color, '#fff'); else dot(u.x, u.y, u.boss ? 4.5 : 2.6, u.side === 'foe' ? '#e0402c' : '#9fdcff'); }
  }
}
