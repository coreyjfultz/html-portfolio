// Communications with a customer: every email and text the company sent them (and whether it got
// through), texts they sent back, and phone calls, in one timeline on the customer's page. The
// office can also text or email the customer from there.
import { getSettings } from './db.js';
import { HttpError, nowLocal } from './resources.js';
import { audit } from './security.js';
import { sendEmail, sendSms, normalizePhone, appUrl, queue } from './notify.js';
import { raiseAlert } from './alerts.js';
import { customerAccess, isFieldRole } from '../public/js/schema.js';

const last10 = p => String(p || '').replace(/\D/g, '').slice(-10);

/** Who a message was to, from what it was about: only when it went to the customer, not to staff. */
export function customerForMessage(db, related, to) {
  if (!related?.type || !related.id) return null;
  const sql = { customer: 'SELECT id AS c FROM customers WHERE id = ?', invoice: 'SELECT customer_id AS c FROM invoices WHERE id = ?', proposal: 'SELECT customer_id AS c FROM proposals WHERE id = ?',
    service_call: 'SELECT customer_id AS c FROM service_calls WHERE id = ?', inspection: 'SELECT customer_id AS c FROM inspection_reports WHERE id = ?', survey: 'SELECT customer_id AS c FROM job_surveys WHERE id = ?' }[related.type];
  if (!sql) return null;
  let c = null;
  try { c = db.prepare(sql).get(related.id)?.c ?? null; } catch { return null; }
  if (!c || isStaffAddress(db, to)) return null;
  return c;
}
function isStaffAddress(db, to) {
  const t = String(to || '').trim().toLowerCase();
  if (!t) return false;
  const s = getSettings(db);
  if (t.includes('@')) {
    if (t === String(s.company_email || '').toLowerCase()) return true;
    return !!db.prepare('SELECT 1 FROM users WHERE lower(email) = ?').get(t) || !!db.prepare('SELECT 1 FROM technicians WHERE lower(email) = ?').get(t);
  }
  const d = last10(t);
  if (!d) return false;
  if (d === last10(s.alert_phone) || d === last10(s.office_phone)) return true;
  return db.prepare('SELECT phone FROM technicians').all().some(r => last10(r.phone) === d);
}

/** A customer by phone number (their main or other number, or one of their contacts). */
function customerByPhone(db, phone) {
  const d = last10(phone);
  if (d.length < 10) return null;
  const like = `%${d.slice(-4)}`;
  const c = db.prepare("SELECT id, phone, alt_phone FROM customers WHERE phone LIKE ? OR alt_phone LIKE ? ORDER BY status = 'active' DESC, id").all(like, like)
    .find(r => last10(r.phone) === d || last10(r.alt_phone) === d);
  if (c) return c.id;
  return db.prepare('SELECT customer_id, phone FROM contacts WHERE phone LIKE ?').all(like).find(r => last10(r.phone) === d)?.customer_id ?? null;
}

// Twilio's delivery error codes, in plain words.
const SMS_ERRORS = {
  30003: 'Unreachable phone (off, or out of service)', 30004: 'The customer blocked texts from this number', 30005: 'Unknown phone number',
  30006: 'Landline or a number that can’t get texts', 30007: 'Blocked by the carrier as spam', 30008: 'Not delivered (carrier error)',
  21610: 'The customer replied STOP (unsubscribed)', 21614: 'Not a mobile number', 30034: 'Texting number not registered (A2P 10DLC)',
};

export const canSeeComms = user => !!user && customerAccess(user.role) === 'all' && !isFieldRole(user.role);

export function communications(db, customerId, { kind = 'all', limit = 200 } = {}) {
  const out = [];
  if (kind === 'all' || kind === 'email' || kind === 'sms') {
    const where = kind === 'all' ? '' : 'AND channel = ?';
    for (const n of db.prepare(`SELECT * FROM notifications WHERE customer_id = ? ${where} ORDER BY id DESC LIMIT ?`).all(...(kind === 'all' ? [customerId, limit] : [customerId, kind, limit]))) {
      out.push({ kind: n.channel, id: `n${n.id}`, at: n.created_at, direction: n.direction || 'out', to: n.to_addr, subject: n.subject, body: n.body, status: n.status, error: n.error,
        sent_by: n.sent_by, opened_at: n.opened_at || null, open_count: n.open_count || 0, related: n.related_type && n.related_id && n.related_type !== 'customer' ? { type: n.related_type, id: n.related_id } : null });
    }
  }
  if (kind === 'all' || kind === 'call') {
    for (const c of db.prepare('SELECT * FROM phone_calls WHERE customer_id = ? ORDER BY id DESC LIMIT ?').all(customerId, limit)) {
      out.push({ kind: 'call', id: `c${c.id}`, at: c.created_at, direction: c.direction === 'inbound' ? 'in' : 'out', to: c.direction === 'inbound' ? c.to_number : c.dial_number || c.to_number,
        from: c.from_number, status: c.status, answered_by: c.answered_by, duration: c.duration, voicemail_url: c.voicemail_url || null,
        related: c.service_call_id ? { type: 'service_call', id: c.service_call_id } : null });
    }
  }
  out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return out.slice(0, limit);
}

/** The office texts or emails the customer from their page. */
export async function messageCustomer(db, customerId, { channel, body, subject, to }, user) {
  const c = db.prepare('SELECT id, name, contact_name, email, phone FROM customers WHERE id = ?').get(customerId);
  if (!c) throw new HttpError(404, 'Not found');
  const text = String(body || '').trim();
  if (!text) throw new HttpError(400, 'Type a message');
  const related = { type: 'customer', id: c.id };
  const before = db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM notifications').get().n;
  if (channel === 'sms') {
    const phone = normalizePhone(to || c.phone);
    if (!phone) throw new HttpError(400, 'This customer has no mobile number');
    await sendSms(db, { to: phone, body: text.slice(0, 1500), related, sentBy: user.name, customerId: c.id });
  } else if (channel === 'email') {
    const addr = String(to || c.email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) throw new HttpError(400, 'This customer has no email address');
    const company = getSettings(db).company_name || 'Covenant Systems';
    await sendEmail(db, { to: addr, subject: String(subject || '').trim().slice(0, 200) || `A message from ${company}`, text: text.slice(0, 20000), related, sentBy: user.name, customerId: c.id });
  } else throw new HttpError(400, 'Choose text or email');
  audit(db, user, `${channel === 'sms' ? 'text' : 'email'} customer`, 'customers', c.id);
  const row = db.prepare('SELECT * FROM notifications WHERE id > ? AND customer_id = ? ORDER BY id DESC LIMIT 1').get(before, c.id);
  if (row?.status === 'skipped' || row?.status === 'failed') throw new HttpError(400, row.error || 'Not sent');
  return { ok: true };
}

function smsHookToken(db) { return getSettings(db).sms_token || ''; }
export const smsStatusUrl = db => { const base = appUrl(db); const t = smsHookToken(db); return base && /^https:/.test(base) && t ? `${base}/api/inbound/sms-status/${t}` : null; };
export const smsInboundUrl = db => { const base = appUrl(db); const t = smsHookToken(db); return base && t ? `${base}/api/inbound/sms/${t}` : null; };

export function registerCommsRoutes(r) {
  r('GET', '/api/customers/:id/communications', null, ({ db, params, query, user }) => {
    if (!canSeeComms(user)) throw new HttpError(user ? 403 : 401, user ? 'Not allowed' : 'Sign in');
    return communications(db, Number(params.id), { kind: ['email', 'sms', 'call'].includes(query.kind) ? query.kind : 'all' });
  });
  r('POST', '/api/customers/:id/message', null, async ({ db, params, body, user }) => {
    if (!canSeeComms(user)) throw new HttpError(user ? 403 : 401, user ? 'Not allowed' : 'Sign in');
    return messageCustomer(db, Number(params.id), body, user);
  });

  // Twilio tells us whether each text was delivered (StatusCallback on every text we send).
  r('POST', '/api/inbound/sms-status/:token', null, ({ db, params, body, res }) => {
    if (!smsHookToken(db) || params.token !== smsHookToken(db)) throw new HttpError(404, 'Not found');
    const sid = String(body.MessageSid || body.SmsSid || '');
    const st = String(body.MessageStatus || body.SmsStatus || '');
    if (sid && ['delivered', 'undelivered', 'failed'].includes(st)) {
      const code = Number(body.ErrorCode) || null;
      const error = st === 'delivered' ? null : (SMS_ERRORS[code] || `Not delivered${code ? ` (error ${code})` : ''}`);
      db.prepare('UPDATE notifications SET status = ?, error = COALESCE(?, error), updated_at = ? WHERE provider_id = ?').run(st === 'delivered' ? 'delivered' : 'failed', error, nowLocal(), sid);
    }
    res.writeHead(204); res.end();
    return undefined;
  });

  // A customer texts the company number: saved on their page, and the office is told.
  r('POST', '/api/inbound/sms/:token', null, ({ db, params, body, res }) => {
    if (!smsHookToken(db) || params.token !== smsHookToken(db)) throw new HttpError(404, 'Not found');
    const from = normalizePhone(body.From) || String(body.From || '');
    const text = String(body.Body || '').slice(0, 2000);
    const customerId = customerByPhone(db, from);
    db.prepare(`INSERT INTO notifications (channel, to_addr, subject, body, status, related_type, related_id, customer_id, direction, provider_id)
      VALUES ('sms', ?, NULL, ?, 'received', ?, ?, ?, 'in', ?)`).run(from, text, customerId ? 'customer' : null, customerId, customerId, String(body.MessageSid || '') || null);
    const who = customerId ? db.prepare('SELECT name FROM customers WHERE id = ?').get(customerId)?.name : from;
    if (!/^\s*(stop|start|unstop|unsubscribe|help)\s*$/i.test(text)) {
      queue(() => raiseAlert(db, { kind: 'customer_text', severity: 'info', roles: 'owner,admin', link: customerId ? `#/customers/${customerId}?tab=messages` : '#/customers',
        title: `Text from ${who}`, body: text.slice(0, 300) }));
    }
    res.writeHead(200, { 'Content-Type': 'text/xml' }); res.end('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    return undefined;
  });
}
