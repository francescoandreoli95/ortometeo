// Quota e forma del terreno nel punto del campo: GPS incrociato con il modello altimetrico TINITALY 1.1 (INGV, celle di 10 m, CC BY 4.0).
export type Forma = 'pianura' | 'fondovalle' | 'conca' | 'pendio' | 'dosso';
export interface Terreno {
  lat: number; lon: number; il: number; quota: number; fonte: 'TINITALY' | 'Copernicus'; quotaModello: number;
  forma: Forma; pendenza: number; esposizione: number | null;
  /** Metri sopra (+) o sotto (−) la media dei dintorni, entro 300 m e 1 km. */
  rel300: number; rel1000: number;
  gps: { quota: number; errore: number; usato: boolean; scarto: number } | null;
}
export const NOME_FORMA: Record<Forma, string> = { pianura: 'Pianura', fondovalle: 'Fondovalle', conca: 'Conca', pendio: 'Pendio', dosso: 'Dosso' };
export const COSA_FORMA: Record<Forma, string> = { pianura: 'Quota simile a tutto ciò che la circonda.', fondovalle: 'Di notte l’aria fredda scende dai versanti e si ferma qui.', conca: 'Più bassa dei dintorni: di notte l’aria fredda ristagna.', pendio: 'Di notte l’aria fredda scivola verso il basso.', dosso: 'Più alto dei dintorni: di notte resta un po’ più mite.' };
export const avvallato = (f: Forma) => f === 'conca' || f === 'fondovalle';
const VENTI = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ovest', 'ovest', 'nord-ovest'];
export const puntoCardinale = (g: number) => VENTI[Math.round(g / 45) % 8]!;

/** WGS84 → UTM fuso 32 (EPSG:32632), usato dal modello TINITALY in tutta Italia. */
export function utm32(lat: number, lon: number): [number, number] {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), p = (lat * Math.PI) / 180, l = ((lon - 9) * Math.PI) / 180, s = Math.sin(p), c = Math.cos(p), t = Math.tan(p) ** 2, ep = e2 / (1 - e2), C = ep * c * c, A = l * c, N = a / Math.sqrt(1 - e2 * s * s);
  const M = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * p - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * p) + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * p) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * p));
  return [500000 + k0 * N * (A + ((1 - t + C) * A ** 3) / 6 + ((5 - 18 * t + t * t + 72 * C - 58 * ep) * A ** 5) / 120), k0 * (M + N * Math.tan(p) * (A ** 2 / 2 + ((5 - t + 9 * C + 4 * C * C) * A ** 4) / 24 + ((61 - 58 * t + t * t + 600 * C - 330 * ep) * A ** 6) / 720))];
}

/** Griglia di quote: la prima riga è la più a nord. E e N sono gli angoli in alto a sinistra, in metri. */
export interface Griglia { W: number; H: number; passo: number; E: number; N: number; z: ArrayLike<number> }
/** Solo il necessario di TIFF: numeri a 32 bit in virgola mobile, non compressi, a riquadri o a strisce. È il formato del server INGV, visto il 26/12/2026. */
export function leggiTiff(b: ArrayBuffer): { W: number; H: number; z: Float32Array } {
  const v = new DataView(b), ord = v.byteLength > 8 ? v.getUint16(0) : 0; if (ord !== 0x4949 && ord !== 0x4d4d) throw new Error('Altimetria: risposta in formato inatteso');
  const le = ord === 0x4949, ifd = v.getUint32(4, le), n = v.getUint16(ifd, le), g = new Map<number, number[]>();
  for (let i = 0; i < n; i++) { const o = ifd + 2 + i * 12, tipo = v.getUint16(o + 2, le), c = v.getUint32(o + 4, le); if (tipo !== 3 && tipo !== 4) continue; const w = tipo === 3 ? 2 : 4, p = c * w <= 4 ? o + 8 : v.getUint32(o + 8, le); g.set(v.getUint16(o, le), Array.from({ length: c }, (_, k) => (tipo === 3 ? v.getUint16(p + k * 2, le) : v.getUint32(p + k * 4, le)))); }
  const W = g.get(256)?.[0] ?? 0, H = g.get(257)?.[0] ?? 0, tw = g.get(322)?.[0] ?? W, th = g.get(323)?.[0] ?? g.get(278)?.[0] ?? H, off = g.get(324) ?? g.get(273);
  if (!W || !H || !off || (g.get(259)?.[0] ?? 1) !== 1 || g.get(258)?.[0] !== 32 || g.get(339)?.[0] !== 3) throw new Error('Altimetria: tipo di immagine non previsto');
  const z = new Float32Array(W * H).fill(NaN), per = Math.ceil(W / tw);
  off.forEach((o, k) => { const cx = (k % per) * tw, cy = Math.floor(k / per) * th; for (let y = 0; y < th && cy + y < H; y++) for (let x = 0; x < tw && cx + x < W; x++) { const q = v.getFloat32(o + (y * tw + x) * 4, le); if (q > -100 && q < 5000) z[(cy + y) * W + cx + x] = q; } });
  return { W, H, z };
}
export function analizza(g: Griglia, E: number, N: number): Pick<Terreno, 'forma' | 'pendenza' | 'esposizione' | 'rel300' | 'rel1000' | 'quotaModello'> {
  const punti = (r: number) => { const o: { dx: number; dy: number; z: number }[] = [], cx = (E - g.E) / g.passo - 0.5, cy = (g.N - N) / g.passo - 0.5, k = Math.ceil(r / g.passo) + 1; for (let y = Math.max(0, Math.floor(cy) - k); y <= Math.min(g.H - 1, Math.ceil(cy) + k); y++) for (let x = Math.max(0, Math.floor(cx) - k); x <= Math.min(g.W - 1, Math.ceil(cx) + k); x++) { const dx = (x - cx) * g.passo, dy = (cy - y) * g.passo, z = g.z[y * g.W + x]!; if (dx * dx + dy * dy <= r * r && Number.isFinite(z)) o.push({ dx, dy, z }); } return o; };
  const media = (p: { z: number }[]) => p.reduce((s, x) => s + x.z, 0) / p.length;
  // Piano ai minimi quadrati attorno al punto: il valore al centro è la quota, l'inclinazione dà pendenza ed esposizione. Attenua il rumore del modello.
  const vic = punti(Math.max(25, g.passo * 1.5)), larghi = punti(Math.max(80, g.passo * 1.6)); if (vic.length < 3 || larghi.length < 4) throw new Error('Altimetria: nessuna quota in questo punto');
  const piano = (p: typeof vic) => { let sx = 0, sy = 0, sz = 0, xx = 0, yy = 0, xy = 0, xz = 0, yz = 0; for (const q of p) { sx += q.dx; sy += q.dy; sz += q.z; } const n = p.length; sx /= n; sy /= n; sz /= n; for (const q of p) { const a = q.dx - sx, b = q.dy - sy, c = q.z - sz; xx += a * a; yy += b * b; xy += a * b; xz += a * c; yz += b * c; } const D = xx * yy - xy * xy || 1, gx = (xz * yy - yz * xy) / D, gy = (yz * xx - xz * xy) / D; return { q: sz - gx * sx - gy * sy, gx, gy }; };
  const q = piano(vic).q, l = piano(larghi), pend = (Math.atan(Math.hypot(l.gx, l.gy)) * 180) / Math.PI, r1 = punti(1000), z1 = r1.map((x) => x.z).sort((a, b) => a - b), rel300 = q - media(punti(Math.max(300, g.passo * 1.6))), rel1000 = q - media(r1), escursione = z1[Math.floor(z1.length * 0.95)]! - z1[Math.floor(z1.length * 0.05)]!, sotto = z1.filter((x) => x < q).length / z1.length;
  const forma: Forma = escursione < 30 ? (rel300 <= -2.5 ? 'conca' : 'pianura') : sotto <= 0.25 && pend < 5 ? 'fondovalle' : rel300 >= 6 && sotto >= 0.8 ? 'dosso' : pend < 3 && rel300 <= -4 ? 'conca' : 'pendio';
  const d1 = (x: number) => Math.round(x * 10) / 10; return { quotaModello: d1(q), forma, pendenza: d1(pend), esposizione: pend >= 2 ? Math.round(((Math.atan2(-l.gx, -l.gy) * 180) / Math.PI + 360) % 360) : null, rel300: d1(rel300), rel1000: d1(rel1000) };
}
/** Scarto quadratico medio dichiarato da INGV per TINITALY: sotto 3,5 m. */
const ERRORE: Record<Terreno['fonte'], number> = { TINITALY: 3.5, Copernicus: 6 };
/** In Umbria l'ellissoide usato dal GPS sta circa 48 m sopra il livello del mare: alcuni telefoni danno una quota, altri l'altra. */
const GEOIDE = 48;
/** Incrocia la quota del GPS con quella del modello: media pesata con gli errori dichiarati, solo se le due sono compatibili. */
export function incrocia(modello: number, fonte: Terreno['fonte'], alt: number | null | undefined, errore: number | null | undefined): { quota: number; gps: Terreno['gps'] } {
  if (alt == null || !Number.isFinite(alt)) return { quota: Math.round(modello), gps: null };
  const e = Math.max(4, errore ?? 15), v = Math.abs(alt - modello) <= Math.abs(alt - GEOIDE - modello) ? alt : alt - GEOIDE, sc = v - modello, m = ERRORE[fonte], usato = e <= 25 && Math.abs(sc) <= Math.max(12, 2.5 * Math.hypot(e, m)), w = usato ? 1 / e ** 2 / (1 / e ** 2 + 1 / m ** 2) : 0;
  return { quota: Math.round(modello + sc * w), gps: { quota: Math.round(v), errore: Math.round(e), usato, scarto: Math.round(sc) } };
}

export const ORIGINE_TINITALY = 'https://tinitaly.pi.ingv.it';
export const FINESTRA = { E: 1500, N: 1600 } as const;
/** Riquadro di 3 × 3,2 km attorno al punto ARROTONDATO a circa 1 km: il server non vede dov'è il campo, che si cerca poi dentro il riquadro, sul telefono. */
export function urlAltimetria(lat: number, lon: number, origine = ORIGINE_TINITALY): { url: string; E: number; N: number } {
  const [e, n] = utm32(Math.round(lat * 100) / 100, Math.round(lon * 100) / 100), E = Math.round(e / 10) * 10 - FINESTRA.E, S = Math.round(n / 10) * 10 - FINESTRA.N, N = S + 2 * FINESTRA.N;
  return { url: `${origine}/TINItaly_1_1/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=TINItaly_1_1__tinitaly_dem&subset=E(${E},${E + 2 * FINESTRA.E})&subset=N(${S},${N})&format=image/tiff`, E, N };
}
/** Riserva: 100 quote a 90 m dal modello Copernicus, attraverso Open-Meteo. */
export function puntiRiserva(lat: number, lon: number): { punti: { lat: number; lon: number }[]; passo: number } {
  const a = Math.round(lat * 100) / 100, o = Math.round(lon * 100) / 100, passo = 250, dl = passo / 111200, dn = passo / (111200 * Math.cos((a * Math.PI) / 180)), punti: { lat: number; lon: number }[] = []; for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) punti.push({ lat: +(a + (4.5 - y) * dl).toFixed(5), lon: +(o + (x - 4.5) * dn).toFixed(5) }); return { punti, passo };
}

export interface Fissaggio { lat: number; lon: number; errore: number; quota: number | null; erroreQuota: number | null }
/** Più letture del GPS in pochi secondi: media pesata con la precisione dichiarata, senza quelle molto peggiori della migliore. */
export function mediaGps(l: Fissaggio[]): Fissaggio | null {
  if (!l.length) return null; const m = Math.min(...l.map((x) => x.errore)), b = l.filter((x) => x.errore <= Math.max(5, m * 2)); let w = 0, a = 0, o = 0; for (const x of b) { const p = 1 / Math.max(1, x.errore) ** 2; w += p; a += x.lat * p; o += x.lon * p; }
  const q = b.filter((x) => x.quota != null); let wq = 0, z = 0; for (const x of q) { const p = 1 / Math.max(2, x.erroreQuota ?? 15) ** 2; wq += p; z += x.quota! * p; }
  return { lat: +(a / w).toFixed(5), lon: +(o / w).toFixed(5), errore: Math.round(m), quota: q.length ? Math.round((z / wq) * 10) / 10 : null, erroreQuota: q.length ? Math.min(...q.map((x) => x.erroreQuota ?? 15)) : null };
}
