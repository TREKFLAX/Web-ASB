import { api } from './api.js';

/* ---------- Plantillas seguras: todo valor interpolado se escapa salvo que ya sea HTML generado aquí ---------- */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const out = (v) => v === null || v === undefined || v === false || v === true ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : String(v).replace(/[&<>"']/g, (c) => ESC[c]);
/** Marcado fijo del propio código (nunca datos del usuario). */
export const trusted = (s) => new Raw(s);
export const html = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? out(v[i]) : ''), ''));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const paint = (el, h) => { el.innerHTML = out(h); return el; };

const P = {
  dashboard: '<path d="M3 13a9 9 0 0 1 18 0"/><path d="m12 13 4-4"/><path d="M3 17h18"/>', personnel: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 12 0v1M16 4.5a4 4 0 0 1 0 7M22 21v-1a6 6 0 0 0-4-5.6"/>',
  divisions: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>', fleet: '<path d="M4 4h16M12 4v4M5 12a5 5 0 0 1 5-4h3a4 4 0 0 1 4 4l4 1v2h-4a4 4 0 0 1-4 3H9a4 4 0 0 1-4-4v-2ZM7 21h9"/>',
  flights: '<path d="m2 14 4 1 4-4L3 5l2-1 9 4 4-4c1-1 3-1.500 3.500-1s0 2.500-1 3.500l-4 4 3 9-1.500 1.500L12 14l-4 4 1 3-1 1-3-4-4-3 1-1Z"/>', operations: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.500"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>',
  certifications: '<circle cx="12" cy="9" r="6"/><path d="m8.500 14-1.500 8 5-3 5 3-1.500-8"/>', academy: '<path d="m2 9 10-5 10 5-10 5L2 9Z"/><path d="M6 11v5c0 2 3 3.500 6 3.500s6-1.500 6-3.500v-5M22 9v6"/>',
  discipline: '<path d="M12 3v18M6 21h12M4 7h16M7 7l-4 8a4 4 0 0 0 8 0L7 7ZM17 7l-4 8a4 4 0 0 0 8 0l-4-8Z"/>', documents: '<path d="M6 2h8l5 5v15H6V2Z"/><path d="M14 2v5h5M9 13h7M9 17h7"/>',
  announcements: '<path d="M3 10v4h4l10 5V5L7 10H3ZM7 14v6h3v-4.500M20 9.500v5"/>', calendar: '<path d="M4 5h16v16H4zM4 10h16M8 2v5M16 2v5"/>', reports: '<path d="M4 21V3M4 21h17M9 17v-6M14 17V7M19 17v-4"/>',
  audit: '<path d="M12 2 4 5v7c0 5 3.500 8.500 8 10 4.500-1.500 8-5 8-10V5l-8-3Z"/><path d="m8.500 12 2.500 2.500 4.500-5"/>', applications: '<path d="M3 13h5l2 3h4l2-3h5M3 13v7h18v-7L18 4H6L3 13Z"/>', accounts: '<circle cx="8" cy="15" r="5"/><path d="m12 11 9-9M17 6l3 3"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', backups: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.700 3.600 3 8 3s8-1.300 8-3V5M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/>',
  armament: '<path d="M12 2 4 5v7c0 5 3.500 8.500 8 10 4.500-1.500 8-5 8-10V5l-8-3Z"/><path d="m9 9 6 6M15 9l-6 6"/>', bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 8H4c0-1 2-2 2-8ZM10 21h4"/>',
  logbook: '<path d="M9 3h6v3H9zM7 4.500H5v17h14v-17h-2"/><path d="M8.500 11h7M8.500 15h7M8.500 19h4"/>', gallery: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
  ranking: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/>', heart: '<path d="M12 20s-7.500-4.600-9.300-9.200C1.500 7.500 3.800 4 7.200 4c2 0 3.400 1 4.800 2.700C13.400 5 14.800 4 16.800 4c3.400 0 5.700 3.500 4.500 6.800C19.500 15.400 12 20 12 20Z"/>',
  comment: '<path d="M4 5h16v11H9l-5 4V5Z"/>',
  shift: '<circle cx="12" cy="12" r="9"/><path d="m10 8.500 5 3.500-5 3.500z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sanction: '<path d="m14 4 6 6M11.500 6.500l6 6M9 9l6 6M12.500 7.500 7 13M3 21l7.500-7.500"/><path d="M4 20h9"/>', suggestion: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.200 1 2.100h5c0-.9.4-1.600 1-2.100A6 6 0 0 0 12 3Z"/>',
  vote: '<path d="m6 15 6-6 6 6"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>', close: '<path d="m5 5 14 14M19 5 5 19"/>', plus: '<path d="M12 4v16M4 12h16"/>', edit: '<path d="m4 20 1-5L16 4l4 4L9 19l-5 1Z"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>', upload: '<path d="M12 16V4M7 9l5-5 5 5M4 21h16"/>', print: '<path d="M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>', moon: '<path d="M20 14A8.500 8.500 0 0 1 10 4a8.500 8.500 0 1 0 10 10Z"/>',
  exit: '<path d="M10 4H4v16h6M9 12h12M17 8l4 4-4 4"/>', check: '<path d="m4 12 6 6L20 6"/>', up: '<path d="M12 20V5M6 11l6-6 6 6"/>', left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>', wrench: '<path d="M15 3a6 6 0 0 0-5 8l-7 7 3 3 7-7a6 6 0 0 0 8-6l-4 3-3-3 3-4-2-1Z"/>',
};
export const icon = (n) => new Raw(`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || P.documents}</svg>`);

/* ---------- Formato ---------- */
const dfmt = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dtfmt = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fdate = (s) => s ? dfmt.format(new Date(s.length === 10 ? `${s}T12:00:00` : s)) : '—';
export const fdt = (s) => s ? dtfmt.format(new Date(s)) : '—';
export const fnum = (n, d = 0) => Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: d });
export const fhours = (h) => `${fnum(h, 1)} h`;
export const fdur = (m) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
export const pl = (n, one, many = `${one}s`) => `${fnum(n)} ${n === 1 ? one : many}`;
export const fsize = (b) => b < 1024 ? `${b} B` : b < 1048576 ? `${fnum(b / 1024, 0)} KB` : `${fnum(b / 1048576, 1)} MB`;
export const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const toLocal = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : fdate(iso); };

const TONE = { ok: ['Operativa', 'Activo', 'Validado', 'Finalizada', 'Aprobado', 'Aprobada', 'Vigente', 'Resuelto', 'Publicado', 'Activa'], info: ['En vuelo', 'En curso', 'Planificada', 'En revisión', 'Media', 'Importante'], warn: ['En mantenimiento', 'En licencia', 'Pendiente', 'Corrección solicitada', 'Suspendida', 'Moderada', 'Alta', 'En investigación', 'Abierto', 'Cambio temporal'], bad: ['Fuera de servicio', 'Suspendido', 'Rechazado', 'Rechazada', 'Vencida', 'Revocada', 'Grave', 'Muy grave', 'Crítica', 'Urgente', 'Suspenso', 'Desactivada', 'Baja del servicio'] };
export const tone = (s) => Object.keys(TONE).find((k) => TONE[k].includes(s)) || '';
export const tag = (s, t = tone(s)) => html`<span class="tag ${t}">${s}</span>`;

/** Insignia de rango: galones según el nivel jerárquico. */
export function rank(id, name) {
  const gold = id >= 6, n = gold ? id - 5 : id >= 4 ? id - 3 : id;
  const shape = gold ? Array.from({ length: n }, (_, i) => `<path d="m${n === 1 ? 13 : 7 + i * 12} 2 1.500 3.300 3.600.4-2.700 2.400.8 3.500-3.200-1.800-3.200 1.800.8-3.500-2.700-2.400 3.600-.4z" fill="#dfa94e" stroke="#8f6212" stroke-width=".6"/>`).join('')
    : Array.from({ length: n }, (_, i) => `<path d="M5 ${5 + i * 4.5} 13 ${1 + i * 4.500} 21 ${5 + i * 4.500}" fill="none" stroke="${id >= 4 ? '#d9702a' : 'currentColor'}" stroke-width="2.400"/>`).join('');
  return html`<span class="rank">${new Raw(`<svg width="26" height="15" viewBox="0 0 26 15" aria-hidden="true">${shape}</svg>`)}${name}</span>`;
}
export const initials = (n) => String(n || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const avatar = (p, cls = '') => p.avatar_file_id ? html`<img class="avatar ${cls}" src="/api/files/${p.avatar_file_id}" alt="">` : html`<span class="avatar ${cls}" aria-hidden="true">${initials(p.name)}</span>`;
export const empty = (ic, title, text, action = '') => html`<div class="empty">${icon(ic)}<b>${title}</b><p>${text}</p>${action && html`<p><br>${action}</p>`}</div>`;
export const panel = (title, body, tools = '', cls = 'body') => html`<section class="panel"><header><h2>${title}</h2>${tools}</header><div class="${cls}">${body}</div></section>`;
export const facts = (rows) => html`<dl class="facts">${rows.filter(Boolean).map(([k, v]) => html`<dt>${k}</dt><dd>${v === '' || v === null || v === undefined ? '—' : v}</dd>`)}</dl>`;
export const gauge = (pct) => html`<svg class="gauge ${pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : ''}" role="img" aria-label="${Math.round(pct)} % del intervalo de mantenimiento"><rect width="${Math.min(100, Math.max(0, pct))}%" height="100%"/></svg>`;

export function toast(msg, t = 'ok') {
  const d = document.createElement('div'); d.className = `toast ${t}`; d.textContent = msg;
  $('#toasts').append(d); setTimeout(() => d.remove(), t === 'bad' ? 7000 : 4000);
}
/** Delegación de eventos: elementos con data-act="nombre". */
export function on(root, acts) {
  root.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b || !root.contains(b) || !acts[b.dataset.act]) return;
    e.preventDefault(); e.stopPropagation();
    if (b.disabled) return;
    const lock = b.tagName === 'BUTTON'; if (lock) b.disabled = true;
    try { await acts[b.dataset.act](b.dataset, b); } catch (err) { toast(err.message, 'bad'); if (!err.status && err.status !== 0) console.error(err); } finally { if (lock) b.disabled = false; }
  };
}

/* ---------- Ventanas modales ---------- */
const layers = [];
export const hasLayer = () => layers.length > 0;
export function modal({ title, body, foot = '', size = '', onClose }) {
  const l = document.createElement('div'); l.className = 'layer'; const last = document.activeElement;
  paint(l, html`<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${title}"><header><h2>${title}</h2><button class="btn ghost icon" data-close aria-label="Cerrar">${icon('close')}</button></header><div class="m-body">${body}</div>${foot && html`<footer>${foot}</footer>`}</div>`);
  const close = () => { const i = layers.indexOf(close); if (i < 0) return; layers.splice(i, 1); l.remove(); last?.focus?.(); onClose?.(); };
  layers.push(close); $('#layers').append(l);
  l.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  l.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = $$('a[href],button:not(:disabled),input:not(:disabled),select,textarea', l).filter((x) => x.offsetParent); if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { f.at(-1).focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === f.at(-1)) { f[0].focus(); e.preventDefault(); }
  });
  ($('.m-body .in, .m-body input', l) || $('footer .btn', l) || $('[data-close]', l)).focus();
  return { el: l, close };
}
export const closeAll = () => { while (layers.length) layers.at(-1)(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') layers.at(-1)?.(); });

/* ---------- Formularios ---------- */
let uid = 0;
export function field(f, values = {}) {
  const id = `f${++uid}`, v = values[f.name] ?? f.value ?? '', { type = 'text' } = f;
  const opts = (f.options || []).map((o) => (typeof o === 'object' ? o : { value: o, label: o }));
  const common = html`id="${id}" name="${f.name}" ${f.req ? html`required` : ''} ${f.max ? html`maxlength="${f.max}"` : ''} ${f.placeholder ? html`placeholder="${f.placeholder}"` : ''} ${f.auto ? html`autocomplete="${f.auto}"` : ''} aria-describedby="${id}-h"`;
  let c;
  if (type === 'check') return html`<div class="field ${f.full !== false ? 'full' : ''}" data-f="${f.name}"><label class="check"><input type="checkbox" name="${f.name}" ${v ? html`checked` : ''}><span>${f.label}</span></label><span class="err" hidden></span></div>`;
  if (type === 'note') return html`<div class="full">${f.content}</div>`;
  if (type === 'select') c = html`<select class="in" ${common}>${f.blank !== undefined && html`<option value="">${f.blank}</option>`}${opts.map((o) => html`<option value="${o.value}" ${String(o.value) === String(v) ? html`selected` : ''}>${o.label}</option>`)}</select>`;
  else if (type === 'textarea') c = html`<textarea class="in" rows="${f.rows || 4}" ${common}>${v}</textarea>`;
  else if (type === 'multi') { const sel = new Set((v || []).map((x) => x.id ?? x)); c = html`<div class="picks" role="group" aria-label="${f.label}">${opts.length > 8 && html`<input class="in" type="search" placeholder="Buscar" data-pick aria-label="Buscar en ${f.label}">`}${opts.map((o) => html`<label class="check"><input type="checkbox" data-multi="${f.name}" value="${o.value}" ${sel.has(o.value) ? html`checked` : ''}><span>${o.label}</span></label>`)}${!opts.length && html`<p class="hint check">No hay elementos disponibles.</p>`}</div>`; }
  else if (type === 'password') c = html`<div class="pw-wrap"><input class="in" type="password" ${common}><button type="button" class="btn ghost s" data-eye>Mostrar</button></div>`;
  else if (type === 'file') c = html`<input class="in" type="file" ${common} ${f.accept ? html`accept="${f.accept}"` : ''}>`;
  else c = html`<input class="in ${f.mono ? 'mono' : ''}" type="${type === 'datetime' ? 'datetime-local' : type}" value="${type === 'datetime' ? toLocal(v) : v}" ${f.min !== undefined ? html`min="${f.min}"` : ''} ${f.maxn !== undefined ? html`max="${f.maxn}"` : ''} ${type === 'number' ? html`step="${f.step || 1}"` : ''} ${common}>`;
  return html`<div class="field ${f.full ? 'full' : ''}" data-f="${f.name}"><label for="${id}">${f.label}${!f.req && type !== 'multi' && !f.noopt ? html` <span class="opt">(opcional)</span>` : ''}</label>${c}<span class="hint" id="${id}-h" ${!f.hint ? html`hidden` : ''}>${f.hint}</span><span class="err" hidden></span></div>`;
}
export function readForm(form, fields) {
  const d = {};
  for (const f of fields) {
    if (f.type === 'note') continue;
    if (f.type === 'multi') { d[f.name] = $$(`[data-multi="${f.name}"]:checked`, form).map((x) => x.value); continue; }
    const el = form.elements[f.name];
    d[f.name] = f.type === 'check' ? el.checked : f.type === 'file' ? el.files[0] || null : f.type === 'datetime' ? (el.value ? new Date(el.value).toISOString() : '') : el.value;
  }
  return d;
}
export function showErrors(form, errors = {}, message) {
  $$('.bad', form).forEach((x) => x.classList.remove('bad')); $$('.err', form).forEach((x) => { x.hidden = true; });
  let first; const loose = [];
  for (const [k, msg] of Object.entries(errors || {})) {
    const b = $(`[data-f="${k}"]`, form); if (!b) { loose.push(msg); continue; }
    b.classList.add('bad'); const e = $('.err', b); e.textContent = msg; e.hidden = false; first ||= $('input,select,textarea', b);
  }
  const box = $('.form-error', form); box.textContent = [message, ...loose].filter(Boolean).join(' '); box.hidden = !box.textContent; first?.focus();
}
export function wireForm(form, fields, onSubmit) {
  form.noValidate = true;
  form.addEventListener('click', (e) => { const b = e.target.closest('[data-eye]'); if (b) { const i = b.previousElementSibling, s = i.type === 'password'; i.type = s ? 'text' : 'password'; b.textContent = s ? 'Ocultar' : 'Mostrar'; } });
  form.addEventListener('input', (e) => { if ('pick' in e.target.dataset) { const q = e.target.value.toLowerCase(); $$('.check', e.target.parentElement).forEach((c) => { c.hidden = !c.textContent.toLowerCase().includes(q); }); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); showErrors(form);
    const errs = {};
    for (const f of fields) if (f.req && f.type !== 'multi' && f.type !== 'check' && !form.elements[f.name].value.trim()) errs[f.name] = 'Este campo es obligatorio.';
    if (Object.keys(errs).length) return showErrors(form, errs, 'Revisa los campos marcados.');
    const b = $('[type=submit]', form) || $(`[form="${form.id}"]`); b.disabled = true;
    try { await onSubmit(readForm(form, fields)); } catch (err) { if (form.isConnected) showErrors(form, err.errors, err.message); else toast(err.message, 'bad'); if (err.status === undefined) console.error(err); } finally { b.disabled = false; }
  });
}
export const formError = html`<p class="notice bad form-error full" role="alert" hidden></p>`;
/** Abre un formulario en una ventana. Si otra persona cambió el registro, cierra, recarga y avisa. */
export function openForm({ title, fields, values, submit = 'Guardar', size = '', onSubmit, done, refresh, danger }) {
  const id = `form${++uid}`;
  const m = modal({ title, size, body: html`<form id="${id}" class="grid-form">${formError}${fields.map((f) => field(f, values))}</form>`, foot: html`<button class="btn" data-close>Cancelar</button><button class="btn ${danger ? 'risk' : 'main'}" type="submit" form="${id}">${submit}</button>` });
  wireForm($('form', m.el), fields, async (d) => {
    try { const r = await onSubmit(d); m.close(); if (done) toast(typeof done === 'function' ? done(r) : done); await refresh?.(r); } catch (e) { if (e.code === 'stale') { m.close(); await refresh?.(); } throw e; }
  });
  return m;
}
export const ask = ({ title, text, label = 'Confirmar', danger = true, fields = [], onYes, done, refresh }) => openForm({ title, size: 's', danger, submit: label, fields: [{ type: 'note', content: html`<p>${text}</p>` }, ...fields], onSubmit: onYes, done, refresh });

/* ---------- Tablas con búsqueda y filtros ---------- */
const memory = new Map();
export const remember = (key, def) => { if (!memory.has(key)) memory.set(key, def); return memory.get(key); };
export const forget = () => memory.clear();
export function table({ el, key, rows, cols, search, filters = [], tools = '', csv, link, none }) {
  const st = remember(key, { q: '', f: {}, n: 50 });
  paint(el, html`<div class="bar-tools"><input class="in search" type="search" placeholder="Buscar" aria-label="Buscar" value="${st.q}">${filters.map((f, i) => html`<select class="in" data-filter="${i}" aria-label="${f.label}"><option value="">${f.label}</option>${f.options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return html`<option value="${v}" ${st.f[i] === String(v) ? html`selected` : ''}>${l}</option>`; })}</select>`)}<div class="push">${csv && html`<button class="btn" data-act="csv">${icon('download')}Exportar CSV</button>`}${tools}</div></div><div class="panel"><div class="scroll" data-t></div></div>`);
  const body = $('[data-t]', el);
  const list = () => rows.filter((r) => (!st.q || search(r).toLowerCase().includes(st.q.toLowerCase())) && filters.every((f, i) => !st.f[i] || f.test(r, st.f[i])));
  const draw = () => {
    const l = list(), page = l.slice(0, st.n);
    paint(body, !l.length ? (rows.length ? empty('reports', 'Sin resultados', 'Ningún registro coincide con la búsqueda o los filtros.') : none) : html`<table><thead><tr>${cols.map((c) => html`<th class="${c.r ? 'r' : ''}">${c.label}</th>`)}</tr></thead><tbody>${page.map((r) => html`<tr ${link ? html`class="go" data-go="${link(r)}"` : ''}>${cols.map((c, i) => html`<td class="${c.r ? 'r' : ''}">${i === 0 && link ? html`<a href="${link(r)}" class="strong">${c.cell(r)}</a>` : c.cell(r)}</td>`)}</tr>`)}</tbody></table>${l.length > st.n && html`<p class="row end body"><button class="btn" data-more>Mostrar más (${l.length - st.n} restantes)</button></p>`}`);
  };
  body.addEventListener('click', (e) => { if (e.target.closest('[data-more]')) { st.n += 100; draw(); return; } const t = e.target.closest('[data-go]'); if (t && !e.target.closest('button,a')) location.hash = t.dataset.go; });
  $('.search', el).oninput = (e) => { st.q = e.target.value; draw(); };
  $$('[data-filter]', el).forEach((s) => { s.onchange = () => { st.f[s.dataset.filter] = s.value; draw(); }; });
  draw();
  return { exportCsv: () => downloadCsv(csv, cols.filter((c) => c.csv), list()) };
}
export function save(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
export function downloadCsv(name, cols, rows) {
  // Un texto que empieza por = + - @ podría ejecutarse como fórmula al abrirlo en Excel: se neutraliza con un apóstrofo.
  const cell = (v) => { let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  save(`ASB-${name}-${today()}.csv`, new Blob(['\ufeff' + [cols.map((c) => cell(c.label)), ...rows.map((r) => cols.map((c) => cell(c.csv(r))))].map((l) => l.join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
}

/* ---------- Pestañas y adjuntos ---------- */
export function tabs(key, items) {
  const st = remember(`tab:${key}`, { v: items[0][0] }); if (!items.some(([id]) => id === st.v)) st.v = items[0][0];
  return { current: st.v, html: html`<div class="tabs" role="tablist">${items.map(([id, label]) => html`<button role="tab" data-act="tab" data-v="${id}" aria-selected="${id === st.v ? 'true' : 'false'}">${label}</button>`)}</div>`, set: (v) => { st.v = v; } };
}
export const fileList = (files, canEdit) => html`${files?.length ? html`<ul class="list">${files.map((f) => html`<li class="row"><span class="grow"><a href="/api/files/${f.id}" target="_blank" rel="noopener">${f.filename}</a> <span class="muted small">${fsize(f.size)}</span></span><a class="btn s" href="/api/files/${f.id}?download=1" download aria-label="Descargar ${f.filename}">${icon('download')}</a>${canEdit && html`<button class="btn s risk" data-act="delfile" data-id="${f.id}" data-name="${f.filename}" aria-label="Eliminar ${f.filename}">${icon('trash')}</button>`}</li>`)}</ul>` : html`<p class="muted">No hay archivos adjuntos.</p>`}`;
export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.csv,.docx,.xlsx,.pptx,.odt,.zip,.doc,.xls';
export const uploadForm = (type, id, refresh) => openForm({ title: 'Adjuntar archivo', size: 's', submit: 'Subir archivo', fields: [{ name: 'file', label: 'Archivo', type: 'file', req: true, full: true, accept: type === 'profile' ? 'image/*' : ACCEPT, hint: 'Máximo 10 MB.' }], onSubmit: (d) => { if (d.file.size > 10 * 1024 * 1024) throw Object.assign(new Error('Revisa el archivo.'), { status: 400, errors: { file: 'Supera el máximo de 10 MB.' } }); return api.upload(type, id, d.file); }, done: 'Archivo subido', refresh });
export const deleteFile = (d, refresh) => ask({ title: 'Eliminar archivo', text: `Se eliminará «${d.name}».`, label: 'Eliminar', onYes: () => api.del(`/files/${d.id}`), done: 'Archivo eliminado', refresh });
