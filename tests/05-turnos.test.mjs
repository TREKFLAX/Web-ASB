// Inicio de turno, foto de aeronave, canal de sanciones y buzón de sugerencias.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startEnv, member, PASS, SECRET, PNG } from './helpers.mjs';

let env, chief, dir, sup, off, trainee, L;
const craft = (cs) => L.fleet.find((f) => f.callsign === cs).id;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const MIN = 60000;
before(async () => {
  env = await startEnv(); chief = new env.Client();
  await chief.ok('POST', '/setup/init', { username: 'chief', name: 'Jefe Fundador', badge: '0001', password: PASS, password2: PASS, secret: SECRET });
  await chief.login('chief');
  dir = await member(env, chief, { badge: '5001', name: 'Dora Deputy', rank_id: 6, username: 'dora' });
  sup = await member(env, chief, { badge: '5002', name: 'Saúl Supervisor', rank_id: 5, username: 'saul' });
  off = await member(env, chief, { badge: '5003', name: 'Olivia Oficial', rank_id: 2, username: 'olivia' });
  trainee = await member(env, chief, { badge: '5004', name: 'Tomás Trainee', rank_id: 1, username: 'tomas' });
  L = await chief.ok('GET', '/lookups');
});
after(() => env.stop());

const liveBody = (o) => ({ mode: 'En vivo', fleet_id: craft('AIR-40'), pilot_id: off.personnelId, copilot_id: trainee.personnelId, supervisor_id: sup.personnelId, mission_type: 'Patrullaje', origin: 'LSIA', remarks: '', tz_offset: -60, ...o });

test('turno en vivo: ocupa la aeronave y a la tripulación, y bloquea duplicados', async () => {
  await trainee.fails(403, 'POST', '/shifts', liveBody({ fleet_id: craft('AIR-50'), pilot_id: off.personnelId, copilot_id: '' }));
  await off.fails(409, 'POST', '/shifts', liveBody({ fleet_id: craft('AIR-90') }));          // en mantenimiento
  const s = await off.ok('POST', '/shifts', liveBody());
  assert.match(s.code, /^TUR-\d{5}$/);
  assert.equal((await off.ok('GET', '/lookups')).fleet.find((f) => f.callsign === 'AIR-40').status, 'En vuelo');
  const e1 = await sup.fails(409, 'POST', '/shifts', liveBody({ pilot_id: sup.personnelId, copilot_id: '' }));
  assert.match(e1.error, /AIR-40/);
  const e2 = await trainee.fails(409, 'POST', '/shifts', liveBody({ fleet_id: craft('AIR-50'), pilot_id: trainee.personnelId, copilot_id: '' }));
  assert.match(e2.error, /Tomás Trainee/);
  const live = (await trainee.ok('GET', '/shifts')).live;
  assert.equal(live.length, 1); assert.equal(live[0].pilot, 'Olivia Oficial'); assert.equal(live[0].mode, 'En vivo');
  const err = await off.fails(400, 'POST', `/shifts/${s.id}/finish`, { destination: 'Paleto', version: live[0].version });
  assert.match(err.error, /al menos un minuto/);
});

test('turno en vivo: al finalizar crea el vuelo con la duración real y libera la aeronave', { timeout: 120000 }, async () => {
  const s = (await off.ok('GET', '/shifts')).live[0];
  await new Promise((r) => setTimeout(r, 61000));
  const r = await trainee.ok('POST', `/shifts/${s.id}/finish`, { destination: 'Paleto Bay', remarks: 'Sin novedad', version: s.version });
  assert.match(r.flight_code, /^V-\d{5}$/); assert.ok(r.duration_minutes >= 1 && r.duration_minutes <= 2);
  const f = (await sup.ok('GET', '/flights')).find((x) => x.code === r.flight_code);
  assert.equal(f.status, 'Pendiente'); assert.equal(f.origin, 'LSIA'); assert.equal(f.destination, 'Paleto Bay'); assert.match(f.remarks, new RegExp(s.code));
  assert.equal((await off.ok('GET', '/lookups')).fleet.find((x) => x.callsign === 'AIR-40').status, 'Operativa');
  const d = await off.ok('GET', '/shifts');
  assert.equal(d.live.length, 0); assert.equal(d.recent[0].status, 'Finalizado'); assert.equal(d.recent[0].flight_code, r.flight_code);
  assert.ok((await sup.ok('GET', '/notifications')).some((n) => n.body.includes(s.code)));
});

test('turno con horas: calcula fecha y horas locales y cruza la medianoche', async () => {
  const start = new Date(Date.now() - 3 * 864e5); start.setUTCHours(21, 30, 0, 0);
  const end = new Date(start.getTime() + 105 * MIN);
  const body = { mode: 'Con horas', fleet_id: craft('AIR-60'), pilot_id: trainee.personnelId, mission_type: 'Entrenamiento', started_at: start.toISOString(), ended_at: end.toISOString(), tz_offset: -60, destination: 'Sandy Shores' };
  await trainee.fails(400, 'POST', '/shifts', { ...body, ended_at: iso(-10 * MIN) });
  await trainee.fails(400, 'POST', '/shifts', { ...body, ended_at: start.toISOString() });
  assert.match((await trainee.fails(400, 'POST', '/shifts', { ...body, ended_at: new Date(start.getTime() + 24 * 60 * MIN).toISOString() })).error, /24 horas/);
  const r = await trainee.ok('POST', '/shifts', body);
  const f = (await chief.ok('GET', '/flights')).find((x) => x.code === r.flight_code);
  assert.equal(f.flight_date, new Date(start.getTime() + 60 * MIN).toISOString().slice(0, 10));
  assert.equal(f.departure_time.slice(0, 5), '22:30'); assert.equal(f.arrival_time.slice(0, 5), '00:15'); assert.equal(f.duration_minutes, 105);
  await trainee.fails(409, 'POST', '/shifts', body);              // mismo horario: se solapa con el vuelo ya creado
});

test('cancelar un turno no crea vuelo y solo lo hace la tripulación o la supervisión', async () => {
  const s = await trainee.ok('POST', '/shifts', liveBody({ fleet_id: craft('AIR-70'), pilot_id: trainee.personnelId, copilot_id: '' }));
  const v = (await trainee.ok('GET', '/shifts')).live[0].version;
  await off.fails(403, 'POST', `/shifts/${s.id}/cancel`, { version: v });
  const before = (await chief.ok('GET', '/flights')).length;
  await sup.ok('POST', `/shifts/${s.id}/cancel`, { reason: 'Prueba', version: v });
  assert.equal((await chief.ok('GET', '/flights')).length, before);
  assert.equal((await chief.ok('GET', '/lookups')).fleet.find((x) => x.callsign === 'AIR-70').status, 'Operativa');
  await sup.fails(409, 'POST', `/shifts/${s.id}/cancel`, { version: v + 1 });
});

test('foto de aeronave: solo imágenes, visible para todos y fuera de la documentación', async () => {
  const id = craft('AIR-50');
  const bad = await sup.call('POST', `/files/fleet/${id}`, new TextEncoder().encode('hola, esto es texto plano'), { 'x-file-name': 'nota.txt', 'x-cover': '1' });
  assert.equal(bad.status, 400);
  await trainee.fails(403, 'POST', `/files/fleet/${id}`, {});
  const up = await sup.call('POST', `/files/fleet/${id}`, PNG, { 'x-file-name': 'AIR-50.png', 'x-cover': '1' });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const f = (await trainee.ok('GET', '/lookups')).fleet.find((x) => x.id === id);
  assert.equal(f.photo_file_id, up.data.id);
  assert.equal((await trainee.raw('GET', `/files/${up.data.id}`)).status, 200);
  assert.equal((await sup.ok('GET', `/fleet/${id}`)).files.length, 0);
  const up2 = await sup.call('POST', `/files/fleet/${id}`, PNG, { 'x-file-name': 'AIR-50b.png', 'x-cover': '1' });
  assert.equal((await trainee.ok('GET', '/lookups')).fleet.find((x) => x.id === id).photo_file_id, up2.data.id);
  assert.equal((await trainee.raw('GET', `/files/${up.data.id}`)).status, 404);   // la anterior se retira
  await sup.ok('DELETE', `/files/${up2.data.id}`);
  assert.equal((await trainee.ok('GET', '/lookups')).fleet.find((x) => x.id === id).photo_file_id, null);
});

test('canal de sanciones: todos lo leen, publica la supervisión sobre rangos inferiores', async () => {
  const body = { personnel_id: trainee.personnelId, kind: 'Suspensión temporal', severity: 'Moderada', reason: 'Despegue sin autorización de la torre.', measure: 'Sin vuelo 7 días', starts_on: new Date().toISOString().slice(0, 10), ends_on: '' };
  await off.fails(403, 'POST', '/sanctions', body);
  await sup.fails(403, 'POST', '/sanctions', { ...body, personnel_id: dir.personnelId });
  await sup.fails(400, 'POST', '/sanctions', { ...body, reason: 'corto' });
  const exp = await sup.ok('POST', '/discipline', { personnel_id: off.personnelId, kind: 'Sanción', severity: 'Leve', occurred_on: new Date().toISOString().slice(0, 10), facts: 'Hechos reservados del expediente de prueba.', measure: '' });
  assert.ok((await sup.fails(400, 'POST', '/sanctions', { ...body, discipline_id: exp.id })).errors.discipline_id);
  const s = await sup.ok('POST', '/sanctions', body);
  assert.match(s.code, /^SAN-\d{4}$/);
  await sup.ok('POST', '/sanctions', { ...body, personnel_id: off.personnelId, kind: 'Advertencia escrita', severity: 'Leve', discipline_id: exp.id, starts_on: '2026-01-01', ends_on: '2026-01-10' });
  const seen = await trainee.ok('GET', '/sanctions');
  assert.equal(seen.length, 2);
  const mine = seen.find((x) => x.id === s.id);
  assert.equal(mine.state, 'Vigente'); assert.equal(mine.manageable, false);
  assert.equal(seen.find((x) => x.id !== s.id).state, 'Cumplida'); assert.equal(seen.find((x) => x.id !== s.id).discipline_code, null);
  assert.ok((await sup.ok('GET', '/sanctions')).some((x) => x.discipline_code));
  assert.ok((await trainee.ok('GET', '/notifications')).some((n) => /canal de sanciones/.test(n.title)));
  await sup.fails(400, 'POST', `/sanctions/${s.id}/annul`, { note: '', version: mine.version });
  await sup.ok('POST', `/sanctions/${s.id}/annul`, { note: 'Se comprobó que tenía autorización.', version: mine.version });
  assert.equal((await off.ok('GET', '/sanctions')).find((x) => x.id === s.id).state, 'Anulada');
  await sup.fails(403, 'DELETE', `/sanctions/${s.id}`);
  await dir.ok('DELETE', `/sanctions/${s.id}`);
});

test('buzón de sugerencias: anónimas de verdad, apoyos, respuesta y permisos', async () => {
  const a = await trainee.ok('POST', '/suggestions', { category: 'Web', title: 'Modo oscuro automático', body: 'Que la web siga el tema del sistema por defecto.', anonymous: true });
  const b = await off.ok('POST', '/suggestions', { category: 'Flota', title: 'Más helicópteros SAR', body: 'Una segunda aeronave para rescate en montaña.', anonymous: false });
  const asDir = await dir.ok('GET', '/suggestions');
  const sa = asDir.find((x) => x.id === a.id);
  assert.equal(sa.author, null); assert.equal(sa.author_id, undefined); assert.equal(sa.mine, false);
  assert.equal(asDir.find((x) => x.id === b.id).author, 'Olivia Oficial');
  assert.equal((await trainee.ok('GET', '/suggestions')).find((x) => x.id === a.id).mine, true);
  assert.ok((await dir.ok('GET', '/notifications')).some((n) => /sugerencia/.test(n.title)));
  assert.equal((await sup.ok('POST', `/suggestions/${b.id}/vote`)).votes, 1);
  assert.equal((await chief.ok('POST', `/suggestions/${b.id}/vote`)).votes, 2);
  const un = await sup.ok('POST', `/suggestions/${b.id}/vote`); assert.equal(un.voted, false); assert.equal(un.votes, 1);
  await off.fails(403, 'PUT', `/suggestions/${a.id}`, { category: 'Web', title: 'Cambio ajeno', body: 'Intento de cambiar la de otro.', version: sa.version });
  await trainee.ok('PUT', `/suggestions/${a.id}`, { category: 'Web', title: 'Tema oscuro automático', body: 'Que la web siga el tema del sistema por defecto.', anonymous: true, version: sa.version });
  await sup.fails(403, 'POST', `/suggestions/${a.id}/respond`, { status: 'Aceptada', response: 'Ok', version: sa.version + 1 });
  assert.ok((await dir.fails(400, 'POST', `/suggestions/${a.id}/respond`, { status: 'Aceptada', response: '', version: sa.version + 1 })).errors.response);
  await dir.ok('POST', `/suggestions/${a.id}/respond`, { status: 'Aceptada', response: 'Se incluirá en la próxima versión.', version: sa.version + 1 });
  const done = (await trainee.ok('GET', '/suggestions')).find((x) => x.id === a.id);
  assert.equal(done.status, 'Aceptada'); assert.equal(done.responder, 'Dora Deputy');
  assert.ok((await trainee.ok('GET', '/notifications')).some((n) => /SUG-/.test(n.title)));
  await trainee.fails(409, 'PUT', `/suggestions/${a.id}`, { category: 'Web', title: 'Tema oscuro automático', body: 'Ya no se puede cambiar esto.', version: done.version });
  await trainee.fails(403, 'DELETE', `/suggestions/${a.id}`);
  await off.ok('DELETE', `/suggestions/${b.id}`);
  await dir.ok('DELETE', `/suggestions/${a.id}`);
});
