// Certificaciones, Academia y Disciplina.
import { route } from '../router.mjs';
import { bad, conflict, forbidden, notFound, stale } from '../http.mjs';
import { t, common, parse } from '../validate.mjs';
import { mustManage, mustNotBeSelf, canManage } from '../permissions.mjs';
import { lockRow } from './air.mjs';
import { getTarget, event } from './personnel.mjs';

/* ---------- Certificaciones ---------- */
const certSchema = { code: t.match(/^[A-Z0-9-]{2,24}$/, 'Usa letras, números y guiones.', { req: true, map: (s) => s.toUpperCase() }), name: t.text(100, { req: true, min: 3 }), category: t.text(40, { req: true }), description: t.text(1000), min_rank_id: t.int(1, 7, { req: true }), validity_days: t.int(1, 3650), requires_armament: t.bool(), active: t.bool() };
const CC = Object.keys(certSchema);
route('GET', '/certifications', { perm: ['certifications', 'view'] }, async ({ db }) => ({
  catalog: await db.rows(`SELECT c.*, r.name AS min_rank, (SELECT count(*) FROM personnel_certifications pc WHERE pc.certification_id=c.id AND pc.status='Vigente' AND (pc.expires_on IS NULL OR pc.expires_on>=current_date)) AS holders FROM certifications c JOIN ranks r ON r.id=c.min_rank_id ORDER BY c.category, c.code`),
  assignments: await db.rows(`SELECT pc.*, pc.status AS raw_status, CASE WHEN pc.status='Vigente' AND pc.expires_on < current_date THEN 'Vencida' ELSE pc.status END AS status, CAST(julianday(pc.expires_on) - julianday(current_date) AS integer) AS days_left,
      p.name AS member, p.badge, c.code, c.name AS certification, i.name AS instructor
    FROM personnel_certifications pc JOIN personnel p ON p.id=pc.personnel_id JOIN certifications c ON c.id=pc.certification_id LEFT JOIN personnel i ON i.id=pc.instructor_id ORDER BY pc.created_at DESC LIMIT 2000`),
}));
route('POST', '/certifications', { perm: ['certifications', 'approve'] }, async (ctx) => {
  const d = parse(ctx.body, certSchema);
  const c = await ctx.db.one(`INSERT INTO certifications (${CC}) VALUES (${CC.map((_, i) => `?${i + 1}`)}) RETURNING id`, CC.map((k) => d[k]));
  ctx.audit('CERTIFICACION_CREADA', 'certifications', c.id, `Certificación ${d.code} añadida al catálogo`);
  return c;
});
route('PUT', '/certifications/:id', { perm: ['certifications', 'approve'] }, async (ctx) => {
  const d = parse(ctx.body, { ...certSchema, version: common.version() });
  const c = await lockRow(ctx.db, 'certifications', ctx.params.id, d.version);
  await ctx.db.query(`UPDATE certifications SET ${CC.map((k, i) => `${k}=?${i + 2}`)} WHERE id=?1`, [c.id, ...CC.map((k) => d[k])]);
  ctx.audit('CERTIFICACION_EDITADA', 'certifications', c.id, `Certificación ${d.code} actualizada`);
});
route('DELETE', '/certifications/:id', { perm: ['certifications', 'delete'] }, async (ctx) => {
  const c = await lockRow(ctx.db, 'certifications', ctx.params.id);
  await ctx.db.query('DELETE FROM certifications WHERE id=?1', [c.id]);
  ctx.audit('CERTIFICACION_ELIMINADA', 'certifications', c.id, `Certificación ${c.code} eliminada del catálogo`);
});

async function checkCert(ctx, personnelId, certId) {
  const p = await getTarget(ctx.db, personnelId);
  mustNotBeSelf(ctx.user, p.id, 'certificarte');
  if (p.status === 'Baja') throw conflict('El miembro está de baja.');
  const c = await ctx.db.one('SELECT c.*, r.name AS min_rank FROM certifications c JOIN ranks r ON r.id=c.min_rank_id WHERE c.id=?1', [certId]);
  if (!c) throw notFound('La certificación ya no existe.');
  if (c.requires_armament && !(await ctx.db.one('SELECT 1 FROM armament_authorizations WHERE active'))) throw conflict('El artillado está SUSPENDIDO — PENDIENTE DE AUTORIZACIÓN OFICIAL. No se puede conceder esta habilitación.');
  if (p.rank_id < c.min_rank_id) throw conflict(`${c.code} requiere el rango ${c.min_rank} o superior.`);
  return { p, c };
}
route('POST', '/certifications/assign', { perm: ['certifications', 'create'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, { personnel_id: t.uuid({ req: true }), certification_id: t.uuid({ req: true }), score: t.int(0, 100), evaluation: t.text(2000), issued_on: t.date({ req: true }), expires_on: t.date() });
  const { p, c } = await checkCert(ctx, d.personnel_id, d.certification_id);
  if (!c.active) throw conflict('La certificación está retirada del catálogo.');
  if (d.expires_on && d.expires_on < d.issued_on) throw bad('Revisa los campos marcados.', { expires_on: 'Debe ser posterior a la emisión.' });
  // Una renovación cierra la certificación vencida anterior y conserva su historial.
  await db.query(`UPDATE personnel_certifications SET status='Revocada', evaluation=trim(evaluation || ' [Sustituida por renovación]') WHERE personnel_id=?1 AND certification_id=?2 AND status='Vigente' AND expires_on<current_date`, [p.id, c.id]);
  const r = await db.one(`INSERT INTO personnel_certifications (personnel_id,certification_id,instructor_id,score,evaluation,issued_on,expires_on)
    VALUES (?1,?2,?3,?4,?5,?6,coalesce(?7, date(?6, '+' || ?8 || ' days'))) RETURNING id, expires_on`, [p.id, c.id, user.personnel_id, d.score, d.evaluation, d.issued_on, d.expires_on, c.validity_days]);
  await event(ctx, p.id, 'Certificación', `${c.code} concedida`);
  ctx.audit('CERTIFICACION_CONCEDIDA', 'certifications', r.id, `${c.code} concedida a [${p.badge}] ${p.name}`, { expires_on: r.expires_on });
  ctx.notifyPersonnel(p.id, 'Nueva certificación', c.name, '#/perfil');
  return r;
});
route('POST', '/certifications/assignments/:id/status', { perm: ['certifications', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { status: t.oneOf(['Vigente', 'Suspendida', 'Revocada'], { req: true }), reason: t.text(500, { req: true, min: 5 }), version: common.version() });
  const a = await lockRow(ctx.db, 'personnel_certifications', ctx.params.id, d.version);
  if (a.status === 'Revocada') throw conflict('Una certificación revocada no se puede reactivar: concede una nueva.');
  let x;
  if (d.status === 'Vigente') x = await checkCert(ctx, a.personnel_id, a.certification_id);
  else { const p = await getTarget(ctx.db, a.personnel_id); mustNotBeSelf(ctx.user, p.id, 'modificarte certificaciones'); x = { p, c: await ctx.db.one('SELECT code, name FROM certifications WHERE id=?1', [a.certification_id]) }; }
  await ctx.db.query('UPDATE personnel_certifications SET status=?2 WHERE id=?1', [a.id, d.status]);
  await event(ctx, x.p.id, 'Certificación', `${x.c.code}: ${d.status}. ${d.reason}`);
  ctx.audit('CERTIFICACION_ESTADO', 'certifications', a.id, `${x.c.code} de [${x.p.badge}] ${x.p.name}: ${d.status}`, { reason: d.reason });
  ctx.notifyPersonnel(x.p.id, `Certificación ${x.c.code}: ${d.status.toLowerCase()}`, d.reason, '#/perfil');
});

/* ---------- Academia ---------- */
const courseSchema = { code: certSchema.code, name: t.text(120, { req: true, min: 3 }), phase: t.text(40), description: t.text(2000), pass_score: t.int(1, 100, { req: true }), active: t.bool() };
const KC = Object.keys(courseSchema);
route('GET', '/academy', { perm: ['academy', 'view'] }, async ({ db }) => ({
  courses: await db.rows(`SELECT c.*, count(r.id) AS students, count(r.id) FILTER (WHERE r.status='Aprobado') AS passed FROM academy_courses c LEFT JOIN academy_records r ON r.course_id=c.id GROUP BY c.id ORDER BY c.code`),
  records: await db.rows(`SELECT r.*, c.code, c.name AS course, c.pass_score, p.name AS student, p.badge, p.rank_id, i.name AS instructor,
      (SELECT coalesce(json_group_array(json_object('date',e.evaluated_on,'score',e.score,'passed',e.passed,'notes',e.notes,'evaluator',ep.name) ORDER BY e.created_at DESC),'[]') FROM academy_evaluations e LEFT JOIN personnel ep ON ep.id=e.evaluator_id WHERE e.record_id=r.id) AS evaluations
    FROM academy_records r JOIN academy_courses c ON c.id=r.course_id JOIN personnel p ON p.id=r.student_id LEFT JOIN personnel i ON i.id=r.instructor_id ORDER BY r.updated_at DESC LIMIT 2000`),
  progress: await db.rows(`SELECT p.id, p.badge, p.name, p.rank_id, count(r.id) AS enrolled, count(r.id) FILTER (WHERE r.status='Aprobado' AND c.active) AS passed, (SELECT count(*) FROM academy_courses WHERE active) AS total
    FROM personnel p JOIN academy_records r ON r.student_id=p.id JOIN academy_courses c ON c.id=r.course_id WHERE p.status<>'Baja' GROUP BY p.id ORDER BY passed DESC, p.badge`),
}));
route('POST', '/academy/courses', { perm: ['academy', 'approve'] }, async (ctx) => {
  const d = parse(ctx.body, courseSchema);
  const c = await ctx.db.one(`INSERT INTO academy_courses (${KC}) VALUES (${KC.map((_, i) => `?${i + 1}`)}) RETURNING id`, KC.map((k) => d[k]));
  ctx.audit('CURSO_CREADO', 'academy', c.id, `Curso ${d.code} creado`); return c;
});
route('PUT', '/academy/courses/:id', { perm: ['academy', 'approve'] }, async (ctx) => {
  const d = parse(ctx.body, { ...courseSchema, version: common.version() });
  const c = await lockRow(ctx.db, 'academy_courses', ctx.params.id, d.version);
  await ctx.db.query(`UPDATE academy_courses SET ${KC.map((k, i) => `${k}=?${i + 2}`)} WHERE id=?1`, [c.id, ...KC.map((k) => d[k])]);
  ctx.audit('CURSO_EDITADO', 'academy', c.id, `Curso ${d.code} actualizado`);
});
route('DELETE', '/academy/courses/:id', { perm: ['academy', 'delete'] }, async (ctx) => {
  const c = await lockRow(ctx.db, 'academy_courses', ctx.params.id);
  await ctx.db.query('DELETE FROM academy_courses WHERE id=?1', [c.id]);
  ctx.audit('CURSO_ELIMINADO', 'academy', c.id, `Curso ${c.code} eliminado`);
});
route('POST', '/academy/enroll', { perm: ['academy', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, { course_id: t.uuid({ req: true }), student_id: t.uuid({ req: true }), instructor_id: t.uuid(), notes: t.text(2000) });
  const p = await getTarget(ctx.db, d.student_id);
  if (p.status === 'Baja') throw conflict('El miembro está de baja.');
  const c = await ctx.db.one('SELECT code, name, active FROM academy_courses WHERE id=?1', [d.course_id]);
  if (!c?.active) throw conflict('El curso no está activo.');
  const r = await ctx.db.one('INSERT INTO academy_records (course_id,student_id,instructor_id,notes) VALUES (?1,?2,?3,?4) RETURNING id', [d.course_id, d.student_id, d.instructor_id, d.notes]);
  ctx.audit('MATRICULA', 'academy', r.id, `[${p.badge}] ${p.name} matriculado en ${c.code}`);
  ctx.notifyPersonnel([d.student_id], `Matriculado en ${c.code}`, c.name, '#/academia');
  ctx.notifyPersonnel([d.instructor_id], `Alumno asignado en ${c.code}`, p.name, '#/academia');
  return r;
});
async function record(ctx, version) {
  const r = await lockRow(ctx.db, 'academy_records', ctx.params.id, version);
  mustNotBeSelf(ctx.user, r.student_id, 'evaluarte');
  return Object.assign(r, await ctx.db.one('SELECT c.code, c.pass_score, p.name AS student, p.badge FROM academy_courses c, personnel p WHERE c.id=?1 AND p.id=?2', [r.course_id, r.student_id]));
}
// Aprobar un curso nunca cambia el rango: los ascensos son siempre una decisión manual de la jefatura.
route('POST', '/academy/records/:id/evaluate', { perm: ['academy', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { score: t.int(0, 100, { req: true }), evaluated_on: t.date({ req: true }), notes: t.text(2000), version: common.version() });
  const r = await record(ctx, d.version);
  if (r.status === 'Abandonado') throw conflict('El alumno abandonó el curso. Reactiva la matrícula para evaluarlo.');
  const passed = d.score >= r.pass_score;
  await ctx.db.query('INSERT INTO academy_evaluations (record_id,evaluated_on,score,passed,notes,evaluator_id) VALUES (?1,?2,?3,?4,?5,?6)', [r.id, d.evaluated_on, d.score, passed, d.notes, ctx.user.personnel_id]);
  await ctx.db.query('UPDATE academy_records SET status=?2 WHERE id=?1', [r.id, passed ? 'Aprobado' : 'Suspenso']);
  await event(ctx, r.student_id, 'Academia', `${r.code}: ${d.score}/100, ${passed ? 'aprobado' : 'suspenso'}`);
  ctx.audit('EVALUACION', 'academy', r.id, `${r.code} de [${r.badge}] ${r.student}: ${d.score}/100 (${passed ? 'aprobado' : 'suspenso'})`);
  ctx.notifyPersonnel(r.student_id, `Evaluación de ${r.code}`, `${d.score}/100: ${passed ? 'aprobado' : 'suspenso'}`, '#/academia');
  return { passed };
});
route('PUT', '/academy/records/:id', { perm: ['academy', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { status: t.oneOf(['En curso', 'Abandonado'], { req: true }), instructor_id: t.uuid(), notes: t.text(2000), version: common.version() });
  const r = await record(ctx, d.version);
  await ctx.db.query('UPDATE academy_records SET status=?2, instructor_id=?3, notes=?4 WHERE id=?1', [r.id, d.status, d.instructor_id, d.notes]);
  ctx.audit('MATRICULA_EDITADA', 'academy', r.id, `${r.code} de [${r.badge}] ${r.student}: ${d.status}`);
});

/* ---------- Disciplina (acceso restringido) ---------- */
const DISC = `SELECT d.*, p.name AS member, p.badge, p.rank_id, r.name AS rank_name, coalesce(ip.name,iu.username) AS issuer, coalesce(sp.name,su.username) AS resolver,
   (SELECT count(*) FROM files WHERE entity_type='discipline' AND entity_id=d.id AND deleted_at IS NULL) AS file_count
  FROM discipline_records d JOIN personnel p ON p.id=d.personnel_id JOIN ranks r ON r.id=p.rank_id LEFT JOIN users iu ON iu.id=d.issued_by LEFT JOIN personnel ip ON ip.id=iu.personnel_id LEFT JOIN users su ON su.id=d.resolved_by LEFT JOIN personnel sp ON sp.id=su.personnel_id`;
// Nadie ve expedientes propios ni de rangos iguales o superiores (la jefatura suprema ve todos salvo los suyos).
export const seesCase = (user, d) => user.is_founder || (d.personnel_id !== user.personnel_id && (user.rank_id === 7 || d.rank_id < user.rank_id));
route('GET', '/discipline', { perm: ['discipline', 'view'] }, async ({ db, user }) => (await db.rows(`${DISC} ORDER BY d.occurred_on DESC, d.created_at DESC LIMIT 1000`)).filter((d) => seesCase(user, d)).map((d) => ({ ...d, manageable: canManage(user, { id: d.personnel_id, rank_id: d.rank_id }) })));
route('GET', '/discipline/:id', { perm: ['discipline', 'view'] }, async (ctx) => {
  const d = await ctx.db.one(`${DISC} WHERE d.id=?1`, [ctx.params.id]);
  if (!d || !seesCase(ctx.user, d)) throw notFound('No se ha encontrado el expediente.');
  d.files = await ctx.db.rows(`SELECT id, filename, mime, size, created_at FROM files WHERE entity_type='discipline' AND entity_id=?1 AND deleted_at IS NULL ORDER BY created_at DESC`, [d.id]);
  return d;
});
const discSchema = { kind: t.oneOf(['Advertencia', 'Sanción', 'Incidencia', 'Investigación'], { req: true }), severity: t.oneOf(['Leve', 'Moderada', 'Grave', 'Muy grave'], { req: true }), occurred_on: t.date({ req: true }), facts: t.text(5000, { req: true, min: 10 }), measure: t.text(1000) };
route('POST', '/discipline', { perm: ['discipline', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, { ...discSchema, personnel_id: t.uuid({ req: true }) });
  const p = await getTarget(ctx.db, d.personnel_id);
  mustManage(ctx.user, p);
  const r = await ctx.db.one('INSERT INTO discipline_records (personnel_id,kind,severity,occurred_on,facts,measure,status,issued_by,code) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) RETURNING id, code', [p.id, d.kind, d.severity, d.occurred_on, d.facts, d.measure, d.kind === 'Investigación' ? 'En investigación' : 'Abierto', ctx.user.id, await ctx.db.code('discipline', 'EXP-', 4)]);
  ctx.audit('EXPEDIENTE_ABIERTO', 'discipline', r.id, `Expediente ${r.code} abierto (${d.kind})`, { personnel_id: p.id });
  if (['Advertencia', 'Sanción'].includes(d.kind)) ctx.notifyPersonnel(p.id, `${d.kind} registrada`, `Expediente ${r.code}. Contacta con tu superior para más información.`);
  return r;
});
route('PUT', '/discipline/:id', { perm: ['discipline', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { ...discSchema, status: t.oneOf(['Abierto', 'En investigación', 'Resuelto', 'Anulado'], { req: true }), resolution: t.text(5000), version: common.version() });
  const r = await lockRow(ctx.db, 'discipline_records', ctx.params.id);
  mustManage(ctx.user, await getTarget(ctx.db, r.personnel_id));
  if (r.version !== d.version) throw stale();
  const closed = ['Resuelto', 'Anulado'];
  if (closed.includes(r.status)) throw conflict('El expediente está cerrado y no admite cambios.');
  if (closed.includes(d.status)) {
    if (d.resolution.length < 5) throw bad('Revisa los campos marcados.', { resolution: 'Redacta la resolución para cerrar el expediente.' });
  }
  await ctx.db.query(`UPDATE discipline_records SET kind=?2,severity=?3,occurred_on=?4,facts=?5,measure=?6,status=?7,resolution=?8, resolved_at=CASE WHEN ?9 THEN now() END, resolved_by=CASE WHEN ?9 THEN ?10 END WHERE id=?1`,
    [r.id, d.kind, d.severity, d.occurred_on, d.facts, d.measure, d.status, d.resolution, closed.includes(d.status), ctx.user.id]);
  ctx.audit('EXPEDIENTE_EDITADO', 'discipline', r.id, `Expediente ${r.code}: ${r.status === d.status ? 'actualizado' : `${r.status} → ${d.status}`}`);
  if (d.status === 'Resuelto') ctx.notifyPersonnel(r.personnel_id, `Expediente ${r.code} resuelto`, 'Contacta con tu superior para conocer la resolución.');
});
route('DELETE', '/discipline/:id', { perm: ['discipline', 'delete'] }, async (ctx) => {
  const r = await lockRow(ctx.db, 'discipline_records', ctx.params.id);
  mustManage(ctx.user, await getTarget(ctx.db, r.personnel_id));
  await ctx.db.query('DELETE FROM discipline_records WHERE id=?1', [r.id]);
  await ctx.db.query(`UPDATE files SET deleted_at=now() WHERE entity_type='discipline' AND entity_id=?1 AND deleted_at IS NULL`, [r.id]);
  ctx.audit('EXPEDIENTE_ELIMINADO', 'discipline', r.id, `Expediente ${r.code} eliminado`, { kind: r.kind, personnel_id: r.personnel_id });
});
