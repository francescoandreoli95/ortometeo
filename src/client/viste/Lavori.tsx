import { useState } from 'preact/hooks';
import { FONTI_LAVORI, lavoriDel, meteoPer, prossimoBuono, SCIENZA, type Lavoro, type TipoLavoro, type Valutazione } from '../../nucleo/lavori.ts';
import { luna, NOME_QUARTO } from '../../nucleo/luna.ts';
import type { Fase, Gruppo } from '../../nucleo/tipi.ts';
import { daData, dataBreve, dataEstesa, dataISO, GIORNI, hhmm, MESI, parti, piuGiorni } from '../../nucleo/tempo.ts';
import { registra, S, useStato } from '../stato.ts';
import { adesso } from '../orologio.ts';
import { eventoGiorno } from '../avvisi.ts';
import { LunaIcona } from '../cielo.tsx';
import { brindisi, Foglio, Icona, Nota, salvaFile, Segmenti, type NomeIcona } from '../ui.tsx';
import { NuovaPianta } from './Piante.tsx';

const ICO: Record<TipoLavoro, NomeIcona> = { semenzaio: 'casa', semina: 'germoglio', pianta: 'germoglio', trapianta: 'germoglio', rinvasa: 'radici', pota: 'forbici', innesta: 'innesto', talea: 'forbici', concima: 'radici', terreno: 'radici', raccogli: 'cesto', pulisci: 'foglia', legna: 'ascia' };
const M = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const mie = () => new Set(S.gruppi.filter((g) => !g.archiviato && !g.eliminato && g.specie).map((g) => g.specie!));
export const giornoLuna = (t: number) => { const p = parti(t); return `${GIORNI[p.dow]} ${p.giorno} ${MESI[p.mese - 1]}, ore ${hhmm(t)}`; };
const giorno = (d: string) => dataBreve(daData(d, 12));
/** «da ottobre a febbraio», anche a cavallo dell'anno e con periodi separati. */
export function periodo(mesi: number[]): string {
  const q = new Set(mesi); if (q.size >= 12) return 'tutto l’anno'; const r: [number, number][] = []; for (const m of [...q].sort((a, b) => a - b)) if (!q.has(((m + 10) % 12) + 1)) { let f = m; while (q.has((f % 12) + 1)) f = (f % 12) + 1; r.push([m, f]); }
  return r.map(([a, b]) => (a === b ? MESI[a - 1]! : `da ${MESI[a - 1]} a ${MESI[b - 1]}`)).join(', ');
}
const regola = (l: Lavoro) => (l.luna === 'libera' ? 'Nessuna regola' : l.luna === 'discorde' ? 'Le fonti discordano' : `Luna ${l.luna}`);
const sotto = (v: Valutazione) => (v.meteo.stato === 'cattivo' ? v.meteo.motivo : `${v.meteo.motivo}, ${v.luna === 'libera' ? (v.l.luna === 'discorde' ? 'luna discussa' : 'luna indifferente') : v.luna === 'si' ? `luna ${v.l.luna}` : `ma la tradizione aspetta la luna ${v.l.luna}`}`);
export function RigaLavoro({ v, su }: { v: Valutazione; su: () => void }) { return <button class="riga-l" onClick={su}><Icona n={ICO[v.l.tipo]} /><div><b>{v.l.titolo}</b><div class="piccolo tenue">{sotto(v)}</div></div><Icona n="destra" d={18} /></button>; }

export function Lavori() {
  useStato(); const oggi = dataISO(adesso()), [sel, ss] = useState(oggi), [mese, sm] = useState(oggi.slice(0, 7)), mia = mie(), [solo, sq] = useState<'mie' | 'tutte'>(mia.size ? 'mie' : 'tutte'), [x, sx] = useState<Lavoro | null>(null);
  const t = daData(sel, 12), l = luna(t), giorni = S.piano?.giorni ?? [], v = lavoriDel(sel, giorni, mia).filter((k) => solo === 'tutte' || k.mio), si = v.filter((k) => k.meteo.stato !== 'cattivo' && k.luna !== 'no'), contro = v.filter((k) => k.meteo.stato !== 'cattivo' && k.luna === 'no'), no = v.filter((k) => k.meteo.stato === 'cattivo'), passato = sel < oggi;
  const elenco = (tit: string, q: Valutazione[]) => q.length > 0 && <section><h3 class="gruppetto">{tit}</h3><div class="lista">{q.map((k) => <RigaLavoro key={k.l.id} v={k} su={() => sx(k.l)} />)}</div></section>;
  return <><Mese mese={mese} su={sm} sel={sel} scegli={ss} oggi={oggi} />
    <div class="carta stacco" style="display:flex;align-items:center;gap:.8rem"><LunaIcona t={t} d={40} /><div><b>{M(GIORNI[parti(t).dow]!)} {dataEstesa(t).replace(/ \d{4}$/, '')}: luna {l.cresce ? 'crescente' : 'calante'}</b><p class="piccolo tenue">{l.nome}, illuminata al {Math.round(l.luce * 100)}%. {NOME_QUARTO[l.svolta.q]} {giornoLuna(l.svolta.t)}.</p></div></div>
    {mia.size > 0 && <div style="margin-top:.8rem"><Segmenti et="Quali lavori" v={solo} su={sq} opz={[['mie', 'Le mie piante'], ['tutte', 'Tutte le colture']]} /></div>}
    {passato ? <p class="coda">Giorno passato: scegli da oggi in poi per vedere i lavori.</p> : <>{elenco(sel === oggi ? 'Adatti oggi' : 'Adatti in questo giorno', si)}{elenco('Si può, ma la luna è contraria', contro)}{elenco('Meglio aspettare: il meteo è contrario', no)}{!v.length && <p class="coda">Nessun lavoro di stagione {solo === 'mie' ? 'per le tue piante. Guarda «Tutte le colture».' : 'in questo mese.'}</p>}</>}
    <p class="coda">Prima la stagione, poi il meteo previsto, infine la luna. La luna è tradizione contadina: <a href={SCIENZA.url} target="_blank" rel="noopener">la rassegna scientifica del 2020</a> non ha trovato prove che le fasi cambino la crescita delle piante. Se terreno e meteo sono giusti, non serve aspettarla. Mesi indicativi per il Centro Italia.</p>
    {x && <FoglioLavoro l={x} data={passato ? oggi : sel} chiudi={() => sx(null)} />}</>;
}
function Mese({ mese, su, sel, scegli, oggi }: { mese: string; su: (m: string) => void; sel: string; scegli: (d: string) => void; oggi: string }) {
  const [a, m] = mese.split('-').map(Number) as [number, number], primo = `${mese}-01`, salto = (parti(daData(primo, 12)).dow + 6) % 7, n = new Date(Date.UTC(a, m, 0)).getUTCDate(), sposta = (k: number) => { const d = new Date(Date.UTC(a, m - 1 + k, 1)); su(d.toISOString().slice(0, 7)); }, celle = Array.from({ length: Math.ceil((salto + n) / 7) * 7 }, (_, i) => (i < salto || i >= salto + n ? null : piuGiorni(primo, i - salto)));
  return <section class="carta mese" aria-label="Calendario della luna"><header><h2>{M(MESI[m - 1]!)} {a}</h2><button class="tondo" onClick={() => sposta(-1)} aria-label="Mese precedente"><Icona n="sinistra" /></button><button class="tondo" onClick={() => sposta(1)} aria-label="Mese successivo"><Icona n="destra" /></button></header>
    <table><thead><tr>{[1, 2, 3, 4, 5, 6, 0].map((d) => <th scope="col" abbr={GIORNI[d]!}>{GIORNI[d]!.charAt(0).toUpperCase()}</th>)}</tr></thead><tbody>{Array.from({ length: celle.length / 7 }, (_, r) => <tr>{celle.slice(r * 7, r * 7 + 7).map((d) => <td>{d && <button class={d === oggi ? 'oggi' : ''} aria-pressed={d === sel} aria-current={d === oggi ? 'date' : undefined} aria-label={`${dataEstesa(daData(d, 12))}, ${luna(daData(d, 12)).nome.toLowerCase()}`} onClick={() => scegli(d)}><span>{+d.slice(8)}</span><LunaIcona t={daData(d, 12)} d={18} /></button>}</td>)}</tr>)}</tbody></table></section>;
}
const FASE: Partial<Record<TipoLavoro, Fase>> = { semenzaio: 'semenzaio', semina: 'semenzaio', pianta: 'semenzaio', trapianta: 'trapianto' };
export function FoglioLavoro({ l, data, chiudi }: { l: Lavoro; data: string; chiudi: () => void }) {
  const [nuova, sn] = useState<Partial<Gruppo> | null>(null), giorni = S.piano?.giorni ?? [], oggi = dataISO(adesso()), inStagione = l.mesi.includes(parti(daData(data, 12)).mese), w = inStagione ? meteoPer(l, data, giorni) : null, cresce = luna(daData(data, 12)).cresce, ok = l.luna === 'libera' || l.luna === 'discorde' || (l.luna === 'crescente') === cresce, buono = !!w && w.stato !== 'cattivo' && ok, dopo = prossimoBuono(l, buono ? data : piuGiorni(data, 0), giorni), quando_ = buono && data > oggi ? data : dopo, adesso_ = buono && data === oggi, gr = S.gruppi.filter((g) => g.specie === l.specie && !g.archiviato && !g.eliminato), nuovaScheda = FASE[l.tipo] && l.specie;
  const segna = async () => { await registra({ tipo: 'nota', testo: l.titolo, gruppi: gr.map((g) => g.id), zonaId: gr[0]!.zonaId }); brindisi('Segnato nel diario'); chiudi(); };
  if (nuova) return <NuovaPianta iniziale={nuova} chiudi={chiudi} />;
  return <Foglio titolo={l.titolo} chiudi={chiudi}>
    <div class="mesi" role="img" aria-label={`Periodo: ${periodo(l.mesi)}`}>{MESI.map((n, i) => <span class={l.mesi.includes(i + 1) ? 'si' : ''}>{n.charAt(0).toUpperCase()}</span>)}</div>
    <dl class="dati carta"><div><dt>Periodo</dt><dd>{M(periodo(l.mesi))}</dd></div><div><dt>Meteo {data === oggi ? 'oggi' : giorno(data)}</dt><dd>{w ? w.motivo : 'Fuori stagione'}</dd></div><div><dt>Luna, per tradizione</dt><dd>{regola(l)}</dd><small>{l.luna === 'libera' || l.luna === 'discorde' ? `${data === oggi ? 'Oggi' : 'Quel giorno'} è ${cresce ? 'crescente' : 'calante'}.` : `${data === oggi ? 'Oggi' : 'Quel giorno'} è ${cresce ? 'crescente' : 'calante'}: ${ok ? 'a favore' : 'contraria'}.${l.tipo === 'trapianta' && l.luna === 'crescente' ? ' Per i trapianti una delle fonti indica invece la calante.' : ''}`}</small></div><div><dt>{buono ? 'Altro giorno adatto' : 'Prossimo giorno adatto'}</dt><dd>{dopo ? M(giorno(dopo)) : 'Nessuno nei prossimi 60 giorni'}</dd></div></dl>
    {l.nota && <Nota ico="info">{l.nota}</Nota>}
    <div class="file">{quando_ && <button class={`b largo ${adesso_ ? '' : 'pieno'}`} style={adesso_ ? 'order:2' : ''} onClick={() => void salvaFile('lavoro-orto.ics', eventoGiorno(l.titolo, quando_, `${regola(l)}. Prima controlla meteo e terreno in OrtoMeteo.`))}><Icona n="calendario" />Metti in calendario {giorno(quando_)}</button>}
      {nuovaScheda ? <button class={`b largo ${adesso_ ? 'pieno' : ''}`} onClick={() => sn({ specie: l.specie, fase: FASE[l.tipo]!, dataMessa: oggi })}><Icona n="piu" />L’ho fatto: aggiungi la pianta</button> : gr.length > 0 && <button class={`b largo ${adesso_ ? 'pieno' : ''}`} onClick={() => void segna()}><Icona n="ok" />L’ho fatto: segna nel diario</button>}</div>
    <section><h3 class="gruppetto" style="margin-top:0">Fonti</h3><ul class="punti">{l.fonti.map((k) => { const f = FONTI_LAVORI[k]!; return <li>{f.url ? <a href={f.url} target="_blank" rel="noopener">{f.nome}</a> : f.nome}</li>; })}</ul><p class="coda">Mesi indicativi per il Centro Italia: decidono temperatura e umidità del tuo terreno. La regola della luna è tradizione, senza prove scientifiche.</p></section>
  </Foglio>;
}
