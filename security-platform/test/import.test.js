// Importing from WorkHorse CSV exports (made-up rows in WorkHorse's column layout).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-import-'));
process.env.DATA_DIR = tmp;
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { parseCsv, records, date } = await import('../server/importer.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const headers = { cookie, 'X-Requested-With': 'SecureOps' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), del: u => call('DELETE', u) };
}
const owner = client(), sales = client();
const csv = rows => rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');

const COMPANIES = csv([['ID', 'Inline note', 'Company Name', 'Tax Exempt', 'Type', 'Email', 'Email 2', 'Phone', 'Address', 'Address 2'],
  ['900', '', 'Acme Storage', 'No', 'LLC', 'office@acme.test', '', '(555)-010-1000', '1 Depot Rd , Springfield, IN, 47001', ''],
  ['901', '', 'First Church', 'Yes', '', 'church@church.test', '', '5550102000', '9 Elm St , Dayton, OH, 45401', '']]);
const SITES = csv([['Site ID', 'Office', 'Inline Note', 'Site Name', 'Address', 'Cross Street', 'Address 2', 'City', 'County', 'Country', 'State', 'Zip Code', 'Phone', 'Address Type', 'Latitude', 'Longitude', 'Site Since', 'Tax Exempt', 'Custom Taxes', 'Parent Contact ID', 'Parent Contact', 'Parent Account ID', 'Parent Account', 'Created At', 'Updated At'],
  ['5001', 'X', '', 'Acme Unit A', '1 Depot Rd', '', '', 'Springfield', '', 'US', 'IN', '47001', '5550101000', 'commercial', '39.9', '-84.1', '', '', 'No', '700', 'Pat Manager', '900', 'Acme Storage', '2024-01-01', ''],
  ['5002', 'X', '', 'Acme Unit B', '3 Depot Rd', '', '', 'Springfield', '', 'US', 'IN', '47001', '', 'commercial', '', '', '', '', 'No', '', '', '900', 'Acme Storage', '2024-01-01', ''],
  ['5003', 'X', '', 'Jane Doe Residence', '44 Oak Ln', '', '', 'Richmond', '', 'US', 'IN', '47374', '5550103000', 'residential', '39.8', '-84.9', '', '', 'No', '701', 'Jane Doe', '', '', '2023-05-05', ''],
  ['5004', 'X', '', 'Old Customer', '7 Gone Rd', '', '', 'Richmond', '', 'US', 'IN', '47374', '', 'residential', '', '', '', '', 'No', '702', 'Sam Gone', '', '', '2015-05-05', '']]);
const SUBS = csv([['ID', 'System', 'Products', 'Status', 'Term', 'Interval', 'Days in Advance', 'Start Date', 'Next Invoice Day', 'Next Create Day', 'Last Bill Date', 'Cancel Date', 'Monthly Fee', 'Sub Total', 'Total', 'Billing Type', 'Delivery Method', 'Contact Name', 'Company Name', 'Site ID', 'Site Name', 'Address', 'Address 2', 'City', 'State', 'Zip', 'Email', 'Office', 'Note', 'Created At'],
  ['1', '', 'Monitoring Indiana', 'Live', '0', 'Monthly', '30', '01-01-2024', '01-01-2027', '', '', '', '29.95', '29.95', '29.95', 'Auto Draft', 'email', 'Jane Doe', '', '5003', 'Jane Doe Residence', '', '', '', '', '', 'jane@doe.test', '', '', ''],
  ['2', 'Fire', 'Monthly Fire Monitoring', 'Live', '0', 'Quarterly', '30', '01-01-2024', '02-01-2027', '', '', '', '40', '120', '128.40', 'Invoiced', 'email, mail', 'Pat', 'Acme Storage', '5001', 'Acme Unit A', '', '', '', '', '', '', '', '', ''],
  ['3', '', 'Monitoring Indiana', 'Canceled', '0', 'Monthly', '30', '01-01-2016', '01-01-2017', '', '', '', '20', '20', '20', 'Invoiced', 'mail', 'Sam Gone', '', '5004', 'Old Customer', '', '', '', '', '', '', '', '', '']]);
const PRODUCTS = csv([['workhorse_id', 'category', 'sub_category', 'manufacturer', 'manufacturer_logo', 'manufacturer_sku', 'UPC', 'easy_name', 'description', 'raw_cost', 'loaded_cost', 'minimum_sale', 'sales_price', 'points', 'sales_account', 'purchase_account', 'preferred_distributor', 'is_taxable', 'is_active', 'tax_code', 'image_url', 'protected_purchase', 'brand', 'type'],
  ['11', '', '', '', '', 'XT50', '', 'DMP XT50 panel', 'Panel', '120', '', '', '299', '0', '', '', 'ADI', '1', '1', '', '', '0', 'DMP', 'Inventory'],
  ['12', '', '', '', '', '', '', '10 lb ABC extinguisher', '', '38', '', '', '89', '0', '', '', '', '1', '1', '', '', '0', 'Fire Extinguisher', 'Inventory']]);
const WORK = csv([['ID', 'Inline note', 'Status', 'Work Order`s Type', 'Customer', 'Assigned to', 'Scheduled Start - End Time', 'Site', 'City', 'Deal Name', 'Invoice Amount', 'Created At', 'Completed At', 'Closed At', 'Title', 'Office', 'Accounting'],
  ['8001', '', 'Closed', 'Inspection', 'Acme Storage', 'Alex Tech\nBo Helper', '2026-11-25 19:00:00 - 2026-11-25 21:00:00', 'Acme Unit A 1 Depot Rd, Springfield', 'Springfield', '', '193.75', 'Nov 25, 2026 09:00:13 AM', '11/25/2026 04:14 PM', 'Nov 25, 2026 04:15:43 PM', 'Annual fire inspection', 'X', 'Invoice'],
  ['8002', '', 'Canceled', '', 'Jane Doe', '', '', 'Jane Doe Residence 44 Oak Ln, Richmond', 'Richmond', '', '', 'Jan 5, 2025 10:00:00 AM', '', '', '', 'X', 'Estimate']]);
const DEALS = 'Deals export\n' + csv([['ID', 'Inline note', 'Office', 'Sales Status', 'Install Status', 'Office Status', 'Additional Contacts', 'Contact', 'Sales Person', 'Site', 'CS No.', 'Company', 'Has Subscription', 'Date', 'System Types', 'RMR', 'Invoices Total'],
  ['6001', '', 'X', 'Sold', 'Completed', '', '', 'Pat Manager', 'Sally Sales', 'Acme Unit A', '', 'Acme Storage', 'true', 'November 13, 2026 2:27 PM', 'Fire', '$40.00', '$2,400.00'],
  ['6002', '', 'X', 'Lead', '', '', '', 'Jane Doe', 'Sally Sales', 'Jane Doe Residence', '', '', 'false', 'November 1, 2026 2:27 PM', 'One Time', '$0.00', '$0.00']]);
const TX = csv([['Invoice ID', 'Office', 'Invoice Reference', 'Model Type', 'Payment Status', 'Payment Method', 'Reference Number', 'Transaction ID', 'Invoice Status', 'Company Name', 'Address', 'City', 'State', 'Customer Name', 'Customer Email', 'Customer Phone', 'Contact Cell Phone', 'Deposit Date', 'Site', 'Amount Paid', 'Total Due', 'Transaction Details', 'Paid By', 'Taken By', 'Due Date', 'Created Date'],
  ['77', 'X', '9001', 'Subscription', 'Approved', 'cc', '', 'T1', 'Closed', '', '44 Oak Ln', 'Richmond', 'IN', 'Jane Doe', 'jane@doe.test', '', '5550109999', '', 'Jane Doe Residence', '29.9500', '29.9500', 'ok', 'automatically', '', '2026-11-30', '2026-11-30 12:00:00'],
  ['78', 'X', '9002', 'Service Call', 'Approved', 'check', '1234', '', 'Closed', 'Acme Storage', '', '', '', 'Acme Storage', '', '', '', '2026-11-28', 'Acme Unit A', '100.0000', '193.7500', '', 'employee', 'Kim', '2026-11-30', '2026-11-26 12:00:00'],
  ['78', 'X', '9002', 'Service Call', 'Approved', 'check', '1234', '', 'Closed', 'Acme Storage', '', '', '', 'Acme Storage', '', '', '', '2026-11-28', 'Acme Unit A', '93.7500', '193.7500', '', 'employee', 'Kim', '2026-11-30', '2026-11-26 12:00:00'],
  ['79', 'X', '9003', 'Deal', 'Declined', 'cc', '', 'T9', 'Open', 'First Church', '', '', '', 'First Church', '', '', '', '', '', '500.0000', '500.0000', 'Card declined', 'customer', '', '2026-11-30', '2026-11-29 12:00:00'],
  ['80', 'X', '9004', 'Service Call', 'Approved', 'cash', '', '', 'Closed', '', '', 'Muncie', 'IN', 'Nobody Known', '', '', '', '', '', '50.0000', '50.0000', '', 'employee', '', '2022-02-01', '2022-02-01 12:00:00']]);

test('CSV parsing and date shapes', () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","He said ""hi"""\n"multi\nline",2\n'), [['a', 'b'], ['x, y', 'He said "hi"'], ['multi\nline', '2']]);
  assert.equal(records(DEALS).kind, 'deals', 'a title line above the header is fine');
  assert.equal(records(SITES).kind, 'sites');
  assert.equal(date('11/25/2026 01:14 PM', true), '2026-11-25T13:14');
  assert.equal(date('November 13, 2026 2:27 PM', true), '2026-11-13T14:27');
  assert.equal(date('01-01-2027'), '2027-01-01');
});

test('upload, import, check the numbers, import again, remove', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Move Co' });
  await owner.post('/api/users', { name: 'Sally Sales', email: 'sally@example.com', password: 'password123', role: 'sales' });
  await sales.post('/api/auth/login', { email: 'sally@example.com', password: 'password123' });
  assert.equal((await sales.post('/api/import/upload', { name: 'sites.csv', text: SITES })).status, 403);
  assert.equal((await owner.post('/api/import/upload', { name: 'x.csv', text: 'a,b\n1,2' })).status, 400, 'unknown files are refused');
  for (const [name, text] of [['companies.csv', COMPANIES], ['sites.csv', SITES], ['subscriptions.csv', SUBS], ['products.csv', PRODUCTS], ['work-orders.csv', WORK], ['deals.csv', DEALS], ['transactions.csv', TX]]) {
    const r = await owner.post('/api/import/upload', { name, text });
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.data)}`);
  }
  const st = (await owner.get('/api/import/workhorse')).data;
  assert.equal(st.files.length, 7);
  assert.ok(st.wanted.some(([k]) => k === 'contacts'), 'asks for the contacts export');

  const run = await owner.post('/api/import/workhorse/run', {});
  assert.equal(run.status, 200, JSON.stringify(run.data));
  const { report, checks } = run.data;
  assert.equal(checks.rmr_workhorse, 29.95 + 40);
  assert.equal(checks.rmr_imported, 69.95);
  assert.equal(checks.payments_workhorse, 29.95 + 100 + 93.75 + 50);
  assert.equal(checks.payments_imported, checks.payments_workhorse);

  const cust = n => db.prepare('SELECT * FROM customers WHERE name = ?').get(n);
  const acme = cust('Acme Storage'), jane = cust('Jane Doe'), gone = cust('Sam Gone'), church = cust('First Church');
  assert.equal(acme.type, 'commercial');
  assert.equal(acme.phone, '(555) 010-1000');
  assert.equal(acme.city, 'Springfield');
  assert.equal(church.tax_exempt, 1);
  assert.equal(jane.type, 'residential');
  assert.equal(jane.email, 'jane@doe.test', 'email from the subscription');
  assert.equal(jane.alt_phone, '(555) 010-9999', 'cell from the payment');
  assert.equal(jane.status, 'active');
  assert.equal(gone.status, 'inactive', 'no live subscription or recent activity');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM locations WHERE customer_id = ?').get(acme.id).n, 2);
  assert.equal(db.prepare("SELECT name FROM contacts WHERE customer_id = ?").get(acme.id).name, 'Pat Manager');
  // Subscriptions: pre-tax, taxable, billing starts at WorkHorse's next invoice
  const fire = db.prepare('SELECT * FROM recurring_charges WHERE customer_id = ?').get(acme.id);
  assert.equal(fire.amount, 40, 'the monthly rate (WorkHorse “Monthly Fee”)');
  assert.equal(fire.frequency, 'quarterly');
  const { lineFor } = await import('../server/autobill.js');
  assert.equal(lineFor(fire, '2027-02').unit_price, 120, 'each quarterly bill is 3 months');
  assert.equal(fire.taxable, 1);
  assert.equal(fire.start_month, '2027-02');
  assert.equal(fire.system_type, 'fire alarm');
  assert.equal(db.prepare('SELECT active FROM recurring_charges WHERE customer_id = ?').get(gone.id).active, 0);
  // Products
  const p = db.prepare("SELECT * FROM inventory_items WHERE sku = 'XT50'").get();
  assert.equal(p.unit_cost, 120); assert.equal(p.unit_price, 299); assert.equal(p.category, 'alarm panels');
  assert.equal(db.prepare("SELECT category FROM inventory_items WHERE name LIKE '10 lb%'").get().category, 'extinguishers');
  // Work order: UTC → local time, crew, not waiting to be invoiced
  const job = db.prepare("SELECT * FROM service_calls WHERE number = '8001'").get();
  assert.equal(job.customer_id, acme.id);
  assert.equal(job.status, 'completed');
  assert.equal(job.call_type, 'inspection');
  assert.equal(job.scheduled_start, '2026-11-25T14:00');
  assert.equal(job.duration_hours, 2);
  assert.equal(job.billable, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM service_call_crew WHERE service_call_id = ?').get(job.id).n, 1);
  assert.equal(db.prepare("SELECT status FROM service_calls WHERE number = '8002'").get().status, 'cancelled');
  // Deals: Sold → signed proposal with the salesperson; Lead skipped
  const deal = db.prepare("SELECT * FROM proposals WHERE number = '6001'").get();
  assert.equal(deal.status, 'signed');
  assert.equal(deal.monthly_amount, 40);
  assert.equal(deal.salesperson_id, db.prepare("SELECT id FROM users WHERE name = 'Sally Sales'").get().id);
  assert.equal(report.deals.skipped, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM commissions").get().n, 0, 'history does not create commissions');
  // Invoices & payments: two payments on one invoice, declines kept, nothing goes to QuickBooks
  const inv = db.prepare("SELECT * FROM invoices WHERE number = 'WH-9002'").get();
  assert.equal(inv.status, 'paid');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM payments WHERE invoice_id = ?').get(inv.id).n, 2);
  assert.equal(db.prepare("SELECT kind, period FROM invoices WHERE number = 'WH-9001'").get().period, '2026-11');
  assert.equal(db.prepare("SELECT status FROM invoices WHERE number = 'WH-9003'").get().status, 'sent');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'payment failed'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM qbo_map WHERE qbo_id = 'skip:imported'").get().n, db.prepare('SELECT (SELECT COUNT(*) FROM invoices) + (SELECT COUNT(*) FROM payments) n').get().n);
  assert.equal(cust('Nobody Known').status, 'inactive', 'a payer with no site still gets their history');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications").get().n, 0, 'no emails or texts');

  // Again: nothing new
  const again = (await owner.post('/api/import/workhorse/run', {})).data;
  assert.ok(Object.values(again.report).every(v => v.created === 0), JSON.stringify(again.report));
  // Remove
  assert.equal((await sales.post('/api/import/workhorse/undo', {})).status, 403);
  await owner.post('/api/import/workhorse/undo', {});
  assert.equal(db.prepare('SELECT COUNT(*) n FROM customers').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM invoices').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM import_map').get().n, 0);
});

test('contacts export: phones, cells, billing address; placeholder emails are dropped', async () => {
  for (const [name, text] of [['sites.csv', SITES], ['companies.csv', COMPANIES]]) await owner.post('/api/import/upload', { name, text });
  await owner.post('/api/import/upload', { name: 'transactions.csv', text: TX.replace('jane@doe.test', 'jane@workhorse.com') });
  const CONTACTS = csv([['ID', 'Office', 'Inline note', 'Name', 'First Name', 'Last Name', 'Address', 'Address 2', 'City', 'County', 'Country', 'State', 'Zip code', 'Phone', 'Cell', 'Email', 'Email 2', 'Customer Since', 'Site IDs', 'Sites', 'Site Addresses', 'Account IDs', 'Accounts', 'Related Contact IDs', 'Related Contacts'],
    ['701', 'X', '', 'Jane Doe', 'Jane', 'Doe', 'PO Box 9', '', 'Richmond', '', 'US', 'IN', '47375', '', '5550104000', 'jane99@wh.com', 'jane.real@mail.test', '2019-03-04', '5003', '', '', '', '', '', ''],
    ['702', 'X', '', 'Sam Gone', 'Sam', 'Gone', '7 Gone Rd', '', 'Richmond', '', 'US', 'IN', '47374', '5550105000', '5550105000', 'email@email.com', '', '2015-01-01', '5004', '', '', '', '', '', ''],
    ['700', 'X', '', 'Pat Manager', 'Pat', 'Manager', '1 Depot Rd', '', 'Springfield', '', 'US', 'IN', '47001', '5550106000', '', 'pat@acme.test', '', '2024-01-01', '5001', '', '', '900', 'Acme Storage', '', '']]);
  assert.equal((await owner.post('/api/import/upload', { name: 'contacts.csv', text: CONTACTS })).data.kind, 'contacts');
  const r = await owner.post('/api/import/workhorse/run', {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const jane = db.prepare("SELECT * FROM customers WHERE name = 'Jane Doe'").get();
  assert.equal(jane.email, 'jane.real@mail.test', 'placeholder skipped, second email used');
  assert.equal(jane.phone, '(555) 010-3000', 'the site phone stays');
  assert.equal(jane.alt_phone, '(555) 010-9999', 'the cell from payments stays');
  assert.equal(jane.created_at.slice(0, 10), '2019-03-04', 'customer since');
  const sam = db.prepare("SELECT * FROM customers WHERE name = 'Sam Gone'").get();
  assert.equal(sam.email, null);
  assert.equal(sam.phone, '(555) 010-5000');
  assert.equal(sam.alt_phone, null, 'same number as the phone: not repeated');
  const pat = db.prepare("SELECT * FROM contacts WHERE name = 'Pat Manager'").get();
  assert.equal(pat.email, 'pat@acme.test');
  assert.equal(pat.phone, '(555) 010-6000');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM customers WHERE email LIKE '%@workhorse.com' OR email LIKE '%@wh.com' OR email = 'email@email.com'").get().n, 0);
});
