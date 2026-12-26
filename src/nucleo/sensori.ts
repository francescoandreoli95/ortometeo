import type { Sensore } from './tipi.ts';
import type { PioggiaLocale } from './acqua.ts';
import { pioggiaSensore, statoSensore } from './qualita.ts';
import { GIORNO, ORA } from './tempo.ts';

/** Traduce le letture personali in condizioni di zona. Sonde in pausa, offline o non calibrate non decidono nulla. */
export function condizioniSensori(sensori: Sensore[], misure: Record<string, { t: number; v: number }[]>, ora: number): { pioggiaZona: Record<string, PioggiaLocale[]>; terrenoZona: Record<string, { valore: 0 | 1 | 2; t: number; nome: string }> } {
  const pioggiaZona: Record<string, PioggiaLocale[]> = {}, terrenoZona: Record<string, { valore: 0 | 1 | 2; t: number; nome: string }> = {};
  for (const s of sensori) {
    if (s.eliminato || s.inPausa) continue;
    const l = [...(misure[s.id] ?? [])].sort((a, b) => a.t - b.t), u = l[l.length - 1]; if (!u) continue;
    const st = statoSensore(s, u.t, ora);
    if (s.tipo === 'pluviometro') {
      // Se il pluviometro è offline la pioggia locale è sconosciuta: non vale come «non ha piovuto».
      if (st === 'offline' || pioggiaZona[s.zonaId]) continue;
      const buco = s.modoPioggia !== 'contatore' && l.some((x, i) => i > 0 && x.t - l[i - 1]!.t > Math.max(3 * ORA, s.frequenzaMin * 12 * 60000) && x.t > ora - 14 * GIORNO);
      if (buco) continue; // ore senza letture: la pioggia di quel periodo non è nota
      pioggiaZona[s.zonaId] = pioggiaSensore(s, l).intervalli.filter((i) => i.q !== 'scartata' && i.a > ora - 14 * GIORNO).map(({ da, a, mm }) => ({ da, a, mm }));
    }
    if (s.tipo === 'umidita_terreno' && s.calibrato && s.secco != null && s.bagnato != null && s.secco !== s.bagnato && ora - u.t < 6 * ORA) {
      const q = (u.v - s.secco) / (s.bagnato - s.secco);
      terrenoZona[s.zonaId] = { valore: q < 0.3 ? 0 : q < 0.8 ? 1 : 2, t: u.t, nome: s.nome };
    }
  }
  return { pioggiaZona, terrenoZona };
}
