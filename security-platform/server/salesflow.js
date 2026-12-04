// Sales workflow additions:
//  * Estimate approval: a proposal made by someone other than the owner/administrators (sales in
//    the field, a technician) needs the owner's approval before it can be sent or signed. Changing
//    its lines afterwards puts it back for approval.
//  * Purchase orders: the customer's PO number on the proposal follows to the install job and the
//    invoices; the PO document itself can be attached.
//  * Leads: a new lead is assigned to a salesperson (picked, or in turn) and they're told by email,
//    text and phone notification; with no assignment, everyone in sales is told.
//  * Signed: the office is alerted that the install needs scheduling.
import { getSettings, setSetting } from './db.js';
import { HttpError, registerHooks, nowLocal } from './resources.js';
import { audit } from './security.js';
import { raiseAlert } from './alerts.js';
import { queue, sendEmail, sendSms, appUrl } from './notify.js';
import { notifyPush } from './push.js';
import { saveDocument, readDocument } from './proposalpdf.js';
import { G } from '../public/js/schema.js';

// ------------------------------------------------------------------ estimate approval
export const approvers = db => (getSettings(db).proposal_approvers === 'owner,admin' ? ['owner', 'admin'] : ['owner']);
const needsApproval = (db, user) => getSettings(db).proposal_approval !== '0' && user?.role && !G.manage.includes(user.role);

registerHooks('proposals', {
  beforeSave(db, data, { isCreate, user }) {
    if (isCreate) data.approval_status = needsApproval(db, user) ? 'needs approval' : null;
  },
  afterSave(db, row, { isCreate, existing, user }) {
    if (isCreate && row.approval_status === 'needs approval') askForApproval(db, row);
    // Changing the price or terms after approval sends it back to the owner.
    if (!isCreate && PRICED.some(k => String(row[k] ?? '') !== String(existing?.[k] ?? ''))) relock(db, row.id, user);
  },
});
const PRICED = ['monthly_amount', 'billing_frequency', 'term_months', 'deposit_percent', 'tax_rate', 'terms', 'customer_id'];
for (const t of ['proposal_items']) {
  registerHooks(t, {
    afterSave(db, row, { user }) { relock(db, row.proposal_id, user); },
    afterDelete(db, row, { user } = {}) { relock(db, row.proposal_id, user); },
  });
}
/** A change by someone who can't approve sends an approved estimate back for approval. */
function relock(db, proposalId, user) {
  const p = db.prepare('SELECT * FROM proposals WHERE id = ?').get(proposalId);
  if (!p || p.status !== 'draft' || p.approval_status !== 'approved' || !needsApproval(db, user)) return;
  db.prepare("UPDATE proposals SET approval_status = 'needs approval', approved_by = NULL, approved_at = NULL WHERE id = ?").run(p.id);
  askForApproval(db, { ...p, approval_status: 'needs approval' });
}
function askForApproval(db, p) {
  raiseAlert(db, { kind: 'proposal_approval', severity: 'info', roles: approvers(db).join(','), link: `#/proposals/${p.id}`, dedupeHours: 2,
    title: `Estimate to approve: P-${p.number} ${p.title}`, body: `${p.sales_user || 'Someone'} made it. Approve it before it goes to the customer.` });
}
/** Called before sending or signing. */
export function assertApproved(p) {
  if (p.approval_status === 'needs approval') throw new HttpError(409, 'This estimate is waiting for the owner’s approval');
  if (p.approval_status === 'changes requested') throw new HttpError(409, 'The owner asked for changes. Make them and send it for approval again.');
}

// ------------------------------------------------------------------ leads
const isLead = c => c && (c.stage === 'lead' || c.status === 'prospect');
function nextSalesperson(db, officeId) {
  // Salespeople at the lead's office (or with no home office) take turns; anyone if that office has none.
  const all = db.prepare("SELECT id, office_id FROM users WHERE active = 1 AND role = 'sales' ORDER BY id").all();
  const local = officeId ? all.filter(u => u.office_id == null || u.office_id === Number(officeId)) : all;
  const team = (local.length ? local : all).map(u => u.id);
  if (!team.length) return null;
  const last = Number(getSettings(db).lead_rr_last) || 0;
  const next = team.find(id => id > last) || team[0];
  setSetting(db, 'lead_rr_last', String(next));
  return next;
}
function tellAbout(db, c, userIds, why) {
  const people = db.prepare(`SELECT id, name, email, phone FROM users WHERE active = 1 AND id IN (${userIds.map(() => '?').join(',') || 'NULL'})`).all(...userIds);
  const link = `${appUrl(db)}/#/customers/${c.id}`;
  const text = `${why}: ${c.name}${c.phone ? ` · ${c.phone}` : ''}${c.city ? ` · ${c.city}` : ''}`;
  for (const p of people) {
    if (p.email) queue(() => sendEmail(db, { to: p.email, subject: why + `: ${c.name}`, text: `${text}\n\n${c.notes ? `${c.notes}\n\n` : ''}${link}` }));
    if (p.phone && getSettings(db).lead_sms !== '0') queue(() => sendSms(db, { to: p.phone, body: `${text} ${link}`.slice(0, 300) }));
  }
  notifyPush(db, people.map(p => p.id), { title: why, body: `${c.name}${c.phone ? ` · ${c.phone}` : ''}`, url: `/#/customers/${c.id}`, tag: `lead-${c.id}` });
}
registerHooks('customers', {
  beforeSave(db, data, { isCreate, user }) {
    // A new lead gets a salesperson: in turn, if the company works that way.
    if (isCreate && isLead({ stage: data.stage || 'lead', status: data.status }) && !data.salesperson_id && getSettings(db).lead_assign === 'round_robin') {
      data.salesperson_id = nextSalesperson(db, data.office_id || user?.office_id);
    }
  },
  afterSave(db, row, { isCreate, existing }) {
    if (isCreate && isLead(row)) {
      if (row.salesperson_id) tellAbout(db, row, [row.salesperson_id], 'New lead assigned to you');
      else tellAbout(db, row, db.prepare("SELECT id FROM users WHERE active = 1 AND role = 'sales'").all().map(u => u.id), 'New lead');
    } else if (!isCreate && row.salesperson_id && row.salesperson_id !== existing?.salesperson_id) {
      tellAbout(db, row, [row.salesperson_id], 'Customer assigned to you');
    }
  },
});

// ------------------------------------------------------------------ signed → schedule
export function signedAlert(db, p, out) {
  raiseAlert(db, { kind: 'proposal_signed', severity: 'warn', roles: 'owner,admin', link: out.service_call_id ? `#/calls/${out.service_call_id}` : `#/proposals/${p.id}`,
    title: `Signed: P-${p.number} ${p.title}${out.service_call_id ? ' — schedule the install' : ''}`, body: `${p.signed_by || 'The customer'} signed${p.po_number ? ` (PO ${p.po_number})` : ''}.` });
  const office = db.prepare("SELECT id FROM users WHERE active = 1 AND role IN ('owner','admin')").all().map(u => u.id);
  notifyPush(db, office, { title: `Signed: ${p.title}`, body: out.service_call_id ? 'The install job is ready to schedule.' : 'Agreement signed.', url: out.service_call_id ? `/#/calls/${out.service_call_id}` : `/#/proposals/${p.id}`, tag: `signed-${p.id}` });
}

// ------------------------------------------------------------------ routes
export function registerSalesFlowRoutes(r) {
  r('POST', '/api/proposals/:id/approval', G.manage, ({ db, params, body, user }) => {
    if (!approvers(db).includes(user.role)) throw new HttpError(403, 'Only the owner approves estimates');
    const p = db.prepare('SELECT * FROM proposals WHERE id = ?').get(Number(params.id));
    if (!p) throw new HttpError(404, 'Not found');
    const approve = body.decision !== 'changes';
    const note = String(body.note || '').trim().slice(0, 1000);
    if (!approve && !note) throw new HttpError(400, 'Say what needs to change');
    db.prepare('UPDATE proposals SET approval_status = ?, approved_by = ?, approved_at = ?, approval_note = ? WHERE id = ?')
      .run(approve ? 'approved' : 'changes requested', user.name, nowLocal(), note || null, p.id);
    audit(db, user, approve ? 'approve estimate' : 'estimate changes requested', 'proposals', p.id, note || null);
    // Tell whoever made it.
    const maker = db.prepare('SELECT id, name, email FROM users WHERE id = COALESCE(?, (SELECT id FROM users WHERE name = ? LIMIT 1))').get(p.salesperson_id ?? null, p.sales_user || '');
    if (maker) {
      const subject = approve ? `Approved: P-${p.number} ${p.title} — you can send it` : `Changes needed: P-${p.number} ${p.title}`;
      if (maker.email) queue(() => sendEmail(db, { to: maker.email, subject, text: `${user.name} ${approve ? 'approved your estimate' : `asked for changes:\n\n${note}`}\n\n${appUrl(db)}/#/proposals/${p.id}` }));
      notifyPush(db, [maker.id], { title: subject, body: note || '', url: `/#/proposals/${p.id}`, tag: `approval-${p.id}` });
    }
    return { ok: true, approval_status: approve ? 'approved' : 'changes requested' };
  });
  r('POST', '/api/proposals/:id/resubmit', G.sales, ({ db, params }) => {
    const p = db.prepare('SELECT * FROM proposals WHERE id = ?').get(Number(params.id));
    if (!p || p.approval_status !== 'changes requested') throw new HttpError(409, 'Nothing to resubmit');
    db.prepare("UPDATE proposals SET approval_status = 'needs approval' WHERE id = ?").run(p.id);
    askForApproval(db, p);
    return { ok: true };
  });
  // The customer's purchase order document
  r('POST', '/api/proposals/:id/po', G.salesOrBilling, ({ db, params, body, user }) => {
    const p = db.prepare('SELECT id FROM proposals WHERE id = ?').get(Number(params.id));
    if (!p) throw new HttpError(404, 'Not found');
    const poNumber = String(body.po_number || '').trim().slice(0, 60);
    if (!body.data) {
      if (!poNumber) throw new HttpError(400, 'Enter the PO number or choose the document');
      db.prepare('UPDATE proposals SET po_number = ? WHERE id = ?').run(poNumber, p.id);
    } else {
    const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(String(body.data || ''));
    if (!m) throw new HttpError(400, 'Choose a PDF or photo of the purchase order');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 15e6) throw new HttpError(413, 'That file is too big (15 MB max)');
    const okType = buf.subarray(0, 5).toString() === '%PDF-' || (buf[0] === 0xff && buf[1] === 0xd8) || buf.subarray(1, 4).toString() === 'PNG';
    if (!okType) throw new HttpError(400, 'A PDF, JPG or PNG, please');
    const key = saveDocument(buf);
    db.prepare('UPDATE proposals SET po_file_key = ?, po_file_name = ?, po_number = COALESCE(NULLIF(?, \'\'), po_number) WHERE id = ?')
      .run(key, String(body.name || 'purchase-order').slice(0, 120), poNumber, p.id);
    }
    // Already signed: the PO goes onto the install job and its invoices too.
    const now = db.prepare('SELECT po_number, service_call_id, invoice_id FROM proposals WHERE id = ?').get(p.id);
    if (now.po_number) {
      if (now.service_call_id) db.prepare("UPDATE service_calls SET po_number = ? WHERE id = ? AND COALESCE(po_number,'') = ''").run(now.po_number, now.service_call_id);
      db.prepare(`UPDATE invoices SET po_number = ? WHERE COALESCE(po_number,'') = '' AND status IN ('draft','sent','partial') AND (id = ? OR service_call_id = ?)`).run(now.po_number, now.invoice_id ?? -1, now.service_call_id ?? -1);
    }
    audit(db, user, 'attach purchase order', 'proposals', p.id);
    return { ok: true };
  });
  r('GET', '/api/proposals/:id/po', G.salesOrBilling, ({ db, params, res }) => {
    const p = db.prepare('SELECT po_file_key, po_file_name FROM proposals WHERE id = ?').get(Number(params.id));
    const buf = readDocument(p?.po_file_key);
    if (!buf) throw new HttpError(404, 'No purchase order attached');
    const type = buf.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : buf[0] === 0xff ? 'image/jpeg' : 'image/png';
    res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': `inline; filename="${String(p.po_file_name || 'purchase-order').replace(/[^\w.-]/g, '_')}"`, 'Cache-Control': 'private, no-store' });
    res.end(buf);
    return undefined;
  });
  r('GET', '/api/estimate-approvers', G.staff, ({ db, user }) => ({ can_approve: approvers(db).includes(user.role), required: getSettings(db).proposal_approval !== '0' }));
  r('GET', '/api/sales-team', G.staff, ({ db }) => db.prepare("SELECT id, name FROM users WHERE active = 1 AND role IN ('sales','owner','admin') ORDER BY name").all());
}
