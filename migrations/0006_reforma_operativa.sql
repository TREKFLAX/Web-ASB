-- Reforma operativa ASB: gobernanza de artillado, FTO, SAR, marítimo y control Helicam.
-- La suspensión general del artillado se mantiene; las autorizaciones futuras serán puntuales y dobles.

ALTER TABLE personnel ADD COLUMN fto_designated INTEGER NOT NULL DEFAULT 0 CHECK (fto_designated IN (0,1));
ALTER TABLE personnel ADD COLUMN fto_valid_until TEXT;
ALTER TABLE personnel_certifications ADD COLUMN suspended_until TEXT;

-- Una solicitud de uso especial solo puede convertirse en autorización tras dos firmas distintas:
-- Chief Air (rango 7) y Deputy Chief Air (rango 6).
CREATE TABLE armament_requests (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code TEXT NOT NULL UNIQUE,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE RESTRICT,
  reference TEXT NOT NULL CHECK (length(reference)>=3),
  operation_id TEXT NOT NULL REFERENCES operations(id) ON DELETE RESTRICT,
  fleet_id TEXT NOT NULL REFERENCES fleet(id) ON DELETE RESTRICT,
  responsible_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  requested_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  purpose TEXT NOT NULL CHECK (length(purpose)>=10),
  scope TEXT NOT NULL CHECK (length(scope)>=5),
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pendiente' CHECK (status IN ('Pendiente','Aprobada','Rechazada','Revocada','Caducada')),
  chief_approved_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  chief_approved_at TEXT,
  deputy_approved_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  deputy_approved_at TEXT,
  rejected_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  rejected_at TEXT,
  revoked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  revoked_at TEXT,
  decision_reason TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (starts_at < expires_at),
  CHECK (chief_approved_by IS NULL OR deputy_approved_by IS NULL OR chief_approved_by <> deputy_approved_by),
  CHECK (status <> 'Aprobada' OR (chief_approved_by IS NOT NULL AND deputy_approved_by IS NOT NULL AND chief_approved_at IS NOT NULL AND deputy_approved_at IS NOT NULL))
);
CREATE INDEX armament_requests_status_ix ON armament_requests(status, created_at DESC);
CREATE INDEX armament_requests_operation_ix ON armament_requests(operation_id, created_at DESC);

-- La autorización deja de ser un interruptor global. Cada registro apunta a una solicitud aprobada,
-- una operación, una aeronave, un responsable y una ventana temporal concreta.
DROP INDEX IF EXISTS armament_one_active_uq;
ALTER TABLE armament_authorizations ADD COLUMN request_id TEXT REFERENCES armament_requests(id) ON DELETE RESTRICT;
ALTER TABLE armament_authorizations ADD COLUMN operation_id TEXT REFERENCES operations(id) ON DELETE RESTRICT;
ALTER TABLE armament_authorizations ADD COLUMN fleet_id TEXT REFERENCES fleet(id) ON DELETE RESTRICT;
ALTER TABLE armament_authorizations ADD COLUMN starts_at TEXT;
ALTER TABLE armament_authorizations ADD COLUMN expires_at TEXT;
ALTER TABLE armament_authorizations ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
ALTER TABLE armament_authorizations ADD COLUMN scope TEXT NOT NULL DEFAULT '';
ALTER TABLE armament_authorizations ADD COLUMN chief_approved_by TEXT REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE armament_authorizations ADD COLUMN deputy_approved_by TEXT REFERENCES users(id) ON DELETE RESTRICT;
UPDATE armament_authorizations
   SET active=0, revoked_at=coalesce(revoked_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')),
       revoke_reason=CASE WHEN revoke_reason='' THEN 'Migración de gobernanza: las autorizaciones anteriores no acreditan doble aprobación.' ELSE revoke_reason END
 WHERE active=1;
CREATE UNIQUE INDEX armament_authorization_request_uq ON armament_authorizations(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX armament_authorizations_active_ix ON armament_authorizations(active, starts_at, expires_at);

CREATE TABLE fto_reviews (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code TEXT NOT NULL UNIQUE,
  personnel_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  evaluator_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  manual_score INTEGER NOT NULL CHECK (manual_score BETWEEN 0 AND 20),
  protocol_score INTEGER NOT NULL CHECK (protocol_score BETWEEN 0 AND 20),
  instruction_score INTEGER NOT NULL CHECK (instruction_score BETWEEN 0 AND 20),
  communication_score INTEGER NOT NULL CHECK (communication_score BETWEEN 0 AND 20),
  records_score INTEGER NOT NULL CHECK (records_score BETWEEN 0 AND 20),
  total_score INTEGER NOT NULL CHECK (total_score BETWEEN 0 AND 100),
  status TEXT NOT NULL CHECK (status IN ('Apto','No apto')),
  reviewed_on TEXT NOT NULL DEFAULT (date('now')),
  valid_until TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status <> 'Apto' OR valid_until IS NOT NULL)
);
CREATE INDEX fto_reviews_person_ix ON fto_reviews(personnel_id, created_at DESC);

CREATE TABLE sar_missions (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code TEXT NOT NULL UNIQUE,
  operation_id TEXT REFERENCES operations(id) ON DELETE SET NULL,
  incident_type TEXT NOT NULL CHECK (incident_type IN ('Persona desaparecida','Accidente aéreo','Emergencia médica','Rescate acuático','Búsqueda terrestre','Otro')),
  priority TEXT NOT NULL CHECK (priority IN ('Baja','Media','Alta','Crítica')),
  status TEXT NOT NULL DEFAULT 'Planificada' CHECK (status IN ('Planificada','Activada','En búsqueda','Rescate en curso','Finalizada','Cancelada')),
  opened_at TEXT NOT NULL,
  location TEXT NOT NULL,
  reference_point TEXT NOT NULL DEFAULT '',
  objective TEXT NOT NULL CHECK (length(objective)>=5),
  briefing TEXT NOT NULL DEFAULT '',
  coordinator_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  fleet_id TEXT REFERENCES fleet(id) ON DELETE SET NULL,
  result TEXT NOT NULL DEFAULT '',
  closed_at TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status <> 'Finalizada' OR (result <> '' AND closed_at IS NOT NULL))
);
CREATE INDEX sar_missions_status_ix ON sar_missions(status, opened_at DESC);
CREATE TABLE sar_mission_personnel (
  mission_id TEXT NOT NULL REFERENCES sar_missions(id) ON DELETE CASCADE,
  personnel_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  duty TEXT NOT NULL DEFAULT 'Tripulación' CHECK (duty IN ('Coordinación','Piloto','Copiloto','Rescate','Observación','Apoyo terrestre')),
  PRIMARY KEY (mission_id, personnel_id)
);

CREATE TABLE maritime_pursuits (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code TEXT NOT NULL UNIQUE,
  operation_id TEXT REFERENCES operations(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Solicitada' CHECK (status IN ('Solicitada','En apoyo aéreo','Transferida','Finalizada','Cancelada')),
  started_at TEXT NOT NULL,
  location TEXT NOT NULL,
  vessel_description TEXT NOT NULL,
  fleet_id TEXT REFERENCES fleet(id) ON DELETE SET NULL,
  coordinator_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  observation_notes TEXT NOT NULL DEFAULT '',
  transfer_notes TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  closed_at TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status <> 'Transferida' OR transfer_notes <> ''),
  CHECK (status <> 'Finalizada' OR (result <> '' AND closed_at IS NOT NULL))
);
CREATE INDEX maritime_status_ix ON maritime_pursuits(status, started_at DESC);

CREATE TABLE armament_incidents (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code TEXT NOT NULL UNIQUE,
  personnel_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  request_id TEXT REFERENCES armament_requests(id) ON DELETE SET NULL,
  operation_id TEXT REFERENCES operations(id) ON DELETE SET NULL,
  discipline_id TEXT REFERENCES discipline_records(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('Uso sin autorización','Uso fuera del alcance','Incumplimiento del protocolo','Falta de registro','Uso negligente en roleplay','Otro')),
  severity TEXT NOT NULL CHECK (severity IN ('Leve','Moderada','Grave','Muy grave')),
  facts TEXT NOT NULL CHECK (length(facts)>=10),
  measure TEXT NOT NULL,
  certification_action TEXT NOT NULL CHECK (certification_action IN ('Sin medida','Reentrenamiento','Suspensión','Revocación')),
  suspension_days INTEGER NOT NULL DEFAULT 0 CHECK (suspension_days BETWEEN 0 AND 365),
  status TEXT NOT NULL DEFAULT 'Abierto' CHECK (status IN ('Abierto','En investigación','Resuelto','Anulado')),
  reported_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolution TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at TEXT
);
CREATE INDEX armament_incidents_person_ix ON armament_incidents(personnel_id, created_at DESC);

CREATE TABLE helicam_incidents (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code TEXT NOT NULL UNIQUE,
  personnel_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  operation_id TEXT REFERENCES operations(id) ON DELETE SET NULL,
  discipline_id TEXT REFERENCES discipline_records(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('Uso sin habilitación','Grabación ajena a la misión','Difusión no autorizada','Interferencia en comunicaciones','Registro inexacto','Incumplimiento de privacidad en roleplay','Otro')),
  severity TEXT NOT NULL CHECK (severity IN ('Leve','Moderada','Grave','Muy grave')),
  facts TEXT NOT NULL CHECK (length(facts)>=10),
  measure TEXT NOT NULL,
  certification_action TEXT NOT NULL CHECK (certification_action IN ('Sin medida','Reentrenamiento','Suspensión','Revocación')),
  suspension_days INTEGER NOT NULL DEFAULT 0 CHECK (suspension_days BETWEEN 0 AND 365),
  status TEXT NOT NULL DEFAULT 'Abierto' CHECK (status IN ('Abierto','En investigación','Resuelto','Anulado')),
  reported_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolution TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at TEXT
);
CREATE INDEX helicam_incidents_person_ix ON helicam_incidents(personnel_id, created_at DESC);

INSERT OR IGNORE INTO counters (name,value) VALUES ('fto',0),('sar',0),('maritime',0),('armament_request',0),('armament_incident',0),('helicam_incident',0);

-- Permisos: Flight Supervisor y superiores pueden elevar solicitudes; únicamente Chief y Deputy aprueban.
UPDATE rank_permissions SET can_view=1, can_create=1, can_approve=1 WHERE module='armament' AND rank_id=7;
UPDATE rank_permissions SET can_view=1, can_create=1, can_approve=1 WHERE module='armament' AND rank_id=6;
UPDATE rank_permissions SET can_view=1, can_create=1, can_approve=0 WHERE module='armament' AND rank_id=5;
UPDATE rank_permissions SET can_view=1, can_create=0, can_approve=0 WHERE module='armament' AND rank_id=4;
UPDATE rank_permissions SET can_view=0, can_create=0, can_approve=0 WHERE module='armament' AND rank_id<=3;

-- AD Artillado acredita formación, nunca constituye autorización de misión.
UPDATE certifications SET requires_armament=0, description='Acredita formación interna. No autoriza uso: cada misión especial requiere documento y doble aprobación de Chief Air y Deputy Chief Air.' WHERE code='AD-ARTILLADO';
UPDATE certifications SET description='Habilitación de observación y cámara aérea. Requiere evaluación y control de uso.' WHERE code='TFO-HELICAM';
INSERT OR IGNORE INTO certifications (code,name,category,min_rank_id,validity_days,requires_armament,description,active) VALUES
 ('FTO-CERT','Flight Training Officer','Academia',4,90,0,'Habilitación temporal de instructor FTO. Requiere evaluación de manual, protocolos, docencia, comunicaciones y registros.',1),
 ('SAR-OPS','Operador de Búsqueda y Rescate','Especialidad',1,180,0,'Formación de coordinación SAR, seguridad de la escena, comunicaciones y cierre de misión.',1),
 ('MAR-AIR','Coordinación aérea marítima','Especialidad',2,180,0,'Formación de observación, comunicaciones y transferencia a la unidad marítima responsable.',1);
INSERT OR IGNORE INTO academy_courses (code,phase,name,pass_score,description,active) VALUES
 ('FTO-01','FTO','Dominio del Manual y Normativa ASB',90,'Evaluación de conocimientos, responsabilidades, límites de autoridad y procedimientos del Bureau.',1),
 ('FTO-02','FTO','Metodología de Instrucción y Evaluación',85,'Planificación de clase, evaluación objetiva, retroalimentación y trazabilidad.',1),
 ('SAR-01','Especialidad','Coordinación de Búsqueda y Rescate',80,'Activación, coordinación, comunicaciones, registro y cierre de misiones SAR.',1),
 ('MAR-01','Especialidad','Apoyo Aéreo a Incidentes Marítimos',80,'Observación, coordinación y transferencia ordenada a la unidad marítima.',1),
 ('HEL-01','Especialidad','Uso Responsable de Helicam',85,'Privacidad en roleplay, pertinencia de misión, comunicaciones y conservación de evidencias.',1),
 ('ART-01','Especialidad','Normativa de Artillado y Autorizaciones',90,'Alcance de las habilitaciones, documentación, doble aprobación y régimen disciplinario.',1);

INSERT OR IGNORE INTO documents (code,title,category,edition,min_rank_id,summary,body,status,pinned) VALUES
 ('SOP-005','Manual de Gobernanza y Uso Especial de Artillado','Manual','2.0',5,'Manual operativo y régimen sancionatorio. La autorización global permanece suspendida.','Consultar el archivo docs/MANUAL_OPERATIVO_ASB_REFORMA.md incluido en el proyecto. El uso especial requiere solicitud vinculada a operación, aeronave, responsable y ventana temporal, además de aprobación independiente de Chief Air y Deputy Chief Air. Ningún supervisor puede autorizarlo.', 'Vigente',1),
 ('SOP-006','Protocolo de Búsqueda y Rescate (SAR)','Procedimiento','1.0',1,'Activación, coordinación, seguridad de roleplay y cierre.','Consultar docs/MANUAL_OPERATIVO_ASB_REFORMA.md, apartado SAR. Toda misión tendrá coordinador, objetivo, área, unidades participantes, registro y resultado.', 'Vigente',0),
 ('SOP-007','Protocolo de Apoyo Aéreo Marítimo','Procedimiento','1.0',2,'La unidad marítima conserva el mando del incidente.','Consultar docs/MANUAL_OPERATIVO_ASB_REFORMA.md, apartado marítimo. El ASB presta observación y coordinación, documenta la transferencia y evita interferir en las decisiones de la unidad marítima.', 'Vigente',0),
 ('SOP-008','Normativa de Uso de Helicam','Normativa','1.0',2,'Uso justificado, registro y sanciones.','Consultar docs/MANUAL_OPERATIVO_ASB_REFORMA.md, apartado Helicam. Solo personal con TFO-HELICAM vigente puede operar la cámara. Se prohíbe el uso fuera de misión, la difusión no autorizada y la manipulación de registros.', 'Vigente',0),
 ('SOP-009','Evaluación y Habilitación FTO','Procedimiento','1.0',4,'Evaluación periódica y trazable de instructores FTO.','Consultar docs/MANUAL_OPERATIVO_ASB_REFORMA.md, apartado FTO. La evaluación consta de cinco criterios de 0 a 20 puntos; apto requiere 80/100 y al menos 12 puntos en cada criterio. Vigencia: 90 días.', 'Vigente',0);
