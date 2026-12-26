// Fasi lunari: istanti di luna nuova, quarti e piena. Formule di J. Meeus, «Astronomical Algorithms», cap. 49.
import { GIORNO } from './tempo.ts';
export type Quarto = 0 | 1 | 2 | 3; // nuova, primo quarto, piena, ultimo quarto
export interface Evento4 { t: number; q: Quarto }
export const NOME_QUARTO = ['Luna nuova', 'Primo quarto', 'Luna piena', 'Ultimo quarto'] as const;
const G = Math.PI / 180, s = (x: number) => Math.sin(x * G), c = (x: number) => Math.cos(x * G);
/** Istante (ms UTC) della fase: k intero = luna nuova, +0,25 primo quarto, +0,5 piena, +0,75 ultimo quarto. */
function istanteFase(k: number, q: Quarto): number {
  const T = k / 1236.85, T2 = T * T, T3 = T2 * T, T4 = T3 * T, E = 1 - 0.002516 * T - 0.0000074 * T2;
  const j = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
  const M = 2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3, L = 201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4, F = 160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4, O = 124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3;
  let d: number;
  if (q === 0 || q === 2) {
    const [a, b, e, f, g, h, i] = q === 0 ? [-0.4072, 0.17241, 0.01608, 0.01039, 0.00739, -0.00514, 0.00208] : [-0.40614, 0.17302, 0.01614, 0.01043, 0.00734, -0.00515, 0.00209];
    d = a! * s(L) + b! * E * s(M) + e! * s(2 * L) + f! * s(2 * F) + g! * E * s(L - M) + h! * E * s(L + M) + i! * E * E * s(2 * M) - 0.00111 * s(L - 2 * F) - 0.00057 * s(L + 2 * F) + 0.00056 * E * s(2 * L + M) - 0.00042 * s(3 * L) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F) - 0.00024 * E * s(2 * L - M) - 0.00017 * s(O) - 0.00007 * s(L + 2 * M) + 0.00004 * s(2 * L - 2 * F) + 0.00004 * s(3 * M) + 0.00003 * s(L + M - 2 * F) + 0.00003 * s(2 * L + 2 * F) - 0.00003 * s(L + M + 2 * F) + 0.00003 * s(L - M + 2 * F);
  } else {
    d = -0.62801 * s(L) + 0.17172 * E * s(M) - 0.01183 * E * s(L + M) + 0.00862 * s(2 * L) + 0.00804 * s(2 * F) + 0.00454 * E * s(L - M) + 0.00204 * E * E * s(2 * M) - 0.0018 * s(L - 2 * F) - 0.0007 * s(L + 2 * F) - 0.0004 * s(3 * L) - 0.00034 * E * s(2 * L - M) + 0.00032 * E * s(M + 2 * F) + 0.00032 * E * s(M - 2 * F) - 0.00028 * E * E * s(L + 2 * M) + 0.00027 * E * s(2 * L + M) - 0.00017 * s(O) - 0.00005 * s(L - M - 2 * F) + 0.00004 * s(2 * L + 2 * F) - 0.00004 * s(L + M + 2 * F) + 0.00004 * s(L - 2 * M) + 0.00003 * s(L + M - 2 * F) + 0.00003 * s(3 * M);
    const w = 0.00306 - 0.00038 * E * c(M) + 0.00026 * c(L) - 0.00002 * c(L - M) + 0.00002 * c(L + M) + 0.00002 * c(2 * F); d += q === 1 ? w : -w;
  }
  return (j + d - 2440587.5) * GIORNO - 69000; // da tempo dinamico a tempo universale: circa 69 s in questi anni
}
/** Tutte le fasi principali fra due istanti, in ordine. */
export function fasi(da: number, a: number): Evento4[] {
  const k0 = Math.floor((da / GIORNO - 10962.6) / 29.530588861) - 1, r: Evento4[] = [];
  for (let k = k0; ; k++) for (const q of [0, 1, 2, 3] as Quarto[]) { const t = istanteFase(k + q / 4, q); if (t > a) return r; if (t >= da) r.push({ t, q }); }
}
export interface Luna { fase: number; luce: number; nome: string; cresce: boolean; prossima: Evento4; svolta: Evento4 }
const memo = new Map<number, Evento4[]>();
/** Stato della luna: fase 0–1 (0 nuova, 0,5 piena), parte illuminata, verso, prossima fase e prossimo cambio di verso. */
export function luna(t: number): Luna {
  const g = Math.floor(t / (8 * GIORNO)); let e = memo.get(g); if (!e) { e = fasi((g - 2) * 8 * GIORNO, (g + 6) * 8 * GIORNO); memo.set(g, e); }
  const i = e.findIndex((x) => x.t > t), a = e[i - 1]!, b = e[i]!, f = (a.q + (t - a.t) / (b.t - a.t)) / 4, luce = (1 - Math.cos(2 * Math.PI * f)) / 2, vicino = (x: Evento4) => Math.abs(x.t - t) < GIORNO / 2, v = [a, b].find(vicino);
  return { fase: f, luce, cresce: f < 0.5, prossima: b, svolta: e.slice(i).find((x) => x.q === 0 || x.q === 2)!, nome: v ? NOME_QUARTO[v.q] : f < 0.25 ? 'Falce crescente' : f < 0.5 ? 'Gibbosa crescente' : f < 0.75 ? 'Gibbosa calante' : 'Falce calante' };
}
