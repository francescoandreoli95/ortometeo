// ItaliaMeteo / MeteoHub: osservazioni della rete regionale e di MeteoNetwork.
// Accesso libero agli ultimi 10 giorni, licenza CC BY 4.0. Formato verificato il 26/12/2026.
import type { GrandezzaOss, Osservazione, Stazione } from '../tipi.ts';
import { ORA } from '../tempo.ts';

export const ORIGINE_METEOHUB = 'https://meteohub.agenziaitaliameteo.it';
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
export const PRODOTTI = { termo: 'B12101 or B13003', pioggia: 'B13011', vento: 'B11001 or B11002 or B11041', rad: 'B14198' } as const;
export type Famiglia = keyof typeof PRODOTTI;

export function urlOsservazioni(f: Famiglia, da: number, a: number, lat: number, lon: number, raggioKm: number, origine = ORIGINE_METEOHUB): string {
  const dLat = raggioKm / 111.2, dLon = raggioKm / (111.2 * Math.cos((lat * Math.PI) / 180));
  const p = new URLSearchParams({
    q: `reftime: >=${utc(da)},<=${utc(a)};product:${PRODOTTI[f]};license:CCBY_COMPLIANT`,
    lonmin: (lon - dLon).toFixed(3), latmin: (lat - dLat).toFixed(3), lonmax: (lon + dLon).toFixed(3), latmax: (lat + dLat).toFixed(3),
  });
  return `${origine}/api/observations?${p}`;
}

/** MeteoHub accetta al massimo 3 giorni per richiesta (visto dal vivo il 26/12/2026): il periodo si divide in finestre che iniziano a ore intere. */
export function finestre(da: number, a: number): [number, number][] {
  const r: [number, number][] = []; for (let x = Math.floor(da / ORA) * ORA; x < a; x += 71 * ORA) r.push([x, Math.min(a, x + 71 * ORA)]); return r;
}
/** Un'ora di pioggia letta a metà non deve sostituire la stessa ora già completa. */
export const piuCompleta = (vecchia: Osservazione | undefined, nuova: Osservazione): Osservazione => (vecchia && nuova.var === 'pioggia' && (vecchia.dur ?? 0) > (nuova.dur ?? 0) ? vecchia : nuova);

/** Quote delle stazioni attorno a Cannara, lette dalle schede MeteoHub il 26/12/2026: nelle risposte dal vivo spesso mancano. */
const QUOTE: Record<string, number> = { Bevagna: 205, 'Bastia Umbra': 197, 'La Bolsella': 696, Foligno: 222, Armenzano: 725, Petrignano: 210, 'Ponte Nuovo di Torg.': 182, Bastardo: 325, Pianello: 249, 'La Bruna': 247 };
const CODICI: Record<string, { var: GrandezzaOss; conv: (v: number) => number; lev: string }> = {
  B12101: { var: 'temp', conv: (v) => Math.round((v - 273.15) * 10) / 10, lev: '103,2000,0,0' },
  B13003: { var: 'ur', conv: (v) => v, lev: '103,2000,0,0' },
  B11001: { var: 'direzione', conv: (v) => v, lev: '103,10000,0,0' },
  B11002: { var: 'vento', conv: (v) => Math.round(v * 36) / 10, lev: '103,10000,0,0' },
  B11041: { var: 'raffica', conv: (v) => Math.round(v * 36) / 10, lev: '103,10000,0,0' },
  B14198: { var: 'rad', conv: (v) => v, lev: '1,0,0,0' },
};

export function leggiOsservazioni(j: any): { stazioni: Stazione[]; osservazioni: Osservazione[] } {
  if (!j || !Array.isArray(j.data)) throw new Error('MeteoHub: risposta in formato inatteso');
  const stazioni: Stazione[] = [], osservazioni: Osservazione[] = [];
  for (const d of j.data) {
    const s = d?.stat; if (!s || typeof s.lat !== 'number' || typeof s.lon !== 'number') continue;
    const det = (k: string) => (s.details ?? []).find((x: any) => x.var === k)?.val;
    const id = `${s.net}:${s.lat},${s.lon}`;
    const nome = String(det('B01019') ?? s.ident ?? 'Senza nome'); stazioni.push({ id, nome, rete: String(s.net), lat: s.lat, lon: s.lon, quota: typeof det('B07030') === 'number' ? det('B07030') : s.net === 'dpcn-umbria' ? (QUOTE[nome] ?? null) : null });
    let pioggia: { passo: number; val: any[] } | null = null;
    for (const p of d.prod ?? []) {
      if (p.var === 'B13011') {
        const m = /^1,0,(\d+)$/.exec(p.trange ?? ''); if (!m) continue;
        const passo = +m[1]!;
        if (passo > 0 && passo <= 3600 && (!pioggia || p.val.length * passo > pioggia.val.length * pioggia.passo)) pioggia = { passo, val: p.val };
        continue;
      }
      const c = CODICI[p.var]; if (!c || p.lev !== c.lev) continue;
      for (const v of p.val ?? []) {
        const t = Date.parse(v.ref + 'Z');
        if (!Number.isFinite(t) || typeof v.val !== 'number') continue;
        osservazioni.push({ st: id, var: c.var, t, v: c.conv(v.val), q: v.rel === 0 ? 'sospetta' : 'valida', ...(v.rel === 0 ? { motivo: 'Segnalata come poco affidabile dalla fonte' } : {}) });
      }
    }
    if (pioggia) osservazioni.push(...oreDiPioggia(id, pioggia.passo, pioggia.val));
  }
  return { stazioni, osservazioni };
}

/** Le piogge arrivano a passi di un minuto o di un’ora: qui diventano ore intere, con la durata davvero coperta. */
function oreDiPioggia(st: string, passo: number, val: any[]): Osservazione[] {
  const visti = new Set<number>(), ore = new Map<number, { mm: number; s: number; dubbio: boolean }>();
  for (const v of val) {
    const t = Date.parse(v.ref + 'Z');
    if (!Number.isFinite(t) || typeof v.val !== 'number' || visti.has(t)) continue;
    visti.add(t);
    const k = Math.ceil(t / ORA) * ORA, o = ore.get(k) ?? { mm: 0, s: 0, dubbio: false };
    if (v.val < 0 || v.val > 200) { o.dubbio = true; ore.set(k, o); continue; }
    o.mm += v.val; o.s += passo; if (v.rel === 0) o.dubbio = true;
    ore.set(k, o);
  }
  return [...ore].map(([t, o]) => ({ st, var: 'pioggia' as const, t, v: Math.round(o.mm * 10) / 10, dur: Math.min(3600, o.s), q: o.dubbio ? ('sospetta' as const) : ('valida' as const) }));
}
