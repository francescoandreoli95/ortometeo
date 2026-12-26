import type { Gruppo, Impostazioni, Livello, Zona } from './tipi.ts';
import type { Notte } from './previsione.ts';
import { ORA } from './tempo.ts';
import { soglie, type SoglieEffettive } from './catalogo.ts';

export interface EsitoGelo {
  livello: Livello; tipo: 'gelo' | 'freddo'; gravita: 0 | 1 | 2 | 3; soglia: number | null; margine: number; soloSuperficie: boolean; discordi: boolean;
  da: number | null; a: number | null; ore: number; profondo: boolean; soglie: SoglieEffettive; rustica: boolean;
}
/** Sotto questa soglia di gelo una pianta è trattata come rustica (criterio dell’app). */
export const RUSTICA = -4;
/**
 * Confronta soglia della pianta e minima prevista. Il margine è una fascia di attenzione, non una correzione:
 * con cielo sereno e aria calma foglie e suolo possono essere più freddi dell’aria a 2 m, ma di quanto dipende dal posto.
 */
export function valutaGelo(g: Gruppo, z: Zona, n: Notte, imp: Impostazioni): EsitoGelo {
  const s = soglie(g), r: EsitoGelo = { livello: 'nessuno', tipo: 'gelo', gravita: 0, soglia: s.gelo?.v ?? null, margine: 0, soloSuperficie: false, discordi: false, da: null, a: null, ore: 0, profondo: false, soglie: s, rustica: false };
  if (!s.gelo) { r.livello = n.tmin ? 'nessuno' : 'ignoto'; if (n.tmin && n.tminPrudente! <= 0) { r.livello = 'possibile'; r.gravita = 1; } return r; }
  if (!n.tmin || !n.ore.length) { r.livello = 'ignoto'; return r; }
  const coperta = z.copertura === 'serra' || z.copertura === 'tunnel', m = imp.margini;
  let margine = coperta ? m.sfavorevoli : n.raggelamento === 'favorevoli' ? m.favorevoli : n.raggelamento === 'sfavorevoli' ? m.sfavorevoli : m.parziali;
  if (!coperta && z.avvallamento === 'si') margine += m.avvallamento;
  r.margine = margine;
  const T = n.tmin.med, L = n.tminPrudente!, S = s.gelo.v, giovane = g.fase === 'semenzaio' || g.fase === 'trapianto' || g.fase === 'fioritura' || g.fase === 'germogli';
  // Una sola cautela per le piante rustiche: sommare modello peggiore e fascia darebbe allarmi inutili ad aglio e cavoli.
  r.rustica = S <= RUSTICA; const vicino = r.rustica ? L <= S || T - margine < S : L <= S + margine;
  r.discordi = n.tmin.min <= S && n.tmin.max > S;
  const finestra = (limite: number, prudente: boolean) => {
    const o = n.ore.filter((x) => (prudente ? Math.min(x.temp.min, x.temp.med) : x.temp.med) <= limite);
    if (o.length) { r.da = o[0]!.t; r.a = o[o.length - 1]!.t; r.ore = o.length; }
    else if (n.oraMinima) { r.da = r.a = n.oraMinima; r.ore = 1; }
  };
  if (T <= S) { r.livello = 'probabile'; r.gravita = 3; r.profondo = T <= S - 2; finestra(S, false); }
  else if (vicino) {
    r.livello = 'possibile'; r.soloSuperficie = L > S;
    r.gravita = L <= S || (n.raggelamento === 'favorevoli' && (z.avvallamento === 'si' || giovane || T <= S + 2)) ? 2 : 1;
    finestra(S + margine, true);
  } else if (s.freddo && T <= s.freddo.v) { r.livello = 'possibile'; r.tipo = 'freddo'; r.soglia = s.freddo.v; r.gravita = giovane ? 2 : 1; finestra(s.freddo.v, false); }
  return r;
}
/** Prima ora del giorno abbastanza tiepida per aprire o scoprire. */
export function oraTiepida(ore: { t: number; temp: { med: number; min: number } }[], soglia: number, da: number, a: number): number | null {
  const limite = Math.max(soglia + 3, 3);
  const o = ore.find((x) => x.t >= da && x.t <= a && x.temp.med >= limite && x.temp.min > Math.max(soglia, 0));
  return o ? o.t : null;
}
export const UN_ORA = ORA;
