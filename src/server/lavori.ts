// Lavori programmati. Ogni chiamata fa un solo passo pesante: così resta nei limiti di calcolo del piano gratuito.
import type { Correzione, Evento, Gruppo, IdModello, Impostazioni, Osservazione, Sensore, SerieModello, Stazione, Taratura, Variabile, Zona } from '../nucleo/tipi.ts';
import { IMPOSTAZIONI } from '../nucleo/tipi.ts';
import { ID_SERVIZIO, leggiEmissione, leggiPrevisione, MODELLI, ORIGINE_METEO, peso, urlMeta, urlPrevisione, variabili } from '../nucleo/fonti/openmeteo.ts';
import { leggiOsservazioni, ORIGINE_METEOHUB, urlOsservazioni, type Famiglia } from '../nucleo/fonti/meteohub.ts';
import { leggiNorvegia, urlNorvegia } from '../nucleo/fonti/altre.ts';
import { RAGGI } from '../nucleo/analisi.ts';
import { calcolaPiano, chiavePunto } from '../nucleo/piano.ts';
import { decidi, riduci, type Inviata, type PianoBreve } from '../nucleo/notifiche.ts';
import { emissioni } from '../nucleo/verifica.ts';
import { distanzaKm } from '../nucleo/sole.ts';
import { dataISO, GIORNO, ORA } from '../nucleo/tempo.ts';
import { condizioniSensori } from '../nucleo/sensori.ts';
import { meta, molte, scriviMeta, type DB } from './archivio.ts';
import { casuale, cifra, decifra, impronta } from './cripto.ts';
import { generaVapid, invia, type ChiaviVapid } from './push.ts';

export interface Ambiente {
  db: DB; codice: string | undefined; adesso(): number; fetch: typeof fetch;
  origini?: { meteo?: string; norvegia?: string; meteohub?: string; push?: string; plantnet?: string };
}
export const TETTO_METEO = 800; // chiamate equivalenti al giorno: meno di un decimo della quota gratuita

export async function impostazioni(db: DB): Promise<Impostazioni> {
  const r = await db.una<{ json: string }>(`SELECT json FROM righe WHERE tipo = 'impostazioni' AND id = 'uniche'`), j = r ? JSON.parse(r.json) : {};
  return { ...IMPOSTAZIONI, ...j, notifiche: { ...IMPOSTAZIONI.notifiche, ...j.notifiche }, margini: { ...IMPOSTAZIONI.margini, ...j.margini }, soglieGenerali: { ...IMPOSTAZIONI.soglieGenerali, ...j.soglieGenerali }, luogo: { ...IMPOSTAZIONI.luogo, ...j.luogo } };
}
const righe = async <T>(db: DB, tipo: string): Promise<T[]> => (await db.tutte<{ json: string }>(`SELECT json FROM righe WHERE tipo = ?`, tipo)).map((r) => JSON.parse(r.json));
export async function conta(db: DB, ora: number, fonte: string, n: number, tetto: number): Promise<boolean> {
  const g = dataISO(ora), r = await db.una<{ n: number }>(`SELECT n FROM consumi WHERE giorno = ? AND fonte = ?`, g, fonte);
  if ((r?.n ?? 0) + n > tetto) return false;
  await db.esegui(`INSERT INTO consumi (giorno, fonte, n) VALUES (?, ?, ?) ON CONFLICT (giorno, fonte) DO UPDATE SET n = n + excluded.n`, g, fonte, n); return true;
}
export interface Punto { chiave: string; lat: number; lon: number; quota: number | null }
export function punti(imp: Impostazioni, zone: Zona[]): Punto[] {
  const a = (v: number) => (imp.approssima ? Math.round(v * 100) / 100 : v), L = imp.luogo;
  const p: Punto[] = [{ chiave: '*', lat: a(L.lat), lon: a(L.lon), quota: L.quota }];
  for (const z of zone) if (!z.eliminato && distanzaKm(z.lat, z.lon, L.lat, L.lon) > 3 && !p.some((x) => x.chiave === chiavePunto(z.lat, z.lon)) && p.length < 3) p.push({ chiave: chiavePunto(z.lat, z.lon), lat: a(z.lat), lon: a(z.lon), quota: z.quota });
  return p;
}
/** MET Norway chiede di farsi riconoscere con nome e indirizzo del progetto. */
const CHI = 'OrtoMeteo/1.3 (uso personale; https://github.com/francescoandreoli95/ortometeo)';
async function json(am: Ambiente, u: string, ms = 20000, testate?: (h: Headers) => void): Promise<any> {
  const r = await am.fetch(u, { headers: { accept: 'application/json', 'user-agent': CHI }, signal: AbortSignal.timeout(ms) });
  testate?.(r.headers); const t = await r.text(); if (!r.ok) { let m = ''; try { m = JSON.parse(t).reason ?? ''; } catch { /* testo libero */ } throw new Error(`${new URL(u).hostname}: risposta ${r.status}${m ? ` (${m})` : ''}`); }
  return JSON.parse(t);
}
/** Conserva solo le ore che servono al servizio: sei giorni avanti, più lo storico breve per il bilancio idrico. */
function accorcia(s: SerieModello, ora: number): SerieModello {
  const da = Math.max(0, Math.floor((ora - (s.modello === 'ecmwf_ifs' ? 8 : 2) * GIORNO - s.t0) / ORA)), a = Math.min(s.n, Math.ceil((ora + 5 * GIORNO - s.t0) / ORA)), v: SerieModello['var'] = {};
  for (const k of Object.keys(s.var) as Variabile[]) v[k] = s.var[k]!.slice(da, a);
  return { ...s, t0: s.t0 + da * ORA, n: a - da, var: v };
}

const salvaSerie = (db: DB, punto: string, s: SerieModello) => db.esegui(`INSERT INTO serie (punto, modello, emissione, scaricata, json) VALUES (?, ?, ?, ?, ?) ON CONFLICT (punto, modello) DO UPDATE SET emissione = excluded.emissione, scaricata = excluded.scaricata, json = excluded.json`, punto, s.modello, s.emissione, s.scaricata, JSON.stringify(s));
async function lavoroModello(am: Ambiente, p: Punto, m: IdModello, ora: number): Promise<number> {
  const o = am.origini?.meteo ?? ORIGINE_METEO, vecchia = await am.db.una<{ emissione: number | null; scaricata: number }>(`SELECT emissione, scaricata FROM serie WHERE punto = ? AND modello = ?`, p.chiave, m);
  if (m === 'met_norway') {
    let scade = ora + ORA; const s = accorcia(leggiNorvegia(await json(am, urlNorvegia(p.lat, p.lon, p.quota, am.origini?.norvegia), 20000, (h) => { const x = Date.parse(h.get('expires') ?? ''); if (x > scade) scade = x; }), ora, p.quota), ora);
    await salvaSerie(am.db, p.chiave, s); await sporca(am.db); return Math.min(scade + 60000, ora + 3 * ORA);
  }
  const giorni = Math.min(6, MODELLI[m].giorni); // al servizio bastano pochi giorni: meno dati, meno calcolo
  let em: number | null = null; try { em = leggiEmissione(await json(am, urlMeta(m, o), 10000), ora); } catch { /* senza orario di emissione si usa quello di scaricamento */ }
  if (vecchia && em != null && vecchia.emissione === em && ora - vecchia.scaricata < 10 * ORA) return ora + ORA;
  if (vecchia && em == null && ora - vecchia.scaricata < 3 * ORA) return ora + ORA;
  if (!(await conta(am.db, ora, 'open-meteo', peso(variabili(m).length, giorni + 7), TETTO_METEO))) throw new Error('Limite giornaliero prudenziale raggiunto: riprendo domani');
  const s = accorcia(leggiPrevisione(await json(am, urlPrevisione(m, p.lat, p.lon, p.quota, 7, o, giorni, 1)), m, ora, em), ora);
  await salvaSerie(am.db, p.chiave, s);
  await sporca(am.db); return ora + ORA;
}
async function lavoroOsservazioni(am: Ambiente, f: Famiglia, imp: Impostazioni, ora: number): Promise<number> {
  const p = punti(imp, [])[0]!, u = await am.db.una<{ t: number }>(`SELECT MAX(o.t) AS t FROM osservazioni o WHERE o.var = ?`, f === 'pioggia' ? 'pioggia' : 'temp');
  const da = Math.floor(Math.max(ora - (f === 'pioggia' ? 48 : 6) * ORA, (u?.t ?? 0) - ORA) / ORA) * ORA, r = leggiOsservazioni(await json(am, urlOsservazioni(f, da, ora, p.lat, p.lon, f === 'pioggia' ? RAGGI.pioggia : RAGGI.servizio, am.origini?.meteohub ?? ORIGINE_METEOHUB)));
  await molte(am.db, 'stazioni', ['id', 'json', 'visto'], r.stazioni.map((s) => [s.id, JSON.stringify(s), ora]), `ON CONFLICT (id) DO UPDATE SET visto = excluded.visto`);
  await molte(am.db, 'osservazioni', ['st', 'var', 't', 'v', 'dur', 'q', 'motivo'], r.osservazioni.filter((o) => f === 'pioggia' || o.t % (30 * 60000) === 0 || o.t > ora - 40 * 60000).map((o) => [o.st, o.var, o.t, o.v, o.dur ?? null, o.q, o.motivo ?? null]), `ON CONFLICT (st, var, t) DO UPDATE SET v = excluded.v, dur = excluded.dur, q = excluded.q WHERE excluded.dur IS NULL OR osservazioni.dur IS NULL OR excluded.dur >= osservazioni.dur`);
  if (r.osservazioni.length) await sporca(am.db);
  return ora + (f === 'pioggia' ? ORA : ORA / 2);
}
export const sporca = (db: DB) => scriviMeta(db, 'da_ricalcolare', '1');

export async function datiPiano(am: Ambiente, ora: number) {
  const { db } = am, imp = await impostazioni(db), zone = await righe<Zona>(db, 'zona'), gruppi = await righe<Gruppo>(db, 'gruppo'), sensori = (await righe<Sensore>(db, 'sensore')).filter((s) => !s.eliminato);
  const eventi = (await db.tutte<{ json: string }>(`SELECT json FROM righe WHERE tipo = 'evento' AND aggiornato > ?`, ora - 20 * GIORNO)).map((r) => JSON.parse(r.json) as Evento), correzioni = await righe<Correzione>(db, 'correzione');
  const serie: Record<string, SerieModello[]> = {}; for (const r of await db.tutte<{ punto: string; modello: IdModello; json: string }>(`SELECT punto, modello, json FROM serie WHERE scaricata > ?`, ora - 4 * GIORNO)) if (ID_SERVIZIO.includes(r.modello)) (serie[r.punto] ??= []).push(JSON.parse(r.json));
  const stazioni = (await db.tutte<{ json: string }>(`SELECT json FROM stazioni WHERE visto > ?`, ora - 2 * GIORNO)).map((r) => JSON.parse(r.json) as Stazione);
  const oss = await db.tutte<any>(`SELECT st, var, t, v, dur, q, motivo FROM osservazioni WHERE t > ? AND (var = 'pioggia' OR t > ?)`, ora - 5 * GIORNO, ora - 8 * ORA) as Osservazione[];
  const mis: Record<string, { t: number; v: number }[]> = {}; for (const m of await db.tutte<{ sensore: string; t: number; v: number }>(`SELECT sensore, t, v FROM misure WHERE t > ? ORDER BY t`, ora - 14 * GIORNO)) (mis[m.sensore] ??= []).push({ t: m.t, v: m.v });
  const taratura = (await righe<Taratura>(db, 'taratura'))[0] ?? null;
  return { ora, imp, zone, gruppi, eventi, serie, stazioni, osservazioni: oss, correzioni, taratura, ...condizioniSensori(sensori, mis, ora) };
}
const INTERROTTO = 'Interrotto prima della fine';
async function lavoroPiano(am: Ambiente, ora: number, orizzonte: number): Promise<number> {
  await scriviMeta(am.db, 'da_ricalcolare', '0');
  const d = await datiPiano(am, ora), p = calcolaPiano({ ...d, orizzonte });
  await scriviMeta(am.db, 'piano', JSON.stringify(riduci(p)));
  return ora + ORA / 2;
}
async function lavoroArchivio(am: Ambiente, ora: number): Promise<number> {
  const imp = await impostazioni(am.db), s = (await am.db.tutte<{ json: string }>(`SELECT json FROM serie WHERE punto = '*'`)).map((r) => JSON.parse(r.json) as SerieModello);
  if (s.length) await molte(am.db, 'emesse', ['chiave', 'punto', 'data', 'periodo', 'anticipo', 'emissione', 'registrata', 'json'], emissioni(s, imp.luogo.lat, imp.luogo.lon, '*', ora).map((e) => [e.chiave, e.punto, e.data, e.periodo, e.anticipoG, e.emissione, e.registrata, JSON.stringify(e)]), `ON CONFLICT (chiave) DO NOTHING`);
  await am.db.lotto([[`DELETE FROM osservazioni WHERE t < ?`, [ora - 15 * GIORNO]], [`DELETE FROM tentativi WHERE t < ?`, [ora - GIORNO]], [`DELETE FROM notifiche WHERE creata < ?`, [ora - 90 * GIORNO]], [`DELETE FROM consumi WHERE giorno < ?`, [dataISO(ora - 40 * GIORNO)]]]);
  return ora + 6 * ORA;
}

export async function vapid(am: Ambiente): Promise<ChiaviVapid | null> {
  if (!am.codice) return null;
  const v = await meta(am.db, 'vapid'); if (v) { const j = await decifra(am.codice, v); if (j) return JSON.parse(j); }
  const n = await generaVapid();
  if (v) { await am.db.esegui(`DELETE FROM iscrizioni`); await scriviMeta(am.db, 'vapid', await cifra(am.codice, JSON.stringify(n))); return n; }
  await am.db.esegui(`INSERT INTO meta (k, v) VALUES ('vapid', ?) ON CONFLICT (k) DO NOTHING`, await cifra(am.codice, JSON.stringify(n)));
  const w = await decifra(am.codice, (await meta(am.db, 'vapid'))!); return w ? JSON.parse(w) : null;
}
export async function accoda(db: DB, ora: number, m: { chiave: string; tipo: string; titolo: string; corpo: string; pagina: string; urgente: boolean; scade: number; azioni: unknown[] }): Promise<string | null> {
  const id = casuale(12), n = await db.esegui(`INSERT INTO notifiche (id, chiave, tipo, creata, scade, json, stato, prossimo) VALUES (?, ?, ?, ?, ?, ?, 'in_coda', ?) ON CONFLICT (chiave) DO NOTHING`, id, m.chiave, m.tipo, ora, m.scade, JSON.stringify(m), ora);
  return n ? id : null;
}
/** Consegna quanto è in coda. Tentativi falliti ripresi con attesa crescente, avvisi scaduti mai inviati. */
export async function consegna(am: Ambiente, ora: number): Promise<number> {
  await am.db.esegui(`UPDATE notifiche SET stato = 'scaduta' WHERE stato = 'in_coda' AND scade <= ?`, ora);
  const coda = await am.db.tutte<any>(`SELECT id, json, scade, tentativi FROM notifiche WHERE stato = 'in_coda' AND prossimo <= ? ORDER BY creata LIMIT 3`, ora); if (!coda.length) return 0;
  const isc = await am.db.tutte<any>(`SELECT i.id, i.endpoint, i.p256dh, i.auth FROM iscrizioni i JOIN dispositivi d ON d.id = i.dispositivo WHERE d.revocato IS NULL LIMIT 5`), v = await vapid(am), sog = (await meta(am.db, 'indirizzo')) ?? 'https://ortometeo.invalid';
  let n = 0;
  for (const c of coda) {
    if (!isc.length || !v) { await am.db.esegui(`UPDATE notifiche SET stato = 'senza_dispositivi' WHERE id = ?`, c.id); continue; }
    // Prenota prima di inviare: se due esecuzioni si sovrappongono, una sola consegna.
    if (!(await am.db.esegui(`UPDATE notifiche SET tentativi = tentativi + 1, prossimo = ? WHERE id = ? AND stato = 'in_coda' AND tentativi = ?`, ora + [5, 15, 40, 90][Math.min(3, c.tentativi)]! * 60000, c.id, c.tentativi))) continue;
    const m = JSON.parse(c.json), topic = (await impronta(m.chiave)).slice(0, 32); let ok = 0, riprova = false; const cod: number[] = [];
    for (const i of isc) {
      const r = await invia(am.fetch, i, { id: c.id, titolo: m.titolo, corpo: m.corpo, pagina: m.pagina, chiave: m.chiave, scade: c.scade }, v, sog, { ttl: (c.scade - ora) / 1000, urgente: m.urgente, argomento: topic, ora }); cod.push(r.codice);
      if (r.ok) { ok++; await am.db.esegui(`UPDATE iscrizioni SET ultima = ?, errori = 0 WHERE id = ?`, ora, i.id); }
      else if (r.scaduta) await am.db.esegui(`DELETE FROM iscrizioni WHERE id = ?`, i.id);
      else { riprova ||= r.riprova; await am.db.esegui(`UPDATE iscrizioni SET errori = errori + 1 WHERE id = ?`, i.id); }
    }
    if (ok) { n++; await am.db.esegui(`UPDATE notifiche SET stato = 'accettata', inviata = ?, errore = NULL WHERE id = ?`, ora, c.id); }
    else await am.db.esegui(`UPDATE notifiche SET stato = ?, errore = ? WHERE id = ?`, riprova && c.tentativi < 4 ? 'in_coda' : 'non_consegnata', `Risposta del servizio push: ${cod.join(', ') || 'nessuna'}`, c.id);
  }
  return n;
}
async function lavoroNotifiche(am: Ambiente, ora: number): Promise<void> {
  const j = await meta(am.db, 'piano'); if (j) {
    const p = JSON.parse(j) as PianoBreve, imp = await impostazioni(am.db);
    if (imp.notifiche.attive) {
      // Un piano troppo vecchio non autorizza a dire «nessun intervento».
      if (ora - p.calcolato > 8 * ORA) p.rischioIgnoto = true;
      const inviate = (await am.db.tutte<any>(`SELECT chiave, tipo, creata, json FROM notifiche WHERE creata > ? AND tipo <> 'prova'`, ora - 3 * GIORNO)).map((r): Inviata => ({ chiave: r.chiave, tipo: r.tipo, t: r.creata, azioni: JSON.parse(r.json).azioni ?? [] }));
      for (const m of decidi(ora, p, imp, inviate)) await accoda(am.db, ora, m);
    }
  }
  await consegna(am, ora);
}

/** Un passo del servizio. Restituisce il lavoro svolto. */
export async function passo(am: Ambiente): Promise<string> {
  const ora = am.adesso(), { db } = am, nz = await db.una<{ n: number }>(`SELECT COUNT(*) AS n FROM righe`);
  await scriviMeta(db, 'ultimo_battito', String(ora));
  if (!nz?.n) return 'in attesa: nessun giardino sincronizzato';
  const imp = await impostazioni(db), zone = await righe<Zona>(db, 'zona');
  const nomi: string[] = []; for (const p of punti(imp, zone)) for (const m of ID_SERVIZIO) nomi.push(`modello|${p.chiave}|${m}`); nomi.push('osservazioni|termo', 'osservazioni|pioggia', 'archivio');
  const stato = new Map((await db.tutte<any>(`SELECT * FROM lavori`)).map((l) => [l.nome as string, l]));
  const sporco = (await meta(db, 'da_ricalcolare')) === '1', lp = stato.get('piano'), haSerie = await db.una(`SELECT 1 AS x FROM serie LIMIT 1`);
  const dovuti = nomi.filter((n) => (stato.get(n)?.prossimo ?? 0) <= ora).sort((a, b) => (stato.get(a)?.finito ?? 0) - (stato.get(b)?.finito ?? 0));
  const inAttesa = dovuti.some((n) => n.startsWith('modello') && !stato.get(n)?.finito);
  const pianoVecchio = !lp || ora - (lp.finito ?? 0) > 25 * 60000, nome = (sporco && (!lp || ora - (lp.iniziato ?? 0) >= 4 * 60000) && haSerie && !inAttesa) || (pianoVecchio && (!dovuti.length || (lp && ora - (lp.finito ?? 0) > 50 * 60000))) ? 'piano' : dovuti[0];
  if (!nome) { await lavoroNotifiche(am, ora); return 'notifiche'; }
  await db.esegui(`INSERT INTO lavori (nome, prossimo, iniziato, errore) VALUES (?, ?, ?, ?) ON CONFLICT (nome) DO UPDATE SET prossimo = excluded.prossimo, iniziato = excluded.iniziato, errore = excluded.errore`, nome, ora + 15 * 60000, ora, INTERROTTO); // se il fornitore ferma il lavoro a metà, resta scritto
  try {
    const [t, a, b] = nome.split('|');
    const pros = t === 'piano' ? await lavoroPiano(am, ora, stato.get(nome)?.errore === INTERROTTO ? 2 : 3) : t === 'archivio' ? await lavoroArchivio(am, ora) : t === 'osservazioni' ? await lavoroOsservazioni(am, a as Famiglia, imp, ora) : await lavoroModello(am, punti(imp, zone).find((p) => p.chiave === a)!, b as IdModello, ora);
    await db.esegui(`UPDATE lavori SET prossimo = ?, finito = ?, riuscito = ?, errore = NULL, falliti = 0 WHERE nome = ?`, pros, ora, ora, nome);
  } catch (e) {
    const f = (stato.get(nome)?.falliti ?? 0) + 1;
    await db.esegui(`UPDATE lavori SET prossimo = ?, finito = ?, errore = ?, falliti = ? WHERE nome = ?`, ora + Math.min(120, 10 * 2 ** Math.min(4, f - 1)) * 60000, ora, String((e as Error).message ?? e).slice(0, 300), f, nome);
  }
  // Le notifiche sono leggere: si controllano a ogni passo, tranne subito dopo il calcolo.
  if (nome !== 'piano') await lavoroNotifiche(am, ora);
  return nome;
}
