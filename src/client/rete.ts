import type { IdModello, Impostazioni, Osservazione, SerieModello, Stazione, Zona } from '../nucleo/tipi.ts';
import { ID_MODELLI, leggiEmissione, leggiPrevisione, MODELLI, peso, urlMeta, urlPrevisione, urlQuota, variabili } from '../nucleo/fonti/openmeteo.ts';
import { finestre, leggiOsservazioni, piuCompleta, urlOsservazioni } from '../nucleo/fonti/meteohub.ts';
import { chiavePunto } from '../nucleo/piano.ts';
import { distanzaKm } from '../nucleo/sole.ts';
import { dataISO, GIORNO, ORA } from '../nucleo/tempo.ts';
import { leggi, scrivi } from './db.ts';

/** I limiti di Open-Meteo valgono per indirizzo di rete, che può essere condiviso con altri. */
export const inItaliano = (m: string) => (/daily.*limit exceeded/i.test(m) ? 'Quota gratuita di oggi esaurita per questa rete, che può essere condivisa con altri. Prova con un’altra connessione o domani' : /(hourly|minutely).*limit exceeded/i.test(m) ? 'Troppe richieste da questa rete: riprova fra poco' : m);
export async function prendi(u: string, ms = 20000, o: RequestInit = {}): Promise<any> {
  let r: Response; try { r = await fetch(u, { ...o, signal: AbortSignal.timeout(ms) }); } catch (e) { throw new Error((e as Error).name === 'TimeoutError' ? 'Nessuna risposta in tempo' : 'Connessione non riuscita'); }
  if (!r.ok) { let m = ''; try { const j = await r.json(); m = typeof j === 'string' ? j : (j.errore ?? j.reason ?? ''); } catch { /* senza dettagli */ } throw Object.assign(new Error(inItaliano(m) || `Risposta ${r.status}`), { stato: r.status }); }
  return r.json();
}
const TETTO = 400;
async function conta(n: number, ora: number): Promise<void> {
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
/** Scarica solo ciò che è cambiato. Se una fonte non risponde resta la corsa precedente, con la sua età. */
export async function aggiornaModelli(pp: PuntoMeteo[], prima: Record<string, SerieModello[]>, ora: number, forza: boolean): Promise<{ serie: Record<string, SerieModello[]>; esiti: EsitoFonte[] }> {
  const emissioni: Partial<Record<IdModello, number | null>> = {}; await Promise.all(ID_MODELLI.map(async (m) => { try { emissioni[m] = leggiEmissione(await prendi(urlMeta(m), 9000)); } catch { emissioni[m] = null; } }));
  const serie: Record<string, SerieModello[]> = {}, esiti: EsitoFonte[] = [];
  for (const p of pp) {
    const v = prima[p.chiave] ?? [];
    serie[p.chiave] = (await Promise.all(ID_MODELLI.map(async (m) => {
      const old = v.find((s) => s.modello === m), em = emissioni[m] ?? null, nome = `${MODELLI[m].nome} (${MODELLI[m].ente})`;
      if (old && !forza && ((em != null && old.emissione === em && ora - old.scaricata < 10 * ORA) || (em == null && ora - old.scaricata < 3 * ORA))) return old;
      try { await conta(peso(variabili(m).length, MODELLI[m].giorni + 7), ora); const s = leggiPrevisione(await prendi(urlPrevisione(m, p.lat, p.lon, p.quota)), m, ora, em); if (p.chiave === '*') esiti.push({ fonte: nome, ok: true, t: ora, messaggio: `Previsioni fino a ${Math.round((s.t0 + s.n * ORA - ora) / GIORNO)} giorni` }); return s; }
      catch (e) { if (p.chiave === '*') esiti.push({ fonte: nome, ok: false, t: ora, messaggio: (e as Error).message }); return old ?? null; }
    }))).filter((s): s is SerieModello => !!s && ora - s.scaricata < 4 * GIORNO);
  }
  return { serie, esiti };
}
export async function aggiornaOsservazioni(p: PuntoMeteo, raggio: number, prima: { stazioni: Stazione[]; osservazioni: Osservazione[] }, ora: number): Promise<{ stazioni: Stazione[]; osservazioni: Osservazione[]; esiti: EsitoFonte[] }> {
  const esiti: EsitoFonte[] = [], st = new Map(prima.stazioni.map((s) => [s.id, s])), os = new Map(prima.osservazioni.map((o) => [`${o.st}|${o.var}|${o.t}`, o]));
  const ultimaPioggia = Math.max(0, ...prima.osservazioni.filter((o) => o.var === 'pioggia').map((o) => o.t)), r1 = raggio + 6;
  await Promise.all(([['termo', ora - 4 * ORA, r1, 'temperatura e umidità'], ['vento', ora - 2 * ORA, r1, 'vento'], ['pioggia', Math.max(ora - 7 * GIORNO, ultimaPioggia - 2 * ORA), raggio, 'pioggia']] as const).map(async ([f, da, km, nome]) => {
    try {
      // Dalla finestra più vecchia: se una fallisce ci si ferma lì e la prossima volta si riparte da quel punto, senza lasciare buchi.
      let letture = 0; const nomi = new Set<string>();
      for (const [x, y] of finestre(da, ora)) {
        const r = leggiOsservazioni(await prendi(urlOsservazioni(f, x, y, p.lat, p.lon, km), 25000)); letture += r.osservazioni.length;
        for (const s of r.stazioni) { nomi.add(s.id); st.set(s.id, { ...s, quota: s.quota ?? st.get(s.id)?.quota ?? null }); } for (const o of r.osservazioni) { const k = `${o.st}|${o.var}|${o.t}`; os.set(k, piuCompleta(os.get(k), o)); }
      }
      esiti.push({ fonte: `MeteoHub, ${nome}`, ok: letture > 0, t: ora, messaggio: letture ? `${nomi.size} stazioni entro ${km} km` : 'Nessuna lettura recente in zona' });
    } catch (e) { esiti.push({ fonte: `MeteoHub, ${nome}`, ok: false, t: ora, messaggio: (e as Error).message }); }
  }));
  const osservazioni = [...os.values()].filter((o) => ora - o.t < (o.var === 'pioggia' ? 14 * GIORNO : 12 * ORA)), vive = new Set(osservazioni.map((o) => o.st));
  return { stazioni: [...st.values()].filter((s) => vive.has(s.id)), osservazioni, esiti };
}
export async function quotaPunto(lat: number, lon: number): Promise<number | null> { try { const j = await prendi(urlQuota([{ lat, lon }]), 9000), q = j?.elevation?.[0]; return typeof q === 'number' ? Math.round(q) : null; } catch { return null; } }
