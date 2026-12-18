import { route } from '../router.mjs';
import { bad, conflict, forbidden, notFound, stale } from '../http.mjs';
import { t, common, parse } from '../validate.mjs';
import { departments } from '../session.mjs';
import { can, canManage, must, mustAssignRank, mustManage } from '../permissions.mjs';

const STATUS = ['Activo', 'En licencia', 'Suspendido', 'Inactivo'];
const LIST = `SELECT p.id, p.badge, p.name, p.callsign, p.department, p.rank_id, r.name AS rank_name, p.status, p.joined_at, p.left_at, p.base_hours, p.version,
    h.hours, h.flights, u.id AS user_id, u.username, u.status AS account_status, coalesce(u.is_founder,false) AS is_founder, pr.avatar_file_id,
    (SELECT coalesce(json_group_array(s.code ORDER BY s.code),'[]') FROM personnel_specializations ps JOIN specializations s ON s.id=ps.specialization_id WHERE ps.personnel_id=p.id) AS specializations
  FROM personnel p JOIN ranks r ON r.id=p.rank_id JOIN v_personnel_hours h ON h.personnel_id=p.id
  LEFT JOIN users u ON u.personnel_id=p.id LEFT JOIN profiles pr ON pr.user_id=u.id`;

export async function getTarget(db, id) {
  const p = await db.one(`SELECT p.*, r.name AS rank_name, coalesce((SELECT is_founder FROM users WHERE personnel_id=p.id),false) AS is_founder FROM personnel p JOIN ranks r ON r.id=p.rank_id WHERE p.id=?1`, [id]);
  if (!p) throw notFound('No se ha encontrado al miembro.');
  return p;
}
export const event = (ctx, id, kind, detail) => ctx.db.query('INSERT INTO personnel_events (personnel_id,kind,detail,actor_id) VALUES (?1,?2,?3,?4)', [id, kind, detail, ctx.user.id]);
const rankName = async (db, id) => (await db.one('SELECT name FROM ranks WHERE id=?1', [id])).name;

/** Listas mínimas para los selectores de los formularios. */
route('GET', '/lookups', {}, async ({ db }) => ({
  ranks: await db.rows('SELECT id, name, short FROM ranks ORDER BY id DESC'),
  personnel: await db.rows(`SELECT id, badge, name, callsign, rank_id, status FROM personnel WHERE status<>'Baja' ORDER BY rank_id DESC, badge`),
  fleet: await db.rows('SELECT id, callsign, game_model, real_model, category, status, photo_file_id FROM fleet ORDER BY length(callsign), callsign'),
  certifications: await db.rows('SELECT id, code, name, validity_days, requires_armament, min_rank_id FROM certifications WHERE active ORDER BY code'),
  courses: await db.rows('SELECT id, code, name, pass_score FROM academy_courses WHERE active ORDER BY code'),
  specializations: await db.rows('SELECT id, code, name FROM specializations ORDER BY name'),
  departments: await departments(db),
  armament_enabled: Boolean(await db.one('SELECT 1 FROM armament_authorizations WHERE active')),
}));

route('GET', '/personnel', { perm: ['personnel', 'view'] }, async ({ db, user }) => {
  const rows = await db.rows(`${LIST} ORDER BY p.rank_id DESC, p.badge`);
  return rows.map((p) => ({ ...p, manageable: canManage(user, p) }));
});

route('GET', '/personnel/:id', {}, async ({ db, user, params: { id } }) => {
  const self = id === user.personnel_id;
  if (!self) must(user, 'personnel');
  const p = await db.one(`${LIST} WHERE p.id=?1`, [id]);
  if (!p) throw notFound('No se ha encontrado al miembro.');
  p.manageable = canManage(user, p);
  const full = self || can(user, 'personnel', 'edit');
  if (full) {
    Object.assign(p, await db.one('SELECT notes FROM personnel WHERE id=?1', [id]));
    if (self && !can(user, 'personnel', 'edit')) delete p.notes;
    p.profile = p.user_id ? await db.one('SELECT pr.discord_id, pr.steam_hex, pr.bio, pr.version, u.email, u.last_login_at FROM profiles pr JOIN users u ON u.id=pr.user_id WHERE pr.user_id=?1', [p.user_id]) : null;
  } else p.profile = p.user_id ? await db.one('SELECT bio FROM profiles WHERE user_id=?1', [p.user_id]) : null;
  if (!self && can(user, 'personnel', 'edit')) p.files = await db.rows(`SELECT id, filename, mime, size, created_at FROM files WHERE entity_type='personnel' AND entity_id=?1 AND deleted_at IS NULL ORDER BY created_at DESC`, [id]);
  p.events = await db.rows('SELECT e.kind, e.detail, e.created_at, coalesce(ap.name, au.username) AS actor FROM personnel_events e LEFT JOIN users au ON au.id=e.actor_id LEFT JOIN personnel ap ON ap.id=au.personnel_id WHERE e.personnel_id=?1 ORDER BY e.created_at DESC LIMIT 60', [id]);
  p.flight_list = await db.rows('SELECT l.id, l.code, l.flight_date, l.duration_minutes, l.mission_type, l.status, f.callsign, l.pilot_id=?1 AS as_pilot FROM flight_logs l JOIN fleet f ON f.id=l.fleet_id WHERE l.pilot_id=?1 OR l.copilot_id=?1 ORDER BY l.flight_date DESC, l.departure_time DESC LIMIT 30', [id]);
  p.certification_list = await db.rows(`SELECT pc.id, c.code, c.name, pc.issued_on, pc.expires_on, CASE WHEN pc.status='Vigente' AND pc.expires_on < current_date THEN 'Vencida' ELSE pc.status END AS status FROM personnel_certifications pc JOIN certifications c ON c.id=pc.certification_id WHERE pc.personnel_id=?1 ORDER BY pc.status DESC, c.code`, [id]);
  p.operation_list = await db.rows('SELECT DISTINCT o.id, o.code, o.title, o.type, o.status, o.starts_at FROM operations o LEFT JOIN operation_personnel op ON op.operation_id=o.id WHERE op.personnel_id=?1 OR o.responsible_id=?1 ORDER BY o.starts_at DESC LIMIT 30', [id]);
  p.academy_list = await db.rows('SELECT r.id, c.code, c.name, r.status, (SELECT max(score) FROM academy_evaluations e WHERE e.record_id=r.id) AS best FROM academy_records r JOIN academy_courses c ON c.id=r.course_id WHERE r.student_id=?1 ORDER BY c.code', [id]);
  return p;
});

const base = (depts) => ({ department: t.oneOf(depts), badge: common.callsign({ req: true }), name: t.text(80, { req: true, min: 2 }), callsign: common.callsign(), joined_at: t.date({ req: true }), base_hours: t.num(0, 99999, { def: 0 }), notes: t.text(4000) });

route('POST', '/personnel', { perm: ['personnel', 'create'] }, async (ctx) => {
  const d = parse(ctx.body, { ...base(await departments(ctx.db)), rank_id: t.int(1, 7, { req: true }), status: t.oneOf(STATUS, { req: true }) });
  mustAssignRank(ctx.user, d.rank_id);
  const p = await ctx.db.one('INSERT INTO personnel (badge,name,callsign,joined_at,base_hours,notes,rank_id,status,department) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) RETURNING id',
    [d.badge, d.name, d.callsign, d.joined_at, d.base_hours, d.notes, d.rank_id, d.status, d.department]);
  const rn = await rankName(ctx.db, d.rank_id);
  await event(ctx, p.id, 'Alta', `Alta como ${rn}`);
  ctx.audit('ALTA_PERSONAL', 'personnel', p.id, `Alta de [${d.badge}] ${d.name} como ${rn}`);
  return p;
});

route('PUT', '/personnel/:id', { perm: ['personnel', 'edit'] }, async (ctx) => {
  const { db, user, params: { id } } = ctx;
  const d = parse(ctx.body, { ...base(await departments(db)), status: t.oneOf([...STATUS, 'Baja'], { req: true }), version: common.version() });
  const p = await getTarget(db, id);
  if (id === user.personnel_id) {
    if (user.rank_id !== 7) throw forbidden('No puedes modificar tu propia ficha.');
    if (d.status !== p.status || d.base_hours !== p.base_hours) throw forbidden('No puedes cambiar tu propio estado ni tus horas previas.');
  } else mustManage(user, p);
  if (p.version !== d.version) throw stale();
  if (d.status === 'Baja' && p.status !== 'Baja') throw bad('Para dar de baja utiliza la opción «Dar de baja».');
  await db.query(`UPDATE personnel SET badge=?2,name=?3,callsign=?4,joined_at=?5,base_hours=?6,notes=?7,status=?8, department=?9, left_at=CASE WHEN ?8='Baja' THEN left_at END WHERE id=?1`,
    [id, d.badge, d.name, d.callsign, d.joined_at, d.base_hours, d.notes, d.status, d.department]);
  const changes = ['badge', 'name', 'callsign', 'department', 'joined_at', 'base_hours', 'status'].filter((k) => d[k] !== p[k]).map((k) => ({ campo: k, antes: p[k], ahora: d[k] }));
  if (d.status !== p.status) await event(ctx, id, 'Estado', `${p.status} → ${d.status}`);
  ctx.audit('PERSONAL_EDITADO', 'personnel', id, `Ficha de [${d.badge}] ${d.name} actualizada`, { changes });
});

route('POST', '/personnel/:id/rank', { perm: ['personnel', 'approve'] }, async (ctx) => {
  const { db, user, params: { id } } = ctx;
  const d = parse(ctx.body, { rank_id: t.int(1, 7, { req: true }), reason: t.text(500, { req: true, min: 5 }), version: common.version() });
  const p = await getTarget(db, id);
  mustManage(user, p); mustAssignRank(user, d.rank_id);
  if (p.version !== d.version) throw stale();
  if (p.status === 'Baja') throw conflict('El miembro está de baja.');
  if (p.rank_id === d.rank_id) throw conflict('El miembro ya tiene ese rango.');
  const rn = await rankName(db, d.rank_id), up = d.rank_id > p.rank_id;
  await db.query('UPDATE personnel SET rank_id=?2 WHERE id=?1', [id, d.rank_id]);
  await event(ctx, id, up ? 'Ascenso' : 'Descenso', `${p.rank_name} → ${rn}. ${d.reason}`);
  ctx.audit('CAMBIO_RANGO', 'personnel', id, `[${p.badge}] ${p.name}: ${p.rank_name} → ${rn}`, { reason: d.reason });
  ctx.notifyPersonnel(id, up ? `Ascenso a ${rn}` : `Cambio de rango a ${rn}`, d.reason, '#/perfil');
});

route('POST', '/personnel/:id/discharge', { perm: ['personnel', 'delete'] }, async (ctx) => {
  const { db, user, params: { id } } = ctx;
  const d = parse(ctx.body, { reason: t.text(500, { req: true, min: 5 }), version: common.version() });
  const p = await getTarget(db, id);
  mustManage(user, p);
  if (p.version !== d.version) throw stale();
  if (p.status === 'Baja') throw conflict('El miembro ya está de baja.');
  await db.query(`UPDATE personnel SET status='Baja', left_at=current_date WHERE id=?1`, [id]);
  const u = await db.one(`UPDATE users SET status='disabled' WHERE personnel_id=?1 AND status='active' RETURNING id, username`, [id]);
  if (u) await db.query('DELETE FROM sessions WHERE user_id=?1', [u.id]);
  await db.query('DELETE FROM fleet_crew WHERE personnel_id=?1', [id]);
  await event(ctx, id, 'Baja', d.reason);
  ctx.audit('BAJA_PERSONAL', 'personnel', id, `Baja de [${p.badge}] ${p.name}`, { reason: d.reason, account_disabled: u?.username ?? null });
});

route('POST', '/personnel/import', { perm: ['personnel', 'create'] }, async (ctx) => {
  const { db, user, body } = ctx;
  if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 300) throw bad('El archivo debe contener entre 1 y 300 miembros.');
  const ranks = await db.rows('SELECT id, name, short FROM ranks');
  const problems = [], ok = [], seen = new Set();
  const existing = new Set((await db.rows('SELECT badge FROM personnel')).map((x) => x.badge)), depts = await departments(db);
  body.rows.forEach((row, i) => {
    try {
      const d = parse(row, { badge: common.callsign({ req: true }), name: t.text(80, { req: true, min: 2 }), callsign: common.callsign(), rank: t.text(40, { req: true }), department: t.text(40) });
      const dep = d.department && depts.find((x) => x.toLowerCase() === d.department.toLowerCase());
      if (d.department && !dep) throw bad(`departamento «${d.department}» desconocido`);
      d.department = dep || null;
      const rk = ranks.find((x) => [x.name, x.short].some((n) => n.toLowerCase() === d.rank.toLowerCase()));
      if (!rk) throw bad(`rango «${d.rank}» desconocido`);
      mustAssignRank(user, rk.id);
      if (existing.has(d.badge) || seen.has(d.badge)) throw bad(`placa ${d.badge} repetida`);
      seen.add(d.badge); ok.push({ ...d, rank_id: rk.id });
    } catch (e) { if (!e.status) throw e; problems.push(`Fila ${i + 1}: ${e.extra?.errors ? Object.entries(e.extra.errors).map(([k, v]) => `${k}: ${v}`).join(' ') : e.message}`); }
  });
  if (problems.length) throw bad(`No se ha importado nada. ${problems.slice(0, 8).join(' · ')}${problems.length > 8 ? ` y ${problems.length - 8} más.` : ''}`);
  for (const d of ok) {
    const p = await db.one('INSERT INTO personnel (badge,name,callsign,rank_id,department) VALUES (?1,?2,?3,?4,?5) RETURNING id', [d.badge, d.name, d.callsign, d.rank_id, d.department]);
    await event(ctx, p.id, 'Alta', 'Alta por importación CSV');
  }
  ctx.audit('IMPORTACION', 'personnel', '', `Importación de ${ok.length} miembros`, { badges: ok.map((x) => x.badge) });
  return { imported: ok.length };
});

/** Rangos, especialización y habilitaciones con sus miembros. */
route('GET', '/divisions', { perm: ['personnel', 'view'] }, async ({ db, user }) => {
  const person = `json_object('id',p.id,'badge',p.badge,'name',p.name,'callsign',p.callsign,'rank_id',p.rank_id,'status',p.status)`;
  const mark = (list) => list.map((g) => ({ ...g, members: g.members.map((m) => ({ ...m, manageable: canManage(user, m) })) }));
  const deps = await departments(db), people = await db.rows(`SELECT ${person} AS m, p.department FROM personnel p WHERE p.status<>'Baja' ORDER BY p.badge`);
  return {
    departments: mark(deps.map((name) => ({ id: name, name, members: people.filter((x) => x.department === name).map((x) => JSON.parse(x.m)) }))),
    ranks: mark(await db.rows(`SELECT r.id, r.name, r.short, coalesce(json_group_array(${person} ORDER BY p.badge) FILTER (WHERE p.id IS NOT NULL),'[]') AS members FROM ranks r LEFT JOIN personnel p ON p.rank_id=r.id AND p.status<>'Baja' GROUP BY r.id ORDER BY r.id DESC`)),
    specializations: mark(await db.rows(`SELECT s.id, s.code, s.name, s.description, coalesce(json_group_array(${person} ORDER BY p.badge) FILTER (WHERE p.id IS NOT NULL),'[]') AS members FROM specializations s LEFT JOIN personnel_specializations ps ON ps.specialization_id=s.id LEFT JOIN personnel p ON p.id=ps.personnel_id AND p.status<>'Baja' GROUP BY s.id ORDER BY s.name`)),
    certifications: mark(await db.rows(`SELECT c.id, c.code, c.name, c.category, c.description, c.requires_armament, coalesce(json_group_array(json_object('id',p.id,'badge',p.badge,'name',p.name,'callsign',p.callsign,'rank_id',p.rank_id,'status',p.status,'assignment_id',pc.id,'assignment_version',pc.version) ORDER BY p.badge) FILTER (WHERE p.id IS NOT NULL),'[]') AS members FROM certifications c LEFT JOIN personnel_certifications pc ON pc.certification_id=c.id AND pc.status='Vigente' AND (pc.expires_on IS NULL OR pc.expires_on>=current_date) LEFT JOIN personnel p ON p.id=pc.personnel_id AND p.status<>'Baja' WHERE c.active GROUP BY c.id ORDER BY (c.category<>'Air Division'), c.category, c.code`)),
  };
});

route('POST', '/personnel/:id/specialization', { perm: ['personnel', 'edit'] }, async (ctx) => {
  const { db, user, params: { id } } = ctx;
  const d = parse(ctx.body, { specialization_id: t.uuid({ req: true }), assigned: t.bool() });
  const p = await getTarget(db, id);
  if (!(user.is_founder && id === user.personnel_id)) mustManage(user, p);
  const s = await db.one('SELECT id, name FROM specializations WHERE id=?1', [d.specialization_id]);
  if (!s) throw notFound('La especialización ya no existe.');
  const r = d.assigned
    ? await db.one('INSERT INTO personnel_specializations (personnel_id,specialization_id) VALUES (?1,?2) ON CONFLICT DO NOTHING RETURNING 1 AS ok', [id, s.id])
    : await db.one('DELETE FROM personnel_specializations WHERE personnel_id=?1 AND specialization_id=?2 RETURNING 1 AS ok', [id, s.id]);
  if (!r) return;
  const what = d.assigned ? 'asignada' : 'retirada';
  await event(ctx, id, 'Especialización', `${s.name} ${what}`);
  ctx.audit('ESPECIALIZACION', 'personnel', id, `${s.name} ${what}: [${p.badge}] ${p.name}`);
  ctx.notifyPersonnel(id, `Especialización ${what}`, s.name, '#/perfil');
});
