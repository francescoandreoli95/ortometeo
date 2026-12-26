// Dati SINTETICI, usati solo nelle prove e nell'anteprima dichiarata come tale.
import type { Gruppo, IdModello, Impostazioni, SerieModello, Variabile, Zona } from '../src/nucleo/tipi.ts';
import { IMPOSTAZIONI } from '../src/nucleo/tipi.ts';
import { dataISO, daData, ORA, parti, piuGiorni } from '../src/nucleo/tempo.ts';
import { ID_MODELLI, MODELLI, variabili } from '../src/nucleo/fonti/openmeteo.ts';

export interface Scenario { min: number | ((g: number) => number); max: number | ((g: number) => number); nubi?: number | ((t: number) => number); neve?: (t: number) => number; ur?: number; vento?: number; raffica?: number | ((t: number) => number); pioggia?: (t: number) => number; prob?: number | ((t: number) => number); codice?: (t: number) => number; et0Giorno?: number; rugiada?: number }
const val = (x: number | ((g: number) => number), g: number) => (typeof x === 'number' ? x : x(g));
/** Un tipo di tempo per giorno a partire da oggi: s sereno, p poco nuvoloso, n nuvoloso, c coperto, r pioggia, v rovesci, t temporale, w neve, f nebbia. */
export function vario(ora: number, giorni: string): Partial<Scenario> {
  const o = dataISO(ora), k = (t: number) => giorni[Math.max(0, Math.round((daData(dataISO(t), 12) - daData(o, 12)) / (24 * ORA))) % giorni.length]!, h = (t: number) => parti(t).ora, bagna = (t: number) => { const x = k(t), y = h(t); return x === 'r' ? y >= 6 && y <= 21 : x === 'v' ? y >= 14 && y <= 17 : x === 't' ? y >= 15 && y <= 18 : false; };
  return { nubi: (t) => ({ s: 6, p: 36, n: 68, c: 96, r: 98, v: 55, t: 82, w: 98, f: 90 })[k(t)] ?? 20, pioggia: (t) => (bagna(t) ? (k(t) === 't' ? 9 : k(t) === 'r' ? 1.1 : 1.6) : 0), prob: (t) => ({ s: 0, p: 5, n: 15, c: 25, r: 85, v: 55, t: 80, w: 80, f: 5 })[k(t)] ?? 0, neve: (t) => (k(t) === 'w' && h(t) >= 5 && h(t) <= 20 ? 0.8 : 0), codice: (t) => (k(t) === 't' && bagna(t) ? 95 : k(t) === 'f' && (h(t) < 11 || h(t) > 17) ? 45 : 1) };
}
/** Andamento giornaliero semplice: minima alle 7, massima alle 15 (ora locale). */
export function serieFinta(modello: IdModello, ora: number, sc: Scenario, giorni = 15, scaricata = ora - ORA): SerieModello {
  const oggi = dataISO(ora), t0 = Math.floor(daData(piuGiorni(oggi, -7)) / ORA) * ORA, n = (7 + giorni) * 24;
  const v: Partial<Record<Variabile, (number | null)[]>> = {}; for (const k of variabili(modello)) v[k] = [];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * ORA, p = parti(t), g = Math.round((daData(dataISO(t), 12) - daData(oggi, 12)) / (24 * ORA));
    const prima = p.ora < 7, ga = p.ora > 15 ? g + 1 : g, mn = val(sc.min, ga), mx = val(sc.max, prima ? g - 1 : g);
    const h = p.ora, temp = h >= 7 && h <= 15 ? mn + (mx - mn) * Math.sin(((h - 7) / 8) * (Math.PI / 2)) : mn + (mx - mn) * ((1 + Math.cos((((h - 15 + 24) % 24) / 16) * Math.PI)) / 2);
    const luce = h >= 7 && h <= 19 ? Math.sin(((h - 7) / 12) * Math.PI) : 0;
    const m: Partial<Record<Variabile, number>> = { temp: Math.round(temp * 10) / 10, ur: sc.ur ?? 80, rugiada: sc.rugiada ?? mn - 2, pioggia: sc.pioggia?.(t) ?? 0, neve: sc.neve?.(t) ?? 0, nubi: typeof sc.nubi === 'function' ? sc.nubi(t) : (sc.nubi ?? 20), vento: sc.vento ?? 4, raffica: typeof sc.raffica === 'function' ? sc.raffica(t) : (sc.raffica ?? 12), rad: Math.round(luce * 800), et0: (sc.et0Giorno ?? 1) * luce / 7.6, tsuolo: temp, usuolo: 0.25, prob: typeof sc.prob === 'function' ? sc.prob(t) : (sc.prob ?? 0), codice: sc.codice?.(t) ?? 1 };
    for (const k of variabili(modello)) v[k]!.push(m[k] ?? null);
  }
  return { modello, emissione: ora - 6 * ORA, scaricata, quota: 195, t0, n, var: v };
}
export const zona = (p: Partial<Zona> = {}): Zona => ({ id: 'orto', nome: 'Orto', tipo: 'orto', lat: 42.9945, lon: 12.5822, quota: 195, precisione: null, confermata: true, giacitura: 'pianura', avvallamento: 'no', oreSole: null, solePomeriggio: 'ns', riparoVento: 'ns', riparoPioggia: 'no', vicinoMuro: 'ns', copertura: 'nessuna', suolo: 'ns', drenaggio: 'ns', pacciamatura: 'ns', superficie: null, tnt: 'ns', reteOmbra: 'ns', ricovero: 'ns', irrigazione: 'ns', portata: null, efficienza: null, aggiornato: 0, ...p });
export const gruppo = (p: Partial<Gruppo> = {}): Gruppo => ({ id: 'g1', specie: 'pomodoro', nome: '', varieta: '', quantita: 6, zonaId: 'orto', fase: 'adulta', contenitore: 'terra', vasoDiametro: null, vasoSpostabile: 'ns', substrato: '', dataMessa: null, superficie: null, sensibilita: 'normale', soglie: {}, protezione: { stato: 'nessuna', dal: null }, archiviato: false, aggiornato: 0, ...p });
export const imp = (p: Partial<Impostazioni> = {}): Impostazioni => ({ ...structuredClone(IMPOSTAZIONI), ...p });
export const MODELLI4: IdModello[] = ['italia_meteo_arpae_icon_2i', 'ecmwf_ifs', 'dwd_icon_eu', 'ncep_gfs_global'];
export const quattro = (ora: number, sc: Scenario | Scenario[]) => MODELLI4.map((m, i) => serieFinta(m, ora, Array.isArray(sc) ? sc[i % sc.length]! : sc, m.startsWith('italia') ? 3 : m === 'dwd_icon_eu' ? 5 : 15));
/** Stazioni inventate attorno al campo: nome, coordinate vere di stazioni MeteoHub (così la quota si trova nell'elenco), quota, rete. */
export const STAZIONI: [string, number, number, number, string][] = [['Bevagna', 42.94403, 12.63867, 205, 'dpcn-umbria'], ['Bastia Umbra', 43.06102, 12.54195, 197, 'dpcn-umbria'], ['Foligno', 42.94992, 12.69172, 222, 'dpcn-umbria'], ['La Bolsella', 43.04444, 12.65833, 696, 'dpcn-umbria'], ['Armenzano', 43.06806, 12.69861, 725, 'dpcn-umbria'], ['Petrignano', 43.10277, 12.53751, 210, 'dpcn-umbria'], ['Marsciano', 42.91649, 12.33732, 167, 'dpcn-umbria'], ['Nocera Umbra', 43.11333, 12.785, 504, 'dpcn-umbria'], ['mbr006', 42.98, 12.32, 220, 'mnw'], ['Colfiorito', 43.0347, 13.156, 746, 'dpcn-marche']];
export const tante = (ora: number, sc: Scenario | Scenario[]) => ID_MODELLI.map((m, i) => { const s = serieFinta(m, ora, Array.isArray(sc) ? sc[i % sc.length]! : sc, MODELLI[m].giorni); return { ...s, quota: 192, ...(m === 'dwd_mosmix' ? { punto: 'Perugia' } : {}) }; });
