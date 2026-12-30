import { html, mount, $, $$, toast, initials, esc, installGlobalHandlers, icon, setCurrentRole } from './ui.js';
import { api, GET, POST } from './api.js';
import { G, ROLE_INFO, applyRoles, isFieldRole, customerAccess } from './schema.js';
import { installDialer } from './dial.js';
import { startChat, stopChat } from './chat-live.js';
import { startApp, appSignOut, inApp, changeCompany } from './native.js';
import { resumeSharing, stopSharing } from './tracking.js';

export const state = { user: null, settings: {}, company: '' };
export const can = {
  // Permission groups (same as the server's, from schema.js).
  manage: () => G.manage.includes(state.user?.role),
  billing: () => G.billing.includes(state.user?.role),
  sales: () => G.sales.includes(state.user?.role),
  customers: () => G.customers.includes(state.user?.role),
  staff: () => G.staff.includes(state.user?.role),
  owner: () => state.user?.role === 'owner',
  tech: () => isFieldRole(state.user?.role),
  hr: () => G.hr.includes(state.user?.role),
  timesheets: () => G.timesheets.includes(state.user?.role),
  people: () => G.people.includes(state.user?.role),
  records: () => G.records.includes(state.user?.role),
  customers_any: () => customerAccess(state.user?.role) !== 'none',
  // Technicians work their assigned jobs; the office creates and schedules them.
  createCalls: () => customerAccess(state.user?.role) !== 'none' && (!isFieldRole(state.user?.role) || state.settings?.techs_create_calls === '1'),
  schedule: () => customerAccess(state.user?.role) !== 'none' && !isFieldRole(state.user?.role),
};

const NAV = [
  { section: null },
  { href: '#/', label: 'Dashboard', ico: 'layout-dashboard' },
  { href: '#/myday', label: 'My Day', ico: 'sun', field: true },
  { href: '#/timeclock', label: 'Time clock', ico: 'clock' },
  { href: '#/tasks', label: 'Tasks', ico: 'list-checks', badge: 'tasks' },
  { href: '#/chat', label: 'Team chat', ico: 'message-circle', badge: 'chat' },
  { section: 'Team' },
  { href: '#/time-off', label: 'Time off', ico: 'tree-palm' },
  { href: '#/team', label: 'Our team', ico: 'network' },
  { href: '#/pay-rates', label: 'Pay rates', ico: 'banknote', roles: [...new Set([...G.people, ...G.billing])] },
  { href: '#/my-pay', label: 'My pay & benefits', ico: 'banknote', when: s => s.addon_pay === '1' },
  { href: '#/library', label: 'Training library', ico: 'graduation-cap' },
  { href: '#/support', label: 'Support contacts', ico: 'life-buoy' },
  { section: 'Customers' },
  { href: '#/customers', label: 'Customers', ico: 'users' , cust: true },
  { href: '#/pipeline', label: 'Pipeline', ico: 'kanban', roles: G.staff },
  { href: '#/subscriptions', label: 'Subscriptions', ico: 'repeat', roles: G.salesOrBilling },
  { href: '#/equipment-search', label: 'Find equipment', ico: 'search', roles: G.staff },
  { href: '#/proposals', label: 'Proposals', ico: 'file-signature', roles: G.salesOrBilling },
  { href: '#/commissions', label: 'Commissions & goals', ico: 'target', roles: G.salesOrBilling },
  { href: '#/monitoring', label: 'Monitoring', ico: 'shield-check' , cust: true },
  { href: '#/maintenance', label: 'Maintenance Due', ico: 'alarm-clock' , cust: true },
  { href: '#/inspections', label: 'Fire inspections', ico: 'clipboard-check' , cust: true },
  { section: 'Field work' },
  { href: '#/calls', label: 'Service Calls', ico: 'wrench' , cust: true },
  { href: '#/jobs-map', label: 'Jobs map', ico: 'map-pin' , cust: true },
  { href: '#/calendar', label: 'Calendar', ico: 'calendar-days' },
  { href: '#/schedule', label: 'Dispatch board', ico: 'calendar-range' , cust: true },
  { href: '#/map', label: 'Live map', ico: 'map', roles: G.manage , cust: true },
  { href: '#/technicians', label: 'Technicians', ico: 'hard-hat' , cust: true },
  { href: '#/ratings', label: 'Customer ratings', ico: 'star', roles: G.manage , cust: true },
  { href: '#/phone', label: 'On-call & phone', ico: 'phone-call' , cust: true },
  { section: 'Billing', roles: G.billing },
  { href: '#/invoices', label: 'Invoices', ico: 'receipt', roles: G.billing },
  { href: '#/payments', label: 'Payments', ico: 'banknote', roles: G.billing },
  { href: '#/statements', label: 'Statements', ico: 'file-text', roles: G.billing },
  { href: '#/expenses', label: 'Expenses', ico: 'credit-card', roles: G.billing },
  { href: '#/money', label: 'Money in & out', ico: 'repeat', roles: G.billing },
  { section: 'Operations' },
  { href: '#/inventory', label: 'Inventory', ico: 'package' , cust: true },
  { href: '#/receiving', label: 'Receiving', ico: 'inbox', roles: G.billing },
  { href: '#/truck-stock', label: 'Truck stock', ico: 'package-check', roles: G.billing },
  { href: '#/tools', label: 'Tools', ico: 'hammer' , cust: true },
  { href: '#/vehicles', label: 'Vehicles', ico: 'truck' , cust: true },
  { href: '#/offices', label: 'Offices & warehouses', ico: 'building-2', roles: G.staff },
  { section: 'Insights', roles: G.billing },
  { href: '#/reports', label: 'Reports', ico: 'layout-grid', roles: G.billing },
  { href: '#/budget', label: 'Budget', ico: 'list-checks', roles: G.billing },
  { href: '#/profit', label: 'Profit by category', ico: 'chart-line', roles: G.billing },
  { href: '#/accounting', label: 'Accounting', ico: 'book-open', roles: G.billing },
  { href: '#/settings', label: 'Settings', ico: 'settings', roles: G.settings },
];

// path pattern -> [module, export]
const ROUTES = [
  [/^$/, 'dashboard'],
  [/^myday$/, 'myday'],
  [/^jobs-map$/, 'jobsmap'],
  [/^timeclock$/, 'timeclock'],
  [/^chat$/, 'chat'],
  [/^chat-records$/, 'chatrecords'],
  [/^time-off$/, 'timeoff'],
  [/^my-pay$/, 'mypay'],
  [/^tasks$/, 'tasks'],
  [/^team$/, 'team'],
  [/^pay-rates$/, 'payrates'],
  [/^subscriptions$/, 'subscriptions'],
  [/^equipment-search$/, 'finder', 'equipment'],
  [/^duplicates$/, 'finder', 'duplicates'],
  [/^library$/, 'library'],
  [/^support$/, 'library', 'support'],
  [/^chat\/(\d+)$/, 'chat'],
  [/^customers$/, 'customers', 'list'],
  [/^pipeline$/, 'pipeline'],
  [/^monitoring$/, 'monitoring', 'list'],
  [/^monitoring\/(\d+)$/, 'monitoring', 'detail'],
  [/^monitoring-stations$/, 'monitoring', 'stations'],
  [/^proposals$/, 'proposals', 'list'],
  [/^proposals\/(\d+)$/, 'proposals', 'detail'],
  [/^customers\/(\d+)$/, 'customers', 'detail'],
  [/^calls$/, 'calls', 'list'],
  [/^calls\/(\d+)$/, 'calls', 'detail'],
  [/^schedule$/, 'schedule'],
  [/^map$/, 'map'],
  [/^calendar$/, 'calendar'],
  [/^maintenance$/, 'maintenance'],
  [/^inspections$/, 'inspections', 'list'],
  [/^inspections\/buildingreports$/, 'buildingreports', 'inbox'],
  [/^inspections\/(\d+)$/, 'inspections', 'detail'],
  [/^invoices$/, 'invoices', 'list'],
  [/^invoices\/(\d+)$/, 'invoices', 'detail'],
  [/^payments$/, 'invoices', 'payments'],
  [/^statements$/, 'billingtools', 'statementsPage'],
  [/^expenses$/, 'expenses'],
  [/^money$/, 'money'],
  [/^budget$/, 'budget'],
  [/^profit$/, 'profit'],
  [/^inventory$/, 'inventory', 'list'],
  [/^inventory\/(\d+)$/, 'inventory', 'detail'],
  [/^receiving$/, 'receiving', 'list'],
  [/^receiving\/(\d+)$/, 'receiving', 'detail'],
  [/^truck-stock$/, 'truckstock', 'overview'],
  [/^tools$/, 'truckstock', 'tools'],
  [/^offices$/, 'offices'],
  [/^vehicles$/, 'vehicles', 'list'],
  [/^vehicles\/(\d+)$/, 'vehicles', 'detail'],
  [/^technicians$/, 'technicians'],
  [/^ratings$/, 'ratings'],
  [/^phone$/, 'phone'],
  [/^reports$/, 'reports'],
  [/^commissions$/, 'commissions'],
  [/^accounting$/, 'accounting'],
  [/^settings$/, 'settings'],
  [/^account$/, 'settings', 'account'],
];

const root = document.getElementById('root');

async function boot() {
  installGlobalHandlers();
  installDialer();
  window.addEventListener('auth-lost', () => { if (state.user) { state.user = null; toast('Your session ended. Please sign in again.', 'error'); boot(); } });
  try {
    const s = await GET('/api/auth/state');
    state.company = s.company;
    state.logo = s.logo;
    state.icon = s.icon;
    if (s.company) document.title = s.company;
    if (s.needsSetup) return renderSetup();
    if (!s.user) return renderLogin();
    state.user = s.user;
    // Custom roles change what each permission group contains; load them before drawing anything.
    const rr = await GET('/api/roles').catch(() => null);
    if (rr) applyRoles(rr.roles.filter(x => !x.builtin));
    setCurrentRole(s.user.role);
    state.settings = await GET('/api/settings');
    renderShell();
  } catch (e) {
    mount(root, html`<div class="login-wrap"><div class="login-card"><h2>Can't connect</h2><p>${e.message}</p><button class="btn primary" data-retry>Retry</button></div></div>`);
    $('[data-retry]').addEventListener('click', () => location.reload());
  }
}

// The company's own logo / icon and name; the Covenant Systems shield until they upload theirs.
function brand(name, { useLogo = false } = {}) {
  if (useLogo && state.logo) return html`<img class="login-logo" src="/api/public/logo?v=${state.logo}" alt="${name || ''}">`;
  const mark = state.icon ? html`<img class="brand-icon" src="/api/public/icon?v=${state.icon}" alt="">` : html`<img src="/icons/icon.svg" alt="">`;
  return html`<div class="brand">${mark}<span>${name || 'Covenant Systems'}</span></div>`;
}

function renderLogin() {
  mount(root, html`<div class="login-wrap"><div class="login-card">
    ${brand(state.company, { useLogo: true })}
    <form data-login>
      <div class="err-box hidden" data-err></div>
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required></div>
      <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
      <button class="btn primary" type="submit">Sign in</button>
    </form>
    ${inApp ? html`<p class="small muted" style="margin:16px 0 0;text-align:center">${location.host} · <a href="#" data-change-company>Change company</a></p>` : ''}</div></div>`);
  $('[data-change-company]')?.addEventListener('click', e => { e.preventDefault(); changeCompany(); });
  const form = $('[data-login]');
  form.email.focus();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await POST('/api/auth/login', { email: form.email.value, password: form.password.value });
      boot();
    } catch (err) { const box = $('[data-err]'); box.textContent = err.message; box.classList.remove('hidden'); }
  });
}

function renderSetup() {
  mount(root, html`<div class="login-wrap"><div class="login-card">
    ${brand('Welcome to Covenant Systems')}
    <p class="muted" style="margin-top:0">Create the owner/admin account to get started.</p>
    <form data-setup>
      <div class="err-box hidden" data-err></div>
      <div class="field"><label for="company_name">Company name</label><input id="company_name" name="company_name" required></div>
      <div class="field"><label for="name">Your name</label><input id="name" name="name" required></div>
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required></div>
      <div class="field"><label for="password">Password (8+ characters)</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
      <button class="btn primary" type="submit">Create account</button>
    </form></div></div>`);
  const form = $('[data-setup]');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await POST('/api/auth/setup', Object.fromEntries(new FormData(form)));
      boot();
    } catch (err) { const box = $('[data-err]'); box.textContent = err.message; box.classList.remove('hidden'); }
  });
}

// Menu sections fold up (remembered per person on this device); the current page's section stays open.
const NAV_KEY = 'so_nav_closed';
const navCollapsed = () => { try { return JSON.parse(localStorage.getItem(NAV_KEY) || '[]'); } catch { return []; } };
const saveCollapsed = list => { try { localStorage.setItem(NAV_KEY, JSON.stringify(list)); } catch { /* private mode */ } };
function navGroups(nav) {
  const groups = [{ section: null, items: [] }];
  for (const n of nav) {
    if (n.section !== undefined) groups.push({ section: n.section, items: [] });
    else groups.at(-1).items.push(n);
  }
  return groups.filter(g => g.items.length);
}
function wireNavGroups() {
  $$('.nav-group [data-toggle]').forEach(b => b.addEventListener('click', () => {
    const g = b.closest('.nav-group');
    const closed = !g.classList.contains('closed');
    g.classList.toggle('closed', closed);
    b.setAttribute('aria-expanded', closed ? 'false' : 'true');
    const list = navCollapsed().filter(x => x !== g.dataset.group);
    saveCollapsed(closed ? [...list, g.dataset.group] : list);
  }));
}

function renderShell() {
  const role = state.user.role;
  const noCust = customerAccess(role) === 'none';
  const nav = NAV.filter(n => (!n.roles || n.roles.includes(role)) && (!n.when || n.when(state.settings || {})) && (!n.field || isFieldRole(role)) && !(n.cust && noCust))
    .filter((n, i, arr) => n.section === undefined || n.section === null || arr.slice(i + 1).find(x => x.section !== undefined || x.href)?.href); // drop empty sections
  mount(root, html`<div class="app">
    <aside class="sidebar">
      ${brand(state.settings.company_name)}
      <nav class="nav">${navGroups(nav).map(g => {
        const links = g.items.map(n => html`<a href="${n.href}" data-nav="${n.href}">${icon(n.ico)}${n.label}${n.badge === 'chat' ? html`<span class="nav-badge" data-chat-badge hidden></span>` : n.badge === 'tasks' ? html`<span class="nav-badge" data-task-badge hidden></span>` : ''}</a>`);
        if (!g.section) return links;
        const closed = navCollapsed().includes(g.section);
        return html`<div class="nav-group ${closed ? 'closed' : ''}" data-group="${g.section}">
          <button type="button" class="section" data-toggle aria-expanded="${closed ? 'false' : 'true'}">${g.section}<span class="chev" aria-hidden="true">›</span></button>
          <div class="nav-items">${links}</div></div>`;
      })}</nav>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="btn ghost menu-btn" data-menu aria-label="Menu">${icon('menu')}</button>
        <div class="search ${noCust ? 'hidden' : ''}"><span class="ico">${icon('search')}</span><input type="search" placeholder="Search customers, phone, invoice #, call #, parts…" data-search aria-label="Search">
          <div class="search-results hidden" data-results></div></div>
        <div class="user-menu">
          <a href="#/chat" class="btn ghost chat-btn" aria-label="Team chat" title="Team chat">${icon('message-circle')}<span class="nav-badge" data-chat-badge hidden></span></a>
          <a href="#/account" class="row" style="color:inherit" title="My account">
            <span class="uname small">${state.user.name}<br><span class="muted">${ROLE_INFO[role]?.label || role}</span></span><span class="avatar">${initials(state.user.name)}</span></a>
          <button class="btn ghost sm signout" data-logout title="Sign out" aria-label="Sign out">${icon('log-out')}<span class="lbl">Sign out</span></button>
        </div>
      </header>
      <main class="view" id="view"></main>
    </div></div>`);
  wireNavGroups();
  $('[data-menu]').addEventListener('click', () => $('.app').classList.toggle('nav-open'));
  $('.app').addEventListener('click', e => { if (e.target.classList.contains('app')) $('.app').classList.remove('nav-open'); });
  $('[data-logout]').addEventListener('click', async () => { stopChat(); await stopSharing(); await appSignOut(); await POST('/api/auth/logout'); state.user = null; location.hash = '#/'; boot(); });
  setupSearch();
  window.onhashchange = route;
  route();
  startChat(state.user);
  startApp();
  resumeSharing();
  import('./call.js').then(m => m.initCalls(state.user)).catch(() => {});
}

function setupSearch() {
  const input = $('[data-search]');
  const box = $('[data-results]');
  let timer, seq = 0, sel = -1;
  const hide = () => { box.classList.add('hidden'); sel = -1; };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) return hide();
    timer = setTimeout(async () => {
      const my = ++seq;
      const rows = await GET('/api/search', { q }).catch(() => []);
      if (my !== seq) return;
      mount(box, rows.length ? html`${rows.map(r => html`<a href="${r.href}"><div class="kind">${r.kind}</div><div>${r.title}</div><div class="small muted">${r.sub}</div></a>`)}`
        : html`<div class="empty">No matches</div>`);
      box.classList.remove('hidden');
    }, 200);
  });
  input.addEventListener('keydown', e => {
    const links = $$('a', box);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = Math.max(0, Math.min(links.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)));
      links.forEach((l, i) => l.classList.toggle('sel', i === sel));
    } else if (e.key === 'Enter' && links.length) {
      location.hash = (links[sel] || links[0]).getAttribute('href'); input.value = ''; hide();
    } else if (e.key === 'Escape') hide();
  });
  box.addEventListener('click', () => { input.value = ''; hide(); });
  document.addEventListener('click', e => { if (!e.target.closest('.search')) hide(); });
}

let routeSeq = 0;
let taskBadgeAt = 0;
async function route() {
  const path = location.hash.replace(/^#\/?/, '').split('?')[0].replace(/\/$/, '');
  const view = $('#view');
  if (!view) return;
  $('.app')?.classList.remove('nav-open');
  const top = '#/' + path.split('/')[0];
  $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === top || (top === '#/' && a.dataset.nav === '#/')));
  // Going to a page in a folded section opens it.
  const activeGroup = $('[data-nav].active')?.closest('.nav-group.closed');
  if (activeGroup) { activeGroup.classList.toggle('closed', false); activeGroup.querySelector('[data-toggle]')?.setAttribute('aria-expanded', 'true'); }
  const match = ROUTES.map(([re, mod, fn]) => [path.match(re), mod, fn]).find(([m]) => m);
  if (!match) { mount(view, html`<div class="empty">Page not found. <a href="#/">Go to dashboard</a></div>`); return; }
  const [m, mod, fn = 'render'] = match;
  const my = ++routeSeq;
  try {
    const page = await import(`./pages/${mod}.js`);
    if (my !== routeSeq) return;
    window.scrollTo(0, 0);
    await page[fn](view, m.slice(1), queryParams());
    if (mod !== 'tasks' && Date.now() - taskBadgeAt > 60e3) { taskBadgeAt = Date.now(); import('./pages/tasks.js').then(t => t.updateTaskBadge()).catch(() => {}); }
  } catch (e) {
    console.error(e);
    mount(view, html`<div class="card"><div class="empty">⚠️ ${e.message}</div></div>`);
  }
}

export function queryParams() {
  const q = location.hash.split('?')[1];
  return Object.fromEntries(new URLSearchParams(q || ''));
}
export function refresh() { route(); }

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
boot();
