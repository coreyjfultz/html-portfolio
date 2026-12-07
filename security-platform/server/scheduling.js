// Scheduling helpers that run on their own:
//  * Technician reminders: a phone notification (and text) about an hour before each job, and a
//    morning list of the day's jobs.
//  * Inspections and maintenance: the office is told 15 days ahead (one email + alert listing what's
//    newly coming up), and a work order is made automatically a week before it's due, unassigned,
//    so it shows under "Needs scheduling". Completing that job rolls the due date forward.
import { getSettings, setSetting, tx } from './db.js';
import { registerHooks, nowLocal, todayLocal, addDays, create } from './resources.js';
import { raiseAlert } from './alerts.js';
import { queue, sendEmail, sendSms, appUrl } from './notify.js';
import { notifyPush } from './push.js';
import { maintenanceDue, completeMaintenanceItems } from './routes.js';
import { audit } from './security.js';
import { G } from '../public/js/schema.js';

const pad = n => String(n).padStart(2, '0');
const localStamp = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const timeOf = s => new Date(s).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
// "Sat, May 1", with the year when it isn't this year ("Sat, May 1, 2027").
const fmtDay = (d, today = todayLocal()) => new Date(d + 'T12:00:00').toLocaleDateString('en-US',
  { weekday: 'short', month: 'short', day: 'numeric', ...(String(d).slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) });
const daysLate = (due, today) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 864e5);
const lateText = n => (n < 60 ? `${n} day${n === 1 ? '' : 's'} overdue` : n < 730 ? `${Math.round(n / 30.44)} months overdue` : `over ${Math.floor(n / 365.25)} years overdue`);
const things = n => `${n} inspection${n > 1 ? 's' : ''} / service${n > 1 ? 's' : ''}`;
const thingsAnd = n => `${n} inspection${n > 1 ? 's' : ''} & service${n > 1 ? 's' : ''}`;

// A rescheduled job gets a fresh reminder.
registerHooks('service_calls', {
  beforeSave(db, data, { isCreate, existing }) {
    if (!isCreate && (('scheduled_start' in data && data.scheduled_start !== existing.scheduled_start) || ('technician_id' in data && data.technician_id !== existing.technician_id))) data.tech_reminded_at = null;
  },
  afterSave(db, row, { existing }) {
    // An automatic inspection/maintenance work order that's been completed rolls the due date forward.
    if (row.status !== 'completed' || existing?.status === 'completed') return;
    const date = (row.completed_at || nowLocal()).slice(0, 10);
    for (const wo of db.prepare('SELECT * FROM auto_work_orders WHERE service_call_id = ? AND done_at IS NULL').all(row.id)) {
      completeMaintenanceItems(db, { id: null, name: 'automatic work order', role: 'owner' }, { key: wo.maint_key, ids: JSON.parse(wo.ids), date });
      db.prepare('UPDATE auto_work_orders SET done_at = ? WHERE key = ?').run(nowLocal(), wo.key);
    }
  },
});

// ------------------------------------------------------------------ technician reminders
/** People to tell about a job: the lead technician's user and each helper's. */
function crewUsers(db, callId) {
  return db.prepare(`SELECT DISTINCT u.id, u.name, COALESCE(t.phone, u.phone) AS phone, t.id AS technician_id FROM service_calls sc
      JOIN technicians t ON t.id = sc.technician_id OR t.id IN (SELECT technician_id FROM service_call_crew WHERE service_call_id = sc.id)
      JOIN users u ON u.technician_id = t.id AND u.active = 1
    WHERE sc.id = ?`).all(callId);
}

export function sendJobReminders(db, now = new Date()) {
  const s = getSettings(db);
  if (s.tech_reminders === '0') return { sent: 0 };
  const lead = Math.max(5, Number(s.tech_reminder_minutes) || 60);
  const from = localStamp(now), to = localStamp(new Date(now.getTime() + lead * 60e3));
  const jobs = db.prepare(`SELECT sc.id, sc.number, sc.title, sc.scheduled_start, sc.call_type, c.name AS customer, COALESCE(l.address, c.service_address, c.billing_address) AS address, COALESCE(l.city, c.service_city, c.city) AS city
      FROM service_calls sc JOIN customers c ON c.id = sc.customer_id LEFT JOIN locations l ON l.id = sc.site_id
    WHERE sc.status IN ('scheduled','new') AND sc.technician_id IS NOT NULL AND sc.tech_reminded_at IS NULL AND sc.scheduled_start > ? AND sc.scheduled_start <= ?`).all(from, to);
  let sent = 0;
  for (const j of jobs) {
    db.prepare('UPDATE service_calls SET tech_reminded_at = ? WHERE id = ?').run(nowLocal(), j.id);
    const where = [j.address, j.city].filter(Boolean).join(', ');
    const text = `Coming up at ${timeOf(j.scheduled_start)}: ${j.customer} — ${j.title}${where ? ` (${where})` : ''}`;
    const people = crewUsers(db, j.id);
    notifyPush(db, people.map(p => p.id), { title: `Job at ${timeOf(j.scheduled_start)}: ${j.customer}`, body: `${j.title}${where ? ` · ${where}` : ''}`, url: `/#/calls/${j.id}`, tag: `job-${j.id}` });
    if (s.tech_reminder_sms === '1') for (const p of people) if (p.phone) queue(() => sendSms(db, { to: p.phone, body: `${s.company_name || ''}: ${text} ${appUrl(db)}/#/calls/${j.id}`.trim(), related: { type: 'tech_reminder', id: j.id } }));
    sent++;
  }
  return { sent };
}

/** The morning list: each technician's jobs today. */
export function sendDaySummaries(db, today = todayLocal()) {
  const s = getSettings(db);
  if (s.tech_day_summary === '0') return { sent: 0 };
  const techs = db.prepare(`SELECT u.id AS user_id, u.name, u.email, t.id AS technician_id, COALESCE(t.phone, u.phone) AS phone FROM users u JOIN technicians t ON t.id = u.technician_id WHERE u.active = 1 AND t.active = 1`).all();
  let sent = 0;
  for (const t of techs) {
    const jobs = db.prepare(`SELECT sc.id, sc.scheduled_start, sc.title, c.name AS customer FROM service_calls sc JOIN customers c ON c.id = sc.customer_id
      WHERE (sc.technician_id = ? OR sc.id IN (SELECT service_call_id FROM service_call_crew WHERE technician_id = ?)) AND substr(sc.scheduled_start,1,10) = ? AND sc.status NOT IN ('cancelled','completed')
      ORDER BY sc.scheduled_start`).all(t.technician_id, t.technician_id, today);
    if (!jobs.length) continue;
    const lines = jobs.map(j => `${timeOf(j.scheduled_start)} — ${j.customer}: ${j.title}`);
    notifyPush(db, [t.user_id], { title: `Today: ${jobs.length} job${jobs.length > 1 ? 's' : ''}`, body: lines.slice(0, 3).join(' · '), url: '/#/myday', tag: `day-${today}` });
    if (t.email && s.tech_day_summary_email !== '0') queue(() => sendEmail(db, { to: t.email, subject: `Your jobs today (${fmtDay(today)})`, text: `${lines.join('\n')}\n\n${appUrl(db)}/#/myday` }));
    sent++;
  }
  return { sent };
}

// ------------------------------------------------------------------ inspections & maintenance
const keyOf = m => `${m.key}:${m.ids.join(',')}:${m.due}`;

/** Inspections and maintenance coming up, and the work order made for each (if any). */
export function upcomingInspections(db, days = 30) {
  const items = maintenanceDue(db, days).filter(m => m.customer_id);
  const wo = db.prepare(`SELECT a.service_call_id, sc.number, sc.status, sc.scheduled_start, t.name AS technician FROM auto_work_orders a
    LEFT JOIN service_calls sc ON sc.id = a.service_call_id LEFT JOIN technicians t ON t.id = sc.technician_id WHERE a.key = ?`);
  return items.map(m => ({ ...m, work_order: wo.get(keyOf(m)) || null }));
}

/** Runs once a day: the 15-day heads-up to the office, then work orders a week ahead. */
export function runInspectionPlanner(db, { today = todayLocal() } = {}) {
  const s = getSettings(db);
  const noticeDays = Math.max(1, Number(s.inspection_notice_days) || 15);
  const woDays = Math.max(0, Number(s.auto_wo_days) || 7);
  const overdueBack = Math.max(0, Number(s.auto_wo_overdue_days) || 30);
  const items = maintenanceDue(db, Math.max(noticeDays, woDays)).filter(m => m.customer_id);
  const sys = { id: null, name: 'automatic scheduling', role: 'owner' };
  const out = { noticed: [], created: [] };
  const getWo = db.prepare('SELECT * FROM auto_work_orders WHERE key = ?');
  tx(db, () => {
    for (const m of items) {
      const key = keyOf(m);
      let rec = getWo.get(key);
      if (!rec) {
        db.prepare('INSERT INTO auto_work_orders (key, maint_key, ids, customer_id, due, label, what) VALUES (?,?,?,?,?,?,?)').run(key, m.key, JSON.stringify(m.ids), m.customer_id, m.due, m.label, m.what);
        rec = getWo.get(key);
      }
      // 1. Heads-up to the office, once per item.
      if (s.inspection_notice !== '0' && !rec.noticed_at && m.due <= addDays(today, noticeDays)) {
        db.prepare('UPDATE auto_work_orders SET noticed_at = ? WHERE key = ?').run(nowLocal(), key);
        out.noticed.push(m);
      }
      // 2. The work order, a week ahead (and for anything recently overdue that has none).
      if (s.auto_work_orders !== '0' && !rec.service_call_id && m.due <= addDays(today, woDays) && m.due >= addDays(today, -overdueBack)) {
        const open = db.prepare(`SELECT id FROM service_calls WHERE customer_id = ? AND status NOT IN ('completed','cancelled') AND call_type IN ('inspection','maintenance') AND title LIKE ?`).get(m.customer_id, `${m.label}%`);
        const call = open || create(db, 'service_calls', {
          customer_id: m.customer_id, call_type: /inspection|test/i.test(m.label) ? 'inspection' : 'maintenance', system_type: m.system || 'other',
          title: `${m.label} — ${m.what}`, priority: m.overdue ? 'high' : 'normal', status: 'new', duration_hours: m.count > 10 ? 3 : m.count > 3 ? 2 : 1,
          description: `Automatic work order: ${m.label.toLowerCase()} ${m.overdue ? 'was' : 'is'} due ${fmtDay(m.due, today)} (${m.what}).\nSchedule it with the customer. Completing this job sets the next due date.`,
        }, sys, { system: true });
        db.prepare('UPDATE auto_work_orders SET service_call_id = ? WHERE key = ?').run(call.id, key);
        if (!open) out.created.push({ ...m, service_call_id: call.id });
        else {
          // Same kind of visit already open for this customer: one trip covers both.
          db.prepare("UPDATE service_calls SET description = COALESCE(description,'') || ? WHERE id = ?").run(`\nAlso due ${fmtDay(m.due, today)}: ${m.label.toLowerCase()} — ${m.what}.`, call.id);
          out.joined = (out.joined || 0) + 1;
        }
      }
    }
  });
  // The heads-up: what's coming due, and (separately) anything already overdue, so overdue items
  // aren't presented as "due in the next 15 days".
  if (out.noticed.length) {
    const byDue = (a, b) => a.due.localeCompare(b.due);
    const soon = out.noticed.filter(m => m.due >= today).sort(byDue);
    const late = out.noticed.filter(m => m.due < today).sort(byDue);
    const line = m => `• ${fmtDay(m.due, today)} — ${m.customer}: ${m.label} (${m.what})`;
    const soonList = soon.map(line).join('\n');
    const lateList = late.map(m => `${line(m)} — ${lateText(daysLate(m.due, today))}`).join('\n');
    if (soon.length) raiseAlert(db, { kind: 'inspections_coming', severity: 'info', roles: 'owner,admin', link: '#/maintenance', dedupeHours: 20,
      title: `${things(soon.length)} due in the next ${noticeDays} days`, body: soonList.slice(0, 900) });
    if (late.length) raiseAlert(db, { kind: 'inspections_overdue', severity: 'warn', roles: 'owner,admin', link: '#/maintenance', dedupeHours: 20,
      title: `${things(late.length)} overdue`, body: lateList.slice(0, 900) });
    const to = s.inspection_notice_email || s.company_email;
    const subject = soon.length
      ? `Coming due in the next ${noticeDays} days: ${thingsAnd(soon.length)}${late.length ? ` (and ${late.length} overdue)` : ''}`
      : `Overdue: ${thingsAnd(late.length)}`;
    const how = s.auto_work_orders !== '0' ? `A work order is made automatically ${woDays} days before each is due and shows under Needs scheduling.` : 'Schedule them from the Maintenance page.';
    const text = [
      soon.length && `Due in the next ${noticeDays} days. ${how}\n\n${soonList}`,
      late.length && `Already overdue${s.auto_work_orders !== '0' ? ` (a work order is made for anything up to ${overdueBack} days overdue)` : ''}:\n\n${lateList}`,
    ].filter(Boolean).join('\n\n');
    if (to) queue(() => sendEmail(db, { to, subject, text: `${text}\n\n${appUrl(db)}/#/maintenance` }));
  }
  if (out.created.length) audit(db, sys, 'automatic work orders', 'service_calls', null, `${out.created.length} created`);
  return out;
}

export function scheduleScheduling(db) {
  const minute = () => { try { sendJobReminders(db); } catch (e) { console.error('job reminders', e); } };
  const daily = () => {
    try {
      const s = getSettings(db), today = todayLocal(), hour = new Date().getHours();
      if (s.scheduling_last_run !== today && hour >= (Number(s.tech_day_summary_hour) || 6)) {
        setSetting(db, 'scheduling_last_run', today);
        sendDaySummaries(db, today);
        runInspectionPlanner(db, { today });
      }
    } catch (e) { console.error('daily scheduling', e); }
  };
  setTimeout(() => { minute(); daily(); }, 45e3).unref?.();
  setInterval(minute, 60e3).unref?.();
  setInterval(daily, 10 * 60e3).unref?.();
}

export function registerSchedulingRoutes(r) {
  r('GET', '/api/inspections-due', G.staff, ({ db, query }) => upcomingInspections(db, Math.min(Number(query.days) || 30, 365)));
  r('POST', '/api/inspections-due/run', G.manage, ({ db, user }) => {
    const res = runInspectionPlanner(db);
    audit(db, user, 'run inspection planner', 'service_calls', null, `${res.created.length} work orders, ${res.noticed.length} notices`);
    return { created: res.created.length, noticed: res.noticed.length };
  });
}
