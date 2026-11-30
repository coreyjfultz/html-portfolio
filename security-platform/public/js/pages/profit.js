// Profit by category: every finished job's real direct cost (crew time, materials, truck, other)
// against what it billed, grouped by kind of work, job type, technician or customer type.
import { html, raw, mount, $, $$, money0, money, fmtDate, badge, loading, todayStr, addDays, toast } from '../ui.js';
import { GET, PUT } from '../api.js';

const GROUPS = [['category', 'Kind of work'], ['call_type', 'Job type'], ['technician', 'Technician'], ['customer_type', 'Customer type']];
const RANGES = [['month', 'This month'], ['last', 'Last month'], ['quarter', 'Last 3 months'], ['ytd', 'Year to date'], ['year', 'Last 12 months']];
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
function range(r) {
  const t = todayStr(), y = t.slice(0, 4), m = t.slice(0, 7);
  if (r === 'last') { const first = addDays(`${m}-01`, -1).slice(0, 7); return [`${first}-01`, addDays(`${m}-01`, -1)]; }
  if (r === 'quarter') return [addDays(t, -91), t];
  if (r === 'ytd') return [`${y}-01-01`, t];
  if (r === 'year') return [addDays(t, -365), t];
  return [`${m}-01`, t];
}
const pct = v => v == null ? '—' : `${v}%`;

export async function render(view, _, query = {}) {
  const f = { range: query.range || 'quarter', group: query.group || 'category', pick: query.pick || '' };
  const [from, to] = query.from && query.to ? [query.from, query.to] : range(f.range);
  loading(view);
  const d = await GET('/api/reports/profitability', { from, to, group: f.group });
  const go = patch => location.replace(`#/profit?${new URLSearchParams(Object.entries({ ...f, ...patch }).filter(([, v]) => v))}`);
  const target = d.target;
  const marginBadge = (m, profit, billed) => !billed ? html`<span class="small muted">not billed</span>` : profit < 0 ? badge(`${pct(m)} loss`, 'bad') : m < target ? badge(pct(m), 'warn') : badge(pct(m), 'good');
  const keyFor = j => f.group === 'category' ? j.category : f.group === 'call_type' ? j.call_type : f.group === 'customer_type' ? (j.customer_type || 'other') : null;
  const jobs = f.pick ? d.jobs.filter(j => f.group === 'technician' ? j.crew.some(p => p.name === f.pick) : keyFor(j) === f.pick) : d.jobs;
  const t = d.totals;
  mount(view, html`
    <div class="page-head"><div><h1>Profit by category</h1><div class="sub">What each kind of work really made: crew time, materials, truck and other job costs against what was billed</div></div>
      <div class="actions"><a class="btn" href="#/budget">Budget</a><a class="btn" href="#/settings?tab=tracking">Cost settings</a></div></div>
    <div class="filters">
      <div class="seg" data-range>${RANGES.map(([v, l]) => html`<button data-v="${v}" class="${f.range === v ? 'on' : ''}">${l}</button>`)}</div>
      <label class="small">Group by <select data-group>${GROUPS.map(([v, l]) => html`<option value="${v}" ${f.group === v ? raw('selected') : ''}>${l}</option>`)}</select></label>
      <span class="small muted">${fmtDate(from)} – ${fmtDate(to)} · target margin ${target}%</span></div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card"><div class="card-body"><div class="small muted">Jobs finished</div><div class="stat">${t.jobs}</div>${t.losses ? html`<span class="badge bad">${t.losses} lost money</span>` : html`<span class="small muted">none lost money</span>`}</div></div>
      <div class="card"><div class="card-body"><div class="small muted">Profit on jobs</div><div class="stat">${money0(t.job_profit)}</div><div class="small muted">${money0(t.billed)} billed − ${money0(t.cost)} direct cost</div></div></div>
      <div class="card"><div class="card-body"><div class="small muted">+ Monitoring & plans</div><div class="stat">${money0(t.recurring)}</div><div class="small muted">− shop time ${money0(t.shop)} − overhead ${money0(t.overhead)}</div></div></div>
      <div class="card"><div class="card-body"><div class="small muted">Operating profit (estimate)</div><div class="stat" style="color:${t.operating < 0 ? 'var(--bad)' : 'var(--good)'}">${money0(t.operating)}</div><div class="small muted">for these dates</div></div></div>
    </div>
    <div class="card" style="margin-bottom:16px"><div class="card-body flush"><div class="table-wrap"><table class="t responsive">
      <thead><tr><th>${GROUPS.find(g => g[0] === f.group)[1]}</th><th class="num">Jobs</th><th class="num">Billed</th><th class="num">Labor</th><th class="num">Materials</th><th class="num">Truck</th><th class="num">Other</th><th class="num">Profit</th><th>Margin</th>${f.group === 'category' ? html`<th class="num">+ Monitoring</th><th class="num">Total</th>` : ''}</tr></thead>
      <tbody>${d.rows.map(r => html`<tr class="${f.pick === r.key ? 'sel' : ''}" data-pick="${r.key}" style="cursor:pointer">
        <td data-label="${GROUPS.find(g => g[0] === f.group)[1]}"><b>${cap(r.key)}</b>${r.losses ? html` <span class="badge bad">${r.losses} lost money</span>` : ''}${r.below_target ? html` <span class="badge warn">${r.below_target} under ${target}%</span>` : ''}</td>
        <td class="num" data-label="Jobs">${r.jobs}</td><td class="num" data-label="Billed">${money0(r.billed)}</td><td class="num" data-label="Labor">${money0(r.labor)}</td>
        <td class="num" data-label="Materials">${money0(r.materials)}</td><td class="num" data-label="Truck">${money0(r.truck)}</td><td class="num" data-label="Other">${money0(r.other)}</td>
        <td class="num" data-label="Profit" style="color:${r.profit < 0 ? 'var(--bad)' : ''}"><b>${money0(r.profit)}</b></td><td data-label="Margin">${r.jobs ? marginBadge(r.margin, r.profit, r.billed) : '—'}</td>
        ${f.group === 'category' ? html`<td class="num" data-label="Monitoring">${r.recurring ? money0(r.recurring) : '—'}</td><td class="num" data-label="Total"><b>${money0(r.with_recurring)}</b></td>` : ''}</tr>`)}
      ${!d.rows.length ? html`<tr><td colspan="11"><div class="empty">No finished jobs in these dates.</div></td></tr>` : ''}</tbody></table></div></div></div>

    <div class="card" style="margin-bottom:16px"><div class="card-head"><h2>${f.pick ? html`${cap(f.pick)}: ${jobs.length} job${jobs.length === 1 ? '' : 's'}` : 'Every job'}</h2>
        ${f.pick ? html`<button class="btn sm" data-clear>Show all</button>` : html`<span class="small muted">Tap a row above to see only that ${f.group === 'technician' ? 'person' : 'kind'}; tap a job for its costs</span>`}</div>
      <div class="card-body flush"><div class="table-wrap"><table class="t responsive pj">
        <thead><tr><th>Date</th><th>Job</th><th>Crew</th><th class="num">Hours</th><th class="num">Billed</th><th class="num">Cost</th><th class="num">Profit</th><th>Margin</th></tr></thead>
        <tbody>${jobs.length ? jobs.map(j => html`<tr data-job="${j.id}" style="cursor:pointer">
          <td data-label="Date">${fmtDate(j.date)}</td>
          <td data-label="Job"><a href="#/calls/${j.id}">SC-${j.number}</a> ${j.title}<div class="small muted">${j.customer || ''} · ${j.category} · ${j.call_type}</div>
            ${j.flags.length ? html`<div>${j.flags.map(x => badge(x, /lost/.test(x) ? 'bad' : /under|no hourly/.test(x) ? 'warn' : ''))}</div>` : ''}</td>
          <td data-label="Crew">${j.crew.map(p => p.name).join(', ') || '—'}</td><td class="num" data-label="Hours">${j.hours}</td>
          <td class="num" data-label="Billed">${money0(j.billed)}</td><td class="num" data-label="Cost">${money0(j.cost)}</td>
          <td class="num" data-label="Profit" style="color:${j.profit < 0 ? 'var(--bad)' : ''}"><b>${money0(j.profit)}</b></td><td data-label="Margin">${marginBadge(j.margin, j.profit, j.billed)}</td></tr>`)
          : html`<tr><td colspan="8"><div class="empty">No jobs.</div></td></tr>`}</tbody></table></div></div></div>

    <div class="grid g2">
      <div class="card"><div class="card-head"><div><h2>Shop & unassigned time</h2><div class="small muted">Clock time not spent on a job or driving to one; not charged to any category</div></div></div>
        <div class="card-body flush"><div class="table-wrap"><table class="t"><thead><tr><th>Person</th><th class="num">Clocked</th><th class="num">On jobs</th><th class="num">Unassigned</th><th class="num">Cost</th></tr></thead>
        <tbody>${d.shop.length ? d.shop.map(s => html`<tr><td>${s.name}</td><td class="num">${s.clocked} h</td><td class="num">${s.on_jobs} h</td><td class="num">${s.hours} h</td><td class="num">${money0(s.cost)}</td></tr>`) : html`<tr><td colspan="5"><div class="empty small">No time clock entries.</div></td></tr>`}</tbody></table></div></div></div>
      <div class="card"><div class="card-head"><div><h2>Overhead</h2><div class="small muted">Spending not tied to a job</div></div></div>
        <div class="card-body flush"><div class="table-wrap"><table class="t"><thead><tr><th>Category</th><th class="num">Amount</th></tr></thead>
        <tbody>${d.overhead.map(o => html`<tr class="${o.excluded ? 'muted' : ''}"><td>${o.category}${o.excluded ? html`<div class="small muted">Not added again: ${o.excluded}</div>` : ''}</td><td class="num">${o.excluded ? html`<s>${money0(o.amount)}</s>` : money0(o.amount)}</td></tr>`)}
          ${!d.overhead.length ? html`<tr><td colspan="2"><div class="empty small">No overhead spending.</div></td></tr>` : ''}</tbody></table></div>
        <div class="card-body small muted">Truck costs counted in jobs: ${money0(t.truck_estimated)} (${money(d.rates.per_mile)}/mile: gas ${money(d.rates.gas)} ÷ ${d.rates.mpg} mpg + ${money(d.rates.wear)} wear). Fuel & vehicle repairs actually spent: ${money0(t.vehicle_actual)}.</div></div>
    </div>`);
  $$('[data-range] button', view).forEach(b => b.addEventListener('click', () => go({ range: b.dataset.v })));
  $('[data-group]', view).addEventListener('change', e => go({ group: e.target.value, pick: '' }));
  $$('[data-pick]', view).forEach(tr => tr.addEventListener('click', () => go({ pick: tr.dataset.pick === f.pick ? '' : tr.dataset.pick })));
  $('[data-clear]', view)?.addEventListener('click', () => go({ pick: '' }));
  $$('[data-job]', view).forEach(tr => tr.addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const open = tr.nextElementSibling?.classList.contains('pj-detail');
    if (open) return tr.nextElementSibling.remove();
    const j = d.jobs.find(x => x.id === Number(tr.dataset.job));
    const row = document.createElement('tr');
    row.className = 'pj-detail';
    mount(row, html`<td colspan="8">${costBreakdown(j)}</td>`);
    tr.after(row);
  }));
}

/** One job's costs, line by line (used here and on the job page). */
export function costBreakdown(j, { editable = false } = {}) {
  return html`<div class="cost-breakdown">
    <table class="t"><thead><tr><th>Who</th><th class="num">On site</th><th class="num">Driving</th><th class="num">$/hr</th><th class="num">Labor</th>${editable ? html`<th></th>` : ''}</tr></thead>
      <tbody>${j.crew.map(p => html`<tr><td>${p.name} <span class="small muted">${p.role}</span>${p.adjusted ? html` <span class="badge">adjusted by ${p.adjusted_by}</span>` : ''}</td>
        <td class="num">${p.onsite} h</td><td class="num">${p.drive} h</td><td class="num">${p.rate ? money(p.rate) : html`<span class="badge warn">not set</span>`}</td><td class="num">${money(p.cost)}</td>
        ${editable ? html`<td class="actions-cell"><button class="btn sm ghost" data-adjust="${p.technician_id}" data-on="${p.onsite}" data-dr="${p.drive}" data-name="${p.name}">Adjust</button></td>` : ''}</tr>`)}</tbody></table>
    <dl class="dl small" style="margin-top:10px">
      <dt>Time from</dt><dd>${j.time_how}; driving ${j.drive_how}</dd>
      <dt>Materials (at cost)</dt><dd>${money(j.materials)}</dd>
      <dt>Truck</dt><dd>${money(j.truck)}: ${j.miles} miles (${j.miles_how}) × ${money(j.rates.per_mile)}/mile</dd>
      <dt>Other job costs</dt><dd>${money(j.other)}</dd>
      <dt>Total cost</dt><dd><b>${money(j.cost)}</b></dd>
      <dt>Billed</dt><dd>${money(j.billed)}${j.billable ? '' : ' (not billable)'}</dd>
      <dt>Profit</dt><dd><b style="color:${j.profit < 0 ? 'var(--bad)' : 'var(--good)'}">${money(j.profit)}</b>${j.margin != null ? ` (${j.margin}%)` : ''}</dd></dl></div>`;
}

/** Job page card (office): this job's cost, with "Adjust" per person. */
export async function jobCostCard(el, callId) {
  if (!el) return;
  const draw = j => {
    mount(el, html`<div class="card-head"><h2>Job cost</h2>${j.margin != null ? badge(`${j.margin}% margin`, j.profit < 0 ? 'bad' : j.flags.some(f => /under/.test(f)) ? 'warn' : 'good') : ''}</div>
      <div class="card-body">${costBreakdown(j, { editable: true })}</div>`);
    $$('[data-adjust]', el).forEach(b => b.addEventListener('click', async () => {
      const on = prompt(`${b.dataset.name}: hours on site (blank = automatic)`, b.dataset.on);
      if (on === null) return;
      const dr = prompt(`${b.dataset.name}: hours driving (blank = automatic)`, b.dataset.dr);
      if (dr === null) return;
      try { draw(await PUT(`/api/service_calls/${callId}/labor`, { technician_id: Number(b.dataset.adjust), onsite_hours: on, drive_hours: dr })); toast('Hours updated'); }
      catch (e) { toast(e.message, 'error'); }
    }));
  };
  try { draw(await GET(`/api/service_calls/${callId}/cost`)); } catch { el.remove(); }
}
