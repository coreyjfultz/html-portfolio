// Money in & out: invoices and expenses together, with where each expense came from.
import { html, raw, mount, $, $$, money, fmtDate, badge, loading, todayStr } from '../ui.js';
import { GET, R } from '../api.js';

const SOURCE = { invoice: ['Invoice', 'info'], manual: ['Entered here', ''], 'supplier invoice': ['Supplier invoice', 'good'], quickbooks: ['QuickBooks', 'warn'] };

export async function render(view, _, query = {}) {
  const t = todayStr();
  const f = { from: query.from || `${t.slice(0, 7)}-01`, to: query.to || t, type: query.type || 'all', source: query.source || '' };
  loading(view);
  const d = await GET('/api/ledger', f);
  const go = patch => location.replace(`#/money?${new URLSearchParams(Object.entries({ ...f, ...patch }).filter(([, v]) => v && v !== 'all'))}`);
  mount(view, html`
    <div class="page-head"><div><h1>Money in & out</h1><div class="sub">Invoices and expenses together: entered here, received supplier invoices, and QuickBooks</div></div>
      <div class="actions"><a class="btn" href="#/budget">Budget</a><a class="btn" href="#/expenses">Expenses</a></div></div>
    <div class="filters">
      <label class="small">From <input type="date" data-from value="${f.from}"></label>
      <label class="small">To <input type="date" data-to value="${f.to}"></label>
      <div class="seg" data-type>${[['all', 'All'], ['in', 'Money in'], ['out', 'Money out']].map(([v, l]) => html`<button data-v="${v}" class="${f.type === v ? 'on' : ''}">${l}</button>`)}</div>
      ${f.type !== 'in' ? html`<select data-source aria-label="Where expenses came from"><option value="">Every expense</option>
        ${['manual', 'supplier invoice', 'quickbooks'].map(s => html`<option value="${s}" ${f.source === s ? raw('selected') : ''}>${SOURCE[s][0]}</option>`)}</select>` : ''}
    </div>
    <div class="grid g3" style="margin-bottom:16px">
      <div class="card"><div class="card-body"><div class="small muted">Money in (invoiced)</div><div class="stat" style="color:var(--good)">${money(d.totals.in)}</div></div></div>
      <div class="card"><div class="card-body"><div class="small muted">Money out (expenses)</div><div class="stat" style="color:var(--bad)">${money(d.totals.out)}</div></div></div>
      <div class="card"><div class="card-body"><div class="small muted">Difference</div><div class="stat">${money(d.totals.net)}</div></div></div></div>
    <div class="card"><div class="card-body flush"><div class="table-wrap"><table class="t responsive ledger">
      <thead><tr><th>Date</th><th>Who</th><th>What</th><th>Category</th><th>From</th><th class="num">In</th><th class="num">Out</th></tr></thead>
      <tbody>${d.rows.length ? d.rows.map(r => html`<tr class="${r.type}" data-row="${r.type}-${r.id}">
        <td data-label="Date">${fmtDate(r.date)}</td>
        <td data-label="Who">${r.party || '—'}</td>
        <td data-label="What"><a href="${r.link}">${r.what}</a>
          ${r.type === 'in' && r.balance > 0.005 ? html`<div class="small muted">${money(r.balance)} still owed</div>` : ''}
          ${r.purchase_invoice_id && r.line_count ? html`<div><button class="btn sm ghost" data-lines="${r.purchase_invoice_id}" data-for="${r.type}-${r.id}">▸ ${r.line_count} item${r.line_count === 1 ? '' : 's'} received</button></div>` : ''}</td>
        <td data-label="Category">${r.category}${r.qbo_account ? html`<div class="small muted">QuickBooks: ${r.qbo_account}</div>` : ''}</td>
        <td data-label="From">${badge(SOURCE[r.source][0], SOURCE[r.source][1])}${r.in_quickbooks && r.source !== 'quickbooks' ? html` <span class="small muted" title="Also entered in QuickBooks; counted once">✓ in QuickBooks</span>` : ''}</td>
        <td class="num" data-label="In">${r.type === 'in' ? money(r.amount) : ''}</td>
        <td class="num" data-label="Out">${r.type === 'out' ? money(r.amount) : ''}</td></tr>`)
      : html`<tr><td colspan="7"><div class="empty">Nothing in this range.</div></td></tr>`}</tbody>
      ${d.rows.length ? html`<tfoot><tr><td colspan="5">${d.rows.length} items</td><td class="num">${money(d.totals.in)}</td><td class="num">${money(d.totals.out)}</td></tr></tfoot>` : ''}
    </table></div></div></div>`);
  $('[data-from]', view).addEventListener('change', e => go({ from: e.target.value }));
  $('[data-to]', view).addEventListener('change', e => go({ to: e.target.value }));
  $$('[data-type] button', view).forEach(b => b.addEventListener('click', () => go({ type: b.dataset.v, source: b.dataset.v === 'in' ? '' : f.source })));
  $('[data-source]', view)?.addEventListener('change', e => go({ source: e.target.value }));
  // A supplier invoice opens to show the items that were received into stock.
  $$('[data-lines]', view).forEach(b => b.addEventListener('click', async () => {
    const tr = $(`[data-row="${b.dataset.for}"]`, view);
    const open = tr.nextElementSibling?.classList.contains('ledger-lines');
    if (open) { tr.nextElementSibling.remove(); b.textContent = b.textContent.replace('▾', '▸'); return; }
    const lines = (await R.list('purchase_invoice_lines', { purchase_invoice_id: b.dataset.lines })).filter(l => l.match !== 'skip');
    const row = document.createElement('tr');
    row.className = 'ledger-lines';
    mount(row, html`<td colspan="7"><table class="t" style="margin:4px 0 8px"><thead><tr><th>Part #</th><th>Item</th><th class="num">Qty</th><th class="num">Unit cost</th><th class="num">Total</th></tr></thead>
      <tbody>${lines.map(l => html`<tr><td class="mono small">${l.line_sku || ''}</td><td>${l.item_id ? html`<a href="#/inventory/${l.item_id}">${l.item_id_label || l.description}</a>` : l.description}</td>
        <td class="num">${l.qty}</td><td class="num">${money(l.unit_cost)}</td><td class="num">${money(l.qty * (l.unit_cost || 0))}</td></tr>`)}</tbody></table></td>`);
    tr.after(row);
    b.textContent = b.textContent.replace('▸', '▾');
  }));
}
