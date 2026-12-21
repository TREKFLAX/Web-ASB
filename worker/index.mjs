// Entrada en Cloudflare. El Worker solo reparte: toda la aplicación se ejecuta dentro del Durable Object, junto a sus datos.
import { DurableObject } from 'cloudflare:workers';
import { handle } from './app.mjs';
import { handleSetup } from './setup.mjs';
import { runDaily } from './daily.mjs';
import { createDb, migrate } from './db.mjs';
import esquema from '../migrations/0001_esquema.sql';
import integridad from '../migrations/0002_integridad.sql';
import datos from '../migrations/0003_datos_iniciales.sql';
import novedades from '../migrations/0004_novedades_galeria.sql';
import turnos from '../migrations/0005_turnos_sanciones_sugerencias.sql';
import reforma from '../migrations/0006_reforma_operativa.sql';
import manualOperativo from '../migrations/0007_manual_operativo.sql';
import permisosFto from '../migrations/0008_permisos_fto_supervision.sql';

export { AsbFiles } from './files-object.mjs';
// Los cambios de esquema se añaden al final, en un archivo nuevo. No edites los ya publicados.
const MIGRATIONS = [['0001_esquema', esquema], ['0002_integridad', integridad], ['0003_datos_iniciales', datos], ['0004_novedades_galeria', novedades], ['0005_turnos_sanciones_sugerencias', turnos], ['0006_reforma_operativa', reforma], ['0007_manual_operativo', manualOperativo], ['0008_permisos_fto_supervision', permisosFto]];

export class AsbDatabase extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    migrate(ctx.storage, MIGRATIONS);
    this.db = createDb(ctx.storage);
    this.queue = Promise.resolve();
    this.context = { env, db: this.db, lock: (fn) => this.lock(fn), epoch: 0, cache: new Map() };
  }
  /** Cada operación espera a la anterior: nunca hay dos transacciones entremezcladas. */
  lock(fn) { const p = this.queue.then(fn); this.queue = p.catch(() => {}); return p; }
  fetch(req) {
    const context = Object.assign(Object.create(this.context), { ip: req.headers.get('cf-connecting-ip') || 'desconocida', app: this.context });
    return new URL(req.url).pathname === '/setup/init' ? handleSetup(req, context) : handle(req, context);
  }
  daily() { return runDaily(this.context); }
}
const main = (env) => env.ASB_DB.get(env.ASB_DB.idFromName('asb'), { locationHint: 'weur' });

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith('/api/') && pathname !== '/setup/init') return new Response('No encontrado', { status: 404 });
    try { return await main(env).fetch(req); } catch (e) {
      console.error('[worker]', e);
      return Response.json({ error: /exceeded|limit/i.test(e.message) ? 'Se ha alcanzado el límite diario gratuito de Cloudflare. El servicio vuelve a las 00:00 UTC.' : 'El servidor no ha respondido. Vuelve a intentarlo.' }, { status: 503 });
    }
  },
  async scheduled(event, env) { console.log('[tareas diarias]', JSON.stringify(await main(env).daily())); },
};
