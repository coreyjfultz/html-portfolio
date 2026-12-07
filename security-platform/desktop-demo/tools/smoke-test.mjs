// Starts the built demo (.exe on Windows), checks the main things work, then stops it.
//   node tools/smoke-test.mjs dist/Covenant-Demo.exe
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const exe = path.resolve(process.argv[2] || 'dist/Covenant-Demo.exe');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-demo-'));
const env = { ...process.env, COVENANT_DEMO_HOME: home, COVENANT_DEMO_NO_BROWSER: '1' };
const run = () => spawn(exe, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
const H = { 'X-Requested-With': 'SecureOps', 'Content-Type': 'application/json' };
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed = true; };

function start() {
  const p = run();
  let out = '';
  p.stdout.on('data', d => { out += d; process.stdout.write(d); });
  p.stderr.on('data', d => { out += d; process.stderr.write(d); });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`didn't start within 90 s:\n${out}`)), 90e3);
    const tick = setInterval(() => {
      const m = out.match(/Running at\s+(http:\/\/localhost:\d+\/)/);
      if (m) { clearTimeout(t); clearInterval(tick); resolve({ p, base: m[1] }); }
    }, 200);
    p.on('exit', c => { clearTimeout(t); clearInterval(tick); reject(new Error(`exited (${c}):\n${out}`)); });
  });
}

let cookie = '';
async function call(base, method, url, body) {
  const r = await fetch(base + url.replace(/^\//, ''), { method, headers: { ...H, cookie }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  return r;
}

const t0 = Date.now();
let { p, base } = await start();
console.log(`started in ${Date.now() - t0} ms`);
check((await (await fetch(base)).text()).includes('/demo/boot.js'), 'home page has the demo sign-in list');
check((await call(base, 'POST', '/api/auth/login', { email: 'owner@demo.local', password: 'demo1234' })).ok, 'owner signs in');
const customers = await (await call(base, 'GET', '/api/r/customers')).json();
check(Array.isArray(customers) && customers.length >= 5, `demo customers (${customers.length})`);
const pdf = await call(base, 'GET', '/api/proposals/1/pdf');
check(pdf.ok && (pdf.headers.get('content-type') || '').includes('pdf'), 'proposal PDF');
check((await call(base, 'POST', '/api/r/customers', { name: 'Smoke Test Co', phone: '555-0199', type: 'commercial', status: 'active' })).ok, 'add a customer');
check((await call(base, 'GET', '/api/dashboard/layout')).ok, 'dashboard layout');

// Opened a second time: it says it's already running and leaves.
const second = run();
let secondOut = '';
second.stdout.on('data', d => { secondOut += d; });
await new Promise(r => second.on('exit', r));
check(/already running/.test(secondOut), 'second copy opens the running one');

// Stop and start again: the new customer is still there.
p.kill();
await new Promise(r => setTimeout(r, 1500));
({ p, base } = await start());
cookie = '';
await call(base, 'POST', '/api/auth/login', { email: 'owner@demo.local', password: 'demo1234' });
check((await (await call(base, 'GET', '/api/r/customers?q=Smoke')).json()).length === 1, 'data kept after restart');
check((await call(base, 'POST', '/api/demo/reset')).ok, 'reset demo data');
cookie = '';
await call(base, 'POST', '/api/auth/login', { email: 'owner@demo.local', password: 'demo1234' });
check((await (await call(base, 'GET', '/api/r/customers?q=Smoke')).json()).length === 0, 'reset removes changes');
p.kill();
console.log(failed ? '\nSMOKE TEST FAILED' : '\nAll checks passed');
process.exit(failed ? 1 : 0);
