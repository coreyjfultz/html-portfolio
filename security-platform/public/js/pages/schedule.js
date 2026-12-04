// Dispatch board: day, week and month views. Technicians who are off (approved time off) and
// company holidays show as "Out" so nobody books into them by accident. Drag jobs to reschedule.
import { html, mount, $, $$, fmtTime, todayStr, addDays, openForm, toast, loading, saveWithConflictCheck } from '../ui.js';
import { R, GET } from '../api.js';
import { can } from '../app.js';
import { officeChoices, startingOffice, officeSelect, bindOffice } from '../officefilter.js';

const helpersOf = c => { try { return JSON.parse(c.helper_ids || '[]'); } catch { return []; } };

const OPEN = 'new,scheduled,in progress,on hold';
const mondayOf = d => { const dt = new Date(d + 'T12:00:00'); const wd = (dt.getDay() + 6) % 7; return addDays(d, -wd); };
const DAY_START = 6, DAY_END = 20, HOUR_PX = 48; // day view: 6am–8pm
const fmtD = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', o);
const remember = m => { try { localStorage.setItem('dispatch-view', m); } catch { /* private mode */ } };
const remembered = () => { try { return localStorage.getItem('dispatch-view'); } catch { return null; } };

export async function render(view, _, query) {
  let mode = ['day', 'week', 'month'].includes(query.view) ? query.view : remembered() || 'week';
  let anchor = query.date || query.week || todayStr();
  const offices = await officeChoices();
  let officeId = startingOffice('schedule', query, offices);
  mount(view, html`
    <div class="page-head"><div><h1>Dispatch board</h1><div class="sub" data-range></div></div>
      <div class="actions">
        ${officeSelect(offices)}
        <div class="seg" data-mode>${[['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([v, l]) => html`<button data-v="${v}">${l}</button>`)}</div>
        <button class="btn" data-prev aria-label="Previous">‹</button><button class="btn" data-today>Today</button><button class="btn" data-next aria-label="Next">›</button>
        ${can.createCalls() ? html`<button class="btn primary" data-new>+ Service call</button>` : ''}</div></div>
    <div data-body></div>`);
  const body = $('[data-body]', view);

  const range = () => {
    if (mode === 'day') return [anchor, anchor];
    if (mode === 'week') { const s = mondayOf(anchor); return [s, addDays(s, 6)]; }
    const s = mondayOf(`${anchor.slice(0, 7)}-01`);
    return [s, addDays(s, 41)];
  };

  const load = async () => {
    $$('[data-mode] button', view).forEach(b => b.classList.toggle('on', b.dataset.v === mode));
    loading(body);
    const [from, to] = range();
    const byOffice = officeId ? { office_id: officeId } : {};
    const [allTechs, calls, unscheduled, out, holidays] = await Promise.all([
      R.list('technicians', { active: 1 }),
      R.list('service_calls', { from, to, status__not: 'cancelled', limit: 2000, ...byOffice }),
      R.list('service_calls', { scheduled_start__null: '1', status__in: OPEN, ...byOffice }),
      GET(`/api/time-off/out?from=${from}&to=${to}`).catch(() => []),
      GET(`/api/holidays?from=${from}&to=${to}`).catch(() => []),
    ]);
    // One office's board: its technicians, plus anyone from elsewhere booked on its jobs.
    const lent = new Set(calls.flatMap(c => [c.technician_id, ...helpersOf(c)]).filter(Boolean));
    const techs = officeId ? allTechs.filter(t => String(t.office_id) === String(officeId) || !t.office_id || lent.has(t.id)) : allTechs;
    const today = todayStr();
    $('[data-range]', view).textContent = mode === 'day' ? `${fmtD(anchor, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · drag a job to another technician or time`
      : mode === 'week' ? `Week of ${fmtD(from, { month: 'long', day: 'numeric', year: 'numeric' })} · drag jobs between technicians and days to reschedule`
        : `${fmtD(`${anchor.slice(0, 7)}-01`, { month: 'long', year: 'numeric' })} · drag a job to another day`;

    // Who's out: approved time off for a technician on a day (all day, or part of it).
    const outOf = (techId, day) => techId ? out.find(o => o.technician_id === techId && o.starts_at.slice(0, 10) <= day && o.ends_at.slice(0, 10) >= day) : null;
    const holidayOn = day => holidays.find(h => h.date === day);
    const outLabel = o => o.all_day || o.starts_at.slice(0, 10) !== o.ends_at.slice(0, 10) ? 'Out' : `Out ${fmtTime(o.starts_at)}–${fmtTime(o.ends_at)}`;
    const onDay = (c, day) => c.scheduled_start?.slice(0, 10) === day;
    const forTech = (c, techId) => (c.technician_id ?? null) === techId || (techId && helpersOf(c).includes(techId));
    const job = (c, { compact = false } = {}) => html`<a class="job ${c.status === 'completed' ? 'done' : ''} ${c.priority === 'emergency' ? 'emergency' : ''} ${compact ? 'compact' : ''}" style="--c:${c.technician_color || '#94a3b8'}"
        href="#/calls/${c.id}" draggable="${can.schedule() ? 'true' : 'false'}" data-job="${c.id}" title="${c.title}${c.technician_id_label ? ` — ${c.technician_id_label}` : ''}">
        <span class="tm">${c.scheduled_start ? fmtTime(c.scheduled_start) : ''}</span> ${c.priority === 'emergency' ? '🚨 ' : ''}${c.customer_id_label}
        ${compact ? '' : html`<div class="muted">${c.title}${c.duration_hours ? ` · ${c.duration_hours}h` : ''}${c.status === 'completed' ? ' · ✓' : ''}</div>`}</a>`;
    const lanes = [...techs.map(t => ({ id: t.id, name: t.name, color: t.color })), { id: null, name: 'Unassigned', color: '#94a3b8' }];

    if (window.innerWidth < 860) {
      const days = [...Array(Math.round((new Date(to) - new Date(from)) / 864e5) + 1)].map((_, i) => addDays(from, i)).filter(d => mode !== 'month' || d.slice(0, 7) === anchor.slice(0, 7));
      mount(body, html`<div class="day-list">${days.map(d => {
        const jobs = calls.filter(c => onDay(c, d)).sort((a, b) => a.scheduled_start.localeCompare(b.scheduled_start));
        const offs = techs.filter(t => outOf(t.id, d));
        if (mode === 'month' && !jobs.length && !offs.length && !holidayOn(d)) return '';
        return html`<div class="day"><h3 style="${d === today ? 'color:var(--primary)' : ''}">${fmtD(d, { weekday: 'long', month: 'short', day: 'numeric' })}${holidayOn(d) ? html` <span class="badge warn">${holidayOn(d).name}</span>` : ''}</h3>
          ${offs.length ? html`<div class="out-tag" style="margin-bottom:6px">🌴 Out: ${offs.map(t => t.name).join(', ')}</div>` : ''}
          ${jobs.length ? jobs.map(c => html`${job(c)}<div class="small muted" style="margin:-3px 0 8px 8px">${c.technician_id_label || 'Unassigned'}</div>`) : html`<div class="muted small">No jobs</div>`}</div>`;
      })}</div>${unscheduledBlock(unscheduled, job)}`);
      return;
    }

    if (mode === 'week') {
      const days = [...Array(7)].map((_, i) => addDays(from, i));
      mount(body, html`<div class="sched-scroll"><div class="sched">
          <div class="hd">Technician</div>
          ${days.map(d => html`<div class="hd ${d === today ? 'today' : ''} ${holidayOn(d) ? 'holiday' : ''}"><a href="#/schedule?view=day&date=${d}">${fmtD(d, { weekday: 'short', month: 'numeric', day: 'numeric' })}</a>${holidayOn(d) ? html`<div class="small">🎉 ${holidayOn(d).name}</div>` : ''}</div>`)}
          ${lanes.map(l => {
            const hours = calls.filter(c => forTech(c, l.id)).reduce((s, c) => s + (c.duration_hours || 0), 0);
            const pct = Math.min(100, Math.round(hours / 40 * 100));
            return html`<div class="tech"><span><span class="dot" style="background:${l.color}"></span> ${l.name}</span>
                ${l.id ? html`<div class="small muted">${hours} h booked / 40</div><div class="load-bar ${hours > 40 ? 'over' : ''}"><span style="width:${pct}%"></span></div>` : ''}</div>
              ${days.map(d => {
                const o = outOf(l.id, d);
                const off = o && (o.all_day || o.starts_at.slice(0, 10) !== o.ends_at.slice(0, 10));
                return html`<div class="cell ${d === today ? 'today' : ''} ${off ? 'out' : ''} ${holidayOn(d) && l.id ? 'holiday' : ''}" data-drop data-tech="${l.id ?? ''}" data-day="${d}" title="${o ? `${l.name} is off` : can.createCalls() ? 'Double-click to add a job' : ''}">
                  ${o ? html`<div class="out-tag">🌴 ${outLabel(o)}</div>` : ''}${calls.filter(c => forTech(c, l.id) && onDay(c, d)).sort((a, b) => a.scheduled_start.localeCompare(b.scheduled_start)).map(c => job(c))}</div>`;
              })}`;
          })}
        </div></div>
        ${unscheduledBlock(unscheduled, job)}`);
    } else if (mode === 'day') {
      const hours = [...Array(DAY_END - DAY_START)].map((_, i) => DAY_START + i);
      const top = s => { const h = Number(s.slice(11, 13)), m = Number(s.slice(14, 16)); return Math.max(0, (h - DAY_START + m / 60) * HOUR_PX); };
      const hol = holidayOn(anchor);
      mount(body, html`${hol ? html`<div class="banner warn" style="margin-bottom:10px">🎉 ${hol.name}: office closed.</div>` : ''}
        <div class="sched-scroll"><div class="dayboard" style="grid-template-columns:56px repeat(${lanes.length}, minmax(150px, 1fr))">
          <div class="hd"></div>
          ${lanes.map(l => { const o = outOf(l.id, anchor); return html`<div class="hd"><span class="dot" style="background:${l.color}"></span> ${l.name}${o ? html`<div class="out-tag">🌴 ${outLabel(o)}</div>` : ''}</div>`; })}
          <div class="gutter" style="height:${hours.length * HOUR_PX}px">${hours.map(h => html`<div class="hr" style="height:${HOUR_PX}px">${h === 12 ? '12 pm' : h > 12 ? `${h - 12} pm` : `${h} am`}</div>`)}</div>
          ${lanes.map(l => {
            const o = outOf(l.id, anchor);
            const offBlock = o ? (o.all_day || o.starts_at.slice(0, 10) !== o.ends_at.slice(0, 10)
              ? html`<div class="offblock" style="top:0;height:100%">Out</div>`
              : html`<div class="offblock" style="top:${top(o.starts_at)}px;height:${Math.max(HOUR_PX / 2, top(o.ends_at) - top(o.starts_at))}px">${outLabel(o)}</div>`) : '';
            return html`<div class="lane" style="height:${hours.length * HOUR_PX}px">
              ${hours.map(h => html`<div class="slot" style="height:${HOUR_PX}px" data-drop data-tech="${l.id ?? ''}" data-day="${anchor}" data-hour="${h}"></div>`)}
              ${offBlock}
              ${calls.filter(c => forTech(c, l.id) && onDay(c, anchor)).map(c => html`<div class="placed" style="top:${top(c.scheduled_start)}px;height:${Math.max(HOUR_PX * 0.6, (Number(c.duration_hours) || 1) * HOUR_PX - 4)}px">${job(c)}</div>`)}
            </div>`;
          })}
        </div></div>
        ${unscheduledBlock(unscheduled, job)}`);
    } else {
      const weeks = [...Array(6)].map((_, w) => [...Array(7)].map((_, i) => addDays(from, w * 7 + i)));
      const month = anchor.slice(0, 7);
      mount(body, html`<div class="sched-scroll"><div class="monthboard">
          ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => html`<div class="hd">${d}</div>`)}
          ${weeks.flat().map(d => {
            const jobs = calls.filter(c => onDay(c, d)).sort((a, b) => a.scheduled_start.localeCompare(b.scheduled_start));
            const offs = techs.filter(t => outOf(t.id, d));
            const hol = holidayOn(d);
            return html`<div class="mcell ${d.slice(0, 7) !== month ? 'other' : ''} ${d === today ? 'today' : ''} ${hol ? 'holiday' : ''}" data-drop data-day="${d}">
              <a class="mday" href="#/schedule?view=day&date=${d}">${Number(d.slice(8))}</a>${hol ? html`<span class="small"> 🎉 ${hol.name}</span>` : ''}
              ${offs.length ? html`<div class="out-tag" title="${offs.map(t => t.name).join(', ')}">🌴 ${offs.map(t => t.name.split(' ')[0]).join(', ')}</div>` : ''}
              ${jobs.slice(0, 4).map(c => job(c, { compact: true }))}
              ${jobs.length > 4 ? html`<a class="small" href="#/schedule?view=day&date=${d}">+${jobs.length - 4} more</a>` : ''}</div>`;
          })}
        </div></div>
        ${unscheduledBlock(unscheduled, job)}`);
    }

    // Drag & drop rescheduling (office only). Day view sets the hour; month view keeps the technician.
    if (!can.schedule()) return;
    $$('[data-job]', body).forEach(a => a.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', a.dataset.job); e.dataTransfer.effectAllowed = 'move'; }));
    $$('[data-drop]', body).forEach(cell => {
      cell.addEventListener('dragover', e => { e.preventDefault(); cell.classList.add('drop'); });
      cell.addEventListener('dragleave', () => cell.classList.remove('drop'));
      cell.addEventListener('drop', async e => {
        e.preventDefault();
        cell.classList.remove('drop');
        const id = Number(e.dataTransfer.getData('text/plain'));
        const c = [...calls, ...unscheduled].find(x => x.id === id);
        if (!c) return;
        const time = cell.dataset.hour ? `${String(cell.dataset.hour).padStart(2, '0')}:00` : c.scheduled_start?.slice(11, 16) || '08:00';
        const techId = cell.dataset.tech === undefined ? c.technician_id ?? null : cell.dataset.tech ? Number(cell.dataset.tech) : null;
        try {
          await saveWithConflictCheck(d => R.update('service_calls', id, d), { technician_id: techId, scheduled_start: `${cell.dataset.day}T${time}`, ...(c.status === 'new' && techId ? { status: 'scheduled' } : {}) });
          toast(`SC-${c.number} moved`);
          load();
        } catch (err) { toast(err.message, 'error'); }
      });
      if (can.createCalls()) cell.addEventListener('dblclick', e => {
        if (e.target.closest('.job, a')) return;
        const techId = cell.dataset.tech ? Number(cell.dataset.tech) : null;
        openForm('service_calls', { defaults: { technician_id: techId, scheduled_start: `${cell.dataset.day}T${cell.dataset.hour ? String(cell.dataset.hour).padStart(2, '0') : '08'}:00`, status: techId ? 'scheduled' : 'new' }, onSaved: load });
      });
    });
  };

  const step = n => {
    if (mode === 'day') anchor = addDays(anchor, n);
    else if (mode === 'week') anchor = addDays(mondayOf(anchor), 7 * n);
    else { const [y, m] = anchor.slice(0, 7).split('-').map(Number); const d = new Date(y, m - 1 + n, 1); anchor = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; }
    load();
  };
  $('[data-mode]', view).addEventListener('click', e => { if (e.target.dataset.v) { mode = e.target.dataset.v; remember(mode); load(); } });
  $('[data-prev]', view).addEventListener('click', () => step(-1));
  $('[data-next]', view).addEventListener('click', () => step(1));
  $('[data-today]', view).addEventListener('click', () => { anchor = todayStr(); load(); });
  bindOffice(view, 'schedule', officeId, v => { officeId = v; load(); });
  $('[data-new]', view)?.addEventListener('click', () => openForm('service_calls', { defaults: { scheduled_start: `${mode === 'day' ? anchor : todayStr()}T08:00` }, onSaved: load }));
  await load();
}

function unscheduledBlock(rows, job) {
  return html`<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Needs scheduling (${rows.length})</h2>
      <div class="small muted">Open calls with no date: signed installs, automatic inspections, requests. ${window.innerWidth >= 860 ? 'Drag one onto a technician and day.' : 'Open a call and set its date to schedule it.'}</div></div></div>
    <div class="card-body">${rows.length ? html`<div class="unassigned">${rows.map(c => job(c))}</div>` : html`<div class="muted">Everything is scheduled.</div>`}</div></div>`;
}
