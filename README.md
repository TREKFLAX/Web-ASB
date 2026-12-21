# ASB Management System, edición Cloudflare

Portal de gestión del **Air Support Bureau** (San Andreas State Police Services, GTAHUB). Multiusuario, sobre Cloudflare Workers y pensado para su plan gratuito.

Cómo publicarlo: [INSTALL.md](INSTALL.md).

## Arquitectura

| Capa | Tecnología |
|---|---|
| Frontend | HTML, CSS y JavaScript nativos, sin compilación ni CDN. Tipografías, emblema e iconos locales |
| Entrada | Cloudflare Worker, que solo reparte las peticiones |
| Aplicación y datos | Durable Object `AsbDatabase` con SQLite |
| Archivos y copias | Durable Object `AsbFiles`, privado y sin dirección pública |
| Tareas diarias | Cron Trigger (05:17 UTC) |

No hay dependencias de producción. `wrangler` solo se usa para publicar y probar.

```
ASB-CLOUDFLARE/
├── publicar.cmd  publicar.mjs   Publicación automática
├── wrangler.jsonc               Configuración de Cloudflare
├── public/                      Lo único que se publica en la web
├── worker/                      Servidor (permisos, sesiones, auditoría, copias y routes/)
├── migrations/                  Esquema, integridad y datos iniciales
├── tests/                       Pruebas de API y recorrido de interfaz
└── README.md  INSTALL.md
```

### Por qué Durable Objects y no D1 o R2

- El plan gratuito limita un Worker a 10 ms de CPU por petición: no basta para proteger contraseñas con scrypt. Un Durable Object dispone de 30 segundos.
- Permiten transacciones completas, que necesitan la jerarquía, los vuelos y la auditoría. D1 ejecuta lotes, no transacciones con lógica intermedia.
- Guardar ahí los archivos evita contratar R2 u otro servicio.

## Límites del plan gratuito

Documentación oficial consultada el 17/12/2026. Los diarios se restablecen a las 00:00 UTC.

| Límite | Gratis |
|---|---|
| Peticiones al servidor | 100.000 al día |
| Filas leídas | 5 millones al día |
| Filas escritas | 100.000 al día |
| Almacenamiento (datos, archivos y copias) | 5 GB en total |

La documentación no es coherente sobre el máximo de cada almacén: una página indica 10 GB y otra, 1 GB en el plan gratuito. Cuenta con 1 GB para adjuntos y vigila el uso en el panel de Cloudflare.

Consumo medido con 100 miembros y 5.000 vuelos: 

| Acción | Filas leídas | Filas escritas |
|---|---|---|
| Consulta automática cada 30 s | 24 | 0 |
| Abrir el Dashboard | 5.220 | 0 |
| Abrir Horas de vuelo | 4.055 | 0 |
| Abrir Personal | 631 | 0 |
| Registrar un vuelo | 36 | 15 |

Con ese historial equivale a unas 950 aperturas del Dashboard al día. Con menos vuelos, el margen es mucho mayor.

Al superar un límite, el portal da error hasta la medianoche UTC. Mientras sigas en el plan Free no hay cargos por exceso.

## Reforma operativa 2.4
- **FTO:** Flight Supervisor recibe permiso de evaluación conforme al SOP-009; la designación sigue reservada a Chief Air/Deputy Chief Air.
- **SAR y marítimo:** los formularios solo ofrecen coordinadores activos con SAR-OPS o MAR-AIR vigente; el backend vuelve a validar la certificación.

- **Artillado:** suspensión general permanente como estado por defecto. Los usos excepcionales requieren documento departamental adjunto, operación, aeronave, responsable habilitado, propósito, alcance y ventana máxima de seis horas. La autorización se crea únicamente con dos firmas independientes de Chief Air y Deputy Chief Air; la antigua ruta de autorización directa está deshabilitada.
- **Sanciones de artillado y Helicam:** los incidentes abren expediente de investigación. La medida propuesta sobre una certificación se aplica solo al resolver el expediente como procedente; si se anula, no se ejecuta. Una autorización especial concreta puede retirarse cautelarmente mientras se investiga. El reentrenamiento asigna el curso correspondiente (ART-01 o HEL-01).
- **FTO:** designación reservada a Chief Air/Deputy Chief Air para Flight Instructor o superior activo. La evaluación puntúa cinco criterios de 0 a 20; apto requiere 80/100 y mínimo 12 en cada criterio. FTO-CERT vence a los 90 días.
- **SAR / ByR:** módulo de misiones con responsable certificado SAR-OPS, personal, aeronave, estados y resultado. SOP-006 incluye un programa de activación de 30 días.
- **Apoyo marítimo:** módulo MAR con coordinador MAR-AIR, registro de observación y transferencia. La unidad marítima conserva el mando del incidente.
- **Documentación:** los SOP-005 a SOP-009 están incorporados en la base de datos y visibles desde Documentación. No se pueden borrar los SOP oficiales; SOP-005 y los procedimientos SAR, marítimo, Helicam y FTO son visibles para todos los rangos.
- **Base de datos y backups:** migraciones 0007–0008, esquema de backup `cf-0008` y compatibilidad de restauración con `cf-0006`, `cf-0007` y anteriores. Al restaurar se conserva el contenido vigente de los SOP oficiales y se desactivan preventivamente autorizaciones especiales activas.

**Instalación:** esta versión requiere Node.js 22.19.0 o posterior por el requisito de Wrangler 4.175. El script `publicar.mjs` verifica la versión antes de instalar o desplegar.

**Estado de verificación:** migraciones 0001–0008 probadas en SQLite; sintaxis de módulos revisada. No se ha desplegado en una cuenta Cloudflare real desde este entorno. La ejecución completa de Wrangler/tests de workerd requiere Node.js 22.19.0 o posterior.

## Módulos

Dashboard, Inicio de turno, Personal, Rangos y divisiones, Clasificación, Cuentas, Solicitudes, Flota, Horas de vuelo, Novedades, Operaciones, Certificaciones, Academia, Disciplina, Canal de sanciones, Calendario, Anuncios, Documentación, Foro de fotos, Sugerencias, Informes, Auditoría, Notificaciones, Artillado, Configuración y Copias de seguridad.

### Añadido en la versión 2.2 (prueba interna)

- **Inicio de turno.** Tablero con todas las aeronaves (disponible, en servicio o en mantenimiento). Un turno puede iniciarse **en vivo** (el reloj corre hasta pulsar «Finalizar») o registrarse **con hora de inicio y de finalización**. Al terminar se crea el vuelo, pendiente de validar, con la duración exacta. Mientras dura, la aeronave figura «En vuelo» y ni ella ni su tripulación pueden empezar otro turno. Si la hora de fin es anterior a la de inicio, el turno cruzó la medianoche.
- **Foto de cada aeronave.** Se sube desde su ficha en Flota (se reduce en el navegador a 1600 px). Sin foto, se muestra una silueta según el tipo.
- **Canal de sanciones.** Lo leen todos los rangos; publican Flight Supervisor y superiores, solo sobre rangos inferiores. Cada comunicado indica tipo, gravedad, motivo, medida y fechas, y pasa solo a «Cumplida» al vencer. Puede vincularse a un expediente de Disciplina, cuyos hechos siguen siendo reservados. Se puede anular con motivo.
- **Sugerencias.** Todos envían y apoyan; Deputy Chief Air y Chief Air responden y cambian el estado (recibida, en estudio, aceptada, implementada, descartada). En las anónimas el buzón no muestra el nombre a nadie, pero el registro de auditoría sí guarda quién la envió.

### Añadido en la versión 2.1 (prueba interna)

- **Departamento de origen.** Cada miembro indica su departamento (Parks, Fish, HPS) al registrarse; la jefatura puede cambiarlo al aprobar o en la ficha. La lista se edita en Configuración. Aparece en Personal, Divisiones, informes y clasificación.
- **Novedades.** Registro de lo que ocurre con una unidad (incidencia, avería, accidente, relevo, aviso), con aeronave, departamento afectado y personal implicado. Las de prioridad Importante o Urgente avisan a todo el Bureau. El autor puede corregirla mientras sigue abierta; Flight Supervisor o superior la cierra con una nota.
- **Clasificación.** Podio y tabla por horas de vuelo del mes, el mes anterior, el año o todo el histórico, con totales por departamento. Solo cuentan los vuelos **validados**; piloto y copiloto suman las horas.
- **Foro de fotos.** Publicación de fotos con me gusta y comentarios. El navegador reduce cada foto (2048 px, JPEG) antes de subirla, lo que también elimina los datos de ubicación de la cámara. Máximo 8 MB por foto. Las fotos entran en el ZIP de archivos de Copias.
- Contraseñas de **8 caracteres** como mínimo.
- El calendario no necesita cambios para 2027: muestra cualquier año.

## Jerarquía y permisos

- Siete rangos oficiales. SAR es una especialización, no un rango.
- Cada petición vuelve a leer el rango y los permisos en la base de datos. El menú solo oculta opciones: quien autoriza es el servidor.
- Nadie gestiona a rangos iguales o superiores, ni se asciende, ni cambia sus permisos, ni concede un permiso que no tiene.
- Chief Air conserva siempre la autoridad máxima. Solo la cuenta fundadora puede nombrar a otro Chief Air o gestionarlo.
- La cuenta fundadora está protegida también con disparadores en la base de datos.
- Un miembro «Suspendido» puede consultar, pero no modificar.

## Seguridad

- Contraseñas con scrypt (N=2^15, r=8, p=1) y salt individual. Mínimo 8 caracteres.
- Sesiones aleatorias de 256 bits. En la base de datos solo se guarda su huella. Cookie `__Host-`, HttpOnly, Secure, SameSite=Strict.
- Token CSRF por sesión y comprobación de origen en toda operación de escritura.
- Límites de intentos en la base de datos, comunes a todas las instancias.
- Consultas parametrizadas, escape automático de HTML y política CSP sin código en línea.
- Archivos: máximo 10 MB, lista cerrada de tipos y comprobación de la firma real del contenido.
- Auditoría encadenada con SHA-256, sin modificación ni borrado. Quien controle la cuenta de Cloudflare podría reescribir la cadena completa: para detectarlo, guarda periódicamente el CSV exportado fuera del sistema.

## Concurrencia

Cada registro editable lleva un número de versión. Si dos personas editan lo mismo, se guarda el primero y el segundo recibe un aviso con los datos actuales. El servidor atiende las operaciones en cola y en transacciones, así que nunca se mezclan.

Los navegadores consultan cambios cada 30 segundos. La consulta se detiene con la pestaña oculta o tras 5 minutos sin actividad, para no gastar el límite diario.

## Copias de seguridad

| Copia | Contenido | Retención |
|---|---|---|
| Automática (05:17 UTC) | Toda la base de datos | Las 14 últimas, configurable |
| Manual | Toda la base de datos | Hasta que se elimine |
| Previa a restauración | Toda la base de datos | Hasta que se elimine |
| ZIP de archivos | Contenido de los adjuntos | Donde lo guardes |

**Recuperación:** restaura primero los datos y después, si faltan adjuntos, usa «Recuperar archivos» con el ZIP. «Comprobar integridad» indica qué falta.

Limitaciones:

- Las copias se guardan en tu misma cuenta de Cloudflare. Si se elimina el proyecto, se pierden: **descarga una copia de vez en cuando.**
- Incluyen hashes de contraseñas y datos personales. Solo un Chief Air puede descargarlas o restaurarlas; un archivo externo, solo el fundador.
- La restauración cierra todas las sesiones y no sobrescribe la auditoría.
- Restaurar reescribe todas las tablas: con 5.000 vuelos gasta unas 56.000 de las 100.000 filas diarias. No restaures dos veces el mismo día con ese volumen.
- Los adjuntos borrados se conservan 30 días. Una copia más antigua puede necesitar el ZIP.
- Las copias de la edición para Netlify no son compatibles con esta.

## Pruebas

```bash
npm ci
npm test        # API completa en workerd, el motor real de Cloudflare, con SQLite
```

Recorrido de interfaz, con `npm run dev` en marcha y la base vacía:

```bash
npm install --no-save playwright && npx playwright install chromium
ASB_SETUP_SECRET=el-mismo-secreto npm run test:e2e
```

### Resultados del 18/12/2026

| Batería | Resultado |
|---|---|
| API en workerd, incluido el acceso simultáneo | 51 de 51 |
| Recorrido en Chromium, con varios usuarios y móvil | 31 de 31 flujos |
| Empaquetado con Wrangler | Correcto |

**No probado:** la publicación en una cuenta real de Cloudflare, el disparo del cron por su reloj (sí su código), ni navegadores distintos de Chromium. `publicar.mjs` se ha probado con una simulación de Wrangler, no contra Cloudflare.

## Referencias y decisiones

- **HTML anterior:** se han recuperado la matriz de permisos, cursos, parte del catálogo de certificaciones, SOP, intervalos de mantenimiento y los módulos. Se han descartado IndexedDB y la autenticación en el navegador, y los datos de equipamiento y ubicación de aeronaves, que no constaban en el encargo.
- **Vídeo de Discord:** la pantalla «Rangos y divisiones» reproduce la gestión de miembros por rol, con formato `[placa] Nombre`. Las habilitaciones AD y Tactical Flight Officer (Helicam) están en el catálogo como certificaciones. No se han cargado los nombres reales que aparecen en el vídeo.
- **Varios rangos a la vez:** en Discord hay personas con dos rangos ASB. Aquí cada miembro tiene uno solo, el que determina sus permisos.
- **Emblema:** diseño, colores y proporciones intactos. Se conserva el original y se usan versiones reducidas con el fondo negro exterior transparente.
- **GTAHub Safe Roads:** la referencia no llegó con los archivos. La navegación sigue la descripción del encargo.
- **AIR-90:** figura como modelo pendiente de confirmar y en mantenimiento.
- **Validación:** nadie valida sus propios vuelos ni se certifica a sí mismo, salvo el fundador.
- **Correo:** no se envía ninguno. La recuperación avisa a la jefatura, que entrega una contraseña temporal.
