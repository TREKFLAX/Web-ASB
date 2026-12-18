import { api } from './api.js';
/** Estado de la sesión en memoria. La interfaz solo oculta opciones: quien autoriza es siempre el servidor. */
export const S = { me: null, general: {}, sync: {}, rev: null, unread: 0, refresh: async () => {}, reboot: async () => {} };
export const can = (m, a = 'view') => S.me?.rank_id === 7 || Boolean(S.me?.permissions?.[m]?.[a]);
let cache = null;
export const lookups = async () => (cache ??= api.get('/lookups').catch((e) => { cache = null; throw e; }));
export const dropLookups = () => { cache = null; };
export const who = (p) => `[${p.badge}] ${p.name}`;
export const people = (l, f = () => true) => l.personnel.filter(f).map((p) => ({ value: p.id, label: who(p) }));
export const crafts = (l) => l.fleet.map((f) => ({ value: f.id, label: `${f.callsign} (${f.game_model})` }));
export const assignableRanks = (l) => l.ranks.filter((r) => (S.me.is_founder ? r.id <= 7 : r.id < S.me.rank_id)).map((r) => ({ value: r.id, label: r.name }));
export const manages = (p) => p.id !== S.me.personnel_id && (S.me.is_founder || p.rank_id < S.me.rank_id);
export const MISSIONS = ['Patrullaje', 'Persecución', 'Apoyo táctico', 'Reconocimiento', 'Búsqueda y rescate', 'Evacuación médica', 'Entrenamiento', 'Traslado', 'Otra'];
