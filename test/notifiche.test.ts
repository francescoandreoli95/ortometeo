import test from 'node:test';
import assert from 'node:assert/strict';
import { decidi, inSilenzio, oraRiepilogo, riduci, type Inviata, type Messaggio } from '../src/nucleo/notifiche.ts';
import { calcolaPiano } from '../src/nucleo/piano.ts';
import { daData, hhmm, ORA } from '../src/nucleo/tempo.ts';
import { sole } from '../src/nucleo/sole.ts';
import { gruppo, imp, quattro, zona, type Scenario } from './aiuto.ts';
import type { Evento, Impostazioni } from '../src/nucleo/tipi.ts';

const I = (p: Partial<Impostazioni['notifiche']> = {}) => { const i = imp(); i.notifiche = { ...i.notifiche, attive: true, ...p }; return i; };
const gelo: Scenario = { min: -3, max: 9, nubi: 5, vento: 2 }, mite: Scenario = { min: 11, max: 18, nubi: 90, vento: 5 };
/** Simula il servizio: un controllo ogni 10 minuti, con registro delle notifiche. */
function simula(da: number, a: number, i: Impostazioni, sc: (t: number) => Scenario, eventi: Evento[] = []) {
  const inviate: Inviata[] = [], log: (Messaggio & { t: number })[] = []; const cache = new Map<string, any>();
  for (let t = da; t <= a; t += 600000) {
    const h = Math.floor(t / ORA), s = sc(t), k = h + JSON.stringify(s) + eventi.filter((e) => e.t <= t).length;
    if (!cache.has(k)) cache.set(k, riduci(calcolaPiano({ ora: t, imp: i, zone: [zona({ ricovero: 'si' })], gruppi: [gruppo({ specie: 'geranio', quantita: 3, contenitore: 'vaso', vasoSpostabile: 'si', protezione: eventi.some((e) => e.t <= t && e.tipo === 'fatto') ? { stato: 'riparato', dal: eventi[0]!.t } : { stato: 'nessuna', dal: null } })], eventi: eventi.filter((e) => e.t <= t), serie: { '*': quattro(h * ORA, s) }, stazioni: [], osservazioni: [], orizzonte: 3 })));
    for (const m of decidi(t, { ...cache.get(k), calcolato: t }, i, inviate)) { log.push({ ...m, t }); inviate.push({ chiave: m.chiave, tipo: m.tipo, t, azioni: m.azioni }); }
  }
  return log;
}
test('caso 9: tramonto alle 16:40, riepilogo anticipato ad almeno 90 minuti prima', () => {
  const tr = sole(42.9945, 12.5822, '2026-12-26').tramonto; assert.equal(hhmm(oraRiepilogo('2026-12-26', tr, I().notifiche)), '15:00');
  assert.equal(hhmm(oraRiepilogo('2026-06-21', sole(42.9945, 12.5822, '2026-06-21').tramonto, I().notifiche)), '16:00');
});
test('caso 9: una giornata intera, notte su due date: nessun doppione', () => {
  const l = simula(daData('2026-12-26', 6), daData('2026-12-27', 12), I(), () => gelo);
  const r = l.filter((m) => m.tipo === 'riepilogo'); assert.equal(r.length, 1); assert.equal(hhmm(r[0]!.t), '15:00'); assert.match(r[0]!.corpo, /Sposta al riparo i 3 gerani entro le 16:30/); assert.match(r[0]!.pagina, /^#azione=gelo/);
  assert.equal(new Set(l.map((m) => m.chiave)).size, l.length); assert.ok(l.length <= 3, l.map((m) => m.chiave).join()); assert.ok(l.every((m) => !inSilenzio(m.t, I().notifiche)));
});
test('intervento già fatto: niente ripetizioni; solo se devo intervenire: silenzio nei giorni tranquilli', () => {
  const t0 = daData('2026-12-26', 14), f: Evento = { id: 'x', t: t0, tipo: 'fatto', azioneId: 'gelo:orto:2026-12-26:sposta', gruppi: ['g1'], firma: { gravita: 3, riferimento: -3 }, aggiornato: t0 };
  const l = simula(daData('2026-12-26', 14, 10), daData('2026-12-26', 21), I({ frequenza: 'solo_intervento' }), () => gelo, [f]); assert.ok(l.every((m) => !/Sposta al riparo/.test(m.corpo)), JSON.stringify(l.map((m) => m.corpo)));
  assert.equal(simula(daData('2026-05-20', 7), daData('2026-05-20', 21), I({ frequenza: 'solo_intervento' }), () => ({ ...mite, et0Giorno: 0.5 })).length, 0);
  assert.equal(simula(daData('2026-05-20', 7), daData('2026-05-20', 21), I(), () => ({ ...mite, et0Giorno: 0.5 })).length, 1);
});
test('cambiamento importante dopo il riepilogo e rientro dell’allarme', () => {
  const c = daData('2026-12-26', 17), l = simula(daData('2026-12-26', 12), daData('2026-12-26', 21), I({ frequenza: 'solo_intervento' }), (t) => (t < c ? mite : gelo)); assert.equal(l.length, 1); assert.equal(l[0]!.titolo, 'Da fare adesso'); assert.match(l[0]!.corpo, /Sposta al riparo/);
  const v = simula(daData('2026-12-26', 12), daData('2026-12-26', 21), I(), (t) => (t < c ? mite : gelo)); assert.deepEqual(v.map((m) => m.tipo), ['riepilogo', 'cambiamento']);
  const r = simula(daData('2026-12-26', 12), daData('2026-12-26', 21), I(), (t) => (t < c ? gelo : mite)); assert.deepEqual(r.map((m) => m.tipo), ['riepilogo', 'rientro']); assert.match(r[1]!.corpo, /non è più probabile/);
});
test('orari silenziosi: urgenze di notte solo se autorizzate', () => {
  const c = daData('2026-12-26', 23), sc = (t: number) => (t < c ? mite : gelo);
  assert.ok(!simula(daData('2026-12-26', 22), daData('2026-12-27', 3), I(), sc).length); assert.ok(simula(daData('2026-12-26', 22), daData('2026-12-27', 3), I({ urgentiInSilenzio: true }), sc).length >= 1);
});
test('dati mancanti: l’avviso dice che il rischio è ignoto', () => {
  const p = riduci(calcolaPiano({ ora: daData('2026-12-26', 15, 10), imp: I(), zone: [zona()], gruppi: [gruppo()], eventi: [], serie: {}, stazioni: [], osservazioni: [] })), m = decidi(daData('2026-12-26', 15, 10), p, I(), []);
  assert.equal(m.length, 1); assert.match(m[0]!.corpo, /non valutabile/); assert.doesNotMatch(m[0]!.corpo, /Nessun intervento/); assert.deepEqual(decidi(p.calcolato, p, imp(), []), [], 'notifiche spente');
});
