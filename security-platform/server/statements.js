// Customer statements: one page per customer for a period, with the balance brought forward, every
// invoice, payment, credit and write-off in date order with a running balance, the balance now,
// what's past due (by age) and any unused credit. As a PDF, emailed with a pay link, or printed
// for customers who get mail.
//
// Automatic statements (Settings → Payments → Statements, off until turned on): on the statement
// day each month, last month's statement goes to every customer who owes at least the minimum.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { getSettings, tx } from './db.js';
import { HttpError, round2, todayLocal, addDays, assertCustomerVisible } from './resources.js';
import { audit } from './security.js';
import { sendEmail, queue, appUrl } from './notify.js';
import { render } from './templates.js';
import { invoiceBalance, availableCredit } from './credits.js';
import { imagePath } from './media.js';
import { sendPdf } from './proposalpdf.js';
import { PAYMENT_METHODS, G } from '../public/js/schema.js';

const SYSTEM = { id: null, name: 'Automatic statements', role: 'owner' };
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const money = n => `${n < 0 ? '-' : ''}$${Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
/** First and last day of the month before `today`. */
export function lastMonth(today = todayLocal()) {
  const first = `${today.slice(0, 7)}-01`;
  const end = addDays(first, -1);
  return { from: `${end.slice(0, 7)}-01`, to: end };
}

/** Everything on a customer's account for a period. */
export function statementData(db, customerId, from, to) {
  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(customerId));
  if (!cust) throw new HttpError(404, 'Customer not found');
  if (!isDate(from) || !isDate(to) || from > to) throw new HttpError(400, 'Choose a date range');
  const one = (sql, ...a) => Number(db.prepare(sql).get(...a).s) || 0;
  const LIVE = "i.status NOT IN ('draft','void')";
  const opening = round2(
    one(`SELECT COALESCE(SUM(i.total),0) AS s FROM invoices i WHERE i.customer_id = ? AND ${LIVE} AND i.issue_date < ?`, cust.id, from)
    - one(`SELECT COALESCE(SUM(p.amount),0) AS s FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE p.customer_id = ? AND ${LIVE} AND p.date < ?`, cust.id, from)
    - one('SELECT COALESCE(SUM(amount),0) AS s FROM credit_memos WHERE customer_id = ? AND voided_at IS NULL AND date < ?', cust.id, from));
  const lines = [];
  for (const i of db.prepare(`SELECT i.* FROM invoices i WHERE i.customer_id = ? AND ${LIVE} AND i.issue_date BETWEEN ? AND ? ORDER BY i.issue_date, i.id`).all(cust.id, from, to)) {
    lines.push({ date: i.issue_date, order: 0, type: 'invoice', ref: `Invoice #${i.number}`, detail: `${i.kind === 'monthly' && i.period ? `Monthly service ${i.period}` : i.kind[0].toUpperCase() + i.kind.slice(1)}${i.due_date ? ` · due ${fmt(i.due_date)}` : ''}`, charge: round2(i.total), credit: 0 });
  }
  for (const p of db.prepare(`SELECT p.*, i.number FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE p.customer_id = ? AND ${LIVE} AND p.date BETWEEN ? AND ? ORDER BY p.date, p.id`).all(cust.id, from, to)) {
    lines.push({ date: p.date, order: 1, type: 'payment', ref: `Payment${p.reference ? ` #${p.reference}` : ''}`, detail: `${PAYMENT_METHODS[p.method] || p.method} · invoice #${p.number}`, charge: 0, credit: round2(p.amount) });
  }
  for (const m of db.prepare('SELECT * FROM credit_memos WHERE customer_id = ? AND voided_at IS NULL AND date BETWEEN ? AND ? ORDER BY date, id').all(cust.id, from, to)) {
    lines.push({ date: m.date, order: 2, type: m.kind, ref: `${m.kind === 'write_off' ? 'Write-off' : 'Credit'} ${m.number}`, detail: m.reason, charge: 0, credit: round2(m.amount) });
  }
  lines.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  let run = opening;
  for (const l of lines) { run = round2(run + l.charge - l.credit); l.balance = run; }
  const invoiced = round2(lines.reduce((t, l) => t + l.charge, 0));
  const paid = round2(lines.filter(l => l.type === 'payment').reduce((t, l) => t + l.credit, 0));
  const credited = round2(lines.filter(l => l.type !== 'payment').reduce((t, l) => t + l.credit, 0));
  const closing = round2(opening + invoiced - paid - credited);
  // What's open now (invoices issued up to the end of the period), aged from the due date.
  const aging = { current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 };
  const open = db.prepare(`SELECT i.* FROM invoices i WHERE i.customer_id = ? AND i.status IN ('sent','partial') AND i.issue_date <= ? ORDER BY COALESCE(i.due_date, i.issue_date), i.id`).all(cust.id, to)
    .map(i => ({ id: i.id, number: i.number, issue_date: i.issue_date, due_date: i.due_date, total: i.total, balance: invoiceBalance(db, i) })).filter(i => i.balance > 0);
  for (const i of open) {
    const late = daysBetween(i.due_date || i.issue_date, to);
    i.days_late = Math.max(0, late);
    const k = late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'd90plus';
    aging[k] = round2(aging[k] + i.balance);
  }
  const pastDue = round2(aging.d30 + aging.d60 + aging.d90 + aging.d90plus);
  const s = getSettings(db);
  const office = cust.office_id ? db.prepare('SELECT * FROM offices WHERE id = ?').get(cust.office_id) : null;
  return {
    customer: { id: cust.id, name: cust.name, contact_name: cust.contact_name, email: cust.email, billing_address: cust.billing_address, city: cust.city, state: cust.state, zip: cust.zip, account_number: cust.account_number, invoice_delivery: cust.invoice_delivery },
    company: { name: s.company_name, address: s.company_address, phone: office?.phone || s.company_phone, email: s.company_email, footer: s.invoice_footer },
    from, to, opening, invoiced, paid, credited, closing, lines, open, aging, past_due: pastDue,
    credit_available: availableCredit(db, cust.id), message: (s.statement_message || '').trim(),
  };
}

/** Save a statement (so it can be re-opened, and the customer's link keeps working). */
export function createStatement(db, customerId, from, to, user, { auto = false } = {}) {
  const d = statementData(db, customerId, from, to);
  const token = crypto.randomBytes(18).toString('base64url');
  const id = Number(db.prepare(`INSERT INTO customer_statements (customer_id, date_from, date_to, opening, invoiced, paid, credited, closing, past_due, token, auto, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(d.customer.id, from, to, d.opening, d.invoiced, d.paid, d.credited, d.closing, d.past_due, token, auto ? 1 : 0, user?.name ?? null).lastInsertRowid);
  audit(db, user, 'statement', 'customers', d.customer.id, `${from} to ${to}: ${money(d.closing)}`);
  return { id, token, ...d };
}

export const statementLink = (db, token) => `${appUrl(db)}/api/public/statement/${token}`;

// ------------------------------------------------------------------ PDF
export async function buildStatementPdf(db, d) {
  const W = 612, H = 792, M = 48;
  const INK = rgb(0.09, 0.11, 0.16), MUTED = rgb(0.42, 0.45, 0.5), LINE = rgb(0.85, 0.87, 0.9), BAD = rgb(0.75, 0.15, 0.15), SHADE = rgb(0.96, 0.97, 0.98);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Statement — ${d.customer.name} — ${d.from} to ${d.to}`);
  pdf.setAuthor(d.company.name || '');
  pdf.setCreator('Covenant Systems');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ok = new Map();
  const clean = s => [...String(s ?? '').replace(/[\r\t]/g, ' ').replace(/[‐-—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')].map(ch => {
    if (ch === '\n') return ' ';
    if (!ok.has(ch)) { try { font.widthOfTextAtSize(ch, 10); ok.set(ch, true); } catch { ok.set(ch, false); } }
    return ok.get(ch) ? ch : '';
  }).join('');
  let page, y;
  const pages = [];
  const newPage = () => { page = pdf.addPage([W, H]); pages.push(page); y = H - M; };
  const text = (s, x, yy, { size = 9.5, f = font, color = INK } = {}) => page.drawText(clean(s), { x, y: yy, size, font: f, color });
  const right = (s, x, yy, o = {}) => text(s, x - (o.f || font).widthOfTextAtSize(clean(s), o.size || 9.5), yy, o);
  const fit = (s, maxW, size = 9.5, f = font) => {
    const full = clean(s);
    if (f.widthOfTextAtSize(full, size) <= maxW) return full;
    let t = full;
    while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, size) > maxW) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };
  newPage();
  // Header: logo + company, statement box
  const s = getSettings(db);
  let hx = M;
  if (s.logo_key) {
    try {
      const buf = fs.readFileSync(imagePath('branding', s.logo_key));
      const img = buf[0] === 0x89 ? await pdf.embedPng(buf) : buf[0] === 0xff ? await pdf.embedJpg(buf) : null;
      if (img) { const sc = Math.min(44 / img.height, 130 / img.width); page.drawImage(img, { x: M, y: y - img.height * sc, width: img.width * sc, height: img.height * sc }); hx = M + img.width * sc + 12; }
    } catch { /* no logo */ }
  }
  text(d.company.name || '', hx, y - 14, { size: 14, f: bold });
  let cy = y - 28;
  for (const l of String(d.company.address || '').split('\n').filter(Boolean).slice(0, 3)) { text(l, hx, cy, { size: 8.5, color: MUTED }); cy -= 11; }
  const contact = [d.company.phone, d.company.email].filter(Boolean).join('  ·  ');
  if (contact) { text(contact, hx, cy, { size: 8.5, color: MUTED }); cy -= 11; }
  right('STATEMENT', W - M, y - 14, { size: 16, f: bold });
  right(`${fmt(d.from)} - ${fmt(d.to)}`, W - M, y - 30, { size: 9, color: MUTED });
  y = Math.min(cy, y - 52) - 16;
  // Bill to + summary box
  const addr = [d.customer.billing_address, [d.customer.city, d.customer.state].filter(Boolean).join(', ') + (d.customer.zip ? ` ${d.customer.zip}` : '')].filter(x => x && x.trim());
  text('BILL TO', M, y, { size: 7.5, f: bold, color: MUTED });
  text(d.customer.name, M, y - 14, { size: 11, f: bold });
  let by = y - 27;
  if (d.customer.contact_name && d.customer.contact_name !== d.customer.name) { text(`Attn: ${d.customer.contact_name}`, M, by); by -= 12; }
  for (const l of addr) { text(l, M, by); by -= 12; }
  if (d.customer.account_number) { text(`Account ${d.customer.account_number}`, M, by, { color: MUTED, size: 8.5 }); by -= 12; }
  const bx = W - M - 220, bw = 220;
  page.drawRectangle({ x: bx, y: y - 78, width: bw, height: 86, color: SHADE, borderColor: LINE, borderWidth: 0.6 });
  const row = (label, val, yy, o = {}) => { text(label, bx + 10, yy, { size: 9, color: o.color || INK, f: o.f }); right(val, bx + bw - 10, yy, { size: 9, color: o.color || INK, f: o.f }); };
  row('Balance forward', money(d.opening), y - 8);
  row('New charges', money(d.invoiced), y - 21);
  row('Payments', `-${money(d.paid)}`, y - 34);
  if (d.credited) row('Credits & write-offs', `-${money(d.credited)}`, y - 47);
  page.drawLine({ start: { x: bx + 10, y: y - 55 }, end: { x: bx + bw - 10, y: y - 55 }, thickness: 0.6, color: LINE });
  row('Balance due', money(d.closing), y - 70, { f: bold });
  y = Math.min(by, y - 92) - 14;
  if (d.past_due > 0) { text(`${money(d.past_due)} of this is past due. Please pay it as soon as you can.`, M, y, { f: bold, color: BAD }); y -= 16; }
  if (d.credit_available > 0) { text(`You have ${money(d.credit_available)} of unused credit; it will be used on your next invoice.`, M, y, { color: MUTED }); y -= 16; }
  if (d.message) { text(fit(d.message, W - 2 * M), M, y, { color: MUTED }); y -= 16; }
  // Activity table
  const cols = { date: M, ref: M + 70, detail: M + 170, charge: W - M - 150, credit: W - M - 75, bal: W - M };
  const head = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 18, color: SHADE });
    text('Date', cols.date + 4, y, { size: 8, f: bold, color: MUTED }); text('Reference', cols.ref, y, { size: 8, f: bold, color: MUTED }); text('Description', cols.detail, y, { size: 8, f: bold, color: MUTED });
    right('Charges', cols.charge, y, { size: 8, f: bold, color: MUTED }); right('Credits', cols.credit, y, { size: 8, f: bold, color: MUTED }); right('Balance', cols.bal - 4, y, { size: 8, f: bold, color: MUTED });
    y -= 20;
  };
  y -= 6; head();
  const line = (date, ref, detail, charge, credit, bal, o = {}) => {
    if (y < M + 60) { newPage(); head(); }
    text(date, cols.date + 4, y, o); text(fit(ref, 96, 9.5, o.f || font), cols.ref, y, o); text(fit(detail, cols.charge - 60 - cols.detail), cols.detail, y, { ...o, color: o.color || MUTED });
    if (charge) right(money(charge), cols.charge, y, o);
    if (credit) right(`-${money(credit)}`, cols.credit, y, o);
    right(money(bal), cols.bal - 4, y, o);
    y -= 14; page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.3, color: LINE });
  };
  line(fmt(d.from), 'Balance forward', '', 0, 0, d.opening, { f: bold });
  for (const l of d.lines) line(fmt(l.date), l.ref, l.detail, l.charge, l.credit, l.balance);
  if (!d.lines.length) { text('No activity in this period.', cols.ref, y, { color: MUTED }); y -= 14; }
  line(fmt(d.to), 'Balance due', '', 0, 0, d.closing, { f: bold });
  // Open invoices and aging
  if (d.open.length) {
    y -= 14;
    if (y < M + 120) newPage();
    text('OPEN INVOICES', M, y, { size: 7.5, f: bold, color: MUTED }); y -= 14;
    for (const i of d.open.slice(0, 30)) {
      if (y < M + 70) newPage();
      text(`#${i.number}`, M + 4, y); text(`Issued ${fmt(i.issue_date)}`, M + 70, y, { color: MUTED }); text(i.due_date ? `Due ${fmt(i.due_date)}` : '', M + 190, y, { color: i.days_late ? BAD : MUTED });
      if (i.days_late) text(`${i.days_late} days past due`, M + 300, y, { color: BAD, size: 8.5 });
      right(money(i.balance), W - M - 4, y); y -= 13;
    }
    if (d.open.length > 30) { text(`…and ${d.open.length - 30} more`, M + 4, y, { color: MUTED }); y -= 13; }
    y -= 8;
    const buckets = [['Current', d.aging.current], ['1-30 days', d.aging.d30], ['31-60 days', d.aging.d60], ['61-90 days', d.aging.d90], ['Over 90', d.aging.d90plus]];
    const bwid = (W - 2 * M) / 5;
    buckets.forEach(([l, v], k) => {
      const x = M + k * bwid;
      page.drawRectangle({ x: x + 2, y: y - 26, width: bwid - 4, height: 32, color: SHADE });
      text(l, x + 8, y - 4, { size: 7.5, color: MUTED });
      text(money(v), x + 8, y - 18, { size: 10, f: bold, color: k > 0 && v > 0 ? BAD : INK });
    });
    y -= 40;
  }
  const pay = `Pay online: ${appUrl(db) ? `${appUrl(db)}/portal` : 'your customer portal'}${d.company.phone ? `  ·  Questions? Call ${d.company.phone}` : ''}`;
  pages.forEach((pg, k) => {
    pg.drawText(clean(pay), { x: M, y: 30, size: 8, font, color: MUTED });
    const n = `Page ${k + 1} of ${pages.length}`;
    pg.drawText(n, { x: W - M - font.widthOfTextAtSize(n, 8), y: 30, size: 8, font, color: MUTED });
  });
  return Buffer.from(await pdf.save());
}
export const statementFileName = d => `Statement-${d.customer.name}-${d.to}.pdf`.replace(/[^A-Za-z0-9._-]+/g, '-');

/** Email a saved statement (PDF attached, plus a link to view and pay). */
export async function emailStatement(db, st, { to, user } = {}) {
  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(st.customer.id);
  const addr = String(to || cust.email || '').trim();
  if (!addr) throw new HttpError(400, 'This customer has no email address. Print the statement and mail it.');
  const d = statementData(db, cust.id, st.from, st.to);
  const pdf = await buildStatementPdf(db, d);
  const msg = render(db, 'statement', { customer: cust.contact_name || cust.name, amount: money(d.closing), past_due: d.past_due > 0 ? `${money(d.past_due)} of it is past due. ` : '',
    period: `${fmt(st.from)} to ${fmt(st.to)}`, link: statementLink(db, st.token), pay_link: `${appUrl(db)}/portal#/billing`, office_id: cust.office_id });
  queue(() => sendEmail(db, { to: addr, subject: msg.subject, text: msg.text, attachments: [{ filename: statementFileName(d), content: pdf, contentType: 'application/pdf' }], customerId: cust.id, sentBy: user?.name }));
  db.prepare("UPDATE customer_statements SET sent_at = datetime('now','localtime'), sent_to = ? WHERE id = ?").run(addr, st.id);
  return { sent_to: addr };
}

// ------------------------------------------------------------------ automatic monthly statements
/** Customers who get last month's statement today. */
export function statementsDue(db, today = todayLocal()) {
  const s = getSettings(db);
  const day = Math.min(28, Math.max(1, parseInt(s.statement_day, 10) || 1));
  if (Number(today.slice(8, 10)) !== day) return { period: null, customers: [] };
  const { from, to } = lastMonth(today);
  const min = Math.max(0, Number(s.statement_min_balance) || 0);
  const already = new Set(db.prepare('SELECT customer_id FROM customer_statements WHERE auto = 1 AND date_from = ? AND date_to = ?').all(from, to).map(r => r.customer_id));
  const ids = db.prepare(`SELECT DISTINCT customer_id AS id FROM invoices WHERE status IN ('sent','partial') UNION SELECT DISTINCT customer_id FROM credit_memos WHERE voided_at IS NULL`).all().map(r => r.id);
  const out = [];
  for (const id of ids) {
    if (already.has(id)) continue;
    const d = statementData(db, id, from, to);
    if (d.closing >= min && d.closing > 0) out.push({ customer_id: id, name: d.customer.name, email: d.customer.email, delivery: d.customer.invoice_delivery || 'email', balance: d.closing, past_due: d.past_due });
  }
  return { period: { from, to }, customers: out.sort((a, b) => a.name.localeCompare(b.name)) };
}

export async function runAutoStatements(db, { today = todayLocal() } = {}) {
  const due = statementsDue(db, today);
  const out = { period: due.period, sent: [], mail: [] };
  for (const c of due.customers) {
    const st = tx(db, () => createStatement(db, c.customer_id, due.period.from, due.period.to, SYSTEM, { auto: true }));
    if (c.email && c.delivery !== 'mail') { try { await emailStatement(db, st, {}); out.sent.push(c.name); } catch (e) { console.error('statement', c.name, e.message); } }
    if (!c.email || c.delivery !== 'email') out.mail.push(c.name);
  }
  return out;
}

export function registerCustomerStatementRoutes(r) {
  const BILLING = G.billing;
  const range = q => {
    const lm = lastMonth();
    return { from: isDate(q.from) ? q.from : lm.from, to: isDate(q.to) ? q.to : lm.to };
  };
  // Preview without saving.
  r('GET', '/api/customers/:id/statement', BILLING, ({ db, params, query, user }) => {
    assertCustomerVisible(db, user, Number(params.id));
    const { from, to } = range(query);
    return statementData(db, Number(params.id), from, to);
  });
  r('GET', '/api/customers/:id/statement/pdf', BILLING, async ({ db, params, query, user, res }) => {
    assertCustomerVisible(db, user, Number(params.id));
    const { from, to } = range(query);
    const d = statementData(db, Number(params.id), from, to);
    sendPdf(res, await buildStatementPdf(db, d), statementFileName(d), { download: query.download === '1' });
  });
  // Save, and email unless told not to.
  r('POST', '/api/customers/:id/statement', BILLING, async ({ db, params, body, user }) => {
    assertCustomerVisible(db, user, Number(params.id));
    const { from, to } = range(body);
    const st = tx(db, () => createStatement(db, Number(params.id), from, to, user));
    const out = { id: st.id, closing: st.closing };
    if (body.send !== false) Object.assign(out, await emailStatement(db, st, { to: body.email, user }));
    return out;
  });
  r('GET', '/api/statements', BILLING, ({ db, query }) => {
    const from = isDate(query.from) ? query.from : addDays(todayLocal(), -120), to = isDate(query.to) ? query.to : todayLocal();
    return db.prepare(`SELECT s.id, s.customer_id, c.name AS customer, c.email, c.invoice_delivery, s.date_from, s.date_to, s.opening, s.invoiced, s.paid, s.credited, s.closing, s.past_due,
        s.auto, s.sent_at, s.sent_to, s.created_by, s.created_at FROM customer_statements s JOIN customers c ON c.id = s.customer_id
      WHERE substr(s.created_at,1,10) BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 2000`).all(from, to);
  });
  r('GET', '/api/statements/due', BILLING, ({ db, query }) => {
    // Who would get one for a period: customers who owe at least the minimum at the end of it.
    const { from, to } = range(query);
    const min = Math.max(0, Number(getSettings(db).statement_min_balance) || 0);
    const ids = db.prepare(`SELECT DISTINCT customer_id AS id FROM invoices WHERE status IN ('sent','partial') UNION SELECT DISTINCT customer_id FROM credit_memos WHERE voided_at IS NULL`).all().map(x => x.id);
    return { from, to, min, customers: ids.map(id => statementData(db, id, from, to)).filter(d => d.closing >= min && d.closing > 0)
      .map(d => ({ customer_id: d.customer.id, name: d.customer.name, email: d.customer.email, delivery: d.customer.invoice_delivery || 'email', balance: d.closing, past_due: d.past_due }))
      .sort((a, b) => a.name.localeCompare(b.name)) };
  });
  // Send statements to many customers at once (the Statements page).
  r('POST', '/api/statements/send', BILLING, async ({ db, body, user }) => {
    const { from, to } = range(body);
    const ids = (Array.isArray(body.customer_ids) ? body.customer_ids : []).map(Number).filter(Boolean).slice(0, 2000);
    const out = { sent: 0, mail: [], errors: [] };
    for (const id of ids) {
      const st = tx(db, () => createStatement(db, id, from, to, user));
      const c = db.prepare('SELECT name, email, invoice_delivery FROM customers WHERE id = ?').get(id);
      if (c.email && c.invoice_delivery !== 'mail') { try { await emailStatement(db, st, { user }); out.sent++; } catch (e) { out.errors.push(`${c.name}: ${e.message}`); } }
      if (!c.email || c.invoice_delivery !== 'email') out.mail.push({ id: st.id, name: c.name });
    }
    audit(db, user, 'send statements', 'customers', null, `${from} to ${to}: ${out.sent} emailed, ${out.mail.length} to mail`);
    return out;
  });
  r('GET', '/api/statements/:id/pdf', BILLING, async ({ db, params, user, res, query }) => {
    const st = db.prepare('SELECT * FROM customer_statements WHERE id = ?').get(Number(params.id));
    if (!st) throw new HttpError(404, 'Not found');
    assertCustomerVisible(db, user, st.customer_id);
    const d = statementData(db, st.customer_id, st.date_from, st.date_to);
    sendPdf(res, await buildStatementPdf(db, d), statementFileName(d), { download: query.download === '1' });
  });
  r('POST', '/api/statements/:id/email', BILLING, async ({ db, params, body, user }) => {
    const st = db.prepare('SELECT * FROM customer_statements WHERE id = ?').get(Number(params.id));
    if (!st) throw new HttpError(404, 'Not found');
    assertCustomerVisible(db, user, st.customer_id);
    return emailStatement(db, { id: st.id, token: st.token, from: st.date_from, to: st.date_to, customer: { id: st.customer_id } }, { to: body.email, user });
  });
  // The customer's link (in the email): the statement as a PDF, current as of today.
  r('GET', '/api/public/statement/:token', null, async ({ db, params, res }) => {
    const st = db.prepare('SELECT * FROM customer_statements WHERE token = ?').get(String(params.token));
    if (!st) throw new HttpError(404, 'This statement link is not valid.');
    const d = statementData(db, st.customer_id, st.date_from, st.date_to);
    sendPdf(res, await buildStatementPdf(db, d), statementFileName(d));
  });
}
