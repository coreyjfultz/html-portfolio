// Collections: late fees on overdue invoices, past-due reminders, and the once-a-day run that also
// sends automatic monthly statements (statements.js).
//
// Late fees (Settings → Payments → Late fees, off until turned on): once an invoice is past due by
// the grace days, a "Late fee" line is added to it: a percentage of what's owed (with a minimum)
// or a flat amount. Again each month it stays unpaid, if chosen, up to a maximum number of fees.
// The office can add one by hand or waive one (the line comes off the invoice). Customers can be
// excluded ("No late fees or past-due reminders" on the customer).
//
// Past-due reminders (off until turned on): an email (and text, if allowed) to the customer when an
// invoice is 3, 15 and 30 days past due (the days are a setting), one message per customer listing
// everything past due, with a pay link. Autopay customers are left alone while autopay is still
// retrying. Each invoice gets each reminder once.
import { getSettings, setSetting, tx } from './db.js';
import { HttpError, round2, todayLocal, addMonths, create, recalcInvoice, assertCustomerVisible } from './resources.js';
import { audit } from './security.js';
import { sendEmail, sendSms, queue, appUrl } from './notify.js';
import { render } from './templates.js';
import { payLink, stripeConfig } from './payments.js';
import { markInvoiceDirty } from './quickbooks.js';
import { invoiceBalance } from './credits.js';
import { retryDays } from './autobill.js';
import { runAutoStatements } from './statements.js';
import { G } from '../public/js/schema.js';

const SYSTEM = { id: null, name: 'Collections', role: 'owner' };
const money = v => `$${Number(v || 0).toFixed(2)}`;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
const fmt = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function lateFeeRules(s) {
  return {
    on: s.late_fees === '1', type: s.late_fee_type === 'flat' ? 'flat' : 'percent',
    percent: Math.max(0, Number(s.late_fee_percent) || 0), flat: Math.max(0, Number(s.late_fee_flat) || 0), min: Math.max(0, Number(s.late_fee_min) || 0),
    grace: Math.max(0, parseInt(s.late_fee_grace_days, 10) || 0), repeat: s.late_fee_repeat === 'once' ? 'once' : 'monthly',
    max: Math.max(1, parseInt(s.late_fee_max, 10) || 1), minBalance: Math.max(0, Number(s.late_fee_min_balance) || 0), label: (s.late_fee_label || 'Late fee').trim().slice(0, 60) || 'Late fee',
  };
}
export const reminderDays = s => [...new Set(String(s.past_due_days ?? '3,15,30').split(',').map(x => parseInt(x, 10)).filter(n => n > 0 && n < 400))].sort((a, b) => a - b);

/** The fee for a balance under the current rules. */
export function feeAmount(rules, balance) {
  if (rules.type === 'flat') return round2(rules.flat);
  return round2(Math.max(rules.min, balance * rules.percent / 100));
}

export function lateFeesFor(db, invoiceId) {
  return db.prepare('SELECT * FROM late_fees WHERE invoice_id = ? ORDER BY id').all(Number(invoiceId));
}

const openPastDue = (db, today) => db.prepare(`SELECT i.*, c.name AS customer, c.no_late_fees, c.autopay FROM invoices i JOIN customers c ON c.id = i.customer_id
  WHERE i.status IN ('sent','partial') AND i.due_date IS NOT NULL AND i.due_date < ? ORDER BY c.name, i.due_date, i.id`).all(today)
  .map(i => ({ ...i, balance: invoiceBalance(db, i) })).filter(i => i.balance > 0);

/** Invoices that get a late fee today, and how much. */
export function lateFeesDue(db, today = todayLocal()) {
  const rules = lateFeeRules(getSettings(db));
  const out = [];
  for (const i of openPastDue(db, today)) {
    if (i.no_late_fees || i.balance < rules.minBalance) continue;
    if (daysBetween(i.due_date, today) < rules.grace) continue;
    const fees = db.prepare('SELECT charged_on FROM late_fees WHERE invoice_id = ? AND waived_at IS NULL ORDER BY charged_on').all(i.id);
    if (fees.length >= (rules.repeat === 'once' ? 1 : rules.max)) continue;
    if (fees.length && addMonths(fees[fees.length - 1].charged_on, 1) > today) continue; // one a month
    const amount = feeAmount(rules, i.balance);
    if (!(amount > 0)) continue;
    out.push({ invoice_id: i.id, number: i.number, customer_id: i.customer_id, customer: i.customer, balance: i.balance, due_date: i.due_date, days_late: daysBetween(i.due_date, today), amount, nth: fees.length + 1 });
  }
  return out;
}

/** Put a late fee on an invoice (a line on it, so it's on the invoice, in the portal and in QuickBooks). */
export function addLateFee(db, invoiceId, { amount, auto = false, today = todayLocal() } = {}, user = SYSTEM) {
  const s = getSettings(db);
  const rules = lateFeeRules(s);
  return tx(db, () => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(invoiceId));
    if (!inv) throw new HttpError(404, 'Invoice not found');
    if (!['sent', 'partial'].includes(inv.status)) throw new HttpError(400, 'Late fees go on sent invoices that still have a balance');
    const bal = invoiceBalance(db, inv);
    if (!(bal > 0)) throw new HttpError(400, 'Nothing is owed on this invoice');
    const amt = round2(amount == null || amount === '' ? feeAmount(rules, bal) : amount);
    if (!(amt > 0) || amt > 100000) throw new HttpError(400, 'Enter the late fee amount');
    const how = rules.type === 'percent' && (amount == null || amount === '') ? ` (${rules.percent}% of ${money(bal)} past due)` : '';
    const item = create(db, 'invoice_items', { invoice_id: inv.id, description: `${rules.label} — ${fmt(today)}${how}`, qty: 1, unit_price: amt, taxable: 0 }, { ...user, role: 'owner' }, { system: true });
    const id = Number(db.prepare('INSERT INTO late_fees (invoice_id, item_id, amount, charged_on, auto, created_by) VALUES (?,?,?,?,?,?)')
      .run(inv.id, item.id, amt, today, auto ? 1 : 0, user?.name ?? null).lastInsertRowid);
    audit(db, user, 'late fee', 'invoices', inv.id, money(amt));
    return { id, amount: amt, invoice_id: inv.id };
  });
}

/** Take a late fee back off (the line is removed from the invoice). */
export function waiveLateFee(db, feeId, reason, user) {
  return tx(db, () => {
    const f = db.prepare('SELECT f.*, i.customer_id, i.number FROM late_fees f JOIN invoices i ON i.id = f.invoice_id WHERE f.id = ?').get(Number(feeId));
    if (!f) throw new HttpError(404, 'Not found');
    if (user) assertCustomerVisible(db, user, f.customer_id);
    if (f.waived_at) return { ok: true };
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(f.invoice_id);
    if (inv.status === 'void') throw new HttpError(400, 'The invoice is void');
    if (invoiceBalance(db, inv) < f.amount - 0.004) throw new HttpError(400, 'This fee has already been paid. Give the customer a credit instead.');
    if (f.item_id) db.prepare('DELETE FROM invoice_items WHERE id = ?').run(f.item_id);
    db.prepare("UPDATE late_fees SET waived_at = datetime('now','localtime'), waived_by = ?, waive_reason = ?, item_id = NULL WHERE id = ?").run(user?.name ?? null, String(reason || '').slice(0, 200) || null, f.id);
    recalcInvoice(db, f.invoice_id);
    markInvoiceDirty(db, f.invoice_id);
    audit(db, user, 'waive late fee', 'invoices', f.invoice_id, `${money(f.amount)}${reason ? `: ${reason}` : ''}`);
    return { ok: true };
  });
}

// ------------------------------------------------------------------ past-due reminders
function autopayStillTrying(db, inv, s) {
  if (!inv.autopay) return false;
  const failed = db.prepare("SELECT COUNT(*) AS n FROM autopay_attempts WHERE invoice_id = ? AND result = 'failed'").get(inv.id).n;
  return failed <= retryDays(s).length; // gave up after the last retry: reminders take over
}

/** Customers getting a past-due reminder today, with the invoices that reached a reminder day. */
export function remindersDue(db, today = todayLocal()) {
  const s = getSettings(db);
  const days = reminderDays(s);
  const byCust = new Map();
  if (!days.length) return [];
  for (const i of openPastDue(db, today)) {
    if (i.no_late_fees || autopayStillTrying(db, i, s)) continue;
    const late = daysBetween(i.due_date, today);
    const reached = days.filter(d => d <= late).pop();
    if (!reached) continue;
    const sentMax = db.prepare('SELECT MAX(stage) AS m FROM invoice_reminders WHERE invoice_id = ? AND stage > 0').get(i.id).m || 0;
    if (reached <= sentMax) continue;
    const c = byCust.get(i.customer_id) || { customer_id: i.customer_id, customer: i.customer, invoices: [] };
    c.invoices.push({ id: i.id, number: i.number, due_date: i.due_date, balance: i.balance, days_late: late, stage: reached });
    byCust.set(i.customer_id, c);
  }
  return [...byCust.values()];
}

/** Email (and text) one customer about what they owe that's past due. */
export function sendReminder(db, customerId, invoices, { stageOf = i => i.stage, today = todayLocal() } = {}) {
  const s = getSettings(db);
  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!invoices.length) return null;
  // Everything else past due goes in the message too, so the amount is the whole past-due balance.
  const all = openPastDue(db, today).filter(i => i.customer_id === customerId);
  const total = round2(all.reduce((t, i) => t + i.balance, 0));
  const oldest = all.reduce((m, i) => (i.due_date < m ? i.due_date : m), today);
  const link = stripeConfig(db).ok && all.length === 1 ? payLink(db, all[0].id) : `${appUrl(db)}/portal#/billing`;
  const list = all.map(i => `• Invoice #${i.number}, due ${fmt(i.due_date)}: ${money(i.balance)}`).join('\n');
  const msg = render(db, 'past_due', { customer: cust.contact_name || cust.name, amount: money(total), invoices: list, days: String(daysBetween(oldest, today)), link, office_id: cust.office_id });
  const via = [];
  if (cust.email) { via.push('email'); queue(() => sendEmail(db, { to: cust.email, subject: msg.subject, text: msg.text, related: { type: 'invoice', id: invoices[0].id }, customerId })); }
  if (s.past_due_sms !== '0' && cust.phone && cust.notify_sms && msg.sms) { via.push('text'); queue(() => sendSms(db, { to: cust.phone, body: msg.sms, related: { type: 'invoice', id: invoices[0].id }, customerId })); }
  const at = today === todayLocal() ? new Date().toISOString() : `${today}T12:00:00`;
  for (const i of invoices) {
    db.prepare(`INSERT INTO invoice_reminders (invoice_id, stage, sent_at, via) VALUES (?,?,?,?)
      ON CONFLICT(invoice_id, stage) DO UPDATE SET sent_at = excluded.sent_at, via = excluded.via`).run(i.id, stageOf(i), at, via.join(' + ') || 'none');
  }
  return { customer: cust.name, amount: total, via: via.join(' + ') || 'no email or phone' };
}

// ------------------------------------------------------------------ the daily run
export function collectionsPlan(db, today = todayLocal()) {
  const s = getSettings(db);
  return {
    today,
    late_fees: s.late_fees === '1' ? lateFeesDue(db, today) : [],
    reminders: s.past_due_reminders === '1' ? remindersDue(db, today) : [],
    late_fees_on: s.late_fees === '1', reminders_on: s.past_due_reminders === '1', statements_on: s.auto_statements === '1',
  };
}

export async function runCollections(db, { today = todayLocal() } = {}) {
  const s = getSettings(db);
  const report = { today, fees: [], reminders: [], statements: null };
  if (s.late_fees === '1') {
    for (const f of lateFeesDue(db, today)) {
      try { addLateFee(db, f.invoice_id, { auto: true, today }); report.fees.push(f); } catch (e) { console.error('late fee', f.number, e.message); }
    }
  }
  if (s.past_due_reminders === '1') {
    for (const c of remindersDue(db, today)) {
      const r = sendReminder(db, c.customer_id, c.invoices, { today });
      if (r) report.reminders.push({ ...r, invoices: c.invoices.map(i => i.number) });
    }
  }
  if (s.auto_statements === '1') report.statements = await runAutoStatements(db, { today });
  const sent = report.statements?.sent?.length || 0;
  if (report.fees.length || report.reminders.length || sent) {
    audit(db, SYSTEM, 'collections run', 'invoices', null, `${report.fees.length} late fees, ${report.reminders.length} reminders, ${sent} statements`);
    if (s.company_email) {
      const lines = [`Collections — ${today}`, '',
        `Late fees added: ${report.fees.length} (${money(report.fees.reduce((t, f) => t + f.amount, 0))})`,
        ...report.fees.map(f => `  • ${f.customer} #${f.number}: ${money(f.amount)} (${f.days_late} days late)`),
        `Past-due reminders sent: ${report.reminders.length}`,
        ...report.reminders.map(r => `  • ${r.customer}: ${money(r.amount)} by ${r.via}`),
        report.statements ? `Statements sent: ${sent}${report.statements.mail?.length ? `, ${report.statements.mail.length} to print and mail` : ''}` : '',
        '', `${appUrl(db)}/#/invoices?status=overdue`].filter(x => x !== '');
      queue(() => sendEmail(db, { to: s.company_email, subject: `Collections: ${report.fees.length} late fees, ${report.reminders.length} reminders${sent ? `, ${sent} statements` : ''}`, text: lines.join('\n') }));
    }
  }
  return report;
}

/** Once a day after the collections hour, if any of it is turned on. */
export function scheduleCollections(db) {
  const tick = async () => {
    try {
      const s = getSettings(db);
      if (s.late_fees !== '1' && s.past_due_reminders !== '1' && s.auto_statements !== '1') return;
      const today = todayLocal();
      if (s.collections_last_run === today || new Date().getHours() < (Number(s.collections_hour) || 8)) return;
      setSetting(db, 'collections_last_run', today); // claim today first: never runs twice
      await runCollections(db, { today });
    } catch (e) { console.error('collections', e); }
  };
  setTimeout(tick, 75e3).unref?.();
  setInterval(tick, 15 * 60e3).unref?.();
}

export function registerCollectionRoutes(r) {
  const BILLING = G.billing;
  r('GET', '/api/collections/preview', BILLING, ({ db }) => collectionsPlan(db));
  r('POST', '/api/collections/run', G.manage, async ({ db, user }) => {
    audit(db, user, 'run collections now', 'invoices', null, null);
    setSetting(db, 'collections_last_run', todayLocal());
    return runCollections(db, {});
  });
  r('GET', '/api/invoices/:id/extras', BILLING, ({ db, params, user }) => {
    const inv = db.prepare('SELECT customer_id FROM invoices WHERE id = ?').get(Number(params.id));
    if (!inv) throw new HttpError(404, 'Not found');
    assertCustomerVisible(db, user, inv.customer_id);
    const s = getSettings(db);
    const rules = lateFeeRules(s);
    const full = db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(params.id));
    return {
      credits: db.prepare(`SELECT a.id, a.amount, a.date, m.id AS credit_id, m.number, m.kind, m.reason FROM credit_applications a JOIN credit_memos m ON m.id = a.credit_id WHERE a.invoice_id = ? ORDER BY a.id`).all(Number(params.id)),
      late_fees: lateFeesFor(db, params.id),
      reminders: db.prepare('SELECT stage, sent_at, via FROM invoice_reminders WHERE invoice_id = ? ORDER BY sent_at').all(Number(params.id)),
      suggested_fee: feeAmount(rules, invoiceBalance(db, full)), fee_rules: rules,
    };
  });
  r('POST', '/api/invoices/:id/late-fee', BILLING, ({ db, params, body, user }) => {
    const inv = db.prepare('SELECT customer_id FROM invoices WHERE id = ?').get(Number(params.id));
    if (!inv) throw new HttpError(404, 'Not found');
    assertCustomerVisible(db, user, inv.customer_id);
    return addLateFee(db, Number(params.id), { amount: body.amount }, user);
  });
  r('POST', '/api/late-fees/:id/waive', BILLING, ({ db, params, body, user }) => waiveLateFee(db, params.id, body.reason, user));
  r('POST', '/api/invoices/:id/remind', BILLING, ({ db, params, user }) => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(params.id));
    if (!inv) throw new HttpError(404, 'Not found');
    assertCustomerVisible(db, user, inv.customer_id);
    if (!['sent', 'partial'].includes(inv.status) || !(invoiceBalance(db, inv) > 0)) throw new HttpError(400, 'Nothing is owed on this invoice');
    if (!(inv.due_date < todayLocal())) throw new HttpError(400, 'This invoice isn’t past due yet. Use “Get paid online” to send a pay link.');
    const res = sendReminder(db, inv.customer_id, [{ id: inv.id }], { stageOf: () => 0 });
    audit(db, user, 'send past-due reminder', 'invoices', inv.id, res?.via);
    return res;
  });
}

