// Peticiones de los pilotos: registro de novedades de las unidades, foro de fotos y clasificación.
import { randomUUID } from 'node:crypto';
import { route } from '../router.mjs';
import { HttpError, bad, conflict, forbidden, notFound, stale } from '../http.mjs';
import { t, common, parse } from '../validate.mjs';
import { can, must } from '../permissions.mjs';
import { sha256 } from '../security.mjs';
import { departments, hit } from '../session.mjs';
import { store } from '../blobs.mjs';
import { fileResponse } from './content.mjs';

const who = `coalesce(ap.name, au.username)`;
const AUTHOR = `LEFT JOIN users au ON au.id = x.author_id LEFT JOIN personnel ap ON ap.id = au.personnel_id`;

/* ---------- Registro de novedades ---------- */
const CATS = ['Incidencia', 'Avería', 'Accidente', 'Relevo de servicio', 'Aviso', 'Otro'];
const REPORTS = `SELECT x.*, f.callsign, ${who} AS author, ap.badge AS author_badge,
  (SELECT coalesce(json_group_array(json_object('id',p.id,'badge',p.badge,'name',p.name)),'[]') FROM unit_report_personnel r JOIN personnel p ON p.id=r.personnel_id WHERE r.report_id=x.id) AS personnel
  FROM unit_reports x LEFT JOIN fleet f ON f.id=x.fleet_id ${AUTHOR}`;
const reportSchema = (depts) => ({
  occurred_at: t.datetime({ req: true }), category: t.oneOf(CATS, { req: true }), priority: t.oneOf(['Normal', 'Importante', 'Urgente'], { req: true }),
  department: t.oneOf(depts), fleet_id: t.uuid(), title: t.text(140, { req: true, min: 3 }), body: t.text(5000, { req: true, min: 5 }), personnel: t.uuids(30),
});
async function saveCrew(db, id, list) {
  await db.query('DELETE FROM unit_report_personnel WHERE report_id=?1', [id]);
  if (list.length) await db.query('INSERT INTO unit_report_personnel SELECT ?1, value FROM json_each(?2)', [id, list]);
}
const futureCheck = (d) => { if (d.occurred_at > new Date(Date.now() + 36e5).toISOString()) throw bad('Revisa los campos marcados.', { occurred_at: 'La fecha no puede ser futura.' }); };

route('GET', '/logbook', { perm: ['logbook', 'view'] }, ({ db }) => db.rows(`${REPORTS} ORDER BY x.occurred_at DESC LIMIT 1000`));
route('POST', '/logbook', { perm: ['logbook', 'create'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, reportSchema(await departments(db))); futureCheck(d);
  const code = await db.code('report', 'NOV-', 4);
  const r = await db.one('INSERT INTO unit_reports (code,occurred_at,category,priority,department,fleet_id,title,body,author_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) RETURNING id, code',
    [code, d.occurred_at, d.category, d.priority, d.department, d.fleet_id, d.title, d.body, user.id]);
  await saveCrew(db, r.id, d.personnel);
  ctx.audit('NOVEDAD_REGISTRADA', 'logbook', r.id, `${code}: ${d.title}`, { category: d.category, department: d.department });
  if (d.priority !== 'Normal') ctx.notifyRole('logbook', 'view', `Novedad ${d.priority.toLowerCase()}: ${d.title}`, `${code}${d.department ? `, ${d.department}` : ''}`, '#/novedades');
  ctx.notifyPersonnel(d.personnel, `Figuras en la novedad ${code}`, d.title, '#/novedades');
  return r;
});
async function report(ctx, version) {
  const r = await ctx.db.one('SELECT * FROM unit_reports WHERE id=?1', [ctx.params.id]);
  if (!r) throw notFound('No se ha encontrado la novedad.');
  if (version !== undefined && r.version !== version) throw stale();
  return r;
}
route('PUT', '/logbook/:id', { perm: ['logbook', 'view'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, { ...reportSchema(await departments(db)), version: common.version() }); futureCheck(d);
  const r = await report(ctx, d.version);
  if (!can(user, 'logbook', 'edit') && !(r.author_id === user.id && r.status === 'Abierta')) throw forbidden('Solo puedes corregir tus propias novedades mientras siguen abiertas.');
  await db.query('UPDATE unit_reports SET occurred_at=?2,category=?3,priority=?4,department=?5,fleet_id=?6,title=?7,body=?8 WHERE id=?1', [r.id, d.occurred_at, d.category, d.priority, d.department, d.fleet_id, d.title, d.body]);
  await saveCrew(db, r.id, d.personnel);
  ctx.audit('NOVEDAD_EDITADA', 'logbook', r.id, `${r.code}: ${d.title}`);
});
route('POST', '/logbook/:id/status', { perm: ['logbook', 'approve'] }, async (ctx) => {
  const d = parse(ctx.body, { status: t.oneOf(['Abierta', 'Cerrada'], { req: true }), note: t.text(2000), version: common.version() });
  const r = await report(ctx, d.version);
  if (d.status === r.status) throw conflict(`La novedad ya está ${d.status.toLowerCase()}.`);
  if (d.status === 'Cerrada' && d.note.length < 3) throw bad('Revisa los campos marcados.', { note: 'Indica cómo se ha resuelto.' });
  await ctx.db.query('UPDATE unit_reports SET status=?2, closing_note=?3 WHERE id=?1', [r.id, d.status, d.status === 'Cerrada' ? d.note : '']);
  ctx.audit(d.status === 'Cerrada' ? 'NOVEDAD_CERRADA' : 'NOVEDAD_REABIERTA', 'logbook', r.id, `${r.code} ${d.status.toLowerCase()}`, { note: d.note });
  if (r.author_id && r.author_id !== ctx.user.id) ctx.notify(r.author_id, `Novedad ${r.code} ${d.status.toLowerCase()}`, d.note, '#/novedades');
});
route('DELETE', '/logbook/:id', { perm: ['logbook', 'delete'] }, async (ctx) => {
  const r = await report(ctx);
  await ctx.db.query('DELETE FROM unit_reports WHERE id=?1', [r.id]);
  ctx.audit('NOVEDAD_ELIMINADA', 'logbook', r.id, `${r.code} eliminada`, { title: r.title });
});

/* ---------- Foro de fotos ---------- */
const POSTS = `SELECT x.id, x.title, x.body, x.width, x.height, x.size, x.author_id, x.created_at, x.version, ${who} AS author, ap.badge AS author_badge, ap.rank_id AS author_rank_id,
  (SELECT count(*) FROM gallery_likes l WHERE l.post_id=x.id) AS likes, EXISTS (SELECT 1 FROM gallery_likes l WHERE l.post_id=x.id AND l.user_id=?1) AS liked,
  (SELECT count(*) FROM gallery_comments c WHERE c.post_id=x.id) AS comments
  FROM gallery_posts x ${AUTHOR}`;
const MAX_FULL = 8 * 1024 * 1024, MAX_THUMB = 800 * 1024;
const image = (b) => (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) || (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45);
const mime = (b) => (b[0] === 0xff ? 'image/jpeg' : b[0] === 0x89 ? 'image/png' : 'image/webp');
const header = (req, k) => { try { return decodeURIComponent(req.headers.get(k) || ''); } catch { return ''; } };
const post = async (ctx, id = ctx.params.id) => { const p = await ctx.db.one('SELECT * FROM gallery_posts WHERE id=?1', [id]); if (!p) throw notFound('La publicación ya no existe.'); return p; };
const mine = (user, authorId, action) => { if (authorId !== user.id && !can(user, 'gallery', action)) throw forbidden(action === 'delete' ? 'Solo puedes eliminar tus propias publicaciones.' : 'Solo puedes editar tus propias publicaciones.'); };

route('GET', '/gallery', { perm: ['gallery', 'view'] }, ({ db, user, query }) => {
  const q = parse(query, { before: t.text(40) });
  return db.rows(`${POSTS} WHERE (?2 = '' OR x.created_at < ?2) ORDER BY x.created_at DESC LIMIT 48`, [user.id, q.before]);
});
route('GET', '/gallery/:id', { perm: ['gallery', 'view'] }, async ({ db, user, params: { id } }) => {
  const p = await db.one(`${POSTS} WHERE x.id=?2`, [user.id, id]);
  if (!p) throw notFound('La publicación ya no existe.');
  p.comment_list = await db.rows(`SELECT x.id, x.body, x.author_id, x.created_at, ${who} AS author, ap.badge AS author_badge FROM gallery_comments x ${AUTHOR} WHERE x.post_id=?1 ORDER BY x.created_at`, [id]);
  return p;
});
route('GET', '/gallery/:id/photo', { perm: ['gallery', 'view'] }, async (ctx) => {
  const p = await post(ctx), thumb = ctx.query.size === 'thumb';
  const data = await store(ctx.context, 'files').get(`${p.blob_key}/${thumb ? 'thumb' : 'full'}`);
  if (!data) throw notFound('La foto no está disponible en el almacenamiento.');
  const r = fileResponse({ mime: mime(new Uint8Array(data, 0, 12)), filename: `${p.title.slice(0, 60)}.${thumb ? 'jpg' : 'jpg'}` }, data, true);
  r.headers.set('cache-control', 'private, max-age=86400, immutable');   // la foto nunca cambia: se puede guardar en el navegador
  return r;
});
/** Cuerpo: miniatura seguida de la foto. El navegador ya las ha reducido y convertido, lo que también elimina los datos de ubicación de la cámara. */
route('POST', '/gallery', { perm: ['gallery', 'create'], raw: true, tx: false }, async (ctx) => {
  const { db, user, req } = ctx;
  if (await hit(db, `gal:${user.id}`, 20, 60)) throw new HttpError(429, 'Has publicado muchas fotos seguidas. Espera un poco.');
  const d = parse({ title: header(req, 'x-title'), body: header(req, 'x-body'), width: req.headers.get('x-width'), height: req.headers.get('x-height'), split: req.headers.get('x-thumb-length') },
    { title: t.text(120, { req: true, min: 2 }), body: t.text(1000), width: t.int(16, 10000, { req: true }), height: t.int(16, 10000, { req: true }), split: t.int(100, MAX_THUMB, { req: true }) });
  const all = new Uint8Array(ctx.raw), thumb = all.slice(0, d.split), full = all.slice(d.split);
  if (full.length > MAX_FULL) throw new HttpError(413, 'La foto supera el máximo de 8 MB.');
  if (!full.length || !image(thumb) || !image(full)) throw bad('El archivo no es una imagen válida.');
  const id = randomUUID(), key = `gallery/${id}`, blobs = store(ctx.context, 'files');
  await blobs.set(`${key}/full`, full); await blobs.set(`${key}/thumb`, thumb);
  try {
    return await db.tx(async () => {
      await db.query('INSERT INTO gallery_posts (id,title,body,blob_key,size,thumb_size,sha256,thumb_sha256,width,height,author_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)',
        [id, d.title, d.body, key, full.length, thumb.length, sha256(full), sha256(thumb), d.width, d.height, user.id]);
      ctx.audit('FOTO_PUBLICADA', 'gallery', id, `Foto publicada: ${d.title}`);
      await ctx.flush();
      return { id };
    });
  } catch (e) { await blobs.delete(`${key}/full`); await blobs.delete(`${key}/thumb`); throw e; }
});
route('PUT', '/gallery/:id', { perm: ['gallery', 'view'] }, async (ctx) => {
  const d = parse(ctx.body, { title: t.text(120, { req: true, min: 2 }), body: t.text(1000), version: common.version() });
  const p = await post(ctx); mine(ctx.user, p.author_id, 'edit');
  if (p.version !== d.version) throw stale();
  await ctx.db.query('UPDATE gallery_posts SET title=?2, body=?3 WHERE id=?1', [p.id, d.title, d.body]);
  ctx.audit('FOTO_EDITADA', 'gallery', p.id, `Foto editada: ${d.title}`);
});
route('DELETE', '/gallery/:id', { perm: ['gallery', 'view'] }, async (ctx) => {
  const p = await post(ctx); mine(ctx.user, p.author_id, 'delete');
  await ctx.db.query('DELETE FROM gallery_posts WHERE id=?1', [p.id]);
  ctx.audit('FOTO_ELIMINADA', 'gallery', p.id, `Foto eliminada: ${p.title}`);
  const blobs = store(ctx.context, 'files'); await blobs.delete(`${p.blob_key}/full`); await blobs.delete(`${p.blob_key}/thumb`);
});
route('POST', '/gallery/:id/like', { perm: ['gallery', 'view'] }, async (ctx) => {
  const p = await post(ctx);
  const gone = await ctx.db.one('DELETE FROM gallery_likes WHERE post_id=?1 AND user_id=?2 RETURNING 1 AS x', [p.id, ctx.user.id]);
  if (!gone) await ctx.db.query('INSERT INTO gallery_likes (post_id,user_id) VALUES (?1,?2)', [p.id, ctx.user.id]);
  return { liked: !gone, likes: (await ctx.db.one('SELECT count(*) AS n FROM gallery_likes WHERE post_id=?1', [p.id])).n };
});
route('POST', '/gallery/:id/comments', { perm: ['gallery', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, { body: t.text(1000, { req: true, min: 1 }) });
  if (await hit(ctx.db, `com:${ctx.user.id}`, 40, 10)) throw new HttpError(429, 'Demasiados comentarios seguidos. Espera un poco.');
  const p = await post(ctx);
  await ctx.db.query('INSERT INTO gallery_comments (post_id,author_id,body) VALUES (?1,?2,?3)', [p.id, ctx.user.id, d.body]);
  if (p.author_id && p.author_id !== ctx.user.id) ctx.notify(p.author_id, `${ctx.user.name} ha comentado tu foto`, d.body.slice(0, 120), '#/galeria');
});
route('DELETE', '/gallery/comments/:id', { perm: ['gallery', 'view'] }, async (ctx) => {
  const c = await ctx.db.one('SELECT * FROM gallery_comments WHERE id=?1', [ctx.params.id]);
  if (!c) throw notFound('El comentario ya no existe.');
  if (c.author_id !== ctx.user.id && !can(ctx.user, 'gallery', 'delete')) throw forbidden('Solo puedes eliminar tus propios comentarios.');
  await ctx.db.query('DELETE FROM gallery_comments WHERE id=?1', [c.id]);
  if (c.author_id !== ctx.user.id) ctx.audit('COMENTARIO_ELIMINADO', 'gallery', c.post_id, 'Comentario eliminado por moderación', { body: c.body });
});

/* ---------- Clasificación ---------- */
// Solo cuentan los vuelos validados por un supervisor, para que la clasificación sea justa.
route('GET', '/ranking', { perm: ['flights', 'view'] }, async ({ db, query }) => {
  const { period } = parse(query, { period: t.oneOf(['month', 'previous', 'year', 'all'], { def: 'month' }) });
  const now = new Date(), y = now.getUTCFullYear(), m = now.getUTCMonth(), iso = (d) => d.toISOString().slice(0, 10);
  const [from, to] = { month: [new Date(Date.UTC(y, m, 1)), now], previous: [new Date(Date.UTC(y, m - 1, 1)), new Date(Date.UTC(y, m, 0))], year: [new Date(Date.UTC(y, 0, 1)), now], all: [new Date(Date.UTC(2000, 0, 1)), now] }[period].map(iso);
  const pilots = await db.rows(`WITH v AS (SELECT pilot_id AS pid, duration_minutes AS m, 1 AS pilot FROM flight_logs WHERE status='Validado' AND flight_date BETWEEN ?1 AND ?2
      UNION ALL SELECT copilot_id, duration_minutes, 0 FROM flight_logs WHERE status='Validado' AND copilot_id IS NOT NULL AND flight_date BETWEEN ?1 AND ?2)
    SELECT p.id, p.badge, p.name, p.callsign, p.department, p.rank_id, r.name AS rank_name, pr.avatar_file_id, round(sum(v.m)/60.0, 2) AS hours, count(*) AS flights, sum(v.pilot) AS piloted,
      (SELECT count(DISTINCT o.id) FROM operations o LEFT JOIN operation_personnel op ON op.operation_id=o.id WHERE (op.personnel_id=p.id OR o.responsible_id=p.id) AND date(o.starts_at) BETWEEN ?1 AND ?2 AND o.status='Finalizada') AS operations
    FROM v JOIN personnel p ON p.id=v.pid JOIN ranks r ON r.id=p.rank_id LEFT JOIN users u ON u.personnel_id=p.id LEFT JOIN profiles pr ON pr.user_id=u.id
    WHERE p.status<>'Baja' GROUP BY p.id ORDER BY hours DESC, flights DESC, p.badge LIMIT 50`, [from, to]);
  const deps = new Map();
  for (const p of pilots) { const k = p.department || 'Sin departamento', x = deps.get(k) ?? { name: k, hours: 0, flights: 0, members: 0 }; x.hours += p.hours; x.flights += p.flights; x.members++; deps.set(k, x); }
  const pending = (await db.one(`SELECT count(*) AS n FROM flight_logs WHERE status='Pendiente' AND flight_date BETWEEN ?1 AND ?2`, [from, to])).n;
  return { period, from, to, pilots, departments: [...deps.values()].map((d) => ({ ...d, hours: Math.round(d.hours * 100) / 100 })).sort((a, b) => b.hours - a.hours), pending };
});
