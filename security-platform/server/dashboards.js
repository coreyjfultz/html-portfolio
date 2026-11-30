// Customizable dashboards and the jobs map.
//
// - Each person's dashboard layout (which cards, in what order) is saved to their account.
// - Owners and administrators set the starting layout for each role.
// - /api/jobs-map: service calls with their map position, for the jobs map and the dashboard card.
import { G, ROLES, ROLE_INFO, customerAccess, isFieldRole } from '../public/js/schema.js';
import { DASHBOARD_TEMPLATES, cleanLayout, templateFor, availableCards } from '../public/js/dashboard-cards.js';
import { getSettings, DEFAULT_SETTINGS } from './db.js';
import { HttpError, todayLocal } from './resources.js';
import { audit } from './security.js';
import { officePoint } from './timeclock.js';
import { officesWithPoints } from './offices.js';

function roleDefaults(db) {
  try { return JSON.parse(getSettings(db).dashboard_defaults || '{}') || {}; } catch { return {}; }
}

/** The layout a role starts with: what the owner set for it, or its template. */
export function roleLayout(db, role) {
  const set = roleDefaults(db)[role];
  return { cards: cleanLayout(set || DASHBOARD_TEMPLATES[templateFor(role)].cards, role), custom: !!set, template: templateFor(role) };
}

export function userLayout(db, user) {
  const row = db.prepare("SELECT value FROM user_prefs WHERE user_id = ? AND key = 'dashboard'").get(user.id);
  let mine = null;
  try { mine = row ? JSON.parse(row.value) : null; } catch { mine = null; }
  const def = roleLayout(db, user.role);
  return { cards: mine ? cleanLayout(mine, user.role) : def.cards, personal: !!mine, role_default: def.cards, available: availableCards(user.role) };
}

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

export function registerDashboardRoutes(r) {
  r('GET', '/api/dashboard/layout', G.all, ({ db, user }) => userLayout(db, user));
  r('PUT', '/api/dashboard/layout', G.all, ({ db, user, body }) => {
    if (body.reset) db.prepare("DELETE FROM user_prefs WHERE user_id = ? AND key = 'dashboard'").run(user.id);
    else {
      if (!Array.isArray(body.cards)) throw new HttpError(400, 'Choose the cards to show');
      db.prepare(`INSERT INTO user_prefs (user_id, key, value) VALUES (?, 'dashboard', ?)
        ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = datetime('now','localtime')`).run(user.id, JSON.stringify(cleanLayout(body.cards, user.role)));
    }
    return userLayout(db, user);
  });

  // Starting layouts per role (owners and administrators).
  r('GET', '/api/dashboard/defaults', G.manage, ({ db }) => ({
    roles: ROLES.map(role => ({ role, label: ROLE_INFO[role]?.label || role, available: availableCards(role), ...roleLayout(db, role) })),
    templates: DASHBOARD_TEMPLATES,
  }));
  r('PUT', '/api/dashboard/defaults', G.manage, ({ db, user, body }) => {
    const role = String(body.role || '');
    if (!ROLES.includes(role)) throw new HttpError(400, 'Unknown role');
    const all = roleDefaults(db);
    if (body.reset) delete all[role];
    else {
      if (!Array.isArray(body.cards)) throw new HttpError(400, 'Choose the cards to show');
      all[role] = cleanLayout(body.cards, role);
    }
    db.prepare("INSERT INTO settings(key, value) VALUES ('dashboard_defaults', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(all));
    audit(db, user, 'update dashboard default', 'settings', null, role);
    return { role, ...roleLayout(db, role) };
  });

  // Service calls on a map. Technicians see only their own jobs; others see every job they can see.
  r('GET', '/api/jobs-map', G.all, ({ db, user, query }) => {
    if (customerAccess(user.role) === 'none') throw new HttpError(403, 'Your role does not have access to jobs');
    const s = getSettings(db);
    const from = isDate(query.from) ? query.from : todayLocal();
    const to = isDate(query.to) && query.to >= from ? query.to : from;
    const tech = isFieldRole(user.role);
    const where = ["sc.status <> 'cancelled'"];
    const args = [];
    const dated = "(sc.scheduled_start IS NOT NULL AND substr(sc.scheduled_start,1,10) BETWEEN ? AND ?)";
    if (query.unscheduled === '1' && !tech) where.push(`(${dated} OR (sc.scheduled_start IS NULL AND sc.status NOT IN ('completed','cancelled')))`);
    else where.push(dated);
    args.push(from, to);
    const crew = '(sc.technician_id = ? OR sc.id IN (SELECT service_call_id FROM service_call_crew WHERE technician_id = ?))';
    if (tech) { where.push(crew); args.push(Number(user.technician_id) || -1, Number(user.technician_id) || -1); }
    else if (query.technician_id === 'none') where.push('sc.technician_id IS NULL');
    else if (Number(query.technician_id)) { where.push(crew); args.push(Number(query.technician_id), Number(query.technician_id)); }
    if (query.open === '1') where.push("sc.status NOT IN ('completed','cancelled')");
    const rows = db.prepare(`SELECT sc.id, sc.number, sc.title, sc.status, sc.priority, sc.call_type, sc.scheduled_start, sc.duration_hours,
        sc.customer_id, sc.site_id, sc.technician_id, c.name AS customer, c.phone AS customer_phone, t.name AS tech_name, t.color,
        COALESCE(l.lat, c.lat) AS lat, COALESCE(l.lng, c.lng) AS lng, l.name AS site_name,
        CASE WHEN l.id IS NOT NULL THEN l.address ELSE COALESCE(NULLIF(c.service_address,''), c.billing_address) END AS address,
        CASE WHEN l.id IS NOT NULL THEN l.city ELSE COALESCE(NULLIF(c.service_city,''), c.city) END AS city,
        CASE WHEN l.id IS NOT NULL THEN l.state ELSE COALESCE(NULLIF(c.service_state,''), c.state) END AS state,
        CASE WHEN l.id IS NOT NULL THEN l.zip ELSE COALESCE(NULLIF(c.service_zip,''), c.zip) END AS zip
      FROM service_calls sc JOIN customers c ON c.id = sc.customer_id
      LEFT JOIN locations l ON l.id = sc.site_id LEFT JOIN technicians t ON t.id = sc.technician_id
      WHERE ${where.join(' AND ')} ORDER BY sc.scheduled_start IS NULL, sc.scheduled_start, sc.id LIMIT 1000`).all(...args);
    const calls = rows.map(c => ({ ...c, point: c.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng } : null }));
    const techs = tech ? [] : db.prepare('SELECT id, name, color FROM technicians WHERE active = 1 ORDER BY name').all();
    return { from, to, calls, technicians: techs, office: officePoint(s), offices: officesWithPoints(db).map(o => ({ id: o.id, name: o.name, kind: o.kind, lat: o.lat, lng: o.lng })), tiles: s.map_tiles || DEFAULT_SETTINGS.map_tiles,
      missing: calls.filter(c => !c.point).length, can_lookup: G.manage.includes(user.role) };
  });
}
