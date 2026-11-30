// Proposal → "Will this job make money?" (internal; never shown to the customer). Pick the kind of
// work, who's likely to go and for how long; costs are today's: equipment at cost, each person's
// hourly cost, truck miles at today's gas price, plus other costs. Compared with similar past jobs.
import { html, raw, mount, $, $$, money, money0, badge, toast } from '../ui.js';
import { GET, POST, R } from '../api.js';

const CATS = ['camera', 'alarm', 'fire alarm', 'sprinkler', 'extinguisher', 'access control', 'other'];
const VERDICT = { profitable: ['Profitable', 'good'], 'below target': ['Below target', 'warn'], 'loses money': ['Loses money', 'bad'], 'no price yet': ['No price yet', ''] };

export async function estimateCard(el, p, { editable }) {
  if (!el) return;
  let e;
  try { e = await GET(`/api/proposals/${p.id}/estimate`); } catch { el.remove(); return; }
  const st = { category: p.category || '', crew: e.crew_ids, crew_size: e.crew_size, hours: e.hours || '', miles: p.est_miles ?? '', other: p.est_other_costs ?? '' };
  const draw = () => {
    const [vLabel, vCls] = VERDICT[e.verdict] || [e.verdict, ''];
    mount(el, html`<div class="card-head"><div><h2>Will this job make money?</h2><div class="small muted">Internal estimate from today's costs. The customer never sees this.</div></div>${badge(vLabel, vCls)}</div>
      <div class="card-body est-grid">
        <form class="stack" data-est style="gap:10px">
          <div class="field"><label for="e_cat">Kind of work</label><select id="e_cat" name="category" ${editable ? '' : raw('disabled')}><option value="">Choose…</option>${CATS.map(c => html`<option ${c === st.category ? raw('selected') : ''}>${c}</option>`)}</select></div>
          <div class="field"><label>Who will likely go</label><div class="refs-pick">${e.techs.map(t => html`<label class="refs-opt"><input type="checkbox" value="${t.id}" data-crew ${st.crew.includes(t.id) ? raw('checked') : ''} ${editable ? '' : raw('disabled')}> <span>${t.name}${e.show_rates ? html` <span class="muted">${t.rate ? `${money0(t.rate)}/h` : 'no cost set'}</span>` : ''}</span></label>`)}</div>
            <span class="help">Not sure yet? Leave everyone unticked and set the crew size: the average technician cost is used.${e.show_rates ? ` (${money(e.avg_rate)}/h)` : ''}</span></div>
          <div class="form-grid">
            <div class="field"><label for="e_size">Crew size</label><input id="e_size" name="crew_size" type="number" min="1" step="1" value="${st.crew.length || st.crew_size}" ${st.crew.length || !editable ? raw('disabled') : ''}></div>
            <div class="field"><label for="e_h">Hours on site, each</label><input id="e_h" name="hours" type="number" min="0" step="0.25" value="${st.hours}" ${editable ? '' : raw('disabled')}></div>
            <div class="field"><label for="e_mi">Round-trip miles</label>
              ${st.editMiles || e.miles_typed || e.auto_miles == null
                ? html`<input id="e_mi" name="miles" type="number" min="0" step="0.1" value="${st.miles}" placeholder="${e.auto_miles ?? 'miles'}" ${editable ? '' : raw('disabled')}>
                  <span class="help">${e.auto_miles != null ? html`Worked out: ${e.auto_miles} mi. ${editable ? html`<a href="#" data-automiles>Use that</a>` : ''}` : e.miles_problem || ''}</span>`
                : html`<div class="auto-miles"><b>${e.auto_miles} mi</b> <span class="small muted">from the office and back, ${e.miles_how}</span>${editable ? html` <a href="#" class="small" data-editmiles>change</a>` : ''}</div><input type="hidden" name="miles" value="">`}</div>
            <div class="field"><label for="e_o">Other costs</label><input id="e_o" name="other" type="number" min="0" step="1" value="${st.other}" placeholder="Permits, lift…" ${editable ? '' : raw('disabled')}></div>
          </div>
          ${editable ? html`<div><button class="btn primary" type="submit">Save estimate</button></div>` : ''}
        </form>
        <div>
          <table class="t est-table"><tbody>
            <tr><td>Price (before tax)</td><td class="num"><b>${money(e.price)}</b></td></tr>
            <tr><td>Equipment & materials at cost${e.missing_costs ? html`<div class="small" style="color:var(--warn)">${e.missing_costs} line${e.missing_costs === 1 ? ' has' : 's have'} no cost (labor/service lines are fine)</div>` : ''}</td><td class="num">− ${money(e.materials)}</td></tr>
            <tr><td>Labor: ${e.show_rates ? e.crew.map(c => `${c.name} ${c.hours} h × ${money0(c.rate)}`).join(', ') : `${e.crew.map(c => c.name).join(', ')}`}<div class="small muted">${e.hours} h on site + ${e.drive_hours} h driving, each${e.show_rates ? '' : ' · combined cost of the crew'}</div></td><td class="num">− ${money(e.labor)}</td></tr>
            <tr><td>Truck: ${e.miles} mi × ${money(e.rates.per_mile)}<div class="small muted">gas ${money(e.rates.gas)} ÷ ${e.rates.mpg} mpg + ${money(e.rates.wear)} wear</div></td><td class="num">− ${money(e.truck)}</td></tr>
            ${e.other ? html`<tr><td>Other costs</td><td class="num">− ${money(e.other)}</td></tr>` : ''}
            <tr class="est-total"><td>Profit</td><td class="num" style="color:${e.profit < 0 ? 'var(--bad)' : 'var(--good)'}">${money(e.profit)}${e.margin != null ? html`<div class="small">${e.margin}% margin (target ${e.target}%)</div>` : ''}</td></tr>
          </tbody></table>
          ${e.recurring ? html`<p class="small" style="margin:10px 0 0">Plus monitoring/service: <b>${money(e.recurring.monthly)}/month</b>${e.recurring.over_term ? ` (${money0(e.recurring.over_term)} over ${e.recurring.term} months)` : ''}. Counted separately.</p>` : ''}
          ${e.history ? html`<div class="note small" style="margin-top:12px">📊 <b>${e.history.jobs} ${e.history.category} install${e.history.jobs === 1 ? '' : 's'}</b> in the last 12 months:
              ${e.history.avg_margin != null ? html`average margin <b>${e.history.avg_margin}%</b>, ` : ''}about <b>${e.history.avg_hours_on_site} h</b> on site with ${e.history.avg_crew} ${e.history.avg_crew > 1.4 ? 'people' : 'person'}${e.history.losses ? html`, <b style="color:var(--bad)">${e.history.losses} lost money</b>` : ''}.
              ${e.history.overrun != null && Math.abs(e.history.overrun) >= 10 ? html` They took <b>${Math.abs(e.history.overrun)}% ${e.history.overrun > 0 ? 'longer' : 'less time'}</b> than booked.` : ''}</div>`
            : st.category ? html`<p class="small muted">No finished ${st.category} installs yet to compare with.</p>` : ''}
        </div></div>`);
    if (!editable) return;
    const form = $('[data-est]', el);
    let timer;
    const read = () => {
      st.category = form.category.value;
      st.crew = $$('[data-crew]:checked', form).map(i => Number(i.value));
      st.crew_size = Number(form.crew_size.value) || 1;
      st.hours = form.hours.value; st.miles = form.miles.value; st.other = form.other.value;
    };
    const recalc = () => { clearTimeout(timer); timer = setTimeout(async () => {
      read();
      try { e = await POST(`/api/proposals/${p.id}/estimate`, { category: st.category, crew: st.crew, crew_size: st.crew_size, hours: st.hours || 0, miles: st.miles === '' ? null : st.miles, other: st.other || 0 }); } catch (x) { toast(x.message, 'error'); return; }
      const focus = document.activeElement?.name || document.activeElement?.value;
      draw();
      if (focus) $(`[name="${focus}"]`, el)?.focus();
    }, 350); };
    $('[data-editmiles]', el)?.addEventListener('click', ev => { ev.preventDefault(); st.editMiles = true; st.miles = e.auto_miles ?? ''; draw(); $('#e_mi', el)?.focus(); });
    $('[data-automiles]', el)?.addEventListener('click', ev => { ev.preventDefault(); st.editMiles = false; st.miles = ''; form.miles.value = ''; recalc(); });
    form.addEventListener('input', recalc);
    form.addEventListener('change', recalc);
    form.addEventListener('submit', async ev => {
      ev.preventDefault(); read();
      try {
        await R.update('proposals', p.id, { category: st.category || null, est_crew: JSON.stringify(st.crew), est_crew_size: st.crew.length || st.crew_size, est_hours: st.hours || null, est_miles: st.miles === '' ? null : st.miles, est_other_costs: st.other || null });
        Object.assign(p, { category: st.category });
        toast('Estimate saved. When it’s signed, the install job gets these hours and the suggested crew.');
      } catch (x) { toast(x.message, 'error'); }
    });
  };
  draw();
}
