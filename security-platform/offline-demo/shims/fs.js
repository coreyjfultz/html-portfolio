// node:fs for the offline demo: an in-memory file system (photos, signatures, PDFs, the secret
// key), saved to the phone's storage by the service worker. Only what the server uses.
import path from 'path-browserify';
import { Buffer } from './buffer.js';

const files = new Map(); // absolute path -> { data: Uint8Array, mtimeMs }
const dirs = new Set(['/']);
const listeners = new Set();
const changed = () => { for (const f of listeners) f(); };

const abs = p => path.resolve('/app', String(p instanceof URL ? p.pathname : p));
const err = (code, op, p) => Object.assign(new Error(`${code}: ${{ ENOENT: 'no such file or directory', EEXIST: 'file already exists', EISDIR: 'illegal operation on a directory', ENOTDIR: 'not a directory', ENOTEMPTY: 'directory not empty' }[code] || code}, ${op} '${p}'`), { code, errno: -2, syscall: op, path: p });
const enc = o => (typeof o === 'string' ? o : o?.encoding || null);
const toBytes = (d, e) => (typeof d === 'string' ? Buffer.from(d, e || 'utf8') : d instanceof Uint8Array ? Buffer.from(d) : Buffer.from(d.buffer ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : d));
const parentsOf = p => { const out = []; let d = path.dirname(p); while (d !== '/' && !dirs.has(d)) { out.unshift(d); d = path.dirname(d); } return out; };

class Stats {
  constructor(isDir, size, mtimeMs) { Object.assign(this, { size, mtimeMs, mtime: new Date(mtimeMs), ctime: new Date(mtimeMs), birthtime: new Date(mtimeMs), mode: isDir ? 0o40755 : 0o100644 }); this.dir = isDir; }
  isDirectory() { return this.dir; }
  isFile() { return !this.dir; }
  isSymbolicLink() { return false; }
}
class Dirent { constructor(name, dir, parent) { this.name = name; this.dir = dir; this.parentPath = parent; this.path = parent; } isDirectory() { return this.dir; } isFile() { return !this.dir; } isSymbolicLink() { return false; } }

export function existsSync(p) { if (p == null) return false; const a = abs(p); return files.has(a) || dirs.has(a); }
export function mkdirSync(p, o = {}) {
  const a = abs(p);
  if (dirs.has(a)) { if (o.recursive) return undefined; throw err('EEXIST', 'mkdir', a); }
  if (files.has(a)) throw err('EEXIST', 'mkdir', a);
  const missing = parentsOf(a);
  if (missing.length && !o.recursive) throw err('ENOENT', 'mkdir', a);
  for (const d of missing) dirs.add(d);
  dirs.add(a);
  return o.recursive ? (missing[0] || a) : undefined;
}
export function readFileSync(p, o) {
  if (typeof p === 'number') p = fds.get(p)?.path;
  const a = abs(p), f = files.get(a);
  if (!f) throw err(dirs.has(a) ? 'EISDIR' : 'ENOENT', 'open', a);
  const b = Buffer.from(f.data);
  const e = enc(o);
  return e ? b.toString(e) : b;
}
export function writeFileSync(p, data, o) {
  const a = abs(p);
  if (dirs.has(a)) throw err('EISDIR', 'open', a);
  if (!dirs.has(path.dirname(a))) throw err('ENOENT', 'open', a);
  const flag = typeof o === 'object' && o?.flag;
  const bytes = toBytes(data, enc(o));
  if (flag && flag.startsWith('a') && files.has(a)) return appendFileSync(p, data, o);
  if (flag === 'wx' && files.has(a)) throw err('EEXIST', 'open', a);
  files.set(a, { data: bytes, mtimeMs: Date.now() });
  changed();
}
export function appendFileSync(p, data, o) {
  const a = abs(p), f = files.get(a);
  const add = toBytes(data, enc(o));
  if (!f) return writeFileSync(p, add);
  f.data = Buffer.concat([Buffer.from(f.data), add]);
  f.mtimeMs = Date.now();
  changed();
}
export function statSync(p, o = {}) {
  const a = abs(p);
  if (dirs.has(a)) return new Stats(true, 4096, Date.now());
  const f = files.get(a);
  if (f) return new Stats(false, f.data.length, f.mtimeMs);
  if (o.throwIfNoEntry === false) return undefined;
  throw err('ENOENT', 'stat', a);
}
export const lstatSync = statSync;
export function readdirSync(p, o = {}) {
  const a = abs(p);
  if (!dirs.has(a)) throw err(files.has(a) ? 'ENOTDIR' : 'ENOENT', 'scandir', a);
  const pre = a === '/' ? '/' : a + '/';
  const names = new Map();
  for (const f of files.keys()) if (f.startsWith(pre) && !f.slice(pre.length).includes('/')) names.set(f.slice(pre.length), false);
  for (const d of dirs) if (d !== a && d.startsWith(pre) && !d.slice(pre.length).includes('/')) names.set(d.slice(pre.length), true);
  const list = [...names.keys()].sort();
  return o.withFileTypes ? list.map(n => new Dirent(n, names.get(n), a)) : list;
}
export function rmSync(p, o = {}) {
  const a = abs(p);
  if (files.delete(a)) { changed(); return; }
  if (dirs.has(a)) {
    const pre = a + '/';
    const inside = [...files.keys()].filter(f => f.startsWith(pre));
    if (!o.recursive && (inside.length || [...dirs].some(d => d.startsWith(pre)))) throw err('ENOTEMPTY', 'rm', a);
    for (const f of inside) files.delete(f);
    for (const d of [...dirs]) if (d === a || d.startsWith(pre)) dirs.delete(d);
    changed();
    return;
  }
  if (!o.force) throw err('ENOENT', 'rm', a);
}
export function unlinkSync(p) { const a = abs(p); if (!files.delete(a)) throw err('ENOENT', 'unlink', a); changed(); }
export const rmdirSync = (p, o) => rmSync(p, { ...o, recursive: o?.recursive });
export function renameSync(from, to) {
  const a = abs(from), b = abs(to);
  if (files.has(a)) { files.set(b, files.get(a)); files.delete(a); changed(); return; }
  if (dirs.has(a)) {
    const pre = a + '/';
    for (const [f, v] of [...files]) if (f.startsWith(pre)) { files.delete(f); files.set(b + f.slice(a.length), v); }
    for (const d of [...dirs]) if (d === a || d.startsWith(pre)) { dirs.delete(d); dirs.add(b + d.slice(a.length)); }
    changed();
    return;
  }
  throw err('ENOENT', 'rename', a);
}
export function copyFileSync(from, to) {
  const f = files.get(abs(from));
  if (!f) throw err('ENOENT', 'copyfile', abs(from));
  writeFileSync(to, f.data);
}
export function cpSync(from, to, o = {}) {
  const a = abs(from), b = abs(to);
  if (files.has(a)) return copyFileSync(a, b);
  if (!dirs.has(a)) throw err('ENOENT', 'cp', a);
  mkdirSync(b, { recursive: true });
  for (const n of readdirSync(a)) cpSync(path.join(a, n), path.join(b, n), o);
}
let tmpN = 0;
export function mkdtempSync(prefix) { const d = `${abs(prefix)}${Date.now().toString(36)}${(tmpN++).toString(36)}`; mkdirSync(d, { recursive: true }); return d; }
export function accessSync(p) { if (!existsSync(p)) throw err('ENOENT', 'access', abs(p)); }
export const constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 };
export function statfsSync() { return { bavail: 1e6, bsize: 4096, blocks: 2e6 }; }

// File descriptors (only for reading a file in pieces).
const fds = new Map();
let fdN = 10;
export function openSync(p, flags = 'r') {
  const a = abs(p);
  if (/^[wa]/.test(String(flags))) { if (!files.has(a) || String(flags).startsWith('w')) writeFileSync(a, ''); }
  else if (!files.has(a)) throw err('ENOENT', 'open', a);
  fds.set(++fdN, { path: a });
  return fdN;
}
export function readSync(fd, buf, off = 0, len = buf.length, pos = 0) {
  const f = files.get(fds.get(fd)?.path);
  if (!f) throw err('EBADF', 'read', '');
  const chunk = f.data.subarray(pos ?? 0, (pos ?? 0) + len);
  buf.set(chunk, off);
  return chunk.length;
}
export function writeSync(fd, data) { const p = fds.get(fd)?.path; appendFileSync(p, data); return typeof data === 'string' ? Buffer.byteLength(data) : data.length; }
export function closeSync(fd) { fds.delete(fd); }

// Streams: enough for "send this file as the response" and "save this download".
export function createReadStream(p) {
  const a = abs(p);
  const s = {
    pipe(dest) {
      try { const data = readFileSync(a); if (dest.writeHead && !dest.headersSent && !dest.statusCode) dest.statusCode = 200; dest.end(data); }
      catch (e) { (s.handlers.error || []).forEach(h => h(e)); if (!s.handlers.error) dest.destroy?.(e); }
      return dest;
    },
    handlers: {},
    on(ev, h) { (s.handlers[ev] ||= []).push(h); return s; },
    once(ev, h) { return s.on(ev, h); },
    async *[Symbol.asyncIterator]() { yield readFileSync(a); },
    destroy() {},
  };
  return s;
}
export function createWriteStream(p) {
  const parts = [];
  const handlers = {};
  return {
    write(c) { parts.push(toBytes(c)); return true; },
    end(c) { if (c) parts.push(toBytes(c)); writeFileSync(p, Buffer.concat(parts)); (handlers.finish || []).forEach(h => h()); (handlers.close || []).forEach(h => h()); },
    on(ev, h) { (handlers[ev] ||= []).push(h); return this; },
    once(ev, h) { return this.on(ev, h); },
    destroy() {},
  };
}

const wrap = f => (...a) => { try { return Promise.resolve(f(...a)); } catch (e) { return Promise.reject(e); } };
export const promises = {
  readFile: wrap(readFileSync), writeFile: wrap(writeFileSync), appendFile: wrap(appendFileSync), stat: wrap(statSync), lstat: wrap(statSync),
  readdir: wrap(readdirSync), mkdir: wrap(mkdirSync), rm: wrap(rmSync), unlink: wrap(unlinkSync), rename: wrap(renameSync), copyFile: wrap(copyFileSync),
  access: wrap(accessSync), mkdtemp: wrap(mkdtempSync), cp: wrap(cpSync),
};

// --- demo only: save / load / wipe the whole file system ---
export const vfs = {
  onChange(f) { listeners.add(f); },
  dump() { return { dirs: [...dirs], files: [...files].map(([p, f]) => [p, f.data, f.mtimeMs]) }; },
  load(snap) {
    files.clear(); dirs.clear(); dirs.add('/');
    for (const d of snap?.dirs || []) dirs.add(d);
    for (const [p, data, mtimeMs] of snap?.files || []) files.set(p, { data: new Uint8Array(data), mtimeMs });
  },
  wipe() { files.clear(); dirs.clear(); dirs.add('/'); },
  put(p, data) { const a = abs(p); for (const d of parentsOf(a)) dirs.add(d); dirs.add(path.dirname(a)); files.set(a, { data: toBytes(data), mtimeMs: Date.now() }); },
};

export default {
  existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, statSync, lstatSync, readdirSync, rmSync, rmdirSync, unlinkSync, renameSync,
  copyFileSync, cpSync, mkdtempSync, accessSync, constants, statfsSync, openSync, readSync, writeSync, closeSync, createReadStream, createWriteStream, promises,
};
