// Customer → Communications: emails, texts (with delivery reports and replies) and calls.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-comms-'));
process.env.DATA_DIR = tmp;
const sent = [];
const twilio = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => { sent.push(Object.fromEntries(new URLSearchParams(body))); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ sid: `SM${sent.length}` })); });
});
await new Promise(r => twilio.listen(0, '127.0.0.1', r));
Object.assign(process.env, { SMTP_HOST: 'json', MAIL_FROM: 'office@test.example', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM: '+15550001111', TWILIO_API_BASE: `http://127.0.0.1:${twilio.address().port}` });
const { openDb } = await import('../server/db.js');
const { createServer } = await import('../server/server.js');

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  server = createServer(db);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); twilio.close(); for (const k of ['SMTP_HOST', 'MAIL_FROM', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'TWILIO_API_BASE']) delete process.env[k]; fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body, { form = false, csrf = true } = {}) => {
    const headers = { cookie, ...(csrf ? { 'X-Requested-With': 'SecureOps' } : {}) };
    let payload;
    if (body !== undefined) { headers['Content-Type'] = form ? 'application/x-www-form-urlencoded' : 'application/json'; payload = form ? new URLSearchParams(body).toString() : JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers, body: payload });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return { get: u => call('GET', u), post: (u, b = {}, o) => call('POST', u, b, o), put: (u, b = {}) => call('PUT', u, b) };
}
const owner = client(), tech = client(), twilioHook = client();
const ids = {};
let token;

test('setup', async () => {
  await owner.post('/api/auth/setup', { name: 'Olivia Owner', email: 'owner@example.com', password: 'password123', company_name: 'Talk Co' });
  await owner.put('/api/settings', { public_url: 'https://app.talkco.example', company_email: 'office@talkco.example' });
  const t = (await owner.post('/api/r/technicians', { name: 'Ted' })).data.id;
  await owner.post('/api/users', { name: 'Ted', email: 'ted@example.com', password: 'password123', role: 'technician', technician_id: t });
  await tech.post('/api/auth/login', { email: 'ted@example.com', password: 'password123' });
  ids.cust = (await owner.post('/api/r/customers', { phone: '555-0100', name: 'Tony Farley', type: 'residential', phone: '(765) 200-8008', email: 'tony@example.com' })).data.id;
  token = db.prepare("SELECT value FROM settings WHERE key = 'sms_token'").get().value;
  assert.ok(token && token.length > 16);
  const s = (await owner.get('/api/settings')).data;
  assert.equal(s.sms_inbound_url, `https://app.talkco.example/api/inbound/sms/${token}`);
});

test('the office texts and emails the customer; each shows with who sent it', async () => {
  let r = await owner.post(`/api/customers/${ids.cust}/message`, { channel: 'sms', body: 'Your tech is on the way.' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(sent.at(-1).To, '+17652008008');
  assert.equal(sent.at(-1).StatusCallback, `https://app.talkco.example/api/inbound/sms-status/${token}`, 'Twilio is asked for delivery reports');
  r = await owner.post(`/api/customers/${ids.cust}/message`, { channel: 'email', subject: 'Your quote', body: 'Attached is your quote.' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const list = (await owner.get(`/api/customers/${ids.cust}/communications`)).data;
  assert.ok(list.find(m => m.subject === 'Your Talk Co customer portal'), 'the portal invite is there too');
  assert.equal(list.filter(m => m.sent_by === 'Olivia Owner').length, 2);
  assert.ok(list.find(m => m.kind === 'sms' && m.status === 'sent' && m.sent_by === 'Olivia Owner' && m.body === 'Your tech is on the way.'));
  assert.ok(list.find(m => m.kind === 'email' && m.subject === 'Your quote' && m.to === 'tony@example.com'));
  assert.equal((await tech.get(`/api/customers/${ids.cust}/communications`)).status, 403, 'technicians do not see this');
});

test('messages the app sends about the customer are linked; ones to staff are not', async () => {
  const inv = (await owner.post('/api/r/invoices', { customer_id: ids.cust, kind: 'service', status: 'draft' })).data;
  await owner.post('/api/r/invoice_items', { invoice_id: inv.id, description: 'Service', qty: 1, unit_price: 100 });
  const { sendEmail } = await import('../server/notify.js');
  await sendEmail(db, { to: 'tony@example.com', subject: 'Invoice #1', text: 'Your invoice', related: { type: 'invoice', id: inv.id } });
  await sendEmail(db, { to: 'office@talkco.example', subject: 'Paid: invoice #1', text: 'Tony paid', related: { type: 'invoice', id: inv.id } });
  await sendEmail(db, { to: 'owner@example.com', subject: 'FYI', text: 'internal', related: { type: 'invoice', id: inv.id } });
  const list = (await owner.get(`/api/customers/${ids.cust}/communications?kind=email`)).data;
  assert.ok(list.find(m => m.subject === 'Invoice #1' && m.related?.type === 'invoice'));
  assert.ok(!list.find(m => m.subject === 'Paid: invoice #1' || m.subject === 'FYI'), 'internal emails stay off the customer');
});

test('Twilio delivery reports: delivered, or not delivered with the reason in plain words', async () => {
  const first = db.prepare("SELECT provider_id FROM notifications WHERE channel = 'sms' ORDER BY id LIMIT 1").get().provider_id;
  assert.equal((await twilioHook.post('/api/inbound/sms-status/wrong-token', { MessageSid: first, MessageStatus: 'delivered' }, { form: true, csrf: false })).status, 404);
  await twilioHook.post(`/api/inbound/sms-status/${token}`, { MessageSid: first, MessageStatus: 'delivered' }, { form: true, csrf: false });
  let m = (await owner.get(`/api/customers/${ids.cust}/communications?kind=sms`)).data[0];
  assert.equal(m.status, 'delivered');
  await owner.post(`/api/customers/${ids.cust}/message`, { channel: 'sms', body: 'Second' });
  const sid = db.prepare("SELECT provider_id FROM notifications WHERE channel = 'sms' ORDER BY id DESC LIMIT 1").get().provider_id;
  await twilioHook.post(`/api/inbound/sms-status/${token}`, { MessageSid: sid, MessageStatus: 'undelivered', ErrorCode: '30005' }, { form: true, csrf: false });
  m = (await owner.get(`/api/customers/${ids.cust}/communications?kind=sms`)).data[0];
  assert.equal(m.status, 'failed');
  assert.equal(m.error, 'Unknown phone number');
});

test('a customer texting back shows on their page and alerts the office', async () => {
  const r = await twilioHook.post(`/api/inbound/sms/${token}`, { From: '+17652008008', To: '+15550001111', Body: 'Thanks! See you at 2', MessageSid: 'SMin1' }, { form: true, csrf: false });
  assert.equal(r.status, 200);
  assert.match(r.data, /<Response><\/Response>/);
  const m = (await owner.get(`/api/customers/${ids.cust}/communications`)).data.find(x => x.direction === 'in');
  assert.equal(m.body, 'Thanks! See you at 2');
  assert.equal(m.status, 'received');
  await new Promise(res => setTimeout(res, 100));
  assert.ok(db.prepare("SELECT 1 FROM alerts WHERE kind = 'customer_text' AND title LIKE 'Text from Tony Farley%'").get());
  // STOP and other keywords are saved but don't alert.
  await twilioHook.post(`/api/inbound/sms/${token}`, { From: '+17652008008', Body: 'STOP' }, { form: true, csrf: false });
  await new Promise(res => setTimeout(res, 100));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM alerts WHERE kind = 'customer_text'").get().n, 1);
});

test('phone calls with the customer are in the same timeline', async () => {
  db.prepare("INSERT INTO phone_calls (direction, from_number, to_number, customer_id, status, answered_by, duration, created_at) VALUES ('inbound', '+17652008008', '+15550001111', ?, 'answered', 'Ted', 125, datetime('now','localtime','+1 minute'))").run(ids.cust);
  const list = (await owner.get(`/api/customers/${ids.cust}/communications`)).data;
  assert.equal(list[0].kind, 'call');
  assert.equal(list[0].direction, 'in');
  assert.equal(list[0].answered_by, 'Ted');
  assert.equal((await owner.get(`/api/customers/${ids.cust}/communications?kind=call`)).data.length, 1);
});
