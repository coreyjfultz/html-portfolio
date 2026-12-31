// Dungeon generation and grid geometry. The same seed always gives the same floor,
// so the host only has to send players a seed, never the map.
import { rngFrom, int, pick, shuffle, dist } from './util.js';

export const CW = 14, CH = 12, COLS = 3, ROWS = 3;
export const W = CW * COLS, H = CH * ROWS;
export const key = (x, y) => y * W + x;
export const inMap = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];

export function genFloor(seed, theme = 'crypt') {
  const rng = rngFrom(seed);
  const count = 7;
  const cells = Array.from({ length: COLS * ROWS }, (_, i) => ({ i, c: i % COLS, r: Math.floor(i / COLS) }));
  const near = (a) => cells.filter((b) => Math.abs(a.c - b.c) + Math.abs(a.r - b.r) === 1);

  // Grow a connected set of cells from a corner or edge.
  const start = pick(rng, cells.filter((c) => c.i !== 4));
  const used = [start], edges = [];
  while (used.length < count) {
    const from = pick(rng, used.slice(-3));
    const open = near(from).filter((n) => !used.includes(n));
    const src = open.length ? from : used.find((u) => near(u).some((n) => !used.includes(n)));
    const to = pick(rng, near(src).filter((n) => !used.includes(n)));
    used.push(to);
    edges.push([src.i, to.i]);
  }
  const depth = { [start.i]: 0 };
  for (const [a, b] of edges) depth[b] = depth[a] + 1;
  const degree = (i) => edges.filter((e) => e.includes(i)).length;
  const bossCell = [...used].filter((c) => c !== start && degree(c.i) === 1).sort((a, b) => depth[b.i] - depth[a.i])[0];
  // One loop gives the party a choice of route; it never shortcuts into the boss room.
  const extra = shuffle(rng, used.flatMap((a) => near(a).filter((b) => b.i > a.i && used.includes(b)).map((b) => [a.i, b.i])))
    .find(([a, b]) => !edges.some((e) => e.includes(a) && e.includes(b)) && a !== bossCell.i && b !== bossCell.i);
  if (extra) edges.push(extra);

  const tiles = new Int8Array(W * H).fill(-1); // -1 is solid; otherwise the room that owns the tile
  const block = new Uint8Array(W * H);         // scenery you cannot stand on
  const rooms = used.map((c, id) => {
    const w = int(rng, 8, 11), h = int(rng, 7, 9);
    const cx = c.c * CW + 6, cy = c.r * CH + 5; // corridors run along cx,cx+1 and cy,cy+1
    const x0 = Math.max(c.c * CW + 1, Math.min(cx - 2, c.c * CW + 1 + int(rng, 0, 12 - w)));
    const y0 = Math.max(c.r * CH + 1, Math.min(cy - 2, c.r * CH + 1 + int(rng, 0, 10 - h)));
    const x1 = Math.max(x0 + w - 1, cx + 3), y1 = Math.max(y0 + h - 1, cy + 3);
    return { id, cell: c.i, x0, y0, x1: Math.min(x1, c.c * CW + 12), y1: Math.min(y1, c.r * CH + 10), cx, cy, depth: depth[c.i], role: 'fight' };
  });
  const byCell = Object.fromEntries(rooms.map((r) => [r.cell, r]));
  for (const r of rooms) for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) tiles[key(x, y)] = r.id;

  // Clip some corners so rooms are not all plain boxes.
  for (const r of rooms) {
    if (rng() < 0.55) {
      const n = int(rng, 1, 2);
      for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        for (let a = 0; a < n; a++) for (let b = 0; b < n - a; b++) {
          tiles[key(sx ? r.x1 - a : r.x0 + a, sy ? r.y1 - b : r.y0 + b)] = -1;
        }
      }
    }
  }

  const doors = edges.map(([ai, bi], id) => {
    let a = byCell[ai], b = byCell[bi];
    if (a.depth > b.depth) [a, b] = [b, a];
    const horiz = a.cy === b.cy;
    const [lo, hi] = horiz ? (a.cx < b.cx ? [a, b] : [b, a]) : (a.cy < b.cy ? [a, b] : [b, a]);
    const from = horiz ? lo.x1 + 1 : lo.y1 + 1, to = horiz ? hi.x0 - 1 : hi.y0 - 1;
    for (let t = from; t <= to; t++) for (const o of [0, 1]) {
      const x = horiz ? t : a.cx + o, y = horiz ? a.cy + o : t;
      tiles[key(x, y)] = a.id;
    }
    const at = b === hi ? to : from;
    const cellsOf = [0, 1].map((o) => (horiz ? { x: at, y: a.cy + o } : { x: a.cx + o, y: at }));
    return { id: 'd' + id, a: a.id, b: b.id, horiz, cells: cellsOf };
  });

  // Roles: somewhere to begin, someone to meet, something to steal, something to survive.
  const startRoom = byCell[start.i], boss = byCell[bossCell.i];
  startRoom.role = 'start';
  boss.role = 'boss';
  const mid = shuffle(rng, rooms.filter((r) => r.role === 'fight'));
  mid[0].role = 'parley';
  mid[1].role = 'vault'; // guarded treasure

  const props = [];
  const free = (x, y) => inMap(x, y) && tiles[key(x, y)] >= 0 && !block[key(x, y)];
  const onLane = (r, x, y) => (x >= r.cx - 1 && x <= r.cx + 2) || (y >= r.cy - 1 && y <= r.cy + 2);
  // Scenery may never seal off part of a room, or be out of arm's reach itself.
  const connected = (r) => {
    const open = [];
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (free(x, y)) open.push(key(x, y));
    const seen = new Set([key(r.cx, r.cy)]), todo = [[r.cx, r.cy]];
    while (todo.length) {
      const [x, y] = todo.pop();
      for (const [dx, dy] of N4) {
        const k = key(x + dx, y + dy);
        if (free(x + dx, y + dy) && !seen.has(k)) { seen.add(k); todo.push([x + dx, y + dy]); }
      }
    }
    return open.every((k) => seen.has(k)) && props.every((p) => p.room !== r.id || N4.some(([dx, dy]) => seen.has(key(p.x + dx, p.y + dy))));
  };
  const addProp = (r, type, x, y, solid = true) => {
    const p = { id: 'o' + props.length, type, room: r.id, x, y };
    props.push(p);
    if (!solid) return;
    block[key(x, y)] = 1;
    if (!connected(r)) { props.pop(); block[key(x, y)] = 0; }
  };
  const wallSpots = (r) => {
    const out = [];
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
      const edge = x === r.x0 || x === r.x1 || y === r.y0 || y === r.y1;
      if (edge && free(x, y) && !onLane(r, x, y)) out.push({ x, y });
    }
    return shuffle(rng, out);
  };
  for (const r of rooms) {
    if (r.x1 - r.x0 >= 8 && rng() < 0.6) {
      for (const [px, py] of [[r.cx - 2, r.cy - 2], [r.cx + 3, r.cy - 2], [r.cx - 2, r.cy + 3], [r.cx + 3, r.cy + 3]]) {
        if (px > r.x0 && px < r.x1 && py > r.y0 && py < r.y1 && free(px, py)) addProp(r, 'pillar', px, py);
      }
    }
    const spots = wallSpots(r);
    const take = () => spots.pop();
    const put = (type, solid) => { const s = take(); if (s) addProp(r, type, s.x, s.y, solid); };
    put('brazier');
    if (r.role === 'vault') { put('chest'); put('chest'); put('trap', false); }
    if (r.role === 'parley') { put('shrine'); put('shelf'); }
    if (r.role === 'boss') { put('chest'); put('brazier'); }
    if (r.role === 'fight') { put('barrel'); if (rng() < 0.6) put('chest'); }
    const deco = { crypt: 'coffin', cavern: 'mushrooms', keep: 'crate', forge: 'anvil', temple: 'statue' }[theme];
    for (let i = int(rng, 1, 3); i > 0; i--) put(deco);
    if (r.role === 'fight' && rng() < 0.7) {
      const x = int(rng, r.x0 + 1, r.x1 - 1), y = int(rng, r.y0 + 1, r.y1 - 1);
      if (free(x, y) && !props.some((p) => p.x === x && p.y === y)) addProp(r, 'trap', x, y, false);
    }
  }
  return { seed, theme, tiles, block, rooms, doors, props, start: startRoom.id, boss: boss.id };
}

// A live view of the grid: the generated floor plus which doors are open and which props are gone.
export class Grid {
  constructor(floor) {
    this.f = floor;
    this.shut = new Map();
    for (const d of floor.doors) for (const c of d.cells) this.shut.set(key(c.x, c.y), d.id);
    this.gone = new Set();
    this.propAt = new Map(floor.props.filter((p) => p.type !== 'trap').map((p) => [key(p.x, p.y), p]));
  }
  open(id) { for (const c of this.f.doors.find((d) => d.id === id).cells) this.shut.delete(key(c.x, c.y)); }
  removeProp(p) { this.gone.add(key(p.x, p.y)); }
  floor(x, y) { return inMap(x, y) && this.f.tiles[key(x, y)] >= 0; }
  walk(x, y) {
    const k = key(x, y);
    return this.floor(x, y) && !this.shut.has(k) && (!this.f.block[k] || this.gone.has(k));
  }
  see(x, y) {
    if (!this.floor(x, y) || this.shut.has(key(x, y))) return false;
    const p = this.propAt.get(key(x, y));
    return !p || p.type !== 'pillar';
  }
  step(x, y, nx, ny) {
    if (!this.walk(nx, ny)) return false;
    return nx === x || ny === y || this.walk(nx, y) || this.walk(x, ny);
  }
  // Clear if a line between the two tile centres crosses nothing solid, in either direction.
  los(a, b) { return this.#ray(a, b) || this.#ray(b, a); }
  #ray(a, b) {
    const n = dist(a, b);
    for (let i = 1; i < n; i++) {
      const x = Math.round(a.x + ((b.x - a.x) * i) / n), y = Math.round(a.y + ((b.y - a.y) * i) / n);
      if (!this.see(x, y)) return false;
    }
    return true;
  }
  // Breadth-first reach. `pass(x,y)` says whether a tile can be crossed. Returns Map key -> {x,y,d,p}.
  reach(from, max, pass) {
    const out = new Map([[key(from.x, from.y), { x: from.x, y: from.y, d: 0, p: null }]]);
    let front = [out.values().next().value];
    while (front.length) {
      const next = [];
      for (const n of front) {
        if (n.d >= max) continue;
        for (const [dx, dy] of N8) {
          const x = n.x + dx, y = n.y + dy;
          if (!inMap(x, y) || out.has(key(x, y)) || !this.step(n.x, n.y, x, y) || !pass(x, y)) continue;
          const node = { x, y, d: n.d + 1, p: n };
          out.set(key(x, y), node);
          next.push(node);
        }
      }
      front = next;
    }
    return out;
  }
}
export function pathTo(node) {
  const path = [];
  for (let n = node; n && n.p; n = n.p) path.unshift({ x: n.x, y: n.y });
  return path;
}

// Which tiles an area ability covers. Shared by the rules and by the on-screen preview.
export function areaCells(grid, ab, from, to) {
  const cells = [];
  const { s, r } = ab.area;
  if (s === 'burst') {
    const c = ab.at === 'self' ? from : to;
    for (let y = c.y - r; y <= c.y + r; y++) for (let x = c.x - r; x <= c.x + r; x++) {
      if (r > 1 && Math.hypot(x - c.x, y - c.y) > r + 0.5) continue;
      if (grid.floor(x, y) && (dist(c, { x, y }) <= 1 || grid.los(c, { x, y }))) cells.push({ x, y });
    }
    return cells;
  }
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const ux = (to.x - from.x) / len, uy = (to.y - from.y) / len;
  for (let y = from.y - r; y <= from.y + r; y++) for (let x = from.x - r; x <= from.x + r; x++) {
    if (x === from.x && y === from.y) continue;
    const dx = x - from.x, dy = y - from.y, along = dx * ux + dy * uy, off = Math.abs(dx * uy - dy * ux);
    const inside = s === 'cone' ? along > 0 && Math.hypot(dx, dy) <= r + 0.5 && off <= along * 0.75 + 0.1 : along > 0 && along <= r + 0.3 && off <= 0.55;
    if (inside && grid.floor(x, y) && grid.los(from, { x, y })) cells.push({ x, y });
  }
  return cells;
}
