// Offices & warehouses: each office's people, trucks, customers and open jobs, and what's in stock
// at each place that keeps inventory.
import { html, mount, $, $$, money, num, dataTable, openForm, openModal } from '../ui.js';
import { R, GET } from '../api.js';
import { can, refresh } from '../app.js';
import { openOfficeMove } from './officemove.js';

const KIND_ICON = { office: '🏢', warehouse: '🏭', 'office + warehouse': '🏢🏭' };

export async function render(view) {
  const manage = can.manage();
  const rows = await R.list('offices');
  mount(view, html`
    <div class="page-head"><div><h1>Offices & warehouses</h1><div class="sub">Each office serves its own customers with its own technicians and trucks. Warehouses hold stock (extinguishers, panels, cable…).</div></div>
      <div class="actions">${manage && rows.filter(o => o.active && o.kind !== 'warehouse').length > 1 ? html`<button class="btn" data-officemove>Move customers to an office…</button>` : ''}${manage ? html`<button class="btn primary" data-new>+ Add office or warehouse</button>` : ''}</div></div>
    <div class="card"><div class="card-body flush">${dataTable({
      rows, empty: 'No offices yet.',
      columns: [
        { label: 'Name', render: o => html`<b>${KIND_ICON[o.kind] || '🏢'} ${o.name}</b> ${o.is_main ? html`<span class="badge ok">main office</span>` : ''} ${o.main_stock ? html`<span class="badge">main stockroom</span>` : ''} ${o.active ? '' : html`<span class="badge">inactive</span>`}
          <div class="small muted">${[o.address, o.city, o.state].filter(Boolean).join(', ') || 'No address yet'}${o.lat == null && o.address ? ' · not on the map yet' : ''}</div>` },
        { label: 'Kind', render: o => o.kind },
        { label: 'Technicians', render: o => o.kind === 'warehouse' && !o.tech_count ? '—' : html`<a href="#/technicians">${o.tech_count}</a>`, cls: 'num' },
        { label: 'Trucks', render: o => o.vehicle_count || '—', cls: 'num' },
        { label: 'Customers', render: o => o.customer_count ? html`<a href="#/customers?office_id=${o.id}">${o.customer_count}</a>` : '—', cls: 'num' },
        { label: 'Open jobs', render: o => o.open_jobs ? html`<a href="#/calls?group=open&office_id=${o.id}">${o.open_jobs}</a>` : '—', cls: 'num' },
        { label: 'In stock', render: o => o.keeps_stock ? html`<button class="btn sm ghost" data-stock="${o.id}">${num(o.stock_units)} units${can.billing() ? html` · ${money(o.stock_value)}` : ''}</button>` : html`<span class="muted small">no stock kept</span>`, cls: 'num' },
        ...(manage ? [{ label: '', cls: 'actions-cell', render: o => html`<button class="btn sm ghost" data-edit="${o.id}">Edit</button>` }] : []),
      ] })}</div></div>
    <div class="note small" style="margin-top:14px">
      <b>How it works:</b> pick an office on each customer, technician and truck. New jobs use the customer's office, and drive miles are worked out from it.
      Trucks restock from their office's stock when that office keeps inventory, otherwise from the <b>main stockroom</b>.
      Clocking in at any office or warehouse counts as "at the office". Move stock between places with <a href="#/inventory">Inventory → Transfer</a>.</div>`);
  const open = rec => openForm('offices', { record: rec, onSaved: refresh, onDeleted: refresh, allowDelete: manage });
  $('[data-new]', view)?.addEventListener('click', () => open(undefined));
  $('[data-officemove]', view)?.addEventListener('click', () => openOfficeMove(refresh));
  $$('[data-edit]', view).forEach(b => b.addEventListener('click', () => open(rows.find(o => o.id === Number(b.dataset.edit)))));
  $$('[data-stock]', view).forEach(b => b.addEventListener('click', async () => {
    const o = rows.find(x => x.id === Number(b.dataset.stock));
    const loc = o.main_stock ? 0 : -o.id;
    const stock = (await GET(`/api/stock?location_id=${loc}`)).filter(s => s.qty !== 0);
    openModal({ title: `In stock at ${o.name}`, size: 'wide', body: html`${dataTable({
      rows: stock, empty: 'Nothing in stock here.',
      columns: [{ label: 'Item', render: s => html`<a href="#/inventory/${s.item_id}">${s.name}</a><div class="small muted">${[s.sku, s.category].filter(Boolean).join(' · ')}</div>` },
        { label: 'Qty', render: s => num(s.qty), cls: 'num' },
        ...(can.billing() ? [{ label: 'Value', render: s => money(s.qty * (s.unit_cost || 0)), cls: 'num' }] : [])],
    })}` });
  }));
}
