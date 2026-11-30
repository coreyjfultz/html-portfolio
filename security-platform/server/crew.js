// More than one technician on a job: the job's technician is the lead, and helpers can be added
// ("Also on this job"). Everyone on the crew sees the job on their day, can work it, and is
// checked for double booking, time off and blocked time like the lead.
import { registerHooks, findConflict, HttpError, get, nowLocal } from './resources.js';
import { getSettings } from './db.js';
import { timeOffDuring } from './timeoff.js';
import { blockedDuring } from './tasks.js';
import { queue, sendTechInvite, appUrl } from './notify.js';
import { G, isFieldRole } from '../public/js/schema.js';

/** SQL: is technician ? on job <alias> (lead or helper)? Takes the technician id twice. */
export const onCrewSql = (a = 'sc') => `(${a}.technician_id = ? OR ${a}.id IN (SELECT service_call_id FROM service_call_crew WHERE technician_id = ?))`;
export const crewOf = (db, callId) => db.prepare('SELECT technician_id FROM service_call_crew WHERE service_call_id = ? ORDER BY id').all(callId).map(r => r.technician_id);
/** Everyone on the job: the lead first, then helpers. */
export const wholeCrew = (db, call) => [...new Set([call.technician_id, ...crewOf(db, call.id)].filter(Boolean))];
export const isOnCrew = (db, call, techId) => !!techId && (call.technician_id === techId || crewOf(db, call.id).includes(techId));

const parseIds = v => {
  let arr = v;
  if (typeof v === 'string') { try { arr = JSON.parse(v); } catch { arr = v.split(','); } }
  return [...new Set((Array.isArray(arr) ? arr : []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
};
const addMin = (t, m) => { const d = new Date(`${String(t).slice(0, 16)}:00`); d.setMinutes(d.getMinutes() + m); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

registerHooks('service_calls', {
  beforeSave(db, data, { isCreate, existing, user, body, system }) {
    const lead = 'technician_id' in data ? data.technician_id : existing?.technician_id;
    const given = body && 'helper_ids' in body;
    const before = existing ? crewOf(db, existing.id) : [];
    let helpers = given ? parseIds(body.helper_ids) : before;
    helpers = helpers.filter(h => h !== lead);
    if (given) {
      for (const h of helpers) if (!db.prepare('SELECT 1 FROM technicians WHERE id = ? AND active = 1').get(h)) throw new HttpError(400, 'One of the helpers isn’t an active technician');
      const changed = helpers.length !== before.length || helpers.some(h => !before.includes(h));
      if (changed && isFieldRole(user?.role) && !system) throw new HttpError(403, 'Only the office can change who is on a job.');
      body.__helpers = helpers;
      body.__helpersBefore = before;
    }
    // Every helper is checked like the lead: other jobs, time off, blocked time.
    const m = { ...existing, ...data };
    if (body?.allow_conflict || !helpers.length || !m.scheduled_start || ['cancelled', 'completed'].includes(m.status)) return;
    const touched = isCreate || given || ['scheduled_start', 'duration_hours', 'status'].some(k => k in data && data[k] !== existing?.[k]);
    if (!touched) return;
    const canOverride = G.manage.includes(user?.role);
    const fail = msg => { const e = new HttpError(409, msg + (canOverride ? ' Choose another time or crew, or book anyway.' : ' Choose another time or crew.')); e.code = 'conflict'; e.canOverride = canOverride; throw e; };
    const end = addMin(m.scheduled_start, Math.round((Number(m.duration_hours) || 1) * 60));
    for (const h of helpers) {
      const name = db.prepare('SELECT name FROM technicians WHERE id = ?').get(h)?.name || 'A helper';
      const clash = findConflict(db, { id: existing?.id, technician_id: h, scheduled_start: m.scheduled_start, duration_hours: m.duration_hours, status: m.status });
      if (clash) fail(`Schedule conflict: ${name} is already booked ${clash.when} for SC-${clash.number} (${clash.customer}).`);
      const off = timeOffDuring(db, h, m.scheduled_start, end);
      if (off) fail(`${name} is off (${off.kind}) then.`);
      const b = blockedDuring(db, h, String(m.scheduled_start).slice(0, 16), end);
      if (b) fail(`${name} has blocked that time for a task: “${b.title}”.`);
    }
  },
  afterSave(db, row, { existing, body }) {
    const helpers = body?.__helpers;
    const before = body?.__helpersBefore || (existing ? crewOf(db, row.id) : []);
    if (helpers) {
      db.prepare('DELETE FROM service_call_crew WHERE service_call_id = ?').run(row.id);
      const ins = db.prepare('INSERT INTO service_call_crew (service_call_id, technician_id) VALUES (?,?)');
      for (const h of helpers) ins.run(row.id, h);
    }
    // Calendar invites for helpers, like the lead gets.
    if (getSettings(db).notify_tech_invites !== '1' || body?.notify === false) return;
    const now = helpers || crewOf(db, row.id);
    const booked = !!(row.scheduled_start && row.status === 'scheduled' && row.scheduled_start >= nowLocal());
    const timeChanged = !existing || existing.scheduled_start !== row.scheduled_start || existing.duration_hours !== row.duration_hours;
    const cancelled = row.status === 'cancelled' && existing && existing.status !== 'cancelled';
    const invite = booked ? now.filter(h => timeChanged || !before.includes(h)) : [];
    const cancel = existing?.scheduled_start ? (cancelled ? before : before.filter(h => !now.includes(h))) : [];
    if (!invite.length && !cancel.length) return;
    const old = existing ? { ...existing } : null;
    queue(async () => {
      const call = get(db, 'service_calls', row.id);
      for (const h of cancel) await sendTechInvite(db, { ...call, scheduled_start: old.scheduled_start }, h, { cancel: true, baseUrl: appUrl(db) });
      for (const h of invite) await sendTechInvite(db, call, h, { baseUrl: appUrl(db) });
    });
  },
});
