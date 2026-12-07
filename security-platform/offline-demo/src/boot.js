// Demo apps: starts the built-in server (service worker, phone app) before the app's own script,
// and adds one-tap demo sign-ins and "Reset demo data" to the sign-in screens.
// data-mode="server": the Windows demo, where a real local server answers; nothing to start.
(function () {
  const entry = document.currentScript?.dataset.entry;
  const serverMode = document.currentScript?.dataset.mode === 'server';
  const H = { 'X-Requested-With': 'SecureOps' };

  // The web app treats "inside the Covenant phone app" as "connected to a company server" (Change
  // company, app notifications). The demo is neither, so it runs as it would in a browser.
  try {
    const cap = window.Capacitor;
    if (cap) window.Capacitor = Object.create(cap, { isNativePlatform: { value: () => false }, nativePromise: { value: undefined } });
  } catch { /* not in the app */ }

  let splash = null;
  const show = (msg, sub) => {
    if (!splash) {
      splash = document.createElement('div');
      splash.className = 'demo-splash';
      (document.body || document.documentElement).appendChild(splash);
    }
    splash.innerHTML = `<img src="/icons/icon.svg" alt=""><div class="demo-splash-msg"></div><div class="demo-splash-sub"></div>`;
    splash.querySelector('.demo-splash-msg').textContent = msg;
    splash.querySelector('.demo-splash-sub').textContent = sub || '';
  };
  const hide = () => { splash?.remove(); splash = null; };

  async function start() {
    if (serverMode) {
      if (entry) await import(entry);
      watchSignIn();
      return;
    }
    if (!('serviceWorker' in navigator)) { show('This phone’s web view is too old for the offline demo.', 'Update “Android System WebView” or Chrome from the Play Store.'); return; }
    if (!navigator.serviceWorker.controller) {
      show('Starting the demo…');
      await navigator.serviceWorker.register('/sw.js');
      await new Promise(resolve => {
        if (navigator.serviceWorker.controller) return resolve();
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
      });
    }
    const slow = setTimeout(() => show('Preparing the demo company…', 'First launch only: about 10–20 seconds.'), 500);
    for (let i = 0; ; i++) {
      try {
        const r = await fetch('/api/demo/ready', { headers: H });
        if (r.ok) break;
        throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      } catch (e) {
        if (i >= 2) { clearTimeout(slow); show('The demo couldn’t start.', String(e.message || e)); return; }
        await new Promise(r => setTimeout(r, 1000));
      }
    }
    clearTimeout(slow);
    hide();
    if (entry) await import(entry);
    watchSignIn();
  }

  // ---------------------------------------------------------------- one-tap demo sign-in
  const STAFF = [
    ['Owner', 'owner@demo.local', 'Everything: dashboards, money, settings'],
    ['Office admin', 'admin@demo.local', 'Customers, billing, dispatch'],
    ['Sales', 'sales@demo.local', 'Leads, proposals, commissions'],
    ['Accounting', 'accounting@demo.local', 'Invoices, payments, QuickBooks'],
    ['HR', 'hr@demo.local', 'People, time off, timesheets'],
    ['Technician', 'jen@demo.local', 'Jen: today’s jobs, truck stock, clock in'],
  ];
  const PORTAL = [['Customer', 'becker@example.com', 'Tom & Linda Becker: invoices, pay, book service']];

  function panel(form, accounts, portal) {
    if (form.dataset.demo) return;
    form.dataset.demo = '1';
    const box = document.createElement('div');
    box.className = 'demo-accounts';
    box.innerHTML = `<div class="demo-title">Demo · tap to sign in</div><div class="demo-list"></div>
      <div class="demo-foot">${portal ? '<a href="/">Staff app</a>' : '<a href="/portal">Customer portal</a>'} · <a href="#" data-demo-reset>Reset demo data</a></div>`;
    for (const [label, email, what] of accounts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'demo-acct';
      b.innerHTML = '<b></b><span></span>';
      b.querySelector('b').textContent = label;
      b.querySelector('span').textContent = what;
      b.addEventListener('click', () => {
        const f = document.querySelector('[data-login], [data-form]');
        if (!f) return;
        f.querySelector('input[type=email], input[name=email]').value = email;
        f.querySelector('input[type=password]').value = 'demo1234';
        f.requestSubmit();
      });
      box.querySelector('.demo-list').appendChild(b);
    }
    box.querySelector('[data-demo-reset]').addEventListener('click', async e => {
      e.preventDefault();
      if (!confirm('Put the demo company back the way it started? Everything changed in the demo is erased.')) return;
      show('Resetting the demo company…', 'About 10–20 seconds.');
      await fetch('/api/demo/reset', { method: 'POST', headers: H }).catch(() => {});
      location.href = portal ? '/portal' : '/';
    });
    form.closest('.login-card')?.after(box);
  }

  function watchSignIn() {
    const check = () => {
      const staff = document.querySelector('form[data-login]');
      if (staff) panel(staff, STAFF, false);
      const portal = document.querySelector('form[data-form] input[autocomplete=current-password]');
      if (portal) panel(portal.form, PORTAL, true);
    };
    check();
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
  }

  start();
})();
