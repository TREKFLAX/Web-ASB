// Publica el portal en tu cuenta de Cloudflare: instala lo necesario, inicia sesión, sube el proyecto y crea el secreto inicial.
// Uso: doble clic en publicar.cmd (Windows) o «node publicar.mjs». Para actualizar el portal, vuelve a ejecutarlo: no borra datos.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const bin = process.env.ASB_WRANGLER || join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const say = (t) => console.log(`\n=== ${t}`);
const stop = (t) => { console.error(`\nNo se ha podido continuar: ${t}`); process.exit(1); };
const wrangler = (args, o = {}) => spawnSync(process.execPath, [bin, ...args], { cwd: root, stdio: 'inherit', encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' }, ...o });

const [nodeMajor, nodeMinor, nodePatch] = process.versions.node.split('.').map(Number);
if (nodeMajor < 22 || (nodeMajor === 22 && (nodeMinor < 19 || (nodeMinor === 19 && nodePatch < 0)))) stop('necesitas Node.js 22.19.0 o posterior. Wrangler 4.175 requiere esa versión mínima. Descárgalo en https://nodejs.org');
if (!existsSync(bin)) {
  say('Instalando las herramientas de Cloudflare');
  if (spawnSync('npm ci', { cwd: root, stdio: 'inherit', shell: true }).status) stop('ha fallado la instalación. Revisa tu conexión a Internet.');
}
say('Comprobando tu sesión de Cloudflare');
const who = wrangler(['whoami'], { stdio: 'pipe' });
if (who.status || /not authenticated|not logged in/i.test(`${who.stdout}${who.stderr}`)) {
  console.log('Se abrirá el navegador: inicia sesión o crea una cuenta gratuita y pulsa «Allow».');
  if (wrangler(['login']).status) stop('no se ha completado el inicio de sesión.');
}
const list = wrangler(['secret', 'list', '--format', 'json'], { stdio: 'pipe' });
const isNew = list.status !== 0;
say(isNew ? 'Publicando por primera vez' : 'Actualizando el portal');
if (wrangler(['deploy']).status) stop('Cloudflare no ha aceptado la publicación. El motivo aparece en las líneas anteriores.');
if (isNew) {
  say('Creando el secreto de inicialización');
  const secret = randomBytes(24).toString('base64url');
  if (wrangler(['secret', 'put', 'ASB_SETUP_SECRET'], { input: secret, stdio: ['pipe', 'inherit', 'inherit'] }).status) stop('no se ha podido guardar el secreto. Hazlo a mano: npx wrangler secret put ASB_SETUP_SECRET');
  console.log(`\nSECRETO DE INICIALIZACIÓN (cópialo ahora, no se volverá a mostrar):\n\n    ${secret}\n\nAbre la dirección «workers.dev» que aparece más arriba y úsalo para crear la cuenta Chief Air.\nCuando la hayas creado, bórralo con: npx wrangler secret delete ASB_SETUP_SECRET`);
} else console.log('\nPortal actualizado. Los datos se conservan.');
