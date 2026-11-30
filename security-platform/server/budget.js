// Budget (planned income and spending per month, compared with what actually happened) and
// "money in & out" (invoices and expenses together, wherever each came from).
//
// Actual income is invoiced sales (not drafts or voided), by kind of invoice; actual spending is
// expenses by category: entered here, received supplier invoices, and expenses from QuickBooks.
import { HttpError, round2, todayLocal } from './resources.js';
import { audit } from './security.js';
import { G, EXPENSE_CATEGORY_LIST } from '../public/js/schema.js';

const BILLING = G.billing;
export const INCOME_LINES = [
  ['income:monthly', 'Recurring (monitoring & service plans)', 'monthly'],
  ['income:installation', 'Installations', 'installation'],
  ['income:service', 'Service & repair', 'service'],
  ['income:other', 'Other income', 'other'],
];
export const budgetLines = () => [
  ...INCOME_LINES.map(([key, label]) => ({ key, label, group: 'income' })),
  ...EXPENSE_CATEGORY_LIST.map(c => ({ key: `expense:${c}`, label: c, group: 'expense' })),
];
const months12 = () => Array(12).fill(0);

/** Actual income and spending for a year: { key: [12 months] }. */
export function actuals(db, year) {
  const out = Object.fromEntries(budgetLines().map(l => [l.key, months12()]));
  for (const r of db.prepare(`SELECT CAST(substr(issue_date,6,2) AS INTEGER) AS m, kind, SUM(total) AS total FROM invoices
      WHERE status NOT IN ('void','draft') AND substr(issue_date,1,4) = ? GROUP BY m, kind`).all(String(year))) {
    const key = INCOME_LINES.find(l => l[2] === r.kind)?.[0] || 'income:other';
    out[key][r.m - 1] = round2(out[key][r.m - 1] + (r.total || 0));
  }
  for (const r of db.prepare(`SELECT CAST(substr(date,6,2) AS INTEGER) AS m, category, SUM(amount) AS total FROM expenses
      WHERE substr(date,1,4) = ? GROUP BY m, category`).all(String(year))) {
    const key = out[`expense:${r.category}`] ? `expense:${r.category}` : 'expense:Other';
    out[key][r.m - 1] = round2(out[key][r.m - 1] + (r.total || 0));
  }
  return out;
}

export function getBudget(db, year) {
  const budget = Object.fromEntries(budgetLines().map(l => [l.key, months12()]));
  for (const r of db.prepare('SELECT month, line, amount FROM budget_lines WHERE year = ?').all(year)) if (budget[r.line]) budget[r.line][r.month - 1] = r.amount;
  return budget;
}

export function saveBudget(db, year, budget, user) {
  if (!(year >= 2000 && year <= 2100)) throw new HttpError(400, 'Pick a year');
  const keys = new Set(budgetLines().map(l => l.key));
  const ins = db.prepare('INSERT INTO budget_lines (year, month, line, amount) VALUES (?,?,?,?)');
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM budget_lines WHERE year = ?').run(year);
    for (const [key, arr] of Object.entries(budget || {})) {
      if (!keys.has(key) || !Array.isArray(arr)) continue;
      arr.slice(0, 12).forEach((v, i) => { const n = round2(Number(v) || 0); if (n) ins.run(year, i + 1, key, n); });
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(db, user, 'update budget', 'budget', year);
  return { ok: true };
}

const sum = (arr, from = 0, to = 12) => round2(arr.slice(from, to).reduce((t, v) => t + (v || 0), 0));

/** Budget vs actual for one month (dashboard). */
export function monthSummary(db, ym) {
  const [y, m] = ym.split('-').map(Number);
  const b = getBudget(db, y), a = actuals(db, y);
  const lines = budgetLines();
  const tot = group => ({ budget: round2(lines.filter(l => l.group === group).reduce((t, l) => t + b[l.key][m - 1], 0)), actual: round2(lines.filter(l => l.group === group).reduce((t, l) => t + a[l.key][m - 1], 0)) });
  const income = tot('income'), expenses = tot('expense');
  const over = lines.filter(l => l.group === 'expense' && a[l.key][m - 1] > b[l.key][m - 1] && b[l.key][m - 1] > 0)
    .map(l => ({ label: l.label, budget: b[l.key][m - 1], actual: a[l.key][m - 1], over: round2(a[l.key][m - 1] - b[l.key][m - 1]) })).sort((x, z) => z.over - x.over).slice(0, 3);
  const hasBudget = Object.values(b).some(arr => arr.some(Boolean));
  return { month: ym, has_budget: hasBudget, income, expenses, net: { budget: round2(income.budget - expenses.budget), actual: round2(income.actual - expenses.actual) }, over };
}

/** Invoices (money in) and expenses (money out) together. */
export function ledger(db, { from, to, type = 'all', source = '' }) {
  const rows = [];
  if (type !== 'out') {
    for (const i of db.prepare(`SELECT i.id, i.number, i.issue_date AS date, i.kind, i.status, i.total, i.total - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id), 0) AS balance, c.name AS party FROM invoices i JOIN customers c ON c.id = i.customer_id
        WHERE i.status NOT IN ('void','draft') AND i.issue_date BETWEEN ? AND ? ORDER BY i.issue_date DESC LIMIT 2000`).all(from, to)) {
      rows.push({ type: 'in', id: i.id, date: i.date, party: i.party, what: `Invoice #${i.number}`, category: INCOME_LINES.find(l => l[2] === i.kind)?.[1] || 'Other income',
        amount: round2(i.total), status: i.status, balance: round2(i.balance || 0), source: 'invoice', link: `#/invoices/${i.id}` });
    }
  }
  if (type !== 'in') {
    const where = ['e.date BETWEEN ? AND ?'], params = [from, to];
    if (['manual', 'supplier invoice', 'quickbooks'].includes(source)) { where.push('e.source = ?'); params.push(source); }
    for (const e of db.prepare(`SELECT e.*, (SELECT COUNT(*) FROM purchase_invoice_lines l WHERE l.purchase_invoice_id = e.purchase_invoice_id AND l.match <> 'skip') AS line_count
        FROM expenses e WHERE ${where.join(' AND ')} ORDER BY e.date DESC LIMIT 2000`).all(...params)) {
      rows.push({ type: 'out', id: e.id, date: e.date, party: e.vendor || '', what: e.description || e.category, category: e.category, amount: round2(e.amount),
        source: e.source || 'manual', in_quickbooks: !!e.qbo_id, qbo_account: e.qbo_account || null, purchase_invoice_id: e.purchase_invoice_id || null, line_count: e.line_count || 0,
        link: e.purchase_invoice_id ? `#/receiving/${e.purchase_invoice_id}` : '#/expenses' });
    }
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || (a.type === b.type ? b.id - a.id : a.type === 'in' ? -1 : 1));
  const inn = round2(rows.filter(r => r.type === 'in').reduce((t, r) => t + r.amount, 0));
  const out = round2(rows.filter(r => r.type === 'out').reduce((t, r) => t + r.amount, 0));
  return { from, to, rows, totals: { in: inn, out, net: round2(inn - out) } };
}

export function registerBudgetRoutes(r) {
  r('GET', '/api/budget', BILLING, async ({ db, query }) => {
    const year = Number(query.year) || Number(todayLocal().slice(0, 4));
    const qb = await import('./qbohistory.js');
    return { year, lines: budgetLines(), budget: getBudget(db, year), actual: actuals(db, year), last_year: actuals(db, year - 1), today: todayLocal(),
      qbo_actual: qb.qboActualsByLine(db, year), qbo_last_year: qb.qboActualsByLine(db, year - 1) };
  });
  r('GET', '/api/budget/projection', BILLING, ({ db, query }) => projection(db, Number(query.year) || Number(todayLocal().slice(0, 4)), query.source === 'quickbooks' ? 'quickbooks' : 'app'));
  r('POST', '/api/qbo/actuals/pull', BILLING, async ({ db, body, user }) => (await import('./qbohistory.js')).pullActuals(db, { fromYear: body.from_year, user }));
  r('GET', '/api/qbo/actuals/accounts', BILLING, async ({ db }) => (await import('./qbohistory.js')).actualsAccounts(db));
  r('PUT', '/api/qbo/actuals/income-map', BILLING, async ({ db, body, user }) => (await import('./qbohistory.js')).setIncomeLine(db, String(body.account || ''), String(body.line || ''), user));
  r('PUT', '/api/budget', BILLING, ({ db, body, user }) => saveBudget(db, Number(body.year), body.budget, user));
  r('GET', '/api/budget/summary', BILLING, ({ db, query }) => monthSummary(db, /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : todayLocal().slice(0, 7)));
  r('GET', '/api/ledger', BILLING, ({ db, query }) => {
    const d = /^\d{4}-\d{2}-\d{2}$/;
    const to = d.test(query.to || '') ? query.to : todayLocal();
    const from = d.test(query.from || '') ? query.from : `${to.slice(0, 7)}-01`;
    return ledger(db, { from, to, type: ['in', 'out'].includes(query.type) ? query.type : 'all', source: query.source || '' });
  });
}
export { sum };

// ------------------------------------------------------------------ where the year is heading
/**
 * Projection for a year: months already finished are what happened; the rest follow the last three
 * months' pace, shaped by last year's seasons, with monitoring income at today's monthly total and
 * signed-but-not-installed work added. Flags lines heading over (spending) or behind (income).
 */
export async function projection(db, year, source = 'app') {
  const { qboActualsByLine } = await import('./qbohistory.js');
  const lines = budgetLines();
  const today = todayLocal();
  const curY = Number(today.slice(0, 4)), curM = Number(today.slice(5, 7)) - 1;
  const fill = o => Object.fromEntries(lines.map(l => [l.key, o?.[l.key] || Array(12).fill(0)]));
  const qbThis = qboActualsByLine(db, year), qbPrev = qboActualsByLine(db, year - 1);
  const useQb = source === 'quickbooks' && qbThis;
  const act = useQb ? fill(qbThis) : actuals(db, year);
  const appPrev = actuals(db, year - 1);
  const appPrevTotal = Object.values(appPrev).flat().reduce((t, v) => t + v, 0);
  const prev = source === 'quickbooks' && qbPrev ? fill(qbPrev) : appPrevTotal ? appPrev : qbPrev ? fill(qbPrev) : appPrev;
  const budget = getBudget(db, year);
  const lastDone = year < curY ? 11 : year > curY ? -1 : curM - 1;
  const mrr = round2(db.prepare(`SELECT COALESCE(SUM(amount / (CASE frequency WHEN 'quarterly' THEN 3 WHEN 'semiannual' THEN 6 WHEN 'annual' THEN 12 ELSE 1 END)),0) AS n FROM recurring_charges WHERE active = 1`).get().n);
  const backlog = round2(db.prepare(`SELECT COALESCE(SUM(p.subtotal),0) AS n FROM proposals p LEFT JOIN service_calls sc ON sc.id = p.service_call_id
    WHERE p.status = 'signed' AND (sc.id IS NULL OR sc.status <> 'completed')`).get().n);
  const projected = {};
  for (const l of lines) {
    const hist = [...prev[l.key], ...act[l.key]];
    const at = m => hist[12 + m];
    const recentIdx = [lastDone - 2, lastDone - 1, lastDone].map(m => 12 + m).filter(i => i >= 0);
    const avgPrev = prev[l.key].reduce((t, v) => t + v, 0) / 12;
    const season = m => avgPrev > 0 ? Math.min(2, Math.max(0.5, prev[l.key][((m % 12) + 12) % 12] / avgPrev)) : 1;
    const recentVals = recentIdx.map(i => hist[i]);
    const recentSeason = recentIdx.map(i => season(i - 12)).reduce((t, v) => t + v, 0) / (recentIdx.length || 1);
    const base = recentVals.length ? recentVals.reduce((t, v) => t + v, 0) / recentVals.length / (recentSeason || 1) : avgPrev;
    projected[l.key] = Array.from({ length: 12 }, (_, m) => {
      if (m <= lastDone) return at(m);
      let v = base * season(m);
      if (l.key === 'income:monthly' && mrr > 0) v = mrr;
      if (year === curY && m === curM) v = Math.max(v, at(m)); // this month: at least what's already happened
      return round2(v);
    });
    if (l.key === 'income:installation' && backlog > 0) { const m = year === curY ? Math.min(11, curM + 1) : year > curY ? 0 : null; if (m != null) projected[l.key][m] = round2(projected[l.key][m] + backlog); }
  }
  const yr = arr => round2(arr.reduce((t, v) => t + (v || 0), 0));
  const flags = [];
  const hasBudget = Object.values(budget).some(a => a.some(Boolean));
  for (const l of lines) {
    const b = yr(budget[l.key]), p = yr(projected[l.key]);
    if (!b) continue;
    if (l.group === 'expense' && p > b * 1.05 && p - b > 50) flags.push({ key: l.key, label: l.label, group: l.group, kind: 'over', budget: b, projected: p, diff: round2(p - b) });
    if (l.group === 'income' && p < b * 0.95 && b - p > 50) flags.push({ key: l.key, label: l.label, group: l.group, kind: 'behind', budget: b, projected: p, diff: round2(b - p) });
  }
  // This month's pace (spending so far vs how much of the month has gone by).
  const pace = [];
  if (year === curY) {
    const dim = new Date(curY, curM + 1, 0).getDate();
    const frac = Math.max(0.1, Number(today.slice(8, 10)) / dim);
    for (const l of lines.filter(l => l.group === 'expense')) {
      const b = budget[l.key][curM], a = act[l.key][curM];
      if (b > 0 && a / frac > b * 1.1 && a > 0) pace.push({ label: l.label, budget: b, so_far: a, on_pace: round2(a / frac), used_pct: Math.round(a / b * 100), month_pct: Math.round(frac * 100) });
    }
  }
  return { year, source: useQb ? 'quickbooks' : 'app', has_quickbooks: !!qbThis, has_budget: hasBudget, lines, budget, actual: act, projected, last_done: lastDone, mrr, backlog, flags: flags.sort((a, b) => b.diff - a.diff), pace };
}
