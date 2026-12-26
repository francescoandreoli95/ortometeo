import test from 'node:test';
import assert from 'node:assert/strict';
import type { Osservazione, Stazione } from '../src/nucleo/tipi.ts';
import { analisiOraria, medianaPesata, pioggiaAlCampo, quantilePesato, rugiadaDa, stima, umiditaDa, VICINANZA_MINIMA } from '../src/nucleo/analisi.ts';
import { interpola, prepara, quote, tara } from '../src/nucleo/pesatura.ts';
import { analizza, avvallato, incrocia, leggiTiff, mediaGps, puntiRiserva, urlAltimetria, utm32 } from '../src/nucleo/terreno.ts';
import { leggiMosmix, leggiNorvegia, unisciPassato, urlMosmix, urlNorvegia } from '../src/nucleo/fonti/altre.ts';
import { ID_MODELLI, ID_OPENMETEO, ID_SERVIZIO, MODELLI, variabili } from '../src/nucleo/fonti/openmeteo.ts';
import { quotaStazione, STAZIONI_QUOTATE } from '../src/nucleo/fonti/quote.ts';
import { calcolaPiano } from '../src/nucleo/piano.ts';
import { combina, giorno } from '../src/nucleo/previsione.ts';
import { daData, dataISO, ORA } from '../src/nucleo/tempo.ts';
import { gruppo, imp, serieFinta, zona } from './aiuto.ts';
import { tiffFinto } from './finti.ts';

const LA = 42.9945, LO = 12.5822, vicino = (a: number, b: number, e: number, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} non è ${b} ± ${e}`);
const l = (id: string, v: number, z: number, d: number, fiducia = 1) => ({ id, v, z, d, fiducia });

test('campo: ogni stazione conta, di più se vicina e alla stessa quota', () => {
  const r = stima([l('a', 10, 200, 7), l('b', 10.4, 195, 8), l('c', 12, 210, 25), l('d', 6, 700, 8), l('e', 9, 200, 50)], 192)!;
  assert.equal(r.pesi.size, 5); for (const p of r.pesi.values()) assert.ok(p > 0); vicino([...r.pesi.values()].reduce((x, y) => x + y, 0), 1, 1e-9);
  assert.ok(r.pesi.get('a')! > r.pesi.get('b')! && r.pesi.get('b')! > r.pesi.get('c')! && r.pesi.get('c')! > r.pesi.get('e')!); assert.ok(r.pesi.get('d')! < 0.01, 'a 700 m di quota conta pochissimo'); vicino(r.v, 10.3, 0.4);
  assert.ok(stima([l('a', 10, 200, 7, 0.7), l('b', 10, 200, 7)], 192)!.pesi.get('b')! > 0.55, 'rete pubblica prima di quella amatoriale');
});
test('campo: il gradiente con la quota viene dai dati, anche con l’inversione notturna', () => {
  const griglia = (k: number) => [150, 200, 250, 320, 400, 500, 620, 700, 180, 230].map((z, i) => l(`s${i}`, 5 + k * (z - 192), z, 10 + i * 2)); const g = stima(griglia(-0.009), 192)!, n = stima(griglia(0.008), 192)!; assert.ok(g.gradiente < -0.0075); vicino(g.v, 5, 0.15); assert.ok(n.gradiente > 0.004); vicino(n.v, 5, 0.25);
  assert.equal(stima([l('a', 3, 300, 5), l('b', 4, 200, 9)], 192)!.gradiente, -0.0065, 'con poche stazioni vale quello tipico');
});
test('campo: una stazione guasta pesa poco, quelle lontanissime da sole non bastano', () => {
  const buone = [l('a', 10, 200, 7), l('b', 10.3, 200, 8), l('c', 9.8, 200, 10), l('d', 10.1, 210, 12)], r = stima([...buone, l('x', 19, 200, 7)], 192)!; assert.ok(r.pesi.get('x')! < 0.12); vicino(r.v, 10, 1);
  assert.ok(stima([l('m', 11, 341, 61), l('n', 11, 427, 57)], 192)!.vicinanza < VICINANZA_MINIMA);
});
test('quantili pesati: con pesi uguali sono quelli normali', () => { assert.equal(medianaPesata([3, 1, 2], [1, 1, 1]), 2); assert.equal(medianaPesata([1, 2, 3, 4], [1, 1, 1, 1]), 2.5); vicino(medianaPesata([0, 0, 9], [1, 1, 5])!, 6, 0.01); assert.equal(quantilePesato([], [], 0.5), null); vicino(quantilePesato([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], Array(10).fill(1), 0.1)!, 1.5, 0.01); });
test('umidità: dal punto di rugiada e ritorno', () => { vicino(umiditaDa(10, rugiadaDa(10, 70)), 70, 0.01); vicino(rugiadaDa(20, 50), 9.3, 0.1); assert.equal(umiditaDa(5, 9), 100); });

const ST: Stazione[] = [['a', 42.944, 12.639, 205], ['b', 43.061, 12.542, 197], ['c', 42.95, 12.692, 222], ['d', 43.103, 12.538, 210]].map(([id, lat, lon, quota]) => ({ id: id as string, nome: id as string, rete: 'dpcn-umbria', lat: lat as number, lon: lon as number, quota: quota as number }));
test('ore passate: analisi solo dove ci sono almeno tre letture vicine all’ora', () => {
  const t = daData('2026-12-26', 10), o = (st: string, dt: number, v: number): Osservazione => ({ st, var: 'temp', t: t + dt, v, q: 'valida' }), m = analisiOraria(ST, [o('a', 0, 5), o('b', 600000, 5.2), o('c', -300000, 4.9), o('a', ORA, 6), o('b', ORA, 6), o('c', ORA + 1800000, 9)], LA, LO, 192, t - ORA, t + 2 * ORA); assert.deepEqual([...m.keys()], [t]); vicino(m.get(t)!, 5.1, 0.2);
});
test('pioggia al campo: media di tutti i pluviometri vicini, le ore a metà non sono zero', () => {
  const t = daData('2026-12-26', 10), o = (st: string, t: number, v: number, dur = 3600): Osservazione => ({ st, var: 'pioggia', t, v, dur, q: 'valida' }), r = pioggiaAlCampo(ST, [o('a', t, 4), o('b', t, 2), o('a', t + ORA, 1, 900), { ...o('a', t + 2 * ORA, 90), q: 'sospetta' }], LA, LO); assert.deepEqual(r.ore.map((x) => x.t), [t]); assert.ok(r.ore[0]!.mm > 3 && r.ore[0]!.mm < 4, 'la più vicina conta di più'); assert.deepEqual(r.stazioni, ['a', 'b']);
});

const sc = { min: 2, max: 12, nubi: 20, vento: 5 }, ora = daData('2026-12-26', 13), base = serieFinta('ecmwf_ifs', ora, sc), vera = (t: number) => base.var.temp![Math.round((t - base.t0) / ORA)]!, misure = new Map(Array.from({ length: 72 }, (_, i) => { const t = ora - i * ORA; return [t, vera(t)] as const; }));
const con = (m: Parameters<typeof serieFinta>[0], d: number) => { const s = serieFinta(m, ora, sc, 10); return { ...s, quota: 192, var: { ...s.var, temp: s.var.temp!.map((x) => (x == null ? x : x + d)) } }; };
test('pesi: chi sbaglia meno conta di più, nessuno sparisce, una famiglia non domina', () => {
  const tt = [con('italia_meteo_arpae_icon_2i', 0.2), con('dwd_icon_eu', 0.3), con('meteoswiss_icon_ch2', 0.1), con('dwd_icon_global', 0.2), con('ecmwf_ifs', 1), con('ncep_gfs_global', 3), con('ukmo_global_deterministic_10km', 1.2), con('met_norway', 0.8)], r = tara(tt, misure, ora, 192), w = quote(prepara(tt, r, { quota: 192, adesso: null, passate: new Map(), pioggia: [] }, ora), ora + 3 * ORA);
  assert.ok(w.get('ecmwf_ifs')! > w.get('ncep_gfs_global')!); assert.ok(w.get('ncep_gfs_global')! > 0); vicino([...w].filter(([m]) => MODELLI[m].famiglia === 'icon').reduce((a, x) => a + x[1], 0), 0.45, 0.02); vicino(r.voci.ncep_gfs_global!.errore!, 3, 0.01);
  const lontano = quote(prepara(tt, r, { quota: 192, adesso: null, passate: new Map(), pioggia: [] }, ora), ora + 6 * 24 * ORA); vicino(lontano.get('ecmwf_ifs')! / lontano.get('dwd_icon_global')!, 1.6, 0.05, 'dopo il quarto giorno valgono i pesi di partenza:');
});
test('pesi: senza misure valgono quelli di partenza e lo si sa', () => { const r = tara([con('ecmwf_ifs', 0), con('ncep_gfs_global', 0)], new Map(), ora, 192); assert.equal(r.ore, 0); assert.equal(r.voci.ecmwf_ifs!.errore, null); assert.ok(r.voci.ecmwf_ifs!.breve > r.voci.ncep_gfs_global!.breve); });
test('aggancio: adesso vale la misura, poi torna la previsione; le ore passate sono quelle misurate; mancante resta mancante', () => {
  const s = con('dwd_icon_eu', 0); s.var.temp![200] = null; const prima = JSON.stringify(s), p = prepara([s], null, { quota: 192, adesso: { temp: interpola(s, 'temp', ora)! - 4, rugiada: null }, passate: new Map([[ora - 5 * ORA, 77]]), pioggia: [{ t: ora - 2 * ORA, mm: 3.3 }] }, ora)[0]!; assert.equal(JSON.stringify(s), prima, 'l’originale non cambia');
  const d = (h: number) => interpola(p, 'temp', ora + h * ORA)! - interpola(s, 'temp', ora + h * ORA)!; vicino(d(0), -4, 0.01); assert.ok(d(3) < -2 && d(3) > -3.2); assert.ok(Math.abs(d(24)) < 0.1); assert.equal(interpola(p, 'temp', ora - 5 * ORA), 77); assert.equal(p.var.pioggia![Math.round((ora - 2 * ORA - s.t0) / ORA)], 3.3); assert.equal(p.var.temp![200], null);
  for (let i = 0; i < p.n; i++) if (p.var.temp![i] != null && p.var.rugiada![i] != null) assert.ok(p.var.rugiada![i]! <= p.var.temp![i]! + 1e-9);
});
test('quota: una previsione calcolata più in alto viene riportata al campo', () => { const s = { ...con('dwd_mosmix', 0), quota: 392 }, p = prepara([s], null, { quota: 192, adesso: null, passate: new Map(), pioggia: [] }, ora)[0]!; vicino(p.var.temp![100]! - s.var.temp![100]!, 1.3, 0.001); });
test('con molte fonti: intervallo senza estremi isolati, un solo temporale isolato non basta', () => {
  const tt = ID_MODELLI.slice(0, 12).map((m, i) => { const s = con(m, i === 0 ? -9 : i * 0.05); s.var.codice = s.var.codice!.map(() => (i === 0 ? 95 : 1)); return { ...s, pesi: { breve: 1, lungo: 1, ora } }; }), o = combina(tt, ora + ORA, ora + ORA)[0]!; assert.ok(o.temp.min > o.temp.med - 3); assert.deepEqual(o.temporali, []); assert.equal(o.tuona, false); assert.equal(giorno(tt, dataISO(ora)).nModelli, 12);
  const u = combina(tt.map((s) => ({ ...s, var: { ...s.var, codice: s.var.codice!.map(() => 95) } })), ora + ORA, ora + ORA)[0]!; assert.equal(u.tuona, true); assert.equal(u.temporali.length, 12);
});

test('terreno: coordinate UTM, riquadro che contiene il campo ma non lo rivela', () => {
  const [E, N] = utm32(LA, LO); vicino(E, 792018.82, 0.1); vicino(N, 4766433.36, 0.1); const a = urlAltimetria(42.9945, 12.5822), b = urlAltimetria(42.9919, 12.5761); assert.equal(a.url, b.url, 'stesso riquadro per tutti i punti dello stesso km'); assert.match(a.url, /subset=E\(\d+,\d+\)&subset=N\(\d+,\d+\)&format=image\/tiff/);
  for (const [la, lo] of [[42.9949, 12.5849], [42.9851, 12.5751], [42.9949, 12.5751]]) { const [e, n] = utm32(la!, lo!), u = urlAltimetria(la!, lo!); assert.ok(e - u.E > 1000 && u.E + 3000 - e > 1000 && u.N - n > 1000 && n - (u.N - 3200) > 1000, 'un chilometro attorno'); } assert.equal(puntiRiserva(LA, LO).punti.length, 100);
});
test('terreno: TIFF del server letto, formati diversi rifiutati', () => { const t = leggiTiff(tiffFinto(40, 33, (x, y) => x * 10 + y)); assert.equal(t.W, 40); assert.equal(t.H, 33); assert.equal(t.z[32 * 40 + 39], 422); assert.equal(t.z[17 * 40 + 18], 197); assert.throws(() => leggiTiff(new TextEncoder().encode('<?xml version="1.0"?><errore/>').buffer as ArrayBuffer), /formato/); });
test('terreno: pianura, fondovalle, conca, pendio, dosso', () => {
  const g = (f: (dx: number, dy: number) => number) => { const W = 300, H = 320, z = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) z[y * W + x] = f((x - 150) * 10 + 5, (160 - y) * 10 - 5); return analizza({ W, H, passo: 10, E: 0, N: 3200, z }, 1500, 1600); };
  const p = g((x) => 192 + 0.001 * x); assert.equal(p.forma, 'pianura'); vicino(p.quotaModello, 192, 0.1); assert.equal(p.esposizione, null);
  assert.equal(g((x) => 200 + Math.abs(x) * 0.15).forma, 'fondovalle'); assert.equal(g((x, y) => 200 - 8 * Math.exp(-(x * x + y * y) / 40000)).forma, 'conca'); assert.equal(g((x, y) => 400 - Math.hypot(x, y) * 0.2).forma, 'dosso');
  const v = g((_, y) => 300 + y * 0.2); assert.equal(v.forma, 'pendio'); vicino(v.pendenza, 11.3, 0.2); assert.equal(v.esposizione, 180, 'scende verso sud'); assert.ok(avvallato('conca') && avvallato('fondovalle') && !avvallato('pianura'));
});
test('GPS e altimetria: conferma, ellissoide di alcuni telefoni, quote incompatibili scartate', () => {
  assert.deepEqual(incrocia(191.7, 'TINITALY', null, null), { quota: 192, gps: null }); const a = incrocia(192, 'TINITALY', 200, 6); assert.ok(a.quota > 192 && a.quota <= 195); assert.equal(a.gps!.usato, true);
  const b = incrocia(192, 'TINITALY', 241, 5); assert.equal(b.gps!.quota, 193); assert.equal(b.gps!.usato, true); assert.equal(b.quota, 192); const c = incrocia(192, 'TINITALY', 330, 5); assert.equal(c.gps!.usato, false); assert.equal(c.quota, 192); assert.equal(incrocia(192, 'TINITALY', 210, 60).gps!.usato, false);
  const m = mediaGps([{ lat: 43.002, lon: 12.59, errore: 80, quota: 250, erroreQuota: 40 }, { lat: 42.9945, lon: 12.5822, errore: 5, quota: 195, erroreQuota: 6 }, { lat: 42.9946, lon: 12.5823, errore: 6, quota: 197, erroreQuota: 6 }])!; vicino(m.lat, 42.99454, 0.00002); assert.equal(m.errore, 5); assert.equal(m.quota, 196); assert.equal(mediaGps([]), null);
});
test('terreno: la conca vale come avvallamento solo se non hai risposto tu', () => {
  const o = daData('2027-04-12', 14), terreno = { lat: LA, lon: LO, il: o, quota: 192, fonte: 'TINITALY' as const, quotaModello: 192, forma: 'conca' as const, pendenza: 0.5, esposizione: null, rel300: -5, rel1000: -6, gps: null }, i = imp(); i.luogo.terreno = terreno; const dati = (avvallamento: 'ns' | 'no') => calcolaPiano({ ora: o, imp: i, zone: [zona({ avvallamento })], gruppi: [gruppo({ fase: 'trapianto' })], eventi: [], serie: { '*': [serieFinta('ecmwf_ifs', o, { min: 2, max: 17, nubi: 5, vento: 3 })] }, stazioni: [], osservazioni: [] }).azioni[0]!; assert.match(dati('ns').motivo, /avvallamento/); assert.doesNotMatch(dati('no').motivo, /avvallamento/);
});

test('previsione norvegese: unità, ora della pioggia, passi di sei ore, estremi conservati', () => {
  const T0 = Date.UTC(2026, 11, 26, 12), v = (h: number, t: number, n1: any, n6: any) => ({ time: new Date(T0 + h * ORA).toISOString().replace('.000', ''), data: { instant: { details: { air_temperature: t, relative_humidity: 70, dew_point_temperature: t - 5, cloud_area_fraction: 50, wind_speed: 10 } }, ...(n1 ? { next_1_hours: n1 } : {}), ...(n6 ? { next_6_hours: n6 } : {}) } }), uno = (mm: number, s = 'rain') => ({ summary: { symbol_code: s }, details: { precipitation_amount: mm } });
  const s = leggiNorvegia({ properties: { meta: { updated_at: '2026-12-26T11:00:00Z' }, timeseries: [v(0, 10, uno(1.5), null), v(1, 9, uno(0, 'heavyrainandthunder'), null), v(2, 8, null, { summary: { symbol_code: 'snow' }, details: { precipitation_amount: 6, air_temperature_max: 12, air_temperature_min: 1 } }), v(8, 2, null, null)] } }, T0, 192, T0 + 5);
  assert.equal(s.n, 9); assert.equal(s.var.vento![0], 36); assert.equal(s.var.pioggia![0], null, 'nessun dato per l’ora già passata'); assert.equal(s.var.pioggia![1], 1.5); assert.equal(s.var.codice![2], 95); assert.deepEqual(s.var.pioggia!.slice(3), [1, 1, 1, 1, 1, 1]); assert.equal(s.var.neve![5], 0.7); assert.equal(Math.max(...(s.var.temp as number[])), 12); assert.equal(Math.min(...(s.var.temp as number[])), 1); assert.equal(s.scade, T0 + 5); assert.equal(s.emissione, Date.UTC(2026, 11, 26, 11));
  assert.throws(() => leggiNorvegia({}, 0, null), /MET Norway/); assert.match(urlNorvegia(42.99451234, 12.5822, 192.4), /lat=42\.9945&lon=12\.5822&altitude=192$/);
});
test('previsione tedesca: umidità ricavata, assenze lasciate vuote, storia conservata', () => {
  const T0 = Date.UTC(2026, 11, 26, 13), r = (da: number, n: number, d: number) => leggiMosmix({ sources: [{ id: 7, station_name: 'PERUGIA', height: 208 }], weather: Array.from({ length: n }, (_, i) => ({ timestamp: new Date(T0 + (da + i) * ORA).toISOString(), source_id: 7, temperature: 10 + d, dew_point: 5, relative_humidity: null, precipitation: i === 3 ? null : 0, wind_speed: 18.5, cloud_cover: 23, wind_gust_speed: null, precipitation_probability: null, condition: 'dry' })) }, T0 + da * ORA);
  const a = r(0, 48, 0); assert.equal(a.punto, 'Perugia'); assert.equal(a.quota, 208); assert.equal(a.var.pioggia![3], null); assert.equal(a.var.raffica, undefined); vicino(a.var.ur![0]!, 71, 1); const b = unisciPassato(a, r(6, 48, 2)); assert.equal(b.t0, T0); assert.equal(b.n, 54); assert.equal(b.var.temp![5], 10); assert.equal(b.var.temp![6], 12); assert.equal(unisciPassato(undefined, a), a); assert.throws(() => leggiMosmix({ weather: [] }, 0), /MOSMIX/); assert.match(urlMosmix(42.9945, 12.5822, T0), /lat=42\.99&lon=12\.58&max_dist/);
});
test('fonti: 17 previsioni, 15 da Open-Meteo, il servizio ne usa cinque e una non dipende da Open-Meteo', () => { assert.equal(ID_MODELLI.length, 17); assert.equal(ID_OPENMETEO.length, 15); assert.equal(ID_SERVIZIO.length, 5); assert.ok(ID_SERVIZIO.includes('met_norway')); for (const m of ID_MODELLI) assert.ok(variabili(m).includes('temp') && variabili(m).includes('pioggia')); assert.ok(STAZIONI_QUOTATE >= 115); assert.equal(quotaStazione('dpcn-umbria', 'La Bolsella', 43.04444, 12.65833), 696); assert.equal(quotaStazione('mnw', 'mbr006', 42.98, 12.32), 220); assert.equal(quotaStazione('x', 'y', 1, 2), null); });
