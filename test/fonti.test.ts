import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leggiOsservazioni, urlOsservazioni } from '../src/nucleo/fonti/meteohub.ts';
import { abbina, leggiAnagrafe, leggiPiogge, leggiTemperature, pulisci } from '../src/nucleo/fonti/umbria.ts';
import { leggiEmissione, leggiPrevisione, urlPrevisione, variabili, ID_MODELLI } from '../src/nucleo/fonti/openmeteo.ts';
import { dataOra, leggiCSV, numero, scriviCSV } from '../src/nucleo/fonti/csv.ts';
import { controlla, daContatore, daIntensita, daIntervalli, statoSensore } from '../src/nucleo/qualita.ts';
import { accoppia, comeCorrezione, estremiGiornalieri, valutaCorrezione } from '../src/nucleo/verifica.ts';
import { candidati } from '../src/nucleo/guida.ts';
import { CATALOGO, conArticolo, etichetta, FONTI, soglie } from '../src/nucleo/catalogo.ts';
import { daData, istante, ORA } from '../src/nucleo/tempo.ts';
import type { Osservazione, Sensore } from '../src/nucleo/tipi.ts';
import { gruppo } from './aiuto.ts';

test('MeteoHub: risposta reale, unità convertite, livelli idrometrici ignorati, pioggia senza doppioni', () => {
  const { stazioni, osservazioni } = leggiOsservazioni(JSON.parse(readFileSync(new URL('./campioni/meteohub.json', import.meta.url), 'utf8')));
  assert.deepEqual(stazioni.map((s) => [s.nome, s.quota]), [['La Bolsella', 696], ['Bevagna', 205]]);
  const v = (st: string, x: string) => osservazioni.filter((o) => o.st.includes(st) && o.var === x);
  assert.equal(v('42.94403', 'temp')[0]!.v, 11.5); assert.equal(v('43.04444', 'temp').at(-1)!.v, 5); assert.equal(v('43.04444', 'raffica')[0]!.v, 40);
  const p = v('42.94403', 'pioggia'); assert.deepEqual(p.map((o) => [new Date(o.t).toISOString().slice(11, 16), o.v, o.dur]), [['09:00', 0.2, 120], ['10:00', 0.2, 60]]);
  const u = new URL(urlOsservazioni('termo', Date.UTC(2026, 11, 26, 8), Date.UTC(2026, 11, 26, 9), 42.9945, 12.5822, 10)); assert.match(u.searchParams.get('q')!, /reftime: >=2026-12-26 08:00,<=2026-12-26 09:00;product:B12101 or B13003;license:CCBY_COMPLIANT/);
});

test('Open Data Umbria: Cannara ha pluviometro e idrometro ma non un termometro', () => {
  const st = '_id,ID_STAZIONE,NOME_STAZIONE,LAT,LON,LOCALITA,COMUNE,PROVINCIA\r\n28,354500,Cannara,42.99583333,12.58416667,CANNARA,CANNARA,PG\n8,485000,Calvi dell&#39;Umbria,42.41611111,12.56138889,SAN PAOLO,CALVI DELL\'UMBRIA,TR\n105,26500,Citt&agrave di Castello,43.46138889,12.25138889,CITT&Agrave; DI CASTELLO,CITT&Agrave; DI CASTELLO,PG\n97,45300,Ponte Nuovo di Torgiano,43.01027778,12.42916667,PONTENUOVO,TORGIANO,PG\n';
  const se = '_id,ID_STAZIONE,ID_SENSORE,STRUMENTO,TIPO_STRUMENTO,UNITA_MISURA,STATO_SENSORE\r\n13,354500,12869,Pluviometro,Pluviometro,mm,1\n142,354500,12868,Idrometro,Idrometro,m,1\n155,354500,512868,Idrometro,Portata,mc/s,1\n405,354500,12870,,,,1\n173,45300,12777,Termometro aria,Termometro aria,Â°C,1\n';
  const a = leggiAnagrafe(st, se), c = a.find((s) => s.nome === 'Cannara')!;
  assert.deepEqual(c.sensori.map((s) => s.tipo), ['Pluviometro', 'Idrometro', 'Portata']); assert.ok(!c.sensori.some((s) => /Termometro/.test(s.tipo)));
  assert.equal(a.find((s) => s.id === '485000')!.nome, "Calvi dell'Umbria"); assert.equal(a.find((s) => s.id === '26500')!.nome, 'Città di Castello'); assert.equal(pulisci('CITTÃ€'), 'CITTÀ'); assert.equal(a.find((s) => s.id === '45300')!.sensori[0]!.unita, '°C');
  assert.equal(abbina('Ponte Nuovo di Torg.', 43.0089, 12.42546, a)!.id, '45300'); assert.equal(abbina('Cannara', 43.4, 12.5, a), null);
  assert.throws(() => leggiAnagrafe('a,b\n1,2', se), /colonna/);
});

test('Open Data Umbria: righe segnaposto di dicembre e valori NA scartati', () => {
  const r = (M: number, G: number, a: string, b: string) => ({ ANNO: 2026, MESE: M, GIORNO: G, MINDAY: a, MAXDAY: b });
  const x = leggiTemperature({ result: { records: [r(11, 29, '6.3', '11'), r(11, 30, '3.5', '10.2'), r(12, 1, '3.7', '3.7'), ...Array.from({ length: 5 }, () => r(12, 12, 'NA', 'NA'))] } });
  assert.deepEqual(x.giorni.map((g) => g.data), ['2026-11-29', '2026-11-30']); assert.equal(x.scartate, 6);
  assert.equal(leggiPiogge({ result: { records: [{ ANNO: 2026, MESE: 9, GIORNO: 10, CUMDAY: 25.4 }] } }).giorni[0]!.mm, 25.4);
});

test('Open-Meteo: nessun modello IA, coda vuota tagliata, null mai zero', () => {
  assert.ok(ID_MODELLI.every((m) => !/ai|weathernext|graphcast|seamless|best/i.test(m.replace('italia', '')))); assert.ok(!variabili('ncep_gfs_global').includes('tsuolo')); assert.ok(variabili('ecmwf_ifs').includes('prob'));
  const u = new URL(urlPrevisione('ecmwf_ifs', 42.99, 12.58, 195)); assert.equal(u.searchParams.get('models'), 'ecmwf_ifs'); assert.equal(u.searchParams.get('timezone'), 'GMT');
  const s = leggiPrevisione({ elevation: 195, hourly: { time: [0, 3600, 7200, 10800], temperature_2m: [1, 2, null, null], precipitation_ecmwf_ifs: [0, null, null, null] } }, 'ecmwf_ifs', 1, 2);
  assert.equal(s.n, 2); assert.deepEqual(s.var.pioggia, [0, null]); assert.equal(s.var.nubi, undefined);
  assert.throws(() => leggiPrevisione({ error: true, reason: 'x' }, 'ecmwf_ifs', 1, 2), /x/); const E = 1798243200000; assert.equal(leggiEmissione({ last_run_initialisation_time: 1798243200 }, E + 5 * ORA), E); assert.equal(leggiEmissione({ last_run_initialisation_time: 1798243200 }, E + 200 * ORA), null, 'un orario di mesi fa non è una corsa'); assert.equal(leggiEmissione({}, E), null);
});

const L = (t: number, v: number) => ({ t: t * ORA, v });
test('caso 5: pluviometro duplicato, contatore azzerato, valori impossibili', () => {
  const r = daContatore([L(0, 10), L(1, 12), L(1, 12), L(2, 12.4), L(3, 0.6), L(4, 0.6)]);
  assert.equal(r.doppioni, 1); assert.equal(r.azzeramenti, 1); assert.deepEqual(r.intervalli.map((i) => i.mm), [2, 0.4, 0.6, 0]);
  assert.equal(daContatore([L(0, 0), L(1, 900)]).intervalli[0]!.q, 'scartata');
  const i = daIntervalli([{ t: 600000, v: 0.2 }, { t: 600000, v: 0.2 }, { t: 1200000, v: 0.4 }], 10); assert.equal(i.doppioni, 1); assert.equal(i.intervalli.reduce((s, x) => s + x.mm, 0).toFixed(1), '0.6');
  assert.equal(daIntensita([L(0, 6), L(0.5, 0)], 30).intervalli[0]!.mm, 3, 'mm/h non sono mm');
});
test('controllo qualità: salto, sensore bloccato, futuro, doppione', () => {
  const o = (t: number, v: number): Osservazione => ({ st: 'x', var: 'temp', t: t * ORA, v, q: 'valida' });
  const r = controlla([o(0, 5), o(0, 5), o(0.5, 16), o(1, 5.5), o(100, 5)], 2 * ORA); assert.equal(r.length, 4); assert.equal(r[1]!.q, 'sospetta'); assert.equal(r.at(-1)!.q, 'scartata');
  assert.equal(controlla(Array.from({ length: 10 }, (_, i) => o(i, 7.1)), 20 * ORA).at(-1)!.q, 'sospetta');
  const s = { frequenzaMin: 10, inPausa: false } as Sensore; assert.equal(statoSensore(s, 0, 5 * ORA), 'offline'); assert.equal(statoSensore(s, 0, 20 * 60000), 'attivo'); assert.equal(statoSensore({ ...s, inPausa: true }, 0, 0), 'in_pausa');
});
test('CSV: separatori, numeri italiani, date, formule neutralizzate', () => {
  assert.deepEqual(leggiCSV('a;b\n"x;1";2,5\n'), [['a', 'b'], ['x;1', '2,5']]); assert.equal(numero('1.234,5'), 1234.5); assert.equal(numero(''), null); assert.equal(numero('n.d.'), null);
  assert.equal(dataOra('26/12/2026 16:30', istante), daData('2026-12-26', 16, 30)); assert.equal(dataOra('2026-12-26T15:30:00Z', istante), daData('2026-12-26', 16, 30)); assert.equal(dataOra('31/13/2026', istante), null); assert.equal(dataOra('31/02/2026 12:00', istante), null); assert.equal(dataOra('29/02/2028', istante), daData('2028-02-29', 0));
  assert.match(scriviCSV([['=cmd()', 1.5]]), /'=cmd\(\);1,5/);
});
test('verifica: soglia di 30 confronti, prova su date tenute da parte, gelate mancate', () => {
  const c = (n: number, f: (i: number) => [number, number]) => Array.from({ length: n }, (_, i) => { const [p, o] = f(i); return { data: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), prev: p, oss: o }; });
  assert.equal(valutaCorrezione(c(20, (i) => [i % 5, (i % 5) - 2]), 30)!.applicabile, false);
  const ok = valutaCorrezione(c(60, (i) => [i % 7, (i % 7) - 2]), 30)!; assert.equal(ok.scarto, -2); assert.equal(ok.erroreCon, 0); assert.equal(ok.applicabile, true); assert.ok(ok.mancateSenza > 0 && ok.mancateCon === 0);
  const no = valutaCorrezione(c(60, (i) => [2, i < 42 ? 4 : i % 2 ? -1 : 5]), 30)!; assert.equal(no.applicabile, false);
  const pericolo = valutaCorrezione(c(100, (i) => [i < 70 ? 5 : i % 10 === 0 ? -0.5 : 4, i < 70 ? 7 : i % 10 === 0 ? -0.4 : 6]), 30)!; assert.equal(pericolo.applicabile, false); assert.match(pericolo.motivo, /gelate/);
  assert.equal(comeCorrezione(ok, 'orto', 'notte', 'Bastia', false, false).applicata, false); assert.match(comeCorrezione(ok, 'orto', 'notte', 'Bastia', false, false).motivo, /stazione esterna/);
  const e = estremiGiornalieri(Date.UTC(2026, 0, 1, 23), Array.from({ length: 24 }, (_, i) => i), 'min'); assert.deepEqual([...e], [['2026-01-02', 0]]); assert.equal(accoppia(e, [{ data: '2026-01-02', v: 1 }, { data: '2026-01-03', v: 1 }]).length, 1);
});
test('catalogo: 20 voci, ogni soglia ha una fonte, i criteri dell’app sono dichiarati', () => {
  assert.ok(CATALOGO.length >= 20); for (const id of ['cipolla', 'aglio', 'pomodoro', 'peperone', 'melanzana', 'zucchina', 'cetriolo', 'lattuga', 'cavolo', 'fagiolino', 'fragola', 'basilico', 'rosmarino', 'salvia', 'geranio', 'ortensia', 'rosa', 'lavanda', 'limone', 'olivo']) assert.ok(CATALOGO.some((s) => s.id === id), id);
  for (const s of CATALOGO) { assert.match(s.rhsUrl, /^https:\/\/www\.rhs\.org\.uk\/plants\/\d+/); for (const f of [s.caldo.fonte, s.gelo?.fonte, ...Object.values(s.geloFasi ?? {}).map((x) => x!.fonte)]) if (f) assert.ok(FONTI[f], f); assert.ok(soglie(gruppo({ specie: s.id })).gelo); }
  assert.equal(soglie(gruppo({ specie: 'fragola', fase: 'fioritura' })).gelo!.v, -0.6); assert.equal(soglie(gruppo({ specie: 'fragola', fase: 'riposo' })).gelo!.v, -17.5); assert.ok(soglie(gruppo({ specie: 'olivo', contenitore: 'vaso' })).gelo!.v > soglie(gruppo({ specie: 'olivo' })).gelo!.v);
  assert.equal(soglie(gruppo({ soglie: { gelo: 2 } })).gelo!.v, 2);
  assert.equal(conArticolo({ specie: 'geranio', nome: '', quantita: 3 }), 'i 3 gerani'); assert.equal(conArticolo({ specie: 'ortensia', nome: '', quantita: 1 }), 'l’ortensia'); assert.equal(etichetta({ specie: 'lattuga', nome: '', quantita: 20 }), '20 lattughe'); assert.equal(etichetta({ specie: 'rosa', nome: 'Rosa della nonna', quantita: 2 }), 'Rosa della nonna (2)');
});
test('caso 8: guida manuale: identifica, ammette l’incertezza, prevede la specie sconosciuta', () => {
  const r = candidati({ portamento: 'cespuglio', foglia: 'aghiforme', odore: 'balsamico', fiore: 'nessuno' }); assert.deepEqual(r.elenco.slice(0, 2).map((c) => c.specie.id).sort(), ['lavanda', 'rosmarino']); assert.equal(r.incerta, true);
  const f = candidati({ portamento: 'erbacea', foglia: 'trifogliata', margine: 'dentato', disposizione: 'basali', fiore: 'bianco' }); assert.equal(f.elenco[0]!.specie.id, 'fragola'); assert.equal(f.incerta, false);
  assert.equal(candidati({ portamento: 'albero', foglia: 'composta', odore: 'pungente', fiore: 'azzurro', spine: 'si' }).incerta, true);
});
test('MeteoHub: finestre di al massimo 3 giorni, a ore intere, senza buchi', async () => { const { finestre } = await import('../src/nucleo/fonti/meteohub.ts'); const H = 3600000, a = Date.UTC(2026, 11, 26, 13, 17), da = a - 7 * 24 * H, f = finestre(da, a); assert.equal(f.length, 3); assert.ok(f[0]![0] <= da && f.at(-1)![1] === a); f.forEach(([x, y], i) => { assert.ok(y - x <= 3 * 24 * H); assert.equal(x % H, 0); if (i) assert.equal(x, f[i - 1]![1]); }); });
test('MeteoHub: un’ora di pioggia letta a metà non sostituisce quella completa', async () => { const { piuCompleta } = await import('../src/nucleo/fonti/meteohub.ts'); const o = (v: number, dur: number) => ({ st: 'a', var: 'pioggia' as const, t: 1, v, dur, q: 'valida' as const }); assert.equal(piuCompleta(o(3, 3600), o(0.2, 60)).v, 3); assert.equal(piuCompleta(o(1, 600), o(3, 3600)).v, 3); assert.equal(piuCompleta(undefined, o(1, 60)).v, 1); });
test('MeteoHub: quota mancante nella risposta dal vivo ricavata dall’elenco; la montagna conta quasi nulla, la quota ignota non si usa', async () => {
  const { quadroStazioni } = await import('../src/nucleo/previsione.ts'), ora = Date.UTC(2026, 11, 26, 13), st = (n: string, lat: number, lon: number, net = 'dpcn-umbria') => ({ stat: { lat, lon, net, details: [{ var: 'B01019', val: n }] }, prod: [{ var: 'B12101', lev: '103,2000,0,0', trange: '254,0,0', val: [{ val: 285, ref: '2026-12-26T12:50:00', rel: 1 }] }] });
  const r = leggiOsservazioni({ data: [st('Bevagna', 42.94403, 12.63867), st('La Bolsella', 43.04444, 12.65833), st('Orto di Ugo', 42.99, 12.58, 'mnw')] }); assert.deepEqual(r.stazioni.map((s) => s.quota), [205, 696, null]);
  const q = quadroStazioni(r.stazioni, r.osservazioni, [], 42.9945, 12.5822, null, ora).schede, di = (n: string) => q.find((s) => s.stazione.nome === n)!; assert.equal(di('Bevagna').impiego, 'usata'); assert.ok(di('Bevagna').peso > 0.99); assert.ok(di('La Bolsella').peso < 0.01); assert.equal(di('Orto di Ugo').impiego, 'contesto');
});
