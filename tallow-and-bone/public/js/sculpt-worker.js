// Turns a request for a piece into its finished mesh. Runs inside a worker; also imported directly.
import { cast } from './sculpt.js';
import { hero, foe } from './figures.js';
import { prop } from './scenery.js';
import { MONSTERS, BOSSES, palette } from './data.js';

const GROUND = { crypt: 'stone', cavern: 'cave', keep: 'earth', forge: 'ash', temple: 'temple', wilds: 'earth', town: 'earth' };
// face: where a portrait should look.
const figure = (s, v) => Object.assign(cast(s, v), { face: s.face || null });
export function build(q) {
  if (q.kind === 'hero') return figure(hero(q), q.voxel);
  if (q.kind === 'foe') { const m = BOSSES[q.foe] || MONSTERS[q.foe] || { look: 'robe', col: '#d9c48f', size: 1 }, k = m.size || 1; return figure(foe({ ...m, boss: !!BOSSES[q.foe] }, GROUND[q.theme]), q.voxel * Math.max(1, k * 0.8)); }
  return cast(prop(q.type, { id: q.theme, pal: palette(q.theme) }, q.v), q.voxel);
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = ({ data }) => { try { const m = build(data); self.postMessage({ m }, [m.pos, m.norm, m.col, m.fin, m.idx].map((a) => a.buffer)); } catch (e) { self.postMessage({ err: e.stack || String(e) }); } };
