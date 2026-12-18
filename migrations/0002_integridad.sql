-- Control de concurrencia: cada UPDATE incrementa "version".
CREATE TRIGGER personnel_version AFTER UPDATE ON personnel WHEN NEW.version = OLD.version BEGIN UPDATE personnel SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER users_version AFTER UPDATE ON users WHEN NEW.version = OLD.version BEGIN UPDATE users SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER profiles_version AFTER UPDATE ON profiles WHEN NEW.version = OLD.version BEGIN UPDATE profiles SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER membership_applications_version AFTER UPDATE ON membership_applications WHEN NEW.version = OLD.version BEGIN UPDATE membership_applications SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER fleet_version AFTER UPDATE ON fleet WHEN NEW.version = OLD.version BEGIN UPDATE fleet SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER operations_version AFTER UPDATE ON operations WHEN NEW.version = OLD.version BEGIN UPDATE operations SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER flight_logs_version AFTER UPDATE ON flight_logs WHEN NEW.version = OLD.version BEGIN UPDATE flight_logs SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER certifications_version AFTER UPDATE ON certifications WHEN NEW.version = OLD.version BEGIN UPDATE certifications SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER personnel_certifications_version AFTER UPDATE ON personnel_certifications WHEN NEW.version = OLD.version BEGIN UPDATE personnel_certifications SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER academy_courses_version AFTER UPDATE ON academy_courses WHEN NEW.version = OLD.version BEGIN UPDATE academy_courses SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER academy_records_version AFTER UPDATE ON academy_records WHEN NEW.version = OLD.version BEGIN UPDATE academy_records SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER discipline_records_version AFTER UPDATE ON discipline_records WHEN NEW.version = OLD.version BEGIN UPDATE discipline_records SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER documents_version AFTER UPDATE ON documents WHEN NEW.version = OLD.version BEGIN UPDATE documents SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER announcements_version AFTER UPDATE ON announcements WHEN NEW.version = OLD.version BEGIN UPDATE announcements SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER calendar_events_version AFTER UPDATE ON calendar_events WHEN NEW.version = OLD.version BEGIN UPDATE calendar_events SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;
CREATE TRIGGER system_settings_version AFTER UPDATE ON system_settings WHEN NEW.version = OLD.version BEGIN UPDATE system_settings SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE rowid = NEW.rowid; END;

-- La cuenta fundadora no se elimina, ni se desactiva, ni pierde su condición o su rango.
CREATE TRIGGER founder_user_update BEFORE UPDATE ON users WHEN OLD.is_founder AND NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE name='restoring') AND (NOT NEW.is_founder OR NEW.status <> 'active' OR NEW.personnel_id IS NOT OLD.personnel_id)
BEGIN SELECT RAISE(ABORT, 'La cuenta fundadora está protegida.'); END;
CREATE TRIGGER founder_user_delete BEFORE DELETE ON users WHEN OLD.is_founder AND NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE name='restoring') BEGIN SELECT RAISE(ABORT, 'La cuenta fundadora está protegida.'); END;
CREATE TRIGGER founder_file_update BEFORE UPDATE ON personnel WHEN NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE name='restoring') AND (NEW.rank_id <> OLD.rank_id OR NEW.status = 'Baja') AND EXISTS (SELECT 1 FROM users WHERE is_founder AND personnel_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'La ficha de la cuenta fundadora está protegida.'); END;
CREATE TRIGGER founder_file_delete BEFORE DELETE ON personnel WHEN NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE name='restoring') AND EXISTS (SELECT 1 FROM users WHERE is_founder AND personnel_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'La ficha de la cuenta fundadora está protegida.'); END;

-- La auditoría no admite modificaciones ni borrados. La cadena SHA-256 la calcula el servidor en la misma transacción (worker/audit.mjs).
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'El registro de auditoría no admite modificaciones ni borrados.'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'El registro de auditoría no admite modificaciones ni borrados.'); END;

-- Totales de vuelo.
CREATE TRIGGER flight_totals_insert AFTER INSERT ON flight_logs BEGIN
  INSERT INTO flight_totals SELECT NEW.fleet_id, NEW.duration_minutes, 1 WHERE NEW.status <> 'Rechazado' AND NEW.fleet_id IS NOT NULL ON CONFLICT (entity_id) DO UPDATE SET minutes = minutes + excluded.minutes, flights = flights + 1;
  INSERT INTO flight_totals SELECT NEW.pilot_id, NEW.duration_minutes, 1 WHERE NEW.status <> 'Rechazado' AND NEW.pilot_id IS NOT NULL ON CONFLICT (entity_id) DO UPDATE SET minutes = minutes + excluded.minutes, flights = flights + 1;
  INSERT INTO flight_totals SELECT NEW.copilot_id, NEW.duration_minutes, 1 WHERE NEW.status <> 'Rechazado' AND NEW.copilot_id IS NOT NULL ON CONFLICT (entity_id) DO UPDATE SET minutes = minutes + excluded.minutes, flights = flights + 1;
END;
CREATE TRIGGER flight_totals_delete AFTER DELETE ON flight_logs BEGIN
  UPDATE flight_totals SET minutes = minutes - OLD.duration_minutes, flights = flights - 1 WHERE entity_id = OLD.fleet_id AND OLD.status <> 'Rechazado' AND OLD.fleet_id IS NOT NULL;
  UPDATE flight_totals SET minutes = minutes - OLD.duration_minutes, flights = flights - 1 WHERE entity_id = OLD.pilot_id AND OLD.status <> 'Rechazado' AND OLD.pilot_id IS NOT NULL;
  UPDATE flight_totals SET minutes = minutes - OLD.duration_minutes, flights = flights - 1 WHERE entity_id = OLD.copilot_id AND OLD.status <> 'Rechazado' AND OLD.copilot_id IS NOT NULL;
END;
CREATE TRIGGER flight_totals_update AFTER UPDATE OF fleet_id, pilot_id, copilot_id, status, departure_time, arrival_time ON flight_logs BEGIN
  UPDATE flight_totals SET minutes = minutes - OLD.duration_minutes, flights = flights - 1 WHERE entity_id = OLD.fleet_id AND OLD.status <> 'Rechazado' AND OLD.fleet_id IS NOT NULL;
  UPDATE flight_totals SET minutes = minutes - OLD.duration_minutes, flights = flights - 1 WHERE entity_id = OLD.pilot_id AND OLD.status <> 'Rechazado' AND OLD.pilot_id IS NOT NULL;
  UPDATE flight_totals SET minutes = minutes - OLD.duration_minutes, flights = flights - 1 WHERE entity_id = OLD.copilot_id AND OLD.status <> 'Rechazado' AND OLD.copilot_id IS NOT NULL;
  INSERT INTO flight_totals SELECT NEW.fleet_id, NEW.duration_minutes, 1 WHERE NEW.status <> 'Rechazado' AND NEW.fleet_id IS NOT NULL ON CONFLICT (entity_id) DO UPDATE SET minutes = minutes + excluded.minutes, flights = flights + 1;
  INSERT INTO flight_totals SELECT NEW.pilot_id, NEW.duration_minutes, 1 WHERE NEW.status <> 'Rechazado' AND NEW.pilot_id IS NOT NULL ON CONFLICT (entity_id) DO UPDATE SET minutes = minutes + excluded.minutes, flights = flights + 1;
  INSERT INTO flight_totals SELECT NEW.copilot_id, NEW.duration_minutes, 1 WHERE NEW.status <> 'Rechazado' AND NEW.copilot_id IS NOT NULL ON CONFLICT (entity_id) DO UPDATE SET minutes = minutes + excluded.minutes, flights = flights + 1;
END;
