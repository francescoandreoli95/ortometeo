import type { Attendibilita, Correzione, IdModello, Osservazione, SerieModello, Stazione } from './tipi.ts';
import { MODELLI, valore } from './fonti/openmeteo.ts';
import { dataISO, daData, GIORNO, ORA, piuGiorni } from './tempo.ts';
import { distanzaKm, sole } from './sole.ts';
import { massimo, mediana, minimo, numeri, somma } from './statistica.ts';
import { confrontaVicine, controlla } from './qualita.ts';
import { fiduciaRete, mediaPesata, RAGGI, rugiadaDa, stima, umiditaDa, VICINANZA_MINIMA } from './analisi.ts';
import { interpola, pesoA } from './pesatura.ts';

export interface Fascia { min: number; med: number; max: number }
const fascia = (a: number[]): Fascia | null => (a.length ? { min: minimo(a)!, med: mediana(a)!, max: massimo(a)! } : null);

export interface OraPrev {
  t: number; n: number; temp: Fascia; modelli: Partial<Record<IdModello, number>>;
  rugiada: number | null; ur: number | null; nubi: number | null; vento: number | null; raffica: number | null; rafficaMax: number | null;
  pioggia: Fascia | null; prob: number | null; neve: number | null; rad: number | null; et0: number | null; tsuolo: number | null; usuolo: number | null;
  temporali: IdModello[]; grandine: IdModello[]; nebbia: number;
  /** Abbastanza fonti concordi da mostrare il fenomeno, non solo da segnalarlo come possibile. */
  tuona: boolean; annebbia: boolean;
}
const med1 = (a: (number | null)[]) => mediana(numeri(a));

/** Valori delle fonti in un'ora, in ordine crescente con il loro peso. Senza creare oggetti: gira migliaia di volte a ogni calcolo. */
const buf: number[] = Array(32).fill(0), pes: number[] = Array(32).fill(0);
function raccogli(serie: SerieModello[], k: Parameters<typeof valore>[1], t: number, w: number[]): number {
  let n = 0;
  for (let j = 0; j < serie.length; j++) {
    const s = serie[j]!, a = s.var[k]; if (!a) continue;
    const i = Math.round((t - s.t0) / ORA); if (i < 0 || i >= s.n) continue;
    const v = a[i]; if (v == null) continue;
    let p = n++; while (p > 0 && buf[p - 1]! > v) { buf[p] = buf[p - 1]!; pes[p] = pes[p - 1]!; p--; } buf[p] = v; pes[p] = w[j]!;
  }
  return n;
}
const medBuf = (n: number) => (n === 0 ? null : n % 2 ? buf[(n - 1) / 2]! : (buf[n / 2 - 1]! + buf[n / 2]!) / 2);
const mpBuf = (n: number) => { if (!n) return null; let s = 0, t = 0; for (let i = 0; i < n; i++) { s += buf[i]! * pes[i]!; t += pes[i]!; } return t > 0 ? s / t : medBuf(n); };
/** Quantile pesato sui valori già in ordine. */
const qBuf = (n: number, p: number) => { let tot = 0; for (let i = 0; i < n; i++) tot += pes[i]!; let c = 0, vp = buf[0]!, cp = -1; for (let i = 0; i < n; i++) { const q = (c + pes[i]! / 2) / tot; if (q >= p) return cp < 0 || q === cp ? buf[i]! : vp + ((buf[i]! - vp) * (p - cp)) / (q - cp); c += pes[i]!; vp = buf[i]!; cp = q; } return vp; };
/** Con poche fonti l'intervallo va dalla più bassa alla più alta. Con molte si lasciano fuori gli estremi isolati: da 1 su 10 a 9 su 10. */
const MOLTE = 6;
const estremo = (n: number, alto: boolean) => (n < MOLTE ? buf[alto ? n - 1 : 0]! : qBuf(n, alto ? 0.9 : 0.1));
/** Riassume un valore per fonte: media pesata (o mediana pesata, per la pioggia) e intervallo. Senza pesi è la mediana. */
function riassumi(v: number[], w: number[], pesata: boolean, tipo: 'media' | 'mediana' = 'media'): Fascia | null {
  if (!v.length) return null; if (!pesata) return fascia(v); const n = v.length, i = v.map((_, k) => k).sort((a, b) => v[a]! - v[b]!); i.forEach((k, p) => { buf[p] = v[k]!; pes[p] = w[k]!; });
  return { min: estremo(n, false), med: tipo === 'media' ? mpBuf(n)! : qBuf(n, 0.5), max: estremo(n, true) };
}
const conPesi = (serie: SerieModello[]) => serie.some((s) => s.pesi);

function creaOra(serie: SerieModello[], t: number): OraPrev | null {
  const pesata = conPesi(serie), w = serie.map((s) => pesoA(s, t)), centro = pesata ? mpBuf : medBuf;
  let n = raccogli(serie, 'temp', t, w); if (!n) return null;
  const temp = { min: estremo(n, false), med: centro(n)!, max: estremo(n, true) }, nT = n;
  const modelli: Partial<Record<IdModello, number>> = {}; let temporali: IdModello[] = [], grandine: IdModello[] = [], nebbia = 0, cod = 0, tuoni = 0, foschia = 0;
  serie.forEach((s, j) => { const v = valore(s, 'temp', t), c = valore(s, 'codice', t); if (v != null) modelli[s.modello] = v; if (c == null) return; cod += w[j]!; if (c >= 95) { tuoni += w[j]!; temporali.push(s.modello); if (c === 96 || c === 99) grandine.push(s.modello); } if (c === 45 || c === 48) { nebbia++; foschia += w[j]!; } });
  // Con tante fonti una sola voce isolata non basta per parlare di temporali.
  if (nT >= MOLTE && tuoni < 0.12 * cod) { temporali = []; grandine = []; }
  const m = (k: Parameters<typeof valore>[1]) => centro(raccogli(serie, k, t, w));
  n = raccogli(serie, 'pioggia', t, w); const pioggia = n ? { min: estremo(n, false), med: pesata ? qBuf(n, 0.5) : medBuf(n)!, max: estremo(n, true) } : null;
  n = raccogli(serie, 'raffica', t, w); const raffica = centro(n), rafficaMax = n ? estremo(n, true) : null;
  // La probabilità viene dall'insieme ECMWF; se manca, dalle altre fonti che la danno.
  const ifs = serie.find((s) => s.modello === 'ecmwf_ifs'), p0 = ifs ? valore(ifs, 'prob', t) : null; n = p0 == null ? raccogli(serie, 'prob', t, w) : 0; const prob = p0 ?? (n ? buf[n - 1]! : null);
  return { t, n: nT, temp, modelli, rugiada: m('rugiada'), ur: m('ur'), nubi: m('nubi'), vento: m('vento'), raffica, rafficaMax, pioggia, prob, neve: m('neve'), rad: m('rad'), et0: m('et0'), tsuolo: m('tsuolo'), usuolo: m('usuolo'), temporali, grandine, nebbia, tuona: nT >= MOLTE ? tuoni >= 0.25 * cod && tuoni > 0 : temporali.length > 0 && temporali.length >= Math.min(2, nT), annebbia: nT >= MOLTE ? foschia >= 0.3 * cod && foschia > 0 : nebbia > 0 && nebbia >= Math.min(2, nT) };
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
  const perModello: Partial<Record<IdModello, number>> = {}; const mm: number[] = [], ww: number[] = [], mezza = (inizio + fine) / 2;
  const attese = Math.floor(fine / ORA) - Math.floor(inizio / ORA) + 1;
  for (const s of serie) {
    const v = numeri(ore.map((o) => o.modelli[s.modello]));
    if (v.length >= attese - 1) { let m = minimo(v)!; if (corr?.applicata && corr.periodo === 'notte') m += corr.scarto; perModello[s.modello] = m; mm.push(m); ww.push(pesoA(s, mezza)); }
  }
  const tmin = riassumi(mm, ww, conPesi(serie));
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
  const mn: number[] = [], mx: number[] = [], pp: number[] = [], ee: number[] = [], w: number[] = [], wp: number[] = [], we: number[] = [], pesata = conPesi(serie), mezzo = da + 14 * ORA;
  for (const s of serie) {
    let n = 0, lo = Infinity, hi = -Infinity, p = 0, np = 0, e = 0, ne = 0;
    for (const o of ore) {
      const v = o.modelli[s.modello]; if (v != null) { n++; if (v < lo) lo = v; if (v > hi) hi = v; }
      const x = valore(s, 'pioggia', o.t); if (x != null) { p += x; np++; }
      const y = valore(s, 'et0', o.t); if (y != null) { e += y; ne++; }
    }
    if (n < attese - 2) continue; const k = pesoA(s, mezzo); w.push(k);
    mn.push(lo); mx.push(hi + (corr?.applicata && corr.periodo === 'giorno' ? corr.scarto : 0));
    if (np >= attese - 2) { pp.push(p); wp.push(k); }
    if (ne >= attese - 2) { ee.push(e); we.push(k); }
  }
  let oraMax: number | null = null, m = -Infinity; for (const o of ore) if (o.temp.med > m) { m = o.temp.med; oraMax = o.t; }
  const unici = (k: 'temporali' | 'grandine') => [...new Set(ore.flatMap((o) => o[k]))];
  const pioggia = riassumi(pp, wp, pesata, 'mediana'), nubi = med1(ore.filter((o) => (o.rad ?? 0) > 20).map((o) => o.nubi)), temporali = unici('temporali'), neveSerie = numeri(ore.map((o) => o.neve)), neve = neveSerie.length ? somma(neveSerie) : null;
  const codice = ore.some((o) => o.tuona) ? 'temporale' : (neve ?? 0) >= 1 ? 'neve' : (pioggia?.med ?? 0) >= 1 ? 'pioggia' : nubi == null ? 'variabile' : nubi < 30 ? 'sereno' : nubi < 75 ? 'variabile' : 'coperto';
  return {
    data, ore, completo: ore.length >= attese - 2, nModelli: mx.length, tmin: riassumi(mn, w, pesata), tmax: riassumi(mx, w, pesata), oraMax,
    pioggia, prob: massimo(numeri(ore.map((o) => o.prob))), pioggiaOraMax: massimo(numeri(ore.map((o) => o.pioggia?.med))), raffica: massimo(numeri(ore.map((o) => o.raffica))), rafficaMax: massimo(numeri(ore.map((o) => o.rafficaMax))),
    neve, et0: riassumi(ee, we, pesata)?.med ?? null, radMax: massimo(numeri(ore.map((o) => o.rad))), temporali, grandine: unici('grandine'), codice,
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
  /** Quanto conta nella media della temperatura al campo, da 0 a 1, e la sua lettura riportata all'ora e alla quota del campo. */
  peso: number; alCampo: number | null;
}
/** Differenza, adesso, fra la temperatura al campo ricavata dalle stazioni e la media delle previsioni. */
export interface Ritocco { scarto: number; stazioni: number; t: number; dettaglio: { nome: string; osservata: number; modello: number }[] }
/** Il tempo al campo adesso, dalle stazioni. */
export interface AlCampo { temp: number; ur: number | null; rugiada: number | null; stazioni: number; gradiente: number; t: number; vicine: string[] }
export interface QuadroStazioni { schede: SchedaStazione[]; ritocco: Ritocco | null; campo: AlCampo | null; quota: number | null }

/** Tutte le stazioni valide della zona, ognuna con il suo peso: più conta chi è vicino e a quota simile. */
export function quadroStazioni(stazioni: Stazione[], oss: Osservazione[], serie: SerieModello[], lat: number, lon: number, quota: number | null, ora: number): QuadroStazioni {
  const perStaz = new Map<string, Map<string, Osservazione[]>>();
  for (const o of oss) { if (o.t < ora - 8 * ORA && !(o.var === 'pioggia' && o.t > ora - 12 * ORA)) continue; let m = perStaz.get(o.st); if (!m) perStaz.set(o.st, (m = new Map())); const a = m.get(o.var); if (a) a.push(o); else m.set(o.var, [o]); }
  // Cannara è a 192 m (TINITALY, 26/12/2026): serve quando la quota del punto non è ancora arrivata.
  const q0 = quota ?? serie.find((s) => s.quota != null && s.modello !== 'dwd_mosmix')?.quota ?? (distanzaKm(lat, lon, 42.9945, 12.5822) < 3 ? 192 : null);
  const schede: SchedaStazione[] = stazioni.map((s) => {
    const letture: SchedaStazione['letture'] = {};
    for (const [v, a] of perStaz.get(s.id) ?? []) {
      const c = controlla(a, ora).filter((x) => x.q !== 'scartata'), u = c[c.length - 1];
      if (u) letture[v] = { v: u.v, t: u.t, q: u.q, ...(u.motivo ? { motivo: u.motivo } : {}) };
    }
    return { stazione: s, distanza: distanzaKm(lat, lon, s.lat, s.lon), dislivello: s.quota != null && q0 != null ? s.quota - q0 : null, letture, impiego: 'contesto' as ImpiegoStazione, motivo: '', stato: 'Attivo' as const, peso: 0, alCampo: null };
  }).filter((s) => Object.keys(s.letture).length > 0).sort((a, b) => a.distanza - b.distanza);
  const fresca = (s: SchedaStazione) => s.letture.temp != null && ora - s.letture.temp.t <= 100 * 60000;
  const simili = schede.filter((s) => fresca(s) && s.dislivello != null && Math.abs(s.dislivello) <= 150 && s.distanza <= 30).map((s) => s.letture.temp!.v);
  for (const s of schede) {
    const l = s.letture.temp; if (!l || s.dislivello == null || Math.abs(s.dislivello) > 150) continue;
    const altre = simili.filter((_, i, a) => a[i] !== l.v || a.length > 3);
    const c = confrontaVicine({ st: '', var: 'temp', t: l.t, v: l.v, q: l.q as any, ...(l.motivo ? { motivo: l.motivo } : {}) }, altre); l.q = c.q; if (c.motivo) l.motivo = c.motivo;
  }
  // Le letture arrivano a orari diversi: si portano tutte a adesso con l'andamento previsto dalle fonti.
  const previsto = (t: number) => mediaPesata(...(serie.map((s) => [interpola(s, 'temp', t), pesoA(s, t)] as const).filter((x) => x[0] != null).reduce((a, x) => (a[0].push(x[0]!), a[1].push(x[1]), a), [[], []] as [number[], number[]])));
  const p0 = previsto(ora), sposta = new Map<number, number>(), aAdesso = (t: number) => { let d = sposta.get(t); if (d === undefined) { const p = previsto(t); sposta.set(t, (d = p == null || p0 == null ? 0 : p0 - p)); } return d; };
  const valide = schede.filter((s) => fresca(s) && s.dislivello != null && s.letture.temp!.q === 'valida' && s.distanza <= RAGGI.attuali + 2);
  const st = q0 == null ? null : stima(valide.map((s) => ({ id: s.stazione.id, v: s.letture.temp!.v + aAdesso(s.letture.temp!.t), z: s.stazione.quota!, d: s.distanza, fiducia: fiduciaRete(s.stazione.rete) })), q0), ok = !!st && st.vicinanza >= VICINANZA_MINIMA;
  for (const s of schede) {
    const l = s.letture.temp, ultima = Math.max(0, ...Object.values(s.letture).map((x) => x!.t));
    if (ora - ultima > 3 * ORA) { s.stato = 'Dato vecchio'; s.impiego = 'esclusa'; s.motivo = 'Ultima lettura troppo vecchia.'; }
    else if (!l) s.motivo = 'Non misura la temperatura dell’aria.';
    else if (!fresca(s)) { s.stato = 'Dato vecchio'; s.impiego = 'esclusa'; s.motivo = 'Temperatura non aggiornata da oltre 100 minuti.'; }
    else if (s.dislivello == null) s.motivo = 'Quota non nota: mostrata, ma non usata nella media.';
    else if (l.q !== 'valida') { s.stato = 'Escluso'; s.impiego = 'esclusa'; s.motivo = l.motivo ?? 'Lettura non affidabile.'; }
    else if (st) { s.peso = st.pesi.get(s.stazione.id) ?? 0; s.alCampo = st.valori.get(s.stazione.id) ?? null; if (ok) s.impiego = 'usata'; else s.motivo = 'Troppo lontana dal campo per stimarlo da sola.'; }
  }
  if (!st || !ok) return { schede, ritocco: null, campo: null, quota: q0 };
  const usate = schede.filter((s) => s.impiego === 'usata').sort((a, b) => b.peso - a.peso), um = usate.filter((s) => s.letture.ur && s.letture.ur.q !== 'scartata' && Math.abs(s.letture.ur.t - s.letture.temp!.t) <= ORA / 2);
  const td = um.length ? mediaPesata(um.map((s) => rugiadaDa(s.letture.temp!.v, s.letture.ur!.v) - 0.0018 * (q0! - s.stazione.quota!)), um.map((s) => s.peso)) : null, rug = td == null ? null : Math.min(td, st.v);
  const campo: AlCampo = { temp: st.v, rugiada: rug, ur: rug == null ? null : Math.round(umiditaDa(st.v, rug)), stazioni: usate.length, gradiente: st.gradiente, t: Math.max(...usate.map((s) => s.letture.temp!.t)), vicine: usate.slice(0, 5).map((s) => s.stazione.nome) };
  const m0 = p0 == null ? null : p0, dettaglio = m0 == null ? [] : usate.slice(0, 5).map((s) => ({ nome: s.stazione.nome, osservata: Math.round(s.alCampo! * 10) / 10, modello: Math.round(m0 * 10) / 10 }));
  return { schede, campo, quota: q0, ritocco: m0 == null ? null : { scarto: st.v - m0, stazioni: usate.length, t: ora, dettaglio } };
}

/** Fino a tre nomi, oltre si dice quante. */
export const nomiModelli = (ids: IdModello[]) => (ids.length > 3 ? `${ids.length} fonti` : ids.map((i) => MODELLI[i].nome).join(', '));
export { dataISO, GIORNO };
