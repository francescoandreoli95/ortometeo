import { GIORNO } from './tempo.ts';
const R = Math.PI / 180;

/** Alba e tramonto (algoritmo NOAA, sole a −0,833°). Errore atteso entro pochi minuti, rilievi esclusi. */
export function sole(lat: number, lon: number, dataIso: string): { alba: number; tramonto: number } {
  const [a, m, g] = dataIso.split('-').map(Number);
  const base = Date.UTC(a!, m! - 1, g!);
  const calcola = (segno: 1 | -1) => {
    let frazione = 0.5 - lon / 360 + segno * 0.25;
    for (let i = 0; i < 3; i++) {
      const jd = (base + frazione * GIORNO) / GIORNO + 2440587.5;
      const T = (jd - 2451545) / 36525;
      const L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360;
      const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
      const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
      const C = Math.sin(M * R) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * R) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * R) * 0.000289;
      const om = 125.04 - 1934.136 * T;
      const lam = L0 + C - 0.00569 - 0.00478 * Math.sin(om * R);
      const eps = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(om * R);
      const dec = Math.asin(Math.sin(eps * R) * Math.sin(lam * R)) / R;
      const y = Math.tan((eps / 2) * R) ** 2;
      const eqt = (4 / R) * (y * Math.sin(2 * L0 * R) - 2 * e * Math.sin(M * R) + 4 * e * y * Math.sin(M * R) * Math.cos(2 * L0 * R) - 0.5 * y * y * Math.sin(4 * L0 * R) - 1.25 * e * e * Math.sin(2 * M * R));
      const cosH = (Math.cos(90.833 * R) - Math.sin(lat * R) * Math.sin(dec * R)) / (Math.cos(lat * R) * Math.cos(dec * R));
      const H = Math.acos(Math.max(-1, Math.min(1, cosH))) / R;
      frazione = (720 - 4 * lon - eqt + segno * 4 * H) / 1440;
    }
    return base + frazione * GIORNO;
  };
  return { alba: calcola(-1), tramonto: calcola(1) };
}

export function distanzaKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const h = Math.sin(((lat2 - lat1) * R) / 2) ** 2 + Math.cos(lat1 * R) * Math.cos(lat2 * R) * Math.sin(((lon2 - lon1) * R) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
