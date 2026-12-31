// How players reach the table. Every connection looks the same to the game:
//   conn.send(command) · conn.on({ items, err, status })
// LocalConn: this page is the table. RoomConn: a friend's page is, reached through the live room
// of the shared page. WsConn: the Node server is.
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => 'BCDFGHJKLMNPQRSTVWXZ'[b % 20]).join('');
const bytes = (s) => new TextEncoder().encode(s).length;

export class LocalConn {
  constructor(host, pid = 'p1') { Object.assign(this, { host, pid }); }
  on(h) { this.h = h; }
  open(name) {
    this.host.handle(this.pid, { c: 'join', name, host: true });
    this.h.items([this.host.snapshot()]);
    this.h.status('open');
  }
  deliver(items) { this.h?.items(items); }
  send(m) { const err = this.host.handle(this.pid, m); if (err) this.h.err(err); }
  close() {}
}

// ---- the live room ------------------------------------------------------------------------------
// Room messages can be dropped and hold at most 4 KB, so:
//  * players keep unanswered commands in their presence until the host's presence acknowledges them;
//  * the host numbers its messages, and a player who sees a gap asks for a fresh snapshot.
const LIMIT = 3600;
export function pack(json) {
  const out = [];
  for (let i = 0; i < json.length;) {
    let n = 2600;
    while (bytes(JSON.stringify(json.slice(i, i + n))) > LIMIT - 120) n = Math.floor(n * 0.7);
    out.push(json.slice(i, i + n));
    i += n;
  }
  return out;
}

export class RoomHost {
  // room: the named room for this table. lobby: the shared room, where open tables are listed.
  constructor({ room, lobby, host, code, name, keys = {}, onKeys, gap = 50 }) {
    Object.assign(this, { room, lobby, host, code, name, keys, onKeys, gap });
    this.epoch = newKey().slice(0, 6);
    this.q = 0;
    this.items = [];
    this.wire = [];
    this.acks = {};
    this.syncs = {};
    this.live = {};
    this.denied = null;
    this.timer = setInterval(() => this.#pump(), gap);
    this.off = room.onPeers((c) => this.#peers(c), (e) => { this.denied = e.code; });
    this.#say();
  }
  deliver(items) { if (Object.keys(this.live).length) this.items.push(...items); this.#list(); }
  #say() { this.room.presence({ host: 1, e: this.epoch, q: this.q, ack: this.acks, who: this.live }).catch(() => {}); }
  #list() {
    const e = this.host.e, sig = [e.heroes.length, e.s.g.phase].join();
    if (sig === this.sig) return;
    this.sig = sig;
    this.lobby.presence({ table: { code: this.code, name: this.name, n: e.heroes.length, ph: e.s.g.phase } }).catch(() => {});
  }
  pidFor(k) {
    if (!this.keys[k]) { this.keys[k] = 'p' + (Object.keys(this.keys).length + 2); this.onKeys?.(this.keys); }
    return this.keys[k];
  }
  #peers({ peers, left }) {
    let acked = false;
    for (const p of peers) {
      const d = p.presence;
      if (p.sameTab || typeof d.k !== 'string' || !/^[0-9a-f]{24}$/.test(d.k)) continue;
      if (!this.live[p.peer] && Object.keys(this.live).length >= 24) continue;
      const pid = this.pidFor(d.k);
      if (this.live[p.peer] !== pid) { this.live[p.peer] = pid; acked = true; }
      for (const c of Array.isArray(d.q) ? d.q : []) {
        if (!(c?.n > (this.acks[p.peer] || 0))) continue;
        this.acks[p.peer] = c.n;
        acked = true;
        const m = c.m && typeof c.m === 'object' ? { ...c.m, host: false } : null;
        const err = this.host.handle(pid, m);
        if (err) this.room.emit('e', { to: p.peer, err }).catch(() => {});
      }
      if (d.sync && d.sync !== this.syncs[p.peer]) { this.syncs[p.peer] = d.sync; this.snap = true; }
    }
    for (const p of left) {
      const pid = this.live[p.peer];
      delete this.live[p.peer]; delete this.acks[p.peer]; delete this.syncs[p.peer];
      if (pid && !Object.values(this.live).includes(pid)) this.host.handle(pid, { c: 'left' });
    }
    if (acked || left.length) this.#say();
  }
  #pump() {
    if (!this.wire.length) {
      if (this.snap) { this.snap = false; this.items = [this.host.snapshot()]; }
      if (!this.items.length) { if (this.told !== this.q) { this.told = this.q; this.#say(); } return; }
      const parts = pack(JSON.stringify(this.items)), fresh = !!this.items[0].snap;
      this.items = [];
      this.wire = parts.map((s, i) => ({ s, b: i ? 0 : fresh ? 2 : 1, z: i === parts.length - 1 ? 1 : 0 }));
    }
    const w = this.wire.shift();
    this.room.emit('s', { e: this.epoch, q: ++this.q, ...w }).catch((x) => { if (x?.code === 'not_permitted') this.denied = x.code; });
  }
  close() { clearInterval(this.timer); this.off?.(); this.lobby.presence({ table: null }).catch(() => {}); this.room.leave?.(); }
}

export class RoomConn {
  constructor({ room, key }) { Object.assign(this, { room, key }); this.n = 0; this.out = []; this.buf = ''; this.seq = -1; this.synced = false; this.tries = 0; }
  on(h) { this.h = h; }
  open(name) {
    this.name = name;
    this.room.on('s', (m) => this.#hear(m));
    this.room.on('e', (m) => { if (m.peer === this.boss && m.data?.to === this.peer) this.h.err(String(m.data.err).slice(0, 200)); });
    this.off = this.room.onPeers((c) => this.#peers(c), () => this.h.status('lost'));
    this.timer = setInterval(() => this.#check(), 2500);
    this.h.status('waiting');
  }
  send(m) { this.out.push({ n: ++this.n, m }); this.#push(); }
  #push(extra = {}) { this.room.presence({ k: this.key, q: this.out.slice(0, 4), ...extra }).catch(() => {}); }
  #resync() { this.synced = false; this.buf = ''; this.askedAt = Date.now(); this.#push({ sync: newKey().slice(0, 8) }); }
  #peers({ peers }) {
    this.peer ||= peers.find((p) => p.sameTab)?.peer;
    const hosts = peers.filter((p) => p.presence.host === 1 && !p.sameTab);
    const h = hosts.find((p) => p.peer === this.boss) || hosts[0];
    if (!h) { if (this.boss) { this.boss = null; this.synced = false; this.h.status('hostgone'); } return; }
    if (h.peer !== this.boss || h.presence.e !== this.epoch) {
      this.boss = h.peer; this.epoch = h.presence.e; this.seq = -1;
      this.out = [];
      this.send({ c: 'join', name: this.name });
      this.#resync();
      return;
    }
    const pid = h.presence.who?.[this.peer];
    if (pid && pid !== this.pid) { this.pid = pid; this.h.you?.({ you: pid }); }
    const ack = h.presence.ack?.[this.peer] || 0, before = this.out.length;
    this.out = this.out.filter((c) => c.n > ack);
    if (this.out.length !== before) this.#push();
    this.top = h.presence.q;
  }
  #hear(m) {
    if (m.peer !== this.boss || m.data?.e !== this.epoch) return;
    const { q, s, b, z } = m.data;
    if (!this.synced) { if (b !== 2) return; this.synced = true; this.seq = q - 1; }
    if (q !== this.seq + 1) return this.#resync();
    this.seq = q;
    this.buf = b ? s : this.buf + s;
    if (!z) return;
    let items;
    try { items = JSON.parse(this.buf); } catch { return this.#resync(); }
    this.buf = '';
    this.h.items(items);
    if (items[0]?.snap) this.h.status('open');
  }
  #check() {
    if (!this.boss) return;
    if (!this.synced) { if (Date.now() - this.askedAt > 5000) this.#resync(); } else if (this.top > this.seq) { if (this.behind === this.seq) this.#resync(); this.behind = this.seq; }
  }
  close() { clearInterval(this.timer); this.off?.(); this.room.leave?.(); }
}

// ---- the Node server ----------------------------------------------------------------------------
export class WsConn {
  constructor({ url, code, key }) { Object.assign(this, { url, code, key }); this.wait = 500; }
  on(h) { this.h = h; }
  open(name) { this.name = name; this.#dial(); }
  #dial() {
    const ws = (this.ws = new WebSocket(this.url));
    ws.onopen = () => { this.wait = 500; ws.send(JSON.stringify({ hello: 1, code: this.code, key: this.key, name: this.name })); };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.you) { this.pid = m.you; this.code = m.code; this.h.you?.(m); }
      if (m.items) { this.h.items(m.items); if (m.items[0]?.snap) this.h.status('open'); }
      if (m.err) this.h.err(m.err);
      if (m.gone) { this.dead = true; this.h.status('nosuch', m.gone); }
    };
    ws.onclose = () => {
      if (this.dead) return;
      this.h.status('lost');
      setTimeout(() => this.dead || this.#dial(), this.wait = Math.min(this.wait * 1.7, 8000));
    };
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); else this.h.err('Reconnecting. Try that again in a moment.'); }
  close() { this.dead = true; this.ws?.close(); }
}
