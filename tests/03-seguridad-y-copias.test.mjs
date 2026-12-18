import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { startEnv, member, PASS, SECRET, PDF } from './helpers.mjs';

let env, chief, sup;
before(async () => {
  env = await startEnv(); chief = new env.Client();
  await chief.ok('POST', '/setup/init', { username: 'chief', name: 'Jefe Fundador', badge: '0001', password: PASS, password2: PASS, secret: SECRET });
  await chief.login('chief');
  sup = await member(env, chief, { badge: '3001', name: 'Sara Supervisora', rank_id: 5, username: 'sara' });
});
after(() => env.stop());
const ann = (title) => ({ title, body: 'Texto', priority: 'Normal' });

test('CSRF y origen: se rechazan peticiones sin token, con token ajeno o de otro sitio', async () => {
  await chief.fails(403, 'POST', '/announcements', ann('Sin token'), { 'x-csrf-token': null });
  await chief.fails(403, 'POST', '/announcements', ann('Token ajeno'), { 'x-csrf-token': sup.csrf });
  await chief.fails(403, 'POST', '/announcements', ann('Otro origen'), { origin: 'https://malicioso.test' });
  await chief.fails(403, 'POST', '/announcements', ann('Sin origen'), { origin: null });
  await new env.Client().fails(403, 'POST', '/auth/login', { username: 'chief', password: PASS }, { origin: 'https://malicioso.test' });
  assert.equal((await chief.ok('GET', '/announcements')).length, 0);
});

test('todas las rutas protegidas rechazan a visitantes', async () => {
  const a = new env.Client();
  for (const p of ['dashboard', 'personnel', 'accounts', 'applications', 'fleet', 'flights', 'operations', 'certifications', 'academy', 'discipline', 'documents', 'announcements', 'armament', 'settings', 'audit', 'backups', 'integrity', 'backup-files', 'divisions', 'lookups', 'sync', 'notifications']) await a.fails(401, 'GET', `/${p}`);
  for (const p of ['accounts', 'personnel', 'backups', 'fleet', 'flights']) await a.fails(401, 'POST', `/${p}`, {});
  await a.fails(404, 'GET', '/noexiste'); await a.fails(405, 'DELETE', '/fleet');
});

test('fuerza bruta: la cuenta se bloquea tras 5 fallos y el mensaje no revela si existe', async () => {
  const c = new env.Client(); const out = [];
  for (let i = 0; i < 6; i++) out.push(await c.call('POST', '/auth/login', { username: 'sara', password: `mala${i}` }));
  assert.deepEqual(out.map((x) => x.status), [401, 401, 401, 401, 401, 429]);
  assert.equal((await c.call('POST', '/auth/login', { username: 'sara', password: PASS })).status, 429);
  assert.equal((await new env.Client().fails(401, 'POST', '/auth/login', { username: 'nadie', password: 'x' })).error, out[0].data.error);
  assert.equal((await new env.Client().login('sara')).status, 200, 'la titular sigue entrando desde otra conexión');
});

test('inyección SQL y entradas hostiles se tratan como texto', async () => {
  const evil = `'; DROP TABLE users; -- <script>alert(1)</script>`;
  const { id } = await chief.ok('POST', '/announcements', ann(evil));
  assert.equal((await chief.ok('GET', '/announcements')).find((x) => x.id === id).title, evil);
  await chief.ok('GET', `/audit?text=${encodeURIComponent("%' OR 1=1 --")}`);
  await chief.fails(404, 'GET', `/fleet/${encodeURIComponent("1' OR '1'='1")}`);
  await chief.fails(400, 'POST', '/announcements', [1, 2]);
});

test('sesiones: caducidad absoluta e inactividad', async () => {
  const c = new env.Client(); await c.login('sara');
  await env.withDb((db) => db.query(`UPDATE sessions SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 hours') WHERE user_id=?1`, [sup.accountId]));
  await c.fails(401, 'GET', '/auth/me');
  await c.login('sara', PASS, true);
  await env.withDb((db) => db.query(`UPDATE sessions SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 second') WHERE user_id=?1`, [sup.accountId]));
  await c.fails(401, 'GET', '/auth/me');
  await sup.login('sara');
});

test('auditoría: encadenada, completa e inmutable', async () => {
  const v = await chief.ok('GET', '/audit/verify'); assert.ok(v.ok && v.count > 5);
  const acts = (await chief.ok('GET', '/audit')).map((x) => x.action);
  for (const a of ['SISTEMA_INICIALIZADO', 'ACCESO', 'ACCESO_BLOQUEADO', 'ALTA_PERSONAL', 'CUENTA_CREADA']) assert.ok(acts.includes(a), a);
  for (const q of [`UPDATE audit_logs SET summary='x'`, 'DELETE FROM audit_logs']) await assert.rejects(env.withDb((db) => db.query(q)), /no admite modificaciones/);
  await sup.fails(403, 'GET', '/audit');
  // Incluso saltándose los triggers desde la propia base de datos, la manipulación se detecta.
  await env.withDb(async (db) => { await db.query('DROP TRIGGER audit_no_update'); await db.query(`UPDATE audit_logs SET summary=summary||'!' WHERE seq=3`); });
  assert.deepEqual({ ...(await chief.ok('GET', '/audit/verify')), count: 0 }, { ok: false, count: 0, broken_at: 3 });
  await env.withDb(async (db) => { await db.query(`UPDATE audit_logs SET summary=rtrim(summary,'!') WHERE seq=3`); });
  assert.ok((await chief.ok('GET', '/audit/verify')).ok);
});

test('acceso simultáneo: escrituras en paralelo desde varios dispositivos', async () => {
  const devices = await Promise.all(Array.from({ length: 6 }, async () => { const c = new env.Client(); await c.login('sara'); return c; }));
  const L = await chief.ok('GET', '/lookups');
  // Anuncios distintos a la vez: todos se guardan y la cadena de auditoría sigue íntegra.
  await Promise.all(devices.map((c, i) => c.ok('POST', '/announcements', ann(`Paralelo ${i}`))));
  assert.equal((await chief.ok('GET', '/announcements')).filter((a) => a.title.startsWith('Paralelo')).length, 6);
  assert.ok((await chief.ok('GET', '/audit/verify')).ok);
  // La misma ficha editada a la vez: solo gana una, el resto recibe aviso de conflicto.
  const f = await chief.ok('GET', `/fleet/${L.fleet[0].id}`);
  const r = await Promise.all(devices.map((c, i) => c.call('PUT', `/fleet/${f.id}`, { ...f, crew: [], notes: `versión ${i}` })));
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409, 409, 409, 409, 409]);
  // El mismo vuelo enviado a la vez: no se duplica.
  const fl = { fleet_id: f.id, pilot_id: sup.personnelId, flight_date: '2026-05-05', departure_time: '10:00', arrival_time: '11:00', mission_type: 'Patrullaje' };
  const s = await Promise.all(devices.map((c) => c.call('POST', '/flights', fl)));
  assert.equal(s.filter((x) => x.status === 200).length, 1);
});

test('sincronización: un cambio de un usuario es visible para los demás', async () => {
  const a = await sup.ok('GET', '/sync'); await chief.ok('POST', '/announcements', ann('Cambio')); const b = await sup.ok('GET', '/sync');
  assert.ok(b.rev > a.rev && b.unread === a.unread + 1);
});

test('copias: creación, verificación, descarga restringida y restauración completa', async () => {
  const L0 = await chief.ok('GET', '/lookups');
  await sup.ok('POST', '/flights', { fleet_id: L0.fleet[1].id, pilot_id: sup.personnelId, flight_date: '2026-04-04', departure_time: '08:00', arrival_time: '09:00', mission_type: 'Patrullaje' });
  const doc = await chief.ok('POST', '/documents', { code: 'DOC-BK', title: 'Documento con archivo', category: 'Manual', min_rank_id: 1, status: 'Vigente' });
  const file = await chief.ok('POST', `/files/document/${doc.id}`, PDF, { 'x-file-name': 'manual.pdf' });
  const before = { p: await chief.ok('GET', '/personnel'), f: await chief.ok('GET', '/flights'), a: (await chief.ok('GET', '/announcements')).length, au: (await chief.ok('GET', '/audit/verify')).count };
  const b = await chief.ok('POST', '/backups', {});
  assert.deepEqual({ ...(await chief.ok('GET', `/backups/${b.id}/verify`)), counts: 0 }, { ok: true, counts: 0 });
  await sup.fails(403, 'GET', '/backups'); await sup.fails(403, 'GET', `/backups/${b.id}/download`);
  const gz = new Uint8Array(await (await chief.raw('GET', `/backups/${b.id}/download`)).arrayBuffer());
  const json = JSON.parse(gunzipSync(gz)); assert.equal(json.format, 'ASB-BACKUP'); assert.ok(!('sessions' in json.data));

  await member(env, chief, { badge: '9999', name: 'Posterior A La Copia', rank_id: 2, username: 'posterior' });
  await chief.ok('DELETE', `/files/${file.id}`); await chief.ok('DELETE', `/documents/${doc.id}`);
  for (const x of await chief.ok('GET', '/flights')) await chief.ok('DELETE', `/flights/${x.id}`);

  assert.ok((await chief.fails(400, 'POST', `/backups/${b.id}/restore`, { password: 'mala' })).errors.password);
  const r = await chief.ok('POST', `/backups/${b.id}/restore`, { password: PASS });
  await chief.fails(401, 'GET', '/auth/me');                       // todas las sesiones se cierran
  assert.equal((await chief.login('chief')).status, 200); await sup.login('sara');
  assert.deepEqual(await chief.ok('GET', '/personnel'), before.p); assert.deepEqual(await chief.ok('GET', '/flights'), before.f);
  assert.equal((await chief.ok('GET', '/announcements')).length, before.a);
  assert.equal((await env.withDb((db) => db.one('SELECT count(*) AS n FROM maintenance_flags'))).n, 0);
  assert.equal((await chief.raw('GET', `/files/${file.id}`)).status, 200, 'el archivo borrado vuelve a estar disponible');
  const v = await chief.ok('GET', '/audit/verify'); assert.ok(v.ok && v.count > before.au, 'la auditoría no se sobrescribe');
  assert.ok((await chief.ok('GET', '/backups')).some((x) => x.id === r.previous_backup && x.kind === 'previa a restauración'));
  await chief.fails(410, 'POST', '/setup/init', { username: 'otro', name: 'Otro Jefe', badge: '1', password: PASS, password2: PASS, secret: SECRET });
  const nf = await sup.ok('POST', '/flights', { fleet_id: before.f[0].fleet_id, pilot_id: sup.personnelId, flight_date: '2026-06-06', departure_time: '10:00', arrival_time: '11:00', mission_type: 'Patrullaje' });
  assert.ok(nf.code > before.f[0].code, 'los códigos no se repiten tras restaurar');

  // Archivo externo: manipulado se rechaza sin tocar nada; íntegro se restaura.
  const h = { 'x-confirm-password': PASS };
  json.data.announcements[0].title = 'Manipulado';
  assert.match((await chief.fails(400, 'POST', '/backups/restore-upload', new Uint8Array(gzipSync(JSON.stringify(json))), h)).error, /modificada/);
  await chief.fails(400, 'POST', '/backups/restore-upload', PDF, h);
  await chief.ok('POST', '/backups/restore-upload', gz, h);
  await chief.login('chief'); assert.deepEqual(await chief.ok('GET', '/flights'), before.f);
});

test('integridad de archivos y restauración de su contenido', async () => {
  const i = await chief.ok('GET', '/integrity'); assert.deepEqual([i.files, i.missing.length], [1, 0]);
  const [f] = await chief.ok('GET', '/backup-files'); const data = new Uint8Array(await (await chief.raw('GET', `/backup-files/${f.id}`)).arrayBuffer());
  await chief.fails(409, 'PUT', `/backup-files/${f.id}`, new Uint8Array([1, 2, 3])); await chief.ok('PUT', `/backup-files/${f.id}`, data);
});

test('tareas diarias: copia automática, aviso de vencimiento único y retención', async () => {
  const L = await chief.ok('GET', '/lookups'); const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  await chief.ok('POST', '/certifications/assign', { personnel_id: L.personnel.find((p) => p.badge === '3001').id, certification_id: L.certifications.find((c) => c.code === 'CERT-BAS').id, issued_on: '2026-01-01', expires_on: soon });
  const a = await env.runDaily(); assert.ok(a.backup); assert.equal(a.expiring, 1);
  await sup.login('sara'); assert.ok((await sup.ok('GET', '/notifications')).some((n) => n.title.includes('CERT-BAS vence')));
  const s = (await chief.ok('GET', '/settings')).settings.backups; await chief.ok('PUT', '/settings/backups', { automatic: true, keep: 1, version: s.version });
  const b = await env.runDaily(); assert.equal(b.expiring, 0); assert.equal(b.pruned, 1);
  assert.equal((await chief.ok('GET', '/backups')).filter((x) => x.kind === 'automática').length, 1);
});
