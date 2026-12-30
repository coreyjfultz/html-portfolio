import { html, raw, mount, $, $$, dataTable, toast, confirmDialog, todayStr, addDays, loading } from '../ui.js';
import { GET, POST, PUT } from '../api.js';
import { refresh } from '../app.js';
import { RESOURCES } from '../schema.js';

const CATS = RESOURCES.expenses.fields.find(f => f.name === 'category').options;

const FORMATS = [
  ['qbo-invoices', 'QuickBooks Online — invoices (CSV)', 'In QuickBooks Online: + New → Invoice list → Import invoices, then upload this file.'],
  ['iif', 'QuickBooks Desktop — invoices (IIF)', 'In QuickBooks Desktop: File → Utilities → Import → IIF Files.'],
  ['xero-invoices', 'Xero — sales invoices (CSV)', 'In Xero: Business → Invoices → Import. Set the income account code below.'],
  ['generic-invoices', 'Any software (FreshBooks, Wave, Zoho, Sage, Excel) — invoice lines (CSV)', 'One row per invoice line with totals; works with any import tool or spreadsheet.'],
  ['payments', 'Payments received (CSV)', 'Every payment with date, customer, invoice, method and reference.'],
];

export async function render(view, _, query) {
  loading(view);
  const st = await GET('/api/qbo/status');
  const items = st.connected ? await GET('/api/qbo/items').catch(e => ({ error: e.message })) : [];
  const accounts = st.connected ? await GET('/api/qbo/accounts').catch(() => []) : [];
  const monthStart = todayStr().slice(0, 8) + '01';
  mount(view, html`
    <div class="page-head"><div><h1>Accounting & QuickBooks</h1><div class="sub">Send invoices and payments to your accounting software</div></div></div>
    ${query.qbo === 'connected' ? html`<div class="banner good">✅ QuickBooks connected${st.company ? ` to ${st.company}` : ''}.</div>` : ''}
    ${query.qbo_error ? html`<div class="err-box">${query.qbo_error}</div>` : ''}
    <div class="grid g2">
      <div class="card"><div class="card-head"><div><h2>QuickBooks Online</h2><div class="small muted">Two-way-safe: invoices, customers and payments are created/updated in QuickBooks</div></div>
        ${st.connected ? html`<span class="badge good">Connected</span>` : html`<span class="badge warn">Not connected</span>`}</div>
        <div class="card-body">
        ${st.connected ? html`
          <dl class="dl small"><dt>Company</dt><dd>${st.company || '—'} <span class="muted">(${st.env})</span></dd>
            <dt>Last sync</dt><dd>${st.last_sync ? new Date(st.last_sync).toLocaleString() : 'never'}</dd>
            <dt>Synced</dt><dd>${st.synced.invoice || 0} invoices · ${st.synced.payment || 0} payments · ${st.synced.customer || 0} customers</dd></dl>
          <form class="stack" data-map style="gap:12px;margin-top:14px">
            ${items.error ? html`<div class="err-box">${items.error}</div>` : html`
            <div class="field"><label for="it">Post sales to this QuickBooks product/service</label><select id="it" name="qbo_item_id"><option value="">Choose…</option>${items.map(i => html`<option value="${i.id}" ${i.id === st.item_id ? raw('selected') : ''}>${i.name} (${i.type})</option>`)}</select></div>
            <div class="field"><label for="tx">Post sales tax to</label><select id="tx" name="qbo_tax_item_id"><option value="">Same as above</option>${items.map(i => html`<option value="${i.id}" ${i.id === st.tax_item_id ? raw('selected') : ''}>${i.name}</option>`)}</select>
              <span class="help">Tax calculated here is sent as its own line so totals match exactly. Ask your accountant which item to use.</span></div>
            <div class="field"><label for="bd">Post write-offs (bad debt) to</label><select id="bd" name="qbo_bad_debt_item_id"><option value="">Same as sales</option>${items.map(i => html`<option value="${i.id}" ${i.id === st.bad_debt_item_id ? raw('selected') : ''}>${i.name}</option>`)}</select>
              <span class="help">Write-offs go to QuickBooks as credit memos on this item; credits always use the sales item. Many accountants use a “Bad debt” item tied to a bad-debt expense account.</span></div>`}
            <label class="row"><input type="checkbox" name="qbo_auto_sync" ${st.auto_sync ? raw('checked') : ''}> Real-time sync: send invoices, payments and customers to QuickBooks within seconds of every change</label>
            <div class="field"><label for="ba">Post approved supplier bills to this account</label><select id="ba" name="qbo_bill_account"><option value="">Choose…</option>${accounts.map(a => html`<option value="${a.id}" ${a.id === st.bill_account ? raw('selected') : ''}>${a.name} (${a.type})</option>`)}</select>
              <span class="help">Supplier invoices approved under Receiving go to QuickBooks as bills here, to pay with QuickBooks bill pay. Usually Cost of Goods Sold or Job Materials.</span></div>
            <label class="row"><input type="checkbox" name="qbo_sync_drafts" ${st.sync_drafts ? raw('checked') : ''}> Send draft invoices too, as soon as they're created (deleting a draft here deletes it there)</label>
            <div class="row"><button class="btn primary">Save</button><button type="button" class="btn" data-sync>Sync now</button><button type="button" class="btn ghost danger" data-disc>Disconnect</button></div></form>`
        : html`
          <ol class="small" style="padding-left:18px;margin-top:0">
            <li>Sign in at <b>developer.intuit.com</b> with the company's QuickBooks login → <i>Create an app</i> → QuickBooks Online and Payments (Accounting scope).</li>
            <li>Under <i>Keys & OAuth</i>, add this <b>Redirect URI</b>: <span class="mono" style="word-break:break-all">${st.redirect_uri}</span></li>
            <li>Copy the <b>Client ID</b> and <b>Client Secret</b> below, save, then click <b>Connect to QuickBooks</b>.</li></ol>
          <form class="stack" data-app style="gap:12px">
            <div class="field"><label for="cid">Client ID</label><input id="cid" type="text" name="qbo_client_id" value="${st.client_id || ''}" autocomplete="off"></div>
            <div class="field"><label for="cs">Client Secret</label><input id="cs" type="password" name="qbo_client_secret" placeholder="${st.has_app ? 'Saved — leave blank to keep' : ''}" autocomplete="off"></div>
            <div class="field"><label for="env">Environment</label><select id="env" name="qbo_environment"><option value="sandbox" ${st.env !== 'production' ? raw('selected') : ''}>Sandbox (testing)</option><option value="production" ${st.env === 'production' ? raw('selected') : ''}>Production (real books)</option></select></div>
            <div class="row"><button class="btn">Save</button><button type="button" class="btn primary" data-connect ${st.has_app ? '' : raw('disabled')}>Connect to QuickBooks</button></div></form>`}
        </div></div>

      <div class="card"><div class="card-head"><div><h2>Export for other software</h2><div class="small muted">QuickBooks Desktop, Xero, FreshBooks, Wave, Sage, spreadsheets</div></div></div>
        <div class="card-body"><form class="stack" data-exp style="gap:12px">
          <div class="field"><label for="fmt">Format</label><select id="fmt" name="format">${FORMATS.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select><span class="help" data-help>${FORMATS[0][2]}</span></div>
          <div class="form-grid"><div class="field"><label for="ef">From</label><input id="ef" type="date" name="from" value="${addDays(monthStart, -1).slice(0, 8) + '01'}"></div>
            <div class="field"><label for="et">To</label><input id="et" type="date" name="to" value="${todayStr()}"></div></div>
          <details class="small"><summary>Account names (optional)</summary><div class="form-grid" style="margin-top:8px">
            <div class="field"><label for="ia">Income account (IIF) / code (Xero)</label><input id="ia" type="text" data-acct="export_income_account" placeholder="Sales / 200"></div>
            <div class="field"><label for="ta">Sales tax account (IIF)</label><input id="ta" type="text" data-acct="export_tax_account" placeholder="Sales Tax Payable"></div></div></details>
          <div><button class="btn primary">Download</button></div></form></div></div>
    </div>
    ${st.connected ? html`<div class="card" style="margin-top:16px" data-dupes><div class="card-head"><div><h2>Duplicate check</h2>
        <div class="small muted">Before customers and invoices go to QuickBooks: who will be linked to an existing QuickBooks customer, who needs a person to decide, and whether invoice numbers could clash</div></div>
        <button class="btn" data-dupecheck>Run the check</button></div><div class="card-body small muted" data-dupeout>Nothing is ever posted twice: a customer already in QuickBooks (same name) is linked, one that only matches by email or phone waits for you, and an invoice number QuickBooks already uses is stopped.</div></div>` : ''}
    ${st.connected ? html`<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Expenses from QuickBooks</h2>
        <div class="small muted">Purchases (card, check, cash) and bills come in as expenses every hour, for profit, the budget and Money in & out</div></div>
        ${st.expenses.on ? html`<span class="badge good">On</span>` : html`<span class="badge">Off</span>`}</div>
      <div class="card-body">
        <form class="row" data-qx style="flex-wrap:wrap;gap:12px;align-items:flex-end">
          <label class="row"><input type="checkbox" name="qbo_import_expenses" ${st.expenses.on ? raw('checked') : ''}> Bring in expenses from QuickBooks</label>
          <div class="field" style="margin:0"><label for="qxf">Starting from</label><input id="qxf" type="date" name="qbo_expenses_from" value="${st.expenses.from}"></div>
          <button class="btn">Save</button><button type="button" class="btn primary" data-qx-now>Import now</button></form>
        <p class="small muted">${st.expenses.last ? `Last import ${new Date(st.expenses.last).toLocaleString()}` : 'Not imported yet'} · ${st.expenses.count} from QuickBooks · ${st.expenses.linked} matched to expenses already here (received supplier invoices, receipts), so they're counted once.
          Amounts, dates and vendors are changed in QuickBooks; here you can change the category, vehicle, technician, job and notes.</p>
        <div data-qx-map></div></div></div>
      <div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Past numbers from QuickBooks</h2>
        <div class="small muted">Profit & loss by month, for the Budget (actual numbers, projections, “start from last year”)</div></div></div>
        <div class="card-body"><form class="row" data-qh style="flex-wrap:wrap;gap:12px;align-items:flex-end">
          <div class="field" style="margin:0"><label for="qhy">From January of</label><select id="qhy" name="from_year">${[0, 1, 2, 3, 4, 5].map(n => { const y = new Date().getFullYear() - n; return html`<option ${n === 2 ? raw('selected') : ''}>${y}</option>`; })}</select></div>
          <button class="btn primary">Pull from QuickBooks</button></form>
          <div data-qh-map style="margin-top:10px"></div></div></div>` : ''}
    ${st.errors.length ? html`<div class="card" style="margin-top:16px"><div class="card-head"><h2>Sync problems</h2><span class="small muted">Fix the cause, then “Sync now” retries them</span></div><div class="card-body flush">${dataTable({
      rows: st.errors, href: e => e.entity === 'invoice' ? `#/invoices/${e.local_id}` : '',
      columns: [{ label: 'Record', render: e => `${e.entity} ${e.local_id}` }, { label: 'Problem', key: 'error' }, { label: 'When', key: 'synced_at' }] })}</div></div>` : ''}`);

  $('[data-dupecheck]', view)?.addEventListener('click', () => dupeCheck($('[data-dupeout]', view)));
  $('[data-app]', view)?.addEventListener('submit', async e => {
    e.preventDefault();
    await PUT('/api/qbo/settings', Object.fromEntries(new FormData(e.target)));
    toast('Saved'); refresh();
  });
  $('[data-connect]', view)?.addEventListener('click', async () => { try { location.href = (await POST('/api/qbo/connect')).url; } catch (e) { toast(e.message, 'error'); } });
  $('[data-map]', view)?.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    await PUT('/api/qbo/settings', { qbo_item_id: f.qbo_item_id?.value, qbo_tax_item_id: f.qbo_tax_item_id?.value, qbo_bad_debt_item_id: f.qbo_bad_debt_item_id?.value, qbo_auto_sync: f.qbo_auto_sync.checked, qbo_sync_drafts: f.qbo_sync_drafts.checked, qbo_bill_account: f.qbo_bill_account?.value });
    toast('Saved');
  });
  $('[data-sync]', view)?.addEventListener('click', async e => {
    e.target.disabled = true;
    try { const r = await POST('/api/qbo/sync'); toast(`Synced ${r.invoices} invoices and ${r.payments} payments${r.errors.length ? ` — ${r.errors.length} problem(s)` : ''}`, r.errors.length ? 'error' : ''); refresh(); }
    catch (x) { toast(x.message, 'error'); e.target.disabled = false; }
  });
  $('[data-disc]', view)?.addEventListener('click', async () => {
    if (!(await confirmDialog('Disconnect QuickBooks? Nothing already sent is deleted; new changes stop syncing.', { okLabel: 'Disconnect', danger: true }))) return;
    await POST('/api/qbo/disconnect'); toast('Disconnected'); refresh();
  });
  $('[data-qx]', view)?.addEventListener('submit', async e => {
    e.preventDefault();
    try { await PUT('/api/qbo/settings', { qbo_import_expenses: e.target.qbo_import_expenses.checked, qbo_expenses_from: e.target.qbo_expenses_from.value }); toast('Saved'); refresh(); }
    catch (x) { toast(x.message, 'error'); }
  });
  $('[data-qx-now]', view)?.addEventListener('click', async e => {
    e.target.disabled = true; e.target.textContent = 'Importing…';
    try { const r = await POST('/api/qbo/expenses/import'); toast(`${r.added} new, ${r.linked} matched, ${r.updated} updated${r.removed ? `, ${r.removed} removed` : ''}`); refresh(); }
    catch (x) { toast(x.message, 'error'); e.target.disabled = false; e.target.textContent = 'Import now'; }
  });
  const qmap = $('[data-qx-map]', view);
  if (qmap) {
    const accts = await GET('/api/qbo/expense-accounts').catch(() => []);
    if (accts.length) mount(qmap, html`<h3 style="margin:14px 0 6px">Which category each QuickBooks account goes to</h3>
      ${dataTable({ rows: accts, columns: [
        { label: 'QuickBooks account', key: 'account' },
        { label: 'Expenses', render: a => `${a.n} · $${Number(a.total).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, cls: 'num' },
        { label: 'Category here', render: a => html`<select data-acct-cat="${a.account}" aria-label="Category for ${a.account}">${CATS.map(c => html`<option ${c === a.category ? raw('selected') : ''}>${c}</option>`)}</select>${a.chosen ? '' : html` <span class="small muted">(guessed)</span>`}` },
      ] })}`);
    $$('[data-acct-cat]', qmap).forEach(sel => sel.addEventListener('change', async () => {
      try { const r = await PUT('/api/qbo/expense-accounts', { account: sel.dataset.acctCat, category: sel.value }); toast(`${r.updated} expense${r.updated === 1 ? '' : 's'} moved to ${sel.value}`); }
      catch (x) { toast(x.message, 'error'); }
    }));
  }
  $('[data-qh]', view)?.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Pulling…';
    try { const r = await POST('/api/qbo/actuals/pull', { from_year: Number(e.target.from_year.value) }); toast(`${r.months} months, ${r.accounts} accounts pulled`); refresh(); }
    catch (x) { toast(x.message, 'error'); btn.disabled = false; btn.textContent = 'Pull from QuickBooks'; }
  });
  const qh = $('[data-qh-map]', view);
  if (qh) {
    const accts = await GET('/api/qbo/actuals/accounts').catch(() => []);
    const INCOME = [['income:monthly', 'Recurring (monitoring & plans)'], ['income:installation', 'Installations'], ['income:service', 'Service & repair'], ['income:other', 'Other income']];
    if (accts.length) mount(qh, html`<p class="small muted" style="margin-top:0">${accts[0].first ? `Pulled ${accts.reduce((a, x) => (x.first < a ? x.first : a), accts[0].first)} to ${accts.reduce((a, x) => (x.last > a ? x.last : a), accts[0].last)}.` : ''} Which budget line each account counts toward:</p>
      ${dataTable({ rows: accts, columns: [
        { label: 'QuickBooks account', render: a => html`${a.account} <span class="small muted">${a.kind}</span>` },
        { label: 'Total', render: a => `$${Number(a.total).toLocaleString('en-US', { maximumFractionDigits: 0 })}`, cls: 'num' },
        { label: 'Budget line', render: a => a.kind === 'income'
          ? html`<select data-inc="${a.account}">${INCOME.map(([k, l]) => html`<option value="${k}" ${k === a.line ? raw('selected') : ''}>${l}</option>`)}</select>`
          : html`<select data-exp="${a.account}">${CATS.map(c => html`<option ${`expense:${c}` === a.line ? raw('selected') : ''}>${c}</option>`)}</select>` },
      ] })}`);
    $$('[data-inc]', qh).forEach(s => s.addEventListener('change', async () => { try { await PUT('/api/qbo/actuals/income-map', { account: s.dataset.inc, line: s.value }); toast('Saved'); } catch (x) { toast(x.message, 'error'); } }));
    $$('[data-exp]', qh).forEach(s => s.addEventListener('change', async () => { try { await PUT('/api/qbo/expense-accounts', { account: s.dataset.exp, category: s.value }); toast('Saved'); } catch (x) { toast(x.message, 'error'); } }));
  }
  const fmt = $('#fmt', view);
  fmt.addEventListener('change', () => { $('[data-help]', view).textContent = FORMATS.find(f => f[0] === fmt.value)[2]; });
  const s = await GET('/api/settings');
  $$('[data-acct]', view).forEach(i => { i.value = s[i.dataset.acct] || ''; });
  $('[data-exp]', view).addEventListener('submit', async e => {
    e.preventDefault();
    const acct = Object.fromEntries($$('[data-acct]', view).map(i => [i.dataset.acct, i.value]));
    await PUT('/api/qbo/settings', acct).catch(() => {});
    const q = new URLSearchParams(Object.fromEntries(new FormData(e.target)));
    location.href = `/api/accounting/export?${q}`;
  });
}

async function dupeCheck(out) {
  loading(out);
  let d;
  try { d = await GET('/api/qbo/duplicate-check'); } catch (e) { mount(out, html`<div class="err-box">${e.message}</div>`); return; }
  const n = d.invoice_numbers;
  mount(out, html`<div class="kpis" style="margin-bottom:12px">
      <div class="kpi"><div class="label">Already linked</div><div class="value">${d.customers.linked}</div></div>
      <div class="kpi"><div class="label">Will link to an existing one</div><div class="value">${d.customers.will_link}</div><div class="hint">same name in QuickBooks</div></div>
      <div class="kpi"><div class="label">New in QuickBooks</div><div class="value">${d.customers.will_create}</div></div>
      <div class="kpi ${d.customers.to_review.length ? 'alert' : ''}"><div class="label">Need you to decide</div><div class="value">${d.customers.to_review.length}</div></div></div>
    <div class="${n.safe ? 'note' : 'banner warn'}" style="margin-bottom:12px">${n.safe ? html`✓ Invoice numbers are safe: the next one here is <b>${n.next}</b>, QuickBooks’ highest is ${n.qbo_highest || 'none'}.`
      : html`⚠ The next invoice number here (<b>${n.next}</b>) is not above QuickBooks’ highest (<b>${n.qbo_highest}</b>), so new invoices could share a number with old ones. <button class="btn sm primary" data-renumber>Start at ${n.suggested}</button>`}</div>
    ${d.customers.to_review.length ? html`<h3 style="margin:8px 0">Possible matches to decide</h3>${dataTable({
      rows: d.customers.to_review,
      columns: [
        { label: 'Here', render: c => html`<a href="#/customers/${c.id}"><b>${c.name}</b></a><div class="small muted">${[c.phone, c.email].filter(Boolean).join(' · ')}</div>` },
        { label: 'In QuickBooks', render: c => html`${c.candidates.map(q => html`<div class="row" style="gap:6px;margin-bottom:4px"><button class="btn sm" data-link="${c.id}:${q.id}">Link</button> ${q.name} <span class="small muted">(same ${q.why.join(' & ')}${q.active ? '' : ', inactive'})</span></div>`)}` },
        { label: '', cls: 'actions-cell', render: c => html`<button class="btn sm ghost" data-new="${c.id}">It’s a different customer</button>` },
      ] })}` : ''}
    ${d.qbo_duplicates.length ? html`<h3 style="margin:14px 0 6px">Duplicates already inside QuickBooks (${d.qbo_duplicates.length})</h3>
      <p class="small muted" style="margin-top:0">Merge these in QuickBooks (rename one to exactly match the other and QuickBooks offers to merge).</p>
      <ul class="small">${d.qbo_duplicates.slice(0, 30).map(g => html`<li>${g.customers.map(c => c.name).join(' / ')} <span class="muted">(${g.reason})</span></li>`)}</ul>` : ''}`);
  $$('[data-link]', out).forEach(b => b.addEventListener('click', async () => { const [cid, qid] = b.dataset.link.split(':'); await POST('/api/qbo/link-customer', { customer_id: Number(cid), qbo_id: qid }); toast('Linked'); dupeCheck(out); }));
  $$('[data-new]', out).forEach(b => b.addEventListener('click', async () => { await POST('/api/qbo/link-customer', { customer_id: Number(b.dataset.new), create_new: true }); toast('It will be added to QuickBooks as a new customer'); dupeCheck(out); }));
  $('[data-renumber]', out)?.addEventListener('click', async () => {
    if (!(await confirmDialog(`New invoices will be numbered from ${n.suggested}. Continue?`, { okLabel: 'Change numbering' }))) return;
    try { await POST('/api/qbo/invoice-number', { next: n.suggested }); toast('Updated'); dupeCheck(out); } catch (e) { toast(e.message, 'error'); }
  });
}
