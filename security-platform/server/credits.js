// Credit memos and write-offs.
//
// A credit memo is money the company owes a customer (a billing error, a goodwill credit, an
// overpayment, cancelled service). It's used up against their invoices: automatically on the
// oldest open invoices (Settings → Payments → "Use credits automatically"), or by hand. What's
// left stays on the account for the next invoice, and shows on statements and in the portal.
//
// A write-off closes what's left on an invoice the customer won't pay, with a reason (bad debt).
// It's kept as its own record (kind "write_off") applied to that one invoice, so revenue reports
// still show the sale and the Write-offs report shows what was lost and why.
//
// Both count toward settling an invoice the same way payments do (invoices.credited, kept up to
// date by recalcInvoice). Neither is a payment: cash reports and deposits don't include them.
// With QuickBooks connected they go over as a CreditMemo, linked to the invoice it was used on.
import { getSettings, nextNumber, tx } from './db.js';
import { HttpError, round2, todayLocal, recalcInvoice, registerHooks, assertCustomerVisible } from './resources.js';
import { audit } from './security.js';
import { scheduleAutoSync, forgetCreditApplication, voidCreditMemoInQbo } from './quickbooks.js';
import { G } from '../public/js/schema.js';

const BILLING = G.billing;
const money = v => `$${Number(v || 0).toFixed(2)}`;
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

export const reasonsList = (s, key) => String(s[key] || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);

/** What's left of each credit memo (not voided). */
export function creditsFor(db, customerId, { includeUsed = true } = {}) {
  const rows = db.prepare(`SELECT m.*, i.number AS invoice_number,
      ROUND(COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.credit_id = m.id),0),2) AS used
    FROM credit_memos m LEFT JOIN invoices i ON i.id = m.invoice_id WHERE m.customer_id = ? ORDER BY m.date DESC, m.id DESC`).all(customerId);
  const apps = db.prepare(`SELECT a.*, i.number FROM credit_applications a JOIN invoices i ON i.id = a.invoice_id WHERE a.credit_id = ? ORDER BY a.id`);
  return rows.map(m => ({ ...m, remaining: m.voided_at || m.kind !== 'credit' ? 0 : round2(m.amount - m.used), applications: apps.all(m.id) }))
    .filter(m => includeUsed || m.remaining > 0);
}

export function availableCredit(db, customerId) {
  return round2(creditsFor(db, customerId).reduce((t, m) => t + m.remaining, 0));
}

const invoiceRow = (db, id) => db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(id));
export function invoiceBalance(db, inv) {
  const paid = db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE invoice_id = ?').get(inv.id).s;
  return inv.status === 'void' ? 0 : round2((inv.total || 0) - (inv.credited || 0) - paid);
}
const remainingOf = (db, creditId) => {
  const m = db.prepare('SELECT * FROM credit_memos WHERE id = ?').get(creditId);
  if (!m) throw new HttpError(404, 'Credit not found');
  const used = db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM credit_applications WHERE credit_id = ?').get(creditId).s;
  return { m, remaining: m.voided_at ? 0 : round2(m.amount - used) };
};

/** Use (part of) a credit on one invoice. */
export function applyCredit(db, creditId, invoiceId, amount, user) {
  return tx(db, () => {
    const { m, remaining } = remainingOf(db, Number(creditId));
    const inv = invoiceRow(db, invoiceId);
    if (!inv) throw new HttpError(404, 'Invoice not found');
    if (m.voided_at) throw new HttpError(400, 'This credit was voided');
    if (inv.customer_id !== m.customer_id) throw new HttpError(400, 'That invoice belongs to another customer');
    if (['void', 'draft'].includes(inv.status)) throw new HttpError(400, inv.status === 'void' ? 'That invoice is void' : 'Send the invoice first (credits are used on sent invoices)');
    const bal = invoiceBalance(db, inv);
    const amt = round2(amount == null || amount === '' ? Math.min(remaining, bal) : Number(amount));
    if (!(amt > 0)) throw new HttpError(400, bal > 0 ? 'Nothing left on this credit' : 'Nothing is owed on that invoice');
    if (amt > remaining + 0.001) throw new HttpError(400, `Only ${money(remaining)} is left on this credit`);
    if (amt > bal + 0.001) throw new HttpError(400, `Only ${money(bal)} is owed on invoice #${inv.number}`);
    const id = Number(db.prepare('INSERT INTO credit_applications (credit_id, invoice_id, amount, date, created_by) VALUES (?,?,?,?,?)')
      .run(m.id, inv.id, amt, todayLocal(), user?.name ?? null).lastInsertRowid);
    recalcInvoice(db, inv.id);
    audit(db, user, m.kind === 'write_off' ? 'write off' : 'apply credit', 'invoices', inv.id, `${m.number}: ${money(amt)}`);
    scheduleAutoSync(db);
    return { id, amount: amt };
  });
}

/** Use a customer's credits on their open invoices, oldest first. Returns what was used. */
export function autoApplyCredits(db, customerId, user = { name: 'Automatic credit' }) {
  const credits = creditsFor(db, customerId, { includeUsed: false }).filter(m => m.kind === 'credit').reverse(); // oldest credit first
  if (!credits.length) return [];
  const invoices = db.prepare(`SELECT * FROM invoices WHERE customer_id = ? AND status IN ('sent','partial') ORDER BY COALESCE(due_date, issue_date), id`).all(customerId);
  const used = [];
  for (const inv of invoices) {
    for (const c of credits) {
      if (!(c.remaining > 0)) continue;
      const bal = invoiceBalance(db, invoiceRow(db, inv.id));
      if (!(bal > 0)) break;
      const amt = round2(Math.min(bal, c.remaining));
      applyCredit(db, c.id, inv.id, amt, user);
      c.remaining = round2(c.remaining - amt);
      used.push({ credit: c.number, invoice: inv.number, amount: amt });
    }
  }
  return used;
}
/** With "Use credits automatically" on (the default). */
export function autoApplyIfOn(db, customerId, user) {
  if (getSettings(db).credit_auto_apply === '0') return [];
  return autoApplyCredits(db, customerId, user);
}

/** Give a customer credit. Optionally used on one invoice first, then (setting) on the oldest open ones. */
export function createCredit(db, b, user) {
  const customerId = Number(b.customer_id);
  const cust = db.prepare('SELECT id, name FROM customers WHERE id = ?').get(customerId);
  if (!cust) throw new HttpError(400, 'Choose the customer');
  if (user) assertCustomerVisible(db, user, customerId);
  const amount = round2(b.amount);
  if (!(amount > 0)) throw new HttpError(400, 'Enter the credit amount');
  if (amount > 1e6) throw new HttpError(400, 'That amount looks too large');
  const reason = String(b.reason || '').trim().slice(0, 200);
  if (!reason) throw new HttpError(400, 'Give a reason for the credit');
  const date = isDate(b.date) ? b.date : todayLocal();
  const invoiceId = b.invoice_id ? Number(b.invoice_id) : null;
  if (invoiceId) {
    const inv = invoiceRow(db, invoiceId);
    if (!inv || inv.customer_id !== customerId) throw new HttpError(400, 'That invoice belongs to another customer');
  }
  return tx(db, () => {
    const number = `CM-${nextNumber(db, 'credit_next_number')}`;
    const id = Number(db.prepare(`INSERT INTO credit_memos (number, customer_id, kind, date, amount, reason, notes, invoice_id, created_by) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(number, customerId, 'credit', date, amount, reason, String(b.notes || '').trim().slice(0, 2000) || null, invoiceId, user?.name ?? null).lastInsertRowid);
    audit(db, user, 'credit memo', 'customers', customerId, `${number} ${money(amount)}: ${reason}`);
    const used = [];
    if (invoiceId && b.apply !== false) {
      const inv = invoiceRow(db, invoiceId);
      const bal = invoiceBalance(db, inv);
      if (bal > 0 && !['void', 'draft'].includes(inv.status)) { const amt = Math.min(bal, amount); applyCredit(db, id, invoiceId, amt, user); used.push({ invoice: inv.number, amount: round2(amt) }); }
    }
    if (b.auto_apply !== false) used.push(...autoApplyIfOn(db, customerId, user));
    scheduleAutoSync(db);
    return { ...creditsFor(db, customerId).find(m => m.id === id), used };
  });
}

/** Close what's left on an invoice the customer won't pay. */
export function writeOff(db, invoiceId, b, user) {
  const inv = invoiceRow(db, invoiceId);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  if (user) assertCustomerVisible(db, user, inv.customer_id);
  if (!['sent', 'partial'].includes(inv.status)) throw new HttpError(400, inv.status === 'draft' ? 'This invoice is still a draft: delete or void it instead' : 'Nothing is owed on this invoice');
  const bal = invoiceBalance(db, inv);
  if (!(bal > 0)) throw new HttpError(400, 'Nothing is owed on this invoice');
  const amount = round2(b.amount == null || b.amount === '' ? bal : b.amount);
  if (!(amount > 0) || amount > bal + 0.001) throw new HttpError(400, `Write off up to ${money(bal)}`);
  const reason = String(b.reason || '').trim().slice(0, 200);
  if (!reason) throw new HttpError(400, 'Choose a reason for the write-off');
  return tx(db, () => {
    const number = `WO-${nextNumber(db, 'credit_next_number')}`;
    const id = Number(db.prepare(`INSERT INTO credit_memos (number, customer_id, kind, date, amount, reason, notes, invoice_id, created_by) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(number, inv.customer_id, 'write_off', isDate(b.date) ? b.date : todayLocal(), amount, reason, String(b.notes || '').trim().slice(0, 2000) || null, inv.id, user?.name ?? null).lastInsertRowid);
    applyCredit(db, id, inv.id, amount, user);
    return { id, number, amount };
  });
}

/** Take a credit back off one invoice (the credit is available again). */
export function unapply(db, appId, user) {
  return tx(db, () => {
    const a = db.prepare('SELECT a.*, m.kind, m.number, m.customer_id FROM credit_applications a JOIN credit_memos m ON m.id = a.credit_id WHERE a.id = ?').get(Number(appId));
    if (!a) throw new HttpError(404, 'Not found');
    if (user) assertCustomerVisible(db, user, a.customer_id);
    if (a.kind === 'write_off') throw new HttpError(400, 'Void the write-off instead');
    forgetCreditApplication(db, a.id);
    db.prepare('DELETE FROM credit_applications WHERE id = ?').run(a.id);
    recalcInvoice(db, a.invoice_id);
    audit(db, user, 'unapply credit', 'invoices', a.invoice_id, `${a.number}: ${money(a.amount)}`);
    return { ok: true };
  });
}

/** Cancel a credit memo or write-off: it comes off every invoice it was used on. */
export function voidCredit(db, id, reason, user) {
  return tx(db, () => {
    const m = db.prepare('SELECT * FROM credit_memos WHERE id = ?').get(Number(id));
    if (!m) throw new HttpError(404, 'Not found');
    if (user) assertCustomerVisible(db, user, m.customer_id);
    if (m.voided_at) return { ok: true };
    const apps = db.prepare('SELECT * FROM credit_applications WHERE credit_id = ?').all(m.id);
    for (const a of apps) forgetCreditApplication(db, a.id);
    db.prepare('DELETE FROM credit_applications WHERE credit_id = ?').run(m.id);
    db.prepare("UPDATE credit_memos SET voided_at = datetime('now','localtime'), voided_by = ?, void_reason = ? WHERE id = ?").run(user?.name ?? null, String(reason || '').slice(0, 200) || null, m.id);
    for (const invId of new Set(apps.map(a => a.invoice_id))) recalcInvoice(db, invId);
    voidCreditMemoInQbo(db, m.id);
    audit(db, user, m.kind === 'write_off' ? 'void write-off' : 'void credit memo', 'customers', m.customer_id, `${m.number} ${money(m.amount)}${reason ? `: ${reason}` : ''}`);
    return { ok: true };
  });
}

/** An invoice is voided or deleted: its credits go back to the customer; write-offs on it are cancelled. */
export function releaseInvoiceCredits(db, invoiceId, user) {
  const apps = db.prepare('SELECT a.id, m.id AS credit_id, m.kind FROM credit_applications a JOIN credit_memos m ON m.id = a.credit_id WHERE a.invoice_id = ?').all(Number(invoiceId));
  for (const a of apps) {
    if (a.kind === 'write_off') voidCredit(db, a.credit_id, 'Invoice voided', user);
    else unapply(db, a.id, null);
  }
  for (const m of db.prepare("SELECT id FROM credit_memos WHERE invoice_id = ? AND kind = 'write_off' AND voided_at IS NULL").all(Number(invoiceId))) voidCredit(db, m.id, 'Invoice voided', user);
  return apps.length;
}

/** Credits and write-offs on one invoice (for the invoice page and PDF). */
export function invoiceCredits(db, invoiceId) {
  return db.prepare(`SELECT a.id, a.amount, a.date, m.id AS credit_id, m.number, m.kind, m.reason FROM credit_applications a JOIN credit_memos m ON m.id = a.credit_id
    WHERE a.invoice_id = ? ORDER BY a.id`).all(Number(invoiceId));
}

registerHooks('invoices', {
  beforeDelete(db, row) { releaseInvoiceCredits(db, row.id, null); },
});

export function registerCreditRoutes(r) {
  r('GET', '/api/credits/settings', G.all, ({ db }) => {
    const s = getSettings(db);
    return { credit_reasons: reasonsList(s, 'credit_reasons'), write_off_reasons: reasonsList(s, 'write_off_reasons'), auto_apply: s.credit_auto_apply !== '0' };
  });
  r('GET', '/api/customers/:id/credits', BILLING, ({ db, params, user }) => {
    assertCustomerVisible(db, user, Number(params.id));
    const credits = creditsFor(db, Number(params.id));
    const open = db.prepare(`SELECT id, number, issue_date, due_date, total, credited, status FROM invoices WHERE customer_id = ? AND status IN ('sent','partial') ORDER BY COALESCE(due_date, issue_date), id`).all(Number(params.id))
      .map(i => ({ ...i, balance: invoiceBalance(db, i) })).filter(i => i.balance > 0);
    return { credits, available: round2(credits.reduce((t, m) => t + m.remaining, 0)), open_invoices: open };
  });
  r('GET', '/api/credits', BILLING, ({ db, query }) => {
    const from = isDate(query.from) ? query.from : '2000-01-01', to = isDate(query.to) ? query.to : todayLocal();
    const where = ['m.date BETWEEN ? AND ?'], args = [from, to];
    if (['credit', 'write_off'].includes(query.kind)) { where.push('m.kind = ?'); args.push(query.kind); }
    if (query.customer_id) { where.push('m.customer_id = ?'); args.push(Number(query.customer_id)); }
    return db.prepare(`SELECT m.*, c.name AS customer, i.number AS invoice_number,
        ROUND(COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.credit_id = m.id),0),2) AS used
      FROM credit_memos m JOIN customers c ON c.id = m.customer_id LEFT JOIN invoices i ON i.id = m.invoice_id
      WHERE ${where.join(' AND ')} ORDER BY m.date DESC, m.id DESC LIMIT 2000`).all(...args)
      .map(m => ({ ...m, remaining: m.voided_at || m.kind !== 'credit' ? 0 : round2(m.amount - m.used) }));
  });
  r('POST', '/api/credits', BILLING, ({ db, body, user }) => { return createCredit(db, body, user); });
  r('POST', '/api/credits/:id/apply', BILLING, ({ db, params, body, user }) => {
    const m = db.prepare('SELECT customer_id FROM credit_memos WHERE id = ?').get(Number(params.id));
    if (!m) throw new HttpError(404, 'Not found');
    assertCustomerVisible(db, user, m.customer_id);
    if (body.auto) return { used: autoApplyCredits(db, m.customer_id, user) };
    return applyCredit(db, Number(params.id), Number(body.invoice_id), body.amount, user);
  });
  r('POST', '/api/credits/:id/void', BILLING, ({ db, params, body, user }) => { return voidCredit(db, params.id, body.reason, user); });
  r('DELETE', '/api/credit-applications/:id', BILLING, ({ db, params, user }) => { return unapply(db, params.id, user); });
  r('POST', '/api/invoices/:id/write-off', BILLING, ({ db, params, body, user }) => { return writeOff(db, Number(params.id), body, user); });
}
