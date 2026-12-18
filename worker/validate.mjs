// Validación de entrada. Cada campo devuelve su valor normalizado o lanza un mensaje.
import { bad } from './http.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const empty = (v) => v === undefined || v === null || v === '';
const field = (fn, { req = false, def = null } = {}) => (v) => {
  if (typeof v === 'string') v = v.trim();
  if (empty(v)) { if (req) throw 'Este campo es obligatorio.'; return def; }
  return fn(v);
};
export const isUuid = (s) => UUID.test(s ?? '');
const realDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

export const t = {
  text: (max = 200, o = {}) => field((v) => {
    if (typeof v !== 'string') throw 'Debe ser texto.';
    if (v.length > max) throw `Máximo ${max} caracteres.`;
    if (o.min && v.length < o.min) throw `Mínimo ${o.min} caracteres.`;
    return v;
  }, { def: '', ...o }),
  match: (re, msg, o = {}) => field((v) => { v = o.map ? o.map(String(v)) : String(v); if (!re.test(v)) throw msg; return v; }, o),
  oneOf: (list, o = {}) => field((v) => { if (!list.includes(v)) throw 'Opción no válida.'; return v; }, o),
  int: (min, max, o = {}) => field((v) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw `Debe ser un número entero entre ${min} y ${max}.`; return n; }, o),
  num: (min, max, o = {}) => field((v) => { const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) throw `Debe ser un número entre ${min} y ${max}.`; return n; }, o),
  bool: () => (v) => v === true || v === 'true' || v === 'on',
  date: (o = {}) => field((v) => { if (!realDate(v)) throw 'Fecha no válida.'; return v; }, o),
  time: (o = {}) => field((v) => { if (!/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(v)) throw 'Hora no válida.'; return v.slice(0, 5); }, o),
  datetime: (o = {}) => field((v) => { const d = new Date(v); if (Number.isNaN(+d)) throw 'Fecha y hora no válidas.'; return d.toISOString(); }, o),
  uuid: (o = {}) => field((v) => { if (!isUuid(v)) throw 'Selección no válida.'; return v; }, o),
  uuids: (max = 60) => (v) => {
    if (empty(v)) return [];
    if (!Array.isArray(v) || v.length > max || !v.every(isUuid)) throw 'Selección no válida.';
    return [...new Set(v)];
  },
};
export const common = {
  callsign: (o) => t.match(/^[A-Z0-9-]{1,16}$/, 'Usa solo letras, números y guiones (máx. 16).', { map: (s) => s.toUpperCase(), ...o }),
  username: () => t.match(/^[a-z0-9._-]{3,32}$/, 'Entre 3 y 32 caracteres: letras sin acento, números, punto o guion.', { req: true, map: (s) => s.toLowerCase() }),
  email: () => t.match(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Correo no válido.', { map: (s) => s.toLowerCase() }),
  discord: (o) => t.match(/^[0-9]{17,20}$/, 'El Discord ID son entre 17 y 20 dígitos.', o),
  steam: (o) => t.match(/^[0-9a-f]{15,17}$/, 'Steam Hex no válido (ejemplo: 110000112345678).', { map: (s) => s.toLowerCase().replace(/^steam:/, ''), ...o }),
  version: () => t.int(1, 2 ** 31 - 1, { req: true }),
};

/** Comprueba que el departamento está en la lista configurada. */
export const deptField = (list, o = {}) => t.oneOf(list, o);
export function parse(body, schema) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Petición no válida.');
  const out = {}, errors = {};
  for (const [k, fn] of Object.entries(schema)) {
    try { out[k] = fn(body[k]); } catch (e) { if (typeof e !== 'string') throw e; errors[k] = e; }
  }
  if (Object.keys(errors).length) throw bad('Revisa los campos marcados.', errors);
  return out;
}
