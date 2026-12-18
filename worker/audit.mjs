// Auditoría encadenada: cada asiento incluye la huella SHA-256 del anterior.
import { sha256 } from './security.mjs';
const ZERO = '0'.repeat(64);
const digest = (r) => sha256(JSON.stringify([r.prev_hash, r.seq, r.created_at, r.actor_id, r.actor_name, r.actor_rank, r.ip, r.action, r.module, r.entity_id, r.summary, r.details]));

export async function appendAudit(db, e) {
  const last = db.raw('SELECT seq, hash FROM audit_logs ORDER BY seq DESC LIMIT 1')[0];
  const r = { ...e, seq: (last?.seq ?? 0) + 1, created_at: new Date().toISOString(), prev_hash: last?.hash ?? ZERO };
  await db.query('INSERT INTO audit_logs (seq,created_at,actor_id,actor_name,actor_rank,ip,action,module,entity_id,summary,details,prev_hash,hash) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)',
    [r.seq, r.created_at, r.actor_id, r.actor_name, r.actor_rank, r.ip, r.action, r.module, r.entity_id, r.summary, r.details, r.prev_hash, digest(r)]);
}
export function verifyAudit(db) {
  let prev = ZERO, n = 0;
  for (let from = 0; ;) {
    const rows = db.raw('SELECT * FROM audit_logs WHERE seq > ?1 ORDER BY seq LIMIT 1000', [from]);
    for (const r of rows) {
      n++;
      if (r.seq !== n || r.prev_hash !== prev || r.hash !== digest(r)) return { ok: false, count: n, broken_at: r.seq };
      prev = r.hash; from = r.seq;
    }
    if (rows.length < 1000) return { ok: true, count: n, broken_at: null };
  }
}
