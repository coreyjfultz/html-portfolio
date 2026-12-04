// Proposals & agreements: building them, sending a signing link, electronic
// signature with an audit trail, and what happens automatically once signed.
import { proposalSurveyPhotos } from './salesphotos.js';
import { materialsFromProposal } from './truckstock.js';
import crypto from 'node:crypto';
import { getSettings, nextNumber, tx } from './db.js';
import { HttpError, registerHooks, create, get, list, round2, nowLocal, todayLocal, addDays, setStage } from './resources.js';
import { decodeImage, saveImage } from './media.js';
import { audit } from './security.js';
import { queue, sendEmail, sendSms, appUrl } from './notify.js';
import { buildProposalPdf, saveDocument, readDocument, pdfFileName } from './proposalpdf.js';
import { recordCommission } from './commissions.js';
import { render as renderMessage } from './templates.js';
import { assertApproved, signedAlert } from './salesflow.js';
import { quotingOffice } from './offices.js';

const raw = (db, id) => db.prepare('SELECT * FROM proposals WHERE id = ?').get(Number(id));

export function recalcProposal(db, id) {
  const p = raw(db, id);
  if (!p) return;
  const items = db.prepare('SELECT qty, unit_price, taxable FROM proposal_items WHERE proposal_id = ?').all(id);
  const subtotal = round2(items.reduce((t, i) => t + i.qty * i.unit_price, 0));
  const tax = round2(items.filter(i => i.taxable).reduce((t, i) => t + i.qty * i.unit_price, 0) * (Number(p.tax_rate) || 0) / 100);
  db.prepare('UPDATE proposals SET subtotal = ?, tax = ?, total = ? WHERE id = ?').run(subtotal, tax, round2(subtotal + tax), id);
}

const locked = p => p && ['signed', 'declined'].includes(p.status);

registerHooks('proposals', {
  beforeSave(db, data, { isCreate, existing, user }) {
    if (locked(existing)) throw new HttpError(409, `This ${existing.kind} was ${existing.status} and can't be changed. Duplicate it to make a new version.`);
    const s = getSettings(db);
    if (isCreate) {
      data.number = nextNumber(db, 'proposal_next_number');
      data.sales_user = user?.name || null;
      data.status = 'draft';
      if (!data.valid_until) data.valid_until = addDays(todayLocal(), Number(s.proposal_valid_days) || 30);
      if (data.tax_rate == null) {
        const c = db.prepare('SELECT tax_exempt FROM customers WHERE id = ?').get(data.customer_id);
        data.tax_rate = c?.tax_exempt ? 0 : Number(s.tax_rate) || 0;
      }
    }
  },
  afterSave(db, row) { recalcProposal(db, row.id); },
  beforeDelete(db, row) { if (row.status === 'signed') throw new HttpError(409, 'Signed agreements are kept for your records and cannot be deleted.'); },
});

registerHooks('proposal_items', {
  beforeSave(db, data, { existing }) {
    const p = raw(db, data.proposal_id ?? existing?.proposal_id);
    if (locked(p)) throw new HttpError(409, `This ${p.kind} was ${p.status} and can't be changed.`);
    if (data.item_id && (data.unit_price == null || !data.description)) {
      const item = db.prepare('SELECT name, sku, unit_price FROM inventory_items WHERE id = ?').get(data.item_id);
      if (item) {
        data.description ||= item.name;
        if (data.unit_price == null) data.unit_price = item.unit_price ?? 0;
      }
    }
    if (data.item_id && data.unit_cost == null && !existing?.unit_cost) data.unit_cost = db.prepare('SELECT unit_cost FROM inventory_items WHERE id = ?').get(data.item_id)?.unit_cost ?? null;
    const desc = 'description' in data ? data.description : existing?.description;
    if (!desc) throw new HttpError(400, 'Enter a description or pick an inventory item');
    if (data.unit_price == null && !existing) data.unit_price = 0;
  },
  afterSave(db, row, { existing }) { recalcProposal(db, row.proposal_id); if (existing && existing.proposal_id !== row.proposal_id) recalcProposal(db, existing.proposal_id); },
  beforeDelete(db, row) { const p = raw(db, row.proposal_id); if (locked(p)) throw new HttpError(409, `This ${p.kind} can't be changed.`); },
  afterDelete(db, row) { recalcProposal(db, row.proposal_id); },
});

// ------------------------------------------------------------------ the document
/** The letterhead: the company, with the quoting office's name, address and phone when it isn't the main office.
 *  (Quotes from the main office keep exactly the old letterhead, so earlier signed fingerprints stay reproducible.) */
function companyFor(db, s, p) {
  const base = { name: s.company_name, address: s.company_address, phone: s.company_phone, email: s.company_email, license: s.company_license, logo: !!s.logo_key };
  const o = quotingOffice(db, p);
  if (!o) return base;
  const street = [o.address, [o.city, [o.state, o.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  return { ...base, office: o.name, address: street || base.address, phone: o.phone || base.phone, email: o.email || base.email };
}
/** Everything the customer sees and agrees to. Its SHA-256 is stored at signing, so later edits are detectable. */
export function documentContent(db, id) {
  const p = raw(db, id);
  if (!p) throw new HttpError(404, 'Not found');
  const s = getSettings(db);
  const c = db.prepare('SELECT name, contact_name, email, phone, billing_address, city, state, zip FROM customers WHERE id = ?').get(p.customer_id);
  const site = p.site_id ? db.prepare('SELECT name, address, city, state, zip FROM locations WHERE id = ?').get(p.site_id) : null;
  const items = db.prepare(`SELECT pi.description, pi.qty, pi.unit_price, pi.taxable, ${p.show_item_photos ? "CASE WHEN i.photo_key IS NOT NULL THEN pi.item_id END" : 'NULL'} AS photo_item
    FROM proposal_items pi LEFT JOIN inventory_items i ON i.id = pi.item_id WHERE pi.proposal_id = ? ORDER BY pi.sort, pi.id`).all(id)
    // Lines without a photo stay exactly as before, so earlier signed fingerprints stay reproducible.
    .map(({ photo_item, ...l }) => (photo_item ? { ...l, photo_item } : l));
  const survey = proposalSurveyPhotos(db, id);
  return {
    number: p.number, kind: p.kind, title: p.title, intro: p.intro || '', valid_until: p.valid_until,
    company: companyFor(db, s, p),
    customer: c, site, items,
    subtotal: p.subtotal, tax_rate: p.tax_rate, tax: p.tax, total: p.total,
    monthly_amount: p.monthly_amount, monthly_description: p.monthly_description, term_months: p.term_months,
    deposit_percent: p.deposit_percent, deposit: p.deposit_percent ? round2((p.total || 0) * p.deposit_percent / 100) : 0,
    terms: p.terms || s.proposal_terms,
    prepared_by: p.sales_user,
    ...(p.billing_frequency && p.billing_frequency !== 'monthly' ? { billing_frequency: p.billing_frequency } : {}),
    ...(survey.length ? { survey } : {}),
  };
}
export const hashDoc = doc => crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex');

export function publicView(db, p) {
  const doc = documentContent(db, p.id);
  const expired = !['signed', 'declined'].includes(p.status) && p.valid_until && p.valid_until < todayLocal();
  return {
    ...doc, status: expired ? 'expired' : p.status,
    signed: p.status === 'signed' ? { by: p.signed_by, title: p.signed_title, at: p.signed_at, hash: p.doc_hash } : null,
    declined_reason: p.declined_reason,
  };
}

function ensureToken(db, p) {
  if (p.public_token) return p.public_token;
  const t = crypto.randomBytes(24).toString('base64url');
  db.prepare('UPDATE proposals SET public_token = ? WHERE id = ?').run(t, p.id);
  return t;
}
export const signingUrl = (db, token) => `${appUrl(db)}/sign/${token}`;

export function byToken(db, token) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token))) throw new HttpError(404, 'This link is not valid');
  const p = db.prepare('SELECT * FROM proposals WHERE public_token = ?').get(token);
  if (!p) throw new HttpError(404, 'This link is not valid or was replaced by a newer version');
  return p;
}

// ------------------------------------------------------------------ actions
export function sendForSignature(db, id, user, { email = true, sms = false, message = '' } = {}) {
  const p = raw(db, id);
  if (!p) throw new HttpError(404, 'Not found');
  if (locked(p)) throw new HttpError(409, `Already ${p.status}`);
  assertApproved(p);
  const items = db.prepare('SELECT COUNT(*) AS n FROM proposal_items WHERE proposal_id = ?').get(id).n;
  if (!items && !(p.monthly_amount > 0)) throw new HttpError(400, 'Add at least one line item or a monthly fee before sending');
  const token = ensureToken(db, p);
  db.prepare(`UPDATE proposals SET status = CASE WHEN status IN ('draft','expired') THEN 'sent' ELSE status END, sent_at = COALESCE(sent_at, ?),
    valid_until = CASE WHEN valid_until < ? THEN ? ELSE valid_until END WHERE id = ?`)
    .run(nowLocal(), todayLocal(), addDays(todayLocal(), Number(getSettings(db).proposal_valid_days) || 30), id);
  setStage(db, p.customer_id, 'bid', { forwardOnly: true, user, reason: `Proposal P-${p.number} sent` });
  audit(db, user, 'send for signature', 'proposals', p.id);
  const url = signingUrl(db, token);
  const c = db.prepare('SELECT name, contact_name, email, phone FROM customers WHERE id = ?').get(p.customer_id);
  const company = getSettings(db).company_name;
  const related = { type: 'proposal', id: p.id };
  const msg = renderMessage(db, 'proposal', { customer: c.contact_name || c.name, kind: p.kind, title: p.title, link: url, message: message ? `${message}\n\n` : '', salesperson: p.sales_user || company, office_id: p.office_id });
  if (email) queue(() => sendEmail(db, { to: c.email, subject: msg.subject, related, text: msg.text }));
  if (sms) queue(() => sendSms(db, { to: c.phone, body: msg.sms, related }));
  return { url };
}

/** "Sign in person": open the signing screen on the salesperson's device, no email needed. */
export function openInPerson(db, id, user) {
  const p = raw(db, id);
  if (!p) throw new HttpError(404, 'Not found');
  if (locked(p)) throw new HttpError(409, `Already ${p.status}`);
  assertApproved(p);
  const items = db.prepare('SELECT COUNT(*) AS n FROM proposal_items WHERE proposal_id = ?').get(id).n;
  if (!items && !(p.monthly_amount > 0)) throw new HttpError(400, 'Add at least one line item or a monthly fee first');
  const token = ensureToken(db, p);
  db.prepare(`UPDATE proposals SET status = CASE WHEN status IN ('draft','expired','sent') THEN 'viewed' ELSE status END, viewed_at = COALESCE(viewed_at, ?),
    valid_until = CASE WHEN valid_until < ? THEN ? ELSE valid_until END WHERE id = ?`)
    .run(nowLocal(), todayLocal(), addDays(todayLocal(), Number(getSettings(db).proposal_valid_days) || 30), id);
  setStage(db, p.customer_id, 'bid', { forwardOnly: true, user, reason: `Proposal P-${p.number} presented in person` });
  audit(db, user, 'open for in-person signing', 'proposals', p.id);
  return { url: `/sign/${token}?in_person=1&back=${encodeURIComponent(`/#/proposals/${p.id}`)}` };
}

export function markViewed(db, p) {
  if (p.status === 'sent' || (p.status === 'draft' && p.public_token)) {
    db.prepare("UPDATE proposals SET status = 'viewed', viewed_at = COALESCE(viewed_at, ?) WHERE id = ?").run(nowLocal(), p.id);
  }
}

export function sign(db, token, { name, title, email, image, agree, in_person }, { ip, agent, staff }) {
  return tx(db, () => {
    const p = byToken(db, token);
    if (p.status === 'signed') throw new HttpError(409, 'This document has already been signed');
    if (p.status === 'declined') throw new HttpError(409, 'This document was declined. Please contact us for a new copy.');
    if (p.approval_status === 'needs approval' || p.approval_status === 'changes requested') throw new HttpError(409, 'This document is being updated. Please contact us.');
    if (p.valid_until && p.valid_until < todayLocal()) throw new HttpError(410, 'This offer has expired. Please contact us for an updated version.');
    if (agree !== true) throw new HttpError(400, 'Please tick the box to agree to sign electronically');
    const signer = String(name || '').trim();
    if (signer.length < 2) throw new HttpError(400, 'Type your full name');
    const img = decodeImage(image, { maxBytes: 1024 * 1024, allowed: ['image/png'] });
    const doc = documentContent(db, p.id);
    const key = saveImage('signatures', img);
    // Signed on a logged-in employee's device after "Sign in person": record who presented it.
    const inPerson = !!(in_person && staff);
    db.prepare(`UPDATE proposals SET status = 'signed', signed_by = ?, signed_title = ?, signed_email = ?, signed_at = ?, signed_ip = ?, signed_agent = ?,
      doc_hash = ?, signature_key = ?, signed_method = ?, signed_in_person_with = ? WHERE id = ?`)
      .run(signer.slice(0, 120), String(title || '').slice(0, 120) || null, String(email || '').slice(0, 200) || null, nowLocal(), ip || null, String(agent || '').slice(0, 300), hashDoc(doc), key,
        inPerson ? 'in person' : 'link', inPerson ? staff.name : null, p.id);
    audit(db, { name: `${signer} (customer)` }, 'signed', 'proposals', p.id, inPerson ? `in person with ${staff.name}, from ${ip}` : `from ${ip}`);
    const results = afterSigned(db, p.id);
    queue(() => signedEmails(db, p.id));
    return results;
  });
}

export function decline(db, token, reason) {
  const p = byToken(db, token);
  if (['signed', 'declined'].includes(p.status)) throw new HttpError(409, `Already ${p.status}`);
  db.prepare("UPDATE proposals SET status = 'declined', declined_reason = ? WHERE id = ?").run(String(reason || '').slice(0, 500) || null, p.id);
  audit(db, { name: 'customer' }, 'declined', 'proposals', p.id, reason || null);
  const s = getSettings(db);
  if (s.company_email) queue(() => sendEmail(db, { to: s.company_email, subject: `Declined: P-${p.number} ${p.title}`, text: `The customer declined proposal P-${p.number} "${p.title}".\n\nReason: ${reason || '(none given)'}`, related: { type: 'proposal', id: p.id } }));
  return { ok: true };
}

/** Sales' suggested crew and hours, for the office when it books the install. */
function crewNote(db, p) {
  let ids = [];
  try { ids = JSON.parse(p.est_crew || '[]'); } catch { ids = []; }
  const names = ids.map(id => db.prepare('SELECT name FROM technicians WHERE id = ?').get(Number(id))?.name).filter(Boolean);
  const size = names.length || Number(p.est_crew_size) || 0;
  if (!names.length && !p.est_hours && !size) return '';
  return `\nSales estimate: ${size || 1} ${size > 1 ? 'people' : 'person'}${names.length ? ` (${names.join(', ')})` : ''}${p.est_hours ? `, about ${p.est_hours} h on site` : ''}.`;
}

/** Once signed: move the customer to Accepted, start monthly billing, create the install job and deposit invoice. */
function afterSigned(db, id) {
  const p = raw(db, id);
  recordCommission(db, id);
  const sys = { id: null, name: 'e-signature', role: 'owner' };
  const out = {};
  setStage(db, p.customer_id, 'accepted', { forwardOnly: true, user: sys, reason: `P-${p.number} signed by ${p.signed_by}` });
  if (p.monthly_amount > 0) {
    create(db, 'recurring_charges', { customer_id: p.customer_id, description: p.monthly_description || 'Monthly service', amount: p.monthly_amount, frequency: p.billing_frequency || 'monthly', start_month: todayLocal().slice(0, 7), taxable: 0, active: 1, system_type: p.category || 'alarm' }, sys);
    db.prepare("UPDATE customers SET status = 'active' WHERE id = ?").run(p.customer_id);
    out.recurring = true;
  }
  const items = db.prepare('SELECT * FROM proposal_items WHERE proposal_id = ?').all(id);
  if (items.length && p.kind !== 'monitoring agreement' && p.kind !== 'service agreement') {
    const call = create(db, 'service_calls', {
      customer_id: p.customer_id, site_id: p.site_id, title: p.title, call_type: 'installation', system_type: p.category || 'other', status: 'new',
      description: `From signed ${p.kind} P-${p.number}.${crewNote(db, p)}\n\n${items.map(i => `• ${i.qty} × ${i.description}`).join('\n')}`,
      duration_hours: Number(p.est_hours) > 0 ? Number(p.est_hours) : 4, po_number: p.po_number || null, office_id: p.office_id || null,
    }, sys);
    db.prepare('UPDATE service_calls SET proposal_id = ? WHERE id = ?').run(id, call.id);
    db.prepare('UPDATE proposals SET service_call_id = ? WHERE id = ?').run(call.id, id);
    out.service_call_id = call.id;
    materialsFromProposal(db, id, call.id);
  }
  if (p.deposit_percent > 0 && p.total > 0) {
    const amount = round2(p.total * p.deposit_percent / 100);
    const inv = create(db, 'invoices', { customer_id: p.customer_id, kind: 'installation', status: 'sent', tax_rate: 0, po_number: p.po_number || null, notes: `Deposit for ${p.kind} P-${p.number}: ${p.title}` }, sys);
    create(db, 'invoice_items', { invoice_id: inv.id, description: `${p.deposit_percent}% deposit — P-${p.number} ${p.title}`, qty: 1, unit_price: amount, taxable: 0 }, sys);
    db.prepare('UPDATE proposals SET invoice_id = ? WHERE id = ?').run(inv.id, id);
    out.invoice_id = inv.id;
  }
  signedAlert(db, p, out);
  return out;
}

/** The signed PDF: made once, right after signing, then always the same file. */
export async function signedPdf(db, id) {
  const p = raw(db, id);
  if (!p) throw new HttpError(404, 'Not found');
  if (p.status === 'signed') {
    const kept = readDocument(p.signed_pdf_key);
    if (kept) return { buf: kept, name: pdfFileName(p, p) };
    const buf = await buildProposalPdf(db, documentContent(db, id), p);
    db.prepare('UPDATE proposals SET signed_pdf_key = ? WHERE id = ?').run(saveDocument(buf), id);
    return { buf, name: pdfFileName(p, p) };
  }
  // Not signed yet: a fresh preview with blank signature lines.
  return { buf: await buildProposalPdf(db, documentContent(db, id), p), name: pdfFileName(p, p) };
}

async function signedEmails(db, id) {
  const p = raw(db, id);
  const s = getSettings(db);
  const c = db.prepare('SELECT name, contact_name, email FROM customers WHERE id = ?').get(p.customer_id);
  const url = signingUrl(db, p.public_token);
  const related = { type: 'proposal', id };
  let attachments;
  try {
    const pdf = await signedPdf(db, id);
    attachments = [{ filename: pdf.name, content: pdf.buf, contentType: 'application/pdf' }];
  } catch (e) { console.error('signed PDF', e); }
  const msg = renderMessage(db, 'signed_copy', { signer: p.signed_by, kind: p.kind, title: p.title, proposal_number: `P-${p.number}`, link: url,
    deposit_note: p.deposit_percent > 0 ? 'A deposit invoice has been created; you can pay it from your customer portal.\n\n' : '', office_id: p.office_id });
  await sendEmail(db, { to: p.signed_email || c.email, related, attachments, subject: msg.subject, text: msg.text });
  if (s.company_email) {
    await sendEmail(db, { to: s.company_email, related, attachments, subject: `✅ Signed: P-${p.number} ${p.title} (${c.name})`, text: `${p.signed_by} signed${p.signed_method === 'in person' ? ` in person with ${p.signed_in_person_with}` : ''} P-${p.number} "${p.title}" for ${c.name} at ${p.signed_at}.\n\nOne-time total: $${(p.total || 0).toFixed(2)}${p.monthly_amount ? `\nMonthly: $${p.monthly_amount.toFixed(2)}` : ''}\n\n${appUrl(db)}/#/proposals/${p.id}` });
  }
}

export function duplicate(db, id, user) {
  return tx(db, () => {
    const p = raw(db, id);
    if (!p) throw new HttpError(404, 'Not found');
    const copy = create(db, 'proposals', {
      customer_id: p.customer_id, site_id: p.site_id, kind: p.kind, title: p.title, intro: p.intro, monthly_amount: p.monthly_amount,
      monthly_description: p.monthly_description, term_months: p.term_months, deposit_percent: p.deposit_percent, tax_rate: p.tax_rate, terms: p.terms,
    }, user);
    for (const i of db.prepare('SELECT * FROM proposal_items WHERE proposal_id = ? ORDER BY sort, id').all(id)) {
      create(db, 'proposal_items', { proposal_id: copy.id, item_id: i.item_id, description: i.description, qty: i.qty, unit_price: i.unit_price, taxable: i.taxable, sort: i.sort }, user);
    }
    return get(db, 'proposals', copy.id);
  });
}
