import { useState } from 'preact/hooks';
import clima from '../../../dati/clima.json';
import type { Clima as TClima } from '../../nucleo/clima.ts';
import { decade, giornoAnno, nomeDecade } from '../../nucleo/clima.ts';
import type { IdModello } from '../../nucleo/tipi.ts';
import { leggiCorsePrecedenti, MODELLI, urlCorsePrecedenti } from '../../nucleo/fonti/openmeteo.ts';
import { leggiTemperature, urlGiornalieri } from '../../nucleo/fonti/umbria.ts';
import { accoppia, comeCorrezione, estremiGiornalieri, valutaCorrezione, type Esito } from '../../nucleo/verifica.ts';
import { gradi } from '../../nucleo/piano.ts';
import { mediana } from '../../nucleo/statistica.ts';
import { distanzaKm } from '../../nucleo/sole.ts';
import { adesso } from '../orologio.ts';
import { prendi } from '../rete.ts';
import { S, salvaCorrezione, useStato } from '../stato.ts';
import { Icona, Menu, Nota, Scelta } from '../ui.tsx';

const C = clima as TClima, v2 = (n: number) => n.toFixed(1).replace('.', ',').replace('-', '−'), data = (d: string) => d.split('-').reverse().join('/');
const STAZ = C.temperatura.filter((t) => (t.quota ?? 0) < 400);
/** Cinque modelli bastano per la prova: con tutti le richieste sarebbero troppe. */
const PROVATI: IdModello[] = ['italia_meteo_arpae_icon_2i', 'meteofrance_arome_france', 'dwd_icon_eu', 'ecmwf_ifs', 'ncep_gfs_global'];
type Riga = { chi: string; e: Esito };
export function Verifica() {
  useStato(); const [st, ss] = useState(STAZ[0]!.sensore), [per, sp] = useState<'notte' | 'giorno'>('notte'), [an, sa] = useState<'1' | '2' | '3'>('1'), [r, sr] = useState<Riga[] | null>(null), [stato, set] = useState(''), z = STAZ.find((x) => x.sensore === st)!, corr = S.correzioni;
  const esegui = async () => {
    set('Leggo le misure regionali…'); sr(null);
    try {
      const o = leggiTemperature(await prendi(urlGiornalieri('tempAnno', st), 30000)).giorni.map((g) => ({ data: g.data, v: per === 'notte' ? g.min : g.max })), righe: Riga[] = [], insieme = new Map<string, number[]>();
      const giorni = Math.min(360, Math.ceil((adesso() - Date.parse(o[o.length - 1]!.data)) / 864e5) + 92);
      for (const m of PROVATI) { set(`Leggo le corse passate di ${MODELLI[m].nome}…`); try { const c = leggiCorsePrecedenti(await prendi(urlCorsePrecedenti(m as IdModello, z.lat, z.lon, z.quota, giorni), 30000), m), e = estremiGiornalieri(c.t0, c.giorni[+an as 1], per === 'notte' ? 'min' : 'max'), x = valutaCorrezione(accoppia(e, o), S.imp.minConfronti, 0, per); if (x) righe.push({ chi: MODELLI[m].nome, e: x }); for (const [d, v] of e) (insieme.get(d) ?? insieme.set(d, []).get(d)!).push(v); } catch { /* modello senza archivio per questo anticipo */ } }
      const med = valutaCorrezione(accoppia(new Map([...insieme].filter(([, a]) => a.length >= 2).map(([d, a]) => [d, mediana(a)!])), o), S.imp.minConfronti, 0, per); if (med) { righe.unshift({ chi: 'Mediana', e: med }); for (const zona of S.zone.filter((x) => !x.eliminato)) await salvaCorrezione(comeCorrezione(med, zona.id, per, `Stazione di ${z.nome}`, false, S.imp.correzioneDaStazione)); }
      if (!righe.length) throw new Error('nessuna corsa archiviata per questo periodo'); sr(righe); set('');
    } catch (e) { set(`Verifica non riuscita: ${(e as Error).message}`); }
  };
  return <>
    <p>Confronta le previsioni emesse nei giorni prima con le temperature poi misurate. L’app corregge una zona solo se la prova su date tenute da parte migliora davvero.</p>
    {corr.filter((c) => c.localeVerificata).map((c) => <Nota ico={c.applicata ? 'scudo' : 'info'} titolo={`${S.zone.find((x) => x.id === c.zonaId)?.nome ?? 'Zona'}, ${c.periodo}: ${c.applicata ? `correzione di ${c.scarto > 0 ? '+' : ''}${v2(c.scarto)} °C` : 'previsione originale'}`}>{c.confronti} confronti con {c.riferimento}. {c.motivo}</Nota>)}
    {!corr.some((c) => c.localeVerificata) && <Nota ico="termo" titolo="Il tuo giardino non è ancora verificato">Serve una sonda all’altezza delle piante, con posizione verificata, per almeno {S.imp.minConfronti} giorni. Finora l’app ha archiviato {new Set(S.emesse.map((e) => e.data)).size} giorni di previsioni da confrontare.</Nota>}
    <section class="gruppo-c"><h3>Prova su una stazione regionale</h3><Menu et="Stazione" v={st} su={ss} opz={STAZ.map((t) => [t.sensore, `${t.nome}, ${distanzaKm(S.imp.luogo.lat, S.imp.luogo.lon, t.lat, t.lon).toFixed(0)} km`] as const)} /><Scelta et="Cosa confrontare" v={per} su={sp} opz={[['notte', 'Minime'], ['giorno', 'Massime']]} /><Scelta et="Anticipo" v={an} su={sa} opz={[['1', '1 giorno'], ['2', '2 giorni'], ['3', '3 giorni']]} /><button class="b pieno largo" onClick={() => void esegui()} disabled={/^Leggo/.test(stato) || S.anteprima}><Icona n="aggiorna" />Avvia la verifica</button>{S.anteprima && <p class="piccolo tenue">Nell’anteprima non c’è rete: la verifica funziona nell’app installata.</p>}{stato && <p aria-live="polite">{stato}</p>}</section>
    {r && <section class="gruppo-c"><h3>Risultato a {z.nome}</h3><p class="piccolo tenue">Dal {data(r[0]!.e.dal)} al {data(r[0]!.e.al)}, {r[0]!.e.confronti} giorni. Errori misurati su {r[0]!.e.prove} giorni tenuti da parte, con {r[0]!.e.gelate} gelate.</p><div class="scorri-t"><table><thead><tr><th>Previsione</th><th class="n">Scarto °C</th><th class="n">Errore °C</th><th class="n">Gelate mancate</th><th class="n">Falsi allarmi</th></tr></thead><tbody>{r.map((x) => <tr><td>{x.chi}</td><td class="n">{x.e.scarto > 0 ? '+' : ''}{v2(x.e.scarto)}</td><td class="n">{v2(x.e.erroreSenza)}</td><td class="n">{x.e.mancateSenza}</td><td class="n">{x.e.falsiSenza}</td></tr>)}</tbody></table></div><p class="piccolo tenue">Scarto positivo: la realtà è stata più calda della previsione. Errore: media degli scarti senza segno.</p><Nota ico="info">È la verifica della stazione di {z.nome}, non la precisione del tuo giardino. {r[0]!.e.motivo}</Nota></section>}
  </>;
}
export function Clima() {
  const d0 = decade(adesso()), [d, sd] = useState(d0), T = C.temperatura.filter((t) => (t.quota ?? 0) < 400), [s, ss] = useState(T[0]!.sensore), t = T.find((x) => x.sensore === s)!, p = C.pioggia[0]!, anni = t.ultimeGelateAnni;
  return <><Menu et="Periodo" v={String(d)} su={(x) => sd(+x)} opz={Array.from({ length: 36 }, (_, i) => [String(i), nomeDecade(i)] as const)} /><Menu et="Stazione" v={s} su={ss} opz={T.map((x) => [x.sensore, `${x.nome}, ${x.quota} m`] as const)} />
    <dl class="dati carta" style="padding-block:.3rem"><div><dt>Minima tipica</dt><dd>{gradi(t.minime[d]![2]!)}</dd><small>In 8 notti su 10 fra {gradi(t.minime[d]![1]!)} e {gradi(t.minime[d]![3]!)}. Record {gradi(t.minime[d]![0]!)}</small></div><div><dt>Massima tipica</dt><dd>{gradi(t.massime[d]![1]!)}</dd><small>In 8 giorni su 10 fra {gradi(t.massime[d]![0]!)} e {gradi(t.massime[d]![2]!)}. Record {gradi(t.massime[d]![3]!)}</small></div><div><dt>Notti con gelo in aria</dt><dd>{t.percGelo0[d]}%</dd><small>Sotto 2 °C: {t.percSotto2[d]}%, quando il suolo può già gelare</small></div>{t.percOltre35[d]! > 0 && <div><dt>Giorni oltre 35 °C</dt><dd>{t.percOltre35[d]}%</dd></div>}<div><dt>Pioggia a Cannara nella decade</dt><dd>{v2(p.cumulata[d]![2]!)} mm</dd><small>Valore centrale. In 8 anni su 10 fra {v2(p.cumulata[d]![1]!)} e {v2(p.cumulata[d]![3]!)} mm</small></div></dl>
    <section><h3>Ultima gelata di primavera</h3><p>Di solito il <b>{giornoAnno(t.ultimaGelata0[2]!)}</b>. In un anno su dieci dopo il {giornoAnno(t.ultimaGelata0[3]!)}, al più tardi il {giornoAnno(t.ultimaGelata0[4]!)}. Sotto 2 °C si è scesi fino al {giornoAnno(t.ultimaSotto2[4]!)}.</p><div class="scorri-t"><table><thead><tr><th>Anno</th><th>Ultima minima sotto zero</th></tr></thead><tbody>{[...anni].reverse().map(([a, g]) => <tr><td>{a}</td><td>{g ? giornoAnno(g) : 'nessuna'}</td></tr>)}</tbody></table></div></section>
    <section><h3>Prima gelata d’autunno e caldo</h3><p>Prima gelata di solito il <b>{giornoAnno(t.primaGelata0[2]!)}</b>, al più presto il {giornoAnno(t.primaGelata0[4]!)}. La sequenza più lunga di giorni oltre 35 °C dura in media {Math.round(t.sequenzaOltre35[1]!)} giorni, il massimo è {t.sequenzaOltre35[3]}. Estati asciutte: {Math.round(p.giorniAsciuttiEstate[1]!)} giorni di fila senza pioggia in un anno tipico.</p></section>
    <p class="piccolo tenue">{t.nome}: {t.copertura}. Cannara, pioggia: {p.copertura}. {C.fonte} Dati fino al {data(C.ultimoDato)}. <a href={C.collegamento.temperatura} target="_blank" rel="noopener">Apri la fonte</a></p></>;
}
