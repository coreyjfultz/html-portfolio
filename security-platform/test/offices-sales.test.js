// Offices & warehouses, commissions & sales goals, the reports hub, message templates and price increases.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-offices-'));
process.env.DATA_DIR = tmp;
Object.assign(process.env, { SMTP_HOST: 'json', MAIL_FROM: 'office@test.example' });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { recordCommission, settleCommissions, goalProgress, goalAlerts } = await import('../server/commissions.js');
const { REPORTS } = await import('../server/reporthub.js');
const { render } = await import('../server/templates.js');
const { stockHome } = await import('../server/offices.js');
const { classify } = await import('../server/timeclock.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); for (const k of ['SMTP_HOST', 'MAIL_FROM']) delete process.env[k]; fs.rmSync(tmp, { recursive: true, force: true }); });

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
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: u => call('DELETE', u) };
}
const owner = client(), sales = client(), acct = client(), tech = client();
const ids = {};
const month = () => new Date().toISOString().slice(0, 7);

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Multi Co' });
  for (const [name, email, role] of [['Sally Sales', 'sally@example.com', 'sales'], ['Andy Accounts', 'andy@example.com', 'accounting']]) {
    const r = await owner.post('/api/users', { name, email, password: 'password123', role });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  ids.tech = (await owner.post('/api/r/technicians', { name: 'Ted' })).data.id;
  await owner.post('/api/users', { name: 'Ted', email: 'ted@example.com', password: 'password123', role: 'technician', technician_id: ids.tech });
  await sales.post('/api/auth/login', { email: 'sally@example.com', password: 'password123' });
  await acct.post('/api/auth/login', { email: 'andy@example.com', password: 'password123' });
  await tech.post('/api/auth/login', { email: 'ted@example.com', password: 'password123' });
  ids.sally = db.prepare("SELECT id FROM users WHERE email = 'sally@example.com'").get().id;
});

// ------------------------------------------------------------------ offices
test('the first run makes a main office with the main stockroom', async () => {
  const list = (await owner.get('/api/r/offices')).data;
  assert.equal(list.length, 1);
  assert.equal(list[0].is_main, 1);
  assert.equal(list[0].main_stock, 1);
  ids.main = list[0].id;
});

test('offices and warehouses: stock rooms, truck restocking, clock-in anywhere', async () => {
  const wh = await owner.post('/api/r/offices', { name: 'Warehouse', kind: 'warehouse', address: '1 Depot Rd', lat: 40.0, lng: -83.0 });
  assert.equal(wh.status, 200, JSON.stringify(wh.data));
  assert.equal(wh.data.keeps_stock, 1, 'a warehouse keeps stock by default');
  ids.wh = wh.data.id;
  ids.north = (await owner.post('/api/r/offices', { name: 'North office', kind: 'office', lat: 41.0, lng: -84.0 })).data.id;
  ids.item = (await owner.post('/api/r/inventory_items', { name: 'ABC extinguisher 10 lb', sku: 'EXT10', unit_cost: 40, unit_price: 90 })).data.id;
  // Receive into the warehouse (location -id) and the main stockroom (0).
  assert.equal((await owner.post('/api/stock/receive', { item_id: ids.item, qty: 20, location_id: -ids.wh })).status, 200);
  assert.equal((await owner.post('/api/stock/receive', { item_id: ids.item, qty: 5, location_id: 0 })).status, 200);
  // An office that doesn't keep stock can't receive it.
  assert.equal((await owner.post('/api/stock/receive', { item_id: ids.item, qty: 1, location_id: -ids.north })).status, 400);
  const stock = (await owner.get(`/api/stock?location_id=${-ids.wh}`)).data;
  assert.equal(stock[0].qty, 20);
  assert.equal(stock[0].location_name, 'Warehouse');
  // A truck based at the warehouse restocks from it.
  ids.truck = (await owner.post('/api/r/vehicles', { unit_name: 'Truck 9', assigned_technician_id: ids.tech, office_id: ids.wh })).data.id;
  assert.equal(stockHome(db, ids.truck), -ids.wh);
  await owner.put(`/api/r/vehicles/${ids.truck}`, { office_id: ids.north });
  assert.equal(stockHome(db, ids.truck), 0, 'an office without stock falls back to the main stockroom');
  // Make the warehouse the main stockroom: its stock becomes location 0 and the old one keeps its own.
  assert.equal((await owner.put(`/api/r/offices/${ids.wh}`, { main_stock: 1 })).status, 200);
  assert.equal(db.prepare('SELECT qty FROM stock WHERE item_id = ? AND location_id = 0').get(ids.item).qty, 20);
  assert.equal(db.prepare('SELECT qty FROM stock WHERE item_id = ? AND location_id = ?').get(ids.item, -ids.main).qty, 5);
  assert.equal(db.prepare('SELECT main_stock FROM offices WHERE id = ?').get(ids.main).main_stock, 0);
  // Can't delete a place that still has stock, or the main office.
  assert.equal((await owner.del(`/api/r/offices/${ids.main}`)).status, 400);
  // Clocking in at the warehouse counts as at the office.
  const c = classify(db, { id: 1, technician_id: null }, { lat: 40.0005, lng: -83.0005, accuracy: 10 });
  assert.equal(c.flag, 'office');
  assert.equal(c.where, 'Warehouse');
  // Customers and jobs carry an office; jobs default to the customer's.
  ids.cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'North Diner', type: 'commercial', email: 'diner@example.com', office_id: ids.north })).data.id;
  const job = (await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Inspect extinguishers' })).data;
  assert.equal(job.office_id, ids.north);
  assert.equal((await owner.get(`/api/r/customers?office_id=${ids.north}`)).data.length, 1);
  const o = (await owner.get('/api/r/offices')).data.find(x => x.id === ids.north);
  assert.equal(o.customer_count, 1);
  assert.equal(o.open_jobs, 1);
});

// ------------------------------------------------------------------ commissions & goals
test('commission plans are for owners/admins; a salesperson\'s deal earns commission when installed', async () => {
  assert.equal((await sales.put(`/api/commissions/plans/${ids.sally}`, { pct_sale: 50 })).status, 403);
  const p = await owner.put(`/api/commissions/plans/${ids.sally}`, { active: true, pct_sale: 5, rmr_multiple: 2, flat: 25, earn_on: 'installed', goal_sales: 10000, goal_rmr: 100, goal_deals: 2 });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  // The salesperson who creates a proposal is recorded on it.
  const prop = await sales.post('/api/r/proposals', { customer_id: ids.cust, kind: 'installation agreement', title: 'Cameras', monthly_amount: 30 });
  assert.equal(prop.status, 200, JSON.stringify(prop.data));
  assert.equal(prop.data.salesperson_id, ids.sally);
  ids.prop = prop.data.id;
  ids.job2 = (await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Install cameras' })).data.id;
  db.prepare(`UPDATE proposals SET status = 'signed', subtotal = 4000, total = 4000, signed_at = ?, service_call_id = ? WHERE id = ?`).run(`${month()}-01T10:00`, ids.job2, ids.prop);
  recordCommission(db, ids.prop);
  assert.equal(recordCommission(db, ids.prop), null, 'only once per deal');
  let c = db.prepare('SELECT * FROM commissions WHERE proposal_id = ?').get(ids.prop);
  assert.equal(c.amount, 4000 * 0.05 + 30 * 2 + 25);
  assert.equal(c.status, 'pending');
  // Completing the install earns it.
  await owner.put(`/api/r/service_calls/${ids.job2}`, { status: 'completed', no_parts_used: 1, signature_waived: 1 });
  db.prepare("UPDATE service_calls SET status = 'completed' WHERE id = ?").run(ids.job2);
  settleCommissions(db);
  c = db.prepare('SELECT * FROM commissions WHERE proposal_id = ?').get(ids.prop);
  assert.equal(c.status, 'earned');
});

test('salespeople see only their own; owners adjust (with a reason); accounting pays', async () => {
  const mine = (await sales.get('/api/commissions')).data;
  assert.equal(mine.rows.length, 1);
  assert.equal(mine.can_pay, false);
  assert.ok(mine.my_plan);
  assert.equal((await tech.get('/api/commissions')).status, 403);
  const id = mine.rows[0].id;
  assert.equal((await sales.put(`/api/commissions/${id}`, { adjusted_amount: 999 })).status, 403);
  assert.equal((await owner.put(`/api/commissions/${id}`, { adjusted_amount: 250 })).status, 400, 'a reason is required');
  assert.equal((await owner.put(`/api/commissions/${id}`, { adjusted_amount: 250, adjust_note: 'Split with Bob' })).status, 200);
  assert.equal((await owner.get('/api/commissions')).data.rows[0].final, 250);
  const paid = await acct.post('/api/commissions/pay', { ids: [id] });
  assert.equal(paid.data.paid, 1);
  assert.equal((await owner.put(`/api/commissions/${id}`, { status: 'void' })).status, 409, 'paid lines are locked');
});

test('goals: progress against the base, and an alert when a month is missed', async () => {
  const g = goalProgress(db, month()).find(x => x.user_id === ids.sally);
  assert.equal(g.deals, 1);
  assert.equal(g.sales, 4000);
  assert.equal(g.met, false);
  assert.deepEqual(g.goals.map(x => x.key), ['sales', 'rmr', 'deals']);
  assert.equal((await sales.get('/api/goals')).data.people.length, 1, 'a salesperson sees their own');
  // Last month: no deals at all → alert to the owner and to Sally.
  goalAlerts(db);
  const a = db.prepare("SELECT * FROM alerts WHERE kind = 'sales_goal'").all();
  assert.equal(a.length, 1);
  assert.match(a[0].title, /Sally Sales missed/);
});

// ------------------------------------------------------------------ reports
test('every report in the hub runs, and access follows the role', async () => {
  const hub = (await owner.get('/api/reports/hub')).data;
  assert.ok(hub.reports.length > 20);
  for (const key of Object.keys(REPORTS)) {
    const r = await owner.get(`/api/reports/run/${key}?from=2020-01-01&to=2030-12-31&office_id=${key === 'snapshot' ? ids.north : ''}`);
    assert.equal(r.status, 200, `${key}: ${JSON.stringify(r.data)}`);
    assert.ok(Array.isArray(r.data.rows) && Array.isArray(r.data.columns));
  }
  const sp = (await owner.get('/api/reports/run/sales_by_person?from=2020-01-01&to=2030-12-31')).data;
  assert.equal(sp.rows[0].salesperson, 'Sally Sales');
  assert.equal(sp.totals.sales, 4000);
  assert.equal((await sales.get('/api/reports/run/invoice_register')).status, 403);
  assert.equal((await sales.get('/api/reports/run/sales_by_person')).status, 200);
  assert.ok(!(await sales.get('/api/reports/hub')).data.reports.some(r => r.key === 'invoice_register'));
});

// ------------------------------------------------------------------ message templates
test('message templates: edit, catch typos, used when sending, reset', async () => {
  const list = (await owner.get('/api/message-templates')).data;
  assert.ok(list.messages.find(m => m.key === 'invoice'));
  assert.equal((await sales.get('/api/message-templates')).status, 403);
  const bad = await owner.put('/api/message-templates/receipt', { subject: 'Thanks {custmer}', email: 'Got {amount}' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /\{custmer\}/);
  assert.equal((await owner.put('/api/message-templates/receipt', { subject: 'Paid! #{invoice_number}', email: 'Hey {customer}, we got {amount}. — {company}' })).status, 200);
  const m = render(db, 'receipt', { customer: 'Pat', amount: '$5.00', invoice_number: '77' });
  assert.equal(m.subject, 'Paid! #77');
  assert.equal(m.text, 'Hey Pat, we got $5.00. — Multi Co');
  // An edit made under the old Settings boxes still counts until reset.
  await owner.put('/api/settings', { tpl_onway_sms: '{tech} is coming!' });
  assert.equal(render(db, 'on_my_way', { tech: 'Ted' }).sms, 'Ted is coming!');
  await owner.del('/api/message-templates/on_my_way');
  assert.match(render(db, 'on_my_way', { tech: 'Ted', eta: '' }).sms, /Ted is on the way/);
  await owner.del('/api/message-templates/receipt');
  assert.equal(render(db, 'receipt', { invoice_number: '77' }).subject, 'Payment received — Invoice #77');
  // Saved replies
  const s = await owner.post('/api/message-snippets', { name: 'Late', channel: 'sms', body: 'Running late, {customer}' });
  assert.equal(s.status, 200);
  assert.equal((await sales.get('/api/message-snippets')).data.length, 1);
  assert.equal((await sales.post('/api/message-snippets', { name: 'x', body: 'y' })).status, 403);
});

// ------------------------------------------------------------------ RMR updating
test('raise prices: preview, then apply to the ticked charges', async () => {
  const c2 = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Home Two', type: 'residential' })).data.id;
  const a = (await owner.post('/api/r/recurring_charges', { customer_id: ids.cust, description: 'Alarm monitoring', amount: 30, system_type: 'alarm' })).data.id;
  const b = (await owner.post('/api/r/recurring_charges', { customer_id: c2, description: 'Alarm monitoring', amount: 25, system_type: 'alarm' })).data.id;
  await owner.post('/api/r/recurring_charges', { customer_id: c2, description: 'Cloud video', amount: 10, system_type: 'camera' });
  const pv = (await owner.post('/api/rmr/preview', { percent: 10, system_type: 'alarm', round: '99' })).data;
  assert.equal(pv.rows.length, 2);
  assert.deepEqual(pv.rows.map(r => r.new_amount).sort(), [27.99, 32.99]);
  assert.equal((await sales.post('/api/rmr/apply', { percent: 10 })).status, 403);
  const ap = (await owner.post('/api/rmr/apply', { percent: 10, system_type: 'alarm', round: '99', ids: [a] })).data;
  assert.equal(ap.updated, 1);
  assert.equal(db.prepare('SELECT amount FROM recurring_charges WHERE id = ?').get(a).amount, 32.99);
  assert.equal(db.prepare('SELECT amount FROM recurring_charges WHERE id = ?').get(b).amount, 25);
});
