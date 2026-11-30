// Customers pick a time in the portal.
//
// Open times come from the office hours (Settings → Phone & on-call: days, open, close) cut into
// slots (e.g. 2 hours), from tomorrow-ish (minimum notice) up to N days out. A slot is open when at
// least one technician who takes online bookings is free then: not on another job (as lead or
// helper), not on approved time off, not a company holiday. Customers of an office get that
// office's technicians when it has any. Times already requested online but not yet assigned count
// as taken, so two customers can't grab the last free technician.
//
// Optional, off by default: without it customers send a request with a preferred day and time of
// day and the office calls to arrange it. Two ways to run it when it's on:
//   * "confirm" (default): the time is held, the office assigns the technician and confirms.
//   * "instant": the least-busy free technician is assigned and the customer is confirmed at once.
import { getSettings } from './db.js';
import { HttpError, create, update, todayLocal, nowLocal, addDays } from './resources.js';
import { tx } from './db.js';
import { G } from '../public/js/schema.js';

export const BOOKABLE = { service: 'Service / repair visit', maintenance: 'Maintenance / tune-up', inspection: 'Inspection', estimate: 'Estimate / site visit' };
const p2 = n => String(n).padStart(2, '0');
const stamp = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
/** "8:00–10:00 AM" or "10:00 AM–12:00 PM" */
const span = (a, b) => {
  const t = d => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const [x, y] = [t(a), t(b)];
  return x.slice(-2) === y.slice(-2) ? `${x.slice(0, -3)}–${y}` : `${x}–${y}`;
};
const toMin = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + (m || 0); };

export function bookingConfig(db) {
  const s = getSettings(db);
  return {
    on: s.online_booking === '1', mode: s.booking_mode === 'instant' ? 'instant' : 'confirm',
    hours: Math.min(8, Math.max(0.5, Number(s.booking_slot_hours) || 2)), notice: Math.max(0, Number(s.booking_notice_hours ?? 24)),
    days: Math.min(60, Math.max(1, Number(s.booking_days) || 14)),
    types: String(s.booking_types || 'service,maintenance,inspection,estimate').split(',').map(x => x.trim()).filter(t => BOOKABLE[t]),
    officeDays: String(s.office_days || '1,2,3,4,5').split(',').map(Number), open: s.office_open || '08:00', close: s.office_close || '17:00',
  };
}

/** Technicians customers can book, for this customer's office if it has its own. */
function pool(db, customerId) {
  const all = db.prepare('SELECT id, name, office_id FROM technicians WHERE active = 1 AND COALESCE(online_booking, 1) = 1').all();
  const office = customerId ? db.prepare('SELECT office_id FROM customers WHERE id = ?').get(customerId)?.office_id : null;
  const mine = office ? all.filter(t => t.office_id === office) : [];
  return mine.length ? mine : all;
}

/** Busy intervals [start, end) in ms for each technician, plus unassigned held times, for a date range. */
function busy(db, from, to) {
  const calls = db.prepare(`SELECT id, technician_id, scheduled_start, duration_hours FROM service_calls
    WHERE status <> 'cancelled' AND scheduled_start IS NOT NULL AND substr(scheduled_start,1,10) BETWEEN ? AND ?`).all(addDays(from, -1), to);
  const byTech = new Map(), held = [];
  const add = (t, iv) => { if (!byTech.has(t)) byTech.set(t, []); byTech.get(t).push(iv); };
  const crew = db.prepare('SELECT technician_id FROM service_call_crew WHERE service_call_id = ?');
  for (const c of calls) {
    const s = new Date(c.scheduled_start).getTime();
    const iv = [s, s + (Number(c.duration_hours) || 1) * 3600e3];
    if (c.technician_id) add(c.technician_id, iv); else held.push(iv);
    for (const h of crew.all(c.id)) add(h.technician_id, iv);
  }
  // Approved time off (all day, or between times)
  const off = db.prepare(`SELECT technician_id, starts_at, ends_at, all_day FROM time_off WHERE status = 'approved' AND technician_id IS NOT NULL
    AND substr(starts_at,1,10) <= ? AND substr(ends_at,1,10) >= ?`).all(to, from);
  for (const o of off) {
    const s = new Date(o.all_day || o.starts_at.length <= 10 ? `${o.starts_at.slice(0, 10)}T00:00` : o.starts_at).getTime();
    const e = new Date(o.all_day || o.ends_at.length <= 10 ? `${o.ends_at.slice(0, 10)}T23:59` : o.ends_at).getTime();
    add(o.technician_id, [s, e]);
  }
  return { byTech, held };
}
const overlaps = (list, [s, e]) => (list || []).some(([a, b]) => a < e && s < b);

/** Open times: [{ date, label, slots: [{ start, end, label }] }] */
export function openSlots(db, customerId, { now = new Date() } = {}) {
  const cfg = bookingConfig(db);
  if (!cfg.on) return [];
  const techs = pool(db, customerId);
  if (!techs.length) return [];
  const first = todayLocal();
  const last = addDays(first, cfg.days);
  const holidays = new Set(db.prepare('SELECT date FROM company_holidays WHERE date BETWEEN ? AND ?').all(first, last).map(h => h.date));
  const { byTech, held } = busy(db, first, last);
  const earliest = now.getTime() + cfg.notice * 3600e3;
  const out = [];
  for (let d = 0; d <= cfg.days; d++) {
    const date = addDays(first, d);
    const dow = new Date(`${date}T12:00`).getDay();
    if (!cfg.officeDays.includes(dow) || holidays.has(date)) continue;
    const slots = [];
    for (let m = toMin(cfg.open); m + cfg.hours * 60 <= toMin(cfg.close); m += cfg.hours * 60) {
      const s = new Date(`${date}T${p2(Math.floor(m / 60))}:${p2(m % 60)}`).getTime();
      const iv = [s, s + cfg.hours * 3600e3];
      if (s < earliest) continue;
      const free = techs.filter(t => !overlaps(byTech.get(t.id), iv)).length;
      const taken = held.filter(h => h[0] < iv[1] && iv[0] < h[1]).length;
      if (free - taken > 0) slots.push({ start: stamp(new Date(iv[0])), end: stamp(new Date(iv[1])), label: span(new Date(iv[0]), new Date(iv[1])) });
    }
    if (slots.length) out.push({ date, label: new Date(`${date}T12:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), slots });
  }
  return out;
}

/** Book a slot for a customer (from the portal). */
export function bookSlot(db, { customerId, siteId, start, callType, systemType, title, description, byName }) {
  const cfg = bookingConfig(db);
  if (!cfg.on) throw new HttpError(400, 'Online booking is not available. Please send a request instead.');
  if (!cfg.types.includes(callType)) throw new HttpError(400, 'Choose what kind of visit you need');
  const open = db.prepare("SELECT COUNT(*) AS n FROM service_calls WHERE customer_id = ? AND status IN ('new','scheduled') AND description LIKE '%Booked online%' AND scheduled_start >= ?").get(customerId, nowLocal()).n;
  if (open >= 3) throw new HttpError(429, 'You already have 3 visits booked. Call us if you need more.');
  return tx(db, () => {
    const slot = openSlots(db, customerId).flatMap(d => d.slots).find(x => x.start === start);
    if (!slot) throw new HttpError(409, 'Sorry, that time was just taken. Please pick another.');
    let tech = null;
    if (cfg.mode === 'instant') {
      const s = new Date(slot.start).getTime(), e = new Date(slot.end).getTime();
      const { byTech } = busy(db, slot.start.slice(0, 10), slot.start.slice(0, 10));
      const load = t => (byTech.get(t.id) || []).filter(([a]) => new Date(a).toDateString() === new Date(s).toDateString()).length;
      tech = pool(db, customerId).filter(t => !overlaps(byTech.get(t.id), [s, e])).sort((a, b) => load(a) - load(b))[0] || null;
    }
    const when = new Date(slot.start).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const call = create(db, 'service_calls', {
      customer_id: customerId, site_id: siteId || null, title: String(title || BOOKABLE[callType]).slice(0, 200), call_type: callType,
      system_type: ['camera', 'alarm', 'fire alarm', 'sprinkler', 'extinguisher', 'access control', 'other'].includes(systemType) ? systemType : 'other',
      priority: 'normal', status: tech ? 'scheduled' : 'new', technician_id: tech?.id ?? null, scheduled_start: slot.start, duration_hours: cfg.hours,
      description: `${String(description || '').slice(0, 4000)}\n\n— Booked online through the customer portal by ${byName} for ${when}.${tech ? '' : ' Please assign a technician and confirm.'}`.trim(),
    }, { id: null, name: `${byName} (portal)`, role: 'owner' });
    return { call, slot, when, confirmed: !!tech, technician: tech?.name || null };
  });
}

/** The customer cancels a visit they booked online (not too close to the time). */
export function cancelBooking(db, customerId, callId, byName) {
  const c = db.prepare('SELECT * FROM service_calls WHERE id = ? AND customer_id = ?').get(callId, customerId);
  if (!c || !['new', 'scheduled'].includes(c.status) || !String(c.description || '').includes('Booked online')) throw new HttpError(404, 'Not found');
  const cfg = bookingConfig(db);
  if (c.scheduled_start && new Date(c.scheduled_start).getTime() - Date.now() < cfg.notice * 3600e3) throw new HttpError(400, 'It’s too close to the visit to cancel online. Please call us.');
  update(db, 'service_calls', c.id, { status: 'cancelled', resolution: `Cancelled online by ${byName}` }, { id: null, name: `${byName} (portal)`, role: 'owner' });
  return c;
}

export function registerBookingAdminRoutes(r) {
  r('GET', '/api/booking/preview', G.staff, ({ db, query }) => ({ config: bookingConfig(db), days: openSlots(db, Number(query.customer_id) || null) }));
}
