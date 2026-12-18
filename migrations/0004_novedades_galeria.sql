-- Peticiones de los pilotos: departamento de origen, registro de novedades, foro de fotos y nuevos permisos.

-- Departamento de origen (Parks, Fish, HPS...). La lista se edita en Configuración.
ALTER TABLE personnel ADD COLUMN department text;
ALTER TABLE membership_applications ADD COLUMN department text;
INSERT INTO system_settings (key, value) VALUES ('departments', '{"text":"Parks\nFish\nHPS"}');

-- La matriz de permisos admite los dos módulos nuevos (SQLite exige rehacer la tabla para cambiar su CHECK).
CREATE TABLE rank_permissions_new (
  rank_id integer NOT NULL REFERENCES ranks(id) ON DELETE RESTRICT,
  module text NOT NULL,
  can_view integer NOT NULL DEFAULT 0, can_create integer NOT NULL DEFAULT 0, can_edit integer NOT NULL DEFAULT 0, can_delete integer NOT NULL DEFAULT 0, can_approve integer NOT NULL DEFAULT 0,
  PRIMARY KEY (rank_id, module),
  CHECK (can_view OR NOT (can_create OR can_edit OR can_delete OR can_approve)),
  CHECK (module IN ('dashboard','personnel','fleet','operations','flights','certifications','academy','discipline','documents','announcements','calendar',
                    'reports','audit','applications','accounts','settings','backups','armament','logbook','gallery'))
);
INSERT INTO rank_permissions_new SELECT * FROM rank_permissions;
DROP TABLE rank_permissions;
ALTER TABLE rank_permissions_new RENAME TO rank_permissions;
-- Novedades: todos consultan y registran; Flight Supervisor y superiores editan y cierran. Galería: todos publican y comentan; Flight Instructor y superiores moderan.
INSERT INTO rank_permissions (rank_id, module, can_view, can_create, can_edit, can_delete, can_approve) VALUES
  (7,'logbook',1,1,1,1,1),(6,'logbook',1,1,1,1,1),(5,'logbook',1,1,1,0,1),(4,'logbook',1,1,0,0,0),(3,'logbook',1,1,0,0,0),(2,'logbook',1,1,0,0,0),(1,'logbook',1,1,0,0,0),
  (7,'gallery',1,1,1,1,1),(6,'gallery',1,1,1,1,1),(5,'gallery',1,1,1,1,0),(4,'gallery',1,1,0,1,0),(3,'gallery',1,1,0,0,0),(2,'gallery',1,1,0,0,0),(1,'gallery',1,1,0,0,0);

-- Registro de novedades de las unidades (como un registro de officers): qué ha pasado con una aeronave o un tripulante.
INSERT INTO counters VALUES ('report', 0);
CREATE TABLE unit_reports (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  code text NOT NULL UNIQUE,
  occurred_at text NOT NULL,
  category text NOT NULL CHECK (category IN ('Incidencia','Avería','Accidente','Relevo de servicio','Aviso','Otro')),
  priority text NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal','Importante','Urgente')),
  department text,
  fleet_id text REFERENCES fleet(id) ON DELETE SET NULL,
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'Abierta' CHECK (status IN ('Abierta','Cerrada')),
  closing_note text NOT NULL DEFAULT '',
  author_id text REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX unit_reports_ix ON unit_reports (occurred_at DESC);
CREATE INDEX unit_reports_fleet_ix ON unit_reports (fleet_id);
CREATE TABLE unit_report_personnel (
  report_id text NOT NULL REFERENCES unit_reports(id) ON DELETE CASCADE,
  personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  PRIMARY KEY (report_id, personnel_id)
);
CREATE INDEX unit_report_personnel_ix ON unit_report_personnel (personnel_id);

-- Foro de fotos. Cada publicación guarda una foto y su miniatura en el almacén privado de archivos.
CREATE TABLE gallery_posts (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  blob_key text NOT NULL UNIQUE,
  size integer NOT NULL,
  thumb_size integer NOT NULL,
  sha256 text NOT NULL,
  thumb_sha256 text NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  author_id text REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX gallery_posts_ix ON gallery_posts (created_at DESC);
CREATE TABLE gallery_comments (
  id text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  post_id text NOT NULL REFERENCES gallery_posts(id) ON DELETE CASCADE,
  author_id text REFERENCES users(id) ON DELETE SET NULL,
  body text NOT NULL,
  created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX gallery_comments_ix ON gallery_comments (post_id, created_at);
CREATE TABLE gallery_likes (
  post_id text NOT NULL REFERENCES gallery_posts(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);

CREATE TRIGGER unit_reports_version AFTER UPDATE ON unit_reports WHEN NEW.version = OLD.version BEGIN UPDATE unit_reports SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER gallery_posts_version AFTER UPDATE ON gallery_posts WHEN NEW.version = OLD.version BEGIN UPDATE gallery_posts SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
