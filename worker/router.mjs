import { appendAudit } from './audit.mjs';
import { HttpError, json, toHttpError, forbidden } from './http.mjs';
import { must } from './permissions.mjs';
import { isUuid } from './validate.mjs';
import { loadSession, clearCookie } from './session.mjs';

const routes = [];
/**
 * opts.auth: 'public' | 'session' (incluye cuentas pendientes) | 'member' (por defecto: cuenta activa con ficha)
 * opts.perm: [módulo, acción]   opts.tx: false para no envolver en transacción   opts.raw: cuerpo binario
 */
export function route(method, path, opts, handler) {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, opts, handler });
}

const MAX_JSON = 1024 * 1024, MAX_RAW = 32 * 1024 * 1024;

export async function handle(req, context = {}) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, '').replace(/\/$/, '') || '/';
  try {
    const found = routes.filter((r) => r.re.test(path));
    if (!found.length) throw new HttpError(404, 'Ruta no encontrada.');
    const r = found.find((x) => x.method === req.method);
    if (!r) throw new HttpError(405, 'Método no permitido.');
    const m = path.match(r.re);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    if ('id' in params && !isUuid(params.id)) throw new HttpError(404, 'No se ha encontrado el registro.');

    const mutating = req.method !== 'GET';
    if (mutating) checkOrigin(req, url);
    const ctx = { req, url, params, query: Object.fromEntries(url.searchParams), context, ip: context.ip || 'desconocida', user: null };
    // El cuerpo se lee antes de entrar en la cola, para que una subida lenta no frene a los demás.
    if (mutating && !r.opts.raw) ctx.body = await readJson(req);
    if (mutating && r.opts.raw) {
      if (Number(req.headers.get('content-length') || 0) > MAX_RAW) throw new HttpError(413, 'El archivo es demasiado grande.');
      ctx.raw = await req.arrayBuffer();
    }

    return await context.lock(async () => {
      const { db } = context; ctx.db = db;
      const auth = r.opts.auth ?? 'member';
      if (auth !== 'public') {
        ctx.user = await loadSession(db, req);
        if (!ctx.user) throw new HttpError(401, 'Tu sesión ha caducado. Vuelve a acceder.', { code: 'session' });
        if (mutating && req.headers.get('x-csrf-token') !== ctx.user.csrf_token) throw forbidden('La petición no ha superado la comprobación de seguridad. Recarga la página.');
        if (auth === 'member') {
          if (ctx.user.status !== 'active') throw forbidden('Tu acceso está pendiente de aprobación por la jefatura del ASB.');
          if (ctx.user.must_change_password) throw new HttpError(403, 'Debes cambiar la contraseña temporal antes de continuar.', { code: 'password_change' });
        }
      }
      if (r.opts.perm) {
        must(ctx.user, ...r.opts.perm);
        if (mutating && ctx.user.personnel_status === 'Suspendido') throw forbidden('Tu ficha está suspendida: solo puedes consultar información.');
      }
      attachLog(ctx);
      const run = async () => { const out = await r.handler(ctx); await ctx.flush(); return out; };
      if (mutating) context.app.epoch++;         // invalida los recuentos en memoria
      const out = mutating && r.opts.tx !== false ? await db.tx(run) : await run();
      return out instanceof Response ? out : json(out ?? { ok: true }, 200, ctx.cookie ? { 'set-cookie': ctx.cookie } : {});
    });
  } catch (e) {
    const he = toHttpError(e, req.method);
    if (!he) {
      console.error(`[api] ${req.method} ${path}`, e);
      return json({ error: 'Error interno del servidor. La operación no se ha guardado.' }, 500);
    }
    return json({ error: he.message, ...he.extra }, he.status, he.status === 401 ? { 'set-cookie': clearCookie() } : {});
  }
}

function checkOrigin(req, url) {
  const origin = req.headers.get('origin');
  let host;
  try { host = new URL(origin).host; } catch { throw forbidden('Origen de la petición no válido.'); }
  if (host !== url.host && host !== req.headers.get('host')) throw forbidden('Origen de la petición no válido.');
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') throw forbidden('Origen de la petición no válido.');
}

async function readJson(req) {
  const text = await req.text();
  if (!text) return {};
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) throw new HttpError(415, 'Formato de petición no admitido.');
  if (text.length > MAX_JSON) throw new HttpError(413, 'La petición es demasiado grande.');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'Petición no válida.'); }
}

/** Auditoría y notificaciones se acumulan y se escriben al final de la transacción: o se guarda todo, o nada. */
export function attachLog(ctx) {
  const audits = [], notes = [];
  ctx.audit = (action, module, entityId, summary, details = {}, actor = ctx.user) =>
    audits.push({ actor_id: actor?.id ?? null, actor_name: actor?.name || actor?.username || 'Sistema', actor_rank: actor?.rank_name ?? '—', ip: ctx.ip ?? null, action, module, entity_id: entityId ?? '', summary, details: JSON.stringify(details) });
  ctx.notify = (userId, title, body = '', link = '') => notes.push({ sql: 'SELECT ?1', v: [userId], title, body, link });
  ctx.notifyAll = (title, body = '', link = '') => notes.push({ sql: 'SELECT NULL', v: [], title, body, link });
  ctx.notifyPersonnel = (ids, title, body = '', link = '') => {
    const list = [ids].flat().filter((id) => id && id !== ctx.user?.personnel_id);
    if (list.length) notes.push({ sql: `SELECT id FROM users WHERE status='active' AND personnel_id IN (SELECT value FROM json_each(?1))`, v: [list], title, body, link });
  };
  ctx.notifyRole = (module, action, title, body = '', link = '') => notes.push({
    sql: `SELECT u.id FROM users u JOIN personnel p ON p.id=u.personnel_id LEFT JOIN rank_permissions rp ON rp.rank_id=p.rank_id AND rp.module=?1
          WHERE u.status='active' AND (p.rank_id=7 OR rp.can_${action}) AND u.id IS DISTINCT FROM ?2`, v: [module, ctx.user?.id ?? null], title, body, link });
  ctx.flush = async () => {
    for (const n of notes.splice(0)) {
      const k = n.v.length;
      await ctx.db.query(`INSERT INTO notifications (user_id,title,body,link) SELECT x.*, ?${k + 1}, ?${k + 2}, ?${k + 3} FROM (${n.sql}) x`, [...n.v, n.title, n.body, n.link]);
    }
    for (const a of audits.splice(0)) await appendAudit(ctx.db, a);
  };
}
