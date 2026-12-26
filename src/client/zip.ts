// ZIP minimo senza compressione (foto e JSON), leggibile da qualsiasi computer.
const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]!) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function creaZip(file: { nome: string; dati: Uint8Array }[]): Blob {
  const te = new TextEncoder(), pezzi: BlobPart[] = [], centro: Uint8Array[] = []; let o = 0;
  for (const f of file) {
    const n = te.encode(f.nome), c = crc(f.dati), l = new DataView(new ArrayBuffer(30)); l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x800, true); l.setUint16(12, 0x5a21, true); l.setUint32(14, c, true); l.setUint32(18, f.dati.length, true); l.setUint32(22, f.dati.length, true); l.setUint16(26, n.length, true);
    pezzi.push(l.buffer as ArrayBuffer, n as BlobPart, f.dati as BlobPart);
    const d = new DataView(new ArrayBuffer(46)); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 0x5a21, true); d.setUint32(16, c, true); d.setUint32(20, f.dati.length, true); d.setUint32(24, f.dati.length, true); d.setUint16(28, n.length, true); d.setUint32(42, o, true);
    const e = new Uint8Array(46 + n.length); e.set(new Uint8Array(d.buffer)); e.set(n, 46); centro.push(e); o += 30 + n.length + f.dati.length;
  }
  const dim = centro.reduce((s, x) => s + x.length, 0), f = new DataView(new ArrayBuffer(22)); f.setUint32(0, 0x06054b50, true); f.setUint16(8, file.length, true); f.setUint16(10, file.length, true); f.setUint32(12, dim, true); f.setUint32(16, o, true);
  return new Blob([...pezzi, ...(centro as BlobPart[]), f.buffer as ArrayBuffer], { type: 'application/zip' });
}
export function leggiZip(b: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), td = new TextDecoder(), r = new Map<string, Uint8Array>(); let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('Il file non è un archivio di OrtoMeteo');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true); if (n > 5000) throw new Error('Archivio troppo grande');
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Archivio danneggiato'); if (v.getUint16(p + 10, true) !== 0) throw new Error('Archivio ricompresso: usa il file originale esportato dall’app');
    const dim = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), nome = td.decode(b.subarray(p + 46, p + 46 + nl)), lo = v.getUint32(p + 42, true), da = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), d = b.subarray(da, da + dim);
    if (crc(d) !== v.getUint32(p + 16, true)) throw new Error(`File danneggiato nell’archivio: ${nome}`); r.set(nome, d); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return r;
}
