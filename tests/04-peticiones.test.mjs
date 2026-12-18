// Peticiones de los pilotos: contraseña de 8, departamento de origen, novedades, foro de fotos y clasificación.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startEnv, applicant, member, PASS, SECRET, PNG } from './helpers.mjs';

let env, chief, sup, off, trainee, L;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
before(async () => {
  env = await startEnv(); chief = new env.Client();
  await chief.ok('POST', '/setup/init', { username: 'chief', name: 'Jefe Fundador', badge: '0001', password: PASS, password2: PASS, secret: SECRET });
  await chief.login('chief');
  sup = await member(env, chief, { badge: '4001', name: 'Sara Supervisora', rank_id: 5, username: 'sara' });
  off = await member(env, chief, { badge: '4002', name: 'Olga Oficial', rank_id: 2, username: 'olga' });
  trainee = await member(env, chief, { badge: '4003', name: 'Teo Trainee', rank_id: 1, username: 'teo' });
  L = await chief.ok('GET', '/lookups');
});
after(() => env.stop());

test('contraseñas: 8 caracteres bastan, 7 no', async () => {
  const c = new env.Client();
  const e = await c.fails(400, 'POST', '/auth/register', applicant(901, { password: 'Corta1a', password2: 'Corta1a' }));
  assert.ok(e.errors.password);
  await c.ok('POST', '/auth/register', applicant(902, { password: 'Aguila82', password2: 'Aguila82' }));
});

test('departamento de origen: obligatorio al registrarse, solo de la lista y aplicado al aprobar', async () => {
  const st = await new env.Client().ok('GET', '/status');
  assert.deepEqual(st.departments, ['Parks', 'Fish', 'HPS']);
  const c = new env.Client();
  assert.ok((await c.fails(400, 'POST', '/auth/register', applicant(903, { department: '' }))).errors.department);
  assert.ok((await c.fails(400, 'POST', '/auth/register', applicant(903, { department: 'LSPD' }))).errors.department);
  await c.ok('POST', '/auth/register', applicant(903, { department: 'Fish' }));
  const app = (await chief.ok('GET', '/applications')).find((a) => a.username === 'aspirante903');
  assert.equal(app.department, 'Fish');
  await chief.ok('POST', `/applications/${app.id}/approve`, { rank_id: 1, department: 'HPS', badge: '4903', version: app.version });
  const p = (await chief.ok('GET', '/personnel')).find((x) => x.badge === '4903');
  assert.equal(p.department, 'HPS');
  await chief.fails(400, 'PUT', `/personnel/${p.id}`, { ...p, department: 'Otro', version: p.version });
  await chief.ok('PUT', `/personnel/${p.id}`, { ...p, department: 'Parks', version: p.version });
  const d = await chief.ok('GET', '/divisions');
  assert.ok(d.departments.find((x) => x.name === 'Parks').members.some((m) => m.badge === '4903'));
  const v = (await chief.ok('GET', '/settings')).settings.departments.version;
  await chief.fails(400, 'PUT', '/settings/departments', { text: 'Parks\nparks', version: v });
  await chief.ok('PUT', '/settings/departments', { text: 'Parks\nFish\nHPS\nSAHP', version: v });
  assert.ok((await chief.ok('GET', '/lookups')).departments.includes('SAHP'));
});

test('novedades: registro, avisos, corrección del autor, cierre con nota y permisos', async () => {
  const body = { title: 'Rotor de cola con vibraciones', category: 'Avería', priority: 'Urgente', occurred_at: new Date().toISOString(), department: 'Parks', fleet_id: L.fleet[0].id, personnel: [off.personnelId], body: 'Tras el aterrizaje en Paleto se nota vibración.' };
  await chief.fails(400, 'POST', '/logbook', { ...body, department: 'LSPD' });
  await off.fails(400, 'POST', '/logbook', { ...body, occurred_at: new Date(Date.now() + 864e5).toISOString() });
  const r = await trainee.ok('POST', '/logbook', body);
  assert.match(r.code, /^NOV-\d{4}$/);
  let row = (await off.ok('GET', '/logbook')).find((x) => x.id === r.id);
  assert.equal(row.personnel[0].id, off.personnelId); assert.equal(row.status, 'Abierta');
  assert.ok((await sup.ok('GET', '/notifications')).some((n) => /urgente/i.test(n.title)));
  await off.fails(403, 'PUT', `/logbook/${r.id}`, { ...body, personnel: [], version: row.version });
  await trainee.ok('PUT', `/logbook/${r.id}`, { ...body, title: 'Rotor de cola: vibración fuerte', personnel: [], version: row.version });
  row = (await sup.ok('GET', '/logbook')).find((x) => x.id === r.id);
  await trainee.fails(403, 'POST', `/logbook/${r.id}/status`, { status: 'Cerrada', note: 'Ya está', version: row.version });
  await sup.fails(400, 'POST', `/logbook/${r.id}/status`, { status: 'Cerrada', note: '', version: row.version });
  await sup.ok('POST', `/logbook/${r.id}/status`, { status: 'Cerrada', note: 'Revisado por mantenimiento.', version: row.version });
  row = (await sup.ok('GET', '/logbook')).find((x) => x.id === r.id);
  assert.equal(row.closing_note, 'Revisado por mantenimiento.');
  await trainee.fails(403, 'PUT', `/logbook/${r.id}`, { ...body, version: row.version });
  await sup.fails(403, 'DELETE', `/logbook/${r.id}`);
  await chief.ok('DELETE', `/logbook/${r.id}`);
});

const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(300).fill(7), 0xff, 0xd9]);
const upload = (c, title, thumb = JPG, full = JPG) => c.call('POST', '/gallery', Uint8Array.from([...thumb, ...full]), { 'x-title': encodeURIComponent(title), 'x-body': encodeURIComponent('Atardecer sobre Vinewood'), 'x-width': '1920', 'x-height': '1080', 'x-thumb-length': String(thumb.length) });

test('foro de fotos: subida validada, miniatura, me gusta, comentarios, moderación y copias', async () => {
  assert.equal((await upload(trainee, 'No soy foto', new TextEncoder().encode('x'.repeat(200)))).status, 400);
  const up = await upload(trainee, 'Patrulla nocturna ñ');
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const id = up.data.id;
  const png = await upload(off, 'Formación', PNG.length >= 100 ? PNG : Uint8Array.from([...PNG, ...new Array(120).fill(0)]), PNG);
  assert.equal(png.status, 200, JSON.stringify(png.data));
  const list = await off.ok('GET', '/gallery');
  assert.equal(list.length, 2); assert.equal(list.find((p) => p.id === id).title, 'Patrulla nocturna ñ');
  const thumb = await off.raw('GET', `/gallery/${id}/photo?size=thumb`);
  assert.equal(thumb.status, 200); assert.equal(thumb.headers.get('content-type'), 'image/jpeg'); assert.equal((await thumb.arrayBuffer()).byteLength, JPG.length);
  assert.equal((await off.ok('POST', `/gallery/${id}/like`)).likes, 1);
  assert.equal((await sup.ok('POST', `/gallery/${id}/like`)).likes, 2);
  const again = await off.ok('POST', `/gallery/${id}/like`); assert.equal(again.liked, false); assert.equal(again.likes, 1);
  await off.ok('POST', `/gallery/${id}/comments`, { body: '¡Qué buena foto!' });
  const full = await trainee.ok('GET', `/gallery/${id}`);
  assert.equal(full.comment_list.length, 1); assert.equal(full.likes, 1);
  assert.ok((await trainee.ok('GET', '/notifications')).some((n) => /comentado/.test(n.title)));
  await trainee.fails(403, 'DELETE', `/gallery/comments/${full.comment_list[0].id}`);
  await off.fails(403, 'PUT', `/gallery/${id}`, { title: 'Mía', body: '', version: full.version });
  await off.fails(403, 'DELETE', `/gallery/${id}`);
  await trainee.ok('PUT', `/gallery/${id}`, { title: 'Patrulla nocturna', body: '', version: full.version });
  const files = await chief.ok('GET', '/backup-files');
  assert.equal(files.filter((f) => f.entity_type === 'gallery').length, 4);
  const b = await chief.raw('GET', `/backup-files/${id}?part=full`);
  assert.equal(b.status, 200); const bytes = new Uint8Array(await b.arrayBuffer());
  assert.equal((await chief.call('PUT', `/backup-files/${id}?part=full`, bytes)).status, 200);
  assert.equal((await chief.ok('GET', '/integrity')).missing.length, 0);
  await sup.ok('DELETE', `/gallery/${png.data.id}`);
  assert.equal((await off.ok('GET', '/gallery')).length, 1);
  assert.equal((await chief.ok('GET', '/integrity')).orphans, 0);
});

test('clasificación: solo vuelos validados, piloto y copiloto suman, por departamento', async () => {
  const craft = L.fleet.find((f) => f.callsign === 'AIR-40').id;
  const op = await chief.ok('GET', '/personnel'), oId = op.find((p) => p.id === off.personnelId), tId = op.find((p) => p.id === trainee.personnelId);
  await chief.ok('PUT', `/personnel/${oId.id}`, { ...oId, department: 'Fish', version: oId.version });
  await chief.ok('PUT', `/personnel/${tId.id}`, { ...tId, department: 'Parks', version: tId.version });
  const f = (o) => ({ fleet_id: craft, pilot_id: off.personnelId, copilot_id: '', supervisor_id: sup.personnelId, operation_id: '', flight_date: day(0), departure_time: '01:00', arrival_time: '03:00', origin: 'LSIA', destination: 'Paleto', mission_type: 'Patrullaje', remarks: '', ...o });
  const a = await off.ok('POST', '/flights', f({ copilot_id: trainee.personnelId }));
  await trainee.ok('POST', '/flights', f({ pilot_id: trainee.personnelId, departure_time: '05:00', arrival_time: '05:30' }));
  let r = await trainee.ok('GET', '/ranking?period=month');
  assert.equal(r.pilots.length, 0); assert.equal(r.pending, 2);
  const row = (await sup.ok('GET', '/flights')).find((x) => x.id === a.id);
  await sup.ok('POST', `/flights/${a.id}/review`, { status: 'Validado', version: row.version });
  r = await trainee.ok('GET', '/ranking?period=month');
  assert.equal(r.pilots.length, 2); assert.equal(r.pending, 1);
  assert.equal(r.pilots[0].hours, 2); assert.equal(r.pilots[0].piloted + r.pilots[1].piloted, 1);
  assert.deepEqual(r.departments.map((d) => d.name).sort(), ['Fish', 'Parks']);
  assert.equal((await trainee.ok('GET', '/ranking?period=all')).pilots.length, 2);
  await trainee.fails(400, 'GET', '/ranking?period=siempre');
});

test('copias: incluyen novedades y fotos, y aceptan copias anteriores a esta versión', async () => {
  await chief.ok('POST', '/logbook', { title: 'Relevo de turno', category: 'Relevo de servicio', priority: 'Normal', occurred_at: new Date().toISOString(), department: '', fleet_id: '', personnel: [], body: 'Sin incidencias durante el turno.' });
  const b = await chief.ok('POST', '/backups', {});
  assert.equal((await chief.ok('GET', `/backups/${b.id}/verify`)).ok, true);
  await chief.ok('DELETE', `/gallery/${(await chief.ok('GET', '/gallery'))[0].id}`);
  await chief.ok('POST', `/backups/${b.id}/restore`, { password: PASS });
  await chief.login('chief');
  assert.equal((await chief.ok('GET', '/logbook')).length, 1);
  assert.equal((await chief.ok('GET', '/gallery')).length, 1);
  assert.equal((await chief.ok('GET', '/integrity')).missing.length, 2, 'la foto borrada (y su miniatura) se recupera aparte, con el ZIP de archivos');
});
