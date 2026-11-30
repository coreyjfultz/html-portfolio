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
  const tab = query.tab === 'plan' ? 'plan' : 'compare';
  const d = await GET('/api/budget', { year });
  const now = new Date(d.today + 'T12:00:00');
  const hasBudget = Object.values(d.budget).some(a => a.some(Boolean));
  const go = q => location.replace(`#/budget?${new URLSearchParams({ year, tab, ...q })}`);
  mount(view, html`
    <div class="page-head"><div><h1>Budget</h1><div class="sub">What you plan to bring in and spend, against what actually happened</div></div>
      <div class="actions"><select data-year aria-label="Year">${[thisYear - 2, thisYear - 1, thisYear, thisYear + 1].map(y => html`<option ${y === year ? raw('selected') : ''}>${y}</option>`)}</select></div></div>
    <div class="tabs"><button class="${tab === 'compare' ? 'on' : ''}" data-tab="compare">Budget vs actual</button><button class="${tab === 'plan' ? 'on' : ''}" data-tab="plan">Set the budget</button></div>
    <div data-body></div>`);
  $('[data-year]', view).addEventListener('change', e => go({ year: e.target.value }));
  $$('[data-tab]', view).forEach(b => b.addEventListener('click', () => go({ tab: b.dataset.tab })));
  const body = $('[data-body]', view);
  if (tab === 'plan') return planner(body, d, year);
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
    const pct = prompt(`Start from ${year - 1}'s actual numbers. Adjust by what percent? (e.g. 5 for 5% more, -10 for 10% less, 0 for the same)`, '5');
    if (pct === null) return;
    const f = 1 + (Number(pct) || 0) / 100;
    for (const l of d.lines) plan[l.key] = d.last_year[l.key].map(v => Math.round(v * f));
    $$('[data-k]', body).forEach(c => { c.value = plan[c.dataset.k][Number(c.dataset.i)] || ''; });
    sums();
    toast(`Filled from ${year - 1}${Number(pct) ? ` ${Number(pct) > 0 ? '+' : ''}${Number(pct)}%` : ''}. Adjust anything, then Save.`);
  });
  $('[data-save]', body).addEventListener('click', async () => {
    try { await PUT('/api/budget', { year, budget: plan }); toast('Budget saved'); location.replace(`#/budget?year=${year}&tab=compare`); }
    catch (e) { toast(e.message, 'error'); }
  });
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
