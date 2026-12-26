import { useState } from 'preact/hooks';
import type { Azione } from '../../nucleo/tipi.ts';
import { hhmm, ORA, quando } from '../../nucleo/tempo.ts';
import { annulla, registra, rimanda, S, segnaFatto } from '../stato.ts';
import { adesso } from '../orologio.ts';
import { brindisi, Foglio, Icona, Nota, Numero } from '../ui.tsx';

const PRI = ['', 'Da tenere d’occhio', 'Importante', 'Urgente'], ATT = { alta: 'alta', media: 'media', bassa: 'bassa', insufficiente: 'dati insufficienti' } as const;
const TERRENO = [[0, 'Asciutto'], [1, 'Umido'], [2, 'Bagnato']] as const;

const quandoFare = (a: Azione, ora: number) => (a.stato === 'rimandata' ? `rimandato ${quando(a.rimandataA!, ora)}` : a.momento === 'domattina' ? `domattina entro le ${hhmm(a.entro)}` : `entro ${quando(a.entro, ora).replace('oggi alle', 'le')}`);
export const ListaAzioni = ({ a }: { a: Azione[] }) => <ul class="lista lista-az">{a.map((x) => <RigaAzione key={x.id} a={x} />)}</ul>;
/** Una cosa da fare: il cerchio la segna fatta, la riga apre motivo, dati, attendibilità e rinvio. */
export function RigaAzione({ a }: { a: Azione }) {
  const [f, apri] = useState<'dettagli' | 'rimanda' | 'terreno' | 'acqua' | null>(null), ora = adesso(), chiusa = a.stato === 'fatta', terreno = a.tipo === 'controlla_terreno' || a.tipo === 'controlla_vasi', et = terreno ? 'Com’è il terreno?' : a.tipo === 'irriga' ? 'Ho irrigato' : 'Fatto';
  const fatto = async (l: number | null = null) => { const e = await segnaFatto(a, l); brindisi(/^(copri|avvolgi|rinforza)$/.test(a.tipo) ? 'Segnato: domattina ti dico quando aprire' : 'Segnato come fatto', { et: 'Annulla', f: () => void annulla(e.id) }); };
  const segna = () => (terreno ? apri('terreno') : a.tipo === 'irriga' ? apri('acqua') : (apri(null), void fatto()));
  if (chiusa) return <li class="az chiusa" id={`az-${a.id}`}><button class="cerchio" onClick={() => a.eventoStato && void annulla(a.eventoStato)} aria-label={`Annulla: ${a.titolo}`}><i><Icona n="ok" d={16} /></i></button><div class="corpo"><span><b>{a.titolo}</b>{a.prossimoControllo && <small>Prossimo controllo {quando(a.prossimoControllo, ora)}</small>}</span></div></li>;
  return <li class={`az g${a.gravita}`} id={`az-${a.id}`} tabIndex={-1}>
    <button class="cerchio" onClick={segna} aria-label={`${et}: ${a.titolo}`}><i /></button>
    <button class="corpo" onClick={() => apri('dettagli')}><span><b>{a.titolo}</b><small>{a.gravita >= 2 && <><span class="pri">{PRI[a.gravita]}</span>, </>}{a.zona}, {quandoFare(a, ora)}</small></span><Icona n="destra" d={18} /></button>
    {f === 'dettagli' && <Dettagli a={a} ora={ora} et={et} segna={segna} rimanda={() => apri('rimanda')} chiudi={() => apri(null)} />}
    {f === 'rimanda' && <Foglio titolo="Rimanda" chiudi={() => apri(null)}><p>{a.titolo}. Va fatto entro {quando(a.entro, ora)}.</p><div class="file">{([['Fra 30 minuti', ora + ORA / 2], ['Fra un’ora', ora + ORA], ['Fra due ore', ora + 2 * ORA], ['Un’ora prima della scadenza', a.entro - ORA]] as const).filter(([, t]) => t > ora + 60000 && t < a.entro + ORA).map(([et, t]) => <button class="b largo" onClick={async () => { const e = await rimanda(a, t); apri(null); brindisi(`Te lo ricordo ${quando(t, ora)}`, { et: 'Annulla', f: () => void annulla(e.id) }); }}>{et} <span class="num">({hhmm(t)})</span></button>)}</div>{a.gravita >= 2 && <Nota tipo="ambra" ico="avviso">Dopo la scadenza la protezione può non bastare più.</Nota>}{!S.token && <p class="piccolo tenue">Senza il servizio di avvisi il promemoria compare solo quando riapri l’app.</p>}</Foglio>}
    {f === 'terreno' && <FoglioTerreno a={a} chiudi={() => apri(null)} />}
    {f === 'acqua' && <FoglioAcqua titolo={a.titolo} suggerito={litriDa(a.dettaglio)} chiudi={() => apri(null)} salva={(l) => void fatto(l)} />}
  </li>;
}
function Dettagli({ a, ora, et, segna, rimanda: rinvia, chiudi }: { a: Azione; ora: number; et: string; segna: () => void; rimanda: () => void; chiudi: () => void }) {
  const p = a.perche, m = (s: string) => s.charAt(0).toUpperCase() + s.slice(1); return <Foglio titolo={a.titolo} chiudi={chiudi}><p>{a.dettaglio}</p>{a.sicurezza && <Nota tipo="rossa" ico="avviso">{a.sicurezza}</Nota>}
    <div class="due" style="grid-template-columns:2fr 1fr"><button class="b pieno" onClick={segna}><Icona n={a.tipo === 'irriga' ? 'gocce' : 'ok'} d={20} />{et}</button><button class="b" onClick={rinvia}>Rimanda</button></div>
    <dl class="dati carta"><div><dt>Priorità</dt><dd>{PRI[a.gravita] || 'Informazione'}</dd></div><div><dt>Dove</dt><dd>{a.zona}</dd></div><div><dt>Quando</dt><dd>{m(quandoFare({ ...a, stato: 'aperta' }, ora))}</dd>{a.stato === 'rimandata' && <small>Rimandato: te lo ricordo {quando(a.rimandataA!, ora)}</small>}</div><div><dt>Attendibilità</dt><dd>{m(ATT[a.attendibilita])}</dd></div>{a.prossimoControllo && <div><dt>Prossimo controllo</dt><dd>{m(quando(a.prossimoControllo, ora))}</dd></div>}</dl>
    <section><h3 class="gruppetto" style="margin-top:0">Perché</h3><div class="carta">{a.motivo}</div></section>
    <details><summary>Dati, regola e fonti</summary><div class="gruppo-c">
      {p.dati.length > 0 && <section><h3>Dati usati</h3><dl class="dati">{p.dati.map((d) => <div><dt>{d.voce}</dt><dd>{d.valore}</dd>{d.fonte && <small>{d.fonte}</small>}</div>)}</dl></section>}
      <section><h3>Regola applicata</h3><p>{p.regola}</p></section>
      {p.sensibilita.length > 0 && <section><h3>Sensibilità e limiti</h3><ul class="punti">{p.sensibilita.map((s) => <li>{s}</li>)}</ul></section>}
      <section><h3>Cosa potrebbe cambiare</h3><p>{p.cambia}</p></section>
      {p.fonti.length > 0 && <section><h3>Fonti</h3><ul class="punti">{p.fonti.map((f) => <li>{f.url ? <a href={f.url} target="_blank" rel="noopener">{f.nome}</a> : f.nome}</li>)}</ul></section>}
    </div></details>
  </Foglio>;
}
const litriDa = (t: string) => { const m = /irca (\d+) litri/.exec(t); return m ? +m[1]! : null; };
export function FoglioAcqua({ titolo, suggerito, chiudi, salva }: { titolo: string; suggerito: number | null; chiudi: () => void; salva: (l: number | null) => void }) {
  const [l, s] = useState<number | null>(null); return <Foglio titolo="Ho irrigato" chiudi={chiudi}><p>{titolo}</p><Numero et="Quantità facoltativa" unita="litri" v={l} su={s} min={0} aiuto={suggerito ? `Stima dell’app: circa ${suggerito} litri netti.` : 'Se non la sai lascia vuoto: l’app considererà un’irrigazione parziale.'} /><button class="b pieno largo" onClick={() => { salva(l); chiudi(); }}><Icona n="ok" />Registra</button></Foglio>;
}
function FoglioTerreno({ a, chiudi }: { a: Azione; chiudi: () => void }) {
  return <Foglio titolo="Com’è il terreno?" chiudi={chiudi}><p>Affonda un dito o una paletta a 5–10 cm, vicino alle radici. {a.gruppi.map((g) => g.nome).join(', ')}.</p><div class="file">{TERRENO.map(([v, n]) => <button class="b largo" onClick={async () => { const e = await registra({ tipo: 'terreno', valore: v, zonaId: a.zonaId, gruppi: a.gruppi.map((g) => g.id), azioneId: a.id, testo: n }), f = await registra({ tipo: 'fatto', azioneId: a.id, zonaId: a.zonaId, gruppi: a.gruppi.map((g) => g.id), testo: a.titolo, firma: { gravita: a.gravita, riferimento: null } }); chiudi(); brindisi(v === 0 ? 'Asciutto: ho aggiornato il piano dell’acqua' : 'Registrato: per ora niente acqua', { et: 'Annulla', f: () => { void annulla(e.id); void annulla(f.id); } }); }}>{n}</button>)}</div></Foglio>;
}
