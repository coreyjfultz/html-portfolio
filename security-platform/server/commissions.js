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
import { queue, sendEmail, appUrl } from './notify.js';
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
  // Names for “Salesperson” pickers (customers and proposals), so anyone who can open those forms can choose.
  r('GET', '/api/people/pick', G.all, ({ db }) => db.prepare("SELECT id, name, role FROM users WHERE active = 1 ORDER BY name").all());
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

// ------------------------------------------------------------------ monthly statements for payroll
// Salespeople are employees, so commission is paid as wages through payroll (QuickBooks Payroll),
// never straight from here. Each month (on the statement day), last month's earned commissions are
// gathered into a statement for the owner. Once the owner approves it, accounting adds each amount
// to the next payroll run as "Commission" and marks the statement paid with the payroll date.
const monthName = ym => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const prevMonth = (today = todayLocal()) => { const d = new Date(`${today.slice(0, 7)}-15T12:00:00`); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export function statementLines(db, id) {
  return db.prepare(`SELECT c.*, COALESCE(c.adjusted_amount, c.amount) AS final, u.name AS salesperson, u.email, pr.number AS proposal_number, pr.title, cu.name AS customer,
      (SELECT qbo_name FROM employee_pay ep WHERE ep.user_id = c.user_id) AS qbo_name
    FROM commissions c JOIN users u ON u.id = c.user_id JOIN proposals pr ON pr.id = c.proposal_id JOIN customers cu ON cu.id = pr.customer_id
    WHERE c.statement_id = ? ORDER BY u.name, c.earned_at`).all(id);
}
const recount = (db, id) => db.prepare('UPDATE commission_statements SET total = (SELECT COALESCE(SUM(COALESCE(adjusted_amount, amount)),0) FROM commissions WHERE statement_id = ?) WHERE id = ?').run(id, id);

/** Gather everything earned and unpaid up to the end of `ym` into that month's statement. */
export function buildStatement(db, ym, user = null) {
  const done = db.prepare('SELECT * FROM commission_statements WHERE period = ?').get(ym);
  if (done) return done;
  const [, to] = monthRange(ym);
  const lines = db.prepare("SELECT id FROM commissions WHERE status = 'earned' AND statement_id IS NULL AND substr(COALESCE(earned_at, created_at),1,10) <= ?").all(to);
  if (!lines.length) return null;
  const id = Number(db.prepare("INSERT INTO commission_statements (period, status, created_by) VALUES (?, 'pending', ?)").run(ym, user?.name || 'Automatic').lastInsertRowid);
  for (const l of lines) db.prepare('UPDATE commissions SET statement_id = ? WHERE id = ?').run(id, l.id);
  recount(db, id);
  const st = db.prepare('SELECT * FROM commission_statements WHERE id = ?').get(id);
  const people = new Set(statementLines(db, id).map(l => l.user_id)).size;
  raiseAlert(db, { kind: 'commission_statement', severity: 'info', roles: 'owner', link: `#/commissions?tab=payroll&id=${id}`,
    title: `Commission statement for ${monthName(ym)} is ready to approve`, body: `$${st.total.toFixed(2)} for ${people} salesperson${people === 1 ? '' : 's'}. Approve it so accounting can add it to payroll.` });
  return st;
}

export function approveStatement(db, id, user) {
  const st = db.prepare('SELECT * FROM commission_statements WHERE id = ?').get(id);
  if (!st) throw new HttpError(404, 'Not found');
  if (st.status !== 'pending') throw new HttpError(409, `Already ${st.status}`);
  recount(db, id);
  db.prepare("UPDATE commission_statements SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?").run(user.name, nowLocal(), id);
  audit(db, user, 'approve commission statement', 'commission_statements', id, st.period);
  const lines = statementLines(db, id);
  const per = new Map();
  for (const l of lines) per.set(l.user_id, { name: l.salesperson, email: l.email, qbo: l.qbo_name, total: round2((per.get(l.user_id)?.total || 0) + l.final), n: (per.get(l.user_id)?.n || 0) + 1 });
  const s = getSettings(db);
  // Accounting gets the payroll worksheet; each salesperson hears what was approved.
  const sheet = [...per.values()].map(p => `  ${p.qbo || p.name}${p.qbo && p.qbo !== p.name ? ` (${p.name})` : ''}: $${p.total.toFixed(2)} (${p.n} deal${p.n === 1 ? '' : 's'})`).join('\n');
  const to = db.prepare("SELECT email FROM users WHERE active = 1 AND role IN ('accounting','owner') AND COALESCE(email,'') <> ''").all().map(u => u.email);
  for (const addr of new Set(to)) queue(() => sendEmail(db, { to: addr, subject: `Approved: ${monthName(st.period)} commissions — add to payroll`,
    text: `${user.name} approved the ${monthName(st.period)} commission statement.\n\nAdd these to the next QuickBooks Payroll run as Commission pay:\n\n${sheet}\n\nTotal: $${lines.reduce((t, l) => t + l.final, 0).toFixed(2)}\n\nWhen payroll has run, mark it paid: ${appUrl(db)}/#/commissions?tab=payroll&id=${id}` }));
  for (const p of per.values()) if (p.email) queue(() => sendEmail(db, { to: p.email, subject: `Your ${monthName(st.period)} commission was approved: $${p.total.toFixed(2)}`,
    text: `Hi ${p.name},\n\nYour commission for ${monthName(st.period)} ($${p.total.toFixed(2)}, ${p.n} deal${p.n === 1 ? '' : 's'}) was approved and will be paid with the next payroll.\n\nDetails: ${appUrl(db)}/#/commissions\n\n${s.company_name || ''}` }));
  return { ok: true, total: round2(lines.reduce((t, l) => t + l.final, 0)) };
}

export function payStatement(db, id, { payroll_date }, user) {
  const st = db.prepare('SELECT * FROM commission_statements WHERE id = ?').get(id);
  if (!st) throw new HttpError(404, 'Not found');
  if (st.status !== 'approved') throw new HttpError(409, st.status === 'pending' ? 'The owner approves it first' : `Already ${st.status}`);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(payroll_date || '') ? payroll_date : todayLocal();
  db.prepare("UPDATE commissions SET status = 'paid', paid_at = ?, paid_by = ? WHERE statement_id = ? AND status = 'earned'").run(date, `${user.name} (payroll)`, id);
  db.prepare("UPDATE commission_statements SET status = 'paid', paid_at = ?, paid_by = ? WHERE id = ?").run(date, user.name, id);
  audit(db, user, 'commission statement paid in payroll', 'commission_statements', id, `${st.period} on ${date}`);
  const paidTo = new Map(statementLines(db, id).map(l => [l.user_id, l]));
  for (const l of paidTo.values()) if (l.email) queue(() => sendEmail(db, { to: l.email, subject: `Commission for ${monthName(st.period)} paid`, text: `Hi ${l.salesperson},\n\nYour ${monthName(st.period)} commission was paid in the payroll of ${date}.\n\n${appUrl(db)}/#/commissions` }));
  return { ok: true };
}

export function scheduleStatements(db) {
  const tick = () => {
    try {
      const s = getSettings(db);
      const day = Math.min(28, Math.max(1, Number(s.commission_statement_day) || 1));
      if (s.commission_statements === '0' || Number(todayLocal().slice(8, 10)) < day) return;
      buildStatement(db, prevMonth());
    } catch (e) { console.error('commission statements', e); }
  };
  setTimeout(tick, 150e3).unref?.();
  setInterval(tick, 6 * 3600e3).unref?.();
}

export function registerStatementRoutes(r) {
  const PAYROLL = [...new Set([...G.manage, ...G.billing])];
  r('GET', '/api/commissions/statements', PAYROLL, ({ db, user }) => ({
    statements: db.prepare('SELECT * FROM commission_statements ORDER BY period DESC LIMIT 36').all(),
    can_approve: user.role === 'owner', can_pay: PAYROLL.includes(user.role), waiting: db.prepare("SELECT COUNT(*) n, COALESCE(SUM(COALESCE(adjusted_amount, amount)),0) t FROM commissions WHERE status = 'earned' AND statement_id IS NULL").get(),
  }));
  r('GET', '/api/commissions/statements/:id', PAYROLL, ({ db, params }) => {
    const st = db.prepare('SELECT * FROM commission_statements WHERE id = ?').get(Number(params.id));
    if (!st) throw new HttpError(404, 'Not found');
    const lines = statementLines(db, st.id);
    const people = {};
    for (const l of lines) (people[l.user_id] ||= { user_id: l.user_id, name: l.salesperson, qbo_name: l.qbo_name, total: 0, lines: [] }).lines.push(l);
    for (const p of Object.values(people)) p.total = round2(p.lines.reduce((t, l) => t + l.final, 0));
    return { ...st, label: monthName(st.period), people: Object.values(people) };
  });
  r('POST', '/api/commissions/statements', G.manage, ({ db, body, user }) => {
    const ym = /^\d{4}-\d{2}$/.test(body.period || '') ? body.period : prevMonth();
    const st = buildStatement(db, ym, user);
    if (!st) throw new HttpError(400, 'No earned, unpaid commissions to put on a statement');
    return st;
  });
  r('POST', '/api/commissions/statements/:id/approve', ['owner'], ({ db, params, user }) => approveStatement(db, Number(params.id), user));
  r('POST', '/api/commissions/statements/:id/paid', PAYROLL, ({ db, params, body, user }) => payStatement(db, Number(params.id), body, user));
  r('POST', '/api/commissions/statements/:id/remove', ['owner'], ({ db, params, body }) => {
    const st = db.prepare('SELECT * FROM commission_statements WHERE id = ?').get(Number(params.id));
    if (!st || st.status !== 'pending') throw new HttpError(409, 'Only a statement waiting for approval can change');
    db.prepare('UPDATE commissions SET statement_id = NULL WHERE id = ? AND statement_id = ?').run(Number(body.commission_id), st.id);
    recount(db, st.id);
    return { ok: true }; // it goes on next month's statement
  });
}
