// Bilancio idrico FAO-56: ETc = ET₀ × Kc, deficit entro la riserva del suolo.
import type { Evento, Gruppo, SerieModello, Zona } from './tipi.ts';
import { valore } from './fonti/openmeteo.ts';
import { kcFase, SPECIE, SUOLI } from './catalogo.ts';
import { GIORNO, ORA } from './tempo.ts';
import { arrotonda } from './statistica.ts';

/** 1 mm su 1 m² = 1 litro netto. */
export const litriNetti = (mm: number, m2: number) => mm * m2;
export const litriLordi = (netti: number, efficienza: number | null) => (efficienza && efficienza > 0 && efficienza <= 1 ? netti / efficienza : null);
export const minutiIrrigazione = (lordi: number | null, portata: number | null) => (lordi != null && portata && portata > 0 ? lordi / portata : null);

export interface PioggiaLocale { da: number; a: number; mm: number }
export interface StatoAcqua {
  modo: 'numerico' | 'condizionale';
  /** Deficit in mm: minimo se la pioggia vicina è arrivata anche qui, massimo se non è arrivata. */
  deficit: { min: number; max: number } | null;
  raw: number | null; taw: number | null; kc: number | null; et0: number | null; litri: number | null; lordi: number | null; minuti: number | null;
  lettura: { valore: 0 | 1 | 2; t: number } | null; mancano: string[]; note: string[];
}
const eventiDi = (g: Gruppo, ev: Evento[]) => ev.filter((e) => !e.annullato && (e.gruppi?.length ? e.gruppi.includes(g.id) : e.zonaId === g.zonaId));

export function ultimaLettura(g: Gruppo, ev: Evento[]): { valore: 0 | 1 | 2; t: number } | null {
  let u: Evento | null = null;
  for (const e of eventiDi(g, ev)) if (e.tipo === 'terreno' && e.valore != null && (!u || e.t > u.t)) u = e;
  return u ? { valore: u.valore as 0 | 1 | 2, t: u.t } : null;
}
export function ultimaAcqua(g: Gruppo, ev: Evento[]): number | null {
  let t: number | null = null;
  for (const e of eventiDi(g, ev)) if (e.tipo === 'irrigato' && (t == null || e.t > t)) t = e.t;
  return t;
}
export function et0Fra(serie: SerieModello[], da: number, a: number): number | null {
  const s = serie.find((x) => x.modello === 'ecmwf_ifs') ?? serie[0]; if (!s) return null;
  let tot = 0, n = 0, attese = 0;
  for (let t = Math.ceil(da / ORA) * ORA; t <= a; t += ORA) { attese++; const v = valore(s, 'et0', t); if (v != null) { tot += v; n++; } }
  return attese === 0 ? 0 : n >= attese * 0.95 ? tot : null;
}

/** Le misure coprono il periodo? Ore senza letture non valgono «zero pioggia». */
export function copre(p: PioggiaLocale[] | null, da: number, a: number): boolean {
  if (a - da <= 2 * ORA) return true; if (!p?.length) return false;
  let tot = 0, fino = da; for (const x of [...p].sort((q, r) => q.da - r.da)) { const i = Math.max(fino, x.da), f = Math.min(a, x.a); if (f > i) { tot += f - i; fino = f; } }
  return tot >= (a - da - 3 * ORA) * 0.9;
}
/**
 * locale: pioggia misurata nella zona (null = nessun pluviometro valido). vicina: pioggia di stazioni entro il primo raggio.
 * La previsione di pioggia non entra mai nel deficit: resta uno scenario a parte.
 */
export function bilancio(g: Gruppo, z: Zona, ev: Evento[], serie: SerieModello[], locale: PioggiaLocale[] | null, vicina: PioggiaLocale[] | null, ora: number): StatoAcqua {
  const r: StatoAcqua = { modo: 'condizionale', deficit: null, raw: null, taw: null, kc: null, et0: null, litri: null, lordi: null, minuti: null, lettura: ultimaLettura(g, ev), mancano: [], note: [] };
  const s = g.specie ? SPECIE.get(g.specie) : undefined, k = s ? kcFase(s, g.fase) : null;
  if (g.contenitore === 'vaso') { r.mancano.push('Per i vasi il calcolo di campo non vale: conta il controllo del substrato.'); return r; }
  if (!s?.kc || !k) r.mancano.push('Manca un coefficiente colturale verificato per questa pianta.');
  if (z.suolo === 'ns') r.mancano.push('Manca il tipo di suolo della zona.');
  const l = r.lettura;
  if (!l || ora - l.t > 14 * GIORNO) r.mancano.push('Manca un controllo recente del terreno da cui partire.');
  if (r.mancano.length || !s?.kc || !k || z.suolo === 'ns' || !l) return r;
  const suolo = SUOLI[z.suolo], taw = 1000 * (suolo.cc - suolo.pa) * s.kc.radici;
  const et0 = et0Fra(serie, l.t, ora);
  if (et0 == null) { r.mancano.push('Manca l’evapotraspirazione dei giorni trascorsi dall’ultimo controllo.'); return r; }
  const riparata = z.riparoPioggia === 'si' || z.copertura === 'serra' || z.copertura === 'tunnel';
  if (locale && !copre(locale, l.t, ora)) { r.note.push('Il pluviometro non copre tutto il tempo dall’ultimo controllo.'); locale = null; }
  if (!riparata && !locale && !copre(vicina, l.t, ora)) { r.mancano.push('Non è nota la pioggia caduta dall’ultimo controllo del terreno.'); return r; }
  const giorni = Math.max(1, (ora - l.t) / GIORNO), etc = (et0 * k.kc) / giorni;
  const p = Math.max(0.1, Math.min(0.8, s.kc.p + 0.04 * (5 - etc))), raw = p * taw;
  const irr = eventiDi(g, ev).filter((e) => e.tipo === 'irrigato' && e.t > l.t && e.t <= ora).sort((a, b) => a.t - b.t);
  const sup = g.superficie ?? null;
  const m = serie.find((x) => x.modello === 'ecmwf_ifs') ?? serie[0]!;
  const corri = (piogge: PioggiaLocale[]) => {
    let d = l.valore === 2 ? 0 : l.valore === 1 ? raw / 2 : raw;
    const eventi: { t: number; f: (d: number) => number }[] = [];
    // Pioggia efficace: sotto 0,2 × ET₀ del giorno si perde per evaporazione, l’eccesso oltre il deficit percola.
    const perGiorno = new Map<number, number>();
    if (!riparata) for (const x of piogge) if (x.a > l.t && x.a <= ora) { const g0 = Math.floor(x.a / GIORNO); perGiorno.set(g0, (perGiorno.get(g0) ?? 0) + x.mm); }
    for (const [g0, mm] of perGiorno) { const soglia = 0.2 * (et0 / giorni); if (mm >= soglia) eventi.push({ t: Math.min(ora, (g0 + 1) * GIORNO - 1), f: (x) => x - mm }); }
    for (const e of irr) {
      const mm = e.valore != null && sup ? (e.valore * (z.efficienza ?? 1)) / sup : null;
      eventi.push({ t: e.t, f: (x) => (mm == null ? Math.min(x, raw / 2) : x - mm) });
    }
    eventi.sort((a, b) => a.t - b.t);
    let i = 0;
    for (let t = Math.ceil(l.t / ORA) * ORA; t <= ora; t += ORA) {
      while (i < eventi.length && eventi[i]!.t <= t) d = Math.max(0, eventi[i++]!.f(d));
      d = Math.min(taw, d + (valore(m, 'et0', t) ?? 0) * k.kc);
    }
    while (i < eventi.length) d = Math.max(0, eventi[i++]!.f(d));
    return d;
  };
  const max = corri(locale ?? []), min = locale ? max : corri(vicina ?? []);
  if (irr.some((e) => e.valore == null)) r.note.push('Un’irrigazione è senza quantità: è stata considerata parziale.');
  if (irr.some((e) => e.valore != null) && z.efficienza == null) r.note.push('Efficienza dell’impianto non indicata: tutta l’acqua data è considerata utile.');
  if (!locale && !riparata) r.note.push(vicina?.length ? 'La pioggia viene da stazioni vicine, non dal tuo campo: il deficit è un intervallo.' : 'Nessuna pioggia misurata nella zona.');
  if (riparata) r.note.push('Zona riparata: la pioggia non è conteggiata.');
  r.modo = 'numerico'; r.deficit = { min: arrotonda(min), max: arrotonda(max) }; r.raw = arrotonda(raw); r.taw = arrotonda(taw); r.kc = arrotonda(k.kc, 2); r.et0 = arrotonda(et0);
  if (sup) { r.litri = arrotonda(litriNetti(max, sup), 0); r.lordi = litriLordi(litriNetti(max, sup), z.efficienza); r.minuti = minutiIrrigazione(r.lordi, z.portata); }
  return r;
}
