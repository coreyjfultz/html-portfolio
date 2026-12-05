// node:crypto for the offline demo: hashes, HMAC, scrypt and AES-GCM in plain JavaScript
// (synchronous, like Node's). Signing keys (push notifications, Apple/Google) aren't needed offline.
import { Buffer } from './buffer.js';
import { sha1, md5 } from '@noble/hashes/legacy.js';
import { sha256, sha512, sha384, sha224 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { gcm } from '@noble/ciphers/aes.js';

const HASHES = { sha1, md5, sha256, sha512, sha384, sha224 };
const algo = name => {
  const h = HASHES[String(name).toLowerCase().replace(/^rsa-/, '').replace('-', '')];
  if (!h) throw new Error(`Hash ${name} is not available in the offline demo`);
  return h;
};
const bytes = (v, enc) => (typeof v === 'string' ? Buffer.from(v, enc || 'utf8') : v instanceof Uint8Array ? v : Buffer.from(v));
const out = (u8, enc) => { const b = Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength); return enc ? b.toString(enc) : b; };

class Digest {
  constructor(make) { this.h = make(); }
  update(v, enc) { this.h.update(bytes(v, enc)); return this; }
  digest(enc) { return out(this.h.digest(), enc); }
}
export const createHash = name => { const a = algo(name); return new Digest(() => a.create()); };
export const createHmac = (name, key) => { const a = algo(name); return new Digest(() => hmac.create(a, bytes(key))); };

export function randomBytes(n, cb) {
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(n, i + 65536)));
  if (cb) { cb(null, b); return undefined; }
  return b;
}
export const randomUUID = () => crypto.randomUUID();
export const randomInt = (min, max) => { if (max === undefined) { max = min; min = 0; } return min + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (max - min)); };
export const getRandomValues = a => crypto.getRandomValues(a);

export function scryptSync(pw, salt, len, o = {}) {
  return out(scrypt(bytes(pw), bytes(salt), { N: o.N || o.cost || 16384, r: o.r || o.blockSize || 8, p: o.p || o.parallelization || 1, dkLen: len }));
}
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

// AES-256-GCM, the only cipher the server uses (stored secrets).
class Gcm {
  constructor(decrypt, alg, key, iv) {
    if (!/gcm$/i.test(alg)) throw new Error(`${alg} is not available in the offline demo`);
    this.decrypt = decrypt; this.key = bytes(key); this.iv = bytes(iv); this.parts = []; this.tag = null;
  }
  update(v, enc, outEnc) { this.parts.push(bytes(v, enc)); return outEnc ? '' : Buffer.alloc(0); }
  setAuthTag(t) { this.tag = bytes(t); return this; }
  setAAD() { return this; }
  final(outEnc) {
    const data = Buffer.concat(this.parts.map(p => Buffer.from(p)));
    const c = gcm(this.key, this.iv);
    if (this.decrypt) return out(c.decrypt(Buffer.concat([data, this.tag])), outEnc);
    const sealed = c.encrypt(data);
    this.tag = Buffer.from(sealed.subarray(sealed.length - 16));
    return out(sealed.subarray(0, sealed.length - 16), outEnc);
  }
  getAuthTag() { return this.tag; }
}
export const createCipheriv = (alg, key, iv) => new Gcm(false, alg, key, iv);
export const createDecipheriv = (alg, key, iv) => new Gcm(true, alg, key, iv);

const offline = what => () => { throw new Error(`${what} isn't available in the offline demo`); };
export const sign = offline('Signing');
export const generateKeyPairSync = offline('Key generation');
export const createPrivateKey = offline('Private keys');
export const webcrypto = globalThis.crypto;

export default { createHash, createHmac, randomBytes, randomUUID, randomInt, getRandomValues, scryptSync, timingSafeEqual, createCipheriv, createDecipheriv, sign, generateKeyPairSync, createPrivateKey, webcrypto };
