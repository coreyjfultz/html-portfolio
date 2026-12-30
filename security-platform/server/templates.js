// Message templates: the wording of every email and text sent to customers, editable by the
// owner/administrators under Settings → Messages. Words in {braces} are filled in when the message
// goes out ({customer}, {date}, {link}…). Reset puts the original wording back.
//
// Saved replies (message_snippets) are ready-made texts and emails the office picks from when
// writing to a customer from the Communications tab.
import { getSettings, DEFAULT_TEMPLATES } from './db.js';
import { HttpError, nowLocal } from './resources.js';
import { audit } from './security.js';
import { G } from '../public/js/schema.js';

const SIGN = '\n\nThank you,\n{company}';
// key → { group, label, when, vars, subject, email, sms (null = no text version), legacy settings keys }
export const MESSAGES = {
  appointment: {
    group: 'Appointments', label: 'Appointment confirmed or changed', when: 'A job is booked or moved (Settings → Texts & email → Confirm appointments).',
    vars: ['customer', 'type', 'date', 'time', 'tech', 'address', 'call_number', 'heading', 'company', 'company_phone'],
    subject: '{heading}: {type} on {date}', email: DEFAULT_TEMPLATES.tpl_scheduled_email, sms: DEFAULT_TEMPLATES.tpl_scheduled_sms,
    legacy: { email: 'tpl_scheduled_email', sms: 'tpl_scheduled_sms' },
  },
  on_my_way: {
    group: 'Appointments', label: 'Technician on the way', when: 'The technician taps “On my way”.',
    vars: ['customer', 'tech', 'eta', 'address', 'type', 'call_number', 'company', 'company_phone'],
    subject: '{tech} is on the way', email: DEFAULT_TEMPLATES.tpl_onway_email, sms: DEFAULT_TEMPLATES.tpl_onway_sms,
    legacy: { email: 'tpl_onway_email', sms: 'tpl_onway_sms' },
  },
  survey: {
    group: 'Appointments', label: 'How did we do? (survey)', when: 'A few hours after a job is completed (Settings → Customer ratings).',
    vars: ['customer', 'tech', 'type', 'link', 'company'],
    subject: 'How did we do? — {company}', email: DEFAULT_TEMPLATES.tpl_survey_email, sms: DEFAULT_TEMPLATES.tpl_survey_sms,
    legacy: { email: 'tpl_survey_email', sms: 'tpl_survey_sms' },
  },
  invoice: {
    group: 'Billing', label: 'Invoice with pay-online link', when: '“Email pay link” on an invoice.',
    vars: ['customer', 'invoice_number', 'amount', 'due_date', 'link', 'company', 'company_phone'],
    subject: 'Invoice #{invoice_number} from {company} — {amount} due',
    email: 'Hi {customer},\n\nInvoice #{invoice_number} for {amount} is due {due_date}.\n\nPay securely online by card or bank transfer:\n{link}' + SIGN, sms: null,
  },
  payment_method: {
    group: 'Billing', label: 'Add or update payment method', when: '“Email a link” under the customer’s saved payment methods.',
    vars: ['customer', 'link', 'company', 'company_phone'],
    subject: '{company}: add or update your payment method',
    email: 'Hi {customer},\n\nUse this secure link to add or update the card or bank account we use for your account (link works for 24 hours):\n\n{link}' + SIGN, sms: null,
  },
  invoice_autopay: {
    group: 'Billing', label: 'New invoice (autopay customers)', when: 'Automatic billing creates an invoice for a customer on autopay.',
    vars: ['customer', 'invoice_number', 'amount', 'due_date', 'link', 'company', 'company_phone'],
    subject: 'Invoice #{invoice_number} from {company} — {amount} on autopay',
    email: 'Hi {customer},\n\nInvoice #{invoice_number} for {amount} will be charged to the card or bank account on file on {due_date}. Nothing to do.\n\nView it online:\n{link}' + SIGN, sms: null,
  },
  autopay_failed: {
    group: 'Billing', label: 'Autopay declined', when: 'An automatic charge is declined (each try).',
    vars: ['customer', 'invoice_number', 'amount', 'reason', 'link', 'retry', 'company', 'company_phone'],
    subject: 'Payment declined — Invoice #{invoice_number}',
    email: 'Hi {customer},\n\nWe couldn\'t charge {amount} for invoice #{invoice_number} to the payment method on file ({reason}). {retry}\n\nUpdate your card or bank account here:\n{link}\n\nQuestions? Call {company_phone}.' + SIGN,
    sms: '{company}: we couldn\'t charge {amount} for invoice #{invoice_number}. Update your payment method: {link}',
  },
  past_due: {
    group: 'Billing', label: 'Past-due reminder', when: 'An invoice reaches a reminder day after its due date (Settings → Payments → Past-due reminders), or “Send reminder” on an invoice.',
    vars: ['customer', 'amount', 'invoices', 'days', 'link', 'company', 'company_phone'],
    subject: 'Past due: {amount} on your {company} account',
    email: 'Hi {customer},\n\nOur records show {amount} past due on your account:\n\n{invoices}\n\nPlease pay online here:\n{link}\n\nIf you\'ve already sent payment, thank you, and please disregard this note. Questions? Call {company_phone}.' + SIGN,
    sms: '{company}: {amount} is past due on your account. Pay online: {link} Questions? {company_phone}',
  },
  statement: {
    group: 'Billing', label: 'Account statement (PDF attached)', when: 'A statement is sent from the customer’s Billing tab or the Statements page, or automatically each month.',
    vars: ['customer', 'amount', 'past_due', 'period', 'link', 'pay_link', 'company', 'company_phone'],
    subject: 'Your {company} statement — {amount} due',
    email: 'Hi {customer},\n\nYour statement for {period} is attached. Balance due: {amount}. {past_due}\n\nView it online:\n{link}\n\nPay online:\n{pay_link}\n\nQuestions? Call {company_phone}.' + SIGN, sms: null,
  },
  booking_received: {
    group: 'Appointments', label: 'Visit booked online (waiting for confirmation)', when: 'A customer picks a time in the portal and the office confirms it.',
    vars: ['customer', 'when', 'type', 'company', 'company_phone'],
    subject: 'We received your booking for {when}',
    email: 'Hi {customer},\n\nThanks! We have your {type} request for {when}. We\'ll confirm your technician shortly.\n\nNeed to change it? Call {company_phone} or use your customer portal.' + SIGN,
    sms: '{company}: we received your booking for {when}. We\'ll confirm your technician shortly.',
  },
  receipt: {
    group: 'Billing', label: 'Payment receipt', when: 'An online or saved-card/bank payment is received.',
    vars: ['customer', 'amount', 'invoice_number', 'company', 'company_phone'],
    subject: 'Payment received — Invoice #{invoice_number}',
    email: 'Hi {customer},\n\nThank you! We received your payment of {amount} for invoice #{invoice_number}.\n\n{company}', sms: null,
  },
  proposal: {
    group: 'Sales', label: 'Proposal ready to sign', when: '“Send for signature” on a proposal.',
    vars: ['customer', 'kind', 'title', 'link', 'message', 'salesperson', 'company', 'company_phone'],
    subject: '{company}: {title} — ready for your signature',
    email: 'Hi {customer},\n\n{message}Your {kind} "{title}" is ready to review and sign online:\n\n{link}\n\nIt only takes a minute and works on your phone.\n\nThank you,\n{salesperson}\n{company}',
    sms: '{company}: your {kind} "{title}" is ready to review and sign: {link}',
  },
  signed_copy: {
    group: 'Sales', label: 'Signed copy (PDF attached)', when: 'The customer signs a proposal or agreement.',
    vars: ['signer', 'kind', 'title', 'proposal_number', 'link', 'deposit_note', 'company', 'company_phone'],
    subject: 'Signed copy: {title}',
    email: 'Hi {signer},\n\nThank you! Your signed {kind} "{title}" ({proposal_number}) is attached as a PDF. You can also view or print it any time here:\n\n{link}\n\n{deposit_note}We\'ll be in touch to schedule.\n\n{company}\n{company_phone}', sms: null,
  },
  inspection_report: {
    group: 'Fire & inspections', label: 'Inspection report', when: '“Send” on a completed fire inspection report.',
    vars: ['customer', 'report_number', 'result', 'details', 'link', 'company', 'company_phone'],
    subject: 'Inspection report {report_number} — {customer} ({result})',
    email: '{details}\n\nView or print the full report:\n{link}\n\n{company} · {company_phone}', sms: null,
  },
  portal_invite: {
    group: 'Customer portal', label: 'Portal invitation', when: '“Invite to portal” on a customer (or automatically for new customers when ticked).',
    vars: ['customer', 'link', 'company', 'company_phone'],
    subject: 'Your {company} customer portal',
    email: 'Hi {customer},\n\nYou\'re invited to your {company} customer portal. There you can view and pay invoices, update your payment method, see your service history and photos, request service or new equipment, and sign agreements.\n\nSet your password to get started (link valid for 14 days):\n{link}\n\n{company}\n{company_phone}', sms: null,
  },
};
export const VAR_HELP = {
  customer: 'Customer or contact name', company: 'Your company name', company_phone: 'Your company phone', tech: 'Technician’s first name', date: 'Appointment date',
  time: 'Appointment time', address: 'Job address', type: 'Kind of visit (installation, inspection…)', call_number: 'Job number (SC-…)', heading: '“Confirmed” or “Updated”',
  eta: 'Arrival estimate, e.g. “ and should arrive in about 20 minutes”', link: 'The link for this message', invoice_number: 'Invoice number', amount: 'Amount, e.g. $125.00',
  due_date: 'Due date', kind: 'proposal or agreement', title: 'Proposal title', message: 'The note typed when sending (blank if none)', salesperson: 'Salesperson’s name',
  signer: 'Name of who signed', proposal_number: 'Proposal number (P-…)', deposit_note: 'Deposit sentence (blank when no deposit)', report_number: 'Report number (FIR-…)',
  result: 'Pass / deficiencies', invoices: 'The past-due invoices, one per line', days: 'Days past due (oldest invoice)', past_due: 'Past-due sentence (blank when nothing is past due)',
  period: 'Statement period', pay_link: 'Link to pay online (customer portal)', details: 'Report summary with deficiencies', reason: 'Why the payment was declined', retry: 'When it will be tried again (blank on the last try)', when: 'Day and time booked',
};
const SAMPLE = {
  customer: 'Pat Jones', company: 'Your Company', company_phone: '(555) 010-2000', tech: 'Mike', date: 'Tuesday, March 3', time: '9:00 AM', address: '12 Oak St, Springfield',
  type: 'installation', call_number: 'SC-1042', heading: 'Confirmed', eta: ' and should arrive in about 20 minutes', link: 'https://example.com/link', invoice_number: '1057',
  amount: '$249.00', due_date: '2026-12-15', kind: 'proposal', title: '4-camera system', message: '', salesperson: 'Jen', signer: 'Pat Jones', proposal_number: 'P-1012',
  deposit_note: 'A deposit invoice has been created; you can pay it from your customer portal.\n\n', report_number: 'FIR-1003', result: 'Passed',
  details: 'Fire alarm inspection report FIR-1003\nJones Hardware\nInspected 2026-11-20 by Mike\n\nResult: Passed',
  reason: 'Your card was declined', invoices: '• Invoice #1057, due Dec 1, 2026: $249.00', days: '21', past_due: '$249.00 of it is past due. ', period: 'Nov 1, 2026 to Nov 30, 2026', pay_link: 'https://example.com/portal', retry: 'We\'ll try again on Thursday, March 5.', when: 'Tuesday, March 3 at 8:00 AM',
};

export const fill = (tpl, vars) => String(tpl ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? '') : m));
const saved = (db, key) => db.prepare('SELECT * FROM message_templates WHERE key = ?').get(key);

/** The wording in use for a message: edited here, else an older Settings edit, else the original. */
export function templateFor(db, key) {
  const m = MESSAGES[key];
  if (!m) throw new Error(`Unknown message ${key}`);
  const row = saved(db, key) || {};
  const s = getSettings(db);
  const legacy = k => (m.legacy?.[k] && s[m.legacy[k]] && s[m.legacy[k]] !== DEFAULT_TEMPLATES[m.legacy[k]] ? s[m.legacy[k]] : null);
  return {
    subject: row.subject || m.subject,
    email: row.email || legacy('email') || m.email,
    sms: m.sms == null ? null : row.sms || legacy('sms') || m.sms,
    edited: !!(row.subject || row.email || row.sms || legacy('email') || legacy('sms')),
  };
}

/** Fill in a message: { subject, text (email body), sms }. Company name/phone are always available. */
export function render(db, key, vars = {}) {
  const s = getSettings(db);
  // Customers of another office get that office's phone number (pass office_id).
  const officePhone = vars.office_id ? db.prepare('SELECT phone FROM offices WHERE id = ?').get(Number(vars.office_id))?.phone : null;
  const v = { company: s.company_name, company_phone: officePhone || s.company_phone || '', ...vars };
  const t = templateFor(db, key);
  return { subject: fill(t.subject, v).replace(/\s+/g, ' ').trim(), text: fill(t.email, v).replace(/\n{3,}/g, '\n\n'), sms: t.sms == null ? null : fill(t.sms, v).replace(/\s+/g, ' ').trim() };
}

export function registerTemplateRoutes(r) {
  const MANAGE = G.manage;
  r('GET', '/api/message-templates', MANAGE, ({ db }) => { const st = getSettings(db); const sample = { ...SAMPLE, company: st.company_name || SAMPLE.company, company_phone: st.company_phone || SAMPLE.company_phone }; return {
    vars: VAR_HELP,
    messages: Object.entries(MESSAGES).map(([key, m]) => {
      const t = templateFor(db, key);
      return { key, group: m.group, label: m.label, when: m.when, vars: m.vars, has_sms: m.sms != null, ...t, default: { subject: m.subject, email: m.email, sms: m.sms }, sample };
    }),
  }; });
  r('PUT', '/api/message-templates/:key', MANAGE, ({ db, params, body, user }) => {
    const m = MESSAGES[params.key];
    if (!m) throw new HttpError(404, 'Not found');
    const clean = (v, max) => { const x = String(v ?? '').replace(/\r/g, '').slice(0, max); return x.trim() ? x : null; };
    const subject = clean(body.subject, 200), email = clean(body.email, 8000), sms = m.sms == null ? null : clean(body.sms, 640);
    if (!email && !subject && !sms) throw new HttpError(400, 'Nothing to save');
    // Unknown {words} would go out as-is: catch typos before they reach a customer.
    const bad = [subject, email, sms].join(' ').match(/\{(\w+)\}/g)?.map(x => x.slice(1, -1)).filter(k => !m.vars.includes(k));
    if (bad?.length) throw new HttpError(400, `Unknown fill-in ${[...new Set(bad)].map(b => `{${b}}`).join(', ')}. Use: ${m.vars.map(v => `{${v}}`).join(' ')}`);
    db.prepare(`INSERT INTO message_templates (key, subject, email, sms, updated_at, updated_by) VALUES (?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET subject = excluded.subject, email = excluded.email, sms = excluded.sms, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .run(params.key, subject === m.subject ? null : subject, email === m.email ? null : email, sms === m.sms ? null : sms, nowLocal(), user.name);
    audit(db, user, 'edit message template', 'settings', null, params.key);
    return templateFor(db, params.key);
  });
  r('DELETE', '/api/message-templates/:key', MANAGE, ({ db, params, user }) => {
    const m = MESSAGES[params.key];
    if (!m) throw new HttpError(404, 'Not found');
    db.prepare('DELETE FROM message_templates WHERE key = ?').run(params.key);
    // An older edit made under Settings → Texts & email is cleared too.
    for (const k of Object.values(m.legacy || {})) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(DEFAULT_TEMPLATES[k], k);
    audit(db, user, 'reset message template', 'settings', null, params.key);
    return templateFor(db, params.key);
  });
  // Saved replies, for writing to a customer from the Communications tab.
  r('GET', '/api/message-snippets', G.staff, ({ db }) => db.prepare('SELECT * FROM message_snippets ORDER BY channel, name COLLATE NOCASE').all());
  r('POST', '/api/message-snippets', MANAGE, ({ db, body, user }) => saveSnippet(db, null, body, user));
  r('PUT', '/api/message-snippets/:id', MANAGE, ({ db, params, body, user }) => saveSnippet(db, Number(params.id), body, user));
  r('DELETE', '/api/message-snippets/:id', MANAGE, ({ db, params, user }) => {
    db.prepare('DELETE FROM message_snippets WHERE id = ?').run(Number(params.id));
    audit(db, user, 'delete saved reply', 'settings', Number(params.id));
    return { ok: true };
  });
}

function saveSnippet(db, id, body, user) {
  const name = String(body.name || '').trim().slice(0, 80);
  const text = String(body.body || '').replace(/\r/g, '').trim().slice(0, 8000);
  if (!name || !text) throw new HttpError(400, 'Give it a name and some text');
  const channel = ['sms', 'email', 'both'].includes(body.channel) ? body.channel : 'both';
  const subject = String(body.subject || '').trim().slice(0, 200) || null;
  if (id) db.prepare('UPDATE message_snippets SET name = ?, channel = ?, subject = ?, body = ?, updated_by = ? WHERE id = ?').run(name, channel, subject, text, user.name, id);
  else id = Number(db.prepare('INSERT INTO message_snippets (name, channel, subject, body, updated_by) VALUES (?,?,?,?,?)').run(name, channel, subject, text, user.name).lastInsertRowid);
  audit(db, user, 'save saved reply', 'settings', id, name);
  return db.prepare('SELECT * FROM message_snippets WHERE id = ?').get(id);
}

// ------------------------------------------------------------------ RMR updating (price increases)
/** Recurring charges matching the filters, with the new amount. Nothing is saved. */
export function rmrPreview(db, b) {
  const where = ['r.active = 1', "c.status = 'active'"], args = [];
  if (b.system_type) { where.push('r.system_type = ?'); args.push(b.system_type); }
  if (b.frequency) { where.push("COALESCE(r.frequency,'monthly') = ?"); args.push(b.frequency); }
  if (b.customer_type) { where.push('c.type = ?'); args.push(b.customer_type); }
  if (Number(b.office_id)) { where.push('c.office_id = ?'); args.push(Number(b.office_id)); }
  if (Number(b.below) > 0) { where.push('r.amount < ?'); args.push(Number(b.below)); }
  if (b.match) { where.push('r.description LIKE ?'); args.push(`%${String(b.match).slice(0, 60)}%`); }
  const pct = Number(b.percent) || 0, add = Number(b.amount) || 0, to = Number(b.set_to) || 0;
  if (!pct && !add && !to) throw new HttpError(400, 'Enter a percent, an amount to add, or a new price');
  const round = v => (b.round === 'dollar' ? Math.ceil(v - 0.001) : b.round === '99' ? Math.ceil(v) - 0.01 : Math.round(v * 100) / 100);
  return db.prepare(`SELECT r.id, r.description, r.amount, COALESCE(r.frequency,'monthly') AS frequency, COALESCE(r.system_type,'') AS system_type, c.id AS customer_id, c.name AS customer
    FROM recurring_charges r JOIN customers c ON c.id = r.customer_id WHERE ${where.join(' AND ')} ORDER BY c.name COLLATE NOCASE`).all(...args)
    .map(r => ({ ...r, new_amount: Math.max(0, Math.round(round(to || r.amount * (1 + pct / 100) + add) * 100) / 100) })).filter(r => r.new_amount !== r.amount);
}
export function registerRmrRoutes(r) {
  const tot = (rows, k) => Math.round(rows.reduce((t, x) => t + x[k], 0) * 100) / 100;
  r('POST', '/api/rmr/preview', G.manage, ({ db, body }) => { const rows = rmrPreview(db, body); return { rows, before: tot(rows, 'amount'), after: tot(rows, 'new_amount') }; });
  r('POST', '/api/rmr/apply', G.manage, ({ db, body, user }) => {
    const pick = new Set((Array.isArray(body.ids) ? body.ids : []).map(Number));
    const rows = rmrPreview(db, body).filter(x => !pick.size || pick.has(x.id));
    for (const x of rows) db.prepare("UPDATE recurring_charges SET amount = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(x.new_amount, x.id);
    audit(db, user, 'RMR update', 'recurring_charges', null, `${rows.length} charges: ${body.percent ? `+${body.percent}%` : ''}${body.amount ? ` +$${body.amount}` : ''}${body.set_to ? ` set to $${body.set_to}` : ''}${body.note ? ` (${String(body.note).slice(0, 200)})` : ''}`);
    return { updated: rows.length, before: tot(rows, 'amount'), after: tot(rows, 'new_amount') };
  });
}
