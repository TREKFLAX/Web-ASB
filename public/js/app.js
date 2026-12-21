import { api, setCsrf, whenExpired } from './api.js';
import { html, paint, $, $$, icon, avatar, toast, hasLayer, closeAll, ago, empty, on, forget } from './ui.js';
import { S, can, dropLookups } from './state.js';
import * as auth from './auth.js';
import dashboard from './modules/dashboard.js';
import { personnel, divisions, profile } from './modules/personnel.js';
import { accounts, applications } from './modules/accounts.js';
import { fleet, flights, operations, armament } from './modules/air.js';
import { certifications, academy, discipline, fto } from './modules/training.js';
import { sar, maritime, armamentIncidents, helicamIncidents } from './modules/reform.js';
import { documents, announcements, calendar } from './modules/content.js';
import { reports, audit, settings, backups } from './modules/system.js';
import { logbook, gallery, ranking, sanctions, suggestions } from './modules/community.js';
import { shifts } from './modules/shifts.js';

// ruta: [módulo de permisos, título, icono, componente, grupo]
const ROUTES = {
  dashboard: ['dashboard', 'Dashboard', 'dashboard', dashboard, ''],
  turno: ['flights', 'Inicio de turno', 'shift', shifts, 'Operaciones aéreas'],
  operaciones: ['operations', 'Operaciones', 'operations', operations, 'Operaciones aéreas'], vuelos: ['flights', 'Horas de vuelo', 'flights', flights, 'Operaciones aéreas'], novedades: ['logbook', 'Novedades', 'logbook', logbook, 'Operaciones aéreas'], flota: ['fleet', 'Flota aérea', 'fleet', fleet, 'Operaciones aéreas'], calendario: ['calendar', 'Calendario', 'calendar', calendar, 'Operaciones aéreas'], artillado: ['armament', 'Artillado', 'armament', armament, 'Operaciones aéreas'],
  sar: ['operations', 'Búsqueda y Rescate', 'search', sar, 'Operaciones aéreas'], maritimas: ['operations', 'Persecuciones marítimas', 'anchor', maritime, 'Operaciones aéreas'],
  personal: ['personnel', 'Personal', 'personnel', personnel, 'Personal y formación'], divisiones: ['personnel', 'Rangos y divisiones', 'divisions', divisions, 'Personal y formación'], clasificacion: ['flights', 'Clasificación', 'ranking', ranking, 'Personal y formación'], certificaciones: ['certifications', 'Certificaciones', 'certifications', certifications, 'Personal y formación'], academia: ['academy', 'Academia', 'academy', academy, 'Personal y formación'], fto: ['academy', 'Evaluación FTO', 'academy', fto, 'Personal y formación'], disciplina: ['discipline', 'Disciplina', 'discipline', discipline, 'Personal y formación'], sanciones: ['sanctions', 'Canal de sanciones', 'sanction', sanctions, 'Personal y formación'], helicam: ['discipline', 'Incidencias Helicam', 'camera', helicamIncidents, 'Personal y formación'], 'incidentes-artillado': ['armament', 'Incidencias de artillado', 'armament', armamentIncidents, 'Personal y formación'],
  anuncios: ['announcements', 'Anuncios', 'announcements', announcements, 'Información'], galeria: ['gallery', 'Foro de fotos', 'gallery', gallery, 'Información'], sugerencias: ['suggestions', 'Sugerencias', 'suggestion', suggestions, 'Información'], documentos: ['documents', 'Documentación', 'documents', documents, 'Información'], informes: ['reports', 'Informes', 'reports', reports, 'Información'],
  solicitudes: ['applications', 'Solicitudes', 'applications', applications, 'Administración'], cuentas: ['accounts', 'Cuentas', 'accounts', accounts, 'Administración'], auditoria: ['audit', 'Auditoría', 'audit', audit, 'Administración'], configuracion: ['settings', 'Configuración', 'settings', settings, 'Administración'], copias: ['backups', 'Copias de seguridad', 'backups', backups, 'Administración'],
  perfil: [null, 'Mi perfil', 'personnel', profile, null],
};
const app = $('#app');
let lastActivity = Date.now(), timer = null, clock = null, seq = 0;

async function boot() {
  stop(); closeAll(); dropLookups();
  try {
    if (location.hash === '#/recuperar-fundador') return auth.founderRecovery();
    let me = null;
    try { me = await api.get('/auth/me'); } catch (e) { if (e.status !== 401) throw e; }
    if (!me) {
      S.me = null; setCsrf(''); forget();
      const status = await api.get('/status');
      return status.initialized ? auth.login(status) : auth.setup();
    }
    S.me = me.user; setCsrf(me.user.csrf_token); S.general = me.general || {}; S.sync = me.sync || {};
    if (me.user.must_change_password) return auth.forcedPassword();
    if (me.user.status !== 'active') return auth.pending(me.application, me.departments);
    shell(); S.rev = null; await navigate(); poll();
  } catch (e) {
    paint(app, html`<div class="boot"><img src="/assets/emblem/asb-192.png" width="96" height="96" alt=""><p>${e.message}</p><button class="btn" id="retry">Reintentar</button></div>`);
    $('#retry').onclick = boot; if (e.status === undefined) console.error(e);
  }
}
S.reboot = boot;
whenExpired(() => { if (S.me) { S.me = null; toast('Tu sesión ha caducado. Vuelve a acceder.', 'bad'); boot(); } });

function shell() {
  const groups = [...new Set(Object.values(ROUTES).map((r) => r[4]))].filter((g) => g !== null);
  paint(app, html`<div class="shell"><aside class="side" id="side"><a class="side-brand" href="#/dashboard"><img src="/assets/emblem/asb-192.png" width="58" height="58" alt=""><span><b>ASB</b>Air Support Bureau</span></a>
    <nav aria-label="Principal">${groups.map((g) => { const items = Object.entries(ROUTES).filter(([, r]) => r[4] === g && can(r[0])); return items.length ? html`${g && html`<h2>${g}</h2>`}${items.map(([k, r]) => html`<a href="#/${k}" data-nav="${k}">${icon(r[2])}${r[1]}</a>`)}` : ''; })}</nav>
    <div class="side-foot">${S.general.org}<br>${S.general.community}</div></aside><div class="veil" data-act="menu"></div>
    <div><div class="offline" id="offline" role="alert" hidden></div><div class="top"><button class="btn ghost icon menu-btn" data-act="menu" aria-label="Abrir menú">${icon('menu')}</button><h1 class="grow" id="title"></h1><span class="clock" id="clock"></span>
    <button class="btn ghost icon" data-act="theme" aria-label="Cambiar entre modo claro y oscuro" id="theme"></button>
    <div class="bell"><button class="btn ghost icon" data-act="notes" aria-label="Notificaciones" id="bell">${icon('bell')}</button><i id="unread" hidden></i><div id="notes" class="notes" hidden></div></div>
    <a class="me" href="#/perfil">${avatar(S.me)}<div><b>${S.me.name}</b><span>${S.me.rank_name}</span></div></a><button class="btn ghost icon" data-act="logout" aria-label="Cerrar sesión" title="Cerrar sesión">${icon('exit')}</button></div>
    <main class="content" id="view" tabindex="-1"></main></div></div>`);
  themeIcon();
  on($('.shell'), {
    menu: () => $('#side').classList.toggle('open'),
    theme: () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('asb-theme', t); } catch { /* sin almacenamiento */ } themeIcon(); },
    logout: async () => { stop(); S.me = null; await api.post('/auth/logout').catch(() => {}); await boot(); },
    notes: toggleNotes,
    note: async (d) => { await api.post('/notifications/read', { id: d.id }); $('#notes').hidden = true; tick(); if (d.link) location.hash = d.link; },
    allread: async () => { await api.post('/notifications/read'); $('#notes').hidden = true; tick(); },
  });
  const z = (n) => String(n).padStart(2, '0');
  const t = () => { const d = new Date(); const c = $('#clock'); if (c) c.textContent = `${z(d.getHours())}:${z(d.getMinutes())} local  ${z(d.getUTCHours())}:${z(d.getUTCMinutes())} UTC`; };
  t(); clearInterval(clock); clock = setInterval(t, 10000);
}
const themeIcon = () => paint($('#theme'), icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'));

async function toggleNotes() {
  const box = $('#notes'); if (!box.hidden) { box.hidden = true; return; }
  const list = await api.get('/notifications');
  paint(box, html`<header><b>Notificaciones</b>${list.some((n) => !n.read) && html`<button class="link" data-act="allread">Marcar todas como leídas</button>`}</header>${list.length ? html`<ul class="list">${list.map((n) => html`<li><button class="note ${n.read ? '' : 'new'}" data-act="note" data-id="${n.id}" data-link="${n.link}"><b>${n.title}</b>${n.body && html`<span class="small soft">${n.body}</span><br>`}<small>${n.broadcast ? 'Departamento' : 'Personal'}, ${ago(n.created_at)}</small></button></li>`)}</ul>` : empty('bell', 'Sin notificaciones', 'Aquí aparecerán tus avisos y los del departamento.')}`);
  box.hidden = false;
}
document.addEventListener('click', (e) => { const n = $('#notes'); if (n && !n.hidden && !e.target.closest('.bell')) n.hidden = true; });

async function navigate(keepScroll = false) {
  if (!S.me || !$('#view')) return;
  const [key = 'dashboard', id] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const r = Object.hasOwn(ROUTES, key) ? ROUTES[key] : null;
  const old = $('#view'), y = scrollY, mine = ++seq;
  $('#side').classList.remove('open');
  $$('[data-nav]').forEach((a) => (a.dataset.nav === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  $('#title').textContent = r ? r[1] : 'Página no encontrada'; document.title = `${r ? r[1] : 'No encontrada'} | Air Support Bureau`;
  const view = old.cloneNode(false); view.removeAttribute('data-ready');
  view.classList.toggle('enter', !keepScroll);   // animación de entrada solo al cambiar de pantalla, no en las actualizaciones    // contenedor nuevo: sin manejadores de la pantalla anterior
  if (!r || (r[0] && !can(r[0]))) { paint(view, html`<div class="panel">${empty('armament', r ? 'Sin autorización' : 'Página no encontrada', r ? 'Tu rango no tiene acceso a este módulo.' : 'La dirección no corresponde a ningún módulo.', html`<a class="btn" href="#/dashboard">Ir al Dashboard</a>`)}</div>`); old.replaceWith(view); return; }
  if (!keepScroll) paint(old, html`<p class="muted">Cargando…</p>`);
  try { await r[3](view, id); } catch (e) {
    if (e.status === 401) return; if (e.status === undefined) console.error(e);
    paint(view, html`<div class="panel">${empty('close', 'No se ha podido cargar', e.message, html`<button class="btn" data-act="retry">Reintentar</button>`)}</div>`); on(view, { retry: () => navigate() });
  }
  if (mine !== seq) return;
  $('#view').replaceWith(view); if (keepScroll) scrollTo(0, y); else scrollTo(0, 0);
}
/** Tras guardar algo: recarga la pantalla actual con los datos del servidor. */
S.refresh = async () => { dropLookups(); await navigate(true); await tick(true); };
addEventListener('hashchange', () => { closeAll(); if (location.hash === '#/recuperar-fundador') boot(); else navigate(); });

/* Sincronización entre usuarios. Se detiene con la pestaña oculta o sin actividad, para no gastar las peticiones diarias del plan gratuito. */
['pointerdown', 'keydown', 'pointermove', 'scroll'].forEach((ev) => addEventListener(ev, () => { const idle = Date.now() - lastActivity > pauseMs(); lastActivity = Date.now(); if (idle && S.me) tick(); }, { passive: true }));
const pauseMs = () => (S.sync.pause_after_minutes || 5) * 60000;
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) { lastActivity = Date.now(); tick(); } });
function stop() { clearTimeout(timer); timer = null; }
function poll() { stop(); timer = setTimeout(async () => { if (S.me && !document.hidden && Date.now() - lastActivity < pauseMs()) await tick(); if (S.me) poll(); }, (S.sync.interval_seconds || 30) * 1000); tick(true); }
let ticking = false;
async function tick(silent = false) {
  if (ticking || !S.me || !$('#unread')) return; ticking = true;
  try {
    const s = await api.get('/sync'); $('#offline').hidden = true;
    const u = $('#unread'); u.hidden = !s.unread; u.textContent = s.unread > 99 ? '99+' : s.unread; $('#bell').setAttribute('aria-label', `Notificaciones: ${s.unread} sin leer`);
    if (s.rank_id !== S.me.rank_id) { toast('Tu rango ha cambiado. Se han actualizado tus permisos.'); ticking = false; return boot(); }
    const changed = S.rev !== null && s.rev !== S.rev; S.rev = s.rev;
    const busy = hasLayer() || $('#view')?.contains(document.activeElement) && document.activeElement.matches('input,textarea,select') || $('#view')?.dataset.dirty;
    if (changed && !silent) { dropLookups(); if (busy) S.rev = -1; else await navigate(true); }
  } catch (e) { if (e.status === 0) { const o = $('#offline'); if (o) { o.textContent = 'Sin conexión con el servidor. Los cambios no se guardarán hasta recuperarla.'; o.hidden = false; } } else if (e.status === 403) { ticking = false; return boot(); } } finally { ticking = false; }
}
boot();
