// Autorización. Se evalúa siempre en el servidor con el rango leído de la base de datos en cada petición.
import { forbidden } from './http.mjs';

export const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve'];
export const MODULES = {
  dashboard: 'Dashboard', personnel: 'Personal', fleet: 'Flota aérea', operations: 'Operaciones', flights: 'Horas de vuelo',
  certifications: 'Certificaciones', academy: 'Academia', discipline: 'Disciplina', documents: 'Documentación', announcements: 'Anuncios',
  calendar: 'Calendario', reports: 'Informes', audit: 'Auditoría', applications: 'Solicitudes', accounts: 'Cuentas',
  settings: 'Configuración', backups: 'Copias de seguridad', armament: 'Artillado', logbook: 'Novedades', gallery: 'Foro de fotos', sanctions: 'Canal de sanciones', suggestions: 'Sugerencias',
};

export const can = (user, module, action = 'view') => user.rank_id === 7 || Boolean(user.permissions?.[module]?.[action]);
export function must(user, module, action = 'view') { if (!can(user, module, action)) throw forbidden(); }

/** Solo se gestiona a rangos estrictamente inferiores. La cuenta fundadora es la única que gestiona también a otros Chief Air. Nadie se gestiona a sí mismo. */
export const canManage = (user, target) => target.id !== user.personnel_id && (user.is_founder || target.rank_id < user.rank_id);
export function mustManage(user, target) {
  if (target.id === user.personnel_id) throw forbidden('No puedes realizar esta operación sobre tu propia ficha.');
  if (!canManage(user, target)) throw forbidden('No puedes gestionar a un miembro de rango igual o superior al tuyo.');
}
export function mustAssignRank(user, rankId) {
  if (!(user.is_founder ? rankId <= 7 : rankId < user.rank_id)) throw forbidden('Solo puedes asignar rangos inferiores al tuyo.');
}
/** Nadie se certifica ni se evalúa a sí mismo (salvo la cuenta fundadora, que no tiene superior). */
export function mustNotBeSelf(user, personnelId, what) {
  if (personnelId === user.personnel_id && !user.is_founder) throw forbidden(`No puedes ${what} a ti mismo.`);
}
