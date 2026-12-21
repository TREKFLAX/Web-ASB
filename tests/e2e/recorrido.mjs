// Recorrido completo de la interfaz con un navegador real, sobre «wrangler dev» con la base de datos vacía.
// Uso: npm i --no-save playwright && npx playwright install chromium && node tests/e2e/recorrido.mjs [carpeta de capturas]
import { chromium } from 'playwright';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const B = process.env.BASE_URL || 'http://localhost:8787', PASS = 'Rotor-Alto-2026', OUT = process.argv[2];
const SECRET = process.env.ASB_SETUP_SECRET, tmp = mkdtempSync(`${tmpdir()}/asb-`), problems = [];
const pdf = `${tmp}/oficial.pdf`, png = `${tmp}/foto.png`, csv = `${tmp}/personal.csv`;
writeFileSync(pdf, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
// Foto de prueba de 1600×1000 (degradado de cielo con sol) generada aquí mismo, sin depender de archivos externos.
const foto = `${tmp}/atardecer.png`;
{ const W = 1600, H = 1000, raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) { const o = y * (W * 3 + 1); for (let x = 0; x < W; x++) { const d = Math.hypot(x - 1100, y - 640) / 260, sun = d < 1 ? 1 : Math.max(0, 1.4 - d * 0.4), k = y / H, i = o + 1 + x * 3;
    raw[i] = Math.min(255, 30 + 200 * k + 120 * sun); raw[i + 1] = Math.min(255, 50 + 90 * k + 90 * sun); raw[i + 2] = Math.min(255, 110 - 60 * k + 30 * sun); if (y > 760) { raw[i] = 18; raw[i + 1] = 24 + (x % 97 < 3 ? 30 : 0); raw[i + 2] = 40; } } }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc32(Buffer.concat([Buffer.from(t), d])), 8 + d.length); return b; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  writeFileSync(foto, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])); }
writeFileSync(csv, '\ufeffplaca;nombre;callsign;rango\n4101;Prueba Importada Uno;;Flight Officer\n4102;"Prueba ""Dos""; Importada";AIR-77;Lead Pilot\n');

const browser = await chromium.launch();
async function device(name, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Madrid', locale: 'es-ES', colorScheme: 'light', acceptDownloads: true, ...opts }), p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(`${name}: ${e}`)); p.on('console', (m) => { if (m.type() === 'error' && !/status of (4\d\d)/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
  p.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(B)) problems.push(`Petición externa: ${r.url()}`); });
  p.on('response', (r) => { if (r.status() >= 500) problems.push(`${name}: ${r.status()} ${r.url()}`); });
  const u = {
    p, ctx, shot: async (n, full = true) => { if (OUT) { await p.waitForTimeout(350); await p.screenshot({ path: `${OUT}/${n}.png`, fullPage: full }); } },
    go: async (h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForFunction(() => !document.querySelector('#view')?.textContent.startsWith('Cargando')); await p.waitForTimeout(700); },
    act: (a, i = 0) => p.locator(`#view [data-act="${a}"]`).nth(i).click(), top: () => p.locator('.layer').last(),
    fill: async (v) => { const l = (await p.locator('.layer').count()) ? u.top() : p.locator('form').first(); for (const [k, x] of Object.entries(v)) { const e = l.locator(`[name="${k}"]`); const t = await e.evaluate((n) => (n.tagName === 'SELECT' ? 'select' : n.type)); if (t === 'select') { const val = await e.evaluate((n, q) => [...n.options].find((o) => o.value === q || o.textContent.includes(q))?.value, String(x)); assert.ok(val, `opción ${x} en ${k}`); await e.selectOption(val); } else if (t === 'checkbox') await e.setChecked(x); else if (t === 'file') await e.setInputFiles(x); else await e.fill(String(x)); } },
    pick: async (f, text) => { await u.top().locator(`[data-f="${f}"] .check`, { hasText: text }).locator('input').check(); },
    send: async () => { const f = await u.top().locator('form').elementHandle(); await u.top().locator('button[type=submit]').click(); await p.waitForFunction((x) => !x.isConnected || [...document.querySelectorAll('.layer .form-error')].some((e) => !e.hidden), f, { timeout: 15000 }); const err = await p.locator('.layer .form-error:visible').allTextContents(); if (err.length) throw new Error(`Formulario: ${err.join(' ')} ${(await p.locator('.layer .err:visible').allTextContents()).join(' ')}`); await p.waitForTimeout(900); },
    see: (t) => p.locator('body', { hasText: t }).waitFor({ timeout: 8000 }),
    login: async (user, pw = PASS) => { await p.goto(B); await p.fill('[name=username]', user); await p.fill('[name=password]', pw); await p.click('button[type=submit]'); },
  };
  return u;
}
const step = async (n, fn) => { try { await fn(); console.log(`ok   ${n}`); } catch (e) { console.log(`FALLO ${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); problems.push(n); if (OUT) await chief.p.screenshot({ path: `${OUT}/fallo-${n.slice(0, 20).replace(/\W/g, '_')}.png` }); while (await chief.p.locator('.layer [data-close]').count()) await chief.p.locator('.layer [data-close]').first().click(); } };

const chief = await device('jefatura'), asp = await device('aspirante'), today = new Date().toISOString().slice(0, 10);
await step('inicialización del fundador', async () => { await chief.p.goto(B); await chief.p.waitForSelector('[name=username]'); if (await chief.p.locator('[name=secret]').count()) { await chief.fill({ secret: SECRET, name: 'Alex Morales', username: 'chief', badge: '0001', callsign: 'AIR-01', password: PASS, password2: PASS }); await chief.p.click('button[type=submit]'); await chief.p.waitForSelector('text=Recuperar acceso'); } await chief.shot('01-acceso', false); });
await step('registro de aspirante y mensaje oficial', async () => {
  await asp.p.goto(B); await asp.p.click('text=Crear cuenta'); await asp.shot('02-registro');
  await asp.p.click('button[type=submit]'); await asp.see('Este campo es obligatorio');
  await asp.fill({ username: 'mario', password: PASS, password2: PASS, ic_name: 'Mario Vega', department: 'Parks', discord_id: '123456789012345678', steam_hex: '110000112345678', reason: 'Quiero volar con el Air Support Bureau de GTAHUB.', rules: true });
  await asp.p.click('button[type=submit]'); await asp.see('SOLICITUD RECIBIDA. TU ACCESO ESTÁ PENDIENTE DE APROBACIÓN POR LA JEFATURA DEL ASB');
  await asp.p.click('text=Ir a iniciar sesión'); await asp.fill({ username: 'mario', password: PASS }); await asp.p.click('button[type=submit]'); await asp.see('Estado de tu solicitud'); await asp.shot('03-pendiente', false);
});
await step('login de la jefatura', async () => { await chief.login('chief', 'incorrecta1'); await chief.see('Usuario o contraseña incorrectos'); await chief.login('chief'); await chief.p.waitForSelector('.figures'); await chief.see('por resolver'); });
await step('solicitud: corrección y aprobación', async () => {
  await chief.go('#/solicitudes'); await chief.act('open'); await chief.top().locator('[data-act=fix]').click(); await chief.fill({ message: 'Indica tu experiencia previa, por favor.' }); await chief.send();
  await asp.p.click('text=Actualizar estado'); await asp.see('Indica tu experiencia previa'); await asp.fill({ reason: 'Quiero volar con el ASB. Tengo experiencia previa como piloto.' }); await asp.p.click('button[type=submit]'); await asp.see('aún no ha revisado');
  await chief.p.reload(); await chief.p.waitForSelector('[data-act=open]'); await chief.act('open'); await chief.shot('04-solicitud', false); await chief.top().locator('[data-act=yes]').click(); await chief.fill({ rank_id: 'Aviation Trainee', badge: '3901', message: 'Bienvenido al ASB' }); await chief.send(); await chief.see('Aprobada');
  await asp.p.click('text=Actualizar estado'); await asp.p.waitForSelector('.figures'); assert.equal(await asp.p.locator('[data-nav=personal]').count(), 0, 'un Trainee no ve Personal'); await asp.shot('05-dashboard-trainee');
  await asp.go('#/auditoria'); await asp.see('Sin autorización');
});
await step('personal: alta, edición, rango, SAR e importación CSV', async () => {
  for (const [badge, name, r] of [['2916', 'Laura Soto', 'Deputy Chief Air'], ['3027', 'Iván Ríos', 'Flight Supervisor'], ['3311', 'Marta Duarte', 'Flight Instructor'], ['3810', 'Nico Adán', 'Lead Pilot']]) { await chief.go('#/personal'); await chief.act('new'); await chief.fill({ badge, name, rank_id: r }); await chief.send(); await chief.see(name); }
  await chief.act('imp'); await chief.fill({ file: csv }); await chief.send(); await chief.see('Prueba Importada Uno'); await chief.see('Prueba "Dos"; Importada'); await chief.shot('06-personal');
  await chief.p.locator('#view a', { hasText: 'Nico Adán' }).click(); await chief.p.waitForSelector('[data-act=rank]'); await chief.act('rank'); await chief.fill({ rank_id: 'Flight Instructor', reason: 'Méritos demostrados en vuelo' }); await chief.send(); await chief.see('Lead Pilot → Flight Instructor');
  await chief.act('spec'); await chief.top().locator('input[type=checkbox]').check(); await chief.send(); await chief.act('edit'); await chief.fill({ notes: 'Nota interna de prueba' }); await chief.send(); await chief.act('up'); await chief.fill({ file: pdf }); await chief.send(); await chief.see('oficial.pdf'); await chief.shot('07-ficha');
});
let temp;
await step('cuentas: creación con contraseña temporal y cambio obligatorio', async () => {
  await chief.go('#/cuentas'); await chief.act('new'); await chief.fill({ personnel_id: 'Iván Ríos', username: 'ivan.rios' }); await chief.send(); temp = (await chief.p.locator('.secret').textContent()).trim(); await chief.p.locator('.layer footer [data-close]').click(); await chief.shot('08-cuentas');
  await chief.p.locator('tr', { hasText: 'ivan.rios' }).locator('[data-act=acc]').click(); await chief.see('Registro de accesos'); await chief.p.locator('.layer footer [data-close]').click();
});
const sup = await device('supervisor');
await step('supervisor: primera entrada', async () => { await sup.login('ivan.rios', temp); await sup.see('Cambia tu contraseña'); await sup.fill({ current: temp, password: PASS, password2: PASS }); await sup.p.click('button[type=submit]'); await sup.p.waitForSelector('.figures'); });
await step('rangos y divisiones: añadir y retirar miembros', async () => {
  await chief.go('#/divisiones'); await chief.p.locator('.split .l button', { hasText: 'AD Ala Fija' }).click(); await chief.p.waitForTimeout(900); await chief.act('add'); await chief.pick('ids', 'Marta Duarte'); await chief.pick('ids', 'Laura Soto'); await chief.send(); await chief.see('Marta Duarte'); assert.equal(await chief.p.locator('.person').count(), 2); await chief.shot('09-divisiones');
  await chief.act('drop'); await chief.fill({ reason: 'Fin de la habilitación' }); await chief.send(); assert.equal(await chief.p.locator('.person').count(), 1);
  await chief.p.locator('.split .l button', { hasText: 'AD Artillado' }).click(); await chief.p.waitForTimeout(900); await chief.act('add'); await chief.pick('ids', 'Marta Duarte'); await chief.top().locator('button[type=submit]').click(); await chief.see('PENDIENTE DE AUTORIZACIÓN OFICIAL'); await chief.p.locator('.layer footer [data-close]').click();
});
await step('flota: alta, edición y mantenimiento', async () => {
  await chief.go('#/flota'); await chief.shot('10-flota'); await chief.act('new'); await chief.fill({ callsign: 'AIR-110', game_model: 'Maverick', real_model: 'Bell 206' }); await chief.pick('crew', 'Laura Soto'); await chief.send(); await chief.p.locator('#view a', { hasText: 'AIR-110' }).click(); await chief.p.waitForSelector('[data-act=maint]');
  await chief.act('maint'); await chief.fill({ detail: 'Revisión inicial completa' }); await chief.send(); await chief.see('Revisión inicial completa'); await chief.act('up'); await chief.fill({ file: pdf }); await chief.send(); await chief.shot('11-aeronave');
  await chief.act('del'); await chief.send(); assert.ok(!(await chief.p.locator('#view').textContent()).includes('AIR-110'));
});
await step('vuelos: registro de un trainee con duración automática, y validación', async () => {
  const d = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  await asp.go('#/vuelos'); await asp.act('new'); await asp.fill({ flight_date: d, fleet_id: 'AIR-40', departure_time: '22:15', arrival_time: '00:45', origin: 'LSIA', destination: 'Sandy Shores', supervisor_id: 'Iván Ríos' }); await asp.see('2 h 30 min, con llegada al día siguiente'); await asp.shot('12-vuelo', false); await asp.send(); await asp.see('Pendiente');
  await sup.go('#/vuelos'); await sup.act('rev'); await sup.fill({ status: 'Validar', note: 'Correcto' }); await sup.send(); await sup.see('Validado'); await chief.go('#/vuelos'); await chief.shot('13-vuelos'); await chief.go('#/dashboard'); await chief.see('2,5');
});
await step('operaciones: creación, finalización y adjunto', async () => {
  await sup.go('#/operaciones'); await sup.act('new'); await sup.fill({ title: 'Búsqueda en Monte Chiliad', type: 'Búsqueda y rescate', priority: 'Alta', zone: 'Monte Chiliad' }); await sup.pick('personnel', 'Mario Vega'); await sup.pick('aircraft', 'AIR-40'); await sup.send(); await sup.p.locator('#view a', { hasText: 'OP-' }).first().click(); await sup.p.waitForSelector('[data-act=edit]');
  await sup.act('edit'); await sup.fill({ status: 'Finalizada', result: 'Excursionista localizado y evacuado.' }); await sup.send(); await sup.act('up'); await sup.fill({ file: pdf }); await sup.send(); await sup.see('oficial.pdf'); await sup.shot('14-operacion');
});
await step('certificaciones: concesión, estado y catálogo', async () => {
  await chief.go('#/certificaciones'); await chief.act('give'); await chief.fill({ personnel_id: 'Mario Vega', certification_id: 'CERT-BAS', score: 92, evaluation: 'Apto en todas las maniobras', expires_on: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10) }); await chief.send(); await chief.see('Quedan 10 días'); await chief.shot('15-certificaciones'); await chief.act('st'); await chief.fill({ status: 'Suspendida', reason: 'Prueba de suspensión' }); await chief.send(); await chief.see('Suspendida');
  await chief.p.locator('[data-v=cat]').click(); await chief.p.waitForTimeout(900); await chief.act('newc'); await chief.fill({ code: 'TEST-01', name: 'Certificación de prueba', category: 'Pruebas' }); await chief.send(); await chief.p.locator('tr', { hasText: 'TEST-01' }).locator('[data-act=delc]').click(); await chief.send();
});
await step('academia: matrícula, evaluación, progreso y cursos', async () => {
  await chief.go('#/academia'); await chief.act('enr'); await chief.fill({ student_id: 'Mario Vega', course_id: 'ACAD-01', instructor_id: 'Marta Duarte' }); await chief.send(); await chief.act('eva'); await chief.fill({ score: 88, notes: 'Buen dominio de radio' }); await chief.send(); await chief.see('Aprobado'); await chief.act('his'); await chief.see('Buen dominio de radio'); await chief.p.locator('.layer footer [data-close]').click();
  await chief.p.locator('[data-v=prog]').click(); await chief.see('1 de 7'); await chief.shot('16-academia'); await chief.p.locator('[data-v=cur]').click(); await chief.p.waitForTimeout(900); await chief.act('newc'); await chief.fill({ code: 'ACAD-99', name: 'Curso de prueba' }); await chief.send(); await chief.p.locator('tr', { hasText: 'ACAD-99' }).locator('[data-act=dec]').click(); await chief.send();
});
await step('disciplina: apertura, evidencia y resolución', async () => {
  await sup.go('#/disciplina'); await sup.act('new'); await sup.fill({ personnel_id: 'Mario Vega', facts: 'Despegue sin comunicar posición a la torre.' }); await sup.send(); await sup.p.locator('#view a', { hasText: 'EXP-' }).first().click(); await sup.p.waitForSelector('[data-act=end]'); await sup.act('up'); await sup.fill({ file: png }); await sup.send();
  await sup.act('end'); await sup.fill({ resolution: 'Apercibimiento verbal.' }); await sup.send(); await sup.see('Resuelto'); assert.equal(await sup.p.locator('#view [data-act=edit]').count(), 0); await sup.shot('17-disciplina'); assert.equal(await asp.p.locator('[data-nav=disciplina]').count(), 0);
});
await step('documentación y artillado', async () => {
  await chief.go('#/artillado'); await chief.see('SUSPENDIDO — PENDIENTE DE AUTORIZACIÓN OFICIAL'); await chief.shot('18-artillado', false); await chief.act('onn'); await chief.see('Falta el documento oficial'); await chief.p.locator('.layer footer button[data-close]').click();
  await chief.go('#/documentos'); await chief.act('new'); await chief.fill({ code: 'AUT-001', title: 'Autorización de artillado', category: 'Autorización' }); await chief.send(); await chief.p.locator('tr', { hasText: 'AUT-001' }).locator('[data-act=open]').click(); await chief.top().locator('[data-act=up]').click(); await chief.fill({ file: pdf }); await chief.send(); await chief.shot('19-documentos');
  await chief.p.locator('tr', { hasText: 'SOP-001' }).locator('[data-act=open]').click(); await chief.see('Solicitar autorización antes'); await chief.p.locator('.layer header [data-close]').click();
  await chief.go('#/artillado'); await chief.act('onn'); await chief.fill({ document_id: 'AUT-001', reference: 'SASPS-ART-01', authorized_on: today, responsible_id: 'Laura Soto' }); await chief.send(); await chief.see('AUTORIZADO'); await chief.act('off'); await chief.fill({ reason: 'Fin de la prueba' }); await chief.send(); await chief.see('Fin de la prueba');
});
await step('anuncios, notificaciones y sincronización entre dispositivos', async () => {
  await asp.go('#/anuncios'); await sup.go('#/anuncios'); await sup.act('new'); await sup.fill({ title: 'Briefing del viernes', body: 'Asistencia obligatoria a las 21:00.', priority: 'Importante', pinned: true }); await sup.send(); await sup.see('Briefing del viernes');
  await asp.p.mouse.move(300, 300); await asp.p.locator('article', { hasText: 'Briefing del viernes' }).waitFor({ timeout: 45000 }); // llega solo, sin recargar
  await asp.p.waitForFunction(() => !document.querySelector('#unread').hidden); await asp.p.click('#bell'); await asp.see('Anuncio importante: Briefing del viernes'); await asp.shot('20-notificaciones', false); await asp.p.click('[data-act=allread]'); await asp.p.waitForFunction(() => document.querySelector('#unread').hidden);
});
await step('calendario', async () => { await chief.go('#/calendario'); await chief.act('new'); await chief.fill({ title: 'Evaluación de vuelo', kind: 'Evaluación', starts_at: `${today}T21:00` }); await chief.send(); await chief.shot('21-calendario'); await chief.p.locator('.ev', { hasText: 'Evaluación de vuelo' }).click(); await chief.top().locator('[data-act=edit]').click(); await chief.fill({ location: 'Hangar' }); await chief.send(); await chief.act('mv', 1); await chief.p.waitForTimeout(600); await chief.act('now'); });
await step('informes: los cinco tipos, CSV e impresión', async () => {
  await chief.go('#/informes'); for (const t of ['aircraft', 'operation', 'division', 'period', 'member']) { await chief.p.selectOption('[name=type]', t); await chief.p.waitForTimeout(1100); assert.ok(await chief.p.locator('#view tbody tr').count(), t); }
  const [d] = await Promise.all([chief.p.waitForEvent('download'), chief.act('csv')]); assert.match(d.suggestedFilename(), /^ASB-informe-member.*csv$/); await chief.shot('22-informes'); if (OUT) await chief.p.pdf({ path: `${OUT}/informe.pdf`, format: 'A4', landscape: true });
});
await step('auditoría: filtro, detalle y verificación', async () => { await chief.go('#/auditoria'); await chief.p.selectOption('[name=module]', 'personnel'); await chief.p.waitForTimeout(700); await chief.act('det'); await chief.see('Huella'); await chief.p.locator('.layer footer [data-close]').click(); await chief.act('ver'); await chief.see('Cadena íntegra'); await chief.shot('23-auditoria', false); });
await step('configuración y matriz de permisos con efecto inmediato', async () => {
  await chief.go('#/configuracion'); await chief.p.selectOption('#rk', '1'); await chief.p.waitForTimeout(900); await chief.p.check('[data-m=personnel][data-a=view]'); await chief.act('save'); await chief.see('actualizados'); await chief.shot('24-permisos'); await asp.p.reload(); await asp.p.waitForSelector('[data-nav=personal]');
  await chief.p.locator('[data-v=sys]').click(); await chief.p.waitForSelector('[data-k=alerts]'); await chief.p.locator('[data-k=alerts] [name=certification_days]').fill('45'); await chief.p.locator('[data-k=alerts] button[type=submit]').click(); await chief.see('Configuración guardada'); await chief.shot('25-configuracion');
});
await step('perfil: fotografía, contacto y sesiones', async () => { await asp.go('#/perfil'); await asp.act('photo'); await asp.fill({ file: png }); await asp.send(); await asp.p.waitForSelector('img.avatar'); await asp.go('#/perfil'); await asp.act('edit'); await asp.fill({ bio: 'Piloto en formación' }); await asp.send(); await asp.see('Esta sesión'); await asp.shot('26-perfil'); });
let shiftAt = 0;
await step('inicio de turno: foto de aeronave, turno en vivo con reloj y turno con horas', async () => {
  await chief.go('#/flota'); await chief.p.locator('#view a', { hasText: 'AIR-40' }).click(); await chief.p.waitForSelector('[data-act=cover]'); await chief.act('cover'); await chief.fill({ file: foto }); await chief.p.waitForSelector('.upload-preview:not([hidden])'); await chief.send();
  await chief.p.waitForSelector('.craft-cover img'); assert.ok(await chief.p.locator('.craft-cover img').evaluate((i) => new Promise((r) => (i.complete ? r(i.naturalWidth) : (i.onload = () => r(i.naturalWidth))))) > 0, 'la foto de la aeronave se carga');
  await asp.go('#/turno'); await asp.p.locator('.craft', { hasText: 'AIR-40' }).locator('[data-act=start]').click(); await asp.fill({ mission_type: 'Patrullaje', origin: 'LSIA' }); await asp.send(); shiftAt = Date.now();
  await asp.see('Estás en servicio'); const t1 = await asp.p.locator('.timer.huge').textContent(); await asp.p.waitForTimeout(2100); const t2 = await asp.p.locator('.timer.huge').textContent();
  assert.notEqual(t1, t2, 'el reloj del turno avanza'); assert.match(t2, /^00:00:0\d$/); await asp.shot('26a-turno');
  await chief.go('#/turno'); await chief.see('En servicio'); assert.equal(await chief.p.locator('.craft.live').count(), 1);
  const ayer = new Date(Date.now() - 864e5 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  await chief.act('manual'); await chief.fill({ fleet_id: 'AIR-60', date: ayer, start: '23:10', end: '00:40', mission_type: 'Entrenamiento', destination: 'Sandy Shores' }); await chief.send(); await chief.see('TUR-00002'); await chief.see('1 h 30 min');
  await chief.shot('26b-turnos');
});
await step('canal de sanciones: publicar, ver y anular', async () => {
  await sup.go('#/sanciones'); await sup.act('new'); await sup.fill({ personnel_id: 'Mario Vega', kind: 'Advertencia escrita', severity: 'Leve', reason: 'Aterrizaje fuera de la zona señalizada del helipuerto.', measure: 'Repaso del SOP de aterrizaje' }); await sup.send(); await sup.see('SAN-0001');
  await asp.go('#/sanciones'); await asp.see('Aterrizaje fuera de la zona'); assert.equal(await asp.p.locator('#view [data-act=annul]').count(), 0, 'el sancionado no puede anularla'); await asp.shot('26c-sanciones');
  await sup.act('annul'); await sup.fill({ note: 'Revisado el vídeo: aterrizó dentro.' }); await sup.send(); await sup.p.locator('[data-act=st][data-v=Anulada]').click(); await sup.see('Revisado el vídeo');
});
await step('sugerencias: anónima, apoyo y respuesta', async () => {
  await asp.go('#/sugerencias'); await asp.act('new'); await asp.fill({ title: 'Lista de comprobación pre-vuelo', category: 'Operativa', body: 'Añadir una lista de comprobación antes de despegar en el inicio de turno.', anonymous: true }); await asp.send(); await asp.see('Tuya, anónima');
  await chief.go('#/sugerencias'); await chief.see('Anónima'); assert.equal(await chief.p.locator('#view', { hasText: 'Mario' }).count(), 0, 'la anónima no muestra el nombre');
  await chief.act('vote'); await chief.p.waitForSelector('.vote.on'); await chief.act('respond'); await chief.fill({ status: 'Aceptada', response: 'Buena idea: la preparamos para la próxima versión.' }); await chief.send();
  await chief.p.locator('[data-act=tab][data-v=Aceptadas]').click(); await chief.see('Buena idea'); await chief.shot('26d-sugerencias');
});
await step('inicio de turno: finalizar y generar el vuelo', async () => {
  const wait = 62000 - (Date.now() - shiftAt); if (wait > 0) await asp.p.waitForTimeout(wait);
  await asp.go('#/turno'); await asp.p.locator('.my-shift [data-act=finish]').click(); await asp.fill({ destination: 'Paleto Bay' }); await asp.send(); await asp.see('pendiente de validar');
  assert.equal(await asp.p.locator('.my-shift').count(), 0); await asp.go('#/vuelos'); await asp.see('Paleto Bay');
});
await step('novedades: registro de una unidad, aviso urgente y cierre', async () => {
  await asp.go('#/novedades'); await asp.act('new'); await asp.fill({ title: 'AIR-40 con aviso de presión de aceite', category: 'Avería', priority: 'Urgente', department: 'Parks', fleet_id: 'AIR-40', body: 'Aviso intermitente en vuelo sobre Paleto. Aterrizaje sin incidencias.' }); await asp.pick('personnel', 'Mario Vega'); await asp.send(); await asp.see('NOV-0001');
  await sup.p.reload(); await sup.p.waitForFunction(() => { const u = document.querySelector('#unread'); return u && !u.hidden; }); await sup.go('#/novedades'); await sup.shot('28-novedades'); await sup.act('open'); await sup.shot('28b-novedad', false);
  await sup.top().locator('[data-act=st]').click(); await sup.fill({ note: 'Revisado en hangar: sensor sustituido.' }); await sup.send(); await sup.see('Resuelto');
});
await step('foro de fotos: publicar, me gusta y comentar', async () => {
  await asp.go('#/galeria'); await asp.act('new'); await asp.fill({ file: foto }); await asp.p.waitForSelector('.upload-preview:not([hidden])'); await asp.fill({ title: 'Atardecer sobre el puerto', body: 'Patrulla de tarde con AIR-40.' }); await asp.send(); await asp.p.waitForSelector('.shot img');
  const ok = await asp.p.locator('.shot img').first().evaluate((i) => i.complete && i.naturalWidth > 0); assert.ok(ok, 'la miniatura se carga');
  await chief.go('#/galeria'); await chief.act('like'); await chief.p.waitForSelector('.shot .like.on'); await chief.act('open'); await chief.top().locator('[name=body]').fill('¡Gran foto, Mario!'); await chief.top().locator('.comment-form button').click(); await chief.see('¡Gran foto, Mario!');
  const big = await chief.top().locator('.photo-view img').evaluate((i) => new Promise((r) => (i.complete ? r(i.naturalWidth) : (i.onload = () => r(i.naturalWidth)))));
  assert.ok(big >= 1500 && big <= 2048, `foto reducida a ${big}px`); await chief.shot('29b-foto', false); await chief.p.locator('.layer footer [data-close]').click(); await chief.go('#/galeria'); await chief.shot('29-galeria');
});
await step('clasificación: podio con los vuelos validados', async () => {
  await asp.go('#/clasificacion'); await asp.see('Mario Vega'); await asp.p.waitForSelector('.podium.p1:not(.vacant)'); await asp.see('Parks'); await asp.shot('29c-clasificacion');
  await asp.p.locator('[data-act=per][data-v=all]').click(); await asp.p.waitForTimeout(700); await asp.see('Histórico');
});
await step('departamento de origen: ficha y divisiones', async () => {
  await chief.go('#/personal'); await chief.see('Parks'); await chief.go('#/divisiones'); await chief.p.locator('.split .l button', { hasText: 'Parks' }).click(); await chief.p.waitForTimeout(700); await chief.see('Mario Vega');
});
await step('copias: creación, verificación, ZIP de archivos y restauración', async () => {
  await chief.go('#/copias'); await chief.act('new'); await chief.p.waitForSelector('[data-act=res]'); await chief.act('ver'); await chief.see('Copia íntegra'); await chief.act('chk'); await chief.see('todos disponibles');
  const [z] = await Promise.all([chief.p.waitForEvent('download'), chief.act('zip')]); await z.saveAs(`${tmp}/a.zip`); await chief.act('unzip'); await chief.fill({ file: `${tmp}/a.zip` }); await chief.send(); await chief.see('archivos recuperados'); await chief.shot('27-copias');
  const [g] = await Promise.all([chief.p.waitForEvent('download'), chief.p.locator('a', { hasText: 'Descargar' }).click()]); assert.match(g.suggestedFilename(), /\.json\.gz$/);
  await chief.go('#/personal'); await chief.act('new'); await chief.fill({ badge: '9999', name: 'Posterior A La Copia', rank_id: 'Flight Officer' }); await chief.send(); await chief.go('#/copias'); await chief.p.locator('[data-act=res]').first().click(); await chief.fill({ password: PASS }); await chief.send(); await chief.p.waitForSelector('text=Recuperar acceso'); await chief.login('chief'); await chief.p.waitForSelector('.figures'); await chief.go('#/personal'); assert.ok(!(await chief.p.locator('#view').textContent()).includes('Posterior')); await chief.see('Nico Adán');
});
await step('modo oscuro, móvil sin desbordes y cierre de sesión', async () => {
  await chief.go('#/dashboard'); await chief.p.click('#theme'); await chief.shot('30-oscuro'); const st = await chief.ctx.storageState();
  const mob = await device('móvil', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: st }); await mob.p.goto(B); await mob.p.waitForSelector('.figures'); await mob.p.click('.menu-btn'); await mob.shot('31-movil-menu', false); await mob.p.locator('.veil').click({ position: { x: 360, y: 400 } });
  for (const r of ['dashboard', 'turno', 'sanciones', 'sugerencias', 'operaciones', 'vuelos', 'novedades', 'galeria', 'clasificacion', 'flota', 'calendario', 'artillado', 'personal', 'divisiones', 'certificaciones', 'academia', 'disciplina', 'anuncios', 'documentos', 'informes', 'solicitudes', 'cuentas', 'auditoria', 'configuracion', 'copias', 'perfil']) { await mob.go(`#/${r}`); const w = await mob.p.evaluate(() => document.documentElement.scrollWidth); if (w > 391) problems.push(`Desborde móvil en ${r}: ${w}px`); if (['dashboard', 'turno', 'calendario', 'personal', 'galeria', 'clasificacion'].includes(r)) await mob.shot(`32-movil-${r}`); }
  await chief.p.click('.top [data-act=logout]'); await chief.p.waitForSelector('text=Recuperar acceso'); await chief.shot('33-acceso-oscuro', false);
});
await browser.close();
console.log(problems.length ? `\nPROBLEMAS:\n- ${problems.join('\n- ')}` : '\nRecorrido completo sin errores, sin fallos de consola y sin peticiones externas.');
process.exit(problems.length ? 1 : 0);
