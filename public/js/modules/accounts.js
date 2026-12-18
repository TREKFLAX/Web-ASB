import { api } from '../api.js';
import { html, icon, tag, rank, table, openForm, modal, ask, on, empty, fdt, fdate, facts, toast } from '../ui.js';
import { S, can, lookups, people, manages, assignableRanks } from '../state.js';
import { device } from './personnel.js';

const temp = (r) => modal({ title: 'Contraseña temporal', size: 's', body: html`<div class="stack"><p>Entrega esta contraseña a <b>${r.username}</b> por un canal privado. Solo se muestra ahora, y tendrá que cambiarla al entrar.</p><p class="secret">${r.temporary_password}</p></div>`, foot: html`<button class="btn main" data-close>Entendido</button>` });

export async function newAccount(personnelId) {
  const l = await lookups(), all = can('personnel') ? await api.get('/personnel') : [], free = new Set(all.filter((p) => !p.user_id).map((p) => p.id));
  openForm({ title: 'Crear cuenta', submit: 'Crear cuenta', fields: [{ name: 'personnel_id', label: 'Miembro', type: 'select', req: true, full: true, blank: 'Selecciona un miembro', options: people(l, (p) => manages(p) && free.has(p.id)), hint: 'Solo aparecen miembros sin cuenta y de rango inferior al tuyo. La cuenta hereda su rango.' }, { name: 'username', label: 'Nombre de usuario', req: true, max: 32 }, { name: 'email', label: 'Correo electrónico', type: 'email' }], values: { personnel_id: personnelId }, onSubmit: (d) => api.post('/accounts', d), refresh: async (r) => { await S.refresh(); if (r) temp(r); } });
}

export async function accounts(el) {
  const rows = await api.get('/accounts'), edit = can('accounts', 'edit');
  const t = table({ el, key: 'cuentas', rows, csv: 'cuentas', search: (r) => `${r.username} ${r.name || ''} ${r.badge || ''} ${r.email || ''}`, filters: [{ label: 'Todos los estados', options: [['active', 'Activas'], ['disabled', 'Desactivadas']], test: (r, v) => r.status === v }],
    tools: can('accounts', 'create') && html`<button class="btn main" data-act="new">${icon('plus')}Crear cuenta</button>`,
    cols: [{ label: 'Usuario', cell: (r) => html`<b class="strong">${r.username}</b>${r.is_founder && html`<br><span class="small muted">Cuenta fundadora</span>`}${r.must_change_password && html`<br><span class="small muted">Contraseña temporal</span>`}`, csv: (r) => r.username }, { label: 'Miembro', cell: (r) => (r.badge ? `[${r.badge}] ${r.name}` : r.name), csv: (r) => r.name }, { label: 'Rango', cell: (r) => (r.rank_id ? rank(r.rank_id, r.rank_name) : '—'), csv: (r) => r.rank_name },
      { label: 'Estado', cell: (r) => (r.status === 'active' ? tag('Activa') : tag('Desactivada')), csv: (r) => (r.status === 'active' ? 'Activa' : 'Desactivada') }, { label: 'Sesiones', r: true, cell: (r) => r.sessions, csv: (r) => r.sessions }, { label: 'Último acceso', cell: (r) => fdt(r.last_login_at), csv: (r) => fdt(r.last_login_at) },
      { label: '', cell: (r) => r.manageable && html`<div class="acts"><button class="btn s" data-act="acc" data-id="${r.id}">Accesos</button>${edit && html`<button class="btn s" data-act="pw" data-id="${r.id}">Restablecer</button><button class="btn s" data-act="lnk" data-id="${r.id}">Vincular</button><button class="btn s ${r.status === 'active' ? 'risk' : ''}" data-act="st" data-id="${r.id}">${r.status === 'active' ? 'Desactivar' : 'Activar'}</button>`}</div>` }], none: empty('accounts', 'Sin cuentas', 'Crea la primera cuenta.') });
  const get = (d) => rows.find((r) => r.id === d.id), R = { refresh: S.refresh };
  on(el, {
    csv: t.exportCsv, new: () => newAccount(),
    pw: (d) => ask({ title: 'Restablecer contraseña', text: `Se generará una contraseña temporal para «${get(d).username}» y se cerrarán sus sesiones. Comprueba antes su identidad.`, label: 'Restablecer', danger: false, onYes: () => api.post(`/accounts/${d.id}/reset-password`), refresh: async (r) => { await S.refresh(); if (r) temp(r); } }),
    st: (d) => { const a = get(d), off = a.status === 'active'; ask({ title: off ? 'Desactivar cuenta' : 'Activar cuenta', text: off ? `«${a.username}» no podrá entrar y se cerrarán sus sesiones.` : `«${a.username}» podrá volver a entrar.`, label: off ? 'Desactivar' : 'Activar', danger: off, fields: [{ name: 'reason', label: 'Motivo', req: true, full: true }], onYes: (f) => api.post(`/accounts/${a.id}/status`, { active: !off, reason: f.reason }), done: off ? 'Cuenta desactivada' : 'Cuenta activada', ...R }); },
    lnk: async (d) => { const l = await lookups(), used = new Set(rows.map((r) => r.personnel_id)); openForm({ title: 'Vincular a otro miembro', size: 's', submit: 'Vincular', fields: [{ name: 'personnel_id', label: 'Miembro sin cuenta', type: 'select', req: true, full: true, blank: 'Selecciona un miembro', options: people(l, (p) => manages(p) && !used.has(p.id)), hint: 'La cuenta pasará a tener el rango de ese miembro.' }], onSubmit: (f) => api.post(`/accounts/${d.id}/link`, f), done: 'Cuenta vinculada', ...R }); },
    acc: async (d) => {
      const a = get(d), x = await api.get(`/accounts/${d.id}/access`);
      const m = modal({ title: `Accesos de ${a.username}`, size: 'l', body: html`<div class="stack"><h3>Sesiones abiertas</h3>${x.sessions.length ? html`<ul class="list">${x.sessions.map((s) => html`<li>${device(s.user_agent)}, ${s.ip}<br><span class="small muted">Iniciada ${fdt(s.created_at)}, última actividad ${fdt(s.last_seen_at)}</span></li>`)}</ul>` : html`<p class="muted">No tiene sesiones abiertas.</p>`}<h3>Registro de accesos</h3><div class="scroll"><table><tbody>${x.log.map((l) => html`<tr><td>${fdt(l.created_at)}</td><td>${l.summary}</td><td class="mono">${l.ip}</td></tr>`)}</tbody></table></div></div>`, foot: html`${edit && x.sessions.length > 0 && html`<button class="btn risk" data-act="kill">Cerrar todas las sesiones</button>`}<button class="btn" data-close>Cerrar</button>` });
      on(m.el.querySelector('.modal'), { kill: async () => { await api.del(`/accounts/${d.id}/sessions`); m.close(); toast('Sesiones cerradas'); await S.refresh(); } });
    },
  });
}

const A_ST = ['Pendiente', 'En revisión', 'Corrección solicitada', 'Aprobada', 'Rechazada'];
export async function applications(el) {
  const rows = await api.get('/applications');
  const t = table({ el, key: 'solicitudes', rows, csv: 'solicitudes', search: (r) => `${r.ic_name} ${r.username} ${r.discord_id} ${r.steam_hex}`, filters: [{ label: 'Todos los estados', options: A_ST, test: (r, v) => r.status === v }],
    cols: [{ label: 'Aspirante', cell: (r) => html`<b class="strong">${r.ic_name}</b><br><span class="small muted">${r.username}</span>`, csv: (r) => r.ic_name }, { label: 'Departamento', cell: (r) => r.department || '—', csv: (r) => r.department }, { label: 'Recibida', cell: (r) => fdt(r.created_at), csv: (r) => fdt(r.created_at) }, { label: 'Estado', cell: (r) => tag(r.status), csv: (r) => r.status }, { label: 'Rango asignado', cell: (r) => r.rank_name || '—', csv: (r) => r.rank_name }, { label: 'Revisor', cell: (r) => r.reviewer || '—', csv: (r) => r.reviewer }, { label: '', cell: (r) => html`<div class="acts"><button class="btn s" data-act="open" data-id="${r.id}">Abrir</button></div>` }],
    none: empty('applications', 'Sin solicitudes', 'Cuando un aspirante cree su cuenta, su solicitud aparecerá aquí.') });
  on(el, { csv: t.exportCsv, open: (d) => {
    const a = rows.find((r) => r.id === d.id), live = a.status !== 'Aprobada', rev = live && can('applications', 'edit'), app = live && can('applications', 'approve');
    const obs = { name: 'observations', label: 'Observaciones internas', type: 'textarea', full: true, value: a.observations }, send = (path, extra = {}) => (f) => api.post(`/applications/${a.id}/${path}`, { ...f, ...extra, version: a.version }), R = { refresh: S.refresh };
    const m = modal({ title: a.ic_name, size: 'l', body: html`<div class="stack">${facts([['Estado', tag(a.status)], ['Usuario', a.username], ['Departamento', a.department], ['Correo', a.email], ['Discord ID', a.discord_id], ['Steam Hex', a.steam_hex], ['Recibida', fdt(a.created_at)], a.reviewer && ['Revisor', a.reviewer], a.decided_at && ['Resuelta', fdate(a.decided_at)], a.rank_name && ['Rango asignado', a.rank_name]])}<div><h3>Motivo de ingreso</h3><p class="pre">${a.reason}</p></div>${a.observations && html`<div><h3>Observaciones internas</h3><p class="pre">${a.observations}</p></div>`}${a.message_to_applicant && html`<div><h3>Mensaje al aspirante</h3><p class="pre">${a.message_to_applicant}</p></div>`}</div>`,
      foot: html`${rev && a.status !== 'En revisión' && html`<button class="btn" data-act="rev">${a.status === 'Rechazada' ? 'Reabrir' : 'Poner en revisión'}</button>`}${rev && a.status !== 'Rechazada' && html`<button class="btn" data-act="fix">Pedir corrección</button>`}${app && a.status !== 'Rechazada' && html`<button class="btn risk" data-act="no">Rechazar</button>`}${app && html`<button class="btn main" data-act="yes">Aprobar</button>`}` });
    on(m.el.querySelector('.modal'), {
      rev: () => { m.close(); openForm({ title: 'Poner en revisión', size: 's', fields: [obs], onSubmit: send('review', { status: 'En revisión' }), done: 'Solicitud en revisión', ...R }); },
      fix: () => { m.close(); openForm({ title: 'Pedir corrección', submit: 'Enviar', fields: [{ name: 'message', label: 'Qué debe corregir', type: 'textarea', req: true, full: true }, obs], onSubmit: send('review', { status: 'Corrección solicitada' }), done: 'Corrección solicitada', ...R }); },
      no: () => { m.close(); openForm({ title: 'Rechazar solicitud', submit: 'Rechazar', danger: true, fields: [{ name: 'message', label: 'Motivo que verá el aspirante', type: 'textarea', req: true, full: true }, obs], onSubmit: send('reject'), done: 'Solicitud rechazada', ...R }); },
      yes: async () => {
        const l = await lookups(), all = can('personnel') ? await api.get('/personnel') : []; m.close();
        openForm({ title: `Aprobar a ${a.ic_name}`, submit: 'Aprobar solicitud', fields: [{ name: 'rank_id', label: 'Rango', type: 'select', options: assignableRanks(l).reverse(), noopt: true }, { name: 'department', label: 'Departamento de origen', type: 'select', blank: 'Sin indicar', options: l.departments, value: a.department }, { name: 'badge', label: 'Placa', max: 16, mono: true, noopt: true }, { name: 'callsign', label: 'Callsign', max: 16, mono: true }, { name: 'personnel_id', label: 'O vincular a una ficha existente', type: 'select', blank: 'Crear ficha nueva', options: all.filter((p) => !p.user_id && p.manageable && p.status !== 'Baja').map((p) => ({ value: p.id, label: `[${p.badge}] ${p.name}` })), hint: 'Si eliges una ficha, se usan su placa y su rango.' }, { name: 'message', label: 'Mensaje al aspirante', type: 'textarea', full: true }, obs], onSubmit: send('approve'), done: 'Solicitud aprobada. La cuenta ya tiene acceso.', ...R });
      },
    });
  } });
}
