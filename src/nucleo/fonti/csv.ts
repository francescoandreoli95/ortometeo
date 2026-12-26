export function separatore(t: string): string {
  const r = t.split(/\r?\n/, 1)[0] ?? '';
  return [';', '\t', ','].map((s) => [s, r.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
}
export function leggiCSV(testo: string, sep = separatore(testo)): string[][] {
  const righe: string[][] = []; let riga: string[] = [], c = '', q = false;
  const t = testo.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const x = t[i]!;
    if (q) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; }
    else if (x === '"') q = true;
    else if (x === sep) { riga.push(c); c = ''; }
    else if (x === '\n' || x === '\r') { if (x === '\r' && t[i + 1] === '\n') i++; riga.push(c); c = ''; if (riga.some((v) => v !== '')) righe.push(riga); riga = []; }
    else c += x;
  }
  riga.push(c); if (riga.some((v) => v !== '')) righe.push(riga);
  return righe;
}
export function scriviCSV(righe: (string | number | null | undefined)[][]): string {
  return '\uFEFF' + righe.map((r) => r.map((v) => { const s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v; const m = /^[=+\-@]/.test(s) && !/^-?[\d,]+$/.test(s) ? "'" + s : s; return /[";\n]/.test(m) ? `"${m.replace(/"/g, '""')}"` : m; }).join(';')).join('\r\n');
}
/** Numero scritto all’italiana o all’inglese. Vuoto e testo danno null, mai zero. */
export function numero(s: string | undefined): number | null {
  if (s == null) return null;
  let t = s.trim().replace(/\s/g, ''); if (!t) return null;
  if (/,/.test(t) && /\./.test(t)) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else t = t.replace(',', '.');
  return /^-?\d*\.?\d+(e-?\d+)?$/i.test(t) ? Number(t) : null;
}
/** Data e ora in ora italiana, oppure con fuso esplicito. */
export function dataOra(s: string, istante: (a: number, m: number, g: number, o: number, min: number) => number): number | null {
  const t = s.trim();
  if (/^\d{10}$/.test(t)) return +t * 1000;
  if (/^\d{13}$/.test(t)) return +t;
  if (/T.*(Z|[+-]\d\d:?\d\d)$/.test(t)) { const v = Date.parse(t); return Number.isFinite(v) ? v : null; }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(t);
  if (m) return controlla(+m[1]!, +m[2]!, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[T ,]+(\d{1,2})[:.](\d{2})(?::\d{2})?)?$/.exec(t);
  if (m) return controlla(+m[3]!, +m[2]!, +m[1]!, +(m[4] ?? 0), +(m[5] ?? 0));
  return null;
  function controlla(a: number, me: number, g: number, o: number, mi: number) { return me < 1 || me > 12 || g < 1 || g > 31 || o > 23 || mi > 59 || g > new Date(Date.UTC(a, me, 0)).getUTCDate() ? null : istante(a, me, g, o, mi); }
}
