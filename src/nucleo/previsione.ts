import type { Attendibilita, Correzione, IdModello, Impostazioni, Osservazione, SerieModello, Stazione } from './tipi.ts';
import { MODELLI, valore } from './fonti/openmeteo.ts';
import { dataISO, daData, GIORNO, ORA, piuGiorni } from './tempo.ts';
import { distanzaKm, sole } from './sole.ts';
import { massimo, mediana, minimo, numeri, somma } from './statistica.ts';
import { confrontaVicine, controlla } from './qualita.ts';

export interface Fascia { min: number; med: number; max: number }
const fascia = (a: number[]): Fascia | null => (a.length ? { min: minimo(a)!, med: mediana(a)!, max: massimo(a)! } : null);

export interface OraPrev {
  t: number; n: number; temp: Fascia; modelli: Partial<Record<IdModello, number>>;
  rugiada: number | null; ur: number | null; nubi: number | null; vento: number | null; raffica: number | null; rafficaMax: number | null;
  pioggia: Fascia | null; prob: number | null; neve: number | null; rad: number | null; et0: number | null; tsuolo: number | null; usuolo: number | null;
  temporali: IdModello[]; grandine: IdModello[]; nebbia: number;
}
const med1 = (a: (number | null)[]) => mediana(numeri(a));

/** Mediana di pochi valori (i modelli), senza creare oggetti: gira migliaia di volte a ogni calcolo. */
const buf = [0, 0, 0, 0, 0, 0, 0, 0];
function raccogli(serie: SerieModello[], k: Parameters<typeof valore>[1], t: number): number {
  let n = 0;
  for (let j = 0; j < serie.length; j++) {
    const s = serie[j]!, a = s.var[k]; if (!a) continue;
    const i = Math.round((t - s.t0) / ORA); if (i < 0 || i >= s.n) continue;
    const v = a[i]; if (v == null) continue;
    let p = n++; while (p > 0 && buf[p - 1]! > v) { buf[p] = buf[p - 1]!; p--; } buf[p] = v;
  }
  return n;
}
const medBuf = (n: number) => (n === 0 ? null : n % 2 ? buf[(n - 1) / 2]! : (buf[n / 2 - 1]! + buf[n / 2]!) / 2);

function creaOra(serie: SerieModello[], t: number): OraPrev | null {
  let n = raccogli(serie, 'temp', t); if (!n) return null;
  const temp = { min: buf[0]!, med: medBuf(n)!, max: buf[n - 1]! }, nT = n;
  const modelli: Partial<Record<IdModello, number>> = {}, temporali: IdModello[] = [], grandine: IdModello[] = []; let nebbia = 0;
  for (const s of serie) { const v = valore(s, 'temp', t), c = valore(s, 'codice', t); if (v != null) modelli[s.modello] = v; if (c != null && c >= 95) { temporali.push(s.modello); if (c === 96 || c === 99) grandine.push(s.modello); } if (c === 45 || c === 48) nebbia++; }
  const m = (k: Parameters<typeof valore>[1]) => medBuf(raccogli(serie, k, t));
  n = raccogli(serie, 'pioggia', t); const pioggia = n ? { min: buf[0]!, med: medBuf(n)!, max: buf[n - 1]! } : null;
  n = raccogli(serie, 'raffica', t); const raffica = medBuf(n), rafficaMax = n ? buf[n - 1]! : null;
  n = raccogli(serie, 'prob', t); const prob = n ? buf[n - 1]! : null;
  return { t, n: nT, temp, modelli, rugiada: m('rugiada'), ur: m('ur'), nubi: m('nubi'), vento: m('vento'), raffica, rafficaMax, pioggia, prob, neve: m('neve'), rad: m('rad'), et0: m('et0'), tsuolo: m('tsuolo'), usuolo: m('usuolo'), temporali, grandine, nebbia };
}
const memoria = new WeakMap<SerieModello[], Map<number, OraPrev | null>>();
/** Mette insieme i modelli ora per ora. Le ore senza alcun modello non vengono create. */
export function combina(serie: SerieModello[], da: number, a: number): OraPrev[] {
  let m = memoria.get(serie); if (!m) memoria.set(serie, (m = new Map()));
  const out: OraPrev[] = [];
  for (let t = Math.floor(da / ORA) * ORA; t <= a; t += ORA) {
    let o = m.get(t); if (o === undefined) m.set(t, (o = creaOra(serie, t)));
    if (o) out.push(o);
  }
  return out;
}

export type CieloNotte = 'favorevoli' | 'parziali' | 'sfavorevoli' | 'ignote';
export interface Notte {
  sera: string; inizio: number; fine: number; ore: OraPrev[]; completa: boolean; nModelli: number;
  tmin: Fascia | null; perModello: Partial<Record<IdModello, number>>; oraMinima: number | null;
  /** Limite inferiore prudente: scende se di sera le stazioni sono più fredde dei modelli. */
  tminPrudente: number | null; notaPrudente: string | null;
  nubi: number | null; vento: number | null; rugiada: number | null; raggelamento: CieloNotte; anticipoOre: number;
}
/** Condizioni per il raffreddamento notturno del suolo: cielo, vento, aria secca. Non è uno scarto di temperatura. */
export function condizioniNotte(nubi: number | null, vento: number | null): CieloNotte {
  if (nubi == null || vento == null) return 'ignote';
  if (nubi <= 35 && vento <= 8) return 'favorevoli';
  if (nubi <= 70 && vento <= 15) return 'parziali';
  return 'sfavorevoli';
}
export function notte(serie: SerieModello[], lat: number, lon: number, sera: string, ora: number, ritocco: Ritocco | null, corr: Correzione | null): Notte {
  const inizio = sole(lat, lon, sera).tramonto, fine = sole(lat, lon, piuGiorni(sera, 1)).alba + ORA;
  const ore = combina(serie, inizio, fine);
  const perModello: Partial<Record<IdModello, number>> = {}; const mm: number[] = [];
  const attese = Math.floor(fine / ORA) - Math.floor(inizio / ORA) + 1;
  for (const s of serie) {
    const v = numeri(ore.map((o) => o.modelli[s.modello]));
    if (v.length >= attese - 1) { let m = minimo(v)!; if (corr?.applicata && corr.periodo === 'notte') m += corr.scarto; perModello[s.modello] = m; mm.push(m); }
  }
  const tmin = fascia(mm);
  let oraMinima: number | null = null, min = Infinity;
  for (const o of ore) if (o.temp.med < min) { min = o.temp.med; oraMinima = o.t; }
  // Cielo e vento contano nelle ore più fredde: ultime 6 ore prima dell’alba.
  const fredde = ore.filter((o) => o.t >= fine - 7 * ORA);
  const nubi = med1(fredde.map((o) => o.nubi)), vento = med1(fredde.map((o) => o.vento)), rugiada = med1(fredde.map((o) => o.rugiada));
  let tminPrudente = tmin?.min ?? null, notaPrudente: string | null = null;
  if (tmin && ritocco && ritocco.scarto < -1 && inizio - ora < 12 * ORA && ora < fine) {
    const peso = Math.max(0, 1 - Math.max(0, (oraMinima ?? fine) - ora) / (24 * ORA));
    tminPrudente = Math.min(tmin.min, tmin.med + ritocco.scarto * peso);
    if (tminPrudente < tmin.min) notaPrudente = `Le stazioni sono più fredde dei modelli di ${Math.abs(ritocco.scarto).toFixed(1)} °C: il limite inferiore è stato abbassato.`;
  }
  return { sera, inizio, fine, ore, completa: ore.length >= attese - 1, nModelli: mm.length, tmin, perModello, oraMinima, tminPrudente, notaPrudente, nubi, vento, rugiada, raggelamento: condizioniNotte(nubi, vento), anticipoOre: Math.max(0, ((oraMinima ?? fine) - ora) / ORA) };
}

export interface GiornoPrev {
  data: string; ore: OraPrev[]; completo: boolean; nModelli: number; tmin: Fascia | null; tmax: Fascia | null; oraMax: number | null;
  pioggia: Fascia | null; prob: number | null; pioggiaOraMax: number | null; raffica: number | null; rafficaMax: number | null; neve: number | null; et0: number | null; radMax: number | null;
  temporali: IdModello[]; grandine: IdModello[]; codice: 'sereno' | 'variabile' | 'coperto' | 'pioggia' | 'temporale' | 'neve';
}
export function giorno(serie: SerieModello[], data: string, corr: Correzione | null = null): GiornoPrev {
  const da = daData(data), a = daData(piuGiorni(data, 1)) - ORA, ore = combina(serie, da, a), attese = (a - da) / ORA + 1;
  const mn: number[] = [], mx: number[] = [], pp: number[] = [], ee: number[] = [];
  for (const s of serie) {
    let n = 0, lo = Infinity, hi = -Infinity, p = 0, np = 0, e = 0, ne = 0;
    for (const o of ore) {
      const v = o.modelli[s.modello]; if (v != null) { n++; if (v < lo) lo = v; if (v > hi) hi = v; }
      const x = valore(s, 'pioggia', o.t); if (x != null) { p += x; np++; }
      const y = valore(s, 'et0', o.t); if (y != null) { e += y; ne++; }
    }
    if (n < attese - 2) continue;
    mn.push(lo); mx.push(hi + (corr?.applicata && corr.periodo === 'giorno' ? corr.scarto : 0));
    if (np >= attese - 2) pp.push(p);
    if (ne >= attese - 2) ee.push(e);
  }
  let oraMax: number | null = null, m = -Infinity; for (const o of ore) if (o.temp.med > m) { m = o.temp.med; oraMax = o.t; }
  const unici = (k: 'temporali' | 'grandine') => [...new Set(ore.flatMap((o) => o[k]))];
  const pioggia = fascia(pp), nubi = med1(ore.filter((o) => (o.rad ?? 0) > 20).map((o) => o.nubi)), temporali = unici('temporali'), neveSerie = numeri(ore.map((o) => o.neve)), neve = neveSerie.length ? somma(neveSerie) : null;
  const codice = temporali.length >= 2 ? 'temporale' : (neve ?? 0) >= 1 ? 'neve' : (pioggia?.med ?? 0) >= 1 ? 'pioggia' : nubi == null ? 'variabile' : nubi < 30 ? 'sereno' : nubi < 75 ? 'variabile' : 'coperto';
  return {
    data, ore, completo: ore.length >= attese - 2, nModelli: mx.length, tmin: fascia(mn), tmax: fascia(mx), oraMax,
    pioggia, prob: massimo(numeri(ore.map((o) => o.prob))), pioggiaOraMax: massimo(numeri(ore.map((o) => o.pioggia?.med))), raffica: massimo(numeri(ore.map((o) => o.raffica))), rafficaMax: massimo(numeri(ore.map((o) => o.rafficaMax))),
    neve, et0: ee.length ? mediana(ee) : null, radMax: massimo(numeri(ore.map((o) => o.rad))), temporali, grandine: unici('grandine'), codice,
  };
}

/** Attendibilità separata dalla gravità: modelli disponibili, accordo, anticipo, età dei dati. */
export function attendibilita(n: number, ampiezza: number | null, anticipoOre: number, etaOre: number | null): Attendibilita {
  if (n === 0 || ampiezza == null) return 'insufficiente';
  if (etaOre != null && etaOre > 36) return 'bassa';
  let p = 0;
  p += n >= 3 ? 2 : n === 2 ? 1 : 0;
  p += ampiezza <= 2 ? 2 : ampiezza <= 4 ? 1 : 0;
  p += anticipoOre <= 36 ? 1 : anticipoOre <= 96 ? 0 : -1;
  if (etaOre != null && etaOre > 14) p -= 1;
  return p >= 4 ? 'alta' : p >= 2 ? 'media' : 'bassa';
}
export function etaDati(serie: SerieModello[], ora: number): number | null {
  if (!serie.length) return null;
  return Math.min(...serie.map((s) => (ora - s.scaricata) / ORA));
}

// ——— Osservazioni e stazioni ———
export type ImpiegoStazione = 'usata' | 'contesto' | 'esclusa';
export interface SchedaStazione {
  stazione: Stazione; distanza: number; dislivello: number | null;
  letture: Partial<Record<string, { v: number; t: number; q: string; motivo?: string }>>;
  impiego: ImpiegoStazione; motivo: string; stato: 'Attivo' | 'Dato vecchio' | 'Escluso';
}
export interface Ritocco { scarto: number; stazioni: number; t: number; dettaglio: { nome: string; osservata: number; modello: number }[] }

/** Sceglie quali stazioni usare per la temperatura della zona e quanto differiscono ora dai modelli. */
export function quadroStazioni(stazioni: Stazione[], oss: Osservazione[], serie: SerieModello[], lat: number, lon: number, quota: number | null, ora: number, imp: Impostazioni): { schede: SchedaStazione[]; ritocco: Ritocco | null; raggio: number | null } {
  const perStaz = new Map<string, Map<string, Osservazione[]>>();
  for (const o of oss) { let m = perStaz.get(o.st); if (!m) perStaz.set(o.st, (m = new Map())); const a = m.get(o.var); if (a) a.push(o); else m.set(o.var, [o]); }
  // Cannara è a 195 m (Open-Meteo, 26/12/2026): serve quando la quota del punto non è ancora arrivata.
  const q0 = quota ?? serie.find((s) => s.quota != null)?.quota ?? (distanzaKm(lat, lon, 42.9945, 12.5822) < 3 ? 195 : null);
  const schede: SchedaStazione[] = stazioni.map((s) => {
    const letture: SchedaStazione['letture'] = {};
    for (const [v, a] of perStaz.get(s.id) ?? []) {
      const c = controlla(a, ora).filter((x) => x.q !== 'scartata'), u = c[c.length - 1];
      if (u) letture[v] = { v: u.v, t: u.t, q: u.q, ...(u.motivo ? { motivo: u.motivo } : {}) };
    }
    return { stazione: s, distanza: distanzaKm(lat, lon, s.lat, s.lon), dislivello: s.quota != null && q0 != null ? s.quota - q0 : null, letture, impiego: 'contesto' as ImpiegoStazione, motivo: '', stato: 'Attivo' as const };
  }).sort((a, b) => a.distanza - b.distanza);
  const fresca = (s: SchedaStazione) => s.letture.temp != null && ora - s.letture.temp.t <= 90 * 60000;
  const quoteVicine = (s: SchedaStazione) => s.dislivello != null && Math.abs(s.dislivello) <= 150;
  const temps = schede.filter((s) => fresca(s) && quoteVicine(s) && s.distanza <= imp.raggi[1]).map((s) => s.letture.temp!.v);
  for (const s of schede) {
    const l = s.letture.temp; if (!l) continue;
    const altre = temps.filter((_, i, a) => a[i] !== l.v || a.length > 3);
    const c = confrontaVicine({ st: '', var: 'temp', t: l.t, v: l.v, q: l.q as any, ...(l.motivo ? { motivo: l.motivo } : {}) }, altre); l.q = c.q; if (c.motivo) l.motivo = c.motivo;
  }
  const buona = (s: SchedaStazione) => fresca(s) && quoteVicine(s) && s.letture.temp!.q === 'valida';
  const raggio = imp.raggi.find((r) => schede.some((s) => s.distanza <= r && buona(s))) ?? null;
  for (const s of schede) {
    const l = s.letture.temp;
    const ultima = Math.max(0, ...Object.values(s.letture).map((x) => x!.t));
    if (!ultima || ora - ultima > 3 * ORA) { s.stato = 'Dato vecchio'; s.impiego = 'esclusa'; s.motivo = ultima ? 'Ultima lettura troppo vecchia per la stima di oggi.' : 'Nessuna lettura recente.'; }
    else if (!l) { s.motivo = 'Non misura la temperatura dell’aria: utile solo per le grandezze che ha.'; }
    else if (!fresca(s)) { s.stato = 'Dato vecchio'; s.impiego = 'esclusa'; s.motivo = 'Temperatura non aggiornata da oltre 90 minuti.'; }
    else if (s.dislivello == null) s.motivo = 'Quota non nota: mostrata, ma non usata per la stima.';
    else if (!quoteVicine(s)) { s.stato = 'Escluso'; s.impiego = 'esclusa'; s.motivo = `Dislivello di ${Math.round(s.dislivello!)} m: con l’inversione notturna in valle può segnare più caldo del campo.`; }
    else if (l.q !== 'valida') { s.stato = 'Escluso'; s.impiego = 'esclusa'; s.motivo = l.motivo ?? 'Lettura non affidabile.'; }
    else if (raggio != null && s.distanza <= raggio) { s.impiego = 'usata'; s.motivo = 'Confronto in tempo reale con i modelli per la prossima notte.'; }
    else s.motivo = 'Oltre il raggio in uso: solo contesto.';
  }
  const usate = schede.filter((s) => s.impiego === 'usata'), dettaglio: Ritocco['dettaglio'] = [];
  for (const s of usate) {
    const l = s.letture.temp!, tt = Math.round(l.t / ORA) * ORA, m = mediana(numeri(serie.map((x) => valore(x, 'temp', tt))));
    if (m != null) dettaglio.push({ nome: s.stazione.nome, osservata: l.v, modello: Math.round(m * 10) / 10 });
  }
  const sc = mediana(dettaglio.map((d) => d.osservata - d.modello));
  return { schede, raggio, ritocco: sc == null ? null : { scarto: sc, stazioni: dettaglio.length, t: ora, dettaglio } };
}

/** Pioggia osservata per giorno dalle stazioni entro il raggio più piccolo: utile come contesto, non come misura del campo. */
export function pioggiaVicina(schede: SchedaStazione[], oss: Osservazione[], da: number, a: number, raggio: number): { mm: Fascia; stazioni: number; distanza: number } | null {
  const vicine = schede.filter((s) => s.distanza <= raggio), tot: number[] = []; let dist = Infinity;
  for (const s of vicine) {
    const p = oss.filter((o) => o.st === s.stazione.id && o.var === 'pioggia' && o.q !== 'scartata' && o.t > da && o.t <= a);
    const coperte = somma(p.map((o) => o.dur ?? 3600)) * 1000;
    if (coperte < 0.85 * (a - da)) continue;
    tot.push(somma(p.map((o) => o.v))); dist = Math.min(dist, s.distanza);
  }
  return tot.length ? { mm: fascia(tot)!, stazioni: tot.length, distanza: dist } : null;
}
export const nomiModelli = (ids: IdModello[]) => ids.map((i) => MODELLI[i].nome).join(', ');
export { dataISO, GIORNO };
