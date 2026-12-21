# Publicar el portal en Cloudflare (gratis)

Tiempo aproximado: 10 minutos. No necesitas dominio ni saber programar.

## 1. Prepara lo necesario

1. **Cuenta de Cloudflare**: créala en https://dash.cloudflare.com/sign-up y **confirma el correo**. Quédate en el plan Free.
2. **Node.js 22.19.0 o posterior (LTS)**: descárgalo de https://nodejs.org e instálalo con las opciones por defecto.
3. Descomprime `ASB-CLOUDFLARE.zip` en una carpeta normal, por ejemplo `Documentos`. No lo ejecutes desde dentro del ZIP.

## 2. Publica

En Windows, doble clic en **`publicar.cmd`**. En otros sistemas, `node publicar.mjs`.

1. Instala las herramientas de Cloudflare (solo la primera vez).
2. Abre el navegador para que inicies sesión. Pulsa **Allow**.
3. La primera vez, Cloudflare puede pedirte un nombre para tu dirección gratuita. Si eliges `gtahub`, el portal quedará en `https://asb-management.gtahub.workers.dev`.
4. Publica el portal y crea la base de datos, el almacén de archivos y la copia diaria.
5. Muestra el **secreto de inicialización**. Cópialo.

Windows puede avisar de que no reconoce `publicar.cmd`, porque viene de Internet: «Más información» y «Ejecutar de todas formas». Puedes abrirlo con el Bloc de notas para ver lo que hace.

## 3. Crea la cuenta fundadora

1. Abre la dirección `workers.dev` (la primera vez puede tardar unos minutos en responder).
2. Introduce el secreto y tus datos de Chief Air.
3. Inicia sesión. Esa pantalla queda deshabilitada para siempre.
4. Borra el secreto: abre una terminal en la carpeta y ejecuta `npx wrangler secret delete ASB_SETUP_SECRET`.

## 4. Primeros pasos

1. **Personal > Importar CSV** para dar de alta a la plantilla, o aprueba solicitudes.
2. **Configuración > Permisos por rango**: revisa la matriz inicial.
3. **Configuración > Sistema > Normas del registro**: sustituye las normas provisionales.
4. **Copias de seguridad**: crea la primera y descárgala.

## Publicar a mano

```bash
npm ci
npx wrangler login
npx wrangler deploy
npx wrangler secret put ASB_SETUP_SECRET     # mínimo 24 caracteres; genera uno con: npm run secret
```

## Actualizar el portal

Cambia los archivos y vuelve a ejecutar `publicar.cmd`. Los datos se conservan.

- No cambies `name`, `class_name` ni `migrations` en `wrangler.jsonc`: Cloudflare crearía una base de datos nueva y vacía, o podría borrar la actual.
- Los cambios de tablas van en un archivo nuevo de `migrations/`, añadido al final de la lista `MIGRATIONS` de `worker/index.mjs`. No edites los ya publicados. Actualiza también `SCHEMA` y `TABLES` en `worker/backup.mjs`. La versión 2.4 incluye las migraciones 0006, 0007 y 0008; al actualizar, se aplican en orden al arrancar el Durable Object y los datos anteriores se conservan.

## Recuperar la cuenta fundadora

Si pierdes la contraseña del fundador:

1. `npx wrangler secret put ASB_RECOVERY_SECRET` (mínimo 24 caracteres).
2. Abre `https://TU-DIRECCION/#/recuperar-fundador` e introduce el secreto y la contraseña nueva.
3. `npx wrangler secret delete ASB_RECOVERY_SECRET`. Cada secreto sirve una sola vez y el uso queda en la auditoría.

## Probar en tu ordenador

Copia `.dev.vars.example` como `.dev.vars`, escribe un secreto y ejecuta `npm ci` y `npm run dev`. El portal queda en http://localhost:8787, con datos independientes de los reales.

## Problemas frecuentes

| Síntoma | Solución |
|---|---|
| «Falta Node.js» | Instálalo y vuelve a abrir `publicar.cmd`. |
| Cloudflare pide verificar el correo | Confírmalo desde el mensaje que te enviaron y repite. |
| La dirección no abre recién publicada | Espera unos minutos: Cloudflare está preparando el certificado. |
| «Falta el secreto ASB_SETUP_SECRET» | `npx wrangler secret put ASB_SETUP_SECRET` |
| «Se ha alcanzado el límite diario gratuito» | Se restablece a las 00:00 UTC. |
| Bloqueo al entrar | Cinco fallos seguidos bloquean 15 minutos. Se ajusta en Configuración. |

## Reforma operativa 2.4

La actualización incluye el manual `docs/MANUAL_OPERATIVO_ASB_REFORMA.md` y los SOP-005 a SOP-009 dentro del módulo Documentación. La migración 0008 habilita la evaluación FTO por Flight Supervisor (sin autoevaluación) y los formularios SAR/marítimo filtran coordinadores con certificaciones vigentes. Incluye gobernanza de artillado con doble aprobación, evaluaciones FTO, misiones SAR, apoyo aéreo marítimo e incidencias de Helicam/artillado. La suspensión general del artillado se mantiene. No borres las migraciones anteriores. `0008_permisos_fto_supervision.sql` se añade al final y conserva compatibilidad con backups `cf-0006` y `cf-0007`.

Para trabajar con esta versión instala Node.js 22.19.0 o posterior, ejecuta `npm ci` y publica con `publicar.cmd`.
