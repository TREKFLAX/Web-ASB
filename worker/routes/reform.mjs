// Módulos de reforma operativa: doble aprobación de artillado, FTO, SAR, marítimo y control Helicam.
import { route } from '../router.mjs';
import { bad, conflict, forbidden, notFound, stale } from '../http.mjs';
import { t, common, parse } from '../validate.mjs';
import { mustManage } from '../permissions.mjs';
import { getTarget, event } from './personnel.mjs';

const today = () => new Date().toISOString().slice(0, 10);
const isHead = (u) => [6, 7].includes(Number(u?.rank_id));
const requireHead = (u) => { if (!isHead(u)) throw forbidden('Esta decisión está reservada a Chief Air y Deputy Chief Air.'); };
const rankLabel = (u) => Number(u?.rank_id) === 7 ? 'Chief Air' : Number(u?.rank_id) === 6 ? 'Deputy Chief Air' : 'Rango no autorizado';
const cert = async (db, personId, code) => db.one(`SELECT pc.id,pc.status,pc.expires_on,c.code,c.name FROM personnel_certifications pc JOIN certifications c ON c.id=pc.certification_id WHERE pc.personnel_id=?1 AND c.code=?2 AND pc.status='Vigente' AND (pc.expires_on IS NULL OR pc.expires_on>=date('now')) ORDER BY pc.created_at DESC LIMIT 1`, [personId, code]);
const attachedDocument = async (db, id) => db.one(`SELECT d.id,d.code,d.title FROM documents d WHERE d.id=?1 AND d.category='Autorización' AND d.status='Vigente' AND EXISTS (SELECT 1 FROM files f WHERE f.entity_type='document' AND f.entity_id=d.id AND f.deleted_at IS NULL)`, [id]);
const logEvent = (ctx, personId, kind, detail) => event(ctx, personId, kind, detail);

/* ---------------- ARTILLADO: autorización especial por operación y doble firma ---------------- */
route('GET', '/armament', { perm: ['armament', 'view'] }, async ({ db }) => {
  const requests = await db.rows(`SELECT q.*,d.code AS document_code,d.title AS document_title,o.code AS operation_code,o.title AS operation_title,
      f.callsign,p.name AS responsible,p.badge AS responsible_badge,
      coalesce(ru.name,qu.username) AS requester,
      coalesce(cu.name,cuu.username) AS chief_approver,
      coalesce(du.name,duu.username) AS deputy_approver
    FROM armament_requests q JOIN documents d ON d.id=q.document_id JOIN operations o ON o.id=q.operation_id
    JOIN fleet f ON f.id=q.fleet_id JOIN personnel p ON p.id=q.responsible_id
    LEFT JOIN users qu ON qu.id=q.requested_by LEFT JOIN personnel ru ON ru.id=qu.personnel_id
    LEFT JOIN users cuu ON cuu.id=q.chief_approved_by LEFT JOIN personnel cu ON cu.id=cuu.personnel_id
    LEFT JOIN users duu ON duu.id=q.deputy_approved_by LEFT JOIN personnel du ON du.id=duu.personnel_id
    ORDER BY q.created_at DESC LIMIT 500`);
  const history = await db.rows(`SELECT a.*,d.code AS document_code,d.title AS document_title,p.name AS responsible,p.badge AS responsible_badge,
      o.code AS operation_code,f.callsign,
      CASE WHEN a.active=1 AND a.expires_at IS NOT NULL AND a.expires_at<=now() THEN 'Caducada' WHEN a.active=1 AND a.starts_at IS NOT NULL AND a.starts_at>now() THEN 'Programada' WHEN a.active=1 THEN 'Vigente' ELSE 'Revocada' END AS effective_status
    FROM armament_authorizations a JOIN documents d ON d.id=a.document_id JOIN personnel p ON p.id=a.responsible_id
    LEFT JOIN operations o ON o.id=a.operation_id LEFT JOIN fleet f ON f.id=a.fleet_id ORDER BY a.created_at DESC LIMIT 500`);
  return {
    global_suspended: true,
    active_special_uses: history.filter((x) => x.active && x.expires_at > new Date().toISOString()).length,
    requests, history,
    documents: await db.rows(`SELECT d.id,d.code,d.title FROM documents d WHERE d.category='Autorización' AND d.status='Vigente' AND EXISTS (SELECT 1 FROM files f WHERE f.entity_type='document' AND f.entity_id=d.id AND f.deleted_at IS NULL) ORDER BY d.code`),
    operations: await db.rows(`SELECT id,code,title,status FROM operations WHERE status IN ('Planificada','En curso') ORDER BY starts_at DESC LIMIT 200`),
    fleet: await db.rows(`SELECT id,callsign,game_model,status FROM fleet WHERE status IN ('Operativa','En vuelo') ORDER BY callsign`),
  };
});

route('POST', '/armament/authorize', { perm: ['armament', 'approve'] }, async () => {
  throw conflict('La autorización directa está deshabilitada. Crea una solicitud vinculada a una operación y requiere las dos aprobaciones de la cúpula.');
});

route('POST', '/armament/requests', { perm: ['armament', 'create'] }, async (ctx) => {
  const { db, user } = ctx;
  const d = parse(ctx.body, {
    document_id: t.uuid({ req: true }), reference: t.text(80, { req: true, min: 3 }),
    operation_id: t.uuid({ req: true }), fleet_id: t.uuid({ req: true }), responsible_id: t.uuid({ req: true }),
    purpose: t.text(1000, { req: true, min: 10 }), scope: t.text(1000, { req: true, min: 5 }),
    starts_at: t.datetime({ req: true }), expires_at: t.datetime({ req: true }),
  });
  const doc = await attachedDocument(db, d.document_id);
  if (!doc) throw bad('Revisa los campos marcados.', { document_id: 'Adjunta un documento oficial vigente de categoría Autorización.' });
  const op = await db.one('SELECT id,code,status FROM operations WHERE id=?1', [d.operation_id]);
  if (!op || !['Planificada','En curso'].includes(op.status)) throw conflict('La solicitud debe vincularse a una operación planificada o en curso.');
  const aircraft = await db.one('SELECT id,callsign,status FROM fleet WHERE id=?1', [d.fleet_id]);
  if (!aircraft || !['Operativa','En vuelo'].includes(aircraft.status)) throw conflict('La aeronave no está disponible para esta solicitud.');
  const target = await getTarget(db, d.responsible_id);
  mustManage(user, target);
  if (target.status !== 'Activo') throw conflict('El responsable debe estar activo.');
  if (!(await cert(db, d.responsible_id, 'AD-ARTILLADO'))) throw conflict('El responsable debe tener AD-ARTILLADO vigente. La certificación no sustituye la autorización especial de esta operación.');
  if (d.expires_at <= d.starts_at) throw bad('Revisa los campos marcados.', { expires_at: 'La hora de expiración debe ser posterior al inicio.' });
  const duration = (Date.parse(d.expires_at) - Date.parse(d.starts_at)) / 3600000;
  if (duration > 6) throw bad('Revisa los campos marcados.', { expires_at: 'Una autorización especial no puede superar seis horas. Divide la actividad en solicitudes distintas.' });
  if (Date.parse(d.starts_at) < Date.now() - 300000 || Date.parse(d.starts_at) > Date.now() + 7 * 86400000) throw bad('Revisa los campos marcados.', { starts_at: 'El inicio debe estar entre ahora y los próximos siete días.' });
  const code = await db.code('armament_request', 'ART-REQ-', 4);
  const q = await db.one(`INSERT INTO armament_requests (code,document_id,reference,operation_id,fleet_id,responsible_id,requested_by,purpose,scope,starts_at,expires_at)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11) RETURNING id,code,status`, [code,d.document_id,d.reference,d.operation_id,d.fleet_id,d.responsible_id,user.id,d.purpose,d.scope,d.starts_at,d.expires_at]);
  ctx.audit('ARTILLADO_SOLICITADO','armament',q.id,`Solicitud ${q.code} elevada para ${op.code}`,{reference:d.reference,aircraft:aircraft.callsign,responsible:target.name,operation:op.code});
  ctx.notifyRole('armament','approve','Solicitud de artillado especial',`${q.code}, operación ${op.code}. Requiere aprobación de Chief Air y Deputy Chief Air.`,'#/artillado');
  return q;
});

async function getArmamentRequest(db, id) {
  const q = await db.one('SELECT * FROM armament_requests WHERE id=?1', [id]);
  if (!q) throw notFound('No se encuentra la solicitud de artillado.');
  return q;
}
async function recheckArmamentRequest(db, q) {
  if (!(await attachedDocument(db, q.document_id))) throw conflict('El documento oficial ya no está vigente o no tiene un archivo adjunto.');
  const op = await db.one('SELECT status FROM operations WHERE id=?1', [q.operation_id]);
  if (!op || !['Planificada','En curso'].includes(op.status)) throw conflict('La operación vinculada ya no está abierta.');
  const f = await db.one('SELECT status FROM fleet WHERE id=?1', [q.fleet_id]);
  if (!f || !['Operativa','En vuelo'].includes(f.status)) throw conflict('La aeronave ya no está disponible.');
  const p = await getTarget(db, q.responsible_id);
  if (p.status !== 'Activo' || !(await cert(db, p.id, 'AD-ARTILLADO'))) throw conflict('El responsable ya no cumple los requisitos de personal y certificación.');
  if (q.expires_at <= new Date().toISOString()) throw conflict('La ventana de uso especial ya ha expirado.');
}
route('POST', '/armament/requests/:id/approve', { perm: ['armament', 'approve'] }, async (ctx) => {
  const { db, user } = ctx; requireHead(user);
  const q = await getArmamentRequest(db, ctx.params.id);
  if (q.status !== 'Pendiente') throw conflict('Solo se pueden aprobar solicitudes pendientes.');
  if (q.requested_by === user.id) throw forbidden('Quien solicita no puede aprobar su propia solicitud.');
  const isChief = Number(user.rank_id) === 7, col = isChief ? 'chief_approved_by' : 'deputy_approved_by', at = isChief ? 'chief_approved_at' : 'deputy_approved_at';
  if (q[col]) throw conflict(`La aprobación de ${rankLabel(user)} ya está registrada.`);
  const other = isChief ? q.deputy_approved_by : q.chief_approved_by;
  if (other && other === user.id) throw forbidden('Las dos aprobaciones deben proceder de cuentas distintas.');
  await recheckArmamentRequest(db, q);
  const d = parse(ctx.body || {}, { note: t.text(500) });
  await db.query(`UPDATE armament_requests SET ${col}=?2,${at}=now(),decision_reason=CASE WHEN ?3<>'' THEN ?3 ELSE decision_reason END WHERE id=?1`, [q.id,user.id,d.note]);
  const chief = isChief ? user.id : q.chief_approved_by, deputy = isChief ? q.deputy_approved_by : user.id;
  if (chief && deputy) {
    if (chief === deputy || chief === q.requested_by || deputy === q.requested_by) throw forbidden('Solicitante y dos aprobadores deben ser cuentas distintas.');
    const concurrent = await db.one("SELECT id,reference FROM armament_authorizations WHERE active=1 AND expires_at>now() LIMIT 1");
    if (concurrent) throw conflict(`Ya existe una autorización especial activa o programada (${concurrent.reference}). Revócala o espera a que caduque antes de aprobar otra.`);
    const request = await getArmamentRequest(db, q.id);
    await recheckArmamentRequest(db, request);
    const auth = await db.one(`INSERT INTO armament_authorizations (document_id,reference,responsible_id,authorized_on,notes,registered_by,request_id,operation_id,fleet_id,starts_at,expires_at,purpose,scope,chief_approved_by,deputy_approved_by)
      VALUES (?1,?2,?3,date(?4),?5,?6,?7,?8,?9,?4,?10,?11,?12,?13,?14) RETURNING id`,
      [q.document_id,q.reference,q.responsible_id,q.starts_at,`Doble aprobación registrada. ${q.purpose}`,user.id,q.id,q.operation_id,q.fleet_id,q.expires_at,q.purpose,q.scope,chief,deputy]);
    await db.query("UPDATE armament_requests SET status='Aprobada' WHERE id=?1", [q.id]);
    ctx.audit('ARTILLADO_DOBLE_APROBACION','armament',q.id,`Solicitud ${q.code} autorizada por Chief Air y Deputy Chief Air`,{authorization_id:auth.id,chief,deputy,starts_at:q.starts_at,expires_at:q.expires_at});
    ctx.notify(q.requested_by,'Solicitud de artillado aprobada',`${q.code}: autorización especial limitada a la operación, aeronave, responsable y horario indicados.`,'#/artillado');
    ctx.notifyRole('armament','view','Autorización especial registrada',`${q.code} quedó autorizada tras doble aprobación.`,'#/artillado');
    return { ok:true, complete:true, authorization_id:auth.id };
  }
  ctx.audit('ARTILLADO_APROBACION_PARCIAL','armament',q.id,`${rankLabel(user)} registró su aprobación para ${q.code}`,{rank_id:user.rank_id,note:d.note});
  ctx.notifyRole('armament','view',`Falta una aprobación para ${q.code}`,`La solicitud ya tiene una firma. La segunda debe proceder del otro miembro de la cúpula.`,'#/artillado');
  return { ok:true, complete:false, pending: isChief ? 'Deputy Chief Air' : 'Chief Air' };
});
route('POST', '/armament/requests/:id/reject', { perm: ['armament', 'approve'] }, async (ctx) => {
  requireHead(ctx.user);
  const q = await getArmamentRequest(ctx.db, ctx.params.id);
  if (q.requested_by === ctx.user.id) throw forbidden('Quien solicita no puede resolver su propia solicitud.');
  if (q.status !== 'Pendiente') throw conflict('La solicitud ya no está pendiente.');
  const d = parse(ctx.body, { reason: t.text(800,{req:true,min:5}) });
  await ctx.db.query("UPDATE armament_requests SET status='Rechazada',rejected_by=?2,rejected_at=now(),decision_reason=?3 WHERE id=?1",[q.id,ctx.user.id,d.reason]);
  ctx.audit('ARTILLADO_RECHAZADO','armament',q.id,`Solicitud ${q.code} rechazada por ${rankLabel(ctx.user)}`,{reason:d.reason});
  ctx.notify(q.requested_by,'Solicitud de artillado rechazada',`${q.code}: ${d.reason}`,'#/artillado');
});
route('POST', '/armament/requests/:id/revoke', { perm: ['armament', 'approve'] }, async (ctx) => {
  requireHead(ctx.user);
  const q = await getArmamentRequest(ctx.db, ctx.params.id);
  if (q.requested_by === ctx.user.id) throw forbidden('Quien solicita no puede revocar su propia solicitud.');
  if (q.status !== 'Aprobada') throw conflict('Solo se puede revocar una solicitud ya aprobada.');
  const d = parse(ctx.body,{reason:t.text(800,{req:true,min:5})});
  await ctx.db.query("UPDATE armament_requests SET status='Revocada',revoked_by=?2,revoked_at=now(),decision_reason=?3 WHERE id=?1",[q.id,ctx.user.id,d.reason]);
  await ctx.db.query("UPDATE armament_authorizations SET active=0,revoked_at=now(),revoked_by=?2,revoke_reason=?3 WHERE request_id=?1 AND active=1",[q.id,ctx.user.id,d.reason]);
  ctx.audit('ARTILLADO_REVOCADO','armament',q.id,`Autorización especial ${q.code} revocada`,{reason:d.reason});
  ctx.notify(q.requested_by,'Autorización especial revocada',`${q.code}: ${d.reason}`,'#/artillado');
});
route('POST', '/armament/suspend', { perm: ['armament', 'approve'] }, async (ctx) => {
  requireHead(ctx.user);
  const d = parse(ctx.body,{reason:t.text(1000,{req:true,min:5})});
  const auths = await ctx.db.rows('UPDATE armament_authorizations SET active=0,revoked_at=now(),revoked_by=?1,revoke_reason=?2 WHERE active=1 RETURNING request_id,reference',[ctx.user.id,d.reason]);
  await ctx.db.query("UPDATE armament_requests SET status='Revocada',revoked_by=?1,revoked_at=now(),decision_reason=?2 WHERE status='Aprobada'",[ctx.user.id,d.reason]);
  ctx.audit('ARTILLADO_SUSPENDIDO','armament','global',`La cúpula suspendió todas las autorizaciones especiales activas`,{reason:d.reason,count:auths.length});
  ctx.notifyRole('armament','view','Suspensión de autorizaciones especiales',d.reason,'#/artillado');
  return {revoked:auths.length};
});

/* ---------------- FTO: designación y evaluación periódica ---------------- */
route('GET','/fto',{perm:['academy','view']},async({db})=>({
  members:await db.rows(`SELECT p.id,p.badge,p.name,p.callsign,p.rank_id,r.name AS rank_name,p.status,p.fto_designated,p.fto_valid_until,
    (SELECT status FROM fto_reviews fr WHERE fr.personnel_id=p.id ORDER BY fr.created_at DESC LIMIT 1) AS last_review_status,
    (SELECT reviewed_on FROM fto_reviews fr WHERE fr.personnel_id=p.id ORDER BY fr.created_at DESC LIMIT 1) AS last_reviewed_on,
    CASE WHEN p.fto_designated=0 THEN 'No designado' WHEN p.fto_valid_until IS NOT NULL AND p.fto_valid_until>=date('now') THEN 'Apto' WHEN p.fto_valid_until IS NOT NULL AND p.fto_valid_until<date('now') THEN 'Caducado' WHEN (SELECT status FROM fto_reviews fr WHERE fr.personnel_id=p.id ORDER BY fr.created_at DESC LIMIT 1)='No apto' THEN 'No apto' ELSE 'Pendiente de evaluación' END AS fto_status
    FROM personnel p JOIN ranks r ON r.id=p.rank_id WHERE p.rank_id>=4 AND p.status<>'Baja' ORDER BY p.fto_designated DESC,p.rank_id DESC,p.name`),
  reviews:await db.rows(`SELECT v.*,p.name AS member,p.badge,coalesce(ep.name,u.username) AS evaluator FROM fto_reviews v JOIN personnel p ON p.id=v.personnel_id LEFT JOIN users u ON u.id=v.evaluator_id LEFT JOIN personnel ep ON ep.id=u.personnel_id ORDER BY v.created_at DESC LIMIT 500`),
}));
route('POST','/fto/:id/designate',{perm:['academy','approve']},async(ctx)=>{
  requireHead(ctx.user);
  const p=await getTarget(ctx.db,ctx.params.id);
  mustManage(ctx.user,p);
  if(p.rank_id<4 || p.status!=='Activo') throw conflict('Solo se puede designar FTO a un Flight Instructor o superior que esté activo.');
  const d=parse(ctx.body,{designated:t.bool(),reason:t.text(500,{req:true,min:5})});
  await ctx.db.query('UPDATE personnel SET fto_designated=?2,fto_valid_until=NULL WHERE id=?1',[p.id,d.designated]);
  const ftoCert = await ctx.db.one("SELECT id FROM certifications WHERE code='FTO-CERT'");
  if (ftoCert) await ctx.db.query("UPDATE personnel_certifications SET status='Revocada',suspended_until=NULL,evaluation=trim(evaluation || ' [Requiere nueva evaluación FTO]') WHERE personnel_id=?1 AND certification_id=?2 AND status<>'Revocada'",[p.id,ftoCert.id]);
  await logEvent(ctx,p.id,'FTO',`${d.designated?'Designado; pendiente de evaluación':'Retirado'} como FTO. ${d.reason}`);
  ctx.audit(d.designated?'FTO_DESIGNADO':'FTO_RETIRADO','academy',p.id,`${p.name}: ${d.designated?'designación FTO':'retirada FTO'}`,{reason:d.reason});
  ctx.notifyPersonnel(p.id,d.designated?'Designación FTO':'Retirada FTO',d.reason,'#/fto');
});
route('POST','/fto/:id/reviews',{perm:['academy','approve']},async(ctx)=>{
  const {db,user}=ctx;
  if(user.rank_id<5) throw forbidden('Las reevaluaciones FTO las realiza Flight Supervisor o la cúpula.');
  const p=await getTarget(db,ctx.params.id); mustManage(user,p);
  if(!p.fto_designated || p.rank_id<4 || p.status!=='Activo') throw conflict('El miembro no está designado como FTO activo.');
  const d=parse(ctx.body,{manual_score:t.int(0,20,{req:true}),protocol_score:t.int(0,20,{req:true}),instruction_score:t.int(0,20,{req:true}),communication_score:t.int(0,20,{req:true}),records_score:t.int(0,20,{req:true}),notes:t.text(2000)});
  const total=d.manual_score+d.protocol_score+d.instruction_score+d.communication_score+d.records_score;
  const passed=total>=80 && Math.min(d.manual_score,d.protocol_score,d.instruction_score,d.communication_score,d.records_score)>=12;
  const code=await db.code('fto','FTO-',4),until=passed?new Date(Date.now()+90*86400000).toISOString().slice(0,10):null;
  const row=await db.one(`INSERT INTO fto_reviews (code,personnel_id,evaluator_id,manual_score,protocol_score,instruction_score,communication_score,records_score,total_score,status,valid_until,notes)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) RETURNING id,code,total_score,status,valid_until`,[code,p.id,user.id,d.manual_score,d.protocol_score,d.instruction_score,d.communication_score,d.records_score,total,passed?'Apto':'No apto',until,d.notes]);
  await db.query('UPDATE personnel SET fto_valid_until=?2 WHERE id=?1',[p.id,until]);
  const ftoCert = await db.one("SELECT id,validity_days FROM certifications WHERE code='FTO-CERT' AND active=1");
  if (ftoCert) {
    await db.query("UPDATE personnel_certifications SET status='Revocada',suspended_until=NULL,evaluation=trim(evaluation || ' [Sustituida por nueva evaluación FTO]') WHERE personnel_id=?1 AND certification_id=?2 AND status<>'Revocada'",[p.id,ftoCert.id]);
    if (passed) await db.query(`INSERT INTO personnel_certifications (personnel_id,certification_id,instructor_id,score,evaluation,issued_on,expires_on,status) VALUES (?1,?2,?3,?4,?5,date('now'),?6,'Vigente')`,[p.id,ftoCert.id,user.personnel_id,total,`Evaluación FTO ${row.code}: ${total}/100. ${d.notes}`,until]);
  }
  await logEvent(ctx,p.id,'Evaluación FTO',`${row.status}: ${total}/100${until?`, vigente hasta ${until}`:''}`);
  ctx.audit('FTO_EVALUADO','academy',row.id,`${p.name}: ${row.status} (${total}/100)`,{scores:d,valid_until:until});
  ctx.notifyPersonnel(p.id,`Evaluación FTO: ${row.status}`,`${total}/100. ${until?`Habilitación vigente hasta ${until}.`:'Debe completar reentrenamiento y reevaluación.'}`,'#/fto');
  return row;
});

/* ---------------- SAR: misiones y trazabilidad ---------------- */
const SAR_SELECT=`SELECT m.*,coalesce(p.name,'—') AS coordinator,p.badge AS coordinator_badge,f.callsign,
  coalesce((SELECT json_group_array(json_object('id',x.id,'badge',x.badge,'name',x.name,'duty',sp.duty) ORDER BY x.rank_id DESC,x.badge),'[]') FROM sar_mission_personnel sp JOIN personnel x ON x.id=sp.personnel_id WHERE sp.mission_id=m.id) AS personnel
  FROM sar_missions m JOIN personnel p ON p.id=m.coordinator_id LEFT JOIN fleet f ON f.id=m.fleet_id`;
const sarStatuses=['Planificada','Activada','En búsqueda','Rescate en curso','Finalizada','Cancelada'];
async function saveSarPeople(db,id,list){
  await db.query('DELETE FROM sar_mission_personnel WHERE mission_id=?1',[id]);
  for(const x of list) await db.query('INSERT INTO sar_mission_personnel(mission_id,personnel_id,duty) VALUES (?1,?2,?3)',[id,x.personnel_id,x.duty]);
}
route('GET','/sar',{perm:['operations','view']},({db})=>db.rows(`${SAR_SELECT} ORDER BY m.opened_at DESC LIMIT 500`));
route('POST','/sar',{perm:['operations','create']},async(ctx)=>{
  const {db,user}=ctx;
  const d=parse(ctx.body,{operation_id:t.uuid(),incident_type:t.oneOf(['Persona desaparecida','Accidente aéreo','Emergencia médica','Rescate acuático','Búsqueda terrestre','Otro'],{req:true}),priority:t.oneOf(['Baja','Media','Alta','Crítica'],{req:true}),opened_at:t.datetime({req:true}),location:t.text(160,{req:true,min:3}),reference_point:t.text(300),objective:t.text(1000,{req:true,min:5}),briefing:t.text(3000),coordinator_id:t.uuid({req:true}),fleet_id:t.uuid(),personnel:t.uuids(30)});
  const coord=await getTarget(db,d.coordinator_id);if(coord.status!=='Activo')throw conflict('El coordinador debe estar activo.');
  if(!(await cert(db,coord.id,'SAR-OPS')))throw conflict('El coordinador debe tener SAR-OPS vigente. Asigna y registra la certificación antes de activar la misión.');
  if(d.fleet_id){const f=await db.one('SELECT status FROM fleet WHERE id=?1',[d.fleet_id]);if(!f||!['Operativa','En vuelo'].includes(f.status))throw conflict('La aeronave seleccionada no está disponible.');}
  if(d.operation_id && !(await db.one('SELECT id FROM operations WHERE id=?1',[d.operation_id])))throw notFound('La operación vinculada no existe.');
  for(const id of d.personnel){const p=await getTarget(db,id);if(p.status!=='Activo')throw conflict(`${p.name} no está activo.`);}
  const code=await db.code('sar','SAR-',4);
  const m=await db.one(`INSERT INTO sar_missions(code,operation_id,incident_type,priority,opened_at,location,reference_point,objective,briefing,coordinator_id,fleet_id,created_by)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) RETURNING id,code,status`,[code,d.operation_id,d.incident_type,d.priority,d.opened_at,d.location,d.reference_point,d.objective,d.briefing,d.coordinator_id,d.fleet_id,user.id]);
  await saveSarPeople(db,m.id,d.personnel.map((personnel_id)=>({personnel_id,duty:'Tripulación'})));
  await logEvent(ctx,coord.id,'Misión SAR',`${code} creada como coordinador.`);
  ctx.audit('SAR_CREADA','operations',m.id,`${code}: ${d.incident_type}`,{priority:d.priority,location:d.location,personnel:d.personnel});
  ctx.notifyRole('operations','view',`Nueva misión SAR ${code}`,`${d.priority}: ${d.objective}`,'#/sar');
  return m;
});
route('PUT','/sar/:id',{perm:['operations','edit']},async(ctx)=>{
  const {db,user}=ctx; const old=await db.one('SELECT * FROM sar_missions WHERE id=?1',[ctx.params.id]);if(!old)throw notFound('Misión SAR no encontrada.');
  const d=parse(ctx.body,{status:t.oneOf(sarStatuses,{req:true}),priority:t.oneOf(['Baja','Media','Alta','Crítica'],{req:true}),location:t.text(160,{req:true,min:3}),reference_point:t.text(300),objective:t.text(1000,{req:true,min:5}),briefing:t.text(3000),result:t.text(3000),version:common.version()});
  if(d.version!==old.version)throw stale();
  if(['Finalizada','Cancelada'].includes(old.status))throw conflict('Una misión cerrada no puede modificarse.');
  if(d.status==='Finalizada' && d.result.trim().length<5)throw bad('Revisa los campos marcados.',{result:'Describe el resultado antes de finalizar.'});
  if(old.status==='Planificada' && !['Planificada','Activada','Cancelada'].includes(d.status))throw conflict('Primero activa la misión.');
  if(old.status==='Activada' && !['Activada','En búsqueda','Cancelada'].includes(d.status))throw conflict('La misión debe pasar a búsqueda antes del rescate.');
  if(old.status==='En búsqueda' && !['En búsqueda','Rescate en curso','Cancelada'].includes(d.status))throw conflict('Estado de misión no permitido.');
  if(old.status==='Rescate en curso' && !['Rescate en curso','Finalizada','Cancelada'].includes(d.status))throw conflict('Estado de misión no permitido.');
  await db.query(`UPDATE sar_missions SET status=?2,priority=?3,location=?4,reference_point=?5,objective=?6,briefing=?7,result=?8,closed_at=CASE WHEN ?2 IN ('Finalizada','Cancelada') THEN now() ELSE closed_at END WHERE id=?1`,[old.id,d.status,d.priority,d.location,d.reference_point,d.objective,d.briefing,d.result]);
  ctx.audit('SAR_ACTUALIZADA','operations',old.id,`${old.code}: ${old.status} → ${d.status}`,{priority:d.priority,result:d.result});
  ctx.notifyRole('operations','view',`Misión SAR ${old.code}: ${d.status}`,d.result || d.objective,'#/sar');
});

/* ---------------- Incidentes marítimos / persecución: apoyo aéreo coordinado ---------------- */
const MAR_ST=['Solicitada','En apoyo aéreo','Transferida','Finalizada','Cancelada'];
route('GET','/maritime',{perm:['operations','view']},async({db})=>db.rows(`SELECT m.*,f.callsign,p.name AS coordinator,p.badge AS coordinator_badge,o.code AS operation_code FROM maritime_pursuits m LEFT JOIN fleet f ON f.id=m.fleet_id JOIN personnel p ON p.id=m.coordinator_id LEFT JOIN operations o ON o.id=m.operation_id ORDER BY m.started_at DESC LIMIT 500`));
route('POST','/maritime',{perm:['operations','create']},async(ctx)=>{
  const {db,user}=ctx;const d=parse(ctx.body,{operation_id:t.uuid(),started_at:t.datetime({req:true}),location:t.text(160,{req:true,min:3}),vessel_description:t.text(800,{req:true,min:5}),fleet_id:t.uuid(),coordinator_id:t.uuid({req:true}),observation_notes:t.text(3000)});
  if(d.operation_id&&!(await db.one("SELECT id FROM operations WHERE id=?1 AND status IN ('Planificada','En curso')",[d.operation_id])))throw conflict('Vincula una operación planificada o en curso.');
  const p=await getTarget(db,d.coordinator_id);if(p.status!=='Activo')throw conflict('El coordinador debe estar activo.');
  if(!(await cert(db,p.id,'MAR-AIR')))throw conflict('El coordinador debe tener MAR-AIR vigente. Asigna y registra la certificación antes de crear el apoyo.');
  if(d.fleet_id){const f=await db.one('SELECT status FROM fleet WHERE id=?1',[d.fleet_id]);if(!f||!['Operativa','En vuelo'].includes(f.status))throw conflict('La aeronave no está disponible.');}
  const code=await db.code('maritime','MAR-',4),m=await db.one(`INSERT INTO maritime_pursuits(code,operation_id,started_at,location,vessel_description,fleet_id,coordinator_id,observation_notes,created_by)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) RETURNING id,code,status`,[code,d.operation_id,d.started_at,d.location,d.vessel_description,d.fleet_id,d.coordinator_id,d.observation_notes,user.id]);
  ctx.audit('MARITIMA_CREADA','operations',m.id,`${code}: apoyo aéreo solicitado`,{location:d.location});
  ctx.notifyRole('operations','view',`Apoyo aéreo marítimo ${code}`,d.location,'#/maritimas');return m;
});
route('PUT','/maritime/:id',{perm:['operations','edit']},async(ctx)=>{
  const {db}=ctx,old=await db.one('SELECT * FROM maritime_pursuits WHERE id=?1',[ctx.params.id]);if(!old)throw notFound('Incidente marítimo no encontrado.');
  const d=parse(ctx.body,{status:t.oneOf(MAR_ST,{req:true}),observation_notes:t.text(3000),transfer_notes:t.text(2000),result:t.text(3000),version:common.version()});
  if(d.version!==old.version)throw stale();if(['Finalizada','Cancelada'].includes(old.status))throw conflict('El incidente ya está cerrado.');
  if(d.status==='Transferida'&&d.transfer_notes.trim().length<5)throw bad('Revisa los campos marcados.',{transfer_notes:'Registra a qué unidad se transfiere el seguimiento.'});
  if(d.status==='Finalizada'&&d.result.trim().length<5)throw bad('Revisa los campos marcados.',{result:'Registra el resultado antes de finalizar.'});
  const allowed={Solicitada:['Solicitada','En apoyo aéreo','Cancelada'],'En apoyo aéreo':['En apoyo aéreo','Transferida','Finalizada','Cancelada'],Transferida:['Transferida','Finalizada','Cancelada']};
  if(!allowed[old.status]?.includes(d.status))throw conflict('La transición de estado no está permitida.');
  await db.query(`UPDATE maritime_pursuits SET status=?2,observation_notes=?3,transfer_notes=?4,result=?5,closed_at=CASE WHEN ?2 IN ('Finalizada','Cancelada') THEN now() ELSE closed_at END WHERE id=?1`,[old.id,d.status,d.observation_notes,d.transfer_notes,d.result]);
  ctx.audit('MARITIMA_ACTUALIZADA','operations',old.id,`${old.code}: ${old.status} → ${d.status}`,{transfer_notes:d.transfer_notes,result:d.result});
  ctx.notifyRole('operations','view',`Incidente marítimo ${old.code}: ${d.status}`,d.transfer_notes||d.result||d.observation_notes,'#/maritimas');
});

/* ---------------- Sanciones específicas: artillado y Helicam ---------------- */
async function sanctionCertificate(db,personnelId,code,action,days){
  const a=await db.one(`SELECT pc.id FROM personnel_certifications pc JOIN certifications c ON c.id=pc.certification_id WHERE pc.personnel_id=?1 AND c.code=?2 AND pc.status='Vigente' ORDER BY pc.created_at DESC LIMIT 1`,[personnelId,code]);
  if(!a||action==='Sin medida'||action==='Reentrenamiento')return null;
  const status=action==='Revocación'?'Revocada':'Suspendida';
  const until=status==='Suspendida'&&days>0?new Date(Date.now()+days*86400000).toISOString().slice(0,10):null;
  await db.query('UPDATE personnel_certifications SET status=?2,suspended_until=?3 WHERE id=?1',[a.id,status,until]);
  return {assignment_id:a.id,status,suspended_until:until};
}
async function assignRemedialCourse(db,personnelId,code){
  const course=await db.one('SELECT id FROM academy_courses WHERE code=?1 AND active=1',[code]);
  if(!course)return null;
  const existing=await db.one('SELECT id,status FROM academy_records WHERE course_id=?1 AND student_id=?2',[course.id,personnelId]);
  if(existing){
    if(existing.status==='Abandonado') await db.query(`UPDATE academy_records SET status='En curso',notes=trim(notes || ' [Reentrenamiento asignado por incidencia]') WHERE id=?1`,[existing.id]);
    return existing.id;
  }
  const row=await db.one(`INSERT INTO academy_records(course_id,student_id,notes) VALUES (?1,?2,'Reentrenamiento asignado tras incidencia disciplinaria.') RETURNING id`,[course.id,personnelId]);
  return row.id;
}
async function applyIncidentMeasure(db,personnelId,certCode,action,days,remedialCode){
  if(action==='Reentrenamiento') return {remedial_course_id:await assignRemedialCourse(db,personnelId,remedialCode)};
  return sanctionCertificate(db,personnelId,certCode,action,days);
}
async function newDiscipline(ctx,p,kind,severity,facts,measure){
  const code=await ctx.db.code('discipline','D-',4);
  return ctx.db.one(`INSERT INTO discipline_records(code,personnel_id,kind,severity,status,occurred_on,facts,measure,issued_by)
    VALUES (?1,?2,?3,?4,'En investigación',date('now'),?5,?6,?7) RETURNING id,code`,[code,p.id,kind,severity,facts,measure,ctx.user.id]);
}
const ART_TYPES=['Uso sin autorización','Uso fuera del alcance','Incumplimiento del protocolo','Falta de registro','Uso negligente en roleplay','Otro'];
const HEL_TYPES=['Uso sin habilitación','Grabación ajena a la misión','Difusión no autorizada','Interferencia en comunicaciones','Registro inexacto','Incumplimiento de privacidad en roleplay','Otro'];
const SEVERITIES=['Leve','Moderada','Grave','Muy grave'];
const ACTIONS=['Sin medida','Reentrenamiento','Suspensión','Revocación'];
route('GET','/armament/incidents',{perm:['armament','view']},({db})=>db.rows(`SELECT i.*,p.name AS member,p.badge,p.rank_id FROM armament_incidents i JOIN personnel p ON p.id=i.personnel_id ORDER BY i.created_at DESC LIMIT 500`));
route('POST','/armament/incidents',{perm:['discipline','create']},async(ctx)=>{
  const d=parse(ctx.body,{personnel_id:t.uuid({req:true}),request_id:t.uuid(),operation_id:t.uuid(),category:t.oneOf(ART_TYPES,{req:true}),severity:t.oneOf(SEVERITIES,{req:true}),facts:t.text(3000,{req:true,min:10}),measure:t.text(1000,{req:true,min:3}),certification_action:t.oneOf(ACTIONS,{req:true}),suspension_days:t.int(0,365,{def:0})});
  const p=await getTarget(ctx.db,d.personnel_id);mustManage(ctx.user,p);
  if(d.certification_action==='Suspensión'&&d.suspension_days<1)throw bad('Revisa los campos marcados.',{suspension_days:'Indica los días de suspensión.'});
  if(d.certification_action!=='Suspensión'&&d.suspension_days>0)throw bad('Revisa los campos marcados.',{suspension_days:'Los días solo se aplican a la suspensión temporal.'});
  const request=d.request_id?await getArmamentRequest(ctx.db,d.request_id):null;if(request&&request.responsible_id!==p.id)throw conflict('La solicitud no corresponde al miembro señalado.');
  if (d.operation_id && !(await ctx.db.one('SELECT id FROM operations WHERE id=?1',[d.operation_id]))) throw notFound('La operación vinculada no existe.');
  const discipline=await newDiscipline(ctx,p,'Incidencia',d.severity,`[ARTILLADO] ${d.category}. ${d.facts}`,d.measure);
  const code=await ctx.db.code('armament_incident','ART-',4);
  const incident=await ctx.db.one(`INSERT INTO armament_incidents(code,personnel_id,request_id,operation_id,discipline_id,category,severity,facts,measure,certification_action,suspension_days,reported_by)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) RETURNING id,code`,[code,p.id,d.request_id,d.operation_id,discipline.id,d.category,d.severity,d.facts,d.measure,d.certification_action,d.suspension_days,ctx.user.id]);
  let precautionaryRevocation = 0;
  if (d.request_id) {
    const revoked = await ctx.db.rows(`UPDATE armament_authorizations SET active=0,revoked_at=now(),revoked_by=?2,revoke_reason=?3 WHERE request_id=?1 AND responsible_id=?4 AND active=1 RETURNING id`, [d.request_id,ctx.user.id,`Retirada cautelar mientras se investiga la incidencia ${code}.`,p.id]);
    if (revoked.length) {
      precautionaryRevocation = revoked.length;
      await ctx.db.query("UPDATE armament_requests SET status='Revocada',revoked_by=?2,revoked_at=now(),decision_reason=?3 WHERE id=?1 AND status='Aprobada'", [d.request_id,ctx.user.id,`Retirada cautelar durante la investigación ${code}.`]);
    }
  }
  ctx.audit('INCIDENTE_ARTILLADO','discipline',incident.id,`${code}: ${d.category} sobre ${p.name}`,{severity:d.severity,measure_proposed:d.measure,certification_action_proposed:d.certification_action,precautionary_authorizations_revoked:precautionaryRevocation,discipline:discipline.code});
  ctx.notifyPersonnel(p.id,'Incidencia de artillado registrada',`${code}: expediente abierto. La medida propuesta se aplicará solo si la resolución confirma los hechos.`,'#/disciplina');return {...incident,discipline_code:discipline.code,precautionary_authorizations_revoked:precautionaryRevocation};
});
route('GET','/helicam/incidents',{perm:['discipline','view']},({db})=>db.rows(`SELECT i.*,p.name AS member,p.badge,p.rank_id FROM helicam_incidents i JOIN personnel p ON p.id=i.personnel_id ORDER BY i.created_at DESC LIMIT 500`));
route('POST','/helicam/incidents',{perm:['discipline','create']},async(ctx)=>{
  const d=parse(ctx.body,{personnel_id:t.uuid({req:true}),operation_id:t.uuid(),category:t.oneOf(HEL_TYPES,{req:true}),severity:t.oneOf(SEVERITIES,{req:true}),facts:t.text(3000,{req:true,min:10}),measure:t.text(1000,{req:true,min:3}),certification_action:t.oneOf(ACTIONS,{req:true}),suspension_days:t.int(0,365,{def:0})});
  const p=await getTarget(ctx.db,d.personnel_id);mustManage(ctx.user,p);
  if (d.operation_id && !(await ctx.db.one('SELECT id FROM operations WHERE id=?1',[d.operation_id]))) throw notFound('La operación vinculada no existe.');
  const hasHelicamCert = Boolean(await cert(ctx.db,p.id,'TFO-HELICAM'));
  if (!hasHelicamCert && d.category !== 'Uso sin habilitación') throw conflict('El miembro no tiene TFO-HELICAM vigente. Registra la incidencia como «Uso sin habilitación».');
  if(d.certification_action==='Suspensión'&&d.suspension_days<1)throw bad('Revisa los campos marcados.',{suspension_days:'Indica los días de suspensión.'});
  if(d.certification_action!=='Suspensión'&&d.suspension_days>0)throw bad('Revisa los campos marcados.',{suspension_days:'Los días solo se aplican a la suspensión temporal.'});
  const discipline=await newDiscipline(ctx,p,'Incidencia',d.severity,`[HELICAM] ${d.category}. ${d.facts}`,d.measure);
  const code=await ctx.db.code('helicam_incident','HEL-',4);
  const incident=await ctx.db.one(`INSERT INTO helicam_incidents(code,personnel_id,operation_id,discipline_id,category,severity,facts,measure,certification_action,suspension_days,reported_by)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11) RETURNING id,code`,[code,p.id,d.operation_id,discipline.id,d.category,d.severity,d.facts,d.measure,d.certification_action,d.suspension_days,ctx.user.id]);
  ctx.audit('INCIDENTE_HELICAM','discipline',incident.id,`${code}: ${d.category} sobre ${p.name}`,{severity:d.severity,measure_proposed:d.measure,certification_action_proposed:d.certification_action,has_helicam_cert:hasHelicamCert,discipline:discipline.code});
  ctx.notifyPersonnel(p.id,'Incidencia Helicam registrada',`${code}: expediente abierto. La medida propuesta se aplicará solo si la resolución confirma los hechos.`,'#/helicam');return {...incident,discipline_code:discipline.code};
});
route('POST','/helicam/incidents/:id/resolve',{perm:['discipline','edit']},async(ctx)=>{
  const i=await ctx.db.one('SELECT * FROM helicam_incidents WHERE id=?1',[ctx.params.id]);if(!i)throw notFound('Incidencia Helicam no encontrada.');
  const target=await getTarget(ctx.db,i.personnel_id);mustManage(ctx.user,target);
  const d=parse(ctx.body,{status:t.oneOf(['Resuelto','Anulado'],{req:true}),resolution:t.text(1500,{req:true,min:5})});
  if(i.status!=='Abierto'&&i.status!=='En investigación')throw conflict('La incidencia ya está cerrada.');
  await ctx.db.query('UPDATE helicam_incidents SET status=?2,resolution=?3,resolved_by=?4,resolved_at=now() WHERE id=?1',[i.id,d.status,d.resolution,ctx.user.id]);
  if (i.discipline_id) await ctx.db.query("UPDATE discipline_records SET status=?2,resolution=?3,resolved_by=?4,resolved_at=now() WHERE id=?1 AND status IN ('Abierto','En investigación')",[i.discipline_id,d.status,d.resolution,ctx.user.id]);
  const measure = d.status==='Resuelto' ? await applyIncidentMeasure(ctx.db,i.personnel_id,'TFO-HELICAM',i.certification_action,i.suspension_days,'HEL-01') : null;
  if(measure?.remedial_course_id) ctx.notifyRole('academy','view','Reentrenamiento Helicam asignado',`${i.code}: el miembro debe completar HEL-01.`,'#/academy');
  ctx.audit('HELICAM_INCIDENTE_CERRADO','discipline',i.id,`${i.code}: ${d.status}`,{resolution:d.resolution,measure_applied:measure});
});
route('POST','/armament/incidents/:id/resolve',{perm:['discipline','edit']},async(ctx)=>{
  const i=await ctx.db.one('SELECT * FROM armament_incidents WHERE id=?1',[ctx.params.id]);if(!i)throw notFound('Incidencia de artillado no encontrada.');
  const target=await getTarget(ctx.db,i.personnel_id);mustManage(ctx.user,target);
  const d=parse(ctx.body,{status:t.oneOf(['Resuelto','Anulado'],{req:true}),resolution:t.text(1500,{req:true,min:5})});
  if(i.status!=='Abierto'&&i.status!=='En investigación')throw conflict('La incidencia ya está cerrada.');
  await ctx.db.query('UPDATE armament_incidents SET status=?2,resolution=?3,resolved_by=?4,resolved_at=now() WHERE id=?1',[i.id,d.status,d.resolution,ctx.user.id]);
  if (i.discipline_id) await ctx.db.query("UPDATE discipline_records SET status=?2,resolution=?3,resolved_by=?4,resolved_at=now() WHERE id=?1 AND status IN ('Abierto','En investigación')",[i.discipline_id,d.status,d.resolution,ctx.user.id]);
  const measure = d.status==='Resuelto' ? await applyIncidentMeasure(ctx.db,i.personnel_id,'AD-ARTILLADO',i.certification_action,i.suspension_days,'ART-01') : null;
  if(measure?.remedial_course_id) ctx.notifyRole('academy','view','Reentrenamiento Artillado asignado',`${i.code}: el miembro debe completar ART-01. Esto no levanta la suspensión general del artillado.`,'#/academy');
  ctx.audit('ARTILLADO_INCIDENTE_CERRADO','discipline',i.id,`${i.code}: ${d.status}`,{resolution:d.resolution,measure_applied:measure});
});
