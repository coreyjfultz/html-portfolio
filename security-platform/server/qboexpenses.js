// Expenses from QuickBooks Online: purchases (card, check, cash) and bills come in as expenses,
// so the app's profit, budget and "money in & out" include what the bookkeeper enters in QuickBooks.
//
//  * Each QuickBooks transaction becomes one expense (source "quickbooks"), categorized by its
//    QuickBooks expense account through a mapping the office can change.
//  * If the same cost is already here (a received supplier invoice, a receipt a tech entered),
//    the two are linked instead of counted twice: same amount, date within 10 days, vendor alike.
//  * Changes in QuickBooks are picked up on the next import; deleted ones are removed (or unlinked).
//  * Bill payments are not imported: the bill itself is the expense.
import { getSettings } from './db.js';
import { round2, todayLocal, registerHooks, HttpError } from './resources.js';
import { audit } from './security.js';
import { qbo, qboQuery, qboConnected } from './quickbooks.js';
import { EXPENSE_CATEGORY_LIST } from '../public/js/schema.js';

// Imported expenses are kept in step with QuickBooks: amounts, dates and vendors are changed there.
registerHooks('expenses', {
  beforeSave(db, data, { isCreate, existing }) {
    if (isCreate) { data.source = 'manual'; return; } // imports and supplier invoices set their own source
    if (existing?.source !== 'quickbooks') return;
    for (const k of ['amount', 'date', 'vendor']) if (k in data && String(data[k] ?? '') !== String(existing[k] ?? '')) throw new HttpError(400, 'This expense comes from QuickBooks: change the amount, date or vendor there, and it updates here on the next import. You can change the category, vehicle, technician, job and notes here.');
  },
  beforeDelete(db, row) {
    if (row.source === 'quickbooks') throw new HttpError(400, 'This expense comes from QuickBooks: delete it there and it disappears here on the next import.');
  },
});

const put = (db, key, value) => db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value == null ? '' : String(value));
const PAY = { Cash: 'cash', Check: 'check', CreditCard: 'card' };

/** QuickBooks account name → one of our categories (first guess; the office can change it). */
export function guessCategory(account) {
  const a = String(account || '').toLowerCase();
  const rules = [
    [/fuel|gas\b|gasoline|diesel/, 'Fuel'],
    [/vehicle|auto|truck|car |repair.*(van|truck)|tires?/, 'Vehicle maintenance'],
    [/payroll|wages|salar|employee benefit|payroll tax/, 'Payroll'],
    [/subcontract|contract labor/, 'Subcontractors'],
    [/tool|equipment rental|small equipment/, 'Tools'],
    [/insurance/, 'Insurance'],
    [/rent|lease|utilit|electric|water|occupancy/, 'Rent & utilities'],
    [/phone|internet|software|subscription|computer|telephone/, 'Phone & software'],
    [/monitoring|central station/, 'Monitoring center fees'],
    [/advertis|marketing|promotion/, 'Marketing'],
    [/office|postage|shipping supplies|printing/, 'Office supplies'],
    [/licen|permit|dues|fees? .*state|registration/, 'Licenses & permits'],
    [/cost of goods|cogs|materials|parts|supplies|inventory|job/, 'Parts & equipment'],
  ];
  return rules.find(([re]) => re.test(a))?.[1] || 'Other';
}

export function categoryMap(db) {
  try { return JSON.parse(getSettings(db).qbo_expense_map || '{}') || {}; } catch { return {}; }
}
const categoryFor = (db, account) => {
  const m = categoryMap(db)[account];
  return m && EXPENSE_CATEGORY_LIST.includes(m) ? m : guessCategory(account);
};

/** One QuickBooks Purchase/Bill → the fields of our expense. */
export function toExpense(db, kind, t) {
  const lines = (t.Line || []).filter(l => l.Amount != null && l.DetailType !== 'SubTotalLineDetail');
  const accountOf = l => l.AccountBasedExpenseLineDetail?.AccountRef?.name || l.ItemBasedExpenseLineDetail?.ItemRef?.name || '';
  // The account with the most money on it decides the category.
  const byAccount = {};
  for (const l of lines) byAccount[accountOf(l)] = (byAccount[accountOf(l)] || 0) + Number(l.Amount || 0);
  const account = Object.entries(byAccount).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const sign = kind === 'Purchase' && t.Credit ? -1 : 1;
  const vendor = (kind === 'Bill' ? t.VendorRef?.name : t.EntityRef?.name) || '';
  const lineText = lines.map(l => l.Description).filter(Boolean).join('; ');
  const description = (t.PrivateNote || lineText || `${kind === 'Bill' ? 'Bill' : 'Purchase'}${t.DocNumber ? ` ${t.DocNumber}` : ''}${vendor ? ` from ${vendor}` : ''}`).slice(0, 300);
  return {
    qbo_id: `${kind}:${t.Id}`, date: t.TxnDate || todayLocal(), amount: round2(sign * Number(t.TotalAmt || 0)), vendor: vendor.slice(0, 200),
    description, qbo_account: account.slice(0, 200), category: categoryFor(db, account),
    payment_method: kind === 'Bill' ? 'other' : (PAY[t.PaymentType] || 'other'),
    notes: [kind === 'Bill' ? `QuickBooks bill${t.DocNumber ? ` #${t.DocNumber}` : ''}${t.DueDate ? `, due ${t.DueDate}` : ''}` : `QuickBooks ${t.PaymentType === 'CreditCard' ? 'credit card' : (t.PaymentType || '').toLowerCase()} purchase${t.DocNumber ? ` #${t.DocNumber}` : ''}`,
      Object.keys(byAccount).length > 1 ? `Accounts: ${Object.entries(byAccount).map(([a, v]) => `${a || 'other'} $${round2(v)}`).join(', ')}` : ''].filter(Boolean).join('\n'),
  };
}

const words = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !['inc', 'llc', 'the', 'company', 'corp'].includes(w));
const sameVendor = (a, b) => { if (!a || !b) return true; const wa = words(a), wb = new Set(words(b)); return !wa.length || !wb.size || wa.some(w => wb.has(w)); };

/** An expense entered here (not from QuickBooks) that is the same cost: link instead of duplicating. */
function findLocalTwin(db, e) {
  const cands = db.prepare(`SELECT * FROM expenses WHERE qbo_id IS NULL AND ABS(amount - ?) < 0.01 AND date BETWEEN date(?, '-10 days') AND date(?, '+10 days') ORDER BY ABS(julianday(date) - julianday(?))`)
    .all(e.amount, e.date, e.date, e.date);
  return cands.find(c => sameVendor(c.vendor, e.vendor)) || null;
}

/** Bring in new and changed purchases and bills; remove deleted ones. */
export async function importExpenses(db, { user, full = false } = {}) {
  if (!qboConnected(db)) return { skipped: 'not connected' };
  const s = getSettings(db);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(s.qbo_expenses_from || '') ? s.qbo_expenses_from : `${todayLocal().slice(0, 4)}-01-01`;
  const since = !full && s.qbo_expenses_synced ? s.qbo_expenses_synced : null;
  const started = new Date().toISOString();
  const out = { added: 0, updated: 0, linked: 0, removed: 0 };
  for (const kind of ['Purchase', 'Bill']) {
    for (let start = 1; ; start += 500) {
      const where = since ? `MetaData.LastUpdatedTime >= '${since}'` : `TxnDate >= '${from}'`;
      const r = await qboQuery(db, `select * from ${kind} where ${where} startposition ${start} maxresults 500`);
      const list = r[kind] || [];
      for (const t of list) {
        const e = toExpense(db, kind, t);
        if (e.date < from) continue;
        const mine = db.prepare('SELECT * FROM expenses WHERE qbo_id = ?').get(e.qbo_id);
        if (mine) {
          // Keep what the office set here (category, vehicle, technician, job); take amounts and dates from QuickBooks.
          if (mine.source === 'quickbooks') db.prepare('UPDATE expenses SET date = ?, amount = ?, vendor = ?, description = ?, payment_method = ?, qbo_account = ?, notes = ? WHERE id = ?')
            .run(e.date, e.amount, e.vendor, e.description, e.payment_method, e.qbo_account, e.notes, mine.id);
          else db.prepare('UPDATE expenses SET qbo_account = ? WHERE id = ?').run(e.qbo_account, mine.id);
          out.updated++;
          continue;
        }
        const twin = findLocalTwin(db, e);
        if (twin) {
          db.prepare('UPDATE expenses SET qbo_id = ?, qbo_account = ? WHERE id = ?').run(e.qbo_id, e.qbo_account, twin.id);
          out.linked++;
          continue;
        }
        db.prepare(`INSERT INTO expenses (date, category, vendor, description, amount, payment_method, notes, source, qbo_id, qbo_account)
          VALUES (?,?,?,?,?,?,?,'quickbooks',?,?)`).run(e.date, e.category, e.vendor, e.description, e.amount, e.payment_method, e.notes, e.qbo_id, e.qbo_account);
        out.added++;
      }
      if (list.length < 500) break;
    }
  }
  // Deleted in QuickBooks (change feed covers the last 30 days).
  if (since && Date.now() - new Date(since) < 29 * 86400e3) {
    try {
      const cdc = await qbo(db, 'GET', `/cdc?entities=Purchase,Bill&changedSince=${encodeURIComponent(since)}`);
      for (const resp of cdc.CDCResponse?.[0]?.QueryResponse || []) {
        for (const kind of ['Purchase', 'Bill']) for (const t of resp[kind] || []) {
          if (t.status !== 'Deleted') continue;
          const mine = db.prepare('SELECT id, source FROM expenses WHERE qbo_id = ?').get(`${kind}:${t.Id}`);
          if (!mine) continue;
          if (mine.source === 'quickbooks') db.prepare('DELETE FROM expenses WHERE id = ?').run(mine.id);
          else db.prepare('UPDATE expenses SET qbo_id = NULL, qbo_account = NULL WHERE id = ?').run(mine.id);
          out.removed++;
        }
      }
    } catch (e) { out.warning = `Couldn't check for deleted QuickBooks expenses: ${e.message}`; }
  }
  put(db, 'qbo_expenses_synced', started);
  if (out.added || out.updated || out.linked || out.removed || user) audit(db, user || { name: 'QuickBooks import' }, 'import quickbooks expenses', 'expenses', null, `${out.added} added, ${out.linked} matched, ${out.updated} updated, ${out.removed} removed`);
  return out;
}

/** The QuickBooks accounts seen so far and the category each goes to. */
export function accountMapping(db) {
  const map = categoryMap(db);
  return db.prepare(`SELECT qbo_account AS account, COUNT(*) AS n, ROUND(SUM(amount), 2) AS total FROM expenses WHERE qbo_account IS NOT NULL AND qbo_account <> '' GROUP BY qbo_account ORDER BY total DESC`).all()
    .map(r => ({ ...r, category: map[r.account] && EXPENSE_CATEGORY_LIST.includes(map[r.account]) ? map[r.account] : guessCategory(r.account), chosen: !!map[r.account] }));
}
/** Change where a QuickBooks account goes; re-files that account's imported expenses. */
export function setAccountCategory(db, account, category, user) {
  if (!EXPENSE_CATEGORY_LIST.includes(category)) throw Object.assign(new Error('Unknown category'), { status: 400 });
  const map = categoryMap(db);
  map[account] = category;
  put(db, 'qbo_expense_map', JSON.stringify(map));
  const n = db.prepare("UPDATE expenses SET category = ? WHERE qbo_account = ? AND source = 'quickbooks'").run(category, account).changes;
  audit(db, user, 'map quickbooks account', 'expenses', null, `${account} → ${category} (${n} expenses)`);
  return { updated: n };
}

/** Hourly, when QuickBooks is connected and importing is on. */
export function scheduleExpenseImport(db) {
  const tick = () => {
    if (!qboConnected(db) || getSettings(db).qbo_import_expenses === '0') return;
    importExpenses(db).catch(e => console.error('QuickBooks expense import:', e.message));
  };
  setTimeout(tick, 60e3).unref?.();
  setInterval(tick, 3600e3).unref?.();
}
