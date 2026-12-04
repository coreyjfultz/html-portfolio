// Offices and warehouses.
//
// A company can have several offices (each with its own address, customers, technicians and
// trucks) and separate warehouses (e.g. where extinguishers and spare equipment are stored).
//
// Stock locations: 0 is the *main stockroom* (the place marked "Main stockroom"), a positive
// number is a vehicle, and a negative number is another office/warehouse that keeps stock
// (-office id). Trucks restock from, and return extras to, their own office's stockroom when it
// keeps stock, otherwise the main stockroom.
import { getSettings, setSetting, tx } from './db.js';
import { HttpError, registerHooks } from './resources.js';
import { distanceM } from './timeclock.js';

export const stockLocOf = o => (o.main_stock ? 0 : -o.id);

/** Active offices/warehouses that have map coordinates. */
export const officesWithPoints = db => db.prepare('SELECT * FROM offices WHERE active = 1 AND lat IS NOT NULL AND lng IS NOT NULL ORDER BY is_main DESC, name').all();

/** The main (head) office, if any. */
export const mainOffice = db => db.prepare('SELECT * FROM offices WHERE active = 1 ORDER BY is_main DESC, id LIMIT 1').get() || null;

/** Where a truck restocks from: its office's stockroom if that keeps stock, else the main stockroom. */
export function stockHome(db, vehicleId) {
  const o = vehicleId ? db.prepare('SELECT o.* FROM vehicles v JOIN offices o ON o.id = v.office_id WHERE v.id = ? AND o.active = 1').get(vehicleId) : null;
  return o?.keeps_stock ? stockLocOf(o) : 0;
}

/** Is this a place stock can be kept (main stockroom, an office/warehouse that keeps stock, or a vehicle)? */
export function validStockLocation(db, id) {
  if (id === 0) return true;
  if (id > 0) return !!db.prepare('SELECT 1 FROM vehicles WHERE id = ?').get(id);
  return !!db.prepare('SELECT 1 FROM offices WHERE id = ? AND keeps_stock = 1').get(-id);
}

/** Which office a job is run from: the job's, else the customer's, else the tech's, else the main office. */
export function officeForJob(db, { office_id, customer_id, technician_id } = {}) {
  const pick = id => (id ? db.prepare('SELECT * FROM offices WHERE id = ? AND active = 1').get(id) : null);
  return pick(office_id)
    || pick(customer_id && db.prepare('SELECT office_id FROM customers WHERE id = ?').get(customer_id)?.office_id)
    || pick(technician_id && db.prepare('SELECT office_id FROM technicians WHERE id = ?').get(technician_id)?.office_id)
    || mainOffice(db);
}
/** Map point for a job's office (falls back to the office address in Settings). */
export function officePointForJob(db, job) {
  const o = officeForJob(db, job);
  if (o?.lat != null && o?.lng != null) return { lat: o.lat, lng: o.lng, name: o.name };
  const s = getSettings(db);
  return s.office_lat !== '' && s.office_lng !== '' && s.office_lat != null ? { lat: Number(s.office_lat), lng: Number(s.office_lng), name: 'Office' } : null;
}

/** The office or warehouse a point is at (for clock in/out), or null. */
export function officeAt(db, pos, slack = 0) {
  const fallback = Math.max(50, Number(getSettings(db).office_radius_m) || 300);
  let best = null;
  for (const o of officesWithPoints(db)) {
    const d = distanceM(o, pos);
    if (d - slack <= (Number(o.clock_radius_m) || fallback) && (!best || d < best.d)) best = { office: o, d: Math.round(d) };
  }
  return best;
}

// Keep exactly one main office and one main stockroom; the main office's address is the company's.
registerHooks('offices', {
  beforeSave(db, data, { existing, body }) {
    const row = { ...(existing || {}), ...data };
    if (row.kind === 'warehouse' && !existing && !('keeps_stock' in body)) data.keeps_stock = 1;
    if (row.main_stock) data.keeps_stock = 1;
    if (existing && 'keeps_stock' in data && !data.keeps_stock && existing.keeps_stock && !existing.main_stock) {
      const left = db.prepare('SELECT COALESCE(SUM(qty),0) AS q FROM stock WHERE location_id = ?').get(-existing.id).q;
      if (left) throw new HttpError(409, `${existing.name} still has ${left} items in stock. Move them first (Inventory → Transfer).`);
    }
    if (existing && 'address' in data && data.address !== existing.address && !('lat' in body)) { data.lat = null; data.lng = null; data.geocode_failed = 0; }
    if (existing?.main_stock && 'main_stock' in data && !data.main_stock) throw new HttpError(400, 'Pick another place as the main stockroom instead (tick it there).');
    if (existing?.is_main && 'active' in data && !data.active) throw new HttpError(400, 'Make another office the main office first.');
  },
  afterSave(db, row, { existing }) {
    if (row.is_main) {
      db.prepare('UPDATE offices SET is_main = 0 WHERE id <> ? AND is_main = 1').run(row.id);
      for (const [k, v] of [['office_address', [row.address, row.city, row.state, row.zip].filter(Boolean).join(', ')], ['office_lat', row.lat ?? ''], ['office_lng', row.lng ?? '']]) setSetting(db, k, String(v));
    }
    if (row.main_stock && !existing?.main_stock) {
      // This place becomes stock location 0; the old main stockroom keeps its stock under its own id.
      const old = db.prepare('SELECT * FROM offices WHERE main_stock = 1 AND id <> ?').get(row.id);
      tx(db, () => {
        const swap = (a, b) => {
          for (const [t, cols] of [['stock', ['location_id']], ['stock_movements', ['from_location', 'to_location']], ['purchase_invoices', ['location_id']], ['service_call_parts', ['location_id']]]) {
            // Through a parking value, since (item, location) is unique in stock.
            for (const c of cols) for (const [x, y] of [[a, -2e9], [b, a], [-2e9, b]]) db.prepare(`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`).run(y, x);
          }
        };
        swap(0, -row.id); // 0 ↔ this place (so whatever was "main" moves to the old place's own id below)
        if (old) {
          // What was at 0 is now at -row.id but belongs to the old main stockroom.
          swap(-row.id, -old.id);
          db.prepare('UPDATE offices SET main_stock = 0 WHERE id = ?').run(old.id);
        }
      });
    }
  },
  beforeDelete(db, row) {
    if (row.is_main) throw new HttpError(400, 'This is the main office. Make another office the main office first.');
    if (row.main_stock) throw new HttpError(400, 'This is the main stockroom. Pick another place as the main stockroom first.');
    const left = db.prepare('SELECT COALESCE(SUM(qty),0) AS q FROM stock WHERE location_id = ?').get(-row.id).q;
    if (left) throw new HttpError(409, `${row.name} still has ${left} items in stock. Move them first (Inventory → Transfer).`);
  },
});

// ------------------------------------------------------------------ customers and quotes by office
// Customers belong to an office (Indianapolis, Cambridge…): their jobs and quotes are run from it,
// and lists open on each person's home office.
const activeOffice = (db, id) => (id ? db.prepare("SELECT * FROM offices WHERE id = ? AND active = 1").get(Number(id)) || null : null);

/** The signed-in person's home office id, if they have one. */
export const homeOfficeId = (db, user) => activeOffice(db, user?.office_id)?.id ?? null;

/** The office a proposal is quoted from when it isn't the main office (its address and phone go on the document). */
export function quotingOffice(db, p) {
  const o = activeOffice(db, p?.office_id) || (p?.office_id ? db.prepare('SELECT * FROM offices WHERE id = ?').get(p.office_id) : null);
  return o && !o.is_main ? o : null;
}

const OPEN_UNSTARTED = "('new','scheduled','on hold')";
/** A customer moved office: their jobs that haven't started and their draft quotes go with them. */
export function moveOpenWork(db, customerId, fromOffice, toOffice) {
  if (!toOffice) return { jobs: 0, quotes: 0 };
  const jobs = db.prepare(`UPDATE service_calls SET office_id = ? WHERE customer_id = ? AND status IN ${OPEN_UNSTARTED} AND (office_id IS NULL OR office_id IS ?)`).run(toOffice, customerId, fromOffice ?? null).changes;
  const quotes = db.prepare("UPDATE proposals SET office_id = ? WHERE customer_id = ? AND status = 'draft' AND (office_id IS NULL OR office_id IS ?)").run(toOffice, customerId, fromOffice ?? null).changes;
  return { jobs: Number(jobs), quotes: Number(quotes) };
}
registerHooks('customers', {
  beforeSave(db, data, { isCreate, user }) {
    // New customers belong to the office of whoever adds them, else the main office.
    if (isCreate && !data.office_id) data.office_id = homeOfficeId(db, user) ?? mainOffice(db)?.id ?? null;
  },
  afterSave(db, row, { isCreate, existing }) {
    // Moving a customer to another office moves their work that hasn't started, and draft quotes, with them.
    if (isCreate || !existing || (existing.office_id ?? null) === (row.office_id ?? null) || !row.office_id) return;
    moveOpenWork(db, row.id, existing.office_id, row.office_id);
  },
});

registerHooks('proposals', {
  beforeSave(db, data, { isCreate, user }) {
    // Quoted from the customer's office unless one is picked; else the writer's office, else the main one.
    if (isCreate && !data.office_id) {
      data.office_id = activeOffice(db, data.customer_id && db.prepare('SELECT office_id FROM customers WHERE id = ?').get(data.customer_id)?.office_id)?.id
        ?? homeOfficeId(db, user) ?? mainOffice(db)?.id ?? null;
    }
    if (data.office_id && !db.prepare('SELECT 1 FROM offices WHERE id = ?').get(Number(data.office_id))) throw new HttpError(400, 'Unknown office');
  },
});

// A new job is run from the customer's office unless one is picked.
registerHooks('service_calls', {
  beforeSave(db, data, { isCreate }) {
    if (isCreate && !data.office_id && data.customer_id) {
      const o = db.prepare('SELECT office_id FROM customers WHERE id = ?').get(data.customer_id)?.office_id;
      if (o) data.office_id = o;
    }
  },
});
