// Flota, horas de vuelo, operaciones y artillado.
import { route } from '../router.mjs';
import { bad, conflict, forbidden, notFound, stale } from '../http.mjs';
import { t, common, parse } from '../validate.mjs';
import { can, must } from '../permissions.mjs';

const MISSIONS = ['Patrullaje', 'Persecución', 'Apoyo táctico', 'Reconocimiento', 'Búsqueda y rescate', 'Evacuación médica', 'Entrenamiento', 'Traslado', 'Otra'];
const F_STATUS = ['Operativa', 'En vuelo', 'En mantenimiento', 'Fuera de servicio'];
const lockRow = async (db, table, id, version) => {
  const r = await db.one(`SELECT * FROM ${table} WHERE id=?1`, [id]);
  if (!r) throw notFound();
  if (version !== undefined && r.version !== version) throw stale();
  return r;
};
export { lockRow };

/* ---------- Flota ---------- */
const FLEET = `SELECT f.*, h.hours, h.flights, max(h.hours - f.last_maintenance_hours, 0) AS hours_since_maintenance,
  (SELECT coalesce(json_group_array(json_object('id',p.id,'badge',p.badge,'name',p.name) ORDER BY p.rank_id DESC, p.badge),'[]') FROM fleet_crew c JOIN personnel p ON p.id=c.personnel_id WHERE c.fleet_id=f.id) AS crew
  FROM fleet f JOIN v_fleet_hours h ON h.fleet_id=f.id`;
const fleetSchema = {
  callsign: common.callsign({ req: true }), game_model: t.text(60, { req: true }), real_model: t.text(80), model_pending: t.bool(),
  category: t.oneOf(['Helicóptero', 'Ala fija', 'Hidroavión'], { req: true }), status: t.oneOf(F_STATUS, { req: true }),
  base_hours: t.num(0, 99999, { def: 0 }), maintenance_interval: t.num(1, 9999, { req: true }), max_crew: t.int(1, 12, { req: true }),
  location: t.text(120), equipment: t.text(1000), notes: t.text(4000), crew: t.uuids(),
};
const FCOLS = ['callsign', 'game_model', 'real_model', 'model_pending', 'category', 'status', 'base_hours', 'maintenance_interval', 'max_crew', 'location', 'equipment', 'notes'];
function checkModel(d) { if (!d.model_pending && !d.real_model) throw bad('Revisa los campos marcados.', { real_model: 'Indica el modelo real o márcalo como pendiente de confirmar.' }); }
async function saveCrew(db, id, crew, max) {
  if (crew.length > max) throw bad('Revisa los campos marcados.', { crew: `La tripulación máxima es de ${max}.` });
  await db.query('DELETE FROM fleet_crew WHERE fleet_id=?1', [id]);
  if (crew.length) await db.query('INSERT INTO fleet_crew SELECT ?1, value FROM json_each(?2)', [id, crew]);
}
const maint = (ctx, id, kind, detail, hours, date) => ctx.db.query('INSERT INTO fleet_maintenance (fleet_id,kind,detail,hours_at,performed_on,actor_id) VALUES (?1,?2,?3,?4,coalesce(?5,current_date),?6)', [id, kind, detail, hours, date ?? null, ctx.user.id]);
const hoursOf = async (db, id) => (await db.one('SELECT hours FROM v_fleet_hours WHERE fleet_id=?1', [id])).hours;

route('GET', '/fleet', { perm: ['fleet', 'view'] }, ({ db }) => db.rows(`${FLEET} ORDER BY length(f.callsign), f.callsign`));
route('GET', '/fleet/:id', { perm: ['fleet', 'view'] }, async ({ db, params: { id } }) => {
  const f = await db.one(`${FLEET} WHERE f.id=?1`, [id]);
  if (!f) throw notFound('No se ha encontrado la aeronave.');
  f.maintenance = await db.rows('SELECT m.kind, m.detail, m.hours_at, m.performed_on, m.created_at, coalesce(p.name,u.username) AS actor FROM fleet_maintenance m LEFT JOIN users u ON u.id=m.actor_id LEFT JOIN personnel p ON p.id=u.personnel_id WHERE m.fleet_id=?1 ORDER BY m.created_at DESC LIMIT 50', [id]);
  f.flight_list = await db.rows('SELECT l.code, l.flight_date, l.duration_minutes, l.mission_type, l.status, p.name AS pilot FROM flight_logs l JOIN personnel p ON p.id=l.pilot_id WHERE l.fleet_id=?1 ORDER BY l.flight_date DESC, l.departure_time DESC LIMIT 30', [id]);
  f.files = await db.rows(`SELECT id, filename, mime, size, created_at FROM files WHERE entity_type='fleet' AND entity_id=?1 AND deleted_at IS NULL AND id IS NOT ?2 ORDER BY created_at DESC`, [id, f.photo_file_id]);
  return f;
});
route('POST', '/fleet', { perm: ['fleet', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, fleetSchema); checkModel(d);
  const f = await ctx.db.one(`INSERT INTO fleet (${FCOLS}) VALUES (${FCOLS.map((_, i) => `?${i + 1}`)}) RETURNING id`, FCOLS.map((c) => d[c]));
  await saveCrew(ctx.db, f.id, d.crew, d.max_crew);
  ctx.audit('AERONAVE_ALTA', 'fleet', f.id, `Alta de ${d.callsign} (${d.game_model})`);
  return f;
});
route('PUT', '/fleet/:id', { perm: ['fleet', 'edit'] }, async (ctx) => {
  const { db, params: { id } } = ctx;
  const d = parse(ctx.body, { ...fleetSchema, version: common.version() }); checkModel(d);
  const f = await lockRow(db, 'fleet', id, d.version);
  await db.query(`UPDATE fleet SET ${FCOLS.map((c, i) => `${c}=?${i + 2}`)} WHERE id=?1`, [id, ...FCOLS.map((c) => d[c])]);
  await saveCrew(db, id, d.crew, d.max_crew);
  if (f.status !== d.status) await maint(ctx, id, 'Cambio de estado', `${f.status} → ${d.status}`, await hoursOf(db, id));
  const changes = FCOLS.filter((k) => d[k] !== f[k]).map((k) => ({ campo: k, antes: f[k], ahora: d[k] }));
  ctx.audit('AERONAVE_EDITADA', 'fleet', id, `${d.callsign} actualizada`, { changes });
});
route('DELETE', '/fleet/:id', { perm: ['fleet', 'delete'] }, async (ctx) => {
  const f = await lockRow(ctx.db, 'fleet', ctx.params.id);
  await ctx.db.query('DELETE FROM fleet WHERE id=?1', [f.id]);
  await ctx.db.query(`UPDATE files SET deleted_at=now() WHERE entity_type='fleet' AND entity_id=?1 AND deleted_at IS NULL`, [f.id]);
  ctx.audit('AERONAVE_ELIMINADA', 'fleet', f.id, `${f.callsign} eliminada del inventario`, { before: f });
});
route('POST', '/fleet/:id/maintenance', { perm: ['fleet', 'approve'] }, async (ctx) => {
  const { db, params: { id } } = ctx;
  const d = parse(ctx.body, { kind: t.oneOf(['Revisión periódica', 'Reparación', 'Inspección'], { req: true }), detail: t.text(1000, { req: true, min: 5 }), performed_on: t.date({ req: true }), set_operational: t.bool(), version: common.version() });
  const f = await lockRow(db, 'fleet', id, d.version);
  const hours = await hoursOf(db, id);
  await maint(ctx, id, d.kind, d.detail, hours, d.performed_on);
  const reset = d.kind === 'Revisión periódica';
  await db.query('UPDATE fleet SET last_maintenance_hours=CASE WHEN ?2 THEN ?3 ELSE last_maintenance_hours END, last_maintenance_at=?4, status=CASE WHEN ?5 THEN \'Operativa\' ELSE status END WHERE id=?1', [id, reset, hours, d.performed_on, d.set_operational]);
  ctx.audit('MANTENIMIENTO', 'fleet', id, `${d.kind} de ${f.callsign} a las ${hours} h`, { detail: d.detail });
});

/* ---------- Horas de vuelo ---------- */
const FLIGHTS = `SELECT l.*, f.callsign, f.game_model, pi.name AS pilot, pi.badge AS pilot_badge, co.name AS copilot, su.name AS supervisor, o.code AS operation_code, coalesce(rp.name, ru.username) AS reviewer
  FROM flight_logs l JOIN fleet f ON f.id=l.fleet_id JOIN personnel pi ON pi.id=l.pilot_id LEFT JOIN personnel co ON co.id=l.copilot_id LEFT JOIN personnel su ON su.id=l.supervisor_id
  LEFT JOIN operations o ON o.id=l.operation_id LEFT JOIN users ru ON ru.id=l.reviewed_by LEFT JOIN personnel rp ON rp.id=ru.personnel_id`;
const flightSchema = {
  fleet_id: t.uuid({ req: true }), pilot_id: t.uuid({ req: true }), copilot_id: t.uuid(), supervisor_id: t.uuid(), operation_id: t.uuid(), flight_date: t.date({ req: true }),
  departure_time: t.time({ req: true }), arrival_time: t.time({ req: true }), origin: t.text(80), destination: t.text(80), mission_type: t.oneOf(MISSIONS, { req: true }), remarks: t.text(2000),
};
const LCOLS = Object.keys(flightSchema);
const norm = (k, v) => (k.endsWith('_time') ? String(v).slice(0, 5) : String(v ?? ''));
const own = (user, l) => [l.pilot_id, l.copilot_id].includes(user.personnel_id);

async function checkFlight(ctx, d, id = null) {
  const { db, user } = ctx;
  if (!can(user, 'flights', 'edit') && !own(user, d)) throw forbidden('Solo puedes registrar vuelos en los que participas como piloto o copiloto.');
  if (d.departure_time === d.arrival_time) throw bad('Revisa los campos marcados.', { arrival_time: 'Debe ser distinta de la hora de salida.' });
  if (d.copilot_id === d.pilot_id) throw bad('Revisa los campos marcados.', { copilot_id: 'Debe ser una persona distinta del piloto.' });
  if (d.flight_date > new Date(Date.now() + 864e5).toISOString().slice(0, 10)) throw bad('Revisa los campos marcados.', { flight_date: 'La fecha no puede ser futura.' });
  const f = await db.one('SELECT id, callsign, status FROM fleet WHERE id=?1', [d.fleet_id]);
  if (!f) throw notFound('La aeronave ya no existe.');
  if (!id && ['En mantenimiento', 'Fuera de servicio'].includes(f.status) && d.flight_date >= new Date().toISOString().slice(0, 10)) throw conflict(`${f.callsign} está «${f.status}»: no puede registrar vuelos de hoy.`);
  const clash = await db.one(`WITH n AS (SELECT datetime(?2 || ' ' || ?3) AS a, datetime(?2 || ' ' || ?4, CASE WHEN ?4 < ?3 THEN '+1 day' ELSE '+0 day' END) AS b)
    SELECT l.code, (l.fleet_id=?1) AS same_aircraft FROM n, flight_logs l WHERE l.flight_date BETWEEN date(?2,'-1 day') AND date(?2,'+1 day') AND l.status<>'Rechazado' AND l.id IS NOT ?5
      AND (l.fleet_id=?1 OR l.pilot_id IN (SELECT value FROM json_each(?6)) OR l.copilot_id IN (SELECT value FROM json_each(?6)))
      AND datetime(l.flight_date || ' ' || l.departure_time) < n.b AND datetime(l.flight_date || ' ' || l.departure_time, '+' || l.duration_minutes || ' minutes') > n.a LIMIT 1`,
    [d.fleet_id, d.flight_date, d.departure_time, d.arrival_time, id, [d.pilot_id, d.copilot_id].filter(Boolean)]);
  if (clash) throw conflict(`El horario se solapa con el vuelo ${clash.code} ${clash.same_aircraft ? `de ${f.callsign}` : 'de uno de los tripulantes'}.`);
  return f;
}

route('GET', '/flights', { perm: ['flights', 'view'] }, ({ db, query }) => {
  const q = parse(query, { from: t.date(), to: t.date(), fleet_id: t.uuid(), personnel_id: t.uuid(), status: t.oneOf(['Pendiente', 'Validado', 'Rechazado']) });
  return db.rows(`${FLIGHTS} WHERE (?1 IS NULL OR l.flight_date>=?1) AND (?2 IS NULL OR l.flight_date<=?2) AND (?3 IS NULL OR l.fleet_id=?3)
    AND (?4 IS NULL OR l.pilot_id=?4 OR l.copilot_id=?4) AND (?5 IS NULL OR l.status=?5) ORDER BY l.flight_date DESC, l.departure_time DESC LIMIT 1000`, [q.from, q.to, q.fleet_id, q.personnel_id, q.status]);
});
route('POST', '/flights', { perm: ['flights', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, flightSchema);
  const f = await checkFlight(ctx, d);
  const l = await ctx.db.one(`INSERT INTO flight_logs (${LCOLS}, created_by, code) VALUES (${LCOLS.map((_, i) => `?${i + 1}`)}, ?${LCOLS.length + 1}, ?${LCOLS.length + 2}) RETURNING id, code, duration_minutes`, [...LCOLS.map((c) => d[c]), ctx.user.id, await ctx.db.code('flight', 'V-', 5)]);
  ctx.audit('VUELO_REGISTRADO', 'flights', l.id, `${l.code}: ${f.callsign}, ${l.duration_minutes} min`);
  ctx.notifyPersonnel(d.supervisor_id, 'Vuelo pendiente de validar', `${l.code} de ${f.callsign}`, '#/vuelos');
  return l;
});
route('PUT', '/flights/:id', { perm: ['flights', 'view'] }, async (ctx) => {
  const { db, user, params: { id } } = ctx;
  const d = parse(ctx.body, { ...flightSchema, version: common.version() });
  const l = await lockRow(db, 'flight_logs', id, d.version);
  if (!can(user, 'flights', 'edit') && !(l.created_by === user.id && l.status === 'Pendiente')) throw forbidden('Solo puedes corregir tus vuelos mientras están pendientes de validar.');
  await checkFlight(ctx, d, id);
  await db.query(`UPDATE flight_logs SET ${LCOLS.map((c, i) => `${c}=?${i + 2}`)}, status='Pendiente', reviewed_by=NULL, review_note='' WHERE id=?1`, [id, ...LCOLS.map((c) => d[c])]);
  ctx.audit('VUELO_EDITADO', 'flights', id, `${l.code} corregido`, { changes: LCOLS.filter((k) => norm(k, l[k]) !== norm(k, d[k])).map((k) => ({ campo: k, antes: l[k], ahora: d[k] })) });
});
route('POST', '/flights/:id/review', { perm: ['flights', 'approve'] }, async (ctx) => {
  const { db, user, params: { id } } = ctx;
  const d = parse(ctx.body, { status: t.oneOf(['Validado', 'Rechazado'], { req: true }), note: t.text(500), version: common.version() });
  if (d.status === 'Rechazado' && d.note.length < 5) throw bad('Revisa los campos marcados.', { note: 'Explica el motivo del rechazo.' });
  const l = await lockRow(db, 'flight_logs', id, d.version);
  if (own(user, l) && !user.is_founder) throw forbidden('No puedes validar un vuelo en el que has participado.');
  await db.query('UPDATE flight_logs SET status=?2, review_note=?3, reviewed_by=?4 WHERE id=?1', [id, d.status, d.note, user.id]);
  ctx.audit(d.status === 'Validado' ? 'VUELO_VALIDADO' : 'VUELO_RECHAZADO', 'flights', id, `${l.code} ${d.status.toLowerCase()}`, { note: d.note });
  ctx.notifyPersonnel([l.pilot_id, l.copilot_id], `Vuelo ${l.code} ${d.status.toLowerCase()}`, d.note, '#/vuelos');
});
route('DELETE', '/flights/:id', { perm: ['flights', 'delete'] }, async (ctx) => {
  const l = await lockRow(ctx.db, 'flight_logs', ctx.params.id);
  await ctx.db.query('DELETE FROM flight_logs WHERE id=?1', [l.id]);
  ctx.audit('VUELO_ELIMINADO', 'flights', l.id, `${l.code} eliminado`, { before: l });
});

/* ---------- Inicio de turno ---------- */
// Un turno puede empezar «en vivo» (el reloj corre hasta que se finaliza) o registrarse con su hora de inicio y fin.
// Al terminar se crea el vuelo, pendiente de validar como cualquier otro: así cuenta en la flota, las horas y la clasificación.
const SHIFTS = `SELECT s.*, f.callsign, f.game_model, f.real_model, f.category, pi.name AS pilot, pi.badge AS pilot_badge, co.name AS copilot, co.badge AS copilot_badge, su.name AS supervisor,
  l.code AS flight_code, l.status AS flight_status, l.duration_minutes
  FROM shifts s JOIN fleet f ON f.id=s.fleet_id JOIN personnel pi ON pi.id=s.pilot_id LEFT JOIN personnel co ON co.id=s.copilot_id LEFT JOIN personnel su ON su.id=s.supervisor_id LEFT JOIN flight_logs l ON l.id=s.flight_id`;
const shiftSchema = { fleet_id: t.uuid({ req: true }), pilot_id: t.uuid({ req: true }), copilot_id: t.uuid(), supervisor_id: t.uuid(), mission_type: t.oneOf(MISSIONS, { req: true }),
  origin: t.text(80), remarks: t.text(2000), tz_offset: t.int(-840, 840, { def: 0 }) };
const MIN = 60000, DAY = 1440 * MIN;
/** Fecha y hora locales del usuario (getTimezoneOffset del navegador) a partir de un instante UTC. */
const local = (iso, offset) => { const d = new Date(Date.parse(iso) - offset * MIN).toISOString(); return { date: d.slice(0, 10), time: d.slice(11, 16) }; };

async function closeShift(ctx, s, endedAt, extra) {
  const { db } = ctx;
  const ms = Date.parse(endedAt) - Date.parse(s.started_at);
  if (ms < MIN) throw bad('El turno debe durar al menos un minuto. Si se inició por error, cancélalo.');
  if (ms >= DAY) throw bad('Un turno no puede durar 24 horas o más. Cancélalo y regístralo con sus horas reales.');
  const a = local(s.started_at, s.tz_offset), b = local(endedAt, s.tz_offset);
  if (a.time === b.time) throw bad('El turno debe durar al menos un minuto. Si se inició por error, cancélalo.');
  const d = { fleet_id: s.fleet_id, pilot_id: s.pilot_id, copilot_id: s.copilot_id, supervisor_id: s.supervisor_id, operation_id: null, flight_date: a.date, departure_time: a.time, arrival_time: b.time,
    origin: s.origin, destination: extra.destination, mission_type: s.mission_type, remarks: [extra.remarks, `Turno ${s.code} (${s.mode.toLowerCase()}).`].filter(Boolean).join('\n') };
  const f = await checkFlight(ctx, d, s.mode === 'En vivo' ? s.id : null);   // en vivo la aeronave ya está en el aire: no se bloquea si entretanto pasa a mantenimiento
  const l = await db.one(`INSERT INTO flight_logs (${LCOLS}, created_by, code) VALUES (${LCOLS.map((_, i) => `?${i + 1}`)}, ?${LCOLS.length + 1}, ?${LCOLS.length + 2}) RETURNING id, code, duration_minutes`, [...LCOLS.map((c) => d[c]), ctx.user.id, await db.code('flight', 'V-', 5)]);
  await db.query(`UPDATE shifts SET status='Finalizado', ended_at=?2, destination=?3, remarks=?4, flight_id=?5 WHERE id=?1`, [s.id, endedAt, extra.destination, extra.remarks, l.id]);
  ctx.notifyPersonnel(s.supervisor_id, 'Vuelo pendiente de validar', `${l.code} de ${f.callsign} (turno ${s.code})`, '#/vuelos');
  return l;
}
async function releaseAircraft(db, fleetId) {
  await db.query(`UPDATE fleet SET status='Operativa' WHERE id=?1 AND status='En vuelo' AND NOT EXISTS (SELECT 1 FROM shifts WHERE fleet_id=?1 AND status='En curso')`, [fleetId]);
}
const mayClose = (user, s) => can(user, 'flights', 'edit') || s.created_by === user.id || [s.pilot_id, s.copilot_id].includes(user.personnel_id);

route('GET', '/shifts', { perm: ['flights', 'view'] }, async ({ db }) => ({
  live: await db.rows(`${SHIFTS} WHERE s.status='En curso' ORDER BY s.started_at`),
  recent: await db.rows(`${SHIFTS} WHERE s.status<>'En curso' ORDER BY coalesce(s.ended_at, s.updated_at) DESC LIMIT 60`),
  now: new Date().toISOString(),
}));
route('POST', '/shifts', { perm: ['flights', 'create'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, { ...shiftSchema, mode: t.oneOf(['En vivo', 'Con horas'], { req: true }), started_at: t.datetime(), ended_at: t.datetime(), destination: t.text(80) });
  if (d.copilot_id === d.pilot_id) throw bad('Revisa los campos marcados.', { copilot_id: 'Debe ser una persona distinta del piloto.' });
  if (!can(user, 'flights', 'edit') && ![d.pilot_id, d.copilot_id].includes(user.personnel_id)) throw forbidden('Solo puedes iniciar turnos en los que vas como piloto o copiloto.');
  const crew = [d.pilot_id, d.copilot_id].filter(Boolean);
  const people = await db.rows(`SELECT id, name, status FROM personnel WHERE id IN (SELECT value FROM json_each(?1))`, [crew]);
  if (people.length !== crew.length) throw notFound('Uno de los tripulantes ya no existe.');
  const off = people.find((p) => p.status !== 'Activo');
  if (off) throw conflict(`${off.name} no está en servicio activo (${off.status.toLowerCase()}).`);
  const now = new Date();
  if (d.mode === 'Con horas') {
    if (!d.started_at || !d.ended_at) throw bad('Revisa los campos marcados.', { [d.started_at ? 'ended_at' : 'started_at']: 'Indica la hora.' });
    if (Date.parse(d.ended_at) > now.getTime() + 2 * MIN) throw bad('Revisa los campos marcados.', { ended_at: 'La hora de finalización no puede ser futura.' });
    if (Date.parse(d.ended_at) <= Date.parse(d.started_at)) throw bad('Revisa los campos marcados.', { ended_at: 'Debe ser posterior a la hora de inicio.' });
  }
  const f = await db.one('SELECT id, callsign, status FROM fleet WHERE id=?1', [d.fleet_id]);
  if (!f) throw notFound('La aeronave ya no existe.');
  if (d.mode === 'En vivo') {
    if (f.status !== 'Operativa') throw conflict(`${f.callsign} está «${f.status}»: no puede iniciar un turno ahora.`);
    const busy = await db.one(`SELECT s.code, s.fleet_id=?1 AS same, p.name FROM shifts s LEFT JOIN personnel p ON p.id IN (s.pilot_id, s.copilot_id) AND p.id IN (SELECT value FROM json_each(?2))
      WHERE s.status='En curso' AND (s.fleet_id=?1 OR s.pilot_id IN (SELECT value FROM json_each(?2)) OR s.copilot_id IN (SELECT value FROM json_each(?2))) LIMIT 1`, [d.fleet_id, crew]);
    if (busy) throw conflict(busy.same ? `${f.callsign} ya está en servicio (turno ${busy.code}).` : `${busy.name} ya está en un turno en curso (${busy.code}).`);
  }
  const s = await db.one(`INSERT INTO shifts (code, mode, fleet_id, pilot_id, copilot_id, supervisor_id, mission_type, origin, remarks, started_at, tz_offset, created_by)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) RETURNING *`,
    [await db.code('shift', 'TUR-', 5), d.mode, d.fleet_id, d.pilot_id, d.copilot_id, d.supervisor_id, d.mission_type, d.origin, d.remarks, d.mode === 'En vivo' ? now.toISOString() : new Date(d.started_at).toISOString(), d.tz_offset, user.id]);
  if (d.mode === 'En vivo') {
    await db.query(`UPDATE fleet SET status='En vuelo' WHERE id=?1`, [d.fleet_id]);
    ctx.audit('TURNO_INICIADO', 'flights', s.id, `${s.code}: ${f.callsign} en servicio`);
    return { id: s.id, code: s.code };
  }
  const l = await closeShift(ctx, s, new Date(d.ended_at).toISOString(), { destination: d.destination, remarks: d.remarks });
  ctx.audit('TURNO_REGISTRADO', 'flights', s.id, `${s.code}: ${f.callsign}, ${l.duration_minutes} min (vuelo ${l.code})`);
  return { id: s.id, code: s.code, flight_code: l.code };
});
route('POST', '/shifts/:id/finish', { perm: ['flights', 'view'] }, async (ctx) => {
  const d = parse(ctx.body, { destination: t.text(80), remarks: t.text(2000), version: common.version() });
  const s = await lockRow(ctx.db, 'shifts', ctx.params.id, d.version);
  if (s.status !== 'En curso') throw conflict('Este turno ya no está en curso.');
  if (!mayClose(ctx.user, s)) throw forbidden('Solo la tripulación del turno o la supervisión pueden finalizarlo.');
  const l = await closeShift(ctx, s, new Date().toISOString(), { destination: d.destination, remarks: d.remarks || s.remarks });
  await releaseAircraft(ctx.db, s.fleet_id);
  ctx.audit('TURNO_FINALIZADO', 'flights', s.id, `${s.code} finalizado: ${l.duration_minutes} min (vuelo ${l.code})`);
  return { flight_code: l.code, duration_minutes: l.duration_minutes };
});
route('POST', '/shifts/:id/cancel', { perm: ['flights', 'view'] }, async (ctx) => {
  const d = parse(ctx.body, { reason: t.text(300), version: common.version() });
  const s = await lockRow(ctx.db, 'shifts', ctx.params.id, d.version);
  if (s.status !== 'En curso') throw conflict('Este turno ya no está en curso.');
  if (!mayClose(ctx.user, s)) throw forbidden('Solo la tripulación del turno o la supervisión pueden cancelarlo.');
  await ctx.db.query(`UPDATE shifts SET status='Cancelado', ended_at=?2, remarks=trim(remarks || char(10) || ?3) WHERE id=?1`, [s.id, new Date().toISOString(), d.reason ? `Cancelado: ${d.reason}` : 'Cancelado.']);
  await releaseAircraft(ctx.db, s.fleet_id);
  ctx.audit('TURNO_CANCELADO', 'flights', s.id, `${s.code} cancelado`, { reason: d.reason });
});

/* ---------- Operaciones ---------- */
const OPS = `SELECT o.*, re.name AS responsible, re.badge AS responsible_badge,
  (SELECT coalesce(json_group_array(json_object('id',p.id,'badge',p.badge,'name',p.name) ORDER BY p.rank_id DESC),'[]') FROM operation_personnel x JOIN personnel p ON p.id=x.personnel_id WHERE x.operation_id=o.id) AS personnel,
  (SELECT coalesce(json_group_array(json_object('id',f.id,'callsign',f.callsign) ORDER BY f.callsign),'[]') FROM operation_aircraft x JOIN fleet f ON f.id=x.fleet_id WHERE x.operation_id=o.id) AS aircraft,
  (SELECT count(*) FROM files WHERE entity_type='operation' AND entity_id=o.id AND deleted_at IS NULL) AS file_count
  FROM operations o JOIN personnel re ON re.id=o.responsible_id`;
const opSchema = {
  title: t.text(120, { req: true, min: 3 }), type: t.oneOf(MISSIONS, { req: true }), priority: t.oneOf(['Baja', 'Media', 'Alta', 'Crítica'], { req: true }), status: t.oneOf(['Planificada', 'En curso', 'Finalizada', 'Cancelada'], { req: true }),
  starts_at: t.datetime({ req: true }), ends_at: t.datetime(), zone: t.text(120), responsible_id: t.uuid({ req: true }), description: t.text(5000), result: t.text(5000),
  personnel: t.uuids(), aircraft: t.uuids(),
};
const OCOLS = ['title', 'type', 'priority', 'status', 'starts_at', 'ends_at', 'zone', 'responsible_id', 'description', 'result'];
async function saveOp(ctx, id, d) {
  const { db } = ctx;
  if (d.ends_at && d.ends_at < d.starts_at) throw bad('Revisa los campos marcados.', { ends_at: 'Debe ser posterior al inicio.' });
  if (d.status === 'Finalizada' && !d.result) throw bad('Revisa los campos marcados.', { result: 'Indica el resultado para finalizar la operación.' });
  if (d.status === 'Finalizada' && !can(ctx.user, 'operations', 'approve') && d.responsible_id !== ctx.user.personnel_id) throw forbidden('Solo el responsable o un rango con permiso de aprobación puede finalizar la operación.');
  const before = id ? (await db.rows('SELECT personnel_id FROM operation_personnel WHERE operation_id=?1', [id])).map((x) => x.personnel_id) : [];
  const vals = OCOLS.map((c) => d[c]);
  const o = id ? await db.one(`UPDATE operations SET ${OCOLS.map((c, i) => `${c}=?${i + 2}`)} WHERE id=?1 RETURNING id, code`, [id, ...vals])
    : await db.one(`INSERT INTO operations (${OCOLS}, code) VALUES (${OCOLS.map((_, i) => `?${i + 1}`)}, ?${OCOLS.length + 1}) RETURNING id, code`, [...vals, await db.code('operation', 'OP-', 4)]);
  await db.query('DELETE FROM operation_personnel WHERE operation_id=?1', [o.id]);
  await db.query('DELETE FROM operation_aircraft WHERE operation_id=?1', [o.id]);
  await db.query('INSERT INTO operation_personnel SELECT ?1, value FROM json_each(?2)', [o.id, d.personnel]);
  await db.query('INSERT INTO operation_aircraft SELECT ?1, value FROM json_each(?2)', [o.id, d.aircraft]);
  ctx.notifyPersonnel(d.personnel.filter((p) => !before.includes(p)), `Asignado a la operación ${o.code}`, d.title, '#/operaciones');
  return o;
}
route('GET', '/operations', { perm: ['operations', 'view'] }, ({ db }) => db.rows(`${OPS} ORDER BY o.starts_at DESC LIMIT 1000`));
route('GET', '/operations/:id', { perm: ['operations', 'view'] }, async ({ db, params: { id } }) => {
  const o = await db.one(`${OPS} WHERE o.id=?1`, [id]);
  if (!o) throw notFound('No se ha encontrado la operación.');
  o.files = await db.rows(`SELECT id, filename, mime, size, created_at FROM files WHERE entity_type='operation' AND entity_id=?1 AND deleted_at IS NULL ORDER BY created_at DESC`, [id]);
  o.flights = await db.rows('SELECT l.code, f.callsign, l.duration_minutes, l.flight_date, l.status FROM flight_logs l JOIN fleet f ON f.id=l.fleet_id WHERE l.operation_id=?1 ORDER BY l.flight_date', [id]);
  return o;
});
route('POST', '/operations', { perm: ['operations', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, opSchema);
  const o = await saveOp(ctx, null, d);
  ctx.audit('OPERACION_CREADA', 'operations', o.id, `${o.code} · ${d.title}`);
  return o;
});
route('PUT', '/operations/:id', { perm: ['operations', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { ...opSchema, version: common.version() });
  const b = await lockRow(ctx.db, 'operations', ctx.params.id, d.version);
  if (b.status === 'Finalizada' && !can(ctx.user, 'operations', 'approve')) throw forbidden('La operación está finalizada: solo puede modificarla un rango con permiso de aprobación.');
  const o = await saveOp(ctx, b.id, d);
  ctx.audit('OPERACION_EDITADA', 'operations', o.id, `${o.code}: ${b.status === d.status ? 'actualizada' : `${b.status} → ${d.status}`}`);
});
route('DELETE', '/operations/:id', { perm: ['operations', 'delete'] }, async (ctx) => {
  const o = await lockRow(ctx.db, 'operations', ctx.params.id);
  await ctx.db.query('DELETE FROM operations WHERE id=?1', [o.id]);
  await ctx.db.query(`UPDATE files SET deleted_at=now() WHERE entity_type='operation' AND entity_id=?1 AND deleted_at IS NULL`, [o.id]);
  ctx.audit('OPERACION_ELIMINADA', 'operations', o.id, `${o.code} eliminada`, { before: o });
});

/* ---------- Artillado ---------- */
route('GET', '/armament', { perm: ['armament', 'view'] }, async ({ db }) => {
  const list = await db.rows(`SELECT a.*, d.code AS document_code, d.title AS document_title, p.name AS responsible, p.badge AS responsible_badge, coalesce(rp.name,ru.username) AS registered, coalesce(vp.name,vu.username) AS revoked
    FROM armament_authorizations a JOIN documents d ON d.id=a.document_id JOIN personnel p ON p.id=a.responsible_id LEFT JOIN users ru ON ru.id=a.registered_by LEFT JOIN personnel rp ON rp.id=ru.personnel_id
    LEFT JOIN users vu ON vu.id=a.revoked_by LEFT JOIN personnel vp ON vp.id=vu.personnel_id ORDER BY a.created_at DESC`);
  return {
    enabled: list.some((a) => a.active), history: list,
    documents: await db.rows(`SELECT d.id, d.code, d.title FROM documents d WHERE d.category='Autorización' AND d.status='Vigente' AND EXISTS (SELECT 1 FROM files f WHERE f.entity_type='document' AND f.entity_id=d.id AND f.deleted_at IS NULL) ORDER BY d.code`),
  };
});
route('POST', '/armament/authorize', { perm: ['armament', 'approve'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, { document_id: t.uuid({ req: true }), reference: t.text(80, { req: true, min: 3 }), responsible_id: t.uuid({ req: true }), authorized_on: t.date({ req: true }), notes: t.text(2000) });
  const doc = await db.one(`SELECT d.code FROM documents d WHERE d.id=?1 AND d.category='Autorización' AND d.status='Vigente' AND EXISTS (SELECT 1 FROM files f WHERE f.entity_type='document' AND f.entity_id=d.id AND f.deleted_at IS NULL)`, [d.document_id]);
  if (!doc) throw bad('Revisa los campos marcados.', { document_id: 'Debe ser un documento vigente de categoría «Autorización» con el archivo oficial adjunto.' });
  if (d.authorized_on > new Date(Date.now() + 864e5).toISOString().slice(0, 10)) throw bad('Revisa los campos marcados.', { authorized_on: 'La fecha no puede ser futura.' });
  const a = await db.one('INSERT INTO armament_authorizations (document_id,reference,responsible_id,authorized_on,notes,registered_by) VALUES (?1,?2,?3,?4,?5,?6) RETURNING id', [d.document_id, d.reference, d.responsible_id, d.authorized_on, d.notes, user.id]);
  ctx.audit('ARTILLADO_AUTORIZADO', 'armament', a.id, `Artillado autorizado según ${doc.code} (${d.reference})`, d);
  ctx.notifyRole('armament', 'view', 'Artillado autorizado', `Referencia ${d.reference}`, '#/artillado');
});
route('POST', '/armament/suspend', { perm: ['armament', 'approve'] }, async (ctx) => {
  const d = parse(ctx.body, { reason: t.text(1000, { req: true, min: 5 }) });
  const a = await ctx.db.one('UPDATE armament_authorizations SET active=false, revoked_at=now(), revoked_by=?1, revoke_reason=?2 WHERE active RETURNING id, reference', [ctx.user.id, d.reason]);
  if (!a) throw conflict('El artillado ya está suspendido.');
  const c = await ctx.db.rows(`UPDATE personnel_certifications SET status='Suspendida' WHERE status='Vigente' AND certification_id IN (SELECT id FROM certifications WHERE requires_armament) RETURNING id`);
  ctx.audit('ARTILLADO_SUSPENDIDO', 'armament', a.id, `Artillado suspendido (${a.reference})`, { reason: d.reason, certifications_suspended: c.length });
  ctx.notifyRole('armament', 'view', 'Artillado suspendido', d.reason, '#/artillado');
});
