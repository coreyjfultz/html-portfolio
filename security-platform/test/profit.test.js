// Crews, what jobs really cost, profit by category, sales' estimate, QuickBooks history & projection.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-profit-'));
process.env.DATA_DIR = tmp;
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');
const { encrypt } = await import('../server/security.js');
const { todayLocal } = await import('../server/resources.js');
const { parsePnl, guessIncomeLine } = await import('../server/qbohistory.js');

const today = todayLocal();
const year = Number(today.slice(0, 4));
// A pretend QuickBooks (P&L report) and EIA (gas prices).
const pnl = y => ({
  Columns: { Column: [{ ColTitle: '' }, ...Array.from({ length: 12 }, (_, i) => ({ ColTitle: `M${i + 1}`, MetaData: [{ Name: 'StartDate', Value: `${y}-${String(i + 1).padStart(2, '0')}-01` }] })), { ColTitle: 'Total' }] },
  Rows: { Row: [
    { type: 'Section', group: 'Income', Header: { ColData: [{ value: 'Income' }] }, Rows: { Row: [
      { type: 'Data', ColData: [{ value: 'Monitoring Income' }, ...Array(12).fill({ value: '2000.00' }), { value: '24000' }] },
      { type: 'Data', ColData: [{ value: 'Installation Income' }, ...Array(12).fill({ value: '5,000.00' }), { value: '60000' }] },
    ] } },
    { type: 'Section', group: 'Expenses', Header: { ColData: [{ value: 'Expenses' }] }, Rows: { Row: [
      { type: 'Section', Header: { ColData: [{ value: 'Automobile' }] }, Rows: { Row: [{ type: 'Data', ColData: [{ value: 'Fuel' }, ...Array(12).fill({ value: '400' }), { value: '4800' }] }] } },
      { type: 'Data', ColData: [{ value: 'Insurance' }, ...Array(12).fill({ value: '1000' }), { value: '12000' }] },
    ] } },
    { type: 'Section', group: 'NetIncome', Summary: { ColData: [{ value: 'Net Income' }] } },
  ] },
});
const fake = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  res.setHeader('Content-Type', 'application/json');
  if (u.pathname.endsWith('/reports/ProfitAndLoss')) return res.end(JSON.stringify(pnl(u.searchParams.get('start_date').slice(0, 4))));
  if (u.pathname.startsWith('/v2/petroleum')) return res.end(JSON.stringify({ response: { data: [{ period: today, value: '3.60' }, { period: '2001-01-01', value: '1.50' }] } }));
  res.statusCode = 404; res.end('{}');
});

let server, base, db;
before(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  process.env.QBO_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  process.env.EIA_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); delete process.env.QBO_API_BASE; delete process.env.EIA_API_BASE; fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { cookie, 'X-Requested-With': 'SecureOps', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), tess = client(), tom = client(), sales = client();
const ids = {};
const at = (h, m = 0) => `${today}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Profit Co' });
  await owner.put('/api/settings', { office_lat: '39.9242', office_lng: '-83.8088', readiness_required: '0', require_photos: '0', require_parts: '0', require_signature: '0', vehicle_mpg: '15', vehicle_wear_per_mile: '0.25', gas_price: '3.00', road_factor: '1.3', avg_speed_mph: '30', target_margin: '30' });
  ids.t1 = (await owner.post('/api/r/technicians', { name: 'Tess', hourly_cost: 40, bill_rate: 120 })).data.id;
  ids.t2 = (await owner.post('/api/r/technicians', { name: 'Tom', hourly_cost: 30 })).data.id;
  for (const [c, email, role, extra] of [[tess, 'tess@example.com', 'technician', { technician_id: ids.t1 }], [tom, 'tom@example.com', 'technician', { technician_id: ids.t2 }], [sales, 'sam@example.com', 'sales', {}]]) {
    await owner.post('/api/users', { name: email.split('@')[0], email, password: 'password123', role, ...extra });
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
  // ~6.2 miles straight-line east of the office
  ids.cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Becker Dental', type: 'commercial', lat: 39.9242, lng: -83.6918 })).data.id;
});

test('a job can have a crew: helpers see it, are checked for conflicts, and only the office changes the crew', async () => {
  const r = await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: '8-camera install', call_type: 'installation', system_type: 'camera', technician_id: ids.t1, helper_ids: [ids.t2], scheduled_start: at(8), duration_hours: 4 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ids.job = r.data.id;
  assert.deepEqual(JSON.parse(r.data.helper_ids), [ids.t2]);
  assert.equal(r.data.helper_names, 'Tom');
  const tomsJobs = (await tom.get(`/api/r/service_calls?technician_id=${ids.t2}`)).data;
  assert.ok(tomsJobs.some(j => j.id === ids.job), "the job is on the helper's list");
  assert.equal((await tom.get(`/api/r/customers/${ids.cust}`)).status, 200, 'helper can see the customer');
  // Tom is busy on that job: booking him elsewhere at the same time is a conflict.
  const clash = await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Other', technician_id: ids.t2, scheduled_start: at(9), duration_hours: 1 });
  assert.equal(clash.status, 409); assert.match(clash.data.error, /Tom is already booked/);
  const clash2 = await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Other 2', technician_id: ids.t1, helper_ids: [ids.t2], scheduled_start: at(10), duration_hours: 1 });
  assert.equal(clash2.status, 409);
  assert.equal((await tom.put(`/api/r/service_calls/${ids.job}`, { helper_ids: [] })).status, 403, 'techs cannot change the crew');
  // The helper works the job: On my way, chat.
  assert.equal((await tom.post(`/api/service_calls/${ids.job}/on-my-way`, {})).status, 200);
  assert.equal((await tom.post(`/api/service_calls/${ids.job}/chat`)).status, 200);
});

test('times are recorded as the job moves: on the way, started, completed', async () => {
  const j = db.prepare('SELECT en_route_at FROM service_calls WHERE id = ?').get(ids.job);
  assert.ok(j.en_route_at);
  await tess.put(`/api/r/service_calls/${ids.job}`, { status: 'in progress' });
  assert.ok(db.prepare('SELECT started_at FROM service_calls WHERE id = ?').get(ids.job).started_at);
  await tess.put(`/api/r/service_calls/${ids.job}`, { status: 'completed', no_parts_used: 1, customer_trained: 1 });
  // Make the times exact for the math: 30 min drive, 4 h on site.
  db.prepare('UPDATE service_calls SET en_route_at = ?, started_at = ?, completed_at = ? WHERE id = ?').run(at(7, 30), at(8), at(12), ids.job);
});

test('what the job really cost: crew time, materials, truck miles, other costs vs what was billed', async () => {
  const item = (await owner.post('/api/r/inventory_items', { name: '4K camera', unit_cost: 100, unit_price: 250 })).data;
  db.prepare('INSERT INTO service_call_parts (service_call_id, item_id, qty, unit_cost, unit_price, location_id) VALUES (?,?,?,?,?,0)').run(ids.job, item.id, 8, 100, 250);
  await owner.post('/api/r/expenses', { date: today, category: 'Other', description: 'Lift rental', amount: 150, service_call_id: ids.job });
  const inv = (await owner.post('/api/r/invoices', { customer_id: ids.cust, kind: 'installation', status: 'sent', issue_date: today })).data;
  await owner.post('/api/r/invoice_items', { invoice_id: inv.id, description: 'Install', qty: 1, unit_price: 3200, taxable: 0 });
  db.prepare('UPDATE service_calls SET invoice_id = ? WHERE id = ?').run(inv.id, ids.job);
  const c = (await owner.get(`/api/service_calls/${ids.job}/cost`)).data;
  assert.equal(c.crew.length, 2);
  assert.deepEqual(c.crew.map(p => [p.name, p.role, p.onsite, p.drive]), [['Tess', 'lead', 4, 0.5], ['Tom', 'helper', 4, 0.5]]);
  assert.equal(c.labor, 4.5 * 40 + 4.5 * 30); // 315
  assert.equal(c.materials, 800);
  assert.equal(c.other, 150);
  assert.ok(c.miles > 14 && c.miles < 18, `office → job and back, × road factor: ${c.miles}`);
  assert.equal(c.rates.per_mile, 0.45); // $3.00 / 15 mpg + $0.25
  assert.equal(c.truck, Math.round(c.miles * 0.45 * 100) / 100);
  assert.equal(c.billed, 3200);
  assert.equal(c.profit, Math.round((3200 - c.cost) * 100) / 100);
  assert.equal((await tess.get(`/api/service_calls/${ids.job}/cost`)).status, 403, 'costs are for the office');
  // Tom left early: the office adjusts his hours.
  const adj = (await owner.put(`/api/service_calls/${ids.job}/labor`, { technician_id: ids.t2, onsite_hours: 2 })).data;
  assert.equal(adj.crew.find(p => p.name === 'Tom').onsite, 2);
  assert.equal(adj.labor, 4.5 * 40 + 2.5 * 30);
});

test('profit by category, with monitoring income, shop time and overhead kept separate', async () => {
  // A small fire job that loses money.
  const f = (await owner.post('/api/r/service_calls', { customer_id: ids.cust, title: 'Fire panel trouble', call_type: 'service', system_type: 'fire alarm', technician_id: ids.t1, scheduled_start: at(14), duration_hours: 1, labor_hours: 3, labor_rate: 20 })).data;
  db.prepare("UPDATE service_calls SET status = 'completed', completed_at = ? WHERE id = ?").run(at(17), f.id);
  // Monitoring plan for the customer + a monthly invoice this month.
  await owner.post('/api/r/recurring_charges', { customer_id: ids.cust, description: 'Fire monitoring', amount: 60, system_type: 'fire alarm', active: 1 });
  const m = (await owner.post('/api/r/invoices', { customer_id: ids.cust, kind: 'monthly', status: 'sent', issue_date: today })).data;
  await owner.post('/api/r/invoice_items', { invoice_id: m.id, description: 'Monitoring', qty: 1, unit_price: 60, taxable: 0 });
  // Tess clocked 9 h today; 4.5 on the camera job + 3 on the fire job → 1.5 h shop time.
  db.prepare('INSERT INTO time_entries (user_id, technician_id, clock_in, clock_out) VALUES ((SELECT id FROM users WHERE technician_id = ?), ?, ?, ?)').run(ids.t1, ids.t1, at(7), at(16));
  await owner.post('/api/r/expenses', { date: today, category: 'Insurance', description: 'Liability', amount: 500 });
  await owner.post('/api/r/expenses', { date: today, category: 'Fuel', description: 'Fuel card', amount: 90 });
  const r = (await owner.get(`/api/reports/profitability?from=${today}&to=${today}`)).data;
  const cam = r.rows.find(x => x.key === 'camera'), fire = r.rows.find(x => x.key === 'fire alarm');
  assert.equal(cam.jobs, 1); assert.equal(cam.billed, 3200); assert.ok(cam.profit > 0);
  assert.equal(fire.losses, 1, 'the fire job lost money');
  assert.equal(fire.recurring, 60);
  assert.equal(fire.with_recurring, Math.round((fire.profit + 60) * 100) / 100);
  const shop = r.shop.find(s => s.name === 'Tess');
  const fireJob = r.jobs.find(j => j.id === f.id);
  assert.equal(shop.clocked, 9);
  assert.equal(shop.on_jobs, Math.round((4.5 + fireJob.crew[0].hours) * 100) / 100, 'job time includes driving there');
  assert.equal(shop.hours, Math.round((9 - shop.on_jobs) * 100) / 100);
  assert.equal(shop.cost, Math.round(shop.hours * 40 * 100) / 100);
  assert.equal(r.overhead.find(o => o.category === 'Insurance').excluded, null);
  assert.match(r.overhead.find(o => o.category === 'Fuel').excluded, /truck cost/);
  assert.equal(r.totals.overhead, 500, 'fuel is not counted twice');
  assert.equal(r.totals.operating, Math.round((r.totals.job_profit + 60 - r.totals.shop - 500) * 100) / 100);
  const byTech = (await owner.get(`/api/reports/profitability?from=${today}&to=${today}&group=technician`)).data;
  assert.ok(byTech.rows.find(x => x.key === 'Tom' && x.jobs === 1));
  assert.ok(r.jobs.find(j => j.id === f.id).flags.includes('lost money'));
});

test("sales' estimate: equipment at cost, chosen crew and hours, truck, history of similar jobs", async () => {
  const item = db.prepare("SELECT id FROM inventory_items WHERE name = '4K camera'").get();
  const p = (await sales.post('/api/r/proposals', { customer_id: ids.cust, title: '6 cameras', kind: 'proposal', category: 'camera', monthly_amount: 30, term_months: 36 })).data;
  await sales.post('/api/r/proposal_items', { proposal_id: p.id, item_id: item.id, qty: 6 });
  await sales.post('/api/r/proposal_items', { proposal_id: p.id, description: 'Installation labor', qty: 1, unit_price: 900, taxable: 0 });
  const line = db.prepare('SELECT unit_cost FROM proposal_items WHERE proposal_id = ? AND item_id = ?').get(p.id, item.id);
  assert.equal(line.unit_cost, 100, 'inventory cost copied onto the line');
  const e = (await sales.post(`/api/proposals/${p.id}/estimate`, { crew: [ids.t1, ids.t2], hours: 5 })).data;
  assert.equal(e.price, 6 * 250 + 900);
  assert.equal(e.materials, 600);
  assert.equal(e.crew.length, 2);
  assert.equal(e.labor, Math.round((5 + e.drive_hours) * 40 * 100 + (5 + e.drive_hours) * 30 * 100) / 100);
  assert.ok(e.miles > 14, 'round trip from the office');
  assert.equal(e.recurring.over_term, 1080);
  assert.ok(['profitable', 'below target', 'loses money'].includes(e.verdict));
  assert.equal(e.history.jobs, 1, 'one finished camera install to compare with');
  assert.equal((await tess.get(`/api/proposals/${p.id}/estimate`)).status, 403);
  // Saved on the proposal; the install job gets the kind of work and hours when signed.
  await sales.put(`/api/r/proposals/${p.id}`, { est_hours: 5, est_crew: JSON.stringify([ids.t1, ids.t2]) });
  const doc = (await sales.get(`/api/proposals/${p.id}/document`)).data;
  assert.equal(JSON.stringify(doc).includes('est_hours'), false, 'the estimate is not in the customer document');
});

test('gas prices from the EIA weekly average', async () => {
  await owner.put('/api/settings', { gas_price_source: 'eia', eia_api_key: 'demo-key' });
  const r = await owner.post('/api/job-costing/gas-prices');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.latest.price, 3.6);
  const rates = (await owner.get('/api/job-costing/rates')).data;
  assert.equal(rates.gas, 3.6); assert.equal(rates.gas_source, 'U.S. EIA weekly average');
  await owner.put('/api/settings', { gas_price_source: 'manual' });
});

test('past actual numbers from QuickBooks, by month, on the budget lines', async () => {
  assert.equal(guessIncomeLine('Monitoring Income'), 'income:monthly');
  const rows = parsePnl(pnl(2024));
  assert.ok(rows.find(r => r.account === 'Automobile:Fuel' && r.kind === 'expense' && r.amount === 400 && r.month === '2024-03'));
  assert.ok(rows.find(r => r.account === 'Installation Income' && r.amount === 5000));
  assert.equal(rows.filter(r => r.month === '2024-01').length, 4, 'the Total column is ignored');
  assert.equal((await owner.post('/api/qbo/actuals/pull', { from_year: year - 1 })).status, 400, 'needs QuickBooks connected');
  const set = db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  set.run('qbo_realm_id', '1'); set.run('qbo_refresh', encrypt('r')); set.run('qbo_access', encrypt('a')); set.run('qbo_access_expires', String(Date.now() + 3600e3));
  const r = await owner.post('/api/qbo/actuals/pull', { from_year: year - 1 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.months >= 12);
  const b = (await owner.get(`/api/budget?year=${year - 1}`)).data;
  assert.equal(b.qbo_actual['income:monthly'][0], 2000);
  assert.equal(b.qbo_actual['income:installation'][5], 5000);
  assert.equal(b.qbo_actual['expense:Fuel'][11], 400);
  assert.equal(b.qbo_actual['expense:Insurance'][0], 1000);
  const accts = (await owner.get('/api/qbo/actuals/accounts')).data;
  assert.ok(accts.find(a => a.account === 'Installation Income' && a.line === 'income:installation'));
  assert.equal((await owner.put('/api/qbo/actuals/income-map', { account: 'Installation Income', line: 'income:service' })).status, 200);
  assert.equal((await owner.get(`/api/budget?year=${year - 1}`)).data.qbo_actual['income:service'][0], 5000);
  await owner.put('/api/qbo/actuals/income-map', { account: 'Installation Income', line: 'income:installation' });
});

test('projection: where the year is heading, and what is on pace to go over', async () => {
  // Budget insurance low so the projection flags it.
  await owner.put('/api/budget', { year, budget: { 'expense:Insurance': Array(12).fill(100), 'income:installation': Array(12).fill(20000) } });
  const p = (await owner.get(`/api/budget/projection?year=${year}&source=quickbooks`)).data;
  assert.equal(p.lines.length > 4, true);
  assert.equal(p.projected['expense:Insurance'].length, 12);
  assert.ok(p.flags.find(f => f.label === 'Insurance' && f.kind === 'over'), JSON.stringify(p.flags));
  assert.ok(p.flags.find(f => f.label === 'Installations' && f.kind === 'behind'));
  assert.equal(p.mrr, 60, 'monitoring income at today’s monthly total');
});

test("pay rates: only the owner sees them in estimates; only owner/admin/accounting get technicians' hourly cost", async () => {
  const p = db.prepare("SELECT id FROM proposals WHERE title = '6 cameras'").get();
  const bySales = (await sales.post(`/api/proposals/${p.id}/estimate`, { crew: [ids.t1, ids.t2], hours: 5 })).data;
  assert.equal(bySales.show_rates, false);
  assert.ok(bySales.techs.every(t => !('rate' in t)));
  assert.ok(bySales.crew.every(c => !('rate' in c) && !('cost' in c)));
  assert.equal(bySales.avg_rate, undefined);
  assert.ok(bySales.labor > 0, 'the combined labor cost still counts');
  const byOwner = (await owner.post(`/api/proposals/${p.id}/estimate`, { crew: [ids.t1, ids.t2], hours: 5 })).data;
  assert.equal(byOwner.show_rates, true);
  assert.equal(byOwner.crew.find(c => c.name === 'Tess').rate, 40);
  assert.equal(byOwner.labor, bySales.labor);
  assert.equal(byOwner.miles_how.startsWith('estimated'), true, 'no road routing set up: straight line × road factor');
  for (const c of [sales, tess]) {
    const list = (await c.get('/api/r/technicians')).data;
    assert.ok(list.length && list.every(t => !('hourly_cost' in t)), 'hourly cost hidden');
    assert.ok(!('hourly_cost' in (await c.get(`/api/r/technicians/${ids.t1}`)).data));
  }
  assert.equal((await owner.get(`/api/r/technicians/${ids.t1}`)).data.hourly_cost, 40);
});

test('miles by road when routing is on (OSRM), cached', async () => {
  const osrm = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ routes: [{ duration: 900, distance: 12874.75 }] })); });
  await new Promise(r => osrm.listen(0, '127.0.0.1', r));
  process.env.OSRM_BASE = `http://127.0.0.1:${osrm.address().port}`;
  await owner.put('/api/settings', { routing: 'osrm' });
  const p = db.prepare("SELECT id FROM proposals WHERE title = '6 cameras'").get();
  const e = (await sales.post(`/api/proposals/${p.id}/estimate`, { crew: [ids.t1], hours: 4, miles: null })).data;
  assert.equal(e.auto_miles, 16, '8 road miles each way');
  assert.equal(e.drive_hours, 0.5, '15 minutes each way');
  assert.match(e.miles_how, /by road \(OSRM\)/);
  osrm.close();
  const again = (await sales.post(`/api/proposals/${p.id}/estimate`, { crew: [ids.t1], hours: 4, miles: null })).data;
  assert.equal(again.auto_miles, 16, 'served from the cache');
  const typed = (await sales.post(`/api/proposals/${p.id}/estimate`, { crew: [ids.t1], hours: 4, miles: 30 })).data;
  assert.equal(typed.miles, 30); assert.equal(typed.miles_typed, true);
  delete process.env.OSRM_BASE;
  await owner.put('/api/settings', { routing: 'estimate' });
});
