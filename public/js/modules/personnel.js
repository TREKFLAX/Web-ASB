import { api } from '../api.js';
import { html, paint, $, icon, tag, rank, avatar, panel, facts, table, tabs, openForm, ask, on, toast, empty, fdate, fdt, fhours, fdur, today, fileList, uploadForm, deleteFile, ago, downloadCsv, pl } from '../ui.js';
import { S, can, lookups, assignableRanks, people, manages, who } from '../state.js';
import { passwordFields } from '../auth.js';

const STATUS = ['Activo', 'En licencia', 'Suspendido', 'Inactivo'];
const baseFields = (l) => [{ name: 'department', label: 'Departamento de origen', type: 'select', blank: 'Sin indicar', options: l.departments, hint: 'Parks, Fish, HPS... Se pertenece al Bureau y a un departamento.' }, { name: 'badge', label: 'Placa', req: true, max: 16, mono: true }, { name: 'callsign', label: 'Callsign', max: 16, mono: true }, { name: 'name', label: 'Nombre IC', req: true, max: 80, full: true }, { name: 'joined_at', label: 'Fecha de ingreso', type: 'date', req: true }, { name: 'base_hours', label: 'Horas previas', type: 'number', min: 0, step: '0.01', hint: 'Horas anteriores a este sistema.' }, { name: 'notes', label: 'Notas internas', type: 'textarea', full: true }];

/** Lee un CSV con separador ; o , y comillas. */
export function parseCsv(text) {
  text = text.replace(/^\ufeff/, ''); const sep = (text.split('\n')[0].match(/;/g) || []).length ? ';' : ','; const rows = [[]]; let cur = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === sep) { rows.at(-1).push(cur); cur = ''; } else if (c === '\n') { rows.at(-1).push(cur.replace(/\r$/, '')); cur = ''; rows.push([]); } else cur += c; }
  rows.at(-1).push(cur); return rows.filter((r) => r.some((x) => x.trim()));
}
async function importForm() {
  openForm({ title: 'Importar miembros', submit: 'Importar', fields: [{ type: 'note', content: html`<p>El archivo debe tener las columnas <b>placa</b>, <b>nombre</b>, <b>callsign</b> y <b>rango</b>, con el nombre oficial del rango. La columna <b>departamento</b> es opcional. Si una fila es incorrecta, no se importa ninguna.</p><p><br><button type="button" class="btn s" id="tpl">${icon('download')}Descargar plantilla</button></p>` }, { name: 'file', label: 'Archivo CSV', type: 'file', req: true, full: true, accept: '.csv,text/csv' }],
    onSubmit: async (d) => {
      const rows = parseCsv(await d.file.text()), h = rows.shift().map((x) => x.trim().toLowerCase()), at = (n) => h.indexOf(n);
      for (const n of ['placa', 'nombre', 'rango']) if (at(n) < 0) throw Object.assign(new Error(`Falta la columna «${n}».`), { status: 400 });
      return api.post('/personnel/import', { rows: rows.map((r) => ({ badge: r[at('placa')], name: r[at('nombre')], callsign: at('callsign') < 0 ? '' : r[at('callsign')], rank: r[at('rango')], department: at('departamento') < 0 ? '' : r[at('departamento')] })) });
    }, done: (r) => `${r.imported} miembros importados`, refresh: S.refresh });
  $('#tpl').onclick = () => downloadCsv('plantilla-personal', ['placa', 'nombre', 'callsign', 'rango', 'departamento'].map((label, i) => ({ label, csv: (r) => r[i] })), [['1234', 'Nombre Apellido', '', 'Aviation Trainee', 'Parks']]);
}

export async function personnel(el, id) {
  if (id) return detail(el, id);
  const rows = await api.get('/personnel'), ranks = [...new Map(rows.map((r) => [r.rank_id, r.rank_name]))];
  const t = table({ el, key: 'personal', rows, csv: 'personal', link: (r) => `#/personal/${r.id}`, search: (r) => `${r.badge} ${r.name} ${r.callsign || ''} ${r.department || ''} ${r.specializations.join(' ')}`,
    filters: [{ label: 'Todos los rangos', options: ranks, test: (r, v) => String(r.rank_id) === v }, { label: 'Todos los departamentos', options: [...new Set(rows.map((r) => r.department).filter(Boolean))].sort(), test: (r, v) => r.department === v }, { label: 'Todos los estados', options: [...STATUS, 'Baja'], test: (r, v) => r.status === v }],
    tools: can('personnel', 'create') && html`<button class="btn" data-act="imp">${icon('upload')}Importar CSV</button><button class="btn main" data-act="new">${icon('plus')}Añadir miembro</button>`,
    cols: [{ label: 'Miembro', cell: (r) => html`<span class="row">${avatar(r)}${r.name}</span>`, csv: (r) => r.name }, { label: 'Placa', cell: (r) => html`<span class="mono">${r.badge}</span>`, csv: (r) => r.badge }, { label: 'Callsign', cell: (r) => html`<span class="mono">${r.callsign || '—'}</span>`, csv: (r) => r.callsign }, { label: 'Rango', cell: (r) => rank(r.rank_id, r.rank_name), csv: (r) => r.rank_name },
      { label: 'Departamento', cell: (r) => r.department || html`<span class="muted">—</span>`, csv: (r) => r.department }, { label: 'Especialización', cell: (r) => r.specializations.join(', ') || '—', csv: (r) => r.specializations.join(', ') }, { label: 'Estado', cell: (r) => tag(r.status), csv: (r) => r.status }, { label: 'Horas', r: true, cell: (r) => fhours(r.hours), csv: (r) => r.hours }, { label: 'Cuenta', cell: (r) => r.username || html`<span class="muted">Sin cuenta</span>`, csv: (r) => r.username }],
    none: empty('personnel', 'Sin miembros', 'Añade el primero o aprueba una solicitud de ingreso.') });
  on(el, { csv: t.exportCsv, imp: importForm, new: async () => { const l = await lookups(); openForm({ title: 'Añadir miembro', fields: [...baseFields(l), { name: 'rank_id', label: 'Rango', type: 'select', req: true, options: assignableRanks(l).reverse() }, { name: 'status', label: 'Estado', type: 'select', req: true, options: STATUS }], values: { joined_at: today(), base_hours: 0 }, onSubmit: (d) => api.post('/personnel', d), done: 'Miembro añadido', refresh: S.refresh }); } });
}

const history = (p) => html`<div class="cols">
  ${panel('Vuelos', p.flight_list.length ? html`<div class="scroll"><table><tbody>${p.flight_list.map((f) => html`<tr><td class="mono">${f.code}</td><td>${fdate(f.flight_date)}</td><td class="mono">${f.callsign}</td><td>${f.as_pilot ? 'Piloto' : 'Copiloto'}</td><td class="r">${fdur(f.duration_minutes)}</td><td>${tag(f.status)}</td></tr>`)}</tbody></table></div>` : empty('flights', 'Sin vuelos', 'Aún no tiene vuelos registrados.'), '', '')}
  ${panel('Operaciones', p.operation_list.length ? html`<div class="scroll"><table><tbody>${p.operation_list.map((o) => html`<tr><td class="mono"><a href="#/operaciones/${o.id}">${o.code}</a></td><td>${o.title}</td><td>${fdate(o.starts_at)}</td><td>${tag(o.status)}</td></tr>`)}</tbody></table></div>` : empty('operations', 'Sin operaciones', 'No ha participado en operaciones.'), '', '')}
  ${panel('Certificaciones', p.certification_list.length ? html`<div class="scroll"><table><tbody>${p.certification_list.map((c) => html`<tr><td><span class="mono">${c.code}</span><br>${c.name}</td><td>${c.expires_on ? `Vence ${fdate(c.expires_on)}` : 'Sin vencimiento'}</td><td>${tag(c.status)}</td></tr>`)}</tbody></table></div>` : empty('certifications', 'Sin certificaciones', 'No tiene habilitaciones registradas.'), '', '')}
  ${panel('Academia', p.academy_list.length ? html`<div class="scroll"><table><tbody>${p.academy_list.map((c) => html`<tr><td><span class="mono">${c.code}</span><br>${c.name}</td><td class="r">${c.best ?? '—'}</td><td>${tag(c.status)}</td></tr>`)}</tbody></table></div>` : empty('academy', 'Sin cursos', 'No está matriculado en ningún curso.'), '', '')}</div>
  ${panel('Historial', p.events.length ? html`<ul class="list">${p.events.map((e) => html`<li><b class="strong">${e.kind}</b>: ${e.detail}<br><span class="muted small">${e.actor || 'Sistema'}, ${fdt(e.created_at)}</span></li>`)}</ul>` : html`<p class="muted">Sin movimientos.</p>`)}`;

async function detail(el, id) {
  const p = await api.get(`/personnel/${id}`), self = id === S.me.personnel_id, edit = can('personnel', 'edit') && (p.manageable || (self && S.me.rank_id === 7)), gone = p.status === 'Baja';
  paint(el, html`<div class="stack"><p><a href="#/personal">Volver a Personal</a></p>
    <section class="panel body row wrap">${avatar(p, 'l')}<div class="grow stack-s"><h2>${p.name}</h2>${rank(p.rank_id, p.rank_name)}<div class="row wrap">${tag(p.status)}${p.department && tag(p.department, 'info')}${p.specializations.map((s) => tag(s, 'info'))}${p.is_founder && tag('Cuenta fundadora', 'info')}</div></div>
    <div class="row wrap">${can('personnel', 'approve') && p.manageable && !gone && html`<button class="btn main" data-act="rank">${icon('up')}Cambiar rango</button>`}${edit && html`<button class="btn" data-act="edit">${icon('edit')}Editar ficha</button>`}${can('personnel', 'edit') && (p.manageable || (self && S.me.is_founder)) && !gone && html`<button class="btn" data-act="spec">${icon('divisions')}Especialización</button>`}${can('accounts', 'create') && p.manageable && !p.user_id && !gone && html`<button class="btn" data-act="acc">${icon('accounts')}Crear cuenta</button>`}${can('personnel', 'delete') && p.manageable && !gone && html`<button class="btn risk" data-act="out">Dar de baja</button>`}</div></section>
    <div class="cols">${panel('Ficha', facts([['Departamento', p.department], ['Placa', html`<span class="mono">${p.badge}</span>`], ['Callsign', p.callsign && html`<span class="mono">${p.callsign}</span>`], ['Ingreso', fdate(p.joined_at)], p.left_at && ['Baja', fdate(p.left_at)], ['Horas totales', `${fhours(p.hours)} en ${pl(p.flights, 'vuelo')}`], ['Cuenta', p.username ? html`${p.username} ${p.account_status === 'disabled' && tag('Desactivada')}` : 'Sin cuenta'], p.profile?.email !== undefined && ['Correo', p.profile.email], p.profile?.discord_id !== undefined && ['Discord ID', p.profile.discord_id], p.profile?.steam_hex !== undefined && ['Steam Hex', p.profile.steam_hex], p.profile?.last_login_at && ['Último acceso', fdt(p.profile.last_login_at)]]))}
    <div class="stack">${p.profile?.bio && panel('Presentación', html`<p class="pre">${p.profile.bio}</p>`)}${p.notes !== undefined && panel('Notas internas', html`<p class="pre ${p.notes ? '' : 'muted'}">${p.notes || 'Sin notas.'}</p>`)}${p.files && p.manageable && panel('Expediente', fileList(p.files, true), html`<button class="btn s" data-act="up">${icon('upload')}Adjuntar</button>`)}</div></div>${history(p)}</div>`);
  const R = { refresh: S.refresh }, v = { version: p.version };
  on(el, {
    edit: async () => openForm({ title: 'Editar ficha', fields: [...baseFields(await lookups()), { name: 'status', label: 'Estado', type: 'select', req: true, options: gone ? ['Baja', ...STATUS] : STATUS }], values: p, onSubmit: (d) => api.put(`/personnel/${id}`, { ...d, ...v }), done: 'Ficha actualizada', ...R }),
    rank: async () => { const l = await lookups(); openForm({ title: 'Cambiar rango', size: 's', submit: 'Cambiar rango', fields: [{ type: 'note', content: html`<p>${p.name} es actualmente <b>${p.rank_name}</b>. Sus permisos cambiarán de inmediato.</p>` }, { name: 'rank_id', label: 'Nuevo rango', type: 'select', req: true, full: true, options: assignableRanks(l).filter((r) => r.value !== p.rank_id) }, { name: 'reason', label: 'Motivo', type: 'textarea', req: true, full: true, max: 500 }], onSubmit: (d) => api.post(`/personnel/${id}/rank`, { ...d, ...v }), done: 'Rango actualizado', ...R }); },
    spec: async () => { const l = await lookups(); openForm({ title: 'Especialización', size: 's', fields: l.specializations.map((s) => ({ name: s.id, label: s.name, type: 'check', value: p.specializations.includes(s.code) })), onSubmit: async (d) => { for (const s of l.specializations) if (d[s.id] !== p.specializations.includes(s.code)) await api.post(`/personnel/${id}/specialization`, { specialization_id: s.id, assigned: d[s.id] }); }, done: 'Especialización actualizada', ...R }); },
    acc: async () => (await import('./accounts.js')).newAccount(id), up: () => uploadForm('personnel', id, S.refresh), delfile: (d) => deleteFile(d, S.refresh),
    out: () => ask({ title: 'Dar de baja', text: `${p.name} dejará el servicio activo y su cuenta quedará desactivada. El historial se conserva.`, label: 'Dar de baja', fields: [{ name: 'reason', label: 'Motivo', type: 'textarea', req: true, full: true, max: 500 }], onYes: (d) => api.post(`/personnel/${id}/discharge`, { ...d, ...v }), done: 'Baja registrada', ...R }),
  });
}

export async function profile(el) {
  const [p, sessions] = await Promise.all([api.get(`/personnel/${S.me.personnel_id}`), api.get('/auth/sessions')]);
  paint(el, html`<div class="stack"><section class="panel body row wrap">${avatar(p, 'l')}<div class="grow stack-s"><h2>${p.name}</h2>${rank(p.rank_id, p.rank_name)}<div class="row wrap">${tag(p.status)}${p.specializations.map((s) => tag(s, 'info'))}</div></div><div class="row wrap"><button class="btn" data-act="photo">${icon('upload')}Cambiar fotografía</button><button class="btn" data-act="edit">${icon('edit')}Editar contacto</button><button class="btn main" data-act="pw">Cambiar contraseña</button></div></section>
    <div class="cols">${panel('Mis datos', facts([['Usuario', S.me.username], ['Departamento', p.department], ['Placa', html`<span class="mono">${p.badge}</span>`], ['Callsign', p.callsign], ['Ingreso', fdate(p.joined_at)], ['Horas totales', `${fhours(p.hours)} en ${pl(p.flights, 'vuelo')}`], ['Correo', p.profile.email], ['Discord ID', p.profile.discord_id], ['Steam Hex', p.profile.steam_hex], ['Presentación', p.profile.bio]]))}
    ${panel('Sesiones abiertas', html`<ul class="list">${sessions.map((s) => html`<li class="row"><span class="grow">${device(s.user_agent)} ${s.current && tag('Esta sesión', 'ok')}<br><span class="muted small">${s.ip}, última actividad ${ago(s.last_seen_at)}</span></span>${!s.current && html`<button class="btn s risk" data-act="kill" data-id="${s.id}">Cerrar</button>`}</li>`)}</ul>`)}</div>${history(p)}</div>`);
  on(el, {
    photo: () => uploadForm('profile', S.me.id, S.reboot), pw: () => openForm({ title: 'Cambiar contraseña', size: 's', fields: passwordFields(), onSubmit: (d) => api.post('/auth/password', d), done: 'Contraseña actualizada. Se han cerrado tus otras sesiones.', refresh: S.refresh }),
    kill: async (d) => { await api.del(`/auth/sessions/${d.id}`); toast('Sesión cerrada'); await S.refresh(); },
    edit: () => openForm({ title: 'Editar contacto', fields: [{ name: 'email', label: 'Correo electrónico', type: 'email' }, { name: 'discord_id', label: 'Discord ID' }, { name: 'steam_hex', label: 'Steam Hex' }, { name: 'bio', label: 'Presentación', type: 'textarea', full: true, max: 1000 }], values: p.profile, onSubmit: (d) => api.put('/profile', { ...d, version: p.profile.version }), done: 'Datos actualizados', refresh: S.refresh }),
  });
}
export const device = (ua = '') => { const b = [['Edg/', 'Edge'], ['OPR/', 'Opera'], ['Firefox/', 'Firefox'], ['Chrome/', 'Chrome'], ['Safari/', 'Safari']].find(([k]) => ua.includes(k))?.[1] || 'Navegador'; const o = [['Android', 'Android'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Windows', 'Windows'], ['Mac OS', 'macOS'], ['Linux', 'Linux']].find(([k]) => ua.includes(k))?.[1]; return o ? `${b} en ${o}` : b; };

/** Vista de rangos, especialización y habilitaciones con gestión directa de sus miembros. */
export async function divisions(el) {
  const d = await api.get('/divisions');
  const groups = [...d.departments.map((x) => ({ ...x, kind: 'dept', key: `d${x.id}`, t: 'Departamentos de origen', description: 'Departamento al que pertenecen además del Air Support Bureau. Se cambia desde la ficha de cada miembro.' })), ...d.ranks.map((r) => ({ ...r, kind: 'rank', key: `r${r.id}`, t: 'Rangos' })), ...d.specializations.map((s) => ({ ...s, kind: 'spec', key: s.id, t: 'Especialización' })), ...d.certifications.map((c) => ({ ...c, kind: 'cert', key: c.id, t: c.category === 'Air Division' ? 'Habilitaciones Air Division' : 'Otras certificaciones' }))];
  const sel = groups.find((g) => g.key === divisions.sel) || groups[0];
  const add = sel.kind === 'dept' ? false : sel.kind === 'rank' ? can('personnel', 'approve') && (S.me.is_founder || sel.id < S.me.rank_id) : sel.kind === 'spec' ? can('personnel', 'edit') : can('certifications', 'create');
  const drop = (m) => (sel.kind === 'spec' ? can('personnel', 'edit') && m.manageable : sel.kind === 'cert' && can('certifications', 'edit') && m.id !== S.me.personnel_id);
  let last = '';
  paint(el, html`<div class="panel split"><div class="l">${groups.map((g) => { const h = g.t !== last && html`<h4>${g.t}</h4>`; last = g.t; return html`${h}<button data-act="sel" data-k="${g.key}" ${g === sel ? html`aria-current="true"` : ''}><span>${g.name}</span><span>${g.members.length}</span></button>`; })}</div>
    <div class="r stack"><div class="row between wrap"><div><h2>${sel.kind === 'rank' ? rank(sel.id, sel.name) : sel.name}</h2><p class="soft">${sel.description || (sel.kind === 'rank' ? `Nivel ${8 - sel.id} de la jerarquía` : '')}</p></div>${add && html`<button class="btn main" data-act="add">${icon('plus')}Añadir miembros</button>`}</div>
    <input class="in" type="search" placeholder="Buscar miembros" aria-label="Buscar miembros" id="dq"><div id="dl">${sel.members.length ? sel.members.map((m) => html`<div class="person" data-s="${who(m).toLowerCase()}">${avatar(m)}<a class="grow" href="#/personal/${m.id}">${who(m)}</a>${m.status !== 'Activo' && tag(m.status)}${(sel.kind === 'rank' || sel.kind === 'dept') && m.manageable && can('personnel', 'approve') && html`<a class="btn s" href="#/personal/${m.id}">Gestionar</a>`}${drop(m) && html`<button class="btn s risk" data-act="drop" data-id="${m.id}" aria-label="Retirar a ${m.name}">Retirar</button>`}</div>`) : empty('personnel', 'Sin miembros', 'Nadie pertenece todavía a este grupo.')}</div></div></div>`);
  $('#dq', el).oninput = (e) => { const q = e.target.value.toLowerCase(); el.querySelectorAll('[data-s]').forEach((x) => { x.hidden = !x.dataset.s.includes(q); }); };
  const each = async (ids, fn) => { const bad = []; let ok = 0; for (const id of ids) { try { await fn(id); ok++; } catch (e) { bad.push(e.message); } } if (bad.length) { if (ok) await S.refresh(); throw Object.assign(new Error(`${ok ? `${ok} completado(s). ` : ''}${[...new Set(bad)].join(' ')}`), { status: 400 }); } };
  on(el, {
    sel: async (x) => { divisions.sel = x.k; await S.refresh(); },
    add: async () => {
      const l = await lookups(), inn = new Set(sel.members.map((m) => m.id)), all = await api.get('/personnel');
      const opts = people(l, (p) => !inn.has(p.id) && (sel.kind === 'cert' ? p.id !== S.me.personnel_id || S.me.is_founder : manages(p) || (sel.kind === 'spec' && S.me.is_founder)));
      const F = [{ name: 'ids', label: 'Miembros', type: 'multi', options: opts, full: true }];
      if (sel.kind === 'rank') F.push({ name: 'reason', label: 'Motivo del cambio de rango', req: true, full: true, max: 500 });
      if (sel.kind === 'cert') F.push({ name: 'evaluation', label: 'Observaciones de la evaluación', type: 'textarea', full: true });
      openForm({ title: `Añadir a ${sel.name}`, submit: 'Añadir', fields: F, onSubmit: (f) => {
        if (!f.ids.length) throw Object.assign(new Error('Selecciona al menos un miembro.'), { status: 400 });
        return each(f.ids, (id) => sel.kind === 'rank' ? api.post(`/personnel/${id}/rank`, { rank_id: sel.id, reason: f.reason, version: all.find((p) => p.id === id).version }) : sel.kind === 'spec' ? api.post(`/personnel/${id}/specialization`, { specialization_id: sel.id, assigned: true }) : api.post('/certifications/assign', { personnel_id: id, certification_id: sel.id, issued_on: today(), evaluation: f.evaluation }));
      }, done: 'Miembros añadidos', refresh: S.refresh });
    },
    drop: (x) => { const m = sel.members.find((y) => y.id === x.id); ask({ title: 'Retirar miembro', text: `${who(m)} dejará de figurar en ${sel.name}.`, label: 'Retirar', fields: sel.kind === 'cert' ? [{ name: 'reason', label: 'Motivo', req: true, full: true }] : [], onYes: (f) => sel.kind === 'spec' ? api.post(`/personnel/${m.id}/specialization`, { specialization_id: sel.id, assigned: false }) : api.post(`/certifications/assignments/${m.assignment_id}/status`, { status: 'Revocada', reason: f.reason, version: m.assignment_version }), done: 'Miembro retirado', refresh: S.refresh }); },
  });
}
