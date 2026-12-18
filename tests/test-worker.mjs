// Solo para las pruebas: añade acceso directo a la base de datos. Nunca se despliega (wrangler.jsonc apunta a worker/index.mjs).
import { AsbDatabase, AsbFiles } from '../worker/index.mjs';
export { AsbFiles };
export class TestDatabase extends AsbDatabase {
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith('/__test/')) { const r = new Request(req); r.headers.set('cf-connecting-ip', req.headers.get('x-test-ip') || '10.9.9.9'); return super.fetch(r); }
    const body = await req.json();
    try {
      if (pathname === '/__test/sql') return Response.json({ rows: await this.db.rows(body.sql, body.params) });
      if (pathname === '/__test/env') { this.context.env = { ...this.context.env, ...body }; return Response.json({}); }
      if (pathname === '/__test/daily') return Response.json(await this.daily());
    } catch (e) { return Response.json({ error: e.message }, { status: 500 }); }
  }
}
export default { fetch: (req, env) => env.ASB_DB.get(env.ASB_DB.idFromName('asb')).fetch(req) };
