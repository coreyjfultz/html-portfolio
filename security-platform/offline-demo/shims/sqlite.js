// node:sqlite (DatabaseSync / StatementSync) on top of SQLite compiled to WebAssembly, so the
// server code runs unchanged on the phone. Only the parts the server uses are here.
// Call setSqlite3() with the initialised module before opening a database.

let sqlite3 = null;
const open = new Map(); // file name -> DatabaseSync (the server opens the same file more than once)

export function setSqlite3(s) { sqlite3 = s; }

const isPlain = v => v && typeof v === 'object' && !(v instanceof Uint8Array) && !Array.isArray(v) && !ArrayBuffer.isView(v);
const fix = v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const CACHE = 400;
const safeReset = s => { try { s.reset(); } catch { /* the step error is the one that matters */ } };

class Statement {
  constructor(owner, sql) { this.owner = owner; this.sql = sql; this.s = owner.raw.prepare(sql); }
  bind(args) {
    const s = this.s;
    s.reset(true);
    if (!args.length || !s.parameterCount) return;
    if (args.length === 1 && isPlain(args[0])) {
      const o = {};
      for (const [k, v] of Object.entries(args[0])) {
        if (/^[:@$]/.test(k)) o[k] = fix(v);
        else for (const p of [':', '@', '$']) if (s.getParamIndex(p + k)) o[p + k] = fix(v);
      }
      s.bind(o);
    } else s.bind(args.map(fix));
  }
  row() {
    const s = this.s, n = s.columnCount, o = {};
    for (let i = 0; i < n; i++) {
      let v = s.get(i);
      if (typeof v === 'bigint' && v <= Number.MAX_SAFE_INTEGER && v >= Number.MIN_SAFE_INTEGER) v = Number(v);
      o[s.getColumnName(i)] = v;
    }
    return o;
  }
}

export class StatementSync {
  constructor(st) { this.st = st; }
  get(...args) {
    const st = this.st; st.bind(args);
    try { return st.s.step() ? st.row() : undefined; } finally { safeReset(st.s); }
  }
  all(...args) {
    const st = this.st; st.bind(args);
    const rows = [];
    try { while (st.s.step()) rows.push(st.row()); } finally { safeReset(st.s); }
    return rows;
  }
  run(...args) {
    const st = this.st; st.bind(args);
    try { while (st.s.step()) { /* run to the end */ } } finally { safeReset(st.s); }
    const db = st.owner;
    return { changes: db.raw.changes(), lastInsertRowid: Number(sqlite3.capi.sqlite3_last_insert_rowid(db.raw.pointer)) };
  }
  *iterate(...args) { yield* this.all(...args); }
  columns() { const s = this.st.s; return Array.from({ length: s.columnCount }, (_, i) => ({ name: s.getColumnName(i) })); }
  get sourceSQL() { return this.st.sql; }
  setReadBigInts() { /* numbers are always returned as numbers here */ }
  setAllowBareNamedParameters() { /* always allowed */ }
}

export class DatabaseSync {
  constructor(file = ':memory:') {
    if (!sqlite3) throw new Error('SQLite is not ready yet');
    const key = String(file);
    if (key !== ':memory:' && open.has(key)) return open.get(key);
    this.file = key;
    this.raw = new sqlite3.oo1.DB(':memory:', 'c');
    this.cache = new Map();
    if (key !== ':memory:') open.set(key, this);
  }
  prepare(sql) {
    let st = this.cache.get(sql);
    if (st) { this.cache.delete(sql); this.cache.set(sql, st); }
    else {
      st = new Statement(this, sql);
      this.cache.set(sql, st);
      if (this.cache.size > CACHE) { const [k, old] = this.cache.entries().next().value; this.cache.delete(k); try { old.s.finalize(); } catch { /* gone */ } }
    }
    return new StatementSync(st);
  }
  exec(sql) { this.raw.exec(sql); }
  close() { /* the demo keeps its database open */ }
  get isOpen() { return true; }
  get isTransaction() { return !sqlite3.capi.sqlite3_get_autocommit(this.raw.pointer); }
  function(name, opts, fn) { if (typeof opts === 'function') { fn = opts; opts = {}; } this.raw.createFunction(name, (ctx, ...a) => fn(...a), { deterministic: !!opts.deterministic }); }

  // --- demo only: save and load the whole database as bytes ---
  exportBytes() { return sqlite3.capi.sqlite3_js_db_export(this.raw.pointer); }
  importBytes(bytes) {
    for (const st of this.cache.values()) { try { st.s.finalize(); } catch { /* gone */ } }
    this.cache.clear();
    const { capi, wasm } = sqlite3;
    const p = wasm.allocFromTypedArray(bytes);
    const rc = capi.sqlite3_deserialize(this.raw.pointer, 'main', p, bytes.byteLength, bytes.byteLength,
      capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE);
    this.raw.checkRc(rc);
  }
  wipe() {
    for (const st of this.cache.values()) { try { st.s.finalize(); } catch { /* gone */ } }
    this.cache.clear();
    this.raw.close();
    this.raw = new sqlite3.oo1.DB(':memory:', 'c');
  }
}

export default { DatabaseSync, StatementSync };
