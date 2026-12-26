import { useMemo, useState } from 'preact/hooks';
import type { GiornoPiano, Piano } from '../../nucleo/piano.ts';
import { gradi, mm } from '../../nucleo/piano.ts';
import { combina, type OraPrev } from '../../nucleo/previsione.ts';
import { cieloGiorno, cieloOra, cieloOre, decimo, intero, NOME_CIELO, type Cielo } from '../../nucleo/cielo.ts';
import { luna, NOME_QUARTO } from '../../nucleo/luna.ts';
import { lavoriDel } from '../../nucleo/lavori.ts';
import { sole } from '../../nucleo/sole.ts';
import { dataEstesa, daData, dataISO, GIORNI, GIORNI_BREVI, hhmm, ORA, parti, piuGiorni, quando } from '../../nucleo/tempo.ts';
import { aggiornaMeteo, S, useStato } from '../stato.ts';
import { adesso } from '../orologio.ts';
import { colore, LunaIcona, Simbolo } from '../cielo.tsx';
import { Orario } from '../grafici.tsx';
import { brindisi, Foglio, Icona, Nota, RigaLink, type NomeIcona } from '../ui.tsx';
import { android, installata, iPhone } from '../avvisi.ts';
import { ListaAzioni } from './Azioni.tsx';
import { FoglioLavoro, giornoLuna, mie, RigaLavoro } from './Lavori.tsx';
import type { Lavoro } from '../../nucleo/lavori.ts';
import { GuidaInstalla } from './Impostazioni.tsx';
import { Fonti } from './Fonti.tsx';
import { Sensori } from './Sensori.tsx';
import { Clima, Verifica } from './Verifica.tsx';

const RIS: Record<string, [NomeIcona, string]> = { gelo: ['neve', 'Gelo'], freddo: ['termofreddo', 'Freddo'], caldo: ['termosole', 'Caldo'], vento: ['vento', 'Vento forte'], pioggia: ['pioggia', 'Pioggia forte'], neve: ['neve', 'Neve'], temporale: ['temporale', 'Temporali'] };
const CIELO = { favorevoli: 'Con cielo sereno e aria calma il suolo si raffredda più dell’aria.', parziali: 'Cielo o vento variabili: raffreddamento medio al suolo.', sfavorevoli: 'Nubi o vento limitano il gelo al suolo.', ignote: 'Cielo e vento non noti.' } as const;
const maiuscola = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export type Dettaglio = 'fonti' | 'sensori' | 'verifica' | 'clima' | null;

const testoRischio = (tipo: string, livello: string) => { const n = RIS[tipo]![1]; return livello === 'probabile' ? n : `Forse ${n.toLowerCase()}`; };
/** Nelle righe strette: «Gelo» è probabile, «Gelo?» è possibile. Il testo completo è nel foglio del giorno e per chi usa la lettura vocale. */
const breveRischio = (tipo: string, livello: string) => (tipo === 'pioggia' ? 'Pioggia' : tipo === 'vento' ? 'Vento' : RIS[tipo]![1]) + (livello === 'probabile' ? '' : '?');
const colpa = (v: { livello: string; gravita: number }) => (v.livello === 'probabile' && v.gravita >= 2 ? 'r' : 'a');

/** Ora corrente interpolata fra due ore, cielo, giorno o notte. */
function quadro(p: Piano, ora: number) {
  const ore = combina(p.serie['*'] ?? [], ora - ORA, ora + 30 * ORA), a = ore.filter((o) => o.t <= ora).at(-1), b = ore.find((o) => o.t > ora), k = a && b ? (ora - a.t) / (b.t - a.t) : 0, o = a ?? b ?? null;
  return { ore, o, temp: p.campo && ora - p.calcolato < 20 * 60000 ? p.campo.temp : a && b ? a.temp.med + (b.temp.med - a.temp.med) * k : (o?.temp.med ?? null), notte: ora < p.alba || ora > p.tramonto, c: (o ? cieloOra(o) : 'ignoto') as Cielo };
}
/** Una frase sulla pioggia delle prossime 12 ore. Se mancano dati non dice nulla. */
export function arrivo(ore: OraPrev[], ora: number): string {
  const x = ore.filter((o) => o.t > ora - ORA && o.t <= ora + 12 * ORA); if (x.length < 8 || x.some((o) => !o.pioggia)) return '';
  const bagna = (o: OraPrev) => o.pioggia!.med >= 0.2 || (o.neve ?? 0) >= 0.1, h = (t: number) => `verso le ${parti(t).ora}`, che = (o: OraPrev) => ((o.neve ?? 0) >= 0.1 ? 'Neve' : o.tuona ? 'Temporali' : 'Pioggia');
  if (bagna(x[0]!)) { const f = x.findIndex((o, i) => i > 0 && !bagna(o) && !(x[i + 1] && bagna(x[i + 1]!))); return f < 0 ? `${che(x[0]!)} anche nelle prossime ore` : `Smette ${h(x[f]!.t)}`; }
  const i = x.find(bagna); if (i) return `${che(i)} ${h(i.t)}`; const f = x.find((o) => (o.prob ?? 0) >= 40 && o.pioggia!.max >= 0.2); return f ? `Possibile pioggia ${h(f.t)}` : 'Niente pioggia nelle prossime 12 ore';
}
export function Meteo({ impostazioni, dettaglio, apriDettaglio, apriLavori }: { impostazioni: () => void; dettaglio: Dettaglio; apriDettaglio: (d: Dettaglio) => void; apriLavori: () => void }) {
  useStato(); const [g, sel] = useState<GiornoPiano | null>(null), [graf, sg] = useState(false), [notte, sn] = useState(false), p = S.piano, ora = adesso(), L = S.imp.luogo; if (!p) return null;
  const q = quadro(p, ora), oggi = p.giorni.find((x) => x.data === dataISO(ora)), tn = oggi?.giorno.tmin?.med, tx = oggi?.giorno.tmax?.med, pioggia = arrivo(q.ore, ora);
  const ag = async () => { await aggiornaMeteo(true); const ko = S.esiti.filter((e) => !e.ok); brindisi(ko.length ? `${ko.length} fonti non hanno risposto` : 'Dati aggiornati'); };
  return <>
    <header class="testa"><div><h1>{L.nome}</h1><p class="stato">{S.caricaMeteo ? 'Aggiornamento in corso…' : S.meteoIl ? `Aggiornato ${quando(S.meteoIl, ora).replace('oggi ', '')}` : 'Mai aggiornato'}{!L.confermato && '. Posizione da confermare'}</p></div>
      <button class="tondo" onClick={() => void ag()} disabled={S.caricaMeteo} aria-label="Aggiorna i dati"><span class={S.caricaMeteo ? 'gira' : ''} style="display:grid"><Icona n="aggiorna" /></span></button><button class="tondo" onClick={impostazioni} aria-label="Impostazioni"><Icona n="impost" /></button></header>
    <section class="adesso" style={`background:${colore(q.c, q.notte)}`} aria-label="Tempo adesso e stanotte">
      <button class="ora" onClick={() => oggi && sel(oggi)} aria-label={`Adesso ${q.temp == null ? 'temperatura non disponibile' : intero(q.temp)}, ${NOME_CIELO[q.c]}. Apri i dettagli di oggi`}><span class="gradone">{q.temp == null ? '–' : intero(q.temp)}</span><span><span class="che" style="display:block">{NOME_CIELO[q.c]}</span>{tx != null && tn != null && <span class="maxmin">Max {intero(tx)}, min {intero(tn)}</span>}</span><Simbolo c={q.c} notte={q.notte} d={58} />{pioggia && <span class="arrivo">{pioggia}</span>}</button>
      <Stanotte p={p} ora={ora} su={() => sn(true)} />
    </section>
    <Fascia p={p} />
    {!navigator.onLine && !S.anteprima && <div class="stacco"><Nota tipo="ambra" ico="spento" titolo="Sei offline">Vedi l’ultimo piano salvato{S.meteoIl ? `, con dati ${quando(S.meteoIl, ora)}` : ''}.</Nota></div>}
    {p.avvisi.filter((a) => a.tipo !== 'info' && !primaVolta()).map((a) => <div class="stacco"><Nota tipo={a.tipo === 'sicurezza' || p.rischioIgnoto ? 'rossa' : 'ambra'} ico={a.tipo === 'sicurezza' ? 'temporale' : 'avviso'}>{a.testo}</Nota></div>)}
    <Giorni p={p} su={sel} />
    {q.ore.length > 1 && <section class="sez"><header><h2>Ora per ora</h2><button class="link" onClick={() => sg(true)}>Grafico</button></header><div class="lista"><Ore ore={q.ore} ora={ora} temp={q.temp} />{q.o && <Fatti o={q.o} ore={q.ore} />}{p.campo && <button class="link misura" onClick={() => apriDettaglio('fonti')}>{decimo(p.campo.temp)} al campo, da {p.campo.stazioni} stazioni</button>}</div></section>}
    <Consigli p={p} ora={ora} />
    <LunaELavori p={p} ora={ora} apri={apriLavori} />
    {!installata() && !S.anteprima && (iPhone() || android()) && <section class="sez"><div class="carta"><GuidaInstalla /></div></section>}
    <section class="sez"><header><h2>Dati e fonti</h2></header><div class="lista">
      <RigaLink ico="stazione" titolo="Stazioni e fonti" sotto={p.qualita.testo} su={() => apriDettaglio('fonti')} />
      <RigaLink ico="termo" titolo="I tuoi sensori" su={() => apriDettaglio('sensori')} {...(S.sensori.some((x) => !x.eliminato) ? { destra: S.sensori.filter((x) => !x.eliminato).length } : {})} />
      <RigaLink ico="scudo" titolo="Quanto sbagliano le previsioni" su={() => apriDettaglio('verifica')} />
      <RigaLink ico="grafico" titolo="Clima dal 1997" su={() => apriDettaglio('clima')} />
      <a class="riga-l" href="https://cfumbria.regione.umbria.it/" target="_blank" rel="noopener"><Icona n="avviso" /><div><b>Allerte ufficiali della Regione Umbria</b></div><Icona n="link" d={18} /></a>
      <a class="riga-l" href="https://radar.protezionecivile.it/" target="_blank" rel="noopener"><Icona n="pioggia" /><div><b>Radar della Protezione Civile</b></div><Icona n="link" d={18} /></a>
    </div><p class="coda">Le allerte ufficiali vengono prima di ogni consiglio dell’app. Previsioni: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>, MET Norway e DWD. Osservazioni: MeteoHub, reti regionali e MeteoNetwork. Altimetria: TINITALY, INGV. Tutti dati CC BY 4.0, convertiti e mediati dall’app: elenco completo in Impostazioni, Informazioni.</p></section>
    {graf && <Foglio titolo="Prossime 72 ore" chiudi={() => sg(false)}><Orario ore={p.giorni.slice(0, 4).flatMap((x) => x.giorno.ore).filter((o) => o.t >= ora - ORA && o.t <= ora + 72 * ORA)} /></Foglio>}
    {g && <FoglioGiorno g={g} chiudi={() => sel(null)} />}{notte && <FoglioNotte p={p} ora={ora} chiudi={() => sn(false)} />}
    {dettaglio === 'fonti' && <Foglio titolo="Stazioni e fonti" chiudi={() => apriDettaglio(null)}><Fonti /></Foglio>}{dettaglio === 'sensori' && <Sensori chiudi={() => apriDettaglio(null)} />}{dettaglio === 'verifica' && <Foglio titolo="Quanto sbagliano le previsioni" chiudi={() => apriDettaglio(null)}><Verifica /></Foglio>}{dettaglio === 'clima' && <Foglio titolo="Clima del periodo" chiudi={() => apriDettaglio(null)}><Clima /></Foglio>}
  </>;
}
/** Primo scaricamento in corso: non è ancora «nessun dato». */
const primaVolta = () => S.caricaMeteo && !S.serie['*']?.length;
const vaiAiConsigli = () => document.getElementById('consigli')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' });
/** I consigli stanno sotto il meteo: questa riga fa sapere subito se c'è qualcosa da fare. */
function Fascia({ p }: { p: Piano }) {
  if (p.rischioIgnoto) return null; const a = p.azioni.filter((x) => x.stato === 'aperta' && (x.momento === 'sera' || x.momento === 'oggi') && x.gravita >= 1), d = p.azioni.filter((x) => x.stato === 'aperta' && x.momento === 'domattina'); if (!a.length && !d.length) return null;
  const u = a.length > 0, gr = u ? Math.max(...a.map((x) => x.gravita)) : 0;
  return <button class={`fascia ${gr >= 3 ? 'r' : gr >= 2 ? 'a' : ''}`} onClick={vaiAiConsigli}><Icona n={gr >= 2 ? 'avviso' : 'lista'} /><span><b>{u ? `${a.length === 1 ? 'Una cosa' : `${a.length} cose`} da fare` : `${d.length === 1 ? 'Un controllo' : `${d.length} controlli`} domattina`}</b>{u && <span> entro le {hhmm(Math.min(...a.map((x) => x.entro)))}</span>}</span><Icona n="giu" d={20} /></button>;
}
function Fatti({ o, ore }: { o: OraPrev; ore: OraPrev[] }) {
  const pr = ore.slice(0, 7), mmx = pr.reduce((s, x) => s + (x.pioggia?.med ?? 0), 0), prob = Math.max(-1, ...pr.map((x) => x.prob ?? -1)), nota = pr.some((x) => x.pioggia);
  return <dl class="fatti"><div><dt>Vento</dt><dd>{o.vento == null ? '–' : `${Math.round(o.vento)} km/h`}</dd><small>{o.raffica == null ? '' : `raffiche ${Math.round(o.raffica)}`}</small></div><div><dt>Umidità</dt><dd>{o.ur == null ? '–' : `${Math.round(o.ur)}%`}</dd><small>{o.rugiada == null ? '' : `rugiada ${intero(o.rugiada)}`}</small></div><div><dt>Pioggia</dt><dd>{!nota ? '–' : prob < 0 ? mm(mmx) : `${Math.round(prob)}%`}</dd><small>{nota && mmx >= 0.1 ? `${mm(mmx)} in 6 ore` : 'in 6 ore'}</small></div></dl>;
}
function Ore({ ore, ora, temp }: { ore: OraPrev[]; ora: number; temp: number | null }) {
  const L = S.imp.luogo, voci = useMemo(() => {
    const g = dataISO(ora), sol = [0, 1].flatMap((i) => { const s = sole(L.lat, L.lon, piuGiorni(g, i)); return [{ t: s.alba, n: 'Alba' }, { t: s.tramonto, n: 'Tramonto' }]; }).filter((s) => s.t > ora && s.t < ora + 27 * ORA), buio = (t: number) => [0, 1].every((i) => { const s = sole(L.lat, L.lon, piuGiorni(g, i)); return t < s.alba || t > s.tramonto; });
    return [...ore.filter((o) => o.t > ora - ORA && o.t < ora + 27 * ORA).map((o) => ({ t: o.t, o, n: '' })), ...sol.map((s) => ({ ...s, o: null }))].sort((a, b) => a.t - b.t).map((v) => ({ ...v, buio: buio(v.t) }));
  }, [ore, Math.floor(ora / 600000)]);
  const acqua = voci.some((v) => (v.o?.prob ?? 0) >= 10);
  return <ol class={`ore ${acqua ? '' : 'asciutte'}`} tabIndex={0} aria-label="Previsione ora per ora, scorri di lato">{voci.map((v, i) => { if (!v.o) return <li class="sol"><span>{hhmm(v.t)}</span><svg width="30" height="30" viewBox="0 0 64 64" aria-hidden="true"><path d="M14 42a18 18 0 0 1 36 0Z" fill={v.n === 'Alba' ? 'var(--sole)' : '#FF7A3D'} /><rect x="6" y="46" width="52" height="5" rx="2.500" fill="var(--nube3)" /></svg><strong>{v.n}</strong><span class="acq" /></li>;
    const c = cieloOra(v.o), pr = v.o.prob ?? 0; return <li class={i === 0 ? 'adesso-h' : ''}><span>{i === 0 ? 'Ora' : parti(v.t).ora}</span><Simbolo c={c} notte={v.buio} d={30} titolo={NOME_CIELO[c]} /><strong>{intero(i === 0 && temp != null ? temp : v.o.temp.med)}</strong><span class="acq">{pr >= 10 ? `${Math.round(pr / 5) * 5}%` : ''}</span></li>; })}</ol>;
}
const rischioNotte = (p: Piano, sera: string) => p.giorni.find((x) => x.data === sera)?.zone.flatMap((z) => z.voci).filter((x) => x.tipo === 'gelo' || x.tipo === 'freddo').sort((a, b) => b.gravita - a.gravita)[0];
const nomeNotte = (sera: string, inizio: number, ora: number) => (sera === dataISO(ora) || ora > inizio ? 'Stanotte' : `Notte di ${GIORNI[parti(daData(sera, 12)).dow]}`);
const oreNotte = (p: Piano, ora: number) => { const n = p.notti[0]!; return n.ore.filter((o) => o.t >= Math.max(ora - ORA, n.inizio)); };
function Stanotte({ p, ora, su }: { p: Piano; ora: number; su: () => void }) {
  const n = p.notti[0]; if (!n) return <div class="stanotte"><span /><span><b>Stanotte</b><small>Previsione non disponibile</small></span><strong>–</strong></div>;
  const v = rischioNotte(p, n.sera), c = cieloOre(oreNotte(p, ora));
  return <button class="stanotte" onClick={su}><Simbolo c={c} notte d={34} /><span><b>{nomeNotte(n.sera, n.inizio, ora)}</b><small>{NOME_CIELO[c]}{v && <span class={`pill ${colpa(v)}`}><Icona n={RIS[v.tipo]![0]} d={13} />{testoRischio(v.tipo, v.livello)}</span>}</small></span><strong aria-label={`minima ${n.tmin ? decimo(n.tmin.med) : 'non disponibile'}`}>{n.tmin ? intero(n.tmin.med) : '–'}</strong></button>;
}
function FoglioNotte({ p, ora, chiudi }: { p: Piano; ora: number; chiudi: () => void }) {
  const n = p.notti[0]!, v = rischioNotte(p, n.sera), c = cieloOre(oreNotte(p, ora)), piante = S.gruppi.some((x) => !x.archiviato && !x.eliminato), l = luna(n.inizio + 5 * ORA);
  return <Foglio titolo={nomeNotte(n.sera, n.inizio, ora)} chiudi={chiudi}>
    {v ? <Nota tipo={colpa(v) === 'r' ? 'rossa' : 'ambra'} ico={RIS[v.tipo]![0]} titolo={v.testo}>{v.intervento}</Nota> : piante && n.tmin && n.tmin.med < 8 && <Nota ico="ok">Nessun rischio di gelo per le tue piante con i dati disponibili.</Nota>}
    <dl class="dati carta"><div><dt>Minima</dt><dd>{n.tmin ? gradi(n.tmin.med) : '–'}{n.oraMinima ? ` verso le ${parti(n.oraMinima).ora}` : ''}</dd>{n.tmin && <small>{n.tmin.max - n.tmin.min < 0.3 ? 'Le previsioni concordano' : `Fra ${gradi(n.tmin.min)} e ${gradi(n.tmin.max)} secondo le previsioni`}</small>}</div><div><dt>Cielo</dt><dd>{NOME_CIELO[c]}</dd>{n.tmin && n.tmin.med < 12 && <small>{CIELO[n.raggelamento]}</small>}</div><div><dt>Vento</dt><dd>{n.vento == null ? '–' : `${Math.round(n.vento)} km/h`}</dd></div><div><dt>Luna</dt><dd>{l.nome}, {Math.round(l.luce * 100)}%</dd></div></dl>
    {n.tmin && n.tmin.med >= 20 && <p>Notte calda: le piante recuperano poco dal caldo del giorno.</p>}
    {p.notti.length > 1 && <section><h3 class="gruppetto" style="margin-top:0">Notti seguenti</h3><ul class="lista giorni" style="margin:0">{p.notti.slice(1, 6).map((x) => { const r = rischioNotte(p, x.sera), k = cieloOre(x.ore), d = parti(daData(x.sera, 12)); return <li><div class="riga-l" style="width:100%;margin:0"><b style="min-width:4rem">{maiuscola(GIORNI_BREVI[d.dow]!)} {d.giorno}</b><Simbolo c={k} notte d={28} /><div class={`cie ${r ? colpa(r) : ''}`}>{r ? testoRischio(r.tipo, r.livello) : NOME_CIELO[k]}</div><b>{x.tmin ? intero(x.tmin.med) : '–'}</b></div></li>; })}</ul></section>}
  </Foglio>;
}
function Giorni({ p, su }: { p: Piano; su: (g: GiornoPiano) => void }) {
  const [tutti, st] = useState(false), L = S.imp.luogo, oggi = dataISO(adesso()), futuri = p.giorni.filter((g) => g.data > oggi), vis = futuri.slice(0, tutti ? 16 : 7);
  return <section aria-label="Prossimi giorni"><h2 class="vis">Prossimi giorni</h2>{!vis.length ? <div class="stacco"><Nota ico={primaVolta() ? 'aggiorna' : 'info'}>{primaVolta() ? 'Scarico previsioni e misure per il tuo campo…' : <>Nessuna previsione disponibile. {S.esiti.find((e) => !e.ok && !/MeteoHub/.test(e.fonte))?.messaggio ?? 'Tocca Aggiorna quando hai rete'}.</>}</Nota></div> : <><ul class="lista giorni">{vis.map((g) => { const d = parti(daData(g.data, 12)), s = sole(L.lat, L.lon, g.data), c = cieloGiorno(g.giorno, s.alba, s.tramonto), a = g.giorno.tmin?.med, b = g.giorno.tmax?.med, r = g.zone.flatMap((z) => z.voci).sort((x, y) => y.gravita - x.gravita || (y.livello === 'probabile' ? 1 : 0) - (x.livello === 'probabile' ? 1 : 0))[0], pr = g.giorno.prob ?? 0, nome = g.data === piuGiorni(oggi, 1) ? 'Domani' : `${maiuscola(GIORNI_BREVI[d.dow]!)} ${d.giorno}`;
    return <li><button onClick={() => su(g)} aria-label={`${nome}: ${NOME_CIELO[c]}${a != null && b != null ? `, da ${intero(a)} a ${intero(b)}` : ''}${pr >= 10 ? `, pioggia ${Math.round(pr)}%` : ''}${r ? `. ${RIS[r.tipo]![1]} ${r.livello}` : ''}`}><b>{nome}</b><Simbolo c={c} d={28} /><span class={`cie ${r ? colpa(r) : ''}`}>{r ? breveRischio(r.tipo, r.livello) : c === 'poco' ? 'Poche nubi' : NOME_CIELO[c]}</span><span class="acq">{pr >= 10 ? `${Math.round(pr / 5) * 5}%` : ''}</span><span class="lo">{a != null ? intero(a) : '–'}</span><span class="hi">{b != null ? intero(b) : '–'}</span></button></li>; })}
    {futuri.length > 7 && <li><button class="altro" onClick={() => st(!tutti)}>{tutti ? 'Mostra una settimana' : `Mostra ${futuri.length} giorni`}</button></li>}</ul>{tutti && <p class="coda">Dopo il settimo giorno è solo una tendenza.</p>}</>}</section>;
}
function Consigli({ p, ora }: { p: Piano; ora: number }) {
  const sera = p.azioni.filter((a) => a.momento === 'sera' || a.momento === 'oggi'), aperte = sera.filter((a) => a.stato !== 'fatta'), fatte = p.azioni.filter((a) => a.stato === 'fatta'), dom = p.azioni.filter((a) => a.momento === 'domattina' && a.stato !== 'fatta'), poi = p.azioni.filter((a) => a.momento === 'prossimi' && a.stato !== 'fatta'), vuoto = !S.gruppi.some((g) => !g.archiviato && !g.eliminato), notte = ora < p.alba || ora > p.tramonto, resta = Math.max(0, Math.floor((p.tramonto - ora) / 60000));
  return <section class="sez" id="consigli"><header><h2>Cose da fare</h2><span class="tenue piccolo">{notte ? `Alba alle ${hhmm(ora < p.alba ? p.alba : p.albaDomani)}` : `Buio alle ${hhmm(p.tramonto)}, fra ${resta >= 60 ? `${Math.floor(resta / 60)} h ` : ''}${resta % 60} min`}</span></header>
    {p.avvisi.filter((a) => a.tipo === 'info').map((a) => <div style="margin-bottom:.5rem"><Nota>{a.testo}</Nota></div>)}
    {vuoto ? <div class="carta file"><b>Aggiungi le tue piante</b><p class="tenue">Per dirti cosa fare l’app deve sapere cosa coltivi.</p><a class="b pieno" href="#piante">Vai a Piante</a></div>
      : aperte.length ? <><h3 class="gruppetto">{notte ? 'Adesso' : 'Prima di sera'}</h3><ListaAzioni a={aperte} /></> : <div class="carta"><b>{primaVolta() ? 'Arriva appena ho le previsioni' : p.rischioIgnoto ? 'Senza previsioni non posso dirti cosa fare' : 'Nessun intervento necessario con i dati disponibili'}</b><p class="tenue piccolo">Il piano si aggiorna a ogni nuova previsione.</p></div>}
    {dom.length > 0 && <><h3 class="gruppetto">Domattina</h3><ListaAzioni a={dom} /></>}
    {poi.length > 0 && <><h3 class="gruppetto">Nei prossimi giorni</h3><ListaAzioni a={poi} /></>}
    {fatte.length > 0 && <><h3 class="gruppetto">Già fatto</h3><ListaAzioni a={fatte} /></>}
  </section>;
}
/** Fase della luna e i lavori di stagione adatti a oggi. Il calendario completo sta in Piante. */
function LunaELavori({ p, ora, apri }: { p: Piano; ora: number; apri: () => void }) {
  const [x, sx] = useState<Lavoro | null>(null), oggi = dataISO(ora), l = luna(ora), v = lavoriDel(oggi, p.giorni, mie()), buoni = v.filter((k) => k.voto === 3 && (k.mio || !mie().size)).slice(0, 3);
  return <section class="sez" id="luna"><header><h2>Luna, semine e lavori</h2><button class="link" onClick={apri}>Calendario</button></header><div class="lista">
    <RigaLink disegno={<LunaIcona t={ora} d={30} />} titolo={`Luna ${l.cresce ? 'crescente' : 'calante'}`} sotto={`${NOME_QUARTO[l.svolta.q]} ${giornoLuna(l.svolta.t).split(',')[0]}`} su={apri} />
    {buoni.map((k) => <RigaLavoro v={k} su={() => sx(k.l)} />)}
    {!buoni.length && <p class="tenue piccolo" style="padding:.6rem 1rem">Oggi nessun lavoro di stagione è adatto. Nel calendario trovi i prossimi giorni.</p>}
  </div>{x && <FoglioLavoro l={x} data={oggi} chiudi={() => sx(null)} />}</section>;
}
function FoglioGiorno({ g, chiudi }: { g: GiornoPiano; chiudi: () => void }) {
  const x = g.giorno, d = daData(g.data, 12), s = sole(S.imp.luogo.lat, S.imp.luogo.lon, g.data), c = cieloGiorno(x, s.alba, s.tramonto), cn = cieloOre(g.notte.ore), l = luna(d); return <Foglio titolo={`${maiuscola(GIORNI[parti(d).dow]!)} ${dataEstesa(d).replace(/ \d{4}$/, '')}`} chiudi={chiudi}>
    <div class="adesso"  style={`background:${colore(c, false)}`}><div class="ora"><span class="gradone">{x.tmax ? intero(x.tmax.med) : '–'}</span><span><span class="che" style="display:block">{NOME_CIELO[c]}</span><span class="maxmin">Minima {x.tmin ? intero(x.tmin.med) : '–'}</span></span><Simbolo c={c} d={58} /></div></div>
    {g.dettaglio !== 'orario' && <Nota ico="info">{g.dettaglio === 'tendenza' ? 'È una tendenza: serve solo a farsi un’idea.' : 'Serve a prepararsi: orari e valori cambieranno.'}</Nota>}
    <dl class="dati carta"><div><dt>Massima e minima</dt><dd>{x.tmin && x.tmax ? `${gradi(x.tmax.med)}, ${gradi(x.tmin.med)}` : '–'}</dd><small>{x.tmin && x.tmax ? `Previsioni: massime da ${gradi(x.tmax.min)} a ${gradi(x.tmax.max)}, minime da ${gradi(x.tmin.min)} a ${gradi(x.tmin.max)}` : ''}</small></div><div><dt>Notte seguente</dt><dd>{g.notte.tmin ? `${gradi(g.notte.tmin.med)}, ${NOME_CIELO[cn].toLowerCase()}` : '–'}</dd></div><div><dt>Pioggia</dt><dd>{x.pioggia ? mm(x.pioggia.med) : '–'}</dd><small>{[x.pioggia && x.pioggia.max >= 0.1 ? `Fino a ${mm(x.pioggia.max)}` : '', x.prob != null ? `Probabilità ${Math.round(x.prob)}% (insieme ECMWF)` : ''].filter(Boolean).join('. ')}</small></div><div><dt>Raffiche</dt><dd>{x.raffica == null ? '–' : `${Math.round(x.raffica)} km/h`}</dd></div><div><dt>Alba e tramonto</dt><dd>{hhmm(s.alba)}, {hhmm(s.tramonto)}</dd></div><div><dt>Luna</dt><dd>{l.nome}</dd></div><div><dt>Evapotraspirazione ET₀</dt><dd>{x.et0 == null ? '–' : mm(x.et0)}</dd></div><div><dt>Attendibilità</dt><dd>{maiuscola(g.attendibilita)}</dd><small>Media pesata di {x.nModelli} previsioni</small></div></dl>
    {g.zone.filter((z) => z.voci.length).map((z) => <section><h3 class="gruppetto" style="margin-top:0">{z.zona}</h3><ul class="file">{z.voci.map((v) => <li class={`nota ${v.livello === 'probabile' && v.gravita >= 2 ? 'rossa' : 'ambra'}`}><Icona n={RIS[v.tipo]![0]} /><div><b>{v.testo}</b>{v.intervento}</div></li>)}</ul></section>)}
    {g.zone.length > 0 && !g.zone.some((z) => z.voci.length) && <Nota ico="ok">Nessun rischio per le tue piante con i dati disponibili.</Nota>}
    {!g.zone.length && <p class="tenue">Aggiungi una zona per vedere i rischi.</p>}
  </Foglio>;
}
