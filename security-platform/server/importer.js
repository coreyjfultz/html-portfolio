// Moving from WorkHorse: upload the CSV exports, see what will happen, import.
//
// Each upload is recognised by its columns (sites, companies, contacts-to-accounts, subscriptions,
// products, work orders, deals, leads, transactions…). The import runs in a fixed order so links
// resolve: customers & sites first, then subscriptions, products, jobs, deals and payment history.
// Every imported record remembers its WorkHorse ID (import_map), so importing a newer export again
// (e.g. at go-live) updates what's there instead of making duplicates, and "Remove imported data"
// takes everything back out.
//
// History comes in quietly: no texts, emails, surveys or QuickBooks pushes, imported jobs aren't
// "waiting to be invoiced", and subscriptions start billing from WorkHorse's next invoice date.
import { getSettings, setSetting, tx } from './db.js';
import { HttpError, nowLocal, todayLocal, round2 } from './resources.js';
import { audit } from './security.js';
import { G } from '../public/js/schema.js';

const SOURCE = 'workhorse';

// ------------------------------------------------------------------ CSV
export function parseCsv(text) {
  const rows = [];
  let row = [], f = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

// What each WorkHorse export looks like (columns that identify it), and what it becomes here.
export const KINDS = {
  companies: { label: 'Companies (accounts)', becomes: 'Commercial customers', need: ['Company Name', 'Tax Exempt', 'Email 2'] },
  sites: { label: 'Sites', becomes: 'Customers (residential) and their sites / locations', need: ['Site ID', 'Site Name', 'Parent Contact ID'] },
  relationships: { label: 'Contact ↔ account relationships', becomes: 'Contacts on commercial customers', need: ['Contact ID', 'Account ID', 'Related Site IDs'] },
  contacts: { label: 'Contacts', becomes: 'Phones, emails and billing addresses for customers and contacts', need: ['First Name', 'Last Name'], not: ['Lead Source', 'Call Taker'] },
  subscriptions: { label: 'Subscriptions', becomes: 'Recurring charges (RMR)', need: ['Next Invoice Day', 'Monthly Fee', 'Site ID'] },
  products: { label: 'Products', becomes: 'Inventory items / price list', need: ['workhorse_id', 'easy_name'] },
  work_orders: { label: 'Work orders', becomes: 'Service call history', need: ['Scheduled Start - End Time', 'Assigned to'] },
  deals: { label: 'Deals', becomes: 'Proposals / sales history (deals still at “Lead” are skipped)', need: ['Sales Status', 'Install Status'] },
  leads: { label: 'Leads', becomes: 'Prospects in the pipeline', need: ['Lead Source', 'Call Taker'] },
  transactions: { label: 'Transactions', becomes: 'Invoice and payment history (and declined payments)', need: ['Invoice ID', 'Payment Status', 'Amount Paid'] },
  estimates: { label: 'Estimates', becomes: 'Not imported: the deals and work orders already carry this', need: ['Estimate Date', 'Expires By'], skip: true },
  calendar: { label: 'Calendar / events', becomes: 'Not imported (holidays and meetings: add them under Time off → Holidays)', need: ['Assigned To', 'Priority', 'Site Name'], skip: true },
};
// The exports we'd still like, and why.
export const WANTED = [
  ['contacts', 'Contacts export (Contacts → Export): phone, cell, email and billing address for each person. Without it, phones and emails come only from subscriptions and payments.'],
  ['invoices', 'Invoices export with line items, if WorkHorse offers one: the transactions file gives invoice totals and payments, not what was on each invoice.'],
  ['monitoring', 'Central station / monitoring accounts (CS numbers, zones, call lists), and system details per site (panel, passcodes, equipment).'],
];

export function detect(rows) {
  // Some exports start with a title line; find the header row.
  for (let h = 0; h < Math.min(5, rows.length); h++) {
    const head = rows[h].map(x => x.trim());
    for (const [kind, d] of Object.entries(KINDS)) {
      if (d.need.every(c => head.includes(c)) && !(d.not || []).some(c => head.includes(c))) return { kind, header: h };
    }
  }
  return { kind: null, header: 0 };
}
export function records(text) {
  const rows = parseCsv(text);
  const { kind, header } = detect(rows);
  const head = (rows[header] || []).map(x => x.trim());
  return { kind, rows: rows.slice(header + 1).map(r => Object.fromEntries(head.map((k, i) => [k, (r[i] ?? '').trim()]))) };
}

// ------------------------------------------------------------------ helpers
const money = v => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) ? round2(n) : 0; };
const phone = v => { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(v || '').trim(); };
// WorkHorse fills in made-up addresses when there's no real one (…@workhorse.com, …@wh.com, email@email.com),
// and sometimes the office's own address. Those would bounce or land in your own inbox, so they're left out.
let ownDomain = '';
export const placeholderEmail = e => /@(workhorse\.com|wh\.com|email\.com|example\.(com|org|net)|test\.com|none\.com|noemail\.com)$/.test(e)
  || /^(none|noemail|no-email|no\.email|na|n\/a|unknown|email)@/.test(e) || (ownDomain && e.endsWith(`@${ownDomain}`));
const email = v => { const e = String(v || '').trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !placeholderEmail(e) ? e : ''; };
const low = v => String(v || '').trim().toLowerCase();
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12, january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const p2 = n => String(n).padStart(2, '0');
/** Many date shapes → 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM' (local, as written). */
export function date(v, withTime = false) {
  const s = String(v || '').trim();
  if (!s) return null;
  let y, m, d, H = 0, M = 0, t;
  if ((t = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/))) [, y, m, d, H = 0, M = 0] = t;
  else if ((t = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?/i))) {
    [, m, d, y, H = 0, M = 0] = t;
    if (t[6]) H = (Number(H) % 12) + (/pm/i.test(t[6]) ? 12 : 0);
  } else if ((t = s.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?/i))) {
    m = MONTHS[t[1].toLowerCase()]; d = t[2]; y = t[3]; H = t[4] || 0; M = t[5] || 0;
    if (t[6]) H = (Number(H) % 12) + (/pm/i.test(t[6]) ? 12 : 0);
  } else return null;
  if (!m) return null;
  const day = `${y}-${p2(m)}-${p2(d)}`;
  return withTime ? `${day}T${p2(H)}:${p2(M)}` : day;
}
/** WorkHorse schedule times are UTC; turn them into the company's local time. */
function utcToLocal(s, tz) {
  const t = String(s || '').match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
  if (!t) return null;
  const at = new Date(Date.UTC(+t[1], +t[2] - 1, +t[3], +t[4], +t[5]));
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(x => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
function parseAddress(s) {
  // "10607 East 56th Street , Indianapolis, IN, 46235"
  const parts = String(s || '').split(',').map(x => x.trim()).filter(Boolean);
  const out = { address: parts[0] || '', city: '', state: '', zip: '' };
  if (parts.length >= 4) { out.zip = parts.at(-1); out.state = parts.at(-2); out.city = parts.slice(1, -2).join(', '); }
  else if (parts.length === 3) { out.city = parts[1]; const sz = parts[2].split(/\s+/); out.state = sz[0]; out.zip = sz[1] || ''; }
  else if (parts.length === 2) out.city = parts[1];
  return out;
}
const systemOf = s => {
  const t = low(s);
  if (/sprinkler|backflow/.test(t)) return 'sprinkler';
  if (/extinguish/.test(t)) return 'extinguisher';
  if (/fire/.test(t)) return 'fire alarm';
  if (/video|camera|cctv|nvr/.test(t)) return 'camera';
  if (/access|card|door/.test(t)) return 'access control';
  if (/alarm|burg|monitor|intrusion/.test(t)) return 'alarm';
  return 'other';
};
const categoryOf = (name, brand) => {
  const t = low(`${name} ${brand}`);
  if (/extinguish/.test(t)) return 'extinguishers';
  if (/nvr|dvr|recorder/.test(t)) return 'recorders';
  if (/camera|dome|bullet|turret|ptz|uniview|hikvision|lens/.test(t)) return 'cameras';
  if (/smoke|heat det|pull station|horn|strobe|fire alarm|facp|notifier|fire-lite|silent knight|duct/.test(t)) return 'fire alarm devices';
  if (/panel|keypad|xr1|xt30|xt50|vista|communicator|cellular|lte/.test(t)) return 'alarm panels';
  if (/contact|motion|pir|glass|sensor|detector|keyfob|fob|siren|flood|co /.test(t)) return 'sensors & detectors';
  if (/reader|strike|maglock|access|prox|credential/.test(t)) return 'access control';
  if (/wire|cable|cat6|cat5|conduit|elbow|coupling|pipe/.test(t)) return 'cable & wire';
  if (/battery|power supply|transformer|ups/.test(t)) return 'power & batteries';
  if (/switch|router|poe|network|access point/.test(t)) return 'networking';
  return 'other';
};

// ------------------------------------------------------------------ the import
function mapOf(db) {
  const get = db.prepare('SELECT local_id FROM import_map WHERE source = ? AND kind = ? AND ext_id = ?');
  const put = db.prepare('INSERT OR REPLACE INTO import_map (source, kind, ext_id, tbl, local_id) VALUES (?,?,?,?,?)');
  return { get: (kind, ext) => get.get(SOURCE, kind, String(ext))?.local_id ?? null, put: (kind, ext, tbl, id) => put.run(SOURCE, kind, String(ext), tbl, id) };
}
function insert(db, table, row) {
  const keys = Object.keys(row).filter(k => row[k] !== undefined);
  return Number(db.prepare(`INSERT INTO "${table}" (${keys.map(k => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map(k => row[k])).lastInsertRowid);
}
/** Update only the fields WorkHorse has a value for, and (with keepLocal) only where ours is still blank. */
function patch(db, table, id, row, { keepLocal = [] } = {}) {
  const cur = db.prepare(`SELECT * FROM "${table}" WHERE id = ?`).get(id);
  if (!cur) return false;
  const keys = Object.keys(row).filter(k => row[k] !== undefined && row[k] !== '' && row[k] !== null && cur[k] !== row[k] && !(keepLocal.includes(k) && cur[k] != null && cur[k] !== ''));
  if (!keys.length) return false;
  db.prepare(`UPDATE "${table}" SET ${keys.map(k => `"${k}" = ?`).join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...keys.map(k => row[k]), id);
  return true;
}

export function runImport(db, files, user) {
  const s = getSettings(db);
  ownDomain = (String(s.company_email || '').split('@')[1] || '').toLowerCase();
  if (['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'aol.com', 'icloud.com'].includes(ownDomain)) ownDomain = '';
  const tz = s.timezone || 'America/New_York';
  const map = mapOf(db);
  const by = kind => files.filter(f => f.kind === kind).flatMap(f => records(f.content).rows);
  const office = db.prepare('SELECT id FROM offices WHERE is_main = 1').get()?.id ?? null;
  const R = {}; // report: kind → { created, updated, skipped, notes: [] }
  const rep = k => (R[k] ||= { created: 0, updated: 0, skipped: 0, unmatched: [] });
  const upsert = (kind, ext, table, row, opts) => {
    const id = map.get(kind, ext);
    if (id && db.prepare(`SELECT 1 FROM "${table}" WHERE id = ?`).get(id)) { if (patch(db, table, id, row, opts)) rep(kind).updated++; return id; }
    const nid = insert(db, table, row);
    map.put(kind, ext, table, nid); rep(kind).created++;
    return nid;
  };
  const custByName = new Map(), custByEmail = new Map();
  const remember = (id, name, mail) => { if (name) { const k = low(name); if (!custByName.has(k)) custByName.set(k, id); } if (mail) custByEmail.set(mail, id); };
  for (const c of db.prepare('SELECT id, name, email FROM customers').all()) remember(c.id, c.name, low(c.email));

  return tx(db, () => {
    // 1. Companies → commercial customers
    for (const c of by('companies')) {
      if (!c.ID || !c['Company Name']) { rep('companies').skipped++; continue; }
      const a = parseAddress(c.Address);
      const id = upsert('account', c.ID, 'customers', {
        type: 'commercial', name: c['Company Name'], email: email(c.Email) || email(c['Email 2']) || undefined, phone: phone(c.Phone) || undefined,
        billing_address: [a.address, c['Address 2']].filter(Boolean).join(', ') || undefined, city: a.city || undefined, state: a.state || undefined, zip: a.zip || undefined,
        tax_exempt: c['Tax Exempt'] === 'Yes' ? 1 : 0, status: 'active', stage: 'active', office_id: office, notify_email: 1, notify_sms: 1,
      }, { keepLocal: ['email', 'phone', 'billing_address', 'city', 'state', 'zip'] });
      remember(id, c['Company Name'], email(c.Email));
    }
    R.account = R.account || { created: 0, updated: 0, skipped: 0, unmatched: [] };

    // 2. Sites → locations, owned by the account (commercial) or the contact (residential)
    const siteCustomer = new Map(); // WorkHorse site id → customer id
    for (const st of by('sites')) {
      let cust = null;
      if (st['Parent Account ID']) {
        cust = map.get('account', st['Parent Account ID']) || upsert('account', st['Parent Account ID'], 'customers', {
          type: 'commercial', name: st['Parent Account'] || st['Site Name'], status: 'active', stage: 'active', office_id: office, notify_email: 1, notify_sms: 1 });
        remember(cust, st['Parent Account']);
        if (st['Parent Contact ID'] && st['Parent Contact']) {
          upsert('account_contact', `${st['Parent Account ID']}:${st['Parent Contact ID']}`, 'contacts', { customer_id: cust, name: st['Parent Contact'], is_primary: 0 });
        }
      } else if (st['Parent Contact ID']) {
        cust = upsert('contact', st['Parent Contact ID'], 'customers', {
          type: st['Address Type'] === 'commercial' ? 'commercial' : 'residential', name: st['Parent Contact'] || st['Site Name'], status: 'active', stage: 'active',
          office_id: office, notify_email: 1, notify_sms: 1 });
        remember(cust, st['Parent Contact']);
      }
      if (!cust) { rep('sites').skipped++; continue; }
      const lat = Number(st.Latitude), lng = Number(st.Longitude);
      const addr = [st.Address, st['Address 2']].filter(Boolean).join(', ');
      upsert('sites', st['Site ID'], 'locations', {
        customer_id: cust, name: st['Site Name'] || addr || 'Site', address: addr, city: st.City, state: st.State, zip: st['Zip Code'],
        lat: Number.isFinite(lat) && lat ? lat : undefined, lng: Number.isFinite(lng) && lng ? lng : undefined, phone: phone(st.Phone) || undefined, active: 1,
      });
      siteCustomer.set(st['Site ID'], cust);
      const since = date(st['Created At'], true);
      if (since) db.prepare('UPDATE customers SET created_at = ? WHERE id = ? AND created_at > ?').run(since.replace('T', ' '), cust, since.replace('T', ' '));
      // The first site fills in the customer's address and map point.
      patch(db, 'customers', cust, { service_address: addr, service_city: st.City, service_state: st.State, service_zip: st['Zip Code'],
        billing_address: addr, city: st.City, state: st.State, zip: st['Zip Code'], phone: phone(st.Phone) || undefined,
        lat: Number.isFinite(lat) && lat ? lat : undefined, lng: Number.isFinite(lng) && lng ? lng : undefined, tax_exempt: st['Tax Exempt'] === 'Yes' ? 1 : undefined },
      { keepLocal: ['service_address', 'service_city', 'service_state', 'service_zip', 'billing_address', 'city', 'state', 'zip', 'phone', 'lat', 'lng'] });
    }
    // Sites already imported earlier (from a previous run) also resolve.
    for (const m of db.prepare("SELECT ext_id, local_id FROM import_map WHERE source = ? AND kind = 'sites'").all(SOURCE)) {
      if (!siteCustomer.has(m.ext_id)) { const l = db.prepare('SELECT customer_id FROM locations WHERE id = ?').get(m.local_id); if (l) siteCustomer.set(m.ext_id, l.customer_id); }
    }
    const siteIndex = db.prepare('SELECT l.id, l.customer_id, l.name, l.address FROM locations l JOIN import_map m ON m.local_id = l.id AND m.source = ? AND m.kind = ?').all(SOURCE, 'sites');
    const siteByName = new Map();
    for (const l of siteIndex) { const k = low(l.name); (siteByName.get(k) || siteByName.set(k, []).get(k)).push(l); }
    /** "Site Name 123 Main St, City…" (work orders) or just the site name (payments) → { site, customer }. */
    const findSite = text => {
      const t = low(text);
      if (!t) return null;
      const exact = siteByName.get(t);
      if (exact?.length === 1) return exact[0];
      let best = null;
      for (const l of siteIndex) {
        const n = low(l.name), a = low(l.address);
        if (n && t.startsWith(n) && (!a || t.includes(a))) { if (!best || n.length > low(best.name).length) best = l; }
      }
      return best || (exact?.[0] ?? null);
    };

    // 3. Contacts on accounts (with their email)
    for (const r of by('relationships')) {
      const cust = map.get('account', r['Account ID']);
      if (!cust) { rep('relationships').skipped++; continue; }
      upsert('account_contact', `${r['Account ID']}:${r['Contact ID']}`, 'contacts', { customer_id: cust, name: r.Contact, email: email(r['Contact Email']) || undefined });
      if (email(r['Account Email'])) patch(db, 'customers', cust, { email: email(r['Account Email']) }, { keepLocal: ['email'] });
    }

    // 4. Contacts export (when provided): phones, emails, billing address
    for (const c of by('contacts')) {
      const ext = c['Contact ID'] || c.ID;
      const name = [c['First Name'], c['Last Name']].filter(Boolean).join(' ');
      const main = phone(c.Phone || c['Phone Number'] || c.Cell || c['Cell Phone']), cell = phone(c.Cell || c['Cell Phone']);
      const data = { email: email(c.Email) || email(c['Email 2']) || undefined, phone: main || undefined, alt_phone: cell && cell !== main ? cell : undefined };
      const cust = ext ? map.get('contact', ext) : null;
      const since = date(c['Customer Since']);
      if (cust && since) db.prepare('UPDATE customers SET created_at = ? WHERE id = ? AND substr(created_at,1,10) > ?').run(`${since} 00:00`, cust, since);
      if (cust) {
        patch(db, 'customers', cust, { ...data, billing_address: c.Address || undefined, city: c.City || undefined, state: c.State || undefined, zip: c['Zip code'] || c['Zip Code'] || c.Zip || undefined, contact_name: name || undefined },
          { keepLocal: ['email', 'phone', 'alt_phone', 'billing_address', 'city', 'state', 'zip'] });
        rep('contacts').updated++;
      }
      // The same person as a contact on companies.
      const onCompanies = db.prepare("SELECT local_id FROM import_map WHERE source = ? AND kind = 'account_contact' AND ext_id LIKE ?").all(SOURCE, `%:${ext}`);
      for (const m of onCompanies) patch(db, 'contacts', m.local_id, { email: data.email, phone: data.phone || data.alt_phone }, { keepLocal: ['email', 'phone'] });
      if (!cust && onCompanies.length) rep('contacts').updated++;
      if (!cust && !onCompanies.length) rep('contacts').skipped++; // no site and no company: nothing to attach them to
    }

    // 5. Subscriptions → recurring charges (billing here starts at WorkHorse's next invoice date)
    const FREQ = { monthly: 'monthly', quarterly: 'quarterly', 'semi-annually': 'semiannual', semiannually: 'semiannual', annually: 'annual', yearly: 'annual' };
    for (const sb of by('subscriptions')) {
      const cust = siteCustomer.get(sb['Site ID']);
      if (!cust) { rep('subscriptions').skipped++; rep('subscriptions').unmatched.push(sb['Site Name'] || sb['Site ID']); continue; }
      const live = sb.Status === 'Live';
      const next = date(sb['Next Invoice Day']) || date(sb['Start Date']);
      const freq = FREQ[low(sb.Interval)] || 'monthly';
      const multi = db.prepare('SELECT COUNT(*) AS n FROM locations WHERE customer_id = ?').get(cust).n > 1;
      upsert('subscription', sb.ID, 'recurring_charges', {
        customer_id: cust, site_id: map.get('sites', sb['Site ID']) || undefined, products: sb.Products || undefined,
        term_days: sb.Term !== '' && sb.Term != null && !isNaN(Number(sb.Term)) ? Number(sb.Term) : undefined, cancel_date: date(sb['Cancel Date']) || undefined, note: sb.Note || undefined,
        description: `${sb.Products || 'Monitoring'}${multi && sb['Site Name'] ? ` — ${sb['Site Name']}` : ''}`.slice(0, 200),
        // "Total" includes sales tax where it's charged (e.g. Ohio): keep the price before tax and mark it taxable.
        // The monthly rate (bills every 3 / 6 / 12 months are that many times it), before tax.
        amount: money(sb['Monthly Fee']) || round2((money(sb['Sub Total']) || money(sb.Total)) / ({ quarterly: 3, semiannual: 6, annual: 12 }[freq] || 1)), frequency: freq, start_month: next ? next.slice(0, 7) : undefined,
        taxable: money(sb.Total) > money(sb['Sub Total']) + 0.004 ? 1 : 0, active: live ? 1 : 0,
        days_in_advance: sb['Days in Advance'] !== '' && sb['Days in Advance'] != null ? Number(sb['Days in Advance']) || 0 : undefined,
        system_type: sb.System ? systemOf(sb.System) : systemOf(sb.Products),
      });
      patch(db, 'customers', cust, { email: email(sb.Email) || undefined, contact_name: sb['Contact Name'] || undefined,
        notify_email: /email/i.test(sb['Delivery Method']) ? 1 : undefined, preferred_payment: sb['Billing Type'] === 'Auto Draft' ? 'card' : undefined,
        autopay: live && sb['Billing Type'] === 'Auto Draft' ? 1 : undefined,
        invoice_delivery: /email/i.test(sb['Delivery Method']) && /mail/i.test(sb['Delivery Method'].replace(/email/gi, '')) ? 'email and mail' : /mail/i.test(sb['Delivery Method']) && !/email/i.test(sb['Delivery Method']) ? 'mail' : sb['Delivery Method'] ? 'email' : undefined,
      }, { keepLocal: ['email', 'contact_name'] });
    }

    // 6. Products → inventory items
    for (const p of by('products')) {
      if (!p.easy_name) { rep('products').skipped++; continue; }
      upsert('product', p.workhorse_id, 'inventory_items', {
        sku: p.manufacturer_sku || `WH-${p.workhorse_id}`, name: p.easy_name.slice(0, 200), category: p.type === 'Service' ? 'other' : categoryOf(p.easy_name, p.brand),
        manufacturer: p.brand || p.manufacturer || undefined, unit_cost: p.raw_cost !== '' ? money(p.raw_cost) : p.loaded_cost !== '' ? money(p.loaded_cost) : undefined,
        unit_price: p.sales_price !== '' ? money(p.sales_price) : undefined, active: p.is_active === '0' ? 0 : 1,
        notes: [p.description, p.type === 'Service' ? 'Labor / service item' : '', p.preferred_distributor ? `Distributor: ${p.preferred_distributor}` : ''].filter(Boolean).join('\n') || undefined,
      });
    }

    // 7. Technicians named on work orders
    const techByName = new Map(db.prepare('SELECT id, name FROM technicians').all().map(t => [low(t.name), t.id]));
    // Someone on a work order in the last 4 months stays active; older names are kept for history, inactive.
    const recent = new Set();
    const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
    for (const w of by('work_orders')) if (String(w['Scheduled Start - End Time']).slice(0, 10) >= since) String(w['Assigned to'] || '').split('\n').forEach(n => recent.add(low(n)));
    const techId = name => {
      const k = low(name);
      if (!k || /^unassigned/.test(k)) return null;
      if (!techByName.has(k)) { const id = insert(db, 'technicians', { name: name.trim(), active: recent.has(k) ? 1 : 0, color: '#64748b', office_id: office }); map.put('technician', k, 'technicians', id); rep('technicians').created++; techByName.set(k, id); }
      return techByName.get(k);
    };

    // 8. Work orders → service call history
    const TYPE = t => (/inspection/i.test(t) ? 'inspection' : /install|contract|prewire/i.test(t) ? 'installation' : /estimate|survey/i.test(t) ? 'estimate' : 'service');
    const STATUS = { closed: 'completed', canceled: 'cancelled', cancelled: 'cancelled', open: 'scheduled' };
    const crew = db.prepare('INSERT OR IGNORE INTO service_call_crew (service_call_id, technician_id) VALUES (?,?)');
    for (const w of by('work_orders')) {
      const site = findSite(w.Site);
      const cust = site?.customer_id || custByName.get(low(w.Customer));
      if (!cust) { rep('work_orders').skipped++; if (rep('work_orders').unmatched.length < 400) rep('work_orders').unmatched.push(w.Customer || w.Site); continue; }
      const [a, b] = String(w['Scheduled Start - End Time'] || '').split(' - ');
      const start = utcToLocal(a, tz), end = utcToLocal(b, tz);
      const people = String(w['Assigned to'] || '').split(/\n|,\s*(?=[A-Z])/).map(x => x.trim()).filter(Boolean);
      const lead = people.length ? techId(people[0]) : null;
      const status = STATUS[low(w.Status)] || 'scheduled';
      const typeText = w['Work Order`s Type'] || '';
      const id = upsert('work_order', w.ID, 'service_calls', {
        number: String(w.ID), customer_id: cust, site_id: site?.id ?? undefined, title: (w.Title || w['Deal Name'] || typeText || 'Work order').slice(0, 200), call_type: TYPE(`${typeText} ${w.Title}`),
        system_type: systemOf(`${w.Title} ${typeText} ${w['Deal Name']}`), priority: 'normal', status, technician_id: lead ?? undefined, office_id: office,
        scheduled_start: start ?? undefined, duration_hours: start && end ? Math.max(0.25, round2((new Date(end) - new Date(start)) / 3600e3)) : 1,
        completed_at: status === 'completed' ? (date(w['Completed At'], true) || date(w['Closed At'], true) || start) ?? undefined : undefined,
        description: [w['Deal Name'] ? `Deal: ${w['Deal Name']}` : '', w['Invoice Amount'] ? `Invoiced in WorkHorse: $${money(w['Invoice Amount']).toFixed(2)}` : '', `WorkHorse work order ${w.ID}`].filter(Boolean).join('\n'),
        billable: 0, no_parts_used: status === 'completed' ? 1 : 0, signature_waived: status === 'completed' ? 1 : 0, signature_waived_by: status === 'completed' ? 'Imported from WorkHorse' : undefined,
        created_at: (date(w['Created At'], true) || nowLocal()).replace('T', ' '),
      });
      for (const p of people.slice(1)) { const t = techId(p); if (t && t !== lead) crew.run(id, t); }
    }

    // 9. Deals → proposals (sales history); "Lead" deals are skipped
    const userByName = new Map(db.prepare('SELECT id, name FROM users').all().map(u => [low(u.name), u.id]));
    const DEAL = { sold: 'signed', 'proposal accepted': 'signed', 'agreement sent': 'sent', 'proposal sent': 'sent', 'proposal viewed': 'viewed', canceled: 'declined', cancelled: 'declined', lost: 'declined' };
    for (const d of by('deals')) {
      const st = DEAL[low(d['Sales Status'])];
      if (!st) { rep('deals').skipped++; continue; }
      const site = findSite(d.Site);
      const cust = custByName.get(low(d.Company)) || site?.customer_id || custByName.get(low(d.Contact));
      if (!cust) { rep('deals').skipped++; if (rep('deals').unmatched.length < 400) rep('deals').unmatched.push(d.Company || d.Contact || d.Site); continue; }
      const when = date(d.Date, true);
      const sys = d['System Types'] && d['System Types'] !== 'One Time' ? d['System Types'] : '';
      const rmr = money(d.RMR), total = money(d['Invoices Total']);
      upsert('deal', d.ID, 'proposals', {
        number: String(d.ID), customer_id: cust, site_id: site?.id ?? undefined, kind: rmr > 0 ? 'monitoring agreement' : 'installation agreement',
        title: [sys || 'Job', d.Site].filter(Boolean).join(' — ').slice(0, 200), status: st, category: sys ? systemOf(sys) : undefined,
        monthly_amount: rmr, subtotal: total, tax: 0, total, salesperson_id: userByName.get(low(d['Sales Person'])) ?? undefined, sales_user: d['Sales Person'] || undefined,
        sent_at: when ?? undefined, signed_at: st === 'signed' ? when ?? undefined : undefined, signed_by: st === 'signed' ? (d.Contact || 'Customer') : undefined,
        intro: [`WorkHorse deal ${d.ID}`, d['Install Status'] ? `Install: ${d['Install Status']}` : '', d['CS No.'] ? `CS #: ${d['CS No.']}` : ''].filter(Boolean).join(' · '),
        created_at: (when || nowLocal()).replace('T', ' '),
      });
      if (d['CS No.']) patch(db, 'customers', cust, { account_number: d['CS No.'] }, { keepLocal: ['account_number'] });
    }

    // 10. Leads → prospects
    const SRC = { 'existing customer': 'repeat customer', referral: 'referral', website: 'website', google: 'google', facebook: 'facebook' };
    for (const l of by('leads')) {
      const name = l['Company Name'] || [l['First Name'], l['Last Name']].filter(Boolean).join(' ');
      if (!name) { rep('leads').skipped++; continue; }
      const mail = email(l.Email) || email(l['Company Email']);
      if (!map.get('lead', l.ID) && mail && custByEmail.has(mail)) { rep('leads').skipped++; continue; } // already a customer
      const id = upsert('lead', l.ID, 'customers', {
        type: l['Company Name'] || l.Commercial === 'Yes' ? 'commercial' : 'residential', name, contact_name: l['Company Name'] ? [l['First Name'], l['Last Name']].filter(Boolean).join(' ') : undefined,
        email: mail || undefined, phone: phone(l.Phone || l.Cell) || undefined, alt_phone: l.Cell && l.Cell !== l.Phone ? phone(l.Cell) : undefined,
        billing_address: [l.Address, l['Address 2']].filter(Boolean).join(', ') || undefined, city: l.City || undefined, state: l.State || undefined, zip: l['Zip code'] || undefined,
        status: l.Status === 'Converted' ? 'active' : 'prospect', stage: 'lead', lead_source: SRC[low(l['Lead Source'])] || undefined, office_id: office, notify_email: 1, notify_sms: 1,
        notes: [l['Interested In'] ? `Interested in: ${l['Interested In']}` : '', l.Notes, l['Call Taker Notes'], l['Sales Person Notes'], l['Sales Person'] ? `Salesperson: ${l['Sales Person']}` : '', `WorkHorse lead ${l.ID}`].filter(Boolean).join('\n'),
        created_at: (date(l['Created At'], true) || nowLocal()).replace('T', ' '),
      }, { keepLocal: ['stage', 'status'] });
      remember(id, name, mail);
    }

    // 11. Transactions → invoices + payments (and declined payments for the declines report)
    // Approved payments, and voids/refunds (negative amounts that reverse them).
    const COUNTS = ['approved', 'accepted', 'voided', 'refunded'];
    const KIND = { subscription: 'monthly', 'service call': 'service', deal: 'installation', 'invisible deal': 'installation' };
    const METHOD = { check: 'check', cc: 'card', ach: 'ach', cash: 'cash', 'bank transfer': 'ach' };
    const groups = new Map();
    for (const t of by('transactions')) { if (!t['Invoice ID']) continue; (groups.get(t['Invoice ID']) || groups.set(t['Invoice ID'], []).get(t['Invoice ID'])).push(t); }
    // Emails and phones were filled in above; look customers up again with them.
    custByName.clear(); custByEmail.clear();
    for (const c of db.prepare('SELECT id, name, email FROM customers ORDER BY id').all()) remember(c.id, c.name, low(c.email));
    /** Someone who paid but has no site in the sites export (old/deleted site): keep the history under a customer. */
    const payer = t => {
      const name = (t['Company Name'] || t['Customer Name'] || '').trim();
      if (!name) return null;
      const id = upsert('payer', low(name), 'customers', { type: t['Company Name'] ? 'commercial' : 'residential', name, email: email(t['Customer Email']) || undefined,
        phone: phone(t['Customer Phone']) || phone(t['Contact Cell Phone']) || undefined, billing_address: t.Address || undefined, city: t.City || undefined, state: t.State || undefined,
        status: 'inactive', stage: 'active', office_id: office, notify_email: 1, notify_sms: 1, notes: 'Created from WorkHorse payment history (no site in the sites export).' });
      remember(id, name, email(t['Customer Email']));
      return id;
    };
    const qbSkip = db.prepare("INSERT OR IGNORE INTO qbo_map (entity, local_id, qbo_id, synced_at) VALUES (?, ?, 'skip:imported', datetime('now','localtime'))");
    const item = db.prepare('INSERT INTO invoice_items (invoice_id, description, qty, unit_price, taxable) VALUES (?,?,1,?,0)');
    for (const [invId, rows] of groups) {
      const t0 = rows[0];
      const site = findSite(t0.Site);
      const cust = site?.customer_id || custByName.get(low(t0['Company Name'])) || custByEmail.get(email(t0['Customer Email'])) || custByName.get(low(t0['Customer Name'])) || payer(t0);
      if (!cust) { rep('transactions').skipped += rows.length; continue; }
      patch(db, 'customers', cust, { email: email(t0['Customer Email']) || undefined, phone: phone(t0['Customer Phone']) || undefined, alt_phone: phone(t0['Contact Cell Phone']) || undefined }, { keepLocal: ['email', 'phone', 'alt_phone'] });
      const issued = date(t0['Created Date']) || todayLocal();
      const total = money(t0['Total Due']);
      const kind = KIND[low(t0['Model Type'])] || 'other';
      const ok = rows.filter(r => COUNTS.includes(low(r['Payment Status'])));
      const paid = round2(ok.reduce((x, r) => x + money(r['Amount Paid']), 0));
      const status = low(t0['Invoice Status']) === 'void' ? 'void' : low(t0['Invoice Status']) === 'open' ? (paid > 0 ? 'partial' : 'sent') : 'paid';
      // WorkHorse closed it: what was collected is what it came to (credits, write-offs and rounding included),
      // so nothing shows as owed that WorkHorse considers settled.
      const amount = status === 'paid' && Math.abs(paid - total) > 0.009 ? Math.max(0, paid) : total;
      const isNew = !map.get('wh_invoice', invId);
      const iid = upsert('wh_invoice', invId, 'invoices', {
        number: `WH-${t0['Invoice Reference'] || invId}`, customer_id: cust, kind, period: kind === 'monthly' ? issued.slice(0, 7) : undefined, issue_date: issued,
        due_date: date(t0['Due Date']) || issued, status, tax_rate: 0, subtotal: amount, tax: 0, total: amount,
        notes: `Imported from WorkHorse (invoice ${invId})${amount !== total ? `. WorkHorse total due $${total.toFixed(2)}; closed at $${amount.toFixed(2)} collected.` : ''}`,
        created_at: `${issued} 12:00:00`,
      });
      if (isNew) { item.run(iid, `${t0['Model Type'] || 'Invoice'} — WorkHorse #${t0['Invoice Reference'] || invId}${t0.Site ? ` (${t0.Site})` : ''}`, amount); qbSkip.run('invoice', iid); }
      else db.prepare('UPDATE invoice_items SET unit_price = ? WHERE invoice_id = ?').run(amount, iid);
      const seen = new Map();
      for (const r of rows) {
        const ps = low(r['Payment Status']);
        const base = `${invId}:${r['Transaction ID'] || r['Reference Number'] || ''}:${r['Amount Paid']}:${r['Created Date']}:${ps}`;
        const nth = (seen.get(base) || 0) + 1; seen.set(base, nth);
        const ext = nth > 1 ? `${base}#${nth}` : base; // the same payment listed twice is two payments
        if (ps === 'declined') {
          if (!map.get('wh_decline', ext)) {
            const aid = insert(db, 'audit_log', { user_name: 'WorkHorse', action: 'payment failed', resource: 'invoices', record_id: iid, detail: `${r['Payment Method'] || ''} ${r['Transaction Details'] || 'Declined'}`.trim(), created_at: (date(r['Created Date'], true) || nowLocal()).replace('T', ' ') });
            map.put('wh_decline', ext, 'audit_log', aid); rep('declines').created++;
          }
          continue;
        }
        if (!COUNTS.includes(ps)) { rep('transactions').skipped++; continue; }
        const m = low(r['Payment Method']);
        const isNewP = !map.get('wh_payment', ext);
        const pid = upsert('wh_payment', ext, 'payments', {
          invoice_id: iid, customer_id: cust, date: date(r['Deposit Date']) || date(r['Created Date']) || issued, amount: money(r['Amount Paid']),
          method: METHOD[m] || 'other', reference: (r['Reference Number'] || r['Transaction ID'] || (m === 'credit_memo' ? 'Credit memo' : m === 'bad_debt' ? 'Bad debt' : '')).slice(0, 80) || undefined,
          notes: [ps === 'voided' ? 'Voided payment (reverses an earlier one)' : ps === 'refunded' ? 'Refund' : '', m === 'credit_memo' ? 'Credit memo' : m === 'bad_debt' ? 'Written off (bad debt)' : '', r['Taken By'] ? `Taken by ${r['Taken By']}` : '', r['Paid By'] === 'automatically' ? 'Autopay' : ''].filter(Boolean).join(' · ') || undefined,
        });
        if (isNewP) qbSkip.run('payment', pid);
      }
    }

    // Placeholder emails from an earlier import (or typed into WorkHorse) are cleared.
    for (const t of ['customers', 'contacts']) {
      for (const r of db.prepare(`SELECT x.id, x.email FROM "${t}" x JOIN import_map m ON m.local_id = x.id AND m.source = ? AND m.tbl = ? WHERE COALESCE(x.email,'') <> ''`).all(SOURCE, t)) {
        if (placeholderEmail(low(r.email))) { db.prepare(`UPDATE "${t}" SET email = NULL WHERE id = ?`).run(r.id); rep('placeholder_emails').updated++; }
      }
    }

    // New invoices are numbered above WorkHorse's, so they never clash in QuickBooks.
    const whMax = Math.max(0, ...by('transactions').map(t => String(t['Invoice Reference'] || '')).filter(x => /^\d{1,9}$/.test(x)).map(Number));
    if (whMax && Number(getSettings(db).invoice_next_number || 0) <= whMax) { setSetting(db, 'invoice_next_number', String(whMax + 1)); rep('invoice_numbers').updated++; }

    // 12. Who's still a customer: a live subscription, or work/payments in the last two years.
    const cutoff = `${Number(todayLocal().slice(0, 4)) - 2}${todayLocal().slice(4, 10)}`;
    const ours = db.prepare("SELECT DISTINCT local_id FROM import_map WHERE source = ? AND kind IN ('account','contact','payer') AND tbl = 'customers'").all(SOURCE).map(r => r.local_id);
    let active = 0, inactive = 0;
    for (const id of ours) {
      const live = db.prepare('SELECT 1 FROM recurring_charges WHERE customer_id = ? AND active = 1').get(id)
        || db.prepare('SELECT 1 FROM payments WHERE customer_id = ? AND date >= ?').get(id, cutoff)
        || db.prepare('SELECT 1 FROM service_calls WHERE customer_id = ? AND substr(COALESCE(scheduled_start, created_at),1,10) >= ?').get(id, cutoff)
        || db.prepare("SELECT 1 FROM proposals WHERE customer_id = ? AND status IN ('sent','viewed') AND substr(created_at,1,10) >= ?").get(id, cutoff);
      db.prepare('UPDATE customers SET status = ?, stage = CASE WHEN ? = \'active\' THEN \'active\' ELSE stage END WHERE id = ?').run(live ? 'active' : 'inactive', live ? 'active' : 'inactive', id);
      if (live) active++; else inactive++;
    }

    // Checks against WorkHorse's own numbers
    const fileRmr = round2(by('subscriptions').filter(x => x.Status === 'Live').reduce((t, x) => t + money(x['Monthly Fee']), 0)); // before tax
    const ourRmr = round2(db.prepare("SELECT r.amount, r.frequency FROM recurring_charges r JOIN import_map m ON m.local_id = r.id AND m.source = ? AND m.kind = 'subscription' WHERE r.active = 1").all(SOURCE)
      .reduce((t, r) => t + r.amount, 0));
    const sumWhere = (sql, ...a) => round2(db.prepare(sql).get(...a)?.v || 0);
    const checks = {
      customers_active: active, customers_inactive: inactive,
      rmr_workhorse: fileRmr, rmr_imported: ourRmr,
      payments_workhorse: round2(by('transactions').filter(x => ['approved', 'accepted', 'voided', 'refunded'].includes(low(x['Payment Status']))).reduce((t, x) => t + money(x['Amount Paid']), 0)),
      payments_imported: sumWhere("SELECT SUM(p.amount) AS v FROM payments p JOIN import_map m ON m.local_id = p.id AND m.source = ? AND m.kind = 'wh_payment'", SOURCE),
      open_invoices: db.prepare("SELECT COUNT(*) AS n FROM invoices i JOIN import_map m ON m.local_id = i.id AND m.source = ? AND m.kind = 'wh_invoice' WHERE i.status IN ('sent','partial')").get(SOURCE).n,
    };
    for (const k of Object.keys(R)) R[k].unmatched = [...new Set(R[k].unmatched)].slice(0, 25);
    audit(db, user, 'import from WorkHorse', 'settings', null, JSON.stringify(Object.fromEntries(Object.entries(R).map(([k, v]) => [k, `${v.created}+${v.updated}~${v.skipped}`]))).slice(0, 900));
    return { report: R, checks };
  });
}

/** Take everything that came from WorkHorse back out (for a trial run). */
export function undoImport(db, user) {
  const order = ['wh_payment', 'wh_decline', 'wh_invoice', 'deal', 'work_order', 'subscription', 'account_contact', 'sites', 'product', 'lead', 'payer', 'contact', 'account', 'technician'];
  const n = {};
  tx(db, () => {
    for (const kind of order) {
      for (const m of db.prepare('SELECT tbl, local_id FROM import_map WHERE source = ? AND kind = ?').all(SOURCE, kind)) {
        if (m.tbl === 'invoices' || m.tbl === 'payments') db.prepare('DELETE FROM qbo_map WHERE entity = ? AND local_id = ? AND qbo_id = ?').run(m.tbl === 'invoices' ? 'invoice' : 'payment', m.local_id, 'skip:imported');
        if (m.tbl === 'technicians') { db.prepare('UPDATE service_calls SET technician_id = NULL WHERE technician_id = ?').run(m.local_id); }
        if (m.tbl === 'inventory_items' && db.prepare('SELECT 1 FROM stock WHERE item_id = ? AND qty <> 0').get(m.local_id)) continue; // in use now
        try { n[kind] = (n[kind] || 0) + db.prepare(`DELETE FROM "${m.tbl}" WHERE id = ?`).run(m.local_id).changes; } catch { /* still referenced by something made here */ }
      }
      db.prepare('DELETE FROM import_map WHERE source = ? AND kind = ?').run(SOURCE, kind);
    }
  });
  audit(db, user, 'remove imported WorkHorse data', 'settings', null, JSON.stringify(n));
  return n;
}

// ------------------------------------------------------------------ routes
export function registerImportRoutes(r) {
  const OWNER = G.manage;
  const list = db => db.prepare('SELECT id, kind, name, rows, uploaded_at, uploaded_by FROM import_files ORDER BY id').all();
  r('GET', '/api/import/workhorse', OWNER, ({ db }) => {
    const files = list(db);
    const have = new Set(files.map(f => f.kind));
    const imported = Object.fromEntries(db.prepare('SELECT kind, COUNT(*) AS n FROM import_map WHERE source = ? GROUP BY kind').all(SOURCE).map(x => [x.kind, x.n]));
    return { files, kinds: KINDS, wanted: WANTED.filter(([k]) => !have.has(k)), imported, last: db.prepare("SELECT created_at, detail FROM audit_log WHERE action = 'import from WorkHorse' ORDER BY id DESC LIMIT 1").get() || null };
  });
  r('POST', '/api/import/upload', OWNER, ({ db, body, user }) => {
    const text = String(body.text || '');
    if (!text.trim()) throw new HttpError(400, 'The file is empty');
    const { kind, rows } = records(text);
    if (!kind) throw new HttpError(400, `“${body.name || 'This file'}” doesn't look like a WorkHorse export we know. Send it to us and we'll add it.`);
    // A newer export of the same kind replaces the older one.
    db.prepare('DELETE FROM import_files WHERE kind = ? AND name = ?').run(kind, String(body.name || ''));
    const id = Number(db.prepare('INSERT INTO import_files (kind, name, rows, content, uploaded_by) VALUES (?,?,?,?,?)').run(kind, String(body.name || kind).slice(0, 200), rows.length, text, user.name).lastInsertRowid);
    audit(db, user, 'upload import file', 'settings', id, `${kind}: ${rows.length} rows`);
    return { id, kind, label: KINDS[kind].label, rows: rows.length, becomes: KINDS[kind].becomes };
  });
  r('DELETE', '/api/import/files/:id', OWNER, ({ db, params }) => { db.prepare('DELETE FROM import_files WHERE id = ?').run(Number(params.id)); return { ok: true }; });
  r('POST', '/api/import/workhorse/run', OWNER, ({ db, user }) => {
    const files = db.prepare('SELECT kind, content FROM import_files').all();
    if (!files.length) throw new HttpError(400, 'Upload the WorkHorse files first');
    return runImport(db, files, user);
  });
  r('POST', '/api/import/workhorse/undo', ['owner'], ({ db, user }) => undoImport(db, user));
}
