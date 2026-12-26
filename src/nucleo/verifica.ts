// Verifica delle previsioni contro misure. Nessun dato successivo all'emissione entra nella previsione confrontata.
import type { Correzione, SerieModello } from './tipi.ts';
import { valore } from './fonti/openmeteo.ts';
import { dataISO, GIORNO, ORA, piuGiorni } from './tempo.ts';
import { mediaPesata } from './analisi.ts';
import { pesoA } from './pesatura.ts';
import { sole } from './sole.ts';
import { arrotonda, mediana, media, numeri } from './statistica.ts';

export interface Coppia { data: string; prev: number; oss: number }
/** Minima o massima 0–24 (UTC+1, come i dati regionali) dalle corse emesse N giorni prima. */
export function estremiGiornalieri(t0: number, orarie: (number | null)[], quale: 'min' | 'max'): Map<string, number> {
  const per = new Map<string, number[]>();
  orarie.forEach((v, i) => { if (v == null) return; const d = new Date(t0 + i * ORA + ORA).toISOString().slice(0, 10); const a = per.get(d); if (a) a.push(v); else per.set(d, [v]); });
  const r = new Map<string, number>(); for (const [d, a] of per) if (a.length >= 23) r.set(d, quale === 'min' ? Math.min(...a) : Math.max(...a));
  return r;
}
export function accoppia(prev: Map<string, number>, oss: { data: string; v: number }[]): Coppia[] {
  return oss.filter((o) => prev.has(o.data)).map((o) => ({ data: o.data, prev: prev.get(o.data)!, oss: o.v }));
}
export interface Esito { confronti: number; prove: number; dal: string; al: string; scarto: number; erroreSenza: number; erroreCon: number; mancateSenza: number; mancateCon: number; falsiSenza: number; falsiCon: number; gelate: number; applicabile: boolean; motivo: string }
/** Scarto mediano sul 70% più vecchio, prova sul 30% più recente tenuto da parte. */
export function valutaCorrezione(coppie: Coppia[], minimo = 30, soglia = 0, periodo: 'notte' | 'giorno' = 'notte'): Esito | null {
  const c = [...new Map(coppie.map((x) => [x.data, x])).values()].sort((a, b) => (a.data < b.data ? -1 : 1));
  if (!c.length) return null;
  const n = Math.max(1, Math.floor(c.length * 0.7)), stima = c.slice(0, n), prova = c.length > n ? c.slice(n) : c;
  const scarto = mediana(stima.map((x) => x.oss - x.prev))!;
  const mae = (k: number) => media(prova.map((x) => Math.abs(x.oss - (x.prev + k))))!;
  const conta = (k: number, f: (p: number, o: number) => boolean) => prova.filter((x) => f(x.prev + k, x.oss)).length;
  const manc = (k: number) => conta(k, (p, o) => o <= soglia && p > soglia), falsi = (k: number) => conta(k, (p, o) => o > soglia && p <= soglia);
  const r: Esito = { confronti: c.length, prove: prova.length, dal: c[0]!.data, al: c[c.length - 1]!.data, scarto: arrotonda(scarto, 1), erroreSenza: arrotonda(mae(0), 2), erroreCon: arrotonda(mae(scarto), 2), mancateSenza: manc(0), mancateCon: manc(scarto), falsiSenza: falsi(0), falsiCon: falsi(scarto), gelate: prova.filter((x) => x.oss <= soglia).length, applicabile: false, motivo: '' };
  if (c.length < minimo) r.motivo = `Servono almeno ${minimo} giorni di confronto: ora sono ${c.length}.`;
  else if (r.erroreCon >= r.erroreSenza) r.motivo = 'La correzione non riduce l’errore sulle date di prova: resta la previsione originale.';
  else if (periodo === 'notte' && r.mancateCon > r.mancateSenza) r.motivo = 'La correzione farebbe perdere più gelate: resta la previsione originale.';
  else { r.applicabile = true; r.motivo = `Errore medio da ${String(r.erroreSenza).replace('.', ',')} a ${String(r.erroreCon).replace('.', ',')} °C sulle date di prova, senza gelate mancate in più.`; }
  return r;
}
export function comeCorrezione(e: Esito, zonaId: string, periodo: 'notte' | 'giorno', riferimento: string, locale: boolean, consentita: boolean): Correzione {
  const applicata = e.applicabile && consentita;
  return { zonaId, periodo, riferimento, localeVerificata: locale, scarto: e.scarto, confronti: e.confronti, dal: e.dal, al: e.al, erroreSenza: e.erroreSenza, erroreCon: e.erroreCon, gelateMancateSenza: e.mancateSenza, gelateMancateCon: e.mancateCon, falsiSenza: e.falsiSenza, falsiCon: e.falsiCon, applicata, motivo: applicata || !e.applicabile ? e.motivo : 'È una stazione esterna: descrive quel punto, non il tuo giardino. Non viene applicata.' };
}

/** Previsione come emessa, da confrontare in futuro con la misura della zona. */
export interface Emessa { chiave: string; punto: string; data: string; periodo: 'notte' | 'giorno'; anticipoG: number; emissione: number | null; registrata: number; valida: number; mediana: number; min: number; max: number; modelli: Record<string, number> }
export function emissioni(serie: SerieModello[], lat: number, lon: number, punto: string, ora: number, giorni = 3): Emessa[] {
  const out: Emessa[] = [], oggi = dataISO(ora);
  for (let i = 0; i <= giorni; i++) for (const periodo of ['notte', 'giorno'] as const) {
    const data = piuGiorni(oggi, i), s = sole(lat, lon, data), da = periodo === 'notte' ? s.tramonto : s.alba, a = periodo === 'notte' ? sole(lat, lon, piuGiorni(data, 1)).alba + ORA : s.tramonto;
    if (da <= ora) continue; // si archivia solo prima che l'evento cominci
    const modelli: Record<string, number> = {}; const v: number[] = [], w: number[] = [];
    for (const x of serie) {
      const o: (number | null)[] = []; for (let t = Math.ceil(da / ORA) * ORA; t <= a; t += ORA) o.push(valore(x, 'temp', t));
      const b = numeri(o); if (b.length < o.length) continue;
      const e = periodo === 'notte' ? Math.min(...b) : Math.max(...b); modelli[x.modello] = e; v.push(e); w.push(pesoA(x, (da + a) / 2));
    }
    if (!v.length) continue;
    const em = numeri(serie.map((x) => x.emissione));
    out.push({ chiave: `${punto}|${data}|${periodo}|${i}`, punto, data, periodo, anticipoG: i, emissione: em.length ? Math.max(...em) : null, registrata: ora, valida: da, mediana: arrotonda(serie.some((x) => x.pesi) ? mediaPesata(v, w)! : mediana(v)!), min: Math.min(...v), max: Math.max(...v), modelli });
  }
  return out;
}
/** Confronta le previsioni archiviate con le letture di una sonda della zona. Vale solo se la notte è coperta quasi per intero. */
export function coppieDaSonda(em: Emessa[], letture: { t: number; v: number }[], lat: number, lon: number, periodo: 'notte' | 'giorno', anticipoG: number): Coppia[] {
  const l = [...letture].sort((a, b) => a.t - b.t);
  return em.filter((e) => e.periodo === periodo && e.anticipoG === anticipoG).flatMap((e) => {
    const s = sole(lat, lon, e.data), da = periodo === 'notte' ? s.tramonto : s.alba, a = periodo === 'notte' ? sole(lat, lon, piuGiorni(e.data, 1)).alba + ORA : s.tramonto;
    const x = l.filter((o) => o.t >= da && o.t <= a); if (x.length < 6) return [];
    let vuoto = Math.max(x[0]!.t - da, a - x[x.length - 1]!.t); for (let i = 1; i < x.length; i++) vuoto = Math.max(vuoto, x[i]!.t - x[i - 1]!.t);
    if (vuoto > 2 * ORA) return [];
    const v = x.map((o) => o.v); return [{ data: e.data, prev: e.mediana, oss: periodo === 'notte' ? Math.min(...v) : Math.max(...v) }];
  });
}
export { GIORNO };
