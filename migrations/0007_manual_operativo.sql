-- Contenido completo de los SOP de la reforma operativa, visible desde el módulo Documentación.
-- SOP-005 queda visible para todos los rangos; las acciones siguen protegidas por permisos.
UPDATE documents SET title='Manual de Gobernanza y Uso Especial de Artillado', edition='2.1', body='SOP-005 — GOBERNANZA Y USO ESPECIAL DE ARTILLADO

ESTADO: SUSPENDIDO COMO POLÍTICA GENERAL.

La certificación AD-ARTILLADO acredita formación interna y nunca autoriza una operación. Solo puede tramitarse una excepción puntual si existe autorización departamental oficial, vigente y adjunta como documento de categoría Autorización. La excepción se limita a la operación, aeronave, responsable, propósito, alcance y horario aprobados.

REQUISITOS: operación planificada o en curso; aeronave disponible; responsable activo con AD-ARTILLADO vigente; finalidad y alcance descritos; ventana máxima de seis horas; documento oficial adjunto.

DOBLE APROBACIÓN: deben aprobar cuentas distintas de Chief Air y Deputy Chief Air. Quien solicita no puede aprobar su solicitud. Un Supervisor puede elevarla, pero no aprobar ni activar el uso especial. Una aprobación parcial mantiene la solicitud pendiente.

SEGUIMIENTO: la autorización caduca a su hora de expiración. Debe revocarse si la operación se cancela, el documento pierde vigencia, la aeronave deja de estar disponible, el responsable deja de cumplir requisitos o la cúpula retira la excepción.

INCIDENCIAS: uso sin autorización, fuera del alcance, incumplimiento de protocolo, falta de registro, uso negligente en roleplay u otra conducta documentada. La incidencia abre investigación y no constituye por sí sola una declaración de culpabilidad. Se debe preservar evidencia, escuchar la versión del miembro, resolver el expediente y aplicar una medida proporcional.

ESCALA ORIENTATIVA: Leve: advertencia/reentrenamiento; Moderada: reentrenamiento o suspensión temporal; Grave: suspensión y revisión; Muy grave: revocación y elevación a la autoridad departamental. La medida final se ejecuta tras la resolución. Una autorización especial concreta puede retirarse cautelarmente sin convertir esa retirada en sanción definitiva.

La suspensión general no se levanta por este SOP. La excepción no es general ni indefinida. SOP completo: MANUAL_OPERATIVO_ASB_REFORMA.md.', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE code='SOP-005';
UPDATE documents SET title='Protocolo de Búsqueda y Rescate (SAR)', edition='1.1', body='SOP-006 — PROTOCOLO DE BÚSQUEDA Y RESCATE (SAR / ByR)

OBJETIVO: dar actividad recurrente y trazable a la unidad de Búsqueda y Rescate mediante misiones de roleplay y ejercicios identificados como simulacros.

TIPOS: persona desaparecida, accidente aéreo simulado, emergencia médica, rescate acuático, búsqueda terrestre con apoyo aéreo y ejercicios de coordinación.

CADA MISIÓN DEBE REGISTRAR: código SAR; prioridad; hora de activación; zona y referencia; objetivo; coordinador; aeronave; participantes y funciones; briefing; actualizaciones; resultado y cierre. Estados: Planificada → Activada → En búsqueda → Rescate en curso → Finalizada. Puede cancelarse con motivo. No se finaliza sin resultado.

PLAN DE 30 DÍAS: Semana 1, reunión de unidad y ejercicio de comunicaciones; Semana 2, simulacro de persona desaparecida; Semana 3, simulacro de rescate acuático o accidente aéreo; Semana 4, ejercicio integral y evaluación posterior.

INDICADORES: misiones y simulacros diferenciados; fichas completas; cierres con resultado; participación; certificaciones vigentes e incidencias. Se valora la calidad del roleplay, no la cantidad por sí sola.', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE code='SOP-006';
UPDATE documents SET title='Protocolo de Apoyo Aéreo Marítimo', edition='1.1', body='SOP-007 — APOYO AÉREO EN PERSECUCIONES MARÍTIMAS

La unidad marítima o autoridad que dirige el incidente conserva el mando. El ASB presta observación y coordinación en el roleplay; no asume el control del dispositivo marítimo ni sustituye a su responsable.

REGISTRO: código MAR; hora de inicio; zona; descripción identificativa disponible en el escenario; operación vinculada; coordinador; aeronave; observaciones comunicadas; unidad receptora al transferir; resultado y cierre.

ESTADOS: Solicitada → En apoyo aéreo → Transferida → Finalizada. Puede cancelarse con motivo. La transferencia debe identificar la unidad receptora y la finalización exige resultado.

Las comunicaciones deben ser claras, breves y pertinentes al escenario. Evita órdenes contradictorias, duplicación de mando o interferencia con el canal de la unidad marítima. No se incluyen datos personales innecesarios ni información fuera del roleplay.', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE code='SOP-007';
UPDATE documents SET title='Normativa de Uso de Helicam', edition='1.1', body='SOP-008 — USO RESPONSABLE DE HELICAM

Solo personal con TFO-HELICAM vigente y función asignada puede operar la cámara. La habilitación no concede facultades ilimitadas ni permite su uso fuera de las normas de GTAHUB.

USO PERMITIDO: observación vinculada a una operación o entrenamiento autorizado; información pertinente al objetivo; comunicaciones por el canal establecido; conservación de evidencias cuando el servidor lo permita; registro de incidencias.

PROHIBIDO: uso por curiosidad o fuera de misión; grabar o seguir a jugadores ajenos al escenario sin justificación; difundir capturas fuera de canales autorizados; alterar registros; interferir deliberadamente con comunicaciones; operar con habilitación suspendida o revocada.

SANCIONES ORIENTATIVAS: Leve, advertencia y reentrenamiento; Moderada, reentrenamiento o suspensión temporal; Grave, suspensión de TFO-HELICAM y revisión de funciones; Muy grave, revocación y elevación departamental. Toda incidencia debe identificar miembro, operación, categoría, gravedad, hechos, medida propuesta y resolución. La suspensión/revocación se ejecuta tras resolución como procedente; si se anula, no se aplica.', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE code='SOP-008';
UPDATE documents SET title='Evaluación y Habilitación FTO', edition='1.1', body='SOP-009 — CERTIFICACIONES Y EVALUACIÓN FLIGHT TRAINING OFFICER (FTO)

SAR es especialización, no rango. La designación FTO es responsabilidad formativa, no rango. Solo miembros activos con rango Flight Instructor o superior pueden ser designados por Chief Air o Deputy Chief Air. La designación no permite impartir evaluaciones finales hasta superar FTO-CERT.

EVALUACIÓN FTO: la realiza Flight Supervisor o la cúpula, sin evaluar la propia ficha. Cinco criterios, cada uno de 0 a 20: conocimiento de manual y normativa; aplicación de protocolos y límites; metodología de instrucción; comunicaciones y coordinación; calidad de registros y trazabilidad.

APTO: mínimo 80/100 y al menos 12/20 en cada criterio. Vigencia: 90 días. NO APTO: se registra nota y áreas de mejora; no debe actuar como FTO certificado hasta completar refuerzo y reevaluación. Los resultados anteriores no se eliminan.

CERTIFICACIONES BASE: AD-ARTILLADO (formación únicamente, no autorización); TFO-HELICAM; FTO-CERT; SAR-OPS; MAR-AIR. Cada asignación debe registrar instructor, resultado, emisión, vencimiento y estado. La cúpula revisa trimestralmente designaciones y vencimientos.', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE code='SOP-009';
UPDATE documents SET min_rank_id=1, summary='Normativa institucional: suspensión general; las excepciones requieren autorización departamental y doble aprobación de la cúpula.' WHERE code='SOP-005';
UPDATE documents SET min_rank_id=1 WHERE code IN ('SOP-006','SOP-007','SOP-008','SOP-009');
