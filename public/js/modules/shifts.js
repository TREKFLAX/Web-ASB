// Inicio de turno: tablero de todas las aeronaves, turnos en vivo con reloj y registro con hora de inicio y fin.
import { api } from '../api.js';
import { html, trusted, paint, icon, tag, panel, openForm, ask, on, empty, modal, fdt, fdur, today, toast } from '../ui.js';
import { S, can, lookups, people, MISSIONS } from '../state.js';
import { shrink } from './community.js';

const R = () => ({ refresh: S.refresh });
let ticker = null;

/** Silueta genérica según el tipo de aeronave, para las que aún no tienen foto. */
const SIL = {
  'Helicóptero': '<path d="M8 10h48M32 10v6"/><path d="M14 22c0-4 4-6 10-6h14c8 0 12 4 14 9l2 5H28c-8 0-14-3-14-8Z"/><path d="M54 25h20M74 21v8M22 30l-4 6M40 30l2 6M12 36h34"/>',
  'Ala fija': '<path d="M6 28c4-3 10-4 18-4h34c6 0 12 2 14 4-2 2-8 4-14 4H24c-8 0-14-1-18-4Z"/><path d="M34 24 26 8h8l14 16M34 32l-8 14h8l14-14M64 25l6-10h4l-3 12"/>',
  'Hidroavión': '<path d="M8 24c4-3 10-4 18-4h30c6 0 12 2 14 4-2 2-8 4-14 4H26c-8 0-14-1-18-4Z"/><path d="M36 20 30 8h8l12 12M66 21l5-9h4l-3 11M22 28l-2 8M48 28l2 8M10 38h50c2 0 4-1 4-2"/>',
};
export const craftPic = (f, cls = '') => f.photo_file_id
  ? html`<img class="${cls}" src="/api/files/${f.photo_file_id}" alt="${f.callsign}" loading="lazy">`
  : html`<span class="craft-sil ${cls}" role="img" aria-label="${f.category || 'Aeronave'} sin foto">${trusted(`<svg viewBox="0 0 80 46" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${SIL[f.category] || SIL['Helicóptero']}</svg>`)}</span>`;

const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':'); };
const mineLive = (s) => [s.pilot_id, s.copilot_id].includes(S.me.personnel_id) || s.created_by === S.me.id;
const mayClose = (s) => can('flights', 'edit') || mineLive(s);
const crewText = (s) => [s.pilot, s.copilot].filter(Boolean).join(' y ');

const crewFields = (l, extra = []) => [
  { name: 'pilot_id', label: 'Piloto', type: 'select', req: true, options: people(l, (p) => p.status === 'Activo') },
  { name: 'copilot_id', label: 'Copiloto', type: 'select', blank: 'Sin copiloto', options: people(l, (p) => p.status === 'Activo') },
  { name: 'mission_type', label: 'Tipo de misión', type: 'select', req: true, options: MISSIONS },
  { name: 'supervisor_id', label: 'Supervisor que valida', type: 'select', blank: 'Cualquier supervisor', options: people(l, (p) => p.rank_id >= 5 && p.status === 'Activo'), hint: 'Recibirá el aviso para validar las horas.' },
  ...extra, { name: 'remarks', label: 'Observaciones', type: 'textarea', rows: 2, full: true, max: 2000 }];

export async function shifts(el) {
  const [d, l] = await Promise.all([api.get('/shifts'), lookups()]);
  const skew = Date.parse(d.now) - Date.now();                      // el reloj del servidor manda
  const liveBy = new Map(d.live.map((s) => [s.fleet_id, s]));
  const mine = d.live.find(mineLive), free = l.fleet.filter((f) => f.status === 'Operativa' && !liveBy.has(f.id));
  const start = (fleetId) => openForm({ title: 'Iniciar turno en vivo', submit: 'Iniciar turno', size: 'l',
    fields: [{ type: 'note', content: html`<p class="soft">El reloj empieza a contar al pulsar «Iniciar turno». Al finalizarlo se registra el vuelo con la duración exacta, pendiente de validar.</p>` },
      { name: 'fleet_id', label: 'Aeronave', type: 'select', req: true, options: free.map((f) => ({ value: f.id, label: `${f.callsign} (${f.game_model})` })) }, ...crewFields(l, [{ name: 'origin', label: 'Base de salida', max: 80, placeholder: 'Ej.: LSIA, Sandy Shores' }])],
    values: { fleet_id: fleetId, pilot_id: S.me.personnel_id, mission_type: 'Patrullaje' },
    onSubmit: (v) => api.post('/shifts', { ...v, mode: 'En vivo', tz_offset: new Date().getTimezoneOffset() }), done: (r) => `Turno ${r.code} iniciado. ¡Buen vuelo!`, ...R() });
  const manual = (fleetId) => openForm({ title: 'Registrar turno con horas', submit: 'Registrar turno', size: 'l',
    fields: [{ type: 'note', content: html`<p class="soft">Para turnos que ya han terminado. Si la hora de fin es anterior a la de inicio, se entiende que el turno pasó la medianoche.</p>` },
      { name: 'fleet_id', label: 'Aeronave', type: 'select', req: true, options: l.fleet.map((f) => ({ value: f.id, label: `${f.callsign} (${f.game_model})` })), full: true },
      { name: 'date', label: 'Fecha de inicio', type: 'date', req: true, maxn: today() }, { name: 'start', label: 'Hora de inicio', type: 'time', req: true }, { name: 'end', label: 'Hora de finalización', type: 'time', req: true },
      ...crewFields(l, [{ name: 'origin', label: 'Base de salida', max: 80 }, { name: 'destination', label: 'Base de llegada', max: 80 }])],
    values: { fleet_id: fleetId, pilot_id: S.me.personnel_id, mission_type: 'Patrullaje', date: today() },
    onSubmit: (v) => {
      const a = new Date(`${v.date}T${v.start}`), b = new Date(`${v.date}T${v.end}`);
      if (b <= a) b.setDate(b.getDate() + 1);
      const { date, start: _s, end: _e, ...rest } = v;
      return api.post('/shifts', { ...rest, mode: 'Con horas', started_at: a.toISOString(), ended_at: b.toISOString(), tz_offset: a.getTimezoneOffset() });
    }, done: (r) => `Turno ${r.code} registrado: vuelo ${r.flight_code} pendiente de validar`, ...R() });
  const finish = (s) => openForm({ title: `Finalizar ${s.code}`, submit: 'Finalizar turno', size: 's',
    fields: [{ type: 'note', content: html`<div class="finish-sum"><span class="mono strong">${s.callsign}</span><span>${crewText(s)}</span><span class="timer big" data-since="${s.started_at}">${clock(Date.now() + skew - Date.parse(s.started_at))}</span><span class="small muted">desde ${fdt(s.started_at)}</span></div>` },
      { name: 'destination', label: 'Base de llegada', max: 80 }, { name: 'remarks', label: 'Observaciones', type: 'textarea', rows: 3, full: true, max: 2000 }],
    values: { remarks: s.remarks }, onSubmit: (v) => api.post(`/shifts/${s.id}/finish`, { ...v, version: s.version }),
    done: (r) => `Turno finalizado: ${fdur(r.duration_minutes)}. Vuelo ${r.flight_code} pendiente de validar`, ...R() });
  const cancel = (s) => openForm({ title: `Cancelar ${s.code}`, submit: 'Cancelar turno', danger: true, size: 's',
    fields: [{ type: 'note', content: html`<p>No se registrará ningún vuelo y ${s.callsign} volverá a quedar disponible.</p>` }, { name: 'reason', label: 'Motivo', max: 300, full: true }],
    onSubmit: (v) => api.post(`/shifts/${s.id}/cancel`, { ...v, version: s.version }), done: 'Turno cancelado', ...R() });

  const card = (f) => {
    const s = liveBy.get(f.id), st = s ? 'live' : f.status === 'Operativa' ? 'free' : 'off';
    return html`<article class="craft ${st}">
      <div class="craft-img">${craftPic(f)}<span class="craft-state">${s ? html`<i class="pulse"></i>En servicio` : f.status === 'Operativa' ? 'Disponible' : f.status}</span></div>
      <div class="craft-body"><div class="row between"><b class="callsign mono">${f.callsign}</b>${s && html`<span class="timer" data-since="${s.started_at}">${clock(Date.now() + skew - Date.parse(s.started_at))}</span>`}</div>
        <span class="small soft">${f.game_model}${f.real_model ? `, ${f.real_model}` : ''}</span>
        ${s ? html`<span class="small">${crewText(s)}, ${s.mission_type.toLowerCase()}</span>` : html`<span class="small muted">${f.category}</span>`}
        <div class="craft-acts">${s ? (mayClose(s) && html`<button class="btn s" data-act="cancel" data-id="${s.id}">Cancelar</button><button class="btn s main" data-act="finish" data-id="${s.id}">${icon('stop')}Finalizar</button>`)
          : f.status === 'Operativa' && can('flights', 'create') ? html`<button class="btn s" data-act="manual" data-id="${f.id}">Con horas</button><button class="btn s main" data-act="start" data-id="${f.id}">${icon('shift')}Iniciar turno</button>` : html`<a class="btn s ghost" href="#/flota/${f.id}">Ver aeronave</a>`}</div></div></article>`;
  };
  paint(el, html`<div class="stack">
    ${mine && html`<section class="my-shift"><div class="my-shift-pic">${craftPic(l.fleet.find((f) => f.id === mine.fleet_id) || mine)}</div><div class="my-shift-txt"><span class="small"><i class="pulse"></i>Estás en servicio</span><b class="mono">${mine.callsign}</b><span>${crewText(mine)}, ${mine.mission_type.toLowerCase()}${mine.origin ? `, desde ${mine.origin}` : ''}</span><span class="small soft">Turno ${mine.code}, iniciado el ${fdt(mine.started_at)}</span></div>
      <div class="my-shift-clock"><span class="timer huge" data-since="${mine.started_at}">${clock(Date.now() + skew - Date.parse(mine.started_at))}</span><div class="row end"><button class="btn" data-act="cancel" data-id="${mine.id}">Cancelar</button><button class="btn gold" data-act="finish" data-id="${mine.id}">${icon('stop')}Finalizar turno</button></div></div></section>`}
    <div class="bar-tools"><p class="soft grow"><b class="strong">${d.live.length}</b> ${d.live.length === 1 ? 'aeronave en servicio' : 'aeronaves en servicio'} y <b class="strong">${free.length}</b> ${free.length === 1 ? 'disponible' : 'disponibles'}.</p>
      ${can('flights', 'create') && html`<div class="push row"><button class="btn" data-act="manual">${icon('clock')}Registrar con horas</button>${!mine && free.length > 0 && html`<button class="btn main" data-act="start">${icon('shift')}Iniciar turno</button>`}</div>`}</div>
    <div class="crafts">${l.fleet.map(card)}</div>
    ${panel('Últimos turnos', d.recent.length ? html`<div class="scroll"><table><thead><tr><th>Turno</th><th>Aeronave</th><th>Tripulación</th><th>Inicio</th><th>Fin</th><th class="r">Duración</th><th>Modo</th><th>Vuelo</th></tr></thead><tbody>${d.recent.map((s) => html`<tr>
      <td class="mono small">${s.code}</td><td class="mono">${s.callsign}</td><td>${crewText(s)}</td><td>${fdt(s.started_at)}</td><td>${s.ended_at ? fdt(s.ended_at) : '—'}</td>
      <td class="r num">${s.duration_minutes != null ? fdur(s.duration_minutes) : '—'}</td><td>${s.status === 'Cancelado' ? tag('Cancelado', 'bad') : tag(s.mode, s.mode === 'En vivo' ? 'info' : '')}</td><td>${s.flight_code ? html`<a class="mono small" href="#/vuelos">${s.flight_code}</a> ${tag(s.flight_status)}` : '—'}</td></tr>`)}</tbody></table></div>`
      : empty('shift', 'Todavía no hay turnos', 'Inicia el primero desde la tarjeta de una aeronave disponible.'), '', '')}</div>`);
  const all = [...d.live];
  on(el, { start: (x) => start(x.id), manual: (x) => manual(x.id), finish: (x) => finish(all.find((s) => s.id === x.id)), cancel: (x) => cancel(all.find((s) => s.id === x.id)) });
  clearInterval(ticker);
  ticker = setInterval(() => {
    const t = document.querySelectorAll('[data-since]');
    if (!el.isConnected && !t.length) { clearInterval(ticker); return; }
    t.forEach((x) => { x.textContent = clock(Date.now() + skew - Date.parse(x.dataset.since)); });
  }, 1000);
}

/** Foto de portada de una aeronave: se reduce en el navegador y se guarda como adjunto. */
export function coverForm(f) {
  const m = openForm({ title: `Foto de ${f.callsign}`, submit: 'Guardar foto', size: 's',
    fields: [{ name: 'file', label: 'Foto', type: 'file', req: true, full: true, accept: 'image/jpeg,image/png,image/webp', hint: 'Una captura de la aeronave en el juego. Se reduce automáticamente.' }, { type: 'note', content: html`<img class="upload-preview" alt="" hidden>` }],
    onSubmit: async (v) => { const p = await shrink(v.file, 1600, 0.86); return api.send('POST', `/files/fleet/${f.id}`, p.blob, { 'x-file-name': encodeURIComponent(`${f.callsign}.jpg`), 'x-cover': '1' }); },
    done: 'Foto actualizada', ...R() });
  const input = m.el.querySelector('input[type=file]'), prev = m.el.querySelector('.upload-preview');
  input.onchange = () => { const x = input.files[0]; prev.hidden = !x; if (x) prev.src = URL.createObjectURL(x); };
}
export const dropCover = (f) => ask({ title: 'Quitar foto', text: `Se quitará la foto de ${f.callsign}.`, label: 'Quitar foto', onYes: () => api.del(`/files/${f.photo_file_id}`), done: 'Foto quitada', ...R() });
