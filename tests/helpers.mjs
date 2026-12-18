// Entorno de pruebas: compila el mismo código que se despliega y lo ejecuta en workerd, el motor real de Cloudflare Workers,
// con Durable Objects y SQLite. Cada archivo de pruebas parte de una base de datos vacía.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SECRET = 'secreto-de-pruebas-0123456789abcdef';
export const PASS = 'Rotor-Alto-2026';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const freePort = () => new Promise((ok) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });
let ipn = 1;

export async function startEnv() {
  const out = mkdtempSync(join(tmpdir(), 'asb-cf-')), port = await freePort(), ORIGIN = `http://localhost:${port}`;
  const child = spawn(process.execPath, [join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '-c', join(ROOT, 'tests/wrangler.test.jsonc'), '--port', String(port), '--persist-to', out, '--var', `ASB_SETUP_SECRET:${SECRET}`, '--show-interactive-dev-session=false'],
    { env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  let log = ''; for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; });
  for (let i = 0; ; i++) { try { if ((await fetch(`${ORIGIN}/api/status`)).ok) break; } catch { /* arrancando */ } if (i > 120 || child.exitCode !== null) throw new Error(`wrangler dev no ha arrancado:\n${log}`); await new Promise((r) => setTimeout(r, 500)); }
  const kill = async () => { const gone = new Promise((r) => child.once('exit', r)); if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGTERM'); await gone; };
  const internal = async (path, body) => { const r = await fetch(`${ORIGIN}/__test/${path}`, { method: 'POST', body: JSON.stringify(body) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
  const rows = async (sql, params = []) => (await internal('sql', { sql, params })).rows;
  const db = { rows, query: rows, one: async (s, p) => (await rows(s, p))[0] ?? null };

  /** Cliente que se comporta como un navegador independiente: cookie, token CSRF e IP propios. */
  class Client {
    constructor() { this.ip = `10.0.${ipn >> 8}.${ipn++ & 255}`; this.cookie = ''; this.csrf = ''; }
    async raw(method, path, body, headers = {}) {
      const h = { origin: ORIGIN, ...(this.cookie && { cookie: this.cookie }), ...(this.csrf && { 'x-csrf-token': this.csrf }), ...headers };
      for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
      let payload;
      if (body !== undefined && method !== 'GET') { const bin = body instanceof Uint8Array; payload = bin ? body : JSON.stringify(body); h['content-type'] ??= bin ? 'application/octet-stream' : 'application/json'; }
      const res = await fetch(ORIGIN + (path.startsWith('/setup/') ? path : `/api${path}`), { method, headers: { ...h, 'x-test-ip': this.ip }, body: payload });
      const sc = res.headers.get('set-cookie');
      if (sc) this.cookie = /Max-Age=0/.test(sc) ? '' : sc.split(';')[0];
      return res;
    }
    async call(method, path, body, headers) {
      const res = await this.raw(method, path, body, headers);
      const data = await res.json();
      return { status: res.status, data, res };
    }
    async ok(method, path, body, headers) {
      const r = await this.call(method, path, body, headers);
      if (r.status !== 200) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
      return r.data;
    }
    async fails(status, method, path, body, headers) {
      const r = await this.call(method, path, body, headers);
      if (r.status !== status) throw new Error(`${method} ${path}: se esperaba ${status} y devolvió ${r.status} ${JSON.stringify(r.data)}`);
      return r.data;
    }
    async login(username, password = PASS, remember = false) {
      this.csrf = ''; this.cookie = '';
      const r = await this.call('POST', '/auth/login', { username, password, remember });
      if (r.status === 200) this.csrf = (await this.ok('GET', '/auth/me')).user.csrf_token;
      return r;
    }
  }
  return { Client, withDb: (fn) => fn(db), setEnv: (v) => internal('env', v), runDaily: () => internal('daily', {}), stop: async () => { await kill(); rmSync(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } };
}

export const applicant = (n, extra = {}) => ({
  department: 'Parks', username: `aspirante${n}`, email: `a${n}@ejemplo.es`, password: PASS, password2: PASS, ic_name: `Aspirante Número ${n}`,
  discord_id: String(100000000000000000n + BigInt(n)), steam_hex: `11000010000000${n % 10}`.slice(0, 13) + String(n).padStart(2, '0'),
  reason: 'Quiero formar parte del Air Support Bureau como piloto.', rules: true, ...extra,
});

/** Crea ficha + cuenta activa con contraseña definitiva y devuelve su cliente con la sesión iniciada. */
export async function member(env, chief, { badge, name, rank_id, username }) {
  const p = await chief.ok('POST', '/personnel', { badge, name, callsign: '', rank_id, status: 'Activo', joined_at: '2026-01-10', base_hours: 0, notes: '' });
  const a = await chief.ok('POST', '/accounts', { username, personnel_id: p.id });
  const c = new env.Client();
  await c.login(username, a.temporary_password);
  await c.ok('POST', '/auth/password', { current: a.temporary_password, password: PASS, password2: PASS });
  return Object.assign(c, { personnelId: p.id, accountId: a.id });
}
export const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
export const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
