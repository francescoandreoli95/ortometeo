// Simboli del tempo e fase della luna. Tutto SVG, nessuna immagine esterna.
import { NOME_CIELO, type Cielo } from '../nucleo/cielo.ts';
import { luna } from '../nucleo/luna.ts';

const NUBE = 'M17 47a11.5 11.5 0 0 1-1.6-22.9A15.5 15.5 0 0 1 45 20.6 13.3 13.3 0 0 1 48 47Z', SOLE = 'var(--sole)';
const raggi = (cx: number, cy: number, r: number, n = 8) => Array.from({ length: n }, (_, i) => <rect x={cx - 2} y={cy - r - 9.5} width="4" height="6.5" rx="2" transform={`rotate(${(i * 360) / n} ${cx} ${cy})`} />);
const falce = <path d="M45 40.6A19 19 0 1 1 28.2 13a15.6 15.6 0 0 0 16.8 27.6Z" />;
const gocce = (x: number[], y = 50, h = 9) => x.map((v) => <rect x={v} y={y} width="4" height={h} rx="2" fill="var(--goccia)" transform={`rotate(14 ${v} ${y})`} />);
/** Simbolo del tempo. Le nuvole prendono il colore da --nube, la luna da --luna: funziona su chiaro e su scuro. */
export function Simbolo({ c, notte = false, d = 40, titolo }: { c: Cielo; notte?: boolean; d?: number; titolo?: string }) {
  const astro = notte ? <g fill="var(--luna)" transform="translate(16 -6) scale(.8)">{falce}</g> : <g fill={SOLE}><circle cx="42" cy="21" r="11.5" />{raggi(42, 21, 11)}</g>, nube = (g: string, k = '--nube') => <path d={NUBE} fill={`var(${k})`} transform={g} />;
  const x = c === 'sereno' ? (notte ? <g fill="var(--luna)" transform="translate(0 2)">{falce}</g> : <g fill={SOLE}><circle cx="32" cy="32" r="15" />{raggi(32, 32, 15)}</g>)
    : c === 'poco' ? <>{astro}{nube('translate(3 14) scale(.82)')}</> : c === 'nuvoloso' ? <>{nube('translate(22 2) scale(.66)', '--nube2')}{nube('translate(0 9)')}</> : c === 'coperto' ? <>{nube('translate(16 0) scale(.78)', '--nube2')}{nube('translate(0 9)', '--nube3')}</>
    : c === 'nebbia' ? <><path d={NUBE} fill="var(--nube)" transform="translate(4 -6) scale(.88)" />{[[10, 42, 44], [16, 50, 38], [8, 58, 30]].map(([a, b, w]) => <rect x={a} y={b} width={w} height="4.5" rx="2.25" fill="var(--nube2)" />)}</>
    : c === 'rovesci' ? <>{astro}{nube('translate(3 7) scale(.82)')}{gocce([17, 29, 41], 49, 9)}</> : c === 'pioviggine' ? <>{nube('translate(0 -4)', '--nube')}{gocce([20, 32, 44], 49, 6)}</> : c === 'pioggia' ? <>{nube('translate(0 -6)', '--nube3')}{gocce([14, 25, 36, 47], 46, 13)}</>
    : c === 'temporale' ? <>{nube('translate(0 -6)', '--nube3')}{gocce([14, 48], 46, 10)}<path d="M33 36h11l-7 10h7L28 63l4.5-12H25Z" fill={SOLE} /></> : c === 'neve' ? <>{nube('translate(0 -6)', '--nube')}{[[17, 50], [31, 48], [45, 50], [24, 59], [38, 59]].map(([a, b]) => <circle cx={a} cy={b} r="3.2" fill="var(--fiocco)" />)}</>
    : <text x="32" y="44" text-anchor="middle" font-size="34" font-weight="700" fill="currentColor">?</text>;
  return <svg class="sim" width={d} height={d} viewBox="0 0 64 64" role={titolo ? 'img' : undefined} aria-label={titolo} aria-hidden={titolo ? undefined : 'true'}>{x}</svg>;
}
/** Luna con la parte illuminata reale della data. */
export function LunaIcona({ t, d = 28, titolo }: { t: number; d?: number; titolo?: string }) {
  const f = luna(t).fase, r = 15, k = Math.cos(2 * Math.PI * f) * r;
  return <svg class="lunetta" width={d} height={d} viewBox="-16 -16 32 32" role={titolo ? 'img' : undefined} aria-label={titolo} aria-hidden={titolo ? undefined : 'true'}><circle r={r} fill="#4A4E63" /><path transform={f < 0.5 ? undefined : 'scale(-1 1)'} d={`M0 ${-r}A${r} ${r} 0 0 1 0 ${r}A${Math.abs(k)} ${r} 0 0 ${k > 0 ? 0 : 1} 0 ${-r}Z`} fill="#FFDF85" /><circle r={r} fill="none" stroke="#8A8EA5" stroke-width="1" /></svg>;
}
/** Un colore pieno per ogni tempo: il testo sopra è sempre bianco, contrasto almeno 4,5. */
const GIORNO: Record<Cielo, string> = { sereno: '#1668C7', poco: '#2A6BB8', nuvoloso: '#48699A', coperto: '#58687F', nebbia: '#626E7C', pioviggine: '#4B6484', rovesci: '#44648F', pioggia: '#3D536F', temporale: '#3B4468', neve: '#4A6F94', ignoto: '#5F6672' }, NOTTE: Partial<Record<Cielo, string>> = { sereno: '#14215A', poco: '#1C2A5E', neve: '#34466F', ignoto: '#3C4254' };
export const colore = (c: Cielo, notte: boolean): string => (notte ? (NOTTE[c] ?? '#283252') : GIORNO[c]);
export { NOME_CIELO };
