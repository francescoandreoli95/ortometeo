import { useRef, useState } from 'preact/hooks';
import type { OraPrev } from '../nucleo/previsione.ts';
import { gradi, mm } from '../nucleo/piano.ts';
import { dataBreve, GIORNI_BREVI, hhmm, parti } from '../nucleo/tempo.ts';
import { Icona } from './ui.tsx';

const curva = (p: [number, number][]) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

type Vista = 'temp' | 'pioggia' | 'vento';
/** Andamento orario: una grandezza per volta, un solo asse, valore dell'ora toccata scritto in chiaro. */
export function Orario({ ore }: { ore: OraPrev[] }) {
  const [v, m] = useState<Vista>('temp'), [i, sel] = useState(0), [tab, mt] = useState(false), sc = useRef<HTMLDivElement>(null);
  const passo = 15, h = 230, su = 24, giu = 40, sx = 32, w = ore.length * passo + sx + 15; if (!ore.length) return <div class="carta tenue">Nessun dato orario disponibile.</div>;
  const s = Math.min(i, ore.length - 1), o = ore[s]!, val = (x: OraPrev) => (v === 'temp' ? [x.temp.min, x.temp.max] : v === 'pioggia' ? [0, x.pioggia?.max ?? 0] : [0, x.rafficaMax ?? x.raffica ?? 0]), tutti = ore.flatMap(val), lo = v === 'temp' ? Math.min(...tutti) - 1 : 0, hi = v === 'temp' ? Math.max(...tutti) + 1 : v === 'pioggia' ? Math.max(3, ...tutti) : Math.max(30, ...tutti);
  const X = (k: number) => sx + k * passo, Y = (y: number) => h - giu - ((y - lo) / (hi - lo)) * (h - giu - su), passoY = [1, 2, 5, 10, 20].find((p) => (hi - lo) / p <= 5) ?? 20, tacche: number[] = []; for (let y = Math.ceil(lo / passoY) * passoY; y <= hi; y += passoY) tacche.push(y);
  const tocca = (e: PointerEvent) => { const r = (e.currentTarget as Element).getBoundingClientRect(); sel(Math.max(0, Math.min(ore.length - 1, Math.round((e.clientX - r.left - sx) / passo)))); };
  const testo = v === 'temp' ? `${gradi(o.temp.med)}, da ${gradi(o.temp.min)} a ${gradi(o.temp.max)}` : v === 'pioggia' ? (o.pioggia ? `${mm(o.pioggia.med)}, fino a ${mm(o.pioggia.max)}${o.prob != null ? `, probabilità ${Math.round(o.prob)}%` : ''}` : 'non disponibile') : `${o.vento == null ? '—' : Math.round(o.vento)} km/h, raffiche ${o.raffica == null ? '—' : Math.round(o.raffica)}`;
  return <div class="graf">
    <div class="schede" role="group" aria-label="Grandezza">{([['temp', 'Temperatura'], ['pioggia', 'Pioggia'], ['vento', 'Vento']] as const).map(([k, n]) => <button class="chip" aria-pressed={v === k} onClick={() => m(k)}>{n}</button>)}</div>
    <p style="padding:0 0 .3rem;font-size:1.125rem" aria-live="polite"><b>{dataBreve(o.t)}, {hhmm(o.t)}</b><br />{testo}</p>
    {tab ? <div class="scorri-t" style="margin:0;max-height:20rem;overflow:auto"><table><thead><tr><th>Ora</th><th class="n">{v === 'temp' ? '°C (min–max)' : v === 'pioggia' ? 'mm (max)' : 'km/h (raffica)'}</th></tr></thead><tbody>{ore.map((x) => <tr><td>{dataBreve(x.t)} {hhmm(x.t)}</td><td class="n">{v === 'temp' ? `${gradi(x.temp.med)} (${gradi(x.temp.min)} / ${gradi(x.temp.max)})` : v === 'pioggia' ? (x.pioggia ? `${mm(x.pioggia.med)} (${mm(x.pioggia.max)})` : '—') : `${x.vento == null ? '—' : Math.round(x.vento)} (${x.raffica == null ? '—' : Math.round(x.raffica)})`}</td></tr>)}</tbody></table></div>
    : <div class="scorri" ref={sc} tabIndex={0} aria-label="Grafico orario, scorri per vedere le ore successive" onKeyDown={(e) => { if (e.key === 'ArrowRight') { sel(Math.min(ore.length - 1, s + 1)); e.preventDefault(); } if (e.key === 'ArrowLeft') { sel(Math.max(0, s - 1)); e.preventDefault(); } }}>
      <svg width={w} height={h} onPointerDown={tocca} onPointerMove={(e) => e.pointerType === 'mouse' && tocca(e)} style="display:block;touch-action:pan-x pan-y">
        {ore.map((x, k) => { const p = parti(x.t); return (p.ora < 6 || p.ora >= 20) && <rect x={X(k) - passo / 2} y={su - 10} width={passo} height={h - giu - su + 10} fill="var(--velo)" />; })}
        {tacche.map((y) => <><line x1={0} x2={w} y1={Y(y)} y2={Y(y)} stroke={y === 0 && v === 'temp' ? 'var(--tenue)' : 'var(--riga)'} stroke-width="1" /><text x={3} y={Y(y) - 3}>{y}</text></>)}
        {v === 'temp' && <><path d={curva([...ore.map((x, k): [number, number] => [X(k), Y(x.temp.max)]), ...ore.map((x, k): [number, number] => [X(k), Y(x.temp.min)]).reverse()]) + 'Z'} fill="var(--banda)" /><path d={curva(ore.map((x, k) => [X(k), Y(x.temp.med)]))} fill="none" stroke="var(--inchiostro)" stroke-width="2" /></>}
        {v === 'pioggia' && ore.map((x, k) => x.pioggia && <>{x.pioggia.max > 0.05 && <rect x={X(k) - 5.5} y={Y(x.pioggia.max)} width={11} height={Math.max(1, Y(0) - Y(x.pioggia.max))} rx="2.5" fill="var(--goccia)" fill-opacity=".28" />}{x.pioggia.med > 0.05 && <rect x={X(k) - 5.5} y={Y(x.pioggia.med)} width={11} height={Math.max(1, Y(0) - Y(x.pioggia.med))} rx="2.5" fill="var(--goccia)" />}</>)}
        {v === 'vento' && <><path d={curva(ore.map((x, k) => [X(k), Y(x.raffica ?? 0)]))} fill="none" stroke="var(--rosso)" stroke-width="2" stroke-dasharray="5 3" /><path d={curva(ore.map((x, k) => [X(k), Y(x.vento ?? 0)]))} fill="none" stroke="var(--inchiostro)" stroke-width="2" /></>}
        <line x1={X(s)} x2={X(s)} y1={su - 10} y2={h - giu} stroke="var(--rosso)" stroke-width="1.5" />{v === 'temp' && <circle cx={X(s)} cy={Y(o.temp.med)} r="5" fill="var(--rosso)" stroke="var(--fondo)" stroke-width="2" />}
        {ore.map((x, k) => { const p = parti(x.t); return p.ora % 6 === 0 && <><text x={X(k)} y={h - 22} text-anchor="middle">{p.ora}</text>{p.ora === 12 && <text class="forte" x={X(k)} y={h - 5} text-anchor="middle">{GIORNI_BREVI[p.dow]} {p.giorno}</text>}</>; })}
      </svg></div>}
    <div class="leg">{v === 'temp' ? <><span><i style="background:var(--inchiostro);height:.18rem;vertical-align:.25em" />mediana dei modelli</span><span><i style="background:var(--banda)" />intervallo</span></> : v === 'pioggia' ? <><span><i style="background:var(--goccia)" />mediana, mm in un’ora</span><span><i style="background:var(--goccia);opacity:.3" />modello più piovoso</span></> : <><span><i style="background:var(--inchiostro);height:.18rem;vertical-align:.25em" />vento medio, km/h</span><span><i style="background:repeating-linear-gradient(90deg,var(--rosso) 0 5px,transparent 5px 8px);height:.18rem;vertical-align:.25em" />raffiche</span></>}</div>
    <button class="link"  onClick={() => mt(!tab)}><Icona n={tab ? 'grafico' : 'griglia'} d={19} />{tab ? 'Mostra il grafico' : 'Mostra la tabella'}</button>
  </div>;
}
