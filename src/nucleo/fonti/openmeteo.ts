import type { IdModello, SerieModello, Variabile } from '../tipi.ts';
import { ORA } from '../tempo.ts';

export interface InfoModello {
  nome: string; ente: string; griglia: string; giorni: number; meta: string; nota: string;
  /** Modelli della stessa famiglia sbagliano insieme: nella media il loro peso totale ha un tetto. */
  famiglia: 'icon' | 'arome' | 'ifs' | 'gfs' | 'ukmo' | 'gem' | 'jma' | 'cma' | 'mosmix';
  /** Celle di pochi km: vede meglio valli e colline. */
  fine: boolean;
  /** Peso di partenza e oltre il quarto giorno, quando gli errori recenti non dicono più nulla. Scelta dell'app. */
  base: number;
}
/** Solo modelli fisici, scelti uno per uno. Esclusi AIFS, AICON, AIGFS, WeatherNext e le selezioni automatiche (best match, seamless). */
export const MODELLI: Record<IdModello, InfoModello> = {
  italia_meteo_arpae_icon_2i: { nome: 'ICON-2I', ente: 'ItaliaMeteo / ARPAE', griglia: '2 km', giorni: 4, meta: 'italia_meteo_arpae_icon_2i', nota: 'Il più dettagliato sull’Italia, fino a 72 ore.', famiglia: 'icon', fine: true, base: 1 },
  meteofrance_arome_france: { nome: 'AROME', ente: 'Météo-France', griglia: '2,5 km', giorni: 3, meta: 'meteofrance_arome_france0025', nota: 'Dettagliato, fino a 48 ore.', famiglia: 'arome', fine: true, base: 1 },
  meteoswiss_icon_ch1: { nome: 'ICON-CH1', ente: 'MeteoSwiss', griglia: '1 km', giorni: 3, meta: 'meteoswiss_icon_ch1', nota: 'Il più fitto di tutti, fino a 33 ore.', famiglia: 'icon', fine: true, base: 1 },
  meteoswiss_icon_ch2: { nome: 'ICON-CH2', ente: 'MeteoSwiss', griglia: '2 km', giorni: 6, meta: 'meteoswiss_icon_ch2', nota: 'Dettagliato, fino a 5 giorni.', famiglia: 'icon', fine: true, base: 1 },
  knmi_harmonie_arome_europe: { nome: 'HARMONIE', ente: 'KNMI', griglia: '5,5 km', giorni: 3, meta: 'knmi_harmonie_arome_europe', nota: 'Modello olandese per l’Europa, fino a 60 ore.', famiglia: 'arome', fine: true, base: 0.9 },
  dmi_harmonie_arome_europe: { nome: 'HARMONIE DINI', ente: 'DMI', griglia: '2 km', giorni: 3, meta: 'dmi_harmonie_arome_europe', nota: 'Modello danese per l’Europa, fino a 60 ore.', famiglia: 'arome', fine: true, base: 0.9 },
  dwd_icon_eu: { nome: 'ICON-EU', ente: 'DWD', griglia: '7 km', giorni: 6, meta: 'dwd_icon_eu_native', nota: 'Modello tedesco per l’Europa, fino a 5 giorni.', famiglia: 'icon', fine: false, base: 1 },
  meteofrance_arpege_europe: { nome: 'ARPEGE', ente: 'Météo-France', griglia: '11 km', giorni: 5, meta: 'meteofrance_arpege_europe', nota: 'Modello francese per l’Europa, fino a 4 giorni.', famiglia: 'arome', fine: false, base: 0.9 },
  ecmwf_ifs: { nome: 'IFS', ente: 'ECMWF', griglia: '9 km', giorni: 15, meta: 'ecmwf_ifs', nota: 'Modello fisico europeo, fino a 15 giorni.', famiglia: 'ifs', fine: false, base: 1.6 },
  dwd_icon_global: { nome: 'ICON', ente: 'DWD', griglia: '11 km', giorni: 8, meta: 'dwd_icon', nota: 'Modello tedesco globale, fino a 7 giorni.', famiglia: 'icon', fine: false, base: 1 },
  ukmo_global_deterministic_10km: { nome: 'UKMO', ente: 'Met Office', griglia: '10 km', giorni: 8, meta: 'ukmo_global_deterministic_10km', nota: 'Modello britannico globale, fino a 7 giorni.', famiglia: 'ukmo', fine: false, base: 1.1 },
  cmc_gem_gdps: { nome: 'GEM', ente: 'ECCC Canada', griglia: '15 km', giorni: 11, meta: 'cmc_gem_gdps', nota: 'Modello canadese globale, fino a 10 giorni.', famiglia: 'gem', fine: false, base: 0.8 },
  ncep_gfs_global: { nome: 'GFS', ente: 'NOAA', griglia: '13–25 km', giorni: 15, meta: 'ncep_gfs013', nota: 'Modello globale statunitense, fino a 16 giorni.', famiglia: 'gfs', fine: false, base: 0.8 },
  jma_gsm: { nome: 'GSM', ente: 'JMA', griglia: '55 km', giorni: 11, meta: 'jma_gsm', nota: 'Modello giapponese globale, celle grandi: conta poco.', famiglia: 'jma', fine: false, base: 0.5 },
  cma_grapes_global: { nome: 'GRAPES', ente: 'CMA', griglia: '15 km', giorni: 6, meta: 'cma_grapes_global', nota: 'Modello cinese globale, fino a 5 giorni.', famiglia: 'cma', fine: false, base: 0.4 },
  met_norway: { nome: 'Locationforecast', ente: 'MET Norway', griglia: 'punto', giorni: 10, meta: '', nota: 'La previsione dell’istituto norvegese, la stessa del sito yr.no.', famiglia: 'ifs', fine: false, base: 1 },
  dwd_mosmix: { nome: 'MOSMIX', ente: 'DWD, tramite Bright Sky', griglia: 'punto', giorni: 10, meta: '', nota: 'Previsione tedesca corretta con la statistica di una stazione vicina.', famiglia: 'mosmix', fine: false, base: 1 },
};
export const ID_MODELLI = Object.keys(MODELLI) as IdModello[];
/** Quelli che si leggono da Open-Meteo: gli altri due hanno un lettore proprio. */
export const ID_OPENMETEO = ID_MODELLI.filter((m) => MODELLI[m].meta);
/** Il servizio che manda gli avvisi ne usa cinque, per restare nei limiti di calcolo gratuiti. Il norvegese non passa da Open-Meteo: resta anche se quella quota è esaurita. */
export const ID_SERVIZIO: IdModello[] = ['italia_meteo_arpae_icon_2i', 'meteofrance_arome_france', 'dwd_icon_eu', 'ecmwf_ifs', 'met_norway'];

const NOMI: Record<Variabile, string> = {
  temp: 'temperature_2m', ur: 'relative_humidity_2m', rugiada: 'dew_point_2m', pioggia: 'precipitation', neve: 'snowfall', nubi: 'cloud_cover',
  vento: 'wind_speed_10m', raffica: 'wind_gusts_10m', rad: 'shortwave_radiation', et0: 'et0_fao_evapotranspiration',
  tsuolo: 'soil_temperature_0cm', usuolo: 'soil_moisture_0_to_1cm', prob: 'precipitation_probability', codice: 'weather_code',
};
/** Il suolo si chiede solo a tre modelli che lo hanno, la probabilità solo all’insieme fisico IFS. JMA non dà raffiche e radiazione. Verificato il 26/12/2026. */
const SUOLO: IdModello[] = ['italia_meteo_arpae_icon_2i', 'ecmwf_ifs', 'dwd_icon_eu'];
const ALTRE: Partial<Record<IdModello, Variabile[]>> = { met_norway: ['temp', 'ur', 'rugiada', 'pioggia', 'neve', 'nubi', 'vento', 'codice'], dwd_mosmix: ['temp', 'ur', 'rugiada', 'pioggia', 'neve', 'nubi', 'vento', 'raffica', 'prob', 'codice'] };
export function variabili(m: IdModello): Variabile[] {
  return ALTRE[m] ?? (Object.keys(NOMI) as Variabile[]).filter((v) => !((v === 'tsuolo' || v === 'usuolo') && !SUOLO.includes(m)) && !(v === 'prob' && m !== 'ecmwf_ifs') && !(m === 'jma_gsm' && (v === 'raffica' || v === 'rad' || v === 'et0')));
}

export const ORIGINE_METEO = 'https://api.open-meteo.com';
export const ORIGINE_CORSE = 'https://previous-runs-api.open-meteo.com';

export function urlPrevisione(m: IdModello, lat: number, lon: number, quota: number | null, passati = 7, origine = ORIGINE_METEO, giorni = MODELLI[m].giorni, altri = 3): string {
  const p = new URLSearchParams({
    latitude: String(lat), longitude: String(lon), hourly: variabili(m).map((v) => NOMI[v]).join(','), models: m,
    forecast_days: String(giorni), past_days: String(m === 'ecmwf_ifs' ? passati : altri), timeformat: 'unixtime', timezone: 'GMT', wind_speed_unit: 'kmh',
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
/** Un orario più vecchio di tre giorni è un file non più aggiornato, non una corsa vera (visto per GEM il 26/12/2026): vale come «non noto». */
export function leggiEmissione(j: any, ora: number): number | null {
  const t = j?.last_run_initialisation_time;
  return typeof t === 'number' && t > 1e9 && ora - t * 1000 < 72 * ORA ? t * 1000 : null;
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
