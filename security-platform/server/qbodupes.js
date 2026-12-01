// Keeping QuickBooks free of duplicates.
//  * Customers: before one is created in QuickBooks we look for it there by name (ignoring case,
//    punctuation, "Inc"/"LLC", "Smith, John" vs "John Smith"), email and phone. One clear match is
//    linked; several possible matches stop the sync for that customer so a person can pick.
//  * Invoices: an invoice number already used in QuickBooks is linked if it's the same invoice
//    (customer and total), otherwise it's stopped with a clear message rather than posted twice.
//  * A check the office can run any time, before switching on the sync.
import { getSettings, setSetting } from './db.js';
import { HttpError, round2 } from './resources.js';
import { audit } from './security.js';
import { G } from '../public/js/schema.js';

const SUFFIX = /\b(inc|llc|l\.l\.c|ltd|co|corp|corporation|company|the)\b\.?/g;
export function normName(s) {
  let n = String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '');
  // "Smith, John" → "john smith"
  const m = /^([^,]+),\s*([^,]+)$/.exec(n);
  if (m && !/\b(inc|llc|ltd|corp)\b/.test(m[2])) n = `${m[2]} ${m[1]}`;
  return n.replace(SUFFIX, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).sort().join(' ');
}
export const normPhone = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
export const normEmail = e => { const x = String(e || '').trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x) ? x : ''; };

// ------------------------------------------------------------------ QuickBooks customer list (cached)
let cache = null; // { at, list }
export function forgetQboCustomers() { cache = null; }
export async function qboCustomers(db, { fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < 10 * 60e3) return cache.list;
  const { qboQuery } = await import('./quickbooks.js');
  const list = [];
  for (let start = 1; start < 50000; start += 1000) {
    const r = await qboQuery(db, `select Id, SyncToken, DisplayName, CompanyName, GivenName, FamilyName, PrimaryEmailAddr, PrimaryPhone, Mobile, Active from Customer where Active in (true, false) startposition ${start} maxresults 1000`);
    const page = r.Customer || [];
    list.push(...page.map(c => ({ id: String(c.Id), syncToken: c.SyncToken, name: c.DisplayName || '', active: c.Active !== false,
      keys: { name: normName(c.DisplayName), company: normName(c.CompanyName), person: normName([c.GivenName, c.FamilyName].filter(Boolean).join(' ')),
        email: normEmail(c.PrimaryEmailAddr?.Address), phone: normPhone(c.PrimaryPhone?.FreeFormNumber), mobile: normPhone(c.Mobile?.FreeFormNumber) } })));
    if (page.length < 1000) break;
  }
  cache = { at: Date.now(), list };
  return list;
}
export function rememberQboCustomer(c) { if (cache) cache.list.push({ id: String(c.Id), syncToken: c.SyncToken, name: c.DisplayName, active: true, keys: { name: normName(c.DisplayName), email: normEmail(c.PrimaryEmailAddr?.Address), phone: normPhone(c.PrimaryPhone?.FreeFormNumber) } }); }

/** QuickBooks customers that could be this one, strongest reason first. */
export function candidatesFor(c, list) {
  const name = normName(c.name), email = normEmail(c.email), phones = [normPhone(c.phone), normPhone(c.alt_phone)].filter(Boolean);
  const out = [];
  for (const q of list) {
    const k = q.keys;
    const sameName = name && [k.name, k.company, k.person].includes(name);
    const sameEmail = email && k.email === email;
    const samePhone = phones.length && phones.some(p => p === k.phone || p === k.mobile);
    if (!sameName && !sameEmail && !samePhone) continue;
    const why = [sameName && 'name', sameEmail && 'email', samePhone && 'phone'].filter(Boolean);
    // A shared phone or email alone (family members, a property manager) is only a "maybe".
    out.push({ id: q.id, name: q.name, active: q.active, why, strong: sameName });
  }
  return out.sort((a, b) => b.why.length - a.why.length);
}

/** Pick the QuickBooks customer for a local one, or say why we can't. */
export async function matchCustomer(db, c) {
  const list = await qboCustomers(db);
  const cands = candidatesFor(c, list);
  const strong = cands.filter(x => x.strong);
  if (strong.length === 1) return { id: strong[0].id, syncToken: list.find(q => q.id === strong[0].id)?.syncToken };
  if (strong.length > 1) throw new HttpError(409, `QuickBooks has ${strong.length} customers named like “${c.name}” (${strong.map(x => x.name).join(', ')}). Pick the right one under Accounting → Duplicate check.`);
  // No name match but the same email/phone: probably the same customer under another name.
  if (cands.length) throw new HttpError(409, `“${c.name}” may already be in QuickBooks as ${cands.slice(0, 3).map(x => `“${x.name}” (same ${x.why.join(' & ')})`).join(', ')}. Link it or confirm it’s new under Accounting → Duplicate check.`);
  return null;
}

// ------------------------------------------------------------------ invoices
/** An invoice number already in QuickBooks: same invoice → link it; another one → stop. */
export async function existingInvoice(db, inv, customerRef) {
  const { qboQuery, qstr } = await import('./quickbooks.js');
  const found = (await qboQuery(db, `select Id, SyncToken, CustomerRef, TotalAmt from Invoice where DocNumber = '${qstr(inv.number)}'`)).Invoice || [];
  if (!found.length) return null;
  const same = found.find(f => String(f.CustomerRef?.value) === String(customerRef) && Math.abs(round2(f.TotalAmt) - round2(inv.total)) < 0.01);
  if (same) return same;
  throw new HttpError(409, `Invoice number ${inv.number} is already used in QuickBooks by a different invoice. Raise the next invoice number (Settings → Invoices) above QuickBooks’ numbers, or renumber this invoice.`);
}

// ------------------------------------------------------------------ the check
export async function duplicateCheck(db) {
  const list = await qboCustomers(db, { fresh: true });
  const mapped = new Map(db.prepare("SELECT local_id, qbo_id FROM qbo_map WHERE entity = 'customer' AND qbo_id IS NOT NULL AND qbo_id NOT LIKE 'skip:%'").all().map(r => [r.local_id, r.qbo_id]));
  const confirmedNew = new Set(db.prepare("SELECT local_id FROM qbo_map WHERE entity = 'customer' AND qbo_id = 'new'").all().map(r => r.local_id));
  const customers = db.prepare("SELECT id, name, email, phone, alt_phone, status FROM customers WHERE status <> 'inactive' OR id IN (SELECT customer_id FROM invoices) ORDER BY name").all();
  const toReview = [];
  let willLink = 0, willCreate = 0;
  for (const c of customers) {
    if (mapped.has(c.id) || confirmedNew.has(c.id)) continue;
    const cands = candidatesFor(c, list);
    const strong = cands.filter(x => x.strong);
    if (strong.length === 1) { willLink++; continue; }
    if (!cands.length) { willCreate++; continue; }
    toReview.push({ id: c.id, name: c.name, email: c.email, phone: c.phone, candidates: cands.slice(0, 5) });
  }
  // Duplicates already inside QuickBooks (same name, or same email).
  const groups = new Map();
  for (const q of list.filter(x => x.active)) {
    for (const k of [q.keys.name && `n:${q.keys.name}`, q.keys.email && `e:${q.keys.email}`].filter(Boolean)) {
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ id: q.id, name: q.name });
    }
  }
  const seen = new Set();
  const qboDupes = [...groups.entries()].filter(([, g]) => g.length > 1).map(([k, g]) => ({ reason: k.startsWith('e:') ? `same email (${k.slice(2)})` : 'same name', customers: g }))
    .filter(g => { const sig = g.customers.map(c => c.id).sort().join(','); if (seen.has(sig)) return false; seen.add(sig); return true; }).slice(0, 100);
  // Invoice numbers: our next number vs the highest number in QuickBooks.
  const { qboQuery } = await import('./quickbooks.js');
  let qboMax = 0;
  for (let start = 1; start < 100000; start += 1000) {
    const page = (await qboQuery(db, `select DocNumber from Invoice startposition ${start} maxresults 1000`)).Invoice || [];
    for (const i of page) { const n = Number(String(i.DocNumber || '').replace(/\D/g, '')); if (/^\d+$/.test(String(i.DocNumber || '')) && n > qboMax) qboMax = n; }
    if (page.length < 1000) break;
  }
  const next = Number(getSettings(db).invoice_next_number) || 1001;
  return {
    customers: { total: customers.length, linked: mapped.size, will_link: willLink, will_create: willCreate, to_review: toReview },
    qbo_duplicates: qboDupes,
    invoice_numbers: { next, qbo_highest: qboMax, safe: next > qboMax, suggested: Math.max(next, qboMax + 1) },
  };
}

export function registerQboDupeRoutes(r) {
  r('GET', '/api/qbo/duplicate-check', G.billing, ({ db }) => duplicateCheck(db));
  // Link a local customer to a QuickBooks customer, or confirm it's new (so it's created).
  r('POST', '/api/qbo/link-customer', G.billing, ({ db, body, user }) => {
    const id = Number(body.customer_id);
    if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(id)) throw new HttpError(404, 'Customer not found');
    const qboId = body.create_new ? 'new' : String(body.qbo_id || '').replace(/\D/g, '');
    if (!qboId) throw new HttpError(400, 'Choose the QuickBooks customer');
    db.prepare(`INSERT INTO qbo_map (entity, local_id, qbo_id, synced_at, error) VALUES ('customer', ?, ?, datetime('now','localtime'), NULL)
      ON CONFLICT(entity, local_id) DO UPDATE SET qbo_id = excluded.qbo_id, error = NULL, synced_at = excluded.synced_at`).run(id, qboId);
    // Retry anything of theirs that was held back.
    db.prepare("UPDATE qbo_map SET dirty = 1 WHERE entity = 'invoice' AND error IS NOT NULL AND local_id IN (SELECT id FROM invoices WHERE customer_id = ?)").run(id);
    audit(db, user, body.create_new ? 'quickbooks: confirm new customer' : 'quickbooks: link customer', 'customers', id, body.create_new ? null : `QBO ${qboId}`);
    return { ok: true };
  });
  r('POST', '/api/qbo/invoice-number', G.manage, ({ db, body, user }) => {
    const n = Math.floor(Number(body.next));
    if (!(n > 0)) throw new HttpError(400, 'Enter a number');
    const cur = Number(getSettings(db).invoice_next_number) || 1001;
    if (n < cur) throw new HttpError(400, `Invoice numbers only go up (the next one is ${cur}).`);
    setSetting(db, 'invoice_next_number', String(n));
    audit(db, user, 'set next invoice number', 'invoices', null, String(n));
    return { ok: true, next: n };
  });
}
