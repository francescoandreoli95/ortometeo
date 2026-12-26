// Open Data Umbria (Servizio Idrografico, CC BY 4.0). Risorse verificate il 26/12/2026.
import { leggiCSV, numero } from './csv.ts';
import { distanzaKm } from '../sole.ts';

export const ORIGINE_UMBRIA = 'https://dati.regione.umbria.it';
export const RISORSE = {
  stazioni: '4080d1ab-4d18-4546-abbc-ca90d5ff5d6b', sensori: '332277cd-aefa-407b-a358-3e9e238c787d',
  tempAnno: 'b5784219-a065-4178-8910-dad0e68bc21b', pioggiaAnno: 'dc8a39db-1d1c-4b14-8e7d-ede0adc1022c',
};
export const PAGINA_UMBRIA = 'https://dati.regione.umbria.it/dataset/sir_stazioni_meteo';
export const urlStazioni = (o = ORIGINE_UMBRIA) => `${o}/datastore/dump/${RISORSE.stazioni}`;
export const urlSensori = (o = ORIGINE_UMBRIA) => `${o}/datastore/dump/${RISORSE.sensori}`;
export const urlGiornalieri = (tipo: 'tempAnno' | 'pioggiaAnno', sensore: number | string, o = ORIGINE_UMBRIA) =>
  `${o}/api/3/action/datastore_search?${new URLSearchParams({ resource_id: RISORSE[tipo], filters: JSON.stringify({ ID_SENSORE_DETTAGLIO: Number(sensore) }), limit: '400' })}`;

const ENT: Record<string, string> = { '#39': "'", agrave: 'à', Agrave: 'À', egrave: 'è', eacute: 'é', igrave: 'ì', ograve: 'ò', ugrave: 'ù', amp: '&', quot: '"' };
/** I file regionali mescolano entità HTML e testo codificato due volte. */
export function pulisci(s: string): string {
  return s.replace(/&(#39|[A-Za-z]+);?/g, (t, e) => ENT[e] ?? t).replace(/Ã€/g, 'À').replace(/Ã\u00a0|Ã /g, 'à').replace(/Ã¨/g, 'è').replace(/Ã²/g, 'ò').replace(/Â°/g, '°').trim();
}

export interface StazioneUmbria { id: string; nome: string; comune: string; lat: number; lon: number; sensori: { id: string; tipo: string; unita: string }[] }
export function leggiAnagrafe(csvStazioni: string, csvSensori: string): StazioneUmbria[] {
  const righe = (t: string, attesi: string[]) => {
    const [h, ...r] = leggiCSV(t, ','); if (!h) throw new Error('Open Data Umbria: file vuoto');
    const i = Object.fromEntries(attesi.map((k) => { const n = h.indexOf(k); if (n < 0) throw new Error(`Open Data Umbria: manca la colonna ${k}`); return [k, n]; }));
    return r.map((x) => Object.fromEntries(attesi.map((k) => [k, x[i[k]!] ?? ''])) as Record<string, string>);
  };
  const m = new Map<string, StazioneUmbria>();
  for (const r of righe(csvStazioni, ['ID_STAZIONE', 'NOME_STAZIONE', 'LAT', 'LON', 'COMUNE'])) {
    const lat = numero(r.LAT), lon = numero(r.LON); if (lat == null || lon == null) continue;
    m.set(r.ID_STAZIONE!, { id: r.ID_STAZIONE!, nome: pulisci(r.NOME_STAZIONE!), comune: pulisci(r.COMUNE!), lat, lon, sensori: [] });
  }
  for (const r of righe(csvSensori, ['ID_STAZIONE', 'ID_SENSORE', 'TIPO_STRUMENTO', 'UNITA_MISURA'])) {
    if (!r.TIPO_STRUMENTO) continue; // canali tecnici senza strumento: non sono misure
    m.get(r.ID_STAZIONE!)?.sensori.push({ id: r.ID_SENSORE!, tipo: pulisci(r.TIPO_STRUMENTO), unita: pulisci(r.UNITA_MISURA!) });
  }
  return [...m.values()];
}
const chiave = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
/** Accoppia una stazione in tempo reale alla sua scheda regionale per nome e vicinanza. */
export function abbina(nome: string, lat: number, lon: number, elenco: StazioneUmbria[]): StazioneUmbria | null {
  const k = chiave(nome);
  return elenco.find((s) => { const c = chiave(s.nome); return (c === k || c.startsWith(k) || k.startsWith(c)) && distanzaKm(lat, lon, s.lat, s.lon) < 5; }) ?? null;
}

export interface GiornoTemp { data: string; min: number; max: number }
export interface GiornoPioggia { data: string; mm: number }
const iso = (r: any) => `${r.ANNO}-${String(r.MESE).padStart(2, '0')}-${String(r.GIORNO).padStart(2, '0')}`;
/** Il mese in corso contiene righe segnaposto (12/12 ripetuto, valori NA, minima uguale a massima): qui vengono scartate. */
export function leggiTemperature(j: any): { giorni: GiornoTemp[]; scartate: number } {
  const g = new Map<string, GiornoTemp>(); let scartate = 0;
  for (const r of j?.result?.records ?? []) {
    const a = numero(String(r.MINDAY ?? '')), b = numero(String(r.MAXDAY ?? '')), d = iso(r);
    if (a == null || b == null || a >= b || a < -30 || b > 48 || g.has(d)) { scartate++; continue; }
    g.set(d, { data: d, min: a, max: b });
  }
  return { giorni: [...g.values()].sort((x, y) => (x.data < y.data ? -1 : 1)), scartate };
}
export function leggiPiogge(j: any): { giorni: GiornoPioggia[]; scartate: number } {
  const g = new Map<string, GiornoPioggia>(); let scartate = 0;
  for (const r of j?.result?.records ?? []) {
    const v = numero(String(r.CUMDAY ?? '')), d = iso(r);
    if (v == null || v < 0 || v > 250 || g.has(d)) { scartate++; continue; }
    g.set(d, { data: d, mm: v });
  }
  return { giorni: [...g.values()].sort((x, y) => (x.data < y.data ? -1 : 1)), scartate };
}
