import { route, attachLog } from '../router.mjs';
import { HttpError, bad, forbidden, conflict, stale } from '../http.mjs';
import { t, common, parse } from '../validate.mjs';
import { hashPassword, verifyPassword, passwordProblem } from '../security.mjs';
import { createSession, clearCookie, hit, blocked, clearHits, setting } from '../session.mjs';
import { departments } from '../session.mjs';

const tooMany = () => new HttpError(429, 'Demasiados intentos. Espera unos minutos antes de volver a probar.');

route('GET', '/status', { auth: 'public' }, async ({ db }) => {
  const [founder, sec, general, rules] = [
    await db.one('SELECT 1 AS ok FROM users WHERE is_founder'), await setting(db, 'security'), await setting(db, 'general'), await setting(db, 'rules')];
  return { initialized: Boolean(founder), registration_open: sec.registration_open, general, rules: rules.text, departments: await departments(db) };
});

const identity = (depts) => ({
  department: t.oneOf(depts, { req: true }),
  ic_name: t.text(80, { req: true, min: 3 }), discord_id: common.discord({ req: true }), steam_hex: common.steam({ req: true }),
  reason: t.text(2000, { req: true, min: 20 }),
});

route('POST', '/auth/register', { auth: 'public', tx: false }, async (ctx) => {
  const { db, body, ip } = ctx;
  const sec = await setting(db, 'security');
  if (!(await db.one('SELECT 1 FROM users WHERE is_founder'))) throw conflict('El sistema aún no está inicializado.');
  if (!sec.registration_open) throw forbidden('El registro de aspirantes está cerrado en este momento.');
  const d = parse(body, { username: common.username(), email: common.email(), ...identity(await departments(db)), rules: t.bool() });
  const errors = {};
  const pw = passwordProblem(body.password, d.username);
  if (pw) errors.password = pw;
  if (body.password !== body.password2) errors.password2 = 'Las contraseñas no coinciden.';
  if (!d.rules) errors.rules = 'Debes aceptar las normas para continuar.';
  if (Object.keys(errors).length) throw bad('Revisa los campos marcados.', errors);
  if (await hit(db, `reg:${ip}`, 6, 60)) throw tooMany();
  const hash = await hashPassword(body.password);
  await db.tx(async () => {
    const u = await db.one(`INSERT INTO users (username,email,password_hash) VALUES (?1,?2,?3) RETURNING id`, [d.username, d.email, hash]);
    await db.query('INSERT INTO profiles (user_id,ic_name,discord_id,steam_hex) VALUES (?1,?2,?3,?4)', [u.id, d.ic_name, d.discord_id, d.steam_hex]);
    const a = await db.one('INSERT INTO membership_applications (user_id,reason,rules_accepted_at,department) VALUES (?1,?2,now(),?3) RETURNING id', [u.id, d.reason, d.department]);
    ctx.audit('SOLICITUD_RECIBIDA', 'applications', a.id, `Nueva solicitud de ingreso de ${d.ic_name}`, { username: d.username }, { id: u.id, username: d.username, rank_name: 'Aspirante' });
    ctx.notifyRole('applications', 'view', 'Nueva solicitud de ingreso', `${d.ic_name} (${d.username}) ha solicitado acceso.`, '#/solicitudes');
    await ctx.flush();
  });
  return { ok: true, message: 'SOLICITUD RECIBIDA. TU ACCESO ESTÁ PENDIENTE DE APROBACIÓN POR LA JEFATURA DEL ASB' };
});

route('POST', '/auth/login', { auth: 'public', tx: false }, async (ctx) => {
  const { db, body, ip } = ctx;
  const username = String(body.username ?? '').trim().toLowerCase().slice(0, 64);
  const password = String(body.password ?? '').slice(0, 256);
  if (!username || !password) throw bad('Escribe tu usuario y tu contraseña.');
  const sec = await setting(db, 'security');
  const kUser = `login:${username}:${ip}`, kIp = `login-ip:${ip}`, kAll = `login-u:${username}`;
  if (await blocked(db, kUser, sec.max_attempts) || await blocked(db, kIp, sec.max_attempts * 6) || await blocked(db, kAll, sec.max_attempts * 6)) throw tooMany();

  const u = await db.one('SELECT u.id, u.username, u.password_hash, u.status, r.name AS rank_name, p.name FROM users u LEFT JOIN personnel p ON p.id=u.personnel_id LEFT JOIN ranks r ON r.id=p.rank_id WHERE username=?1', [username]);
  const ok = await verifyPassword(password, u?.password_hash);
  if (!ok) {
    const over = await hit(db, kUser, sec.max_attempts - 1, sec.lock_minutes);
    await hit(db, kIp, 1e6, sec.lock_minutes); await hit(db, kAll, 1e6, sec.lock_minutes);
    if (u) { ctx.audit(over ? 'ACCESO_BLOQUEADO' : 'ACCESO_FALLIDO', 'auth', u.id, `${over ? 'Bloqueo temporal' : 'Contraseña incorrecta'} en la cuenta ${username}`, {}, { username: 'Anónimo' }); await ctx.flush(); }
    throw new HttpError(401, 'Usuario o contraseña incorrectos.');
  }
  if (u.status === 'disabled') throw forbidden('Esta cuenta está desactivada. Contacta con la jefatura del ASB.');
  await clearHits(db, kUser);
  await db.tx(async () => {
    await createSession(ctx, u.id, body.remember === true, sec);
    await db.query('UPDATE users SET last_login_at = now() WHERE id=?1', [u.id]);
    ctx.audit('ACCESO', 'auth', u.id, `Inicio de sesión de ${username}`, { remember: body.remember === true }, u);
    await ctx.flush();
  });
  return { ok: true };
});

// Recuperación administrativa: no se envía ningún correo; se avisa a quien gestiona las cuentas.
route('POST', '/auth/recovery', { auth: 'public', tx: false }, async (ctx) => {
  const d = parse(ctx.body, { username: common.username(), contact: t.text(120, { req: true, min: 3 }) });
  if (await hit(ctx.db, `rec:${ctx.ip}`, 3, 60)) throw tooMany();
  const u = await ctx.db.one(`SELECT id FROM users WHERE username=?1 AND status IN ('active','pending')`, [d.username]);
  if (u) {
    ctx.notifyRole('accounts', 'edit', 'Solicitud de recuperación de acceso', `Cuenta: ${d.username}. Contacto indicado: ${d.contact}. Verifica su identidad por Discord antes de restablecer.`, '#/cuentas');
    ctx.audit('RECUPERACION_SOLICITADA', 'auth', u.id, `Solicitud de recuperación para ${d.username}`, { contact: d.contact }, { username: 'Anónimo' });
    await ctx.db.tx(() => ctx.flush());
  }
  return { ok: true, message: 'Si la cuenta existe, la jefatura ha recibido el aviso y te contactará por el medio indicado para entregarte una contraseña temporal.' };
});

route('POST', '/auth/logout', { auth: 'session' }, async (ctx) => {
  await ctx.db.query('DELETE FROM sessions WHERE token_hash=?1', [ctx.user.token_hash]);
  ctx.audit('CIERRE_SESION', 'auth', ctx.user.id, `Cierre de sesión de ${ctx.user.username}`);
  ctx.cookie = clearCookie();
  return { ok: true };
});

route('GET', '/auth/me', { auth: 'session' }, async ({ db, user }) => {
  const { token_hash, touch, ...u } = user;
  const out = { user: u };
  if (user.status === 'active') {
    out.sync = await setting(db, 'sync');
    out.general = await setting(db, 'general');
  } else {
    out.departments = await departments(db);
    out.application = await db.one(`SELECT a.status, a.reason, a.department, a.message_to_applicant, a.version, a.created_at, p.ic_name, p.discord_id, p.steam_hex
      FROM membership_applications a JOIN profiles p ON p.user_id=a.user_id WHERE a.user_id=?1`, [user.id]);
  }
  return out;
});

route('PUT', '/auth/application', { auth: 'session' }, async (ctx) => {
  const { db, user, body } = ctx;
  const d = parse(body, { ...identity(await departments(db)), version: common.version() });
  const a = await db.one('SELECT id, status, version FROM membership_applications WHERE user_id=?1', [user.id]);
  if (!a || a.status !== 'Corrección solicitada') throw conflict('Tu solicitud no admite cambios en este momento.');
  if (a.version !== d.version) throw stale();
  await db.query('UPDATE profiles SET ic_name=?2, discord_id=?3, steam_hex=?4 WHERE user_id=?1', [user.id, d.ic_name, d.discord_id, d.steam_hex]);
  await db.query(`UPDATE membership_applications SET reason=?2, department=?3, status='Pendiente' WHERE id=?1`, [a.id, d.reason, d.department]);
  ctx.audit('SOLICITUD_CORREGIDA', 'applications', a.id, `${d.ic_name} ha corregido su solicitud`);
  ctx.notifyRole('applications', 'view', 'Solicitud corregida', `${d.ic_name} ha actualizado su solicitud.`, '#/solicitudes');
});

route('POST', '/auth/password', { auth: 'session', tx: false }, async (ctx) => {
  const { db, user, body } = ctx;
  const sec = await setting(db, 'security');
  const key = `pw:${user.id}`;
  if (await blocked(db, key, sec.max_attempts)) throw tooMany();
  const { password_hash } = await db.one('SELECT password_hash FROM users WHERE id=?1', [user.id]);
  if (!(await verifyPassword(body.current ?? '', password_hash))) {
    await hit(db, key, 1e6, sec.lock_minutes);
    throw bad('Revisa los campos marcados.', { current: 'La contraseña actual no es correcta.' });
  }
  const problem = passwordProblem(body.password, user.username) || (body.password === body.current ? 'La nueva contraseña debe ser distinta de la actual.' : null);
  if (problem) throw bad('Revisa los campos marcados.', { password: problem });
  if (body.password !== body.password2) throw bad('Revisa los campos marcados.', { password2: 'Las contraseñas no coinciden.' });
  const hash = await hashPassword(body.password);
  await db.tx(async () => {
    await db.query('UPDATE users SET password_hash=?2, must_change_password=false WHERE id=?1', [user.id, hash]);
    await db.query('DELETE FROM sessions WHERE user_id=?1 AND token_hash<>?2', [user.id, user.token_hash]);
    ctx.audit('CONTRASEÑA_CAMBIADA', 'auth', user.id, `${user.username} ha cambiado su contraseña`);
    await ctx.flush();
  });
  await clearHits(db, key);
});

route('GET', '/auth/sessions', {}, ({ db, user }) => db.rows(
  'SELECT id, ip, user_agent, remember, created_at, last_seen_at, expires_at, id=?2 AS current FROM sessions WHERE user_id=?1 AND expires_at>now() ORDER BY last_seen_at DESC', [user.id, user.session_id]));

route('DELETE', '/auth/sessions/:id', {}, async (ctx) => {
  await ctx.db.query('DELETE FROM sessions WHERE id=?1 AND user_id=?2', [ctx.params.id, ctx.user.id]);
  ctx.audit('SESION_CERRADA', 'auth', ctx.user.id, `${ctx.user.username} ha cerrado una de sus sesiones`);
});

route('PUT', '/profile', {}, async (ctx) => {
  const d = parse(ctx.body, { discord_id: common.discord(), steam_hex: common.steam(), bio: t.text(1000), email: common.email(), version: common.version() });
  const r = await ctx.db.one('UPDATE profiles SET discord_id=?2, steam_hex=?3, bio=?4 WHERE user_id=?1 AND version=?5 RETURNING user_id', [ctx.user.id, d.discord_id, d.steam_hex, d.bio, d.version]);
  if (!r) throw stale();
  await ctx.db.query('UPDATE users SET email=?2 WHERE id=?1 AND email IS DISTINCT FROM ?2', [ctx.user.id, d.email]);
  ctx.audit('PERFIL_EDITADO', 'accounts', ctx.user.id, `${ctx.user.username} ha actualizado sus datos de contacto`);
});
