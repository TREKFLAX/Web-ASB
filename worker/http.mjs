export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
export const bad = (msg, errors) => new HttpError(400, msg, errors ? { errors } : {});
export const forbidden = (msg = 'Tu rango no tiene autorización para esta operación.') => new HttpError(403, msg);
export const notFound = (msg = 'No se ha encontrado el registro.') => new HttpError(404, msg);
export const conflict = (msg) => new HttpError(409, msg);
export const stale = () => new HttpError(409, 'Otra persona ha modificado este registro mientras lo editabas. Se han cargado los datos actuales: revisa y vuelve a guardar.', { code: 'stale' });

const BASE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' };
export function json(data, status = 200, headers = {}) {
  const h = new Headers({ ...BASE, 'content-type': 'application/json; charset=utf-8' });
  for (const [k, v] of Object.entries(headers)) h.append(k, v);
  return new Response(JSON.stringify(data), { status, headers: h });
}

const UNIQUE = {
  'users.username': 'Ese nombre de usuario ya está en uso.', 'users.email': 'Ese correo ya está registrado.', 'users.personnel_id': 'Ese miembro ya tiene una cuenta vinculada.',
  'profiles.discord_id': 'Ese Discord ID ya está registrado.', 'profiles.steam_hex': 'Ese Steam Hex ya está registrado.', 'personnel.badge': 'Esa placa ya está asignada.', 'personnel.callsign': 'Ese callsign ya está asignado a otro miembro.',
  'fleet.callsign': 'Ya existe una aeronave con ese callsign.', 'certifications.code': 'Ya existe una certificación con ese código.', 'academy_courses.code': 'Ya existe un curso con ese código.', 'documents.code': 'Ya existe un documento con ese código.',
  'personnel_certifications.personnel_id': ['certification_id', 'El miembro ya tiene esa certificación.'], 'academy_records.course_id': 'El alumno ya está matriculado en ese curso.', 'armament_authorizations.active': ['document_id', 'Ya hay una autorización de artillado en vigor.'],
};
const CHECKS = { tripulacion_distinta: 'El piloto y el copiloto deben ser personas distintas.', horario_distinto: 'La hora de llegada debe ser distinta de la de salida.' };
/** Traduce los errores de SQLite a mensajes comprensibles. */
export function toHttpError(e, method) {
  if (e instanceof HttpError) return e;
  const msg = String(e?.message ?? ''), unique = msg.match(/UNIQUE constraint failed: (\w+)\.(\w+)/);
  if (unique) {
    const u = UNIQUE[`${unique[1]}.${unique[2]}`]; if (!u) return conflict('Ya existe un registro con esos datos.');
    const [field, text] = Array.isArray(u) ? u : [unique[2], u];
    return new HttpError(409, text, { errors: { [field]: text } });
  }
  if (/FOREIGN KEY constraint failed/.test(msg)) return conflict(method === 'DELETE' ? 'No se puede eliminar: hay registros vinculados. Cambia su estado para conservar el historial.' : 'Uno de los elementos seleccionados ya no existe.');
  const check = msg.match(/CHECK constraint failed: (\w+)/); if (check) return bad(CHECKS[check[1]] ?? 'Los datos no cumplen las reglas del registro.');
  const own = msg.match(/^(La cuenta fundadora|La ficha de la cuenta|El registro de auditoría)[^:]*/); if (own) return conflict(own[0]);
  return null;
}
