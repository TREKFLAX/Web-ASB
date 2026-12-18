// Inicialización de la cuenta fundadora Chief Air y recuperación de emergencia de esa misma cuenta.
// Solo funciona con un secreto definido como secreto privado del Worker en Cloudflare.
import { HttpError, bad, json, toHttpError } from './http.mjs';
import { attachLog } from './router.mjs';
import { t, common, parse } from './validate.mjs';
import { hashPassword, passwordProblem, safeEqual, sha256 } from './security.mjs';
import { hit } from './session.mjs';

const MIN = 24;

export async function handleSetup(req, context) {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
    let origin; try { origin = new URL(req.headers.get('origin')).host; } catch { /* sin origen válido */ }
    if (!origin || (origin !== new URL(req.url).host && origin !== req.headers.get('host'))) throw new HttpError(403, 'Origen no válido.');
    if (!(req.headers.get('content-type') || '').startsWith('application/json')) throw new HttpError(415, 'Formato no admitido.');
    const body = JSON.parse(await req.text());
    const ip = context.ip || 'desconocida';

    context.app.epoch++;
    return await context.lock(async () => {
      const { db } = context;
      const founder = await db.one('SELECT id, username FROM users WHERE is_founder');
      const recovery = body.mode === 'recovery';
      if (founder && !recovery) throw new HttpError(410, 'El sistema ya está inicializado. Esta función ha quedado deshabilitada.');
      if (await hit(db, `setup:${ip}`, 5, 30)) throw new HttpError(429, 'Demasiados intentos. Espera 30 minutos.');
      const name = recovery ? 'ASB_RECOVERY_SECRET' : 'ASB_SETUP_SECRET';
      const secret = context.env[name];
      if (!secret || secret.length < MIN) throw new HttpError(503, `Falta el secreto ${name} (mínimo ${MIN} caracteres) en Cloudflare.`);
      if (typeof body.secret !== 'string' || !safeEqual(body.secret, secret)) throw new HttpError(403, 'El secreto no es correcto.');
      const used = `used:${sha256(secret)}`;
      if (await db.one('SELECT 1 FROM system_settings WHERE key=?1', [used])) throw new HttpError(410, 'Ese secreto ya se ha utilizado. Define uno nuevo en Cloudflare.');

      const ctx = { db, ip, user: null, body }; attachLog(ctx);
      const pwErr = (u) => { const p = passwordProblem(body.password, u) || (body.password !== body.password2 && 'Las contraseñas no coinciden.'); if (p) throw bad('Revisa los campos marcados.', { password: p }); };

      if (recovery) {
        if (!founder) throw new HttpError(409, 'No hay cuenta fundadora que recuperar.');
        pwErr(founder.username);
        const hash = await hashPassword(body.password);
        await db.tx(async () => {
          await db.query(`INSERT INTO system_settings (key,value) VALUES (?1,'true')`, [used]);
          await db.query('UPDATE users SET password_hash=?2, must_change_password=false WHERE id=?1', [founder.id, hash]);
          await db.query('DELETE FROM sessions WHERE user_id=?1', [founder.id]);
          ctx.audit('RECUPERACION_FUNDADOR', 'auth', founder.id, 'Contraseña de la cuenta fundadora restablecida con el secreto de recuperación');
          await ctx.flush();
        });
        return json({ ok: true, username: founder.username });
      }

      const d = parse(body, { username: common.username(), name: t.text(80, { req: true, min: 3 }), badge: common.callsign({ req: true }), callsign: common.callsign(), discord_id: common.discord(), steam_hex: common.steam() });
      pwErr(d.username);
      const hash = await hashPassword(body.password);
      await db.tx(async () => {
        if (await db.one('SELECT 1 FROM users WHERE is_founder')) throw new HttpError(410, 'El sistema ya está inicializado.');
        await db.query(`INSERT INTO system_settings (key,value) VALUES (?1,'true')`, [used]);
        const p = await db.one('INSERT INTO personnel (badge,name,callsign,rank_id) VALUES (?1,?2,?3,7) RETURNING id', [d.badge, d.name, d.callsign]);
        const u = await db.one(`INSERT INTO users (username,password_hash,status,personnel_id,is_founder) VALUES (?1,?2,'active',?3,true) RETURNING id`, [d.username, hash, p.id]);
        await db.query('INSERT INTO profiles (user_id,ic_name,discord_id,steam_hex) VALUES (?1,?2,?3,?4)', [u.id, d.name, d.discord_id, d.steam_hex]);
        await db.query(`INSERT INTO personnel_events (personnel_id,kind,detail,actor_id) VALUES (?1,'Alta','Cuenta fundadora Chief Air',?2)`, [p.id, u.id]);
        ctx.audit('SISTEMA_INICIALIZADO', 'accounts', u.id, `Cuenta fundadora Chief Air creada: ${d.name}`, {}, { id: u.id, name: d.name, rank_name: 'Chief Air' });
        await ctx.flush();
      });
      return json({ ok: true, username: d.username });
    });
  } catch (e) {
    const he = e instanceof SyntaxError ? new HttpError(400, 'Petición no válida.') : toHttpError(e, 'POST');
    if (!he) { console.error('[setup]', e); return json({ error: 'Error interno del servidor.' }, 500); }
    return json({ error: he.message, ...he.extra }, he.status);
  }
}
