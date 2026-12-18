// Peticiones de los pilotos: registro de novedades, foro de fotos y clasificación.
import { api } from '../api.js';
import { html, paint, $, icon, tag, rank, avatar, panel, facts, table, openForm, ask, on, empty, modal, fdt, fnum, fhours, ago, toLocal, remember, toast } from '../ui.js';
import { S, can, lookups, people, crafts, who } from '../state.js';

const R = () => ({ refresh: S.refresh });

/* ---------- Registro de novedades ---------- */
const CATS = ['Incidencia', 'Avería', 'Accidente', 'Relevo de servicio', 'Aviso', 'Otro'];
const reportFields = (l) => [{ name: 'title', label: 'Título', req: true, full: true, max: 140, placeholder: 'Qué ha pasado, en una línea' },
  { name: 'category', label: 'Tipo', type: 'select', req: true, options: CATS }, { name: 'priority', label: 'Prioridad', type: 'select', req: true, options: ['Normal', 'Importante', 'Urgente'], hint: 'Importante y Urgente avisan a todo el Bureau.' },
  { name: 'occurred_at', label: 'Fecha y hora', type: 'datetime', req: true }, { name: 'department', label: 'Departamento afectado', type: 'select', blank: 'Solo Air Support Bureau', options: l.departments },
  { name: 'fleet_id', label: 'Aeronave', type: 'select', blank: 'Ninguna', options: crafts(l), full: true }, { name: 'personnel', label: 'Personal implicado', type: 'multi', options: people(l), full: true },
  { name: 'body', label: 'Descripción', type: 'textarea', rows: 6, req: true, full: true }];

export async function logbook(el) {
  const rows = await api.get('/logbook'), l = await lookups();
  const t = table({ el, key: 'novedades', rows, csv: 'novedades', search: (r) => `${r.code} ${r.title} ${r.body} ${r.callsign || ''} ${r.author || ''} ${r.personnel.map((p) => p.name).join(' ')}`,
    filters: [{ label: 'Abiertas y cerradas', options: ['Abierta', 'Cerrada'], test: (r, v) => r.status === v }, { label: 'Todos los departamentos', options: [['_', 'Solo Air Support Bureau'], ...l.departments.map((d) => [d, d])], test: (r, v) => (v === '_' ? !r.department : r.department === v) },
      { label: 'Todos los tipos', options: CATS, test: (r, v) => r.category === v }, { label: 'Todas las aeronaves', options: [...new Set(rows.map((r) => r.callsign).filter(Boolean))].sort(), test: (r, v) => r.callsign === v }],
    tools: can('logbook', 'create') && html`<button class="btn main" data-act="new">${icon('plus')}Registrar novedad</button>`,
    cols: [{ label: 'Novedad', cell: (r) => html`<button class="link-row" data-act="open" data-id="${r.id}"><span class="mono small muted">${r.code}</span><b>${r.title}</b></button>`, csv: (r) => `${r.code} ${r.title}` },
      { label: 'Fecha', cell: (r) => fdt(r.occurred_at), csv: (r) => fdt(r.occurred_at) }, { label: 'Tipo', cell: (r) => html`${r.category}${r.priority !== 'Normal' && html`<br>${tag(r.priority)}`}`, csv: (r) => `${r.category} (${r.priority})` },
      { label: 'Departamento', cell: (r) => (r.department ? tag(r.department, 'info') : html`<span class="muted">ASB</span>`), csv: (r) => r.department || 'ASB' }, { label: 'Aeronave', cell: (r) => html`<span class="mono">${r.callsign || '—'}</span>`, csv: (r) => r.callsign },
      { label: 'Implicados', cell: (r) => r.personnel.map((p) => p.name).join(', ') || '—', csv: (r) => r.personnel.map(who).join(', ') }, { label: 'Registrada por', cell: (r) => r.author || '—', csv: (r) => r.author }, { label: 'Estado', cell: (r) => tag(r.status === 'Abierta' ? 'Abierto' : 'Resuelto', r.status === 'Abierta' ? 'warn' : 'ok'), csv: (r) => r.status }],
    none: empty('logbook', 'Sin novedades', 'Aquí quedan registrados los sucesos de cada unidad, sin saturar el Discord de los departamentos.') });
  const G = (x) => rows.find((r) => r.id === x.id);
  const form = (title, values, send) => openForm({ title, size: 'l', fields: reportFields(l), values, onSubmit: send, done: (r) => (r?.code ? `Novedad ${r.code} registrada` : 'Novedad actualizada'), ...R() });
  on(el, {
    csv: t.exportCsv, new: () => form('Registrar novedad', { occurred_at: new Date().toISOString(), category: 'Incidencia', priority: 'Normal' }, (d) => api.post('/logbook', d)),
    open: (x) => {
      const r = G(x), mineOpen = r.author_id === S.me.id && r.status === 'Abierta', edit = can('logbook', 'edit') || mineOpen;
      const m = modal({ title: `${r.code} ${r.title}`, size: 'l', body: html`<div class="stack"><div class="row wrap">${tag(r.status === 'Abierta' ? 'Abierta' : 'Cerrada', r.status === 'Abierta' ? 'warn' : 'ok')}${tag(r.category, 'info')}${r.priority !== 'Normal' && tag(r.priority)}</div>
        ${facts([['Fecha', fdt(r.occurred_at)], ['Departamento afectado', r.department || 'Solo Air Support Bureau'], ['Aeronave', r.callsign && html`<span class="mono">${r.callsign}</span>`], ['Implicados', r.personnel.map(who).join(', ')], ['Registrada por', `${r.author || 'Usuario eliminado'}, ${fdt(r.created_at)}`]])}
        <div class="pre report-body">${r.body}</div>${r.closing_note && html`<div class="notice"><b>Resolución</b><br><span class="pre">${r.closing_note}</span></div>`}</div>`,
        foot: html`${can('logbook', 'delete') && html`<button class="btn risk" data-act="del">Eliminar</button>`}${edit && html`<button class="btn" data-act="edit">${icon('edit')}Editar</button>`}${can('logbook', 'approve') && html`<button class="btn main" data-act="st">${r.status === 'Abierta' ? 'Cerrar novedad' : 'Reabrir'}</button>`}` });
      on(m.el.querySelector('.modal'), {
        edit: () => { m.close(); form(`Editar ${r.code}`, { ...r, personnel: r.personnel.map((p) => p.id) }, (d) => api.put(`/logbook/${r.id}`, { ...d, version: r.version })); },
        st: () => { m.close(); const close = r.status === 'Abierta'; openForm({ title: close ? `Cerrar ${r.code}` : `Reabrir ${r.code}`, size: 's', submit: close ? 'Cerrar novedad' : 'Reabrir', fields: close ? [{ name: 'note', label: 'Cómo se ha resuelto', type: 'textarea', req: true, full: true }] : [{ type: 'note', content: html`<p>La novedad volverá a figurar como abierta.</p>` }], onSubmit: (d) => api.post(`/logbook/${r.id}/status`, { status: close ? 'Cerrada' : 'Abierta', note: d.note || '', version: r.version }), done: close ? 'Novedad cerrada' : 'Novedad reabierta', ...R() }); },
        del: () => { m.close(); ask({ title: 'Eliminar novedad', text: `${r.code} se eliminará. Quedará constancia en la auditoría.`, label: 'Eliminar', onYes: () => api.del(`/logbook/${r.id}`), done: 'Novedad eliminada', ...R() }); },
      });
    },
  });
}

/* ---------- Foro de fotos ---------- */
const photo = (id, size = 'full') => `/api/gallery/${id}/photo${size === 'thumb' ? '?size=thumb' : ''}`;
/** Reduce la foto en el navegador y la convierte a JPEG: ocupa menos espacio y pierde los datos de ubicación de la cámara. */
export async function shrink(file, max, quality) {
  const img = await createImageBitmap(file).catch(() => { throw Object.assign(new Error('No se ha podido leer la imagen. Usa JPG, PNG o WEBP.'), { status: 400 }); });
  const k = Math.min(1, max / Math.max(img.width, img.height)), w = Math.round(img.width * k), h = Math.round(img.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#0b1933'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', quality));
  return { blob, w, h };
}
const card = (p) => html`<article class="shot"><button class="shot-img" data-act="open" data-id="${p.id}" aria-label="Abrir ${p.title}"><img src="${photo(p.id, 'thumb')}" alt="${p.title}" loading="lazy" width="${p.width}" height="${p.height}"></button>
  <div class="shot-info"><b>${p.title}</b><span class="small muted">${p.author || 'Usuario eliminado'}, ${ago(p.created_at)}</span></div>
  <div class="shot-acts"><button class="like ${p.liked ? 'on' : ''}" data-act="like" data-id="${p.id}" aria-pressed="${p.liked ? 'true' : 'false'}" aria-label="Me gusta">${icon('heart')}<span>${p.likes}</span></button><button class="like" data-act="open" data-id="${p.id}" aria-label="Comentarios">${icon('comment')}<span>${p.comments}</span></button></div></article>`;

export async function gallery(el) {
  let posts = await api.get('/gallery'), more = posts.length === 48;
  const draw = () => paint(el, html`<div class="bar-tools"><p class="soft grow">Las fotos del servicio, para todo el Bureau. Solo las ven los miembros con acceso.</p><div class="push">${can('gallery', 'create') && html`<button class="btn main" data-act="new">${icon('upload')}Publicar foto</button>`}</div></div>
    ${posts.length ? html`<div class="shots">${posts.map(card)}</div>${more && html`<p class="row end"><br><button class="btn" data-act="more">Ver más fotos</button></p>`}` : html`<div class="panel">${empty('gallery', 'Todavía no hay fotos', 'Publica la primera foto de un servicio, una aeronave o una formación.')}</div>`}`);
  draw();
  const openPost = async (id) => {
    const p = await api.get(`/gallery/${id}`), mine = p.author_id === S.me.id;
    const m = modal({ title: p.title, size: 'l photo', body: html`<div class="photo-view"><a href="${photo(p.id)}" target="_blank" rel="noopener"><img src="${photo(p.id)}" alt="${p.title}" width="${p.width}" height="${p.height}"></a>
      <div class="stack-s"><div class="row between wrap"><span class="row">${avatar({ name: p.author || '?' })}<span><b>${p.author || 'Usuario eliminado'}</b><br><span class="small muted">${fdt(p.created_at)}</span></span></span><button class="like big ${p.liked ? 'on' : ''}" data-act="like" aria-pressed="${p.liked ? 'true' : 'false'}">${icon('heart')}<span>${p.likes}</span></button></div>${p.body && html`<p class="pre">${p.body}</p>`}</div>
      <section class="comments"><h3>Comentarios (${p.comment_list.length})</h3>${p.comment_list.length ? html`<ul class="list">${p.comment_list.map((c) => html`<li class="row comment">${avatar({ name: c.author || '?' })}<div class="grow"><b class="strong">${c.author || 'Usuario eliminado'}</b> <span class="small muted">${ago(c.created_at)}</span><p class="pre">${c.body}</p></div>${(c.author_id === S.me.id || can('gallery', 'delete')) && html`<button class="btn ghost icon s" data-act="delc" data-id="${c.id}" aria-label="Eliminar comentario">${icon('trash')}</button>`}</li>`)}</ul>` : html`<p class="muted">Sé el primero en comentar.</p>`}
      ${can('gallery', 'create') && html`<form class="row comment-form"><input class="in" name="body" maxlength="1000" placeholder="Escribe un comentario" aria-label="Comentario" required><button class="btn main" type="submit">Comentar</button></form>`}</section></div>`,
      foot: html`${(mine || can('gallery', 'delete')) && html`<button class="btn risk" data-act="del">Eliminar</button>`}${(mine || can('gallery', 'edit')) && html`<button class="btn" data-act="edit">${icon('edit')}Editar</button>`}<a class="btn" href="${photo(p.id)}" download>${icon('download')}Descargar</a><button class="btn main" data-close>Cerrar</button>` });
    const box = m.el.querySelector('.modal'), reopen = async () => { m.close(); await S.refresh(); await openPost(id); };
    const f = $('.comment-form', box); if (f) f.onsubmit = async (e) => { e.preventDefault(); const b = f.elements.body.value.trim(); if (!b) return; f.querySelector('button').disabled = true; try { await api.post(`/gallery/${id}/comments`, { body: b }); await reopen(); } catch (err) { toast(err.message, 'bad'); f.querySelector('button').disabled = false; } };
    on(box, {
      like: async (_, b) => { const r = await api.post(`/gallery/${id}/like`); b.classList.toggle('on', r.liked); b.setAttribute('aria-pressed', String(r.liked)); b.querySelector('span').textContent = r.likes; const x = posts.find((q) => q.id === id); if (x) Object.assign(x, { liked: r.liked, likes: r.likes }); },
      delc: async (d) => { await api.del(`/gallery/comments/${d.id}`); await reopen(); },
      edit: () => { m.close(); openForm({ title: 'Editar publicación', fields: [{ name: 'title', label: 'Título', req: true, full: true, max: 120 }, { name: 'body', label: 'Descripción', type: 'textarea', full: true, max: 1000 }], values: p, onSubmit: (d) => api.put(`/gallery/${id}`, { ...d, version: p.version }), done: 'Publicación actualizada', ...R() }); },
      del: () => { m.close(); ask({ title: 'Eliminar foto', text: `«${p.title}» y sus comentarios se eliminarán definitivamente.`, label: 'Eliminar', onYes: () => api.del(`/gallery/${id}`), done: 'Foto eliminada', ...R() }); },
    });
  };
  on(el, {
    open: (d) => openPost(d.id),
    like: async (d, b) => { const r = await api.post(`/gallery/${d.id}/like`); b.classList.toggle('on', r.liked); b.setAttribute('aria-pressed', String(r.liked)); b.querySelector('span').textContent = r.likes; },
    more: async () => { const n = await api.get(`/gallery?before=${encodeURIComponent(posts.at(-1).created_at)}`); more = n.length === 48; posts = [...posts, ...n]; draw(); },
    new: () => {
      const m = openForm({ title: 'Publicar foto', submit: 'Publicar', fields: [{ name: 'file', label: 'Foto', type: 'file', req: true, full: true, accept: 'image/jpeg,image/png,image/webp', hint: 'JPG, PNG o WEBP. Se reduce automáticamente antes de subirla.' }, { type: 'note', content: html`<img class="upload-preview" alt="" hidden>` }, { name: 'title', label: 'Título', req: true, full: true, max: 120 }, { name: 'body', label: 'Descripción', type: 'textarea', full: true, max: 1000 }],
        onSubmit: async (d) => {
          const full = await shrink(d.file, 2048, 0.86), thumb = await shrink(d.file, 720, 0.8);
          const body = new Blob([thumb.blob, full.blob]);
          return api.send('POST', '/gallery', body, { 'x-title': encodeURIComponent(d.title), 'x-body': encodeURIComponent(d.body), 'x-width': String(full.w), 'x-height': String(full.h), 'x-thumb-length': String(thumb.blob.size) });
        }, done: 'Foto publicada', ...R() });
      const input = m.el.querySelector('input[type=file]'), prev = m.el.querySelector('.upload-preview');
      input.onchange = () => { const f = input.files[0]; if (!f) { prev.hidden = true; return; } prev.src = URL.createObjectURL(f); prev.hidden = false; const t = m.el.querySelector('[name=title]'); if (!t.value) t.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 120); };
    },
  });
}

/* ---------- Clasificación ---------- */
const PERIODS = [['month', 'Este mes'], ['previous', 'Mes anterior'], ['year', 'Este año'], ['all', 'Histórico']];
export async function ranking(el) {
  const st = remember('clasificacion', { period: 'month' }), r = await api.get(`/ranking?period=${st.period}`), [a, b, c] = r.pilots, max = Math.max(...r.departments.map((d) => d.hours), 1);
  const podium = (p, place) => p ? html`<a class="podium p${place}" href="#/personal/${p.id}"><span class="medal">${place}</span>${avatar(p, 'l')}<b>${p.name}</b><span class="small soft">${p.rank_name}${p.department ? `, ${p.department}` : ''}</span><span class="podium-hours">${fhours(p.hours)}</span><span class="small muted">${p.flights} vuelo${p.flights === 1 ? '' : 's'}</span><span class="step"></span></a>` : html`<div class="podium p${place} vacant"><span class="medal">${place}</span><span class="step"></span></div>`;
  paint(el, html`<div class="stack"><div class="bar-tools"><div class="tabs" role="tablist">${PERIODS.map(([v, n]) => html`<button role="tab" data-act="per" data-v="${v}" aria-selected="${v === st.period ? 'true' : 'false'}">${n}</button>`)}</div><p class="push small soft">Solo cuentan los vuelos validados${r.pending ? `. Hay ${r.pending} pendiente${r.pending === 1 ? '' : 's'} de validar en este periodo` : ''}.</p></div>
    ${r.pilots.length ? html`<section class="podiums">${podium(b, 2)}${podium(a, 1)}${podium(c, 3)}</section>
    <div class="cols wide-left">${panel('Clasificación de pilotos', html`<div class="scroll"><table><thead><tr><th class="r">Puesto</th><th>Miembro</th><th>Departamento</th><th class="r">Horas</th><th class="r">Vuelos</th><th class="r">Como piloto</th><th class="r">Operaciones</th></tr></thead><tbody>${r.pilots.map((p, i) => html`<tr class="${p.id === S.me.personnel_id ? 'me-row' : ''}"><td class="r"><span class="pos pos${i + 1}">${i + 1}</span></td><td><a href="#/personal/${p.id}" class="row">${avatar(p)}<span>${p.name}<br><span class="small muted">${rank(p.rank_id, p.rank_name)}</span></span></a></td><td>${p.department || '—'}</td><td class="r strong">${fnum(p.hours, 1)}</td><td class="r">${p.flights}</td><td class="r">${p.piloted}</td><td class="r">${p.operations}</td></tr>`)}</tbody></table></div>`, '', '')}
    ${panel('Por departamento', html`<ul class="list">${r.departments.map((d, i) => html`<li><div class="row between"><b class="strong">${i + 1}. ${d.name}</b><span class="num strong">${fhours(d.hours)}</span></div><svg class="gauge" role="img" aria-label="${fhours(d.hours)}"><rect width="${d.hours / max * 100}%" height="100%"/></svg><span class="small muted">${d.members} miembro${d.members === 1 ? '' : 's'}, ${d.flights} vuelo${d.flights === 1 ? '' : 's'}</span></li>`)}</ul>`)}</div>`
    : html`<div class="panel">${empty('ranking', 'Nadie ha puntuado todavía', 'La clasificación se llena con los vuelos validados del periodo. ¡A volar!')}</div>`}</div>`);
  on(el, { per: async (x) => { st.period = x.v; await S.refresh(); } });
}

/* ---------- Canal de sanciones ---------- */
const S_KINDS = ['Advertencia verbal', 'Advertencia escrita', 'Sanción', 'Suspensión temporal', 'Degradación', 'Expulsión'];
const SEV_TONE = { Leve: '', Moderada: 'warn', Grave: 'bad', 'Muy grave': 'bad' };
const STATE_TONE = { Vigente: 'bad', Cumplida: 'ok', Anulada: '' };
const fday = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const sanctionFields = (l, cases = []) => [
  { name: 'personnel_id', label: 'Miembro', type: 'select', req: true, options: people(l, (p) => p.id !== S.me.personnel_id && (S.me.is_founder || p.rank_id < S.me.rank_id)), full: true },
  { name: 'kind', label: 'Tipo', type: 'select', req: true, options: S_KINDS }, { name: 'severity', label: 'Gravedad', type: 'select', req: true, options: ['Leve', 'Moderada', 'Grave', 'Muy grave'] },
  { name: 'starts_on', label: 'Desde', type: 'date', req: true }, { name: 'ends_on', label: 'Hasta', type: 'date', hint: 'Déjalo vacío si no tiene fecha de fin.' },
  { name: 'reason', label: 'Motivo', type: 'textarea', rows: 3, req: true, full: true, hint: 'Lo leerá todo el Bureau. Los detalles reservados van en el expediente de Disciplina.' },
  { name: 'measure', label: 'Medida aplicada', full: true, max: 500, placeholder: 'Ej.: sin vuelo durante 7 días' },
  ...(cases.length ? [{ name: 'discipline_id', label: 'Expediente vinculado', type: 'select', blank: 'Ninguno', options: cases, full: true }] : [])];

export async function sanctions(el) {
  const rows = await api.get('/sanctions'), st = remember('sanciones', { state: 'Vigente', q: '' });
  const shown = rows.filter((r) => (st.state === 'Todas' || r.state === st.state) && `${r.code} ${r.name} ${r.badge} ${r.reason} ${r.kind}`.toLowerCase().includes(st.q.toLowerCase()));
  const count = (s) => rows.filter((r) => s === 'Todas' || r.state === s).length;
  paint(el, html`<div class="stack channel">
    <div class="bar-tools"><div class="tabs" role="tablist">${['Vigente', 'Cumplida', 'Anulada', 'Todas'].map((s) => html`<button role="tab" data-act="st" data-v="${s}" aria-selected="${s === st.state ? 'true' : 'false'}">${s === 'Todas' ? 'Todas' : `${s}s`} <span class="muted">${count(s)}</span></button>`)}</div>
      <input class="in search" type="search" placeholder="Buscar por nombre, placa o motivo" aria-label="Buscar" value="${st.q}" data-q>
      <div class="push">${can('sanctions', 'create') && html`<button class="btn main" data-act="new">${icon('sanction')}Publicar sanción</button>`}</div></div>
    ${shown.length ? html`<div class="feed">${shown.map((r) => html`<article class="post sev-${r.severity === 'Muy grave' ? 'max' : r.severity.toLowerCase()} ${r.state.toLowerCase()}">
      <header class="row between wrap"><a class="row" href="#/personal/${r.personnel_id}">${avatar(r)}<span><b class="strong">${r.name}</b> <span class="mono small muted">[${r.badge}]</span><br><span class="small muted">${rank(r.rank_id, r.rank_name)}${r.department ? `, ${r.department}` : ''}</span></span></a>
        <span class="row wrap">${tag(r.state, STATE_TONE[r.state])}<span class="mono small muted">${r.code}</span></span></header>
      <div class="post-kind row wrap">${tag(r.kind, SEV_TONE[r.severity] || 'info')}${tag(r.severity, SEV_TONE[r.severity])}<span class="small soft">${r.ends_on ? `Del ${fday(r.starts_on)} al ${fday(r.ends_on)}` : `Desde el ${fday(r.starts_on)}, sin fecha de fin`}</span></div>
      <p class="pre">${r.reason}</p>${r.measure && html`<p class="post-measure"><b>Medida:</b> ${r.measure}</p>`}
      ${r.annulled ? html`<div class="notice"><b>Anulada.</b> <span class="pre">${r.annul_note}</span></div>` : ''}
      <footer class="row between wrap"><span class="small muted">Publicada por ${r.author || 'usuario eliminado'}, ${ago(r.created_at)}${r.discipline_code ? `. Expediente ${r.discipline_code}` : ''}</span>
        ${r.manageable && html`<span class="row">${can('sanctions', 'delete') && html`<button class="btn s ghost" data-act="del" data-id="${r.id}">Eliminar</button>`}${!r.annulled && can('sanctions', 'edit') && html`<button class="btn s" data-act="annul" data-id="${r.id}">Anular</button><button class="btn s" data-act="edit" data-id="${r.id}">${icon('edit')}Editar</button>`}</span>`}</footer></article>`)}</div>`
      : html`<div class="panel">${empty('sanction', rows.length ? 'Nada con este filtro' : 'El canal está vacío', rows.length ? 'Prueba con otra pestaña o búsqueda.' : 'Aquí aparecerán las sanciones comunicadas a todo el Bureau.')}</div>`}</div>`);
  const q = el.querySelector('[data-q]'); let tm; q.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => { st.q = q.value; await S.refresh(); el.querySelector('[data-q]')?.focus(); }, 300); };
  const G = (x) => rows.find((r) => r.id === x.id);
  const casesFor = async () => (can('discipline', 'view') ? (await api.get('/discipline')).filter((c) => c.manageable).map((c) => ({ value: c.id, label: `${c.code}, ${c.name} (${c.kind})` })) : []);
  on(el, {
    st: (x) => { st.state = x.v; S.refresh(); },
    new: async (x) => { const [l, cases] = await Promise.all([lookups(), casesFor()]); sanctionForm(l, cases, { starts_on: new Date().toISOString().slice(0, 10), kind: 'Advertencia escrita', severity: 'Leve' }); },
    edit: async (x) => { const r = G(x), [l, cases] = await Promise.all([lookups(), casesFor()]); openForm({ title: `Editar ${r.code}`, size: 'l', fields: sanctionFields(l, cases).map((f) => (f.name === 'personnel_id' ? { ...f, options: [{ value: r.personnel_id, label: `[${r.badge}] ${r.name}` }] } : f)), values: r, onSubmit: (d) => api.put(`/sanctions/${r.id}`, { ...d, version: r.version }), done: 'Sanción actualizada', ...R() }); },
    annul: (x) => { const r = G(x); openForm({ title: `Anular ${r.code}`, size: 's', submit: 'Anular sanción', danger: true, fields: [{ name: 'note', label: 'Motivo de la anulación', type: 'textarea', req: true, full: true }], onSubmit: (d) => api.post(`/sanctions/${r.id}/annul`, { ...d, version: r.version }), done: 'Sanción anulada', ...R() }); },
    del: (x) => { const r = G(x); ask({ title: 'Eliminar del canal', text: `${r.code} desaparecerá del canal. Quedará constancia en la auditoría. Si solo ha sido un error de fondo, es mejor anularla.`, label: 'Eliminar', onYes: () => api.del(`/sanctions/${r.id}`), done: 'Sanción eliminada', ...R() }); },
  });
}
export const sanctionForm = (l, cases, values) => openForm({ title: 'Publicar en el canal de sanciones', size: 'l', submit: 'Publicar', fields: sanctionFields(l, cases), values, onSubmit: (d) => api.post('/sanctions', d), done: (r) => `${r.code} publicada en el canal`, ...R() });

/* ---------- Buzón de sugerencias ---------- */
const SUG_ST = ['Recibida', 'En estudio', 'Aceptada', 'Implementada', 'Descartada'];
const SUG_TONE = { Recibida: '', 'En estudio': 'info', Aceptada: 'ok', Implementada: 'ok', Descartada: 'bad' };
const sugFields = [{ name: 'title', label: 'Título', req: true, full: true, max: 120, placeholder: 'Tu propuesta, en una frase' }, { name: 'category', label: 'Tema', type: 'select', req: true, options: ['Web', 'Operativa', 'Formación', 'Flota', 'Convivencia', 'Otra'] },
  { name: 'body', label: 'Explicación', type: 'textarea', rows: 5, req: true, full: true, hint: 'Qué propones y qué mejoraría.' },
  { name: 'anonymous', label: 'Enviar como anónima', type: 'check', hint: 'Tu nombre no aparecerá en el buzón. El registro de auditoría, que solo consulta la jefatura, sí guarda quién la envió.' }];
export async function suggestions(el) {
  const rows = await api.get('/suggestions'), st = remember('sugerencias', { tab: 'Abiertas', sort: 'votes' });
  const TABS = { Abiertas: (r) => ['Recibida', 'En estudio'].includes(r.status), Aceptadas: (r) => ['Aceptada', 'Implementada'].includes(r.status), Descartadas: (r) => r.status === 'Descartada', Mías: (r) => r.mine, Todas: () => true };
  const shown = rows.filter(TABS[st.tab]).sort((a, b) => (st.sort === 'votes' ? b.votes - a.votes : 0) || b.created_at.localeCompare(a.created_at));
  paint(el, html`<div class="stack">
    <div class="bar-tools"><div class="tabs" role="tablist">${Object.keys(TABS).map((k) => html`<button role="tab" data-act="tab" data-v="${k}" aria-selected="${k === st.tab ? 'true' : 'false'}">${k} <span class="muted">${rows.filter(TABS[k]).length}</span></button>`)}</div>
      <select class="in" data-sort aria-label="Ordenar"><option value="votes" ${st.sort === 'votes' ? 'selected' : ''}>Más apoyadas</option><option value="new" ${st.sort === 'new' ? 'selected' : ''}>Más recientes</option></select>
      <div class="push">${can('suggestions', 'create') && html`<button class="btn main" data-act="new">${icon('suggestion')}Nueva sugerencia</button>`}</div></div>
    ${shown.length ? html`<div class="feed">${shown.map((r) => html`<article class="post sug">
      <button class="vote ${r.voted ? 'on' : ''}" data-act="vote" data-id="${r.id}" aria-pressed="${r.voted ? 'true' : 'false'}" aria-label="Apoyar">${icon('vote')}<b>${r.votes}</b></button>
      <div class="grow stack-s"><div class="row between wrap"><span class="row wrap">${tag(r.status, SUG_TONE[r.status])}${tag(r.category, 'info')}<span class="mono small muted">${r.code}</span></span><span class="small muted">${r.anonymous ? (r.mine ? 'Tuya, anónima' : 'Anónima') : r.author || 'Usuario eliminado'}, ${ago(r.created_at)}</span></div>
        <h3>${r.title}</h3><p class="pre soft">${r.body}</p>
        ${r.response && html`<div class="answer"><b>Respuesta de ${r.responder || 'la dirección'}</b> <span class="small muted">${ago(r.responded_at)}</span><p class="pre">${r.response}</p></div>`}
        <div class="row end">${(can('suggestions', 'delete') || (r.mine && r.status === 'Recibida')) && html`<button class="btn s ghost" data-act="del" data-id="${r.id}">${r.mine ? 'Retirar' : 'Eliminar'}</button>`}${r.mine && r.status === 'Recibida' && html`<button class="btn s" data-act="edit" data-id="${r.id}">${icon('edit')}Corregir</button>`}${can('suggestions', 'approve') && html`<button class="btn s main" data-act="respond" data-id="${r.id}">Responder</button>`}</div></div></article>`)}</div>`
      : html`<div class="panel">${empty('suggestion', 'No hay sugerencias aquí', 'Cualquier idea para mejorar el Bureau es bienvenida.')}</div>`}</div>`);
  el.querySelector('[data-sort]').onchange = (e) => { st.sort = e.target.value; S.refresh(); };
  const G = (x) => rows.find((r) => r.id === x.id);
  on(el, {
    tab: (x) => { st.tab = x.v; S.refresh(); },
    vote: async (x, b) => { const r = await api.post(`/suggestions/${x.id}/vote`); b.classList.toggle('on', r.voted); b.setAttribute('aria-pressed', String(r.voted)); b.querySelector('b').textContent = r.votes; const s = G(x); Object.assign(s, r); },
    new: () => openForm({ title: 'Nueva sugerencia', submit: 'Enviar sugerencia', fields: sugFields, values: { category: 'Operativa' }, onSubmit: (d) => api.post('/suggestions', d), done: (r) => `Sugerencia ${r.code} enviada. ¡Gracias!`, ...R() }),
    edit: (x) => { const r = G(x); openForm({ title: `Corregir ${r.code}`, fields: sugFields, values: { ...r, anonymous: !!r.anonymous }, onSubmit: (d) => api.put(`/suggestions/${r.id}`, { ...d, version: r.version }), done: 'Sugerencia corregida', ...R() }); },
    respond: (x) => { const r = G(x); openForm({ title: `Responder a ${r.code}`, submit: 'Guardar respuesta', fields: [{ type: 'note', content: html`<p><b>${r.title}</b></p>` }, { name: 'status', label: 'Estado', type: 'select', req: true, options: SUG_ST }, { name: 'response', label: 'Respuesta', type: 'textarea', rows: 4, full: true, hint: 'Obligatoria al aceptarla, implementarla o descartarla. Se avisa a quien la envió.' }], values: { status: r.status === 'Recibida' ? 'En estudio' : r.status, response: r.response }, onSubmit: (d) => api.post(`/suggestions/${r.id}/respond`, { ...d, version: r.version }), done: 'Respuesta guardada', ...R() }); },
    del: (x) => { const r = G(x); ask({ title: r.mine ? 'Retirar sugerencia' : 'Eliminar sugerencia', text: `«${r.title}» se eliminará del buzón.`, label: r.mine ? 'Retirar' : 'Eliminar', onYes: () => api.del(`/suggestions/${r.id}`), done: 'Sugerencia eliminada', ...R() }); },
  });
}
