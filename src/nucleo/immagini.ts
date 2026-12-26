/** Toglie dai JPEG i blocchi EXIF, XMP e IPTC (posizione GPS compresa) senza ricomprimere. */
export function togliMetadati(b: Uint8Array): Uint8Array {
  if (b[0] !== 0xff || b[1] !== 0xd8) return b;
  const pezzi: Uint8Array[] = [b.subarray(0, 2)]; let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const m = b[i + 1]!; if (m === 0xda) break;
    const n = (b[i + 2]! << 8) | b[i + 3]!; if (n < 2) break;
    if (m !== 0xe1 && m !== 0xed && m !== 0xfe) pezzi.push(b.subarray(i, i + 2 + n));
    i += 2 + n;
  }
  pezzi.push(b.subarray(i));
  const r = new Uint8Array(pezzi.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of pezzi) { r.set(p, o); o += p.length; } return r;
}
export function haMetadati(b: Uint8Array): boolean {
  let i = 2; while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) { if (b[i + 1] === 0xe1 || b[i + 1] === 0xed) return true; i += 2 + ((b[i + 2]! << 8) | b[i + 3]!); } return false;
}
