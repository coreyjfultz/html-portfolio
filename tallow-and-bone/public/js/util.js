// Small shared helpers. No DOM, no Node: this runs in the browser and on the server.
export function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
export const pick = (rng, list) => list[Math.floor(rng() * list.length)];
export function shuffle(rng, list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// Tiles are measured the way a battle map is: a diagonal costs the same as a straight step.
export const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export function parseDice(str) {
  const m = /^(\d+)d(\d+)(?:\s*\+\s*(\d+))?$/.exec(String(str).trim());
  return m ? { n: +m[1], d: +m[2], k: +(m[3] || 0) } : null;
}
export function rollDice(rng, str, { crit = false, extra = 0 } = {}) {
  const p = parseDice(str);
  if (!p) return { total: 0, dice: [] };
  const n = (p.n + extra) * (crit ? 2 : 1);
  const dice = Array.from({ length: n }, () => int(rng, 1, p.d));
  return { total: dice.reduce((s, v) => s + v, 0) + p.k, dice };
}
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
