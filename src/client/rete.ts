import type { IdModello, Impostazioni, Osservazione, SerieModello, Stazione, Zona } from '../nucleo/tipi.ts';
import { ID_MODELLI, ID_OPENMETEO, leggiEmissione, leggiPrevisione, MODELLI, peso, urlMeta, urlPrevisione, urlQuota, variabili } from '../nucleo/fonti/openmeteo.ts';
import { finestre, leggiOsservazioni, piuCompleta, urlOsservazioni } from '../nucleo/fonti/meteohub.ts';
import { leggiMosmix, leggiNorvegia, unisciPassato, urlMosmix, urlNorvegia } from '../nucleo/fonti/altre.ts';
import { RAGGI } from '../nucleo/analisi.ts';
import { analizza, incrocia, leggiTiff, puntiRiserva, urlAltimetria, utm32, type Terreno } from '../nucleo/terreno.ts';
import { chiavePunto } from '../nucleo/piano.ts';
import { distanzaKm } from '../nucleo/sole.ts';
import { dataISO, GIORNO, ORA } from '../nucleo/tempo.ts';
import { leggi, scrivi } from './db.ts';

/** I limiti di Open-Meteo valgono per indirizzo di rete, che può essere condiviso con altri. */
export const inItaliano = (m: string) => (/daily.*limit exceeded/i.test(m) ? 'Quota gratuita di oggi esaurita per questa rete, che può essere condivisa con altri. Prova con un’altra connessione o domani' : /(hourly|minutely).*limit exceeded/i.test(m) ? 'Troppe richieste da questa rete: riprova fra poco' : /concurrent/i.test(m) ? 'Troppe richieste insieme: riprova fra poco' : m);
/** Open-Meteo rifiuta troppe richieste contemporanee (visto dal vivo il 26/12/2026): quattro alla volta. */
let attive = 0; const inFila: (() => void)[] = [];
async function aTurno<T>(f: () => Promise<T>): Promise<T> { if (attive >= 4) await new Promise<void>((ok) => inFila.push(ok)); else attive++; try { return await f(); } finally { const x = inFila.shift(); if (x) x(); else attive--; } }
export const prendi = (u: string, ms = 20000, o: RequestInit = {}, testate?: (h: Headers) => void): Promise<any> => (/^https:\/\/[\w-]*api\.open-meteo\.com\//.test(u) ? aTurno(async () => { try { return await scarica(u, ms, o, testate); } catch (e) { if (!/insieme/.test((e as Error).message)) throw e; await new Promise((ok) => setTimeout(ok, 1500)); return scarica(u, ms, o, testate); } }) : scarica(u, ms, o, testate));
async function scarica(u: string, ms: number, o: RequestInit, testate?: (h: Headers) => void): Promise<any> {
  let r: Response; try { r = await fetch(u, { ...o, signal: AbortSignal.timeout(ms) }); } catch (e) { throw new Error((e as Error).name === 'TimeoutError' ? 'Nessuna risposta in tempo' : 'Connessione non riuscita'); }
  if (!r.ok) { let m = ''; try { const j = await r.json(); m = typeof j === 'string' ? j : (j.errore ?? j.reason ?? ''); } catch { /* senza dettagli */ } throw Object.assign(new Error(inItaliano(m) || `Risposta ${r.status}`), { stato: r.status }); }
  testate?.(r.headers); return r.json();
}
const TETTO = 700; // chiamate equivalenti al giorno: la quota gratuita non commerciale è 10.000
/** Una alla volta: con più richieste insieme il conteggio perderebbe pezzi. */
let contando: Promise<unknown> = Promise.resolve();
const conta = (n: number, ora: number): Promise<void> => { const x = contando.then(() => segna(n, ora)); contando = x.catch(() => undefined); return x; };
async function segna(n: number, ora: number): Promise<void> {
  const g = dataISO(ora), c = (await leggi<{ g: string; n: number }>('kv', 'consumo')) ?? { g, n: 0 }, t = c.g === g ? c.n : 0;
  if (t + n > TETTO) throw new Error('Limite giornaliero prudenziale raggiunto: si riparte domani'); await scrivi('kv', { g, n: t + n }, 'consumo');
}
export interface PuntoMeteo { chiave: string; lat: number; lon: number; quota: number | null }
export function punti(imp: Impostazioni, zone: Zona[]): PuntoMeteo[] {
  const a = (v: number) => (imp.approssima ? Math.round(v * 100) / 100 : v), L = imp.luogo, p: PuntoMeteo[] = [{ chiave: '*', lat: a(L.lat), lon: a(L.lon), quota: L.quota }];
  for (const z of zone) if (!z.eliminato && distanzaKm(z.lat, z.lon, L.lat, L.lon) > 3 && p.length < 3 && !p.some((x) => x.chiave === chiavePunto(z.lat, z.lon))) p.push({ chiave: chiavePunto(z.lat, z.lon), lat: a(z.lat), lon: a(z.lon), quota: z.quota });
  return p;
}
export interface EsitoFonte { fonte: string; ok: boolean; t: number; messaggio: string }
/** Scarica solo ciò che è cambiato. Se una fonte non risponde resta la previsione precedente, con la sua età. */
export async function aggiornaModelli(pp: PuntoMeteo[], prima: Record<string, SerieModello[]>, ora: number, forza: boolean): Promise<{ serie: Record<string, SerieModello[]>; esiti: EsitoFonte[] }> {
  const emissioni: Partial<Record<IdModello, number | null>> = {}, nomeDi = (m: IdModello) => `${MODELLI[m].nome} (${MODELLI[m].ente})`, serie: Record<string, SerieModello[]> = {}, esiti: EsitoFonte[] = [];
  const recente = (o: SerieModello | undefined, ore: number) => !!o && ora - o.scaricata < ore * ORA, tuttiFreschi = (m: IdModello) => pp.every((p) => recente(prima[p.chiave]?.find((s) => s.modello === m), 2.5));
  await Promise.all(ID_OPENMETEO.map(async (m) => { if (!forza && tuttiFreschi(m)) return; try { emissioni[m] = leggiEmissione(await prendi(urlMeta(m), 9000), ora); } catch { emissioni[m] = null; } }));
  for (const p of pp) {
    const v = prima[p.chiave] ?? [];
    serie[p.chiave] = (await Promise.all(ID_MODELLI.map(async (m) => {
      const old = v.find((s) => s.modello === m), em = emissioni[m] ?? null, esito = (ok: boolean, messaggio: string) => { if (p.chiave === '*') esiti.push({ fonte: nomeDi(m), ok, t: ora, messaggio }); };
      const aperta = MODELLI[m].meta !== '', valida = aperta ? recente(old, 2.5) || (em != null ? old?.emissione === em && recente(old, 10) : recente(old, 6)) : !!old && ora < (old.scade ?? old.scaricata + (m === 'met_norway' ? 1 : 3) * ORA);
      if (old && !forza && valida) return old;
      try {
        let s: SerieModello;
        if (m === 'met_norway') { let sc: number | null = null; const j = await prendi(urlNorvegia(p.lat, p.lon, p.quota), 20000, {}, (h) => { const x = Date.parse(h.get('expires') ?? ''); if (x > ora) sc = x; }); s = unisciPassato(old, leggiNorvegia(j, ora, p.quota, sc)); }
        else if (m === 'dwd_mosmix') s = unisciPassato(old, leggiMosmix(await prendi(urlMosmix(p.lat, p.lon, ora)), ora));
        else { await conta(peso(variabili(m).length, MODELLI[m].giorni + (m === 'ecmwf_ifs' ? 7 : 3)), ora); s = leggiPrevisione(await prendi(urlPrevisione(m, p.lat, p.lon, p.quota)), m, ora, em); }
        const g = Math.round((s.t0 + s.n * ORA - ora) / GIORNO); esito(true, `Previsioni fino a ${g} giorn${g === 1 ? 'o' : 'i'}`); return s;
      } catch (e) { esito(false, (e as Error).message); return old ?? null; }
    }))).filter((s): s is SerieModello => !!s && ora - s.scaricata < 4 * GIORNO && s.t0 + s.n * ORA > ora);
  }
  return { serie, esiti };
}
/** Le temperature vecchie servono solo a tarare le previsioni: una per ora basta. */
const sfoltisci = (o: Osservazione[], ora: number): Osservazione[] => { const m = new Map<string, Osservazione>(), out: Osservazione[] = []; for (const x of o) { if (x.var !== 'temp' || ora - x.t < 3 * ORA) { out.push(x); continue; } const h = Math.round(x.t / ORA), sc = Math.abs(x.t - h * ORA); if (sc > 16 * 60000) continue; const k = `${x.st}|${h}`, y = m.get(k); if (!y || sc < Math.abs(y.t - h * ORA)) m.set(k, x); } return [...out, ...m.values()]; };
export async function aggiornaOsservazioni(p: PuntoMeteo, prima: { stazioni: Stazione[]; osservazioni: Osservazione[] }, ora: number): Promise<{ stazioni: Stazione[]; osservazioni: Osservazione[]; esiti: EsitoFonte[] }> {
  const esiti: EsitoFonte[] = [], st = new Map(prima.stazioni.map((s) => [s.id, s])), os = new Map(prima.osservazioni.map((o) => [`${o.st}|${o.var}|${o.t}`, o])), ultima = (v: 'pioggia' | 'temp') => Math.max(0, ...prima.osservazioni.filter((o) => o.var === v).map((o) => o.t));
  // Il raggio della pioggia è cresciuto rispetto alle versioni precedenti: se le stazioni sono poche si riparte dall'inizio.
  const pluvio = new Set(prima.osservazioni.filter((o) => o.var === 'pioggia').map((o) => o.st)).size, storico = prima.osservazioni.filter((o) => o.var === 'temp' && ora - o.t > 24 * ORA).length;
  await Promise.all(([['termo', ora - 2.5 * ORA, RAGGI.attuali, 'temperatura e umidità'], ['temp', storico > 200 ? Math.max(ora - 71 * ORA, ultima('temp') - 3 * ORA) : ora - 71 * ORA, RAGGI.storico, 'temperature degli ultimi tre giorni'], ['vento', ora - 2 * ORA, RAGGI.pioggia, 'vento'], ['pioggia', pluvio >= 6 ? Math.max(ora - 7 * GIORNO, ultima('pioggia') - 3 * ORA) : ora - 7 * GIORNO, RAGGI.pioggia, 'pioggia']] as const).map(async ([f, da, km, nome]) => {
    try {
      // Dalla finestra più vecchia: se una fallisce ci si ferma lì e la prossima volta si riparte da quel punto, senza lasciare buchi.
      let letture = 0; const nomi = new Set<string>();
      for (const [x, y] of finestre(da, ora)) {
        const r = leggiOsservazioni(await prendi(urlOsservazioni(f, x, y, p.lat, p.lon, km), 30000)); letture += r.osservazioni.length;
        for (const s of r.stazioni) { nomi.add(s.id); st.set(s.id, { ...s, quota: s.quota ?? st.get(s.id)?.quota ?? null }); } for (const o of r.osservazioni) { const k = `${o.st}|${o.var}|${o.t}`; os.set(k, piuCompleta(os.get(k), o)); }
      }
      esiti.push({ fonte: `MeteoHub, ${nome}`, ok: letture > 0, t: ora, messaggio: letture ? `${nomi.size} stazioni entro ${km} km` : 'Nessuna lettura recente in zona' });
    } catch (e) { esiti.push({ fonte: `MeteoHub, ${nome}`, ok: false, t: ora, messaggio: (e as Error).message }); }
  }));
  const osservazioni = sfoltisci([...os.values()].filter((o) => ora - o.t < (o.var === 'pioggia' ? 14 * GIORNO : o.var === 'temp' ? 4 * GIORNO : 12 * ORA)), ora), vive = new Set(osservazioni.map((o) => o.st)), stazioni = [...st.values()].filter((s) => vive.has(s.id));
  // Una stazione nuova, fuori dall'elenco delle quote: si chiede una volta sola.
  const senza = stazioni.filter((s) => s.quota == null).slice(0, 100); if (senza.length) try { await conta(1, ora); const q = (await prendi(urlQuota(senza), 9000))?.elevation; if (Array.isArray(q)) senza.forEach((s, i) => { if (typeof q[i] === 'number') s.quota = Math.round(q[i]); }); } catch { /* resta senza quota: si mostra ma non si usa */ }
  return { stazioni, osservazioni, esiti };
}
/** Quota e forma del terreno nel punto: modello INGV a 10 m, riserva Copernicus a 90 m, incrociate con la quota del GPS se c'è. */
export async function misuraTerreno(p: { lat: number; lon: number; altitudine?: number | null; erroreQuota?: number | null }, ora: number): Promise<Terreno> {
  const [E, N] = utm32(p.lat, p.lon); let fonte: Terreno['fonte'] = 'TINITALY', a: ReturnType<typeof analizza>;
  try { const u = urlAltimetria(p.lat, p.lon), r = await fetch(u.url, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`Risposta ${r.status}`); const t = leggiTiff(await r.arrayBuffer()); a = analizza({ ...t, passo: 10, E: u.E, N: u.N }, E, N); }
  catch { const { punti: q, passo } = puntiRiserva(p.lat, p.lon); await conta(1, ora); const z = (await prendi(urlQuota(q), 12000))?.elevation; if (!Array.isArray(z) || z.length !== 100) throw new Error('Altimetria non raggiungibile'); const [E0, N0] = utm32(q[0]!.lat, q[0]!.lon); fonte = 'Copernicus'; a = analizza({ W: 10, H: 10, passo, E: E0 - passo / 2, N: N0 + passo / 2, z }, E, N); }
  const { quota, gps } = incrocia(a.quotaModello, fonte, p.altitudine, p.erroreQuota); return { lat: p.lat, lon: p.lon, il: ora, quota, fonte, ...a, gps };
}
