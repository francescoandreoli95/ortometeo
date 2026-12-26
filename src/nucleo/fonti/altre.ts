// Due previsioni gratuite e indipendenti da Open-Meteo. Formati e permessi verificati il 26/12/2026.
// MET Norway, Locationforecast 2.0 (la previsione di yr.no): CC BY 4.0, da citare, risposta da conservare fino alla scadenza indicata.
// DWD MOSMIX attraverso Bright Sky: dati CC BY 4.0, previsione per una stazione vicina, qui l'aeroporto di Perugia.
import type { SerieModello, Variabile } from '../tipi.ts';
import { ORA } from '../tempo.ts';
import { rugiadaDa, umiditaDa } from '../analisi.ts';

export const ORIGINE_NORVEGIA = 'https://api.met.no', ORIGINE_BRIGHTSKY = 'https://api.brightsky.dev';
export const urlNorvegia = (lat: number, lon: number, quota: number | null, origine = ORIGINE_NORVEGIA) => `${origine}/weatherapi/locationforecast/2.0/complete?lat=${+lat.toFixed(4)}&lon=${+lon.toFixed(4)}${quota == null ? '' : `&altitude=${Math.round(quota)}`}`;
export const urlMosmix = (lat: number, lon: number, ora: number, origine = ORIGINE_BRIGHTSKY) => `${origine}/weather?lat=${+lat.toFixed(2)}&lon=${+lon.toFixed(2)}&max_dist=40000&units=dwd&date=${new Date(ora - 36 * ORA).toISOString().slice(0, 13)}:00Z&last_date=${new Date(ora + 240 * ORA).toISOString().slice(0, 13)}:00Z`;

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const vuote = (k: Variabile[], n: number) => Object.fromEntries(k.map((v) => [v, Array<number | null>(n).fill(null)])) as Record<Variabile, (number | null)[]>;

export function leggiNorvegia(j: any, scaricata: number, quota: number | null, scade: number | null = null): SerieModello {
  const p: any[] = j?.properties?.timeseries; if (!Array.isArray(p) || p.length < 2) throw new Error('MET Norway: risposta senza previsioni');
  const passi = p.map((x) => ({ t: Date.parse(x.time), d: x.data })).filter((x) => x.t % ORA === 0 && num(x.d?.instant?.details?.air_temperature) != null); if (passi.length < 2) throw new Error('MET Norway: formato inatteso');
  const t0 = passi[0]!.t, n = Math.round((passi[passi.length - 1]!.t - t0) / ORA) + 1, v = vuote(['temp', 'ur', 'rugiada', 'pioggia', 'neve', 'nubi', 'vento', 'codice'], n);
  const CAMPI: [Variabile, string, number][] = [['temp', 'air_temperature', 1], ['ur', 'relative_humidity', 1], ['rugiada', 'dew_point_temperature', 1], ['nubi', 'cloud_area_fraction', 1], ['vento', 'wind_speed', 3.6]];
  for (let i = 0; i < passi.length; i++) {
    const a = passi[i]!, b = passi[i + 1], h = b ? Math.round((b.t - a.t) / ORA) : 0, i0 = Math.round((a.t - t0) / ORA), ia = a.d.instant.details;
    for (const [k, nome, f] of CAMPI) { const x = num(ia[nome]); if (x == null) continue; v[k][i0] = Math.round(x * f * 10) / 10; const y = b ? num(b.d.instant.details[nome]) : null; if (y != null && h > 1 && h <= 6) for (let q = 1; q < h; q++) v[k][i0 + q] = Math.round((x + ((y - x) * q) / h) * f * 10) / 10; }
    if (!b || h < 1 || h > 6) continue;
    // La pioggia è quella delle ore DOPO l'istante: qui, come in Open-Meteo, si scrive alla fine dell'ora.
    const s = h === 1 ? a.d.next_1_hours : (a.d.next_6_hours ?? a.d.next_1_hours), mm = num(s?.details?.precipitation_amount), sim = String(s?.summary?.symbol_code ?? '');
    for (let q = 1; q <= h; q++) { const i1 = i0 + q; if (mm != null) { v.pioggia[i1] = Math.round((mm / h) * 100) / 100; v.neve[i1] = /snow/.test(sim) ? Math.round((mm / h) * 70) / 100 : /sleet/.test(sim) ? Math.round((mm / h) * 30) / 100 : 0; } if (sim) v.codice[i1] = /thunder/.test(sim) ? 95 : /fog/.test(sim) ? 45 : 1; }
    // Fra due istanti lontani sei ore minima e massima andrebbero perse: il servizio le dà a parte.
    if (h === 6 && s) { const mx = num(s.details?.air_temperature_max), mn = num(s.details?.air_temperature_min), tr = [...v.temp.slice(i0, i0 + 6), num(b.d.instant.details.air_temperature)].filter((x): x is number => x != null); if (mx != null && mx > Math.max(...tr)) v.temp[i0 + 2] = mx; if (mn != null && mn < Math.min(...tr)) v.temp[i0 + 4] = mn; }
  }
  const em = Date.parse(j.properties?.meta?.updated_at ?? ''); return { modello: 'met_norway', emissione: Number.isFinite(em) ? em : null, scaricata, quota, t0, n, var: v, ...(scade ? { scade } : {}) };
}
export function leggiMosmix(j: any, scaricata: number): SerieModello {
  const p: any[] = j?.weather; if (!Array.isArray(p) || !p.length) throw new Error('MOSMIX: nessuna previsione vicina'); const righe = p.map((x) => ({ t: Date.parse(x.timestamp), x })).filter((r) => r.t % ORA === 0 && num(r.x.temperature) != null); if (righe.length < 12) throw new Error('MOSMIX: previsione troppo corta');
  const f = (j.sources ?? []).find((s: any) => s.id === righe[righe.length - 1]!.x.source_id) ?? j.sources?.[0], t0 = righe[0]!.t, n = Math.round((righe[righe.length - 1]!.t - t0) / ORA) + 1, v = vuote(['temp', 'ur', 'rugiada', 'pioggia', 'neve', 'nubi', 'vento', 'raffica', 'prob', 'codice'], n);
  for (const { t, x } of righe) {
    const i = Math.round((t - t0) / ORA), T = num(x.temperature)!, td = num(x.dew_point), ur = num(x.relative_humidity), mm = num(x.precipitation), c = String(x.condition ?? '');
    v.temp[i] = T; v.rugiada[i] = td ?? (ur == null ? null : Math.round(rugiadaDa(T, ur) * 10) / 10); v.ur[i] = ur ?? (td == null ? null : Math.round(umiditaDa(T, td))); v.pioggia[i] = mm; v.nubi[i] = num(x.cloud_cover); v.vento[i] = num(x.wind_speed); v.raffica[i] = num(x.wind_gust_speed); v.prob[i] = num(x.precipitation_probability);
    v.neve[i] = mm == null ? null : c === 'snow' ? Math.round(mm * 70) / 100 : c === 'sleet' ? Math.round(mm * 30) / 100 : 0; if (c) v.codice[i] = c === 'thunderstorm' ? 95 : c === 'fog' ? 45 : 1;
  }
  for (const k of Object.keys(v) as Variabile[]) if (!v[k].some((x) => x != null)) delete (v as any)[k];
  const nome = String(f?.station_name ?? '').toLowerCase().replace(/(^|[\s-])\S/g, (x) => x.toUpperCase());
  return { modello: 'dwd_mosmix', emissione: null, scaricata, quota: num(f?.height), t0, n, var: v, ...(nome ? { punto: nome } : {}) };
}
/** Queste fonti non danno le ore passate: si conservano quelle già scaricate, fino a quattro giorni, per poterne misurare l'errore. */
export function unisciPassato(vecchia: SerieModello | undefined, nuova: SerieModello): SerieModello {
  if (!vecchia || vecchia.t0 >= nuova.t0 || vecchia.punto !== nuova.punto) return nuova; const da = Math.max(vecchia.t0, nuova.t0 - 96 * ORA), k = Math.round((nuova.t0 - da) / ORA), i0 = Math.round((da - vecchia.t0) / ORA), v: SerieModello['var'] = {};
  for (const x of Object.keys(nuova.var) as Variabile[]) v[x] = [...Array.from({ length: k }, (_, i) => vecchia.var[x]?.[i0 + i] ?? null), ...nuova.var[x]!];
  return { ...nuova, t0: da, n: nuova.n + k, var: v };
}
