import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { dataBreve, hhmm, ORA, quando } from '../../nucleo/tempo.ts';
import { MODELLI, ID_MODELLI, valore } from '../../nucleo/fonti/openmeteo.ts';
import { leggiAnagrafe, PAGINA_UMBRIA, urlSensori, urlStazioni, type StazioneUmbria } from '../../nucleo/fonti/umbria.ts';
import { distanzaKm } from '../../nucleo/sole.ts';
import { gradi, mm } from '../../nucleo/piano.ts';
import { ORE_MINIME, quote } from '../../nucleo/pesatura.ts';
import type { SchedaStazione } from '../../nucleo/previsione.ts';
import { NOME_FORMA } from '../../nucleo/terreno.ts';
import { adesso } from '../orologio.ts';
import { S, useStato } from '../stato.ts';
import { Icona, Nota, Segmenti } from '../ui.tsx';

type St = 'Attivo' | 'Solo storico' | 'Da configurare' | 'Dato vecchio' | 'Escluso' | 'Non accessibile';
export const Tag = ({ s }: { s: St }) => <span class={`tag ${s === 'Attivo' ? '' : s === 'Escluso' || s === 'Non accessibile' ? 'r' : 'a'}`}>{s}</span>;
const perc = (p: number) => (p <= 0 ? '0%' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`), km = (d: number) => `${d.toFixed(d < 10 ? 1 : 0).replace('.', ',')} km`, RETI: Record<string, string> = { mnw: 'MeteoNetwork', 'dpcn-umbria': 'Regione Umbria', 'dpcn-marche': 'Regione Marche', 'dpcn-lazio': 'Regione Lazio', 'sir-toscana': 'Regione Toscana' };
const Riga = ({ t, s, d, k }: { t: ComponentChildren; s: ComponentChildren; d: ComponentChildren; k?: string }) => <li class="riga-l"><div><b>{t}</b><div class="piccolo tenue">{s}</div></div><span class={`quota ${k ?? ''}`}>{d}</span></li>;
const dislivello = (z: number) => (Math.abs(z) < 3 ? 'stessa quota' : `${Math.abs(Math.round(z))} m più ${z > 0 ? 'su' : 'giù'}`);

export function Fonti() {
  useStato(); const [v, sv] = useState<'stazioni' | 'previsioni' | 'altro'>('stazioni'), p = S.piano!, c = p.campo, T = S.imp.luogo.terreno;
  return <>
    <div class="carta campo-ora">{c ? <><span class="valore">{gradi(c.temp)}</span><div><b>Adesso al campo</b><div class="piccolo tenue">Media pesata di {c.stazioni} stazioni{c.ur != null ? `, umidità ${c.ur}%` : ''}.{p.ritocco && Math.abs(p.ritocco.scarto) >= 0.3 ? ` Le previsioni da sole davano ${gradi(c.temp - p.ritocco.scarto)}.` : ''}</div></div></> : <div><b>Nessuna stazione valida adesso</b><div class="piccolo tenue">{p.qualita.modelli.length ? 'Valgono solo le previsioni.' : 'Nessuna previsione disponibile adesso.'}</div></div>}</div>
    {T && <p class="piccolo tenue">Quota del campo {T.quota} m, {NOME_FORMA[T.forma].toLowerCase()}. {c && Math.abs(c.gradiente) >= 0.0005 && `Adesso, salendo di 100 m, la temperatura ${c.gradiente < 0 ? 'cala' : 'aumenta'} di ${gradi(Math.abs(c.gradiente * 100))}.`}</p>}
    <Segmenti et="Cosa vedere" v={v} su={sv} opz={[['stazioni', 'Stazioni'], ['previsioni', 'Previsioni'], ['altro', 'Altre fonti']]} />
    {v === 'stazioni' ? <Stazioni /> : v === 'previsioni' ? <Previsioni /> : <Altre />}
    <p class="piccolo tenue">Ultimo controllo delle fonti: {S.esiti[0] ? `${hhmm(Math.max(...S.esiti.map((e) => e.t)))} del ${dataBreve(Math.max(...S.esiti.map((e) => e.t)))}` : 'mai'}.</p>
  </>;
}
function Stazioni() {
  const [tutte, st] = useState(false), p = S.piano!, ora = adesso(), con = p.schede.filter((s) => s.letture.temp), usate = con.filter((s) => s.impiego === 'usata').sort((a, b) => b.peso - a.peso), altre = p.schede.filter((s) => s.impiego !== 'usata'), vis = tutte ? usate : usate.slice(0, 8), prime = usate.slice(0, 5).reduce((a, s) => a + s.peso, 0);
  const piove = (ore: number) => { const x = p.pioggia.filter((o) => o.t > ora - ore * ORA); return x.length >= ore * 0.85 ? mm(x.reduce((a, o) => a + o.mm, 0)) : 'dati incompleti'; };
  const riga = (s: SchedaStazione) => <Riga t={s.stazione.nome} s={<>{km(s.distanza)}{s.dislivello != null && `, ${dislivello(s.dislivello)}`}. Misura {gradi(s.letture.temp!.v)} alle {hhmm(s.letture.temp!.t)}{s.alCampo != null && Math.abs(s.alCampo - s.letture.temp!.v) >= 0.1 ? `, adesso al campo vale ${gradi(s.alCampo)}` : ''}</>} d={perc(s.peso)} />;
  return <>
    <p class="piccolo tenue">Quanto conta ogni stazione: di più se è vicina e alla quota del campo.{usate.length > 5 && ` Le prime cinque valgono il ${Math.round(prime * 100)}%.`}</p>
    {vis.length ? <ul class="lista piena">{vis.map(riga)}{usate.length > 8 && <li><button class="altro" onClick={() => st(!tutte)}>{tutte ? 'Mostra solo le prime' : `Mostra tutte le ${usate.length}`}</button></li>}</ul> : <Nota ico="stazione">Nessuna stazione con letture recenti. Tocca Aggiorna quando hai rete.</Nota>}
    <section><h3>Pioggia misurata al campo</h3><dl class="dati carta"><div><dt>Ultime 24 ore</dt><dd>{piove(24)}</dd></div><div><dt>Ultimi 7 giorni</dt><dd>{piove(168)}</dd></div></dl><p class="piccolo tenue" style="margin-top:.4rem">{p.pluviometri.length ? `Media di ${p.pluviometri.length} pluviometr${p.pluviometri.length === 1 ? 'o' : 'i'}, pesata con la distanza: ${p.pluviometri.join(', ')}.` : 'Nessun pluviometro con dati completi entro 15 km.'} Un rovescio può comunque colpire un campo e non quello accanto.</p></section>
    {altre.length > 0 && <details><summary>{altre.length} stazion{altre.length === 1 ? 'e' : 'i'} non usat{altre.length === 1 ? 'a' : 'e'} per la temperatura</summary><ul>{altre.map((s) => <Riga t={s.stazione.nome} s={`${km(s.distanza)}, ${RETI[s.stazione.rete] ?? s.stazione.rete}. ${s.motivo}`} d={s.stato === 'Attivo' ? '' : <Tag s={s.stato} />} />)}</ul></details>}
  </>;
}
function Previsioni() {
  const p = S.piano!, ora = adesso(), t = Math.floor(ora / ORA) * ORA + ORA, ss = p.serie['*'] ?? [], w = quote(ss, t), voci = p.taratura?.voci ?? {}, ord = [...ID_MODELLI].sort((a, b) => (w.get(b) ?? -1) - (w.get(a) ?? -1)), tarata = (p.taratura?.ore ?? 0) >= ORE_MINIME;
  return <>
    <p class="piccolo tenue">{tarata ? `Conta di più chi ha sbagliato meno negli ultimi tre giorni, confrontato con le stazioni. Nessuna viene esclusa.` : 'Servono 24 ore di misure per sapere chi sbaglia meno: intanto valgono i pesi di partenza.'}</p>
    {!ss.length && <Nota tipo="ambra" ico="avviso">Nessuna previsione disponibile adesso.</Nota>}
    <ul class="lista piena">{ord.map((m) => {
      const i = MODELLI[m], s = ss.find((x) => x.modello === m), e = S.esiti.find((x) => x.fonte === `${i.nome} (${i.ente})`), vecchia = s && ora - s.scaricata > 18 * ORA, er = voci[m]?.errore;
      return <Riga t={i.nome} s={<>{i.ente}{i.griglia === 'punto' ? (s?.punto ? `, ${s.punto}` : '') : `, celle di ${i.griglia}`}.{s ? ` ${er != null ? `Errore recente ${gradi(er)}. ` : ''}Fino a ${dataBreve(s.t0 + (s.n - 1) * ORA)}.` : ` ${e?.messaggio ?? 'Non ancora scaricata'}.`}{s && e && !e.ok && <span style="color:var(--rosso)"> Ultimo tentativo: {e.messaggio}.</span>}</>} d={!s ? <Tag s="Non accessibile" /> : vecchia ? <Tag s="Dato vecchio" /> : valore(s, 'temp', t) == null ? '–' : perc(w.get(m) ?? 0)} />;
    })}</ul>
    <p class="piccolo tenue">L’errore è la distanza media fra previsione a breve e temperatura al campo ricavata dalle stazioni. Modelli della stessa famiglia non superano insieme il 45%. Per la pioggia si usa il valore centrale pesato, perché la media la spalmerebbe ovunque. Nessun modello di intelligenza artificiale.</p>
  </>;
}
function Altre() {
  const [an, sa] = useState<StazioneUmbria[] | null>(null), [err, se] = useState(''), [car, sc] = useState(false), p = S.piano!, L = S.imp.luogo;
  const carica = async () => { sc(true); se(''); try { const [a, b] = await Promise.all([urlStazioni(), urlSensori()].map(async (u) => { const x = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!x.ok) throw new Error(`Risposta ${x.status}`); return x.text(); })); sa(leggiAnagrafe(a!, b!)); } catch (e) { se(`Elenco regionale non raggiungibile: ${(e as Error).message}`); } sc(false); };
  const censite = an?.map((s) => ({ ...s, d: distanzaKm(L.lat, L.lon, s.lat, s.lon) })).filter((s) => s.d <= 25).sort((a, b) => a.d - b.d);
  return <>
    <ul class="lista piena">{([['Siti commerciali', 'Escluso', 'ilMeteo, 3B Meteo e simili: nessun accesso gratuito con licenza di riuso trovato il 26/12/2026.', ''], ['Open Data Umbria, serie giornaliere', 'Solo storico', 'Ferme alla fine del mese precedente. Usate per clima e verifica.', 'https://dati.regione.umbria.it/dataset/sir_termometro_aria_anno_corrente'], ['Centro Funzionale Umbria', 'Non accessibile', 'Si può consultare, ma le condizioni vietano di riusare i dati senza consenso scritto.', 'https://cfumbria.regione.umbria.it/dati-in-tempo-reale'], ['CREA, rete agrometeorologica', 'Escluso', 'La stazione attiva più vicina è Rieti, a 64 km.', 'https://agrometeorological.crea.gov.it/RAN.html'], ['Radar della Protezione Civile', 'Escluso', 'Immagini troppo pesanti per il calcolo gratuito. Resta il collegamento.', 'https://radar.protezionecivile.it/']] as [string, St, string, string][]).map(([n, s, t, u]) => <Riga t={u ? <a href={u} target="_blank" rel="noopener">{n}</a> : n} s={t} d={<Tag s={s} />} />)}</ul>
    <section><h3>Elenco regionale</h3><p class="piccolo tenue">Stazione censita non vuol dire collegata. A Cannara ci sono pluviometro e idrometro, nessun termometro, e le piogge si fermano al 15/09/2026.</p>
      {!an && <button class="b largo" onClick={() => void carica()} disabled={car}><Icona n="scarica" />{car ? 'Scarico…' : 'Leggi stazioni e sensori da Open Data Umbria'}</button>}{err && <Nota tipo="ambra" ico="avviso">{err}. <a href={PAGINA_UMBRIA} target="_blank" rel="noopener">Apri la pagina della Regione</a></Nota>}
      {censite && <div class="scorri-t"><table><thead><tr><th>Stazione</th><th class="n">km</th><th>Strumenti censiti</th><th>Uso</th></tr></thead><tbody>{censite.map((s) => { const viva = p.schede.some((x) => distanzaKm(x.stazione.lat, x.stazione.lon, s.lat, s.lon) < 3 && x.stazione.nome.slice(0, 5) === s.nome.slice(0, 5)); return <tr><td>{s.nome}</td><td class="n">{s.d.toFixed(1).replace('.', ',')}</td><td>{[...new Set(s.sensori.map((x) => x.tipo))].join(', ') || 'nessuno'}</td><td><Tag s={viva ? 'Attivo' : 'Solo storico'} /></td></tr>; })}</tbody></table></div>}</section>
  </>;
}
export { quando };
