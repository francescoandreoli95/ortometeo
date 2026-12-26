import test from 'node:test';
import assert from 'node:assert/strict';
import { calcolaPiano, type DatiPiano } from '../src/nucleo/piano.ts';
import { daData, dataISO, hhmm, ORA, piuGiorni } from '../src/nucleo/tempo.ts';
import type { Evento, Osservazione } from '../src/nucleo/tipi.ts';
import { gruppo, imp, quattro, serieFinta, zona } from './aiuto.ts';
import { litriLordi, litriNetti, minutiIrrigazione } from '../src/nucleo/acqua.ts';

const base = (ora: number, p: Partial<DatiPiano>): DatiPiano => ({ ora, imp: imp(), zone: [zona()], gruppi: [gruppo()], eventi: [], serie: {}, stazioni: [], osservazioni: [], ...p });
let k = 0; const ev = (t: number, e: Partial<Evento>): Evento => ({ id: 'e' + ++k, t, tipo: 'nota', aggiornato: t, ...e });

test('caso 1: aria a +2 °C, notte serena, avvallamento, piantine: possibile gelo al suolo, mai certo', () => {
  const ora = daData('2027-04-12', 14), d = base(ora, { zone: [zona({ avvallamento: 'si', tnt: 'leggero' })], gruppi: [gruppo({ fase: 'trapianto', quantita: 12 })], serie: { '*': quattro(ora, { min: 2, max: 17, nubi: 5, vento: 3 }) } });
  const p = calcolaPiano(d), a = p.azioni[0]!;
  assert.equal(a.tipo, 'copri'); assert.equal(a.stato, 'aperta'); assert.equal(a.momento, 'sera');
  assert.match(a.titolo, /Copri i 12 pomodori/); assert.match(a.dettaglio, /Possibile gelo al suolo/); assert.doesNotMatch(a.dettaglio + a.motivo, /probabile/i);
  assert.match(a.motivo, /non è certo/); assert.ok(a.entro < p.tramonto, 'scade prima del buio'); assert.ok(a.gravita >= 2);
  assert.ok(a.perche.dati.length > 5 && a.perche.fonti.some((f) => f.url?.includes('fao.org')));
  // Stessa aria, ma coperto e ventoso e in piano: niente allarme pieno
  const q = calcolaPiano({ ...d, zone: [zona()], gruppi: [gruppo({ fase: 'adulta' })], serie: { '*': quattro(ora, { min: 4, max: 17, nubi: 95, vento: 20 }) } });
  assert.ok(!q.azioni.some((x) => x.evento.startsWith('gelo')));
});

test('caso 2: modelli discordi intorno alla soglia: intervallo visibile e motivo della cautela', () => {
  const ora = daData('2027-04-12', 14), p = calcolaPiano(base(ora, { serie: { '*': quattro(ora, [{ min: -1.5, max: 14, nubi: 60, vento: 10 }, { min: 3.5, max: 16, nubi: 60, vento: 10 }]) } }));
  const a = p.azioni.find((x) => x.tipo === 'copri')!; assert.ok(a);
  assert.match(a.motivo, /tra −1,5\u00a0°C e 3,5\u00a0°C/); assert.match(a.motivo, /non concordano/); assert.match(a.dettaglio, /Possibile/); assert.notEqual(a.attendibilita, 'alta');
});

test('un solo scenario credibile sotto soglia non sparisce nella mediana', () => {
  const ora = daData('2027-04-12', 14), s = quattro(ora, { min: 5, max: 16, nubi: 90, vento: 20 }); s[0] = serieFinta('italia_meteo_arpae_icon_2i', ora, { min: -0.5, max: 14, nubi: 90, vento: 20 }, 3);
  assert.ok(calcolaPiano(base(ora, { serie: { '*': s } })).azioni.some((a) => a.tipo === 'copri' && /Possibile gelo/.test(a.dettaglio)));
});

test('caso 3: già coperto, al mattino fa ancora freddo: rimanda e pianifica un nuovo controllo', () => {
  const sera = daData('2027-04-12', 17), g = gruppo({ protezione: { stato: 'coperto', dal: sera }, fase: 'trapianto' }), id = 'gelo:orto:2027-04-12:copri';
  const fatto = ev(sera, { tipo: 'fatto', azioneId: id, gruppi: ['g1'], firma: { gravita: 3, riferimento: -2 } });
  const mattina = daData('2027-04-13', 8), p = calcolaPiano(base(mattina, { gruppi: [g], eventi: [fatto], serie: { '*': quattro(mattina, { min: (x) => (x <= 1 ? -2 : 3), max: (x) => (x <= 0 ? 2 : 14), nubi: 10, vento: 3 }) } }));
  const l = p.azioni.find((x) => x.tipo === 'lascia')!; assert.ok(l, 'deve dire di lasciare coperto'); assert.ok(!p.azioni.some((x) => x.tipo === 'scopri'));
  assert.ok(l.prossimoControllo! > mattina); assert.match(l.motivo, /nuovo controllo/i);
  // Se invece torna mite e la notte dopo è tranquilla: si scopre a un orario preciso
  const q = calcolaPiano(base(mattina, { gruppi: [g], eventi: [fatto], serie: { '*': quattro(mattina, { min: (x) => (x <= 0 ? -2 : 12), max: 19, nubi: 60, vento: 12 }) } }));
  const s = q.azioni.find((x) => x.tipo === 'scopri')!; assert.ok(s); assert.match(s.dettaglio, /Dalle \d\d:\d\d/);
  // Notte successiva ancora fredda: arieggia e richiudi
  const r = calcolaPiano(base(mattina, { gruppi: [g], eventi: [fatto], serie: { '*': quattro(mattina, { min: -2, max: 15, nubi: 5, vento: 3 }) } }));
  const ar = r.azioni.find((x) => x.tipo === 'arieggia')!; assert.ok(ar); assert.match(ar.dettaglio, /richiudi entro/);
});

test('caso 4: tre giorni di caldo, orto umido e vaso asciutto: due azioni distinte, nessuna irrigazione generale', () => {
  const ora = daData('2026-07-20', 11), zone = [zona({ reteOmbra: 'si' }), zona({ id: 'vasi', nome: 'Patio', tipo: 'vasi' })];
  const gruppi = [gruppo({ id: 'latt', specie: 'lattuga', quantita: 20, fase: 'crescita' }), gruppo({ id: 'ger', specie: 'geranio', quantita: 3, zonaId: 'vasi', contenitore: 'vaso', vasoSpostabile: 'si' })];
  const eventi = [ev(ora - 2 * ORA, { tipo: 'terreno', zonaId: 'orto', gruppi: ['latt'], valore: 1 }), ev(ora - ORA, { tipo: 'terreno', zonaId: 'vasi', gruppi: ['ger'], valore: 0 })];
  const p = calcolaPiano(base(ora, { zone, gruppi, eventi, serie: { '*': quattro(ora, { min: 21, max: (g) => (g >= -1 ? 37 : 28), et0Giorno: 6.5 }) } }));
  const irr = p.azioni.filter((a) => a.tipo === 'irriga'); assert.equal(irr.length, 1); assert.deepEqual(irr[0]!.gruppi.map((g) => g.id), ['ger']); assert.match(irr[0]!.titolo, /Bagna i 3 gerani/);
  const om = p.azioni.find((a) => a.tipo === 'ombreggia' && a.zonaId === 'orto')!; assert.ok(om); assert.match(om.dettaglio, /giorno/); assert.match(om.motivo, /telo antigelo trattiene/);
  assert.ok(!p.azioni.some((a) => a.zonaId === 'orto' && a.tipo === 'irriga'));
});

test('caso 5: pioggia prevista ma non avvenuta: il controllo resta', () => {
  const ora = daData('2026-07-20', 8), sc = { min: 18, max: 31, et0Giorno: 6, prob: 80, pioggia: (t: number) => (dataISO(t) === '2026-07-19' ? 1 : 0) };
  const d = base(ora, { zone: [zona({ suolo: 'franco' })], gruppi: [gruppo({ superficie: 4, fase: 'frutti' })], eventi: [ev(ora - 5 * 24 * ORA, { tipo: 'terreno', gruppi: ['g1'], valore: 1 })], serie: { '*': quattro(ora, sc) }, pioggiaZona: { orto: Array.from({ length: 121 }, (_, i) => ({ da: ora - (i + 1) * ORA, a: ora - i * ORA, mm: 0 })) } });
  const p = calcolaPiano(d); assert.ok(p.azioni.some((a) => ['irriga', 'controlla_terreno'].includes(a.tipo)));
  const def = p.acqua.g1!.deficit!; assert.ok(def.max > 20, `la pioggia prevista non riduce il deficit: ${def.max}`);
});

test('pioggia ignota: niente litri inventati, resta il controllo del terreno', () => {
  const ora = daData('2026-07-20', 8), comuni = { zone: [zona({ suolo: 'franco' })], gruppi: [gruppo({ superficie: 4, fase: 'frutti' })], eventi: [ev(ora - 5 * 24 * ORA, { tipo: 'terreno', gruppi: ['g1'], valore: 1 })], serie: { '*': quattro(ora, { min: 18, max: 31, et0Giorno: 6 }) } };
  for (const pioggiaZona of [undefined, { orto: [] }, { orto: [{ da: ora - 3 * ORA, a: ora, mm: 0 }] }]) { const p = calcolaPiano(base(ora, { ...comuni, ...(pioggiaZona ? { pioggiaZona } : {}) })), a = p.acqua.g1!; assert.equal(a.modo, 'condizionale'); assert.equal(a.litri, null); assert.match(a.mancano.join(), /pioggia/); assert.ok(p.azioni.some((x) => x.tipo === 'controlla_terreno')); }
});

test('piante rustiche: a −1 °C niente allarme per aglio e cavoli, la lattuga sì', () => {
  const ora = daData('2026-12-26', 13), p = calcolaPiano(base(ora, { zone: [zona({ avvallamento: 'si' })], gruppi: [['lattuga', 'l'], ['cavolo', 'c'], ['aglio', 'a']].map(([specie, id]) => gruppo({ id: id!, specie: specie!, fase: 'crescita' })), serie: { '*': quattro(ora, [{ min: -1.8, max: 9, nubi: 8, vento: 3 }, { min: -1.2, max: 9, nubi: 8, vento: 3 }, { min: -0.6, max: 9, nubi: 8, vento: 3 }, { min: 0.4, max: 9, nubi: 8, vento: 3 }]) } }));
  assert.deepEqual(p.azioni.filter((a) => a.tipo === 'copri' && a.momento === 'sera').flatMap((a) => a.gruppi.map((g) => g.id)), ['l']);
  const q = calcolaPiano(base(ora, { gruppi: [gruppo({ id: 'c', specie: 'cavolo', fase: 'crescita' })], serie: { '*': quattro(ora, { min: -8, max: 1, nubi: 8, vento: 3 }) } })); assert.ok(q.azioni.some((a) => a.tipo === 'copri'), 'a −8 °C il cavolo va coperto');
});

test('caso 6: 3 mm su 4 m² sono 12 litri netti; senza portata nessun minuto', () => {
  assert.equal(litriNetti(3, 4), 12); assert.equal(litriLordi(12, null), null); assert.equal(litriLordi(12, 0.8), 15);
  assert.equal(minutiIrrigazione(15, null), null); assert.equal(minutiIrrigazione(15, 5), 3);
});

test('caso 7: nessun dato: rischio ignoto, mai «tutto tranquillo»', () => {
  const ora = daData('2027-01-10', 14), p = calcolaPiano(base(ora, {}));
  assert.equal(p.rischioIgnoto, true); assert.equal(p.qualita.livello, 'insufficiente'); assert.ok(p.avvisi.some((a) => /non valutabile/.test(a.testo)));
  const vecchi = quattro(ora, { min: 5, max: 12 }).map((s) => ({ ...s, scaricata: ora - 40 * ORA }));
  assert.equal(calcolaPiano(base(ora, { serie: { '*': vecchi } })).rischioIgnoto, true);
  assert.equal(calcolaPiano(base(ora, { serie: { '*': vecchi.map((s) => ({ ...s, scaricata: ora - 20 * ORA })) } })).qualita.livello, 'vecchia');
});

test('caso 9: tramonto anticipato, notte su due date, cambio d’ora', () => {
  const dic = daData('2026-12-26', 13), p = calcolaPiano(base(dic, { gruppi: [gruppo({ specie: 'geranio', quantita: 3, contenitore: 'vaso', vasoSpostabile: 'si' })], zone: [zona({ ricovero: 'si' })], serie: { '*': quattro(dic, { min: -3, max: 9, nubi: 5, vento: 2 }) } }));
  const a = p.azioni[0]!; assert.equal(hhmm(a.entro), '16:30'); assert.match(a.titolo, /Sposta al riparo i 3 gerani/); assert.match(a.id, /2026-12-26/);
  const dopoMezzanotte = daData('2026-12-27', 1), q = calcolaPiano(base(dopoMezzanotte, { gruppi: [gruppo({ specie: 'geranio', contenitore: 'vaso' })], serie: { '*': quattro(dopoMezzanotte, { min: -3, max: 9, nubi: 5, vento: 2 }) } }));
  assert.match(q.azioni[0]!.id, /2026-12-26/, 'dopo mezzanotte resta la stessa notte'); assert.ok(q.azioni[0]!.entro > dopoMezzanotte);
  for (const g of ['2027-03-27', '2027-10-30']) { const t = daData(g, 15), r = calcolaPiano(base(t, { serie: { '*': quattro(t, { min: -1, max: 12, nubi: 5, vento: 2 }) } })); assert.ok(r.notti[0]!.completa, g); assert.equal(r.giorni[1]!.giorno.ore.length, g.startsWith('2027-03') ? 23 : 25); assert.ok(r.azioni.some((x) => x.tipo === 'copri')); }
});

test('stesso pomodoro, trapianto o pianta in serra: indicazioni diverse', () => {
  const ora = daData('2027-04-12', 14), serie = { '*': quattro(ora, { min: 6, max: 18, nubi: 10, vento: 3 }) };
  const p = calcolaPiano(base(ora, { zone: [zona(), zona({ id: 'serra', nome: 'Serra', copertura: 'serra' })], gruppi: [gruppo({ id: 'a', fase: 'trapianto' }), gruppo({ id: 'b', fase: 'adulta', zonaId: 'serra' })], serie }));
  assert.ok(p.azioni.some((a) => a.tipo === 'copri' && a.gruppi[0]!.id === 'a')); assert.ok(!p.azioni.some((a) => a.gruppi.some((g) => g.id === 'b') && a.evento.startsWith('gelo')));
});

test('«Fatto» non viene riproposto, salvo peggioramento importante; «Rimanda» scade', () => {
  const ora = daData('2027-04-12', 14), id = 'gelo:orto:2027-04-12:copri', d = base(ora, { serie: { '*': quattro(ora, { min: 0.5, max: 14, nubi: 5, vento: 2 }) } }), a0 = calcolaPiano(d).azioni[0]!;
  const g = [gruppo({ protezione: { stato: 'coperto' as const, dal: ora } })], f = ev(ora, { tipo: 'fatto', azioneId: id, gruppi: ['g1'], firma: { gravita: a0.gravita, riferimento: a0.riferimento } });
  assert.equal(calcolaPiano({ ...d, gruppi: g, eventi: [f] }).azioni.find((x) => x.id === id)!.stato, 'fatta');
  const p = calcolaPiano({ ...d, gruppi: g, eventi: [f], serie: { '*': quattro(ora, { min: -4, max: 12, nubi: 5, vento: 2 }) } }).azioni.find((x) => x.id === id)!; assert.equal(p.stato, 'aperta'); assert.match(p.titolo, /Rinforza/);
  assert.equal(calcolaPiano({ ...d, eventi: [{ ...f, annullato: true }] }).azioni[0]!.stato, 'aperta', 'annullare ripristina');
  const r = ev(ora, { tipo: 'rimandato', azioneId: id, fino: ora + ORA }); assert.equal(calcolaPiano({ ...d, eventi: [r] }).azioni.find((x) => x.id === id)!.stato, 'rimandata'); assert.equal(calcolaPiano({ ...d, ora: ora + 2 * ORA, eventi: [r] }).azioni.find((x) => x.id === id)!.stato, 'aperta');
});

test('stazioni: la montagna conta quasi nulla, le letture vecchie niente, lo scarto serale abbassa il limite prudente', () => {
  const ora = daData('2027-01-10', 17), st = [{ id: 'a', nome: 'Bevagna', rete: 'dpcn-umbria', lat: 42.944, lon: 12.639, quota: 205 }, { id: 'b', nome: 'La Bolsella', rete: 'dpcn-umbria', lat: 43.044, lon: 12.658, quota: 696 }, { id: 'c', nome: 'Bastia', rete: 'dpcn-umbria', lat: 43.061, lon: 12.542, quota: 197 }];
  const serie = quattro(ora, { min: 1, max: 9, nubi: 5, vento: 2 }), m = serie[1]!, ti = serie[1]!.var.temp![Math.round((ora - m.t0) / ORA)]!;
  const oss: Osservazione[] = [{ st: 'a', var: 'temp', t: ora, v: ti - 3, q: 'valida' }, { st: 'b', var: 'temp', t: ora, v: ti + 5, q: 'valida' }, { st: 'c', var: 'temp', t: ora - 5 * ORA, v: 9, q: 'valida' }];
  const p = calcolaPiano(base(ora, { stazioni: st, osservazioni: oss, serie: { '*': serie } })), sc = Object.fromEntries(p.schede.map((s) => [s.stazione.id, s]));
  assert.equal(sc.a!.impiego, 'usata'); assert.ok(sc.a!.peso > 0.99); assert.ok(sc.b!.peso < 0.01); assert.equal(sc.c!.stato, 'Dato vecchio'); assert.equal(sc.c!.peso, 0);
  const n = p.notti[0]!; assert.ok(n.tminPrudente! < n.tmin!.min); assert.ok(n.tmin!.med < 1 && n.tmin!.med > 0.4, `aggancio che svanisce: ${n.tmin!.med}`); assert.ok(Math.abs(p.campo!.temp - (ti - 3)) < 0.1); assert.ok(Math.abs(p.ritocco!.scarto + 3) < 0.1);
  assert.equal(serie[1]!.var.temp![Math.round((ora - m.t0) / ORA)], ti, 'le serie scaricate non cambiano');
});

test('orizzonte: nessuna ora inventata, 14 giorni solo dove ci sono dati', () => {
  const ora = daData('2027-01-10', 12), p = calcolaPiano(base(ora, { serie: { '*': [serieFinta('italia_meteo_arpae_icon_2i', ora, { min: 1, max: 9 }, 3)] } }));
  assert.equal(p.giorni.length, 3); assert.equal(calcolaPiano(base(ora, { serie: { '*': quattro(ora, { min: 1, max: 9 }) } })).giorni.length, 14);
  assert.equal(p.giorni[0]!.dettaglio, 'orario');
});

test('raggruppa piante con la stessa azione nella stessa zona', () => {
  const ora = daData('2027-04-12', 14), p = calcolaPiano(base(ora, { gruppi: [gruppo({ id: 'a' }), gruppo({ id: 'b', specie: 'zucchina', quantita: 4 })], serie: { '*': quattro(ora, { min: -1, max: 14, nubi: 5, vento: 2 }) } }));
  const c = p.azioni.filter((a) => a.tipo === 'copri'); assert.equal(c.length, 1); assert.match(c[0]!.titolo, /i 6 pomodori e le 4 zucchine/);
  assert.equal(piuGiorni('2027-02-28', 1), '2027-03-01');
});
