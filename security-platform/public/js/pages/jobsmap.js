// Jobs map: service calls on a map for a day or a week. Pins are colored by technician and
// numbered in the order of each tech's day; tap one for the details and directions.
// Technicians see their own jobs; the office can filter by tech and show unscheduled jobs.
import { html, mount, $, $$, fmtDate, fmtTime, badge, loading, esc, todayStr, addDays } from '../ui.js';
import { GET } from '../api.js';
import { can } from '../app.js';
import { loadLeaflet, pin, touchFriendly } from './map.js';

const RANGES = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'This week'], ['date', 'Pick a day']];
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const addressOf = c => [c.address, c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
/** Turn-by-turn directions in the phone's maps app (Apple Maps on iPhone, Google Maps elsewhere). */
export function directionsUrl(c) {
  const dest = addressOf(c) || (c.point ? `${c.point.lat},${c.point.lng}` : '');
  if (!dest) return '';
  return isIOS() ? `https://maps.apple.com/?daddr=${encodeURIComponent(dest)}` : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}

function rangeDates(range, day) {
  const t = todayStr();
  if (range === 'tomorrow') return [addDays(t, 1), addDays(t, 1)];
  if (range === 'week') { const d = new Date(`${t}T12:00:00`); const wd = (d.getDay() + 6) % 7; const mon = addDays(t, -wd); return [mon, addDays(mon, 6)]; }
  if (range === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(day || '')) return [day, day];
  return [t, t];
}

// Number each job in the order of its tech's day (1, 2, 3…), per day.
function numberJobs(calls) {
  const seq = {};
  for (const c of calls) {
    if (!c.scheduled_start) { c.seq = null; continue; }
    const k = `${c.scheduled_start.slice(0, 10)}|${c.technician_id || 0}`;
    seq[k] = (seq[k] || 0) + 1;
    c.seq = seq[k];
  }
}

function popupHtml(c) {
  const when = c.scheduled_start ? `${fmtDate(c.scheduled_start)} · ${fmtTime(c.scheduled_start)}` : 'Not scheduled yet';
  const dir = directionsUrl(c);
  return `<div class="jm-pop"><b>${esc(c.customer)}</b>${c.site_name ? ` <span class="muted">· ${esc(c.site_name)}</span>` : ''}
    <div>${esc(when)} · SC-${esc(c.number)}</div>
    <div>${esc(c.title || '')}</div>
    <div class="muted">${esc(addressOf(c))}</div>
    <div class="muted">${esc(c.tech_name || 'Unassigned')} · ${esc(c.status)}${c.priority === 'emergency' ? ' · <b style="color:var(--bad)">EMERGENCY</b>' : ''}</div>
    <div class="jm-actions"><a class="btn sm primary" href="#/calls/${c.id}">Open job</a>${dir ? ` <a class="btn sm" href="${esc(dir)}" target="_blank" rel="noopener">Directions</a>` : ''}${c.customer_phone ? ` <a class="btn sm" href="tel:${esc(c.customer_phone)}">Call</a>` : ''}</div></div>`;
}

/**
 * Draw jobs on a Leaflet map inside `el`. Returns { map, markers } (markers by call id).
 * opts: { office, offices, tiles, compact }
 */
export async function drawJobs(el, calls, { office, offices = [], tiles, compact = false } = {}) {
  const L = await loadLeaflet();
  const map = touchFriendly(L.map(el, { scrollWheelZoom: !compact, zoomControl: !compact }), el);
  L.tileLayer(tiles || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const pts = [];
  for (const o of offices.length ? offices : office ? [{ ...office, name: 'Office', kind: 'office' }] : []) {
    L.marker([o.lat, o.lng], { icon: pin(L, '#0f172a', o.kind === 'warehouse' ? '🏭' : '🏢', 'office'), title: o.name }).addTo(map).bindPopup(o.name); pts.push([o.lat, o.lng]);
  }
  const markers = {};
  const routes = {};
  for (const c of calls) {
    if (!c.point) continue;
    const cls = ['jobpin', c.status === 'completed' ? 'done' : '', c.priority === 'emergency' ? 'emergency' : '', c.scheduled_start ? '' : 'unscheduled'].filter(Boolean).join(' ');
    const m = L.marker([c.point.lat, c.point.lng], { icon: pin(L, c.color || '#64748b', c.seq ? String(c.seq) : '?', cls), title: c.customer, riseOnHover: true }).addTo(map);
    m.bindPopup(popupHtml(c), { maxWidth: 280 });
    markers[c.id] = m;
    pts.push([c.point.lat, c.point.lng]);
    if (c.scheduled_start && c.technician_id) (routes[`${c.scheduled_start.slice(0, 10)}|${c.technician_id}`] ||= { color: c.color, pts: [] }).pts.push([c.point.lat, c.point.lng]);
  }
  // A light line through each tech's jobs, in order.
  for (const r of Object.values(routes)) if (r.pts.length > 1) L.polyline(r.pts, { color: r.color || '#64748b', weight: 3, opacity: 0.45, dashArray: '6 6' }).addTo(map);
  if (pts.length) map.fitBounds(pts, { padding: [36, 36], maxZoom: 14 }); else map.setView([39.5, -98.35], 4);
  setTimeout(() => map.invalidateSize(), 50);
  return { map, markers };
}

export async function render(view, _, query = {}) {
  const f = { range: query.range || 'today', day: query.day || '', tech: query.tech || '', open: query.open === '1', unscheduled: query.unscheduled === '1' };
  const office = can.staff() && !can.tech();
  loading(view);
  const [from, to] = rangeDates(f.range, f.day);
  const d = await GET('/api/jobs-map', { from, to, ...(f.tech ? { technician_id: f.tech } : {}), ...(f.open ? { open: '1' } : {}), ...(f.unscheduled ? { unscheduled: '1' } : {}) });
  numberJobs(d.calls);
  const mapped = d.calls.filter(c => c.point);
  const label = from === to ? (from === todayStr() ? 'Today' : fmtDate(from)) : `${fmtDate(from)} – ${fmtDate(to)}`;
  const go = patch => { const q = { ...f, ...patch }; const s = new URLSearchParams(Object.entries({ range: q.range, day: q.day, tech: q.tech, open: q.open ? '1' : '', unscheduled: q.unscheduled ? '1' : '' }).filter(([, v]) => v)); location.replace(`#/jobs-map${s.toString() ? `?${s}` : ''}`); };

  // Side list, grouped by day then by tech.
  const groups = [];
  for (const c of d.calls) {
    const day = c.scheduled_start ? c.scheduled_start.slice(0, 10) : 'unscheduled';
    let g = groups.find(x => x.day === day);
    if (!g) groups.push(g = { day, items: [] });
    g.items.push(c);
  }

  mount(view, html`
    <div class="page-head"><div><h1>Jobs map</h1><div class="sub">${label} · ${d.calls.length} job${d.calls.length === 1 ? '' : 's'}${d.missing ? ` · ${d.missing} not on the map` : ''}</div></div>
      <div class="actions"><a class="btn" href="#/calls">List</a>${can.manage() ? html`<a class="btn" href="#/map">Live map (trucks)</a>` : ''}</div></div>
    <div class="filters">
      <div class="seg" data-range>${RANGES.map(([v, l]) => html`<button data-v="${v}" class="${f.range === v ? 'on' : ''}">${l}</button>`)}</div>
      ${f.range === 'date' ? html`<input type="date" data-day value="${f.day || todayStr()}" aria-label="Day">` : ''}
      ${office ? html`<select data-tech aria-label="Technician"><option value="">All technicians</option><option value="none" ${f.tech === 'none' ? 'selected' : ''}>Unassigned</option>${d.technicians.map(t => html`<option value="${t.id}" ${String(t.id) === f.tech ? 'selected' : ''}>${t.name}</option>`)}</select>` : ''}
      <label class="check-row small"><input type="checkbox" data-open ${f.open ? 'checked' : ''}> <span>Open jobs only</span></label>
      ${office ? html`<label class="check-row small"><input type="checkbox" data-unsched ${f.unscheduled ? 'checked' : ''}> <span>Also show unscheduled</span></label>` : ''}
    </div>
    ${d.missing ? html`<div class="note small" style="margin-bottom:12px">📍 ${d.missing} job${d.missing === 1 ? '' : 's'} can't be shown: the address hasn't been found on the map yet.${d.can_lookup ? html` <a href="#/settings?tab=tracking">Look up addresses</a> (Settings → Tracking &amp; maps).` : ' Ask the office to check the address.'}</div>` : ''}
    <div class="map-layout">
      <div class="card map-card"><div class="livemap" data-map role="region" aria-label="Map of jobs"></div></div>
      <div class="stack jm-list" style="gap:10px">${groups.length ? groups.map(g => html`<div class="card"><div class="card-head"><h2>${g.day === 'unscheduled' ? 'Not scheduled yet' : g.day === todayStr() ? 'Today' : fmtDate(g.day)}</h2><span class="small muted">${g.items.length}</span></div>
          <div class="card-body flush">${g.items.map(c => html`<button class="jm-item" data-focus="${c.id}" ${c.point ? '' : 'disabled'}>
            <span class="jm-num" style="--c:${c.color || '#64748b'}">${c.seq || '?'}</span>
            <span class="jm-main"><b>${c.scheduled_start ? fmtTime(c.scheduled_start) : 'Unscheduled'}</b> ${c.customer}
              <span class="small muted">${c.title || ''}${c.point ? '' : ' · not on map'}</span>
              <span class="small muted">${c.tech_name || 'Unassigned'} · ${c.status}</span></span>
            ${c.priority === 'emergency' ? badge('emergency', 'bad') : ''}</button>`)}</div></div>`)
        : html`<div class="card"><div class="empty">No jobs ${f.range === 'week' ? 'this week' : label === 'Today' ? 'today' : `on ${label}`}.</div></div>`}</div>
    </div>`);

  $('[data-range]', view).addEventListener('click', e => { if (e.target.dataset.v) go({ range: e.target.dataset.v, day: e.target.dataset.v === 'date' ? (f.day || todayStr()) : '' }); });
  $('[data-day]', view)?.addEventListener('change', e => go({ day: e.target.value }));
  $('[data-tech]', view)?.addEventListener('change', e => go({ tech: e.target.value }));
  $('[data-open]', view).addEventListener('change', e => go({ open: e.target.checked }));
  $('[data-unsched]', view)?.addEventListener('change', e => go({ unscheduled: e.target.checked }));

  let drawn;
  try { drawn = await drawJobs($('[data-map]', view), d.calls, { office: d.office, offices: d.offices, tiles: d.tiles }); }
  catch (e) { mount($('[data-map]', view), html`<div class="empty">${e.message}</div>`); return; }
  $$('[data-focus]', view).forEach(b => b.addEventListener('click', () => {
    const m = drawn.markers[b.dataset.focus];
    if (!m) return;
    drawn.map.setView(m.getLatLng(), Math.max(drawn.map.getZoom(), 14));
    m.openPopup();
    if (window.innerWidth < 900) $('[data-map]', view).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  void mapped;
}

/** Dashboard card: today's jobs on a small map. */
export async function jobsMapCard(el) {
  const d = await GET('/api/jobs-map', { from: todayStr(), to: todayStr() }).catch(() => null);
  if (!d) { mount(el, html`<div class="card-body muted">The map couldn't be loaded.</div>`); return; }
  numberJobs(d.calls);
  const shown = d.calls.filter(c => c.point).length;
  mount(el, html`<div class="card-head"><h2>Today's jobs on the map</h2><a href="#/jobs-map" class="small">Open map →</a></div>
    ${d.calls.length ? html`<div class="dash-map" data-mini></div>${shown < d.calls.length ? html`<div class="card-body small muted">${d.calls.length - shown} job${d.calls.length - shown === 1 ? '' : 's'} not on the map (address not found).</div>` : ''}`
      : html`<div class="empty">No jobs today.</div>`}`);
  if (!d.calls.length) return;
  try { await drawJobs($('[data-mini]', el), d.calls, { office: d.office, offices: d.offices, tiles: d.tiles, compact: true }); } catch { /* the rest of the dashboard still works */ }
}
