// Dashboard, informes, auditoría, configuración, permisos y copias de seguridad.
import { route } from '../router.mjs';
import { HttpError, bad, conflict, forbidden, notFound, stale } from '../http.mjs';
import { t, common, parse } from '../validate.mjs';
import { ACTIONS, MODULES, can } from '../permissions.mjs';
import { verifyPassword, sha256 } from '../security.mjs';
import { setting, hit, clearHits } from '../session.mjs';
import { store } from '../blobs.mjs';
import { createBackup, readBackup, restoreBackup } from '../backup.mjs';
import { verifyAudit } from '../audit.mjs';
import { fileResponse } from './content.mjs';

/* ---------- Dashboard ---------- */
route('GET', '/dashboard', { perm: ['dashboard', 'view'] }, async ({ db, user }) => {
  const alertDays = (await setting(db, 'alerts')).certification_days;
  const stats = await db.one(`SELECT
    (SELECT count(*) FROM personnel WHERE status<>'Baja') AS members, (SELECT count(*) FROM personnel WHERE status='Activo') AS on_duty,
    (SELECT count(*) FROM personnel p WHERE p.status<>'Baja' AND (p.rank_id=1 OR EXISTS (SELECT 1 FROM academy_records r WHERE r.student_id=p.id AND r.status='En curso'))) AS training,
    (SELECT count(*) FROM fleet WHERE status IN ('Operativa','En vuelo')) AS operational, (SELECT count(*) FROM fleet WHERE status='En mantenimiento') AS maintenance, (SELECT count(*) FROM fleet) AS aircraft,
    (SELECT coalesce(sum(hours),0) FROM v_fleet_hours) AS hours, (SELECT coalesce(sum(flights),0) FROM v_fleet_hours) AS flights, (SELECT count(*) FROM flight_logs WHERE status='Pendiente') AS flights_pending,
    (SELECT count(*) FROM operations) AS operations, (SELECT count(*) FROM operations WHERE status IN ('Planificada','En curso')) AS operations_open,
    (SELECT count(*) FROM personnel_certifications WHERE status='Vigente' AND (expires_on IS NULL OR expires_on>=current_date)) AS certifications,
    (SELECT count(*) FROM personnel_certifications WHERE status='Vigente' AND expires_on BETWEEN current_date AND date('now', '+' || ?1 || ' days')) AS expiring`, [alertDays]);
  const out = { stats, armament_enabled: Boolean(await db.one('SELECT 1 FROM armament_authorizations WHERE active')) };
  if (can(user, 'applications')) out.pending_applications = (await db.one(`SELECT count(*) AS n FROM membership_applications WHERE status IN ('Pendiente','En revisión')`)).n;
  if (can(user, 'fleet')) out.fleet = await db.rows(`SELECT f.id, f.callsign, f.game_model, f.real_model, f.model_pending, f.status, f.maintenance_interval, h.hours, max(h.hours-f.last_maintenance_hours,0) AS hours_since_maintenance FROM fleet f JOIN v_fleet_hours h ON h.fleet_id=f.id ORDER BY length(f.callsign), f.callsign`);
  if (can(user, 'flights')) out.months = await db.rows(`WITH RECURSIVE m(d) AS (SELECT date('now','start of month','-5 months') UNION ALL SELECT date(d,'+1 month') FROM m WHERE d < date('now','start of month'))
    SELECT substr(m.d,1,7) AS month, coalesce(round(sum(l.duration_minutes)/60.0,1),0) AS hours, count(l.id) AS flights FROM m LEFT JOIN flight_logs l ON l.flight_date >= m.d AND l.flight_date < date(m.d,'+1 month') AND l.status<>'Rechazado' GROUP BY m.d ORDER BY m.d`);
  if (can(user, 'calendar')) out.events = await db.rows('SELECT id, title, kind, starts_at, location FROM calendar_events WHERE starts_at >= now() ORDER BY starts_at LIMIT 5');
  if (can(user, 'announcements')) out.announcements = await db.rows(`SELECT a.id, a.title, a.body, a.priority, a.pinned, a.created_at, coalesce(p.name,u.username) AS author FROM announcements a LEFT JOIN users u ON u.id=a.author_id LEFT JOIN personnel p ON p.id=u.personnel_id WHERE a.status='Publicado' ORDER BY a.pinned DESC, a.created_at DESC LIMIT 3`);
  const visible = ['personnel', 'fleet', 'operations', 'flights', 'certifications', 'academy', 'announcements', 'calendar', 'logbook', 'gallery', ...(can(user, 'audit') ? ['applications', 'accounts', 'documents', 'armament', 'settings', 'backups'] : [])].filter((m) => can(user, m));
  out.activity = await db.rows('SELECT seq, created_at, actor_name, module, summary FROM audit_logs WHERE module IN (SELECT value FROM json_each(?1)) ORDER BY seq DESC LIMIT 8', [visible]);
  return out;
});

/* ---------- Informes ---------- */
const H = (x) => `coalesce(round(sum(${x}.duration_minutes)/60.0,2),0)`;
const REPORTS = {
  member: { title: 'Informe por miembro', perm: 'personnel', cols: [['badge', 'Placa'], ['name', 'Miembro'], ['rank', 'Rango'], ['status', 'Estado'], ['flights', 'Vuelos', 'n'], ['hours', 'Horas', 'n'], ['operations', 'Operaciones', 'n'], ['certifications', 'Certificaciones vigentes', 'n'], ['passed', 'Cursos aprobados', 'n']],
    sql: `SELECT p.badge, p.name, r.name AS rank, p.status, (SELECT count(*) FROM flight_logs l WHERE (l.pilot_id=p.id OR l.copilot_id=p.id) AND l.status<>'Rechazado' AND l.flight_date BETWEEN ?1 AND ?2) AS flights,
      (SELECT ${H('l')} FROM flight_logs l WHERE (l.pilot_id=p.id OR l.copilot_id=p.id) AND l.status<>'Rechazado' AND l.flight_date BETWEEN ?1 AND ?2) AS hours,
      (SELECT count(*) FROM operations o WHERE date(o.starts_at) BETWEEN ?1 AND ?2 AND (o.responsible_id=p.id OR EXISTS (SELECT 1 FROM operation_personnel x WHERE x.operation_id=o.id AND x.personnel_id=p.id))) AS operations,
      (SELECT count(*) FROM personnel_certifications c WHERE c.personnel_id=p.id AND c.status='Vigente' AND (c.expires_on IS NULL OR c.expires_on>=current_date)) AS certifications,
      (SELECT count(*) FROM academy_records a WHERE a.student_id=p.id AND a.status='Aprobado') AS passed
      FROM personnel p JOIN ranks r ON r.id=p.rank_id WHERE (?3 IS NULL OR p.id=?3) ORDER BY p.rank_id DESC, p.badge` },
  aircraft: { title: 'Informe por aeronave', perm: 'fleet', cols: [['callsign', 'Callsign'], ['model', 'Aeronave'], ['status', 'Estado'], ['flights', 'Vuelos', 'n'], ['hours', 'Horas', 'n'], ['operations', 'Operaciones', 'n'], ['maintenance', 'Intervenciones', 'n']],
    sql: `SELECT f.callsign, concat_ws(' ', f.game_model, nullif(f.real_model,''), CASE WHEN f.model_pending THEN '(modelo pendiente)' END) AS model, f.status, (SELECT count(*) FROM flight_logs l WHERE l.fleet_id=f.id AND l.status<>'Rechazado' AND l.flight_date BETWEEN ?1 AND ?2) AS flights,
      (SELECT ${H('l')} FROM flight_logs l WHERE l.fleet_id=f.id AND l.status<>'Rechazado' AND l.flight_date BETWEEN ?1 AND ?2) AS hours,
      (SELECT count(*) FROM operation_aircraft x JOIN operations o ON o.id=x.operation_id WHERE x.fleet_id=f.id AND date(o.starts_at) BETWEEN ?1 AND ?2) AS operations,
      (SELECT count(*) FROM fleet_maintenance m WHERE m.fleet_id=f.id AND m.kind<>'Cambio de estado' AND m.performed_on BETWEEN ?1 AND ?2) AS maintenance
      FROM fleet f WHERE (?3 IS NULL OR f.id=?3) ORDER BY length(f.callsign), f.callsign` },
  operation: { title: 'Informe de operaciones', perm: 'operations', cols: [['code', 'Código'], ['date', 'Fecha', 'd'], ['title', 'Operación'], ['type', 'Tipo'], ['status', 'Estado'], ['responsible', 'Responsable'], ['personnel', 'Personal', 'n'], ['aircraft', 'Aeronaves'], ['hours', 'Horas de vuelo', 'n'], ['result', 'Resultado']],
    sql: `SELECT o.code, date(o.starts_at) AS date, o.title, o.type, o.status, p.name AS responsible, (SELECT count(*) FROM operation_personnel x WHERE x.operation_id=o.id) AS personnel,
      (SELECT group_concat(f.callsign, ', ' ORDER BY f.callsign) FROM operation_aircraft x JOIN fleet f ON f.id=x.fleet_id WHERE x.operation_id=o.id) AS aircraft,
      (SELECT ${H('l')} FROM flight_logs l WHERE l.operation_id=o.id AND l.status<>'Rechazado') AS hours, o.result
      FROM operations o JOIN personnel p ON p.id=o.responsible_id WHERE date(o.starts_at) BETWEEN ?1 AND ?2 AND ?3 IS NULL ORDER BY o.starts_at` },
  division: { title: 'Informe por división', perm: 'personnel', cols: [['grp', 'Grupo'], ['name', 'División'], ['members', 'Miembros', 'n'], ['on_duty', 'Activos', 'n'], ['flights', 'Vuelos', 'n'], ['hours', 'Horas por tripulante', 'n']],
    sql: `WITH g AS (SELECT 0 AS o, 'Departamento' AS grp, coalesce(p.department,'Sin departamento') AS name, 0 AS k, p.id AS pid, p.status FROM personnel p WHERE p.status<>'Baja'
      UNION ALL SELECT 1 AS o, 'Rango' AS grp, r.name, 10-r.id AS k, p.id AS pid, p.status FROM ranks r LEFT JOIN personnel p ON p.rank_id=r.id AND p.status<>'Baja'
      UNION ALL SELECT 2, 'Especialización', s.name, 0, p.id, p.status FROM specializations s LEFT JOIN personnel_specializations x ON x.specialization_id=s.id LEFT JOIN personnel p ON p.id=x.personnel_id AND p.status<>'Baja'
      UNION ALL SELECT 3, 'Habilitación', c.name, 0, p.id, p.status FROM certifications c LEFT JOIN personnel_certifications x ON x.certification_id=c.id AND x.status='Vigente' AND (x.expires_on IS NULL OR x.expires_on>=current_date) LEFT JOIN personnel p ON p.id=x.personnel_id AND p.status<>'Baja' WHERE c.active)
      SELECT g.grp, g.name, count(g.pid) AS members, count(g.pid) FILTER (WHERE g.status='Activo') AS on_duty,
        coalesce(sum((SELECT count(*) FROM flight_logs l WHERE (l.pilot_id=g.pid OR l.copilot_id=g.pid) AND l.status<>'Rechazado' AND l.flight_date BETWEEN ?1 AND ?2)),0) AS flights,
        coalesce(round(sum((SELECT sum(l.duration_minutes) FROM flight_logs l WHERE (l.pilot_id=g.pid OR l.copilot_id=g.pid) AND l.status<>'Rechazado' AND l.flight_date BETWEEN ?1 AND ?2))/60.0,2),0) AS hours
      FROM g WHERE ?3 IS NULL GROUP BY g.o, g.grp, g.name, g.k ORDER BY g.o, g.k, g.name`, noTotal: true },
  period: { title: 'Informe por periodo', perm: 'flights', cols: [['month', 'Mes'], ['flights', 'Vuelos', 'n'], ['hours', 'Horas', 'n'], ['operations', 'Operaciones', 'n'], ['joined', 'Altas', 'n'], ['left', 'Bajas', 'n'], ['evaluations', 'Evaluaciones', 'n']],
    sql: `WITH RECURSIVE m(d) AS (SELECT date(?1,'start of month') UNION ALL SELECT date(d,'+1 month') FROM m WHERE d < date(?2,'start of month')), r AS (SELECT d, max(d, ?1) AS a, min(date(d,'+1 month','-1 day'), ?2) AS b FROM m)
      SELECT substr(r.d,1,7) AS month, (SELECT count(*) FROM flight_logs l WHERE l.status<>'Rechazado' AND l.flight_date BETWEEN r.a AND r.b) AS flights,
      (SELECT ${H('l')} FROM flight_logs l WHERE l.status<>'Rechazado' AND l.flight_date BETWEEN r.a AND r.b) AS hours,
      (SELECT count(*) FROM operations o WHERE date(o.starts_at) BETWEEN r.a AND r.b) AS operations,
      (SELECT count(*) FROM personnel p WHERE p.joined_at BETWEEN r.a AND r.b) AS joined, (SELECT count(*) FROM personnel p WHERE p.left_at BETWEEN r.a AND r.b) AS "left",
      (SELECT count(*) FROM academy_evaluations e WHERE e.evaluated_on BETWEEN r.a AND r.b) AS evaluations
      FROM r WHERE ?3 IS NULL ORDER BY r.d` },
};
route('GET', '/reports/:type', { perm: ['reports', 'view'] }, async ({ db, user, params, query }) => {
  const r = Object.hasOwn(REPORTS, params.type) ? REPORTS[params.type] : null;
  if (!r) throw notFound('Informe no disponible.');
  if (!can(user, r.perm)) throw forbidden();
  const q = parse(query, { from: t.date({ req: true }), to: t.date({ req: true }), id: t.uuid() });
  if (q.from > q.to) throw bad('La fecha inicial debe ser anterior a la final.');
  if (Date.parse(q.to) - Date.parse(q.from) > 3700 * 864e5) throw bad('El periodo máximo es de 10 años.');
  return { title: r.title, from: q.from, to: q.to, generated_at: new Date().toISOString(), generated_by: user.name, totals: !r.noTotal, columns: r.cols.map(([key, label, type]) => ({ key, label, type })), rows: await db.rows(r.sql, [q.from, q.to, q.id]) };
});

/* ---------- Auditoría ---------- */
route('GET', '/audit', { perm: ['audit', 'view'] }, ({ db, user, query }) => {
  const q = parse(query, { module: t.text(30), text: t.text(80), before: t.int(1, Number.MAX_SAFE_INTEGER) });
  // Los asientos de disciplina solo los ve la jefatura suprema, para no revelar expedientes a sus interesados.
  return db.rows(`SELECT seq, created_at, actor_name, actor_rank, ip, action, module, summary, details, hash FROM audit_logs WHERE (?1='' OR module=?1) AND (?2='' OR instr(lower(concat_ws(' ',summary,actor_name,action)), lower(?2)) > 0)
    AND (?3 IS NULL OR seq<?3) AND (?4 OR module<>'discipline') ORDER BY seq DESC LIMIT 100`, [q.module, q.text, q.before, user.rank_id === 7]);
});
route('GET', '/audit/verify', { perm: ['audit', 'view'] }, ({ db }) => verifyAudit(db));

/* ---------- Configuración y matriz de permisos ---------- */
const SETTINGS = {
  general: { org: t.text(120, { req: true }), unit: t.text(120, { req: true }), community: t.text(60, { req: true }) },
  security: { session_hours: t.int(1, 72, { req: true }), idle_minutes: t.int(10, 1440, { req: true }), remember_days: t.int(1, 90, { req: true }), max_attempts: t.int(3, 15, { req: true }), lock_minutes: t.int(1, 1440, { req: true }), registration_open: t.bool() },
  sync: { interval_seconds: t.int(15, 600, { req: true }), pause_after_minutes: t.int(1, 60, { req: true }) },
  alerts: { certification_days: t.int(1, 180, { req: true }) },
  backups: { automatic: t.bool(), keep: t.int(1, 90, { req: true }) },
  rules: { text: t.text(10000, { req: true, min: 10 }) },
  departments: { text: t.text(1000, { req: true, min: 2 }) },
};
route('GET', '/settings', { perm: ['settings', 'view'] }, async ({ db }) => ({
  settings: Object.fromEntries((await db.rows('SELECT key, value, version FROM system_settings WHERE key IN (SELECT value FROM json_each(?1))', [Object.keys(SETTINGS)])).map((s) => [s.key, s])),
  ranks: await db.rows('SELECT id, name, short FROM ranks ORDER BY id DESC'), modules: MODULES,
  permissions: await db.rows('SELECT rank_id, module, can_view AS view, can_create AS "create", can_edit AS edit, can_delete AS "delete", can_approve AS approve FROM rank_permissions'),
}));
route('PUT', '/settings/:key', { perm: ['settings', 'edit'] }, async (ctx) => {
  const { key } = ctx.params;
  if (!Object.hasOwn(SETTINGS, key)) throw notFound();
  const { version, ...value } = parse(ctx.body, { ...SETTINGS[key], version: common.version() });
  if (key === 'departments') {
    const list = value.text.split('\n').map((x) => x.trim()).filter(Boolean);
    if (!list.length || list.some((x) => x.length > 40)) throw bad('Revisa los campos marcados.', { text: 'Escribe un departamento por línea, de 40 caracteres como máximo.' });
    if (new Set(list.map((x) => x.toLowerCase())).size !== list.length) throw bad('Revisa los campos marcados.', { text: 'Hay departamentos repetidos.' });
    value.text = list.join('\n');
  }
  const before = await ctx.db.one('SELECT value, version FROM system_settings WHERE key=?1', [key]);
  if (before.version !== version) throw stale();
  await ctx.db.query('UPDATE system_settings SET value=?2 WHERE key=?1', [key, JSON.stringify(value)]);
  ctx.audit('CONFIGURACION', 'settings', key, `Configuración «${key}» modificada`, { before: before.value, after: value });
});
route('PUT', '/permissions/:rank', { perm: ['settings', 'edit'] }, async (ctx) => {
  const { db, user, body } = ctx, rank = Number(ctx.params.rank);
  if (!Number.isInteger(rank) || rank < 1 || rank > 7) throw notFound();
  if (rank === 7) throw forbidden('Chief Air conserva siempre la autoridad máxima: sus permisos no se modifican.');
  if (rank >= user.rank_id) throw forbidden('No puedes modificar los permisos de tu rango ni de rangos superiores.');
  if (!body.permissions || typeof body.permissions !== 'object') throw bad('Petición no válida.');
  const before = Object.fromEntries((await db.rows('SELECT * FROM rank_permissions WHERE rank_id=?1', [rank])).map((r) => [r.module, r]));
  const changes = [];
  for (const m of Object.keys(MODULES)) {
    const p = Object.fromEntries(ACTIONS.map((a) => [a, body.permissions[m]?.[a] === true]));
    if (ACTIONS.slice(1).some((a) => p[a])) p.view = true;
    for (const a of ACTIONS) {
      const was = Boolean(before[m]?.[`can_${a}`]);
      if (was === p[a]) continue;
      if (p[a] && !can(user, m, a)) throw forbidden(`No puedes conceder un permiso que tú no tienes (${MODULES[m]}).`);
      changes.push(`${MODULES[m]}/${a}: ${p[a] ? 'concedido' : 'retirado'}`);
    }
    await db.query('INSERT INTO rank_permissions (rank_id,module,can_view,can_create,can_edit,can_delete,can_approve) VALUES (?1,?2,?3,?4,?5,?6,?7) ON CONFLICT (rank_id,module) DO UPDATE SET can_view=?3,can_create=?4,can_edit=?5,can_delete=?6,can_approve=?7', [rank, m, ...ACTIONS.map((a) => p[a])]);
  }
  if (!changes.length) return { changed: 0 };
  const { name } = await db.one('SELECT name FROM ranks WHERE id=?1', [rank]);
  ctx.audit('PERMISOS', 'settings', `rango-${rank}`, `Permisos de ${name}: ${changes.length} cambio(s)`, { changes });
  return { changed: changes.length };
});

/* ---------- Copias de seguridad ----------
   Contienen toda la base de datos (incluidos hashes de contraseñas): descargar y restaurar exige siempre rango Chief Air,
   y restaurar un archivo externo, la cuenta fundadora, con independencia de la matriz. */
const chief = (u) => { if (u.rank_id !== 7) throw forbidden('Solo un Chief Air puede realizar esta operación.'); };
route('GET', '/backups', { perm: ['backups', 'view'] }, ({ db }) => db.rows('SELECT id, kind, sha256, size, schema_version, counts, created_by, created_at FROM backups ORDER BY created_at DESC LIMIT 200'));
route('POST', '/backups', { perm: ['backups', 'create'], tx: false }, async (ctx) => {
  const b = await createBackup(ctx.db, store(ctx.context, 'backups'), { kind: 'manual', by: ctx.user.name });
  ctx.audit('COPIA_CREADA', 'backups', b.id, `Copia manual de ${(b.size / 1024).toFixed(1)} KB`, { sha256: b.sha256 });
  await ctx.flush();
  return { id: b.id, size: b.size };
});
async function loadBlob(ctx) {
  const b = await ctx.db.one('SELECT * FROM backups WHERE id=?1', [ctx.params.id]);
  if (!b) throw notFound('No se ha encontrado la copia.');
  const data = await store(ctx.context, 'backups').get(b.blob_key);
  if (!data) throw notFound('El archivo de la copia no está en el almacenamiento.');
  return { b, data };
}
route('GET', '/backups/:id/verify', { perm: ['backups', 'view'] }, async (ctx) => {
  const { b, data } = await loadBlob(ctx);
  try { const x = readBackup(data, b.sha256); return { ok: true, counts: x.counts }; } catch (e) { if (!e.status) throw e; return { ok: false, error: e.message }; }
});
route('GET', '/backups/:id/download', { perm: ['backups', 'view'] }, async (ctx) => {
  chief(ctx.user);
  const { b, data } = await loadBlob(ctx);
  ctx.audit('COPIA_DESCARGADA', 'backups', b.id, 'Copia de seguridad descargada');
  return fileResponse({ mime: 'application/gzip', filename: `ASB-copia-${b.created_at.slice(0, 19).replace(/[T:]/g, '-')}.json.gz` }, data);
});
async function confirmPassword(ctx, password) {
  const key = `restore:${ctx.user.id}`;
  if (await hit(ctx.db, key, 5, 15)) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos.');
  const { password_hash } = await ctx.db.one('SELECT password_hash FROM users WHERE id=?1', [ctx.user.id]);
  if (!(await verifyPassword(password, password_hash))) throw bad('Revisa los campos marcados.', { password: 'La contraseña no es correcta.' });
  await clearHits(ctx.db, key);
}
async function doRestore(ctx, backup, origin) {
  const { db, user } = ctx;
  const prev = await restoreBackup(db, store(ctx.context, 'backups'), backup, user.name, async (p) => {
    ctx.audit('RESTAURACION', 'backups', p.id, `Base de datos restaurada (${origin}, copia del ${backup.created_at.slice(0, 16).replace('T', ' ')} UTC)`, { counts: backup.counts, previous_backup: p.id });
    await ctx.flush();
  });
  return { ok: true, previous_backup: prev.id };
}
route('POST', '/backups/:id/restore', { perm: ['backups', 'approve'], tx: false }, async (ctx) => {
  chief(ctx.user);
  await confirmPassword(ctx, ctx.body.password);
  const { b, data } = await loadBlob(ctx);
  return doRestore(ctx, readBackup(data, b.sha256), 'copia almacenada');
});
route('POST', '/backups/restore-upload', { perm: ['backups', 'approve'], tx: false, raw: true }, async (ctx) => {
  if (!ctx.user.is_founder) throw forbidden('Solo la cuenta fundadora puede restaurar un archivo externo.');
  let pw; try { pw = decodeURIComponent(ctx.req.headers.get('x-confirm-password') || ''); } catch { pw = ''; }
  await confirmPassword(ctx, pw);
  const data = ctx.raw;
  if (data.byteLength > 25 * 1024 * 1024) throw new HttpError(413, 'El archivo supera el máximo de 25 MB.');
  return doRestore(ctx, readBackup(data), 'archivo externo');
});
route('DELETE', '/backups/:id', { perm: ['backups', 'delete'] }, async (ctx) => {
  chief(ctx.user);
  const b = await ctx.db.one('DELETE FROM backups WHERE id=?1 RETURNING *', [ctx.params.id]);
  if (!b) throw notFound('No se ha encontrado la copia.');
  ctx.audit('COPIA_ELIMINADA', 'backups', b.id, `Copia ${b.kind} del ${b.created_at.slice(0, 10)} eliminada`);
  await ctx.flush();
  await store(ctx.context, 'backups').delete(b.blob_key);
});

/** Comprueba que cada archivo registrado existe en Blobs y viceversa. */
/* Los archivos son los adjuntos y, desde la versión 4, también las fotos del foro (foto y miniatura). */
const GALLERY = `SELECT id, 'gallery' AS entity_type, title || '.jpg' AS filename, blob_key || '/full' AS blob_key, sha256, size, 'full' AS part FROM gallery_posts
  UNION ALL SELECT id, 'gallery', title || ' (miniatura).jpg', blob_key || '/thumb', thumb_sha256, thumb_size, 'thumb' FROM gallery_posts`;
const safeName = (n) => n.replace(/[\u0000-\u001f\\/:*?"<>|]/g, '_');
async function entry(db, id, part) {
  if (part === 'full' || part === 'thumb') return db.one(`SELECT * FROM (${GALLERY}) WHERE id=?1 AND part=?2`, [id, part]);
  return db.one('SELECT * FROM files WHERE id=?1', [id]);
}
route('GET', '/integrity', { perm: ['backups', 'view'] }, async (ctx) => {
  const rows = [...await ctx.db.rows('SELECT id, blob_key, filename, deleted_at FROM files'), ...await ctx.db.rows(`SELECT id, blob_key, filename, NULL AS deleted_at FROM (${GALLERY})`)];
  const keys = new Set(await store(ctx.context, 'files').list()), known = new Set(rows.map((r) => r.blob_key));
  return { files: rows.filter((r) => !r.deleted_at).length, missing: rows.filter((r) => !r.deleted_at && !keys.has(r.blob_key)).map((r) => ({ id: r.id, filename: r.filename })), orphans: [...keys].filter((k) => !known.has(k)).length };
});
/* Exportación e importación de archivos: el navegador monta el ZIP pieza a pieza, para no cargarlos todos a la vez en memoria. */
route('GET', '/backup-files', { perm: ['backups', 'view'] }, async (ctx) => {
  chief(ctx.user);
  const files = await ctx.db.rows(`SELECT id, filename, size, sha256, entity_type, 'file' AS part FROM files WHERE deleted_at IS NULL ORDER BY created_at`);
  const photos = await ctx.db.rows(`SELECT id, filename, size, sha256, entity_type, part FROM (${GALLERY})`);
  return [...files, ...photos].map((f) => ({ ...f, filename: safeName(f.filename) }));
});
route('GET', '/backup-files/:id', { perm: ['backups', 'view'] }, async (ctx) => {
  chief(ctx.user);
  const f = await entry(ctx.db, ctx.params.id, ctx.query.part);
  const data = f && await store(ctx.context, 'files').get(f.blob_key);
  if (!data) throw notFound('El contenido no está disponible.');
  return fileResponse({ ...f, filename: safeName(f.filename), mime: 'application/octet-stream' }, data);
});
route('PUT', '/backup-files/:id', { perm: ['backups', 'approve'], raw: true }, async (ctx) => {
  chief(ctx.user);
  const f = await entry(ctx.db, ctx.params.id, ctx.query.part);
  if (!f) throw notFound('El archivo no figura en la base de datos: restaura primero los datos.');
  const data = ctx.raw;
  if (sha256(Buffer.from(data)) !== f.sha256) throw conflict(`«${f.filename}» no coincide con su huella registrada.`);
  await store(ctx.context, 'files').set(f.blob_key, data);
  ctx.audit('ARCHIVO_RESTAURADO', 'backups', f.id, `Contenido de «${f.filename}» restaurado`);
});
