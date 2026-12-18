INSERT INTO ranks (id, code, name, short) VALUES
  (7,'chief_air','Chief Air','CA'),(6,'deputy_chief_air','Deputy Chief Air','DCA'),(5,'flight_supervisor','Flight Supervisor','FS'),
  (4,'flight_instructor','Flight Instructor','FI'),(3,'lead_pilot','Lead Pilot','LP'),(2,'flight_officer','Flight Officer','FO'),
  (1,'aviation_trainee','Aviation Trainee','AT');

-- Matriz inicial: rango, módulo, ver, crear, editar, eliminar, aprobar. Editable desde Configuración.
INSERT INTO rank_permissions (rank_id, module, can_view, can_create, can_edit, can_delete, can_approve) VALUES
  (7,'dashboard',1,1,1,1,1),(6,'dashboard',1,0,0,0,0),(5,'dashboard',1,0,0,0,0),(4,'dashboard',1,0,0,0,0),(3,'dashboard',1,0,0,0,0),(2,'dashboard',1,0,0,0,0),(1,'dashboard',1,0,0,0,0),
  (7,'personnel',1,1,1,1,1),(6,'personnel',1,1,1,1,1),(5,'personnel',1,1,1,0,0),(4,'personnel',1,0,0,0,0),(3,'personnel',1,0,0,0,0),(2,'personnel',1,0,0,0,0),(1,'personnel',0,0,0,0,0),
  (7,'fleet',1,1,1,1,1),(6,'fleet',1,1,1,1,1),(5,'fleet',1,0,1,0,1),(4,'fleet',1,0,1,0,0),(3,'fleet',1,0,0,0,0),(2,'fleet',1,0,0,0,0),(1,'fleet',1,0,0,0,0),
  (7,'operations',1,1,1,1,1),(6,'operations',1,1,1,1,1),(5,'operations',1,1,1,0,1),(4,'operations',1,1,1,0,0),(3,'operations',1,1,1,0,0),(2,'operations',1,0,0,0,0),(1,'operations',1,0,0,0,0),
  (7,'flights',1,1,1,1,1),(6,'flights',1,1,1,1,1),(5,'flights',1,1,1,0,1),(4,'flights',1,1,1,0,0),(3,'flights',1,1,1,0,0),(2,'flights',1,1,0,0,0),(1,'flights',1,1,0,0,0),
  (7,'certifications',1,1,1,1,1),(6,'certifications',1,1,1,1,1),(5,'certifications',1,1,1,0,0),(4,'certifications',1,1,1,0,0),(3,'certifications',1,0,0,0,0),(2,'certifications',1,0,0,0,0),(1,'certifications',1,0,0,0,0),
  (7,'academy',1,1,1,1,1),(6,'academy',1,1,1,1,1),(5,'academy',1,1,1,0,0),(4,'academy',1,1,1,0,1),(3,'academy',1,0,0,0,0),(2,'academy',1,0,0,0,0),(1,'academy',1,0,0,0,0),
  (7,'discipline',1,1,1,1,1),(6,'discipline',1,1,1,0,1),(5,'discipline',1,1,1,0,0),(4,'discipline',0,0,0,0,0),(3,'discipline',0,0,0,0,0),(2,'discipline',0,0,0,0,0),(1,'discipline',0,0,0,0,0),
  (7,'documents',1,1,1,1,1),(6,'documents',1,1,1,1,1),(5,'documents',1,1,1,0,0),(4,'documents',1,1,1,0,0),(3,'documents',1,0,0,0,0),(2,'documents',1,0,0,0,0),(1,'documents',1,0,0,0,0),
  (7,'announcements',1,1,1,1,1),(6,'announcements',1,1,1,1,1),(5,'announcements',1,1,1,0,0),(4,'announcements',1,0,0,0,0),(3,'announcements',1,0,0,0,0),(2,'announcements',1,0,0,0,0),(1,'announcements',1,0,0,0,0),
  (7,'calendar',1,1,1,1,1),(6,'calendar',1,1,1,1,1),(5,'calendar',1,1,1,1,0),(4,'calendar',1,1,1,0,0),(3,'calendar',1,0,0,0,0),(2,'calendar',1,0,0,0,0),(1,'calendar',1,0,0,0,0),
  (7,'reports',1,1,1,1,1),(6,'reports',1,0,0,0,0),(5,'reports',1,0,0,0,0),(4,'reports',1,0,0,0,0),(3,'reports',0,0,0,0,0),(2,'reports',0,0,0,0,0),(1,'reports',0,0,0,0,0),
  (7,'audit',1,1,1,1,1),(6,'audit',1,0,0,0,0),(5,'audit',0,0,0,0,0),(4,'audit',0,0,0,0,0),(3,'audit',0,0,0,0,0),(2,'audit',0,0,0,0,0),(1,'audit',0,0,0,0,0),
  (7,'applications',1,1,1,1,1),(6,'applications',1,0,1,0,1),(5,'applications',1,0,1,0,0),(4,'applications',0,0,0,0,0),(3,'applications',0,0,0,0,0),(2,'applications',0,0,0,0,0),(1,'applications',0,0,0,0,0),
  (7,'accounts',1,1,1,1,1),(6,'accounts',1,1,1,0,0),(5,'accounts',0,0,0,0,0),(4,'accounts',0,0,0,0,0),(3,'accounts',0,0,0,0,0),(2,'accounts',0,0,0,0,0),(1,'accounts',0,0,0,0,0),
  (7,'settings',1,1,1,1,1),(6,'settings',1,0,0,0,0),(5,'settings',0,0,0,0,0),(4,'settings',0,0,0,0,0),(3,'settings',0,0,0,0,0),(2,'settings',0,0,0,0,0),(1,'settings',0,0,0,0,0),
  (7,'backups',1,1,1,1,1),(6,'backups',1,0,0,0,0),(5,'backups',0,0,0,0,0),(4,'backups',0,0,0,0,0),(3,'backups',0,0,0,0,0),(2,'backups',0,0,0,0,0),(1,'backups',0,0,0,0,0),
  (7,'armament',1,1,1,1,1),(6,'armament',1,0,0,0,0),(5,'armament',1,0,0,0,0),(4,'armament',1,0,0,0,0),(3,'armament',0,0,0,0,0),(2,'armament',0,0,0,0,0),(1,'armament',0,0,0,0,0);

INSERT INTO specializations (code, name, description) VALUES
  ('SAR','Rescue Flight Officer (SAR)','Especialización en búsqueda y rescate. No es un rango.');

INSERT INTO fleet (callsign, game_model, real_model, model_pending, category, status, maintenance_interval, max_crew, notes) VALUES
  ('AIR-40','Conada','MD902 Explorer',0,'Helicóptero','Operativa',100,4,''),
  ('AIR-50','Buzzard','MH-6 Little Bird',0,'Helicóptero','Operativa',80,2,''),
  ('AIR-60','Dodo','DHC-2 Beaver',0,'Hidroavión','Operativa',120,4,''),
  ('AIR-70','Mammatus','Cessna-152',0,'Ala fija','Operativa',100,2,''),
  ('AIR-80','Polmav','AS350B',0,'Helicóptero','Operativa',100,4,''),
  ('AIR-90','Polmav','',1,'Helicóptero','En mantenimiento',100,4,'Modelo real pendiente de confirmar por la jefatura.'),
  ('AIR-100','Buzzard','MH-6 Little Bird 2',0,'Helicóptero','Operativa',80,2,''),
  ('DUSTER-01','Duster','Stearman PT-17',0,'Ala fija','Operativa',60,2,'');

-- Habilitaciones "AD" y Helicam: existentes en el Discord de SASP (vídeo de referencia). CERT-*: recuperadas del HTML anterior.
INSERT INTO certifications (code, name, category, min_rank_id, validity_days, requires_armament, description) VALUES
  ('AD-RESCUER','AD Rescuer','Air Division',1,NULL,0,'Habilitación de rescatador.'),
  ('AD-RESCAT','AD Rescate','Air Division',1,NULL,0,'Habilitación de rescate aéreo.'),
  ('AD-ALA-FIJA','AD Ala Fija','Air Division',1,NULL,0,'Habilitación para aeronaves de ala fija.'),
  ('AD-ARTILLADO','AD Artillado','Air Division',1,NULL,1,'Suspendida mientras el artillado no tenga autorización oficial.'),
  ('AD-PARACAIDISMO','AD Paracaidismo','Air Division',1,NULL,0,'Habilitación de paracaidismo.'),
  ('AD-RIDE-ALONG','AD Ride Along','Air Division',1,NULL,0,'Autorización de acompañante en vuelo.'),
  ('TFO-HELICAM','Tactical Flight Officer (Helicam)','Air Division',1,NULL,0,'Operador de cámara aérea.'),
  ('CERT-BAS','Habilitación Básica de Vuelo Policial','Base',1,365,0,'Despegue, aterrizaje y radio ASB.'),
  ('CERT-NIT','Vuelo Nocturno (NVG/IFR)','Especialidad',2,365,0,'Operaciones con visibilidad limitada.'),
  ('CERT-SEA','Operaciones Anfibias / Hidroavión','Especialidad',2,365,0,'Amerizaje y patrulla costera con AIR-60.'),
  ('CERT-TAC','Piloto MH-6 Little Bird','Aeronave',3,180,0,'AIR-50 y AIR-100.'),
  ('CERT-INST','Instructor de Vuelo Certificado','Academia',4,365,0,'Evaluación de alumnos en la Academia.');

INSERT INTO academy_courses (code, phase, name, pass_score, description) VALUES
  ('ACAD-01','Fase I','Inducción Institucional ASB y Radio',80,'Cadena de mando, códigos 10 y fraseología.'),
  ('ACAD-02','Fase I','Espacio Aéreo y Cartografía',80,'Sectores, altitudes y orientación cardinal.'),
  ('ACAD-03','Fase II','Prevuelo y Emergencias',85,'Listas de comprobación, autorrotación y fallos.'),
  ('ACAD-04','Fase II','Vuelo Básico de Ala Fija (AIR-70)',75,'Circuitos y aterrizajes en Cessna-152.'),
  ('ACAD-05','Fase III','Helicóptero Policial (Polmav / Conada)',80,'Estacionario y patrullaje urbano.'),
  ('ACAD-06','Fase III','Coordinación Tierra-Aire y Persecución',85,'Reporte direccional y foco nocturno.'),
  ('ACAD-07','Final','Examen Práctico de Graduación ASB',85,'Misión evaluada por Flight Instructor o superior.');

INSERT INTO documents (code, title, category, min_rank_id, pinned, body) VALUES
  ('SOP-001','Protocolo de Despegue y Comunicaciones','Procedimiento',1,1,'1. Solicitar autorización antes de abandonar la plataforma.
2. Identificarse siempre por el callsign oficial (AIR-40, AIR-80, etc.), posición y altitud.
3. Mantener mensajes breves con orientación N/S/E/O y registrar cada salida en Horas de vuelo.'),
  ('SOP-002','Lista de Comprobación Prevuelo','Formulario',1,1,'[ ] Verificar en el sistema que la aeronave está Operativa.
[ ] Comprobar las horas frente al intervalo de mantenimiento.
[ ] Revisar rotores o alas, combustible, radio y reflector.
[ ] Al finalizar: estacionar, registrar el vuelo y anotar incidencias.'),
  ('SOP-003','Apoyo en Persecución y Uso de Cámara','Procedimiento',2,0,'El piloto mantiene altura y trayectoria segura. El observador gestiona la cámara y reporta calles, sentido y ocupantes. Anunciar el relevo con 5 minutos de margen.'),
  ('SOP-004','Jerarquía Oficial y Régimen Disciplinario','Normativa',1,0,'1. Chief Air
2. Deputy Chief Air
3. Flight Supervisor
4. Flight Instructor
5. Lead Pilot
6. Flight Officer
7. Aviation Trainee

Rescue Flight Officer (SAR) es una especialización, no un rango.
Nadie puede ascenderse a sí mismo ni sancionar a rangos iguales o superiores.');

INSERT INTO system_settings (key, value) VALUES
  ('general', '{"org":"San Andreas State Police Services","unit":"Air Support Bureau","community":"GTAHUB"}'),
  ('security', '{"session_hours":12,"idle_minutes":120,"remember_days":30,"max_attempts":5,"lock_minutes":15,"registration_open":true}'),
  ('sync', '{"interval_seconds":30,"pause_after_minutes":5}'),
  ('alerts', '{"certification_days":30}'),
  ('backups', '{"automatic":true,"keep":14}'),
  ('rules', '{"text":"1. Respetar la cadena de mando del Air Support Bureau.\n2. Mantener una conducta acorde al rol y a las normas de GTAHUB.\n3. Utilizar las aeronaves solo con autorización y habilitación vigente.\n4. Registrar cada vuelo con datos veraces.\n5. No compartir la cuenta ni documentación interna."}');
