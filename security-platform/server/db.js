import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESOURCES } from '../public/js/schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'secureops.db');

const SQL_TYPES = {
  text: 'TEXT', email: 'TEXT', tel: 'TEXT', textarea: 'TEXT', select: 'TEXT', date: 'TEXT', datetime: 'TEXT',
  color: 'TEXT', secret: 'TEXT', number: 'REAL', money: 'REAL', checkbox: 'INTEGER', ref: 'INTEGER', location: 'INTEGER',
};

export const DEFAULT_SETTINGS = {
  company_name: 'My Security Company',
  company_address: '',
  company_phone: '',
  company_email: '',
  company_license: '',
  tax_rate: '0',
  payment_terms_days: '30',
  labor_burden_pct: '20', commission_statements: '1', commission_statement_day: '1',
  bill_approval: '1', bill_auto_approve_under: '0', bill_terms_days: '30', qbo_bill_account: '',
  proposal_approval: '1', proposal_approvers: 'owner', lead_assign: 'manual', lead_sms: '1', lead_rr_last: '',
  tech_reminders: '1', tech_reminder_minutes: '60', tech_reminder_sms: '0', tech_day_summary: '1', tech_day_summary_email: '1', tech_day_summary_hour: '6', scheduling_last_run: '',
  inspection_notice: '1', inspection_notice_days: '15', inspection_notice_email: '', auto_work_orders: '1', auto_wo_days: '7', auto_wo_overdue_days: '30',
  require_training: '1', survey_training_question: '0', email_open_tracking: '1',
  auto_billing: '0', bill_days_ahead: '10', bill_hour: '7', autopay_retry_days: '3,7', autobill_last_run: '',
  online_booking: '0', booking_mode: 'confirm', booking_slot_hours: '2', booking_notice_hours: '24', booking_days: '14', booking_types: 'service,maintenance,inspection,estimate',
  default_labor_rate: '95',
  invoice_next_number: '1001',
  // Credit memos, write-offs, late fees, past-due reminders and statements (server/credits.js, collections.js, statements.js)
  credit_next_number: '1001', credit_auto_apply: '1', qbo_bad_debt_item_id: '',
  credit_reasons: 'Service issue\nBilling error\nGoodwill\nOverpayment\nCancelled service',
  write_off_reasons: 'Customer won\u2019t pay\nSmall balance\nBankruptcy\nSent to collections\nDispute settled',
  late_fees: '0', late_fee_type: 'percent', late_fee_percent: '1.5', late_fee_flat: '10', late_fee_min: '5', late_fee_grace_days: '10',
  late_fee_repeat: 'monthly', late_fee_max: '3', late_fee_min_balance: '10', late_fee_label: 'Late fee',
  past_due_reminders: '0', past_due_days: '3,15,30', past_due_sms: '1',
  auto_statements: '0', statement_day: '1', statement_min_balance: '1', statement_message: '',
  collections_hour: '8', collections_last_run: '',
  call_next_number: '1001',
  invoice_footer: 'Thank you for your business!',
  // Supplier invoice intake
  auto_receive: '1',
  receiving_update_costs: '1',
  trusted_vendor_domains: '',
  inbound_token: '',
  calendar_token: '',
  timezone: 'America/New_York',
  public_url: '',
  // Notifications
  smtp_host: '', smtp_port: '587', smtp_user: '', smtp_pass: '', mail_from: '',
  twilio_sid: '', twilio_token: '', twilio_from: '',
  notify_on_schedule: '1', notify_on_way: '1', notify_tech_invites: '1',
  proposal_next_number: '1001',
  require_photos: '1', require_parts: '1', photo_exempt_types: 'estimate', require_signature: '1', signature_exempt_types: 'estimate',
  inspection_next_number: '1001', inspector_license: '',
  vehicle_check_frequency: 'daily', vehicle_check_required: '1', vehicle_check_photos: 'damage',
  require_serials: '1', require_serial_photos: '1',
  vapid_public: '', vapid_private: '',
  addon_pay: '0', payroll_provider: 'quickbooks', payroll_portal_url: '', payroll_label: '', payroll_contact: '', payroll_note: '',
  task_email: '1',
  backup_hour: '2', backup_local_dir: '', backup_keep_daily: '14', backup_keep_weekly: '8', backup_keep_monthly: '12', backup_verify_day: '1', backup_passphrase: '', backup_passphrase_history: '',
  offsite_enabled: '0', offsite_provider: 'b2', offsite_endpoint: '', offsite_region: '', offsite_bucket: '', offsite_prefix: 'secureops', offsite_key_id: '', offsite_secret: '', offsite_lock_days: '30', offsite_lock_mode: 'compliance',
  app_calls_enabled: '1', app_call_relay: 'none', app_call_stun: 'stun:stun.l.google.com:19302', turn_urls: '', turn_secret: '',
  assistant_enabled: '0', assistant_daily_limit: '25', assistant_effort: 'medium',
  timeoff_notify_managers: '1', timeoff_managers_decide: '1',
  workday_hours: '8', pto_default_vacation: '80', pto_default_sick: '40', pto_default_personal: '16', pto_allow_negative: '0', holiday_blocks: '1',
  survey_enabled: '1', survey_delay_hours: '2', survey_min_days: '30', survey_skip_types: 'estimate', survey_alert_below: '3', review_url: '',
  truck_count_day: '5', truck_count_reminders: '1', inventory_manager_id: '', readiness_required: '1', readiness_spares: '1',
  alert_email: '1', alert_sms: '0', alert_phone: '',
  office_address: '', office_lat: '', office_lng: '', office_radius_m: '300', clock_alert: '1', clock_alert_out: '0', clock_allow_jobsite: '1',
  voice_enabled: '0', voice_number: '', voice_token: '', sms_token: '', office_phone: '', office_days: '1,2,3,4,5', office_open: '08:00', office_close: '17:00',
  voice_greeting: 'Thank you for calling {company}.', voice_after_hours: 'Our office is closed. Please hold while we connect you to the technician on call.',
  voice_voicemail: 'Sorry, we could not reach anyone right now. Please leave your name, number and address after the tone and we will call you right back.',
  voice_whisper: '1', voice_grant_hours: '24', oncall_notify: '1',
  // BuildingReports (fire inspection reporting): report pickup by email, and the two-way API sync
  br_enabled: '0', br_connector: 'email', br_api_base: '', br_api_key: '', br_account: '', br_org_id: '', br_apps: 'F1,P1,S1,E1', br_poll_minutes: '60', br_followup: '1',
  br_mark_fixed: '1', br_report_link: '', br_inbound_token: '', br_last_pull: '', br_last_sync: '', br_last_poll: '', br_last_buildings: '',
  tracking_provider: 'none', samsara_token: '', fts_api_base: '', fts_username: '', fts_password: '', fts_api_key: '', tracking_feed_url: '', tracking_feed_token: '', tracking_token: '', tracking_poll_minutes: '2',
  // Phone location while on the clock (off unless the owner turns it on)
  // Job costing: truck cost per mile (gas price ÷ MPG + wear), profit target
  vehicle_mpg: '15', vehicle_wear_per_mile: '0.25', gas_price: '3.25', gas_price_source: 'manual', eia_api_key: '', gas_region: 'US', road_factor: '1.3', target_margin: '30',
  phone_tracking: '0', phone_tracking_roles: 'technician', phone_tracking_every: '60', phone_tracking_keep_days: '30', phone_tracking_stale_min: '15', phone_tracking_policy: '',
  geocoder: 'off', google_maps_key: '', routing: 'estimate', osrm_url: 'https://router.project-osrm.org', avg_speed_mph: '30',
  travel_check: 'on', travel_buffer_min: '10', map_tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  stripe_secret: '', stripe_webhook_secret: '', stripe_ach: '1',
  qbo_client_id: '', qbo_client_secret: '', qbo_environment: 'sandbox', qbo_realm_id: '', qbo_company_name: '',
  qbo_access: '', qbo_refresh: '', qbo_access_expires: '', qbo_item_id: '', qbo_tax_item_id: '', qbo_auto_sync: '1', qbo_sync_drafts: '1', qbo_last_sync: '',
  qbo_income_map: '', qbo_actuals_pulled: '', qbo_accounting_method: 'Accrual',
  qbo_import_expenses: '1', qbo_expenses_from: '', qbo_expenses_synced: '', qbo_expense_map: '', // expenses from QuickBooks (purchases and bills)
  export_income_account: '', export_tax_account: '',
  logo_key: '',
  icon_key: '', // square company icon: browser tab, home screen, the phone app
  dashboard_defaults: '', // JSON { role: [card ids] }: each role's starting dashboard
  techs_create_calls: '0', // 1 = technicians may create service calls (e.g. on-call emergencies)
  proposal_valid_days: '30',
  proposal_terms: `1. Scope. We will furnish and install the equipment and services listed above. Work outside this scope will be quoted separately.
2. Payment. The deposit shown is due at signing; the balance is due on completion. Monthly service fees are billed in advance each month.
3. Warranty. Equipment carries the manufacturer's warranty. Our workmanship is warranted for 12 months from installation.
4. Monitoring & service term. Monthly services continue for the term shown, then month to month. Either party may cancel after the term with 30 days' written notice.
5. Access. You will provide reasonable access to the premises, power and network connections needed for the installation.
6. Limitation. Security, camera and fire systems reduce risk but cannot guarantee that loss, injury or damage will not occur. We are not an insurer.
7. Electronic signature. You agree that signing electronically is legally binding, the same as a handwritten signature.`,
};
export const DEFAULT_TEMPLATES = {
  tpl_scheduled_sms: '{company}: your {type} is scheduled for {date} at {time} with {tech}. Questions? Call {company_phone}. Reply STOP to opt out.',
  tpl_scheduled_email: 'Hi {customer},\n\nYour {type} appointment is confirmed:\n\n{date} at {time}\nTechnician: {tech}\nAddress: {address}\n\nIf you need to reschedule, reply to this email or call {company_phone}.\n\nThank you,\n{company}',
  tpl_onway_sms: '{company}: {tech} is on the way{eta}. See you soon!',
  tpl_onway_email: 'Hi {customer},\n\n{tech} from {company} is on the way to {address}{eta}.\n\nThank you,\n{company}',
};
Object.assign(DEFAULT_TEMPLATES, {
  tpl_survey_sms: '{company}: thanks for having {tech} out today. How did we do? It takes 20 seconds: {link}',
  tpl_survey_email: 'Hi {customer},\n\nThank you for choosing {company}. How did {tech} do on your {type}?\n\nTell us in 20 seconds:\n{link}\n\nYour feedback goes straight to the owner.\n\nThank you,\n{company}',
});
Object.assign(DEFAULT_SETTINGS, DEFAULT_TEMPLATES);
// Settings stored encrypted; never sent back to the browser.
export const SECRET_SETTINGS = new Set(['br_api_key', 'fts_password', 'fts_api_key', 'backup_passphrase', 'offsite_secret', 'turn_secret', 'samsara_token', 'eia_api_key', 'tracking_feed_token', 'google_maps_key', 'smtp_pass', 'twilio_token', 'stripe_secret', 'stripe_webhook_secret', 'qbo_client_secret']);
// Managed by the system only: never sent to the browser, never set through the settings form.
export const INTERNAL_SETTINGS = new Set(['backup_passphrase_history', 'vapid_public', 'vapid_private', 'qbo_access', 'qbo_refresh', 'qbo_access_expires', 'qbo_realm_id', 'qbo_company_name', 'qbo_last_sync', 'invoice_next_number_lock', 'logo_key', 'icon_key', 'dashboard_defaults', 'qbo_expense_map', 'qbo_expenses_synced', 'autobill_last_run', 'collections_last_run', 'br_last_pull', 'br_last_sync', 'br_last_poll', 'br_last_buildings']);
// Settings that are never sent to non-admin users or editable through PUT /api/settings.
export const PRIVATE_SETTINGS = new Set(['br_api_key', 'fts_password', 'fts_api_key', 'br_inbound_token', 'backup_passphrase', 'offsite_secret', 'turn_secret', 'vapid_private', 'tracking_token', 'sms_token', 'samsara_token', 'eia_api_key', 'tracking_feed_token', 'google_maps_key', 'voice_token', 'inbound_token', 'calendar_token', 'smtp_pass', 'twilio_token', 'stripe_secret', 'stripe_webhook_secret']);

function columnSql(f) {
  let sql = `"${f.name}" ${SQL_TYPES[f.type] || 'TEXT'}`;
  if (f.type === 'ref') {
    const action = { cascade: 'CASCADE', 'set null': 'SET NULL', restrict: 'RESTRICT' }[f.onDelete || 'restrict'];
    sql += ` REFERENCES "${f.ref}"(id) ON DELETE ${action}`;
  }
  return sql;
}

export function openDb(file = DB_PATH) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  // Invoices written off before the "written off" amount was kept: fill it in.
  db.exec(`UPDATE invoices SET written_off = (SELECT ROUND(SUM(a.amount), 2) FROM credit_applications a JOIN credit_memos m ON m.id = a.credit_id WHERE a.invoice_id = invoices.id AND m.kind = 'write_off')
    WHERE COALESCE(written_off, 0) = 0 AND id IN (SELECT a.invoice_id FROM credit_applications a JOIN credit_memos m ON m.id = a.credit_id WHERE m.kind = 'write_off')`);
  return db;
}

function migrate(db) {
  // Tables generated from the shared schema. New fields added to schema.js are
  // added to existing databases automatically (ALTER TABLE ADD COLUMN).
  for (const [table, def] of Object.entries(RESOURCES)) {
    const cols = def.fields.filter(f => !f.virtual).map(columnSql);
    db.exec(`CREATE TABLE IF NOT EXISTS "${table}" (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ${cols.join(',\n      ')},
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    )`);
    const existing = new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map(c => c.name));
    for (const f of def.fields.filter(f => !f.virtual)) {
      if (!existing.has(f.name)) {
        // SQLite can't add a REFERENCES column with a non-null default; plain add is fine.
        db.exec(`ALTER TABLE "${table}" ADD COLUMN ${columnSql(f)}`);
      }
    }
    for (const f of def.fields.filter(f => f.type === 'ref')) {
      db.exec(`CREATE INDEX IF NOT EXISTS "idx_${table}_${f.name}" ON "${table}"("${f.name}")`);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      technician_id INTEGER REFERENCES technicians(id) ON DELETE SET NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      last_login TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    -- location_id 0 = main warehouse/shop, otherwise a vehicle id
    CREATE TABLE IF NOT EXISTS stock (
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      location_id INTEGER NOT NULL,
      qty REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (item_id, location_id)
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      from_location INTEGER,
      to_location INTEGER,
      qty REAL NOT NULL,
      kind TEXT NOT NULL,
      note TEXT,
      service_call_id INTEGER,
      user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_moves_item ON stock_movements(item_id);
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT,
      action TEXT NOT NULL,
      resource TEXT,
      record_id INTEGER,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_service_calls_sched ON service_calls(scheduled_start);
    CREATE INDEX IF NOT EXISTS idx_invoices_period ON invoices(customer_id, kind, period);
    CREATE TABLE IF NOT EXISTS portal_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
      name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT,
      email_verified INTEGER NOT NULL DEFAULT 0, token_hash TEXT, token_purpose TEXT, token_expires INTEGER,
      signup_type TEXT, signup_phone TEXT, signup_address TEXT,
      active INTEGER NOT NULL DEFAULT 1, last_login TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS portal_sessions (
      token_hash TEXT PRIMARY KEY,
      portal_user_id INTEGER NOT NULL REFERENCES portal_users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tech_access_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      reason TEXT, granted_by TEXT, expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_grants_user ON tech_access_grants(user_id, expires_at);
    -- Weekly truck counts: what the tech found vs. what the system expected.
    CREATE TABLE IF NOT EXISTS truck_counts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      user_id INTEGER, user_name TEXT,
      lines INTEGER NOT NULL DEFAULT 0, variance_lines INTEGER NOT NULL DEFAULT 0,
      variance_units REAL NOT NULL DEFAULT 0, variance_value REAL NOT NULL DEFAULT 0,
      missing_tools INTEGER NOT NULL DEFAULT 0, notes TEXT,
      reviewed_by TEXT, reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_truck_counts_vehicle ON truck_counts(vehicle_id, created_at);
    CREATE TABLE IF NOT EXISTS truck_count_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      count_id INTEGER NOT NULL REFERENCES truck_counts(id) ON DELETE CASCADE,
      item_id INTEGER, tool_id INTEGER, name TEXT,
      expected REAL, counted REAL, unit_cost REAL, condition TEXT
    );
    -- Start-of-day check: the tech confirms they have what today's jobs need.
    CREATE TABLE IF NOT EXISTS readiness_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      technician_id INTEGER NOT NULL REFERENCES technicians(id) ON DELETE CASCADE,
      day TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('ready','short','approved')),
      missing TEXT, user_name TEXT, approved_by TEXT, reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_readiness ON readiness_checks(technician_id, day);
    -- Things the owner/office should look at (inventory variance, clock-ins away from the office…).
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'warn', title TEXT NOT NULL, body TEXT, link TEXT,
      roles TEXT NOT NULL DEFAULT 'owner,admin',
      resolved_at TEXT, resolved_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_alerts_open ON alerts(resolved_at, created_at);
    CREATE TABLE IF NOT EXISTS time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      technician_id INTEGER,
      clock_in TEXT NOT NULL, clock_out TEXT,
      in_lat REAL, in_lng REAL, in_acc REAL, in_dist REAL, in_flag TEXT, in_where TEXT,
      out_lat REAL, out_lng REAL, out_acc REAL, out_dist REAL, out_flag TEXT, out_where TEXT,
      note TEXT, edited_by TEXT, edit_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_time_user ON time_entries(user_id, clock_in);
    CREATE INDEX IF NOT EXISTS idx_expenses_qbo ON expenses(qbo_id);
    -- Job costing: hours adjusted by the office per person, weekly gas prices.
    CREATE TABLE IF NOT EXISTS job_labor (service_call_id INTEGER NOT NULL REFERENCES service_calls(id) ON DELETE CASCADE, technician_id INTEGER NOT NULL, onsite_hours REAL, drive_hours REAL, edited_by TEXT, PRIMARY KEY (service_call_id, technician_id));
    CREATE TABLE IF NOT EXISTS gas_prices (week TEXT PRIMARY KEY, price REAL NOT NULL, source TEXT);
    -- Pay rates (HR/owner/admin): cost per hour for estimates and job costing; link to the QuickBooks employee.
    CREATE TABLE IF NOT EXISTS employee_pay (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      technician_id INTEGER UNIQUE REFERENCES technicians(id) ON DELETE CASCADE, pay_type TEXT NOT NULL DEFAULT 'hourly', rate REAL, burden_pct REAL,
      hours_per_year REAL NOT NULL DEFAULT 2080, source TEXT NOT NULL DEFAULT 'manual', qbo_employee_id TEXT, qbo_name TEXT, notes TEXT, updated_by TEXT, updated_at TEXT);
    -- Monthly commission statements: owner approves, then they're paid through payroll.
    CREATE TABLE IF NOT EXISTS commission_statements (id INTEGER PRIMARY KEY AUTOINCREMENT, period TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending',
      total REAL NOT NULL DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), approved_by TEXT, approved_at TEXT, paid_at TEXT, paid_by TEXT);
    -- Automatic billing: each autopay charge attempt (paid / processing / failed) for retries and history.
    CREATE TABLE IF NOT EXISTS autopay_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      attempted_at TEXT NOT NULL, result TEXT NOT NULL, detail TEXT);
    CREATE INDEX IF NOT EXISTS idx_autopay_inv ON autopay_attempts(invoice_id);
    -- Inspections/maintenance the office was told about, and the work order made for each.
    CREATE TABLE IF NOT EXISTS auto_work_orders (key TEXT PRIMARY KEY, maint_key TEXT NOT NULL, ids TEXT NOT NULL, customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE, due TEXT, label TEXT, what TEXT,
      noticed_at TEXT, service_call_id INTEGER REFERENCES service_calls(id) ON DELETE SET NULL, done_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE INDEX IF NOT EXISTS idx_auto_wo_call ON auto_work_orders(service_call_id);
    -- Customers someone checked and said are not duplicates of each other (a < b).
    CREATE TABLE IF NOT EXISTS customer_not_dupes (a INTEGER NOT NULL, b INTEGER NOT NULL, decided_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), PRIMARY KEY (a, b));
    -- Moving in from WorkHorse: uploaded exports, and which record each WorkHorse ID became.
    CREATE TABLE IF NOT EXISTS import_files (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, name TEXT, rows INTEGER, content TEXT NOT NULL,
      uploaded_by TEXT, uploaded_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE TABLE IF NOT EXISTS import_map (source TEXT NOT NULL, kind TEXT NOT NULL, ext_id TEXT NOT NULL, tbl TEXT NOT NULL, local_id INTEGER NOT NULL, PRIMARY KEY (source, kind, ext_id));
    CREATE INDEX IF NOT EXISTS idx_import_map_local ON import_map(tbl, local_id);
    -- Edited wording of customer emails/texts (blank = the original), and saved replies.
    CREATE TABLE IF NOT EXISTS message_templates (key TEXT PRIMARY KEY, subject TEXT, email TEXT, sms TEXT, updated_at TEXT, updated_by TEXT);
    CREATE TABLE IF NOT EXISTS message_snippets (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, channel TEXT NOT NULL DEFAULT 'both', subject TEXT, body TEXT NOT NULL,
      updated_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    -- Sales commissions and goals.
    CREATE TABLE IF NOT EXISTS commission_plans (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, active INTEGER NOT NULL DEFAULT 1,
      pct_sale REAL NOT NULL DEFAULT 0, rmr_multiple REAL NOT NULL DEFAULT 0, flat REAL NOT NULL DEFAULT 0, earn_on TEXT NOT NULL DEFAULT 'signed',
      goal_sales REAL NOT NULL DEFAULT 0, goal_rmr REAL NOT NULL DEFAULT 0, goal_deals INTEGER NOT NULL DEFAULT 0, notes TEXT);
    CREATE TABLE IF NOT EXISTS commissions (id INTEGER PRIMARY KEY AUTOINCREMENT, proposal_id INTEGER NOT NULL UNIQUE REFERENCES proposals(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id), sale_amount REAL, monthly_amount REAL, pct_sale REAL, rmr_multiple REAL, flat REAL, amount REAL NOT NULL,
      adjusted_amount REAL, adjust_note TEXT, earn_on TEXT, status TEXT NOT NULL DEFAULT 'pending', earned_at TEXT, paid_at TEXT, paid_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE INDEX IF NOT EXISTS idx_commissions_user ON commissions(user_id, status);
    -- Helpers on a job (the job's technician_id is the lead).
    CREATE TABLE IF NOT EXISTS service_call_crew (id INTEGER PRIMARY KEY AUTOINCREMENT, service_call_id INTEGER NOT NULL REFERENCES service_calls(id) ON DELETE CASCADE, technician_id INTEGER NOT NULL REFERENCES technicians(id) ON DELETE CASCADE, UNIQUE (service_call_id, technician_id));
    CREATE INDEX IF NOT EXISTS idx_crew_tech ON service_call_crew(technician_id);
    -- Past actual numbers pulled from QuickBooks (Profit & Loss by month and account).
    CREATE TABLE IF NOT EXISTS qbo_actuals (month TEXT NOT NULL, account TEXT NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY (month, account));
    -- Budget: planned amount per year, month and line (income kind or expense category).
    CREATE TABLE IF NOT EXISTS budget_lines (year INTEGER NOT NULL, month INTEGER NOT NULL, line TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY (year, month, line));
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
    -- Phone location while on the clock (optional; see server/phonetrack.js).
    CREATE TABLE IF NOT EXISTS phone_positions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entry_id INTEGER,
      lat REAL NOT NULL, lng REAL NOT NULL, acc REAL, speed REAL, heading REAL, battery REAL,
      at TEXT NOT NULL,
      received_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_phone_pos ON phone_positions(user_id, at);
    CREATE TABLE IF NOT EXISTS phone_track_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entry_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      device TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      last_seen TEXT, revoked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS phone_track_acks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      policy_hash TEXT NOT NULL,
      device TEXT,
      acknowledged_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  
    -- Calls through the company phone number (Twilio): inbound routing and click-to-call.
    CREATE TABLE IF NOT EXISTS phone_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      direction TEXT NOT NULL, call_sid TEXT, from_number TEXT, to_number TEXT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      service_call_id INTEGER, user_id INTEGER, technician_id INTEGER,
      route TEXT, routed_to TEXT, answered_by TEXT, status TEXT, duration INTEGER,
      voicemail_url TEXT, voicemail_seconds INTEGER, dial_number TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_phone_calls_customer ON phone_calls(customer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_phone_calls_sid ON phone_calls(call_sid);
    -- Everything that happened to one extinguisher: inspections, recharges, hydro tests, replacement.
    CREATE TABLE IF NOT EXISTS extinguisher_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      extinguisher_id INTEGER NOT NULL REFERENCES extinguishers(id) ON DELETE CASCADE,
      event_date TEXT NOT NULL, kind TEXT NOT NULL, result TEXT, services TEXT, note TEXT,
      report_id INTEGER, user_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_ext_events ON extinguisher_events(extinguisher_id, event_date);
    -- Fire inspection reports (fire alarm, sprinkler, kitchen hood, extinguishers, emergency lighting…).
    CREATE TABLE IF NOT EXISTS inspection_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number INTEGER, token TEXT UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      site_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      service_call_id INTEGER REFERENCES service_calls(id) ON DELETE SET NULL,
      fire_system_id INTEGER REFERENCES fire_systems(id) ON DELETE SET NULL,
      report_type TEXT NOT NULL, frequency TEXT NOT NULL DEFAULT 'annual',
      status TEXT NOT NULL DEFAULT 'draft', result TEXT,
      inspection_date TEXT NOT NULL, inspector_name TEXT, inspector_license TEXT, technician_id INTEGER,
      ahj TEXT, ahj_email TEXT, contact_name TEXT, contact_email TEXT,
      checklist TEXT NOT NULL DEFAULT '{}', devices TEXT NOT NULL DEFAULT '[]', units TEXT NOT NULL DEFAULT '[]', custom_items TEXT NOT NULL DEFAULT '[]',
      notes TEXT, recommendations TEXT,
      signed_by TEXT, signed_at TEXT, signature_key TEXT,
      completed_at TEXT, completed_by TEXT, followup_call_id INTEGER,
      sent_at TEXT, sent_to TEXT, reopened_reason TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_inspections_customer ON inspection_reports(customer_id, inspection_date);
    -- BuildingReports: buildings waiting to be sent, what happened, and reports picked up by email / upload.
    CREATE TABLE IF NOT EXISTS br_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, local_id INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), UNIQUE(entity, local_id)
    );
    CREATE TABLE IF NOT EXISTS br_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      direction TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 1, summary TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS br_inbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT, received_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      source TEXT NOT NULL, from_email TEXT, subject TEXT, file_name TEXT, file_type TEXT, file_key TEXT,
      status TEXT NOT NULL DEFAULT 'processing', extracted TEXT, report_id INTEGER, note TEXT, handled_by TEXT
    );
    -- BuildingReports API: their building list, inspections already taken in, and repairs to mark fixed there.
    CREATE TABLE IF NOT EXISTS br_buildings (
      id TEXT PRIMARY KEY, name TEXT, account TEXT, address TEXT, city TEXT, state TEXT, zip TEXT, identifier TEXT, seen_at TEXT
    );
    CREATE TABLE IF NOT EXISTS br_seen (key TEXT PRIMARY KEY, synced TEXT, at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE TABLE IF NOT EXISTS br_fixes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL UNIQUE, service_date TEXT, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    -- Technician's vehicle checklist (oil, tires, lights, damage, clean).
    CREATE TABLE IF NOT EXISTS vehicle_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      user_id INTEGER, user_name TEXT, technician_id INTEGER,
      odometer INTEGER, items TEXT NOT NULL DEFAULT '{}', photos TEXT NOT NULL DEFAULT '[]',
      issues INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, notes TEXT,
      reviewed_by TEXT, reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_vehicle_checks ON vehicle_checks(vehicle_id, created_at);
    -- Photos of an installed unit's label / serial / warranty card.
    CREATE TABLE IF NOT EXISTS equipment_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL REFERENCES installed_equipment(id) ON DELETE CASCADE,
      file_key TEXT NOT NULL, caption TEXT, user_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_equipment_photos ON equipment_photos(equipment_id);
    -- Post-job customer surveys (one per job) and the answers.
    CREATE TABLE IF NOT EXISTS job_surveys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_call_id INTEGER NOT NULL UNIQUE REFERENCES service_calls(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      technician_id INTEGER REFERENCES technicians(id) ON DELETE SET NULL,
      token TEXT NOT NULL UNIQUE, sent_at TEXT, channel TEXT, opened_at TEXT,
      rating INTEGER, tech_rating INTEGER, on_time INTEGER, comment TEXT, contact_ok INTEGER, responded_at TEXT, ip TEXT,
      followed_up_by TEXT, followed_up_at TEXT, follow_up_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_surveys_tech ON job_surveys(technician_id, responded_at);
    -- Team chat
    CREATE TABLE IF NOT EXISTS chat_channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('team','direct','group','job')), name TEXT,
      service_call_id INTEGER REFERENCES service_calls(id) ON DELETE CASCADE,
      created_by INTEGER, archived INTEGER NOT NULL DEFAULT 0, last_message_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS chat_members (
      channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_read_id INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (channel_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
      user_id INTEGER, user_name TEXT, body TEXT, photo_key TEXT, deleted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_chat_messages ON chat_messages(channel_id, id);
    -- Time-off requests
    CREATE TABLE IF NOT EXISTS time_off (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      technician_id INTEGER REFERENCES technicians(id) ON DELETE SET NULL,
      kind TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, all_day INTEGER NOT NULL DEFAULT 1,
      note TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','cancelled')),
      decided_by TEXT, decided_at TEXT, decision_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_time_off_tech ON time_off(technician_id, status, starts_at);
    CREATE TABLE IF NOT EXISTS company_holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL UNIQUE, name TEXT NOT NULL, paid INTEGER NOT NULL DEFAULT 1
    );
    -- Pay & benefits add-on: private documents posted for one employee (pay stubs, W-2s…).
    CREATE TABLE IF NOT EXISTS employee_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, title TEXT NOT NULL, period TEXT, file_key TEXT NOT NULL, file_name TEXT, content_type TEXT, size INTEGER,
      uploaded_by TEXT, viewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_employee_docs ON employee_documents(user_id);
    -- Backup history: local backups, off-site uploads and restore tests.
    CREATE TABLE IF NOT EXISTS backup_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, status TEXT NOT NULL, name TEXT, size INTEGER, detail TEXT,
      started_at TEXT, finished_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    -- Site survey photos for quotes: marked-up pictures with notes, on the customer, optionally shown on a proposal.
    CREATE TABLE IF NOT EXISTS survey_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      site_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      proposal_id INTEGER REFERENCES proposals(id) ON DELETE SET NULL,
      photo_key TEXT NOT NULL, title TEXT, note TEXT, show_on_proposal INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
      created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_survey_photos_customer ON survey_photos(customer_id, proposal_id);
    -- Custom roles (Settings → Roles): permission groups + which customers they can see.
    CREATE TABLE IF NOT EXISTS custom_roles (
      key TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT,
      permissions TEXT NOT NULL DEFAULT '[]', customer_access TEXT NOT NULL DEFAULT 'none',
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    -- In-app calls between team members (the call itself goes device to device).
    CREATE TABLE IF NOT EXISTS app_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      caller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      callee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_id INTEGER REFERENCES chat_channels(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'ringing', end_reason TEXT, callee_device TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), answered_at TEXT, ended_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_app_calls_users ON app_calls(caller_id, callee_id, status);
    -- Tasks for people (one-time, or made from a repeating series).
    CREATE TABLE IF NOT EXISTS task_series (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL, notes TEXT, assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      priority TEXT NOT NULL DEFAULT 'normal', location TEXT, customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      freq TEXT NOT NULL, every_n INTEGER NOT NULL DEFAULT 1, weekdays TEXT, month_day INTEGER,
      starts_on TEXT NOT NULL, ends_on TEXT, next_date TEXT, active INTEGER NOT NULL DEFAULT 1,
      start_time TEXT, end_time TEXT, block_time INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL, notes TEXT,
      assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      due_date TEXT, priority TEXT NOT NULL DEFAULT 'normal', location TEXT,
      start_time TEXT, end_time TEXT, block_time INTEGER NOT NULL DEFAULT 0,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      series_id INTEGER REFERENCES task_series(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'open', done_at TEXT, done_by INTEGER REFERENCES users(id) ON DELETE SET NULL, done_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assigned_to, status, due_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_creator ON tasks(created_by, status);
    CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_series_date ON tasks(series_id, due_date) WHERE series_id IS NOT NULL;
    -- What a phone notification should say (the push itself carries no text).
    CREATE TABLE IF NOT EXISTS push_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL, body TEXT, url TEXT, tag TEXT, shown INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_push_notes_user ON push_notes(user_id, shown, created_at);
    -- Questions asked of the help assistant (owners can review what it was asked and said).
    CREATE TABLE IF NOT EXISTS assistant_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      question TEXT NOT NULL, answer TEXT, sources TEXT, status TEXT NOT NULL DEFAULT 'ok',
      input_tokens INTEGER, output_tokens INTEGER, helpful INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_assistant_log_user ON assistant_log(user_id, created_at);
    -- Yearly time-off allowances per person (hours); blank = company defaults.
    CREATE TABLE IF NOT EXISTS pto_allowances (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, year INTEGER NOT NULL,
      vacation REAL, sick REAL, personal REAL, carry_vacation REAL DEFAULT 0, carry_sick REAL DEFAULT 0, carry_personal REAL DEFAULT 0,
      PRIMARY KEY (user_id, year)
    );
    -- Devices that get push notifications
    -- Personal preferences (e.g. each person's dashboard layout), JSON per key.
    CREATE TABLE IF NOT EXISTS user_prefs (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL, value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      PRIMARY KEY (user_id, key)
    );
    -- Phones with the Covenant Systems app (Android / iPhone): their Firebase messaging token.
    CREATE TABLE IF NOT EXISTS push_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE, platform TEXT NOT NULL DEFAULT 'android', app_version TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      last_seen TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE, user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    -- Latest GPS position per vehicle, from the tracking provider.
    CREATE TABLE IF NOT EXISTS vehicle_positions (
      vehicle_id INTEGER PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
      lat REAL NOT NULL, lng REAL NOT NULL, speed_mph REAL, heading REAL, recorded_at TEXT, address TEXT, source TEXT
    );
    -- Drive times between places (rounded coordinates), so scheduling checks are instant.
    CREATE TABLE IF NOT EXISTS route_cache (
      from_key TEXT NOT NULL, to_key TEXT NOT NULL, minutes INTEGER NOT NULL, source TEXT, updated_at TEXT,
      PRIMARY KEY (from_key, to_key)
    );
    CREATE TABLE IF NOT EXISTS monitoring_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES monitoring_accounts(id) ON DELETE CASCADE,
      occurred_at TEXT NOT NULL, event_type TEXT NOT NULL, code TEXT, zone_number INTEGER, zone_description TEXT,
      description TEXT, disposition TEXT, source TEXT NOT NULL DEFAULT 'system', external_id TEXT, on_test INTEGER NOT NULL DEFAULT 0, user_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_mon_events_acct ON monitoring_events(account_id, occurred_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mon_events_ext ON monitoring_events(external_id);
    CREATE TABLE IF NOT EXISTS qbo_map (
      entity TEXT NOT NULL, local_id INTEGER NOT NULL, qbo_id TEXT, sync_token TEXT, synced_at TEXT, error TEXT, dirty INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (entity, local_id)
    );
    CREATE TABLE IF NOT EXISTS job_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_call_id INTEGER NOT NULL REFERENCES service_calls(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('before','after','other')),
      file_key TEXT NOT NULL, caption TEXT, user_id INTEGER, user_name TEXT, show_customer INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_job_photos_call ON job_photos(service_call_id);
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel TEXT NOT NULL, to_addr TEXT, subject TEXT, body TEXT,
      status TEXT NOT NULL, error TEXT, related_type TEXT, related_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_rel ON notifications(related_type, related_id);
    CREATE TABLE IF NOT EXISTS customer_stage_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      from_stage TEXT, to_stage TEXT NOT NULL, user_name TEXT, reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_stage_log ON customer_stage_log(customer_id);
  `);

  // Roles changed from admin/office/technician to owner/admin/sales/accounting/technician:
  // old admins become owners, old office users become administrators.
  const usersSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()?.sql || '';
  if (usersSql.includes("'office'")) {
    db.exec(`PRAGMA foreign_keys = OFF; BEGIN;
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('owner','admin','sales','accounting','technician')),
        technician_id INTEGER REFERENCES technicians(id) ON DELETE SET NULL, active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), last_login TEXT);
      INSERT INTO users_new SELECT id, name, email, password_hash, CASE role WHEN 'admin' THEN 'owner' WHEN 'office' THEN 'admin' ELSE role END,
        technician_id, active, created_at, last_login FROM users;
      DROP TABLE users; ALTER TABLE users_new RENAME TO users;
      COMMIT; PRAGMA foreign_keys = ON;`);
  }

  // Communications per customer: who it was to, which way, who sent it, the provider's message id.
  const ncols = new Set(db.prepare('PRAGMA table_info(notifications)').all().map(c => c.name));
  if (!ncols.has('customer_id')) {
    db.exec('ALTER TABLE notifications ADD COLUMN customer_id INTEGER');
    // Link earlier messages to their customer (not the ones sent to staff).
    db.exec(`UPDATE notifications SET customer_id = CASE related_type
        WHEN 'customer' THEN related_id
        WHEN 'invoice' THEN (SELECT customer_id FROM invoices WHERE id = related_id)
        WHEN 'proposal' THEN (SELECT customer_id FROM proposals WHERE id = related_id)
        WHEN 'service_call' THEN (SELECT customer_id FROM service_calls WHERE id = related_id) END
      WHERE related_type IN ('customer','invoice','proposal','service_call')
        AND lower(to_addr) NOT IN (SELECT lower(email) FROM users WHERE email IS NOT NULL)
        AND lower(to_addr) <> lower(COALESCE((SELECT value FROM settings WHERE key = 'company_email'), ''))`);
  }
  if (!ncols.has('direction')) db.exec("ALTER TABLE notifications ADD COLUMN direction TEXT NOT NULL DEFAULT 'out'");
  // Inspection reports that came from BuildingReports keep its report number, PDF and deficiency list.
  const icols = new Set(db.prepare('PRAGMA table_info(inspection_reports)').all().map(c => c.name));
  if (!icols.has('source')) db.exec(`ALTER TABLE inspection_reports ADD COLUMN source TEXT NOT NULL DEFAULT 'covenant'; ALTER TABLE inspection_reports ADD COLUMN external_id TEXT;
    ALTER TABLE inspection_reports ADD COLUMN external_url TEXT; ALTER TABLE inspection_reports ADD COLUMN pdf_key TEXT; ALTER TABLE inspection_reports ADD COLUMN external_deficiencies TEXT;`);
  if (!icols.has('external_meta')) db.exec('ALTER TABLE inspection_reports ADD COLUMN external_meta TEXT');
  if (!ncols.has('sent_by')) db.exec('ALTER TABLE notifications ADD COLUMN sent_by TEXT');
  if (!ncols.has('provider_id')) db.exec('ALTER TABLE notifications ADD COLUMN provider_id TEXT');
  if (!ncols.has('updated_at')) db.exec('ALTER TABLE notifications ADD COLUMN updated_at TEXT');
  if (!ncols.has('open_token')) db.exec('ALTER TABLE notifications ADD COLUMN open_token TEXT; ALTER TABLE notifications ADD COLUMN opened_at TEXT; ALTER TABLE notifications ADD COLUMN open_count INTEGER NOT NULL DEFAULT 0;');
  db.exec('CREATE INDEX IF NOT EXISTS idx_notifications_open ON notifications(open_token)');
  if (!db.prepare('PRAGMA table_info(job_surveys)').all().some(c => c.name === 'trained')) db.exec('ALTER TABLE job_surveys ADD COLUMN trained INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_notifications_customer ON notifications(customer_id, id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_notifications_provider ON notifications(provider_id)');
  if (!db.prepare('PRAGMA table_info(commissions)').all().some(c => c.name === 'statement_id')) db.exec('ALTER TABLE commissions ADD COLUMN statement_id INTEGER REFERENCES commission_statements(id) ON DELETE SET NULL');
  if (!db.prepare('PRAGMA table_info(route_cache)').all().some(c => c.name === 'meters')) db.exec('ALTER TABLE route_cache ADD COLUMN meters REAL');
  if (!db.prepare('PRAGMA table_info(qbo_map)').all().some(c => c.name === 'dirty')) db.exec('ALTER TABLE qbo_map ADD COLUMN dirty INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'phone')) db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'supervisor_id')) db.exec('ALTER TABLE users ADD COLUMN supervisor_id INTEGER REFERENCES users(id) ON DELETE SET NULL; ALTER TABLE users ADD COLUMN job_title TEXT;');
  if (!db.prepare('PRAGMA table_info(time_off)').all().some(c => c.name === 'hours')) db.exec('ALTER TABLE time_off ADD COLUMN hours REAL');
  // Roles used to be a fixed list; custom roles need any value. Rebuild users without that check.
  const uSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()?.sql || '';
  if (/CHECK\s*\(role IN/i.test(uSql)) {
    const newSql = uSql.replace(/\s*CHECK\s*\(role IN \([^)]*\)\)/i, '').replace(/^CREATE TABLE\s+"?users"?/i, 'CREATE TABLE users_new');
    db.exec(`PRAGMA foreign_keys = OFF; BEGIN; ${newSql}; INSERT INTO users_new SELECT * FROM users; DROP TABLE users; ALTER TABLE users_new RENAME TO users; COMMIT; PRAGMA foreign_keys = ON;`);
  }
  // Each person's home office: lists open on it, and the customers and quotes they create belong to it.
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'office_id')) db.exec('ALTER TABLE users ADD COLUMN office_id INTEGER REFERENCES offices(id) ON DELETE SET NULL');
  for (const t of ['tasks', 'task_series']) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
    if (!cols.includes('start_time')) db.exec(`ALTER TABLE ${t} ADD COLUMN start_time TEXT; ALTER TABLE ${t} ADD COLUMN end_time TEXT; ALTER TABLE ${t} ADD COLUMN block_time INTEGER NOT NULL DEFAULT 0;`);
  }

  db.exec(`
    -- Credit memos (money we owe the customer, used toward their invoices) and write-offs (bad debt).
    CREATE TABLE IF NOT EXISTS credit_memos (id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      kind TEXT NOT NULL DEFAULT 'credit', date TEXT NOT NULL, amount REAL NOT NULL, reason TEXT NOT NULL, notes TEXT,
      invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL, created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      voided_at TEXT, voided_by TEXT, void_reason TEXT);
    CREATE INDEX IF NOT EXISTS idx_credit_memos_customer ON credit_memos(customer_id);
    CREATE TABLE IF NOT EXISTS credit_applications (id INTEGER PRIMARY KEY AUTOINCREMENT, credit_id INTEGER NOT NULL REFERENCES credit_memos(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, amount REAL NOT NULL, date TEXT NOT NULL, created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE INDEX IF NOT EXISTS idx_credit_app_invoice ON credit_applications(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_credit_app_credit ON credit_applications(credit_id);
    -- Late fees added to overdue invoices (the fee is a line on the invoice), and past-due reminders sent.
    CREATE TABLE IF NOT EXISTS late_fees (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      item_id INTEGER REFERENCES invoice_items(id) ON DELETE SET NULL, amount REAL NOT NULL, charged_on TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 1,
      created_by TEXT, waived_at TEXT, waived_by TEXT, waive_reason TEXT);
    CREATE INDEX IF NOT EXISTS idx_late_fees_invoice ON late_fees(invoice_id);
    CREATE TABLE IF NOT EXISTS invoice_reminders (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      stage INTEGER NOT NULL, sent_at TEXT NOT NULL, via TEXT, UNIQUE(invoice_id, stage));
    -- Customer statements: everything billed, paid and credited over a period, with the balance.
    CREATE TABLE IF NOT EXISTS customer_statements (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      date_from TEXT NOT NULL, date_to TEXT NOT NULL, opening REAL NOT NULL, invoiced REAL NOT NULL, paid REAL NOT NULL, credited REAL NOT NULL, closing REAL NOT NULL,
      past_due REAL NOT NULL DEFAULT 0, token TEXT NOT NULL UNIQUE, auto INTEGER NOT NULL DEFAULT 0, sent_at TEXT, sent_to TEXT, created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE INDEX IF NOT EXISTS idx_statements_customer ON customer_statements(customer_id);
  `);

  // Customers that existed before stages were added get a stage from their status.
  db.exec(`UPDATE customers SET stage = CASE status WHEN 'prospect' THEN 'lead' WHEN 'inactive' THEN 'lost' ELSE 'active' END WHERE stage IS NULL`);

  db.prepare("DELETE FROM settings WHERE key = 'portal_booking'").run(); // replaced by online_booking (off unless turned on)
  const ins = db.prepare('INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);
  // Secret for the inbound-email webhook URL.
  db.prepare("UPDATE settings SET value = ? WHERE key = 'inbound_token' AND (value IS NULL OR value = '')").run(randomBytes(24).toString('base64url'));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'calendar_token' AND (value IS NULL OR value = '')").run(randomBytes(18).toString('base64url'));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'voice_token' AND (value IS NULL OR value = '')").run(randomBytes(18).toString('base64url'));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'tracking_token' AND (value IS NULL OR value = '')").run(randomBytes(18).toString('base64url'));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'sms_token' AND (value IS NULL OR value = '')").run(randomBytes(18).toString('base64url'));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'br_inbound_token' AND (value IS NULL OR value = '')").run(randomBytes(24).toString('base64url'));
  // One office address in Settings becomes the main office (with the stockroom) the first time.
  if (!db.prepare('SELECT 1 FROM offices LIMIT 1').get()) {
    const s = getSettings(db);
    const n = v => (v === '' || v == null ? null : Number(v));
    db.prepare("INSERT INTO offices (name, kind, address, lat, lng, is_main, keeps_stock, main_stock, clock_radius_m, active) VALUES ('Main office', 'office + warehouse', ?, ?, ?, 1, 1, 1, ?, 1)")
      .run(s.office_address || '', n(s.office_lat), n(s.office_lng), Number(s.office_radius_m) || 300);
  }
  for (const t of db.prepare('SELECT id FROM technicians WHERE calendar_token IS NULL').all()) {
    db.prepare('UPDATE technicians SET calendar_token = ? WHERE id = ?').run(randomBytes(18).toString('base64url'), t.id);
  }
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value == null ? '' : String(value));
}

export function getSettings(db) {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}

export function nextNumber(db, key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  const n = parseInt(row?.value || '1001', 10);
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(String(n + 1), key);
  return String(n);
}

// Transaction helper; nested calls become savepoints.
let depth = 0;
export function tx(db, fn) {
  const sp = `sp${depth}`;
  db.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
  depth++;
  try {
    const r = fn();
    depth--;
    db.exec(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
    return r;
  } catch (e) {
    depth--;
    db.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw e;
  }
}
