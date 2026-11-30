// Past actual numbers from QuickBooks: the Profit & Loss report, month by month, for any years.
// Income accounts go to the budget's income lines and expense accounts to expense categories
// (guessed from the account names; the office can change each one), so the budget, projections
// and comparisons can use the company's real history from before it used this app.
import { getSettings } from './db.js';
import { round2, todayLocal, HttpError } from './resources.js';
import { audit } from './security.js';
import { qbo, qboConnected } from './quickbooks.js';
import { categoryMap, guessCategory } from './qboexpenses.js';
import { EXPENSE_CATEGORY_LIST } from '../public/js/schema.js';
import { INCOME_LINES } from './budget.js';

const put = (db, key, value) => db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value == null ? '' : String(value));
const INCOME_KEYS = INCOME_LINES.map(l => l[0]);

export function guessIncomeLine(account) {
  const a = String(account || '').toLowerCase();
  if (/monitor|recurring|subscription|service plan|cloud|rmr|maintenance agreement/.test(a)) return 'income:monthly';
  if (/install|equipment|system sales|project|job/.test(a)) return 'income:installation';
  if (/service|repair|labor|inspection/.test(a)) return 'income:service';
  return 'income:other';
}
const incomeMap = db => { try { return JSON.parse(getSettings(db).qbo_income_map || '{}') || {}; } catch { return {}; } };
/** Which budget line a QuickBooks account counts toward. */
export function lineFor(db, kind, account) {
  if (kind === 'income') { const m = incomeMap(db)[account]; return INCOME_KEYS.includes(m) ? m : guessIncomeLine(account); }
  const m = categoryMap(db)[account];
  return `expense:${m && EXPENSE_CATEGORY_LIST.includes(m) ? m : guessCategory(account)}`;
}

/** Walk the report's rows: every account line, with its group (Income, COGS, Expenses…). */
function walk(rows, group, path, out) {
  for (const r of rows || []) {
    const g = r.group || group;
    if (r.type === 'Section' || r.Rows) {
      const name = r.Header?.ColData?.[0]?.value;
      walk(r.Rows?.Row, g, name && !['Income', 'Cost of Goods Sold', 'Expenses', 'Other Income', 'Other Expenses'].includes(name) ? [...path, name] : path, out);
    } else if (r.type === 'Data' || r.ColData) {
      const cells = r.ColData || [];
      const name = cells[0]?.value;
      if (!name) continue;
      const parent = path.at(-1);
      out.push({ group: g, account: parent && parent !== name ? `${path.join(':')}:${name}` : [...path.slice(0, -1), name].join(':') || name, values: cells.slice(1) });
    }
  }
}

/** Parse a monthly ProfitAndLoss report into { month, account, kind, amount } rows. */
export function parsePnl(report) {
  const cols = (report.Columns?.Column || []).slice(1).map(c => {
    const start = (c.MetaData || []).find(m => m.Name === 'StartDate')?.Value;
    return start ? start.slice(0, 7) : null; // the "Total" column has no start date
  });
  const lines = [];
  walk(report.Rows?.Row, null, [], lines);
  const out = [];
  for (const l of lines) {
    const kind = ['Income', 'OtherIncome'].includes(l.group) ? 'income' : ['COGS', 'Expenses', 'OtherExpenses'].includes(l.group) ? 'expense' : null;
    if (!kind) continue;
    l.values.forEach((v, i) => { const m = cols[i]; const n = Number(String(v?.value ?? '').replace(/,/g, '')); if (m && n) out.push({ month: m, account: l.account, kind, amount: round2(n) }); });
  }
  return out;
}

/** Pull months from QuickBooks (default: from January of fromYear up to last month). */
export async function pullActuals(db, { fromYear, user } = {}) {
  if (!qboConnected(db)) throw new HttpError(400, 'Connect QuickBooks first (Accounting page).');
  const thisYear = Number(todayLocal().slice(0, 4));
  const y0 = Math.max(2000, Math.min(thisYear, Number(fromYear) || thisYear - 1));
  const lastMonthEnd = (() => { const d = new Date(`${todayLocal().slice(0, 7)}-01T12:00:00`); d.setDate(0); return d.toISOString().slice(0, 10); })();
  const ins = db.prepare('INSERT INTO qbo_actuals (month, account, kind, amount) VALUES (?,?,?,?) ON CONFLICT(month, account) DO UPDATE SET kind = excluded.kind, amount = excluded.amount');
  let months = 0, rows = 0;
  for (let y = y0; y <= thisYear; y++) {
    const start = `${y}-01-01`, end = y === thisYear ? lastMonthEnd : `${y}-12-31`;
    if (end < start) continue;
    const q = new URLSearchParams({ start_date: start, end_date: end, summarize_column_by: 'Month', accounting_method: getSettings(db).qbo_accounting_method === 'Cash' ? 'Cash' : 'Accrual' });
    const report = await qbo(db, 'GET', `/reports/ProfitAndLoss?${q}`);
    const parsed = parsePnl(report);
    const seen = [...new Set(parsed.map(r => r.month))];
    db.exec('BEGIN');
    try {
      for (const m of seen) db.prepare('DELETE FROM qbo_actuals WHERE month = ?').run(m);
      for (const r of parsed) ins.run(r.month, r.account, r.kind, r.amount);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    months += seen.length; rows += parsed.length;
  }
  put(db, 'qbo_actuals_pulled', new Date().toISOString());
  audit(db, user || { name: 'QuickBooks' }, 'pull quickbooks actuals', 'budget', null, `${months} months from ${y0}`);
  return { months, accounts: db.prepare('SELECT COUNT(DISTINCT account) AS n FROM qbo_actuals').get().n, from: `${y0}-01`, rows };
}

/** QuickBooks actuals for a year on the budget's lines: { key: [12] }. */
export function qboActualsByLine(db, year) {
  const rows = db.prepare('SELECT month, account, kind, amount FROM qbo_actuals WHERE substr(month,1,4) = ?').all(String(year));
  if (!rows.length) return null;
  const out = {};
  for (const r of rows) {
    const key = lineFor(db, r.kind, r.account);
    (out[key] ||= Array(12).fill(0))[Number(r.month.slice(5, 7)) - 1] = round2((out[key]?.[Number(r.month.slice(5, 7)) - 1] || 0) + r.amount);
  }
  return out;
}

export function actualsAccounts(db) {
  return db.prepare('SELECT account, kind, ROUND(SUM(amount), 2) AS total, MIN(month) AS first, MAX(month) AS last FROM qbo_actuals GROUP BY account, kind ORDER BY kind DESC, total DESC').all()
    .map(r => ({ ...r, line: lineFor(db, r.kind, r.account), chosen: r.kind === 'income' ? !!incomeMap(db)[r.account] : !!categoryMap(db)[r.account] }));
}
export function setIncomeLine(db, account, line, user) {
  if (!INCOME_KEYS.includes(line)) throw new HttpError(400, 'Unknown income line');
  const m = incomeMap(db); m[account] = line; put(db, 'qbo_income_map', JSON.stringify(m));
  audit(db, user, 'map quickbooks income account', 'budget', null, `${account} → ${line}`);
  return { ok: true };
}
