// Dungeon and town generation, and grid geometry. The same seed always gives the same floor, so the
// host only has to send players a seed, never the map.
import { rngFrom, int, pick, shuffle, dist } from './util.js';
import { RIDDLES } from './encounters.js';

export const CW = 14, CH = 12, COLS = 4, ROWS = 3;
export const W = CW * COLS, H = CH * ROWS;
export const key = (x, y) => y * W + x;
export const inMap = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
export const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];
// What a tile is made of. BARE is whatever the theme's floor is; POOL cannot be walked on.
export const BARE = 0, GRASS = 1, COBBLE = 2, PLANK = 3, DIRT = 4, BRIDGE = 5, POOL = 6;
const TALL = ['pillar', 'tree', 'boulder']; // you cannot see past these
export const ROOMS = 10;

const blank = (seed, theme) => ({ seed, theme, tiles: new Int8Array(W * H).fill(-1), block: new Uint8Array(W * H), mat: new Uint8Array(W * H), rooms: [], doors: [], props: [], houses: [] });
// Every tile a prop stands on, and how far a hero is from it.
export const cellsOf = (p) => { const out = []; for (let b = 0; b < (p.h || 1); b++) for (let a = 0; a < (p.w || 1); a++) out.push({ x: p.x + a, y: p.y + b }); return out; };
export const propDist = (p, u) => Math.min(...cellsOf(p).map((c) => dist(c, u)));

// ---- the dungeon ----------------------------------------------------------------------------------
const SHAPES = { crypt: ['clip', 'cross', 'round', 'hall', 'ell', 'niche'], cavern: ['cave'], wilds: ['cave'], keep: ['clip', 'ell', 'hall', 'niche'], forge: ['clip', 'round', 'cross', 'ell'], temple: ['round', 'cross', 'niche', 'hall'] };
// The outline of a room inside its box.
function outline(rng, kind, r) {
  const mx = (r.x0 + r.x1) / 2, my = (r.y0 + r.y1) / 2, hw = (r.x1 - r.x0 + 1) / 2, hh = (r.y1 - r.y0 + 1) / 2, a = rng() * 6.28, b = rng() * 6.28, c = rng() * 6.28, n = int(rng, 1, 2), qx = rng() < 0.5 ? -1 : 1, qy = rng() < 0.5 ? -1 : 1;
  return (x, y) => {
    const u = (x - mx) / hw, v = (y - my) / hh, t = Math.atan2(v, u), ex = Math.min(x - r.x0, r.x1 - x), ey = Math.min(y - r.y0, r.y1 - y);
    if (kind === 'round') return Math.abs(u) ** 2.5 + Math.abs(v) ** 2.5 <= 1;
    if (kind === 'cave') return Math.hypot(u, v) <= 0.92 + 0.17 * Math.sin(t * 2 + a) + 0.13 * Math.sin(t * 3 + b) + 0.1 * Math.sin(t * 5 + c);
    if (kind === 'cross') return Math.abs(x - r.cx - 0.5) <= 2.5 || Math.abs(y - r.cy - 0.5) <= 2.5;
    if (kind === 'ell') return !((x - r.cx - 0.5) * qx > 2 && (y - r.cy - 0.5) * qy > 1.6);
    if (kind === 'niche') return (ex > 0 && ey > 0) || (ex > 0 ? x % 3 !== 0 : ey > 0 && y % 3 !== 0);
    if (kind === 'clip') return ex + ey >= n;
    return true;
  };
}

export function genFloor(seed, theme = 'crypt') {
  if (theme === 'town') return genTown(seed);
  const rng = rngFrom(seed), f = blank(seed, theme), { tiles, block, mat, props } = f;
  const cells = Array.from({ length: COLS * ROWS }, (_, i) => ({ i, c: i % COLS, r: Math.floor(i / COLS) }));
  const near = (a) => cells.filter((b) => Math.abs(a.c - b.c) + Math.abs(a.r - b.r) === 1);

  // Grow a connected set of cells from a corner or edge until it has enough dead ends to hide things in.
  let start, used, edges, depth, ends, bossCell;
  for (let go = 0; go < 80; go++) {
    start = pick(rng, cells.filter((c) => c.c === 0 || c.c === COLS - 1));
    used = [start]; edges = [];
    while (used.length < ROOMS) {
      const from = pick(rng, used.slice(-3)), open = near(from).filter((n) => !used.includes(n));
      const src = open.length ? from : pick(rng, used.filter((u) => near(u).some((n) => !used.includes(n)))), to = pick(rng, near(src).filter((n) => !used.includes(n)));
      used.push(to); edges.push([src.i, to.i]);
    }
    depth = { [start.i]: 0 };
    for (const [a, b] of edges) depth[b] = depth[a] + 1;
    ends = used.filter((c) => c !== start && edges.filter((e) => e.includes(c.i)).length === 1).sort((a, b) => depth[b.i] - depth[a.i]);
    bossCell = ends[0];
    if (ends.length >= 3 && depth[bossCell.i] >= 4) break;
  }
  const others = shuffle(rng, ends.slice(1)), hidden = others[0], strong = others[1] || null;
  // Loops give the party a choice of route. They never shortcut into the boss room or the hidden one.
  const shut = [bossCell.i, hidden?.i, strong?.i];
  const extra = shuffle(rng, used.flatMap((a) => near(a).filter((b) => b.i > a.i && used.includes(b)).map((b) => [a.i, b.i])))
    .filter(([a, b]) => !edges.some((e) => e.includes(a) && e.includes(b)) && !shut.includes(a) && !shut.includes(b)).slice(0, 2);
  edges.push(...extra);

  const rooms = (f.rooms = used.map((c, id) => {
    const cx = c.c * CW + 6, cy = c.r * CH + 5, big = c === bossCell, small = c === hidden; // corridors run along cx,cx+1 and cy,cy+1
    const w = big ? 12 : small ? 6 : int(rng, 9, 12), h = big ? 10 : small ? 6 : int(rng, 7, 10);
    const x0 = Math.max(c.c * CW + 1, Math.min(cx - 2, c.c * CW + 1 + int(rng, 0, 12 - w))), y0 = Math.max(c.r * CH + 1, Math.min(cy - 2, c.r * CH + 1 + int(rng, 0, 10 - h)));
    const x1 = Math.min(Math.max(x0 + w - 1, cx + 3), c.c * CW + 12), y1 = Math.min(Math.max(y0 + h - 1, cy + 3), c.r * CH + 10);
    return { id, cell: c.i, x0, y0, x1, y1, cx, cy, depth: depth[c.i], role: 'fight' };
  }));
  const byCell = Object.fromEntries(rooms.map((r) => [r.cell, r]));
  const organic = theme === 'cavern' || theme === 'wilds';

  // Which way each room's corridors leave, so its outline never pinches them off.
  const ways = Object.fromEntries(rooms.map((r) => [r.id, []]));
  for (const [ai, bi] of edges) { const a = byCell[ai], b = byCell[bi], d = [Math.sign(b.cx - a.cx), Math.sign(b.cy - a.cy)]; ways[a.id].push(d); ways[b.id].push([-d[0], -d[1]]); }
  for (const r of rooms) {
    const inside = outline(rng, r.cell === bossCell.i ? (organic ? 'cave' : 'clip') : pick(rng, SHAPES[theme] || SHAPES.crypt), r);
    const lane = (x, y) => ways[r.id].some(([dx, dy]) => (dx ? (y === r.cy || y === r.cy + 1) && (x - r.cx) * dx >= 0 : (x === r.cx || x === r.cx + 1) && (y - r.cy) * dy >= 0));
    const core = (x, y) => x >= r.cx - 1 && x <= r.cx + 2 && y >= r.cy - 1 && y <= r.cy + 2;
    const keep = new Set(), todo = [[r.cx, r.cy]], is = (x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && (core(x, y) || lane(x, y) || inside(x, y));
    keep.add(key(r.cx, r.cy));
    while (todo.length) { const [x, y] = todo.pop(); for (const [dx, dy] of N4) { const k = key(x + dx, y + dy); if (!keep.has(k) && is(x + dx, y + dy)) { keep.add(k); todo.push([x + dx, y + dy]); } } }
    for (const k of keep) tiles[k] = r.id;
  }

  f.doors = edges.map(([ai, bi], id) => {
    let a = byCell[ai], b = byCell[bi];
    if (a.depth > b.depth) [a, b] = [b, a];
    const kind = b.cell === hidden?.i ? 'secret' : b.cell === strong?.i ? 'locked' : b.cell === bossCell.i ? 'gate' : 'door';
    const horiz = a.cy === b.cy, [lo, hi] = horiz ? (a.cx < b.cx ? [a, b] : [b, a]) : (a.cy < b.cy ? [a, b] : [b, a]);
    const from = horiz ? lo.x1 + 1 : lo.y1 + 1, to = horiz ? hi.x0 - 1 : hi.y0 - 1;
    // A door stands at the far end of its corridor. A secret one is flush with the near wall, and keeps its corridor to itself.
    const at = (kind === 'secret') === (b === hi) ? from : to, own = kind === 'secret' ? b.id : a.id;
    for (let t = from; t <= to; t++) for (const o of organic && t !== at ? [0, 1, ...(rng() < 0.4 ? [2] : []), ...(rng() < 0.4 ? [-1] : [])] : [0, 1]) tiles[horiz ? key(t, a.cy + o) : key(a.cx + o, t)] = own;
    return { id: 'd' + id, a: a.id, b: b.id, kind, horiz, cells: [0, 1].map((o) => (horiz ? { x: at, y: a.cy + o } : { x: a.cx + o, y: at })) };
  });

  // Roles: somewhere to begin, someone to meet, something to steal, something to survive, something odd.
  const startRoom = byCell[start.i], boss = byCell[bossCell.i];
  startRoom.role = 'start'; boss.role = 'boss';
  if (hidden) byCell[hidden.i].role = 'cache';
  const mid = shuffle(rng, rooms.filter((r) => r.role === 'fight'));
  const vault = strong ? byCell[strong.i] : mid[0];
  vault.role = 'vault';
  const rest = mid.filter((r) => r !== vault);
  rest[0].role = 'parley';
  const spare = rest.slice(1), odd = spare.slice(0, Math.max(0, spare.length - 3));
  odd.forEach((r) => { r.role = 'event'; });

  // Rooms that can be reached without opening anything special, for keys and levers.
  const plain = new Set([startRoom.id]);
  for (let grew = true; grew;) { grew = false; for (const d of f.doors) if (d.kind === 'door' && plain.has(d.a) !== plain.has(d.b)) { plain.add(d.a); plain.add(d.b); grew = true; } }

  const free = (x, y) => inMap(x, y) && tiles[key(x, y)] >= 0 && !block[key(x, y)];
  const bare = (x, y) => free(x, y) && !props.some((p) => cellsOf(p).some((c) => c.x === x && c.y === y));
  const onLane = (r, x, y) => (x >= r.cx - 1 && x <= r.cx + 2 && y >= r.cy - 1 && y <= r.cy + 2) || ways[r.id].some(([dx, dy]) => (dx ? y >= r.cy - 1 && y <= r.cy + 2 && (x - r.cx) * dx >= 0 : x >= r.cx - 1 && x <= r.cx + 2 && (y - r.cy) * dy >= 0));
  const mine = (r) => { const out = []; for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (tiles[key(x, y)] === r.id) out.push({ x, y }); return out; };
  // Scenery may never seal off part of a room, or be out of arm's reach itself.
  const connected = (r) => {
    const open = mine(r).filter((c) => free(c.x, c.y)), seen = new Set([key(r.cx, r.cy)]), todo = [[r.cx, r.cy]];
    while (todo.length) { const [x, y] = todo.pop(); for (const [dx, dy] of N4) { const k = key(x + dx, y + dy); if (free(x + dx, y + dy) && tiles[k] === r.id && !seen.has(k)) { seen.add(k); todo.push([x + dx, y + dy]); } } }
    return open.every((c) => seen.has(key(c.x, c.y))) && props.every((p) => p.room !== r.id || cellsOf(p).some((c) => N4.some(([dx, dy]) => seen.has(key(c.x + dx, c.y + dy)))));
  };
  const addProp = (r, type, at, o = {}) => {
    if (!at) return null;
    const p = { id: 'o' + props.length, type, room: r.id, x: at.x, y: at.y, ...o }, cs = cellsOf(p);
    if (!cs.every((c) => bare(c.x, c.y))) return null;
    props.push(p);
    if (p.soft) return p;
    for (const c of cs) block[key(c.x, c.y)] = 1;
    if (connected(r)) return p;
    props.pop(); for (const c of cs) block[key(c.x, c.y)] = 0;
    return null;
  };

  const POOLS = { crypt: 0.35, cavern: 0.7, keep: 0.4, forge: 0.75, temple: 0.5, wilds: 0.7 };
  const DECO = { crypt: ['coffin', 'coffin', 'statue', 'candles', 'urn'], cavern: ['mushrooms', 'boulder', 'cocoon', 'bones'], keep: ['crate', 'rack', 'table', 'barrel'], forge: ['anvil', 'crate', 'cart', 'rack'], temple: ['statue', 'candles', 'pew', 'urn'], wilds: ['boulder', 'tree', 'mushrooms', 'log'] };
  const ODD = shuffle(rng, ['oracle', 'cage', 'altar', 'fountain', 'camp', ...(theme === 'cavern' ? ['cocoon'] : []), ...(theme === 'forge' ? ['forge'] : [])]);
  for (const r of rooms) {
    // Water, lava or a drop, crossed by a bridge wherever a path runs over it.
    if (!['start', 'cache', 'parley'].includes(r.role) && rng() < POOLS[theme]) {
      const all = mine(r), side = rng() < 0.5, at = side ? r.cx + pick(rng, [-3, 4]) : r.cy + pick(rng, [-2, 3]), bend = rng() * 6;
      const blob = pick(rng, all), pond = rng() < 0.45, wet = [], over = [];
      for (const c of all) {
        const inIt = pond ? Math.hypot(c.x - blob.x, (c.y - blob.y) * 1.2) <= 2.1 : Math.abs((side ? c.x : c.y) - at - Math.round(0.8 * Math.sin((side ? c.y : c.x) * 0.7 + bend))) <= 0.5 + (rng() < 0.3 ? 1 : 0);
        if (!inIt) continue;
        if (onLane(r, c.x, c.y)) { if (!pond) over.push(c); } else wet.push(c);
      }
      for (const c of wet) block[key(c.x, c.y)] = 1;
      if (wet.length > 2 && connected(r)) { for (const c of wet) mat[key(c.x, c.y)] = POOL; for (const c of over) mat[key(c.x, c.y)] = BRIDGE; } else for (const c of wet) block[key(c.x, c.y)] = 0;
    }
    const edge = (c) => N4.some(([dx, dy]) => { const k = key(c.x + dx, c.y + dy); return !inMap(c.x + dx, c.y + dy) || tiles[k] < 0; });
    const off = shuffle(rng, mine(r).filter((c) => !onLane(r, c.x, c.y) && bare(c.x, c.y)));
    const walls = off.filter(edge), inner = off.filter((c) => !edge(c));
    const put = (type, o, list = walls) => { for (let n = 0; n < 6 && list.length; n++) { const p = addProp(r, type, list.pop(), o); if (p) return p; } return null; };
    if (!organic && r.x1 - r.x0 >= 9 && rng() < 0.55) for (const [px, py] of [[r.cx - 2, r.cy - 2], [r.cx + 3, r.cy - 2], [r.cx - 2, r.cy + 3], [r.cx + 3, r.cy + 3]]) if (tiles[key(px, py)] === r.id && !onLane(r, px, py)) addProp(r, 'pillar', { x: px, y: py });
    if (r.role === 'boss') put('stairs') || put('stairs', {}, inner) || addProp(r, 'stairs', mine(r).find((c) => bare(c.x, c.y) && edge(c)));
    put('brazier');
    if (r.role === 'vault') { put('chest'); put('chest'); put('trap', { soft: 1 }, inner); }
    if (r.role === 'cache') { put('chest'); put('shelf'); put('urn'); }
    if (r.role === 'parley') { put('shrine'); put('shelf'); put('camp', {}, inner); }
    if (r.role === 'boss') { put('chest'); put('brazier'); if (rng() < 0.6) put('powder', {}, inner); }
    if (r.role === 'event') { const k = ODD.pop(); r.odd = k; put(k, k === 'oracle' ? { riddle: int(rng, 0, RIDDLES.length - 1) } : {}, inner) || put(k, k === 'oracle' ? { riddle: 0 } : {}); if (rng() < 0.5) put('chest', rng() < 0.4 ? { mimic: 1 } : {}); }
    if (r.role === 'fight') { put('barrel'); if (rng() < 0.6) put('chest', r.depth > 1 && rng() < 0.18 ? { mimic: 1 } : {}); if (rng() < 0.6) put('powder', {}, inner); if (rng() < 0.7) put('trap', { soft: 1 }, inner); }
    for (let i = int(rng, 2, 4); i > 0; i--) { const t = pick(rng, DECO[theme] || DECO.crypt); put(t === 'bones' ? 'mushrooms' : t, {}, rng() < 0.7 ? walls : inner); }
    if (['fight', 'event', 'parley'].includes(r.role) && rng() < 0.4) r.stash = 1; // something for whoever searches
  }
  // A key for the strongroom and a lever for the boss's gate, always somewhere that can be reached.
  const place = (type, o) => {
    const order = shuffle(rng, rooms.filter((r) => plain.has(r.id) && r !== startRoom && r.role !== 'boss')).concat(startRoom);
    for (const r of order) for (const c of shuffle(rng, mine(r).filter((q) => bare(q.x, q.y) && !onLane(r, q.x, q.y))).concat(mine(r).filter((q) => bare(q.x, q.y)))) { const p = addProp(r, type, c, o); if (p) return p; }
    return null;
  };
  for (const d of f.doors) {
    if (d.kind === 'locked' && !place('key', { door: d.id, soft: 1 })) d.kind = 'door';
    if (d.kind === 'gate' && !place('lever', { door: d.id })) d.kind = 'door';
  }
  if (theme === 'wilds') for (const r of rooms) for (const c of mine(r)) if (!mat[key(c.x, c.y)]) mat[key(c.x, c.y)] = onLane(r, c.x, c.y) && rng() < 0.85 ? DIRT : GRASS;
  if (theme === 'wilds') for (let k = 0; k < W * H; k++) if (tiles[k] >= 0 && !mat[k]) mat[k] = DIRT;
  f.start = startRoom.id; f.boss = boss.id;
  return f;
}

// ---- the town --------------------------------------------------------------------------------------
// Harrow is laid out by hand, so it feels like one place you come back to. The seed only scatters the greenery.
const HOUSES = [
  { n: 'The Guttering Candle', role: 'tavern', x: 5, y: 12, w: 10, h: 8, door: [14, 16], wall: '#c9ad7d', roof: '#74402f', sign: 'mug', npcs: [['innkeeper', 6, 15], ['gambler', 12, 17]], props: [['counter', 7, 14], ['counter', 7, 15], ['counter', 7, 16], ['hearth', 9, 13], ['table', 10, 15], ['table', 12, 14], ['barrel', 6, 13], ['shelf', 13, 13], ['table', 10, 18]] },
  { n: "The Candle's cellar", role: 'store', x: 5, y: 19, w: 7, h: 6, door: [8, 19], low: 1, wall: '#a88d64', roof: '#5c4534', props: [['barrel', 6, 23], ['barrel', 7, 23], ['crate', 10, 22], ['chest', 10, 20], ['barrel', 6, 21]] },
  { n: 'Dunmarrow Smithy', role: 'smith', x: 14, y: 4, w: 8, h: 6, door: [17, 9], wall: '#9c9082', roof: '#4b505a', sign: 'anvil', npcs: [['smith', 18, 7]], props: [['forge', 16, 5], ['anvil', 19, 7], ['rack', 20, 5], ['rack', 18, 5], ['barrel', 15, 8]] },
  { n: 'Vell & Daughter, Apothecary', role: 'herbs', x: 27, y: 4, w: 7, h: 6, door: [30, 9], wall: '#b9b58c', roof: '#4a5c4c', sign: 'flask', npcs: [['apothecary', 30, 6]], props: [['shelf', 28, 5], ['shelf', 30, 5], ['shelf', 32, 5], ['cauldron', 28, 7], ['table', 32, 7]] },
  { n: 'Chapel of the Small Hours', role: 'chapel', x: 42, y: 5, w: 9, h: 9, door: [42, 10], wall: '#aeb0ad', roof: '#414f63', spire: 1, npcs: [['priest', 47, 7]], props: [['shrine', 46, 6], ['candles', 44, 6], ['candles', 49, 6], ['pew', 45, 9], ['pew', 47, 9], ['pew', 45, 12], ['pew', 47, 12]] },
  { n: 'Boarded warehouse', role: 'den', x: 42, y: 19, w: 9, h: 8, door: [42, 22], kind: 'locked', wall: '#86694a', roof: '#57473c', props: [['crate', 44, 20], ['crate', 47, 20], ['crate', 49, 23], ['powder', 46, 25], ['chest', 49, 20], ['chest', 49, 25], ['table', 46, 22]] },
  { n: "Widow Tarrant's cottage", role: 'home', x: 15, y: 24, w: 7, h: 6, door: [21, 27], wall: '#cbb78f', roof: '#6f6140', npcs: [['widow', 17, 27]], props: [['bed', 16, 25], ['hearth', 18, 25], ['shelf', 20, 25], ['table', 18, 28]] },
  { x: 5, y: 4, w: 7, h: 6, wall: '#c4a578', roof: '#74573a' }, { x: 28, y: 23, w: 7, h: 6, wall: '#b7a992', roof: '#74402f' }, { x: 5, y: 26, w: 8, h: 6, wall: '#a9b09a', roof: '#4b505a' }, { x: 43, y: 28, w: 7, h: 5, wall: '#c9ad7d', roof: '#5c4534' },
];
function genTown(seed) {
  const rng = rngFrom(seed), f = blank(seed, 'town'), { tiles, block, mat, props } = f;
  f.town = 1; f.boss = -1; f.start = 0;
  f.rooms.push({ id: 0, x0: 3, y0: 3, x1: 52, y1: 32, cx: 24, cy: 20, depth: 0, role: 'street', name: 'Harrow', npcs: [['guard', 22, 6], ['peddler', 28, 15], ['oldman', 21, 19], ['child', 28, 19], ['fisher', 40, 14]] });
  const wall = (x, y) => f.houses.some((h) => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h);
  const banks = (y) => 37 + Math.round(1.3 * Math.sin(y * 0.33 + 0.6));
  HOUSES.forEach((h, i) => { f.houses.push({ ...h, id: i, room: null }); });
  for (let y = 3; y <= 32; y++) for (let x = 3; x <= 52; x++) {
    if (wall(x, y)) continue;
    const k = key(x, y), river = Math.abs(x - banks(y)) <= 1, bridge = y === 10 || y === 11 || y === 22 || y === 23;
    const square = x >= 16 && x <= 34 && y >= 11 && y <= 21, road = (x >= 23 && x <= 26) || (bridge && x > 26) || (x >= 40 && x <= 41 && y >= 9 && y <= 24) || HOUSES.some((h) => h.door && Math.max(Math.abs(x - h.door[0]), Math.abs(y - h.door[1])) <= 2);
    tiles[k] = 0;
    if (river) { mat[k] = bridge ? BRIDGE : POOL; if (!bridge) block[k] = 1; } else mat[k] = square || road ? ((!square || x === 16 || x === 34 || y === 11 || y === 21) && rng() < 0.3 ? GRASS : COBBLE) : GRASS;
  }
  const add = (type, room, x, y, o = {}) => {
    const p = { id: 'o' + props.length, type, room, x, y, ...o };
    if (!cellsOf(p).every((c) => tiles[key(c.x, c.y)] === room && !block[key(c.x, c.y)])) return null;
    props.push(p);
    if (!p.soft) for (const c of cellsOf(p)) block[key(c.x, c.y)] = 1;
    return p;
  };
  for (const h of f.houses) {
    if (!h.door) continue;
    const id = (h.room = f.rooms.length), [dx, dy] = h.door, horiz = dx === h.x || dx === h.x + h.w - 1;
    f.rooms.push({ id, x0: h.x + 1, y0: h.y + 1, x1: h.x + h.w - 2, y1: h.y + h.h - 2, cx: h.x + (h.w >> 1), cy: h.y + (h.h >> 1) + 1, depth: 1, role: h.role, name: h.n, npcs: h.npcs || [], house: h.id });
    for (let y = h.y + 1; y < h.y + h.h - 1; y++) for (let x = h.x + 1; x < h.x + h.w - 1; x++) { tiles[key(x, y)] = id; mat[key(x, y)] = h.role === 'chapel' || h.role === 'smith' ? COBBLE : PLANK; }
    const from = h.role === 'store' ? 1 : 0; // the cellar opens off the taproom
    tiles[key(dx, dy)] = from; mat[key(dx, dy)] = PLANK;
    f.doors.push({ id: 'd' + f.doors.length, a: from, b: id, kind: h.kind || 'door', horiz, cells: [{ x: dx, y: dy }], house: h.id });
    for (const [t, x, y] of h.props || []) add(t, id, x, y);
  }
  add('exit', 0, 24, 3, { w: 2 });
  add('fountain', 0, 24, 16, { w: 2, h: 2, town: 1 });
  add('board', 0, 21, 12); add('well', 0, 32, 20);
  for (const [x, y, c] of [[18, 13, 0], [29, 13, 1], [18, 19, 2], [28, 17, 3]]) add('stall', 0, x, y, { w: 2, v: c });
  for (const [x, y] of [[17, 11], [33, 12], [16, 21], [22, 8], [27, 10], [22, 25], [27, 26], [41, 9], [40, 24], [40, 18], [27, 31], [22, 31]]) add('lamp', 0, x, y);
  for (const [x, y] of [[13, 10], [23, 21], [26, 21]]) add('bench', 0, x, y);
  add('cart', 0, 12, 8); add('hay', 0, 13, 6); add('barrel', 0, 22, 9); add('crate', 0, 41, 26); add('barrel', 0, 41, 20); add('crate', 0, 34, 8);
  for (const [x, y] of [[44, 16], [46, 16], [48, 16], [50, 16], [45, 17], [49, 17]]) add('grave', 0, x, y);
  // Trees and bushes wherever there is grass to spare and nobody needs to walk.
  const ring = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
  const open = (x, y) => {
    if (!N8.every(([a, b]) => { const k = key(x + a, y + b); return tiles[k] < 0 || !block[k] || mat[k] === POOL; })) return false;
    const walk = ring.map(([a, b]) => { const k = key(x + a, y + b); return tiles[k] >= 0 && !block[k]; });
    return walk.filter((v, i) => v !== walk[(i + 1) % 8]).length <= 2; // planting here splits nothing in two
  };
  for (const c of shuffle(rng, Array.from({ length: W * H }, (_, k) => ({ x: k % W, y: Math.floor(k / W) })))) {
    if (mat[key(c.x, c.y)] !== GRASS || tiles[key(c.x, c.y)] !== 0 || !open(c.x, c.y) || (c.y >= 26 && c.x > 21 && c.x < 28) || f.rooms[0].npcs.some(([, x, y]) => x === c.x && y === c.y)) continue;
    if (rng() < 0.34) add(rng() < 0.55 ? 'tree' : 'bush', 0, c.x, c.y);
  }
  return f;
}

// A live view of the grid: the generated floor plus which doors are open and which props are gone.
export class Grid {
  constructor(floor) {
    this.f = floor;
    this.shut = new Map();
    for (const d of floor.doors) for (const c of d.cells) this.shut.set(key(c.x, c.y), d.id);
    this.gone = new Set();
    this.propAt = new Map(floor.props.filter((p) => !p.soft).flatMap((p) => cellsOf(p).map((c) => [key(c.x, c.y), p])));
  }
  open(id) { for (const c of this.f.doors.find((d) => d.id === id).cells) this.shut.delete(key(c.x, c.y)); }
  removeProp(p) { for (const c of cellsOf(p)) this.gone.add(key(c.x, c.y)); }
  floor(x, y) { return inMap(x, y) && this.f.tiles[key(x, y)] >= 0; }
  walk(x, y) {
    const k = key(x, y);
    return this.floor(x, y) && !this.shut.has(k) && (!this.f.block[k] || this.gone.has(k));
  }
  see(x, y) {
    if (!this.floor(x, y) || this.shut.has(key(x, y))) return false;
    const p = this.propAt.get(key(x, y));
    return !p || this.gone.has(key(x, y)) || !TALL.includes(p.type);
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
