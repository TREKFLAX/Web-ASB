import { route } from '../router.mjs';
import { bad, conflict, forbidden, notFound, stale } from '../http.mjs';
import { t, common, parse } from '../validate.mjs';
import { canManage, mustAssignRank, mustManage } from '../permissions.mjs';
import { hashPassword, temporaryPassword } from '../security.mjs';
import { getTarget, event } from './personnel.mjs';
import { departments } from '../session.mjs';

/* ---------- Cuentas ---------- */
route('GET', '/accounts', { perm: ['accounts', 'view'] }, async ({ db, user }) => {
  const rows = await db.rows(`SELECT u.id, u.username, u.email, u.status, u.is_founder, u.must_change_password, u.last_login_at, u.created_at, u.personnel_id, u.version,
      coalesce(p.name, pr.ic_name) AS name, p.badge, p.rank_id, r.name AS rank_name, pr.discord_id, pr.steam_hex,
      (SELECT count(*) FROM sessions s WHERE s.user_id=u.id AND s.expires_at>now()) AS sessions
    FROM users u LEFT JOIN personnel p ON p.id=u.personnel_id LEFT JOIN ranks r ON r.id=p.rank_id LEFT JOIN profiles pr ON pr.user_id=u.id
    WHERE u.status IN ('active','disabled') ORDER BY p.rank_id DESC NULLS LAST, u.username`);
  return rows.map((a) => ({ ...a, manageable: !a.is_founder && a.id !== user.id && canManage(user, { id: a.personnel_id, rank_id: a.rank_id ?? 0 }) }));
});

async function account(ctx) {
  const { db, user, params } = ctx;
  const a = await db.one(`SELECT u.*, p.rank_id, p.status AS personnel_status, p.badge, p.name FROM users u LEFT JOIN personnel p ON p.id=u.personnel_id WHERE u.id=?1`, [params.id]);
  if (!a) throw notFound('No se ha encontrado la cuenta.');
  if (a.is_founder) throw forbidden('La cuenta fundadora está protegida.');
  if (a.id === user.id) throw forbidden('Gestiona tu propia cuenta desde «Mi perfil».');
  mustManage(user, { id: a.personnel_id, rank_id: a.rank_id ?? 0 });
  return a;
}

route('POST', '/accounts', { perm: ['accounts', 'create'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, { username: common.username(), personnel_id: t.uuid({ req: true }), email: common.email() });
  const p = await getTarget(db, d.personnel_id);
  mustManage(user, p); mustAssignRank(user, p.rank_id);
  if (p.status === 'Baja') throw conflict('El miembro está de baja.');
  const password = temporaryPassword();
  const u = await db.one(`INSERT INTO users (username,email,password_hash,status,personnel_id,must_change_password) VALUES (?1,?2,?3,'active',?4,true) RETURNING id`, [d.username, d.email, await hashPassword(password), p.id]);
  await db.query('INSERT INTO profiles (user_id,ic_name) VALUES (?1,?2)', [u.id, p.name]);
  await event(ctx, p.id, 'Cuenta', `Cuenta ${d.username} creada`);
  ctx.audit('CUENTA_CREADA', 'accounts', u.id, `Cuenta ${d.username} creada para [${p.badge}] ${p.name}`);
  return { id: u.id, username: d.username, temporary_password: password };
});

route('POST', '/accounts/:id/status', { perm: ['accounts', 'edit'] }, async (ctx) => {
  const { db } = ctx;
  const d = parse(ctx.body, { active: t.bool(), reason: t.text(500, { req: true, min: 5 }) });
  const a = await account(ctx);
  if (!['active', 'disabled'].includes(a.status)) throw conflict('Esta cuenta se gestiona desde Solicitudes.');
  if (d.active && (!a.personnel_id || a.personnel_status === 'Baja')) throw conflict('El miembro vinculado está de baja. Reactiva primero su ficha de personal.');
  await db.query('UPDATE users SET status=?2 WHERE id=?1', [a.id, d.active ? 'active' : 'disabled']);
  if (!d.active) await db.query('DELETE FROM sessions WHERE user_id=?1', [a.id]);
  ctx.audit(d.active ? 'CUENTA_ACTIVADA' : 'CUENTA_DESACTIVADA', 'accounts', a.id, `Cuenta ${a.username} ${d.active ? 'activada' : 'desactivada'}`, { reason: d.reason });
});

route('POST', '/accounts/:id/reset-password', { perm: ['accounts', 'edit'] }, async (ctx) => {
  const a = await account(ctx);
  const password = temporaryPassword();
  await ctx.db.query('UPDATE users SET password_hash=?2, must_change_password=true WHERE id=?1', [a.id, await hashPassword(password)]);
  await ctx.db.query('DELETE FROM sessions WHERE user_id=?1', [a.id]);
  ctx.audit('CONTRASEÑA_RESTABLECIDA', 'accounts', a.id, `Contraseña de ${a.username} restablecida`);
  return { username: a.username, temporary_password: password };
});

route('POST', '/accounts/:id/link', { perm: ['accounts', 'edit'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, { personnel_id: t.uuid({ req: true }) });
  const a = await account(ctx);
  const p = await getTarget(db, d.personnel_id);
  mustManage(user, p); mustAssignRank(user, p.rank_id);
  if (p.status === 'Baja') throw conflict('El miembro está de baja.');
  await db.query('UPDATE users SET personnel_id=?2 WHERE id=?1', [a.id, p.id]);
  await event(ctx, p.id, 'Cuenta', `Cuenta ${a.username} vinculada`);
  ctx.audit('CUENTA_VINCULADA', 'accounts', a.id, `Cuenta ${a.username} vinculada a [${p.badge}] ${p.name}`, { before: a.personnel_id });
});

route('GET', '/accounts/:id/access', { perm: ['accounts', 'view'] }, async (ctx) => {
  await account(ctx);
  return {
    sessions: await ctx.db.rows('SELECT id, ip, user_agent, remember, created_at, last_seen_at, expires_at FROM sessions WHERE user_id=?1 AND expires_at>now() ORDER BY last_seen_at DESC', [ctx.params.id]),
    log: await ctx.db.rows(`SELECT seq, created_at, action, summary, ip FROM audit_logs WHERE entity_id=?1 AND module='auth' ORDER BY seq DESC LIMIT 40`, [ctx.params.id]),
  };
});
route('DELETE', '/accounts/:id/sessions', { perm: ['accounts', 'edit'] }, async (ctx) => {
  const a = await account(ctx);
  await ctx.db.query('DELETE FROM sessions WHERE user_id=?1', [a.id]);
  ctx.audit('SESIONES_CERRADAS', 'accounts', a.id, `Sesiones de ${a.username} cerradas`);
});

/* ---------- Solicitudes ---------- */
route('GET', '/applications', { perm: ['applications', 'view'] }, ({ db }) => db.rows(
  `SELECT a.id, a.status, a.reason, a.department, a.observations, a.message_to_applicant, a.assigned_rank_id, r.name AS rank_name, a.created_at, a.decided_at, a.version,
     u.username, u.email, pr.ic_name, pr.discord_id, pr.steam_hex, coalesce(rp.name, ru.username) AS reviewer
   FROM membership_applications a JOIN users u ON u.id=a.user_id JOIN profiles pr ON pr.user_id=u.id LEFT JOIN ranks r ON r.id=a.assigned_rank_id
   LEFT JOIN users ru ON ru.id=a.reviewer_id LEFT JOIN personnel rp ON rp.id=ru.personnel_id ORDER BY a.created_at DESC LIMIT 500`));

async function application(ctx, version) {
  const a = await ctx.db.one('SELECT a.*, u.username, pr.ic_name FROM membership_applications a JOIN users u ON u.id=a.user_id JOIN profiles pr ON pr.user_id=u.id WHERE a.id=?1', [ctx.params.id]);
  if (!a) throw notFound('No se ha encontrado la solicitud.');
  if (a.user_id === ctx.user.id) throw forbidden('No puedes resolver tu propia solicitud.');
  if (a.version !== version) throw stale();
  if (a.status === 'Aprobada') throw conflict('La solicitud ya está aprobada.');
  return a;
}

route('POST', '/applications/:id/review', { perm: ['applications', 'edit'] }, async (ctx) => {
  const d = parse(ctx.body, { status: t.oneOf(['En revisión', 'Corrección solicitada'], { req: true }), observations: t.text(4000), message: t.text(2000), version: common.version() });
  if (d.status === 'Corrección solicitada' && d.message.length < 10) throw bad('Revisa los campos marcados.', { message: 'Indica al aspirante qué debe corregir.' });
  const a = await application(ctx, d.version);
  await ctx.db.query('UPDATE membership_applications SET status=?2, observations=?3, message_to_applicant=?4, reviewer_id=?5, decided_at=NULL WHERE id=?1', [a.id, d.status, d.observations, d.message, ctx.user.id]);
  if (a.status === 'Rechazada') await ctx.db.query(`UPDATE users SET status='pending' WHERE id=?1`, [a.user_id]);
  ctx.audit('SOLICITUD_REVISADA', 'applications', a.id, `Solicitud de ${a.ic_name}: ${d.status}`);
});

route('POST', '/applications/:id/reject', { perm: ['applications', 'approve'] }, async (ctx) => {
  const d = parse(ctx.body, { observations: t.text(4000), message: t.text(2000, { req: true, min: 10 }), version: common.version() });
  const a = await application(ctx, d.version);
  if (a.status === 'Rechazada') throw conflict('La solicitud ya está rechazada.');
  await ctx.db.query(`UPDATE membership_applications SET status='Rechazada', observations=?2, message_to_applicant=?3, reviewer_id=?4, decided_at=now() WHERE id=?1`, [a.id, d.observations, d.message, ctx.user.id]);
  await ctx.db.query(`UPDATE users SET status='rejected' WHERE id=?1`, [a.user_id]);
  ctx.audit('SOLICITUD_RECHAZADA', 'applications', a.id, `Solicitud de ${a.ic_name} rechazada`, { message: d.message });
});

route('POST', '/applications/:id/approve', { perm: ['applications', 'approve'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, { observations: t.text(4000), message: t.text(2000), personnel_id: t.uuid(), badge: common.callsign(), callsign: common.callsign(), rank_id: t.int(1, 7), department: t.text(40), version: common.version() });
  const a = await application(ctx, d.version), depts = await departments(db);
  if (d.department && !depts.includes(d.department)) throw bad('Revisa los campos marcados.', { department: 'Opción no válida.' });
  const dept = d.department || a.department || null;
  let p;
  if (d.personnel_id) {                       // el aspirante ya tenía ficha (por ejemplo, importada)
    p = await getTarget(db, d.personnel_id);
    mustManage(user, p); mustAssignRank(user, p.rank_id);
    if (p.status === 'Baja') throw conflict('El miembro seleccionado está de baja.');
    if (dept) await db.query('UPDATE personnel SET department=?2 WHERE id=?1', [p.id, dept]);
  } else {
    if (!d.badge || !d.rank_id) throw bad('Revisa los campos marcados.', { ...(!d.badge && { badge: 'Indica la placa.' }), ...(!d.rank_id && { rank_id: 'Indica el rango.' }) });
    mustAssignRank(user, d.rank_id);
    p = await db.one('INSERT INTO personnel (badge,name,callsign,rank_id,department) VALUES (?1,?2,?3,?4,?5) RETURNING id, badge, name, rank_id', [d.badge, a.ic_name, d.callsign, d.rank_id, dept]);
  }
  const { name: rn } = await db.one('SELECT name FROM ranks WHERE id=?1', [p.rank_id]);
  await db.query(`UPDATE users SET status='active', personnel_id=?2 WHERE id=?1`, [a.user_id, p.id]);
  await db.query(`UPDATE membership_applications SET status='Aprobada', observations=?2, message_to_applicant=?3, assigned_rank_id=?4, reviewer_id=?5, decided_at=now() WHERE id=?1`, [a.id, d.observations, d.message, p.rank_id, user.id]);
  await event(ctx, p.id, 'Alta', `Solicitud aprobada como ${rn}`);
  ctx.audit('SOLICITUD_APROBADA', 'applications', a.id, `Solicitud de ${a.ic_name} aprobada como ${rn}`, { personnel_id: p.id, badge: p.badge });
  ctx.notify(a.user_id, 'Bienvenido al Air Support Bureau', `Tu solicitud ha sido aprobada. Rango asignado: ${rn}.`, '#/perfil');
});
