import { api } from '../api.js';
import { html, paint, panel, tag, tone, icon, gauge, fhours, fnum, ago, empty, pl } from '../ui.js';
import { can } from '../state.js';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function bars(rows) {
  const W = 560, H = 210, top = 24, base = 178, step = W / rows.length, max = Math.max(...rows.map((r) => r.hours), 1);
  return html`<svg class="chart-b" viewBox="0 0 ${W} ${H}" role="img" aria-label="Horas de vuelo por mes: ${rows.map((r) => `${r.month}, ${fhours(r.hours)}`).join('; ')}">
    <line x1="0" x2="${W}" y1="${base}" y2="${base}"/>${rows.map((r, i) => { const h = r.hours / max * (base - top), x = i * step + step / 2 - 20; return html`<g><title>${r.month}: ${fhours(r.hours)} en ${pl(r.flights, 'vuelo')}</title><rect class="hit" x="${i * step}" y="0" width="${step}" height="${base}"/><path class="m" d="M${x} ${base}v${-Math.max(h - 4, 0)}q0 -4 4 -4h32q4 0 4 4v${Math.max(h - 4, 0)}z" ${h < 4 ? html`visibility="hidden"` : ''}/><text class="v" x="${x + 20}" y="${base - h - 8}" text-anchor="middle">${fnum(r.hours, 1)}</text><text x="${x + 20}" y="199" text-anchor="middle">${MONTHS[r.month.slice(5) - 1]}</text></g>`; })}</svg>`;
}
export const day = (iso) => { const d = new Date(iso); return html`<div class="d">${d.getDate()}<small>${MONTHS[d.getMonth()]}</small></div>`; };
export const hour = (iso) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

export default async function dashboard(el) {
  const d = await api.get('/dashboard'), s = d.stats;
  const fig = (mod, href, n, label, sub) => (can(mod) ? html`<a href="#/${href}"><b>${n}</b><span>${label}</span><small>${sub}</small></a>` : html`<div class="f"><b>${n}</b><span>${label}</span><small>${sub}</small></div>`);
  paint(el, html`<div class="stack">
    ${d.pending_applications > 0 && html`<p class="notice warn row between wrap"><span><b>${pl(d.pending_applications, 'solicitud', 'solicitudes')}</b> de ingreso por resolver.</span><a class="btn s" href="#/solicitudes">Revisar solicitudes</a></p>`}
    <div class="figures">${fig('personnel', 'personal', s.members, 'Miembros', `${s.on_duty} en activo`)}${fig('academy', 'academia', s.training, 'En formación', 'Trainees y alumnos')}${fig('fleet', 'flota', html`${s.operational}`, 'Aeronaves operativas', `${s.maintenance} en mantenimiento de ${s.aircraft}`)}${fig('flights', 'vuelos', fnum(s.hours, 1), 'Horas de vuelo', `${pl(s.flights, 'vuelo')}, ${s.flights_pending} por validar`)}${fig('operations', 'operaciones', s.operations, 'Operaciones', pl(s.operations_open, 'abierta'))}${fig('certifications', 'certificaciones', s.certifications, 'Certificaciones', s.expiring ? `${s.expiring} próximas a vencer` : 'Sin vencimientos próximos')}</div>
    ${d.fleet && panel('Línea de vuelo', html`${d.fleet.map((f) => { const p = f.hours_since_maintenance / f.maintenance_interval * 100; return html`<a class="strip" href="#/flota/${f.id}"><span class="bay ${tone(f.status)}"></span><span class="cs">${f.callsign}</span><span class="model">${f.game_model}<small>${f.model_pending ? 'Modelo pendiente de confirmar' : f.real_model}</small></span><span class="g small">${gauge(p)}<span class="soft num">${fnum(f.hours_since_maintenance, 1)} de ${fnum(f.maintenance_interval)} h para revisión</span></span><span class="st">${tag(f.status)}</span></a>`; })}`, html`<span class="${d.armament_enabled ? '' : 'soft'} small strong">${d.armament_enabled ? 'Artillado autorizado' : 'Artillado suspendido'}</span>`, '')}
    <div class="cols">${d.months && panel('Horas por mes', bars(d.months))}
    ${d.events && panel('Próximos eventos', d.events.length ? html`<div class="stack">${d.events.map((e) => html`<div class="cmp">${day(e.starts_at)}<div><b class="strong">${e.title}</b><p class="soft small">${e.kind}, ${hour(e.starts_at)}${e.location && `, ${e.location}`}</p></div></div>`)}</div>` : empty('calendar', 'Agenda despejada', 'No hay eventos programados.'), html`<a class="btn s" href="#/calendario">Ver calendario</a>`)}
    ${d.announcements && panel('Anuncios', d.announcements.length ? html`<ul class="list">${d.announcements.map((a) => html`<li><div class="row between"><b class="strong">${a.title}</b>${a.priority !== 'Normal' && tag(a.priority)}</div><p class="soft">${a.body.slice(0, 160)}${a.body.length > 160 ? '…' : ''}</p><p class="muted small">${a.author || 'ASB'}, ${ago(a.created_at)}</p></li>`)}</ul>` : empty('announcements', 'Sin anuncios', 'La jefatura no ha publicado comunicados.'), html`<a class="btn s" href="#/anuncios">Ver anuncios</a>`)}
    ${panel('Actividad reciente', d.activity.length ? html`<ul class="list">${d.activity.map((a) => html`<li class="row">${icon(a.module)}<span class="grow">${a.summary}<br><span class="muted small">${a.actor_name}, ${ago(a.created_at)}</span></span></li>`)}</ul>` : empty('audit', 'Sin actividad', 'Los cambios del departamento aparecerán aquí.'))}</div></div>`);
}
