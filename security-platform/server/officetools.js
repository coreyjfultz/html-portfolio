// Office tools:
//  * Subscriptions: every recurring charge in one list (like WorkHorse's "All Subscriptions"), with
//    RMR totals, what bills last / this / next month, bulk "days in advance", and CSV.
//  * Product history: every invoice, signed proposal and job a product was sold on.
//  * Equipment search: which customers have a brand or model (Alarm.com, Alula, a panel model…).
//  * Duplicate customers: same name, phone, email or address — merge them or mark "not duplicates".
//  * Agreement audit: monitored customers with no signed agreement on file.
//  * Email opens: a tiny image in each email tells us when it was opened.
//  * Move customers to an office in bulk, by city or ZIP.
import { getSettings, tx } from './db.js';
import { HttpError, round2, todayLocal, addDays, nowLocal, assertCustomerVisible } from './resources.js';
import { audit } from './security.js';
import { chargeDue } from './autobill.js';
import { normName, normPhone, normEmail } from './qbodupes.js';
import { G, RESOURCES, BILLING_FREQ } from '../public/js/schema.js';
import { moveOpenWork } from './offices.js';

const monthsOf = ch => BILLING_FREQ[ch.frequency]?.months || 1;
const addMonthsP = (p, n) => { const d = new Date(Date.UTC(+p.slice(0, 4), +p.slice(5, 7) - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };

// ------------------------------------------------------------------ subscriptions
export function subscriptions(db, today = todayLocal()) {
  const s = getSettings(db);
  const def = Math.max(0, Number(s.bill_days_ahead ?? 10) || 0);
  const rows = db.prepare(`SELECT rc.*, c.name AS customer, c.type AS customer_type, c.status AS customer_status, c.account_number,
      l.name AS site_name, COALESCE(l.address, c.service_address, c.billing_address) AS address,
      TRIM(COALESCE(l.city, c.service_city, c.city, '') || ', ' || COALESCE(l.state, c.service_state, c.state, '') || ' ' || COALESCE(l.zip, c.service_zip, c.zip, ''), ', ') AS address2
    FROM recurring_charges rc JOIN customers c ON c.id = rc.customer_id LEFT JOIN locations l ON l.id = rc.site_id ORDER BY c.name COLLATE NOCASE, rc.id`).all()
    .map(r => ({ ...r, status: r.active && r.customer_status !== 'inactive' ? 'live' : r.cancel_date ? 'canceled' : 'inactive', months: monthsOf(r),
      days_in_advance_used: r.days_in_advance == null || r.days_in_advance === '' ? def : Number(r.days_in_advance) }));
  const live = rows.filter(r => r.status === 'live');
  const rmr = round2(live.reduce((t, r) => t + (Number(r.amount) || 0), 0));
  const month = today.slice(0, 7);
  const scheduled = p => {
    const due = live.filter(r => chargeDue(r, p));
    const by = f => { const x = due.filter(r => r.frequency === f); return { count: x.length, amount: round2(x.reduce((t, r) => t + r.amount * r.months, 0)) }; };
    return { period: p, count: due.length, amount: round2(due.reduce((t, r) => t + r.amount * r.months, 0)), rmr: round2(due.reduce((t, r) => t + Number(r.amount), 0)),
      monthly: by('monthly'), quarterly: by('quarterly'), semiannual: by('semiannual'), annual: by('annual'),
      invoiced: round2(db.prepare("SELECT COALESCE(SUM(total),0) AS s FROM invoices WHERE kind = 'monthly' AND period = ? AND status <> 'void'").get(p).s) };
  };
  // The next day automatic billing makes invoices, and how much.
  let next = null;
  for (let k = 0; k <= 13 && !next; k++) {
    const p = addMonthsP(month, k);
    const groups = new Map();
    for (const r of live) {
      if (!chargeDue(r, p)) continue;
      const day = addDays(`${p}-01`, -r.days_in_advance_used);
      if (day < today) continue;
      const g = groups.get(day) || { date: day, period: p, count: 0, amount: 0 };
      g.count++; g.amount = round2(g.amount + r.amount * r.months);
      groups.set(day, g);
    }
    if (groups.size) next = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date))[0];
  }
  return {
    rows,
    summary: { count: rows.length, live: live.length, rmr, annual: round2(rmr * 12), average: live.length ? round2(rmr / live.length) : 0, next,
      last: scheduled(addMonthsP(month, -1)), this: scheduled(month), next_month: scheduled(addMonthsP(month, 1)), auto_billing: s.auto_billing === '1' },
  };
}

// ------------------------------------------------------------------ product history
export function productSales(db, itemId) {
  const item = db.prepare('SELECT id, name, sku FROM inventory_items WHERE id = ?').get(itemId);
  if (!item) throw new HttpError(404, 'Product not found');
  // Lines linked to the product, plus older lines that name it (by SKU, or the exact name).
  const byText = item.sku && item.sku.length >= 3 ? 'ii.description LIKE ?' : 'ii.description = ?';
  const textArg = item.sku && item.sku.length >= 3 ? `%${item.sku}%` : item.name;
  const invoices = db.prepare(`SELECT i.id AS invoice_id, i.number, i.issue_date, i.status, i.customer_id, c.name AS customer, ii.description, ii.qty, ii.unit_price, ROUND(ii.qty * ii.unit_price, 2) AS amount,
      ii.item_id IS NOT NULL AS linked
    FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id JOIN customers c ON c.id = i.customer_id
    WHERE i.status <> 'void' AND (ii.item_id = ? OR (ii.item_id IS NULL AND ${byText})) ORDER BY i.issue_date DESC, i.id DESC LIMIT 1000`).all(item.id, textArg);
  const proposals = db.prepare(`SELECT p.id AS proposal_id, p.number, p.title, p.status, substr(COALESCE(p.signed_at, p.created_at),1,10) AS date, p.customer_id, c.name AS customer, pi.qty, pi.unit_price
    FROM proposal_items pi JOIN proposals p ON p.id = pi.proposal_id JOIN customers c ON c.id = p.customer_id WHERE pi.item_id = ? ORDER BY p.id DESC LIMIT 500`).all(item.id);
  const jobs = db.prepare(`SELECT sc.id AS service_call_id, sc.number, sc.title, sc.status, substr(COALESCE(sc.completed_at, sc.scheduled_start, sc.created_at),1,10) AS date, sc.customer_id, c.name AS customer, p.qty
    FROM service_call_parts p JOIN service_calls sc ON sc.id = p.service_call_id JOIN customers c ON c.id = sc.customer_id WHERE p.item_id = ? ORDER BY sc.id DESC LIMIT 500`).all(item.id);
  const installed = db.prepare(`SELECT e.id, e.customer_id, c.name AS customer, e.serial_number, e.install_date, e.status FROM installed_equipment e JOIN customers c ON c.id = e.customer_id WHERE e.item_id = ? ORDER BY e.id DESC LIMIT 500`).all(item.id);
  return { item, invoices, proposals, jobs, installed,
    totals: { qty: round2(invoices.reduce((t, r) => t + r.qty, 0)), amount: round2(invoices.reduce((t, r) => t + r.amount, 0)), customers: new Set(invoices.map(r => r.customer_id)).size } };
}

// ------------------------------------------------------------------ equipment search
const SEARCH_TABLES = ['alarm_systems', 'monitoring_accounts', 'camera_systems', 'fire_systems', 'installed_equipment', 'recurring_charges'];
const SKIP = /pass|code|password|username|ip_address|port|secret|token|key$/;
export function equipmentSearch(db, q, user) {
  const term = String(q || '').trim();
  if (term.length < 2) return [];
  const out = [];
  for (const t of SEARCH_TABLES) {
    const def = RESOURCES[t];
    const fields = def.fields.filter(f => ['text', 'textarea', 'select'].includes(f.type) && !SKIP.test(f.name) && !f.hidden);
    if (!fields.length) continue;
    const where = fields.map(f => `x."${f.name}" LIKE ?`).join(' OR ');
    const rows = db.prepare(`SELECT x.*, c.name AS customer_name, c.type AS customer_type, c.status AS customer_status, c.phone AS customer_phone, l.name AS site_name
      FROM "${t}" x JOIN customers c ON c.id = x.customer_id LEFT JOIN locations l ON l.id = x.site_id WHERE ${where} LIMIT 500`).all(...fields.map(() => `%${term}%`));
    for (const r of rows) {
      try { assertCustomerVisible(db, user, r.customer_id); } catch { continue; }
      const hits = fields.filter(f => String(r[f.name] ?? '').toLowerCase().includes(term.toLowerCase())).map(f => ({ field: f.label, value: String(r[f.name]).slice(0, 160) }));
      out.push({ table: t, kind: def.singular, id: r.id, customer_id: r.customer_id, customer: r.customer_name, customer_type: r.customer_type, customer_status: r.customer_status, phone: r.customer_phone, site: r.site_name, hits });
    }
  }
  return out.sort((a, b) => a.customer.localeCompare(b.customer));
}

// ------------------------------------------------------------------ duplicate customers
const normAddr = (a, zip) => {
  const s = String(a || '').toLowerCase().replace(/\b(street)\b/g, 'st').replace(/\b(avenue)\b/g, 'ave').replace(/\b(road)\b/g, 'rd').replace(/\b(drive)\b/g, 'dr').replace(/\b(lane)\b/g, 'ln').replace(/\b(court)\b/g, 'ct')
    .replace(/\b(north)\b/g, 'n').replace(/\b(south)\b/g, 's').replace(/\b(east)\b/g, 'e').replace(/\b(west)\b/g, 'w').replace(/[^a-z0-9]+/g, ' ').trim();
  return s.length >= 6 && /\d/.test(s) ? `${s}|${String(zip || '').slice(0, 5)}` : '';
};
export function duplicateCustomers(db) {
  const custs = db.prepare('SELECT id, name, type, status, stage, email, phone, alt_phone, billing_address, city, zip, created_at FROM customers').all();
  const dismissed = new Set(db.prepare('SELECT a, b FROM customer_not_dupes').all().map(r => `${r.a}:${r.b}`));
  const index = new Map();
  const add = (k, c) => { if (!index.has(k)) index.set(k, []); index.get(k).push(c.id); };
  for (const c of custs) {
    const n = normName(c.name); if (n.length >= 4) add(`name|${n}`, c);
    for (const p of [normPhone(c.phone), normPhone(c.alt_phone)]) if (p) add(`phone|${p}`, c);
    const e = normEmail(c.email); if (e) add(`email|${e}`, c);
    const a = normAddr(c.billing_address, c.zip); if (a) add(`address|${a}`, c);
  }
  // Pairs that share something (a value shared by many customers — a property manager's number — is ignored).
  const pairs = new Map();
  for (const [k, ids] of index) {
    const uniq = [...new Set(ids)];
    if (uniq.length < 2 || uniq.length > 6) continue;
    for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) {
      const [a, b] = uniq[i] < uniq[j] ? [uniq[i], uniq[j]] : [uniq[j], uniq[i]];
      if (dismissed.has(`${a}:${b}`)) continue;
      const key = `${a}:${b}`;
      if (!pairs.has(key)) pairs.set(key, new Set());
      pairs.get(key).add(k.split('|')[0]);
    }
  }
  // Group connected pairs.
  const parent = new Map();
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const reasons = new Map();
  for (const [key, why] of pairs) {
    const [a, b] = key.split(':').map(Number);
    for (const x of [a, b]) if (!parent.has(x)) parent.set(x, x);
    parent.set(find(a), find(b));
    reasons.set(key, [...why]);
  }
  const groups = new Map();
  for (const x of parent.keys()) { const r = find(x); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(x); }
  const byId = new Map(custs.map(c => [c.id, c]));
  const counts = db.prepare(`SELECT (SELECT COUNT(*) FROM invoices WHERE customer_id = ?) AS invoices, (SELECT COUNT(*) FROM service_calls WHERE customer_id = ?) AS jobs,
    (SELECT COUNT(*) FROM recurring_charges WHERE customer_id = ? AND active = 1) AS subscriptions`);
  return [...groups.values()].map(ids => {
    const why = new Set();
    for (const [key, w] of reasons) { const [a, b] = key.split(':').map(Number); if (ids.includes(a) && ids.includes(b)) w.forEach(x => why.add(x)); }
    const strength = (why.has('name') ? 2 : 0) + (why.has('email') ? 2 : 0) + (why.has('phone') ? 1 : 0) + (why.has('address') ? 1 : 0);
    return { reasons: [...why], strength, customers: ids.map(id => ({ ...byId.get(id), ...counts.get(id, id, id) })).sort((a, b) => a.id - b.id) };
  }).filter(g => g.strength >= 2).sort((a, b) => b.strength - a.strength || a.customers[0].name.localeCompare(b.customers[0].name)).slice(0, 300);
}

/** Move everything from one customer onto another, fill in what the kept one is missing, then delete the duplicate. */
export function mergeCustomers(db, keepId, dupId, user) {
  keepId = Number(keepId); dupId = Number(dupId);
  if (!keepId || !dupId || keepId === dupId) throw new HttpError(400, 'Choose two different customers');
  const keep = db.prepare('SELECT * FROM customers WHERE id = ?').get(keepId);
  const dup = db.prepare('SELECT * FROM customers WHERE id = ?').get(dupId);
  if (!keep || !dup) throw new HttpError(404, 'Customer not found');
  const moved = {};
  const notes = [];
  tx(db, () => {
    // Every column that points at a customer, found from the database itself so nothing is missed.
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map(r => r.name);
    for (const t of tables) {
      const fkCols = db.prepare(`PRAGMA foreign_key_list("${t}")`).all().filter(f => f.table === 'customers').map(f => f.from);
      const cols = new Set(fkCols);
      if (t !== 'customers' && db.prepare(`PRAGMA table_info("${t}")`).all().some(c => c.name === 'customer_id')) cols.add('customer_id');
      for (const col of cols) {
        const n = db.prepare(`UPDATE OR IGNORE "${t}" SET "${col}" = ? WHERE "${col}" = ?`).run(keepId, dupId).changes;
        if (n) moved[t] = (moved[t] || 0) + n;
        // Rows that couldn't move (the kept customer already has one, e.g. a portal login) go with the duplicate.
        const left = db.prepare(`SELECT COUNT(*) AS n FROM "${t}" WHERE "${col}" = ?`).get(dupId).n;
        if (left) notes.push(`${left} ${t.replace(/_/g, ' ')} kept on the duplicate (the kept customer already had one)`);
      }
    }
    db.prepare("UPDATE customers SET parent_id = NULL WHERE id = ? AND parent_id = ?").run(keepId, keepId);
    // Links the importer and QuickBooks keep by customer id.
    db.prepare("UPDATE OR IGNORE import_map SET local_id = ? WHERE tbl = 'customers' AND local_id = ?").run(keepId, dupId);
    const qKeep = db.prepare("SELECT qbo_id FROM qbo_map WHERE entity = 'customer' AND local_id = ?").get(keepId);
    const qDup = db.prepare("SELECT qbo_id FROM qbo_map WHERE entity = 'customer' AND local_id = ?").get(dupId);
    if (qDup?.qbo_id && !qKeep?.qbo_id) db.prepare("UPDATE OR REPLACE qbo_map SET local_id = ? WHERE entity = 'customer' AND local_id = ?").run(keepId, dupId);
    else if (qDup?.qbo_id && qKeep?.qbo_id && qDup.qbo_id !== qKeep.qbo_id && !/^(skip:|new)/.test(qDup.qbo_id)) notes.push('Both were in QuickBooks as separate customers: merge them in QuickBooks too (Customers → edit the duplicate → change its name to match the other).');
    db.prepare("DELETE FROM qbo_map WHERE entity = 'customer' AND local_id = ?").run(dupId);
    db.prepare("UPDATE audit_log SET record_id = ? WHERE resource = 'customers' AND record_id = ?").run(keepId, dupId);
    // Fill in what the kept customer is missing.
    const fill = {};
    for (const [k, v] of Object.entries(dup)) {
      if (['id', 'created_at', 'updated_at', 'notes', 'name'].includes(k)) continue;
      if ((keep[k] == null || keep[k] === '') && v != null && v !== '') fill[k] = v;
    }
    if (dup.email && keep.email && normEmail(dup.email) !== normEmail(keep.email)) notes.push(`Other email: ${dup.email}`);
    if (dup.phone && keep.phone && normPhone(dup.phone) !== normPhone(keep.phone) && !keep.alt_phone) fill.alt_phone = dup.phone;
    const extra = [dup.notes, dup.name !== keep.name ? `Also known as: ${dup.name}` : ''].filter(Boolean).join('\n');
    if (extra) fill.notes = [keep.notes, `— Merged from customer #${dup.id} on ${todayLocal()} —\n${extra}`].filter(Boolean).join('\n\n');
    const keys = Object.keys(fill);
    if (keys.length) db.prepare(`UPDATE customers SET ${keys.map(k => `"${k}" = ?`).join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...keys.map(k => fill[k]), keepId);
    db.prepare('DELETE FROM customer_not_dupes WHERE a = ? OR b = ?').run(dupId, dupId);
    db.prepare('DELETE FROM customers WHERE id = ?').run(dupId);
    audit(db, user, 'merge customers', 'customers', keepId, `#${dupId} ${dup.name} merged into #${keepId} ${keep.name}: ${Object.entries(moved).map(([t, n]) => `${n} ${t}`).join(', ') || 'no records'}`);
  });
  return { ok: true, kept: keepId, moved, notes };
}

// ------------------------------------------------------------------ agreement audit
const MONITORED = "(rc.system_type IN ('alarm','fire alarm','sprinkler') OR lower(rc.description) LIKE '%monitor%' OR lower(COALESCE(rc.products,'')) LIKE '%monitor%')";
export function agreementAudit(db) {
  return db.prepare(`SELECT c.id, c.name, c.type, c.phone, c.email, c.account_number,
      ROUND(SUM(rc.amount), 2) AS rmr, GROUP_CONCAT(DISTINCT rc.system_type) AS systems, MIN(rc.created_at) AS since,
      (SELECT MAX(signed_at) FROM proposals p WHERE p.customer_id = c.id AND p.status = 'signed') AS last_signed
    FROM customers c JOIN recurring_charges rc ON rc.customer_id = c.id AND rc.active = 1 AND ${MONITORED}
    WHERE c.status = 'active' AND COALESCE(c.agreement_on_file, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM proposals p WHERE p.customer_id = c.id AND p.status = 'signed' AND p.kind IN ('monitoring agreement','installation agreement','service agreement'))
    GROUP BY c.id ORDER BY c.type DESC, rmr DESC`).all();
}

// ------------------------------------------------------------------ email opens
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

export function registerOfficeToolRoutes(r) {
  r('GET', '/api/public/o/:token', null, ({ db, params, res }) => {
    const t = String(params.token || '').replace(/\.gif$/, '');
    if (/^[\w-]{16,40}$/.test(t)) db.prepare("UPDATE notifications SET opened_at = COALESCE(opened_at, ?), open_count = COALESCE(open_count, 0) + 1 WHERE open_token = ?").run(nowLocal(), t);
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': GIF.length, 'Cache-Control': 'no-store, max-age=0' });
    res.end(GIF);
    return undefined;
  });

  r('GET', '/api/subscriptions', G.salesOrBilling, ({ db }) => subscriptions(db));
  r('POST', '/api/subscriptions/bulk', G.billing, ({ db, body, user }) => {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean);
    if (!ids.length) throw new HttpError(400, 'Choose at least one subscription');
    const days = body.days_in_advance === '' || body.days_in_advance == null ? null : Math.round(Number(body.days_in_advance));
    if (days != null && !(days >= 0 && days <= 90)) throw new HttpError(400, 'Days in advance: 0 to 90');
    const n = db.prepare(`UPDATE recurring_charges SET days_in_advance = ?, updated_at = datetime('now','localtime') WHERE id IN (${ids.map(() => '?').join(',')})`).run(days, ...ids).changes;
    audit(db, user, 'bulk days in advance', 'recurring_charges', null, `${n} set to ${days ?? 'default'}`);
    return { ok: true, updated: n };
  });

  r('GET', '/api/inventory/:id/sales', G.staff, ({ db, params }) => productSales(db, Number(params.id)));
  r('GET', '/api/equipment-search', G.staff, ({ db, query, user }) => equipmentSearch(db, query.q, user));

  r('GET', '/api/customers/duplicates', G.manage, ({ db }) => duplicateCustomers(db));
  r('POST', '/api/customers/merge', G.manage, ({ db, body, user }) => mergeCustomers(db, body.keep_id, body.merge_id, user));
  r('POST', '/api/customers/not-duplicates', G.manage, ({ db, body, user }) => {
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean))].sort((a, b) => a - b);
    if (ids.length < 2) throw new HttpError(400, 'Choose the customers');
    const ins = db.prepare('INSERT OR IGNORE INTO customer_not_dupes (a, b, decided_by) VALUES (?,?,?)');
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) ins.run(ids[i], ids[j], user.name);
    audit(db, user, 'not duplicates', 'customers', ids[0], ids.join(', '));
    return { ok: true };
  });

  r('GET', '/api/agreement-audit', G.salesOrBilling, ({ db }) => agreementAudit(db));

  r('GET', '/api/customers/office-areas', G.manage, ({ db, query }) => officeAreas(db, query));
  r('POST', '/api/customers/office-move/preview', G.manage, ({ db, body }) => officeMovePreview(db, body));
  r('POST', '/api/customers/office-move', G.manage, ({ db, body, user }) => moveCustomersToOffice(db, body.ids, body.office_id, user));
}

// ------------------------------------------------------------------ move customers to an office, by city or ZIP
const normCity = s => String(s || '').toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
const zipOf = z => String(z || '').replace(/\D/g, '').slice(0, 5);
const listOf = v => (Array.isArray(v) ? v : String(v ?? '').split(/[,;\n]/)).map(x => String(x).trim()).filter(Boolean);

/** Each customer's places: their service address (else billing address) and every active site. */
function customerPlaces(db, { fromOffice, excludeOffice, includeInactive }) {
  const where = [includeInactive ? '1=1' : "c.status <> 'inactive'"];
  const args = [];
  if (fromOffice === 'none') where.push('c.office_id IS NULL');
  else if (fromOffice) { where.push('c.office_id = ?'); args.push(Number(fromOffice)); }
  if (Number(excludeOffice)) { where.push('c.office_id IS NOT ?'); args.push(Number(excludeOffice)); }
  const custs = db.prepare(`SELECT c.id, c.name, c.status, c.type, c.office_id, o.name AS office,
      CASE WHEN NULLIF(TRIM(c.service_address),'') IS NOT NULL OR NULLIF(TRIM(c.service_city),'') IS NOT NULL THEN 1 ELSE 0 END AS svc,
      c.service_city, c.service_zip, c.city, c.zip
    FROM customers c LEFT JOIN offices o ON o.id = c.office_id WHERE ${where.join(' AND ')} ORDER BY c.name COLLATE NOCASE`).all(...args);
  const sites = new Map();
  for (const l of db.prepare('SELECT customer_id, name, city, zip FROM locations WHERE COALESCE(active, 1) = 1').all()) {
    if (!sites.has(l.customer_id)) sites.set(l.customer_id, []);
    sites.get(l.customer_id).push({ where: `Site: ${l.name || 'unnamed'}`, city: l.city, zip: l.zip });
  }
  return custs.map(c => ({
    ...c,
    places: [c.svc ? { where: 'Service address', city: c.service_city, zip: c.service_zip } : { where: 'Billing address', city: c.city, zip: c.zip }, ...(sites.get(c.id) || [])]
      .filter(p => p.city || p.zip),
  }));
}

/** Cities and ZIPs customers are in (to pick from), with how many customers each. */
export function officeAreas(db, q = {}) {
  const cities = new Map(), zips = new Map();
  for (const c of customerPlaces(db, { fromOffice: q.from_office_id, excludeOffice: q.exclude_office_id, includeInactive: q.include_inactive === '1' })) {
    const seenC = new Set(), seenZ = new Set();
    for (const p of c.places) {
      const k = normCity(p.city);
      if (k && !seenC.has(k)) { seenC.add(k); const e = cities.get(k) || { city: String(p.city).trim(), n: 0 }; e.n++; cities.set(k, e); }
      const z = zipOf(p.zip);
      if (z.length === 5 && !seenZ.has(z)) { seenZ.add(z); zips.set(z, (zips.get(z) || 0) + 1); }
    }
  }
  return {
    cities: [...cities.values()].sort((a, b) => b.n - a.n || a.city.localeCompare(b.city)),
    zips: [...zips].map(([zip, n]) => ({ zip, n })).sort((a, b) => b.n - a.n || a.zip.localeCompare(b.zip)),
  };
}

/** Customers whose service address, billing address (when there's no service address) or a site is in those cities / ZIPs.
 *  A ZIP shorter than 5 digits matches every ZIP starting with it (473 → 47301–47399). */
export function officeMovePreview(db, b = {}) {
  const to = Number(b.office_id);
  if (!to || !db.prepare("SELECT 1 FROM offices WHERE id = ? AND active = 1 AND kind <> 'warehouse'").get(to)) throw new HttpError(400, 'Pick the office to move them to');
  const cities = new Set(listOf(b.cities).map(normCity));
  const zips = listOf(b.zips).map(z => z.replace(/\D/g, '')).filter(z => z.length >= 3 && z.length <= 5);
  if (!cities.size && !zips.length) throw new HttpError(400, 'Enter at least one city or ZIP (3 to 5 digits)');
  const rows = [];
  for (const c of customerPlaces(db, { fromOffice: b.from_office_id, includeInactive: !!b.include_inactive })) {
    if (c.office_id === to) continue;
    const hits = c.places.filter(p => cities.has(normCity(p.city)) || (zips.length && zips.some(z => zipOf(p.zip).startsWith(z))));
    if (!hits.length) continue;
    rows.push({ id: c.id, name: c.name, status: c.status, type: c.type, office: c.office || null, places: c.places.length,
      matched: hits.map(p => `${p.where} (${[p.city, zipOf(p.zip)].filter(Boolean).join(' ')})`).join('; '),
      partly: hits.length < c.places.length });
  }
  return { count: rows.length, rows };
}

/** Move these customers (and their unstarted jobs and draft quotes) to an office. */
export function moveCustomersToOffice(db, ids, officeId, user) {
  const to = Number(officeId);
  const office = to ? db.prepare("SELECT * FROM offices WHERE id = ? AND active = 1 AND kind <> 'warehouse'").get(to) : null;
  if (!office) throw new HttpError(400, 'Pick the office to move them to');
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Boolean))];
  if (!list.length) throw new HttpError(400, 'No customers chosen');
  if (list.length > 20000) throw new HttpError(400, 'Too many at once');
  const out = { moved: 0, jobs: 0, quotes: 0 };
  tx(db, () => {
    for (const id of list) {
      const c = db.prepare('SELECT id, office_id FROM customers WHERE id = ?').get(id);
      if (!c || c.office_id === to) continue;
      db.prepare('UPDATE customers SET office_id = ? WHERE id = ?').run(to, id);
      const w = moveOpenWork(db, id, c.office_id, to);
      out.moved++; out.jobs += w.jobs; out.quotes += w.quotes;
    }
  });
  if (out.moved) audit(db, user, 'move to office', 'customers', null, `${out.moved} customers to ${office.name} (${out.jobs} open jobs, ${out.quotes} draft quotes)`);
  return { ...out, office: office.name };
}
