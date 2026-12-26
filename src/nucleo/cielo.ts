// Dal numero al cielo: che tempo mostrare per un'ora, un giorno, una notte. Nessun disegno qui.
import type { GiornoPrev, OraPrev } from './previsione.ts';
import { mediana, numeri } from './statistica.ts';
export type Cielo = 'sereno' | 'poco' | 'nuvoloso' | 'coperto' | 'nebbia' | 'pioviggine' | 'rovesci' | 'pioggia' | 'temporale' | 'neve' | 'ignoto';
export const NOME_CIELO: Record<Cielo, string> = { sereno: 'Sereno', poco: 'Poco nuvoloso', nuvoloso: 'Nuvoloso', coperto: 'Coperto', nebbia: 'Nebbia', pioviggine: 'Pioviggine', rovesci: 'Rovesci', pioggia: 'Pioggia', temporale: 'Temporali', neve: 'Neve', ignoto: 'Dati mancanti' };
const daNubi = (n: number | null): Cielo => (n == null ? 'ignoto' : n <= 20 ? 'sereno' : n <= 50 ? 'poco' : n <= 85 ? 'nuvoloso' : 'coperto');
export function cieloOra(o: OraPrev): Cielo {
  const p = o.pioggia?.med ?? 0;
  if (o.temporali.length >= Math.min(2, o.n)) return 'temporale';
  if ((o.neve ?? 0) >= 0.1) return 'neve';
  if (p >= 0.3) return (o.nubi ?? 100) < 65 ? 'rovesci' : 'pioggia';
  if (p >= 0.1) return 'pioviggine';
  if (o.nebbia >= Math.min(2, o.n)) return 'nebbia';
  return daNubi(o.nubi);
}
/** Riassunto di più ore: vince il fenomeno, altrimenti la nuvolosità mediana. */
export function cieloOre(ore: OraPrev[]): Cielo {
  if (!ore.length) return 'ignoto'; const c = ore.map(cieloOra), q = (...k: Cielo[]) => c.filter((x) => k.includes(x)).length, bagnate = q('pioggia', 'rovesci', 'pioviggine', 'temporale');
  if (q('temporale') >= 2) return 'temporale'; if (q('neve') >= 2) return 'neve';
  const mm = ore.reduce((s, o) => s + (o.pioggia?.med ?? 0), 0), nubi = mediana(numeri(ore.map((o) => o.nubi)));
  if (mm >= 1) return bagnate <= ore.length / 2 && (nubi ?? 100) < 80 ? 'rovesci' : 'pioggia'; if (bagnate >= 3) return 'pioviggine';
  if (q('nebbia') > ore.length / 2) return 'nebbia'; return daNubi(nubi);
}
export function cieloGiorno(g: GiornoPrev, alba: number, tramonto: number): Cielo { const o = g.ore.filter((x) => x.t >= alba - 1800000 && x.t <= tramonto + 1800000); return cieloOre(o.length ? o : g.ore); }
/** Gradi interi, come in ogni bollettino. I decimali restano nei dettagli. */
export const intero = (v: number): string => `${Math.round(v) === 0 ? 0 : String(Math.round(v)).replace('-', '−')}°`;
export const decimo = (v: number): string => { const s = (Math.round(v * 10) / 10).toFixed(1).replace('.', ',').replace(',0', '').replace('-', '−'); return `${s === '−0' ? '0' : s}°`; };
