import { randomToken, sha256 } from './security.mjs';

const NAME = '__Host-asb_session';
const attrs = 'Path=/; HttpOnly; Secure; SameSite=Strict';
export const clearCookie = () => `${NAME}=; ${attrs}; Max-Age=0`;

export function readToken(req) {
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith(NAME + '='));
  return c ? c.slice(NAME.length + 1) : null;
}

export async function createSession(ctx, userId, remember, sec) {
  const token = randomToken(), csrf = randomToken();
  const hours = remember ? sec.remember_days * 24 : sec.session_hours;
  await ctx.db.query(
    `INSERT INTO sessions (token_hash,user_id,csrf_token,remember,ip,user_agent,expires_at) VALUES (?1,?2,?3,?4,?5,?6, ?7)`,
    [sha256(token), userId, csrf, remember, ctx.ip, (ctx.req.headers.get('user-agent') || '').slice(0, 200), new Date(Date.now() + hours * 36e5).toISOString()]);
  ctx.cookie = `${NAME}=${token}; ${attrs}${remember ? `; Max-Age=${hours * 3600}` : ''}`;
  return csrf;
}

/** Lee la sesión y, en la misma consulta, el rango y los permisos vigentes en la base de datos. */
export async function loadSession(db, req) {
  const token = readToken(req);
  if (!token) return null;
  const u = await db.one(
    `SELECT u.id, u.username, u.email, u.status, u.is_founder, u.must_change_password, u.personnel_id, s.id AS session_id, s.csrf_token, s.token_hash,
            s.last_seen_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes') AS touch, p.rank_id, r.name AS rank_name, coalesce(p.name, pr.ic_name, u.username) AS name, p.badge, p.callsign,
            pr.avatar_file_id, p.status AS personnel_status,
            (SELECT json_group_object(rp.module, json_object('view',can_view,'create',can_create,'edit',can_edit,'delete',can_delete,'approve',can_approve))
               FROM rank_permissions rp WHERE rp.rank_id = p.rank_id) AS permissions
       FROM sessions s JOIN users u ON u.id = s.user_id
       LEFT JOIN personnel p ON p.id = u.personnel_id LEFT JOIN ranks r ON r.id = p.rank_id LEFT JOIN profiles pr ON pr.user_id = u.id
      WHERE s.token_hash = ?1 AND s.expires_at > now() AND u.status <> 'disabled'
        AND (s.remember OR s.last_seen_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-' || (SELECT json_extract(value,'$.idle_minutes') FROM system_settings WHERE key='security') || ' minutes'))`,
    [sha256(token)]);
  if (u?.touch) await db.query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = ?1', [u.token_hash]);
  return u;
}

/** Contador atómico en la base de datos, compartido por todas las instancias. Devuelve true si se ha superado el límite. */
export async function hit(db, key, max, minutes) {
  const r = await db.one(
    `INSERT INTO rate_limits (key, hits, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET hits = CASE WHEN rate_limits.reset_at < now() THEN 1 ELSE rate_limits.hits + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at < now() THEN excluded.reset_at ELSE rate_limits.reset_at END
     RETURNING hits`, [key, new Date(Date.now() + minutes * 6e4).toISOString()]);
  return r.hits > max;
}
export const blocked = async (db, key, max) => Boolean(await db.one('SELECT 1 FROM rate_limits WHERE key=?1 AND hits >= ?2 AND reset_at > now()', [key, max]));
export const clearHits = (db, key) => db.query('DELETE FROM rate_limits WHERE key=?1', [key]);
/** Departamentos de origen definidos en Configuración, uno por línea. */
export const departments = async (db) => String((await setting(db, 'departments')).text ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
export const setting = async (db, key) => (await db.one('SELECT value FROM system_settings WHERE key=?1', [key]))?.value ?? {};
