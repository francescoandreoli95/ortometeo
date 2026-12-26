// Temperatura, umidità e pioggia nel punto del campo da TUTTE le stazioni della zona: media pesata, con ogni lettura riportata alla quota del campo.
// Statistica classica (regressione e medie pesate). Pesi scelti il 26/12/2026 togliendo una stazione alla volta e ricostruendola dalle altre:
// 22 stazioni di pianura, 72 ore, errore medio 0,75 °C contro 0,87 della mediana di tre stazioni. La media semplice di tutte arrivava a 1,70.
import type { Osservazione, Stazione } from './tipi.ts';
import { distanzaKm } from './sole.ts';
import { ORA } from './tempo.ts';

/** Fino a dove si cercano stazioni, in km: letture attuali, storico per tarare i modelli, pioggia, letture del servizio. */
export const RAGGI = { attuali: 60, storico: 30, pioggia: 15, servizio: 30 } as const;
/** distanza: km a cui il peso scende a un quarto. dislivello: metri a cui scende al 61%. larga: km per stimare il gradiente. */
export const TARATURA = { distanza: 9, dislivello: 95, tipico: -0.0065, larga: 22 };
/** Sotto questa soglia le stazioni sono troppo lontane o troppo alte per dire com'è il tempo nel campo. */
export const VICINANZA_MINIMA = 0.15;

export interface LetturaZ { id: string; v: number; z: number; d: number; fiducia: number }
export interface Stima { v: number; gradiente: number; n: number; vicinanza: number; pesi: Map<string, number>; valori: Map<string, number> }
export function mediaPesata(v: readonly number[], w: readonly number[]): number | null { let s = 0, t = 0; for (let i = 0; i < v.length; i++) { s += v[i]! * w[i]!; t += w[i]!; } return t > 0 ? s / t : null; }
/** Quantile pesato con interpolazione. Con pesi uguali e p = 0,5 è la mediana. */
export function quantilePesato(v: readonly number[], w: readonly number[], p: number): number | null {
  if (!v.length) return null; const i = v.map((_, k) => k).sort((a, b) => v[a]! - v[b]!); let tot = 0; for (const x of w) tot += x; if (!(tot > 0)) return null;
  let c = 0, vp = v[i[0]!]!, cp = -Infinity;
  for (const k of i) { const q = (c + w[k]! / 2) / tot; if (q >= p) return cp === -Infinity || q === cp ? v[k]! : vp + ((v[k]! - vp) * (p - cp)) / (q - cp); c += w[k]!; vp = v[k]!; cp = q; }
  return vp;
}
export const medianaPesata = (v: readonly number[], w: readonly number[]) => quantilePesato(v, w, 0.5);
/** Peso per distanza e dislivello, da 0 a 1. */
export const vicinanza = (d: number, dz: number) => (1 / (1 + (d / TARATURA.distanza) ** 2) ** 2) * Math.exp(-((dz / TARATURA.dislivello) ** 2) / 2);
/** Le reti pubbliche sono curate; MeteoNetwork è fatta da appassionati: un po' meno peso. */
export const fiduciaRete = (rete: string) => (rete === 'mnw' ? 0.7 : 1);

/**
 * 1. Dalle stazioni a quote diverse ricava quanto cambia la temperatura salendo, in questo momento: di giorno cala, nelle notti serene in valle può aumentare.
 * 2. Riporta ogni lettura alla quota del campo.
 * 3. Media pesata: contano di più le stazioni vicine e a quota simile. Una lettura molto diversa dalle altre pesa meno.
 */
export function stima(l: LetturaZ[], z0: number): Stima | null {
  if (!l.length) return null; const T = TARATURA, r = l.filter((x) => Math.abs(x.z - z0) <= 700), g = r.map((x) => x.fiducia / (1 + (x.d / T.larga) ** 2)); let sw = 0, sz = 0, sv = 0, a = 0, b = 0;
  r.forEach((x, i) => { sw += g[i]!; sz += g[i]! * x.z; sv += g[i]! * x.v; }); const mz = sz / (sw || 1), mv = sv / (sw || 1); r.forEach((x, i) => { a += g[i]! * (x.z - mz) * (x.v - mv); b += g[i]! * (x.z - mz) ** 2; });
  const freno = 2160 * Math.max(1, sw), k = r.length < 4 ? T.tipico : Math.max(-0.012, Math.min(0.015, (a + freno * T.tipico) / (b + freno))); // il freno tiene il gradiente vicino a quello tipico quando i dati sono pochi
  const val = l.map((x) => x.v + k * (z0 - x.z)), base = l.map((x) => x.fiducia * vicinanza(x.d, x.z - z0)), somma = base.reduce((x, y) => x + y, 0); if (!(somma > 0)) return null;
  const med = medianaPesata(val, base)!, sc = Math.max(1, medianaPesata(val.map((v) => Math.abs(v - med)), base)! * 1.5), w = base.map((x, i) => x * Math.min(1, (2 * sc) / Math.max(1e-6, Math.abs(val[i]! - med)))), tot = w.reduce((x, y) => x + y, 0);
  const pesi = new Map<string, number>(), valori = new Map<string, number>(); l.forEach((x, i) => { pesi.set(x.id, w[i]! / tot); valori.set(x.id, val[i]!); });
  return { v: mediaPesata(val, w)!, gradiente: k, n: l.length, vicinanza: somma, pesi, valori };
}

/** Temperatura al campo ora per ora nelle ore passate: serve a pesare i modelli e a sostituire le ore già trascorse con ciò che è stato misurato. */
export function analisiOraria(stazioni: Stazione[], oss: Osservazione[], lat: number, lon: number, z0: number, da: number, a: number): Map<number, number> {
  const s = new Map(stazioni.filter((x) => x.quota != null).map((x) => [x.id, { z: x.quota!, d: distanzaKm(lat, lon, x.lat, x.lon), f: fiduciaRete(x.rete) }])), ore = new Map<number, Map<string, { v: number; sc: number }>>();
  for (const o of oss) {
    if (o.var !== 'temp' || o.q !== 'valida' || o.t < da - ORA / 2 || o.t > a) continue; const t = Math.round(o.t / ORA) * ORA, sc = Math.abs(o.t - t); if (sc > 16 * 60000 || t > a || !s.has(o.st)) continue;
    let m = ore.get(t); if (!m) ore.set(t, (m = new Map())); const v = m.get(o.st); if (!v || sc < v.sc) m.set(o.st, { v: o.v, sc });
  }
  const out = new Map<number, number>();
  for (const [t, m] of [...ore].sort((x, y) => x[0] - y[0])) { if (m.size < 3) continue; const r = stima([...m].map(([id, o]) => { const x = s.get(id)!; return { id, v: o.v, z: x.z, d: x.d, fiducia: x.f }; }), z0); if (r && r.vicinanza >= VICINANZA_MINIMA) out.set(t, r.v); }
  return out;
}

/** Pioggia al campo ora per ora: media di tutti i pluviometri vicini, pesata con la distanza. Le ore lette a metà non contano: mancante non è zero. */
export function pioggiaAlCampo(stazioni: Stazione[], oss: Osservazione[], lat: number, lon: number): { ore: { t: number; mm: number }[]; stazioni: string[] } {
  const s = new Map(stazioni.map((x) => [x.id, { d: distanzaKm(lat, lon, x.lat, x.lon), nome: x.nome, f: fiduciaRete(x.rete) }])), ore = new Map<number, { v: number[]; w: number[] }>(), nomi = new Map<string, number>();
  for (const o of oss) { if (o.var !== 'pioggia' || o.q !== 'valida' || (o.dur ?? 3600) < 3000) continue; const x = s.get(o.st); if (!x || x.d > RAGGI.pioggia) continue; let m = ore.get(o.t); if (!m) ore.set(o.t, (m = { v: [], w: [] })); m.v.push(o.v); m.w.push(x.f / (1 + (x.d / 5) ** 2) ** 1.5); nomi.set(x.nome, x.d); }
  return { ore: [...ore].sort((a, b) => a[0] - b[0]).map(([t, m]) => ({ t, mm: Math.round(mediaPesata(m.v, m.w)! * 100) / 100 })), stazioni: [...nomi].sort((a, b) => a[1] - b[1]).map((x) => x[0]) };
}

// Umidità: si confronta il punto di rugiada, che cambia poco da un posto all'altro, e poi si torna all'umidità relativa alla temperatura del campo.
const es = (t: number) => Math.exp((17.625 * t) / (243.04 + t));
export const rugiadaDa = (t: number, ur: number) => { const g = Math.log(Math.max(1, Math.min(100, ur)) / 100) + (17.625 * t) / (243.04 + t); return (243.04 * g) / (17.625 - g); };
export const umiditaDa = (t: number, td: number) => Math.max(1, Math.min(100, (100 * es(Math.min(td, t))) / es(t)));
