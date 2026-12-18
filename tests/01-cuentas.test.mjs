import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startEnv, applicant, member, PASS, SECRET } from './helpers.mjs';

let env, chief, anon;
const founder = { username: 'chief', name: 'Jefe Fundador', badge: '0001', callsign: 'AIR-01', password: PASS, password2: PASS };
before(async () => { env = await startEnv(); chief = new env.Client(); anon = new env.Client(); });
after(() => env.stop());

test('inicialización: exige el secreto y queda deshabilitada tras usarse', async () => {
  assert.equal((await anon.ok('GET', '/status')).initialized, false);
  await anon.fails(409, 'POST', '/auth/register', applicant(1));
  await anon.fails(403, 'POST', '/setup/init', { ...founder, secret: 'incorrecto' });
  await env.setEnv({ ASB_SETUP_SECRET: '' });
  await anon.fails(503, 'POST', '/setup/init', { ...founder, secret: SECRET });
  await env.setEnv({ ASB_SETUP_SECRET: SECRET });
  await anon.fails(400, 'POST', '/setup/init', { ...founder, secret: SECRET, password: 'corta', password2: 'corta' });
  await anon.ok('POST', '/setup/init', { ...founder, secret: SECRET });
  await anon.fails(410, 'POST', '/setup/init', { ...founder, username: 'otro', secret: SECRET });
  assert.equal((await anon.ok('GET', '/status')).initialized, true);
});

test('login y sesión: cookie segura, rango leído del servidor, logout efectivo', async () => {
  const r = await chief.login('CHIEF');
  assert.equal(r.status, 200);
  const sc = r.res.headers.get('set-cookie');
  for (const a of ['__Host-', 'HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(sc.includes(a), a);
  assert.ok(!/Max-Age/.test(sc), 'sin «recordar» la cookie es de sesión');
  const me = (await chief.ok('GET', '/auth/me')).user;
  assert.equal(me.rank_name, 'Chief Air'); assert.ok(me.is_founder); assert.ok(!('token_hash' in me));
  const second = new env.Client(); const rr = await second.login('chief', PASS, true);
  assert.match(rr.res.headers.get('set-cookie'), /Max-Age=2592000/);
  const cookie = second.cookie;
  await second.ok('POST', '/auth/logout', {});
  second.cookie = cookie;
  await second.fails(401, 'GET', '/auth/me');
});

test('contraseñas: hash scrypt con salt individual y tokens de sesión no reutilizables desde la base de datos', async () => {
  const [u, s] = await env.withDb(async (db) => [await db.one(`SELECT password_hash FROM users WHERE username='chief'`), await db.one('SELECT token_hash FROM sessions LIMIT 1')]);
  assert.match(u.password_hash, /^scrypt\$32768\$8\$1\$/); assert.ok(!u.password_hash.includes(PASS));
  assert.ok(!chief.cookie.includes(s.token_hash));
});

test('registro: validaciones, duplicados y cuenta sin acceso hasta la aprobación', async () => {
  const c = new env.Client();
  const e = await c.fails(400, 'POST', '/auth/register', { username: 'a', password: 'x', rules: false });
  assert.deepEqual(Object.keys(e.errors).sort(), ['department', 'discord_id', 'ic_name', 'reason', 'steam_hex', 'username'].sort());
  assert.ok((await c.fails(400, 'POST', '/auth/register', applicant(1, { password: 'sololetras', password2: 'sololetras' }))).errors.password);
  assert.ok((await c.fails(400, 'POST', '/auth/register', applicant(1, { password2: 'Otra-Clave-99' }))).errors.password2);
  assert.ok((await c.fails(400, 'POST', '/auth/register', applicant(1, { rules: false }))).errors.rules);
  const r = await c.ok('POST', '/auth/register', applicant(1));
  assert.equal(r.message, 'SOLICITUD RECIBIDA. TU ACCESO ESTÁ PENDIENTE DE APROBACIÓN POR LA JEFATURA DEL ASB');
  assert.ok((await c.fails(409, 'POST', '/auth/register', applicant(2, { username: 'Aspirante1' }))).errors.username);
  assert.ok((await c.fails(409, 'POST', '/auth/register', applicant(2, { discord_id: applicant(1).discord_id }))).errors.discord_id);
  await c.login('aspirante1');
  assert.equal((await c.ok('GET', '/auth/me')).application.status, 'Pendiente');
  for (const p of ['/dashboard', '/personnel', '/fleet', '/lookups', '/notifications', '/documents', '/auth/sessions']) await c.fails(403, 'GET', p);
});

test('registro: el límite de altas por IP se aplica', async () => {
  const c = new env.Client(); const codes = [];
  for (let i = 20; i < 28; i++) codes.push((await c.call('POST', '/auth/register', applicant(i))).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429, 429]);
});

test('solicitudes: revisión, corrección, aprobación con rango y rechazo', async () => {
  const list = await chief.ok('GET', '/applications');
  let a = list.find((x) => x.username === 'aspirante1');
  await chief.fails(400, 'POST', `/applications/${a.id}/review`, { status: 'Corrección solicitada', message: '', version: a.version });
  await chief.ok('POST', `/applications/${a.id}/review`, { status: 'Corrección solicitada', message: 'Corrige tu nombre IC, por favor.', observations: 'Nota interna', version: a.version });
  await chief.fails(409, 'POST', `/applications/${a.id}/review`, { status: 'En revisión', version: a.version });
  const c = new env.Client(); await c.login('aspirante1');
  const mine = (await c.ok('GET', '/auth/me')).application;
  assert.equal(mine.status, 'Corrección solicitada'); assert.ok(!('observations' in mine), 'las observaciones internas no llegan al aspirante');
  await c.ok('PUT', '/auth/application', { ...applicant(1), ic_name: 'Mario Corregido', version: mine.version });
  a = (await chief.ok('GET', '/applications')).find((x) => x.username === 'aspirante1');
  assert.equal(a.status, 'Pendiente');
  await c.fails(403, 'POST', `/applications/${a.id}/approve`, { badge: '9', rank_id: 7, version: a.version });
  await chief.ok('POST', `/applications/${a.id}/approve`, { badge: '1001', rank_id: 1, version: a.version });
  const me = (await c.ok('GET', '/auth/me')).user;
  assert.equal(me.rank_name, 'Aviation Trainee'); assert.equal(me.name, 'Mario Corregido');
  await c.ok('GET', '/dashboard'); await c.fails(403, 'GET', '/personnel');
  const b = list.find((x) => x.username === 'aspirante20');
  await chief.ok('POST', `/applications/${b.id}/reject`, { message: 'No cumple los requisitos actuales.', version: b.version });
  const r = new env.Client(); await r.login('aspirante20');
  assert.equal((await r.ok('GET', '/auth/me')).application.status, 'Rechazada'); await r.fails(403, 'GET', '/dashboard');
});

test('jerarquía: nadie se asciende, ni toca a superiores o iguales, ni asigna rangos iguales o mayores', async () => {
  const dep = await member(env, chief, { badge: '2001', name: 'Diputado Uno', rank_id: 6, username: 'deputy1' });
  const dep2 = await member(env, chief, { badge: '2002', name: 'Diputado Dos', rank_id: 6, username: 'deputy2' });
  const sup = await member(env, chief, { badge: '2003', name: 'Supervisor Uno', rank_id: 5, username: 'super1' });
  const all = await chief.ok('GET', '/personnel'); const by = (b) => all.find((p) => p.badge === b);
  const rank = (id, rank_id, version) => [`/personnel/${id}/rank`, { rank_id, reason: 'Motivo de prueba', version }];
  await dep.fails(403, 'POST', ...rank(dep.personnelId, 7, by('2001').version));
  await dep.fails(403, 'POST', ...rank(dep.personnelId, 5, by('2001').version));
  await dep.fails(403, 'POST', ...rank(dep2.personnelId, 5, by('2002').version));
  await dep.fails(403, 'POST', ...rank(by('0001').id, 1, by('0001').version));
  await dep.fails(403, 'POST', ...rank(sup.personnelId, 6, by('2003').version));
  await sup.fails(403, 'POST', ...rank(sup.personnelId, 6, by('2003').version));
  await dep.fails(403, 'POST', '/personnel', { badge: '7', name: 'Intruso', rank_id: 6, status: 'Activo', joined_at: '2026-01-01' });
  await dep.fails(403, 'PUT', `/personnel/${dep2.personnelId}`, { ...by('2002'), name: 'Hackeado' });
  await dep.fails(403, 'PUT', `/personnel/${dep.personnelId}`, { ...by('2001'), base_hours: 9999 });
  await sup.fails(403, 'GET', '/accounts'); await dep.fails(403, 'POST', `/accounts/${dep2.accountId}/reset-password`, {});
  const f = (await chief.ok('GET', '/accounts')).find((x) => x.is_founder);
  await dep.fails(403, 'POST', `/accounts/${f.id}/status`, { active: false, reason: 'intento' });
  await chief.fails(403, 'POST', `/accounts/${f.id}/status`, { active: false, reason: 'intento' });
  // Un cambio válido actualiza los permisos en la siguiente petición, sin volver a entrar.
  await dep.ok('POST', ...rank(sup.personnelId, 1, by('2003').version));
  await sup.fails(403, 'GET', '/personnel');
  assert.equal((await sup.ok('GET', '/sync')).rank_id, 1);
  assert.equal((await sup.ok('GET', '/auth/me')).user.rank_name, 'Aviation Trainee');
});

test('cuenta fundadora: protegida también directamente en la base de datos', async () => {
  const bad = (sql) => assert.rejects(env.withDb((db) => db.query(sql)), /fundadora/);
  await bad(`UPDATE users SET status='disabled' WHERE is_founder`); await bad('DELETE FROM users WHERE is_founder');
  await bad(`UPDATE personnel SET rank_id=1 WHERE badge='0001'`);
});

test('matriz de permisos: configurable, efectiva y sin escalada', async () => {
  const { permissions } = await chief.ok('GET', '/settings');
  const of = (r) => Object.fromEntries(permissions.filter((p) => p.rank_id === r).map(({ rank_id, module, ...a }) => [module, a]));
  const trainee = new env.Client(); await trainee.login('super1'); await trainee.fails(403, 'GET', '/personnel');
  const p1 = of(1); p1.personnel.view = true;
  await chief.ok('PUT', '/permissions/1', { permissions: p1 });
  await trainee.ok('GET', '/personnel');
  await chief.fails(403, 'PUT', '/permissions/7', { permissions: of(7) });
  const p6 = of(6); p6.settings = { view: true, edit: true }; await chief.ok('PUT', '/permissions/6', { permissions: p6 });
  const dep = new env.Client(); await dep.login('deputy1');
  await dep.fails(403, 'PUT', '/permissions/6', { permissions: of(7) });
  const p5 = of(5); p5.backups = { view: true, approve: true };
  await dep.fails(403, 'PUT', '/permissions/5', { permissions: p5 });
});

test('contraseña temporal: obliga a cambiarla antes de usar el sistema', async () => {
  const acc = (await chief.ok('GET', '/accounts')).find((x) => x.username === 'deputy2');
  const old = new env.Client(); await old.login('deputy2');
  const r = await chief.ok('POST', `/accounts/${acc.id}/reset-password`, {});
  await old.fails(401, 'GET', '/auth/me');
  const c = new env.Client(); await c.login('deputy2', r.temporary_password);
  assert.equal((await c.fails(403, 'GET', '/dashboard')).code, 'password_change');
  await c.fails(400, 'POST', '/auth/password', { current: 'mala', password: 'Nueva-Clave-77', password2: 'Nueva-Clave-77' });
  await c.ok('POST', '/auth/password', { current: r.temporary_password, password: 'Nueva-Clave-77', password2: 'Nueva-Clave-77' });
  await c.ok('GET', '/dashboard');
  assert.equal((await new env.Client().login('deputy2', r.temporary_password)).status, 401);
});

test('desactivar una cuenta cierra sus sesiones e impide entrar; dar de baja también', async () => {
  const c = new env.Client(); await c.login('deputy2', 'Nueva-Clave-77');
  const acc = (await chief.ok('GET', '/accounts')).find((x) => x.username === 'deputy2');
  await chief.ok('POST', `/accounts/${acc.id}/status`, { active: false, reason: 'Prueba de desactivación' });
  await c.fails(401, 'GET', '/dashboard'); assert.equal((await c.login('deputy2', 'Nueva-Clave-77')).status, 403);
  await chief.ok('POST', `/accounts/${acc.id}/status`, { active: true, reason: 'Prueba de activación' });
  await c.login('deputy2', 'Nueva-Clave-77'); await c.ok('GET', '/dashboard');
  const p = (await chief.ok('GET', '/personnel')).find((x) => x.badge === '2002');
  await chief.ok('POST', `/personnel/${p.id}/discharge`, { reason: 'Baja de prueba', version: p.version });
  await c.fails(401, 'GET', '/dashboard');
  await chief.fails(409, 'POST', `/accounts/${acc.id}/status`, { active: true, reason: 'No debe poder' });
});

test('recuperación: avisa a la jefatura, sin revelar si la cuenta existe', async () => {
  const c = new env.Client();
  const a = await c.ok('POST', '/auth/recovery', { username: 'deputy1', contact: 'Discord deputy' });
  const b = await c.ok('POST', '/auth/recovery', { username: 'noexiste', contact: 'Discord nadie' });
  assert.equal(a.message, b.message);
  assert.ok((await chief.ok('GET', '/notifications')).some((n) => n.title.includes('recuperación')));
});

test('importación CSV: todo o nada y con jerarquía', async () => {
  const bad = await chief.fails(400, 'POST', '/personnel/import', { rows: [{ badge: '5001', name: 'Uno Bien', rank: 'Flight Officer' }, { badge: '5001', name: 'Dos Mal', rank: 'FO' }] });
  assert.match(bad.error, /Fila 2/);
  assert.ok(!(await chief.ok('GET', '/personnel')).some((p) => p.badge === '5001'));
  assert.equal((await chief.ok('POST', '/personnel/import', { rows: [{ badge: '5001', name: 'Uno Bien', rank: 'Flight Officer' }, { badge: '5002', name: 'Dos Bien', rank: 'LP' }] })).imported, 2);
});

test('recuperación de emergencia del fundador: secreto propio y de un solo uso', async () => {
  const s = 'recuperacion-0123456789-abcdefgh', c = new env.Client();
  await c.fails(503, 'POST', '/setup/init', { mode: 'recovery', secret: s, password: 'Fundador-Nueva-1', password2: 'Fundador-Nueva-1' });
  await env.setEnv({ ASB_RECOVERY_SECRET: s });
  await c.ok('POST', '/setup/init', { mode: 'recovery', secret: s, password: 'Fundador-Nueva-1', password2: 'Fundador-Nueva-1' });
  await c.fails(410, 'POST', '/setup/init', { mode: 'recovery', secret: s, password: 'Fundador-Nueva-2', password2: 'Fundador-Nueva-2' });
  await chief.fails(401, 'GET', '/auth/me');
  assert.equal((await chief.login('chief', 'Fundador-Nueva-1')).status, 200);
});
