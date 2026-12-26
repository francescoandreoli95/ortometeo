import { useEffect, useState } from 'preact/hooks';
import type { Azione, Correzione, Evento, Fase, Gruppo, Impostazioni, Osservazione, Sensore, SerieModello, Stazione, StatoProtezione, Zona } from '../nucleo/tipi.ts';
import { IMPOSTAZIONI } from '../nucleo/tipi.ts';
import { calcolaPiano, type Piano } from '../nucleo/piano.ts';
import { condizioniSensori } from '../nucleo/sensori.ts';
import { coppieDaSonda, comeCorrezione, emissioni, valutaCorrezione, type Emessa } from '../nucleo/verifica.ts';
import { GIORNO, ORA } from '../nucleo/tempo.ts';
import { adesso } from './orologio.ts';
import { leggi, scrivi, soloMemoria, togli, tutti, type Deposito } from './db.ts';
import { aggiornaModelli, aggiornaOsservazioni, misuraTerreno, prendi, punti, type EsitoFonte } from './rete.ts';

export interface Misura { k: string; sensore: string; t: number; v: number; origine: 'manuale' | 'csv' | 'servizio' }
export interface StatoServizio { app: string; versione: string; configurato: boolean; dispositivo?: string; dispositivoId?: string; vapid?: string | null; battito?: number | null; ia?: { chiave: boolean; attiva: boolean }; lavori?: any[]; consumi?: any[]; iscrizioni?: number; dispositivi?: any[]; chiavi?: any[]; notifiche?: any[] }
export interface Stato {
  pronto: boolean; avviato: boolean; imp: Impostazioni; impAggiornate: number; zone: Zona[]; gruppi: Gruppo[]; eventi: Evento[]; sensori: Sensore[]; misure: Misura[]; emesse: Emessa[]; correzioni: (Correzione & { k: string; aggiornato: number })[];
  serie: Record<string, SerieModello[]>; stazioni: Stazione[]; osservazioni: Osservazione[]; esiti: EsitoFonte[]; meteoIl: number | null; caricaMeteo: boolean;
  token: string | null; servizio: StatoServizio | null; servizioErrore: string | null; sincronizzato: number | null; piano: Piano | null; memoria: boolean; anteprima: boolean;
}
export const S: Stato = { pronto: false, avviato: false, imp: structuredClone(IMPOSTAZIONI), impAggiornate: 0, zone: [], gruppi: [], eventi: [], sensori: [], misure: [], emesse: [], correzioni: [], serie: {}, stazioni: [], osservazioni: [], esiti: [], meteoIl: null, caricaMeteo: false, token: null, servizio: null, servizioErrore: null, sincronizzato: null, piano: null, memoria: false, anteprima: false };
const ascolta = new Set<() => void>();
export const avvisa = () => ascolta.forEach((f) => f());
export function useStato(): Stato { const [, r] = useState(0); useEffect(() => { const f = () => r((n) => n + 1); ascolta.add(f); return () => { ascolta.delete(f); }; }, []); return S; }
export const nuovoId = () => (crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')).slice(0, 18);

export function zonaNuova(p: Partial<Zona> = {}): Zona {
  const L = S.imp.luogo; return { id: nuovoId(), nome: 'Nuova zona', tipo: 'orto', lat: L.lat, lon: L.lon, quota: L.quota, precisione: L.precisione, confermata: false, giacitura: 'ns', avvallamento: 'ns', oreSole: null, solePomeriggio: 'ns', riparoVento: 'ns', riparoPioggia: 'ns', vicinoMuro: 'ns', copertura: 'ns', suolo: 'ns', drenaggio: 'ns', pacciamatura: 'ns', superficie: null, tnt: 'ns', reteOmbra: 'ns', ricovero: 'ns', irrigazione: 'ns', portata: null, efficienza: null, aggiornato: adesso(), ...p };
}
export function gruppoNuovo(p: Partial<Gruppo> = {}): Gruppo {
  const z = S.zone.find((x) => !x.eliminato && x.id === p.zonaId) ?? S.zone.find((x) => !x.eliminato); return { id: nuovoId(), specie: null, nome: '', varieta: '', quantita: 1, zonaId: z?.id ?? '', fase: 'crescita' as Fase, contenitore: z?.tipo === 'vasi' ? 'vaso' : 'terra', vasoDiametro: null, vasoSpostabile: 'ns', substrato: '', dataMessa: null, superficie: null, sensibilita: 'normale', soglie: {}, protezione: { stato: 'nessuna', dal: null }, archiviato: false, note: '', foto: [], esposizione: '', aggiornato: adesso(), ...p };
}

export function ricalcola() {
  if (!S.pronto) return;
  const ora = adesso(), mis: Record<string, { t: number; v: number }[]> = {}; for (const m of S.misure) if (m.t > ora - 15 * GIORNO) (mis[m.sensore] ??= []).push(m);
  S.piano = calcolaPiano({ ora, imp: S.imp, zone: S.zone, gruppi: S.gruppi, eventi: S.eventi, serie: S.serie, stazioni: S.stazioni, osservazioni: S.osservazioni, correzioni: S.correzioni, ...condizioniSensori(S.sensori, mis, ora) });
  avvisa();
}
export async function avvia() {
  const [imp, impA, zone, gruppi, eventi, sensori, misure, emesse, correzioni, serie, oss, esiti, meteoIl, token, sinc, avviato] = await Promise.all([leggi<Impostazioni>('kv', 'imp'), leggi<number>('kv', 'impAggiornate'), tutti<Zona>('zone'), tutti<Gruppo>('gruppi'), tutti<Evento>('eventi'), tutti<Sensore>('sensori'), tutti<Misura>('misure'), tutti<Emessa>('emesse'), tutti<any>('correzioni'), leggi<any>('kv', 'serie'), leggi<any>('kv', 'osservazioni'), leggi<EsitoFonte[]>('kv', 'esiti'), leggi<number>('kv', 'meteoIl'), leggi<string>('kv', 'token'), leggi<number>('kv', 'sincronizzato'), leggi<boolean>('kv', 'avviato')]);
  if (imp) S.imp = { ...S.imp, ...imp, notifiche: { ...S.imp.notifiche, ...imp.notifiche }, margini: { ...S.imp.margini, ...imp.margini }, soglieGenerali: { ...S.imp.soglieGenerali, ...imp.soglieGenerali }, luogo: { ...S.imp.luogo, ...imp.luogo } };
  Object.assign(S, { impAggiornate: impA ?? 0, zone, gruppi, eventi, sensori, misure, emesse, correzioni, serie: serie ?? {}, stazioni: oss?.stazioni ?? [], osservazioni: oss?.osservazioni ?? [], esiti: esiti ?? [], meteoIl: meteoIl ?? null, token: token ?? null, sincronizzato: sinc ?? null, avviato: !!avviato, pronto: true, memoria: soloMemoria() });
  ricalcola();
}

// ——— Modifiche ———
const DEP = { zona: 'zone', gruppo: 'gruppi', evento: 'eventi', sensore: 'sensori' } as const;
type Righe = { zona: Zona; gruppo: Gruppo; evento: Evento; sensore: Sensore };
/** Mai indietro: un orologio in ritardo non deve far perdere l’ultima modifica. */
const dopo = (prima = 0) => Math.max(adesso(), prima + 1);
let attesa: ReturnType<typeof setTimeout> | undefined;
export async function salva<K extends keyof Righe>(tipo: K, riga: Righe[K] | Righe[K][], conta = true): Promise<void> {
  const a = (Array.isArray(riga) ? riga : [riga]).map((r) => (conta ? { ...r, aggiornato: dopo(r.aggiornato) } : r)), e = S[DEP[tipo]] as any[];
  for (const r of a) { const i = e.findIndex((x) => x.id === r.id); if (i >= 0) e[i] = r; else e.push(r); }
  ricalcola(); await scrivi(DEP[tipo] as Deposito, a); if (conta) fraPoco();
}
export async function salvaImp(p: Partial<Impostazioni>) { S.imp = { ...S.imp, ...p }; S.impAggiornate = dopo(S.impAggiornate); ricalcola(); await scrivi('kv', S.imp, 'imp'); await scrivi('kv', S.impAggiornate, 'impAggiornate'); fraPoco(); }
function fraPoco() { if (!S.token || S.anteprima) return; clearTimeout(attesa); attesa = setTimeout(() => void subito(), 1500); }
/** Invia adesso le modifiche in attesa: prima di un’azione che ne dipende o quando l’app va in secondo piano. */
export async function subito(solo = false): Promise<void> { if (solo && attesa === undefined) return; clearTimeout(attesa); attesa = undefined; await sincronizza(); }
export async function fineAvvio() { S.avviato = true; avvisa(); await scrivi('kv', true, 'avviato'); }

const evento = (p: Partial<Evento>): Evento => ({ id: nuovoId(), t: adesso(), tipo: 'nota', aggiornato: adesso(), ...p });
async function proteggi(ids: string[], stato: StatoProtezione): Promise<Record<string, { stato: StatoProtezione; dal: number | null }>> {
  const prima: Record<string, { stato: StatoProtezione; dal: number | null }> = {}, g = S.gruppi.filter((x) => ids.includes(x.id)); for (const x of g) prima[x.id] = x.protezione;
  await salva('gruppo', g.map((x) => ({ ...x, protezione: { stato, dal: stato === 'nessuna' ? null : adesso() } }))); return prima;
}
export async function segnaFatto(a: Azione, litri: number | null = null): Promise<Evento> {
  const ids = a.gruppi.map((g) => g.id), st: Partial<Record<Azione['tipo'], StatoProtezione>> = { sposta: 'riparato', copri: 'coperto', avvolgi: 'coperto', rinforza: 'coperto', scopri: 'nessuna', togli_telo: 'nessuna', ombreggia: 'ombreggiato', riporta: 'nessuna' };
  const stato = st[a.tipo], prima = stato ? await proteggi(ids, stato) : undefined;
  const e = evento({ tipo: 'fatto', azioneId: a.id, zonaId: a.zonaId, gruppi: ids, testo: a.titolo, firma: { gravita: a.gravita, riferimento: a.riferimento }, ...(prima ? { prima } : {}) }), altri: Evento[] = [];
  if (a.tipo === 'irriga') altri.push(evento({ tipo: 'irrigato', zonaId: a.zonaId, gruppi: ids, valore: litri, azioneId: a.id, testo: a.titolo }));
  await salva('evento', [e, ...altri]); return e;
}
export async function rimanda(a: Azione, fino: number): Promise<Evento> { const e = evento({ tipo: 'rimandato', azioneId: a.id, zonaId: a.zonaId, gruppi: a.gruppi.map((g) => g.id), fino, testo: a.titolo }); await salva('evento', e); return e; }
export async function registra(p: Partial<Evento>, protezione?: StatoProtezione): Promise<Evento> { const prima = protezione && p.gruppi ? await proteggi(p.gruppi, protezione) : undefined, e = evento({ ...p, ...(prima ? { prima } : {}) }); await salva('evento', e); return e; }
/** Annulla una registrazione e rimette le protezioni com'erano. */
export async function annulla(id: string) {
  const e = S.eventi.find((x) => x.id === id); if (!e || e.annullato) return;
  const legati = S.eventi.filter((x) => x.id === id || (x.azioneId && x.azioneId === e.azioneId && x.tipo === 'irrigato' && Math.abs(x.t - e.t) < 5000));
  if (e.prima) await salva('gruppo', S.gruppi.filter((g) => e.prima![g.id]).map((g) => ({ ...g, protezione: e.prima![g.id]! })));
  await salva('evento', legati.map((x) => ({ ...x, annullato: true })));
}
export async function aggiungiMisure(m: { sensore: string; t: number; v: number }[], origine: Misura['origine']): Promise<{ nuove: number; doppie: number }> {
  const c = new Set(S.misure.map((x) => x.k)), n: Misura[] = []; let doppie = 0; for (const x of m) { const k = `${x.sensore}|${Math.round(x.t / 1000)}`; if (c.has(k)) { doppie++; continue; } c.add(k); n.push({ k, ...x, origine }); }
  S.misure.push(...n); await scrivi('misure', n); verificaSonde(); ricalcola(); return { nuove: n.length, doppie };
}

// ——— Meteo ———
let inCorso: Promise<void> | null = null, tentativo = 0;
export function aggiornaMeteo(forza = false): Promise<void> {
  if (S.anteprima) return Promise.resolve(); if (inCorso) return inCorso; const ora = adesso();
  if (!forza && Math.abs(ora - tentativo) < 5 * 60000) return Promise.resolve();
  if (!forza && S.meteoIl && ora - S.meteoIl < 20 * 60000 && Object.keys(S.serie).length && S.imp.luogo.terreno) return Promise.resolve();
  tentativo = ora; S.caricaMeteo = true; avvisa();
  return (inCorso = (async () => {
    try {
      // La quota serve alle previsioni: la prima volta si aspetta, poi si aggiorna insieme al resto.
      const terreno = aggiornaTerreno(ora); if (S.imp.luogo.quota == null) await terreno;
      const pp = punti(S.imp, S.zone), [m, o] = await Promise.all([aggiornaModelli(pp, S.serie, ora, false), aggiornaOsservazioni(pp[0]!, S, ora), terreno]);
      S.serie = m.serie; S.stazioni = o.stazioni; S.osservazioni = o.osservazioni; const nuovi = [...m.esiti, ...o.esiti], nomi = new Set(nuovi.map((e) => e.fonte)); S.esiti = [...nuovi, ...S.esiti.filter((e) => !nomi.has(e.fonte))].sort((a, b) => a.fonte.localeCompare(b.fonte));
      if (m.esiti.some((e) => e.ok) || (!m.esiti.length && m.serie['*']?.length)) S.meteoIl = ora; // «Aggiornato» vale per le previsioni, non per le sole stazioni
      await Promise.all([scrivi('kv', S.serie, 'serie'), scrivi('kv', { stazioni: S.stazioni, osservazioni: S.osservazioni }, 'osservazioni'), scrivi('kv', S.esiti, 'esiti'), scrivi('kv', S.meteoIl, 'meteoIl')]);
      ricalcola(); await archivia(ora);
    } finally { S.caricaMeteo = false; inCorso = null; ricalcola(); }
  })());
}
/** Quota e forma del terreno: una volta sola per ogni posizione. Vale anche per chi aveva già l'app: riparte dalle coordinate salvate. */
async function aggiornaTerreno(ora: number): Promise<void> {
  const L = S.imp.luogo, T = L.terreno; if (T && T.lat === L.lat && T.lon === L.lon && T.fonte === 'TINITALY') return; if (T && T.lat === L.lat && T.lon === L.lon && ora - T.il < 3 * GIORNO) return;
  try { const t = await misuraTerreno(L, ora), n = S.imp.luogo; if (n.lat !== L.lat || n.lon !== L.lon) return; await salvaImp({ luogo: { ...n, quota: t.quota, terreno: t } }); const z = S.zone.filter((x) => !x.eliminato && x.lat === L.lat && x.lon === L.lon && x.quota !== t.quota).map((x) => ({ ...x, quota: t.quota })); if (z.length) await salva('zona', z); } catch { /* si riprova al prossimo aggiornamento: intanto vale la quota già nota */ }
}
/** Conserva la previsione com'era quando è stata emessa: servirà per misurarne l'errore. */
async function archivia(ora: number) {
  const s = S.piano?.serie['*']; if (!s?.length) return; const c = new Set(S.emesse.map((e) => e.chiave)), n = emissioni(s, S.imp.luogo.lat, S.imp.luogo.lon, '*', ora).filter((e) => !c.has(e.chiave));
  if (n.length) { S.emesse.push(...n); await scrivi('emesse', n); }
}
export function verificaSonde() {
  for (const s of S.sensori) {
    if (s.eliminato || !s.verificato || (s.tipo !== 'temp_colture' && s.tipo !== 'termoigrometro')) continue; const z = S.zone.find((x) => x.id === s.zonaId); if (!z) continue;
    const l = S.misure.filter((m) => m.sensore === s.id).map((m) => ({ t: m.t, v: m.v * s.calScala + s.calScarto }));
    for (const periodo of ['notte', 'giorno'] as const) { const e = valutaCorrezione(coppieDaSonda(S.emesse, l, z.lat, z.lon, periodo, periodo === 'notte' ? 0 : 1), S.imp.minConfronti, 0, periodo); if (e) void salvaCorrezione(comeCorrezione(e, z.id, periodo, s.nome, true, true)); }
  }
}
export async function salvaCorrezione(c: Correzione) { const k = `${c.zonaId}|${c.periodo}|${c.riferimento}`, i = S.correzioni.findIndex((x) => x.k === k), r = { ...c, k, aggiornato: dopo(S.correzioni[i]?.aggiornato) }; if (i >= 0) S.correzioni[i] = r; else S.correzioni.push(r); await scrivi('correzioni', r); }

// ——— Servizio per gli avvisi ad app chiusa ———
export const base = () => S.imp.servizio.replace(/\/+$/, '');
export async function api(metodo: string, via: string, dati?: unknown, testate: Record<string, string> = {}): Promise<any> { const testo = dati && !(dati instanceof FormData) ? JSON.stringify(dati) : null; return prendi(base() + via, 30000, { method: metodo, ...(testo && testo.length < 60000 ? { keepalive: true } : {}), headers: { ...(S.token ? { authorization: `Bearer ${S.token}` } : {}), ...(dati && !(dati instanceof FormData) ? { 'content-type': 'application/json' } : {}), ...testate }, ...(dati ? { body: testo ?? (dati as FormData) } : {}) }); }
const PRIVATI: (keyof Gruppo | keyof Evento)[] = ['note', 'foto', 'esposizione', 'varieta', 'testo'];
const spoglia = (r: any) => { const x = { ...r }; for (const k of PRIVATI) delete x[k]; if (S.imp.approssima && typeof x.lat === 'number') { x.lat = Math.round(x.lat * 100) / 100; x.lon = Math.round(x.lon * 100) / 100; } return x; };
export async function sincronizza(): Promise<void> {
  if (!S.token || S.anteprima) return;
  try {
    const da = S.sincronizzato ?? 0, ora = adesso(), righe: any[] = [], metti = (tipo: string, a: { id: string; aggiornato: number }[]) => { for (const r of a) if (r.aggiornato >= da - 60000) righe.push({ tipo, id: r.id, aggiornato: r.aggiornato, dati: spoglia(r) }); };
    metti('zona', S.zone); metti('gruppo', S.gruppi); metti('sensore', S.sensori); metti('evento', S.eventi.filter((e) => e.t > ora - 60 * GIORNO)); metti('correzione', S.correzioni.map((c) => ({ ...c, id: c.k })));
    // I pesi delle previsioni si misurano qui, con tre giorni di letture: il servizio li riceve già pronti.
    const tar = S.piano?.taratura; if (tar && tar.ore >= 24) righe.push({ tipo: 'taratura', id: 'unica', aggiornato: ora, dati: tar });
    if (S.impAggiornate >= da - 60000 || !da) { const { servizio: _s, ...i } = S.imp; righe.push({ tipo: 'impostazioni', id: 'uniche', aggiornato: S.impAggiornate || 1, dati: { ...i, luogo: { ...spoglia(i.luogo), ...(i.luogo.terreno ? { terreno: spoglia(i.luogo.terreno) } : {}) } } }); }
    const r = await api('POST', '/api/sincronizza', { da: (await leggi<number>('kv', 'ricevutoFino')) ?? 0, righe });
    for (const x of r.righe) {
      if (x.tipo === 'impostazioni') { if (x.aggiornato > S.impAggiornate) { S.imp = { ...S.imp, ...x.dati, luogo: S.imp.luogo.confermato ? S.imp.luogo : { ...S.imp.luogo, ...x.dati.luogo }, servizio: S.imp.servizio }; S.impAggiornate = x.aggiornato; await scrivi('kv', S.imp, 'imp'); await scrivi('kv', S.impAggiornate, 'impAggiornate'); } continue; }
      const tipo = x.tipo as keyof Righe, dep = DEP[tipo]; if (!dep) continue; const mio = (S[dep] as any[]).find((m) => m.id === x.id); if (mio && mio.aggiornato >= x.aggiornato) continue;
      await salva(tipo, { ...(tipo === 'gruppo' ? { note: '', foto: [], esposizione: '', varieta: '' } : {}), ...(mio ?? {}), ...x.dati, ...(mio && 'lat' in mio ? { lat: mio.lat, lon: mio.lon } : {}), id: x.id, aggiornato: x.aggiornato } as any, false);
    }
    const mis = await api('GET', `/api/misure?da=${(await leggi<number>('kv', 'misureFino')) ?? 0}`); if (mis.misure.length) { await aggiungiMisure(mis.misure.map((m: any) => ({ sensore: m.sensore, t: m.t, v: m.v })), 'servizio'); await scrivi('kv', Math.max(...mis.misure.map((m: any) => m.ricevuta)), 'misureFino'); }
    S.sincronizzato = ora; await scrivi('kv', ora, 'sincronizzato'); await scrivi('kv', r.ora - 1, 'ricevutoFino'); S.servizioErrore = null;
  } catch (e) { S.servizioErrore = (e as Error).message; if ((e as any).stato === 401) { S.token = null; await togli('kv', 'token'); } }
  await statoServizio(); ricalcola();
}
export async function statoServizio(): Promise<void> { if (S.anteprima || (!S.token && !base())) return; try { S.servizio = await api('GET', '/api/stato'); S.servizioErrore = null; } catch (e) { S.servizioErrore = (e as Error).message; } avvisa(); }
/** Cerca un servizio sullo stesso indirizzo dell'app: su Cloudflare e sul computer di casa c'è già. */
export async function cercaServizio(u = ''): Promise<StatoServizio | null> { try { const j = await prendi(`${u.replace(/\/+$/, '')}/api/stato`, 8000); return j?.app === 'ortometeo' ? j : null; } catch { return null; } }
export async function abbina(u: string, codice: string, nome: string) {
  const v = u.replace(/\/+$/, ''), r = await prendi(`${v}/api/abbina`, 15000, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ codice, nome }) });
  S.token = r.token; S.sincronizzato = null; await scrivi('kv', r.token, 'token'); await scrivi('kv', v, 'servizio'); await togli('kv', 'sincronizzato'); await togli('kv', 'ricevutoFino'); await salvaImp({ servizio: v }); await sincronizza();
}
export { ORA };
