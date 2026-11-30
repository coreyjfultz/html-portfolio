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
  r('GET', '/api/budget', BILLING, ({ db, query }) => {
    const year = Number(query.year) || Number(todayLocal().slice(0, 4));
    return { year, lines: budgetLines(), budget: getBudget(db, year), actual: actuals(db, year), last_year: actuals(db, year - 1), today: todayLocal() };
  });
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
