// Set up a private company instance (used by `sudo covenant-demo company`):
//   * creates the owner login with a strong random password (printed once) the first time,
//   * names the company and its main office,
//   * turns off messages to customers (it's a trial: nobody should get texts or emails from it),
//   * imports every WorkHorse CSV in a folder, if one is given, and prints the totals to check.
//
//   DATA_DIR=/var/lib/covenant-company node tools/company-demo.mjs [--csv DIR] [--company "Name"] [--email owner@company.com]
//   DATA_DIR=… node tools/company-demo.mjs --reset-password [--email …]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : null; };
const flag = k => args.includes(`--${k}`);
if (!process.env.DATA_DIR) { console.error('Set DATA_DIR'); process.exit(1); }

const { openDb, setSetting, getSettings } = await import('../server/db.js');
const { hashPassword } = await import('../server/security.js');
const { records, runImport } = await import('../server/importer.js');
const db = openDb();

// Easy to read aloud and type on a phone, still strong: 4 words + number, e.g. "Maple-Rocket-Lunar-Tiger-47".
const WORDS = 'amber anchor apple arrow aspen atlas badge basin beacon birch blaze bridge brook canyon cedar cherry cliff clover comet coral crane creek crystal delta desert eagle ember falcon fern field flint forest fox frost garnet glacier granite harbor hawk hazel heron hollow island ivory jasper juniper lantern laurel lemon lunar maple marble meadow mesa mint orbit otter pebble pine planet plume prairie quartz raven reef ridge river robin rocket saddle sage shore sierra silver slate spruce stone summit sunset thunder tiger timber topaz trail tulip valley violet willow winter'.split(' ');
const password = () => `${Array.from({ length: 4 }, () => { const w = WORDS[crypto.randomInt(WORDS.length)]; return w[0].toUpperCase() + w.slice(1); }).join('-')}-${crypto.randomInt(10, 100)}`;

const ownerEmail = (opt('email') || 'owner@company.local').trim().toLowerCase();
if (flag('reset-password')) {
  const u = db.prepare("SELECT id, email FROM users WHERE role = 'owner' AND (email = ? OR ? = 'owner@company.local') ORDER BY id LIMIT 1").get(ownerEmail, ownerEmail);
  if (!u) { console.error('No owner account found.'); process.exit(1); }
  const pw = password();
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(pw), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  console.log(`\n  New owner password for ${u.email}:  ${pw}\n`);
  process.exit(0);
}

// The CSVs (if any), and the company name from their "Office" column when it isn't given.
const dir = opt('csv');
const files = [];
if (dir) {
  for (const f of fs.readdirSync(dir).filter(x => x.toLowerCase().endsWith('.csv')).sort()) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const { kind, rows } = records(text);
    console.log(`  ${(kind ? kind.replace('_', ' ') : 'not recognised').padEnd(16)} ${String(rows.length).padStart(6)} rows  ${f}`);
    if (kind) files.push({ name: f, kind, rows, content: text });
  }
  if (!files.length) { console.error(`\nNo WorkHorse CSV files found in ${dir}`); process.exit(1); }
}
const offices = {};
for (const f of files) for (const r of f.rows) if (r.Office) offices[r.Office] = (offices[r.Office] || 0) + 1;
const company = (opt('company') || Object.entries(offices).sort((a, b) => b[1] - a[1])[0]?.[0] || '').trim();

// First run: owner login, company name, quiet settings.
if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  const pw = password();
  db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,'owner')").run('Owner', ownerEmail, hashPassword(pw));
  console.log(`\n  Owner login:  ${ownerEmail}\n  Password:     ${pw}\n  (Write it down — it isn't shown again. New one: sudo covenant-demo company-password)`);
  // A trial copy must never contact real customers.
  for (const k of ['notify_on_schedule', 'notify_on_way', 'notify_tech_invites', 'survey_enabled', 'truck_count_reminders']) setSetting(db, k, '0');
}
if (company) {
  setSetting(db, 'company_name', company);
  db.prepare("UPDATE offices SET name = ? WHERE is_main = 1 AND name = 'Main office'").run(company);
}

if (files.length) {
  // Keep the files in the app too, so Settings → Import shows them and can re-run.
  for (const f of files) {
    db.prepare('DELETE FROM import_files WHERE kind = ? AND name = ?').run(f.kind, f.name);
    db.prepare('INSERT INTO import_files (kind, name, rows, content, uploaded_by) VALUES (?,?,?,?,?)').run(f.kind, f.name, f.rows.length, f.content, 'covenant-demo');
  }
  console.log('\n  Importing… (about half a minute)');
  const { checks } = runImport(db, files, { id: null, name: 'covenant-demo' });
  const m = v => `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  console.log(`\n  Customers:        ${checks.customers_active} active, ${checks.customers_inactive} past`);
  console.log(`  Monthly recurring: ${m(checks.rmr_imported)}   (WorkHorse: ${m(checks.rmr_workhorse)}, before tax)`);
  console.log(`  Payment history:   ${m(checks.payments_imported)}   (WorkHorse: ${m(checks.payments_workhorse)})`);
  console.log(`  Open invoices:     ${checks.open_invoices}`);
}
console.log(`\n  Company: ${getSettings(db).company_name || '(not named yet: Settings → Company)'}`);
db.close();
