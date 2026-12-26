import type { Osservazione, Qualita, Sensore } from './tipi.ts';
import { ORA } from './tempo.ts';
import { mediana } from './statistica.ts';

const LIMITI: Record<string, [number, number]> = { temp: [-30, 48], ur: [0, 100], pioggia: [0, 200], vento: [0, 200], raffica: [0, 250], direzione: [0, 360], rad: [0, 1400], usuolo: [0, 100], tsuolo: [-20, 60], luce: [0, 200000], bagnatura: [0, 100], batteria: [0, 100] };

/** Controlli su una sola serie (stessa stazione e grandezza). I valori non vengono cambiati: cambia solo il giudizio. */
export function controlla(serie: Osservazione[], ora: number): Osservazione[] {
  const out: Osservazione[] = [];
  const s = [...serie].sort((a, b) => a.t - b.t);
  let ultimo: Osservazione | null = null, inizioUguali = 0;
  for (const o of s) {
    const x: Osservazione = { ...o };
    const segna = (q: Qualita, m: string) => { if (x.q === 'valida' || (x.q === 'sospetta' && q === 'scartata')) { x.q = q; x.motivo = m; } };
    if (out.length && out[out.length - 1]!.t === x.t) {
      if (out[out.length - 1]!.v === x.v) continue; // doppione identico dopo una riconnessione
      segna('scartata', 'Due letture diverse per lo stesso orario');
    }
    const [lo, hi] = LIMITI[x.var] ?? [-Infinity, Infinity];
    if (!Number.isFinite(x.v) || x.v < lo || x.v > hi) segna('scartata', 'Valore fuori dai limiti fisici');
    if (x.t > ora + 10 * 60000) segna('scartata', 'Orario nel futuro');
    if (ultimo && x.q !== 'scartata') {
      const dt = (x.t - ultimo.t) / ORA;
      if (x.var === 'temp' && dt > 0 && dt <= 1 && Math.abs(x.v - ultimo.v) > 8) segna('sospetta', `Salto di ${Math.abs(x.v - ultimo.v).toFixed(1)} °C in meno di un’ora`);
      if (x.v !== ultimo.v) inizioUguali = x.t;
      else if (x.var === 'temp' && x.t - inizioUguali >= 6 * ORA) segna('sospetta', 'Valore identico da oltre 6 ore: sensore forse bloccato');
    } else if (!ultimo) inizioUguali = x.t;
    if (x.q !== 'scartata') ultimo = x;
    out.push(x);
  }
  return out;
}

/** Una misura estrema ma plausibile si conferma se concorda con le stazioni vicine. */
export function confrontaVicine(o: Osservazione, vicine: number[]): Osservazione {
  if (o.var !== 'temp' || o.q === 'scartata' || vicine.length < 2) return o;
  const m = mediana(vicine)!;
  if (Math.abs(o.v - m) > 10) return { ...o, q: 'sospetta', motivo: `Lontana ${Math.abs(o.v - m).toFixed(1)} °C dalle stazioni vicine` };
  if (o.q === 'sospetta' && Math.abs(o.v - m) <= 4) return { ...o, q: 'valida', motivo: 'Valore insolito confermato dalle stazioni vicine' };
  return o;
}

export interface Lettura { t: number; v: number }
export interface EsitoPioggia { intervalli: { da: number; a: number; mm: number; q: Qualita; motivo?: string }[]; doppioni: number; azzeramenti: number }
/** Pluviometro che riporta un totale crescente: differenze fra letture, con azzeramenti e doppioni gestiti. */
export function daContatore(letture: Lettura[]): EsitoPioggia {
  const s = [...letture].sort((a, b) => a.t - b.t), r: EsitoPioggia = { intervalli: [], doppioni: 0, azzeramenti: 0 };
  let p: Lettura | null = null;
  for (const l of s) {
    if (!Number.isFinite(l.v) || l.v < 0) continue;
    if (p && l.t === p.t) { r.doppioni++; continue; }
    if (p) {
      let mm = l.v - p.v, motivo: string | undefined;
      if (mm < 0) { r.azzeramenti++; mm = l.v; motivo = 'Contatore azzerato: conta solo la pioggia dopo l’azzeramento'; }
      mm = Math.round(mm * 100) / 100;
      const h = (l.t - p.t) / ORA, troppo = mm / Math.max(h, 1 / 12) > 200;
      r.intervalli.push({ da: p.t, a: l.t, mm, q: troppo ? 'scartata' : 'valida', ...(troppo ? { motivo: 'Aumento impossibile per la pioggia reale' } : motivo ? { motivo } : {}) });
    }
    p = l;
  }
  return r;
}
/** Pluviometro che riporta mm per intervallo: elimina i doppioni con lo stesso orario. */
export function daIntervalli(letture: Lettura[], passoMin: number): EsitoPioggia {
  const visti = new Set<number>(), r: EsitoPioggia = { intervalli: [], doppioni: 0, azzeramenti: 0 };
  for (const l of [...letture].sort((a, b) => a.t - b.t)) {
    if (!Number.isFinite(l.v) || l.v < 0) continue;
    if (visti.has(l.t)) { r.doppioni++; continue; }
    visti.add(l.t);
    const troppo = l.v / Math.max(passoMin / 60, 1 / 12) > 200;
    r.intervalli.push({ da: l.t - passoMin * 60000, a: l.t, mm: l.v, q: troppo ? 'scartata' : 'valida', ...(troppo ? { motivo: 'Intensità impossibile' } : {}) });
  }
  return r;
}
/** mm/h: integra l’intensità fino alla lettura successiva, al massimo per il doppio del passo previsto. */
export function daIntensita(letture: Lettura[], passoMin: number): EsitoPioggia {
  const s = [...letture].sort((a, b) => a.t - b.t), r: EsitoPioggia = { intervalli: [], doppioni: 0, azzeramenti: 0 };
  for (let i = 0; i < s.length; i++) {
    const l = s[i]!; if (i && s[i - 1]!.t === l.t) { r.doppioni++; continue; }
    if (!Number.isFinite(l.v) || l.v < 0) continue;
    const fine = Math.min(s[i + 1]?.t ?? l.t + passoMin * 60000, l.t + 2 * passoMin * 60000);
    r.intervalli.push({ da: l.t, a: fine, mm: Math.round(((l.v * (fine - l.t)) / ORA) * 100) / 100, q: l.v > 200 ? 'scartata' : 'valida' });
  }
  return r;
}
export function pioggiaSensore(s: Sensore, letture: Lettura[]): EsitoPioggia {
  const c = letture.map((l) => ({ t: l.t, v: l.v * s.calScala + s.calScarto }));
  return s.modoPioggia === 'contatore' ? daContatore(c) : s.modoPioggia === 'intensita' ? daIntensita(c, s.frequenzaMin) : daIntervalli(c, s.frequenzaMin);
}
export type StatoSonda = 'attivo' | 'in_ritardo' | 'offline' | 'in_pausa' | 'mai_letto';
export function statoSensore(s: Sensore, ultima: number | null, ora: number): StatoSonda {
  if (s.inPausa) return 'in_pausa';
  if (ultima == null) return 'mai_letto';
  const r = (ora - ultima) / 60000;
  return r <= Math.max(30, s.frequenzaMin * 3) ? 'attivo' : r <= Math.max(180, s.frequenzaMin * 12) ? 'in_ritardo' : 'offline';
}
