// Customers split by office, and quotes from a chosen office: home offices for people, new
// customers and quotes defaulting to the right office, the quoting office's letterhead and phone,
// the install job run from that office, moving a customer, office filters and lead turns.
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
const { notifyIdle } = await import('../server/notify.js');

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
    let data = null; try { data = await res.json(); } catch { data = null; }
    return { status: res.status, data };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), east = client(), west = client();
const ids = {};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('setup: two offices and a salesperson at each', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Two Office Co' });
  await owner.put('/api/settings', { company_phone: '(317) 555-0100', company_address: '1 Main St, Northtown', proposal_approval: '0' });
  ids.main = db.prepare('SELECT id FROM offices WHERE is_main = 1').get().id;
  await owner.put(`/api/r/offices/${ids.main}`, { name: 'North office', phone: '(317) 555-0100' });
  ids.south = (await owner.post('/api/r/offices', { name: 'South office', kind: 'office', address: '9 River Rd', city: 'Southville', state: 'IN', zip: '47331', phone: '(765) 555-0199', email: 'south@example.com' })).data.id;
  assert.ok(ids.south);
  for (const [c, name, email, office] of [[east, 'Nora North', 'nora@example.com', ids.main], [west, 'Sam South', 'sam@example.com', ids.south]]) {
    assert.equal((await owner.post('/api/users', { name, email, password: 'password123', role: 'sales', office_id: office })).status, 200);
    await c.post('/api/auth/login', { email, password: 'password123' });
  }
  ids.sam = db.prepare("SELECT id FROM users WHERE email = 'sam@example.com'").get().id;
  ids.nora = db.prepare("SELECT id FROM users WHERE email = 'nora@example.com'").get().id;
  const users = (await owner.get('/api/users')).data;
  assert.equal(users.find(u => u.id === ids.sam).office_name, 'South office');
  assert.equal((await west.get('/api/auth/state')).data.user.office_id, ids.south, 'the app knows their home office');
  assert.equal((await owner.post('/api/users', { name: 'X', email: 'x@example.com', password: 'password123', role: 'sales', office_id: 9999 })).status, 400);
});

test('new customers belong to the office of whoever adds them', async () => {
  const s = (await west.post('/api/r/customers', { name: 'River Diner', type: 'commercial', phone: '765-555-0001', status: 'active', stage: 'active' })).data;
  assert.equal(s.office_id, ids.south);
  const o = (await owner.post('/api/r/customers', { name: 'Hilltop Bank', type: 'commercial', phone: '317-555-0002', status: 'active', stage: 'active' })).data;
  assert.equal(o.office_id, ids.main, 'no home office: the main office');
  const picked = (await west.post('/api/r/customers', { name: 'Picked North', type: 'residential', phone: '317-555-0003', status: 'active', stage: 'active', office_id: ids.main })).data;
  assert.equal(picked.office_id, ids.main, 'a picked office wins');
  Object.assign(ids, { diner: s.id, bank: o.id });
  const south = (await owner.get(`/api/r/customers?office_id=${ids.south}`)).data;
  assert.deepEqual(south.map(c => c.name), ['River Diner']);
});

test('quotes default to the customer’s office; another office can be picked', async () => {
  const p = (await owner.post('/api/r/proposals', { customer_id: ids.diner, title: 'Cameras for the diner', kind: 'installation agreement', category: 'camera' })).data;
  assert.equal(p.office_id, ids.south, 'the customer’s office, not the writer’s');
  const q = (await east.post('/api/r/proposals', { customer_id: ids.diner, title: 'Quoted from North', office_id: ids.main })).data;
  assert.equal(q.office_id, ids.main);
  assert.equal((await owner.post('/api/r/proposals', { customer_id: ids.diner, title: 'Bad', office_id: 9999 })).status, 400);
  ids.p = p.id; ids.q = q.id;
  const list = (await owner.get(`/api/r/proposals?office_id=${ids.south}`)).data;
  assert.deepEqual(list.map(x => x.id), [p.id]);
});

test('the quoting office’s name, address and phone are on the document; the main office keeps the old letterhead', async () => {
  const doc = (await owner.get(`/api/proposals/${ids.p}/document`)).data;
  assert.equal(doc.company.name, 'Two Office Co');
  assert.equal(doc.company.office, 'South office');
  assert.equal(doc.company.phone, '(765) 555-0199');
  assert.equal(doc.company.email, 'south@example.com');
  assert.match(doc.company.address, /9 River Rd, Southville, IN 47331/);
  const main = (await owner.get(`/api/proposals/${ids.q}/document`)).data;
  assert.equal(main.company.office, undefined);
  assert.equal(main.company.phone, '(317) 555-0100');
  assert.equal(main.company.address, '1 Main St, Northtown');
});

test('signing: the install job is run from the quoting office', async () => {
  await owner.post('/api/r/proposal_items', { proposal_id: ids.q, description: 'Camera', qty: 2, unit_price: 300 });
  await owner.post('/api/r/proposal_items', { proposal_id: ids.p, description: 'Camera', qty: 4, unit_price: 300 });
  db.prepare("UPDATE customers SET email = 'diner@example.com' WHERE id = ?").run(ids.diner);
  const sent = (await owner.post(`/api/proposals/${ids.p}/send`, {})).data;
  await notifyIdle?.();
  const mail = db.prepare("SELECT body FROM notifications WHERE channel = 'email' AND to_addr = 'diner@example.com' ORDER BY id DESC").get();
  assert.ok(mail, 'the proposal email went out');
  const token = sent.url.split('/').pop();
  const pub = client();
  assert.equal((await pub.post(`/api/public/proposals/${token}/sign`, { name: 'Dee Diner', email: 'diner@example.com', image: PNG, agree: true })).status, 200);
  const job = db.prepare('SELECT office_id FROM service_calls WHERE proposal_id = ?').get(ids.p);
  assert.equal(job.office_id, ids.south);
  // A quote from North for a South customer: North runs the install.
  const t2 = (await owner.post(`/api/proposals/${ids.q}/send`, { email: false })).data.url.split('/').pop();
  assert.equal((await pub.post(`/api/public/proposals/${t2}/sign`, { name: 'Dee Diner', image: PNG, agree: true })).status, 200);
  assert.equal(db.prepare('SELECT office_id FROM service_calls WHERE proposal_id = ?').get(ids.q).office_id, ids.main);
});

test('appointment texts and emails give the job office’s phone number', async () => {
  const { render } = await import('../server/templates.js');
  assert.match(render(db, 'appointment', { office_id: ids.south }).text, /\(765\) 555-0199/);
  assert.match(render(db, 'appointment', {}).text, /\(317\) 555-0100/);
});

test('moving a customer to another office moves their unstarted jobs and draft quotes', async () => {
  const job = (await owner.post('/api/r/service_calls', { customer_id: ids.bank, title: 'Door contact', call_type: 'service' })).data;
  assert.equal(job.office_id, ids.main);
  const done = (await owner.post('/api/r/service_calls', { customer_id: ids.bank, title: 'Old job', call_type: 'service' })).data;
  db.prepare("UPDATE service_calls SET status = 'completed' WHERE id = ?").run(done.id);
  const draft = (await owner.post('/api/r/proposals', { customer_id: ids.bank, title: 'Vault cameras' })).data;
  assert.equal(draft.office_id, ids.main);
  assert.equal((await owner.put(`/api/r/customers/${ids.bank}`, { office_id: ids.south })).status, 200);
  const off = id => db.prepare('SELECT office_id FROM service_calls WHERE id = ?').get(id).office_id;
  assert.equal(off(job.id), ids.south);
  assert.equal(off(done.id), ids.main, 'finished work stays where it was done');
  assert.equal(db.prepare('SELECT office_id FROM proposals WHERE id = ?').get(draft.id).office_id, ids.south);
});

test('leads take turns among the salespeople at that office', async () => {
  await owner.put('/api/settings', { lead_assign: 'round_robin' });
  const lead = office => owner.post('/api/r/customers', { name: `Lead ${Math.random()}`, type: 'residential', phone: '555-0109', stage: 'lead', status: 'prospect', office_id: office });
  for (let i = 0; i < 3; i++) assert.equal((await lead(ids.south)).data.salesperson_id, ids.sam);
  for (let i = 0; i < 2; i++) assert.equal((await lead(ids.main)).data.salesperson_id, ids.nora);
  await owner.put('/api/settings', { lead_assign: 'manual' });
});

test('bulk move by city or ZIP: areas, preview, then move with their open work', async () => {
  const mk = async (name, extra) => (await owner.post('/api/r/customers', { name, type: 'residential', phone: '555-0110', status: 'active', stage: 'active', office_id: ids.main, ...extra })).data.id;
  const a = await mk('Ames Home', { city: 'Cambridge City', zip: '47327' });                                      // billing address only
  const b = await mk('Bell Shop', { city: 'Indianapolis', zip: '46201', service_address: '5 Main', service_city: 'cambridge city.', service_zip: '47327-1234' }); // service address wins
  const c = await mk('Cole Farm', { city: 'Cambridge City', zip: '47327', service_address: '9 Pike', service_city: 'Indianapolis', service_zip: '46202' }); // billing ignored
  const d = await mk('Dunn Rentals', { city: 'Indianapolis', zip: '46203' });
  await owner.post('/api/r/locations', { customer_id: d, name: 'Richmond duplex', city: 'Richmond', zip: '47374' });            // a site matches
  const e = await mk('Eck Old', { city: 'Richmond', zip: '47374' });
  db.prepare("UPDATE customers SET status = 'inactive' WHERE id = ?").run(e);
  const job = (await owner.post('/api/r/service_calls', { customer_id: a, title: 'Keypad', call_type: 'service' })).data;
  const quote = (await owner.post('/api/r/proposals', { customer_id: a, title: 'Doorbell' })).data;

  const areas = (await owner.get(`/api/customers/office-areas?from_office_id=${ids.main}`)).data;
  assert.ok(areas.cities.find(x => x.city.toLowerCase().startsWith('cambridge city')).n >= 2);
  assert.ok(areas.zips.some(z => z.zip === '47374'));
  assert.equal((await west.get('/api/customers/office-areas')).status, 403, 'owners and admins only');

  assert.equal((await owner.post('/api/customers/office-move/preview', { office_id: ids.south })).status, 400, 'needs a city or ZIP');
  const byCity = (await owner.post('/api/customers/office-move/preview', { office_id: ids.south, cities: 'Cambridge City' })).data;
  assert.deepEqual(byCity.rows.map(r => r.name).sort(), ['Ames Home', 'Bell Shop']);
  const byZip = (await owner.post('/api/customers/office-move/preview', { office_id: ids.south, zips: '473' })).data;
  assert.deepEqual(byZip.rows.map(r => r.name).sort(), ['Ames Home', 'Bell Shop', 'Dunn Rentals'], 'a 3-digit prefix; inactive left out; a site counts');
  const dunn = byZip.rows.find(r => r.name === 'Dunn Rentals');
  assert.ok(dunn.partly && /Site: Richmond duplex/.test(dunn.matched), 'flagged: other places are elsewhere');
  const withInactive = (await owner.post('/api/customers/office-move/preview', { office_id: ids.south, zips: '47374', include_inactive: true })).data;
  assert.ok(withInactive.rows.some(r => r.name === 'Eck Old'));

  assert.equal((await owner.post('/api/customers/office-move', { office_id: ids.south, ids: [] })).status, 400);
  const moved = (await owner.post('/api/customers/office-move', { office_id: ids.south, ids: byCity.rows.map(r => r.id) })).data;
  assert.deepEqual([moved.moved, moved.jobs, moved.quotes, moved.office], [2, 1, 1, 'South office']);
  const off = (t, id) => db.prepare(`SELECT office_id FROM ${t} WHERE id = ?`).get(id).office_id;
  assert.equal(off('customers', a), ids.south);
  assert.equal(off('customers', b), ids.south);
  assert.equal(off('customers', c), ids.main);
  assert.equal(off('service_calls', job.id), ids.south);
  assert.equal(off('proposals', quote.id), ids.south);
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'move to office' AND detail LIKE '2 customers to South office%'").get());
  // Already there: not offered again.
  assert.equal((await owner.post('/api/customers/office-move/preview', { office_id: ids.south, cities: 'Cambridge City' })).data.count, 0);
});
