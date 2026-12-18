/** Dos almacenes independientes: "files" para los adjuntos y "backups" para las copias. */
export function store(context, name) {
  const o = context.env.ASB_FILES.get(context.env.ASB_FILES.idFromName(name), { locationHint: 'weur' });
  return {
    set: (key, data) => o.put(key, data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)),
    get: (key) => o.get(key), delete: (key) => o.delete(key), list: () => o.list(),
  };
}
