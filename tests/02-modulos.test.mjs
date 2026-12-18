import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startEnv, member, PASS, SECRET, PDF, PNG } from './helpers.mjs';

let env, chief, sup, inst, off, trainee, L;
const today = new Date().toISOString().slice(0, 10);
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
before(async () => {
  env = await startEnv(); chief = new env.Client();
  await chief.ok('POST', '/setup/init', { username: 'chief', name: 'Jefe Fundador', badge: '0001', password: PASS, password2: PASS, secret: SECRET });
  await chief.login('chief');
  sup = await member(env, chief, { badge: '3001', name: 'Sara Supervisora', rank_id: 5, username: 'sara' });
  inst = await member(env, chief, { badge: '3002', name: 'Iván Instructor', rank_id: 4, username: 'ivan' });
  off = await member(env, chief, { badge: '3003', name: 'Olga Oficial', rank_id: 2, username: 'olga' });
  trainee = await member(env, chief, { badge: '3004', name: 'Teo Trainee', rank_id: 1, username: 'teo' });
  L = await chief.ok('GET', '/lookups');
});
after(() => env.stop());
const craft = (cs) => L.fleet.find((f) => f.callsign === cs).id;
const flight = (o = {}) => ({ fleet_id: craft('AIR-40'), pilot_id: off.personnelId, copilot_id: '', supervisor_id: sup.personnelId, operation_id: '', flight_date: day(-2), departure_time: '10:00', arrival_time: '11:30', origin: 'LSIA', destination: 'Sandy Shores', mission_type: 'Patrullaje', remarks: '', ...o });
const hours = async (cs) => (await chief.ok('GET', '/fleet')).find((f) => f.callsign === cs).hours;

test('flota: inventario inicial exacto y AIR-90 sin modelo inventado', async () => {
  const f = await chief.ok('GET', '/fleet');
  assert.deepEqual(f.map((x) => x.callsign).sort(), ['AIR-100', 'AIR-40', 'AIR-50', 'AIR-60', 'AIR-70', 'AIR-80', 'AIR-90', 'DUSTER-01']);
  const a90 = f.find((x) => x.callsign === 'AIR-90');
  assert.equal(a90.real_model, ''); assert.equal(a90.model_pending, true);
});
test('flota: alta, edición, concurrencia, mantenimiento y permisos', async () => {
  const d = { callsign: 'test-1', game_model: 'Maverick', real_model: 'Bell 206', model_pending: false, category: 'Helicóptero', status: 'Operativa', base_hours: 12.5, maintenance_interval: 50, max_crew: 3, crew: [off.personnelId] };
  await off.fails(403, 'POST', '/fleet', d);
  await chief.fails(400, 'POST', '/fleet', { ...d, real_model: '' });
  const { id } = await chief.ok('POST', '/fleet', d);
  await chief.fails(409, 'POST', '/fleet', d);
  const f = await sup.ok('GET', `/fleet/${id}`);
  assert.equal(f.callsign, 'TEST-1'); assert.equal(f.crew[0].name, 'Olga Oficial');
  await sup.ok('PUT', `/fleet/${id}`, { ...f, crew: [], status: 'En mantenimiento' });
  assert.equal((await chief.fails(409, 'PUT', `/fleet/${id}`, { ...f, crew: [], notes: 'cambio antiguo' })).code, 'stale');
  const g = await chief.ok('GET', `/fleet/${id}`);
  await sup.ok('POST', `/fleet/${id}/maintenance`, { kind: 'Revisión periódica', detail: 'Revisión de 50 horas', performed_on: today, set_operational: true, version: g.version });
  const h = await chief.ok('GET', `/fleet/${id}`);
  assert.equal(h.status, 'Operativa'); assert.equal(h.hours_since_maintenance, 0); assert.equal(h.last_maintenance_hours, 12.5); assert.equal(h.maintenance.length, 2);
  await sup.fails(403, 'DELETE', `/fleet/${id}`); await chief.ok('DELETE', `/fleet/${id}`);
});

test('vuelos: duración calculada por el servidor, cruce de medianoche, solapes y validación', async () => {
  await trainee.fails(403, 'POST', '/flights', flight());
  await off.fails(400, 'POST', '/flights', flight({ arrival_time: '10:00' }));
  await off.fails(400, 'POST', '/flights', flight({ copilot_id: off.personnelId }));
  await off.fails(400, 'POST', '/flights', flight({ flight_date: day(5) }));
  const l = await off.ok('POST', '/flights', { ...flight(), duration_minutes: 99999 });
  assert.equal(l.duration_minutes, 90); assert.equal(await hours('AIR-40'), 1.5);
  await off.fails(409, 'POST', '/flights', flight({ departure_time: '11:00', arrival_time: '12:00' }));
  await off.fails(409, 'POST', '/flights', flight({ fleet_id: craft('AIR-50'), departure_time: '11:00', arrival_time: '12:00' }));
  const n = await off.ok('POST', '/flights', flight({ departure_time: '23:30', arrival_time: '00:45', copilot_id: trainee.personnelId }));
  assert.equal(n.duration_minutes, 75);
  await trainee.fails(409, 'POST', '/flights', flight({ flight_date: day(-1), pilot_id: trainee.personnelId, departure_time: '00:15', arrival_time: '01:00' }));
  await trainee.fails(409, 'POST', '/flights', flight({ fleet_id: craft('AIR-90'), flight_date: today, pilot_id: trainee.personnelId, departure_time: '03:15', arrival_time: '04:00' }));
  let row = (await off.ok('GET', '/flights')).find((x) => x.id === l.id);
  await off.ok('PUT', `/flights/${l.id}`, { ...row, arrival_time: '12:00' }); assert.equal(await hours('AIR-40'), 3.25);
  row = (await off.ok('GET', '/flights')).find((x) => x.id === l.id);
  await off.fails(403, 'POST', `/flights/${l.id}/review`, { status: 'Validado', version: row.version });
  await sup.ok('POST', `/flights/${l.id}/review`, { status: 'Validado', version: row.version });
  row = (await off.ok('GET', '/flights')).find((x) => x.id === l.id);
  await off.fails(403, 'PUT', `/flights/${l.id}`, row);
  const m = (await sup.ok('GET', '/flights')).find((x) => x.id === n.id);
  await sup.ok('POST', `/flights/${n.id}/review`, { status: 'Rechazado', note: 'Horario incorrecto', version: m.version });
  assert.equal(await hours('AIR-40'), 2, 'un vuelo rechazado no suma horas');
  assert.equal((await chief.ok('GET', `/personnel/${off.personnelId}`)).hours, 2);
  assert.ok((await off.ok('GET', '/notifications')).some((x) => /validado/.test(x.title)));
  const own = await sup.ok('POST', '/flights', flight({ pilot_id: sup.personnelId, fleet_id: craft('AIR-80') }));
  await sup.fails(403, 'POST', `/flights/${own.id}/review`, { status: 'Validado', version: 1 });
  await chief.fails(409, 'DELETE', `/fleet/${craft('AIR-40')}`);
  // Los totales que mantienen los triggers coinciden siempre con la suma real de los vuelos.
  const bad = await env.withDb((db) => db.rows(`WITH r AS (SELECT fleet_id AS e, duration_minutes AS m FROM flight_logs WHERE status<>'Rechazado' UNION ALL SELECT pilot_id, duration_minutes FROM flight_logs WHERE status<>'Rechazado' UNION ALL SELECT copilot_id, duration_minutes FROM flight_logs WHERE status<>'Rechazado' AND copilot_id IS NOT NULL)
    SELECT t.entity_id FROM flight_totals t LEFT JOIN (SELECT e, sum(m) AS m, count(*) AS n FROM r GROUP BY e) s ON s.e=t.entity_id WHERE t.minutes<>coalesce(s.m,0) OR t.flights<>coalesce(s.n,0)`));
  assert.deepEqual(bad, []);
});

test('operaciones: personal, aeronaves, cierre con resultado y adjuntos', async () => {
  const d = { title: 'Búsqueda en Paleto', type: 'Búsqueda y rescate', priority: 'Alta', status: 'Planificada', starts_at: new Date().toISOString(), ends_at: '', zone: 'Paleto', responsible_id: sup.personnelId, description: 'Rastreo', result: '', personnel: [off.personnelId, inst.personnelId], aircraft: [craft('AIR-60')] };
  await off.fails(403, 'POST', '/operations', d);
  const o = await sup.ok('POST', '/operations', d); assert.match(o.code, /^OP-\d{4}$/);
  assert.ok((await off.ok('GET', '/notifications')).some((x) => x.title.includes(o.code)));
  let x = await off.ok('GET', `/operations/${o.id}`); assert.equal(x.personnel.length, 2); assert.equal(x.aircraft[0].callsign, 'AIR-60');
  await sup.fails(400, 'PUT', `/operations/${o.id}`, { ...d, status: 'Finalizada', version: x.version });
  await sup.ok('PUT', `/operations/${o.id}`, { ...d, personnel: [off.personnelId], status: 'Finalizada', result: 'Persona localizada', version: x.version });
  x = await off.ok('GET', `/operations/${o.id}`); assert.equal(x.personnel.length, 1); assert.equal(x.status, 'Finalizada');
  const f = await sup.ok('POST', `/files/operation/${o.id}`, PDF, { 'x-file-name': 'informe.pdf' });
  assert.equal((await off.raw('GET', `/files/${f.id}`)).status, 200);
  await off.fails(403, 'POST', `/files/operation/${o.id}`, PDF, { 'x-file-name': 'x.pdf' });
  // Atomicidad: si una parte falla, no queda nada a medias.
  const before = (await chief.ok('GET', '/operations')).length;
  await sup.fails(409, 'POST', '/operations', { ...d, aircraft: ['11111111-1111-4111-8111-111111111111'] });
  assert.equal((await chief.ok('GET', '/operations')).length, before);
});

test('certificaciones: rango mínimo, vencimiento, autocertificación y estados', async () => {
  const cert = (c) => L.certifications.find((x) => x.code === c).id;
  const give = (who, code, o = {}) => ({ personnel_id: who.personnelId, certification_id: cert(code), issued_on: today, score: 90, evaluation: 'Apto', ...o });
  await off.fails(403, 'POST', '/certifications/assign', give(trainee, 'CERT-BAS'));
  await inst.fails(403, 'POST', '/certifications/assign', give(inst, 'CERT-BAS'));
  await inst.fails(409, 'POST', '/certifications/assign', give(trainee, 'CERT-TAC'));
  const a = await inst.ok('POST', '/certifications/assign', give(trainee, 'CERT-BAS'));
  assert.equal(a.expires_on, day(365));
  await inst.fails(409, 'POST', '/certifications/assign', give(trainee, 'CERT-BAS'));
  await inst.ok('POST', '/certifications/assign', give(off, 'CERT-BAS', { issued_on: day(-400), expires_on: day(-35) }));
  let as = (await off.ok('GET', '/certifications')).assignments;
  assert.equal(as.find((x) => x.badge === '3003').status, 'Vencida');
  await inst.ok('POST', '/certifications/assign', give(off, 'CERT-BAS'));
  as = (await off.ok('GET', '/certifications')).assignments;
  assert.deepEqual(as.filter((x) => x.badge === '3003').map((x) => x.status).sort(), ['Revocada', 'Vigente']);
  const t1 = as.find((x) => x.badge === '3004');
  await inst.ok('POST', `/certifications/assignments/${t1.id}/status`, { status: 'Suspendida', reason: 'Revisión médica', version: t1.version });
});

test('artillado: suspendido de inicio y solo habilitable con documento, responsable y fecha', async () => {
  assert.equal((await chief.ok('GET', '/armament')).enabled, false);
  const art = L.certifications.find((x) => x.code === 'AD-ARTILLADO').id;
  const give = { personnel_id: off.personnelId, certification_id: art, issued_on: today };
  assert.match((await inst.fails(409, 'POST', '/certifications/assign', give)).error, /SUSPENDIDO — PENDIENTE DE AUTORIZACIÓN OFICIAL/);
  const doc = await chief.ok('POST', '/documents', { code: 'AUT-001', title: 'Autorización de artillado', category: 'Autorización', min_rank_id: 5, status: 'Vigente' });
  const auth = { document_id: doc.id, reference: 'SASPS-ART-01', responsible_id: sup.personnelId, authorized_on: today };
  await chief.fails(400, 'POST', '/armament/authorize', auth);
  const file = await chief.ok('POST', `/files/document/${doc.id}`, PDF, { 'x-file-name': 'autorizacion.pdf' });
  await chief.fails(400, 'POST', '/armament/authorize', { ...auth, responsible_id: '' });
  await sup.fails(403, 'POST', '/armament/authorize', auth);
  await chief.ok('POST', '/armament/authorize', auth);
  await inst.ok('POST', '/certifications/assign', give);
  await chief.fails(409, 'DELETE', `/files/${file.id}`); await chief.fails(409, 'DELETE', `/documents/${doc.id}`);
  await chief.ok('POST', '/armament/suspend', { reason: 'Fin de la autorización' });
  assert.equal((await chief.ok('GET', '/armament')).enabled, false);
  assert.equal((await chief.ok('GET', '/certifications')).assignments.find((x) => x.code === 'AD-ARTILLADO').status, 'Suspendida');
});

test('academia: matrícula, evaluación, progreso y sin ascenso automático', async () => {
  const { courses } = await inst.ok('GET', '/academy');
  const r = await inst.ok('POST', '/academy/enroll', { course_id: courses[0].id, student_id: trainee.personnelId, instructor_id: inst.personnelId });
  await inst.fails(409, 'POST', '/academy/enroll', { course_id: courses[0].id, student_id: trainee.personnelId });
  await trainee.fails(403, 'POST', `/academy/records/${r.id}/evaluate`, { score: 100, evaluated_on: today, version: 1 });
  assert.equal((await inst.ok('POST', `/academy/records/${r.id}/evaluate`, { score: 60, evaluated_on: today, version: 1 })).passed, false);
  assert.equal((await inst.ok('POST', `/academy/records/${r.id}/evaluate`, { score: 95, evaluated_on: today, version: 2 })).passed, true);
  const a = await trainee.ok('GET', '/academy');
  assert.equal(a.records[0].evaluations.length, 2); assert.deepEqual([a.progress[0].passed, a.progress[0].total], [1, 7]);
  assert.equal((await trainee.ok('GET', '/auth/me')).user.rank_id, 1);
});

test('disciplina: acceso restringido, jerarquía y expediente cerrado inmutable', async () => {
  const d = { personnel_id: off.personnelId, kind: 'Advertencia', severity: 'Leve', occurred_on: today, facts: 'Salida sin autorización de torre.', measure: '' };
  for (const c of [off, inst, trainee]) { await c.fails(403, 'GET', '/discipline'); await c.fails(403, 'POST', '/discipline', d); }
  await sup.fails(403, 'POST', '/discipline', { ...d, personnel_id: sup.personnelId });
  const r = await sup.ok('POST', '/discipline', d);
  const s = await chief.ok('POST', '/discipline', { ...d, personnel_id: sup.personnelId, kind: 'Investigación' });
  assert.deepEqual((await sup.ok('GET', '/discipline')).map((x) => x.id), [r.id], 'no ve el expediente abierto sobre sí misma');
  await sup.fails(404, 'GET', `/discipline/${s.id}`);
  const ev = await chief.ok('POST', `/files/discipline/${s.id}`, PNG, { 'x-file-name': 'prueba.png' });
  await sup.fails(404, 'GET', `/files/${ev.id}`); await off.fails(403, 'GET', `/files/${ev.id}`);
  await sup.fails(400, 'PUT', `/discipline/${r.id}`, { ...d, status: 'Resuelto', resolution: '', version: 1 });
  await sup.ok('PUT', `/discipline/${r.id}`, { ...d, status: 'Resuelto', resolution: 'Apercibimiento verbal', version: 1 });
  await sup.fails(409, 'PUT', `/discipline/${r.id}`, { ...d, status: 'Abierto', version: 2 });
});

test('documentos y archivos: rango mínimo, tipos falsificados, privacidad y fotografía', async () => {
  const doc = await sup.ok('POST', '/documents', { code: 'MAN-01', title: 'Manual de mandos', category: 'Manual', min_rank_id: 5, status: 'Vigente' });
  assert.ok(!(await off.ok('GET', '/documents')).some((x) => x.id === doc.id));
  const f = await sup.ok('POST', `/files/document/${doc.id}`, PDF, { 'x-file-name': encodeURIComponent('Manual ñ.pdf') });
  const r = await sup.raw('GET', `/files/${f.id}`);
  assert.equal(r.headers.get('content-type'), 'application/pdf'); assert.match(r.headers.get('cache-control'), /no-store/);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), PDF);
  await off.fails(404, 'GET', `/files/${f.id}`); await new env.Client().fails(401, 'GET', `/files/${f.id}`);
  await sup.fails(400, 'POST', `/files/document/${doc.id}`, new TextEncoder().encode('<script>1</script>'), { 'x-file-name': 'x.pdf' });
  await sup.fails(400, 'POST', `/files/document/${doc.id}`, PDF, { 'x-file-name': 'x.html' });
  await sup.fails(413, 'POST', `/files/document/${doc.id}`, new Uint8Array(10 * 1024 * 1024 + 1), { 'x-file-name': 'x.pdf' });
  await sup.fails(400, 'POST', '/documents', { code: 'MAN-02', title: 'Fuera de rango', category: 'Manual', min_rank_id: 7, status: 'Vigente' });
  await off.ok('POST', `/files/profile/${off.accountId}`, PNG, { 'x-file-name': 'yo.png' });
  assert.ok((await off.ok('GET', '/auth/me')).user.avatar_file_id);
  await off.fails(403, 'POST', `/files/profile/${sup.accountId}`, PNG, { 'x-file-name': 'yo.png' });
  // Un archivo grande se guarda troceado y se recupera byte a byte.
  const big = new Uint8Array(5 * 1024 * 1024 + 123).map((_, i) => i * 31 % 251); big.set(PDF);
  const g = await sup.ok('POST', `/files/document/${doc.id}`, big, { 'x-file-name': 'grande.pdf' });
  assert.ok(Buffer.from(await (await sup.raw('GET', `/files/${g.id}`)).arrayBuffer()).equals(Buffer.from(big)));
  await sup.ok('DELETE', `/files/${f.id}`); await sup.fails(404, 'GET', `/files/${f.id}`);
});

test('anuncios, calendario y notificaciones', async () => {
  await off.fails(403, 'POST', '/announcements', { title: 'No debo', body: 'x', priority: 'Normal' });
  const a = await sup.ok('POST', '/announcements', { title: 'Reunión general', body: 'Asistencia obligatoria', priority: 'Urgente', pinned: true });
  const n = (await off.ok('GET', '/notifications')).find((x) => x.title.includes('Reunión general'));
  assert.ok(n.broadcast && !n.read);
  const u = (await off.ok('GET', '/sync')).unread; await off.ok('POST', '/notifications/read', { id: n.id });
  assert.equal((await off.ok('GET', '/sync')).unread, u - 1);
  await off.ok('POST', `/announcements/${a.id}/read`, {}); assert.equal((await sup.ok('GET', '/announcements'))[0].reads, 2);
  await sup.ok('PUT', `/announcements/${a.id}`, { title: 'Reunión general', body: 'Cancelada', priority: 'Normal', status: 'Archivado', version: 1 });
  const e = { title: 'Evaluación práctica', kind: 'Evaluación', starts_at: `${day(3)}T18:00:00Z`, ends_at: `${day(3)}T17:00:00Z` };
  await sup.fails(400, 'POST', '/calendar', e); await off.fails(403, 'POST', '/calendar', e);
  const ev = await sup.ok('POST', '/calendar', { ...e, ends_at: '' });
  const c = await off.ok('GET', `/calendar?from=${day(-1)}T00:00:00Z&to=${day(10)}T00:00:00Z`);
  assert.equal(c.events[0].id, ev.id); assert.ok(c.operations.length);
  assert.equal((await off.ok('GET', '/dashboard')).events[0].title, 'Evaluación práctica');
  await sup.ok('DELETE', `/calendar/${ev.id}`);
});

test('divisiones y especialización SAR (no es un rango)', async () => {
  const sar = L.specializations[0]; assert.equal(sar.code, 'SAR');
  await off.fails(403, 'POST', `/personnel/${trainee.personnelId}/specialization`, { specialization_id: sar.id, assigned: true });
  await sup.ok('POST', `/personnel/${off.personnelId}/specialization`, { specialization_id: sar.id, assigned: true });
  const d = await off.ok('GET', '/divisions');
  assert.equal(d.ranks.length, 7); assert.equal(d.specializations[0].members[0].name, 'Olga Oficial');
  assert.equal((await off.ok('GET', '/auth/me')).user.rank_id, 2);
});

test('dashboard e informes con cifras reales', async () => {
  const s = (await chief.ok('GET', '/dashboard')).stats;
  assert.equal(s.members, 5); assert.equal(s.aircraft, 8); assert.equal(s.maintenance, 1); assert.equal(s.hours, 3.5);
  const q = `?from=${day(-30)}&to=${today}`;
  const r = await chief.ok('GET', `/reports/aircraft${q}`); assert.equal(r.rows.find((x) => x.callsign === 'AIR-40').hours, 2);
  for (const k of ['member', 'operation', 'division', 'period']) assert.ok((await chief.ok('GET', `/reports/${k}${q}`)).rows.length, k);
  await off.fails(403, 'GET', `/reports/member${q}`); await chief.fails(400, 'GET', `/reports/member?from=${today}&to=${day(-3)}`); await chief.fails(404, 'GET', `/reports/constructor${q}`);
});

test('un miembro suspendido consulta, pero no modifica', async () => {
  const p = (await chief.ok('GET', '/personnel')).find((x) => x.badge === '3004');
  await chief.ok('PUT', `/personnel/${p.id}`, { ...p, notes: '', status: 'Suspendido' });
  await trainee.ok('GET', '/fleet');
  await trainee.fails(403, 'POST', '/flights', flight({ pilot_id: trainee.personnelId, flight_date: day(-9) }));
});
