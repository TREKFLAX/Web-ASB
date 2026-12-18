-- ASB Management System · Esquema relacional (SQLite en Cloudflare Durable Objects)
-- Se aplica solo una vez, dentro de una transacción, al arrancar la base de datos.

CREATE TABLE ranks (
  id integer PRIMARY KEY CHECK (id BETWEEN 1 AND 7),   -- nivel jerárquico: 7 = máxima autoridad
  code text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  short text NOT NULL UNIQUE
);

CREATE TABLE rank_permissions (
  rank_id integer NOT NULL REFERENCES ranks(id) ON DELETE RESTRICT,
  module text NOT NULL,
  can_view integer NOT NULL DEFAULT 0,
  can_create integer NOT NULL DEFAULT 0,
  can_edit integer NOT NULL DEFAULT 0,
  can_delete integer NOT NULL DEFAULT 0,
  can_approve integer NOT NULL DEFAULT 0,
  PRIMARY KEY (rank_id, module),
  CHECK (can_view OR NOT (can_create OR can_edit OR can_delete OR can_approve)),
  CHECK (module IN ('dashboard','personnel','fleet','operations','flights','certifications','academy','discipline',
                    'documents','announcements','calendar','reports','audit','applications','accounts','settings','backups','armament'))
);

CREATE TABLE specializations (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT ''
);

CREATE TABLE personnel (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  badge text NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
  callsign text,
  rank_id integer NOT NULL REFERENCES ranks(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo','En licencia','Suspendido','Inactivo','Baja')),
  joined_at text NOT NULL DEFAULT (date('now')),
  left_at text,
  base_hours real NOT NULL DEFAULT 0 CHECK (base_hours >= 0),
  notes text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX personnel_badge_uq ON personnel (badge);
CREATE UNIQUE INDEX personnel_callsign_uq ON personnel (callsign) WHERE callsign IS NOT NULL;
CREATE INDEX personnel_rank_ix ON personnel (rank_id, status);

CREATE TABLE personnel_specializations (
  personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  specialization_id text NOT NULL REFERENCES specializations(id) ON DELETE RESTRICT,
  assigned_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (personnel_id, specialization_id)
);

CREATE TABLE users (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  username text NOT NULL,
  email text CHECK (email = lower(email) AND length(email) <= 160),
  password_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','disabled','rejected')),
  personnel_id text UNIQUE REFERENCES personnel(id) ON DELETE RESTRICT,
  is_founder integer NOT NULL DEFAULT 0,
  must_change_password integer NOT NULL DEFAULT 0,
  last_login_at text,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (NOT is_founder OR (status = 'active' AND personnel_id IS NOT NULL)),
  CHECK (status <> 'active' OR personnel_id IS NOT NULL)
);
CREATE UNIQUE INDEX users_username_uq ON users (username);
CREATE UNIQUE INDEX users_email_uq ON users (email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX users_one_founder_uq ON users (is_founder) WHERE is_founder;

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  id text NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token text NOT NULL,
  remember integer NOT NULL DEFAULT 0,
  ip text,
  user_agent text,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at text NOT NULL
);
CREATE INDEX sessions_user_ix ON sessions (user_id);
CREATE INDEX sessions_exp_ix ON sessions (expires_at);

CREATE TABLE rate_limits (
  key text PRIMARY KEY,
  hits integer NOT NULL DEFAULT 1,
  reset_at text NOT NULL
);

CREATE TABLE files (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  blob_key text NOT NULL UNIQUE,
  filename text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL CHECK (size > 0),
  sha256 text NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('document','profile','personnel','fleet','operation','discipline')),
  entity_id text NOT NULL,
  uploaded_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at text
);
CREATE INDEX files_entity_ix ON files (entity_type, entity_id) WHERE deleted_at IS NULL;

CREATE TABLE profiles (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  ic_name text NOT NULL,
  discord_id text,
  steam_hex text,
  bio text NOT NULL DEFAULT '',
  avatar_file_id text REFERENCES files(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX profiles_discord_uq ON profiles (discord_id) WHERE discord_id IS NOT NULL;
CREATE UNIQUE INDEX profiles_steam_uq ON profiles (steam_hex) WHERE steam_hex IS NOT NULL;

CREATE TABLE membership_applications (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  user_id text NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL,
  rules_accepted_at text NOT NULL,
  status text NOT NULL DEFAULT 'Pendiente' CHECK (status IN ('Pendiente','En revisión','Corrección solicitada','Aprobada','Rechazada')),
  observations text NOT NULL DEFAULT '',
  message_to_applicant text NOT NULL DEFAULT '',
  assigned_rank_id integer REFERENCES ranks(id) ON DELETE RESTRICT,
  reviewer_id text REFERENCES users(id) ON DELETE SET NULL,
  decided_at text,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX applications_status_ix ON membership_applications (status, created_at);

CREATE TABLE personnel_events (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  kind text NOT NULL,
  detail text NOT NULL,
  actor_id text REFERENCES users(id) ON DELETE SET NULL,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX personnel_events_ix ON personnel_events (personnel_id, created_at DESC);

CREATE TABLE fleet (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  callsign text NOT NULL UNIQUE,
  game_model text NOT NULL,
  real_model text NOT NULL DEFAULT '',
  model_pending integer NOT NULL DEFAULT 0,
  category text NOT NULL CHECK (category IN ('Helicóptero','Ala fija','Hidroavión')),
  status text NOT NULL DEFAULT 'Operativa' CHECK (status IN ('Operativa','En vuelo','En mantenimiento','Fuera de servicio')),
  base_hours real NOT NULL DEFAULT 0 CHECK (base_hours >= 0),
  maintenance_interval real NOT NULL DEFAULT 100 CHECK (maintenance_interval > 0),
  last_maintenance_hours real NOT NULL DEFAULT 0 CHECK (last_maintenance_hours >= 0),
  last_maintenance_at text,
  max_crew integer NOT NULL DEFAULT 2 CHECK (max_crew BETWEEN 1 AND 12),
  location text NOT NULL DEFAULT '',
  equipment text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (model_pending OR real_model <> '')
);

CREATE TABLE fleet_crew (
  fleet_id text NOT NULL REFERENCES fleet(id) ON DELETE CASCADE,
  personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  PRIMARY KEY (fleet_id, personnel_id)
);

CREATE TABLE fleet_maintenance (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  fleet_id text NOT NULL REFERENCES fleet(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('Revisión periódica','Reparación','Inspección','Cambio de estado')),
  detail text NOT NULL,
  hours_at real NOT NULL DEFAULT 0,
  performed_on text NOT NULL DEFAULT (date('now')),
  actor_id text REFERENCES users(id) ON DELETE SET NULL,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX fleet_maintenance_ix ON fleet_maintenance (fleet_id, created_at DESC);

CREATE TABLE operations (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  title text NOT NULL,
  type text NOT NULL CHECK (type IN ('Patrullaje','Persecución','Apoyo táctico','Reconocimiento','Búsqueda y rescate','Evacuación médica','Entrenamiento','Traslado','Otra')),
  priority text NOT NULL DEFAULT 'Media' CHECK (priority IN ('Baja','Media','Alta','Crítica')),
  status text NOT NULL DEFAULT 'Planificada' CHECK (status IN ('Planificada','En curso','Finalizada','Cancelada')),
  starts_at text NOT NULL,
  ends_at text,
  zone text NOT NULL DEFAULT '',
  responsible_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  description text NOT NULL DEFAULT '',
  result text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ends_at IS NULL OR ends_at >= starts_at),
  CHECK (status <> 'Finalizada' OR result <> '')
);
CREATE INDEX operations_ix ON operations (status, starts_at DESC);
CREATE TABLE operation_personnel (
  operation_id text NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
  personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  PRIMARY KEY (operation_id, personnel_id)
);
CREATE INDEX operation_personnel_ix ON operation_personnel (personnel_id);
CREATE TABLE operation_aircraft (
  operation_id text NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
  fleet_id text NOT NULL REFERENCES fleet(id) ON DELETE RESTRICT,
  PRIMARY KEY (operation_id, fleet_id)
);
CREATE INDEX operation_aircraft_ix ON operation_aircraft (fleet_id);

CREATE TABLE flight_logs (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  fleet_id text NOT NULL REFERENCES fleet(id) ON DELETE RESTRICT,
  pilot_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  copilot_id text REFERENCES personnel(id) ON DELETE RESTRICT,
  supervisor_id text REFERENCES personnel(id) ON DELETE RESTRICT,
  operation_id text REFERENCES operations(id) ON DELETE SET NULL,
  flight_date text NOT NULL,
  departure_time text NOT NULL,
  arrival_time text NOT NULL,
  origin text NOT NULL DEFAULT '',
  destination text NOT NULL DEFAULT '',
  -- La duración la calcula siempre la base de datos; si la llegada es anterior a la salida, cruza medianoche.
  duration_minutes integer NOT NULL GENERATED ALWAYS AS (
    (substr(arrival_time,1,2)*60 + substr(arrival_time,4,2)) - (substr(departure_time,1,2)*60 + substr(departure_time,4,2))
      + CASE WHEN arrival_time < departure_time THEN 1440 ELSE 0 END
  ) STORED,
  mission_type text NOT NULL CHECK (mission_type IN ('Patrullaje','Persecución','Apoyo táctico','Reconocimiento','Búsqueda y rescate','Evacuación médica','Entrenamiento','Traslado','Otra')),
  status text NOT NULL DEFAULT 'Pendiente' CHECK (status IN ('Pendiente','Validado','Rechazado')),
  review_note text NOT NULL DEFAULT '',
  reviewed_by text REFERENCES users(id) ON DELETE SET NULL,
  remarks text NOT NULL DEFAULT '',
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT tripulacion_distinta CHECK (pilot_id <> copilot_id),
  CONSTRAINT horario_distinto CHECK (arrival_time <> departure_time)
);
CREATE INDEX flights_fleet_ix ON flight_logs (fleet_id, flight_date DESC);
CREATE INDEX flights_pilot_ix ON flight_logs (pilot_id, flight_date DESC);
CREATE INDEX flights_copilot_ix ON flight_logs (copilot_id) WHERE copilot_id IS NOT NULL;
CREATE INDEX flights_pending_ix ON flight_logs (status) WHERE status = 'Pendiente';
CREATE INDEX flights_date_ix ON flight_logs (flight_date DESC);

CREATE TABLE certifications (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  category text NOT NULL,
  description text NOT NULL DEFAULT '',
  min_rank_id integer NOT NULL DEFAULT 1 REFERENCES ranks(id),
  validity_days integer CHECK (validity_days > 0),
  requires_armament integer NOT NULL DEFAULT 0,
  active integer NOT NULL DEFAULT 1,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE personnel_certifications (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  certification_id text NOT NULL REFERENCES certifications(id) ON DELETE RESTRICT,
  instructor_id text REFERENCES personnel(id) ON DELETE SET NULL,
  score integer CHECK (score BETWEEN 0 AND 100),
  evaluation text NOT NULL DEFAULT '',
  issued_on text NOT NULL DEFAULT (date('now')),
  expires_on text,
  status text NOT NULL DEFAULT 'Vigente' CHECK (status IN ('Vigente','Suspendida','Revocada')),
  alerted_at text,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (expires_on IS NULL OR expires_on >= issued_on)
);
CREATE UNIQUE INDEX personnel_cert_active_uq ON personnel_certifications (personnel_id, certification_id) WHERE status <> 'Revocada';
CREATE INDEX personnel_cert_exp_ix ON personnel_certifications (expires_on) WHERE status = 'Vigente';
CREATE INDEX personnel_cert_cert_ix ON personnel_certifications (certification_id);

CREATE TABLE academy_courses (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  phase text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  pass_score integer NOT NULL DEFAULT 80 CHECK (pass_score BETWEEN 1 AND 100),
  active integer NOT NULL DEFAULT 1,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE academy_records (              -- matrícula de un alumno en un curso
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  course_id text NOT NULL REFERENCES academy_courses(id) ON DELETE RESTRICT,
  student_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  instructor_id text REFERENCES personnel(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'En curso' CHECK (status IN ('En curso','Aprobado','Suspenso','Abandonado')),
  enrolled_on text NOT NULL DEFAULT (date('now')),
  notes text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (course_id, student_id)
);
CREATE INDEX academy_records_student_ix ON academy_records (student_id);
CREATE TABLE academy_evaluations (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  record_id text NOT NULL REFERENCES academy_records(id) ON DELETE CASCADE,
  evaluated_on text NOT NULL DEFAULT (date('now')),
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  passed integer NOT NULL,
  notes text NOT NULL DEFAULT '',
  evaluator_id text REFERENCES personnel(id) ON DELETE SET NULL,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX academy_evaluations_ix ON academy_evaluations (record_id, created_at DESC);

CREATE TABLE discipline_records (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('Advertencia','Sanción','Incidencia','Investigación')),
  severity text NOT NULL CHECK (severity IN ('Leve','Moderada','Grave','Muy grave')),
  status text NOT NULL DEFAULT 'Abierto' CHECK (status IN ('Abierto','En investigación','Resuelto','Anulado')),
  occurred_on text NOT NULL DEFAULT (date('now')),
  facts text NOT NULL,
  measure text NOT NULL DEFAULT '',
  resolution text NOT NULL DEFAULT '',
  resolved_at text,
  issued_by text REFERENCES users(id) ON DELETE SET NULL,
  resolved_by text REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status NOT IN ('Resuelto','Anulado') OR resolution <> '')
);
CREATE INDEX discipline_ix ON discipline_records (personnel_id, occurred_on DESC);

CREATE TABLE documents (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  title text NOT NULL,
  category text NOT NULL CHECK (category IN ('Manual','Procedimiento','Normativa','Formulario','Informe','Autorización')),
  edition text NOT NULL DEFAULT '1.0',
  min_rank_id integer NOT NULL DEFAULT 1 REFERENCES ranks(id),
  summary text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Vigente' CHECK (status IN ('Vigente','Archivado')),
  pinned integer NOT NULL DEFAULT 0,
  author_id text REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE armament_authorizations (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  document_id text NOT NULL REFERENCES documents(id) ON DELETE RESTRICT,
  reference text NOT NULL CHECK (length(reference) >= 3),
  responsible_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  authorized_on text NOT NULL,
  notes text NOT NULL DEFAULT '',
  active integer NOT NULL DEFAULT 1,
  registered_by text REFERENCES users(id) ON DELETE SET NULL,
  revoked_at text,
  revoked_by text REFERENCES users(id) ON DELETE SET NULL,
  revoke_reason text NOT NULL DEFAULT '',
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (active OR (revoked_at IS NOT NULL AND revoke_reason <> ''))
);
CREATE UNIQUE INDEX armament_one_active_uq ON armament_authorizations (active) WHERE active;

CREATE TABLE announcements (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  title text NOT NULL,
  body text NOT NULL,
  priority text NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal','Importante','Urgente')),
  pinned integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'Publicado' CHECK (status IN ('Publicado','Archivado')),
  author_id text REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX announcements_ix ON announcements (status, pinned DESC, created_at DESC);
CREATE TABLE announcement_reads (
  announcement_id text NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (announcement_id, user_id)
);

CREATE TABLE calendar_events (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('Reunión','Formación','Operación','Evaluación','Revisión','Evento')),
  starts_at text NOT NULL,
  ends_at text,
  location text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  organizer_id text REFERENCES personnel(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ends_at IS NULL OR ends_at >= starts_at)
);
CREATE INDEX calendar_ix ON calendar_events (starts_at);

CREATE TABLE notifications (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  user_id text REFERENCES users(id) ON DELETE CASCADE,   -- NULL = aviso para todo el departamento
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link text NOT NULL DEFAULT '',
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX notifications_ix ON notifications (user_id, created_at DESC);
CREATE TABLE notification_reads (
  notification_id text NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (notification_id, user_id)
);

CREATE TABLE system_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE backups (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  kind text NOT NULL CHECK (kind IN ('manual','automática','previa a restauración')),
  blob_key text NOT NULL UNIQUE,
  sha256 text NOT NULL,
  size integer NOT NULL,
  schema_version text NOT NULL,
  counts text NOT NULL,
  created_by text NOT NULL,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE audit_logs (
  seq integer PRIMARY KEY,
  created_at text NOT NULL,
  actor_id text,
  actor_name text NOT NULL,
  actor_rank text NOT NULL,
  ip text,
  action text NOT NULL,
  module text NOT NULL,
  entity_id text NOT NULL DEFAULT '',
  summary text NOT NULL,
  details text NOT NULL DEFAULT '{}',
  prev_hash text NOT NULL,
  hash text NOT NULL
);
CREATE INDEX audit_module_ix ON audit_logs (module, seq DESC);
CREATE INDEX audit_entity_ix ON audit_logs (entity_id, seq DESC);
CREATE INDEX audit_data_ix ON audit_logs (seq DESC) WHERE module <> 'auth';

-- Contadores de los códigos V-00001, OP-0001 y EXP-0001.
CREATE TABLE counters (name text PRIMARY KEY, value integer NOT NULL);
INSERT INTO counters VALUES ('flight',0),('operation',0),('discipline',0);

-- Totales de vuelo por aeronave y por tripulante. Los mantienen solo los triggers de 0002, en la misma transacción que cada vuelo,
-- para no releer todo el historial en cada pantalla (el plan gratuito limita las filas leídas al día).
CREATE TABLE flight_totals (entity_id text PRIMARY KEY, minutes integer NOT NULL, flights integer NOT NULL);
CREATE TABLE maintenance_flags (name text PRIMARY KEY);

CREATE VIEW v_fleet_hours AS
  SELECT f.id AS fleet_id, round(f.base_hours + coalesce(t.minutes,0)/60.0, 2) AS hours, coalesce(t.flights,0) AS flights FROM fleet f LEFT JOIN flight_totals t ON t.entity_id=f.id;
CREATE VIEW v_personnel_hours AS
  SELECT p.id AS personnel_id, round(p.base_hours + coalesce(t.minutes,0)/60.0, 2) AS hours, coalesce(t.flights,0) AS flights FROM personnel p LEFT JOIN flight_totals t ON t.entity_id=p.id;
