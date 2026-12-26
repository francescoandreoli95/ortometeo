import test from 'node:test';
import assert from 'node:assert/strict';
import type { DB } from '../src/server/archivio.ts';
import { gestisci } from '../src/server/app.ts';
import { passo, type Ambiente } from '../src/server/lavori.ts';
import { daData, hhmm, ORA } from '../src/nucleo/tempo.ts';
import { gruppo, imp, zona, type Scenario } from './aiuto.ts';
import { Mondo } from './finti.ts';

const gelo: Scenario = { min: -3, max: 9, nubi: 5, vento: 2 }, mite: Scenario = { min: 12, max: 18, nubi: 90, vento: 5 };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10]), Buffer.from('Exif\0\0GPSxxxx'), Buffer.from([0xff, 0xdb, 0x00, 0x04, 1, 2, 0xff, 0xda, 0x00, 0x02, 9, 9, 0xff, 0xd9])]);

export function suite(nome: string, crea: () => Promise<{ db: DB; chiudi(): Promise<void> | void }>) {
  const prepara = async (ora: number, s: Scenario, codice: string | undefined = 'codice-lungo-di-prova') => {
    const { db: vero, chiudi } = await crea(), conto = { ora: 0, max: 0, rete: 0 }, piu = () => { conto.max = Math.max(conto.max, ++conto.ora); };
    const db: DB = { tutte: (...a) => (piu(), vero.tutte(...a)) as any, una: (...a) => (piu(), vero.una(...a)) as any, esegui: (...a) => (piu(), vero.esegui(...a)), lotto: (x) => { x.forEach(piu); return vero.lotto(x); } };
    const m = new Mondo(ora, s), am: Ambiente = { db, codice, adesso: () => m.ora, fetch: m.fetch as any };
    const api = async (metodo: string, via: string, dati?: any, token?: string, testate: Record<string, string> = {}) => { const r = await gestisci(new Request('https://orto.example' + via, { method: metodo, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...testate }, ...(dati === undefined ? {} : { body: dati instanceof FormData ? dati : JSON.stringify(dati) }) }), am); return { stato: r.status, j: (await r.json().catch(() => null)) as any }; };
    const abbina = async () => (await api('POST', '/api/abbina', { codice, nome: 'iPhone' })).j.token as string;
    const avanza = async (minuti: number, passoMin = 5) => { const f = m.ora + minuti * 60000; const l: string[] = []; while (m.ora < f) { m.ora += passoMin * 60000; conto.ora = 0; const r0 = m.richieste.length; l.push(await passo(am)); conto.rete = Math.max(conto.rete, m.richieste.length - r0); } return l; };
    return { m, am, api, abbina, avanza, chiudi, conto };
  };
  const giardino = (o: any = {}, extra: any[] = []) => ({ righe: [{ tipo: 'impostazioni', id: 'uniche', aggiornato: 1, dati: imp({ notifiche: { ...imp().notifiche, attive: true, ...o } }) }, { tipo: 'zona', id: 'orto', aggiornato: 1, dati: zona({ ricovero: 'si' }) }, { tipo: 'gruppo', id: 'g1', aggiornato: 1, dati: { ...gruppo({ specie: 'geranio', quantita: 3, contenitore: 'vaso', vasoSpostabile: 'si' }), note: 'SEGRETO', foto: ['f1'] } }, ...extra] });

  test(`${nome}: abbinamento, codice errato, blocco dopo 5 tentativi, revoca`, async () => {
    const s = await prepara(daData('2026-12-26', 9), gelo);
    assert.deepEqual(Object.keys((await s.api('GET', '/api/stato')).j).sort(), ['app', 'configurato', 'versione'], 'senza abbinamento non si vede nulla');
    assert.equal((await s.api('POST', '/api/sincronizza', { righe: [] })).stato, 401);
    const t = await s.abbina(); assert.ok(t.length > 30); assert.equal((await s.api('GET', '/api/stato', undefined, t)).j.dispositivo, 'iPhone');
    for (let i = 0; i < 5; i++) assert.equal((await s.api('POST', '/api/abbina', { codice: 'sbagliato' })).stato, 403);
    assert.equal((await s.api('POST', '/api/abbina', { codice: 'codice-lungo-di-prova' })).stato, 429);
    await s.api('DELETE', '/api/dispositivi', undefined, t); assert.equal((await s.api('GET', '/api/stato', undefined, t)).stato, 401);
    await s.chiudi(); const z = await prepara(1, gelo, 'corto'); assert.equal((await z.api('POST', '/api/abbina', { codice: 'corto' })).stato, 503); await z.chiudi();
  });

  test(`${nome}: app chiusa: riepilogo cifrato almeno 90 minuti prima del tramonto, nessun doppione, conferma di ricezione`, async () => {
    const s = await prepara(daData('2026-12-26', 9), gelo), t = await s.abbina();
    await s.api('POST', '/api/sincronizza', giardino(), t); assert.equal((await s.api('POST', '/api/push/iscrizione', s.m.iscrizione(), t)).stato, 200);
    assert.equal((await s.api('POST', '/api/push/iscrizione', { endpoint: 'https://interno.example/x', keys: s.m.iscrizione().keys }, t)).stato, 400, 'solo servizi push noti');
    const l = await s.avanza(13 * 60); assert.ok(s.conto.max <= 45 && s.conto.rete <= 10, `entro i limiti gratuiti: ${JSON.stringify(s.conto)}`);
    assert.ok(['modello|*|ecmwf_ifs', 'osservazioni|termo', 'piano', 'archivio'].every((x) => l.includes(x)), [...new Set(l)].join());
    const r = s.m.push.filter((p) => /Sposta al riparo i 3 gerani entro le 16:30/.test(p.dati.corpo)); assert.equal(r.length, 1, JSON.stringify(s.m.push.map((p) => [hhmm(p.t), p.dati.titolo])));
    assert.ok(['15:00', '15:05', '15:10'].includes(hhmm(r[0]!.t)), hhmm(r[0]!.t)); assert.match(r[0]!.dati.pagina, /^#azione=gelo%3Aorto%3A2026-12-26/); assert.ok(r[0]!.ttl > 0 && r[0]!.ttl <= 3 * 3600);
    let st = (await s.api('GET', '/api/stato', undefined, t)).j; const n = st.notifiche.find((x: any) => x.tipo === 'riepilogo'); assert.equal(n.stato, 'accettata'); assert.equal(n.ricevuta, null, 'accettata non vuol dire ricevuta');
    await s.api('POST', '/api/push/ricevuta', { id: n.id }, t); st = (await s.api('GET', '/api/stato', undefined, t)).j; assert.ok(st.notifiche.find((x: any) => x.id === n.id).ricevuta > 0);
    assert.ok(st.lavori.every((x: any) => !x.errore)); assert.ok(st.consumi.find((c: any) => c.fonte === 'open-meteo').n < 100, 'poche chiamate al giorno');
    const chiave = (await s.am.db.una<any>(`SELECT json FROM righe WHERE tipo = 'gruppo'`))!.json; assert.doesNotMatch(chiave, /SEGRETO|f1/, 'note e foto non arrivano al servizio');
    assert.ok(!JSON.stringify(await s.am.db.tutte(`SELECT * FROM meta`)).includes('"d":'), 'chiave privata cifrata');
    await s.chiudi();
  });

  test(`${nome}: servizio push in errore: riprova; iscrizione scaduta: rimossa; avviso scaduto: mai inviato`, async () => {
    const s = await prepara(daData('2026-12-26', 14, 30), gelo), t = await s.abbina(); await s.api('POST', '/api/sincronizza', giardino(), t); await s.api('POST', '/api/push/iscrizione', s.m.iscrizione(), t);
    s.m.pushStato = 503; await s.avanza(50); assert.equal(s.m.push.length, 0); s.m.pushStato = 201; await s.avanza(40); assert.equal(s.m.push.length, 1);
    s.m.pushStato = 410; const p = (await s.api('POST', '/api/push/prova', {}, t)).j; assert.equal(p.stato, 'non_consegnata'); assert.equal((await s.api('GET', '/api/stato', undefined, t)).j.iscrizioni, 0);
    await s.chiudi();
    const q = await prepara(daData('2026-12-26', 14, 30), gelo), u = await q.abbina(); await q.api('POST', '/api/sincronizza', giardino(), u); await q.api('POST', '/api/push/iscrizione', q.m.iscrizione(), u); q.m.pushStato = 503; await q.avanza(50); q.m.ora = daData('2026-12-26', 19); q.m.pushStato = 201; const prima = q.m.push.length; await passo(q.am);
    assert.equal(q.m.push.slice(prima).filter((x) => /16:30/.test(x.dati.corpo)).length, 0); await q.chiudi();
  });

  test(`${nome}: fonti irraggiungibili: errore visibile, nuovo tentativo, mai «nessun intervento»`, async () => {
    const s = await prepara(daData('2026-12-26', 12), gelo), t = await s.abbina(); s.m.rotto = true; await s.api('POST', '/api/sincronizza', giardino(), t); await s.api('POST', '/api/push/iscrizione', s.m.iscrizione(), t);
    await s.avanza(4 * 60); const st = (await s.api('GET', '/api/stato', undefined, t)).j; assert.ok(st.lavori.some((l: any) => /rete assente/.test(l.errore ?? '')));
    assert.ok(s.m.push.length >= 1); assert.ok(s.m.push.every((p) => /non valutabile|insufficienti/i.test(p.dati.corpo + p.dati.titolo)));
    await s.chiudi();
  });

  test(`${nome}: allarme rientrato e giornata tranquilla`, async () => {
    const s = await prepara(daData('2026-12-26', 13), gelo), t = await s.abbina(); await s.api('POST', '/api/sincronizza', giardino({ frequenza: 'solo_intervento' }), t); await s.api('POST', '/api/push/iscrizione', s.m.iscrizione(), t);
    await s.avanza(3 * 60); assert.equal(s.m.push.length, 1); s.m.scenario = mite; await s.am.db.esegui(`UPDATE serie SET emissione = 1`); await s.am.db.esegui(`UPDATE lavori SET prossimo = 0 WHERE nome LIKE 'modello%'`); await s.avanza(80); assert.deepEqual(s.m.push.map((p) => p.dati.titolo).slice(1), ['Allarme rientrato']);
    await s.chiudi();
  });

  test(`${nome}: misure da sensori: unità, doppioni, valori assenti, chiave revocata`, async () => {
    const ora = daData('2026-07-20', 10), s = await prepara(ora, { min: 18, max: 30 }), t = await s.abbina();
    const se = { id: 'pluvio', zonaId: 'orto', nome: 'Pluviometro', tipo: 'pluviometro', marca: 'Ecowitt', modello: 'WH40', unita: 'mm', altezza: 1, calScala: 1, calScarto: 0, calibrato: true, secco: null, bagnato: null, frequenzaMin: 10, modoPioggia: 'contatore', verificato: true, inPausa: false, aggiornato: 1 };
    await s.api('POST', '/api/sincronizza', giardino({}, [{ tipo: 'sensore', id: 'pluvio', aggiornato: 1, dati: se }]), t); const k = (await s.api('POST', '/api/chiavi-sensori', { nome: 'Home Assistant' }, t)).j; assert.match(k.chiave, /^om_/);
    assert.equal((await s.api('POST', '/api/misure', { sensore: 'pluvio', valore: 1 }, t)).stato, 401, 'la chiave del telefono non vale per i sensori'); assert.equal((await s.api('GET', '/api/stato', undefined, k.chiave)).stato, 401, 'la chiave del sensore non legge nulla');
    const r = (await s.api('POST', '/api/misure', { misure: [{ sensore: 'pluvio', valore: 1, unita: 'in', istante: '2026-07-20T06:00:00Z' }, { sensore: 'pluvio', valore: '26,4', istante: '2026-07-20T07:00:00Z' }, { sensore: 'pluvio', valore: 'unavailable' }, { sensore: 'altro', valore: 1 }, { sensore: 'pluvio', valore: 1, unita: 'kg' }] }, k.chiave)).j; assert.equal(r.accettate, 2); assert.equal(r.scartate.length, 3);
    assert.equal((await s.api('POST', '/api/misure', { sensore: 'pluvio', valore: 26.4, istante: '2026-07-20T07:00:00Z' }, k.chiave)).j.doppie, 1); const m = (await s.api('GET', '/api/misure?da=0', undefined, t)).j.misure; assert.deepEqual(m.map((x: any) => x.v), [25.4, 26.4]);
    await s.api('DELETE', `/api/chiavi-sensori?id=${k.id}`, undefined, t); assert.equal((await s.api('POST', '/api/misure', { sensore: 'pluvio', valore: 27 }, k.chiave)).stato, 401); await s.chiudi();
  });

  test(`${nome}: caso 8: IA spenta, chiave assente, consenso mancante, quota finita, specie incerta`, async () => {
    const s = await prepara(daData('2026-05-20', 10), mite), t = await s.abbina(); const foto = () => { const f = new FormData(); f.append('foto', new Blob([JPEG], { type: 'image/jpeg' }), 'IMG_GPS.jpg'); f.append('organo', 'leaf'); return f; }, si = { 'x-consenso': 'foto-confermate' };
    await s.api('POST', '/api/sincronizza', giardino(), t); await s.avanza(120); assert.equal((await s.api('POST', '/api/pianta/identifica', foto(), t, si)).stato, 403); assert.ok(!s.m.richieste.some((r) => /plantnet/.test(r)), 'con IA spenta nessuna chiamata');
    await s.api('POST', '/api/sincronizza', { righe: [{ tipo: 'impostazioni', id: 'uniche', aggiornato: 5, dati: imp({ ia: true }) }] }, t); assert.equal((await s.api('POST', '/api/pianta/identifica', foto(), t, si)).stato, 409);
    await s.api('POST', '/api/pianta/chiave', { chiave: '2b10abcdefghijk' }, t); assert.equal((await s.api('POST', '/api/pianta/identifica', foto(), t)).stato, 400); assert.ok(!s.m.richieste.some((r) => /plantnet/.test(r)));
    s.m.pianta.json = { results: [0.42, 0.31, 0.1, 0.05].map((score, i) => ({ score, species: { scientificNameWithoutAuthor: 'Specie ' + i, commonNames: ['nome'], family: { scientificNameWithoutAuthor: 'F' } } })), remainingIdentificationRequests: 499 };
    const r = await s.api('POST', '/api/pianta/identifica', foto(), t, si); assert.equal(r.j.candidati.length, 3); assert.equal(r.j.restanti, 499); assert.match(r.j.attribuzione, /Pl@ntNet/); assert.deepEqual(s.m.foto[0], { n: 1, exif: false, organi: ['leaf'] });
    s.m.pianta.stato = 429; const q = await s.api('POST', '/api/pianta/identifica', foto(), t, si); assert.equal(q.stato, 429); assert.match(q.j.errore, /guida manuale/); assert.ok(!JSON.stringify((await s.api('GET', '/api/stato', undefined, t)).j).includes('2b10abcdefghijk')); assert.ok(!JSON.stringify((await s.api('GET', '/api/esporta', undefined, t)).j).includes('2b10')); await s.chiudi();
  });

  test(`${nome}: sincronizzazione fra dispositivi, vince la modifica più recente, cancellazione totale`, async () => {
    const s = await prepara(daData('2026-05-20', 10), mite), a = await s.abbina(), b = await s.abbina(); await s.api('POST', '/api/sincronizza', giardino(), a); s.m.ora += 1000;
    const r = (await s.api('POST', '/api/sincronizza', { da: 0, righe: [{ tipo: 'zona', id: 'orto', aggiornato: 0, dati: zona({ nome: 'Vecchio' }) }] }, b)).j.righe; assert.equal(r.length, 3); assert.equal(r.find((x: any) => x.tipo === 'zona').dati.nome, 'Orto');
    assert.equal((await s.api('POST', '/api/sincronizza', { righe: [{ tipo: 'intruso', id: 'x', aggiornato: 1, dati: {} }] }, a)).stato, 400);
    await s.api('DELETE', '/api/tutto', undefined, a); assert.equal((await s.am.db.una<any>(`SELECT COUNT(*) AS n FROM righe`))!.n, 0); assert.equal((await s.api('GET', '/api/stato', undefined, a)).stato, 401); await s.chiudi();
  });
  void ORA;
}
