// Move customers to an office in bulk, by city or ZIP (e.g. everyone around Cambridge to the
// Cambridge office). Pick the office, type or click cities / ZIPs, preview who matches, untick
// anyone who shouldn't move, then move them. Their unstarted jobs and draft quotes move too.
import { html, mount, $, $$, openModal, toast, confirmDialog, badge } from '../ui.js';
import { GET, POST } from '../api.js';
import { officeChoices } from '../officefilter.js';

const AREA_CHIPS = 40;

export async function openOfficeMove(onDone) {
  const offices = await officeChoices();
  if (offices.length < 2) { toast('Add a second office first (Offices & warehouses).', 'error'); return; }
  const { el, close } = openModal({
    title: 'Move customers to an office', size: 'wide',
    body: html`
      <p class="small muted" style="margin-top:0">Pick the office, then the cities or ZIP codes it serves. A customer matches when their service address
        (or billing address, if they have no service address) or any of their sites is in one of them. Check the list, untick anyone who shouldn't move, then move them.
        Their jobs that haven't started and their draft quotes move too.</p>
      <div class="form-grid">
        <div class="field"><label for="om-to">Move to</label><select id="om-to" data-to>${offices.map(o => html`<option value="${o.id}">${o.name}</option>`)}</select></div>
        <div class="field"><label for="om-from">Only customers now at</label><select id="om-from" data-from>
          <option value="">Any other office</option>${offices.map(o => html`<option value="${o.id}">${o.name}</option>`)}<option value="none">No office set</option></select></div>
        <div class="field full"><label for="om-cities">Cities</label><input type="text" id="om-cities" data-cities placeholder="e.g. Cambridge City, Richmond, Hagerstown (separate with commas)">
          <div class="help">Not case sensitive. Click a city below to add it.</div></div>
        <div class="field full"><label for="om-zips">ZIP codes</label><input type="text" id="om-zips" data-zips placeholder="e.g. 47327, 47374, 473 (separate with commas)">
          <div class="help">A full ZIP, or its first 3 or 4 digits for every ZIP that starts with them (473 = 47301 to 47399).</div></div>
        <label class="check-row small full"><input type="checkbox" data-inactive> <span>Include inactive customers</span></label>
      </div>
      <div data-areas class="small" style="margin:10px 0"></div>
      <div class="row" style="gap:8px"><button class="btn" data-preview>Preview who matches</button><span class="small muted" data-om-count></span></div>
      <div data-result style="margin-top:12px"></div>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn primary" data-move disabled>Move customers</button>`,
  });
  const to = $('[data-to]', el), from = $('[data-from]', el), cities = $('[data-cities]', el), zips = $('[data-zips]', el), inactive = $('[data-inactive]', el);
  const moveBtn = $('[data-move]', el);
  let rows = [];

  // "Any other office" by default: start "Move to" on an office other than the main one.
  if (offices.length > 1) to.value = String(offices.find(o => !o.is_main)?.id ?? offices[0].id);

  const add = (input, v) => {
    const have = input.value.split(',').map(s => s.trim()).filter(Boolean);
    if (!have.some(h => h.toLowerCase() === v.toLowerCase())) have.push(v);
    input.value = have.join(', ');
  };
  const loadAreas = async () => {
    const a = await GET('/api/customers/office-areas', { from_office_id: from.value, exclude_office_id: to.value, include_inactive: inactive.checked ? '1' : '' }).catch(() => null);
    if (!a) return;
    mount($('[data-areas]', el), html`
      ${a.cities.length ? html`<div class="muted" style="margin-bottom:4px">Cities of customers not yet at ${to.selectedOptions[0].textContent} (how many):</div>
        <div class="chips areas">${a.cities.slice(0, AREA_CHIPS).map(c => html`<button type="button" class="chip" data-city="${c.city}">${c.city} <span class="muted">${c.n}</span></button>`)}</div>` : html`<span class="muted">No customer addresses to go by.</span>`}
      ${a.zips.length ? html`<div class="muted" style="margin:8px 0 4px">ZIP codes:</div>
        <div class="chips areas">${a.zips.slice(0, AREA_CHIPS).map(z => html`<button type="button" class="chip" data-zip="${z.zip}">${z.zip} <span class="muted">${z.n}</span></button>`)}</div>` : ''}`);
    $$('[data-city]', el).forEach(b => b.addEventListener('click', () => { add(cities, b.dataset.city); clearResult(); }));
    $$('[data-zip]', el).forEach(b => b.addEventListener('click', () => { add(zips, b.dataset.zip); clearResult(); }));
  };
  const clearResult = () => { rows = []; mount($('[data-result]', el), ''); $('[data-om-count]', el).textContent = ''; moveBtn.disabled = true; moveBtn.textContent = 'Move customers'; };
  const chosen = () => $$('[data-pick]', el).filter(x => x.checked).map(x => Number(x.dataset.pick));
  const updateBtn = () => {
    const n = chosen().length;
    moveBtn.disabled = !n;
    moveBtn.textContent = n ? `Move ${n} customer${n === 1 ? '' : 's'} to ${to.selectedOptions[0].textContent}` : 'Move customers';
  };

  const preview = async () => {
    try {
      const r = await POST('/api/customers/office-move/preview', { office_id: to.value, from_office_id: from.value, cities: cities.value, zips: zips.value, include_inactive: inactive.checked });
      rows = r.rows;
      $('[data-om-count]', el).textContent = `${r.count} customer${r.count === 1 ? '' : 's'} match`;
      mount($('[data-result]', el), rows.length ? html`
        <div class="row small" style="gap:12px;margin-bottom:6px"><a href="#" data-all>Tick all</a><a href="#" data-none>Untick all</a>
          ${rows.some(x => x.partly) ? html`<span class="muted">⚠ marks customers with other places outside these areas: check them.</span>` : ''}</div>
        <div class="table-wrap" style="max-height:340px;overflow:auto"><table class="t"><thead><tr><th></th><th>Customer</th><th>Now at</th><th>Matched on</th></tr></thead>
          <tbody>${rows.map(x => html`<tr>
            <td><input type="checkbox" data-pick="${x.id}" checked aria-label="Move ${x.name}"></td>
            <td><a href="#/customers/${x.id}" target="_blank" rel="noopener"><b>${x.name}</b></a>${x.status !== 'active' ? html` ${badge(x.status)}` : ''}</td>
            <td>${x.office || html`<span class="muted">no office</span>`}</td>
            <td class="small">${x.partly ? '⚠ ' : ''}${x.matched}</td></tr>`)}</tbody></table></div>`
        : html`<div class="muted small">Nobody matches. Check the spelling, or try ZIP codes.</div>`);
      $$('[data-pick]', el).forEach(x => x.addEventListener('change', updateBtn));
      $('[data-all]', el)?.addEventListener('click', e => { e.preventDefault(); $$('[data-pick]', el).forEach(x => { x.checked = true; }); updateBtn(); });
      $('[data-none]', el)?.addEventListener('click', e => { e.preventDefault(); $$('[data-pick]', el).forEach(x => { x.checked = false; }); updateBtn(); });
      updateBtn();
    } catch (e) { toast(e.message, 'error'); }
  };

  $('[data-preview]', el).addEventListener('click', preview);
  for (const i of [cities, zips]) i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); preview(); } });
  for (const i of [cities, zips]) i.addEventListener('input', clearResult);
  to.addEventListener('change', () => { clearResult(); loadAreas(); });
  from.addEventListener('change', () => { clearResult(); loadAreas(); });
  inactive.addEventListener('change', () => { clearResult(); loadAreas(); });
  moveBtn.addEventListener('click', async () => {
    const ids = chosen();
    const name = to.selectedOptions[0].textContent;
    if (!ids.length || !await confirmDialog(`Move ${ids.length} customer${ids.length === 1 ? '' : 's'} to ${name}? Their jobs that haven't started and their draft quotes move too. You can move anyone back later.`, { okLabel: 'Move them' })) return;
    try {
      const r = await POST('/api/customers/office-move', { office_id: to.value, ids });
      toast(`Moved ${r.moved} customer${r.moved === 1 ? '' : 's'} to ${r.office}${r.jobs ? `, with ${r.jobs} open job${r.jobs === 1 ? '' : 's'}` : ''}${r.quotes ? ` and ${r.quotes} draft quote${r.quotes === 1 ? '' : 's'}` : ''}`);
      close();
      onDone?.();
    } catch (e) { toast(e.message, 'error'); }
  });
  await loadAreas();
}
