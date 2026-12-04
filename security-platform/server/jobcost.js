// What a job really cost (direct costs only) and what it made:
//
//   labor     each person on the crew: time on the job + drive time, × their hourly cost
//   materials parts used on the job, at what they cost the company
//   truck     miles driven × (gas price ÷ the truck's MPG + wear & tear per mile)
//   other     expenses attached to the job (lift rental, permit, subcontractor…)
//
// Time comes from the job itself: "On my way" → started → completed. Without those times, the
// labor hours typed on the job, else its estimated duration (and the job says so). The office can
// adjust any person's hours. Clock time not spent on jobs is "shop / unassigned time": it isn't
// charged to any job or category.
import { getSettings } from './db.js';
import { registerHooks, round2, nowLocal, todayLocal, HttpError } from './resources.js';
import { audit, decrypt } from './security.js';
import { distanceM, officePoint } from './timeclock.js';
import { officePointForJob } from './offices.js';
import { jobPoint, routeTrip, pointFor } from './tracking.js';
import { wholeCrew } from './crew.js';
import { RESOURCES } from '../public/js/schema.js';

export const JOB_CATEGORIES = RESOURCES.service_calls.fields.find(f => f.name === 'system_type').options;
const hoursBetween = (a, b) => (a && b) ? Math.max(0, (new Date(b) - new Date(a)) / 3600e3) : null;
const M_PER_MI = 1609.344;

// ------------------------------------------------------------------ when the work happened
registerHooks('service_calls', {
  beforeSave(db, data, { existing }) {
    if (!data.status || data.status === existing?.status) return;
    if (data.status === 'en route' && !existing?.en_route_at) data.en_route_at = nowLocal();
    if (data.status === 'in progress' && !existing?.started_at) data.started_at = nowLocal();
    // Completed straight from "on my way": the work started when they got there (unknown) → leave it.
  },
});

// ------------------------------------------------------------------ truck cost per mile
export function vehicleRates(db, vehicle, date = todayLocal()) {
  const s = getSettings(db);
  const mpg = Number(vehicle?.mpg) > 0 ? Number(vehicle.mpg) : Math.max(1, Number(s.vehicle_mpg) || 15);
  const wear = Number(s.vehicle_wear_per_mile) >= 0 && s.vehicle_wear_per_mile !== '' ? Number(s.vehicle_wear_per_mile) : 0.25;
  const price = gasPriceOn(db, date);
  return { mpg, wear, gas: price.price, gas_source: price.source, gas_week: price.week, fuel_per_mile: round2(price.price / mpg * 1000) / 1000, per_mile: Math.round((price.price / mpg + wear) * 1000) / 1000 };
}

/** The gas price for a date: the weekly published price (if turned on) or the price set in Settings. */
export function gasPriceOn(db, date = todayLocal()) {
  const s = getSettings(db);
  const manual = Number(s.gas_price) > 0 ? Number(s.gas_price) : 3.25;
  if (s.gas_price_source !== 'eia') return { price: manual, source: 'set in Settings', week: null };
  const r = db.prepare('SELECT week, price FROM gas_prices WHERE week <= ? ORDER BY week DESC LIMIT 1').get(String(date).slice(0, 10))
    || db.prepare('SELECT week, price FROM gas_prices ORDER BY week LIMIT 1').get();
  return r ? { price: r.price, source: 'U.S. EIA weekly average', week: r.week } : { price: manual, source: 'set in Settings (no published price yet)', week: null };
}

// EIA's weekly retail regular gasoline prices (free API key from eia.gov). Regions = PADD areas.
export const GAS_REGIONS = {
  US: ['EMM_EPMR_PTE_NUS_DPG', 'U.S. average'],
  R10: ['EMM_EPMR_PTE_R10_DPG', 'East Coast'],
  R20: ['EMM_EPMR_PTE_R20_DPG', 'Midwest'],
  R30: ['EMM_EPMR_PTE_R30_DPG', 'Gulf Coast'],
  R40: ['EMM_EPMR_PTE_R40_DPG', 'Rocky Mountain'],
  R50: ['EMM_EPMR_PTE_R50_DPG', 'West Coast'],
};
export async function refreshGasPrices(db, { weeks = 60 } = {}) {
  const s = getSettings(db);
  if (s.gas_price_source !== 'eia') return { skipped: 'not using published prices' };
  let key = process.env.EIA_API_KEY || '';
  if (!key && s.eia_api_key) { try { key = decrypt(s.eia_api_key); } catch { key = ''; } }
  if (!key) throw new HttpError(400, 'Add a free EIA API key (eia.gov/opendata) to use published gas prices.');
  const series = (GAS_REGIONS[s.gas_region] || GAS_REGIONS.US)[0];
  const base = process.env.EIA_API_BASE || 'https://api.eia.gov';
  const q = new URLSearchParams({ api_key: key, frequency: 'weekly', 'data[0]': 'value', 'facets[series][]': series, 'sort[0][column]': 'period', 'sort[0][direction]': 'desc', length: String(weeks) });
  const res = await fetch(`${base}/v2/petroleum/pri/gnd/data/?${q}`);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(400, `Gas prices: ${d.error || d.message || `EIA error ${res.status}`}`);
  const ins = db.prepare('INSERT INTO gas_prices (week, price, source) VALUES (?,?,?) ON CONFLICT(week) DO UPDATE SET price = excluded.price, source = excluded.source');
  let n = 0;
  for (const r of d.response?.data || []) { const p = Number(r.value); if (r.period && p > 0) { ins.run(r.period, p, series); n++; } }
  return { weeks: n, latest: db.prepare('SELECT week, price FROM gas_prices ORDER BY week DESC LIMIT 1').get() || null };
}

// ------------------------------------------------------------------ one job
const settingsCache = new WeakMap();
const cfg = db => {
  const s = getSettings(db);
  return { road: Math.max(1, Number(s.road_factor) || 1.3), mph: Math.max(10, Number(s.avg_speed_mph) || 30), target: Number(s.target_margin) >= 0 && s.target_margin !== '' ? Number(s.target_margin) : 30, office: officePoint(s) };
};

/** Miles the truck drove for this job: GPS from the lead's phone if shared, else from the previous stop. */
function milesFor(db, call, c) {
  const here = jobPoint(db, call);
  // Phone locations while on the clock, between "On my way" and starting.
  if (call.en_route_at && call.technician_id) {
    const u = db.prepare('SELECT id FROM users WHERE technician_id = ? AND active = 1 ORDER BY id LIMIT 1').get(call.technician_id);
    if (u) {
      const pts = db.prepare('SELECT lat, lng FROM phone_positions WHERE user_id = ? AND at BETWEEN ? AND ? ORDER BY at').all(u.id, call.en_route_at, call.started_at || call.completed_at || call.en_route_at);
      if (pts.length >= 3) {
        let m = 0; for (let i = 1; i < pts.length; i++) m += distanceM(pts[i - 1], pts[i]);
        if (m > 200) return { miles: round2(m / M_PER_MI), how: 'phone GPS' };
      }
    }
  }
  if (!here) return { miles: 0, how: 'no map location for this address' };
  const day = String(call.scheduled_start || call.completed_at || '').slice(0, 10);
  const sameDay = call.technician_id && day ? db.prepare(`SELECT id, customer_id, site_id, scheduled_start FROM service_calls WHERE technician_id = ? AND id <> ? AND status <> 'cancelled'
      AND substr(scheduled_start,1,10) = ? ORDER BY scheduled_start`).all(call.technician_id, call.id, day) : [];
  const prev = [...sameDay].reverse().find(j => j.scheduled_start < (call.scheduled_start || ''));
  const base = officePointForJob(db, call) || c.office; // the job's office (or the customer's / tech's)
  const from = (prev && jobPoint(db, prev)) || base;
  if (!from) return { miles: 0, how: 'no office location set' };
  let m = distanceM(from, here);
  const last = !sameDay.some(j => j.scheduled_start > (call.scheduled_start || ''));
  if (last && base) m += distanceM(here, base); // last job of the day: back to the shop
  return { miles: round2(m * c.road / M_PER_MI), how: `estimated from ${prev ? 'the previous job' : base?.name || 'the office'}${last && base ? ' and back' : ''}` };
}

export function jobCost(db, call, c = cfg(db)) {
  const flags = [];
  // Time on the job
  let onsite = hoursBetween(call.started_at, call.completed_at), timeHow = 'started → completed';
  if (onsite == null) { onsite = Number(call.labor_hours) > 0 ? Number(call.labor_hours) : null; timeHow = 'labor hours on the job'; }
  if (onsite == null) { onsite = Number(call.duration_hours) || 1; timeHow = 'estimated duration'; flags.push('estimated time'); }
  const { miles, how: milesHow } = milesFor(db, call, c);
  let drive = hoursBetween(call.en_route_at, call.started_at);
  let driveHow = 'on my way → started';
  if (drive == null || drive > 4) { drive = miles / c.mph; driveHow = 'estimated from miles'; }
  const overrides = Object.fromEntries(db.prepare('SELECT * FROM job_labor WHERE service_call_id = ?').all(call.id).map(r => [r.technician_id, r]));
  const crew = wholeCrew(db, call).map((tid, i) => {
    const t = db.prepare('SELECT id, name, hourly_cost FROM technicians WHERE id = ?').get(tid) || { id: tid, name: 'Technician' };
    const o = overrides[tid];
    const on = o?.onsite_hours != null ? o.onsite_hours : onsite;
    const dr = o?.drive_hours != null ? o.drive_hours : drive;
    const rate = Number(t.hourly_cost) || 0;
    if (!rate) flags.push(`no hourly cost for ${t.name}`);
    return { technician_id: tid, name: t.name, role: i === 0 ? 'lead' : 'helper', onsite: round2(on), drive: round2(dr), hours: round2(on + dr), rate, cost: round2((on + dr) * rate), adjusted: !!o, adjusted_by: o?.edited_by || null };
  });
  const parts = db.prepare('SELECT COALESCE(SUM(qty * COALESCE(unit_cost,0)),0) AS cost, COALESCE(SUM(qty * COALESCE(unit_price,0)),0) AS price FROM service_call_parts WHERE service_call_id = ?').get(call.id);
  const other = db.prepare('SELECT COALESCE(SUM(amount),0) AS n FROM expenses WHERE service_call_id = ?').get(call.id).n;
  const vehicle = call.technician_id ? db.prepare("SELECT * FROM vehicles WHERE assigned_technician_id = ? AND status <> 'sold' ORDER BY id LIMIT 1").get(call.technician_id) : null;
  const rates = vehicleRates(db, vehicle, call.completed_at || call.scheduled_start);
  const truck = round2(miles * rates.per_mile);
  const inv = call.invoice_id ? db.prepare("SELECT subtotal FROM invoices WHERE id = ? AND status <> 'void'").get(call.invoice_id) : null;
  const billed = !call.billable ? 0 : round2(inv ? inv.subtotal : (Number(call.labor_hours) || 0) * (Number(call.labor_rate) || 0) + parts.price);
  if (call.billable && !inv) flags.push('not invoiced yet');
  const labor = round2(crew.reduce((t, p) => t + p.cost, 0));
  const cost = round2(labor + parts.cost + truck + other);
  const profit = round2(billed - cost);
  const margin = billed ? Math.round(profit / billed * 1000) / 10 : null;
  if (billed && profit < 0) flags.unshift('lost money');
  else if (billed && margin < c.target) flags.unshift(`under ${c.target}% target`);
  return {
    id: call.id, number: call.number, title: call.title, date: String(call.completed_at || call.scheduled_start || '').slice(0, 10),
    category: call.system_type || 'other', call_type: call.call_type, customer: call.customer_name || call.customer_id_label || null, customer_type: call.customer_type || null,
    crew, hours: round2(crew.reduce((t, p) => t + p.hours, 0)), time_how: timeHow, drive_how: driveHow,
    labor, materials: round2(parts.cost), other: round2(other), miles, miles_how: milesHow, truck, rates, cost, billed, profit, margin, billable: !!call.billable, flags,
  };
}

const jobRows = (db, from, to) => db.prepare(`SELECT sc.*, c.name AS customer_name, c.type AS customer_type FROM service_calls sc JOIN customers c ON c.id = sc.customer_id
  WHERE sc.status = 'completed' AND substr(sc.completed_at,1,10) BETWEEN ? AND ? ORDER BY sc.completed_at DESC LIMIT 3000`).all(from, to);

/** Monitoring / service-plan invoices in the range, split by the category of each customer's plans. */
function recurringByCategory(db, from, to) {
  const out = {};
  for (const inv of db.prepare(`SELECT customer_id, subtotal FROM invoices WHERE kind = 'monthly' AND status NOT IN ('void','draft') AND issue_date BETWEEN ? AND ?`).all(from, to)) {
    const plans = db.prepare('SELECT amount, COALESCE(system_type, \'alarm\') AS cat FROM recurring_charges WHERE customer_id = ?').all(inv.customer_id);
    const total = plans.reduce((t, p) => t + (p.amount || 0), 0);
    if (!total) { out.other = round2((out.other || 0) + inv.subtotal); continue; }
    for (const p of plans) out[p.cat] = round2((out[p.cat] || 0) + inv.subtotal * (p.amount || 0) / total);
  }
  return out;
}

/** Clock time not spent on jobs, per technician (shop time, training, waiting…). */
function unassignedTime(db, from, to, jobs) {
  const onJobs = {};
  for (const j of jobs) for (const p of j.crew) onJobs[p.technician_id] = (onJobs[p.technician_id] || 0) + p.hours;
  return db.prepare(`SELECT t.id, t.name, t.hourly_cost, SUM((julianday(COALESCE(e.clock_out, datetime('now','localtime'))) - julianday(e.clock_in)) * 24) AS clocked
      FROM time_entries e JOIN technicians t ON t.id = e.technician_id WHERE substr(e.clock_in,1,10) BETWEEN ? AND ? GROUP BY t.id`).all(from, to)
    .map(r => { const idle = Math.max(0, (r.clocked || 0) - (onJobs[r.id] || 0)); return { technician_id: r.id, name: r.name, clocked: round2(r.clocked), on_jobs: round2(onJobs[r.id] || 0), hours: round2(idle), cost: round2(idle * (Number(r.hourly_cost) || 0)) }; })
    .filter(r => r.clocked > 0);
}

// Spending that's already counted inside jobs another way, so it isn't counted twice as overhead.
export const COUNTED_IN_JOBS = { 'Parts & equipment': 'parts are counted on jobs when used', Fuel: 'counted in jobs through the truck cost per mile', 'Vehicle maintenance': 'counted in jobs through wear & tear per mile', Payroll: 'counted as labor on jobs and shop time' };

export function profitability(db, { from, to, group = 'category' }) {
  const c = cfg(db);
  const jobs = jobRows(db, from, to).map(j => jobCost(db, j, c));
  const keyOf = { category: j => [j.category], call_type: j => [j.call_type], customer_type: j => [j.customer_type || 'other'], technician: j => j.crew.map(p => p.name) }[group] || (j => [j.category]);
  const groups = {};
  const add = (k, j, share) => {
    const g = groups[k] ||= { key: k, jobs: 0, losses: 0, below_target: 0, billed: 0, labor: 0, materials: 0, truck: 0, other: 0, cost: 0, profit: 0, hours: 0, recurring: 0 };
    g.jobs++; if (j.profit < 0 && j.billed) g.losses++; else if (j.billed && j.margin < c.target) g.below_target++;
    for (const f of ['billed', 'labor', 'materials', 'truck', 'other', 'cost', 'profit', 'hours']) g[f] = round2(g[f] + j[f] * share);
  };
  for (const j of jobs) {
    if (group === 'technician') {
      // A crew's job is shared by each person's share of the hours.
      const total = j.hours || 1;
      for (const p of j.crew) add(p.name, j, (p.hours || 0) / total || 1 / j.crew.length);
    } else for (const k of keyOf(j)) add(k, j, 1);
  }
  const recurring = group === 'category' ? recurringByCategory(db, from, to) : {};
  for (const [k, v] of Object.entries(recurring)) { (groups[k] ||= { key: k, jobs: 0, losses: 0, below_target: 0, billed: 0, labor: 0, materials: 0, truck: 0, other: 0, cost: 0, profit: 0, hours: 0, recurring: 0 }).recurring = v; }
  const rows = Object.values(groups).map(g => ({ ...g, margin: g.billed ? Math.round(g.profit / g.billed * 1000) / 10 : null, with_recurring: round2(g.profit + (g.recurring || 0)) }))
    .sort((a, b) => b.with_recurring - a.with_recurring);
  const shop = unassignedTime(db, from, to, jobs);
  const overhead = db.prepare(`SELECT category, ROUND(SUM(amount), 2) AS amount FROM expenses WHERE service_call_id IS NULL AND date BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC`).all(from, to)
    .map(o => ({ ...o, excluded: COUNTED_IN_JOBS[o.category] || null }));
  const sum = (arr, f) => round2(arr.reduce((t, x) => t + (x[f] || 0), 0));
  const jobProfit = sum(jobs, 'profit');
  const recurringTotal = round2(Object.values(recurring).reduce((t, v) => t + v, 0));
  const shopCost = sum(shop, 'cost');
  const overheadTotal = round2(overhead.filter(o => !o.excluded).reduce((t, o) => t + o.amount, 0));
  const vehicleActual = round2(overhead.filter(o => ['Fuel', 'Vehicle maintenance'].includes(o.category)).reduce((t, o) => t + o.amount, 0));
  return {
    from, to, group, target: c.target, rows, jobs, shop, overhead,
    totals: { jobs: jobs.length, billed: sum(jobs, 'billed'), cost: sum(jobs, 'cost'), job_profit: jobProfit, recurring: recurringTotal, shop: shopCost, overhead: overheadTotal,
      operating: round2(jobProfit + recurringTotal - shopCost - overheadTotal), truck_estimated: sum(jobs, 'truck'), vehicle_actual: vehicleActual,
      losses: jobs.filter(j => j.billed && j.profit < 0).length },
    rates: vehicleRates(db, null, to),
  };
}

/** The office adjusts one person's hours on a job (e.g. a helper who left early). */
export function setLabor(db, callId, techId, { onsite_hours, drive_hours }, user) {
  const call = db.prepare('SELECT * FROM service_calls WHERE id = ?').get(callId);
  if (!call) throw new HttpError(404, 'Not found');
  if (!wholeCrew(db, call).includes(techId)) throw new HttpError(400, 'That person isn’t on this job');
  const num = v => v === '' || v == null ? null : (Number(v) >= 0 && Number(v) < 48 ? round2(v) : (() => { throw new HttpError(400, 'Hours must be between 0 and 48'); })());
  const on = num(onsite_hours), dr = num(drive_hours);
  if (on == null && dr == null) db.prepare('DELETE FROM job_labor WHERE service_call_id = ? AND technician_id = ?').run(callId, techId);
  else db.prepare(`INSERT INTO job_labor (service_call_id, technician_id, onsite_hours, drive_hours, edited_by) VALUES (?,?,?,?,?)
    ON CONFLICT(service_call_id, technician_id) DO UPDATE SET onsite_hours = excluded.onsite_hours, drive_hours = excluded.drive_hours, edited_by = excluded.edited_by`).run(callId, techId, on, dr, user.name);
  audit(db, user, 'adjust job hours', 'service_calls', callId, `tech ${techId}: on site ${on ?? 'auto'}, drive ${dr ?? 'auto'}`);
  return jobCost(db, { ...call, customer_type: null });
}

// ------------------------------------------------------------------ before the job: sales' estimate
/**
 * What a proposal should make, from today's costs: equipment at cost, the crew's time (on site +
 * driving) at their hourly cost, the truck's miles, and other costs. `o` overrides what's saved
 * (crew, crew_size, hours, miles, other) so the screen can try options before saving.
 */
export async function estimateProposal(db, id, o = {}, user = null) {
  const p = db.prepare('SELECT * FROM proposals WHERE id = ?').get(id);
  if (!p) throw new HttpError(404, 'Not found');
  const c = cfg(db);
  const lines = db.prepare(`SELECT pi.*, i.unit_cost AS item_cost FROM proposal_items pi LEFT JOIN inventory_items i ON i.id = pi.item_id WHERE pi.proposal_id = ? ORDER BY pi.sort, pi.id`).all(id)
    .map(l => { const unit = l.unit_cost ?? l.item_cost ?? null; return { id: l.id, description: l.description, qty: l.qty, price: round2(l.qty * (l.unit_price || 0)), unit_cost: unit, cost: unit == null ? null : round2(l.qty * unit) }; });
  const materials = round2(lines.reduce((t, l) => t + (l.cost || 0), 0));
  let crewIds = o.crew;
  if (crewIds == null) { try { crewIds = JSON.parse(p.est_crew || '[]'); } catch { crewIds = []; } }
  crewIds = (Array.isArray(crewIds) ? crewIds : []).map(Number).filter(Boolean);
  const techs = db.prepare('SELECT id, name, hourly_cost FROM technicians WHERE active = 1 ORDER BY name').all();
  const avgRate = (() => { const r = techs.filter(t => t.hourly_cost > 0); return r.length ? round2(r.reduce((s, t) => s + t.hourly_cost, 0) / r.length) : 0; })();
  const size = crewIds.length || Math.max(1, Number(o.crew_size ?? p.est_crew_size) || 1);
  const hours = Number(o.hours ?? p.est_hours) || 0;
  // Round trip from the office, by road when routing is on (the address is looked up if needed).
  let autoMiles = null, autoMinutes = null, milesHow = null, milesProblem = null;
  const base = officePointForJob(db, { office_id: p.office_id, customer_id: p.customer_id }) || c.office; // the quoting office, else the customer's, else the main one
  if (!base) milesProblem = 'Set the office address (Settings → Offices & warehouses) so the miles can be worked out.';
  else {
    const site = await pointFor(db, p);
    if (site.point) { const t = await routeTrip(db, base, site.point); autoMiles = round2(t.miles * 2); autoMinutes = t.minutes * 2; milesHow = `${t.how}${base.name ? ` from ${base.name}` : ''}`; }
    else milesProblem = site.problem;
  }
  const typed = o.miles != null && o.miles !== '' ? Number(o.miles) : p.est_miles != null && o.miles === undefined ? Number(p.est_miles) : null;
  const miles = typed ?? autoMiles ?? 0;
  const driveHours = round2(typed == null && autoMinutes != null ? autoMinutes / 60 : miles / c.mph);
  const people = crewIds.length
    ? crewIds.map(tid => { const t = techs.find(x => x.id === tid) || db.prepare('SELECT id, name, hourly_cost FROM technicians WHERE id = ?').get(tid) || { id: tid, name: 'Technician', hourly_cost: 0 }; return { technician_id: t.id, name: t.name, rate: Number(t.hourly_cost) || 0 }; })
    : Array.from({ length: size }, (_, i) => ({ technician_id: null, name: `Average technician${size > 1 ? ` ${i + 1}` : ''}`, rate: avgRate }));
  for (const q of people) { q.hours = round2(hours + driveHours); q.cost = round2(q.hours * q.rate); }
  const labor = round2(people.reduce((t, q) => t + q.cost, 0));
  const leadTruck = crewIds[0] ? db.prepare("SELECT * FROM vehicles WHERE assigned_technician_id = ? AND status <> 'sold' ORDER BY id LIMIT 1").get(crewIds[0]) : null;
  const rates = vehicleRates(db, leadTruck);
  const truck = round2(miles * rates.per_mile);
  const other = Number(o.other ?? p.est_other_costs) || 0;
  const price = round2(p.subtotal || 0);
  const cost = round2(materials + labor + truck + other);
  const profit = round2(price - cost);
  const margin = price ? Math.round(profit / price * 1000) / 10 : null;
  // How similar finished jobs actually went (same kind of work, installations, last 12 months).
  const cat = o.category || p.category;
  let history = null;
  if (cat) {
    const from = new Date(Date.now() - 365 * 86400e3).toISOString().slice(0, 10);
    const past = db.prepare(`SELECT sc.*, cu.name AS customer_name, cu.type AS customer_type FROM service_calls sc JOIN customers cu ON cu.id = sc.customer_id
      WHERE sc.status = 'completed' AND sc.system_type = ? AND sc.call_type = 'installation' AND substr(sc.completed_at,1,10) >= ? ORDER BY sc.completed_at DESC LIMIT 200`).all(cat, from)
      .map(j => ({ ...jobCost(db, j, c), estimated: Number(j.duration_hours) || null }));
    if (past.length) {
      const billed = past.filter(j => j.billed);
      const onsite = past.reduce((t, j) => t + (j.crew[0]?.onsite || 0), 0);
      const est = past.filter(j => j.estimated).reduce((t, j) => t + j.estimated, 0);
      const estActual = past.filter(j => j.estimated).reduce((t, j) => t + (j.crew[0]?.onsite || 0), 0);
      history = {
        category: cat, jobs: past.length,
        avg_margin: billed.length ? Math.round(billed.reduce((t, j) => t + (j.margin || 0), 0) / billed.length * 10) / 10 : null,
        losses: billed.filter(j => j.profit < 0).length,
        avg_hours_on_site: round2(onsite / past.length), avg_crew: round2(past.reduce((t, j) => t + j.crew.length, 0) / past.length),
        overrun: est ? Math.round((estActual / est - 1) * 100) : null, // + = took longer than booked
      };
    }
  }
  const monthly = Number(p.monthly_amount) || 0;
  // Pay rates are the owner's business: everyone else sees names and the combined labor cost only.
  const showRates = user?.role === 'owner';
  const crewOut = showRates ? people : people.map(({ rate, cost: _c, ...q }) => q);
  return {
    proposal_id: p.id, price, materials, labor, truck, other, cost, profit, margin, target: c.target, show_rates: showRates,
    miles_typed: typed != null, miles_how: typed != null ? 'typed in' : milesHow, miles_problem: milesProblem,
    verdict: !price ? 'no price yet' : profit < 0 ? 'loses money' : margin < c.target ? 'below target' : 'profitable',
    lines, missing_costs: lines.filter(l => l.cost == null).length,
    crew: crewOut, crew_ids: crewIds, crew_size: size, hours, miles, auto_miles: autoMiles, drive_hours: driveHours, rates,
    recurring: monthly ? { monthly, term: Number(p.term_months) || null, over_term: Number(p.term_months) ? round2(monthly * Number(p.term_months)) : null } : null,
    history, techs: techs.map(t => ({ id: t.id, name: t.name, ...(showRates ? { rate: Number(t.hourly_cost) || 0 } : {}) })), ...(showRates ? { avg_rate: avgRate } : {}), category: cat || null,
  };
}
