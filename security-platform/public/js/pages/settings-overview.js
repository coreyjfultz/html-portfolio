// Settings overview: every setting in one searchable place, grouped the way the office thinks
// about them. Items marked "coming" aren't built yet.
import { html, mount, $, $$, money, toast, dataTable, confirmDialog } from '../ui.js';
import { GET, POST } from '../api.js';
import { G } from '../schema.js';
import { state } from '../app.js';

const S = t => `#/settings?tab=${t}`;
// [title, description, link or null (coming), who: group name]
const GROUPS = [
  ['Company', [
    ['Company details', 'Name, address, phone, license #, logo and icon', S('company'), 'manage'],
    ['Offices & warehouses', 'Each office’s address, customers, trucks and stock; separate warehouses', '#/offices', 'manage'],
    ['Users & logins', 'Who can sign in, their role and office', S('users'), 'people'],
    ['Roles & permissions', 'What each role can see and do; custom roles', S('roles'), 'manage'],
    ['Dashboards', 'Which cards each role starts with', S('dashboard'), 'manage'],
  ]],
  ['Billing & payments', [
    ['Invoices & tax', 'Numbering, tax rate, payment terms, invoice footer', S('company'), 'manage'],
    ['Merchant services (cards & bank)', 'Stripe: online payments, saved cards and bank accounts, autopay', S('payments'), 'manage'],
    ['QuickBooks', 'Connect QuickBooks Online, sync customers, invoices, payments and expenses', '#/accounting', 'billing'],
    ['Automatic billing & autopay', 'Create, send and collect recurring invoices every day; autopay with retries', S('billing'), 'manage'],
    ['Raise monthly prices (RMR updating)', 'Increase recurring charges by % or $, with a preview first', S('rmr'), 'manage'],
    ['Budget', 'Monthly budget by category', '#/budget', 'billing'],
    ['Statements & auto statements', 'Account statements by email or mail; automatic monthly statements', S('payments'), 'manage'],
    ['Credit memos & write-offs', 'Credit reasons, write-off reasons, use credits automatically', S('payments'), 'manage'],
    ['Late fees & past-due reminders', 'Fee amount, grace period, how often; reminder days by email and text', S('payments'), 'manage'],
    ['Bulk payment-token import', 'Move saved cards from another processor', null],
    ['Dealer billing', 'Billing other dealers for monitoring', null],
  ]],
  ['Sales & deals', [
    ['Proposals & agreements', 'Default terms, how long proposals are valid, numbering', S('company'), 'manage'],
    ['Commissions', 'Each salesperson’s rates and when commission is earned', '#/commissions?tab=plans', 'manage'],
    ['Sales goals (base)', 'Monthly sales, new monthly revenue and deal targets, with alerts', '#/commissions?tab=plans', 'manage'],
    ['eSign', 'Built in: customers sign online or in person; signed PDF emailed', '#/proposals', 'sales'],
  ]],
  ['Monitoring', [
    ['Central stations', 'Your monitoring centers and how accounts connect', '#/monitoring-stations', 'manage'],
    ['Monitoring accounts', 'Every monitored account, zones and call lists', '#/monitoring', 'staff'],
  ]],
  ['Messages', [
    ['Email & text templates', 'The wording of every email and text customers get', S('messages'), 'manage'],
    ['Saved replies', 'Ready-made texts and emails for the office', S('messages'), 'manage'],
    ['When messages are sent', 'Appointment confirmations, on my way, technician calendar invites; email & texting setup', S('notifications'), 'manage'],
    ['Phone numbers & on-call', 'Company number, call routing, voicemail, on-call schedule', S('phone'), 'manage'],
    ['Google reviews', 'Ask happy customers for a Google review after the survey', S('field'), 'manage'],
    ['Team chat', 'Messages between the team', '#/chat', 'all'],
  ]],
  ['Field work', [
    ['Online booking (optional)', 'Off: customers request service with a preferred time. On: they can also pick an open slot', S('billing'), 'manage'],
    ['Work orders & job rules', 'Required photos, parts, signatures; what technicians can do', S('field'), 'manage'],
    ['Calendars', 'Outlook / Gmail calendar feeds and invites', S('calendars'), 'manage'],
    ['Tracking & maps', 'GPS, phone location while on the clock, address lookup', S('tracking'), 'manage'],
    ['BuildingReports', 'Inspection reports from BuildingReports filed automatically; two-way building sync', S('buildingreports'), 'manage'],
    ['Receiving & purchasing', 'Supplier invoices by email, receiving into stock', S('receiving'), 'manage'],
    ['Purchase orders', 'Ordering from suppliers before the invoice arrives', null],
    ['Site vendors', 'Vendor and manufacturer support contacts', '#/support', 'all'],
  ]],
  ['People', [
    ['Time & attendance', 'Clock in/out rules, office areas, timesheets', S('hr'), 'hr'],
    ['Time off & holidays', 'Balances, accrual, company holidays', S('hr'), 'hr'],
    ['Help assistant', 'The optional AI helper and training library', S('assistant'), 'manage'],
  ]],
  ['Data', [
    ['Backup', 'Automatic backups, off-site copies, restore', S('data'), 'manage'],
    ['Activity log', 'Who changed what, and when', S('audit'), 'manage'],
    ['Import from WorkHorse', 'Customers, sites, subscriptions, products, jobs, deals and payment history from WorkHorse CSV exports', S('import'), 'manage'],
    ['Deleted items', 'Recover customers and records that were deleted', null],
  ]],
];

export async function overviewPane(pane) {
  const role = state.user.role;
  const may = who => !who || who === 'all' || (G[who] || []).includes(role);
  mount(pane, html`
    <div class="filters"><input type="search" placeholder="Find a setting…" data-find aria-label="Find a setting" style="max-width:360px"></div>
    <div class="set-groups">${GROUPS.map(([g, items]) => {
      const shown = items.filter(([, , link, who]) => !link || may(who));
      return shown.length ? html`<div class="card" data-group><div class="card-head"><h2>${g}</h2></div><div class="card-body flush"><ul class="set-list">${shown.map(([t, d, link]) => html`<li data-name="${`${t} ${d}`.toLowerCase()}">
        ${link ? html`<a href="${link}"><b>${t}</b><span class="small muted">${d}</span></a>` : html`<div class="soon"><b>${t} <span class="badge">coming</span></b><span class="small muted">${d}</span></div>`}</li>`)}</ul></div></div>` : '';
    })}</div>`);
  $('[data-find]', pane).addEventListener('input', e => {
    const q = e.target.value.toLowerCase().trim();
    $$('.set-list li', pane).forEach(li => { li.hidden = q && !li.dataset.name.includes(q); });
    $$('[data-group]', pane).forEach(c => { c.hidden = !$$('li', c).some(li => !li.hidden); });
  });
}

// ------------------------------------------------------------------ RMR updating
export async function rmrPane(pane) {
  const offices = (await GET('/api/r/offices?active=1').catch(() => [])).filter(o => o.kind !== 'warehouse');
  mount(pane, html`
    <div class="note" style="margin-bottom:14px">Raise recurring charges (monitoring, service plans…) for many customers at once. Pick who it applies to and how much, press <b>Preview</b> to see every change, untick anyone to leave out, then <b>Apply</b>. New amounts are used from the next bill. Recorded in the activity log.</div>
    <div class="card"><div class="card-body"><form class="form-grid" data-rmr>
      <div class="field"><label>Raise by %</label><input name="percent" type="number" step="0.1" placeholder="e.g. 5"></div>
      <div class="field"><label>and/or add $</label><input name="amount" type="number" step="0.01" placeholder="e.g. 2.00"></div>
      <div class="field"><label>or set the price to $</label><input name="set_to" type="number" step="0.01"></div>
      <div class="field"><label>Round to</label><select name="round"><option value="cent">The cent</option><option value="99">.99</option><option value="dollar">Whole dollar (up)</option></select></div>
      <div class="field"><label>System</label><select name="system_type"><option value="">Any</option>${['alarm', 'camera', 'fire alarm', 'sprinkler', 'extinguisher', 'access control', 'other'].map(t => html`<option>${t}</option>`)}</select></div>
      <div class="field"><label>Billed</label><select name="frequency"><option value="">Any</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="semiannual">Every 6 months</option><option value="annual">Yearly</option></select></div>
      <div class="field"><label>Customers</label><select name="customer_type"><option value="">All</option><option value="residential">Residential</option><option value="commercial">Commercial</option></select></div>
      ${offices.length > 1 ? html`<div class="field"><label>Office</label><select name="office_id"><option value="">All</option>${offices.map(o => html`<option value="${o.id}">${o.name}</option>`)}</select></div>` : ''}
      <div class="field"><label>Only charges under $</label><input name="below" type="number" step="0.01" placeholder="any amount"></div>
      <div class="field"><label>Description contains</label><input type="text" name="match" placeholder="e.g. monitoring"></div>
      <div class="field full"><label>Note for the log</label><input type="text" name="note" placeholder="e.g. 2027 price increase"></div>
    </form><div class="row" style="margin-top:12px"><button class="btn" data-preview>Preview</button></div></div></div>
    <div data-result style="margin-top:16px"></div>`);
  const form = $('[data-rmr]', pane);
  const body = () => Object.fromEntries(new FormData(form));
  $('[data-preview]', pane).addEventListener('click', async () => {
    try {
      const d = await POST('/api/rmr/preview', body());
      const res = $('[data-result]', pane);
      mount(res, html`<div class="kpis"><div class="kpi"><div class="label">Charges changing</div><div class="value">${d.rows.length}</div></div>
          <div class="kpi"><div class="label">Now</div><div class="value">${money(d.before)}</div></div><div class="kpi"><div class="label">After</div><div class="value">${money(d.after)}</div><div class="hint">+${money(d.after - d.before)} per billing cycle</div></div></div>
        <div class="card"><div class="card-body flush">${dataTable({ rows: d.rows, empty: 'No charges match.',
          columns: [{ label: html`<input type="checkbox" checked data-all aria-label="All">`, render: r => html`<input type="checkbox" checked data-id="${r.id}" aria-label="Include">` },
            { label: 'Customer', render: r => html`<a href="#/customers/${r.customer_id}?tab=billing">${r.customer}</a>` }, { label: 'Charge', render: r => r.description },
            { label: 'Billed', render: r => r.frequency }, { label: 'Now', render: r => money(r.amount), cls: 'num' }, { label: 'New', render: r => html`<b>${money(r.new_amount)}</b>`, cls: 'num' }] })}</div></div>
        ${d.rows.length ? html`<div class="row" style="margin-top:12px"><button class="btn primary" data-apply>Apply to the ticked charges</button></div>` : ''}`);
      $('[data-all]', res)?.addEventListener('change', e => $$('[data-id]', res).forEach(x => { x.checked = e.target.checked; }));
      $('[data-apply]', res)?.addEventListener('click', async () => {
        const ids = $$('[data-id]:checked', res).map(x => Number(x.dataset.id));
        if (!ids.length) return toast('Nothing ticked', 'error');
        if (!await confirmDialog(`Change ${ids.length} recurring charge${ids.length === 1 ? '' : 's'}?`, { okLabel: 'Apply' })) return;
        const r = await POST('/api/rmr/apply', { ...body(), ids });
        toast(`${r.updated} charges updated`); mount(res, html`<div class="note">✅ ${r.updated} charges updated: ${money(r.before)} → ${money(r.after)} per cycle.</div>`);
      });
    } catch (e) { toast(e.message, 'error'); }
  });
}
