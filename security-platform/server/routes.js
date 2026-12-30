// Custom (non-CRUD) endpoints: auth, users, settings, dashboard, billing runs,
// inventory moves, maintenance, reports, search, export, backup.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RESOURCES, MAINTENANCE, customerAccess, isFieldRole, isPrivilegedRole, BILLING_FREQ } from '../public/js/schema.js';
import { getSettings, DEFAULT_SETTINGS, PRIVATE_SETTINGS, SECRET_SETTINGS, INTERNAL_SETTINGS, tx, DATA_DIR } from './db.js';
import { markInvoiceDirty, qboConfig, qboConnected, authorizeUrl, handleCallback, disconnect as qboDisconnect, listItems as qboItems, syncAll as qboSync, exportFile } from './quickbooks.js';
import { queue, notifyOnMyWay, notifyScheduled, sendEmail, sendSms, mailConfig, smsConfig, appUrl } from './notify.js';
import { ingest, processInvoice, receive, saveReview, parseInboundEmail, filePath } from './receiving.js';
import { aiConfigured } from './extract.js';
import { callToEvent, buildCalendar } from './calendar.js';
import { decodeImage, saveImage, sendImage, removeImage } from './media.js';
import { sendForSignature, duplicate, publicView, byToken, markViewed, sign, decline, signingUrl, openInPerson, signedPdf } from './proposals.js';
import { sendPdf } from './proposalpdf.js';
import { registerPortalRoutes, invite as portalInvite } from './portal.js';
import { registerTruckStockRoutes } from './truckstock.js';
import { registerTimeClockRoutes } from './timeclock.js';
import { registerPhoneRoutes, onCallFeedEvents } from './phone.js';
import { registerTrackingRoutes } from './tracking.js';
import { registerPhoneTrackRoutes } from './phonetrack.js';
import { importExpenses, accountMapping, setAccountCategory } from './qboexpenses.js';
import { registerBudgetRoutes } from './budget.js';
import { registerCommsRoutes, smsInboundUrl, smsStatusUrl } from './comms.js';
import { registerCommissionRoutes, registerStatementRoutes } from './commissions.js';
import { registerReportHubRoutes } from './reporthub.js';
import { registerImportRoutes } from './importer.js';
import { validStockLocation } from './offices.js';
import { isOnCrew } from './crew.js';
import { profitability, jobCost, setLabor, refreshGasPrices, vehicleRates, GAS_REGIONS, estimateProposal } from './jobcost.js';
import { registerInspectionRoutes } from './inspections.js';
import { registerBuildingReportsRoutes } from './buildingreports.js';
import { registerVehicleCheckRoutes } from './vehiclechecks.js';
import { registerSurveyRoutes } from './surveys.js';
import { registerChatRoutes } from './chat.js';
import { registerPushRoutes } from './push.js';
import { registerNativeRoutes } from './native.js';
import { registerDashboardRoutes } from './dashboards.js';
import { templateFor } from '../public/js/dashboard-cards.js';
import { registerTimeOffRoutes, timeOffEvents, holidayEvents } from './timeoff.js';
import { registerHrRoutes } from './hr.js';
import { registerPayRoutes } from './pay.js';
import { registerLibraryRoutes } from './library.js';
import { registerTaskRoutes, taskFeedEvents } from './tasks.js';
import { registerCallRoutes } from './calls.js';
import { registerOrgRoutes, checkSupervisor, supervisorOf } from './org.js';
import { registerRoleRoutes } from './roles.js';
import { registerSalesPhotoRoutes, sendProposalItemPhoto, sendProposalSurveyPhoto } from './salesphotos.js';
import { requestOrigin } from './net.js';
import { runBackup, listBackups, backupConfig, backupDir, offsiteConfig, uploadOffsite, testOffsite, listOffsite, fetchOffsite, verifyBackup, deletedCustomers, recoverCustomer, DEFAULT_BACKUP_DIR } from './backup.js';
import { openAlerts, resolveAlert } from './alerts.js';
import { putOnTest, clearTest, markConfirmed, logEvent, ingestSignals, stationInfo, CONNECTORS } from './monitoring.js';
import { stripeConfig, checkoutForInvoice, checkoutForSetup, listMethods, removeMethod, setDefaultMethod, chargeSaved, payLink, handleWebhook } from './payments.js';

/** For technicians, keep only rows about customers on their schedule (rows with no customer, like vehicles, stay). */
function scoped(db, user, rows, key = 'customer_id') {
  const ids = techCustomerIds(db, user);
  return ids ? rows.filter(r => r[key] == null || ids.has(r[key])) : rows;
}
function callCustomerCheck(db, user, callId) {
  const call = db.prepare('SELECT customer_id FROM service_calls WHERE id = ?').get(Number(callId));
  if (!call) throw new HttpError(404, 'Service call not found');
  assertCustomerVisible(db, user, call.customer_id);
}

export function baseUrl(db, req) {
  const s = getSettings(db);
  if (s.public_url) return s.public_url.replace(/\/$/, '');
  return requestOrigin(req);
}
import {
  HttpError, list, get, create, update, adjustStock, techCustomerIds, assertCustomerVisible, grantAccess, recalcInvoice, round2, todayLocal, nowLocal, addMonths, addDays,
  placeSql,
} from './resources.js';
import {
  hashPassword, verifyPassword, validatePassword, createSession, destroySession, audit, encrypt, decrypt,
  loginAllowed, recordFailedLogin, clearLogins,
} from './security.js';

import { G, ROLES } from '../public/js/schema.js';
import { render as renderMessage, registerTemplateRoutes, registerRmrRoutes } from './templates.js';
import { billingPlan, lineFor, monthsOf, createMonthlyInvoice, registerAutoBillingRoutes } from './autobill.js';
import { registerCreditRoutes, releaseInvoiceCredits, autoApplyIfOn } from './credits.js';
import { registerCollectionRoutes } from './collections.js';
import { registerCustomerStatementRoutes } from './statements.js';
import { registerBookingAdminRoutes } from './booking.js';
import { registerPayRateRoutes } from './payrates.js';
import { registerBillRoutes } from './vendorbills.js';
import { registerSalesFlowRoutes, approvers } from './salesflow.js';
import { registerSchedulingRoutes, upcomingInspections } from './scheduling.js';
import { registerQboDupeRoutes } from './qbodupes.js';
import { registerOfficeToolRoutes, duplicateCustomers, agreementAudit } from './officetools.js';
const ALL = G.all;
const MANAGE = G.manage;
const BILLING = G.billing;

const monthLabel = p => new Date(p + '-15T00:00:00Z').toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthsBetween = (from, to) => {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while ((y < ty || (y === ty && m <= tm)) && out.length < 120) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
};
const monthStart = () => todayLocal().slice(0, 8) + '01';
const monthEnd = d => addDays(addMonths(d.slice(0, 8) + '01', 1), -1);

function requireStr(v, label) {
  if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, `${label} is required`);
  return v.trim();
}

/** A home office id from a form (blank = none). */
function checkOffice(db, v) {
  if (v === '' || v == null) return null;
  if (!db.prepare('SELECT 1 FROM offices WHERE id = ?').get(Number(v))) throw new HttpError(400, 'Unknown office');
  return Number(v);
}

function publicUser(u) {
  return u && { id: u.id, name: u.name, email: u.email, role: u.role, technician_id: u.technician_id, office_id: u.office_id ?? null };
}

// Settings someone with only the HR permission may change.
const HR_SETTINGS = new Set(['workday_hours', 'pto_default_vacation', 'pto_default_sick', 'pto_default_personal', 'pto_allow_negative', 'holiday_blocks', 'timeoff_notify_managers', 'timeoff_managers_decide']);

export function buildRoutes() {
  const routes = [];
  const r = (method, pattern, roles, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, roles, handler });
  };

  // ------------------------------------------------------------ auth
  r('GET', '/api/auth/state', null, ({ db, user }) => ({
    needsSetup: db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0,
    user: publicUser(user),
    company: getSettings(db).company_name,
    logo: (getSettings(db).logo_key || '').slice(0, 8) || null,
    icon: (getSettings(db).icon_key || '').slice(0, 8) || null,
  }));

  r('POST', '/api/auth/setup', null, ({ db, body, setCookie }) => {
    if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) throw new HttpError(409, 'Setup already completed');
    const name = requireStr(body.name, 'Name');
    const email = requireStr(body.email, 'Email').toLowerCase();
    const err = validatePassword(body.password);
    if (err) throw new HttpError(400, err);
    const info = db.prepare("INSERT INTO users(name, email, password_hash, role) VALUES (?,?,?,'owner')").run(name, email, hashPassword(body.password));
    if (body.company_name) db.prepare("UPDATE settings SET value = ? WHERE key = 'company_name'").run(String(body.company_name).trim());
    setCookie(createSession(db, Number(info.lastInsertRowid)));
    audit(db, { id: Number(info.lastInsertRowid), name }, 'setup', 'users', Number(info.lastInsertRowid));
    return { ok: true };
  });

  r('POST', '/api/auth/login', null, ({ db, body, setCookie, ip }) => {
    const email = String(body.email || '').trim().toLowerCase();
    const key = `${ip}|${email}`;
    if (!loginAllowed(key)) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!u || !u.active || !verifyPassword(String(body.password || ''), u.password_hash)) {
      recordFailedLogin(key);
      throw new HttpError(401, 'Invalid email or password');
    }
    clearLogins(key);
    setCookie(createSession(db, u.id));
    audit(db, u, 'login', 'users', u.id);
    return { user: publicUser(u) };
  });

  r('POST', '/api/auth/logout', null, ({ db, token, setCookie }) => {
    destroySession(db, token);
    setCookie(null);
    return { ok: true };
  });

  r('POST', '/api/auth/password', ALL, ({ db, user, body }) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    if (!verifyPassword(String(body.current || ''), u.password_hash)) throw new HttpError(400, 'Current password is incorrect');
    const err = validatePassword(body.password);
    if (err) throw new HttpError(400, err);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(body.password), user.id);
    audit(db, user, 'change password', 'users', user.id);
    return { ok: true };
  });

  // ------------------------------------------------------------ users
  r('GET', '/api/users', G.people, ({ db }) => db.prepare(`SELECT u.id, u.name, u.email, u.role, u.technician_id, u.active, u.last_login, u.job_title, u.supervisor_id, u.office_id,
      t.name AS technician_name, s.name AS supervisor_name, o.name AS office_name FROM users u LEFT JOIN technicians t ON t.id = u.technician_id LEFT JOIN users s ON s.id = u.supervisor_id LEFT JOIN offices o ON o.id = u.office_id
      ORDER BY u.active DESC, u.name`).all());

  r('POST', '/api/users', G.people, ({ db, body, user }) => {
    if (!G.manage.includes(user.role) && isPrivilegedRole(body.role)) throw new HttpError(403, 'Only an owner or administrator can create accounts with admin rights');
    const name = requireStr(body.name, 'Name');
    const email = requireStr(body.email, 'Email').toLowerCase();
    if (!ROLES.includes(body.role)) throw new HttpError(400, 'Invalid role');
    if (body.role === 'owner' && user.role !== 'owner') throw new HttpError(403, 'Only an owner can create another owner account');
    const err = validatePassword(body.password);
    if (err) throw new HttpError(400, err);
    try {
      const sup = checkSupervisor(db, null, body.supervisor_id);
      const officeId = checkOffice(db, body.office_id);
      const info = db.prepare('INSERT INTO users(name, email, password_hash, role, technician_id, supervisor_id, job_title) VALUES (?,?,?,?,?,?,?)')
        .run(name, email, hashPassword(body.password), body.role, body.technician_id ? Number(body.technician_id) : null, sup, String(body.job_title || '').trim().slice(0, 60) || null);
      db.prepare('UPDATE users SET office_id = ? WHERE id = ?').run(officeId, Number(info.lastInsertRowid));
      audit(db, user, 'create', 'users', Number(info.lastInsertRowid), body.role);
      return { id: Number(info.lastInsertRowid) };
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'A user with that email already exists');
      throw e;
    }
  });

  r('PUT', '/api/users/:id', G.people, ({ db, body, user, params }) => {
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(params.id));
    if (!target) throw new HttpError(404, 'Not found');
    if (!G.manage.includes(user.role) && (isPrivilegedRole(target.role) || isPrivilegedRole(body.role ?? target.role))) throw new HttpError(403, 'Only an owner or administrator can change accounts with admin rights');
    const role = body.role ?? target.role;
    const active = body.active === undefined ? target.active : (body.active ? 1 : 0);
    if (!ROLES.includes(role)) throw new HttpError(400, 'Invalid role');
    if ((target.role === 'owner' || role === 'owner') && user.role !== 'owner') throw new HttpError(403, 'Only an owner can change owner accounts');
    if (target.role === 'owner' && (role !== 'owner' || !active)) {
      const owners = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1").get().n;
      if (owners <= 1) throw new HttpError(400, 'You must keep at least one active owner');
    }
    db.prepare('UPDATE users SET name = ?, email = ?, role = ?, active = ?, technician_id = ? WHERE id = ?').run(
      body.name?.trim() || target.name, body.email?.trim().toLowerCase() || target.email, role, active,
      body.technician_id === undefined ? target.technician_id : (body.technician_id ? Number(body.technician_id) : null), target.id);
    if ('supervisor_id' in body) {
      const sup = checkSupervisor(db, target.id, body.supervisor_id);
      if (sup !== target.supervisor_id) audit(db, user, 'change supervisor', 'users', target.id, sup ? db.prepare('SELECT name FROM users WHERE id = ?').get(sup).name : 'none');
      db.prepare('UPDATE users SET supervisor_id = ? WHERE id = ?').run(sup, target.id);
    }
    if ('office_id' in body) db.prepare('UPDATE users SET office_id = ? WHERE id = ?').run(checkOffice(db, body.office_id), target.id);
    if ('job_title' in body) db.prepare('UPDATE users SET job_title = ? WHERE id = ?').run(String(body.job_title || '').trim().slice(0, 60) || null, target.id);
    // People who leave: their reports move up to the leaver's own supervisor.
    if (!active && target.active) db.prepare('UPDATE users SET supervisor_id = ? WHERE supervisor_id = ?').run(target.supervisor_id, target.id);
    if (body.password) {
      const err = validatePassword(body.password);
      if (err) throw new HttpError(400, err);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(body.password), target.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
    }
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
    audit(db, user, 'update', 'users', target.id, body.password ? 'password reset' : null);
    return { ok: true };
  });

  // ------------------------------------------------------------ settings
  r('GET', '/api/settings', ALL, ({ db, user }) => {
    const s = getSettings(db);
    for (const k of SECRET_SETTINGS) { s[`${k}__set`] = !!s[k]; delete s[k]; }
    for (const k of INTERNAL_SETTINGS) delete s[k];
    if (!MANAGE.includes(user.role)) for (const k of PRIVATE_SETTINGS) delete s[k];
    else { s.email_ready = mailConfig(db).ok; s.sms_ready = smsConfig(db).ok; s.sms_inbound_url = smsInboundUrl(db); s.sms_status_ok = !!smsStatusUrl(db); }
    return s;
  });
  r('PUT', '/api/settings', G.settings, ({ db, body, user }) => {
    const up = db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    const full = G.manage.includes(user.role);
    if (!full && (!G.hr.includes(user.role) || Object.keys(body).some(k => k in DEFAULT_SETTINGS && !HR_SETTINGS.has(k)))) throw new HttpError(403, 'You can change the time-off and holiday settings only');
    const backupKeys = Object.keys(body).filter(k => k.startsWith('backup_') || k.startsWith('offsite_'));
    if (backupKeys.length && user.role !== 'owner') throw new HttpError(403, 'Only an owner can change backup settings');
    if ('backup_passphrase_history' in body) delete body.backup_passphrase_history;
    if (body.backup_passphrase) {
      if (String(body.backup_passphrase).length < 12) throw new HttpError(400, 'Use a backup password of at least 12 characters (a few random words works well)');
      // Keep earlier passwords so older backups can still be opened.
      const cur = getSettings(db);
      if (cur.backup_passphrase) {
        let hist = []; try { hist = JSON.parse(decrypt(cur.backup_passphrase_history || '') || '[]'); } catch { hist = []; }
        let old = ''; try { old = decrypt(cur.backup_passphrase); } catch { old = ''; }
        if (old && old !== body.backup_passphrase) hist = [old, ...hist.filter(x => x !== old)].slice(0, 10);
        db.prepare("INSERT INTO settings(key, value) VALUES ('backup_passphrase_history', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(encrypt(JSON.stringify(hist)));
      }
    }
    if (body.backup_local_dir) {
      const dir = String(body.backup_local_dir).trim();
      if (!path.isAbsolute(dir)) throw new HttpError(400, 'The backup folder must be a full path, like /mnt/backup-disk/secureops');
      try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.accessSync(dir, fs.constants.W_OK); } catch { throw new HttpError(400, `The server can’t write to ${dir}`); }
    }
    if (body.offsite_enabled === '1' && !body.backup_passphrase && !getSettings(db).backup_passphrase && !process.env.BACKUP_PASSPHRASE) throw new HttpError(400, 'Set a backup password first: off-site copies are always encrypted');
    for (const k of Object.keys(DEFAULT_SETTINGS)) {
      if (!(k in body) || INTERNAL_SETTINGS.has(k)) continue;
      if (SECRET_SETTINGS.has(k)) { if (body[k]) up.run(k, encrypt(String(body[k]))); continue; } // blank = keep
      if (!PRIVATE_SETTINGS.has(k)) up.run(k, String(body[k] ?? ''));
    }
    audit(db, user, 'update', 'settings', null);
    return getSettings(db);
  });

  r('POST', '/api/settings/logo', MANAGE, ({ db, body, user }) => {
    const img = decodeImage(body.data, { maxBytes: 2 * 1024 * 1024 });
    const old = getSettings(db).logo_key;
    const key = saveImage('branding', img);
    db.prepare("INSERT INTO settings(key, value) VALUES ('logo_key', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key);
    removeImage('branding', old);
    audit(db, user, 'update logo', 'settings', null);
    return { ok: true };
  });
  r('DELETE', '/api/settings/logo', MANAGE, ({ db, user }) => {
    removeImage('branding', getSettings(db).logo_key);
    db.prepare("UPDATE settings SET value = '' WHERE key = 'logo_key'").run();
    audit(db, user, 'remove logo', 'settings', null);
    return { ok: true };
  });
  // Public: shown on sign-in, invoices, agreements and the customer portal.
  r('GET', '/api/public/logo', null, ({ db, res }) => {
    const key = getSettings(db).logo_key;
    if (!key) throw new HttpError(404, 'No logo');
    sendImage(res, 'branding', key, { cache: 'public, max-age=3600', shared: true });
    return undefined;
  });

  // Square company icon (browser tab, home-screen icon, the phone app). The browser makes it
  // square (from an upload, or from the logo) before sending it.
  r('POST', '/api/settings/icon', MANAGE, ({ db, body, user }) => {
    const img = decodeImage(body.data, { maxBytes: 2 * 1024 * 1024, allowed: ['image/png', 'image/jpeg'] });
    const old = getSettings(db).icon_key;
    const key = saveImage('branding', img);
    db.prepare("INSERT INTO settings(key, value) VALUES ('icon_key', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key);
    removeImage('branding', old);
    audit(db, user, 'update icon', 'settings', null);
    return { ok: true, icon: key.slice(0, 8) };
  });
  r('DELETE', '/api/settings/icon', MANAGE, ({ db, user }) => {
    removeImage('branding', getSettings(db).icon_key);
    db.prepare("UPDATE settings SET value = '' WHERE key = 'icon_key'").run();
    audit(db, user, 'remove icon', 'settings', null);
    return { ok: true };
  });
  // Public. Without a company icon, the Covenant Systems shield.
  r('GET', '/api/public/icon', null, ({ db, res }) => {
    const key = getSettings(db).icon_key;
    if (!key) { res.writeHead(302, { Location: '/icons/icon-512.png', 'Cache-Control': 'no-cache' }); res.end(); return undefined; }
    sendImage(res, 'branding', key, { cache: 'public, max-age=3600', shared: true });
    return undefined;
  });

  r('GET', '/api/audit', MANAGE, ({ db, query }) =>
    db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(Math.min(Number(query.limit) || 300, 2000)));

  // ------------------------------------------------------------ dashboard
  r('GET', '/api/dashboard', ALL, ({ db, user }) => {
    const today = todayLocal();
    const isTech = isFieldRole(user.role);
    if (customerAccess(user.role) === 'none') return { today, no_customers: true, todayCalls: [], openCalls: 0, unassignedCalls: 0, emergencies: 0, customers: [], maintenance: [], lowStock: [] };
    const seesMoney = BILLING.includes(user.role);
    const tid = Number(user.technician_id) || 0;
    const callWhere = isTech && user.technician_id ? `AND (t.technician_id = ${tid} OR t.id IN (SELECT service_call_id FROM service_call_crew WHERE technician_id = ${tid}))` : '';
    const todayCalls = list(db, 'service_calls', { from: today, to: today, limit: 200 }, user)
      .filter(c => !isTech || !user.technician_id || c.technician_id === user.technician_id || JSON.parse(c.helper_ids || '[]').includes(user.technician_id))
      .sort((a, b) => (a.scheduled_start || '').localeCompare(b.scheduled_start || ''));
    const out = {
      today,
      todayCalls,
      openCalls: db.prepare(`SELECT COUNT(*) AS n FROM service_calls t WHERE status NOT IN ('completed','cancelled') ${callWhere}`).get().n,
      unassignedCalls: db.prepare(`SELECT COUNT(*) AS n FROM service_calls WHERE status NOT IN ('completed','cancelled') AND technician_id IS NULL`).get().n,
      // Jobs waiting for a technician or a time: signed installs, automatic inspections, customer requests.
      toSchedule: isTech ? [] : scoped(db, user, db.prepare(`SELECT sc.id, sc.number, sc.title, sc.call_type, sc.priority, sc.status, sc.created_at, sc.po_number, sc.technician_id, sc.scheduled_start, sc.description,
          sc.customer_id, c.name AS customer, c.type AS customer_type, p.id AS proposal_id, p.number AS proposal_number, p.signed_at, t.name AS technician
        FROM service_calls sc JOIN customers c ON c.id = sc.customer_id LEFT JOIN proposals p ON p.id = sc.proposal_id LEFT JOIN technicians t ON t.id = sc.technician_id
        WHERE sc.status NOT IN ('completed','cancelled') AND (sc.technician_id IS NULL OR sc.scheduled_start IS NULL)
        ORDER BY CASE sc.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, (p.id IS NULL), sc.created_at LIMIT 40`).all()),
      duplicates: G.manage.includes(user.role) ? (dg => ({ count: dg.length, top: dg.slice(0, 5).map(g => ({ names: g.customers.map(c => c.name), reasons: g.reasons })) }))(duplicateCustomers(db)) : null,
      agreements: G.salesOrBilling.includes(user.role) ? (a => ({ count: a.length, rmr: round2(a.reduce((t, c) => t + c.rmr, 0)), residential: a.filter(c => c.type === 'residential').length, commercial: a.filter(c => c.type === 'commercial').length, top: a.slice(0, 5) }))(agreementAudit(db)) : null,
      estimatesToApprove: approvers(db).includes(user.role) ? db.prepare(`SELECT id, number, title, sales_user, total, monthly_amount FROM proposals WHERE approval_status = 'needs approval' AND status = 'draft' ORDER BY id`).all() : [],
      // Emergencies are for the people who dispatch and work jobs, not for accounting.
      emergencies: templateFor(user.role) === 'accounting' ? 0
        : db.prepare(`SELECT COUNT(*) AS n FROM service_calls t WHERE status NOT IN ('completed','cancelled') AND priority = 'emergency' ${callWhere}`).get().n,
      customers: db.prepare(`SELECT type, COUNT(*) AS n FROM customers WHERE status = 'active' GROUP BY type`).all(),
      maintenance: scoped(db, user, maintenanceDue(db, 30)),
      inspections: isTech ? [] : scoped(db, user, upcomingInspections(db, 30)),
      lowStock: db.prepare(`SELECT i.id, i.name, i.sku, i.reorder_level, COALESCE(SUM(s.qty),0) AS total_qty
        FROM inventory_items i LEFT JOIN stock s ON s.item_id = i.id WHERE i.active = 1
        GROUP BY i.id HAVING total_qty < i.reorder_level ORDER BY total_qty - i.reorder_level LIMIT 10`).all(),
    };
    if (seesMoney) {
      const m = today.slice(0, 7);
      out.mrr = round2(db.prepare(`SELECT COALESCE(SUM(rc.amount),0) AS s FROM recurring_charges rc JOIN customers c ON c.id = rc.customer_id
        WHERE rc.active = 1 AND c.status = 'active'`).get().s);
      const open = list(db, 'invoices', { status__in: 'sent,partial' }, user).filter(i => i.balance > 0);
      out.arTotal = round2(open.reduce((s, i) => s + i.balance, 0));
      const overdue = open.filter(i => i.display_status === 'overdue');
      out.overdueTotal = round2(overdue.reduce((s, i) => s + i.balance, 0));
      out.overdueInvoices = overdue.sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 8);
      out.monthRevenue = round2(db.prepare(`SELECT COALESCE(SUM(total),0) AS s FROM invoices WHERE status NOT IN ('void','draft') AND substr(issue_date,1,7) = ?`).get(m).s);
      out.monthCollected = round2(db.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE substr(date,1,7) = ?`).get(m).s);
      out.monthExpenses = round2(db.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE substr(date,1,7) = ?`).get(m).s);
      out.monthlyBilled = !!db.prepare(`SELECT 1 FROM invoices WHERE kind = 'monthly' AND period = ? AND status <> 'void' LIMIT 1`).get(m);
      out.drafts = db.prepare(`SELECT COUNT(*) AS n FROM invoices WHERE status = 'draft'`).get().n;
      out.receivingReview = db.prepare(`SELECT COUNT(*) AS n FROM purchase_invoices WHERE status IN ('needs review','error')`).get().n;
      out.uninvoicedCalls = db.prepare(`SELECT COUNT(*) AS n FROM service_calls WHERE status = 'completed' AND billable = 1 AND invoice_id IS NULL`).get().n;
    }
    return out;
  });

  r('GET', '/api/search', ALL, ({ db, query, user }) => {
    const q = String(query.q || '').trim();
    if (q.length < 2) return [];
    const out = [];
    const push = (kind, rows, toItem) => rows.forEach(x => out.push({ kind, ...toItem(x) }));
    push('Customer', list(db, 'customers', { q, limit: 8 }, user), c => ({ id: c.id, title: c.name, sub: [c.type, c.phone, c.city].filter(Boolean).join(' · '), href: `#/customers/${c.id}` }));
    push('Service call', list(db, 'service_calls', { q, limit: 6 }, user), c => ({ id: c.id, title: `SC-${c.number} ${c.title}`, sub: `${c.customer_id_label} · ${c.status}`, href: `#/calls/${c.id}` }));
    if (BILLING.includes(user.role)) {
      push('Invoice', list(db, 'invoices', { q, limit: 5 }), i => ({ id: i.id, title: `Invoice #${i.number}`, sub: `${i.customer_id_label} · $${i.total}`, href: `#/invoices/${i.id}` }));
    }
    push('Equipment', list(db, 'installed_equipment', { q, limit: 5 }, user), e => ({ id: e.id, title: `${e.description}${e.serial_number ? ` · S/N ${e.serial_number}` : ''}`, sub: `${e.customer_id_label}${e.location ? ` · ${e.location}` : ''}${e.warranty_expires ? ` · warranty to ${e.warranty_expires}` : ''}`, href: `#/customers/${e.customer_id}?tab=equipment` }));
    push('Item', list(db, 'inventory_items', { q, limit: 5 }), i => ({ id: i.id, title: i.name, sub: `${i.sku || ''} · ${i.total_qty} on hand`, href: `#/inventory/${i.id}` }));
    push('Vehicle', list(db, 'vehicles', { q, limit: 3 }), v => ({ id: v.id, title: v.unit_name, sub: [v.year, v.make, v.model].filter(Boolean).join(' '), href: `#/vehicles/${v.id}` }));
    push('Technician', list(db, 'technicians', { q, limit: 3 }), t => ({ id: t.id, title: t.name, sub: t.phone || '', href: `#/technicians` }));
    return out;
  });

  // ------------------------------------------------------------ alarm monitoring
  const acctOr404 = (db, id, user) => {
    const a = db.prepare('SELECT * FROM monitoring_accounts WHERE id = ?').get(Number(id));
    if (!a) throw new HttpError(404, 'Monitoring account not found');
    if (user) assertCustomerVisible(db, user, a.customer_id);
    return a;
  };
  r('GET', '/api/monitoring/:id/events', ALL, ({ db, params, query, user }) => {
    acctOr404(db, params.id, user);
    const where = ['account_id = ?'];
    const args = [Number(params.id)];
    if (query.type) { where.push('event_type IN (' + String(query.type).split(',').map(() => '?').join(',') + ')'); args.push(...String(query.type).split(',')); }
    if (query.from) { where.push('occurred_at >= ?'); args.push(query.from); }
    if (query.to) { where.push('occurred_at <= ?'); args.push(query.to + 'T23:59'); }
    return db.prepare(`SELECT * FROM monitoring_events WHERE ${where.join(' AND ')} ORDER BY occurred_at DESC, id DESC LIMIT ?`).all(...args, Math.min(Number(query.limit) || 300, 2000));
  });
  r('POST', '/api/monitoring/:id/events', ALL, ({ db, params, body, user }) => {
    acctOr404(db, params.id, user);
    const description = String(body.description || '').trim();
    if (!description) throw new HttpError(400, 'Describe what happened');
    logEvent(db, Number(params.id), { type: ['note', 'alarm', 'trouble', 'restore', 'test', 'cancel', 'other'].includes(body.type) ? body.type : 'note', code: body.code, zone: body.zone, description, disposition: body.disposition, time: body.time, source: 'manual', user });
    return { ok: true };
  });
  r('GET', '/api/monitoring/:id/station', ALL, ({ db, params, user }) => stationInfo(db, acctOr404(db, params.id, user).station_id));
  r('POST', '/api/monitoring/:id/test', ALL, ({ db, params, body, user }) => { acctOr404(db, params.id, user); return putOnTest(db, params.id, body, user); });
  r('POST', '/api/monitoring/:id/test/clear', ALL, ({ db, params, user }) => { acctOr404(db, params.id, user); return clearTest(db, params.id, user); });
  r('POST', '/api/monitoring/:id/confirmed', ALL, ({ db, params, user }) => { acctOr404(db, params.id, user); markConfirmed(db, params.id, user); return { ok: true }; });
  r('GET', '/api/monitoring-on-test', ALL, ({ db, user }) => scoped(db, user, db.prepare(`SELECT a.id, a.account_number, a.test_until, a.test_reason, a.test_by, a.customer_id, c.name AS customer, s.name AS station
    FROM monitoring_accounts a JOIN customers c ON c.id = a.customer_id JOIN monitoring_stations s ON s.id = a.station_id WHERE a.status = 'on test' ORDER BY a.test_until`).all()));
  r('GET', '/api/monitoring-stations/:id/feed', MANAGE, ({ db, params, req }) => {
    const s = db.prepare('SELECT inbound_token, connector FROM monitoring_stations WHERE id = ?').get(Number(params.id));
    if (!s) throw new HttpError(404, 'Not found');
    return { url: `${baseUrl(db, req)}/api/inbound/monitoring/${s.inbound_token}`, connectors: Object.entries(CONNECTORS).map(([k, v]) => ({ id: k, label: v.label, connected: !!v.connected })) };
  });
  r('POST', '/api/monitoring-stations/:id/feed/reset', MANAGE, ({ db, params, user }) => {
    db.prepare('UPDATE monitoring_stations SET inbound_token = ? WHERE id = ?').run(crypto.randomBytes(20).toString('base64url'), Number(params.id));
    audit(db, user, 'reset signal feed', 'monitoring_stations', Number(params.id));
    return { ok: true };
  });
  // Signals pushed by a central station (or middleware). The secret key in the URL is the credential.
  r('POST', '/api/inbound/monitoring/:token', null, ({ db, params, body }) => ingestSignals(db, params.token, body));
  // Turn the "monitoring center / account #" already typed on alarm systems into linked monitoring accounts.
  r('POST', '/api/monitoring/import-alarm-systems', MANAGE, ({ db, user }) => tx(db, () => {
    const rows = db.prepare(`SELECT a.* FROM alarm_systems a WHERE COALESCE(a.monitoring_account,'') <> ''
      AND NOT EXISTS (SELECT 1 FROM monitoring_accounts m WHERE m.alarm_system_id = a.id)`).all();
    let created = 0;
    for (const a of rows) {
      const name = (a.monitoring_center || 'Central station').trim();
      let st = db.prepare('SELECT id FROM monitoring_stations WHERE lower(name) = lower(?)').get(name);
      if (!st) st = { id: create(db, 'monitoring_stations', { name }, user).id };
      create(db, 'monitoring_accounts', { customer_id: a.customer_id, site_id: a.site_id, station_id: st.id, account_number: a.monitoring_account, alarm_system_id: a.id, status: 'active',
        communicator: { cellular: 'cellular', ip: 'IP', 'dual path': 'dual path', 'phone line': 'POTS' }[a.communicator] || null, service_type: 'burglary' }, user);
      created++;
    }
    return { created };
  }));

  // ------------------------------------------------------------ QuickBooks & accounting exports
  r('GET', '/api/qbo/status', BILLING, ({ db }) => {
    const c = qboConfig(db);
    const errors = db.prepare("SELECT entity, local_id, error, synced_at FROM qbo_map WHERE error IS NOT NULL ORDER BY synced_at DESC LIMIT 50").all();
    const synced = db.prepare("SELECT entity, COUNT(*) AS n FROM qbo_map WHERE qbo_id IS NOT NULL AND error IS NULL GROUP BY entity").all();
    return { has_app: !!(c.clientId && c.clientSecret), client_id: c.clientId, env: c.env, connected: qboConnected(db), company: c.company, item_id: c.itemId, tax_item_id: c.taxItemId, bad_debt_item_id: getSettings(db).qbo_bad_debt_item_id || '',
      auto_sync: c.autoSync, sync_drafts: c.syncDrafts, bill_account: getSettings(db).qbo_bill_account || '', last_sync: c.lastSync, redirect_uri: c.redirectUri, errors, synced: Object.fromEntries(synced.map(x => [x.entity, x.n])),
      expenses: { on: getSettings(db).qbo_import_expenses !== '0', from: getSettings(db).qbo_expenses_from || `${todayLocal().slice(0, 4)}-01-01`, last: getSettings(db).qbo_expenses_synced || null,
        count: db.prepare("SELECT COUNT(*) AS n FROM expenses WHERE source = 'quickbooks'").get().n, linked: db.prepare("SELECT COUNT(*) AS n FROM expenses WHERE qbo_id IS NOT NULL AND source <> 'quickbooks'").get().n } };
  });
  r('PUT', '/api/qbo/settings', BILLING, ({ db, body, user }) => {
    const up = db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const k of ['qbo_client_id', 'qbo_item_id', 'qbo_tax_item_id', 'qbo_bad_debt_item_id', 'export_income_account', 'export_tax_account']) if (k in body) up.run(k, String(body[k] ?? '').trim());
    if ('qbo_environment' in body) up.run('qbo_environment', body.qbo_environment === 'production' ? 'production' : 'sandbox');
    if ('qbo_auto_sync' in body) up.run('qbo_auto_sync', body.qbo_auto_sync ? '1' : '0');
    if ('qbo_sync_drafts' in body) up.run('qbo_sync_drafts', body.qbo_sync_drafts ? '1' : '0');
    if ('qbo_bill_account' in body) up.run('qbo_bill_account', String(body.qbo_bill_account || ''));
    if ('qbo_import_expenses' in body) up.run('qbo_import_expenses', body.qbo_import_expenses ? '1' : '0');
    if ('qbo_expenses_from' in body) {
      if (body.qbo_expenses_from && !/^\d{4}-\d{2}-\d{2}$/.test(body.qbo_expenses_from)) throw new HttpError(400, 'Pick a start date');
      up.run('qbo_expenses_from', body.qbo_expenses_from || '');
      up.run('qbo_expenses_synced', ''); // next import looks again from that date
    }
    if (body.qbo_client_secret) up.run('qbo_client_secret', encrypt(String(body.qbo_client_secret).trim()));
    audit(db, user, 'update', 'settings', null, 'QuickBooks');
    return { ok: true };
  });
  r('POST', '/api/qbo/connect', BILLING, ({ db }) => ({ url: authorizeUrl(db) }));
  r('GET', '/api/qbo/callback', null, async ({ db, query, res }) => {
    let to = '/#/accounting?qbo=connected';
    try { await handleCallback(db, query); } catch (e) { to = `/#/accounting?qbo_error=${encodeURIComponent(e.message)}`; }
    res.writeHead(302, { Location: to }); res.end();
    return undefined;
  });
  r('POST', '/api/qbo/disconnect', BILLING, async ({ db, user }) => { await qboDisconnect(db, user); return { ok: true }; });
  r('GET', '/api/qbo/items', BILLING, ({ db }) => qboItems(db));
  r('POST', '/api/qbo/sync', BILLING, ({ db, user }) => qboSync(db, { user }));
  r('POST', '/api/qbo/expenses/import', BILLING, ({ db, user, body }) => importExpenses(db, { user, full: !!body.full }));
  r('GET', '/api/qbo/expense-accounts', BILLING, ({ db }) => accountMapping(db));
  r('PUT', '/api/qbo/expense-accounts', BILLING, ({ db, user, body }) => setAccountCategory(db, String(body.account || ''), String(body.category || ''), user));
  r('GET', '/api/accounting/export', BILLING, ({ db, query, res, user }) => {
    const f = exportFile(db, query.format, { from: query.from || undefined, to: query.to || undefined });
    res.writeHead(200, { 'Content-Type': f.type, 'Content-Disposition': `attachment; filename="${f.name}"` });
    res.end(f.body);
    audit(db, user, 'accounting export', null, null, query.format);
    return undefined;
  });

  // ------------------------------------------------------------ customer portal
  registerPortalRoutes(r);

  // ------------------------------------------------------------ truck stock, job materials, start-of-day check
  registerTruckStockRoutes(r);

  // ------------------------------------------------------------ time clock
  registerTimeClockRoutes(r);

  // ------------------------------------------------------------ on-call rotation & company phone (Twilio)
  registerPhoneRoutes(r, { create });

  // ------------------------------------------------------------ vehicle tracking, maps, travel time
  registerTrackingRoutes(r);
  registerPhoneTrackRoutes(r);
  registerBudgetRoutes(r);
  registerCommsRoutes(r);
  registerCommissionRoutes(r);
  registerReportHubRoutes(r);
  registerTemplateRoutes(r);
  registerImportRoutes(r);
  registerAutoBillingRoutes(r);
  registerCreditRoutes(r);
  registerCollectionRoutes(r);
  registerCustomerStatementRoutes(r);
  registerPayRateRoutes(r);
  registerStatementRoutes(r);
  registerBillRoutes(r);
  registerSalesFlowRoutes(r);
  registerSchedulingRoutes(r);
  registerQboDupeRoutes(r);
  registerOfficeToolRoutes(r);
  registerBookingAdminRoutes(r);
  registerRmrRoutes(r);

  // ------------------------------------------------------------ fire inspection reports
  registerInspectionRoutes(r);
  registerBuildingReportsRoutes(r, { baseUrl });

  // ------------------------------------------------------------ vehicle checklist
  registerVehicleCheckRoutes(r);

  // ------------------------------------------------------------ customer surveys & technician ratings
  registerSurveyRoutes(r);

  // ------------------------------------------------------------ team chat & push notifications
  registerChatRoutes(r);
  registerPushRoutes(r);
  registerNativeRoutes(r);
  registerDashboardRoutes(r);

  // ------------------------------------------------------------ time off
  registerTimeOffRoutes(r);
  registerHrRoutes(r);
  registerPayRoutes(r);
  registerLibraryRoutes(r);
  registerTaskRoutes(r);
  registerCallRoutes(r);
  registerOrgRoutes(r);
  registerRoleRoutes(r);
  registerSalesPhotoRoutes(r);

  // ------------------------------------------------------------ alerts for the owner / office
  r('GET', '/api/alerts', G.staff, ({ db, user }) => openAlerts(db, user.role));
  r('POST', '/api/alerts/:id/resolve', G.staff, ({ db, params, user }) => { resolveAlert(db, params.id, user); return { ok: true }; });
  r('POST', '/api/customers/:id/portal-invite', G.customers, ({ db, params, body, user }) => portalInvite(db, Number(params.id), user, { email: body.email }));
  r('GET', '/api/customers/:id/portal-users', G.customers, ({ db, params }) =>
    db.prepare('SELECT id, name, email, email_verified, active, last_login, created_at FROM portal_users WHERE customer_id = ? ORDER BY id').all(Number(params.id)));
  r('PUT', '/api/portal-users/:id', G.manage, ({ db, params, body, user }) => {
    db.prepare('UPDATE portal_users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, Number(params.id));
    if (!body.active) db.prepare('DELETE FROM portal_sessions WHERE portal_user_id = ?').run(Number(params.id));
    audit(db, user, body.active ? 'enable portal login' : 'disable portal login', 'portal_users', Number(params.id));
    return { ok: true };
  });

  // ------------------------------------------------------------ online payments (Stripe)
  r('GET', '/api/payments/config', BILLING, ({ db }) => {
    const c = stripeConfig(db);
    return { ok: c.ok, test: c.test, ach: c.ach, webhook_ready: !!c.webhookSecret, webhook_url: `${appUrl(db)}/api/stripe/webhook` };
  });
  r('POST', '/api/invoices/:id/pay-link', BILLING, ({ db, params }) => {
    if (!stripeConfig(db).ok) throw new HttpError(400, 'Online payments are not set up yet (Settings → Payments).');
    return { url: payLink(db, Number(params.id)) };
  });
  r('POST', '/api/invoices/:id/email-pay-link', BILLING, ({ db, params, user }) => {
    if (!stripeConfig(db).ok) throw new HttpError(400, 'Online payments are not set up yet (Settings → Payments).');
    const inv = get(db, 'invoices', params.id);
    if (!(inv.balance > 0)) throw new HttpError(400, 'Nothing is owed on this invoice');
    const c = db.prepare('SELECT name, contact_name, email FROM customers WHERE id = ?').get(inv.customer_id);
    if (!c.email) throw new HttpError(400, 'This customer has no email address');
    const url = payLink(db, inv.id);
    const msg = renderMessage(db, 'invoice', { customer: c.contact_name || c.name, invoice_number: inv.number, amount: `$${inv.balance.toFixed(2)}`, due_date: inv.due_date || 'now', link: url });
    queue(() => sendEmail(db, { to: c.email, related: { type: 'invoice', id: inv.id }, subject: msg.subject, text: msg.text }));
    if (inv.status === 'draft') db.prepare("UPDATE invoices SET status = 'sent' WHERE id = ?").run(inv.id);
    audit(db, user, 'email pay link', 'invoices', inv.id);
    return { ok: true, url };
  });
  r('POST', '/api/invoices/:id/charge', BILLING, async ({ db, params, body, user }) => {
    const r2 = await chargeSaved(db, Number(params.id), user, { pmId: body.pm_id });
    audit(db, user, 'charge saved payment method', 'invoices', Number(params.id), r2.status);
    return r2;
  });
  r('GET', '/api/customers/:id/payment-methods', BILLING, ({ db, params }) => listMethods(db, Number(params.id)));
  r('POST', '/api/customers/:id/payment-methods/link', BILLING, async ({ db, params, body, user }) => {
    const { url } = await checkoutForSetup(db, Number(params.id), { returnUrl: `${appUrl(db)}/portal#/payment-methods` });
    if (body.email) {
      const c = db.prepare('SELECT name, contact_name, email FROM customers WHERE id = ?').get(Number(params.id));
      if (!c.email) throw new HttpError(400, 'This customer has no email address');
      const msg = renderMessage(db, 'payment_method', { customer: c.contact_name || c.name, link: url });
      queue(() => sendEmail(db, { to: c.email, related: { type: 'customer', id: Number(params.id) }, subject: msg.subject, text: msg.text }));
    }
    audit(db, user, 'payment method link', 'customers', Number(params.id));
    return { url };
  });
  r('DELETE', '/api/customers/:id/payment-methods/:pm', BILLING, ({ db, params }) => removeMethod(db, Number(params.id), params.pm));
  r('POST', '/api/customers/:id/payment-methods/:pm/default', BILLING, ({ db, params }) => setDefaultMethod(db, Number(params.id), params.pm));

  // Public "Pay now" link from emails: sends the customer to Stripe's secure page.
  r('GET', '/api/public/pay/:token', null, async ({ db, params, res }) => {
    const inv = /^[A-Za-z0-9_-]{20,64}$/.test(params.token) && db.prepare('SELECT id, status FROM invoices WHERE pay_token = ?').get(params.token);
    const page = (title, msg) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui;max-width:480px;margin:60px auto;padding:0 16px;color:#0f172a"><h2>${title}</h2><p>${msg}</p></body>`); };
    if (!inv) return page('Link not valid', 'This payment link is not valid. Please contact us.');
    try {
      const { url } = await checkoutForInvoice(db, inv.id, { returnUrl: `${appUrl(db)}/api/public/pay/${params.token}/done` });
      res.writeHead(303, { Location: url }); res.end();
    } catch (e) { page('Nothing to pay', e.message); }
    return undefined;
  });
  r('GET', '/api/public/pay/:token/done', null, ({ query, res }) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Thank you</title><body style="font-family:system-ui;max-width:480px;margin:60px auto;padding:0 16px;color:#0f172a"><h2>${query.paid ? 'Thank you! Your payment was received.' : 'Payment not completed'}</h2><p>${query.paid ? 'A receipt will be emailed to you. Bank payments can take a few days to clear.' : 'You can use the link in your email to try again.'}</p></body>`);
    return undefined;
  });

  // Stripe → us. Authenticity is checked with the webhook signing secret.
  r('POST', '/api/stripe/webhook', null, async ({ db, req }) => handleWebhook(db, req.rawBody || '', req.headers['stripe-signature']));

  // ------------------------------------------------------------ proposals & agreements
  r('POST', '/api/proposals/:id/send', G.sales, ({ db, params, body, user }) =>
    sendForSignature(db, params.id, user, { email: body.email !== false, sms: !!body.sms, message: String(body.message || '').slice(0, 2000) }));

  r('GET', '/api/proposals/:id/estimate', G.sales, ({ db, params, user }) => estimateProposal(db, Number(params.id), {}, user));
  r('POST', '/api/proposals/:id/estimate', G.sales, ({ db, params, body, user }) => estimateProposal(db, Number(params.id), body || {}, user));
  r('POST', '/api/proposals/:id/in-person', G.sales, ({ db, params, user }) => openInPerson(db, Number(params.id), user));
  r('GET', '/api/proposals/:id/pdf', G.salesOrBilling, async ({ db, params, query, res }) => {
    const { buf, name } = await signedPdf(db, Number(params.id));
    sendPdf(res, buf, name, { download: query.download === '1' });
    return undefined;
  });
  r('POST', '/api/proposals/:id/duplicate', G.sales, ({ db, params, user }) => duplicate(db, params.id, user));

  r('GET', '/api/proposals/:id/document', G.salesOrBilling, ({ db, params }) => {
    const p = db.prepare('SELECT * FROM proposals WHERE id = ?').get(Number(params.id));
    if (!p) throw new HttpError(404, 'Not found');
    return { ...publicView(db, p), link: p.public_token ? signingUrl(db, p.public_token) : null };
  });

  r('GET', '/api/proposals/:id/signature', G.salesOrBilling, ({ db, params, res }) => {
    const p = db.prepare('SELECT signature_key FROM proposals WHERE id = ?').get(Number(params.id));
    if (!p?.signature_key) throw new HttpError(404, 'Not signed');
    sendImage(res, 'signatures', p.signature_key);
    return undefined;
  });

  // Public signing page (no login: the long random link is the key).
  r('GET', '/api/public/proposals/:token', null, ({ db, params }) => {
    const p = byToken(db, params.token);
    markViewed(db, p);
    return publicView(db, db.prepare('SELECT * FROM proposals WHERE id = ?').get(p.id));
  });
  r('POST', '/api/public/proposals/:token/sign', null, ({ db, params, body, ip, req, user }) => {
    sign(db, params.token, body, { ip, agent: req.headers['user-agent'], staff: user && G.sales.includes(user.role) ? user : null });
    return publicView(db, byToken(db, params.token));
  });
  r('GET', '/api/public/proposals/:token/item-photo/:itemId', null, ({ db, params, res }) => sendProposalItemPhoto(db, byToken(db, params.token).id, params.itemId, res));
  r('GET', '/api/public/proposals/:token/survey-photo/:photoId', null, ({ db, params, res }) => sendProposalSurveyPhoto(db, byToken(db, params.token).id, params.photoId, res));
  r('GET', '/api/public/proposals/:token/pdf', null, async ({ db, params, res }) => {
    const p = byToken(db, params.token);
    if (p.status !== 'signed') throw new HttpError(404, 'Not signed yet');
    const { buf, name } = await signedPdf(db, p.id);
    sendPdf(res, buf, name, { download: true });
    return undefined;
  });
  r('POST', '/api/public/proposals/:token/decline', null, ({ db, params, body }) => decline(db, params.token, body.reason));
  r('GET', '/api/public/proposals/:token/signature', null, ({ db, params, res }) => {
    const p = byToken(db, params.token);
    if (p.status !== 'signed' || !p.signature_key) throw new HttpError(404, 'Not signed');
    sendImage(res, 'signatures', p.signature_key, { cache: 'private, max-age=3600' });
    return undefined;
  });

  // ------------------------------------------------------------ job photos & sign-off
  const callFor = (db, id, user) => {
    const call = db.prepare('SELECT * FROM service_calls WHERE id = ?').get(Number(id));
    if (!call) throw new HttpError(404, 'Service call not found');
    assertCustomerVisible(db, user, call.customer_id);
    return call;
  };

  r('GET', '/api/service_calls/:id/photos', ALL, ({ db, params, user }) => callFor(db, params.id, user) &&
    db.prepare('SELECT id, kind, caption, user_name, show_customer, created_at FROM job_photos WHERE service_call_id = ? ORDER BY id').all(Number(params.id)));

  r('POST', '/api/service_calls/:id/photos', ALL, ({ db, params, body, user }) => {
    const call = callFor(db, params.id, user);
    const kind = ['before', 'after', 'other'].includes(body.kind) ? body.kind : 'other';
    const img = decodeImage(body.data, { maxBytes: 8 * 1024 * 1024 });
    const key = saveImage('photos', img);
    const info = db.prepare('INSERT INTO job_photos (service_call_id, kind, file_key, caption, user_id, user_name) VALUES (?,?,?,?,?,?)')
      .run(call.id, kind, key, String(body.caption || '').slice(0, 300) || null, user.id, user.name);
    audit(db, user, 'add photo', 'service_calls', call.id, kind);
    return { id: Number(info.lastInsertRowid) };
  });

  // ---- installed equipment: label / serial / warranty photos
  const equipmentFor = (db, id, user) => {
    const e = db.prepare('SELECT * FROM installed_equipment WHERE id = ?').get(Number(id));
    if (!e) throw new HttpError(404, 'Equipment not found');
    assertCustomerVisible(db, user, e.customer_id);
    return e;
  };
  r('GET', '/api/equipment/:id/photos', ALL, ({ db, params, user }) => {
    const e = equipmentFor(db, params.id, user);
    return db.prepare('SELECT id, caption, user_name, created_at FROM equipment_photos WHERE equipment_id = ? ORDER BY id').all(e.id);
  });
  r('POST', '/api/equipment/:id/photos', ALL, ({ db, params, body, user }) => {
    const e = equipmentFor(db, params.id, user);
    const key = saveImage('photos', decodeImage(body.data, { maxBytes: 8 * 1024 * 1024 }));
    const id = Number(db.prepare('INSERT INTO equipment_photos (equipment_id, file_key, caption, user_name) VALUES (?,?,?,?)').run(e.id, key, String(body.caption || '').slice(0, 200) || null, user.name).lastInsertRowid);
    audit(db, user, 'equipment photo', 'customers', e.customer_id, e.serial_number || e.description);
    return { id };
  });
  r('GET', '/api/equipment-photos/:id', ALL, ({ db, params, res, user }) => {
    const p = db.prepare('SELECT file_key, equipment_id FROM equipment_photos WHERE id = ?').get(Number(params.id));
    if (!p) throw new HttpError(404, 'Not found');
    equipmentFor(db, p.equipment_id, user);
    sendImage(res, 'photos', p.file_key);
    return undefined;
  });
  r('DELETE', '/api/equipment-photos/:id', ALL, ({ db, params, user }) => {
    const p = db.prepare('SELECT file_key, equipment_id FROM equipment_photos WHERE id = ?').get(Number(params.id));
    if (!p) throw new HttpError(404, 'Not found');
    equipmentFor(db, p.equipment_id, user);
    db.prepare('DELETE FROM equipment_photos WHERE id = ?').run(Number(params.id));
    removeImage('photos', p.file_key);
    return { ok: true };
  });

  r('GET', '/api/photos/:id', ALL, ({ db, params, res, user }) => {
    const p = db.prepare('SELECT file_key, service_call_id FROM job_photos WHERE id = ?').get(Number(params.id));
    if (!p) throw new HttpError(404, 'Not found');
    callCustomerCheck(db, user, p.service_call_id);
    sendImage(res, 'photos', p.file_key);
    return undefined;
  });

  r('PUT', '/api/photos/:id', ALL, ({ db, params, body, user }) => {
    const p = db.prepare('SELECT * FROM job_photos WHERE id = ?').get(Number(params.id));
    if (!p) throw new HttpError(404, 'Not found');
    callCustomerCheck(db, user, p.service_call_id);
    if (p.user_id !== user.id && !MANAGE.includes(user.role)) throw new HttpError(403, 'Only the person who took it or an admin can change this photo');
    db.prepare('UPDATE job_photos SET caption = ?, kind = ?, show_customer = ? WHERE id = ?').run(
      body.caption === undefined ? p.caption : String(body.caption).slice(0, 300),
      ['before', 'after', 'other'].includes(body.kind) ? body.kind : p.kind,
      body.show_customer === undefined ? p.show_customer : (body.show_customer ? 1 : 0), p.id);
    return { ok: true };
  });

  r('DELETE', '/api/photos/:id', ALL, ({ db, params, user }) => {
    const p = db.prepare('SELECT * FROM job_photos WHERE id = ?').get(Number(params.id));
    if (!p) throw new HttpError(404, 'Not found');
    callCustomerCheck(db, user, p.service_call_id);
    if (p.user_id !== user.id && !MANAGE.includes(user.role)) throw new HttpError(403, 'Only the person who took it or an admin can delete this photo');
    db.prepare('DELETE FROM job_photos WHERE id = ?').run(p.id);
    removeImage('photos', p.file_key);
    audit(db, user, 'delete photo', 'service_calls', p.service_call_id);
    return { ok: true };
  });

  // Customer signs on the technician's phone/tablet when the job is done.
  r('POST', '/api/service_calls/:id/signature', ALL, ({ db, params, body, user, ip }) => {
    const call = callFor(db, params.id, user);
    const name = String(body.name || '').trim();
    if (name.length < 2) throw new HttpError(400, "Enter the signer's name");
    const img = decodeImage(body.image, { maxBytes: 1024 * 1024, allowed: ['image/png'] });
    const key = saveImage('signatures', img);
    removeImage('signatures', call.signature_key);
    db.prepare("UPDATE service_calls SET signed_by = ?, signed_at = ?, signature_key = ?, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(name.slice(0, 120), nowLocal(), key, call.id);
    audit(db, user, 'customer signature', 'service_calls', call.id, `${name} from ${ip}`);
    return get(db, 'service_calls', call.id);
  });

  r('GET', '/api/service_calls/:id/signature', G.all, ({ db, params, res, user }) => {
    callCustomerCheck(db, user, params.id);
    const call = db.prepare('SELECT signature_key FROM service_calls WHERE id = ?').get(Number(params.id));
    if (!call?.signature_key) throw new HttpError(404, 'Not signed');
    sendImage(res, 'signatures', call.signature_key, { cache: 'private, no-cache' });
    return undefined;
  });

  // ------------------------------------------------------------ notifications
  r('POST', '/api/service_calls/:id/on-my-way', ALL, ({ db, params, body, user }) => {
    const call = get(db, 'service_calls', params.id, user);
    if (isFieldRole(user.role) && user.technician_id && call.technician_id && !isOnCrew(db, call, user.technician_id)) throw new HttpError(403, 'This job is assigned to someone else');
    const eta = Number(body.eta_minutes) > 0 ? Math.round(Number(body.eta_minutes)) : null;
    const updated = update(db, 'service_calls', call.id, { status: 'en route' }, user);
    if (getSettings(db).notify_on_way === '1') queue(() => notifyOnMyWay(db, updated, { etaMinutes: eta }));
    audit(db, user, 'on my way', 'service_calls', call.id, eta ? `ETA ${eta} min` : null);
    return updated;
  });

  r('POST', '/api/service_calls/:id/resend-confirmation', G.staff, ({ db, params, user }) => {
    const call = get(db, 'service_calls', params.id);
    if (!call.scheduled_start) throw new HttpError(400, 'Schedule the job first');
    queue(() => notifyScheduled(db, call, { force: true }));
    audit(db, user, 'resend confirmation', 'service_calls', call.id);
    return { ok: true };
  });

  r('GET', '/api/notifications', ALL, ({ db, query, user }) => {
    if (query.related_type && query.related_id) {
      if (techCustomerIds(db, user)) {
        if (query.related_type !== 'service_call') throw new HttpError(403, 'Not allowed');
        callCustomerCheck(db, user, query.related_id);
      }
      return db.prepare('SELECT * FROM notifications WHERE related_type = ? AND related_id = ? ORDER BY id DESC LIMIT 100').all(query.related_type, Number(query.related_id));
    }
    if (!MANAGE.includes(user.role)) throw new HttpError(403, 'Not allowed');
    return db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 300').all();
  });

  r('POST', '/api/notifications/test', MANAGE, async ({ db, body }) => {
    const company = getSettings(db).company_name;
    const ok = body.channel === 'sms'
      ? await sendSms(db, { to: body.to, body: `${company}: test text from Covenant Systems. It works!` })
      : await sendEmail(db, { to: body.to, subject: 'Covenant Systems test email', text: `This is a test email from ${company}. Email is working.` });
    const last = db.prepare('SELECT status, error FROM notifications ORDER BY id DESC LIMIT 1').get();
    if (ok !== true) throw new HttpError(400, last?.error || 'Not sent');
    return { ok: true };
  });

  // ------------------------------------------------------------ calendars
  // Subscription feeds for Outlook / Google / Apple calendars. The secret key in the
  // file name is the only credential (calendar apps can't log in).
  r('GET', '/api/cal/:file', null, ({ db, params, res, req }) => {
    const m = String(params.file).match(/^(central|tech)-([A-Za-z0-9_-]{16,64})\.ics$/);
    if (!m) throw new HttpError(404, 'Not found');
    const s = getSettings(db);
    let tech = null;
    if (m[1] === 'central') {
      if (!s.calendar_token || m[2] !== s.calendar_token) throw new HttpError(404, 'Not found');
    } else {
      tech = db.prepare('SELECT id, name FROM technicians WHERE calendar_token = ?').get(m[2]);
      if (!tech) throw new HttpError(404, 'Not found');
    }
    const from = addDays(todayLocal(), -60), to = addDays(todayLocal(), 365);
    const calls = list(db, 'service_calls', { from, to, scheduled_start__null: '0', ...(tech ? { technician_id: tech.id } : {}), limit: 5000 }, null)
      .filter(c => c.scheduled_start && c.status !== 'cancelled');
    const ics = buildCalendar([...calls.map(c => callToEvent(c, { tz: s.timezone, baseUrl: baseUrl(db, req), withTech: !tech })), ...onCallFeedEvents(db, tech?.id || null), ...timeOffEvents(db, tech?.id || null), ...taskFeedEvents(db, tech?.id || null), ...holidayEvents(db)],
      { name: tech ? `${s.company_name} — ${tech.name}` : `${s.company_name} — all technicians` });
    res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Disposition': `inline; filename="${m[1]}.ics"` });
    res.end(ics);
    return undefined;
  });

  r('GET', '/api/calendar/feeds', ALL, ({ db, user, req }) => {
    const base = baseUrl(db, req);
    const s = getSettings(db);
    const techs = db.prepare('SELECT id, name, color, calendar_token FROM technicians WHERE active = 1 ORDER BY name').all()
      .filter(t => MANAGE.includes(user.role) || t.id === user.technician_id);
    return {
      timezone: s.timezone,
      central: MANAGE.includes(user.role) ? `${base}/api/cal/central-${s.calendar_token}.ics` : null,
      technicians: techs.map(t => ({ id: t.id, name: t.name, color: t.color, url: `${base}/api/cal/tech-${t.calendar_token}.ics` })),
    };
  });

  r('POST', '/api/calendar/reset/:which', MANAGE, ({ db, params, user }) => {
    const tok = crypto.randomBytes(18).toString('base64url');
    if (params.which === 'central') db.prepare("UPDATE settings SET value = ? WHERE key = 'calendar_token'").run(tok);
    else db.prepare('UPDATE technicians SET calendar_token = ? WHERE id = ?').run(tok, Number(params.which));
    audit(db, user, 'reset calendar link', 'calendar', null, params.which);
    return { ok: true };
  });

  r('GET', '/api/customers/:id/access', MANAGE, ({ db, params }) => db.prepare(`SELECT g.*, u.name AS user_name FROM tech_access_grants g JOIN users u ON u.id = g.user_id
    WHERE g.customer_id = ? AND g.expires_at > ? ORDER BY g.expires_at DESC`).all(Number(params.id), nowLocal()));
  r('POST', '/api/customers/:id/access', MANAGE, ({ db, params, body, user }) => {
    const tech = db.prepare('SELECT id, name, role FROM users WHERE id = ? AND active = 1').get(Number(body.user_id));
    if (!tech || !isFieldRole(tech.role)) throw new HttpError(400, 'Choose a technician');
    const until = grantAccess(db, { userId: tech.id, customerId: Number(params.id), hours: body.hours, reason: String(body.reason || '').slice(0, 200) || 'Granted by office', by: user.name });
    audit(db, user, 'grant customer access', 'customers', Number(params.id), `${tech.name} until ${until}`);
    return { ok: true, until };
  });
  r('DELETE', '/api/customers/:id/access/:grant', MANAGE, ({ db, params, user }) => {
    db.prepare('DELETE FROM tech_access_grants WHERE id = ? AND customer_id = ?').run(Number(params.grant), Number(params.id));
    audit(db, user, 'revoke customer access', 'customers', Number(params.id));
    return { ok: true };
  });

  r('GET', '/api/customers/:id/stage-log', ALL, ({ db, params, user }) => assertCustomerVisible(db, user, params.id) ||
    db.prepare('SELECT * FROM customer_stage_log WHERE customer_id = ? ORDER BY id DESC LIMIT 100').all(Number(params.id)));

  // Pipeline board: open opportunities plus recently won customers.
  r('GET', '/api/pipeline', G.staff, ({ db, query }) => {
    const params = [];
    let where = "(c.stage <> 'active' OR c.updated_at >= date('now','-30 days'))";
    if (query.type) { where += ' AND c.type = ?'; params.push(query.type); }
    return db.prepare(`SELECT c.id, c.name, c.type, c.stage, c.phone, c.city, c.lead_source, c.updated_at,
        (SELECT created_at FROM customer_stage_log g WHERE g.customer_id = c.id ORDER BY g.id DESC LIMIT 1) AS stage_since
      FROM customers c WHERE ${where} ORDER BY c.updated_at DESC LIMIT 1000`).all(...params);
  });

  // ------------------------------------------------------------ maintenance
  r('GET', '/api/maintenance', ALL, ({ db, query, user }) => {
    if (query.customer_id) assertCustomerVisible(db, user, query.customer_id);
    return scoped(db, user, maintenanceDue(db, Number(query.days) || 60, query.customer_id));
  });

  r('POST', '/api/maintenance/complete', ALL, ({ db, body, user }) => completeMaintenanceItems(db, user, body));

  // ------------------------------------------------------------ billing
  r('POST', '/api/invoices/generate-monthly', BILLING, ({ db, body, user }) => {
    const period = /^\d{4}-\d{2}$/.test(body.period || '') ? body.period : todayLocal().slice(0, 7);
    const issue = todayLocal().slice(0, 7) === period ? todayLocal() : `${period}-01`;
    const plan = billingPlan(db, period);
    const preview = plan.map(({ customer: c, charges: ch }) => ({ customer_id: c.id, name: c.name, type: c.type, lines: ch.length,
      amount: round2(ch.reduce((t, x) => t + lineFor(x, period).unit_price, 0)),
      detail: ch.map(x => `${x.description}${monthsOf(x) > 1 ? ` (${BILLING_FREQ[x.frequency].adverb})` : ''}`).join(', ') }));
    if (body.dry_run) return { period, label: monthLabel(period), customers: preview, total: round2(preview.reduce((t, x) => t + x.amount, 0)) };
    const created = tx(db, () => plan.map(({ customer, charges }) => {
      const inv = createMonthlyInvoice(db, customer, charges, period, { issue, status: body.as_draft ? 'draft' : 'sent', user });
      if (!body.as_draft) autoApplyIfOn(db, customer.id, user); // credit on the account pays toward it
      return inv.id;
    }));
    audit(db, user, 'monthly billing run', 'invoices', null, `${period}: ${created.length} invoices`);
    return { period, created: created.length };
  });

  r('POST', '/api/service_calls/:id/invoice', BILLING, ({ db, params, user }) => {
    const call = get(db, 'service_calls', params.id);
    if (call.invoice_id) return { id: call.invoice_id, existing: true };
    return tx(db, () => {
      const inv = create(db, 'invoices', { customer_id: call.customer_id, kind: call.call_type === 'installation' ? 'installation' : 'service', status: 'draft', po_number: call.po_number || null, notes: `Service call SC-${call.number}: ${call.title}` }, user);
      db.prepare('UPDATE invoices SET service_call_id = ? WHERE id = ?').run(call.id, inv.id);
      if (call.labor_hours > 0) {
        create(db, 'invoice_items', { invoice_id: inv.id, description: `Labor — ${call.title}${call.technician_id_label ? ` (${call.technician_id_label})` : ''}`, qty: call.labor_hours, unit_price: call.labor_rate || 0, taxable: 0 }, user);
      }
      const parts = db.prepare(`SELECT p.*, i.name, i.sku FROM service_call_parts p JOIN inventory_items i ON i.id = p.item_id WHERE p.service_call_id = ?`).all(call.id);
      for (const p of parts) {
        create(db, 'invoice_items', { invoice_id: inv.id, item_id: p.item_id, description: p.sku ? `${p.name} (${p.sku})` : p.name, qty: p.qty, unit_price: p.unit_price || 0, taxable: 1 }, user);
      }
      db.prepare('UPDATE service_calls SET invoice_id = ? WHERE id = ?').run(inv.id, call.id);
      return { id: inv.id };
    });
  });

  r('POST', '/api/invoices/:id/status', BILLING, ({ db, params, body, user }) => {
    if (!['draft', 'sent', 'void'].includes(body.status)) throw new HttpError(400, 'Invalid status');
    const before = db.prepare('SELECT customer_id, status FROM invoices WHERE id = ?').get(Number(params.id));
    if (!before) throw new HttpError(404, 'Not found');
    // Voided: credits used on it go back to the customer; write-offs on it are cancelled.
    if (body.status !== 'sent') tx(db, () => releaseInvoiceCredits(db, Number(params.id), user));
    db.prepare("UPDATE invoices SET status = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(body.status, Number(params.id));
    recalcInvoice(db, Number(params.id));
    if (body.status === 'sent' && before.status !== 'sent') autoApplyIfOn(db, before.customer_id, user);
    markInvoiceDirty(db, Number(params.id));
    audit(db, user, `invoice ${body.status}`, 'invoices', Number(params.id));
    return get(db, 'invoices', params.id);
  });

  r('POST', '/api/invoices/send-drafts', BILLING, ({ db, user }) => {
    const custs = db.prepare("SELECT DISTINCT customer_id FROM invoices WHERE status = 'draft'").all();
    const n = db.prepare("UPDATE invoices SET status = 'sent' WHERE status = 'draft'").run().changes;
    for (const c of custs) autoApplyIfOn(db, c.customer_id, user);
    audit(db, user, 'mark drafts sent', 'invoices', null, String(n));
    return { count: n };
  });

  // ------------------------------------------------------------ inventory
  r('GET', '/api/stock', ALL, ({ db, query }) => {
    const where = query.location_id !== undefined && query.location_id !== '' ? 'WHERE s.location_id = ?' : '';
    const params = where ? [Number(query.location_id)] : [];
    return db.prepare(`SELECT s.item_id, s.location_id, s.qty, i.name, i.sku, i.category, i.unit_cost, i.unit_price,
        ${placeSql('s.location_id')} AS location_name
      FROM stock s JOIN inventory_items i ON i.id = s.item_id
      ${where} ORDER BY i.category, i.name`).all(...params);
  });

  r('GET', '/api/stock/movements', ALL, ({ db, query }) => {
    const where = [];
    const params = [];
    if (query.item_id) { where.push('m.item_id = ?'); params.push(Number(query.item_id)); }
    if (query.location_id !== undefined && query.location_id !== '') {
      where.push('(m.from_location = ? OR m.to_location = ?)'); params.push(Number(query.location_id), Number(query.location_id));
    }
    return db.prepare(`SELECT m.*, i.name AS item_name, u.name AS user_name,
        ${placeSql('m.from_location')} AS from_name,
        ${placeSql('m.to_location')} AS to_name,
        sc.number AS call_number
      FROM stock_movements m JOIN inventory_items i ON i.id = m.item_id
      LEFT JOIN users u ON u.id = m.user_id
      LEFT JOIN vehicles fv ON fv.id = m.from_location LEFT JOIN vehicles tv ON tv.id = m.to_location
      LEFT JOIN service_calls sc ON sc.id = m.service_call_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.id DESC LIMIT 300`).all(...params);
  });

  const locId = v => {
    const n = Number(v);
    if (!Number.isInteger(n)) throw new HttpError(400, 'Invalid location');
    return n;
  };
  const checkItem = (db, id) => {
    const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(Number(id));
    if (!item) throw new HttpError(400, 'Item not found');
    return item;
  };
  const checkLocation = (db, id) => {
    if (!validStockLocation(db, id)) throw new HttpError(400, id > 0 ? 'Vehicle not found' : 'That office/warehouse does not keep stock');
  };

  r('POST', '/api/stock/receive', BILLING, ({ db, body, user }) => {
    const item = checkItem(db, body.item_id);
    const qty = Number(body.qty);
    if (!(qty > 0)) throw new HttpError(400, 'Quantity must be greater than zero');
    const loc = locId(body.location_id ?? 0);
    checkLocation(db, loc);
    return tx(db, () => {
      const cost = body.unit_cost === '' || body.unit_cost == null ? item.unit_cost : round2(body.unit_cost);
      adjustStock(db, { itemId: item.id, locationId: loc, delta: qty, kind: 'received', note: body.vendor ? `from ${body.vendor}` : body.note, userId: user.id });
      if (cost != null && cost !== item.unit_cost && body.update_cost) {
        db.prepare('UPDATE inventory_items SET unit_cost = ? WHERE id = ?').run(cost, item.id);
      }
      if (body.record_expense && cost) {
        create(db, 'expenses', { date: todayLocal(), category: 'Parts & equipment', vendor: body.vendor || '', description: `${qty} × ${item.name}`, amount: round2(qty * cost), payment_method: 'card' }, user);
      }
      return { ok: true };
    });
  });

  r('POST', '/api/stock/transfer', ALL, ({ db, body, user }) => {
    const item = checkItem(db, body.item_id);
    const qty = Number(body.qty);
    if (!(qty > 0)) throw new HttpError(400, 'Quantity must be greater than zero');
    const from = locId(body.from), to = locId(body.to);
    if (from === to) throw new HttpError(400, 'Choose two different locations');
    checkLocation(db, from); checkLocation(db, to);
    return tx(db, () => {
      adjustStock(db, { itemId: item.id, locationId: from, delta: -qty, kind: 'transfer out', note: body.note, userId: user.id });
      adjustStock(db, { itemId: item.id, locationId: to, delta: qty, kind: 'transfer in', note: body.note, userId: user.id });
      return { ok: true };
    });
  });

  r('POST', '/api/stock/count', BILLING, ({ db, body, user }) => {
    const item = checkItem(db, body.item_id);
    const loc = locId(body.location_id ?? 0);
    checkLocation(db, loc);
    const counted = Number(body.qty);
    if (!Number.isFinite(counted) || counted < 0) throw new HttpError(400, 'Enter the counted quantity');
    return tx(db, () => {
      const cur = db.prepare('SELECT qty FROM stock WHERE item_id = ? AND location_id = ?').get(item.id, loc)?.qty || 0;
      if (counted !== cur) adjustStock(db, { itemId: item.id, locationId: loc, delta: counted - cur, kind: 'count adjustment', note: body.note || `counted ${counted} (was ${cur})`, userId: user.id, allowNegative: true });
      return { ok: true, delta: counted - cur };
    });
  });

  // ------------------------------------------------------------ supplier invoices (receiving)
  r('GET', '/api/receiving/info', BILLING, ({ db, user }) => {
    const s = getSettings(db);
    return {
      ai: aiConfigured(), auto_receive: s.auto_receive === '1', update_costs: s.receiving_update_costs === '1',
      trusted_vendor_domains: s.trusted_vendor_domains,
      inbound_path: MANAGE.includes(user.role) ? `/api/inbound/email/${s.inbound_token}` : null,
      counts: Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM purchase_invoices GROUP BY status').all().map(r => [r.status, r.n])),
    };
  });

  r('POST', '/api/receiving/token', MANAGE, ({ db, user }) => {
    db.prepare("UPDATE settings SET value = ? WHERE key = 'inbound_token'").run(crypto.randomBytes(24).toString('base64url'));
    audit(db, user, 'regenerate inbound email address', 'settings', null);
    return { ok: true };
  });

  r('POST', '/api/receiving/upload', BILLING, ({ db, body, user }) => {
    if (!Array.isArray(body.files) || !body.files.length) throw new HttpError(400, 'Choose a file to upload');
    const ids = ingest(db, { source: 'upload', files: body.files, user });
    if (!ids.length) throw new HttpError(400, 'Upload a PDF, photo (JPG/PNG), or CSV file');
    queueProcessing(db, ids);
    return { ids };
  });

  r('GET', '/api/receiving/:id/file', BILLING, ({ db, params, res }) => {
    const row = db.prepare('SELECT file_key, file_type, file_name FROM purchase_invoices WHERE id = ?').get(Number(params.id));
    if (!row) throw new HttpError(404, 'Not found');
    const p = filePath(row);
    res.writeHead(200, {
      'Content-Type': row.file_type === 'text/csv' || row.file_type === 'text/plain' ? 'text/plain; charset=utf-8' : row.file_type,
      'Content-Disposition': `inline; filename="${String(row.file_name).replace(/[^\w. -]/g, '_')}"`,
      'Cache-Control': 'private, no-store',
      // Allow our own page to show it in a frame; nothing else.
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'self'",
    });
    fs.createReadStream(p).pipe(res);
    return undefined;
  });

  r('PUT', '/api/receiving/:id', BILLING, ({ db, params, body, user }) => saveReview(db, Number(params.id), body, user));

  r('POST', '/api/receiving/:id/receive', BILLING, ({ db, params, body, user }) =>
    receive(db, Number(params.id), user, { record_expense: body.record_expense !== false, allowDuplicate: !!body.allow_duplicate }));

  r('POST', '/api/receiving/:id/reread', BILLING, ({ db, params, user }) => {
    const row = db.prepare('SELECT status FROM purchase_invoices WHERE id = ?').get(Number(params.id));
    if (!row) throw new HttpError(404, 'Not found');
    if (row.status === 'received') throw new HttpError(409, 'Already received');
    db.prepare("UPDATE purchase_invoices SET status = 'processing', review_note = NULL WHERE id = ?").run(Number(params.id));
    audit(db, user, 're-read', 'purchase_invoices', Number(params.id));
    queueProcessing(db, [Number(params.id)]);
    return { ok: true };
  });

  r('POST', '/api/receiving/:id/reject', BILLING, ({ db, params, user }) => {
    const n = db.prepare("UPDATE purchase_invoices SET status = 'rejected' WHERE id = ? AND status <> 'received'").run(Number(params.id)).changes;
    if (!n) throw new HttpError(409, 'Received invoices cannot be rejected');
    audit(db, user, 'reject', 'purchase_invoices', Number(params.id));
    return { ok: true };
  });

  // Inbound email webhook (Postmark inbound, or any service / Zapier / Power Automate posting JSON).
  // Authenticated by the secret token in the URL instead of a login.
  r('POST', '/api/inbound/email/:token', null, ({ db, params, body }) => {
    const expected = Buffer.from(getSettings(db).inbound_token || '');
    const given = Buffer.from(String(params.token || ''));
    if (!expected.length || expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) throw new HttpError(404, 'Not found');
    const email = parseInboundEmail(body || {});
    const ids = ingest(db, { source: 'email', ...email });
    queueProcessing(db, ids);
    return { ok: true, received: ids.length };
  });

  // ------------------------------------------------------------ reports
  r('GET', '/api/reports/pnl', BILLING, ({ db, query }) => {
    const to = /^\d{4}-\d{2}$/.test(query.to || '') ? query.to : todayLocal().slice(0, 7);
    const from = /^\d{4}-\d{2}$/.test(query.from || '') ? query.from : addMonths(to + '-01', -5).slice(0, 7);
    const months = monthsBetween(from, to);
    const byMonth = (sql, ...p) => Object.fromEntries(db.prepare(sql).all(...p).map(r => [r.m, r]));
    const rev = byMonth(`SELECT substr(i.issue_date,1,7) AS m, SUM(i.total) AS total,
        SUM(CASE WHEN c.type = 'commercial' THEN i.total ELSE 0 END) AS commercial,
        SUM(CASE WHEN c.type = 'residential' THEN i.total ELSE 0 END) AS residential,
        SUM(CASE WHEN i.kind = 'monthly' THEN i.total ELSE 0 END) AS recurring
      FROM invoices i JOIN customers c ON c.id = i.customer_id
      WHERE i.status NOT IN ('void','draft') AND substr(i.issue_date,1,7) BETWEEN ? AND ? GROUP BY m`, from, to);
    const col = byMonth(`SELECT substr(date,1,7) AS m, SUM(amount) AS total FROM payments WHERE substr(date,1,7) BETWEEN ? AND ? GROUP BY m`, from, to);
    const exp = byMonth(`SELECT substr(date,1,7) AS m, SUM(amount) AS total FROM expenses WHERE substr(date,1,7) BETWEEN ? AND ? GROUP BY m`, from, to);
    const labor = byMonth(`SELECT substr(sc.completed_at,1,7) AS m, SUM(COALESCE(sc.labor_hours,0) * COALESCE(t.hourly_cost,0)) AS total
      FROM service_calls sc LEFT JOIN technicians t ON t.id = sc.technician_id
      WHERE sc.status = 'completed' AND substr(sc.completed_at,1,7) BETWEEN ? AND ? GROUP BY m`, from, to);
    const parts = byMonth(`SELECT substr(sc.completed_at,1,7) AS m, SUM(p.qty * COALESCE(p.unit_cost,0)) AS total
      FROM service_call_parts p JOIN service_calls sc ON sc.id = p.service_call_id
      WHERE sc.status = 'completed' AND substr(sc.completed_at,1,7) BETWEEN ? AND ? GROUP BY m`, from, to);
    const categories = db.prepare(`SELECT category, SUM(amount) AS total FROM expenses WHERE substr(date,1,7) BETWEEN ? AND ? GROUP BY category ORDER BY total DESC`).all(from, to);
    const catByMonth = db.prepare(`SELECT substr(date,1,7) AS m, category, SUM(amount) AS total FROM expenses WHERE substr(date,1,7) BETWEEN ? AND ? GROUP BY m, category`).all(from, to);
    const rows = months.map(m => {
      const revenue = round2(rev[m]?.total || 0);
      const expenses = round2(exp[m]?.total || 0);
      const laborEst = round2(labor[m]?.total || 0);
      return {
        month: m, label: monthLabel(m), revenue,
        commercial: round2(rev[m]?.commercial || 0), residential: round2(rev[m]?.residential || 0), recurring: round2(rev[m]?.recurring || 0),
        collected: round2(col[m]?.total || 0), expenses, laborEst, partsUsedCost: round2(parts[m]?.total || 0),
        net: round2(revenue - expenses), netWithLabor: round2(revenue - expenses - laborEst),
        categories: Object.fromEntries(catByMonth.filter(c => c.m === m).map(c => [c.category, round2(c.total)])),
      };
    });
    const sum = k => round2(rows.reduce((s, r) => s + r[k], 0));
    return {
      from, to, months: rows, categories: categories.map(c => ({ ...c, total: round2(c.total) })),
      totals: Object.fromEntries(['revenue', 'commercial', 'residential', 'recurring', 'collected', 'expenses', 'laborEst', 'partsUsedCost', 'net', 'netWithLabor'].map(k => [k, sum(k)])),
    };
  });

  r('GET', '/api/reports/technicians', BILLING, ({ db, query }) => {
    const from = query.from || monthStart();
    const to = query.to || monthEnd(todayLocal());
    let workdays = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) { const wd = new Date(d + 'T12:00:00Z').getUTCDay(); if (wd > 0 && wd < 6) workdays++; if (workdays > 400) break; }
    const rows = db.prepare(`SELECT t.id, t.name, t.color, t.active, t.hourly_cost,
        COUNT(sc.id) AS calls,
        SUM(CASE WHEN sc.status = 'completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN sc.priority = 'emergency' THEN 1 ELSE 0 END) AS emergencies,
        SUM(CASE WHEN sc.call_type = 'installation' THEN 1 ELSE 0 END) AS installs,
        COALESCE(SUM(sc.duration_hours),0) AS scheduled_hours,
        COALESCE(SUM(CASE WHEN sc.status = 'completed' THEN sc.labor_hours END),0) AS labor_hours,
        COALESCE(SUM(CASE WHEN sc.status = 'completed' THEN sc.labor_hours * sc.labor_rate END),0) AS labor_billed,
        COALESCE(SUM(CASE WHEN sc.status = 'completed' THEN sc.labor_hours END),0) * COALESCE(t.hourly_cost,0) AS labor_cost,
        (SELECT COALESCE(SUM(p.qty * p.unit_price),0) FROM service_call_parts p JOIN service_calls s2 ON s2.id = p.service_call_id
          WHERE s2.technician_id = t.id AND s2.status = 'completed' AND substr(COALESCE(s2.scheduled_start, s2.created_at),1,10) BETWEEN ? AND ?) AS parts_billed,
        (SELECT COUNT(*) FROM service_calls s3 WHERE s3.technician_id = t.id AND s3.status NOT IN ('completed','cancelled')) AS open_backlog
      FROM technicians t
      LEFT JOIN service_calls sc ON sc.technician_id = t.id AND sc.status <> 'cancelled'
        AND substr(COALESCE(sc.scheduled_start, sc.created_at),1,10) BETWEEN ? AND ?
      GROUP BY t.id ORDER BY scheduled_hours DESC, calls DESC`).all(from, to, from, to);
    const capacity = workdays * 8;
    return {
      from, to, workdays, capacity,
      technicians: rows.map(t => ({
        ...t, scheduled_hours: round2(t.scheduled_hours), labor_hours: round2(t.labor_hours), labor_billed: round2(t.labor_billed),
        labor_cost: round2(t.labor_cost), parts_billed: round2(t.parts_billed),
        utilization: capacity ? Math.round((t.scheduled_hours / capacity) * 100) : 0,
      })),
      unassigned: db.prepare(`SELECT COUNT(*) AS n FROM service_calls WHERE technician_id IS NULL AND status NOT IN ('completed','cancelled')`).get().n,
    };
  });

  r('GET', '/api/reports/segments', BILLING, ({ db, query }) => {
    const from = query.from || addMonths(monthStart(), -11);
    const to = query.to || todayLocal();
    return ['residential', 'commercial'].map(type => {
      const q = (sql, ...p) => db.prepare(sql).get(type, ...p);
      const active = q(`SELECT COUNT(*) AS n FROM customers WHERE type = ? AND status = 'active'`).n;
      const mrr = round2(q(`SELECT COALESCE(SUM(rc.amount),0) AS s FROM recurring_charges rc JOIN customers c ON c.id = rc.customer_id WHERE c.type = ? AND c.status = 'active' AND rc.active = 1`).s);
      const revenue = round2(q(`SELECT COALESCE(SUM(i.total),0) AS s FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE c.type = ? AND i.status NOT IN ('void','draft') AND i.issue_date BETWEEN ? AND ?`, from, to).s);
      const billed = q(`SELECT COALESCE(SUM(i.total - COALESCE(i.credited,0)),0) AS s FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE c.type = ? AND i.status IN ('sent','partial')`).s;
      const paid = q(`SELECT COALESCE(SUM(p.amount),0) AS s FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN customers c ON c.id = i.customer_id WHERE c.type = ? AND i.status IN ('sent','partial')`).s;
      const calls = q(`SELECT COUNT(*) AS n FROM service_calls sc JOIN customers c ON c.id = sc.customer_id WHERE c.type = ? AND substr(COALESCE(sc.scheduled_start, sc.created_at),1,10) BETWEEN ? AND ?`, from, to).n;
      return { type, active, mrr, arr: round2(mrr * 12), revenue, openAR: round2(billed - paid), calls, avgMrr: active ? round2(mrr / active) : 0, from, to };
    });
  });

  r('GET', '/api/reports/aging', BILLING, ({ db, user }) => {
    const today = todayLocal();
    const open = list(db, 'invoices', { status__in: 'sent,partial' }, user).filter(i => i.balance > 0);
    const byCust = new Map();
    const totals = { current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0, total: 0 };
    for (const i of open) {
      const days = Math.floor((Date.parse(today) - Date.parse(i.due_date || i.issue_date)) / 864e5);
      const bucket = days <= 0 ? 'current' : days <= 30 ? 'd30' : days <= 60 ? 'd60' : days <= 90 ? 'd90' : 'd90plus';
      const c = byCust.get(i.customer_id) || { customer_id: i.customer_id, name: i.customer_id_label, type: i.customer_type, current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0, total: 0, invoices: 0 };
      c[bucket] = round2(c[bucket] + i.balance); c.total = round2(c.total + i.balance); c.invoices++;
      totals[bucket] = round2(totals[bucket] + i.balance); totals.total = round2(totals.total + i.balance);
      byCust.set(i.customer_id, c);
    }
    return { customers: [...byCust.values()].sort((a, b) => b.total - a.total), totals };
  });

  r('GET', '/api/reports/profitability', BILLING, ({ db, query }) => {
    const d = /^\d{4}-\d{2}-\d{2}$/;
    const to = d.test(query.to || '') ? query.to : todayLocal();
    const from = d.test(query.from || '') ? query.from : `${to.slice(0, 7)}-01`;
    return profitability(db, { from, to, group: ['category', 'call_type', 'technician', 'customer_type'].includes(query.group) ? query.group : 'category' });
  });
  r('GET', '/api/service_calls/:id/cost', BILLING, ({ db, params }) => {
    const call = db.prepare('SELECT sc.*, c.name AS customer_name, c.type AS customer_type FROM service_calls sc JOIN customers c ON c.id = sc.customer_id WHERE sc.id = ?').get(Number(params.id));
    if (!call) throw new HttpError(404, 'Not found');
    return jobCost(db, call);
  });
  r('PUT', '/api/service_calls/:id/labor', BILLING, ({ db, params, body, user }) => setLabor(db, Number(params.id), Number(body.technician_id), body, user));
  r('GET', '/api/job-costing/rates', BILLING, ({ db }) => ({ ...vehicleRates(db, null), regions: Object.fromEntries(Object.entries(GAS_REGIONS).map(([k, v]) => [k, v[1]])),
    history: db.prepare('SELECT week, price FROM gas_prices ORDER BY week DESC LIMIT 12').all() }));
  r('POST', '/api/job-costing/gas-prices', BILLING, ({ db }) => refreshGasPrices(db));
  r('GET', '/api/reports/jobs', BILLING, ({ db, query }) => {
    const from = query.from || monthStart();
    const to = query.to || todayLocal();
    return db.prepare(`SELECT sc.id, sc.number, sc.title, sc.call_type, sc.completed_at, c.name AS customer, c.type AS customer_type, t.name AS technician,
        COALESCE(sc.labor_hours,0) AS labor_hours,
        COALESCE(sc.labor_hours,0) * COALESCE(t.hourly_cost,0) AS labor_cost,
        (SELECT COALESCE(SUM(p.qty * p.unit_cost),0) FROM service_call_parts p WHERE p.service_call_id = sc.id) AS parts_cost,
        COALESCE(i.subtotal, COALESCE(sc.labor_hours,0) * COALESCE(sc.labor_rate,0) + (SELECT COALESCE(SUM(p.qty * p.unit_price),0) FROM service_call_parts p WHERE p.service_call_id = sc.id)) AS billed,
        i.number AS invoice_number, sc.billable
      FROM service_calls sc JOIN customers c ON c.id = sc.customer_id LEFT JOIN technicians t ON t.id = sc.technician_id LEFT JOIN invoices i ON i.id = sc.invoice_id AND i.status <> 'void'
      WHERE sc.status = 'completed' AND substr(sc.completed_at,1,10) BETWEEN ? AND ? ORDER BY sc.completed_at DESC LIMIT 500`).all(from, to)
      .map(j => {
        const billed = j.billable ? round2(j.billed) : 0;
        const cost = round2(j.labor_cost + j.parts_cost);
        return { ...j, billed, labor_cost: round2(j.labor_cost), parts_cost: round2(j.parts_cost), cost, profit: round2(billed - cost), margin: billed ? Math.round(((billed - cost) / billed) * 100) : null };
      });
  });

  // ------------------------------------------------------------ export / backup
  r('GET', '/api/export/:resource', G.staff, ({ db, params, res, user }) => {
    const def = RESOURCES[params.resource];
    if (!def) throw new HttpError(404, 'Unknown resource');
    if (!def.read.includes(user.role)) throw new HttpError(403, 'Your role does not have access to this');
    const rows = list(db, params.resource, { limit: 5000 }, user);
    const fields = def.fields.filter(f => f.type !== 'secret');
    const cell = v => {
      const s = v == null ? '' : String(v);
      // Neutralise spreadsheet formula injection and quote.
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = ['id', ...fields.map(f => f.label)];
    const lines = [header.map(cell).join(',')];
    for (const row of rows) lines.push([row.id, ...fields.map(f => f.type === 'ref' ? row[`${f.name}_label`] : row[f.name])].map(cell).join(','));
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${params.resource}-${todayLocal()}.csv"` });
    res.end('﻿' + lines.join('\r\n'));
    audit(db, user, 'export', params.resource, null, String(rows.length));
    return undefined;
  });

  // Health check for the host / uptime monitor (no login, reveals nothing).
  r('GET', '/api/health', null, ({ db }) => { db.prepare('SELECT 1').get(); return { ok: true }; });

  // ---- Backups (owner only): local folder, off-site copies, restore tests, recovering a deleted customer
  r('GET', '/api/admin/backups', G.owner, ({ db }) => {
    const cfg = backupConfig(db), off = offsiteConfig(db), s = getSettings(db);
    const runs = db.prepare('SELECT * FROM backup_runs ORDER BY id DESC LIMIT 40').all();
    const last = (kind, status = 'ok') => db.prepare('SELECT * FROM backup_runs WHERE kind = ? AND status = ? ORDER BY id DESC LIMIT 1').get(kind, status) || null;
    let freeBytes = null;
    try { const st = fs.statfsSync(fs.existsSync(cfg.dir) ? cfg.dir : DATA_DIR); freeBytes = st.bavail * st.bsize; } catch { /* not supported */ }
    return {
      backups: listBackups(db), runs, offsite_names: db.prepare("SELECT DISTINCT name FROM backup_runs WHERE kind = 'offsite' AND status = 'ok'").all().map(r => r.name), dir: cfg.dir, dir_from_env: !!process.env.BACKUP_DIR, default_dir: DEFAULT_BACKUP_DIR, free_bytes: freeBytes,
      hour: cfg.hour, keep: { daily: cfg.daily, weekly: cfg.weekly, monthly: cfg.monthly }, verify_day: cfg.verifyDay, disabled: cfg.disabled,
      encrypted: !!cfg.passphrase, passphrase_from_env: !!process.env.BACKUP_PASSPHRASE,
      offsite: { enabled: off.enabled, ready: off.ready, from_env: !!process.env.OFFSITE_ENDPOINT, provider: off.provider, endpoint: off.endpoint, region: off.region, bucket: off.bucket, prefix: off.prefix, key_id: off.accessKeyId, secret_set: !!off.secretAccessKey, lock_days: off.lockDays, lock_mode: off.lockMode },
      last: { backup: last('backup'), backup_failed: last('backup', 'failed'), offsite: last('offsite'), offsite_failed: last('offsite', 'failed'), verify: last('verify'), verify_failed: last('verify', 'failed') },
      settings_saved: !!s.backup_hour,
    };
  });
  r('POST', '/api/admin/backups', G.owner, async ({ db, user }) => {
    const b = await runBackup(db, { reason: `manual (${user.name})` });
    audit(db, user, 'backup to server', null, null, b.name);
    let offsite = null;
    if (offsiteConfig(db).enabled) {
      try { offsite = await uploadOffsite(db, b.name); } catch (e) { offsite = { error: e.message }; }
    }
    return { ...b, path: undefined, offsite };
  });
  r('POST', '/api/admin/backups/test-offsite', G.owner, async ({ db, user }) => {
    try { const r2 = await testOffsite(db); audit(db, user, 'test off-site backup storage', null, null, 'ok'); return r2; }
    catch (e) { throw new HttpError(400, `Couldn’t use the storage: ${e.message}`); }
  });
  r('GET', '/api/admin/backups/offsite', G.owner, async ({ db }) => {
    try { return await listOffsite(db); } catch (e) { throw new HttpError(502, `Couldn’t list off-site backups: ${e.message}`); }
  });
  r('POST', '/api/admin/backups/offsite/:name/fetch', G.owner, async ({ db, user, params }) => {
    const r2 = await fetchOffsite(db, params.name).catch(e => { throw new HttpError(400, e.message); });
    audit(db, user, 'copy off-site backup to server', null, null, params.name);
    return { name: r2.name };
  });
  r('POST', '/api/admin/backups/:name/upload', G.owner, async ({ db, user, params }) => {
    const r2 = await uploadOffsite(db, params.name).catch(e => { throw new HttpError(400, e.message); });
    audit(db, user, 'upload backup off-site', null, null, params.name);
    return r2;
  });
  r('POST', '/api/admin/backups/verify', G.owner, async ({ db, user, body }) => {
    try { const r2 = await verifyBackup(db, { name: body.name || undefined, offsite: !!body.offsite }); audit(db, user, 'backup restore test', null, null, r2.name); return r2; }
    catch (e) { throw new HttpError(400, `Restore test failed: ${e.message}`); }
  });
  r('GET', '/api/admin/backups/:name/download', G.owner, ({ db, user, params, res }) => {
    const b = listBackups(db).find(x => x.name === params.name && x.format === 'file');
    if (!b) throw new HttpError(404, 'Backup not found');
    audit(db, user, 'download backup', null, null, b.name);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': b.size, 'Content-Disposition': `attachment; filename="${b.name}"`, 'Cache-Control': 'no-store' });
    fs.createReadStream(path.join(backupDir(db), b.name)).pipe(res);
    return undefined;
  });
  r('GET', '/api/admin/backups/:name/deleted-customers', G.owner, async ({ db, params }) => {
    try { return await deletedCustomers(db, params.name); } catch (e) { throw new HttpError(400, e.message); }
  });
  r('POST', '/api/admin/backups/:name/recover', G.owner, async ({ db, user, params, body }) => {
    let r2;
    try { r2 = await recoverCustomer(db, params.name, body.customer_id); } catch (e) { throw new HttpError(400, e.message); }
    audit(db, user, 'recover customer from backup', 'customers', Number(body.customer_id), `${r2.name} from ${params.name}: ${Object.entries(r2.restored).map(([t, n]) => `${t} ${n}`).join(', ')}`);
    return r2;
  });

  r('GET', '/api/admin/backup', G.owner, ({ db, res, user }) => {
    const file = path.join(DATA_DIR, `backup-${crypto.randomBytes(6).toString('hex')}.db`);
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const buf = fs.readFileSync(file);
    fs.unlinkSync(file);
    audit(db, user, 'backup', null, null);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="secureops-backup-${todayLocal()}.db"` });
    res.end(buf);
    return undefined;
  });

  return routes;
}

// Read supplier invoices one at a time in the background.
let processingChain = Promise.resolve();
export function queueProcessing(db, ids) {
  for (const id of ids) {
    processingChain = processingChain.then(() => processInvoice(db, id)).catch(e => console.error('processInvoice', id, e));
  }
  return processingChain;
}
export const processingIdle = () => processingChain;

/** Mark inspections / services done and set their next due date (also used by automatic work orders). */
export function completeMaintenanceItems(db, user, body) {
  const m = MAINTENANCE[body.key];
  if (!m) throw new HttpError(400, 'Unknown maintenance type');
  const ids = (Array.isArray(body.ids) ? body.ids : [body.id]).map(Number).filter(Boolean);
  const date = body.date || todayLocal();
  tx(db, () => {
    for (const id of ids) {
      const row = db.prepare(`SELECT * FROM "${m.table}" WHERE id = ?`).get(id);
      if (!row) continue;
      if (row.customer_id) assertCustomerVisible(db, user, row.customer_id);
      let next = body.next_date;
      if (!next) {
        if (m.intervalYearsField) next = addMonths(date, (Number(row[m.intervalYearsField]) || 12) * 12);
        else if (m.intervalMonths) next = addMonths(date, m.intervalMonths);
        else if (m.intervalField) next = addMonths(date, Number(row[m.intervalField]) || 12);
        else next = addMonths(date, body.key === 'vehicle_service' ? 3 : 12);
      }
      const sets = [`"${m.due}" = ?`];
      const vals = [next];
      if (m.last) { sets.push(`"${m.last}" = ?`); vals.push(date); }
      if (m.table === 'extinguishers' && body.key === 'ext_annual') sets.push(`status = CASE WHEN status = 'needs service' THEN status ELSE 'in service' END`);
      db.prepare(`UPDATE "${m.table}" SET ${sets.join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...vals, id);
      audit(db, user, 'maintenance complete', m.table, id, body.key);
    }
  });
  return { ok: true, count: ids.length };
}

export function maintenanceDue(db, days = 60, customerId) {
  const today = todayLocal();
  const horizon = addDays(today, days);
  const out = [];
  for (const [key, m] of Object.entries(MAINTENANCE)) {
    let rows;
    if (m.vehicle) {
      rows = db.prepare(`SELECT id, unit_name AS label, "${m.due}" AS due FROM vehicles WHERE "${m.due}" IS NOT NULL AND "${m.due}" <= ? AND status <> 'sold'`).all(horizon);
      if (customerId) continue;
      rows.forEach(r => out.push({ key, label: m.label, table: m.table, ids: [r.id], count: 1, due: r.due, what: r.label, vehicle_id: r.id }));
      continue;
    }
    const extra = m.table === 'extinguishers' ? `AND x.status NOT IN ('removed','out of service')` : '';
    rows = db.prepare(`SELECT x.id, x."${m.due}" AS due, x.customer_id, c.name AS customer, c.type AS customer_type, c.phone,
        ${RESOURCES[m.table].labelExpr.replace(/\b(location|brand|panel_brand|system_type|ext_type)\b/g, 'x.$1')} AS what
      FROM "${m.table}" x JOIN customers c ON c.id = x.customer_id
      WHERE x."${m.due}" IS NOT NULL AND x."${m.due}" <= ? AND c.status = 'active' ${extra} ${customerId ? 'AND x.customer_id = ?' : ''}
      ORDER BY x."${m.due}"`).all(...[horizon, ...(customerId ? [Number(customerId)] : [])]);
    if (m.table === 'extinguishers') {
      // Group a customer's extinguishers that are due the same month into one line.
      const groups = new Map();
      for (const r of rows) {
        const g = `${r.customer_id}|${r.due.slice(0, 7)}`;
        const cur = groups.get(g) || { key, label: m.label, table: m.table, ids: [], count: 0, due: r.due, customer_id: r.customer_id, customer: r.customer, customer_type: r.customer_type, phone: r.phone, what: '' };
        cur.ids.push(r.id); cur.count++;
        if (r.due < cur.due) cur.due = r.due;
        cur.what = cur.count === 1 ? r.what : `${cur.count} extinguishers`;
        groups.set(g, cur);
      }
      out.push(...groups.values());
    } else {
      rows.forEach(r => out.push({ key, label: m.label, table: m.table, ids: [r.id], count: 1, due: r.due, customer_id: r.customer_id, customer: r.customer, customer_type: r.customer_type, phone: r.phone, what: r.what, system: m.system }));
    }
  }
  for (const o of out) {
    o.overdue = o.due < today;
    o.days = Math.round((Date.parse(o.due) - Date.parse(today)) / 864e5);
    o.system ||= MAINTENANCE[o.key].system;
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}
