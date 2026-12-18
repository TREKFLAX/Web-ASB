// Tareas diarias: copia automática, avisos de vencimiento y limpieza. Las lanza el cron del Worker.
import { store } from './blobs.mjs';
import { attachLog } from './router.mjs';
import { createBackup } from './backup.mjs';
import { setting } from './session.mjs';

export const runDaily = (context) => context.lock(async () => {
  const { db } = context; context.epoch++;
  const ctx = { db, user: null, ip: null }; attachLog(ctx);
  const cfg = await setting(db, 'backups'), out = {};
  if (!(await db.one('SELECT 1 FROM users WHERE is_founder'))) return { skipped: 'sistema sin inicializar' };
  const blobs = store(context, 'backups');
  if (cfg.automatic) {
    const b = await createBackup(db, blobs, { kind: 'automática', by: 'Sistema' });
    ctx.audit('COPIA_AUTOMATICA', 'backups', b.id, `Copia automática de ${(b.size / 1024).toFixed(1)} KB`, { sha256: b.sha256 });
    const old = await db.rows(`DELETE FROM backups WHERE kind='automática' AND id NOT IN (SELECT id FROM backups WHERE kind='automática' ORDER BY created_at DESC LIMIT ?1) RETURNING blob_key`, [cfg.keep]);
    for (const o of old) await blobs.delete(o.blob_key);
    Object.assign(out, { backup: b.id, pruned: old.length });
  }
  const { certification_days: days } = await setting(db, 'alerts');
  const exp = await db.rows(`SELECT pc.id, pc.personnel_id, pc.expires_on, c.code, p.name FROM personnel_certifications pc JOIN certifications c ON c.id=pc.certification_id JOIN personnel p ON p.id=pc.personnel_id
    WHERE p.status<>'Baja' AND pc.status='Vigente' AND pc.alerted_at IS NULL AND pc.expires_on <= date('now', '+' || ?1 || ' days')`, [days]);
  if (exp.length) await db.query('UPDATE personnel_certifications SET alerted_at=now() WHERE id IN (SELECT value FROM json_each(?1))', [exp.map((e) => e.id)]);
  for (const e of exp) ctx.notifyPersonnel(e.personnel_id, `Tu certificación ${e.code} vence el ${e.expires_on.split('-').reverse().join('/')}`, 'Solicita la renovación a un instructor.', '#/perfil');
  if (exp.length) ctx.notifyRole('certifications', 'edit', `${exp.length} certificación(es) próximas a vencer`, exp.map((e) => `${e.name} (${e.code})`).join(', ').slice(0, 400), '#/certificaciones');
  await ctx.flush();
  await db.query('DELETE FROM sessions WHERE expires_at<now()');
  await db.query('DELETE FROM rate_limits WHERE reset_at<now()');
  await db.query(`DELETE FROM notifications WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-180 days')`);
  const files = store(context, 'files');
  const gone = await db.rows(`SELECT id, blob_key FROM files WHERE deleted_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days') LIMIT 100`);
  for (const f of gone) { await files.delete(f.blob_key); await db.query('DELETE FROM files WHERE id=?1', [f.id]); }
  return { ...out, expiring: exp.length, purged_files: gone.length };
});
