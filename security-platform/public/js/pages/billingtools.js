// Credits, write-offs, late fees, past-due reminders and statements: the pieces used on the customer's
// Billing tab, the invoice page, the Statements page and Settings → Payments.
import { html, mount, $, $$, money, fmtDate, fmtDateTime, dataTable, openModal, toast, confirmDialog, promptForm, todayStr } from '../ui.js';
import { GET, POST, api } from '../api.js';
import { state } from '../app.js';

const reasonsCache = { at: 0, v: null };
async function reasons() {
  if (!reasonsCache.v || Date.now() - reasonsCache.at > 60e3) { reasonsCache.v = await GET('/api/credits/settings'); reasonsCache.at = Date.now(); }
  return reasonsCache.v;
}
const reasonField = (name, list, label) => html`<div class="field"><label for="r_${name}">${label}</label>
  <input id="r_${name}" type="text" name="${name}" list="rl_${name}" required autocomplete="off" placeholder="Pick or type a reason">
  <datalist id="rl_${name}">${list.map(r => html`<option value="${r}">`)}</datalist></div>`;
const firstOfLastMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
const endOfLastMonth = () => { const d = new Date(); d.setDate(0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ------------------------------------------------------------------ give credit
export async function giveCreditDialog({ customer, invoice = null, onDone }) {
  const r = await reasons();
  const { el, close } = openModal({
    title: `Give ${customer.name} a credit`, size: 'sm',
    body: html`<div class="err-box hidden" data-err></div><form class="stack" data-f style="gap:12px">
      <div class="field"><label for="c_amt">Credit amount</label><input id="c_amt" name="amount" type="number" step="0.01" min="0.01" required value="${invoice ? invoice.balance : ''}"></div>
      ${reasonField('reason', r.credit_reasons, 'Reason (shows on the statement)')}
      <div class="field"><label for="c_date">Date</label><input id="c_date" name="date" type="date" value="${todayStr()}"></div>
      <div class="field"><label for="c_notes">Notes for the office (optional)</label><textarea id="c_notes" name="notes" rows="2"></textarea></div>
      <p class="small muted" style="margin:0">${invoice ? html`It's used on invoice <b>#${invoice.number}</b> first.` : ''}
        ${r.auto_apply ? 'Anything left is used on their oldest open invoices, then kept for their next invoice.' : 'It stays on the account until you use it on an invoice (Settings → Payments to use credits automatically).'}</p>
    </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn primary" data-go>Give credit</button>`,
  });
  const f = $('[data-f]', el);
  $('[data-go]', el).addEventListener('click', async () => {
    if (!f.reportValidity()) return;
    try {
      const res = await POST('/api/credits', { customer_id: customer.id, invoice_id: invoice?.id || null, amount: Number(f.amount.value), reason: f.reason.value, date: f.date.value, notes: f.notes.value });
      close();
      const used = (res.used || []).reduce((t, u) => t + u.amount, 0);
      toast(`Credit ${res.number} for ${money(res.amount)}${used ? `: ${money(used)} used on invoices` : ''}${res.remaining > 0 ? `, ${money(res.remaining)} left on the account` : ''}`);
      onDone?.();
    } catch (e) { const b = $('[data-err]', el); b.textContent = e.message; b.classList.remove('hidden'); }
  });
}

// ------------------------------------------------------------------ write off
export async function writeOffDialog(inv, onDone) {
  const r = await reasons();
  const { el, close } = openModal({
    title: `Write off invoice #${inv.number}`, size: 'sm',
    body: html`<div class="err-box hidden" data-err></div><form class="stack" data-f style="gap:12px">
      <p class="small" style="margin:0">Closes what the customer won't pay. The sale still counts in revenue; the amount shows on the <b>Write-offs (bad debt)</b> report${state.settings?.qbo_realm_id ? ' and goes to QuickBooks as a credit memo' : ''}.</p>
      <div class="field"><label for="w_amt">Amount to write off</label><input id="w_amt" name="amount" type="number" step="0.01" min="0.01" max="${inv.balance}" value="${inv.balance}" required>
        <span class="help">The balance is ${money(inv.balance)}. Write off less to leave part of it owed.</span></div>
      ${reasonField('reason', r.write_off_reasons, 'Reason')}
      <div class="field"><label for="w_notes">Notes (optional)</label><textarea id="w_notes" name="notes" rows="2"></textarea></div></form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn danger" data-go>Write off</button>`,
  });
  const f = $('[data-f]', el);
  $('[data-go]', el).addEventListener('click', async () => {
    if (!f.reportValidity()) return;
    try { await POST(`/api/invoices/${inv.id}/write-off`, { amount: Number(f.amount.value), reason: f.reason.value, notes: f.notes.value }); close(); toast('Written off'); onDone?.(); }
    catch (e) { const b = $('[data-err]', el); b.textContent = e.message; b.classList.remove('hidden'); }
  });
}

// ------------------------------------------------------------------ customer Billing tab: credits card
export async function creditsCard(card, customer, onChange) {
  const d = await GET(`/api/customers/${customer.id}/credits`);
  const live = d.credits.filter(m => !m.voided_at);
  mount(card, html`<div class="card-head"><div><h2>Credits & write-offs</h2>
      <div class="small muted">${d.available > 0 ? html`<b style="color:var(--good)">${money(d.available)} credit available</b> · ` : ''}Credit memos for this customer, and balances written off</div></div>
    <div class="actions">${d.available > 0 && d.open_invoices.length ? html`<button class="btn sm" data-auto>Use credit on open invoices</button>` : ''}<button class="btn sm" data-give>+ Give credit</button></div></div>
    <div class="card-body flush">${dataTable({
      rows: d.credits, empty: 'No credits or write-offs.',
      columns: [
        { label: 'Credit', render: m => html`<b>${m.number}</b>${m.voided_at ? html` <span class="badge">void</span>` : ''}<div class="small muted">${m.kind === 'write_off' ? 'Write-off' : 'Credit memo'}</div>` },
        { label: 'Date', render: m => fmtDate(m.date) },
        { label: 'Reason', render: m => html`${m.reason}${m.notes ? html`<div class="small muted">${m.notes}</div>` : ''}${m.voided_at ? html`<div class="small muted">Voided ${fmtDateTime(m.voided_at)}${m.void_reason ? `: ${m.void_reason}` : ''}</div>` : ''}` },
        { label: 'Used on', render: m => m.applications.length ? m.applications.map(a => html`<div class="small"><a href="#/invoices/${a.invoice_id}">#${a.number}</a> ${money(a.amount)}</div>`) : html`<span class="muted small">—</span>` },
        { label: 'Amount', render: m => money(m.amount), cls: 'num' },
        { label: 'Left', render: m => m.remaining > 0 ? html`<b>${money(m.remaining)}</b>` : money(0), cls: 'num' },
        { label: '', cls: 'actions-cell', render: m => m.voided_at ? '' : html`${m.remaining > 0 && d.open_invoices.length ? html`<button class="btn sm ghost" data-use="${m.id}">Use…</button>` : ''}<button class="btn sm ghost" data-void="${m.id}">Void</button>` },
      ],
      foot: live.length ? html`<tr><td colspan="4">Total (not voided)</td><td class="num">${money(live.reduce((t, m) => t + m.amount, 0))}</td><td class="num">${money(d.available)}</td><td></td></tr>` : null,
    })}</div>`);
  $('[data-give]', card).addEventListener('click', () => giveCreditDialog({ customer, onDone: onChange }));
  $('[data-auto]', card)?.addEventListener('click', async () => {
    const m = live.find(x => x.remaining > 0);
    const r = await POST(`/api/credits/${m.id}/apply`, { auto: true });
    toast(r.used.length ? `${money(r.used.reduce((t, u) => t + u.amount, 0))} used on ${new Set(r.used.map(u => u.invoice)).size} invoice(s)` : 'Nothing to use it on');
    onChange?.();
  });
  $$('[data-use]', card).forEach(b => b.addEventListener('click', () => {
    const m = d.credits.find(x => x.id === Number(b.dataset.use));
    promptForm({
      title: `Use ${m.number} on an invoice`, submitLabel: 'Use credit',
      intro: html`<p class="small muted" style="margin-top:0">${money(m.remaining)} left on this credit.</p>`,
      fields: [
        { name: 'invoice_id', label: 'Invoice', type: 'select', options: d.open_invoices.map(i => ({ value: i.id, label: `#${i.number} · due ${fmtDate(i.due_date)} · owes ${money(i.balance)}` })), value: d.open_invoices[0].id },
        { name: 'amount', label: 'Amount (blank = as much as fits)', type: 'number', step: '0.01' },
      ],
      onSubmit: async v => { await POST(`/api/credits/${m.id}/apply`, { invoice_id: Number(v.invoice_id), amount: v.amount === '' ? null : Number(v.amount) }); toast('Credit used'); onChange?.(); },
    });
  }));
  $$('[data-void]', card).forEach(b => b.addEventListener('click', () => {
    const m = d.credits.find(x => x.id === Number(b.dataset.void));
    promptForm({
      title: `Void ${m.number}?`, submitLabel: 'Void it',
      intro: html`<p class="small" style="margin-top:0">${m.kind === 'write_off' ? 'The written-off amount is owed again on the invoice.' : 'It comes off every invoice it was used on, and those invoices are owed again.'} This can't be undone (give a new credit instead).</p>`,
      fields: [{ name: 'reason', label: 'Why (optional)' }],
      onSubmit: async v => { await POST(`/api/credits/${m.id}/void`, { reason: v.reason }); toast(`${m.number} voided`); onChange?.(); },
    });
  }));
}

// ------------------------------------------------------------------ statement for one customer
export function statementDialog(customer) {
  let from = firstOfLastMonth(), to = endOfLastMonth();
  const { el, close } = openModal({
    title: `Statement — ${customer.name}`, size: 'lg',
    body: html`<div class="err-box hidden" data-err></div>
      <div class="row" style="flex-wrap:wrap;gap:10px;margin-bottom:10px">
        <label class="small">From <input type="date" data-from value="${from}"></label>
        <label class="small">To <input type="date" data-to value="${to}"></label>
        <div class="seg" data-quick><button data-q="last">Last month</button><button data-q="this">This month</button><button data-q="90">Last 90 days</button><button data-q="year">This year</button></div>
      </div>
      <div class="kpis" data-sum></div>
      <iframe data-pdf title="Statement" style="width:100%;height:60vh;border:1px solid var(--line);border-radius:8px;background:#fff"></iframe>`,
    foot: html`<button class="btn" data-close>Close</button><a class="btn" data-dl>Download PDF</a>
      <button class="btn primary" data-send ${customer.email ? '' : 'disabled'} title="${customer.email ? '' : 'No email on file'}">Email to ${customer.email || 'customer'}</button>`,
  });
  const load = async () => {
    const q = `from=${from}&to=${to}`;
    $('[data-pdf]', el).src = `/api/customers/${customer.id}/statement/pdf?${q}`;
    $('[data-dl]', el).href = `/api/customers/${customer.id}/statement/pdf?${q}&download=1`;
    try {
      const d = await GET(`/api/customers/${customer.id}/statement`, { from, to });
      mount($('[data-sum]', el), html`<div class="kpi"><div class="label">Balance forward</div><div class="value">${money(d.opening)}</div></div>
        <div class="kpi"><div class="label">Charges</div><div class="value">${money(d.invoiced)}</div></div>
        <div class="kpi"><div class="label">Payments & credits</div><div class="value">${money(d.paid + d.credited)}</div></div>
        <div class="kpi ${d.past_due > 0 ? 'alert' : ''}"><div class="label">Balance due</div><div class="value">${money(d.closing)}</div><div class="hint">${d.past_due > 0 ? `${money(d.past_due)} past due` : 'nothing past due'}</div></div>`);
    } catch (e) { const b = $('[data-err]', el); b.textContent = e.message; b.classList.remove('hidden'); }
  };
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  $('[data-from]', el).addEventListener('change', e => { from = e.target.value; load(); });
  $('[data-to]', el).addEventListener('change', e => { to = e.target.value; load(); });
  $('[data-quick]', el).addEventListener('click', e => {
    const q = e.target.dataset.q; if (!q) return;
    const now = new Date();
    if (q === 'last') { from = firstOfLastMonth(); to = endOfLastMonth(); }
    if (q === 'this') { from = iso(new Date(now.getFullYear(), now.getMonth(), 1)); to = todayStr(); }
    if (q === '90') { const d = new Date(); d.setDate(d.getDate() - 90); from = iso(d); to = todayStr(); }
    if (q === 'year') { from = `${now.getFullYear()}-01-01`; to = todayStr(); }
    $('[data-from]', el).value = from; $('[data-to]', el).value = to; load();
  });
  $('[data-send]', el).addEventListener('click', async () => {
    try { const r = await POST(`/api/customers/${customer.id}/statement`, { from, to }); close(); toast(`Statement emailed to ${r.sent_to}`); }
    catch (e) { const b = $('[data-err]', el); b.textContent = e.message; b.classList.remove('hidden'); }
  });
  load();
}

// ------------------------------------------------------------------ invoice page: credits, late fees, reminders
export async function invoiceExtrasCard(card, inv, cust, onChange) {
  const x = await GET(`/api/invoices/${inv.id}/extras`);
  const open = ['sent', 'partial'].includes(inv.status) && inv.balance > 0;
  const overdue = open && inv.due_date && inv.due_date < todayStr();
  const fees = x.late_fees;
  mount(card, html`<div class="card-head"><h2>Credits & collections</h2></div>
    <div class="card-body">
      ${x.credits.length ? html`<div class="small" style="margin-bottom:8px">${x.credits.map(c => html`<div class="row" style="justify-content:space-between;gap:6px">
          <span>${c.kind === 'write_off' ? 'Written off' : 'Credit'} <b>${c.number}</b> <span class="muted">${c.reason}</span></span>
          <span>−${money(c.amount)} ${c.kind === 'credit' ? html`<button class="btn sm ghost" data-unapply="${c.id}" title="Take this credit off the invoice (it stays on the account)">✕</button>` : ''}</span></div>`)}</div>` : ''}
      ${fees.length ? html`<div class="small" style="margin-bottom:8px">${fees.map(f => html`<div class="row" style="justify-content:space-between;gap:6px">
          <span>Late fee ${fmtDate(f.charged_on)}${f.auto ? '' : ' (added by hand)'}${f.waived_at ? html` · <span class="muted">waived by ${f.waived_by || '—'}${f.waive_reason ? `: ${f.waive_reason}` : ''}</span>` : ''}</span>
          <span>${f.waived_at ? html`<s>${money(f.amount)}</s>` : html`${money(f.amount)} <button class="btn sm ghost" data-waive="${f.id}">Waive</button>`}</span></div>`)}</div>` : ''}
      ${x.reminders.length ? html`<div class="small muted" style="margin-bottom:8px">Past-due reminders: ${x.reminders.map(r => `${fmtDate(r.sent_at.slice(0, 10))}${r.stage ? ` (${r.stage} days)` : ' (by hand)'} by ${r.via}`).join(' · ')}</div>` : ''}
      ${!x.credits.length && !fees.length && !x.reminders.length ? html`<p class="small muted" style="margin-top:0">No credits, late fees or reminders on this invoice.</p>` : ''}
      <div class="row" style="flex-wrap:wrap;gap:6px">
        ${inv.status !== 'void' ? html`<button class="btn sm" data-credit>Give credit</button>` : ''}
        ${open ? html`<button class="btn sm" data-fee>Add late fee</button>` : ''}
        ${overdue ? html`<button class="btn sm" data-remind>Send reminder</button>` : ''}
        ${open ? html`<button class="btn sm danger" data-writeoff>Write off</button>` : ''}
      </div></div>`);
  $('[data-credit]', card)?.addEventListener('click', () => giveCreditDialog({ customer: cust, invoice: open ? inv : null, onDone: onChange }));
  $('[data-writeoff]', card)?.addEventListener('click', () => writeOffDialog(inv, onChange));
  $('[data-fee]', card)?.addEventListener('click', () => promptForm({
    title: 'Add a late fee', submitLabel: 'Add fee',
    intro: html`<p class="small muted" style="margin-top:0">Added as a line on this invoice. ${x.fee_rules.type === 'percent' ? `Your rule: ${x.fee_rules.percent}% of the balance, at least ${money(x.fee_rules.min)}.` : `Your rule: ${money(x.fee_rules.flat)}.`}</p>`,
    fields: [{ name: 'amount', label: 'Amount', type: 'number', step: '0.01', value: x.suggested_fee }],
    onSubmit: async v => { await POST(`/api/invoices/${inv.id}/late-fee`, { amount: Number(v.amount) }); toast('Late fee added'); onChange?.(); },
  }));
  $$('[data-waive]', card).forEach(b => b.addEventListener('click', () => promptForm({
    title: 'Waive this late fee?', submitLabel: 'Waive', intro: html`<p class="small" style="margin-top:0">The fee line comes off the invoice.</p>`,
    fields: [{ name: 'reason', label: 'Why (optional)' }],
    onSubmit: async v => { await POST(`/api/late-fees/${b.dataset.waive}/waive`, { reason: v.reason }); toast('Late fee waived'); onChange?.(); },
  })));
  $$('[data-unapply]', card).forEach(b => b.addEventListener('click', async () => {
    if (!(await confirmDialog('Take this credit off the invoice? It stays on the customer’s account to use later.', { okLabel: 'Take it off' }))) return;
    await api('DELETE', `/api/credit-applications/${b.dataset.unapply}`); toast('Credit taken off'); onChange?.();
  }));
  $('[data-remind]', card)?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Send ${cust.name} a past-due reminder now${cust.email ? ` (email to ${cust.email}${cust.notify_sms && cust.phone ? ' and a text' : ''})` : ''}?`, { okLabel: 'Send' }))) return;
    try { const r = await POST(`/api/invoices/${inv.id}/remind`); toast(`Reminder sent by ${r.via}`); onChange?.(); } catch (e) { toast(e.message, 'error'); }
  });
}

// ------------------------------------------------------------------ Statements page (#/statements)
export async function statementsPage(view, _, query) {
  const tab = query.tab === 'sent' ? 'sent' : 'send';
  mount(view, html`<div class="page-head"><div><h1>Statements</h1><div class="sub">Account statements: everything billed, paid and credited, with the balance and what’s past due</div></div>
      <div class="actions"><a class="btn" href="#/settings?tab=payments">Statement settings</a></div></div>
    <div class="tabs"><button class="${tab === 'send' ? 'on' : ''}" data-tab="send">Send statements</button><button class="${tab === 'sent' ? 'on' : ''}" data-tab="sent">Sent</button></div>
    <div data-pane></div>`);
  $$('[data-tab]', view).forEach(b => b.addEventListener('click', () => { location.hash = `#/statements?tab=${b.dataset.tab}`; }));
  const pane = $('[data-pane]', view);
  if (tab === 'sent') return sentStatements(pane);
  let from = firstOfLastMonth(), to = endOfLastMonth();
  mount(pane, html`<div class="filters"><label class="small">From <input type="date" data-from value="${from}"></label><label class="small">To <input type="date" data-to value="${to}"></label>
      <span class="small muted">Customers who owe at least the minimum (${money(Number(state.settings?.statement_min_balance || 1))}) at the end of the period.</span></div>
    <div class="card"><div class="card-head"><h2 data-count>Customers</h2><button class="btn primary" data-send disabled>Send statements</button></div><div class="card-body flush" data-list><div class="empty">Loading…</div></div></div>`);
  let rows = [];
  const load = async () => {
    const d = await GET('/api/statements/due', { from, to });
    rows = d.customers;
    $('[data-count]', pane).textContent = `${rows.length} customer${rows.length === 1 ? '' : 's'} · ${money(rows.reduce((t, r) => t + r.balance, 0))} owed`;
    mount($('[data-list]', pane), rows.length ? html`<div class="table-wrap"><table class="t"><thead><tr><th><input type="checkbox" data-all checked aria-label="All"></th><th>Customer</th><th>Goes by</th><th class="num">Past due</th><th class="num">Balance</th><th></th></tr></thead>
      <tbody>${rows.map(r => html`<tr><td><input type="checkbox" data-pick="${r.customer_id}" checked aria-label="Send to ${r.name}"></td><td><a href="#/customers/${r.customer_id}?tab=billing">${r.name}</a></td>
        <td class="small">${r.email && r.delivery !== 'mail' ? `Email${r.delivery === 'email and mail' ? ' + mail' : ''}` : 'Mail (print)'}</td>
        <td class="num" style="${r.past_due > 0 ? 'color:var(--bad);font-weight:600' : ''}">${money(r.past_due)}</td><td class="num"><b>${money(r.balance)}</b></td>
        <td class="actions-cell"><a class="btn sm ghost" target="_blank" href="/api/customers/${r.customer_id}/statement/pdf?from=${from}&to=${to}">Preview</a></td></tr>`)}</tbody></table></div>`
      : html`<div class="empty">Nobody owes anything at the end of this period.</div>`);
    $('[data-send]', pane).disabled = !rows.length;
    $('[data-all]', pane)?.addEventListener('change', e => $$('[data-pick]', pane).forEach(c => { c.checked = e.target.checked; }));
  };
  $('[data-from]', pane).addEventListener('change', e => { from = e.target.value; load(); });
  $('[data-to]', pane).addEventListener('change', e => { to = e.target.value; load(); });
  $('[data-send]', pane).addEventListener('click', async () => {
    const ids = $$('[data-pick]', pane).filter(c => c.checked).map(c => Number(c.dataset.pick));
    if (!ids.length) return toast('Tick at least one customer', 'error');
    if (!(await confirmDialog(`Send statements to ${ids.length} customer(s)? Those with an email get it by email (PDF attached); the rest are listed for printing.`, { okLabel: 'Send' }))) return;
    $('[data-send]', pane).disabled = true;
    try {
      const r = await POST('/api/statements/send', { from, to, customer_ids: ids });
      toast(`${r.sent} emailed${r.mail.length ? `, ${r.mail.length} to print and mail` : ''}${r.errors.length ? `, ${r.errors.length} failed` : ''}`);
      if (r.mail.length) {
        openModal({ title: 'Statements to print and mail', size: 'sm', body: html`<p class="small muted" style="margin-top:0">These customers get mail or have no email address. Open each one and print it.</p>
          <ul>${r.mail.map(m => html`<li><a target="_blank" href="/api/statements/${m.id}/pdf">${m.name}</a></li>`)}</ul>`, foot: html`<button class="btn" data-close>Done</button>` });
      }
      load();
    } catch (e) { toast(e.message, 'error'); $('[data-send]', pane).disabled = false; }
  });
  load();
}

async function sentStatements(pane) {
  const rows = await GET('/api/statements');
  mount(pane, html`<div class="card"><div class="card-body flush">${dataTable({
    rows, empty: 'No statements yet.',
    columns: [
      { label: 'Customer', render: r => html`<a href="#/customers/${r.customer_id}?tab=billing">${r.customer}</a>` },
      { label: 'Period', render: r => `${fmtDate(r.date_from)} – ${fmtDate(r.date_to)}` },
      { label: 'Charges', render: r => money(r.invoiced), cls: 'num' },
      { label: 'Payments', render: r => money(r.paid), cls: 'num' },
      { label: 'Credits', render: r => money(r.credited), cls: 'num' },
      { label: 'Balance due', render: r => html`<b>${money(r.closing)}</b>${r.past_due > 0 ? html`<div class="small" style="color:var(--bad)">${money(r.past_due)} past due</div>` : ''}`, cls: 'num' },
      { label: 'Sent', render: r => r.sent_at ? html`${fmtDateTime(r.sent_at)}<div class="small muted">${r.sent_to}</div>` : html`<span class="muted small">Not emailed${r.auto ? ' · automatic' : ''}</span>` },
      { label: '', cls: 'actions-cell', render: r => html`<a class="btn sm ghost" target="_blank" href="/api/statements/${r.id}/pdf">PDF</a>${r.email ? html`<button class="btn sm ghost" data-email="${r.id}">Email</button>` : ''}` },
    ],
  })}</div></div>`);
  $$('[data-email]', pane).forEach(b => b.addEventListener('click', async () => {
    try { const r = await POST(`/api/statements/${b.dataset.email}/email`); toast(`Emailed to ${r.sent_to}`); sentStatements(pane); } catch (e) { toast(e.message, 'error'); }
  }));
}

// ------------------------------------------------------------------ Settings → Payments: credits, late fees, reminders, statements
export function collectionsSettings(pane, s, { settingsCards, wireSettingsCards }) {
  const ta = (k, label, help) => html`<div class="field"><label for="st_${k}">${label}</label><textarea id="st_${k}" name="${k}" rows="5">${s[k] ?? ''}</textarea><span class="help">${help}</span></div>`;
  const box = document.createElement('div');
  box.style.marginTop = '16px';
  pane.appendChild(box);
  mount(box, html`<h2 style="margin:8px 0 12px">Credits, late fees, reminders & statements</h2>
    ${settingsCards(s, [
      { title: 'Credits & write-offs', fields: [
        ['credit_auto_apply', 'Use credits automatically on the customer’s oldest open invoices (and on new invoices as they’re sent)', 'check'],
      ], inForm: html`${ta('credit_reasons', 'Credit reasons (one per line)', 'Offered when giving a credit; any other reason can be typed.')}${ta('write_off_reasons', 'Write-off reasons (one per line)', 'Offered when writing off an invoice. The Write-offs report totals them by reason.')}`,
        note: 'Give a credit from the customer’s Billing tab or an invoice. Write off from the invoice. With QuickBooks connected, both go over as credit memos linked to the invoice.' },
      { title: 'Late fees', fields: [
        ['late_fees', 'Add late fees to overdue invoices automatically', 'check'],
        ['late_fee_type', 'Fee', 'select', [['percent', 'A percentage of the past-due balance'], ['flat', 'A flat amount']]],
        ['late_fee_percent', 'Percentage (%)', 'number'],
        ['late_fee_min', 'Minimum fee ($, for the percentage)', 'number'],
        ['late_fee_flat', 'Flat fee ($)', 'number'],
        ['late_fee_grace_days', 'Grace period: days after the due date before the first fee', 'number'],
        ['late_fee_repeat', 'How often', 'select', [['monthly', 'Again each month it stays unpaid'], ['once', 'Once per invoice']]],
        ['late_fee_max', 'At most this many fees per invoice', 'number'],
        ['late_fee_min_balance', 'Only when at least this much is owed ($)', 'number'],
        ['late_fee_label', 'Line description on the invoice', 'text'],
      ], note: 'The fee is added as a line on the invoice, so it’s on the invoice, in the portal and in QuickBooks. Waive it from the invoice page. Tick “No late fees or past-due reminders” on a customer to leave them out. Check your state’s rules on late fees and put them in your terms.' },
      { title: 'Past-due reminders', fields: [
        ['past_due_reminders', 'Remind customers when invoices are past due', 'check'],
        ['past_due_days', 'Send on these days after the due date (comma-separated)', 'text', 'e.g. 3,15,30'],
        ['past_due_sms', 'Also text the customer (when they allow texts)', 'check'],
        ['collections_hour', 'Run late fees, reminders and statements each day after this hour (0–23)', 'number'],
      ], note: 'One message per customer listing everything past due, with a pay link. Autopay customers aren’t reminded while autopay is still retrying. Wording: Settings → Message templates → Past-due reminder.' },
      { title: 'Statements', fields: [
        ['auto_statements', 'Email statements automatically each month', 'check'],
        ['statement_day', 'On this day of the month (for the month before; 1–28)', 'number'],
        ['statement_min_balance', 'To customers who owe at least ($)', 'number'],
        ['statement_message', 'Message printed on statements (optional)', 'text', 'e.g. Thank you for your business!'],
      ], note: 'Statements go out with the PDF attached and a link to pay. Customers who get mail (or have no email) are listed for printing. Send statements any time from Billing → Statements, or one customer’s from their Billing tab.' },
    ])}
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>What would happen today</h2>
      <div class="row">${['owner', 'admin'].includes(state.user.role) ? html`<button class="btn sm" data-crun>Run now</button>` : ''}<button class="btn sm primary" data-cprev>Preview</button></div></div>
      <div class="card-body" data-cout><p class="small muted" style="margin:0">Press Preview to see the late fees and reminders today’s run would make. Nothing is sent.</p></div></div>`);
  wireSettingsCards(box);
  const show = p => mount($('[data-cout]', box), html`
    <p class="small" style="margin-top:0"><b>Late fees</b> ${p.late_fees_on ? '' : html`<span class="badge">off</span>`}</p>
    ${p.late_fees.length ? html`<ul class="small">${p.late_fees.map(f => html`<li><a href="#/invoices/${f.invoice_id}">#${f.number}</a> ${f.customer}: ${money(f.amount)} (${f.days_late} days late, owes ${money(f.balance)})</li>`)}</ul>` : html`<p class="small muted">None today.</p>`}
    <p class="small"><b>Past-due reminders</b> ${p.reminders_on ? '' : html`<span class="badge">off</span>`}</p>
    ${p.reminders.length ? html`<ul class="small">${p.reminders.map(r => html`<li>${r.customer}: ${r.invoices.map(i => `#${i.number} (${i.days_late} days)`).join(', ')}</li>`)}</ul>` : html`<p class="small muted">None today.</p>`}`);
  $('[data-cprev]', box).addEventListener('click', async () => show(await GET('/api/collections/preview')));
  $('[data-crun]', box)?.addEventListener('click', async () => {
    if (!(await confirmDialog('Run late fees, past-due reminders and (on the statement day) statements now?', { okLabel: 'Run now' }))) return;
    const r = await POST('/api/collections/run');
    toast(`${r.fees.length} late fees, ${r.reminders.length} reminders${r.statements ? `, ${r.statements.sent.length} statements` : ''}`);
  });
}

