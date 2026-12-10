// BuildingReports (fire & life-safety inspection reporting) ⇄ Covenant Systems.
//
// Everything that comes in goes through one path, importInspection():
//   the inspection is filed on the right customer / site (matched by BuildingReports building ID,
//   else by address, else by name), the fire system's inspection dates move on, an open
//   inspection job is linked, and deficiencies open a follow-up job for the office to schedule.
//
// Two ways to connect:
//  * Report pickup (works without anything from BuildingReports): add the Covenant pickup
//    address as a recipient on BuildingReports' report emails, or upload the PDF. Claude reads
//    each report. Anything it can't match waits on the review list.
//  * API (two-way, their Integration API, see brapi.js): finished inspections come in with every
//    device result; customers' addresses and phone numbers go out to the linked BuildingReports
//    buildings; when the follow-up job for deficiencies is completed, the failed devices are
//    marked fixed in BuildingReports.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { G } from '../public/js/schema.js';
import { REPORT_TYPES, RESULTS } from '../public/js/inspections.js';
import { DATA_DIR, getSettings, setSetting, tx, nextNumber } from './db.js';
import { HttpError, create, update, registerHooks, assertCustomerVisible, nowLocal, todayLocal } from './resources.js';
import { audit, decrypt, encrypt } from './security.js';
import { extractInspectionReport, aiConfigured } from './extract.js';
import { parseInboundEmail, fileTypeOf } from './receiving.js';
import { APPS, DEFAULT_BASE, BudgetSpent, brClient, find, kids, child, txt, record, toXml, el, brDay, brStamp, callsThisHour } from './brapi.js';

const MANAGE = G.manage;
const OFFICE = [...new Set([...G.manage, ...G.customers])]; // the office: managers and whoever looks after customers
export const FILES_DIR = path.join(DATA_DIR, 'br-reports');
const MAX_FILE = 25 * 1024 * 1024;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const json = (v, d) => { try { return JSON.parse(v); } catch { return d; } };

export const CONNECTORS = {
  email: { label: 'Report pickup (emailed or uploaded reports)', two_way: false },
  api: { label: 'BuildingReports API (two-way sync)', two_way: true },
};

let extractor = extractInspectionReport;
export function setReportExtractor(fn) { extractor = fn || extractInspectionReport; }

function cfgOf(db) {
  const s = getSettings(db);
  let password = '';
  try { password = s.br_api_key ? decrypt(s.br_api_key) : ''; } catch { password = ''; }
  return { base: (process.env.BR_API_BASE || s.br_api_base || DEFAULT_BASE).replace(/\/+$/, ''), userid: process.env.BR_API_USER || s.br_account || '',
    password: process.env.BR_API_PASSWORD || password, org: s.br_org_id || '' };
}
const appsOf = s => String(s.br_apps || '').split(',').map(x => x.trim()).filter(a => APPS[a]);
/** Minutes between checks for new inspections: one check is one request per app, and BuildingReports allows 4 an hour. */
export const pollEvery = s => Math.min(1440, Math.max(Number(s.br_poll_minutes) || 60, 15 * Math.max(1, appsOf(s).length)));
const usingApi = s => s.br_enabled === '1' && s.br_connector === 'api';

function log(db, direction, summary, ok = true) {
  db.prepare('INSERT INTO br_log (direction, ok, summary) VALUES (?,?,?)').run(direction, ok ? 1 : 0, String(summary).slice(0, 500));
  db.prepare('DELETE FROM br_log WHERE id < (SELECT MAX(id) - 500 FROM br_log)').run();
}

// ---------------------------------------------------------------- buildings (out)
const hasFireWork = (db, customerId, siteId) => !!db.prepare(`SELECT 1 FROM fire_systems WHERE customer_id = ? ${siteId ? 'AND site_id = ?' : ''}
  UNION ALL SELECT 1 FROM extinguishers WHERE customer_id = ? ${siteId ? 'AND site_id = ?' : ''} AND status <> 'removed' LIMIT 1`)
  .get(...(siteId ? [customerId, siteId, customerId, siteId] : [customerId, customerId]));

/** What BuildingReports needs to know about one building (a site, or a customer without sites). */
export function buildingFor(db, entity, id) {
  if (entity === 'locations') {
    const l = db.prepare('SELECT l.*, c.name AS customer, c.contact_name, c.email, c.phone AS customer_phone, c.report_agency AS c_agency, c.report_agency_email AS c_agency_email FROM locations l JOIN customers c ON c.id = l.customer_id WHERE l.id = ?').get(id);
    if (!l) return null;
    return {
      key: `site-${l.id}`, entity, local_id: l.id, customer_id: l.customer_id, site_id: l.id, br_id: l.br_building_id || null,
      name: `${l.customer} — ${l.name}`, customer: l.customer, address: l.address || '', city: l.city || '', state: l.state || '', zip: l.zip || '',
      contact: l.site_contact || l.contact_name || '', phone: l.phone || l.customer_phone || '', email: l.email || '',
      ahj: l.report_agency || l.c_agency || '', ahj_email: l.report_agency_email || l.c_agency_email || '',
      systems: systemsAt(db, l.customer_id, l.id), active: !!l.active,
    };
  }
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!c) return null;
  return {
    key: `customer-${c.id}`, entity: 'customers', local_id: c.id, customer_id: c.id, site_id: null, br_id: c.br_building_id || null,
    name: c.name, customer: c.name, address: c.service_address || c.billing_address || '', city: c.service_city || c.city || '', state: c.service_state || c.state || '', zip: c.service_zip || c.zip || '',
    contact: c.contact_name || '', phone: c.phone || '', email: c.email || '', ahj: c.report_agency || '', ahj_email: c.report_agency_email || '',
    systems: systemsAt(db, c.id, null), active: c.status !== 'inactive',
  };
}
function systemsAt(db, customerId, siteId) {
  const sys = db.prepare(`SELECT system_type, location, panel_brand, panel_model, device_count FROM fire_systems WHERE customer_id = ? ${siteId ? 'AND site_id = ?' : 'AND site_id IS NULL'}`).all(...(siteId ? [customerId, siteId] : [customerId]));
  const ext = db.prepare(`SELECT COUNT(*) AS n FROM extinguishers WHERE customer_id = ? ${siteId ? 'AND site_id = ?' : 'AND site_id IS NULL'} AND status <> 'removed'`).get(...(siteId ? [customerId, siteId] : [customerId])).n;
  return [...sys.map(s => ({ type: s.system_type, location: s.location || '', panel: [s.panel_brand, s.panel_model].filter(Boolean).join(' '), devices: s.device_count || null })), ...(ext ? [{ type: 'extinguishers', count: ext }] : [])];
}

/** The building a customer / site / fire system change belongs to. */
function queueFor(db, entity, row) {
  if (!usingApi(getSettings(db))) return;
  let target = null;
  if (entity === 'locations') target = ['locations', row.id];
  else if (entity === 'customers') target = ['customers', row.id];
  else if (row.site_id) target = ['locations', row.site_id];
  else if (row.customer_id) target = ['customers', row.customer_id];
  if (target) db.prepare('INSERT OR IGNORE INTO br_queue (entity, local_id) VALUES (?, ?)').run(...target);
}
for (const t of ['customers', 'locations', 'fire_systems', 'extinguishers']) {
  registerHooks(t, { afterSave(db, row) { try { queueFor(db, t, row); } catch (e) { console.error('BuildingReports queue', e.message); } } });
}

/** Queue every building with fire work (first connection, or "send everything again"). */
export function queueAll(db) {
  const ins = db.prepare('INSERT OR IGNORE INTO br_queue (entity, local_id) VALUES (?, ?)');
  let n = 0;
  tx(db, () => {
    for (const l of db.prepare('SELECT id, customer_id FROM locations WHERE active = 1').all()) if (hasFireWork(db, l.customer_id, l.id)) n += ins.run('locations', l.id).changes;
    for (const c of db.prepare("SELECT id FROM customers WHERE COALESCE(status,'') <> 'inactive'").all()) {
      const loose = db.prepare(`SELECT 1 FROM fire_systems WHERE customer_id = ? AND site_id IS NULL UNION ALL SELECT 1 FROM extinguishers WHERE customer_id = ? AND site_id IS NULL AND status <> 'removed' LIMIT 1`).get(c.id, c.id);
      if (loose) n += ins.run('customers', c.id).changes;
    }
  });
  return n;
}

// ---------------------------------------------------------------- matching
const SUFFIX = { street: 'st', avenue: 'ave', road: 'rd', drive: 'dr', boulevard: 'blvd', lane: 'ln', court: 'ct', place: 'pl', highway: 'hwy', parkway: 'pkwy', circle: 'cir', terrace: 'ter', north: 'n', south: 's', east: 'e', west: 'w', suite: '', ste: '', unit: '' };
export function normAddr(a) {
  return String(a || '').toLowerCase().replace(/[.,#]/g, ' ').split(/\s+/).filter(Boolean).map(w => (w in SUFFIX ? SUFFIX[w] : w)).filter(Boolean).join(' ').trim();
}
const zip5 = z => String(z || '').match(/\d{5}/)?.[0] || '';
const normName = n => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Find the customer / site a BuildingReports inspection belongs to. Returns { customer_id, site_id, how } or null. */
export function matchBuilding(db, n) {
  const bid = String(n.building_id || '').trim();
  if (bid) {
    const l = db.prepare('SELECT id, customer_id FROM locations WHERE br_building_id = ?').all(bid);
    if (l.length === 1) return { customer_id: l[0].customer_id, site_id: l[0].id, how: 'building ID' };
    const c = db.prepare('SELECT id FROM customers WHERE br_building_id = ?').all(bid);
    if (c.length === 1 && !l.length) return { customer_id: c[0].id, site_id: null, how: 'building ID' };
  }
  const a = normAddr(n.address), z = zip5(n.zip);
  if (a) {
    const hits = new Map();
    for (const l of db.prepare('SELECT id, customer_id, address, zip FROM locations WHERE address IS NOT NULL AND address <> \'\'').all()) {
      if (normAddr(l.address) === a && (!z || !zip5(l.zip) || zip5(l.zip) === z)) hits.set(`s${l.id}`, { customer_id: l.customer_id, site_id: l.id });
    }
    for (const c of db.prepare('SELECT id, service_address, billing_address, zip, service_zip FROM customers').all()) {
      const sites = [...hits.values()].some(h => h.customer_id === c.id);
      if (sites) continue; // the site is the better match
      if ((normAddr(c.service_address) === a && (!z || !zip5(c.service_zip || c.zip) || zip5(c.service_zip || c.zip) === z))
        || (!c.service_address && normAddr(c.billing_address) === a && (!z || !zip5(c.zip) || zip5(c.zip) === z))) hits.set(`c${c.id}`, { customer_id: c.id, site_id: null });
    }
    if (hits.size === 1) return { ...[...hits.values()][0], how: 'address' };
    if (hits.size > 1) return null; // more than one building at that address: a person decides
  }
  for (const name of [n.customer_name, n.building_name].map(normName).filter(Boolean)) {
    const c = db.prepare('SELECT id, name FROM customers').all().filter(c => normName(c.name) === name);
    if (c.length === 1) {
      const sites = db.prepare('SELECT id, name FROM locations WHERE customer_id = ? AND active = 1').all(c[0].id);
      const site = sites.length === 1 ? sites[0] : sites.find(s => normName(s.name) === normName(n.building_name)) || null;
      if (!sites.length || site) return { customer_id: c[0].id, site_id: site?.id || null, how: 'name' };
    }
  }
  return null;
}

// ---------------------------------------------------------------- inspections (in)
const TYPE_ALIASES = { fire_alarm: 'fire_alarm', 'fire alarm': 'fire_alarm', alarm: 'fire_alarm', sprinkler: 'sprinkler', sprinklers: 'sprinkler', kitchen_hood: 'kitchen_hood', kitchen: 'kitchen_hood', hood: 'kitchen_hood',
  suppression: 'suppression', extinguishers: 'extinguishers', extinguisher: 'extinguishers', emergency_lighting: 'emergency_lighting', 'emergency lighting': 'emergency_lighting', other: 'other' };
const clean = (v, n = 200) => String(v ?? '').trim().slice(0, n);

/** Tidy an inspection from the API, a PDF, or the review form into one shape. */
export function normalize(i) {
  const type = TYPE_ALIASES[String(i.report_type || '').toLowerCase()] || 'other';
  const result = ['pass', 'deficiencies', 'fail'].includes(i.result) ? i.result : null;
  const defs = (Array.isArray(i.deficiencies) ? i.deficiencies : []).slice(0, 500)
    .map(d => (typeof d === 'string' ? { what: d } : d)).map(d => ({ what: clean(d.what, 300), where: clean(d.where, 200), note: clean(d.note, 500), ...(d.scan ? { scan: clean(d.scan, 60) } : {}) })).filter(d => d.what);
  return {
    external_id: clean(i.id ?? i.external_id ?? i.report_number, 100) || null, building_id: clean(i.building_id, 100) || null,
    building_name: clean(i.building_name), customer_name: clean(i.customer_name), address: clean(i.address), city: clean(i.city, 100), state: clean(i.state, 40), zip: clean(i.zip, 20),
    inspection_date: DATE.test(String(i.inspection_date || '').slice(0, 10)) ? String(i.inspection_date).slice(0, 10) : null,
    report_type: type, inspector_name: clean(i.inspector_name, 120), result: result || (defs.length ? 'deficiencies' : null), deficiencies: defs,
    devices_tested: Number.isFinite(Number(i.devices_tested)) && i.devices_tested !== null && i.devices_tested !== '' ? Number(i.devices_tested) : null,
    devices_failed: Number.isFinite(Number(i.devices_failed)) && i.devices_failed !== null && i.devices_failed !== '' ? Number(i.devices_failed) : null,
    summary: clean(i.summary, 2000), report_url: /^https:\/\//.test(i.report_url || '') ? clean(i.report_url, 500) : null,
  };
}

/**
 * File one finished BuildingReports inspection. `where` = { customer_id, site_id } when a person chose it.
 * Returns { id } | { duplicate: id } | { needs_match: reason }.
 */
export function importInspection(db, raw, { where = null, pdfKey = null, meta = null, user = { name: 'BuildingReports' } } = {}) {
  const n = normalize(raw);
  if (n.external_id) {
    const dup = db.prepare("SELECT * FROM inspection_reports WHERE source = 'buildingreports' AND external_id = ?").get(n.external_id);
    if (dup) return reissued(db, dup, n, pdfKey, user);
  }
  if (!n.inspection_date) return { needs_match: 'No inspection date on the report' };
  if (!n.result) return { needs_match: 'The result (pass / deficiencies / fail) is missing' };
  const m = where?.customer_id ? { customer_id: Number(where.customer_id), site_id: Number(where.site_id) || null, how: 'chosen' } : matchBuilding(db, n);
  if (!m) return { needs_match: n.address ? `No single customer or site at ${n.address}` : 'No building ID or address to match on' };
  const customer = db.prepare('SELECT id, name, report_agency, report_agency_email FROM customers WHERE id = ?').get(m.customer_id);
  if (!customer) return { needs_match: 'That customer no longer exists' };
  const site = m.site_id ? db.prepare('SELECT id, name, br_building_id, report_agency, report_agency_email FROM locations WHERE id = ? AND customer_id = ?').get(m.site_id, customer.id) : null;
  if (m.site_id && !site) throw new HttpError(400, 'That site belongs to a different customer');
  const t = REPORT_TYPES[n.report_type];
  const s = getSettings(db);
  const sys = t.systemTypes.length ? db.prepare(`SELECT id, last_inspection FROM fire_systems WHERE customer_id = ? AND ${site ? 'site_id = ?' : '1=1'} AND system_type IN (${t.systemTypes.map(() => '?').join(',')})`)
    .all(customer.id, ...(site ? [site.id] : []), ...t.systemTypes) : [];
  const system = sys.length === 1 ? sys[0] : null;
  // The inspection job on the schedule for this visit (within six weeks either side), if there is one.
  const job = db.prepare(`SELECT id FROM service_calls WHERE customer_id = ? AND call_type = 'inspection' AND status NOT IN ('cancelled')
      AND (site_id IS NULL OR ? IS NULL OR site_id = ?) AND scheduled_start IS NOT NULL AND abs(julianday(substr(scheduled_start,1,10)) - julianday(?)) <= 42
      AND id NOT IN (SELECT service_call_id FROM inspection_reports WHERE service_call_id IS NOT NULL)
    ORDER BY abs(julianday(substr(scheduled_start,1,10)) - julianday(?)) LIMIT 1`).get(customer.id, site?.id ?? null, site?.id ?? null, n.inspection_date, n.inspection_date);
  const sysUser = { ...user, role: 'owner' };
  return tx(db, () => {
    // Learn the link so the next report from this building matches straight away.
    if (n.building_id && m.how !== 'building ID') {
      if (site && !site.br_building_id) db.prepare('UPDATE locations SET br_building_id = ? WHERE id = ?').run(n.building_id, site.id);
      else if (!site) db.prepare("UPDATE customers SET br_building_id = ? WHERE id = ? AND COALESCE(br_building_id,'') = ''").run(n.building_id, customer.id);
    }
    const counts = n.devices_tested != null ? `${n.devices_tested} device${n.devices_tested === 1 ? '' : 's'} tested${n.devices_failed != null ? `, ${n.devices_failed} failed` : ''}.` : '';
    const id = Number(db.prepare(`INSERT INTO inspection_reports (number, token, customer_id, site_id, service_call_id, fire_system_id, report_type, frequency, status, result, inspection_date,
        inspector_name, ahj, ahj_email, contact_name, notes, completed_at, completed_by, created_by, updated_at, source, external_id, external_url, pdf_key, external_deficiencies, external_meta)
      VALUES (?,?,?,?,?,?,?,?,'completed',?,?,?,?,?,?,?,?,?,?,datetime('now','localtime'),'buildingreports',?,?,?,?,?)`).run(
      Number(nextNumber(db, 'inspection_next_number')), crypto.randomBytes(24).toString('base64url'), customer.id, site?.id || null, job?.id || null, system?.id || null,
      n.report_type, t.frequencies[0], n.result, n.inspection_date, n.inspector_name || null,
      site?.report_agency || customer.report_agency || null, site?.report_agency_email || customer.report_agency_email || null, customer.name,
      [n.summary, counts].filter(Boolean).join(' ') || null, nowLocal(), 'BuildingReports', user.name,
      n.external_id, n.report_url, pdfKey, JSON.stringify(n.deficiencies), meta ? JSON.stringify(meta) : null).lastInsertRowid);
    // The system's inspection dates move on (never backwards).
    if (system && (!system.last_inspection || system.last_inspection < n.inspection_date)) update(db, 'fire_systems', system.id, { last_inspection: n.inspection_date }, sysUser);
    if (n.report_type === 'extinguishers') {
      for (const e of db.prepare(`SELECT id, last_annual FROM extinguishers WHERE customer_id = ? AND status <> 'removed' ${site ? 'AND (site_id = ? OR site_id IS NULL)' : ''}`).all(customer.id, ...(site ? [site.id] : []))) {
        if (e.last_annual && e.last_annual >= n.inspection_date) continue;
        update(db, 'extinguishers', e.id, { last_annual: n.inspection_date }, sysUser);
        db.prepare('INSERT INTO extinguisher_events (extinguisher_id, event_date, kind, result, services, note, report_id, user_name) VALUES (?,?,?,?,?,?,?,?)')
          .run(e.id, n.inspection_date, 'inspection', null, 'annual', 'Annual inspection recorded in BuildingReports', id, n.inspector_name || 'BuildingReports');
      }
    }
    let followup = null;
    if (n.deficiencies.length && s.br_followup === '1') {
      followup = create(db, 'service_calls', {
        customer_id: customer.id, site_id: site?.id || null, title: `Correct deficiencies — FIR-${db.prepare('SELECT number FROM inspection_reports WHERE id = ?').get(id).number}`,
        call_type: 'service', system_type: n.report_type === 'extinguishers' ? 'extinguisher' : 'fire alarm', priority: n.result === 'fail' ? 'high' : 'normal', status: 'new',
        description: `From the BuildingReports ${t.label.toLowerCase()} inspection${n.external_id ? ` ${n.external_id}` : ''} on ${n.inspection_date}:\n${n.deficiencies.map(d => `• ${d.what}${d.where ? ` (${d.where})` : ''}${d.note ? ` — ${d.note}` : ''}`).join('\n')}`,
      }, sysUser, { system: true }).id;
      db.prepare('UPDATE inspection_reports SET followup_call_id = ? WHERE id = ?').run(followup, id);
    }
    audit(db, user, 'BuildingReports inspection in', 'customers', customer.id, `${t.label} ${n.inspection_date}: ${RESULTS[n.result]}${n.external_id ? ` (${n.external_id})` : ''}, matched by ${m.how}`);
    log(db, 'in', `${customer.name}${site ? ` — ${site.name}` : ''}: ${t.label} ${n.inspection_date}, ${RESULTS[n.result].toLowerCase()}${n.deficiencies.length ? ` (${n.deficiencies.length} deficienc${n.deficiencies.length === 1 ? 'y' : 'ies'})` : ''}`);
    return { id, followup_call_id: followup, matched_by: m.how };
  });
}

/** The same BuildingReports report again: corrected → update ours in place; unchanged → duplicate. */
function reissued(db, row, n, pdfKey, user) {
  const defs = JSON.stringify(n.deficiencies);
  const same = row.result === (n.result || row.result) && row.inspection_date === (n.inspection_date || row.inspection_date) && (row.external_deficiencies || '[]') === defs;
  if (same) {
    if (pdfKey && !row.pdf_key) db.prepare('UPDATE inspection_reports SET pdf_key = ? WHERE id = ?').run(pdfKey, row.id);
    return { duplicate: row.id };
  }
  db.prepare(`UPDATE inspection_reports SET result = COALESCE(?, result), inspection_date = COALESCE(?, inspection_date), inspector_name = COALESCE(NULLIF(?, ''), inspector_name),
      external_deficiencies = ?, pdf_key = COALESCE(?, pdf_key), notes = COALESCE(NULLIF(?, ''), notes), updated_at = datetime('now','localtime') WHERE id = ?`)
    .run(n.result, n.inspection_date, n.inspector_name, defs, pdfKey, n.summary, row.id);
  audit(db, user, 'BuildingReports inspection corrected', 'customers', row.customer_id, `FIR-${row.number} (${n.external_id}): ${RESULTS[n.result] || row.result}`);
  log(db, 'in', `FIR-${row.number} updated from a corrected BuildingReports report`);
  return { id: row.id, updated: true, matched_by: 'report number' };
}

// ---------------------------------------------------------------- report pickup (email / upload)
export function ingestReports(db, { source, fromEmail = '', subject = '', files = [], user = null }) {
  const ids = [];
  fs.mkdirSync(FILES_DIR, { recursive: true });
  for (const f of files) {
    const type = fileTypeOf(f.name, f.type);
    if (type !== 'application/pdf') continue; // BuildingReports sends PDFs; logos and signatures are skipped
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data || ''), 'base64');
    if (!data.length) continue;
    if (data.length > MAX_FILE) throw new HttpError(413, `${f.name} is larger than 25 MB`);
    const key = `${crypto.randomBytes(12).toString('hex')}.pdf`;
    fs.writeFileSync(path.join(FILES_DIR, key), data, { mode: 0o600 });
    const id = Number(db.prepare('INSERT INTO br_inbox (source, from_email, subject, file_name, file_type, file_key) VALUES (?,?,?,?,?,?)')
      .run(source, clean(fromEmail, 300), clean(subject, 300), clean(f.name || 'report.pdf', 200), type, key).lastInsertRowid);
    audit(db, user || { name: 'BuildingReports pickup' }, 'BuildingReports report in', 'br_inbox', id, `${source}: ${f.name || 'report.pdf'}`);
    ids.push(id);
  }
  return ids;
}

export function inboxFile(row) {
  const p = path.join(FILES_DIR, path.basename(row?.file_key || ''));
  if (!row?.file_key || !fs.existsSync(p)) throw new HttpError(404, 'File not found');
  return p;
}

/** Read one picked-up PDF and file it, or leave it on the review list with the reason. */
export async function processInbox(db, id) {
  const row = db.prepare('SELECT * FROM br_inbox WHERE id = ?').get(id);
  if (!row || ['imported', 'dismissed'].includes(row.status)) return;
  const set = (status, note, extra = {}) => db.prepare('UPDATE br_inbox SET status = ?, note = ?, extracted = COALESCE(?, extracted), report_id = COALESCE(?, report_id) WHERE id = ?')
    .run(status, note ? String(note).slice(0, 500) : null, extra.extracted ? JSON.stringify(extra.extracted) : null, extra.report_id || null, id);
  if (!aiConfigured() && extractor === extractInspectionReport) return set('needs review', 'Automatic reading is not set up (no Claude API key). Fill in the details and choose the customer.');
  let data;
  try {
    data = await extractor({ kind: 'pdf', mediaType: 'application/pdf', data: fs.readFileSync(inboxFile(row)), fromEmail: row.from_email, subject: row.subject });
  } catch (e) {
    console.error(`BuildingReports report ${id}:`, e.message);
    return set('error', e.message);
  }
  if (data.is_inspection_report === false) return set('not a report', 'This doesn’t look like an inspection report.', { extracted: data });
  const n = { ...data, id: data.report_number };
  let r;
  try { r = importInspection(db, n, { pdfKey: row.file_key }); } catch (e) { return set('error', e.message, { extracted: data }); }
  if (r.duplicate) return set('duplicate', 'This report is already on file.', { extracted: data, report_id: r.duplicate });
  if (r.needs_match) return set('needs review', r.needs_match, { extracted: data });
  set('imported', `Filed automatically (matched by ${r.matched_by})`, { extracted: data, report_id: r.id });
}

const pending = new Set();
export function queueInbox(db, ids) {
  for (const id of ids) {
    if (pending.has(id)) continue;
    pending.add(id);
    setImmediate(() => processInbox(db, id).catch(e => console.error('BuildingReports pickup', e)).finally(() => pending.delete(id)));
  }
}

// ---------------------------------------------------------------- two-way sync (API)
/** Why the API sync can't run yet, or null. */
export function apiProblem(db) {
  const s = getSettings(db);
  if (!usingApi(s)) return 'The BuildingReports API isn’t turned on';
  const c = cfgOf(db);
  if (!c.userid || !c.password) return 'Add the BuildingReports API user ID and password';
  if (!appsOf(s).length) return 'Choose at least one BuildingReports app to bring inspections in from';
  return null;
}

/** Log in (and switch to the partner organization, if one is set) to check the details work. */
export async function testConnection(db) {
  const c = cfgOf(db);
  if (!c.userid || !c.password) throw new HttpError(400, 'Add the BuildingReports API user ID and password');
  try { await brClient(c).login(); } catch (e) { throw new HttpError(400, e.message); }
  log(db, 'sync', `Connected to BuildingReports as ${c.userid}${c.org ? ` (organization ${c.org})` : ''}`);
  return { ok: true };
}

let running = null;
export const syncRunning = () => !!running;
/** One full sync. Runs one at a time; a second call while one runs gets the same result. */
export function syncNow(db) {
  if (!running) running = runSync(db).finally(() => { running = null; });
  return running;
}

async function runSync(db) {
  const problem = apiProblem(db);
  if (problem) return { skipped: problem };
  const s = getSettings(db);
  const api = brClient(cfgOf(db));
  const out = { received: 0, updated: 0, needs_review: 0, linked: 0, sent: 0, fixed: 0, failed: 0, later: false };
  try {
    // 1. Their building list (one request, every 6 hours): addresses for matching, and buildings linked to customers / sites.
    if (!s.br_last_buildings || Date.now() - Number(s.br_last_buildings) > 6 * 3600e3) {
      out.linked = await pullBuildings(db, api);
      setSetting(db, 'br_last_buildings', String(Date.now()));
    }
    // 2. Finished inspections in, no more often than their limit allows.
    const wait = Number(s.br_last_poll || 0) + pollEvery(s) * 60e3 - 30e3 - Date.now();
    if (wait <= 0) await pullInspections(db, api, s, out);
    else out.next_check_minutes = Math.ceil(wait / 60e3);
    // 3. Devices fixed on follow-up jobs, out.
    await pushFixes(db, api, out);
    // 4. Customer / site details out to their linked buildings.
    await pushBuildings(db, api, out);
  } catch (e) {
    if (!(e instanceof BudgetSpent)) {
      log(db, 'sync', e.message, false);
      setSetting(db, 'br_last_sync', nowLocal());
      throw e instanceof HttpError ? e : new HttpError(502, e.message);
    }
    out.later = true;
  }
  setSetting(db, 'br_last_sync', nowLocal());
  const parts = [
    `${out.received} inspection${out.received === 1 ? '' : 's'} in`, out.updated && `${out.updated} updated`, out.needs_review && `${out.needs_review} to review`,
    out.linked && `${out.linked} building${out.linked === 1 ? '' : 's'} linked`, out.sent && `${out.sent} building${out.sent === 1 ? '' : 's'} updated in BuildingReports`,
    out.fixed && `${out.fixed} repair${out.fixed === 1 ? '' : 's'} marked fixed`, out.failed && `${out.failed} failed`, out.later && 'the rest next time (hourly limit)',
  ].filter(Boolean);
  log(db, 'sync', parts.join(', '), !out.failed);
  return out;
}

// ---- buildings
async function pullBuildings(db, api) {
  const res = await api.call('buildingList');
  const list = kids(find(res, 'buildinglist'), 'building').map(record).filter(b => b.buildingid);
  const up = db.prepare(`INSERT INTO br_buildings (id, name, account, address, city, state, zip, identifier, seen_at) VALUES (?,?,?,?,?,?,?,?,datetime('now','localtime'))
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, account = excluded.account, address = excluded.address, city = excluded.city, state = excluded.state,
      zip = excluded.zip, identifier = excluded.identifier, seen_at = excluded.seen_at`);
  let linked = 0;
  tx(db, () => {
    for (const b of list) {
      up.run(clean(b.buildingid, 100), clean(b.name), clean(b.accountname), clean(b.address), clean(b.city, 100), clean(b.state, 40), clean(b.zipcode, 20), clean(b.identifier, 100));
      linked += linkBuilding(db, b);
    }
  });
  return linked;
}

/** Link one of their buildings to a customer / site: by the Covenant ID we wrote on it, else by address (never by name alone). */
function linkBuilding(db, b) {
  const id = clean(b.buildingid, 100);
  if (db.prepare('SELECT 1 FROM locations WHERE br_building_id = ? UNION ALL SELECT 1 FROM customers WHERE br_building_id = ?').get(id, id)) return 0;
  const ours = /^(site|customer)-(\d+)$/.exec(String(b.identifier || '').trim());
  let target = ours ? (ours[1] === 'site' ? { site_id: Number(ours[2]) } : { customer_id: Number(ours[2]) }) : null;
  if (!target) {
    const m = matchBuilding(db, { address: b.address, zip: b.zipcode });
    if (m?.how === 'address') target = m.site_id ? { site_id: m.site_id } : { customer_id: m.customer_id };
  }
  if (!target) return 0;
  const [table, localId] = target.site_id ? ['locations', target.site_id] : ['customers', target.customer_id];
  if (!db.prepare(`UPDATE ${table} SET br_building_id = ? WHERE id = ? AND COALESCE(br_building_id,'') = ''`).run(id, localId).changes) return 0;
  db.prepare('INSERT OR IGNORE INTO br_queue (entity, local_id) VALUES (?, ?)').run(table, localId); // write our ID and details on it
  log(db, 'in', `Linked BuildingReports building ${id} (${clean(b.name) || 'no name'}) to ${buildingFor(db, table, localId)?.name}`);
  return 1;
}

const digits = v => String(v || '').replace(/\D/g, '');
/** Put Covenant's address, phone and ID on their building record. Their building name is left as their inspectors know it. */
export function applyBuilding(node, b) {
  const changes = [];
  const set = (tag, value, label, same = (x, y) => x.toLowerCase() === y.toLowerCase()) => {
    const v = String(value || '').trim();
    if (!v) return; // never blank out something they have
    let c = child(node, tag);
    if (c?.children.length) return;
    if (c && same(c.text.trim(), v)) return;
    if (!c) node.children.push(c = el(tag));
    c.text = v;
    changes.push(label);
  };
  set('address', b.address, 'address');
  set('city', b.city, 'city');
  set('state', b.state, 'state');
  set('zipcode', b.zip, 'ZIP', (x, y) => x.slice(0, 5) === y.slice(0, 5));
  set('voicephone', b.phone, 'phone', (x, y) => digits(x).slice(-10) === digits(y).slice(-10));
  const ident = txt(node, 'identifier');
  if (!ident || /^(site|customer)-\d+$/.test(ident)) set('identifier', b.key, 'Covenant ID');
  if (!txt(node, 'name')) set('name', b.name, 'name');
  return changes;
}

async function pushBuildings(db, api, out) {
  for (const q of db.prepare('SELECT * FROM br_queue WHERE attempts < 10 ORDER BY id LIMIT 100').all()) {
    const b = buildingFor(db, q.entity, q.local_id);
    // Their API edits buildings but doesn't create them: one that isn't in BuildingReports yet shows on the status page.
    if (!b?.br_id) { db.prepare('DELETE FROM br_queue WHERE id = ?').run(q.id); continue; }
    try {
      const info = find(await api.call('buildingInfo', { buildingid: b.br_id }, { loop: true }), 'building');
      if (!info) throw new Error(`building ${b.br_id} wasn’t found in BuildingReports`);
      const changes = applyBuilding(info, b);
      if (changes.length) {
        await api.call('buildingEdit', { buildingid: b.br_id, name: txt(info, 'name'), xml: toXml(info) }, { loop: true });
        log(db, 'out', `${b.name}: ${changes.join(', ')} updated in BuildingReports`);
        out.sent++;
      }
      db.prepare('DELETE FROM br_queue WHERE id = ?').run(q.id);
    } catch (e) {
      if (e instanceof BudgetSpent) throw e;
      db.prepare('UPDATE br_queue SET attempts = attempts + 1, last_error = ? WHERE id = ?').run(String(e.message).slice(0, 300), q.id);
      log(db, 'out', `${b.name}: ${e.message}`, false);
      out.failed++;
    }
  }
}

// ---- inspections
const yes = v => /^(1|true|t|y|yes|pass|passed)$/i.test(String(v ?? '').trim());
const no = v => /^(0|false|f|n|no|fail|failed)$/i.test(String(v ?? '').trim());

/** One of their inspections (with its devices, and their building record if we have it) in the shape importInspection takes. */
export function fromApi(app, i, devices = [], building = {}, inspector = '') {
  const failed = devices.filter(d => no(d.passed));
  const tested = devices.filter(d => yes(d.tested) || yes(d.passed) || no(d.passed));
  let type = APPS[app]?.type || 'other';
  // SafetyScan covers extinguishers and emergency / exit lights: file it by what was actually inspected.
  if (app === 'E1' && devices.length && !devices.some(d => /extinguish/i.test(d.devicetype || '')) && devices.some(d => /light|exit/i.test(d.devicetype || ''))) type = 'emergency_lighting';
  const flag = String(i.statusflag || '').trim().toUpperCase();
  const result = failed.length ? 'deficiencies' : tested.length ? 'pass' : flag === 'GREEN' ? 'pass' : ['RED', 'YELLOW'].includes(flag) ? 'deficiencies' : null;
  const where = d => [d.location, /^\d+$/.test(d.floor || '') ? `floor ${d.floor}` : d.floor, d.areasuite, d.direction].filter(Boolean).join(', ');
  return {
    id: `${app}-${i.inspectionid}`, building_id: i.buildingid, building_name: i.buildingname, customer_name: i.accountname,
    address: building.address, city: building.city, state: building.state, zip: building.zip,
    inspection_date: brDay(i.enddate) || brDay(i.startdate), report_type: type, inspector_name: inspector || i.userid, result,
    deficiencies: failed.map(d => ({ what: `${[d.devicetype, d.description].filter(Boolean).join(' — ') || 'Device'} failed`, where: where(d), note: [d.comment, d.solution, d.note].filter(Boolean).join(' — '), scan: d.scannumber })),
    devices_tested: devices.length ? tested.length : null, devices_failed: devices.length ? failed.length : null,
    summary: `Inspected with BuildingReports ${APPS[app]?.name || app}.`,
  };
}

const inspectors = new Map(); // their user ID → name, so each inspector is looked up once
async function inspectorName(api, userid) {
  if (!userid) return '';
  if (!inspectors.has(userid)) {
    try {
      const u = find(await api.call('userInfo', { userid }, { loop: true }), 'user');
      inspectors.set(userid, [txt(u, 'firstname'), txt(u, 'lastname')].filter(Boolean).join(' ') || userid);
    } catch (e) { if (e instanceof BudgetSpent) throw e; inspectors.set(userid, userid); }
  }
  return inspectors.get(userid);
}

async function pullInspections(db, api, s, out) {
  const started = Date.now();
  setSetting(db, 'br_last_poll', String(started));
  // First time: the last 30 days. After that: since the last complete check, with a day's overlap (anything already filed is skipped).
  const from = s.br_last_pull || brStamp(new Date(started - 30 * 864e5));
  let complete = true;
  const seen = db.prepare('SELECT synced FROM br_seen WHERE key = ?');
  const mark = db.prepare("INSERT INTO br_seen (key, synced) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET synced = excluded.synced, at = datetime('now','localtime')");
  try {
    for (const app of appsOf(s)) {
      const list = kids(find(await api.call('inspectionList', { appid: app, datefrom: from }), 'inspectionlist'), 'inspection').map(record);
      for (const i of list) {
        if (!i.inspectionid || !brDay(i.enddate)) continue; // still in progress: it comes back when it's finished
        const key = `${app}-${i.inspectionid}`;
        const stamp = String(i.synchronizeddate || i.enddate);
        if (seen.get(key)?.synced === stamp) continue;
        try {
          await takeInspection(db, api, s, app, i, out);
          mark.run(key, stamp);
        } catch (e) {
          if (e instanceof BudgetSpent) throw e;
          complete = false;
          out.failed++;
          log(db, 'in', `${APPS[app].name} inspection ${i.inspectionid} (${i.buildingname || i.buildingid}): ${e.message}`, false);
        }
      }
    }
  } catch (e) {
    if (e instanceof BudgetSpent) complete = false;
    throw e;
  } finally {
    if (complete) setSetting(db, 'br_last_pull', brStamp(new Date(started - 864e5)));
  }
}

async function takeInspection(db, api, s, app, i, out) {
  const devices = kids(find(await api.call('deviceList', { appid: app, inspid: i.inspectionid, buildingid: i.buildingid }, { loop: true }), 'devicelist'), 'device').map(record);
  const building = db.prepare('SELECT * FROM br_buildings WHERE id = ?').get(String(i.buildingid || '')) || {};
  const raw = fromApi(app, i, devices, building, await inspectorName(api, i.userid));
  const meta = { app, inspection_id: String(i.inspectionid), building_id: String(i.buildingid || '') };
  const r = importInspection(db, raw, { meta });
  if (r.duplicate) return;
  if (r.needs_match) {
    // Kept for a person to match, like an emailed report (once: a later sync updates the same entry).
    const extracted = JSON.stringify({ ...raw, report_number: raw.id, meta });
    const prev = db.prepare("SELECT id FROM br_inbox WHERE source = 'api' AND status IN ('needs review','error') AND json_extract(extracted, '$.id') = ?").get(raw.id);
    if (prev) db.prepare('UPDATE br_inbox SET extracted = ?, note = ? WHERE id = ?').run(extracted, r.needs_match, prev.id);
    else {
      db.prepare("INSERT INTO br_inbox (source, subject, status, extracted, note) VALUES ('api', ?, 'needs review', ?, ?)")
        .run(clean(`${raw.building_name || raw.customer_name || 'Building'} ${raw.inspection_date || ''}`, 300), extracted, r.needs_match);
      out.needs_review++;
    }
    return;
  }
  if (r.updated) out.updated++; else out.received++;
  await shareLink(db, api, s, app, i, r.id);
}

/** Optional: a BuildingReports share token, so the customer's report links to BuildingReports' full report. */
async function shareLink(db, api, s, app, i, reportId) {
  const tpl = s.br_report_link || '';
  if (!/^https:\/\/\S+\{token\}/.test(tpl) || db.prepare('SELECT external_url FROM inspection_reports WHERE id = ?').get(reportId)?.external_url) return;
  try {
    const t = find(await api.call('shareTokenInspectionSave', { appid: app, inspectionid: i.inspectionid, requireslogin: 'false' }, { loop: true }), 'sharetoken');
    const token = txt(t, 'token');
    if (token) db.prepare('UPDATE inspection_reports SET external_url = ? WHERE id = ?').run(tpl.replace('{token}', encodeURIComponent(token)).slice(0, 500), reportId);
  } catch (e) { if (e instanceof BudgetSpent) throw e; log(db, 'in', `Share link for ${app}-${i.inspectionid}: ${e.message}`, false); }
}

// ---- repairs: the follow-up job for deficiencies is done → mark those devices fixed in BuildingReports
registerHooks('service_calls', {
  afterSave(db, row, { existing } = {}) {
    try {
      if (row.status !== 'completed' || existing?.status === 'completed') return;
      const s = getSettings(db);
      if (!usingApi(s) || s.br_mark_fixed !== '1') return;
      for (const r of db.prepare("SELECT id FROM inspection_reports WHERE followup_call_id = ? AND source = 'buildingreports' AND external_meta IS NOT NULL").all(row.id)) {
        db.prepare('INSERT OR IGNORE INTO br_fixes (report_id, service_date) VALUES (?, ?)').run(r.id, row.completed_at || nowLocal());
      }
    } catch (e) { console.error('BuildingReports repairs', e.message); }
  },
});

const serviceDate = v => { const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?/.exec(String(v || '')); return m ? `${m[1]} ${m[2]}${m[3] || ':00'}` : ''; };
async function pushFixes(db, api, out) {
  for (const f of db.prepare('SELECT f.*, i.number, i.external_meta, i.external_deficiencies FROM br_fixes f JOIN inspection_reports i ON i.id = f.report_id WHERE f.attempts < 10 ORDER BY f.id LIMIT 50').all()) {
    const meta = json(f.external_meta, {}) || {};
    const scans = [...new Set((json(f.external_deficiencies, []) || []).map(d => d.scan).filter(Boolean))];
    if (!meta.app || !meta.inspection_id || !scans.length) { db.prepare('DELETE FROM br_fixes WHERE id = ?').run(f.id); continue; }
    const when = serviceDate(f.service_date);
    // Their documented request body: the inspection, then the devices (by barcode) with the service date.
    const xml = [el('appid', meta.app), el('buildingid', meta.building_id), el('inspectionid', meta.inspection_id), el('userid'),
      el('devicelist', scans.map(sc => el('device', el('scannumber', sc), el('servicedate', when))))].map(toXml).join('');
    try {
      await api.call('markDevicesAsFixed', { appid: meta.app, inspectionid: meta.inspection_id, buildingid: meta.building_id, xml }, { loop: true });
      db.prepare('DELETE FROM br_fixes WHERE id = ?').run(f.id);
      log(db, 'out', `FIR-${f.number}: ${scans.length} device${scans.length === 1 ? '' : 's'} marked fixed in BuildingReports`);
      out.fixed++;
    } catch (e) {
      if (e instanceof BudgetSpent) throw e;
      db.prepare('UPDATE br_fixes SET attempts = attempts + 1, last_error = ? WHERE id = ?').run(String(e.message).slice(0, 300), f.id);
      log(db, 'out', `FIR-${f.number}: ${e.message}`, false);
      out.failed++;
    }
  }
}

/** Checks at random minutes and seconds (BuildingReports asks that nobody polls on the hour or quarter hour). */
export function scheduleBrSync(db) {
  const next = first => {
    const mins = first ? 2 + Math.random() * 5 : pollEvery(getSettings(db)) + Math.random() * 5;
    setTimeout(() => {
      if (apiProblem(db)) return next(false);
      syncNow(db).catch(e => console.error('BuildingReports sync', e.message)).finally(() => next(false));
    }, mins * 60e3).unref();
  };
  next(true);
}

/** Buildings with fire work that aren't linked to a BuildingReports building. */
function unlinked(db) {
  let n = 0;
  for (const l of db.prepare("SELECT id, customer_id FROM locations WHERE active = 1 AND COALESCE(br_building_id,'') = ''").all()) if (hasFireWork(db, l.customer_id, l.id)) n++;
  for (const c of db.prepare("SELECT id FROM customers WHERE COALESCE(status,'') <> 'inactive' AND COALESCE(br_building_id,'') = ''").all()) {
    if (db.prepare(`SELECT 1 FROM fire_systems WHERE customer_id = ? AND site_id IS NULL UNION ALL SELECT 1 FROM extinguishers WHERE customer_id = ? AND site_id IS NULL AND status <> 'removed' LIMIT 1`).get(c.id, c.id)) n++;
  }
  return n;
}

// ---------------------------------------------------------------- export (buildings → CSV)
const csvCell = v => { const x = String(v ?? ''); return /[",\n\r]/.test(x) || /^[=+\-@]/.test(x) ? `"${(/^[=+\-@]/.test(x) ? `'${x}` : x).replace(/"/g, '""')}"` : x; };
export function buildingsCsv(db) {
  const rows = [];
  for (const l of db.prepare('SELECT id, customer_id FROM locations WHERE active = 1 ORDER BY customer_id, id').all()) if (hasFireWork(db, l.customer_id, l.id)) rows.push(buildingFor(db, 'locations', l.id));
  for (const c of db.prepare("SELECT id FROM customers WHERE COALESCE(status,'') <> 'inactive' ORDER BY name COLLATE NOCASE").all()) {
    if (db.prepare(`SELECT 1 FROM fire_systems WHERE customer_id = ? AND site_id IS NULL UNION ALL SELECT 1 FROM extinguishers WHERE customer_id = ? AND site_id IS NULL AND status <> 'removed' LIMIT 1`).get(c.id, c.id)) rows.push(buildingFor(db, 'customers', c.id));
  }
  const head = ['Covenant ID', 'BuildingReports building ID', 'Building name', 'Customer', 'Address', 'City', 'State', 'ZIP', 'Contact', 'Phone', 'Email', 'AHJ / reporting agency', 'AHJ email', 'Systems'];
  const lines = [head, ...rows.map(b => [b.key, b.br_id || '', b.name, b.customer, b.address, b.city, b.state, b.zip, b.contact, b.phone, b.email, b.ahj, b.ahj_email,
    b.systems.map(x => (x.type === 'extinguishers' ? `extinguishers (${x.count})` : `${x.type}${x.location ? ` — ${x.location}` : ''}${x.panel ? ` (${x.panel})` : ''}`)).join('; ')])];
  return lines.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- routes
export function registerBuildingReportsRoutes(r, { baseUrl }) {
  r('GET', '/api/buildingreports/status', MANAGE, ({ db, req }) => {
    const s = getSettings(db);
    const c = k => db.prepare(`SELECT COUNT(*) AS n FROM br_inbox WHERE status = ?`).get(k).n;
    const linked = db.prepare("SELECT (SELECT COUNT(*) FROM locations WHERE COALESCE(br_building_id,'') <> '') + (SELECT COUNT(*) FROM customers WHERE COALESCE(br_building_id,'') <> '') AS n").get().n;
    return {
      enabled: s.br_enabled === '1', connector: s.br_connector, connectors: CONNECTORS, apps: APPS, chosen_apps: appsOf(s),
      api_base: s.br_api_base, default_base: DEFAULT_BASE, account: s.br_account, org_id: s.br_org_id,
      api_key_set: !!(s.br_api_key || process.env.BR_API_PASSWORD), poll_minutes: s.br_poll_minutes, poll_every: pollEvery(s),
      followup: s.br_followup === '1', mark_fixed: s.br_mark_fixed === '1', report_link: s.br_report_link,
      ai: aiConfigured() || extractor !== extractInspectionReport, problem: usingApi(s) ? apiProblem(db) : null, running: syncRunning(),
      pickup_url: `${baseUrl(db, req)}/api/inbound/buildingreports/${s.br_inbound_token}`,
      queue: db.prepare('SELECT COUNT(*) AS n FROM br_queue').get().n, queue_errors: db.prepare('SELECT COUNT(*) AS n FROM br_queue WHERE attempts > 0').get().n,
      fixes: db.prepare('SELECT COUNT(*) AS n FROM br_fixes').get().n, calls_this_hour: callsThisHour(),
      last_sync: s.br_last_sync || null, linked, not_linked: unlinked(db),
      their_buildings: db.prepare('SELECT COUNT(*) AS n FROM br_buildings').get().n,
      their_unlinked: db.prepare("SELECT COUNT(*) AS n FROM br_buildings b WHERE NOT EXISTS (SELECT 1 FROM locations WHERE br_building_id = b.id) AND NOT EXISTS (SELECT 1 FROM customers WHERE br_building_id = b.id)").get().n,
      inbox: { review: c('needs review') + c('error'), imported: c('imported') },
      reports: db.prepare("SELECT COUNT(*) AS n FROM inspection_reports WHERE source = 'buildingreports'").get().n,
      log: db.prepare('SELECT * FROM br_log ORDER BY id DESC LIMIT 40').all(),
    };
  });
  r('PUT', '/api/buildingreports/settings', MANAGE, ({ db, body, user }) => {
    const s = getSettings(db);
    const put = (k, v) => setSetting(db, k, v);
    if ('enabled' in body) put('br_enabled', body.enabled ? '1' : '0');
    if (body.connector && CONNECTORS[body.connector]) put('br_connector', body.connector);
    if ('api_base' in body) {
      const b = clean(body.api_base, 300);
      if (b && !/^https:\/\/[^\s/]+/.test(b)) throw new HttpError(400, 'The API address must start with https://');
      put('br_api_base', b);
    }
    if ('account' in body) put('br_account', clean(body.account, 120));
    if ('org_id' in body) put('br_org_id', clean(body.org_id, 60));
    if (body.api_key) put('br_api_key', encrypt(clean(body.api_key, 500)));
    if (Array.isArray(body.apps)) put('br_apps', body.apps.filter(a => APPS[a]).join(','));
    if ('poll_minutes' in body) put('br_poll_minutes', String(Math.min(1440, Math.max(15, Number(body.poll_minutes) || 60))));
    if ('mark_fixed' in body) put('br_mark_fixed', body.mark_fixed ? '1' : '0');
    if ('report_link' in body) {
      const t = clean(body.report_link, 300);
      if (t && !/^https:\/\/\S+\{token\}/.test(t)) throw new HttpError(400, 'The report link must start with https:// and contain {token}');
      put('br_report_link', t);
    }
    if ('followup' in body) put('br_followup', body.followup ? '1' : '0');
    const now = getSettings(db);
    // Turning the API on: bring the details of every linked building up to date, and look at their building list straight away.
    let queued = 0;
    if (usingApi(now) && (!usingApi(s) || now.br_account !== s.br_account || now.br_org_id !== s.br_org_id)) setSetting(db, 'br_last_buildings', '');
    if (usingApi(now) && !usingApi(s)) queued = queueAll(db);
    audit(db, user, 'BuildingReports settings', 'settings', null, `${now.br_enabled === '1' ? 'on' : 'off'}, ${now.br_connector}`);
    return { ok: true, queued };
  });
  r('POST', '/api/buildingreports/token', MANAGE, ({ db, user }) => {
    setSetting(db, 'br_inbound_token', crypto.randomBytes(24).toString('base64url'));
    audit(db, user, 'new BuildingReports pickup address', 'settings', null);
    return { ok: true };
  });
  r('POST', '/api/buildingreports/test', MANAGE, async ({ db }) => testConnection(db));
  // A full sync can take a while (their limits space requests 2–5 seconds apart), so it runs in the background; the Activity list shows how it went.
  r('POST', '/api/buildingreports/sync', MANAGE, ({ db }) => {
    const problem = apiProblem(db);
    if (problem) throw new HttpError(400, problem);
    const already = syncRunning();
    syncNow(db).catch(e => console.error('BuildingReports sync', e.message));
    return { started: true, already };
  });
  r('POST', '/api/buildingreports/queue-all', MANAGE, ({ db, user }) => {
    const n = queueAll(db);
    audit(db, user, 'BuildingReports: send all buildings', 'settings', null, `${n} queued`);
    return { queued: n };
  });
  r('GET', '/api/buildingreports/export.csv', MANAGE, ({ db, res }) => {
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="buildings-for-buildingreports-${todayLocal()}.csv"`, 'Cache-Control': 'no-store' });
    res.end(buildingsCsv(db));
    return undefined;
  });

  // The review list: picked-up reports, newest first.
  r('GET', '/api/buildingreports/inbox', OFFICE, ({ db, query }) => {
    const st = String(query.status || '');
    const rows = db.prepare(`SELECT b.*, i.number AS report_number, c.name AS customer FROM br_inbox b LEFT JOIN inspection_reports i ON i.id = b.report_id LEFT JOIN customers c ON c.id = i.customer_id
      ${st === 'review' ? "WHERE b.status IN ('needs review','error','processing')" : st ? 'WHERE b.status = ?' : ''} ORDER BY b.id DESC LIMIT 300`).all(...(st && st !== 'review' ? [st] : []));
    return rows.map(x => ({ ...x, extracted: json(x.extracted, null), file_key: undefined, has_file: !!x.file_key }));
  });
  r('POST', '/api/buildingreports/upload', OFFICE, ({ db, body, user }) => {
    const ids = ingestReports(db, { source: 'upload', files: Array.isArray(body.files) ? body.files.slice(0, 20) : [], user });
    if (!ids.length) throw new HttpError(400, 'Choose BuildingReports PDF reports to upload');
    queueInbox(db, ids);
    return { ids };
  });
  r('GET', '/api/buildingreports/inbox/:id/file', OFFICE, ({ db, params, res }) => {
    const row = db.prepare('SELECT file_key, file_name FROM br_inbox WHERE id = ?').get(Number(params.id));
    sendPdf(res, inboxFile(row), row.file_name);
    return undefined;
  });
  r('POST', '/api/buildingreports/inbox/:id/reread', OFFICE, ({ db, params }) => {
    const row = db.prepare('SELECT id, status FROM br_inbox WHERE id = ?').get(Number(params.id));
    if (!row) throw new HttpError(404, 'Not found');
    if (row.status === 'imported') throw new HttpError(409, 'Already filed');
    db.prepare("UPDATE br_inbox SET status = 'processing', note = NULL WHERE id = ?").run(row.id);
    queueInbox(db, [row.id]);
    return { ok: true };
  });
  r('POST', '/api/buildingreports/inbox/:id/import', OFFICE, ({ db, params, body, user }) => {
    const row = db.prepare('SELECT * FROM br_inbox WHERE id = ?').get(Number(params.id));
    if (!row) throw new HttpError(404, 'Not found');
    if (row.status === 'imported') throw new HttpError(409, 'Already filed');
    assertCustomerVisible(db, user, Number(body.customer_id));
    const ex = json(row.extracted, {}) || {};
    // Lines the office left as they were keep their device barcodes (so the repair can be marked fixed in BuildingReports).
    const line = d => [d.what, d.where && `(${d.where})`, d.note && `— ${d.note}`].filter(Boolean).join(' ');
    const known = new Map((Array.isArray(ex.deficiencies) ? ex.deficiencies : []).filter(d => d && typeof d === 'object').map(d => [line(d), d]));
    const merged = { ...ex, id: body.report_number ?? ex.report_number ?? ex.id, ...pick(body, ['inspection_date', 'report_type', 'result', 'inspector_name', 'summary', 'building_id', 'devices_tested', 'devices_failed']),
      ...(Array.isArray(body.deficiencies) ? { deficiencies: body.deficiencies.map(d => known.get(String(d?.what ?? d)) || d) } : {}) };
    const r2 = importInspection(db, merged, { where: { customer_id: body.customer_id, site_id: body.site_id }, pdfKey: row.file_key, meta: ex.meta || null, user });
    if (r2.needs_match) throw new HttpError(400, r2.needs_match);
    if (r2.duplicate) {
      db.prepare("UPDATE br_inbox SET status = 'duplicate', report_id = ?, note = 'This report is already on file.', handled_by = ? WHERE id = ?").run(r2.duplicate, user.name, row.id);
      return { duplicate: r2.duplicate };
    }
    db.prepare("UPDATE br_inbox SET status = 'imported', report_id = ?, extracted = ?, note = ?, handled_by = ? WHERE id = ?").run(r2.id, JSON.stringify(merged), `Filed by ${user.name}`, user.name, row.id);
    return r2;
  });
  r('POST', '/api/buildingreports/inbox/:id/dismiss', OFFICE, ({ db, params, user }) => {
    const row = db.prepare('SELECT id, status FROM br_inbox WHERE id = ?').get(Number(params.id));
    if (!row) throw new HttpError(404, 'Not found');
    if (row.status === 'imported') throw new HttpError(409, 'Already filed');
    db.prepare("UPDATE br_inbox SET status = 'dismissed', handled_by = ? WHERE id = ?").run(user.name, row.id);
    audit(db, user, 'dismiss BuildingReports report', 'br_inbox', row.id);
    return { ok: true };
  });

  // The BuildingReports PDF behind an inspection (staff, and the public report link).
  r('GET', '/api/inspections/:id/pdf', G.all, ({ db, params, user, res }) => {
    const row = db.prepare('SELECT customer_id, pdf_key, number FROM inspection_reports WHERE id = ?').get(Number(params.id));
    if (!row) throw new HttpError(404, 'Report not found');
    assertCustomerVisible(db, user, row.customer_id);
    sendPdf(res, inboxFile({ file_key: row.pdf_key }), `FIR-${row.number}.pdf`);
    return undefined;
  });
  r('GET', '/api/public/report/:token/pdf', null, ({ db, params, res }) => {
    const row = /^[A-Za-z0-9_-]{24,64}$/.test(params.token) && db.prepare("SELECT pdf_key, number FROM inspection_reports WHERE token = ? AND status <> 'draft'").get(params.token);
    if (!row) throw new HttpError(404, 'This report link is not valid');
    sendPdf(res, inboxFile({ file_key: row.pdf_key }), `FIR-${row.number}.pdf`);
    return undefined;
  });

  // Inbound email (Postmark inbound or any service posting JSON), secured by the token in the address.
  r('POST', '/api/inbound/buildingreports/:token', null, ({ db, params, body }) => {
    const expected = Buffer.from(getSettings(db).br_inbound_token || '');
    const given = Buffer.from(String(params.token || ''));
    if (!expected.length || expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) throw new HttpError(404, 'Not found');
    const email = parseInboundEmail(body || {});
    const ids = ingestReports(db, { source: 'email', ...email });
    queueInbox(db, ids);
    return { ok: true, received: ids.length };
  });
}

const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined && o[k] !== '').map(k => [k, o[k]]));
function sendPdf(res, file, name) {
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${String(name || 'report.pdf').replace(/["\r\n]/g, '')}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}
