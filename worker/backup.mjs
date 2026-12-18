// Copias de seguridad: instantánea coherente de la base de datos, comprimida y con huella SHA-256, en un almacén privado aparte.
import { gzipSync, gunzipSync } from 'node:zlib';
import { sha256 } from './security.mjs';
import { bad } from './http.mjs';

export const FORMAT = 'ASB-BACKUP', SCHEMA = 'cf-0005';
// Orden de inserción que respeta las claves foráneas. No se incluyen sesiones, límites de intentos ni la auditoría (que nunca se sobrescribe).
export const TABLES = ['ranks', 'rank_permissions', 'specializations', 'personnel', 'personnel_specializations', 'users', 'files', 'profiles', 'membership_applications', 'personnel_events',
  'fleet', 'fleet_crew', 'fleet_maintenance', 'operations', 'operation_personnel', 'operation_aircraft', 'flight_logs', 'certifications', 'personnel_certifications', 'academy_courses', 'academy_records',
  'academy_evaluations', 'discipline_records', 'documents', 'armament_authorizations', 'announcements', 'announcement_reads', 'calendar_events', 'notifications', 'notification_reads', 'system_settings',
  'unit_reports', 'unit_report_personnel', 'gallery_posts', 'gallery_comments', 'gallery_likes', 'shifts', 'sanction_posts', 'suggestions', 'suggestion_votes'];
const ADDED_IN_4 = ['unit_reports', 'unit_report_personnel', 'gallery_posts', 'gallery_comments', 'gallery_likes'], ADDED_IN_5 = ['shifts', 'sanction_posts', 'suggestions', 'suggestion_votes'];
// Tablas que una copia de una versión anterior no trae: se restauran vacías.
const MISSING = { 'cf-0003': [...ADDED_IN_4, ...ADDED_IN_5], 'cf-0004': ADDED_IN_5 };
// Valores por defecto que una copia anterior a la versión 4 no trae.
const DEFAULTS_4 = [
  `INSERT OR IGNORE INTO rank_permissions (rank_id, module, can_view, can_create, can_edit, can_delete, can_approve) VALUES (7,'logbook',1,1,1,1,1),(6,'logbook',1,1,1,1,1),(5,'logbook',1,1,1,0,1),(4,'logbook',1,1,0,0,0),(3,'logbook',1,1,0,0,0),(2,'logbook',1,1,0,0,0),(1,'logbook',1,1,0,0,0),
    (7,'gallery',1,1,1,1,1),(6,'gallery',1,1,1,1,1),(5,'gallery',1,1,1,1,0),(4,'gallery',1,1,0,1,0),(3,'gallery',1,1,0,0,0),(2,'gallery',1,1,0,0,0),(1,'gallery',1,1,0,0,0)`,
  `INSERT OR IGNORE INTO system_settings (key, value) VALUES ('departments', '{"text":"Parks\\nFish\\nHPS"}')`,
  `INSERT OR IGNORE INTO rank_permissions (rank_id, module, can_view, can_create, can_edit, can_delete, can_approve) VALUES (7,'sanctions',1,1,1,1,1),(6,'sanctions',1,1,1,1,1),(5,'sanctions',1,1,1,0,0),(4,'sanctions',1,0,0,0,0),(3,'sanctions',1,0,0,0,0),(2,'sanctions',1,0,0,0,0),(1,'sanctions',1,0,0,0,0),
    (7,'suggestions',1,1,1,1,1),(6,'suggestions',1,1,1,1,1),(5,'suggestions',1,1,0,0,0),(4,'suggestions',1,1,0,0,0),(3,'suggestions',1,1,0,0,0),(2,'suggestions',1,1,0,0,0),(1,'suggestions',1,1,0,0,0)`,
];

const GENERATED = { flight_logs: ['duration_minutes'] };
/** Solo se llama con la cola bloqueada, así que nadie escribe mientras se leen las tablas. */
export async function createBackup(db, blobs, { kind, by }) {
  const data = {};
  for (const n of TABLES) data[n] = db.raw(`SELECT * FROM ${n}`).map((r) => { for (const c of GENERATED[n] ?? []) delete r[c]; return r; });
  const audit = db.raw('SELECT seq, created_at, actor_name, actor_rank, action, module, summary, hash FROM audit_logs ORDER BY seq DESC LIMIT 5000');
  const counts = Object.fromEntries(TABLES.map((n) => [n, data[n].length]));
  const created_at = new Date().toISOString();
  const body = { format: FORMAT, schema: SCHEMA, created_at, created_by: by, kind, counts, checksum: sha256(JSON.stringify(data)), data, audit_reference: audit };
  const gz = gzipSync(Buffer.from(JSON.stringify(body)));
  const key = `${created_at.slice(0, 10)}/${created_at.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}.json.gz`;
  await blobs.set(key, gz);
  return db.one('INSERT INTO backups (kind,blob_key,sha256,size,schema_version,counts,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7) RETURNING id, kind, blob_key, sha256, size, created_at', [kind, key, sha256(gz), gz.length, SCHEMA, JSON.stringify(counts), by]);
}

export function readBackup(buffer, expectedSha) {
  const buf = Buffer.from(buffer);
  if (expectedSha && sha256(buf) !== expectedSha) throw bad('La copia está dañada: su huella SHA-256 no coincide con la registrada.');
  let b;
  try { b = JSON.parse((buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf, { maxOutputLength: 64 * 1024 * 1024 }) : buf).toString('utf8')); } catch { throw bad('El archivo no es una copia de seguridad del ASB.'); }
  if (b?.format !== FORMAT || typeof b.data !== 'object' || !b.data) throw bad('El archivo no es una copia de seguridad del ASB.');
  const missing = MISSING[b.schema] ?? [];
  for (const n of missing) b.data[n] ??= [];   // las copias anteriores siguen sirviendo
  if (b.schema !== SCHEMA && !MISSING[b.schema]) throw bad(`La copia es de la versión de esquema ${b.schema} y el sistema usa la ${SCHEMA}.`);
  if (TABLES.some((n) => !Array.isArray(b.data[n]))) throw bad('La copia está incompleta: faltan tablas.');
  const original = Object.fromEntries(Object.entries(b.data).filter(([n]) => !missing.includes(n)));
  if (sha256(JSON.stringify(original)) !== b.checksum) throw bad('La copia está dañada o ha sido modificada: la suma de comprobación no coincide.');
  const f = b.data.users.filter((u) => u.is_founder);
  if (f.length !== 1 || b.data.personnel.find((p) => p.id === f[0].personnel_id)?.rank_id !== 7 || b.data.ranks.length !== 7) throw bad('La copia no contiene una cuenta fundadora válida.');
  return b;
}

/** Guarda primero el estado actual y sustituye los datos en una única transacción: si algo falla, todo queda como estaba. */
export async function restoreBackup(db, blobs, backup, by, after) {
  const previous = await createBackup(db, blobs, { kind: 'previa a restauración', by });
  const used = db.raw(`SELECT key FROM system_settings WHERE key LIKE 'used:%'`);
  await db.tx(async () => {
    await db.query(`INSERT INTO maintenance_flags VALUES ('restoring')`);
    await db.query('DELETE FROM sessions');
    for (const n of [...TABLES].reverse()) await db.query(`DELETE FROM ${n}`);
    await db.query('DELETE FROM flight_totals');            // los vuelos restaurados vuelven a calcularlos
    for (const n of TABLES) {
      const cols = db.columns(n).filter((c) => !(GENERATED[n] ?? []).includes(c));
      const text = `INSERT INTO ${n} (${cols.map((c) => `"${c}"`)}) VALUES (${cols.map((_, i) => `?${i + 1}`)})`;
      for (const row of backup.data[n]) await db.query(text, cols.map((c) => row[c]));
    }
    for (const { key } of used) await db.query(`INSERT INTO system_settings (key,value) VALUES (?1,'true') ON CONFLICT DO NOTHING`, [key]);
    for (const [name, table] of [['flight', 'flight_logs'], ['operation', 'operations'], ['discipline', 'discipline_records']])
      await db.query(`UPDATE counters SET value = max(value, coalesce((SELECT max(CAST(substr(code, instr(code,'-')+1) AS integer)) FROM ${table}), 0)) WHERE name=?1`, [name]);
    for (const q of DEFAULTS_4) await db.query(q);
    await db.query('DELETE FROM maintenance_flags');
    await after(previous);
  });
  return previous;
}
