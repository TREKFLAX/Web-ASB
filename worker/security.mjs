import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const N = 2 ** 15, r = 8, p = 1, KEY = 32, maxmem = 64 * 1024 * 1024;

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');

export function safeEqual(a, b) {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
}

/** scrypt con salt individual de 16 bytes. Formato: scrypt$N$r$p$salt$hash */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, KEY, { N, r, p, maxmem });
  return ['scrypt', N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
}

const DUMMY = `scrypt?${N}?${r}?${p}?${Buffer.alloc(16).toString('base64')}?${Buffer.alloc(KEY).toString('base64')}`;

/** Si no hay hash (usuario inexistente) se calcula igualmente, para no revelar por tiempo si la cuenta existe. */
export async function verifyPassword(password, stored) {
  const [alg, n, rr, pp, salt, hash] = (stored || DUMMY).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(String(password).normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +rr, p: +pp, maxmem });
  return timingSafeEqual(key, expected) && Boolean(stored);
}

const COMMON = ['password', 'contrasena', 'contraseña', '123456', 'qwerty', 'gtahub', 'airsupport'];
export function passwordProblem(pw, username = '') {
  if (typeof pw !== 'string' || pw.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (pw.length > 128) return 'La contraseña no puede superar los 128 caracteres.';
  if (!/[a-zñáéíóú]/.test(pw) || !/[A-ZÑÁÉÍÓÚ]/.test(pw) || !/\d/.test(pw)) return 'Incluye al menos una mayúscula, una minúscula y un número.';
  const low = pw.toLowerCase();
  if (username && low.includes(username.toLowerCase())) return 'La contraseña no puede contener el nombre de usuario.';
  if (COMMON.some((c) => low.startsWith(c) && pw.length < 12)) return 'La contraseña es demasiado previsible.';
  return null;
}

export function temporaryPassword() {
  const sets = ['ABCDEFGHJKMNPQRSTUVWXYZ', 'abcdefghjkmnpqrstuvwxyz', '23456789'];
  const all = sets.join('');
  const chars = [...sets.map((s) => s[randomInt(s.length)]), ...Array.from({ length: 11 }, () => all[randomInt(all.length)])];
  for (let i = chars.length - 1; i > 0; i--) { const j = randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}
