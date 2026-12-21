// Documentación, archivos, anuncios, calendario y notificaciones.
import { randomUUID } from 'node:crypto';
import { route } from '../router.mjs';
import { HttpError, bad, conflict, forbidden, notFound } from '../http.mjs';
import { t, common, parse, isUuid } from '../validate.mjs';
import { can, must, mustManage } from '../permissions.mjs';
import { sha256 } from '../security.mjs';
import { store } from '../blobs.mjs';
import { lockRow } from './air.mjs';
import { getTarget } from './personnel.mjs';
import { seesCase } from './training.mjs';

/* ---------- Documentación ---------- */
const docSchema = {
  code: t.match(/^[A-Z0-9-]{2,24}$/, 'Usa letras, números y guiones.', { req: true, map: (s) => s.toUpperCase() }), title: t.text(160, { req: true, min: 3 }),
  category: t.oneOf(['Manual', 'Procedimiento', 'Normativa', 'Formulario', 'Informe', 'Autorización'], { req: true }), edition: t.text(20, { def: '1.0' }), min_rank_id: t.int(1, 7, { req: true }),
  summary: t.text(500), body: t.text(60000), status: t.oneOf(['Vigente', 'Archivado'], { req: true }), pinned: t.bool(),
};
const DC = Object.keys(docSchema);
const armed = (db, id) => db.one("SELECT 1 FROM armament_authorizations WHERE active=1 AND document_id=?1 AND starts_at<=now() AND expires_at>now() LIMIT 1", [id]);
route('GET', '/documents', { perm: ['documents', 'view'] }, ({ db, user }) => db.rows(
  `SELECT d.*, r.name AS min_rank, coalesce(p.name,u.username) AS author,
     (SELECT coalesce(json_group_array(json_object('id',f.id,'filename',f.filename,'mime',f.mime,'size',f.size) ORDER BY f.created_at),'[]') FROM files f WHERE f.entity_type='document' AND f.entity_id=d.id AND f.deleted_at IS NULL) AS files
   FROM documents d JOIN ranks r ON r.id=d.min_rank_id LEFT JOIN users u ON u.id=d.author_id LEFT JOIN personnel p ON p.id=u.personnel_id WHERE d.min_rank_id<=?1 ORDER BY d.pinned DESC, d.code`, [user.rank_id]));
function docRank(user, d) { if (d.min_rank_id > user.rank_id) throw bad('Revisa los campos marcados.', { min_rank_id: 'No puedes fijar un rango mínimo superior al tuyo.' }); }
async function visibleDoc(ctx, id, version) {
  const d = await lockRow(ctx.db, 'documents', id, version);
  if (d.min_rank_id > ctx.user.rank_id) throw notFound();
  return d;
}
route('POST', '/documents', { perm: ['documents', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, docSchema); docRank(ctx.user, d);
  const r = await ctx.db.one(`INSERT INTO documents (${DC}, author_id) VALUES (${DC.map((_, i) => `?${i + 1}`)}, ?${DC.length + 1}) RETURNING id`, [...DC.map((k) => d[k]), ctx.user.id]);
  ctx.audit('DOCUMENTO_CREADO', 'documents', r.id, `${d.code} · ${d.title}`);
  return r;
});
route('PUT', '/documents/:id', { perm: ['documents', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { ...docSchema, version: common.version() }); docRank(ctx.user, d);
  const b = await visibleDoc(ctx, ctx.params.id, d.version);
  const systemSop = ['SOP-005','SOP-006','SOP-007','SOP-008','SOP-009'].includes(b.code);
  if (systemSop && (d.code !== b.code || d.status !== 'Vigente' || d.min_rank_id !== 1)) throw conflict('Los SOP oficiales de la reforma no se pueden renombrar, archivar ni restringir por rango. Edita su contenido conservando esos datos.');
  if ((d.status === 'Archivado' || d.category !== 'Autorización') && await armed(ctx.db, b.id)) throw conflict('Este documento sustenta la autorización de artillado en vigor. Suspende primero el artillado.');
  await ctx.db.query(`UPDATE documents SET ${DC.map((k, i) => `${k}=?${i + 2}`)} WHERE id=?1`, [b.id, ...DC.map((k) => d[k])]);
  ctx.audit('DOCUMENTO_EDITADO', 'documents', b.id, `${d.code} · ${d.title}${b.edition !== d.edition ? ` (edición ${b.edition} → ${d.edition})` : ''}`);
});
route('DELETE', '/documents/:id', { perm: ['documents', 'delete'] }, async (ctx) => {
  const b = await visibleDoc(ctx, ctx.params.id);
  if (['SOP-005','SOP-006','SOP-007','SOP-008','SOP-009'].includes(b.code)) throw conflict('Los SOP oficiales de la reforma no se pueden eliminar. Puedes editar su contenido manteniendo el código documental.');
  await ctx.db.query('DELETE FROM documents WHERE id=?1', [b.id]);
  await ctx.db.query(`UPDATE files SET deleted_at=now() WHERE entity_type='document' AND entity_id=?1 AND deleted_at IS NULL`, [b.id]);
  ctx.audit('DOCUMENTO_ELIMINADO', 'documents', b.id, `${b.code} eliminado`);
});

/* ---------- Archivos privados  ---------- */
export const MAX_FILE = 10 * 1024 * 1024;
const starts = (b, ...bytes) => bytes.every((x, i) => b[i] === x);
const isText = (b) => { if (b.includes(0)) return false; try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true; } catch { return false; } };
const zip = (b) => starts(b, 0x50, 0x4b, 3, 4), ole = (b) => starts(b, 0xd0, 0xcf, 0x11, 0xe0);
const OOX = 'application/vnd.openxmlformats-officedocument.';
const TYPES = {   // extensión: [tipo, comprobación de la firma real del archivo, se puede mostrar en el navegador]
  pdf: ['application/pdf', (b) => starts(b, 0x25, 0x50, 0x44, 0x46), true], png: ['image/png', (b) => starts(b, 0x89, 0x50, 0x4e, 0x47), true],
  jpg: ['image/jpeg', (b) => starts(b, 0xff, 0xd8, 0xff), true], jpeg: ['image/jpeg', (b) => starts(b, 0xff, 0xd8, 0xff), true], gif: ['image/gif', (b) => starts(b, 0x47, 0x49, 0x46, 0x38), true],
  webp: ['image/webp', (b) => starts(b, 0x52, 0x49, 0x46, 0x46) && b.subarray(8, 12).toString() === 'WEBP', true],
  txt: ['text/plain; charset=utf-8', isText], csv: ['text/csv; charset=utf-8', isText], docx: [`${OOX}wordprocessingml.document`, zip], xlsx: [`${OOX}spreadsheetml.sheet`, zip], pptx: [`${OOX}presentationml.presentation`, zip],
  odt: ['application/vnd.oasis.opendocument.text', zip], zip: ['application/zip', zip], doc: ['application/msword', ole], xls: ['application/vnd.ms-excel', ole],
};
const MODULE = { document: 'documents', fleet: 'fleet', operation: 'operations', discipline: 'discipline', personnel: 'personnel' };
const TABLE = { document: 'documents', fleet: 'fleet', operation: 'operations' };

/** Autoriza el acceso a los adjuntos según el registro al que pertenecen. */
async function authorizeFile(ctx, type, entityId, action) {
  const { db, user } = ctx;
  if (type === 'profile') {
    if (action !== 'view' && entityId !== user.id) throw forbidden('Solo puedes cambiar tu propia fotografía.');
    return;
  }
  if (!MODULE[type]) throw notFound();
  must(user, MODULE[type], type === 'personnel' ? 'edit' : action);
  if (action !== 'view' && user.personnel_status === 'Suspendido') throw forbidden('Tu ficha está suspendida: solo puedes consultar información.');
  if (type === 'personnel') { mustManage(user, await getTarget(db, entityId)); return; }
  if (type === 'discipline') {
    const d = await db.one('SELECT d.personnel_id, d.status, p.rank_id, p.id FROM discipline_records d JOIN personnel p ON p.id=d.personnel_id WHERE d.id=?1', [entityId]);
    if (!d || !seesCase(user, d)) throw notFound();
    if (action !== 'view') { mustManage(user, d); if (['Resuelto', 'Anulado'].includes(d.status)) throw conflict('El expediente está cerrado y no admite cambios.'); }
    return;
  }
  const e = await db.one(`SELECT * FROM ${TABLE[type]} WHERE id=?1`, [entityId]);
  if (!e || (type === 'document' && e.min_rank_id > user.rank_id)) throw notFound();
}

route('POST', '/files/:type/:entity', { raw: true, tx: false }, async (ctx) => {
  const { db, user, req, params: { type, entity } } = ctx;
  if (!isUuid(entity)) throw notFound();
  await authorizeFile(ctx, type, entity, 'edit');
  if (Number(req.headers.get('content-length') || 0) > MAX_FILE) throw new HttpError(413, 'El archivo supera el máximo de 10 MB.');
  const data = Buffer.from(ctx.raw);
  if (!data.length) throw bad('El archivo está vacío.');
  if (data.length > MAX_FILE) throw new HttpError(413, 'El archivo supera el máximo de 10 MB.');
  let name; try { name = decodeURIComponent(req.headers.get('x-file-name') || ''); } catch { name = ''; }
  name = name.replace(/[\u0000-\u001f\\/:*?"<>|]/g, '_').trim().slice(-140);
  const spec = TYPES[name.split('.').pop()?.toLowerCase()];
  if (!spec) throw bad(`Tipo de archivo no admitido. Admitidos: ${Object.keys(TYPES).join(', ')}.`);
  if (!spec[1](data)) throw bad('El contenido del archivo no corresponde a su extensión.');
  const cover = type === 'fleet' && req.headers.get('x-cover') === '1';   // foto de portada de la aeronave
  if ((type === 'profile' || cover) && !spec[0].startsWith('image/')) throw bad('La fotografía debe ser una imagen.');
  const blobs = store(ctx.context, 'files'), key = `${type}/${entity}/${randomUUID()}`, hash = sha256(data);
  await blobs.set(key, ctx.raw);
  try {
    return await db.tx(async () => {
      const f = await db.one('INSERT INTO files (blob_key,filename,mime,size,sha256,entity_type,entity_id,uploaded_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8) RETURNING id, filename, mime, size', [key, name, spec[0], data.length, hash, type, entity, user.id]);
      if (type === 'profile') {
        await db.query(`UPDATE files SET deleted_at=now() WHERE entity_type='profile' AND entity_id=?1 AND id<>?2 AND deleted_at IS NULL`, [user.id, f.id]);
        await db.query('UPDATE profiles SET avatar_file_id=?2 WHERE user_id=?1', [user.id, f.id]);
      }
      if (cover) {
        const old = await db.one('SELECT photo_file_id FROM fleet WHERE id=?1', [entity]);
        if (old?.photo_file_id) await db.query('UPDATE files SET deleted_at=now() WHERE id=?1', [old.photo_file_id]);
        await db.query('UPDATE fleet SET photo_file_id=?2 WHERE id=?1', [entity, f.id]);
      }
      ctx.audit('ARCHIVO_SUBIDO', MODULE[type] ?? 'accounts', entity, `Archivo «${name}» adjuntado`, { file_id: f.id, sha256: hash });
      await ctx.flush();
      return f;
    });
  } catch (e) { await blobs.delete(key).catch(() => {}); throw e; }
});

route('GET', '/files/:id', {}, async (ctx) => {
  const f = await ctx.db.one('SELECT * FROM files WHERE id=?1 AND deleted_at IS NULL', [ctx.params.id]);
  if (!f) throw notFound('El archivo ya no existe.');
  await authorizeFile(ctx, f.entity_type, f.entity_id, 'view');
  const data = await store(ctx.context, 'files').get(f.blob_key);
  if (!data) throw notFound('El contenido del archivo no está disponible en el almacenamiento.');
  return fileResponse(f, data, ctx.query.download !== '1' && Object.values(TYPES).some((x) => x[0] === f.mime && x[2]));
});
export const fileResponse = (f, data, inline = false) => new Response(data, { headers: {
  'content-type': f.mime, 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
  'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', ...(f.mime === 'application/pdf' ? {} : { 'content-security-policy': "default-src 'none'; sandbox" }) } });

// El borrado es diferido: el contenido se conserva 30 días por si hay que restaurar una copia.
route('DELETE', '/files/:id', {}, async (ctx) => {
  const f = await ctx.db.one('SELECT * FROM files WHERE id=?1 AND deleted_at IS NULL', [ctx.params.id]);
  if (!f) throw notFound('El archivo ya no existe.');
  await authorizeFile(ctx, f.entity_type, f.entity_id, 'edit');
  if (f.entity_type === 'document' && await armed(ctx.db, f.entity_id)) throw conflict('Este archivo sustenta la autorización de artillado en vigor. Suspende primero el artillado.');
  await ctx.db.query('UPDATE files SET deleted_at=now() WHERE id=?1', [f.id]);
  await ctx.db.query('UPDATE profiles SET avatar_file_id=NULL WHERE avatar_file_id=?1', [f.id]);
  await ctx.db.query('UPDATE fleet SET photo_file_id=NULL WHERE photo_file_id=?1', [f.id]);
  ctx.audit('ARCHIVO_ELIMINADO', MODULE[f.entity_type] ?? 'accounts', f.entity_id, `Archivo «${f.filename}» eliminado`, { file_id: f.id });
});

/* ---------- Anuncios ---------- */
const annSchema = { title: t.text(140, { req: true, min: 3 }), body: t.text(10000, { req: true }), priority: t.oneOf(['Normal', 'Importante', 'Urgente'], { req: true }), pinned: t.bool(), status: t.oneOf(['Publicado', 'Archivado'], { def: 'Publicado' }) };
const AC = Object.keys(annSchema);
route('GET', '/announcements', { perm: ['announcements', 'view'] }, ({ db, user }) => db.rows(
  `SELECT a.*, coalesce(p.name,u.username) AS author, r.name AS author_rank, (SELECT count(*) FROM announcement_reads x WHERE x.announcement_id=a.id) AS reads, EXISTS(SELECT 1 FROM announcement_reads x WHERE x.announcement_id=a.id AND x.user_id=?1) AS read
   FROM announcements a LEFT JOIN users u ON u.id=a.author_id LEFT JOIN personnel p ON p.id=u.personnel_id LEFT JOIN ranks r ON r.id=p.rank_id ORDER BY a.pinned DESC, a.created_at DESC LIMIT 500`, [user.id]));
route('POST', '/announcements', { perm: ['announcements', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, annSchema);
  const a = await ctx.db.one(`INSERT INTO announcements (${AC}, author_id) VALUES (${AC.map((_, i) => `?${i + 1}`)}, ?${AC.length + 1}) RETURNING id`, [...AC.map((k) => d[k]), ctx.user.id]);
  await ctx.db.query('INSERT INTO announcement_reads (announcement_id,user_id) VALUES (?1,?2)', [a.id, ctx.user.id]);
  ctx.audit('ANUNCIO_PUBLICADO', 'announcements', a.id, d.title);
  ctx.notifyAll(`${d.priority === 'Normal' ? 'Nuevo anuncio' : `Anuncio ${d.priority.toLowerCase()}`}: ${d.title}`, d.body.slice(0, 160), '#/anuncios');
  return a;
});
route('PUT', '/announcements/:id', { perm: ['announcements', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { ...annSchema, version: common.version() });
  const a = await lockRow(ctx.db, 'announcements', ctx.params.id, d.version);
  await ctx.db.query(`UPDATE announcements SET ${AC.map((k, i) => `${k}=?${i + 2}`)} WHERE id=?1`, [a.id, ...AC.map((k) => d[k])]);
  ctx.audit(d.status !== a.status ? `ANUNCIO_${d.status.toUpperCase()}` : 'ANUNCIO_EDITADO', 'announcements', a.id, d.title);
});
route('DELETE', '/announcements/:id', { perm: ['announcements', 'delete'] }, async (ctx) => {
  const a = await lockRow(ctx.db, 'announcements', ctx.params.id);
  await ctx.db.query('DELETE FROM announcements WHERE id=?1', [a.id]);
  ctx.audit('ANUNCIO_ELIMINADO', 'announcements', a.id, a.title);
});
route('POST', '/announcements/:id/read', {}, async (ctx) => {
  must(ctx.user, 'announcements');
  await ctx.db.query('INSERT INTO announcement_reads (announcement_id,user_id) SELECT id,?2 FROM announcements WHERE id=?1 ON CONFLICT DO NOTHING', [ctx.params.id, ctx.user.id]);
});

/* ---------- Calendario ---------- */
const evSchema = { title: t.text(140, { req: true, min: 3 }), kind: t.oneOf(['Reunión', 'Formación', 'Operación', 'Evaluación', 'Revisión', 'Evento'], { req: true }), starts_at: t.datetime({ req: true }), ends_at: t.datetime(), location: t.text(120), description: t.text(4000), organizer_id: t.uuid() };
const EC = Object.keys(evSchema);
const checkEv = (d) => { if (d.ends_at && d.ends_at < d.starts_at) throw bad('Revisa los campos marcados.', { ends_at: 'Debe ser posterior al inicio.' }); };
route('GET', '/calendar', { perm: ['calendar', 'view'] }, async ({ db, user, query }) => {
  const q = parse(query, { from: t.datetime({ req: true }), to: t.datetime({ req: true }) });
  const events = await db.rows('SELECT e.*, p.name AS organizer FROM calendar_events e LEFT JOIN personnel p ON p.id=e.organizer_id WHERE e.starts_at >= ?1 AND e.starts_at < ?2 ORDER BY e.starts_at', [q.from, q.to]);
  const ops = can(user, 'operations') ? await db.rows(`SELECT id, code, title, starts_at, ends_at, status FROM operations WHERE starts_at >= ?1 AND starts_at < ?2 AND status<>'Cancelada' ORDER BY starts_at`, [q.from, q.to]) : [];
  return { events, operations: ops };
});
route('POST', '/calendar', { perm: ['calendar', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, evSchema); checkEv(d);
  const e = await ctx.db.one(`INSERT INTO calendar_events (${EC}) VALUES (${EC.map((_, i) => `?${i + 1}`)}) RETURNING id`, EC.map((k) => d[k]));
  ctx.audit('EVENTO_CREADO', 'calendar', e.id, `${d.kind}: ${d.title}`);
  ctx.notifyAll(`${d.kind}: ${d.title}`, d.location ? `Lugar: ${d.location}` : '', '#/calendario');
  return e;
});
route('PUT', '/calendar/:id', { perm: ['calendar', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { ...evSchema, version: common.version() }); checkEv(d);
  const e = await lockRow(ctx.db, 'calendar_events', ctx.params.id, d.version);
  await ctx.db.query(`UPDATE calendar_events SET ${EC.map((k, i) => `${k}=?${i + 2}`)} WHERE id=?1`, [e.id, ...EC.map((k) => d[k])]);
  ctx.audit('EVENTO_EDITADO', 'calendar', e.id, `${d.kind}: ${d.title}`);
});
route('DELETE', '/calendar/:id', { perm: ['calendar', 'delete'] }, async (ctx) => {
  const e = await lockRow(ctx.db, 'calendar_events', ctx.params.id);
  await ctx.db.query('DELETE FROM calendar_events WHERE id=?1', [e.id]);
  ctx.audit('EVENTO_ELIMINADO', 'calendar', e.id, `${e.kind}: ${e.title}`);
});

/* ---------- Notificaciones ---------- */
const MINE = `(n.user_id=?1 OR (n.user_id IS NULL AND n.created_at >= (SELECT created_at FROM users WHERE id=?1)))`;
route('GET', '/notifications', {}, ({ db, user }) => db.rows(
  `SELECT n.id, n.title, n.body, n.link, n.created_at, n.user_id IS NULL AS broadcast, r.user_id IS NOT NULL AS read FROM notifications n LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=?1 WHERE ${MINE} ORDER BY n.created_at DESC LIMIT 100`, [user.id]));
route('POST', '/notifications/read', {}, async ({ db, user, body }) => {
  const d = parse(body, { id: t.uuid() });
  await db.query(`INSERT INTO notification_reads (notification_id,user_id) SELECT n.id,?1 FROM notifications n WHERE ${MINE} AND (?2 IS NULL OR n.id=?2) ON CONFLICT DO NOTHING`, [user.id, d.id]);
});
/** Consulta ligera de sincronización: cambia "rev" cuando cualquier miembro guarda algo. */
route('GET', '/sync', {}, async ({ db, user, context: { app } }) => {
  // Con cada usuario consultando cada 30 s, el recuento se guarda en memoria hasta que alguien modifica algo: así no gasta filas leídas.
  let c = app.cache.get(user.id);
  if (c?.epoch !== app.epoch) {
    c = { epoch: app.epoch, ...(await db.one(
      `SELECT coalesce((SELECT seq FROM audit_logs WHERE module<>'auth' ORDER BY seq DESC LIMIT 1),0) AS rev, (SELECT count(*) FROM notifications n WHERE ${MINE} AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id=n.id AND r.user_id=?1)) AS unread`, [user.id])) };
    app.cache.set(user.id, c);
  }
  return { rev: c.rev, unread: c.unread, rank_id: user.rank_id };
});
