// Budget: what the company plans to bring in and spend each month, and how it's going.
import { html, raw, mount, $, $$, money, money0, toast, loading, confirmDialog } from '../ui.js';
import { GET, PUT } from '../api.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PERIODS = [['month', 'This month'], ['pick', 'A month'], ['quarter', 'This quarter'], ['ytd', 'Year to date'], ['year', 'Full year']];
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const total = (arr, a, b) => r2(arr.slice(a, b).reduce((t, v) => t + (v || 0), 0));

export async function render(view, _, query = {}) {
  loading(view);
  const thisYear = Number(new Date().getFullYear());
  const year = Number(query.year) || thisYear;
  const tab = ['plan', 'projection'].includes(query.tab) ? query.tab : 'compare';
  const source = query.source === 'quickbooks' ? 'quickbooks' : 'app';
  const d = await GET('/api/budget', { year });
  const now = new Date(d.today + 'T12:00:00');
  const hasBudget = Object.values(d.budget).some(a => a.some(Boolean));
  const go = q => location.replace(`#/budget?${new URLSearchParams({ year, tab, source, ...q })}`);
  // Actual numbers from this app, or from QuickBooks (pulled on the Accounting page).
  if (source === 'quickbooks' && d.qbo_actual) d.actual = Object.fromEntries(d.lines.map(l => [l.key, d.qbo_actual[l.key] || Array(12).fill(0)]));
  mount(view, html`
    <div class="page-head"><div><h1>Budget</h1><div class="sub">What you plan to bring in and spend, against what actually happened</div></div>
      <div class="actions"><select data-year aria-label="Year">${[thisYear - 2, thisYear - 1, thisYear, thisYear + 1].map(y => html`<option ${y === year ? raw('selected') : ''}>${y}</option>`)}</select></div></div>
    <div class="tabs"><button class="${tab === 'compare' ? 'on' : ''}" data-tab="compare">Budget vs actual</button><button class="${tab === 'projection' ? 'on' : ''}" data-tab="projection">Projection</button><button class="${tab === 'plan' ? 'on' : ''}" data-tab="plan">Set the budget</button></div>
    ${d.qbo_actual || d.qbo_last_year ? html`<div class="filters"><span class="small muted">Actual numbers from</span><div class="seg" data-source>${[['app', 'This app'], ['quickbooks', 'QuickBooks']].map(([v, l]) => html`<button data-v="${v}" class="${source === v ? 'on' : ''}">${l}</button>`)}</div>
      ${source === 'quickbooks' && !d.qbo_actual ? html`<span class="small" style="color:var(--warn)">No QuickBooks numbers for ${year} yet: pull them on the Accounting page.</span>` : ''}</div>` : ''}
    <div data-body></div>`);
  $('[data-year]', view).addEventListener('change', e => go({ year: e.target.value }));
  $$('[data-tab]', view).forEach(b => b.addEventListener('click', () => go({ tab: b.dataset.tab })));
  $$('[data-source] button', view).forEach(b => b.addEventListener('click', () => go({ source: b.dataset.v })));
  const body = $('[data-body]', view);
  if (tab === 'plan') return planner(body, d, year);
  if (tab === 'projection') return projectionTab(body, year, source);
  if (!hasBudget) {
    mount(body, html`<div class="card"><div class="empty">No budget for ${year} yet. <a href="#/budget?year=${year}&tab=plan">Set the budget</a>: you can start from last year's actual numbers.</div></div>`);
    return;
  }
  compare(body, d, year, now, query);
}

function compare(body, d, year, now, query) {
  const curM = now.getFullYear() === year ? now.getMonth() : 11;
  let period = PERIODS.some(p => p[0] === query.period) ? query.period : 'month';
  let pick = Number(query.m ?? curM);
  const draw = () => {
    const [a, b] = period === 'month' ? [curM, curM + 1] : period === 'pick' ? [pick, pick + 1] : period === 'quarter' ? [Math.floor(curM / 3) * 3, Math.floor(curM / 3) * 3 + 3]
      : period === 'ytd' ? [0, curM + 1] : [0, 12];
    const label = b - a === 1 ? `${MONTHS[a]} ${year}` : `${MONTHS[a]}–${MONTHS[b - 1]} ${year}`;
    const rows = d.lines.map(l => ({ ...l, budget: total(d.budget[l.key], a, b), actual: total(d.actual[l.key], a, b) })).filter(r => r.budget || r.actual);
    const sumG = (g, k) => r2(rows.filter(r => r.group === g).reduce((t, r) => t + r[k], 0));
    const inc = { budget: sumG('income', 'budget'), actual: sumG('income', 'actual') };
    const exp = { budget: sumG('expense', 'budget'), actual: sumG('expense', 'actual') };
    const net = { budget: r2(inc.budget - exp.budget), actual: r2(inc.actual - exp.actual) };
    // Good = more income than planned, or less spending than planned.
    const verdict = (group, bud, act) => {
      const diff = r2(act - bud);
      if (!bud && !act) return ['', ''];
      const good = group === 'expense' ? diff <= 0 : diff >= 0;
      const word = group === 'expense' ? (diff > 0 ? 'over' : 'under') : (diff >= 0 ? 'ahead' : 'behind');
      return [`${diff >= 0 ? '+' : '−'}${money0(Math.abs(diff))} ${word}`, good ? 'good' : 'bad'];
    };
    const bar = (bud, act, group) => {
      const pct = bud ? Math.round(act / bud * 100) : null;
      const cls = pct == null ? '' : group === 'expense' ? (pct > 100 ? 'over' : '') : (pct < 100 ? 'under' : '');
      return html`<div class="bud-bar ${cls}" title="${pct == null ? 'No budget' : `${pct}% of budget`}"><span style="width:${Math.min(100, pct ?? 0)}%"></span></div><div class="small muted">${pct == null ? 'no budget' : `${pct}% of budget`}</div>`;
    };
    const row = r => { const [t, c] = verdict(r.group, r.budget, r.actual); return html`<tr><td>${r.label}</td><td class="num">${money0(r.budget)}</td><td class="num">${money0(r.actual)}</td>
      <td class="num"><span class="badge ${c}">${t}</span></td><td style="min-width:140px">${bar(r.budget, r.actual, r.group)}</td></tr>`; };
    const tot = (label, x, group) => { const [t, c] = verdict(group, x.budget, x.actual); return html`<tr class="bud-total"><td>${label}</td><td class="num">${money0(x.budget)}</td><td class="num">${money0(x.actual)}</td><td class="num"><span class="badge ${c}">${t}</span></td><td></td></tr>`; };
    const tile = (label, x, group) => { const [t, c] = verdict(group, x.budget, x.actual); return html`<div class="card"><div class="card-body"><div class="small muted">${label}</div>
      <div class="stat">${money0(x.actual)}</div><div class="small">of ${money0(x.budget)} budgeted</div><span class="badge ${c}" style="margin-top:6px">${t || 'on budget'}</span></div></div>`; };
    mount(body, html`
      <div class="filters"><div class="seg" data-period>${PERIODS.map(([v, l]) => html`<button data-v="${v}" class="${period === v ? 'on' : ''}">${l}</button>`)}</div>
        ${period === 'pick' ? html`<select data-m aria-label="Month">${MONTHS.map((m, i) => html`<option value="${i}" ${i === pick ? raw('selected') : ''}>${m}</option>`)}</select>` : ''}
        <span class="small muted">${label}</span></div>
      <div class="grid g3" style="margin-bottom:16px">${tile('Income', inc, 'income')}${tile('Spending', exp, 'expense')}${tile('Profit', net, 'income')}</div>
      <div class="card"><div class="card-body flush"><div class="table-wrap"><table class="t bud-table">
        <thead><tr><th>Line</th><th class="num">Budget</th><th class="num">Actual</th><th class="num">Difference</th><th>Progress</th></tr></thead>
        <tbody><tr class="bud-group"><td colspan="5">Income</td></tr>${rows.filter(r => r.group === 'income').map(row)}${tot('Total income', inc, 'income')}
          <tr class="bud-group"><td colspan="5">Spending</td></tr>${rows.filter(r => r.group === 'expense').map(row)}${tot('Total spending', exp, 'expense')}
          ${tot('Profit', net, 'income')}</tbody></table></div></div></div>
      <p class="small muted">Actual income is invoiced sales (sent, partly paid or paid) by kind of invoice. Actual spending is expenses by category: entered here, received supplier invoices, and expenses from QuickBooks. <a href="#/money?from=${year}-${String(a + 1).padStart(2, '0')}-01">See every item →</a></p>`);
    $$('[data-period] button', body).forEach(btn => btn.addEventListener('click', () => { period = btn.dataset.v; draw(); }));
    $('[data-m]', body)?.addEventListener('change', e => { pick = Number(e.target.value); draw(); });
  };
  draw();
}

function planner(body, d, year) {
  const plan = JSON.parse(JSON.stringify(d.budget));
  const groups = [['income', 'Income'], ['expense', 'Spending']];
  const cell = (key, i) => html`<td><input type="number" step="1" min="0" inputmode="decimal" data-k="${key}" data-i="${i}" value="${plan[key][i] || ''}" placeholder="0" aria-label="${key} ${MONTHS[i]}"></td>`;
  const sums = () => {
    for (const l of d.lines) { const el = $(`[data-sum="${CSS.escape(l.key)}"]`, body); if (el) el.textContent = money0(total(plan[l.key], 0, 12)); }
    for (const [g] of groups) { const el = $(`[data-gsum="${g}"]`, body); if (el) el.textContent = money0(d.lines.filter(l => l.group === g).reduce((t, l) => t + total(plan[l.key], 0, 12), 0)); }
  };
  mount(body, html`
    <div class="card" style="margin-bottom:12px"><div class="card-body row" style="flex-wrap:wrap;gap:8px">
      <button class="btn" data-fill-last>Start from ${year - 1}'s actual numbers…</button>
      <span class="small muted">Tip: type a yearly amount in the <b>Year</b> box of a line to spread it evenly over the 12 months.</span>
      <button class="btn primary" data-save style="margin-left:auto">Save budget</button></div></div>
    <div class="card"><div class="card-body flush"><div class="table-wrap"><table class="t bud-plan">
      <thead><tr><th>Line</th>${MONTHS.map(m => html`<th>${m}</th>`)}<th>Year</th></tr></thead>
      <tbody>${groups.map(([g, gl]) => html`<tr class="bud-group"><td colspan="14">${gl} <span class="muted" data-gsum="${g}"></span></td></tr>
        ${d.lines.filter(l => l.group === g).map(l => html`<tr><td class="bud-line">${l.label}<div class="small muted">last year ${money0(total(d.last_year[l.key], 0, 12))}</div></td>
          ${MONTHS.map((_, i) => cell(l.key, i))}
          <td><input type="number" step="1" min="0" class="bud-year" data-year-of="${l.key}" placeholder="${money0(total(plan[l.key], 0, 12))}" aria-label="${l.label} for the year"><div class="small muted num" data-sum="${l.key}"></div></td></tr>`)}`)}</tbody>
    </table></div></div></div>`);
  sums();
  $$('[data-k]', body).forEach(inp => inp.addEventListener('input', () => { plan[inp.dataset.k][Number(inp.dataset.i)] = r2(inp.value); sums(); }));
  $$('[data-year-of]', body).forEach(inp => inp.addEventListener('change', () => {
    const v = Number(inp.value);
    if (!(v >= 0) || inp.value === '') return;
    const each = Math.round(v / 12 * 100) / 100;
    plan[inp.dataset.yearOf] = MONTHS.map((_, i) => i < 11 ? each : r2(v - each * 11));
    $$(`[data-k="${CSS.escape(inp.dataset.yearOf)}"]`, body).forEach(c => { c.value = plan[inp.dataset.yearOf][Number(c.dataset.i)] || ''; });
    inp.value = ''; sums();
  }));
  $('[data-fill-last]', body).addEventListener('click', async () => {
    const appTotal = Object.values(d.last_year).flat().reduce((t, v) => t + v, 0);
    const useQb = d.qbo_last_year && (!appTotal || confirm(`Use ${year - 1}'s numbers from QuickBooks? (Cancel = this app's numbers)`));
    const pct = prompt(`Start from ${year - 1}'s actual numbers${useQb ? ' (QuickBooks)' : ''}. Adjust by what percent? (e.g. 5 for 5% more, -10 for 10% less, 0 for the same)`, '5');
    if (pct === null) return;
    const f = 1 + (Number(pct) || 0) / 100;
    const src = useQb ? d.qbo_last_year : d.last_year;
    for (const l of d.lines) plan[l.key] = (src[l.key] || Array(12).fill(0)).map(v => Math.round(v * f));
    $$('[data-k]', body).forEach(c => { c.value = plan[c.dataset.k][Number(c.dataset.i)] || ''; });
    sums();
    toast(`Filled from ${year - 1}${Number(pct) ? ` ${Number(pct) > 0 ? '+' : ''}${Number(pct)}%` : ''}. Adjust anything, then Save.`);
  });
  $('[data-save]', body).addEventListener('click', async () => {
    try { await PUT('/api/budget', { year, budget: plan }); toast('Budget saved'); location.replace(`#/budget?year=${year}&tab=compare`); }
    catch (e) { toast(e.message, 'error'); }
  });
}

function projectionTab(body, year, source) {
  mount(body, html`<div class="empty">Working it out…</div>`);
  GET('/api/budget/projection', { year, source }).then(p => {
    const yr = a => r2(a.reduce((t, v) => t + (v || 0), 0));
    const sumG = (g, o) => r2(p.lines.filter(l => l.group === g).reduce((t, l) => t + yr(o[l.key]), 0));
    const inc = { b: sumG('income', p.budget), p: sumG('income', p.projected) }, exp = { b: sumG('expense', p.budget), p: sumG('expense', p.projected) };
    const done = p.last_done + 1;
    const row = l => { const b = yr(p.budget[l.key]), pr = yr(p.projected[l.key]); if (!b && !pr) return '';
      const diff = r2(pr - b), good = l.group === 'expense' ? diff <= 0 : diff >= 0;
      return html`<tr><td>${l.label}</td><td class="num">${money0(yr(p.actual[l.key].slice(0, done)))}</td><td class="num">${money0(pr)}</td><td class="num">${b ? money0(b) : '—'}</td>
        <td class="num">${b ? html`<span class="badge ${good ? 'good' : 'bad'}">${diff >= 0 ? '+' : '−'}${money0(Math.abs(diff))}</span>` : ''}</td></tr>`; };
    mount(body, html`
      ${p.pace.length ? html`<div class="err-box" style="margin-bottom:12px">⚠️ This month, on pace to go over: ${p.pace.map((x, i) => html`${i ? '; ' : ''}<b>${x.label}</b> ${money0(x.so_far)} spent (${x.used_pct}% of budget with ${x.month_pct}% of the month gone)`)}</div>` : ''}
      ${p.flags.length ? html`<div class="note" style="margin-bottom:12px"><b>Heading for the year:</b> ${p.flags.map((x, i) => html`${i ? '; ' : ''}${x.label} ${x.kind === 'over' ? html`<span style="color:var(--bad)">over by ${money0(x.diff)}</span>` : html`<span style="color:var(--bad)">behind by ${money0(x.diff)}</span>`}`)}</div>`
        : p.has_budget ? html`<div class="note good" style="margin-bottom:12px">✓ Every line is on track for the year.</div>` : html`<div class="note" style="margin-bottom:12px">No budget for ${year} to compare with. <a href="#/budget?year=${year}&tab=plan">Set the budget</a>, or use the projection as a starting point.</div>`}
      <div class="grid g3" style="margin-bottom:16px">
        <div class="card"><div class="card-body"><div class="small muted">Income for ${year} (projected)</div><div class="stat">${money0(inc.p)}</div><div class="small">budget ${money0(inc.b)}</div></div></div>
        <div class="card"><div class="card-body"><div class="small muted">Spending (projected)</div><div class="stat">${money0(exp.p)}</div><div class="small">budget ${money0(exp.b)}</div></div></div>
        <div class="card"><div class="card-body"><div class="small muted">Profit (projected)</div><div class="stat">${money0(inc.p - exp.p)}</div><div class="small">budget ${money0(inc.b - exp.b)}</div></div></div></div>
      <div class="card"><div class="card-body flush"><div class="table-wrap"><table class="t bud-table">
        <thead><tr><th>Line</th><th class="num">So far (${done} mo)</th><th class="num">Projected year</th><th class="num">Budget</th><th class="num">Difference</th></tr></thead>
        <tbody><tr class="bud-group"><td colspan="5">Income</td></tr>${p.lines.filter(l => l.group === 'income').map(row)}
          <tr class="bud-group"><td colspan="5">Spending</td></tr>${p.lines.filter(l => l.group === 'expense').map(row)}</tbody></table></div></div></div>
      <p class="small muted">How it's worked out: finished months are what happened${p.source === 'quickbooks' ? ' (QuickBooks)' : ''}; the rest follow the last 3 months' pace, shaped by last year's seasons. Monitoring income uses today's monthly total (${money0(p.mrr)}/month)${p.backlog ? `, and ${money0(p.backlog)} of signed work not yet installed is added next month` : ''}.</p>
      <div class="row"><button class="btn" data-use>Use this projection as the ${year} budget…</button></div>`);
    $('[data-use]', body).addEventListener('click', async () => {
      if (!(await confirmDialog(`Replace the ${year} budget with this projection? You can still change any line afterwards.`, { okLabel: 'Use projection' }))) return;
      try { await PUT('/api/budget', { year, budget: p.projected }); toast('Budget set from the projection'); location.replace(`#/budget?year=${year}&tab=plan`); } catch (e) { toast(e.message, 'error'); }
    });
  }).catch(e => mount(body, html`<div class="err-box">${e.message}</div>`));
}

/** Dashboard card: this month's budget at a glance. */
export async function budgetCard(el) {
  if (!el) return;
  const s = await GET('/api/budget/summary').catch(() => null);
  if (!s) return el.remove();
  const line = (label, x, expense) => {
    const diff = r2(x.actual - x.budget);
    const good = expense ? diff <= 0 : diff >= 0;
    return html`<div class="row" style="justify-content:space-between"><span>${label}</span><span><b>${money0(x.actual)}</b> <span class="muted">/ ${money0(x.budget)}</span>
      ${x.budget ? html` <span class="badge ${good ? 'good' : 'bad'}">${diff >= 0 ? '+' : '−'}${money0(Math.abs(diff))}</span>` : ''}</span></div>`;
  };
  mount(el, html`<div class="card-head"><h2>Budget this month</h2><a class="small" href="#/budget">Details →</a></div><div class="card-body stack" style="gap:8px">
    ${s.has_budget ? html`${line('Income', s.income, false)}${line('Spending', s.expenses, true)}${line('Profit', s.net, false)}
      ${s.over.length ? html`<div class="small" style="color:var(--bad)">Over budget: ${s.over.map((o, i) => html`${i ? ', ' : ''}${o.label} (+${money0(o.over)})`)}</div>` : html`<div class="small muted">No spending category is over budget.</div>`}`
      : html`<div class="small muted">No budget set yet. <a href="#/budget?tab=plan">Set the budget</a>.</div>`}</div>`);
}
export { money };
