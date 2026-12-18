-- Inicio de turno (en vivo o con horas), foto de cada aeronave, canal de sanciones y buzón de sugerencias.

-- Foto de portada de cada aeronave (un archivo del almacén privado, adjunto a la aeronave).
ALTER TABLE fleet ADD COLUMN photo_file_id text REFERENCES files(id) ON DELETE SET NULL;

-- La matriz de permisos admite los dos módulos nuevos.
CREATE TABLE rank_permissions_new (
  rank_id integer NOT NULL REFERENCES ranks(id) ON DELETE RESTRICT,
  module text NOT NULL,
  can_view integer NOT NULL DEFAULT 0, can_create integer NOT NULL DEFAULT 0, can_edit integer NOT NULL DEFAULT 0, can_delete integer NOT NULL DEFAULT 0, can_approve integer NOT NULL DEFAULT 0,
  PRIMARY KEY (rank_id, module),
  CHECK (can_view OR NOT (can_create OR can_edit OR can_delete OR can_approve)),
  CHECK (module IN ('dashboard','personnel','fleet','operations','flights','certifications','academy','discipline','documents','announcements','calendar',
                    'reports','audit','applications','accounts','settings','backups','armament','logbook','gallery','sanctions','suggestions'))
);
INSERT INTO rank_permissions_new SELECT * FROM rank_permissions;
DROP TABLE rank_permissions;
ALTER TABLE rank_permissions_new RENAME TO rank_permissions;
-- Canal de sanciones: todos lo leen; publican Flight Supervisor y superiores. Sugerencias: todos envían y apoyan; responde la dirección.
INSERT INTO rank_permissions (rank_id, module, can_view, can_create, can_edit, can_delete, can_approve) VALUES
  (7,'sanctions',1,1,1,1,1),(6,'sanctions',1,1,1,1,1),(5,'sanctions',1,1,1,0,0),(4,'sanctions',1,0,0,0,0),(3,'sanctions',1,0,0,0,0),(2,'sanctions',1,0,0,0,0),(1,'sanctions',1,0,0,0,0),
  (7,'suggestions',1,1,1,1,1),(6,'suggestions',1,1,1,1,1),(5,'suggestions',1,1,0,0,0),(4,'suggestions',1,1,0,0,0),(3,'suggestions',1,1,0,0,0),(2,'suggestions',1,1,0,0,0),(1,'suggestions',1,1,0,0,0);

-- Turnos de servicio. Un turno en vivo no tiene fin; al finalizarlo se crea el vuelo, pendiente de validar como cualquier otro.
INSERT INTO counters VALUES ('shift', 0), ('sanction', 0), ('suggestion', 0);
CREATE TABLE shifts (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  mode text NOT NULL CHECK (mode IN ('En vivo','Con horas')),
  fleet_id text NOT NULL REFERENCES fleet(id) ON DELETE RESTRICT,
  pilot_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  copilot_id text REFERENCES personnel(id) ON DELETE RESTRICT,
  supervisor_id text REFERENCES personnel(id) ON DELETE RESTRICT,
  mission_type text NOT NULL,
  origin text NOT NULL DEFAULT '',
  destination text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  started_at text NOT NULL,
  ended_at text,
  tz_offset integer NOT NULL DEFAULT 0 CHECK (tz_offset BETWEEN -840 AND 840),
  status text NOT NULL DEFAULT 'En curso' CHECK (status IN ('En curso','Finalizado','Cancelado')),
  flight_id text REFERENCES flight_logs(id) ON DELETE SET NULL,
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (pilot_id <> copilot_id),
  CHECK (status <> 'Finalizado' OR ended_at IS NOT NULL)
);
CREATE INDEX shifts_live_ix ON shifts (status) WHERE status = 'En curso';
CREATE INDEX shifts_started_ix ON shifts (started_at DESC);

-- Canal de sanciones: el comunicado que ve todo el Bureau. Puede ir vinculado a un expediente de Disciplina, cuyos hechos siguen siendo reservados.
CREATE TABLE sanction_posts (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  discipline_id text REFERENCES discipline_records(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('Advertencia verbal','Advertencia escrita','Sanción','Suspensión temporal','Degradación','Expulsión')),
  severity text NOT NULL CHECK (severity IN ('Leve','Moderada','Grave','Muy grave')),
  reason text NOT NULL,
  measure text NOT NULL DEFAULT '',
  starts_on text NOT NULL,
  ends_on text,
  annulled integer NOT NULL DEFAULT 0,
  annul_note text NOT NULL DEFAULT '',
  author_id text REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CHECK (NOT annulled OR annul_note <> '')
);
CREATE INDEX sanction_posts_ix ON sanction_posts (starts_on DESC, created_at DESC);

-- Buzón de sugerencias. En las anónimas el buzón no muestra el nombre del autor.
CREATE TABLE suggestions (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  category text NOT NULL CHECK (category IN ('Web','Operativa','Formación','Flota','Convivencia','Otra')),
  title text NOT NULL,
  body text NOT NULL,
  anonymous integer NOT NULL DEFAULT 0,
  author_id text REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'Recibida' CHECK (status IN ('Recibida','En estudio','Aceptada','Implementada','Descartada')),
  response text NOT NULL DEFAULT '',
  responded_by text REFERENCES users(id) ON DELETE SET NULL,
  responded_at text,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX suggestions_ix ON suggestions (created_at DESC);
CREATE TABLE suggestion_votes (
  suggestion_id text NOT NULL REFERENCES suggestions(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (suggestion_id, user_id)
);

CREATE TRIGGER shifts_version AFTER UPDATE ON shifts WHEN NEW.version = OLD.version BEGIN UPDATE shifts SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER sanction_posts_version AFTER UPDATE ON sanction_posts WHEN NEW.version = OLD.version BEGIN UPDATE sanction_posts SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER suggestions_version AFTER UPDATE ON suggestions WHEN NEW.version = OLD.version BEGIN UPDATE suggestions SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
