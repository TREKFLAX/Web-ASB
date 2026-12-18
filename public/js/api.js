// Cliente de la API. El token CSRF vive solo en memoria; la sesión, en una cookie HttpOnly que este código no puede leer.
let csrf = '';
export const setCsrf = (t) => { csrf = t || ''; };
export class ApiError extends Error { constructor(status, data) { super(data.error || 'No se ha podido completar la operación.'); this.status = status; this.errors = data.errors || null; this.code = data.code; } }

let onExpired = () => {};
export const whenExpired = (fn) => { onExpired = fn; };

async function request(method, path, body, headers = {}) {
  let res;
  const raw = body instanceof Blob || body instanceof ArrayBuffer || body instanceof Uint8Array;
  try {
    res = await fetch(path.startsWith('/setup/') ? path : `/api${path}`, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: { ...(method !== 'GET' && csrf && { 'x-csrf-token': csrf }), ...(body !== undefined && { 'content-type': raw ? 'application/octet-stream' : 'application/json' }), ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
  } catch { throw new ApiError(0, { error: 'Sin conexión con el servidor. Comprueba tu red y vuelve a intentarlo.' }); }
  if (res.ok) return res;
  const data = await res.json().catch(() => ({ error: `El servidor ha respondido con un error (${res.status}).` }));
  if (res.status === 401 && data.code === 'session') onExpired();
  throw new ApiError(res.status, data);
}
const asJson = (p) => p.then((r) => r.json());
export const api = {
  get: (path) => asJson(request('GET', path)),
  post: (path, body = {}) => asJson(request('POST', path, body)),
  put: (path, body = {}) => asJson(request('PUT', path, body)),
  del: (path) => asJson(request('DELETE', path, {})),
  blob: (path) => request('GET', path).then((r) => r.blob()),
  send: (method, path, data, headers) => asJson(request(method, path, data, headers)),
  upload: (type, id, file) => asJson(request('POST', `/files/${type}/${id}`, file, { 'x-file-name': encodeURIComponent(file.name) })),
};
