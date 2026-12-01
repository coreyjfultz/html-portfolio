// Pay rates: what each employee costs the company per hour, for job estimates and job costing.
//
// HR, the owner and administrators enter each person's pay (hourly, or yearly salary) and a
// "burden" percentage for payroll taxes, workers' comp and benefits. The cost per hour =
// hourly rate (or salary ÷ working hours a year) × (1 + burden %). For a technician it becomes the
// technician's "hourly cost to company", which the sales estimate and job costing already use.
// Accounting can see the figures; nobody else can.
//
// QuickBooks: "Match with QuickBooks" links each person to their QuickBooks employee (by email, then
// name), so commission statements use the names payroll knows. QuickBooks shares an employee's
// *cost rate* (on the employee's profile) but not the pay rates inside QuickBooks Payroll — outside
// apps can't read those. People set to "From QuickBooks" take the cost rate, refreshed daily.
import { getSettings } from './db.js';
import { HttpError, round2, nowLocal } from './resources.js';
import { audit } from './security.js';
import { G } from '../public/js/schema.js';
import { qboQuery, qboConnected } from './quickbooks.js';

const EDIT = [...new Set([...G.people])]; // owner, administrators, HR
const VIEW = [...new Set([...G.people, ...G.billing])]; // + accounting

export function costPerHour(p, s) {
  if (!p || !(p.rate > 0)) return null;
  const hours = Number(p.hours_per_year) || 2080;
  const base = p.pay_type === 'salary' ? p.rate / hours : p.rate;
  const burden = p.burden_pct == null || p.burden_pct === '' ? Number(s.labor_burden_pct ?? 20) : Number(p.burden_pct);
  return round2(base * (1 + (burden || 0) / 100));
}

/** Everyone who works here: users, plus technicians without a login. */
export function people(db) {
  const s = getSettings(db);
  const pay = db.prepare('SELECT * FROM employee_pay').all();
  const byUser = new Map(pay.filter(p => p.user_id).map(p => [p.user_id, p]));
  const byTech = new Map(pay.filter(p => p.technician_id).map(p => [p.technician_id, p]));
  const out = [];
  const users = db.prepare("SELECT u.id, u.name, u.email, u.role, u.technician_id, u.active FROM users u WHERE u.active = 1 ORDER BY u.name").all();
  const linkedTechs = new Set(users.map(u => u.technician_id).filter(Boolean));
  for (const u of users) {
    const p = byUser.get(u.id) || (u.technician_id && byTech.get(u.technician_id)) || null;
    out.push({ key: `u${u.id}`, user_id: u.id, technician_id: u.technician_id || null, name: u.name, email: u.email, role: u.role, pay: p, cost: costPerHour(p, s) });
  }
  for (const t of db.prepare('SELECT id, name, email FROM technicians WHERE active = 1 ORDER BY name').all()) {
    if (linkedTechs.has(t.id)) continue;
    const p = byTech.get(t.id) || null;
    out.push({ key: `t${t.id}`, user_id: null, technician_id: t.id, name: t.name, email: t.email, role: 'technician (no login)', pay: p, cost: costPerHour(p, s) });
  }
  return out;
}

/** Keep the technician's hourly cost (used by estimates and job costing) in step with their pay. */
function applyToTechnician(db, technicianId, cost) {
  if (technicianId && cost != null) db.prepare('UPDATE technicians SET hourly_cost = ? WHERE id = ?').run(cost, technicianId);
}

export function savePay(db, { user_id, technician_id }, body, user) {
  const uid = Number(user_id) || null, tid = Number(technician_id) || (uid ? db.prepare('SELECT technician_id FROM users WHERE id = ?').get(uid)?.technician_id : null) || null;
  if (!uid && !tid) throw new HttpError(400, 'Choose a person');
  const pay_type = body.pay_type === 'salary' ? 'salary' : 'hourly';
  const rate = body.rate === '' || body.rate == null ? null : Number(body.rate);
  if (rate != null && !(rate >= 0 && rate < 10_000_000)) throw new HttpError(400, 'Enter the pay rate');
  const burden = body.burden_pct === '' || body.burden_pct == null ? null : Math.min(200, Math.max(0, Number(body.burden_pct) || 0));
  const hours = Math.min(4000, Math.max(100, Number(body.hours_per_year) || 2080));
  const source = body.source === 'quickbooks' ? 'quickbooks' : 'manual';
  const existing = db.prepare('SELECT * FROM employee_pay WHERE (user_id = ? AND ? IS NOT NULL) OR (technician_id = ? AND ? IS NOT NULL)').get(uid, uid, tid, tid);
  const row = { user_id: uid, technician_id: tid, pay_type, rate, burden_pct: burden, hours_per_year: hours, source, notes: String(body.notes || '').slice(0, 500) || null, updated_by: user.name, updated_at: nowLocal() };
  if (existing) db.prepare(`UPDATE employee_pay SET user_id = ?, technician_id = ?, pay_type = ?, rate = ?, burden_pct = ?, hours_per_year = ?, source = ?, notes = ?, updated_by = ?, updated_at = ? WHERE id = ?`)
    .run(row.user_id, row.technician_id, pay_type, rate, burden, hours, source, row.notes, row.updated_by, row.updated_at, existing.id);
  else db.prepare(`INSERT INTO employee_pay (user_id, technician_id, pay_type, rate, burden_pct, hours_per_year, source, notes, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(uid, tid, pay_type, rate, burden, hours, source, row.notes, row.updated_by, row.updated_at);
  const cost = costPerHour({ pay_type, rate, burden_pct: burden, hours_per_year: hours }, getSettings(db));
  applyToTechnician(db, tid, cost);
  audit(db, user, 'update pay rate', uid ? 'users' : 'technicians', uid || tid, null); // the amount isn't written to the log
  return { ok: true, cost };
}

/** Link people to QuickBooks employees, and take the cost rate where they're set to "From QuickBooks". */
export async function syncEmployees(db, user) {
  if (!qboConnected(db)) throw new HttpError(400, 'Connect QuickBooks first (Accounting page).');
  const r = await qboQuery(db, 'select * from Employee maxresults 1000');
  const emps = (r.Employee || []).filter(e => e.Active !== false);
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  const s = getSettings(db);
  let linked = 0, rates = 0;
  const unmatched = [];
  for (const p of people(db)) {
    const e = emps.find(x => p.email && x.PrimaryEmailAddr?.Address && x.PrimaryEmailAddr.Address.toLowerCase() === p.email.toLowerCase())
      || emps.find(x => norm(x.DisplayName) === norm(p.name) || norm(`${x.GivenName}${x.FamilyName}`) === norm(p.name));
    if (!e) { unmatched.push(p.name); continue; }
    const cur = p.pay;
    if (!cur) db.prepare("INSERT INTO employee_pay (user_id, technician_id, pay_type, source, updated_by, updated_at) VALUES (?,?, 'hourly', 'quickbooks', ?, ?)").run(p.user_id, p.technician_id, user?.name || 'QuickBooks', nowLocal());
    const id = db.prepare('SELECT id FROM employee_pay WHERE (user_id = ? AND ? IS NOT NULL) OR (technician_id = ? AND ? IS NOT NULL)').get(p.user_id, p.user_id, p.technician_id, p.technician_id).id;
    db.prepare('UPDATE employee_pay SET qbo_employee_id = ?, qbo_name = ? WHERE id = ?').run(e.Id, e.DisplayName, id);
    linked++;
    const cost = Number(e.CostRate);
    const row = db.prepare('SELECT * FROM employee_pay WHERE id = ?').get(id);
    if (cost > 0 && (row.source === 'quickbooks' || row.rate == null)) {
      db.prepare("UPDATE employee_pay SET pay_type = 'hourly', rate = ?, source = 'quickbooks', updated_by = 'QuickBooks', updated_at = ? WHERE id = ?").run(cost, nowLocal(), id);
      applyToTechnician(db, row.technician_id, costPerHour({ ...row, pay_type: 'hourly', rate: cost }, s));
      rates++;
    }
  }
  audit(db, user || { name: 'QuickBooks' }, 'match employees with QuickBooks', null, null, `${linked} linked, ${rates} cost rates`);
  return { employees: emps.length, linked, rates, unmatched, qbo_names: emps.map(e => ({ id: e.Id, name: e.DisplayName })) };
}

export function schedulePaySync(db) {
  setInterval(() => {
    if (!qboConnected(db) || !db.prepare("SELECT 1 FROM employee_pay WHERE source = 'quickbooks' LIMIT 1").get()) return;
    syncEmployees(db, null).catch(e => console.error('QuickBooks employees:', e.message));
  }, 24 * 3600e3).unref?.();
}

export function registerPayRateRoutes(r) {
  r('GET', '/api/pay-rates', VIEW, ({ db, user }) => ({ people: people(db), burden_default: Number(getSettings(db).labor_burden_pct ?? 20), can_edit: EDIT.includes(user.role), qbo: qboConnected(db) }));
  r('PUT', '/api/pay-rates', EDIT, ({ db, body, user }) => savePay(db, body, body, user));
  r('PUT', '/api/pay-rates/qbo-link', EDIT, ({ db, body }) => {
    const id = db.prepare('SELECT id FROM employee_pay WHERE (user_id = ? AND ? IS NOT NULL) OR (technician_id = ? AND ? IS NOT NULL)').get(body.user_id || null, body.user_id || null, body.technician_id || null, body.technician_id || null)?.id;
    if (!id) throw new HttpError(400, 'Enter their pay first');
    db.prepare('UPDATE employee_pay SET qbo_employee_id = ?, qbo_name = ? WHERE id = ?').run(body.qbo_employee_id || null, body.qbo_name || null, id);
    return { ok: true };
  });
  r('POST', '/api/pay-rates/qbo-sync', EDIT, ({ db, user }) => syncEmployees(db, user));
}
