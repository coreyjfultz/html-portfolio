// Start-up, the title screen, the lobby and the connections. Playing itself is in game.js.
import { Board } from './board.js';
import { Game } from './game.js';
import { Host } from './host.js';
import { ClaudeDM } from './dm.js';
import { LocalConn, RoomHost, RoomConn, WsConn, newKey, newCode } from './net.js';
import { CLASSES, ANCESTRIES, COLORS, STATS, MAX_HEROES, abilitiesOf } from './data.js';
import { key as tileKey } from './map.js';
import { SKINS, HAIRS, HAIR_NAMES, METALS, STYLES, HEADGEAR, FIG, cleanFig } from './look.js';
import { $, h, fill, icon, iconFor, store, settings, setSetting, play, wakeAudio } from './ui.js';

let board, game, conn = null, roomHost = null, table = null;
const app = { spin: 0.35, close: false, held: false,  mode: 'local', room: null, sample: null, looking: false, tables: [], screen: 'home', build: null, busy: false };
const NAMES = ['Wick', 'Bramwell', 'Ysolde', 'Orrin', 'Tamsin', 'Garrick', 'Nettle', 'Corvin', 'Maud', 'Hollis', 'Isolde', 'Fenn', 'Odalys', 'Bracken', 'Sable', 'Rook', 'Juniper', 'Aldous', 'Marrow'];
const rand = (l) => l[Math.floor(Math.random() * l.length)];
const myKey = store.get('key') || newKey();
store.set('key', myKey);

function boot() {
  game = new Game({ board, send: (m) => conn?.send(m), changed });
  window.tallow = { board, game, app, get table() { return table; } }; // handy in the console
  for (const [id, ic] of [['logtoggle', 'book'], ['menu', 'menu'], ['maptoggle', 'map']]) $(id).append(icon(ic));
  drawSound();
  $('soundtoggle').onclick = () => { setSetting('sound', !settings.sound); drawSound(); play('pick'); };
  $('menu').onclick = menu;
  addEventListener('pointerdown', wakeAudio, { passive: true });
  new ResizeObserver(() => { board.resize(); insets(); }).observe($('board'));
  board.onportrait = () => { game.refresh(); if (app.screen === 'lobby') lobby(); if (app.latejoin && $('dialog').open) app.latejoin(); };
  spinner();
  let last = performance.now();
  const tick = (t) => {
    if (app.screen !== 'play' && !board.still) board.goal.yaw = Math.sin(t / 9000) * (app.close ? 0.05 : 0.2);
    const star = app.close && board.units.get('new');
    if (star) { if (!app.held && !board.still) app.spin += Math.min(0.1, (t - last) / 1000) * 0.32; star.mini.rotation.y = app.spin; }
    board.frame((t - last) / 1000); last = t;
    game.labels(); game.signs();
    requestAnimationFrame(tick);
  };
  attract();
  screen('home');
  home();
  requestAnimationFrame(tick);
  detect();
}
function drawSound() { fill($('soundtoggle'), icon(settings.sound ? 'sound' : 'mute')); $('soundtoggle').setAttribute('aria-pressed', settings.sound); }

// Drag the figure being made to turn it round.
function spinner() {
  const c = $('board'); let x = 0;
  c.addEventListener('pointerdown', (e) => { if (!app.close) return; app.held = true; x = e.clientX; try { c.setPointerCapture(e.pointerId); } catch { /* already gone */ } });
  c.addEventListener('pointermove', (e) => { if (app.held) { app.spin += (e.clientX - x) * 0.011; x = e.clientX; } });
  for (const k of ['pointerup', 'pointercancel']) c.addEventListener(k, () => { app.held = false; });
}

// ---- the scene behind the title and the lobby -----------------------------------------------------
let stage = null;
function attract(withParty = true) {
  board.setFloor(7, 'crypt');
  const r = board.f.rooms[board.f.start];
  board.reveal(r.id, false);
  stage = r;
  game.lobby = true;
  frameStage();
  if (!withParty) return;
  const show = [['rogue', 'halfling'], ['fighter', 'human'], ['cleric', 'dwarf'], ['wizard', 'elf'], ['barbarian', 'orc']];
  // A wedge with the smallest in front, so that every face shows.
  const free = seats(99), at = (x, y) => free.find((p) => p.x === Math.round(stage.cx) + x && p.y === Math.round(stage.cy) + y);
  const wedge = [at(0, 1), at(-1, 0), at(1, 0), at(0, -1), at(2, -1)], spots = wedge.every(Boolean) ? wedge : free;
  show.forEach(([cls, anc], i) => { const o = board.addUnit({ id: 'a' + i, side: 'hero', cls, anc, name: '', color: COLORS[[3, 0, 2, 1, 4][i]], hp: 1, max: 1, cond: [], ...spots[i] }, { live: true }); o.mini.rotation.y = (stage.cx - spots[i].x) * 0.13 + 0.1; });
}
// Standing room in the start chamber, front row first.
function seats(n) {
  const r = stage, free = [];
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (board.f.tiles[tileKey(x, y)] === r.id && board.grid.walk(x, y) && !board.f.props.some((p) => p.x === x && p.y === y)) free.push({ x, y });
  const s = (p, i) => Math.hypot((p.x - r.cx) * 0.8, (p.y - r.cy) * 1.5) + ((p.x + p.y) % 2 ? 0.7 : 0);
  return free.sort((a, b) => s(a) - s(b)).slice(0, Math.max(n, 1));
}
function frameStage() {
  insets();
  app.close = false;
  board.snapView({ yaw: 0, pitch: 0.4, d: innerWidth > 899 ? 7 : 10.5, h: 0.5 });
  board.focus(stage.cx, stage.cy);
  board.snapView({ x: board.goal.x, z: board.goal.z });
}
// How much of the screen the panels cover, per screen.
function insets() {
  const w = innerWidth, hh = innerHeight, wide = w > 899, make = !!$('lobby').querySelector('.make');
  const at = { home: wide ? { l: Math.min(560, w * 0.45), r: 0, t: 0, b: 0 } : { l: 0, r: 0, t: hh * 0.45, b: 0 }, lobby: wide ? { l: make ? 790 : 360, r: 0, t: 0, b: 0 } : { l: 0, r: 0, t: 0, b: hh * 0.62 } };
  board.inset(at[app.screen] || (w >= 1200 ? { l: 226, r: 310, t: 60, b: 245 } : wide ? { l: 226, r: 0, t: 60, b: 245 } : { l: 0, r: 0, t: 110, b: 240 }));
}

// ---- which kind of table can this page offer? -------------------------------------------------------
async function detect(tries = 0) {
  if (window.claude?.use) {
    app.mode = 'artifact'; app.looking = true; home();
    window.claude.use('sample').then((s) => { app.sample = s; home(); lobby(); }).catch(() => {});
    try { app.room = await window.claude.use('room'); } catch { app.room = null; }
    app.looking = false;
    if (app.room) app.room.onPeers(({ peers }) => {
      app.tables = peers.filter((p) => !p.sameTab && p.presence.table && /^[A-Z]{4}$/.test(p.presence.table.code)).map((p) => ({ code: p.presence.table.code, name: String(p.presence.table.name || '').slice(0, 24), n: p.presence.table.n | 0, ph: p.presence.table.ph }));
      home();
    }, () => {});
    home();
    return;
  }
  try {
    const c = await (await fetch('api/config', { signal: AbortSignal.timeout(4000) })).json();
    if (c.server) { app.mode = 'server'; app.dm = c.dm; home(); const code = new URLSearchParams(location.search).get('t'); if (code) join(code); }
  } catch { if (tries < 3 && app.mode === 'local') setTimeout(() => window.claude?.use && detect(9), 1500); /* otherwise a plain web page: everyone shares this screen */ }
}
const playerName = () => ($('pname')?.value || store.get('name', '')).trim().slice(0, 20);
function keepName() { const n = playerName(); store.set('name', n); return n || 'Player'; }

// ---- title screen ---------------------------------------------------------------------------------
function home(note) {
  if (app.screen !== 'home') return;
  if (note !== undefined) app.note = note;
  const online = app.mode === 'server' || !!app.room, save = app.mode === 'server' ? null : store.get('save');
  const last = app.mode === 'server' ? store.get('last') : null;
  fill($('homebody'),
    app.note ? h('p', { class: 'note', role: 'alert' }, app.note) : null,
    h('label', { class: 'field' }, h('span', {}, 'Your name'), h('input', { id: 'pname', maxlength: 20, autocomplete: 'nickname', value: store.get('name', ''), onchange: keepName })),
    h('div', { class: 'row wrap' },
      save ? h('button', { id: 'resume', class: 'primary big', onclick: () => startHost(save) }, `Continue: ${save.title || 'your party'}`) : null,
      last ? h('button', { id: 'rejoin', class: 'primary big', onclick: () => join(last) }, `Back to table ${last}`) : null,
      h('button', { id: 'host', class: save || last ? 'big' : 'primary big', onclick: () => (app.mode === 'server' ? join('') : startHost(null)) }, online ? 'Set up a table' : 'Start an adventure')),
    online ? h('form', { class: 'row join', onsubmit: (e) => { e.preventDefault(); join($('code').value); } },
      h('label', { class: 'field' }, h('span', {}, 'Joining a friend? Table code'), h('input', { id: 'code', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' })), h('button', { id: 'joinbtn' }, 'Join')) : null,
    app.tables.length ? h('div', { class: 'tables' }, h('h2', {}, 'Open tables'), app.tables.map((t) => h('button', { id: 'tb-' + t.code, onclick: () => join(t.code) }, h('b', {}, `${t.name || 'Someone'}'s table`), h('span', {}, `${t.n} of ${MAX_HEROES} heroes${t.ph === 'play' ? ', under way' : ''}`)))) : null,
    h('p', { class: 'fine' }, app.mode === 'server' ? `Up to eight players, each on their own screen. ${app.dm === 'claude' ? 'Claude is the dungeon master.' : 'No Claude key is set on this server, so a stock dungeon master runs the game.'}`
      : app.looking ? 'Looking for other players on this page…'
        : app.room ? 'Up to eight players. Friends open this same page to join your table.'
          : 'One to eight heroes on this screen. Pass the mouse around, or run the whole party yourself.'));
}

// ---- hosting and joining -----------------------------------------------------------------------------
const askClaude = (sample) => async (kind, rules, scene, signal) => sample.json(`${rules}\n\n---\nThe scene:\n${scene}`, { signal, cache: false, modelTier: kind === 'floor' ? 'complex' : 'default' });

async function startHost(save) {
  if (app.busy) return;
  app.busy = true;
  const name = keepName();
  play('turn');
  const t = (table = { code: save?.code || newCode(), keys: save?.keys || {} });
  let host = null, local = null, timer = 0, latest = null;
  const write = () => { clearTimeout(timer); timer = 0; if (latest && host) store.set('save', { ...latest, code: t.code, keys: t.keys, title: host.e.s.g.floor ? `${host.e.s.g.floor.title}, floor ${host.e.s.g.floor.n}` : 'the lobby' }); };
  host = new Host({
    saved: save, dm: app.sample ? new ClaudeDM(askClaude(app.sample)) : null,
    send: (items) => { local?.deliver(items); roomHost?.deliver(items); },
    save: (s) => { latest = s; timer ||= setTimeout(write, 600); },
  });
  addEventListener('pagehide', write);
  t.write = write;
  local = new LocalConn(host);
  t.host = host;
  attach(local, 'p1');
  local.open(name);
  if (app.room) {
    try {
      const room = await app.room.join('table-' + table.code);
      roomHost = new RoomHost({ room, lobby: app.room, host, code: table.code, name, keys: table.keys, onKeys: () => { latest ||= { s: host.e.s, check: host.check }; timer ||= setTimeout(write, 600); } });
      setTimeout(() => { if (roomHost?.denied) game.toast('This page only lets editors host for others. You can still play here.'); }, 4000);
      lobby();
    } catch (e) { console.warn('room', e); game.toast('Could not open the table to others. You can still play here.'); }
  }
  app.busy = false;
}
async function join(code) {
  code = String(code || '').trim().toUpperCase();
  if (app.busy || (app.mode !== 'server' && !/^[A-Z]{4}$/.test(code))) { if (!app.busy) home('Table codes are four letters.'); return; }
  app.busy = true;
  const name = keepName();
  table = { code };
  try {
    if (app.mode === 'server') attach(new WsConn({ url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${location.pathname.replace(/[^/]*$/, '')}ws`, code, key: myKey }));
    else attach(new RoomConn({ room: await app.room.join('table-' + code), key: myKey }));
    conn.open(name);
  } catch (e) { console.warn('join', e); home('Could not reach that table. Try again.'); }
  app.busy = false;
}
function attach(c, pid) {
  conn = c;
  game.pid = pid || null;
  c.on({
    items: (items) => game.take(items),
    err: (e) => { game.error(e); },
    you: (m) => { game.pid = m.you; if (m.code) { table.code = m.code; store.set('last', m.code); history.replaceState(null, '', '?t=' + m.code); } game.refresh(); lobby(); },
    status: (s, why) => {
      const el = $('link');
      el.hidden = s === 'open';
      el.textContent = { waiting: 'Finding the table…', lost: 'Connection lost. Reconnecting…', hostgone: 'The host has left. The game goes on when they return.' }[s] || '';
      if (s === 'nosuch') leave(why);
    },
  });
}
function leave(note) {
  table?.write?.();
  if (app.mode === 'server') { store.set('last', null); history.replaceState(null, '', location.pathname); }
  conn?.close(); roomHost?.close();
  conn = roomHost = table = null;
  game.reset(); game.queue.length = 0; game.sel = null; game.dropDice(); game.lobby = true;
  $('link').hidden = true;
  attract();
  screen('home');
  home(note || '');
}

// ---- moving between screens -----------------------------------------------------------------------------
function screen(name) {
  app.screen = name;
  document.body.dataset.screen = name;
  game.locked = name !== 'play';
  if (name === 'play') { app.close = false; board.lamp(null); board.look({ h: 0.2, pitch: 0.92 }); }
  if (stage && game.lobby) frameStage(); else insets();
}
function changed(what) {
  const g = game.g;
  if (what === 'join') { app.build = null; lateJoin(); return; }
  if (!g) return;
  $('titlecard').hidden = $('titlecard').hidden || g.phase !== 'play';
  if (g.phase === 'lobby') {
    if (app.screen !== 'lobby' || !game.lobby) { attract(false); screen('lobby'); }
    $('over').replaceChildren();
    lobby();
  } else if (g.phase === 'forging') { if (app.screen === 'play') board.marks.reach.set([]); screen('forging'); forging(); } else if (g.phase === 'play') { $('over').replaceChildren(); screen('play'); game.showLog(false); } else { screen('over'); setTimeout(over, 900); }
}
function forging() {
  const host = game.me?.host, el = $('over');
  const slow = () => { if (game.g?.phase === 'forging' && game.me?.host && game.g.dm === 'claude') fill(el, words(), h('button', { id: 'stockfloor', onclick: () => conn.send({ c: 'stockfloor' }) }, 'Use a ready-made dungeon instead')); };
  const words = () => h('div', { class: 'forge' }, h('h2', {}, 'The road goes down'), h('p', {}, game.g.dm === 'claude' ? 'Claude is still drawing this dungeon for your party: the rooms, who lives in them, and what they want. It can take a minute.' : 'One moment.'));
  fill(el, words());
  if (host) setTimeout(slow, 8000);
}
function over() {
  const g = game.g;
  if (g?.phase !== 'over') return;
  const host = game.me?.host;
  play(g.won ? 'level' : 'down');
  fill($('over'), h('div', { class: 'forge' }, h('h2', {}, g.won ? 'Out, alive' : 'The party has fallen'), h('p', {}, g.won ? `Three dungeons, ${g.kills} foes and ${g.gold} gold later, the party walks out into the cold morning.` : `${g.floor.title} keeps what it takes. ${g.kills} foes went first.`),
    host ? h('div', { class: 'row wrap' }, g.won ? null : h('button', { id: 'again', class: 'primary big', onclick: () => conn.send({ c: 'again', same: 1 }) }, 'Try again from here'), h('button', { id: 'fresh', class: g.won ? 'primary big' : 'big', onclick: () => conn.send({ c: 'again' }) }, 'New adventure, same heroes')) : h('p', { class: 'fine' }, 'Waiting for the host to choose what comes next.')));
}

// ---- lobby -------------------------------------------------------------------------------------------------
function draft() {
  if (app.build) return app.build;
  const has = game.heroes.map((u) => u.cls), free = Object.keys(CLASSES).filter((c) => !has.includes(c));
  const want = ['fighter', 'cleric', 'wizard', 'rogue'].filter((c) => free.includes(c)), used = game.heroes.map((u) => u.name);
  return (app.build = { u: null, cls: want[0] || rand(free.length ? free : Object.keys(CLASSES)), anc: rand(Object.keys(ANCESTRIES)), name: rand(NAMES.filter((n) => !used.includes(n))), color: null });
}
const freeColor = (b) => { const t = game.heroes.filter((u) => u.id !== b.u).map((u) => u.color); return b.color && !t.includes(b.color) ? b.color : COLORS.find((c) => !t.includes(c)); };

function builder(done) {
  const b = draft(), c = CLASSES[b.cls], full = !b.u && game.heroes.length >= MAX_HEROES, taken = game.heroes.filter((u) => u.id !== b.u).map((u) => u.color), color = freeColor(b);
  const set = (o) => { Object.assign(b, o); play('pick'); done.draw(); };
  const fig = cleanFig(b.fig, b.cls, b.anc), pick = (i, v) => set({ fig: fig.map((x, q) => (q === i ? v : x)) });
  const line = (label, ...kids) => h('div', { class: 'line' }, h('span', { 'aria-hidden': 'true' }, label), kids);
  const dots = (id, label, list, names, on, go, off = () => false) => line(label, h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': label }, list.map((x, i) => h('button', { type: 'button', id: `${id}-${i}`, role: 'radio', 'aria-checked': String(i === on), 'aria-label': names[i], title: names[i], disabled: off(x), style: { '--c': x }, onclick: () => go(i) }))));
  const words = (id, label, list, on, go) => line(label, h('div', { class: 'chips', role: 'radiogroup', 'aria-label': label }, list.map((x, i) => h('button', { type: 'button', id: `${id}-${i}`, role: 'radio', 'aria-checked': String(i === on), onclick: () => go(i) }, x[0].toUpperCase() + x.slice(1)))));
  const st = (k) => h('span', { class: k === c.main ? 'main' : '' }, h('b', {}, (c.st[k] >= 0 ? '+' : '−') + Math.abs(c.st[k])), k);
  if (full) return h('p', { class: 'fine' }, 'All eight seats are taken.');
  return h('form', { id: 'builder', onsubmit: (e) => { e.preventDefault(); const m = { c: 'hero', ...(b.u ? { u: b.u } : {}), cls: b.cls, anc: b.anc, name: b.name, color: freeColor(b), fig: b.fig || cleanFig(null, b.cls, b.anc) }; app.build = null; done.added?.(); play('loot'); conn.send(m); } },
    h('h2', {}, b.u ? 'Change this hero' : 'Make a hero'),
    done.pic ? h('div', { class: 'pose' }, game.face({ side: 'hero', cls: b.cls, anc: b.anc, color, fig })) : null,
    h('div', { class: 'classes', role: 'radiogroup', 'aria-label': 'Class' }, Object.entries(CLASSES).map(([k, x]) => h('button', { type: 'button', id: 'cls-' + k, role: 'radio', 'aria-checked': String(k === b.cls), onclick: () => set({ cls: k }) }, icon(k), x.n))),
    h('p', { class: 'blurb' }, c.blurb),
    h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Ancestry' }, Object.entries(ANCESTRIES).map(([k, x]) => h('button', { type: 'button', id: 'anc-' + k, role: 'radio', 'aria-checked': String(k === b.anc), onclick: () => set({ anc: k }) }, x.n))),
    h('p', { class: 'blurb' }, ANCESTRIES[b.anc].perk),
    h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', {}, 'Name'), h('input', { id: 'hname', maxlength: 18, autocomplete: 'off', oninput: (e) => { b.name = e.target.value; } }))),
    h('fieldset', { class: 'looks' }, h('legend', {}, 'The figure'),
      dots('col', 'Color', COLORS, ['Red', 'Blue', 'Yellow', 'Green', 'Violet', 'Orange', 'Teal', 'Pink'], COLORS.indexOf(color), (i) => set({ color: COLORS[i] }), (x) => taken.includes(x)),
      dots('skin', 'Skin', SKINS[b.anc], SKINS[b.anc].map((_, i) => `Skin tone ${i + 1}`), fig[0], (i) => pick(0, i)),
      dots('hair', 'Hair', HAIRS, HAIR_NAMES, fig[1], (i) => pick(1, i)),
      words('style', 'Style', STYLES.hair, fig[2], (i) => pick(2, i)),
      words('beard', 'Beard', STYLES.beard, fig[3], (i) => pick(3, i)),
      words('head', 'Head', [HEADGEAR[b.cls], 'Bare'], fig[4], (i) => pick(4, i)),
      dots('metal', 'Metal', METALS.map((m) => m[1]), METALS.map((m) => m[0]), fig[5], (i) => pick(5, i)),
      h('button', { type: 'button', id: 'shuffle', onclick: () => set({ fig: FIG.map((n) => Math.floor(Math.random() * n)) }) }, icon('die'), 'Surprise me')),
    h('div', { class: 'sheet' }, h('div', { class: 'nums' }, STATS.map(st)), h('p', {}, `${c.hd + c.st.con + 4 + (b.anc === 'dwarf' ? 5 : 0)} hit points, armor class ${c.ac}`),
      h('ul', {}, abilitiesOf({ cls: b.cls, lvl: 1 }).map((a) => h('li', {}, icon(iconFor(a)), h('span', {}, h('b', {}, a.n), a.dmg || a.heal ? ` ${a.dmg || a.heal}. ` : '. ', a.text))))),
    h('div', { class: 'row place' }, h('button', { id: 'addhero', class: 'primary big' }, b.u ? 'Save changes' : 'Put them on the table'), b.u ? h('button', { type: 'button', id: 'stopedit', onclick: () => { app.build = null; done.draw(); } }, 'Cancel') : null));
}
function lobby() {
  if (app.screen !== 'lobby' || !game.g || game.g.phase !== 'lobby') return;
  const g = game.g, host = game.me?.host, mine = game.heroes.filter((u) => u.owner === game.pid), open = app.build || !mine.length || app.more;
  const el = $('lobby'), code = roomHost || app.mode === 'server' ? table?.code : null;
  fill(el,
    h('div', { class: 'col' },
      code ? h('div', { class: 'code' }, h('span', {}, 'Table code'), h('b', {}, code), h('p', {}, app.mode === 'server' ? 'Send friends this page’s address, or have them type the code.' : 'Friends open this same page and pick your table.')) : null,
      h('h2', {}, `The party, ${game.heroes.length} of ${MAX_HEROES}`),
      h('ul', { class: 'roster' }, game.heroes.map((u) => h('li', { style: { '--c': u.color } }, game.face(u), h('span', { class: 'nm' }, u.name), h('span', { class: 'sub' }, `${ANCESTRIES[u.anc].n} ${CLASSES[u.cls].n.toLowerCase()}${u.owner === game.pid ? '' : `, ${game.s.p[u.owner]?.name || 'away'}`}`),
        u.owner === game.pid ? h('button', { id: 'ed-' + u.id, onclick: () => { app.build = { u: u.id, cls: u.cls, anc: u.anc, name: u.name, color: u.color, fig: [...cleanFig(u.fig, u.cls, u.anc)] }; lobby(); } }, 'Change') : null,
        u.owner === game.pid || host ? h('button', { id: 'rm-' + u.id, class: 'quiet', 'aria-label': `Remove ${u.name}`, onclick: () => conn.send({ c: 'unhero', u: u.id }) }, icon('x')) : null)),
        Object.values(game.s.p).filter((p) => p.on && !game.heroes.some((u) => u.owner === p.id) && p.id !== game.pid).map((p) => h('li', { class: 'wait' }, h('span', { class: 'nm' }, p.name), h('span', { class: 'sub' }, 'choosing a hero')))),
      open ? null : h('button', { id: 'more', disabled: game.heroes.length >= MAX_HEROES, onclick: () => { app.more = true; lobby(); } }, 'Add another hero of mine'),
      host ? h('div', { class: 'advent' },
        h('h2', {}, 'The adventure'),
        h('label', { class: 'field' }, h('span', {}, g.dm === 'claude' ? 'Tell the dungeon master what you are in the mood for (optional)' : 'Adventure request, for when Claude is the dungeon master'), h('textarea', { id: 'prompt-text', rows: 2, maxlength: 400, value: g.opts.prompt || '', disabled: g.dm !== 'claude', placeholder: 'A sunken abbey, a missing bell, and something singing in the drains' })),
        h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Turn order' }, [['party', 'Heroes act together'], ['classic', 'Roll initiative']].map(([k, n]) => h('button', { type: 'button', id: 'init-' + k, role: 'radio', 'aria-checked': String(g.opts.init === k), onclick: () => conn.send({ c: 'opts', init: k }) }, n))),
        h('p', { class: 'fine' }, g.dm === 'claude' ? 'Claude is the dungeon master. It designs each dungeon and rules on anything you try, using the host’s Claude account.' : app.mode === 'artifact' && !app.sample ? 'Claude is not available on this page yet, so the stock dungeon master is in the chair.' : 'The stock dungeon master is in the chair: ready-made dungeons and simple rulings.'),
        game.heroes.length === 1 && Object.values(game.s.p).filter((p) => p.on).length === 1 ? h('p', { class: 'fine' }, 'One hero alone is a hard road. Two to four is a good party, and you can play them all.') : null,
        h('button', { id: 'start', class: 'primary big', disabled: !game.heroes.length, onclick: () => { const p = $('prompt-text'); if (p.value !== g.opts.prompt && g.dm === 'claude') conn.send({ c: 'opts', prompt: p.value }); conn.send({ c: 'start' }); } }, 'Ride for Harrow'))
        : h('p', { class: 'fine' }, game.heroes.length ? 'The host sets out when everyone is ready.' : 'Make a hero to take a seat.')),
    open ? h('div', { class: 'col make' }, builder({ draw: lobby, added: () => { app.more = false; } })) : null);
  const n = $('hname'); if (n && document.activeElement !== n) n.value = draft().name;
  if (table?.host && app.sample && !table.host.dm && g.dm === 'stock' && !table.tried) { table.tried = true; table.host.setDM(new ClaudeDM(askClaude(app.sample))); }
  lineup(open);
}
// The heroes chosen so far stand in the first room, with the one being made in front.
function lineup(open) {
  const list = game.heroes.filter((u) => u.id !== app.build?.u).map((u) => ({ ...u })), b = open && list.length < MAX_HEROES ? draft() : null;
  if (b) list.unshift({ id: 'new', side: 'hero', cls: b.cls, anc: b.anc, name: '', color: freeColor(b), fig: cleanFig(b.fig, b.cls, b.anc), hp: 1, max: 1, cond: [] });
  // The one being made has the front of the stage to itself and everybody else looks on from behind.
  // With nobody being made the party stands in one or two rows, staggered so that every face shows.
  const n = list.length, front = n > 4 ? Math.ceil(n / 2) : n, X = Math.round(stage.cx), Y = Math.round(stage.cy);
  const rows = list.map((_, i) => (i < front ? { x: X + (i - (front - 1) / 2) * 1.2, y: Y + 0.9 } : { x: X + (i - front - (n - front - 1) / 2) * 1.2 + (n % 2 ? 0 : 0.6), y: Y - 0.5 }));
  const all = b ? seats(99) : rows, lead = b && all.shift(), spots = b ? [lead, ...all.filter((p) => p.y < lead.y - 1 && Math.abs(p.x - lead.x) > 0)] : all, ids = new Set(list.map((u) => u.id));
  for (const id of [...board.units.keys()]) if (!ids.has(id)) board.removeUnit(id);
  list.forEach((u, i) => {
    const at = spots[i] || all[i], sig = [u.cls, u.anc, u.color, u.fig].join(), old = board.units.get(u.id);
    if (u.id === 'new') {
      if (!old) board.addUnit({ ...u, x: at.x, y: at.y }, { hollow: true });
      board.resculpt('new', u);
      return;
    }
    if (old && old.sig === sig) { old.u.name = u.name; if (old.x !== at.x || old.y !== at.y) board.walk(u.id, [[at.x, at.y]], 260).then(() => { const o = board.units.get(u.id); if (o) o.mini.rotation.y = 0.1; }); return; }
    if (old) board.removeUnit(u.id);
    const o = board.addUnit({ ...u, x: at.x, y: at.y }, { live: !old });
    o.sig = sig; o.mini.rotation.y = 0.1;
  });
  const was = app.close;
  app.close = !!b;
  board.lamp(lead);
  if (b) { const tall = innerWidth <= 899; board.focus(lead.x, lead.y); board.look({ pitch: 0.17, d: tall ? 5.6 : 3.1, h: 0.62 }); if (!was) board.snapView({ x: board.goal.x, z: board.goal.z }); } else if (was) frameStage();
  insets();
}
function lateJoin() {
  const d = $('dialog');
  const draw = () => { fill(d, h('div', { class: 'late' }, builder({ draw, pic: true, added: () => d.close() })), closeBtn()); const n = $('hname'); if (n) n.value = draft().name; };
  app.latejoin = draw;
  draw();
  if (!d.open) d.showModal();
}

// ---- menu ---------------------------------------------------------------------------------------------------
const closeBtn = () => h('button', { id: 'closemenu', class: 'quiet', onclick: () => $('dialog').close() }, 'Close');
function menu() {
  const d = $('dialog'), at = app.screen !== 'home';
  app.latejoin = null;
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  const draw = () => fill(d,
    h('h2', {}, 'How to play'),
    h('p', {}, 'Click a tile to walk your mini there. In a fight, lit tiles are the ones you can reach this turn. Each turn gives you movement, one action and one bonus action, in any order.'),
    h('p', {}, 'Click a foe to attack with your weapon, or play a card first. The dice drop into your hand: click them, flick them or press Space to throw.'),
    h('p', {}, 'In town and between fights, click anything that glints. Locked doors want a key, a pick or a shoulder; gates want a lever. Search a room for the doors nobody mentions. Gold is spent in Harrow.'),
    h('p', {}, 'Leaving a foe’s side lets it swing at you unless you disengage. Tiles that pulse red are about to be hit. Stand beside a downed friend to help them up.'),
    h('p', {}, 'For anything else, use “Try anything” and say what your hero does. The dungeon master picks a check and you roll it.'),
    h('dl', {}, row('Move the view', 'Drag, or W A S D'), row('Turn the view', 'Right-drag, Q and E, or two fingers'), row('Zoom', 'Wheel or pinch'), row('Play a card', '1 to 9'), row('Throw the dice', 'Space'), row('End turn', 'X'), row('Next hero', 'Tab'), row('Point at a tile', 'Shift-click, or press and hold')),
    h('label', { class: 'tick' }, h('input', { type: 'checkbox', id: 'auto', checked: settings.auto, onchange: (e) => setSetting('auto', e.target.checked) }), 'Throw my dice for me'),
    h('label', { class: 'tick' }, h('input', { type: 'checkbox', id: 'sound', checked: settings.sound, onchange: (e) => { setSetting('sound', e.target.checked); drawSound(); } }), 'Sound'),
    h('p', { class: 'credit' }, 'Class and ability icons by Lorc, Delapouite and contributors, ', h('a', { href: 'https://game-icons.net', target: '_blank', rel: 'noopener' }, 'game-icons.net'), ', CC BY 3.0.'),
    h('div', { class: 'row' }, closeBtn(), at ? h('button', { id: 'leave', onclick: () => { d.close(); leave(''); } }, table?.host ? 'Save and leave' : 'Leave the table') : null));
  draw();
  d.showModal();
}

// ---- go -----------------------------------------------------------------------------------------------------
try { board = new Board($('board')); } catch (e) {
  console.error(e);
  fill($('homebody'), h('p', { class: 'note' }, 'This game draws its table in 3D and this browser has no WebGL. Try another browser, or turn on hardware acceleration.'));
}
if (board) boot();
