import { api } from './api.js';
import { html, paint, $, field, wireForm, formError, tag, fdt, facts, toast } from './ui.js';
import { S } from './state.js';

const root = $('#app');
/* Fondo inspirado en una carta aeronáutica seccional: curvas de nivel, radiales y rosa de rumbos. */
const chart = html`<svg class="chart" viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<path d="M-20 160C90 90 190 190 300 130S520 20 640 90 820 60 840 40M-20 205c110-70 210 25 330-30s210-105 320-40 180-20 220-30M-20 255c120-65 235 10 350-40s200-95 300-30 190-10 220-20M-20 700c120 60 190-50 310-10s190 100 330 40 180-40 220-30M-20 745c120 60 200-50 320-10s190 95 320 40 180-35 220-25M-20 795c120 55 210-50 330-10s180 90 310 40 180-30 220-20"/>
<circle class="g" cx="400" cy="400" r="300"/><circle cx="400" cy="400" r="372"/><path class="g" d="M400 88v24M88 400h24M688 400h24M179 179l17 17M604 604l17 17M621 179l-17 17M196 604l-17 17"/>
<path d="M400 400 900 60M400 400-100 120M400 400l-260 560M400 400l330 560"/><text x="394" y="80">N</text><text x="720" y="404">090</text><text x="54" y="404">270</text></svg>`;

function screen(title, lead, body, wide = false) {
  paint(root, html`<main class="auth"><div class="auth-side">${chart}<img src="/assets/emblem/asb-640.png" width="640" height="640" alt="Emblema del Air Support Bureau, San Andreas State Police Services"><div><h1>Air Support Bureau</h1><p>San Andreas State Police Services, GTAHUB</p></div></div><div class="auth-main"><div class="auth-box ${wide ? 'wide' : ''}"><h2>${title}</h2><p class="lead">${lead}</p>${body}</div></div></main>`);
  $('.auth-box .in')?.focus({ preventScroll: true });
}
const form = (fields, submit, two = false) => html`<form class="${two ? 'grid-form' : 'stack'}">${formError}${fields.map((f) => field(f, f.values))}<button class="btn main full" type="submit">${submit}</button></form>`;
const nav = (acts) => { $('.auth-box').addEventListener('click', (e) => { const b = e.target.closest('[data-nav]'); if (b) acts[b.dataset.nav](); }); };
const link = (id, label) => html`<button type="button" class="link" data-nav="${id}">${label}</button>`;
const logout = async () => { await api.post('/auth/logout').catch(() => {}); S.reboot(); };

export function login(status) {
  const fields = [{ name: 'username', label: 'Usuario', req: true, auto: 'username' }, { name: 'password', label: 'Contraseña', type: 'password', req: true, auto: 'current-password' }, { name: 'remember', label: 'Recordar sesión en este dispositivo', type: 'check' }];
  screen('Iniciar sesión', 'Acceso reservado a miembros y aspirantes del ASB.', html`${form(fields, 'Acceder')}<div class="auth-links">${link('register', 'Crear cuenta')}${link('recovery', 'Recuperar acceso')}</div>`);
  wireForm($('form', root), fields, async (d) => { await api.post('/auth/login', d); await S.reboot(); });
  nav({ register: () => register(status), recovery: () => recovery(status) });
}

const idFields = (depts, v = {}) => [
  { name: 'department', label: 'Departamento de origen', type: 'select', req: true, blank: 'Selecciona tu departamento', options: depts, value: v.department, hint: 'El departamento al que perteneces además del Air Support Bureau.' },
  { name: 'ic_name', label: 'Nombre IC', req: true, max: 80, value: v.ic_name }, { name: 'discord_id', label: 'Discord ID', req: true, value: v.discord_id, hint: 'Entre 17 y 20 dígitos. En Discord: modo desarrollador y «Copiar ID de usuario».' },
  { name: 'steam_hex', label: 'Steam Hex', req: true, value: v.steam_hex, hint: 'Ejemplo: 110000112345678' }, { name: 'reason', label: 'Motivo de ingreso', type: 'textarea', req: true, full: true, max: 2000, value: v.reason, hint: 'Al menos 20 caracteres.' }];

function register(status) {
  if (!status.registration_open) {
    screen('Crear cuenta', 'El registro de aspirantes está cerrado en este momento.', html`<div class="auth-links">${link('back', 'Volver a iniciar sesión')}</div>`); return nav({ back: () => login(status) });
  }
  const fields = [{ name: 'username', label: 'Nombre de usuario', req: true, auto: 'username', max: 32 }, { name: 'email', label: 'Correo electrónico', type: 'email', auto: 'email' },
    { name: 'password', label: 'Contraseña', type: 'password', req: true, auto: 'new-password', hint: 'Mínimo 8 caracteres, con mayúscula, minúscula y número.' }, { name: 'password2', label: 'Confirmar contraseña', type: 'password', req: true, auto: 'new-password' },
    ...idFields(status.departments || []), { type: 'note', content: html`<div class="field"><span class="lbl">Normas del ASB</span><div class="rules pre" tabindex="0">${status.rules}</div></div>` }, { name: 'rules', label: 'He leído y acepto las normas', type: 'check' }];
  screen('Crear cuenta', 'Tu solicitud será revisada por la jefatura del ASB.', html`${form(fields, 'Enviar solicitud', true)}<div class="auth-links">${link('back', 'Ya tengo cuenta')}</div>`, true);
  wireForm($('form', root), fields, async (d) => {
    const r = await api.post('/auth/register', d);
    screen('Registro completado', 'Puedes consultar el estado iniciando sesión con tu usuario.', html`<p class="received" role="status">${r.message}</p><div class="auth-links">${link('back', 'Ir a iniciar sesión')}</div>`); nav({ back: () => login(status) });
  });
  nav({ back: () => login(status) });
}

function recovery(status) {
  const fields = [{ name: 'username', label: 'Usuario', req: true, auto: 'username' }, { name: 'contact', label: 'Cómo contactarte', req: true, max: 120, hint: 'Por ejemplo, tu usuario de Discord.' }];
  screen('Recuperar acceso', 'La jefatura verificará tu identidad y te entregará una contraseña temporal. No se envía ningún correo automático.', html`${form(fields, 'Solicitar recuperación')}<div class="auth-links">${link('back', 'Volver a iniciar sesión')}</div>`);
  wireForm($('form', root), fields, async (d) => { const r = await api.post('/auth/recovery', d); screen('Solicitud enviada', r.message, html`<div class="auth-links">${link('back', 'Volver a iniciar sesión')}</div>`); nav({ back: () => login(status) }); });
  nav({ back: () => login(status) });
}

/** Primera puesta en marcha. Solo aparece mientras no existe la cuenta fundadora. */
export function setup() {
  const fields = [{ name: 'secret', label: 'Secreto de inicialización', type: 'password', req: true, full: true, auto: 'off', hint: 'El valor de ASB_SETUP_SECRET que definiste en Cloudflare.' }, { name: 'name', label: 'Nombre IC', req: true, max: 80 }, { name: 'username', label: 'Usuario', req: true, auto: 'username', max: 32 }, { name: 'badge', label: 'Placa', req: true, max: 16 }, { name: 'callsign', label: 'Callsign', max: 16 },
    { name: 'password', label: 'Contraseña', type: 'password', req: true, auto: 'new-password', hint: 'Mínimo 8 caracteres, con mayúscula, minúscula y número.' }, { name: 'password2', label: 'Confirmar contraseña', type: 'password', req: true, auto: 'new-password' }];
  screen('Crear la cuenta fundadora', 'Esta pantalla solo está disponible hasta que exista el primer Chief Air.', form(fields, 'Inicializar el sistema', true), true);
  wireForm($('form', root), fields, async (d) => { await api.post('/setup/init', d); toast('Sistema inicializado. Inicia sesión.'); await S.reboot(); });
}
/** Recuperación de la cuenta fundadora: se abre con #/recuperar-fundador y exige ASB_RECOVERY_SECRET. */
export function founderRecovery() {
  const fields = [{ name: 'secret', label: 'Secreto de recuperación', type: 'password', req: true, auto: 'off', hint: 'El valor de ASB_RECOVERY_SECRET definido en Cloudflare.' }, { name: 'password', label: 'Nueva contraseña', type: 'password', req: true, auto: 'new-password' }, { name: 'password2', label: 'Confirmar contraseña', type: 'password', req: true, auto: 'new-password' }];
  screen('Recuperar la cuenta fundadora', 'Solo para el propietario de la cuenta de Cloudflare.', html`${form(fields, 'Restablecer contraseña')}<div class="auth-links">${link('back', 'Volver a iniciar sesión')}</div>`);
  const back = () => { location.hash = ''; S.reboot(); };
  wireForm($('form', root), fields, async (d) => { const r = await api.post('/setup/init', { ...d, mode: 'recovery' }); toast(`Contraseña de «${r.username}» restablecida`); back(); });
  nav({ back });
}

export function forcedPassword() {
  const fields = passwordFields();
  screen('Cambia tu contraseña', 'Has entrado con una contraseña temporal. Elige la definitiva para continuar.', html`${form(fields, 'Guardar contraseña')}<div class="auth-links">${link('out', 'Cerrar sesión')}</div>`);
  wireForm($('form', root), fields, async (d) => { await api.post('/auth/password', d); toast('Contraseña actualizada'); await S.reboot(); });
  nav({ out: logout });
}
export const passwordFields = () => [{ name: 'current', label: 'Contraseña actual', type: 'password', req: true, auto: 'current-password', full: true }, { name: 'password', label: 'Nueva contraseña', type: 'password', req: true, auto: 'new-password', full: true, hint: 'Mínimo 8 caracteres, con mayúscula, minúscula y número.' }, { name: 'password2', label: 'Confirmar contraseña', type: 'password', req: true, auto: 'new-password', full: true }];

export function pending(a, depts = []) {
  const text = { Pendiente: 'La jefatura del ASB aún no ha revisado tu solicitud.', 'En revisión': 'La jefatura del ASB está revisando tu solicitud.', 'Corrección solicitada': 'Corrige los datos indicados y vuelve a enviarla.', Rechazada: 'Tu solicitud no ha sido aprobada.' }[a.status] || '';
  const fix = a.status === 'Corrección solicitada', fields = idFields(depts, a);
  screen('Estado de tu solicitud', text, html`<div class="stack">${facts([['Estado', tag(a.status)], ['Nombre IC', a.ic_name], ['Departamento', a.department], ['Enviada', fdt(a.created_at)]])}${a.message_to_applicant && html`<div class="notice warn pre"><b>Mensaje de la jefatura</b><br>${a.message_to_applicant}</div>`}${fix && form(fields, 'Reenviar solicitud', true)}</div><div class="auth-links">${link('again', 'Actualizar estado')}${link('out', 'Cerrar sesión')}</div>`, fix);
  if (fix) wireForm($('form', root), fields, async (d) => { await api.put('/auth/application', { ...d, version: a.version }); toast('Solicitud reenviada'); await S.reboot(); });
  nav({ again: S.reboot, out: logout });
}
