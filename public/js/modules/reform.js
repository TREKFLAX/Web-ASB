import { api } from '../api.js';
import { html, icon, tag, facts, table, openForm, on, empty, modal, fdate, fdt } from '../ui.js';
import { S, can, lookups, people, crafts, manages } from '../state.js';

const R = () => ({ refresh: S.refresh });
const PRIORITY = ['Baja', 'Media', 'Alta', 'Crítica'];
const SAR_STATUS = ['Planificada', 'Activada', 'En búsqueda', 'Rescate en curso', 'Finalizada', 'Cancelada'];
const MAR_STATUS = ['Solicitada', 'En apoyo aéreo', 'Transferida', 'Finalizada', 'Cancelada'];
const SEVERITY = ['Leve', 'Moderada', 'Grave', 'Muy grave'];
const ACTIONS = ['Sin medida', 'Reentrenamiento', 'Suspensión', 'Revocación'];
const ART_TYPES = ['Uso sin autorización', 'Uso fuera del alcance', 'Incumplimiento del protocolo', 'Falta de registro', 'Uso negligente en roleplay', 'Otro'];
const HEL_TYPES = ['Uso sin habilitación', 'Grabación ajena a la misión', 'Difusión no autorizada', 'Interferencia en comunicaciones', 'Registro inexacto', 'Incumplimiento de privacidad en roleplay', 'Otro'];
const activePeople = (l) => people(l, (p) => p.status === 'Activo');
const certifiedActivePeople = (l, certData, code) => {
  const today = new Date().toISOString().slice(0, 10);
  const holders = new Set((certData?.assignments || [])
    .filter((a) => a.code === code && a.status === 'Vigente' && (!a.expires_on || a.expires_on >= today))
    .map((a) => a.personnel_id));
  return people(l, (p) => p.status === 'Activo' && holders.has(p.id));
};
const activeCraft = (l) => crafts(l).filter((o) => { const f = l.fleet.find((x) => x.id === o.value); return f && ['Operativa', 'En vuelo'].includes(f.status); });
const localNow = (plusMinutes = 0) => { const d = new Date(Date.now() + plusMinutes * 60000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const opOptions = (ops) => ops.filter((o) => ['Planificada', 'En curso'].includes(o.status)).map((o) => ({ value: o.id, label: `${o.code} · ${o.title} (${o.status})` }));

/* ---------------- Búsqueda y Rescate ---------------- */
export async function sar(el) {
  const [rows, l, ops, certData] = await Promise.all([api.get('/sar'), lookups(), api.get('/operations'), api.get('/certifications')]);
  const sarCoordinators = certifiedActivePeople(l, certData, 'SAR-OPS');
  const t = table({ el, key: 'sar-missions', rows, csv: 'misiones-sar', search: (r) => `${r.code} ${r.incident_type} ${r.location} ${r.coordinator} ${r.objective}`,
    filters: [
      { label: 'Todos los estados', options: SAR_STATUS, test: (r, v) => r.status === v },
      { label: 'Todas las prioridades', options: PRIORITY, test: (r, v) => r.priority === v },
      { label: 'Todos los tipos', options: ['Persona desaparecida', 'Accidente aéreo', 'Emergencia médica', 'Rescate acuático', 'Búsqueda terrestre', 'Otro'], test: (r, v) => r.incident_type === v },
    ],
    tools: can('operations', 'create') && html`<button class="btn main" data-act="new">${icon('plus')}Activar misión SAR</button>`,
    cols: [
      { label: 'Misión', cell: (r) => html`<b class="mono">${r.code}</b><br><span class="small muted">${r.incident_type}</span>`, csv: (r) => `${r.code} · ${r.incident_type}` },
      { label: 'Prioridad', cell: (r) => tag(r.priority), csv: (r) => r.priority },
      { label: 'Ubicación / objetivo', cell: (r) => html`${r.location}<br><span class="small muted">${r.objective}</span>`, csv: (r) => `${r.location}: ${r.objective}` },
      { label: 'Coordinación', cell: (r) => html`${r.coordinator}<br><span class="small muted">${r.callsign || 'Sin aeronave'}</span>`, csv: (r) => r.coordinator },
      { label: 'Personal', cell: (r) => Array.isArray(r.personnel) ? r.personnel.length : 0, csv: (r) => Array.isArray(r.personnel) ? r.personnel.length : 0 },
      { label: 'Apertura', cell: (r) => fdt(r.opened_at), csv: (r) => r.opened_at },
      { label: 'Estado', cell: (r) => tag(r.status), csv: (r) => r.status },
      { label: '', cell: (r) => can('operations', 'edit') && !['Finalizada', 'Cancelada'].includes(r.status) && html`<button class="btn s" data-act="update" data-id="${r.id}">Actualizar</button>` },
    ], none: empty('search', 'Sin misiones SAR', 'Registra entrenamientos, búsquedas o rescates para activar la unidad.') });
  const find = (x) => rows.find((r) => r.id === x.id);
  on(el, {
    csv: t.exportCsv,
    new: () => openForm({ title: 'Activar misión de Búsqueda y Rescate', size: 'l', submit: 'Crear misión', fields: [
      { name: 'incident_type', label: 'Tipo de intervención', type: 'select', req: true, options: ['Persona desaparecida', 'Accidente aéreo', 'Emergencia médica', 'Rescate acuático', 'Búsqueda terrestre', 'Otro'] },
      { name: 'priority', label: 'Prioridad', type: 'select', req: true, options: PRIORITY },
      { name: 'opened_at', label: 'Fecha y hora de activación', type: 'datetime', req: true },
      { name: 'location', label: 'Zona / ubicación', req: true, max: 160 },
      { name: 'reference_point', label: 'Punto de referencia', max: 300, full: true },
      { name: 'objective', label: 'Objetivo de la misión', type: 'textarea', req: true, full: true, rows: 3 },
      { name: 'briefing', label: 'Briefing y coordinación', type: 'textarea', full: true, rows: 4 },
      { name: 'operation_id', label: 'Operación vinculada', type: 'select', blank: 'Sin vincular', options: opOptions(ops), full: true },
      { name: 'coordinator_id', label: 'Coordinador con SAR-OPS vigente', type: 'select', req: true, blank: 'Selecciona', options: sarCoordinators, full: true, hint: sarCoordinators.length ? 'Solo aparecen miembros activos con SAR-OPS vigente.' : 'No hay coordinadores activos con SAR-OPS vigente. Primero completa la certificación en el módulo de Certificaciones.' },
      { name: 'fleet_id', label: 'Aeronave asignada', type: 'select', blank: 'Pendiente de asignar', options: activeCraft(l) },
      { name: 'personnel', label: 'Personal participante', type: 'multi', options: activePeople(l), full: true },
      { type: 'note', content: html`<p class="notice">Registra únicamente la coordinación y el desarrollo de roleplay. La misión debe tener un responsable, objetivo, participantes y resultado documentado.</p>` },
    ], values: { priority: 'Media', opened_at: localNow() }, onSubmit: (d) => api.post('/sar', d), done: (r) => `Misión ${r.code} creada`, ...R() }),
    update: (x) => {
      const r = find(x); if (!r) return;
      const staff = Array.isArray(r.personnel) ? r.personnel : [];
      const detail = modal({ title: `Misión ${r.code}`, size: 'l', body: html`${facts([
        ['Tipo', r.incident_type], ['Prioridad', tag(r.priority)], ['Estado', tag(r.status)], ['Ubicación', r.location], ['Referencia', r.reference_point], ['Objetivo', r.objective], ['Coordinador', r.coordinator], ['Aeronave', r.callsign || 'Pendiente'], ['Personal', staff.map((p) => `${p.badge} ${p.name} (${p.duty})`).join(', ') || 'Sin personal adicional'], ['Briefing', html`<span class="pre">${r.briefing || '—'}</span>`],
      ])}<hr><p class="small muted">Las transiciones deben respetar la secuencia operativa. Para finalizar es obligatorio registrar el resultado.</p>`, foot: html`<button class="btn" data-close>Cerrar</button><button class="btn main" id="sar-edit">Actualizar estado</button>` });
      detail.el.querySelector('#sar-edit')?.addEventListener('click', () => {
        detail.close();
        openForm({ title: `Actualizar ${r.code}`, size: 'l', submit: 'Guardar actualización', fields: [
          { name: 'status', label: 'Estado', type: 'select', req: true, options: SAR_STATUS },
          { name: 'priority', label: 'Prioridad', type: 'select', req: true, options: PRIORITY },
          { name: 'location', label: 'Ubicación', req: true, max: 160 },
          { name: 'reference_point', label: 'Punto de referencia', max: 300, full: true },
          { name: 'objective', label: 'Objetivo', type: 'textarea', req: true, full: true },
          { name: 'briefing', label: 'Actualización del briefing', type: 'textarea', full: true },
          { name: 'result', label: 'Resultado / cierre', type: 'textarea', full: true, hint: 'Obligatorio al finalizar.' },
        ], values: r, onSubmit: (d) => api.put(`/sar/${r.id}`, { ...d, version: r.version }), done: 'Misión actualizada', ...R() });
      });
    },
  });
}

/* ---------------- Persecuciones marítimas ---------------- */
export async function maritime(el) {
  const [rows, l, ops, certData] = await Promise.all([api.get('/maritime'), lookups(), api.get('/operations'), api.get('/certifications')]);
  const maritimeCoordinators = certifiedActivePeople(l, certData, 'MAR-AIR');
  const t = table({ el, key: 'maritime-pursuits', rows, csv: 'apoyos-maritimos', search: (r) => `${r.code} ${r.location} ${r.vessel_description} ${r.coordinator} ${r.operation_code || ''}`,
    filters: [
      { label: 'Todos los estados', options: MAR_STATUS, test: (r, v) => r.status === v },
    ],
    tools: can('operations', 'create') && html`<button class="btn main" data-act="new">${icon('plus')}Registrar apoyo marítimo</button>`,
    cols: [
      { label: 'Incidente', cell: (r) => html`<b class="mono">${r.code}</b><br><span class="small muted">${r.operation_code || 'Sin operación vinculada'}</span>`, csv: (r) => r.code },
      { label: 'Embarcación', cell: (r) => r.vessel_description, csv: (r) => r.vessel_description },
      { label: 'Ubicación', cell: (r) => r.location, csv: (r) => r.location },
      { label: 'Unidad aérea', cell: (r) => r.callsign || 'Sin asignar', csv: (r) => r.callsign || '' },
      { label: 'Coordinador', cell: (r) => r.coordinator, csv: (r) => r.coordinator },
      { label: 'Inicio', cell: (r) => fdt(r.started_at), csv: (r) => r.started_at },
      { label: 'Estado', cell: (r) => tag(r.status), csv: (r) => r.status },
      { label: '', cell: (r) => can('operations', 'edit') && !['Finalizada', 'Cancelada'].includes(r.status) && html`<button class="btn s" data-act="update" data-id="${r.id}">Actualizar</button>` },
    ], none: empty('anchor', 'Sin incidentes marítimos', 'Los apoyos a persecuciones marítimas aparecerán aquí.') });
  const find = (x) => rows.find((r) => r.id === x.id);
  on(el, {
    csv: t.exportCsv,
    new: () => openForm({ title: 'Registrar solicitud de apoyo aéreo marítimo', size: 'l', submit: 'Registrar incidente', fields: [
      { name: 'started_at', label: 'Fecha y hora', type: 'datetime', req: true },
      { name: 'location', label: 'Zona / ubicación', req: true, max: 160 },
      { name: 'vessel_description', label: 'Descripción identificativa de la embarcación', req: true, full: true, max: 800, hint: 'Describe los datos de identificación disponibles en el escenario de roleplay.' },
      { name: 'operation_id', label: 'Operación vinculada', type: 'select', blank: 'Sin vincular', options: opOptions(ops), full: true },
      { name: 'coordinator_id', label: 'Coordinador con MAR-AIR vigente', type: 'select', req: true, blank: 'Selecciona', options: maritimeCoordinators, full: true, hint: maritimeCoordinators.length ? 'Solo aparecen miembros activos con MAR-AIR vigente.' : 'No hay coordinadores activos con MAR-AIR vigente. Primero completa la certificación en el módulo de Certificaciones.' },
      { name: 'fleet_id', label: 'Aeronave asignada', type: 'select', blank: 'Pendiente de asignar', options: activeCraft(l) },
      { name: 'observation_notes', label: 'Observaciones iniciales', type: 'textarea', full: true },
      { type: 'note', content: html`<p class="notice">La unidad marítima conserva el mando del incidente. El ASB presta observación y coordinación, no toma el control de la persecución.</p>` },
    ], values: { started_at: localNow() }, onSubmit: (d) => api.post('/maritime', d), done: (r) => `Incidente ${r.code} registrado`, ...R() }),
    update: (x) => {
      const r = find(x); if (!r) return;
      const detail = modal({ title: `Incidente ${r.code}`, size: 'l', body: html`${facts([
        ['Estado', tag(r.status)], ['Operación', r.operation_code || '—'], ['Embarcación', r.vessel_description], ['Ubicación', r.location], ['Coordinador', r.coordinator], ['Aeronave', r.callsign || 'Sin asignar'], ['Inicio', fdt(r.started_at)], ['Observaciones', html`<span class="pre">${r.observation_notes || '—'}</span>`], ['Transferencia', html`<span class="pre">${r.transfer_notes || '—'}</span>`], ['Resultado', html`<span class="pre">${r.result || '—'}</span>`],
      ])}<p class="notice">La transferencia debe identificar la unidad marítima receptora. El cierre exige registrar un resultado.</p>`, foot: html`<button class="btn" data-close>Cerrar</button><button class="btn main" id="mar-edit">Actualizar</button>` });
      detail.el.querySelector('#mar-edit')?.addEventListener('click', () => {
        detail.close();
        openForm({ title: `Actualizar ${r.code}`, size: 'l', submit: 'Guardar', fields: [
          { name: 'status', label: 'Estado', type: 'select', req: true, options: MAR_STATUS },
          { name: 'observation_notes', label: 'Observaciones', type: 'textarea', full: true },
          { name: 'transfer_notes', label: 'Transferencia a unidad marítima', type: 'textarea', full: true, hint: 'Obligatorio al marcar Transferida.' },
          { name: 'result', label: 'Resultado final', type: 'textarea', full: true, hint: 'Obligatorio al finalizar.' },
        ], values: r, onSubmit: (d) => api.put(`/maritime/${r.id}`, { ...d, version: r.version }), done: 'Incidente actualizado', ...R() });
      });
    },
  });
}

/* ---------------- Registro de incidencias de artillado y Helicam ---------------- */
async function incidents(el, kind) {
  const art = kind === 'armament';
  const path = art ? '/armament/incidents' : '/helicam/incidents';
  const [rows, l] = await Promise.all([api.get(path), lookups()]);
  const t = table({ el, key: `incidents-${kind}`, rows, csv: `incidencias-${kind}`, search: (r) => `${r.code} ${r.member} ${r.badge} ${r.category} ${r.facts}`,
    filters: [
      { label: 'Todos los estados', options: ['Abierto', 'En investigación', 'Resuelto', 'Anulado'], test: (r, v) => r.status === v },
      { label: 'Toda gravedad', options: SEVERITY, test: (r, v) => r.severity === v },
    ],
    tools: can('discipline', 'create') && html`<button class="btn main" data-act="new">${icon('plus')}Registrar incidencia</button>`,
    cols: [
      { label: 'Expediente', cell: (r) => html`<b class="mono">${r.code}</b><br><span class="small muted">${fdate(r.created_at)}</span>`, csv: (r) => r.code },
      { label: 'Miembro', cell: (r) => `[${r.badge}] ${r.member}`, csv: (r) => r.member },
      { label: 'Categoría', cell: (r) => r.category, csv: (r) => r.category },
      { label: 'Gravedad', cell: (r) => tag(r.severity), csv: (r) => r.severity },
      { label: 'Medida propuesta', cell: (r) => html`${r.measure}<br><span class="small muted">${r.certification_action}${r.certification_action === 'Suspensión' ? ` · ${r.suspension_days} días` : ''}</span>`, csv: (r) => `${r.measure} (${r.certification_action}${r.certification_action === 'Suspensión' ? `, ${r.suspension_days} días` : ''})` },
      { label: 'Estado', cell: (r) => tag(r.status), csv: (r) => r.status },
      { label: '', cell: (r) => can('discipline', 'edit') && manages({ id: r.personnel_id, rank_id: r.rank_id }) && ['Abierto', 'En investigación'].includes(r.status) && html`<button class="btn s" data-act="resolve" data-id="${r.id}">Resolver</button>` },
    ], none: empty('shield', 'Sin incidencias registradas', `Los registros de ${art ? 'artillado' : 'Helicam'} aparecerán aquí.`) });
  const find = (x) => rows.find((r) => r.id === x.id);
  on(el, {
    csv: t.exportCsv,
    new: async () => {
      const armamentData = art && can('armament', 'view') ? await api.get('/armament') : null;
      openForm({ title: `Registrar incidencia de ${art ? 'artillado' : 'Helicam'}`, size: 'l', submit: 'Registrar incidencia', fields: [
      { name: 'personnel_id', label: 'Miembro implicado', type: 'select', req: true, full: true, blank: 'Selecciona', options: people(l, manages) },
      ...(art && armamentData ? [{ name: 'request_id', label: 'Solicitud de uso especial relacionada', type: 'select', blank: 'Sin solicitud vinculada', options: armamentData.requests.map((r) => ({ value: r.id, label: `${r.code} · ${r.reference}` })), full: true }] : []),
      { name: 'category', label: 'Tipo de incidencia', type: 'select', req: true, options: art ? ART_TYPES : HEL_TYPES, full: true },
      { name: 'severity', label: 'Gravedad', type: 'select', req: true, options: SEVERITY },
      { name: 'facts', label: 'Descripción objetiva de los hechos', type: 'textarea', req: true, full: true, rows: 4 },
      { name: 'measure', label: 'Medida propuesta / adoptada', type: 'textarea', req: true, full: true },
      { name: 'certification_action', label: 'Medida propuesta sobre certificación', type: 'select', req: true, options: ACTIONS },
      { name: 'suspension_days', label: 'Días de suspensión temporal', type: 'number', min: 0, maxn: 365, value: 0, hint: 'Solo se utiliza si seleccionas Suspensión.' },
      { type: 'note', content: html`<p class="notice warn">El registro abre una investigación. La medida propuesta sobre la certificación solo se ejecutará al resolver el expediente como procedente; si se anula, no se aplicará. En artillado, la solicitud vinculada puede retirarse cautelarmente.</p>` },
    ], values: { severity: 'Moderada', certification_action: 'Sin medida', suspension_days: 0 }, onSubmit: (d) => api.post(path, d), done: 'Incidencia registrada y vinculada al expediente disciplinario', ...R() });
    },
    resolve: (x) => {
      const r = find(x); if (!r) return;
      openForm({ title: `Resolver ${r.code}`, size: 'l', submit: 'Cerrar incidencia', fields: [
        { type: 'note', content: html`<p><b>${r.member}</b> · ${r.category} · ${r.severity}</p><p class="notice">Medida propuesta: ${r.certification_action}${r.certification_action === 'Suspensión' ? ` (${r.suspension_days} días)` : ''}. Solo se aplica si el expediente se resuelve como procedente.</p>` },
        { name: 'status', label: 'Resultado', type: 'select', req: true, options: ['Resuelto', 'Anulado'] },
        { name: 'resolution', label: 'Resolución y fundamento', type: 'textarea', req: true, full: true, rows: 4 },
      ], onSubmit: (d) => api.post(`${path}/${r.id}/resolve`, d), done: 'Incidencia cerrada', ...R() });
    },
  });
}
export const armamentIncidents = (el) => incidents(el, 'armament');
export const helicamIncidents = (el) => incidents(el, 'helicam');
