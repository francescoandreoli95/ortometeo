import type { IdModello, SerieModello, Variabile } from '../tipi.ts';
import { ORA } from '../tempo.ts';

export interface InfoModello { nome: string; ente: string; griglia: string; giorni: number; meta: string; nota: string }
/** Solo modelli fisici, scelti uno per uno. Esclusi AIFS, AICON, AIGFS, WeatherNext e le selezioni automatiche (best match, seamless). */
export const MODELLI: Record<IdModello, InfoModello> = {
  italia_meteo_arpae_icon_2i: { nome: 'ICON-2I', ente: 'ItaliaMeteo / ARPAE', griglia: '2 km', giorni: 4, meta: 'italia_meteo_arpae_icon_2i', nota: 'Il più dettagliato sull’Italia, fino a 72 ore.' },
  ecmwf_ifs: { nome: 'IFS', ente: 'ECMWF', griglia: '9 km', giorni: 15, meta: 'ecmwf_ifs', nota: 'Modello fisico europeo, fino a 15 giorni.' },
  dwd_icon_eu: { nome: 'ICON-EU', ente: 'DWD', griglia: '7 km', giorni: 6, meta: 'dwd_icon_eu_native', nota: 'Modello tedesco per l’Europa, fino a 5 giorni.' },
  ncep_gfs_global: { nome: 'GFS', ente: 'NOAA', griglia: '13–25 km', giorni: 15, meta: 'ncep_gfs013', nota: 'Modello globale statunitense, fino a 16 giorni.' },
};
export const ID_MODELLI = Object.keys(MODELLI) as IdModello[];

const NOMI: Record<Variabile, string> = {
  temp: 'temperature_2m', ur: 'relative_humidity_2m', rugiada: 'dew_point_2m', pioggia: 'precipitation', neve: 'snowfall', nubi: 'cloud_cover',
  vento: 'wind_speed_10m', raffica: 'wind_gusts_10m', rad: 'shortwave_radiation', et0: 'et0_fao_evapotranspiration',
  tsuolo: 'soil_temperature_0cm', usuolo: 'soil_moisture_0_to_1cm', prob: 'precipitation_probability', codice: 'weather_code',
};
/** GFS non fornisce il suolo a queste profondità. La probabilità si prende solo dall’insieme fisico IFS. Verificato il 26/12/2026. */
export function variabili(m: IdModello): Variabile[] {
  return (Object.keys(NOMI) as Variabile[]).filter((v) => !(m === 'ncep_gfs_global' && (v === 'tsuolo' || v === 'usuolo')) && !(v === 'prob' && m !== 'ecmwf_ifs'));
}

export const ORIGINE_METEO = 'https://api.open-meteo.com';
export const ORIGINE_CORSE = 'https://previous-runs-api.open-meteo.com';

export function urlPrevisione(m: IdModello, lat: number, lon: number, quota: number | null, passati = 7, origine = ORIGINE_METEO, giorni = MODELLI[m].giorni): string {
  const p = new URLSearchParams({
    latitude: String(lat), longitude: String(lon), hourly: variabili(m).map((v) => NOMI[v]).join(','), models: m,
    forecast_days: String(giorni), past_days: String(m === 'ecmwf_ifs' ? passati : 1), timeformat: 'unixtime', timezone: 'GMT', wind_speed_unit: 'kmh',
  });
  if (quota != null) p.set('elevation', String(quota));
  return `${origine}/v1/forecast?${p}`;
}
export const urlMeta = (m: IdModello, origine = ORIGINE_METEO) => `${origine}/data/${MODELLI[m].meta}/static/meta.json`;
export const urlQuota = (punti: { lat: number; lon: number }[], origine = ORIGINE_METEO) =>
  `${origine}/v1/elevation?latitude=${punti.map((p) => p.lat).join(',')}&longitude=${punti.map((p) => p.lon).join(',')}`;

/** Peso stimato di una richiesta nelle quote Open-Meteo (oltre 10 variabili o 14 giorni conta di più). */
export function peso(nVar: number, giorni: number): number { return Math.max(1, nVar / 10) * Math.max(1, giorni / 14); }

export function leggiPrevisione(j: any, m: IdModello, scaricata: number, emissione: number | null): SerieModello {
  const h = j?.hourly;
  if (!h || !Array.isArray(h.time) || !h.time.length) throw new Error(j?.reason ? `Open-Meteo: ${j.reason}` : 'Open-Meteo: risposta senza dati orari');
  const tempi: number[] = h.time;
  if (typeof tempi[0] !== 'number') throw new Error('Open-Meteo: orari in formato inatteso');
  for (let i = 1; i < tempi.length; i++) if (tempi[i]! - tempi[i - 1]! !== 3600) throw new Error('Open-Meteo: serie oraria non continua');
  const s: SerieModello = { modello: m, emissione, scaricata, quota: typeof j.elevation === 'number' ? j.elevation : null, t0: tempi[0]! * 1000, n: tempi.length, var: {} };
  for (const v of variabili(m)) {
    const a = h[NOMI[v]] ?? h[`${NOMI[v]}_${m}`];
    if (Array.isArray(a) && a.some((x: unknown) => typeof x === 'number')) s.var[v] = a.map((x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null));
  }
  if (!s.var.temp) throw new Error(`Open-Meteo: ${MODELLI[m].nome} senza temperatura per questo punto`);
  // Taglia la coda vuota: le ore oltre l’orizzonte del modello non esistono.
  let fine = s.n;
  while (fine > 0 && s.var.temp[fine - 1] == null) fine--;
  if (fine < s.n) { s.n = fine; for (const k of Object.keys(s.var) as Variabile[]) s.var[k] = s.var[k]!.slice(0, fine); }
  return s;
}
export function leggiEmissione(j: any): number | null {
  const t = j?.last_run_initialisation_time;
  return typeof t === 'number' && t > 1e9 ? t * 1000 : null;
}
export const valore = (s: SerieModello, v: Variabile, t: number): number | null => {
  const i = Math.round((t - s.t0) / ORA);
  return i >= 0 && i < s.n ? (s.var[v]?.[i] ?? null) : null;
};

/** Previsioni archiviate com’erano state emesse 1, 2 o 3 giorni prima dell’ora di validità. */
export function urlCorsePrecedenti(m: IdModello, lat: number, lon: number, quota: number | null, passati = 92, origine = ORIGINE_CORSE): string {
  const p = new URLSearchParams({ latitude: String(lat), longitude: String(lon), hourly: [1, 2, 3].map((d) => `temperature_2m_previous_day${d}`).join(','), models: m, past_days: String(passati), forecast_days: '1', timeformat: 'unixtime', timezone: 'GMT' });
  if (quota != null) p.set('elevation', String(quota));
  return `${origine}/v1/forecast?${p}`;
}
export function leggiCorsePrecedenti(j: any, m: IdModello): { t0: number; giorni: Record<1 | 2 | 3, (number | null)[]> } {
  const h = j?.hourly;
  if (!h?.time?.length) throw new Error('Open-Meteo: archivio delle corse senza dati');
  const r: any = { t0: h.time[0] * 1000, giorni: {} };
  for (const d of [1, 2, 3]) r.giorni[d] = h[`temperature_2m_previous_day${d}`] ?? h[`temperature_2m_previous_day${d}_${m}`] ?? [];
  return r;
}
