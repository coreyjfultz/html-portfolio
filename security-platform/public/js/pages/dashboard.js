import { html, mount, $, money, money0, fmtDate, fmtTime, fmtDateTime, badge, typeBadge, relDays, dataTable, loading } from '../ui.js';
import { GET } from '../api.js';
import { state, can } from '../app.js';

export async function render(view) {
  loading(view);
  // Accounts on test matter to the people dispatching and doing the work: owners, administrators
  // (operations admin) and technicians (who only see their own customers' accounts).
  const showTests = can.manage() || can.tech();
  const [d, onTest, alerts] = await Promise.all([GET('/api/dashboard'), showTests ? GET('/api/monitoring-on-test').catch(() => []) : Promise.resolve([]), can.staff() ? GET('/api/alerts').catch(() => []) : Promise.resolve([])]);
  if (d.no_customers) return simpleDashboard(view);
  const { alertRow, wireAlerts } = alerts.length ? await import('./truckstock.js') : {};
  const outToday = can.staff() ? await GET('/api/time-off/out', { from: new Date().toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) }).catch(() => []) : [];
  const res = d.customers.find(c => c.type === 'residential')?.n || 0;
  const com = d.customers.find(c => c.type === 'commercial')?.n || 0;
  const overdueMaint = d.maintenance.filter(m => m.overdue);
  const office = can.billing();
  const hour = new Date().getHours();

  mount(view, html`
    <div class="page-head"><div>
      <h1>Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${state.user.name.split(' ')[0]}</h1>
      <div class="sub">${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div></div>
      <div class="actions">
        <a class="btn" href="#/calls?new=1">+ Service call</a>
        ${can.customers() ? html`<a class="btn" href="#/customers?new=1">+ Customer</a>` : ''}
        ${office && !d.monthlyBilled ? html`<a class="btn primary" href="#/invoices?billing=1">Run monthly billing</a>` : ''}
      </div></div>

    ${testsBanner(onTest)}
    ${d.emergencies ? html`<div class="err-box">🚨 ${d.emergencies} open emergency call${d.emergencies > 1 ? 's' : ''}. <a href="#/calls?priority=emergency">View</a></div>` : ''}

    <div class="card" style="margin-bottom:16px"><div class="card-body" data-clock></div></div>
    <div class="banner warn hidden" style="margin-bottom:16px" data-approvals></div>
    <div class="card hidden" style="margin-bottom:16px" data-mytasks></div>
    ${outToday.length ? html`<div class="banner" style="margin-bottom:16px">🌴 Out today: ${outToday.map((x, i) => html`${i ? ', ' : ''}<b>${x.user_name}</b>${x.all_day ? '' : ` (${x.when.split(' ').slice(-1)[0]})`}`)} · <a href="#/time-off">Time off</a></div>` : ''}
    ${alerts.length ? html`<div class="card" style="margin-bottom:16px"><div class="card-head"><h2>Alerts (${alerts.length})</h2></div><div class="card-body stack" style="gap:8px">${alerts.slice(0, 6).map(a => alertRow(a))}${alerts.length > 6 ? html`<div class="small muted">…and ${alerts.length - 6} more</div>` : ''}</div></div>` : ''}

    <div class="kpis">
      ${office ? html`
        <a class="kpi" href="#/reports"><div class="label">Monthly recurring revenue</div><div class="value">${money0(d.mrr)}</div><div class="hint">${money0(d.mrr * 12)} / year</div></a>
        <a class="kpi" href="#/reports?tab=pnl"><div class="label">Billed this month</div><div class="value">${money0(d.monthRevenue)}</div><div class="hint">${money0(d.monthCollected)} collected · ${money0(d.monthExpenses)} expenses</div></a>
        <a class="kpi ${d.overdueTotal > 0 ? 'alert' : ''}" href="#/invoices?status=overdue"><div class="label">Outstanding / overdue</div><div class="value">${money0(d.arTotal)}</div><div class="hint">${money0(d.overdueTotal)} past due</div></a>` : ''}
      <a class="kpi" href="#/customers"><div class="label">Active customers</div><div class="value">${res + com}</div><div class="hint">${res} residential · ${com} commercial</div></a>
      <a class="kpi" href="#/calls"><div class="label">Open service calls</div><div class="value">${d.openCalls}</div><div class="hint">${d.unassignedCalls} unassigned</div></a>
      <a class="kpi ${overdueMaint.length ? 'alert' : ''}" href="#/maintenance"><div class="label">Maintenance overdue</div><div class="value">${overdueMaint.length}</div><div class="hint">${d.maintenance.length - overdueMaint.length} more due in 30 days</div></a>
    </div>

    ${office && (d.drafts || d.uninvoicedCalls || d.receivingReview) ? html`<div class="note" style="margin-bottom:16px">
      ${d.receivingReview ? html`📥 ${d.receivingReview} supplier invoice${d.receivingReview > 1 ? 's need' : ' needs'} a quick check before stock is added. <a href="#/receiving">Review</a>. ` : ''}
      ${d.drafts ? html`📝 ${d.drafts} draft invoice${d.drafts > 1 ? 's' : ''} waiting to be sent. <a href="#/invoices?status=draft">Review</a>. ` : ''}
      ${d.uninvoicedCalls ? html`🔧 ${d.uninvoicedCalls} completed billable call${d.uninvoicedCalls > 1 ? 's' : ''} not invoiced yet. <a href="#/calls?status=completed&uninvoiced=1">Invoice them</a>.` : ''}
    </div>` : ''}

    <div class="grid g2">
      <div class="card"><div class="card-head"><h2>Today's schedule</h2><a href="#/schedule" class="small">Full schedule →</a></div>
        <div class="card-body flush">${dataTable({
          rows: d.todayCalls, href: c => `#/calls/${c.id}`, empty: 'No calls scheduled today.',
          columns: [
            { label: 'Time', render: c => html`<b>${fmtTime(c.scheduled_start)}</b>`, cls: 'nowrap' },
            { label: 'Customer', render: c => html`${c.customer_id_label}<div class="small muted">${c.title}</div>` },
            { label: 'Tech', render: c => c.technician_id_label ? html`<span class="dot" style="background:${c.technician_color || '#64748b'}"></span> ${c.technician_id_label}` : html`<span class="muted">Unassigned</span>` },
            { label: 'Status', render: c => html`${badge(c.status)} ${c.priority === 'emergency' || c.priority === 'high' ? badge(c.priority) : ''}` },
          ] })}</div></div>

      <div class="card"><div class="card-head"><h2>Maintenance & inspections due</h2><a href="#/maintenance" class="small">All →</a></div>
        <div class="card-body flush">${dataTable({
          rows: d.maintenance.slice(0, 8), empty: 'Nothing due in the next 30 days. 🎉',
          href: m => m.customer_id ? `#/customers/${m.customer_id}?tab=systems` : `#/vehicles/${m.vehicle_id}`,
          columns: [
            { label: 'Due', render: m => html`<b class="${m.overdue ? 'nowrap' : 'nowrap'}" style="${m.overdue ? 'color:var(--bad)' : ''}">${fmtDate(m.due)}</b><div class="small muted">${relDays(m.due)}</div>` },
            { label: 'What', render: m => html`${m.label}<div class="small muted">${m.what}</div>` },
            { label: 'Customer', render: m => m.customer ? html`${m.customer} ${typeBadge(m.customer_type)}` : html`<span class="muted">Fleet</span>` },
          ] })}</div></div>

      ${office ? html`<div class="card"><div class="card-head"><h2>Overdue invoices</h2><a href="#/reports?tab=aging" class="small">Aging report →</a></div>
        <div class="card-body flush">${dataTable({
          rows: d.overdueInvoices, href: i => `#/invoices/${i.id}`, empty: 'No overdue invoices.',
          columns: [
            { label: 'Invoice', render: i => html`#${i.number}` },
            { label: 'Customer', render: i => i.customer_id_label },
            { label: 'Due', render: i => html`${fmtDate(i.due_date)}<div class="small muted">${relDays(i.due_date)}</div>` },
            { label: 'Balance', render: i => money(i.balance), cls: 'num' },
          ] })}</div></div>` : ''}

      <div class="card"><div class="card-head"><h2>Low stock</h2><a href="#/inventory" class="small">Inventory →</a></div>
        <div class="card-body flush">${dataTable({
          rows: d.lowStock, href: i => `#/inventory/${i.id}`, empty: 'All items are above their reorder level.',
          columns: [
            { label: 'Item', render: i => html`${i.name}<div class="small muted">${i.sku || ''}</div>` },
            { label: 'On hand', render: i => html`<b style="color:var(--bad)">${i.total_qty}</b>`, cls: 'num' },
            { label: 'Reorder at', key: 'reorder_level', cls: 'num' },
          ] })}</div></div>
    </div>`);
  if (alerts.length) wireAlerts(view, () => render(view));
  import('./timeclock.js').then(m => m.clockWidget($('[data-clock]', view)));
  import('./tasks.js').then(m => m.myTasksCard($('[data-mytasks]', view)));
  GET('/api/org/me').then(o => { const b = $('[data-approvals]', view); if (b && o.pending_time_off) { b.innerHTML = `🌴 ${o.pending_time_off} time-off request${o.pending_time_off > 1 ? 's' : ''} waiting for your approval. <a href="#/time-off">Review</a>`; b.classList.remove('hidden'); } }).catch(() => {});
}

// For roles without customers or jobs (e.g. HR): greeting, time clock, approvals and tasks.
function simpleDashboard(view) {
  const hour = new Date().getHours();
  mount(view, html`<div class="page-head"><div><h1>Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${state.user.name.split(' ')[0]}</h1>
      <div class="sub">${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div></div>
      <div class="actions"><a class="btn" href="#/time-off">Time off</a><a class="btn" href="#/team">Our team</a></div></div>
    <div class="banner warn hidden" style="margin-bottom:16px" data-approvals></div>
    <div class="card" style="margin-bottom:16px"><div class="card-body" data-clock></div></div>
    <div class="card hidden" style="margin-bottom:16px" data-mytasks></div>`);
  import('./timeclock.js').then(m => m.clockWidget($('[data-clock]', view)));
  import('./tasks.js').then(m => m.myTasksCard($('[data-mytasks]', view)));
  GET('/api/org/me').then(o => { const b = $('[data-approvals]', view); if (b && o.pending_time_off) { b.innerHTML = `🌴 ${o.pending_time_off} time-off request${o.pending_time_off > 1 ? 's' : ''} waiting for your approval. <a href="#/time-off">Review</a>`; b.classList.remove('hidden'); } }).catch(() => {});
}

// One line however many accounts are on test: the count, the next one to come off test, and a link
// to the full list (Monitoring, filtered to "On test").
function testsBanner(onTest) {
  if (!onTest.length) return '';
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const until = a => (String(a.test_until || '').slice(0, 10) === today ? fmtTime(a.test_until) : fmtDateTime(a.test_until));
  const next = onTest[0]; // sorted by when the test ends
  const label = a => `${a.customer}${a.account_number ? ` (${a.account_number})` : ''}`;
  if (onTest.length === 1) {
    return html`<div class="banner warn">🧪 <a href="#/monitoring/${next.id}">${label(next)}</a> is on test until ${until(next)}.</div>`;
  }
  return html`<div class="banner warn">🧪 <b>${onTest.length} accounts on test.</b> Next to come off: <a href="#/monitoring/${next.id}">${label(next)}</a> at ${until(next)}. <a href="#/monitoring?status=on%20test">View all</a></div>`;
}
