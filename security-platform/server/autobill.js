// Recurring billing, by hand or automatically.
//
// Each recurring charge is billed in its months (monthly, quarterly, every 6 months, yearly) as one
// invoice per customer per month. With automatic billing on (Settings → Automatic billing), once a day:
//   1. Invoices are created `days in advance` before the 1st of the month they're for (per charge,
//      else the default), due on the 1st.
//   2. They're emailed with a pay-online link, or — for autopay customers — a notice that the card or
//      bank on file will be charged on the due date. Customers set to "mail" go on the print list.
//   3. On the due date, autopay customers' saved card/bank is charged. A decline is retried (e.g. after
//      3 and 7 days); each time the customer gets a text/email with a link to update their card and
//      the office gets an alert.
//   4. The office gets a summary email.
// Nothing happens until the owner turns it on, so it can't double-bill while another system bills.
import { getSettings, setSetting, tx } from './db.js';
import { HttpError, create, round2, todayLocal, addDays, nowLocal } from './resources.js';
import { audit } from './security.js';
import { raiseAlert } from './alerts.js';
import { sendEmail, sendSms, queue, appUrl } from './notify.js';
import { render } from './templates.js';
import { chargeSaved, payLink, stripeConfig } from './payments.js';
import { BILLING_FREQ, G } from '../public/js/schema.js';
import { autoApplyIfOn } from './credits.js';

export const monthsOf = ch => BILLING_FREQ[ch.frequency]?.months || 1;
const monthLabel = p => new Date(`${p}-15T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const addMonths = (p, n) => { const d = new Date(Date.UTC(+p.slice(0, 4), +p.slice(5, 7) - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const money = v => `$${Number(v || 0).toFixed(2)}`;

/** Is this charge billed in this month? */
export function chargeDue(ch, period) {
  const start = /^\d{4}-\d{2}$/.test(ch.start_month || '') ? ch.start_month : period;
  const diff = (+period.slice(0, 4) - +start.slice(0, 4)) * 12 + +period.slice(5, 7) - +start.slice(5, 7);
  return diff >= 0 && diff % monthsOf(ch) === 0;
}
export function lineFor(ch, period) {
  const n = monthsOf(ch);
  if (n === 1) return { description: `${ch.description} — ${monthLabel(period)}`, unit_price: ch.amount };
  return { description: `${ch.description} — ${monthLabel(period)} to ${monthLabel(addMonths(period, n - 1))} (${n} months × $${Number(ch.amount).toFixed(2)})`, unit_price: round2(ch.amount * n) };
}

/** Customers with charges due in `period` and no monthly invoice for it yet. */
export function billingPlan(db, period) {
  const customers = db.prepare(`SELECT c.* FROM customers c WHERE c.status = 'active'
    AND EXISTS (SELECT 1 FROM recurring_charges rc WHERE rc.customer_id = c.id AND rc.active = 1)
    AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id AND i.kind = 'monthly' AND i.period = ? AND i.status <> 'void')
    ORDER BY c.name`).all(period);
  const charges = db.prepare('SELECT * FROM recurring_charges WHERE customer_id = ? AND active = 1 ORDER BY id');
  return customers.map(c => ({ customer: c, charges: charges.all(c.id).filter(ch => chargeDue(ch, period)) })).filter(x => x.charges.length);
}

export function createMonthlyInvoice(db, customer, charges, period, { issue = todayLocal(), due, status = 'sent', user }) {
  const inv = create(db, 'invoices', { customer_id: customer.id, kind: 'monthly', period, issue_date: issue, due_date: due, status }, user);
  for (const ch of charges) create(db, 'invoice_items', { invoice_id: inv.id, ...lineFor(ch, period), qty: 1, taxable: ch.taxable }, user);
  return db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id);
}

// ------------------------------------------------------------------ automatic run
const SYSTEM = { id: null, name: 'Automatic billing', role: 'owner' };
const balanceOf = (db, invId) => {
  const i = db.prepare('SELECT total, credited FROM invoices WHERE id = ?').get(invId);
  return round2((i?.total || 0) - (i?.credited || 0) - (db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE invoice_id = ?').get(invId).s));
};
export const retryDays = s => String(s.autopay_retry_days ?? '3,7').split(',').map(x => parseInt(x, 10)).filter(n => n > 0).sort((a, b) => a - b);

/** What today's run would do (and, unless dryRun, does it). */
export function invoicesToCreate(db, today = todayLocal()) {
  const s = getSettings(db);
  const def = Math.max(0, Number(s.bill_days_ahead ?? 10) || 0);
  const out = [];
  const thisMonth = today.slice(0, 7);
  for (let k = 0; k <= 2; k++) { // invoices can be made up to ~60 days ahead
    const period = addMonths(thisMonth, k);
    const first = `${period}-01`;
    for (const { customer, charges } of billingPlan(db, period)) {
      const lead = Math.max(...charges.map(ch => (ch.days_in_advance == null || ch.days_in_advance === '' ? def : Math.max(0, Number(ch.days_in_advance)))));
      if (addDays(first, -lead) > today) continue; // not yet
      out.push({ customer, charges, period, due: first > today ? first : today,
        total: round2(charges.reduce((t, ch) => t + lineFor(ch, period).unit_price, 0)) });
    }
  }
  return out;
}
export function autopayDue(db, today = todayLocal()) {
  const s = getSettings(db);
  const retries = retryDays(s);
  const rows = db.prepare(`SELECT i.*, c.name AS customer, c.email, c.phone FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE c.autopay = 1 AND i.status IN ('sent','partial') AND i.due_date <= ? ORDER BY i.due_date, i.id`).all(today);
  const out = [];
  for (const i of rows) {
    const bal = balanceOf(db, i.id);
    if (!(bal > 0)) continue;
    const tries = db.prepare('SELECT * FROM autopay_attempts WHERE invoice_id = ? ORDER BY id').all(i.id);
    if (tries.some(t => t.result === 'processing' && t.attempted_at.slice(0, 10) >= addDays(today, -10))) continue; // bank payment clearing
    const failed = tries.filter(t => t.result === 'failed');
    if (failed.length > retries.length) continue; // gave up; the office takes it from here
    if (failed.length && addDays(failed[0].attempted_at.slice(0, 10), retries[failed.length - 1]) > today) continue; // next retry not due
    if (tries.some(t => t.attempted_at.slice(0, 10) === today)) continue;
    out.push({ ...i, balance: bal, attempt: failed.length + 1, last_try: failed.length === retries.length });
  }
  return out;
}

function deliver(db, inv, customer) {
  const how = customer.invoice_delivery || 'email';
  if (how === 'mail' || !customer.email) return 'mail';
  const link = stripeConfig(db).ok ? payLink(db, inv.id) : `${appUrl(db)}/portal#/billing`;
  const vars = { customer: customer.contact_name || customer.name, invoice_number: inv.number, amount: money(balanceOf(db, inv.id)), due_date: inv.due_date, link, office_id: customer.office_id };
  const msg = render(db, customer.autopay ? 'invoice_autopay' : 'invoice', vars);
  queue(() => sendEmail(db, { to: customer.email, subject: msg.subject, text: msg.text, related: { type: 'invoice', id: inv.id }, customerId: customer.id }));
  return how === 'email and mail' ? 'email + mail' : 'email';
}

export async function runAutoBilling(db, { today = todayLocal(), force = false, dryRun = false } = {}) {
  const s = getSettings(db);
  if (s.auto_billing !== '1' && !force) return { skipped: 'Automatic billing is off' };
  const create_ = invoicesToCreate(db, today);
  const charge = autopayDue(db, today);
  if (dryRun) {
    return { today, invoices: create_.map(x => ({ customer_id: x.customer.id, customer: x.customer.name, period: x.period, due: x.due, total: x.total, autopay: !!x.customer.autopay, delivery: x.customer.invoice_delivery || 'email', email: x.customer.email || null })),
      charges: charge.map(i => ({ invoice_id: i.id, number: i.number, customer: i.customer, balance: i.balance, attempt: i.attempt, due_date: i.due_date })) };
  }
  const report = { today, created: [], mail: [], paid: [], processing: [], declined: [], gave_up: [] };
  // 1–2. Create and send invoices
  for (const x of create_) {
    let inv = tx(db, () => createMonthlyInvoice(db, x.customer, x.charges, x.period, { issue: today, due: x.due, user: SYSTEM }));
    // Credit on the account is used first, so autopay only charges what's left.
    if (autoApplyIfOn(db, x.customer.id, SYSTEM).length) inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id);
    const via = deliver(db, inv, x.customer);
    report.created.push({ id: inv.id, number: inv.number, customer: x.customer.name, total: inv.total, via });
    if (via === 'mail' || via === 'email + mail') report.mail.push(inv.number);
  }
  // 3. Autopay (fresh list: invoices due today that were just created are included)
  const retries = retryDays(s);
  for (const i of autopayDue(db, today)) {
    const at = today === todayLocal() ? nowLocal() : `${today}T12:00`;
    try {
      const r = await chargeSaved(db, i.id, SYSTEM);
      db.prepare('INSERT INTO autopay_attempts (invoice_id, attempted_at, result, detail) VALUES (?,?,?,?)').run(i.id, at, r.status === 'paid' ? 'paid' : 'processing', r.message || null);
      (r.status === 'paid' ? report.paid : report.processing).push({ number: i.number, customer: i.customer, amount: i.balance });
    } catch (e) {
      db.prepare('INSERT INTO autopay_attempts (invoice_id, attempted_at, result, detail) VALUES (?,?,?,?)').run(i.id, at, 'failed', e.message);
      audit(db, SYSTEM, 'autopay failed', 'invoices', i.id, e.message);
      const last = i.attempt > retries.length;
      (last ? report.gave_up : report.declined).push({ number: i.number, customer: i.customer, amount: i.balance, reason: e.message });
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(i.customer_id);
      const firstFail = db.prepare("SELECT MIN(attempted_at) AS m FROM autopay_attempts WHERE invoice_id = ? AND result = 'failed'").get(i.id).m.slice(0, 10);
      const next = last ? '' : `We'll try again on ${new Date(`${addDays(firstFail, retries[i.attempt - 1])}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.`;
      const msg = render(db, 'autopay_failed', { customer: cust.contact_name || cust.name, invoice_number: i.number, amount: money(i.balance), reason: e.message.replace(/\.$/, ''),
        link: `${appUrl(db)}/portal#/payment-methods`, retry: next });
      if (cust.email) queue(() => sendEmail(db, { to: cust.email, subject: msg.subject, text: msg.text, related: { type: 'invoice', id: i.id }, customerId: cust.id }));
      if (cust.phone && cust.notify_sms) queue(() => sendSms(db, { to: cust.phone, body: msg.sms, related: { type: 'invoice', id: i.id }, customerId: cust.id }));
      raiseAlert(db, { kind: 'autopay', severity: last ? 'warn' : 'info', roles: 'owner,admin,accounting', link: `#/invoices/${i.id}`, dedupeHours: 20,
        title: `${last ? 'Autopay gave up' : 'Autopay declined'}: ${i.customer} — ${money(i.balance)}`, body: `Invoice #${i.number}: ${e.message}${last ? '\nAll retries used. Call the customer.' : `\n${next}`}` });
    }
  }
  // 4. Summary for the office
  const sum = (a, k = 'amount') => money(a.reduce((t, x) => t + (x[k] || 0), 0));
  const lines = [
    `Automatic billing — ${today}`, '',
    `Invoices created: ${report.created.length} (${sum(report.created, 'total')})`,
    report.mail.length ? `  To print and mail: ${report.mail.length} (Reports → Invoices to print & mail)` : '',
    `Autopay collected: ${report.paid.length} (${sum(report.paid)})`,
    report.processing.length ? `Bank payments started (clear in 3–5 days): ${report.processing.length} (${sum(report.processing)})` : '',
    `Declined: ${report.declined.length + report.gave_up.length} (${sum([...report.declined, ...report.gave_up])})`,
    ...[...report.declined, ...report.gave_up].map(d => `  • ${d.customer} #${d.number} ${money(d.amount)}: ${d.reason}`),
    report.gave_up.length ? `\nAll retries used for ${report.gave_up.length}: please call them.` : '',
    '', `${appUrl(db)}/#/invoices`,
  ].filter(x => x !== '');
  const busy = report.created.length || report.paid.length || report.processing.length || report.declined.length || report.gave_up.length;
  if (busy && s.company_email) queue(() => sendEmail(db, { to: s.company_email, subject: `Billing: ${report.created.length} invoices, ${sum(report.paid)} collected${report.declined.length + report.gave_up.length ? `, ${report.declined.length + report.gave_up.length} declined` : ''}`, text: lines.join('\n') }));
  if (busy) audit(db, SYSTEM, 'automatic billing', 'invoices', null, `${report.created.length} invoices, ${report.paid.length} paid, ${report.declined.length + report.gave_up.length} declined`);
  return report;
}

/** Once a day, after the billing hour, while it's turned on. */
export function scheduleAutoBilling(db) {
  const tick = async () => {
    try {
      const s = getSettings(db);
      if (s.auto_billing !== '1') return;
      const today = todayLocal();
      if (s.autobill_last_run === today || new Date().getHours() < (Number(s.bill_hour) || 7)) return;
      setSetting(db, 'autobill_last_run', today); // claim today first: never runs twice
      await runAutoBilling(db, { today });
    } catch (e) { console.error('automatic billing', e); }
  };
  setTimeout(tick, 60e3).unref?.();
  setInterval(tick, 15 * 60e3).unref?.();
}

export function registerAutoBillingRoutes(r) {
  r('GET', '/api/billing/auto/preview', G.billing, ({ db }) => runAutoBilling(db, { force: true, dryRun: true }));
  r('POST', '/api/billing/auto/run', G.manage, async ({ db, user }) => {
    if (getSettings(db).auto_billing !== '1') throw new HttpError(400, 'Turn automatic billing on first (or use Run monthly billing on the Invoices page).');
    audit(db, user, 'run automatic billing now', 'invoices', null, null);
    setSetting(db, 'autobill_last_run', todayLocal());
    return runAutoBilling(db, {});
  });
  r('GET', '/api/billing/auto/history', G.billing, ({ db }) => db.prepare(`SELECT a.*, i.number, c.name AS customer FROM autopay_attempts a JOIN invoices i ON i.id = a.invoice_id JOIN customers c ON c.id = i.customer_id ORDER BY a.id DESC LIMIT 200`).all());
}
