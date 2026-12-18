// ZIP sin compresión (los adjuntos ya vienen comprimidos). Permite exportar todos los archivos sin servicios ni librerías externas.
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (b) => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function makeZip(entries) {
  const parts = [], dir = []; let off = 0, n = 0;
  for (const { name, data } of entries) {
    const nm = new TextEncoder().encode(name), c = crc(data), head = (sig, central) => { const b = new DataView(new ArrayBuffer(central ? 46 : 30)); let p = 0; const s = (v) => { b.setUint16(p, v, true); p += 2; }, l = (v) => { b.setUint32(p, v, true); p += 4; }; l(sig); if (central) s(20); s(20); s(0x800); s(0); s(0); s(33); l(c); l(data.length); l(data.length); s(nm.length); s(0); if (central) { s(0); s(0); s(0); l(0); l(off); } return new Uint8Array(b.buffer); };
    dir.push(head(0x02014b50, true), nm); parts.push(head(0x04034b50, false), nm, data); off += 30 + nm.length + data.length; n++;
  }
  const size = dir.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
/** Lee los ZIP generados por este mismo sistema. */
export function readZip(buf) {
  const v = new DataView(buf), out = []; let p = 0;
  while (p + 30 <= buf.byteLength && v.getUint32(p, true) === 0x04034b50) { if (v.getUint16(p + 8, true) !== 0) throw new Error('El ZIP está comprimido: usa el archivo original exportado por el sistema.'); const size = v.getUint32(p + 18, true), nl = v.getUint16(p + 26, true), xl = v.getUint16(p + 28, true), s = p + 30 + nl + xl; out.push({ name: new TextDecoder().decode(new Uint8Array(buf, p + 30, nl)), data: new Uint8Array(buf, s, size) }); p = s + size; }
  if (!out.length) throw new Error('El archivo no es un ZIP de adjuntos del ASB.');
  return out;
}
