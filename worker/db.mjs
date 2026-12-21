// Acceso a la base SQLite del Durable Object, con la misma interfaz en toda la aplicación.
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;
// SQLite guarda los booleanos como 0/1 y el JSON como texto: aquí se devuelven con su tipo.
const BOOL = new Set(['is_founder', 'must_change_password', 'remember', 'model_pending', 'requires_armament', 'active', 'pinned', 'read', 'broadcast', 'current', 'touch', 'as_pilot', 'same_aircraft', 'fto_designated',
  'can_view', 'can_create', 'can_edit', 'can_delete', 'can_approve', 'view', 'create', 'edit', 'delete', 'approve']);
const JSONC = new Set(['value', 'details', 'counts', 'permissions', 'crew', 'members', 'personnel', 'aircraft', 'files', 'evaluations', 'specializations']);

function typed(row) {
  for (const k in row) {
    const v = row[k];
    if (v === null) continue;
    if (BOOL.has(k)) row[k] = Boolean(v);
    else if (JSONC.has(k) && typeof v === 'string' && (v[0] === '{' || v[0] === '[')) row[k] = JSON.parse(v);
  }
  return row;
}
const bind = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : Array.isArray(v) ? JSON.stringify(v) : v);

export function createDb(storage) {
  const { sql } = storage;
  const run = (text, values = []) => sql.exec(text.replaceAll('now()', NOW), ...values.map(bind));
  const db = {
    raw: (t, v) => run(t, v).toArray(),
    rows: async (t, v) => run(t, v).toArray().map(typed),
    one: async (t, v) => { const r = run(t, v).toArray()[0]; return r ? typed(r) : null; },
    query: async (t, v) => { run(t, v).toArray(); },
    columns: (table) => run(`SELECT * FROM ${table} LIMIT 0`).columnNames,
    /** Todo o nada: si la función falla, no queda ningún cambio. */
    tx: (fn) => storage.transaction(() => fn(db)),
    /** Siguiente código correlativo, por ejemplo V-00012. */
    code: async (name, prefix, width) => prefix + String((await db.one('UPDATE counters SET value = value + 1 WHERE name=?1 RETURNING value', [name])).value).padStart(width, '0'),
  };
  return db;
}

/** Aplica en orden las migraciones pendientes, cada una en su propia transacción. */
export function migrate(storage, migrations) {
  storage.sql.exec('CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at text NOT NULL)');
  const done = new Set(storage.sql.exec('SELECT name FROM _migrations').toArray().map((r) => r.name));
  for (const [name, text] of migrations) {
    if (done.has(name)) continue;
    storage.transactionSync(() => { storage.sql.exec(text).toArray(); storage.sql.exec(`INSERT INTO _migrations VALUES (?, ${NOW})`, name); });
  }
}
