// Almacén privado de archivos: un Durable Object con SQLite. No tiene dirección pública; solo lo usa la base de datos del ASB.
import { DurableObject } from 'cloudflare:workers';
const CHUNK = 1024 * 1024;

export class AsbFiles extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (key text NOT NULL, n integer NOT NULL, data blob NOT NULL, PRIMARY KEY (key, n)) WITHOUT ROWID');
  }
  put(key, buffer) {
    this.ctx.storage.transactionSync(() => { this.delete(key); for (let n = 0, i = 0; i < buffer.byteLength; n++, i += CHUNK) this.sql.exec('INSERT INTO chunks VALUES (?,?,?)', key, n, buffer.slice(i, i + CHUNK)); });
  }
  get(key) {
    const parts = this.sql.exec('SELECT data FROM chunks WHERE key=? ORDER BY n', key).toArray().map((r) => new Uint8Array(r.data));
    if (!parts.length) return null;
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let i = 0;
    for (const p of parts) { out.set(p, i); i += p.length; }
    return out.buffer;
  }
  delete(key) { this.sql.exec('DELETE FROM chunks WHERE key=?', key); }
  list() { return this.sql.exec('SELECT key FROM chunks WHERE n=0').toArray().map((r) => r.key); }
}
