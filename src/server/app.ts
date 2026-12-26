// API del servizio. Stesso codice su Cloudflare Workers e su un computer con Node.
import type { Sensore } from '../nucleo/tipi.ts';
import { GIORNO, ORA } from '../nucleo/tempo.ts';
import { dataOra } from '../nucleo/fonti/csv.ts';
import { istante } from '../nucleo/tempo.ts';
import { converti } from '../nucleo/unita.ts';
import { togliMetadati } from '../nucleo/immagini.ts';
import { meta, molte, prepara, scriviMeta, type DB } from './archivio.ts';
import { casuale, cifra, decifra, impronta, uguali } from './cripto.ts';
import { accoda, consegna, conta, impostazioni, passo, sporca, vapid, type Ambiente } from './lavori.ts';
import { endpointValido } from './push.ts';

export const VERSIONE = '1.3.0';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-consenso', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-max-age': '86400' };
const risposta = (d: unknown, stato = 200) => new Response(JSON.stringify(d), { status: stato, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...CORS } });
class Errore extends Error { stato: number; constructor(stato: number, m: string) { super(m); this.stato = stato; } }
const no = (stato: number, m: string): never => { throw new Errore(stato, m); };
async function corpo(r: Request, max = 400000): Promise<any> {
  if (Number(r.headers.get('content-length') ?? 0) > max) no(413, 'Richiesta troppo grande');
  const t = await r.text(); if (t.length > max) no(413, 'Richiesta troppo grande');
  try { return JSON.parse(t); } catch { return no(400, 'JSON non valido'); }
}
const portatore = (r: Request) => /^Bearer (\S{20,200})$/.exec(r.headers.get('authorization') ?? '')?.[1] ?? null;
async function dispositivo(db: DB, r: Request, ora: number): Promise<{ id: string; nome: string }> {
  const t = portatore(r); if (!t) no(401, 'Dispositivo non abbinato');
  const d = await db.una<any>(`SELECT id, nome, visto FROM dispositivi WHERE impronta = ? AND revocato IS NULL`, await impronta(t!)); if (!d) no(401, 'Dispositivo non abbinato o revocato');
  if (ora - d.visto > ORA) await db.esegui(`UPDATE dispositivi SET visto = ? WHERE id = ?`, ora, d.id);
  return d;
}
const TIPI = new Set(['zona', 'gruppo', 'evento', 'sensore', 'correzione', 'taratura', 'impostazioni']);
/** Campi che non devono mai arrivare al servizio, anche se un client sbagliasse. */
const PRIVATI = ['note', 'foto', 'esposizione', 'testo', 'varieta'];

export async function gestisci(req: Request, am: Ambiente): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try { return await instrada(req, am); }
  catch (e) { if (e instanceof Errore) return risposta({ errore: e.message }, e.stato); console.error('Errore interno:', (e as Error)?.message); return risposta({ errore: 'Errore interno del servizio' }, 500); }
}
async function instrada(req: Request, am: Ambiente): Promise<Response> {
  const u = new URL(req.url), via = `${req.method} ${u.pathname.replace(/\/+$/, '')}`, ora = am.adesso(), { db } = am;
  await prepara(db);
  if (via === 'GET /api/stato') {
    const base = { app: 'ortometeo', versione: VERSIONE, configurato: !!am.codice && am.codice.length >= 10 };
    if (!portatore(req)) return risposta(base);
    const d = await dispositivo(db, req, ora), v = await vapid(am), imp = await impostazioni(db);
    const n = await db.tutte<any>(`SELECT id, tipo, creata, scade, stato, tentativi, inviata, ricevuta, errore, json FROM notifiche ORDER BY creata DESC LIMIT 20`);
    return risposta({
      ...base, dispositivo: d.nome, dispositivoId: d.id, vapid: v?.pubblica ?? null, battito: Number(await meta(db, 'ultimo_battito')) || null, ia: { chiave: !!(await meta(db, 'plantnet')), attiva: imp.ia },
      lavori: await db.tutte(`SELECT nome, prossimo, iniziato, finito, riuscito, errore, falliti FROM lavori ORDER BY nome`), consumi: await db.tutte(`SELECT giorno, fonte, n FROM consumi ORDER BY giorno DESC LIMIT 10`),
      iscrizioni: (await db.una<any>(`SELECT COUNT(*) AS n FROM iscrizioni WHERE dispositivo = ?`, d.id))?.n ?? 0,
      dispositivi: await db.tutte(`SELECT id, nome, creato, visto FROM dispositivi WHERE revocato IS NULL ORDER BY creato`), chiavi: await db.tutte(`SELECT id, nome, creata, usata FROM chiavi_sensori WHERE revocata IS NULL ORDER BY creata`),
      notifiche: n.map(({ json, ...x }) => { const j = JSON.parse(json); return { ...x, titolo: j.titolo, corpo: j.corpo, pagina: j.pagina }; }),
    });
  }
  if (via === 'POST /api/abbina') {
    if (!am.codice || am.codice.length < 10) no(503, 'Il servizio non ha ancora un codice di attivazione di almeno 10 caratteri');
    const ip = await impronta('ip' + (req.headers.get('cf-connecting-ip') ?? 'locale')), f = (await db.una<any>(`SELECT COUNT(*) AS n FROM tentativi WHERE k = ? AND t > ?`, ip, ora - ORA / 4))?.n ?? 0, tot = (await db.una<any>(`SELECT COUNT(*) AS n FROM tentativi WHERE t > ?`, ora - ORA))?.n ?? 0;
    if (f >= 5 || tot >= 30) no(429, 'Troppi tentativi: riprova fra 15 minuti');
    const b = await corpo(req, 2000);
    if (typeof b.codice !== 'string' || !(await uguali(b.codice.trim(), am.codice!))) { await db.esegui(`INSERT INTO tentativi (k, t) VALUES (?, ?)`, ip, ora); no(403, 'Codice di attivazione errato'); }
    const token = casuale(32), id = casuale(9);
    await db.esegui(`INSERT INTO dispositivi (id, nome, impronta, creato, visto) VALUES (?, ?, ?, ?, ?)`, id, String(b.nome ?? 'Dispositivo').slice(0, 60), await impronta(token), ora, ora);
    if (u.protocol === 'https:') await scriviMeta(db, 'indirizzo', u.origin);
    return risposta({ token, id });
  }
  // ——— Misure dai sensori: chiave propria, separata da quella del telefono ———
  if (via === 'POST /api/misure') return misure(req, am, ora);

  const d = await dispositivo(db, req, ora);
  switch (via) {
    case 'POST /api/sincronizza': {
      const b = await corpo(req, 1500000), righe = Array.isArray(b.righe) ? b.righe : []; if (righe.length > 2000) no(413, 'Troppe righe');
      const st: any[][] = [];
      for (const r of righe) {
        if (!TIPI.has(r?.tipo) || typeof r.id !== 'string' || r.id.length > 80 || typeof r.aggiornato !== 'number' || typeof r.dati !== 'object' || !r.dati) no(400, 'Riga non valida');
        const x = { ...r.dati }; for (const k of PRIVATI) delete x[k];
        st.push([r.tipo, r.id, JSON.stringify(x), Math.min(r.aggiornato, ora + 5 * 60000), ora, d.id]);
      }
      if (st.length) { await molte(db, 'righe', ['tipo', 'id', 'json', 'aggiornato', 'ricevuto', 'dispositivo'], st, `ON CONFLICT (tipo, id) DO UPDATE SET json = excluded.json, aggiornato = excluded.aggiornato, ricevuto = excluded.ricevuto, dispositivo = excluded.dispositivo WHERE excluded.aggiornato > righe.aggiornato`); await sporca(db); }
      const da = Number(b.da) || 0, altre = await db.tutte<any>(`SELECT tipo, id, json, aggiornato FROM righe WHERE ricevuto > ? AND dispositivo <> ? LIMIT 2000`, da, d.id);
      return risposta({ ora, righe: altre.map((r) => ({ tipo: r.tipo, id: r.id, aggiornato: r.aggiornato, dati: JSON.parse(r.json) })) });
    }
    case 'GET /api/misure': {
      const da = Number(u.searchParams.get('da')) || 0;
      return risposta({ ora, misure: await db.tutte(`SELECT sensore, t, v, ricevuta FROM misure WHERE ricevuta > ? ORDER BY ricevuta LIMIT 5000`, da) });
    }
    case 'GET /api/emesse': return risposta({ emesse: (await db.tutte<any>(`SELECT json FROM emesse WHERE registrata > ? ORDER BY registrata LIMIT 4000`, ora - 200 * GIORNO)).map((r) => JSON.parse(r.json)) });
    case 'POST /api/chiavi-sensori': { const b = await corpo(req, 2000), t = 'om_' + casuale(24), id = casuale(9); await db.esegui(`INSERT INTO chiavi_sensori (id, nome, impronta, creata) VALUES (?, ?, ?, ?)`, id, String(b.nome ?? 'Sensori').slice(0, 60), await impronta(t), ora); return risposta({ id, chiave: t }); }
    case 'DELETE /api/chiavi-sensori': await db.esegui(`UPDATE chiavi_sensori SET revocata = ? WHERE id = ?`, ora, u.searchParams.get('id') ?? ''); return risposta({ ok: true });
    case 'DELETE /api/dispositivi': { const id = u.searchParams.get('id') ?? d.id; await db.lotto([[`UPDATE dispositivi SET revocato = ? WHERE id = ?`, [ora, id]], [`DELETE FROM iscrizioni WHERE dispositivo = ?`, [id]]]); return risposta({ ok: true }); }
    case 'POST /api/push/iscrizione': {
      const b = await corpo(req, 5000), k = b.keys ?? {}; if (!endpointValido(b.endpoint, am.origini?.push) || !/^[\w-]{80,100}={0,2}$/.test(k.p256dh ?? '') || !/^[\w-]{20,30}={0,2}$/.test(k.auth ?? '')) no(400, 'Iscrizione non valida');
      await db.lotto([[`DELETE FROM iscrizioni WHERE dispositivo = ? AND endpoint <> ?`, [d.id, b.endpoint]], [`INSERT INTO iscrizioni (id, dispositivo, endpoint, p256dh, auth, creata) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET dispositivo = excluded.dispositivo, p256dh = excluded.p256dh, auth = excluded.auth, errori = 0`, [casuale(9), d.id, b.endpoint, k.p256dh, k.auth, ora]]]);
      return risposta({ ok: true });
    }
    case 'DELETE /api/push/iscrizione': await db.esegui(`DELETE FROM iscrizioni WHERE dispositivo = ?`, d.id); return risposta({ ok: true });
    case 'POST /api/push/prova': {
      if (!(await conta(db, ora, 'prove', 1, 30))) no(429, 'Troppe prove per oggi');
      const id = await accoda(db, ora, { chiave: `prova:${ora}`, tipo: 'prova', titolo: 'Notifica di prova', corpo: 'Gli avvisi arrivano anche ad app chiusa. Tocca per aprire OrtoMeteo.', pagina: '#impostazioni', urgente: true, scade: ora + 10 * 60000, azioni: [] });
      await consegna(am, ora); return risposta(await db.una(`SELECT id, stato, errore, inviata, ricevuta FROM notifiche WHERE id = ?`, id));
    }
    case 'POST /api/push/ricevuta': { const b = await corpo(req, 1000); await db.esegui(`UPDATE notifiche SET ricevuta = COALESCE(ricevuta, ?) WHERE id = ?`, ora, String(b.id)); return risposta({ ok: true }); }
    case 'GET /api/notifica': return risposta(await db.una(`SELECT id, stato, errore, inviata, ricevuta FROM notifiche WHERE id = ?`, u.searchParams.get('id') ?? ''));
    case 'POST /api/aggiorna': { if (!(await conta(db, ora, 'aggiorna', 1, 200))) no(429, 'Troppi aggiornamenti per oggi'); return risposta({ lavoro: await passo(am) }); }
    case 'POST /api/pianta/chiave': { const b = await corpo(req, 1000); if (!/^[\w-]{10,80}$/.test(b.chiave ?? '')) no(400, 'La chiave Pl@ntNet non sembra valida'); await scriviMeta(db, 'plantnet', await cifra(am.codice!, b.chiave)); return risposta({ ok: true }); }
    case 'DELETE /api/pianta/chiave': await db.esegui(`DELETE FROM meta WHERE k = 'plantnet'`); return risposta({ ok: true });
    case 'POST /api/pianta/identifica': return identifica(req, am, ora);
    case 'GET /api/esporta': return risposta({ app: 'ortometeo', esportato: ora, righe: (await db.tutte<any>(`SELECT tipo, id, json, aggiornato FROM righe`)).map((r) => ({ ...r, json: undefined, dati: JSON.parse(r.json) })), misure: await db.tutte(`SELECT sensore, t, v FROM misure ORDER BY t LIMIT 100000`), emesse: (await db.tutte<any>(`SELECT json FROM emesse`)).map((r) => JSON.parse(r.json)) });
    case 'DELETE /api/tutto': await db.lotto(['righe', 'serie', 'emesse', 'osservazioni', 'stazioni', 'misure', 'chiavi_sensori', 'iscrizioni', 'notifiche', 'lavori', 'consumi', 'dispositivi'].map((t) => [`DELETE FROM ${t}`, []])); await db.esegui(`DELETE FROM meta WHERE k <> 'schema'`); return risposta({ ok: true });
  }
  return no(404, 'Indirizzo non trovato');
}

/** Riceve una lettura o un elenco: { sensore, valore, unita?, istante? }. */
async function misure(req: Request, am: Ambiente, ora: number): Promise<Response> {
  const { db } = am, t = portatore(req), k = t ? await db.una<any>(`SELECT id FROM chiavi_sensori WHERE impronta = ? AND revocata IS NULL`, await impronta(t)) : null; if (!k) no(401, 'Chiave del sensore mancante o revocata');
  const b = await corpo(req, 200000), a: any[] = Array.isArray(b) ? b : Array.isArray(b.misure) ? b.misure : [b]; if (a.length > 500) no(413, 'Al massimo 500 misure per volta');
  if (!(await conta(db, ora, 'misure', a.length, 20000))) no(429, 'Troppe misure per oggi');
  const s = new Map((await db.tutte<any>(`SELECT id, json FROM righe WHERE tipo = 'sensore'`)).map((r) => [r.id as string, JSON.parse(r.json) as Sensore])), st: any[][] = [], scartate: { indice: number; motivo: string }[] = []; const visti = new Set<string>(); let doppie = 0;
  a.forEach((m, i) => {
    const se = s.get(m?.sensore); if (!se || se.eliminato) return scartate.push({ indice: i, motivo: 'Sensore sconosciuto' });
    const v0 = typeof m.valore === 'string' && /^-?\d+([.,]\d+)?$/.test(m.valore.trim()) ? Number(m.valore.replace(',', '.')) : m.valore; if (typeof v0 !== 'number' || !Number.isFinite(v0)) return scartate.push({ indice: i, motivo: 'Valore assente o non numerico' });
    const v = converti(se.tipo, v0, m.unita ?? se.unita); if (v == null) return scartate.push({ indice: i, motivo: `Unità non prevista: ${m.unita}` });
    const q = m.istante == null ? ora : typeof m.istante === 'number' ? (m.istante < 1e11 ? m.istante * 1000 : m.istante) : dataOra(String(m.istante), istante); if (q == null || q > ora + 10 * 60000 || q < ora - 31 * GIORNO) return scartate.push({ indice: i, motivo: 'Orario non valido' });
    const c = `${se.id}|${Math.round(q / 1000)}`; if (visti.has(c)) { doppie++; return; } visti.add(c);
    st.push([se.id, Math.round(q / 1000) * 1000, v, JSON.stringify({ valore: m.valore, unita: m.unita ?? se.unita }), ora]);
  });
  const prima = (await db.una<any>(`SELECT COUNT(*) AS n FROM misure`))!.n; if (st.length) await molte(db, 'misure', ['sensore', 't', 'v', 'grezzo', 'ricevuta'], st, `ON CONFLICT (sensore, t) DO NOTHING`); const dopo = (await db.una<any>(`SELECT COUNT(*) AS n FROM misure`))!.n;
  await db.esegui(`UPDATE chiavi_sensori SET usata = ? WHERE id = ?`, ora, k.id); if (dopo > prima) await sporca(db);
  return risposta({ accettate: dopo - prima, doppie: doppie + st.length - (dopo - prima), scartate });
}

async function identifica(req: Request, am: Ambiente, ora: number): Promise<Response> {
  const imp = await impostazioni(am.db); if (!imp.ia) no(403, 'Il riconoscimento con IA è spento');
  if (req.headers.get('x-consenso') !== 'foto-confermate') no(400, 'Manca la conferma di invio delle foto');
  const c = await meta(am.db, 'plantnet'), chiave = c && am.codice ? await decifra(am.codice, c) : null; if (!chiave) no(409, 'Manca la chiave Pl@ntNet');
  if (Number(req.headers.get('content-length') ?? 0) > 12_000_000) no(413, 'Foto troppo grandi');
  const f = await req.formData(), foto = f.getAll('foto').filter((x): x is File => typeof x !== 'string'), organi = f.getAll('organo').map(String);
  if (!foto.length || foto.length > 5) no(400, 'Servono da una a cinque foto della stessa pianta');
  if (!(await conta(am.db, ora, 'plantnet', 1, 450))) no(429, 'Quota giornaliera di riconoscimenti terminata: usa la guida manuale');
  const x = new FormData(); for (let i = 0; i < foto.length; i++) {
    const b = new Uint8Array(await foto[i]!.arrayBuffer()), jpg = b[0] === 0xff && b[1] === 0xd8; if (!jpg) no(415, 'Sono accettate solo foto JPEG');
    x.append('images', new Blob([togliMetadati(b) as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), `foto${i + 1}.jpg`); x.append('organs', ['leaf', 'flower', 'fruit', 'bark'].includes(organi[i]!) ? organi[i]! : 'auto');
  }
  let r: Response; try { r = await am.fetch(`${am.origini?.plantnet ?? 'https://my-api.plantnet.org'}/v2/identify/all?api-key=${encodeURIComponent(chiave!)}&lang=it&nb-results=3`, { method: 'POST', body: x, signal: AbortSignal.timeout(30000) }); } catch { return no(502, 'Pl@ntNet non risponde: usa la guida manuale'); }
  if (r.status === 404) return risposta({ candidati: [], nota: 'Pl@ntNet non ha riconosciuto una pianta in queste foto.' });
  if (r.status === 401 || r.status === 403) no(409, 'Pl@ntNet ha rifiutato la chiave: controllala nelle impostazioni'); if (r.status === 429) no(429, 'Quota Pl@ntNet terminata per oggi: usa la guida manuale'); if (!r.ok) no(502, `Pl@ntNet ha risposto con errore ${r.status}: usa la guida manuale`);
  const j: any = await r.json();
  return risposta({ candidati: (j.results ?? []).slice(0, 3).map((k: any) => ({ punteggio: Number(k.score) || 0, scientifico: String(k.species?.scientificNameWithoutAuthor ?? ''), comuni: (k.species?.commonNames ?? []).slice(0, 3).map(String), famiglia: String(k.species?.family?.scientificNameWithoutAuthor ?? '') })), restanti: typeof j.remainingIdentificationRequests === 'number' ? j.remainingIdentificationRequests : null, attribuzione: 'Identificazione basata su Pl@ntNet, https://plantnet.org' });
}
