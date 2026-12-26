// Quanto conta ogni previsione nella media, e come le previsioni si agganciano a ciò che le stazioni misurano adesso. Statistica classica, niente di appreso.
// Prova del 26/12/2026 sul campo di Cannara, otto giorni, 24 ore in avanti, solo dati precedenti a ogni prova: errore medio 0,74 °C contro 1,07 della mediana di quattro modelli.
// Nella stessa prova togliere a ogni modello il suo scarto medio degli ultimi giorni PEGGIORAVA il risultato: per questo qui non si fa.
import type { IdModello, SerieModello, Taratura } from './tipi.ts';
import { MODELLI, valore } from './fonti/openmeteo.ts';
import { mediana } from './statistica.ts';
import { TARATURA, umiditaDa } from './analisi.ts';
import { GIORNO, ORA } from './tempo.ts';

/** Ore di confronto necessarie prima di fidarsi dell'errore misurato. */
export const ORE_MINIME = 24, ORE_CONFRONTO = 72;
/** In quante ore si dimezza circa due volte e mezzo l'aggancio alle misure attuali. */
export const TAU = 6;
const TETTO_FAMIGLIA = 0.45, PREMIO_FINE = 1.3;

/** Confronta ogni previsione con la temperatura misurata al campo nelle ultime 72 ore. Chi sbaglia meno pesa di più, nessuno viene escluso. */
export function tara(serie: SerieModello[], misure: Map<number, number>, ora: number, quota: number | null = null): Taratura {
  const voci: Taratura['voci'] = {}, e = new Map<IdModello, { mse: number; mae: number; n: number }>(); let ore = 0;
  for (const s of serie) { const dq = corrediQuota(s, quota); let q = 0, a = 0, n = 0; for (const [t, v] of misure) { if (t > ora || t < ora - (ORE_CONFRONTO + 1) * ORA) continue; const p = valore(s, 'temp', t); if (p == null) continue; const d = p - dq - v; q += d * d; a += Math.abs(d); n++; } if (n) e.set(s.modello, { mse: q / n, mae: a / n, n }); ore = Math.max(ore, n); }
  const premio = (m: IdModello) => (MODELLI[m].fine ? PREMIO_FINE : 1), tarati = serie.filter((s) => (e.get(s.modello)?.n ?? 0) >= ORE_MINIME), w = new Map<IdModello, number>();
  for (const s of tarati) w.set(s.modello, premio(s.modello) / (e.get(s.modello)!.mse + 0.25));
  const tipico = mediana([...w.values()]); for (const s of serie) if (!w.has(s.modello)) w.set(s.modello, tipico != null ? 0.8 * tipico : MODELLI[s.modello].base * premio(s.modello));
  // Modelli parenti sbagliano insieme: la loro voce totale ha un tetto.
  if (w.size >= 6) for (let i = 0; i < 20; i++) { let tot = 0; const f = new Map<string, number>(); for (const [m, x] of w) { tot += x; f.set(MODELLI[m].famiglia, (f.get(MODELLI[m].famiglia) ?? 0) + x); } for (const [m, x] of w) { const q = f.get(MODELLI[m].famiglia)! / tot; if (q > TETTO_FAMIGLIA) w.set(m, (x * TETTO_FAMIGLIA) / q); } }
  const media = [...w.values()].reduce((a, b) => a + b, 0) / (w.size || 1); for (const [m, x] of w) { const r = e.get(m); voci[m] = { breve: x / media, lungo: MODELLI[m].base, errore: r && r.n >= ORE_MINIME ? Math.round(r.mae * 100) / 100 : null, ore: r?.n ?? 0 }; }
  return { il: ora, ore, voci };
}
/** Peso di una serie in un istante: conta l'errore recente fino a un giorno, poi via via il valore di partenza. */
export function pesoA(s: SerieModello, t: number): number { const p = s.pesi; if (!p) return 1; const k = Math.max(0, Math.min(1, (t - p.ora - GIORNO) / (4 * GIORNO))); return p.breve + (p.lungo - p.breve) * k; }
export function interpola(s: SerieModello, k: 'temp' | 'rugiada', t: number): number | null { const t0 = Math.floor(t / ORA) * ORA, a = valore(s, k, t0); if (t === t0) return a; const b = valore(s, k, t0 + ORA); return a == null || b == null ? (a ?? b) : a + ((b - a) * (t - t0)) / ORA; }
/** Gradi da togliere perché la serie è stata calcolata a una quota diversa da quella del campo. */
const corrediQuota = (s: SerieModello, quota: number | null) => (quota == null || s.quota == null ? 0 : TARATURA.tipico * (s.quota - quota));

/** Una previsione scaricata da molte ore perde voce: dopo mezza giornata il peso cala di due terzi al giorno. */
const eta = (s: SerieModello, ora: number) => Math.max(0.05, Math.exp(-Math.max(0, (ora - s.scaricata) / ORA - 12) / 24));
/** Temperatura attesa adesso dalla sola media pesata delle previsioni, prima di guardare le stazioni. */
export function attesa(serie: SerieModello[], tar: Taratura, quota: number | null, ora: number): number | null { let a = 0, w = 0; for (const s of serie) { const v = interpola(s, 'temp', ora), p = (tar.voci[s.modello]?.breve ?? 1) * eta(s, ora); if (v != null) { a += (v - corrediQuota(s, quota)) * p; w += p; } } return w > 0 ? a / w : null; }

export interface MisureCampo {
  quota: number | null;
  /** Temperatura e punto di rugiada adesso, dalla media pesata delle stazioni. */
  adesso: { temp: number; rugiada: number | null } | null;
  /** Temperatura e pioggia misurate nelle ore già passate. */
  passate: Map<number, number>; pioggia: { t: number; mm: number }[];
}
/** Copia le serie con pesi, quota corretta, ore passate sostituite dalle misure e prossime ore agganciate alle misure attuali. Gli originali non cambiano. */
export function prepara(serie: SerieModello[], tar: Taratura | null, m: MisureCampo, ora: number): SerieModello[] {
  return serie.map((s) => {
    const temp = s.var.temp; if (!temp) return s; const T = temp.slice(), dq = corrediQuota(s, m.quota), i0 = (t: number) => Math.round((t - s.t0) / ORA), v = tar?.voci[s.modello], var2 = { ...s.var, temp: T };
    if (Math.abs(dq) >= 0.05) for (let i = 0; i < T.length; i++) if (T[i] != null) T[i] = T[i]! - dq;
    const td = s.var.rugiada?.slice() ?? null, base = { ...s, var: var2 };
    if (m.adesso) {
      const a = interpola(base, 'temp', ora), b = td ? interpola(s, 'rugiada', ora) : null, d = a == null ? 0 : m.adesso.temp - a, e = b == null || m.adesso.rugiada == null ? 0 : m.adesso.rugiada - b;
      for (let i = Math.max(0, i0(ora - 12 * ORA)); i < Math.min(s.n, i0(ora + 36 * ORA)); i++) { const f = Math.exp(-Math.max(0, Math.abs(s.t0 + i * ORA - ora) - ORA / 2) / (TAU * ORA)); if (T[i] != null) T[i] = T[i]! + d * f; if (td && td[i] != null) td[i] = td[i]! + e * f; }
    }
    for (const [t, x] of m.passate) { const i = i0(t); if (t <= ora && i >= 0 && i < s.n && T[i] != null) T[i] = x; }
    if (m.pioggia.length && s.var.pioggia) { const p = s.var.pioggia.slice(); for (const x of m.pioggia) { const i = i0(x.t); if (x.t <= ora && i >= 0 && i < s.n && p[i] != null) p[i] = x.mm; } var2.pioggia = p; }
    if (td) { var2.rugiada = td; const ur = s.var.ur ? s.var.ur.slice() : null; for (let i = 0; i < T.length; i++) { if (T[i] == null || td[i] == null) continue; if (td[i]! > T[i]!) td[i] = T[i]!; if (ur && (T[i] !== temp[i] || td[i] !== s.var.rugiada![i])) ur[i] = Math.round(umiditaDa(T[i]!, td[i]!)); } if (ur) var2.ur = ur; }
    return { ...base, ...(v ? { pesi: { breve: v.breve * eta(s, ora), lungo: v.lungo * eta(s, ora), ora } } : {}) };
  });
}
/** Percentuale di ogni previsione nella media di un istante. */
export function quote(serie: SerieModello[], t: number): Map<IdModello, number> { const w = serie.filter((s) => valore(s, 'temp', t) != null).map((s) => [s.modello, pesoA(s, t)] as const), tot = w.reduce((a, x) => a + x[1], 0) || 1; return new Map(w.map(([m, x]) => [m, x / tot])); }
