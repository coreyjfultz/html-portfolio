// Sales commissions and goals.
//
// Owners/administrators set each salesperson's plan: a % of the one-time sale (before tax), a
// multiple of the monthly recurring fee (e.g. 2× RMR), and/or a flat amount per deal, earned when
// the deal is signed, when the installation is completed, or when the customer has paid. Each
// signed deal gets a commission record with the rates of that moment; the office can adjust or
// void it, and accounting marks commissions paid. Salespeople see their own.
//
// Goals ("the base"): a monthly target per salesperson for new one-time sales, new monthly
// recurring revenue and number of deals. Progress is on the dashboard; when a month ends under
// the base, the owner/administrators and the salesperson are alerted.
import { getSettings } from './db.js';
import { HttpError, registerHooks, nowLocal, todayLocal, round2 } from './resources.js';
import { audit } from './security.js';
import { raiseAlert } from './alerts.js';
import { G } from '../public/js/schema.js';

const num = (v, lo = 0, hi = 1e9) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? round2(n) : 0; };
const isManager = u => G.manage.includes(u?.role);
const seesAll = u => G.manage.includes(u?.role) || G.billing.includes(u?.role);

export function planFor(db, userId) {
  return db.prepare('SELECT * FROM commission_plans WHERE user_id = ?').get(userId) || null;
}
const amountFor = (c) => round2((c.sale_amount || 0) * (c.pct_sale || 0) / 100 + (c.monthly_amount || 0) * (c.rmr_multiple || 0) + (c.flat || 0));

/** A deal was signed: record the salesperson's commission with today's rates. */
export function recordCommission(db, proposalId) {
  const p = db.prepare('SELECT * FROM proposals WHERE id = ?').get(proposalId);
  if (!p?.salesperson_id || db.prepare('SELECT 1 FROM commissions WHERE proposal_id = ?').get(p.id)) return null;
  const plan = planFor(db, p.salesperson_id);
  if (!plan || !plan.active) return null;
  const c = { sale_amount: round2(p.subtotal || 0), monthly_amount: round2(p.monthly_amount || 0), pct_sale: plan.pct_sale || 0, rmr_multiple: plan.rmr_multiple || 0, flat: plan.flat || 0 };
  const earned = plan.earn_on === 'signed';
  const info = db.prepare(`INSERT INTO commissions (proposal_id, user_id, sale_amount, monthly_amount, pct_sale, rmr_multiple, flat, amount, earn_on, status, earned_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(p.id, p.salesperson_id, c.sale_amount, c.monthly_amount, c.pct_sale, c.rmr_multiple, c.flat, amountFor(c), plan.earn_on || 'signed', earned ? 'earned' : 'pending', earned ? nowLocal() : null);
  return Number(info.lastInsertRowid);
}

/** Pending commissions whose condition is now met (installation completed / customer paid). */
export function settleCommissions(db) {
  let n = 0;
  for (const c of db.prepare("SELECT c.*, p.service_call_id, p.invoice_id AS deposit_invoice_id FROM commissions c JOIN proposals p ON p.id = c.proposal_id WHERE c.status = 'pending'").all()) {
    const job = c.service_call_id ? db.prepare('SELECT status, invoice_id FROM service_calls WHERE id = ?').get(c.service_call_id) : null;
    let ok = false;
    if (c.earn_on === 'installed') ok = !c.service_call_id || job?.status === 'completed';
    if (c.earn_on === 'paid') {
      const invs = [c.deposit_invoice_id, job?.invoice_id].filter(Boolean);
      const jobDone = !c.service_call_id || job?.status === 'completed';
      ok = jobDone && invs.length > 0 && invs.every(id => db.prepare('SELECT status FROM invoices WHERE id = ?').get(id)?.status === 'paid');
    }
    if (ok) { db.prepare("UPDATE commissions SET status = 'earned', earned_at = ? WHERE id = ?").run(nowLocal(), c.id); n++; }
  }
  return n;
}

// Who sold it: the salesperson creating a proposal (owners/admins can change it).
registerHooks('proposals', {
  beforeSave(db, data, { isCreate, user }) {
    if (isCreate && !data.salesperson_id && user?.id && G.sales.includes(user.role)) data.salesperson_id = user.id;
  },
});
registerHooks('service_calls', { afterSave(db, row, { existing }) { if (row.status === 'completed' && existing?.status !== 'completed') settleCommissions(db); } });
registerHooks('payments', { afterSave(db) { settleCommissions(db); } });

// ------------------------------------------------------------------ goals
const monthRange = ym => { const [y, m] = ym.split('-').map(Number); const last = new Date(y, m, 0).getDate(); return [`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`]; };

/** Each salesperson's results for a month against their base. */
export function goalProgress(db, ym = todayLocal().slice(0, 7), onlyUserId = null) {
  const [from, to] = monthRange(ym);
  const people = db.prepare(`SELECT u.id, u.name, p.goal_sales, p.goal_rmr, p.goal_deals FROM users u LEFT JOIN commission_plans p ON p.user_id = u.id
    WHERE u.active = 1 AND (p.user_id IS NOT NULL OR u.role = 'sales') ${onlyUserId ? 'AND u.id = ?' : ''} ORDER BY u.name`).all(...(onlyUserId ? [onlyUserId] : []));
  const today = todayLocal();
  const dim = Number(to.slice(8));
  const elapsed = ym < today.slice(0, 7) ? 1 : ym > today.slice(0, 7) ? 0 : Number(today.slice(8)) / dim;
  return people.map(u => {
    const r = db.prepare(`SELECT COUNT(*) AS deals, COALESCE(SUM(subtotal),0) AS sales, COALESCE(SUM(monthly_amount),0) AS rmr FROM proposals
      WHERE salesperson_id = ? AND status = 'signed' AND substr(signed_at,1,10) BETWEEN ? AND ?`).get(u.id, from, to);
    const parts = [['sales', u.goal_sales, r.sales], ['rmr', u.goal_rmr, r.rmr], ['deals', u.goal_deals, r.deals]]
      .filter(([, g]) => g > 0).map(([k, g, v]) => ({ key: k, goal: g, actual: round2(v), pct: Math.round(v / g * 100), on_pace: elapsed > 0 ? v / g >= elapsed * 0.9 : true }));
    return { user_id: u.id, name: u.name, month: ym, sales: round2(r.sales), rmr: round2(r.rmr), deals: r.deals, goals: parts, has_goal: parts.length > 0,
      met: parts.length > 0 && parts.every(x => x.actual >= x.goal), month_done_pct: Math.round(elapsed * 100) };
  });
}

/** Early in each month: tell the owner/admins (and the salesperson) about last month's missed bases. */
export function goalAlerts(db) {
  const d = new Date(`${todayLocal()}T12:00:00`);
  d.setDate(0); // last day of last month
  const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  for (const g of goalProgress(db, ym).filter(x => x.has_goal && !x.met)) {
    const miss = g.goals.filter(x => x.actual < x.goal).map(x => x.key === 'deals' ? `${x.actual} of ${x.goal} deals` : `${x.key === 'rmr' ? 'new monthly' : 'sales'} $${Math.round(x.actual).toLocaleString('en-US')} of $${Math.round(x.goal).toLocaleString('en-US')}`);
    raiseAlert(db, { kind: 'sales_goal', severity: 'info', roles: 'owner,admin', link: `#/commissions?tab=goals&month=${ym}&user=${g.user_id}`, dedupeHours: 24 * 40,
      alsoUserIds: [g.user_id], title: `${g.name} missed the ${ym} sales base`, body: miss.join(' · ') });
  }
}

// ------------------------------------------------------------------ routes
export function registerCommissionRoutes(r) {
  const salesOrBilling = [...new Set([...G.sales, ...G.billing])];
  r('GET', '/api/commissions/plans', G.manage, ({ db }) => db.prepare(`SELECT u.id AS user_id, u.name, u.role, p.* FROM users u LEFT JOIN commission_plans p ON p.user_id = u.id
      WHERE u.active = 1 AND (u.role = 'sales' OR p.user_id IS NOT NULL OR u.id IN (SELECT DISTINCT salesperson_id FROM proposals WHERE salesperson_id IS NOT NULL)) ORDER BY u.name`).all()
    .map(x => ({ ...x, user_id: x.user_id, active: x.active ?? 0, earn_on: x.earn_on || 'signed' })));
  r('GET', '/api/people/pick', G.manage, ({ db }) => db.prepare("SELECT id, name, role FROM users WHERE active = 1 ORDER BY name").all());
  r('GET', '/api/commissions/people', G.manage, ({ db }) => db.prepare("SELECT id, name, role FROM users WHERE active = 1 AND role NOT IN ('technician') ORDER BY name").all());
  r('PUT', '/api/commissions/plans/:userId', G.manage, ({ db, params, body, user }) => {
    const uid = Number(params.userId);
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid)) throw new HttpError(404, 'Not found');
    const earn = ['signed', 'installed', 'paid'].includes(body.earn_on) ? body.earn_on : 'signed';
    db.prepare(`INSERT INTO commission_plans (user_id, active, pct_sale, rmr_multiple, flat, earn_on, goal_sales, goal_rmr, goal_deals, notes) VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET active = excluded.active, pct_sale = excluded.pct_sale, rmr_multiple = excluded.rmr_multiple, flat = excluded.flat, earn_on = excluded.earn_on,
        goal_sales = excluded.goal_sales, goal_rmr = excluded.goal_rmr, goal_deals = excluded.goal_deals, notes = excluded.notes`)
      .run(uid, body.active ? 1 : 0, num(body.pct_sale, 0, 100), num(body.rmr_multiple, 0, 120), num(body.flat, 0, 1e6), earn, num(body.goal_sales), num(body.goal_rmr), Math.round(num(body.goal_deals, 0, 10000)), String(body.notes || '').slice(0, 500) || null);
    audit(db, user, 'update commission plan', 'users', uid);
    return planFor(db, uid);
  });
  r('GET', '/api/commissions', salesOrBilling, ({ db, query, user }) => {
    const where = ['1=1'], params = [];
    const d = /^\d{4}-\d{2}-\d{2}$/;
    if (d.test(query.from || '')) { where.push("substr(COALESCE(c.earned_at, pr.signed_at),1,10) >= ?"); params.push(query.from); }
    if (d.test(query.to || '')) { where.push("substr(COALESCE(c.earned_at, pr.signed_at),1,10) <= ?"); params.push(query.to); }
    if (!seesAll(user)) { where.push('c.user_id = ?'); params.push(user.id); } // salespeople: their own
    else if (Number(query.user_id)) { where.push('c.user_id = ?'); params.push(Number(query.user_id)); }
    if (['pending', 'earned', 'paid', 'void'].includes(query.status)) { where.push('c.status = ?'); params.push(query.status); }
    const rows = db.prepare(`SELECT c.*, u.name AS salesperson, pr.number AS proposal_number, pr.title, pr.signed_at, cu.name AS customer
      FROM commissions c JOIN users u ON u.id = c.user_id JOIN proposals pr ON pr.id = c.proposal_id JOIN customers cu ON cu.id = pr.customer_id
      WHERE ${where.join(' AND ')} ORDER BY COALESCE(c.earned_at, pr.signed_at) DESC LIMIT 2000`).all(...params)
      .map(c => ({ ...c, final: c.adjusted_amount ?? c.amount }));
    const by = s => round2(rows.filter(r => r.status === s).reduce((t, r) => t + r.final, 0));
    return { rows, totals: { pending: by('pending'), earned: by('earned'), paid: by('paid') }, can_manage: isManager(user), can_pay: seesAll(user),
      my_plan: seesAll(user) ? null : planFor(db, user.id) };
  });
  r('PUT', '/api/commissions/:id', G.manage, ({ db, params, body, user }) => {
    const c = db.prepare('SELECT * FROM commissions WHERE id = ?').get(Number(params.id));
    if (!c) throw new HttpError(404, 'Not found');
    if (c.status === 'paid') throw new HttpError(409, 'Already paid');
    const adj = body.adjusted_amount === '' || body.adjusted_amount == null ? null : num(body.adjusted_amount, -1e6, 1e6);
    if (adj != null && !String(body.adjust_note || '').trim()) throw new HttpError(400, 'Say why the amount changed');
    const status = body.status === 'void' ? 'void' : body.status === 'earned' ? 'earned' : c.status;
    db.prepare('UPDATE commissions SET adjusted_amount = ?, adjust_note = ?, status = ?, earned_at = CASE WHEN ? = \'earned\' AND earned_at IS NULL THEN ? ELSE earned_at END WHERE id = ?')
      .run(adj, String(body.adjust_note || '').slice(0, 300) || null, status, status, nowLocal(), c.id);
    audit(db, user, 'adjust commission', 'commissions', c.id, `${adj != null ? `$${adj}` : 'calculated'}${status !== c.status ? `, ${status}` : ''}: ${body.adjust_note || ''}`);
    return { ok: true };
  });
  r('POST', '/api/commissions/pay', [...new Set([...G.manage, ...G.billing])], ({ db, body, user }) => {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean);
    let n = 0;
    for (const id of ids) n += db.prepare("UPDATE commissions SET status = 'paid', paid_at = ?, paid_by = ? WHERE id = ? AND status = 'earned'").run(nowLocal(), user.name, id).changes;
    audit(db, user, 'pay commissions', 'commissions', null, `${n} marked paid`);
    return { paid: n };
  });
  r('GET', '/api/goals', salesOrBilling, ({ db, query, user }) => {
    const ym = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : todayLocal().slice(0, 7);
    return { month: ym, people: goalProgress(db, ym, seesAll(user) ? (Number(query.user_id) || null) : user.id) };
  });
}

export function scheduleGoalAlerts(db) {
  const tick = () => { try { settleCommissions(db); if (Number(todayLocal().slice(8, 10)) <= 3) goalAlerts(db); } catch (e) { console.error('commissions', e.message); } };
  setTimeout(tick, 120e3).unref?.();
  setInterval(tick, 6 * 3600e3).unref?.();
}
