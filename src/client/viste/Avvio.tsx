import { useState } from 'preact/hooks';
import type { SiNo } from '../../nucleo/tipi.ts';
import { aggiornaMeteo, fineAvvio, S, salva, salvaImp, useStato, zonaNuova } from '../stato.ts';
import { NOME_FORMA, type Terreno } from '../../nucleo/terreno.ts';
import { DatiTerreno } from './Terreno.tsx';
import { Icona, Interruttore, Nota, Scelta, SINO, Testo } from '../ui.tsx';
import icona from '../../../pubblico/icone/icona-180.png';
import { Mappa, type Posizione } from './Mappa.tsx';
import { NuovaPianta } from './Piante.tsx';

const TIPI = [['orto', 'Orto', 'Ortaggi in piena terra'], ['giardino', 'Giardino', 'Fiori, siepi, alberi'], ['vasi', 'Vasi', 'Terrazzo, patio, davanzali']] as const;
export function Avvio() {
  useStato(); const [i, si] = useState(0), [p, sp] = useState<Posizione>({ lat: S.imp.luogo.lat, lon: S.imp.luogo.lon, precisione: null }), [mosso, sm] = useState(false), [n, sn] = useState(S.imp.luogo.nome), [z, sz] = useState<Record<string, boolean>>({ orto: true, giardino: true, vasi: true }), [av, sa] = useState<SiNo>('ns'), [te, st] = useState<SiNo>('ns'), [ri, sr] = useState<SiNo>('ns'), [agg, sg] = useState(false), [ter, stt] = useState<Terreno | null>(null);
  const luogo = async (ok: boolean) => { if (ok) await salvaImp({ luogo: { nome: n.trim() || 'Il mio campo', lat: p.lat, lon: p.lon, precisione: p.precisione, quota: ter?.quota ?? null, confermato: true, terreno: ter } }); si(2); void aggiornaMeteo(true); };
  const zone = async () => { const e = S.zone.filter((x) => !x.eliminato).map((x) => x.tipo), a = TIPI.filter(([k]) => z[k] && !e.includes(k)).map(([k, nome]) => zonaNuova({ tipo: k, nome, avvallamento: k === 'vasi' ? 'ns' : av, tnt: te === 'si' ? 'leggero' : te, ricovero: ri, confermata: S.imp.luogo.confermato })); await salva('zona', a); si(3); };
  const piante = S.gruppi.filter((g) => !g.eliminato).length;
  return <main class="app stretto" style="padding-bottom:2rem">
    {i === 0 && <><div class="benvenuto"><img src={new URL(icona, import.meta.url).href} alt="" /><h1>Il meteo del tuo orto</h1><p class="tenue" style="max-width:19rem">Temperatura, notte e prossimi giorni a colpo d’occhio. Poi cosa fare per le piante, con meteo e luna.</p></div><div class="file"><button class="b pieno largo" onClick={() => si(1)}>Comincia</button><p class="tenue piccolo" style="text-align:center">Tre passaggi. Quello che non sai lo completi dopo.</p></div></>}
    {i > 0 && <p class="stato" style="padding-top:calc(env(safe-area-inset-top,0px) + 1rem)">Passo {i} di 3</p>}
    {i === 1 && <div class="gruppo-c"><h1>Dove sono le piante?</h1><p>Il punto di partenza è Cannara. Sposta il segnaposto sul tuo terreno, oppure confermalo più tardi.</p><Mappa v={p} su={(x) => { sp(x); sm(true); }} /><DatiTerreno v={p} su={stt} /><Testo et="Nome del luogo" v={n} su={sn} /><button class="b pieno largo" onClick={() => void luogo(true)}><Icona n="ok" />È questo il punto</button><button class="b quieto largo" onClick={() => void luogo(false)}>{mosso ? 'Annulla, uso Cannara' : 'Uso Cannara, confermo dopo'}</button></div>}
    {i === 2 && <div class="gruppo-c"><h1>Quali zone hai?</h1>{TIPI.map(([k, nome, s]) => <Interruttore et={nome} aiuto={s} v={!!z[k]} su={(x) => sz({ ...z, [k]: x })} />)}<h2>Tre domande utili per il gelo</h2><Scelta et="Il terreno è in un avvallamento o a fondo valle?" v={av} su={sa} opz={SINO} {...(S.imp.luogo.terreno ? { aiuto: `Il modello del terreno dice: ${NOME_FORMA[S.imp.luogo.terreno.forma].toLowerCase()}.` } : {})} /><Scelta et="Hai un telo di tessuto non tessuto?" v={te} su={st} opz={SINO} /><Scelta et="Hai un posto riparato dove mettere i vasi?" v={ri} su={sr} opz={SINO} /><button class="b pieno largo" disabled={!Object.values(z).some(Boolean)} onClick={() => void zone()}>Avanti</button></div>}
    {i === 3 && <div class="gruppo-c"><h1>Cosa coltivi?</h1><p>Aggiungi le piante che ti preme proteggere. Una scheda può valere per un gruppo intero.</p>{piante > 0 && <Nota ico="ok" titolo={`${piante} sched${piante === 1 ? 'a creata' : 'e create'}`}>Puoi aggiungerne altre adesso o quando vuoi.</Nota>}<button class={`b largo ${piante ? '' : 'pieno'}`} onClick={() => sg(true)}><Icona n="piu" />Aggiungi piante</button><button class={`b largo ${piante ? 'pieno' : 'quieto'}`} onClick={() => void fineAvvio()}>{piante ? 'Vedi cosa fare oggi' : 'Lo faccio dopo'}</button>{agg && <NuovaPianta chiudi={() => sg(false)} />}</div>}
  </main>;
}
