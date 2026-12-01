// Find equipment: which customers have a brand, model or service (Alarm.com, Alula, a panel model…).
// Duplicate customers: possible duplicates by name, phone, email or address, with merge.
import { html, mount, $, $$, money, fmtDate, typeBadge, badge, dataTable, loading, toast, confirmDialog } from '../ui.js';
import { GET, POST } from '../api.js';
import { downloadCsv } from './commissions.js';

const TAB = { alarm_systems: 'systems', camera_systems: 'systems', fire_systems: 'systems', installed_equipment: 'systems', monitoring_accounts: 'monitoring', recurring_charges: 'billing' };

export async function equipment(view, _, query) {
  let q = query.q || '';
  mount(view, html`
    <div class="page-head"><div><h1>Find equipment</h1><div class="sub">Which customers have a brand, model or service: alarm panels, communicators (Alarm.com, Alula, Total Connect…), cameras, fire panels, installed parts and subscriptions</div></div></div>
    <form class="filters" data-form><input type="search" name="q" placeholder="e.g. Alarm.com, Alula, Vista 20P, Hikvision" value="${q}" style="min-width:320px" autofocus><button class="btn primary">Search</button>
      <button class="btn" type="button" data-csv disabled>Export CSV</button></form>
    <div data-out></div>`);
  const out = $('[data-out]', view);
  let last = [];
  const run = async () => {
    if (q.trim().length < 2) { mount(out, html`<p class="muted">Type at least two letters.</p>`); return; }
    loading(out);
    const rows = await GET('/api/equipment-search', { q });
    last = rows;
    $('[data-csv]', view).disabled = !rows.length;
    const customers = new Set(rows.map(r => r.customer_id));
    mount(out, html`<div class="note small" style="margin-bottom:10px"><b>${customers.size}</b> customer${customers.size === 1 ? '' : 's'} · ${rows.length} match${rows.length === 1 ? '' : 'es'} for “${q}”</div>
      <div class="card"><div class="card-body flush">${dataTable({
        rows, empty: 'Nothing found. Check the spelling, or try part of the name.', href: r => `#/customers/${r.customer_id}?tab=${TAB[r.table] || 'systems'}`,
        columns: [
          { label: 'Customer', render: r => html`<b>${r.customer}</b> ${typeBadge(r.customer_type)} ${r.customer_status !== 'active' ? badge(r.customer_status) : ''}${r.phone ? html`<div class="small muted">${r.phone}</div>` : ''}` },
          { label: 'Where', render: r => html`${r.kind}${r.site ? html`<div class="small muted">${r.site}</div>` : ''}` },
          { label: 'Found in', render: r => html`${r.hits.map(h => html`<div class="small"><span class="muted">${h.field}:</span> ${h.value}</div>`)}` },
        ] })}</div></div>`);
  };
  $('[data-form]', view).addEventListener('submit', e => { e.preventDefault(); q = new FormData(e.target).get('q'); history.replaceState(null, '', `#/equipment-search?q=${encodeURIComponent(q)}`); run(); });
  $('[data-csv]', view).addEventListener('click', () => downloadCsv(`equipment-${q.replace(/\W+/g, '-')}.csv`, [['Customer', 'Type', 'Status', 'Phone', 'Where', 'Site', 'Found in'], ...last.map(r => [r.customer, r.customer_type, r.customer_status, r.phone || '', r.kind, r.site || '', r.hits.map(h => `${h.field}: ${h.value}`).join('; ')])]));
  if (q) await run();
}

export async function duplicates(view) {
  mount(view, html`
    <div class="crumbs"><a href="#/customers">Customers</a> /</div>
    <div class="page-head"><div><h1>Possible duplicate customers</h1><div class="sub">Same name, email, phone or address. Merge them into one, or mark them as different people.</div></div></div>
    <div data-out></div>`);
  const out = $('[data-out]', view);
  const load = async () => {
    loading(out);
    const groups = await GET('/api/customers/duplicates');
    if (!groups.length) { mount(out, html`<div class="note">✓ No likely duplicates found.</div>`); return; }
    mount(out, html`<p class="small muted">${groups.length} group${groups.length === 1 ? '' : 's'}. Merging moves everything (jobs, invoices, payments, systems, subscriptions, notes, portal login) onto the customer you keep and fills in anything it was missing. It can’t be undone.</p>
      ${groups.map((g, gi) => html`<div class="card" style="margin-bottom:12px"><div class="card-head"><div><h2>${g.customers[0].name}${g.customers.length > 2 ? ` + ${g.customers.length - 1} more` : ''}</h2>
          <div class="small muted">Same ${g.reasons.join(', ')}</div></div><button class="btn sm ghost" data-notdupe="${gi}">Not duplicates</button></div>
        <div class="card-body flush">${dataTable({
          rows: g.customers,
          columns: [
            { label: 'Customer', render: c => html`<a href="#/customers/${c.id}"><b>${c.name}</b></a> ${typeBadge(c.type)} ${c.status !== 'active' ? badge(c.status) : ''}<div class="small muted">#${c.id} · added ${fmtDate(String(c.created_at || '').slice(0, 10))}</div>` },
            { label: 'Contact', render: c => html`<div class="small">${c.phone || ''}${c.alt_phone ? ` / ${c.alt_phone}` : ''}</div><div class="small muted">${c.email || ''}</div>` },
            { label: 'Address', render: c => html`<span class="small">${[c.billing_address, c.city, c.zip].filter(Boolean).join(', ')}</span>` },
            { label: 'History', render: c => html`<span class="small">${c.invoices} invoices · ${c.jobs} jobs · ${c.subscriptions} subscriptions</span>` },
            { label: '', cls: 'actions-cell', render: c => html`<button class="btn sm primary" data-keep="${gi}:${c.id}">Keep this one</button>` },
          ] })}</div></div>`)}`);
    $$('[data-keep]', out).forEach(b => b.addEventListener('click', async () => {
      const [gi, keepId] = b.dataset.keep.split(':').map(Number);
      const g = groups[gi];
      const keep = g.customers.find(c => c.id === keepId);
      const others = g.customers.filter(c => c.id !== keepId);
      if (!(await confirmDialog(html`Merge ${others.map(o => html`<b>${o.name}</b> (#${o.id})`)} into <b>${keep.name}</b> (#${keep.id})? Their jobs, invoices, payments, systems and subscriptions move to it, and the duplicate is deleted. This can’t be undone.`, { okLabel: 'Merge', danger: true }))) return;
      try {
        const notes = [];
        for (const o of others) { const r = await POST('/api/customers/merge', { keep_id: keepId, merge_id: o.id }); notes.push(...(r.notes || [])); }
        toast(`Merged into ${keep.name}${notes.length ? ` — ${notes.join(' ')}` : ''}`);
        load();
      } catch (e) { toast(e.message, 'error'); }
    }));
    $$('[data-notdupe]', out).forEach(b => b.addEventListener('click', async () => {
      await POST('/api/customers/not-duplicates', { ids: groups[Number(b.dataset.notdupe)].customers.map(c => c.id) });
      toast('Got it — they won’t be suggested again'); load();
    }));
  };
  await load();
}

export async function productSales(box, itemId) {
  const d = await GET(`/api/inventory/${itemId}/sales`);
  mount(box, html`<div class="card-head"><div><h2>Where it was sold</h2><div class="small muted">${d.totals.qty} sold on ${d.invoices.length} invoice line${d.invoices.length === 1 ? '' : 's'} · ${money(d.totals.amount)} · ${d.totals.customers} customer${d.totals.customers === 1 ? '' : 's'}</div></div>
      ${d.invoices.length ? html`<button class="btn sm" data-csv>Export CSV</button>` : ''}</div>
    <div class="card-body flush">${dataTable({
      rows: d.invoices, empty: 'Not on any invoice yet.', href: r => `#/invoices/${r.invoice_id}`,
      columns: [
        { label: 'Date', render: r => fmtDate(r.issue_date), cls: 'nowrap' },
        { label: 'Invoice', render: r => html`#${r.number} ${r.status !== 'paid' ? badge(r.status) : ''}` },
        { label: 'Customer', render: r => r.customer },
        { label: 'Line', render: r => html`<span class="small">${r.description}</span>${r.linked ? '' : html` <span class="small muted" title="Matched by name/SKU (older line)">≈</span>`}` },
        { label: 'Qty', render: r => r.qty, cls: 'num' },
        { label: 'Amount', render: r => money(r.amount), cls: 'num' },
      ] })}</div>
    ${d.proposals.length || d.jobs.length ? html`<div class="card-body small">
      ${d.proposals.length ? html`<div><b>On proposals:</b> ${d.proposals.slice(0, 12).map((p, i) => html`${i ? ', ' : ''}<a href="#/proposals/${p.proposal_id}">P-${p.number}</a> (${p.customer}, ${p.status})`)}${d.proposals.length > 12 ? '…' : ''}</div>` : ''}
      ${d.jobs.length ? html`<div style="margin-top:6px"><b>Used on jobs:</b> ${d.jobs.slice(0, 12).map((j, i) => html`${i ? ', ' : ''}<a href="#/calls/${j.service_call_id}">SC-${j.number}</a> (${j.customer})`)}${d.jobs.length > 12 ? '…' : ''}</div>` : ''}</div>` : ''}`);
  $('[data-csv]', box)?.addEventListener('click', () => downloadCsv(`sold-${d.item.sku || d.item.id}.csv`, [['Date', 'Invoice', 'Customer', 'Line', 'Qty', 'Unit price', 'Amount', 'Status'], ...d.invoices.map(r => [r.issue_date, r.number, r.customer, r.description, r.qty, r.unit_price, r.amount, r.status])]));
}
