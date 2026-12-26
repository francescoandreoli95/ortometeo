import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Sensore, TipoSensore } from '../../nucleo/tipi.ts';
import { dataOra, leggiCSV, numero, separatore } from '../../nucleo/fonti/csv.ts';
import { pioggiaSensore, statoSensore, type StatoSonda } from '../../nucleo/qualita.ts';
import { converti, UNITA } from '../../nucleo/unita.ts';
import { dataBreve, daData, dataISO, hhmm, istante, ORA, quando } from '../../nucleo/tempo.ts';
import { adesso } from '../orologio.ts';
import { aggiungiMisure, api, base, nuovoId, S, salva, statoServizio, useStato } from '../stato.ts';
import { brindisi, Conferma, Foglio, Icona, Interruttore, Menu, Nota, Numero, RigaLink, Scelta, SINO, Testo } from '../ui.tsx';

const STATO: Record<StatoSonda, [string, string]> = { attivo: ['Attivo', ''], in_ritardo: ['Dato vecchio', 'a'], offline: ['Dato vecchio', 'r'], in_pausa: ['In pausa', 'a'], mai_letto: ['Da configurare', 'a'] };
const misureDi = (id: string) => S.misure.filter((m) => m.sensore === id).sort((a, b) => b.t - a.t);
export function Sensori({ chiudi }: { chiudi: () => void }) {
  useStato(); const [v, vai] = useState<{ t: 'elenco' | 'nuovo' | 'csv' | 'ha' } | { t: 'uno'; id: string }>({ t: 'elenco' }), ss = S.sensori.filter((s) => !s.eliminato), ind = v.t === 'elenco' ? {} : { indietro: () => vai({ t: 'elenco' }) };
  const tit = v.t === 'elenco' ? 'I tuoi sensori' : v.t === 'nuovo' ? 'Aggiungi sensore' : v.t === 'csv' ? 'Importa da CSV' : v.t === 'ha' ? 'Collega Home Assistant' : (ss.find((s) => s.id === (v as any).id)?.nome ?? 'Sensore');
  return <Foglio titolo={tit} chiudi={chiudi} {...ind}>
    {v.t === 'elenco' && <>
      {!ss.length && <p>Non servono sensori per usare l’app. Un pluviometro o una sonda vicino alle piante rendono però i consigli molto più vicini al tuo orto.</p>}
      {ss.length > 0 && <div class="carta" style="padding-block:0">{ss.map((s) => { const m = misureDi(s.id)[0], st = STATO[statoSensore(s, m?.t ?? null, adesso())]; return <RigaLink ico={s.tipo === 'pluviometro' ? 'pioggia' : s.tipo.includes('terreno') ? 'radici' : s.tipo === 'vento' ? 'vento' : s.tipo === 'luce' ? 'sole' : 'termo'} titolo={s.nome} sotto={`${S.zone.find((z) => z.id === s.zonaId)?.nome ?? '—'}, ${m ? `${String(m.v).replace('.', ',')} ${UNITA[s.tipo].interna}, ${quando(m.t, adesso())}` : 'nessuna lettura'}`} destra={<span class={`tag ${st[1]}`}>{st[0]}</span>} su={() => vai({ t: 'uno', id: s.id })} />; })}</div>}
      <button class="b pieno largo" onClick={() => vai({ t: 'nuovo' })}><Icona n="piu" />Aggiungi sensore</button>
      <div class="due"><button class="b" onClick={() => vai({ t: 'csv' })} disabled={!ss.length}><Icona n="carica" />Importa CSV</button><button class="b" onClick={() => vai({ t: 'ha' })}><Icona n="casa" />Home Assistant</button></div>
      <section><h3>Integrazioni provate</h3><ul class="punti"><li>Inserimento a mano, CSV e ricezione HTTPS: provati con dati simulati.</li><li>Home Assistant ed Ecowitt: configurazione scritta dalla documentazione ufficiale, da provare con il tuo gateway.</li><li>MQTT: attraverso Home Assistant, sulla tua rete. L’app non chiede mai di esporla a Internet.</li></ul></section></>}
    {v.t === 'nuovo' && <Modulo fine={(s) => vai({ t: 'uno', id: s.id })} />}
    {v.t === 'uno' && ss.find((s) => s.id === v.id) && <Uno s={ss.find((s) => s.id === v.id)!} via={() => vai({ t: 'elenco' })} />}
    {v.t === 'csv' && <Csv ss={ss} fine={() => vai({ t: 'elenco' })} />}
    {v.t === 'ha' && <HomeAssistant ss={ss} />}
  </Foglio>;
}
function Modulo({ s: s0, fine }: { s?: Sensore; fine: (s: Sensore) => void }) {
  const zone = S.zone.filter((z) => !z.eliminato), [s, set] = useState<Sensore>(s0 ?? { id: nuovoId(), zonaId: zone[0]?.id ?? '', nome: '', tipo: 'pluviometro', marca: '', modello: '', unita: 'mm', altezza: null, calScala: 1, calScarto: 0, calibrato: false, secco: null, bagnato: null, frequenzaMin: 10, modoPioggia: 'contatore', verificato: false, inPausa: false, aggiornato: 0 }), p = (x: Partial<Sensore>) => set({ ...s, ...x }), terreno = s.tipo === 'umidita_terreno' || s.tipo === 'temp_terreno';
  if (!zone.length) return <Nota ico="info">Prima crea almeno una zona nelle impostazioni.</Nota>;
  return <>
    <Menu et="Cosa misura" v={s.tipo} su={(t: TipoSensore) => p({ tipo: t, unita: Object.keys(UNITA[t].conv)[0]! })} opz={(Object.keys(UNITA) as TipoSensore[]).map((k) => [k, UNITA[k].nome] as const)} />
    <Testo et="Nome" v={s.nome} su={(x) => p({ nome: x })} segna={UNITA[s.tipo].nome} /><Menu et="Zona" v={s.zonaId} su={(x) => p({ zonaId: x })} opz={zone.map((z) => [z.id, z.nome] as const)} />
    <div class="due"><Testo et="Marca" v={s.marca} su={(x) => p({ marca: x })} segna="Ecowitt" /><Testo et="Modello" v={s.modello} su={(x) => p({ modello: x })} segna="WH40" /></div>
    <div class="due"><Menu et="Unità inviata" v={s.unita} su={(x) => p({ unita: x })} opz={Object.keys(UNITA[s.tipo].conv).map((u) => [u, u] as const)} /><Numero et={terreno ? 'Profondità' : 'Altezza da terra'} unita="cm" v={s.altezza} su={(x) => p({ altezza: x })} min={0} /></div>
    {s.tipo === 'pluviometro' && <Scelta et="Che valore invia" v={s.modoPioggia} su={(x) => p({ modoPioggia: x })} opz={[['contatore', 'Totale che cresce'], ['intervallo', 'mm per intervallo'], ['intensita', 'Intensità mm/h']]} aiuto="Sono grandezze diverse: scegliere quella giusta evita di contare la pioggia due volte." />}
    <Numero et="Ogni quanto invia" unita="minuti" v={s.frequenzaMin} su={(x) => p({ frequenzaMin: Math.max(1, x ?? 10) })} min={1} />
    {s.tipo === 'umidita_terreno' ? <><Nota ico="radici" titolo="Calibrazione necessaria">Le percentuali di sonde diverse non si confrontano. Leggi il valore in terra ben asciutta e in terra appena bagnata e sgocciolata.</Nota><div class="due"><Numero et="A terra asciutta" unita="%" v={s.secco} su={(x) => p({ secco: x, calibrato: x != null && s.bagnato != null })} min={0} /><Numero et="A terra bagnata" unita="%" v={s.bagnato} su={(x) => p({ bagnato: x, calibrato: x != null && s.secco != null })} min={0} /></div></>
      : <details><summary>Calibrazione</summary><div class="gruppo-c"><div class="due"><Numero et="Moltiplica per" v={s.calScala} su={(x) => p({ calScala: x ?? 1 })} /><Numero et="Aggiungi" v={s.calScarto} su={(x) => p({ calScarto: x ?? 0 })} /></div><Interruttore et="Ho controllato la calibrazione" v={s.calibrato} su={(x) => p({ calibrato: x })} /></div></details>}
    {(s.tipo === 'temp_colture' || s.tipo === 'termoigrometro') && <Interruttore et="Posizione verificata" v={s.verificato} su={(x) => p({ verificato: x })} aiuto="Schermato dal sole, all’altezza delle piante e lontano dai muri. Solo così può correggere le previsioni di questa zona." />}
    <div class="piede"><button class="b pieno largo" onClick={async () => { const r = { ...s, nome: s.nome.trim() || UNITA[s.tipo].nome }; await salva('sensore', r); brindisi('Sensore salvato'); fine(r); }}><Icona n="ok" />Salva sensore</button></div></>;
}
function Uno({ s, via }: { s: Sensore; via: () => void }) {
  const [mod, sm] = useState(false), [el, se] = useState(false), [v, sv] = useState<number | null>(null), [un, su] = useState(s.unita), [q, sq] = useState(() => { const t = adesso(); return `${dataISO(t)}T${hhmm(t)}`; }), m = misureDi(s.id), ora = adesso(), st = STATO[statoSensore(s, m[0]?.t ?? null, ora)], bat = null;
  const pio = s.tipo === 'pluviometro' ? pioggiaSensore(s, m.map((x) => ({ t: x.t, v: x.v }))) : null, oggi = dataISO(ora), diOggi = (pio?.intervalli ?? []).filter((i) => i.q !== 'scartata' && dataISO(i.a - 1) === oggi), daOggi = Math.min(...diOggi.map((i) => i.da)), mmOggi = diOggi.reduce((a, i) => a + i.mm, 0);
  if (mod) return <Modulo s={s} fine={() => sm(false)} />;
  return <><div class="pun"><span class={`tag ${st[1]}`}>{st[0]}</span>{s.calibrato ? <span class="tag">Calibrato</span> : <span class="tag a">Non calibrato</span>}</div>
    <dl class="dati carta" style="padding-block:.3rem"><div><dt>Tipo</dt><dd>{UNITA[s.tipo].nome}</dd></div><div><dt>Zona</dt><dd>{S.zone.find((z) => z.id === s.zonaId)?.nome}</dd></div><div><dt>Marca e modello</dt><dd>{[s.marca, s.modello].filter(Boolean).join(' ') || 'non indicati'}</dd></div><div><dt>Ultima lettura</dt><dd>{m[0] ? `${String(m[0].v).replace('.', ',')} ${UNITA[s.tipo].interna}` : '—'}</dd><small>{m[0] ? quando(m[0].t, ora) : ''}</small></div>{pio && <div><dt>Pioggia oggi</dt><dd>{diOggi.length ? `${mmOggi.toFixed(1).replace('.', ',')} mm` : 'non nota'}</dd><small>{diOggi.length && daOggi > daData(oggi) + ORA ? `Misurata dalle ${hhmm(daOggi)}. ` : !diOggi.length && m.length && s.modoPioggia === 'contatore' ? 'Serve almeno un’altra lettura del contatore. ' : ''}{pio.doppioni ? `${pio.doppioni} doppioni ignorati. ` : ''}{pio.azzeramenti ? `${pio.azzeramenti} azzeramenti del contatore gestiti.` : ''}</small></div>}<div><dt>Batteria</dt><dd>{bat ?? 'non comunicata'}</dd></div><div><dt>Codice per l’invio</dt><dd style="user-select:all;-webkit-user-select:all">{s.id}</dd></div></dl>
    <section class="gruppo-c"><h3>Aggiungi una lettura a mano</h3><div class="due"><Numero et="Valore" v={v} su={sv} /><Menu et="Unità" v={un} su={su} opz={Object.keys(UNITA[s.tipo].conv).map((u) => [u, u] as const)} /></div><Testo et="Quando" tipo="datetime-local" v={q} su={sq} /><button class="b largo" disabled={v == null} onClick={async () => { const [d, h] = q.split('T'), [o, mi] = (h ?? '0:0').split(':').map(Number), x = converti(s.tipo, v!, un); const t = daData(d!, o, mi); if (x == null || t > adesso() + 600000) { brindisi('Controlla valore e orario'); return; } const r = await aggiungiMisure([{ sensore: s.id, t, v: x }], 'manuale'); brindisi(r.nuove ? 'Lettura salvata' : 'C’era già una lettura per quell’orario'); sv(null); }}><Icona n="ok" />Salva lettura</button></section>
    {m.length > 0 && <details><summary>Ultime letture ({m.length})</summary><div class="scorri-t"><table><tbody>{m.slice(0, 30).map((x) => <tr><td>{dataBreve(x.t)} {hhmm(x.t)}</td><td class="n">{String(x.v).replace('.', ',')} {UNITA[s.tipo].interna}</td><td class="tenue">{x.origine === 'servizio' ? 'automatica' : x.origine}</td></tr>)}</tbody></table></div></details>}
    <div class="due"><button class="b" onClick={() => sm(true)}><Icona n="matita" />Modifica</button><button class="b" onClick={async () => { await salva('sensore', { ...s, inPausa: !s.inPausa }); brindisi(s.inPausa ? 'Sensore riattivato' : 'In pausa: lo storico resta'); }}><Icona n={s.inPausa ? 'gioca' : 'pausa'} />{s.inPausa ? 'Riattiva' : 'Metti in pausa'}</button></div><button class="b rosso largo" onClick={() => se(true)}><Icona n="cestino" />Elimina sensore</button>
    {el && <Conferma titolo="Eliminare il sensore?" testo="Le letture restano nell’archivio esportabile, ma non verranno più usate." si="Elimina" fai={() => { void salva('sensore', { ...s, eliminato: true }); via(); }} chiudi={() => se(false)} />}</>;
}
function Csv({ ss, fine }: { ss: Sensore[]; fine: () => void }) {
  const [t, st] = useState(''), [id, si] = useState(ss[0]!.id), [ct, sct] = useState('0'), [cv, scv] = useState('1'), [err, se] = useState(''), s = ss.find((x) => x.id === id)!, [un, su] = useState(s.unita);
  useEffect(() => su(s.unita), [id]);
  const r = useMemo(() => { if (!t) return null; const righe = leggiCSV(t, separatore(t)); if (righe.length < 2) return null; const testa = righe[0]!, dati = righe.slice(1); const l = dati.map((x) => ({ t: dataOra(x[+ct] ?? '', istante), v: numero(x[+cv]) })), ok = l.filter((x): x is { t: number; v: number } => x.t != null && x.v != null && x.t <= adesso() + 600000); return { testa, dati, ok, no: l.length - ok.length }; }, [t, ct, cv]);
  const file = async (f: File | undefined) => { se(''); if (!f) return; if (f.size > 8e6) return se('File troppo grande: massimo 8 MB.'); const x = await f.text(), [h] = leggiCSV(x); if (!h || h.length < 2) return se('Non trovo almeno due colonne in questo file.'); const a = h.findIndex((c) => /dat|ora|time|istante/i.test(c)), b = h.findIndex((c, i) => i !== a && /val|mm|piogg|rain|temp|umid|moist|°c/i.test(c)); sct(String(Math.max(0, a))); scv(String(b >= 0 ? b : a === 0 ? 1 : 0)); st(x); };
  return <><Menu et="Sensore" v={id} su={si} opz={ss.map((x) => [x.id, x.nome] as const)} /><div class="campo"><label for="csv">File CSV</label><input id="csv" type="file" accept=".csv,.txt,text/csv" onChange={(e) => void file(e.currentTarget.files?.[0])} /><small>Prima riga con i nomi delle colonne. Orari italiani, numeri con virgola o punto.</small></div>{err && <Nota tipo="ambra" ico="avviso">{err}</Nota>}
    {r && <><div class="due"><Menu et="Colonna data e ora" v={ct} su={sct} opz={r.testa.map((h, i) => [String(i), h || `Colonna ${i + 1}`] as const)} /><Menu et="Colonna valore" v={cv} su={scv} opz={r.testa.map((h, i) => [String(i), h || `Colonna ${i + 1}`] as const)} /></div><Menu et="Unità nel file" v={un} su={su} opz={Object.keys(UNITA[s.tipo].conv).map((u) => [u, u] as const)} />
      <h3>Anteprima</h3><div class="scorri-t"><table><thead><tr><th>Data letta</th><th class="n">Valore</th></tr></thead><tbody>{r.dati.slice(0, 6).map((x) => { const q = dataOra(x[+ct] ?? '', istante), n = numero(x[+cv]); return <tr><td>{q ? `${dataBreve(q)} ${hhmm(q)}` : <span class="tag r">non valida: {x[+ct]}</span>}</td><td class="n">{n != null ? String(n).replace('.', ',') : <span class="tag r">{x[+cv] || 'vuoto'}</span>}</td></tr>; })}</tbody></table></div><Nota ico="info">{r.ok.length} letture valide, {r.no} scartate. I valori vuoti non diventano zero.</Nota>
      <button class="b pieno largo" disabled={!r.ok.length} onClick={async () => { const x = await aggiungiMisure(r.ok.flatMap((m) => { const v = converti(s.tipo, m.v, un); return v == null ? [] : [{ sensore: id, t: m.t, v }]; }), 'csv'); brindisi(`${x.nuove} letture importate, ${x.doppie} già presenti`); fine(); }}><Icona n="carica" />Importa {r.ok.length} letture</button></>}</>;
}
function HomeAssistant({ ss }: { ss: Sensore[] }) {
  const [k, sk] = useState<string | null>(null), url = base() || location.origin, s = ss[0], yaml = `# configuration.yaml
rest_command:
  ortometeo:
    url: "${url}/api/misure"
    method: post
    content_type: "application/json"
    headers:
      authorization: !secret ortometeo_chiave
    payload: >-
      {"misure": [
        {"sensore": "${ss.find((x) => x.tipo === 'pluviometro')?.id ?? s?.id ?? 'CODICE-PLUVIOMETRO'}",
         "valore": {{ states('sensor.gw2000a_yearly_rain') | tojson }},
         "unita": "mm",
         "istante": "{{ utcnow().isoformat() }}"}
      ]}

# secrets.yaml
ortometeo_chiave: "Bearer ${k ?? 'om_LA-TUA-CHIAVE'}"

# automations.yaml
- alias: "Invia letture a OrtoMeteo"
  triggers:
    - trigger: time_pattern
      minutes: "/10"
  actions:
    - action: rest_command.ortometeo`;
  return <><p>Il gateway Ecowitt parla con Home Assistant sulla rete di casa. Home Assistant invia poi solo le letture scelte a OrtoMeteo, in HTTPS e in uscita.</p>
    {!S.token && <Nota tipo="ambra" ico="avviso">Prima attiva il servizio nelle impostazioni, sezione Avvisi: è lui che riceve le letture.</Nota>}
    <ol class="passo-n"><li><div>In Home Assistant aggiungi l’integrazione <a href="https://www.home-assistant.io/integrations/ecowitt/" target="_blank" rel="noopener">Ecowitt</a>. Mostra indirizzo, percorso e porta.</div></li><li><div>Nella pagina web del gateway: Weather Services, Customized. Attivalo, scegli il protocollo Ecowitt e inserisci quei dati. Il gateway usa HTTP, quindi deve restare sulla rete locale.</div></li><li><div>Crea qui sopra un sensore per ogni grandezza. Per il pluviometro scegli «Totale che cresce» e usa la pioggia annuale: così una riconnessione non perde nulla.</div></li><li><div>Genera la chiave e copia la configurazione. Sostituisci <b>sensor.gw2000a_yearly_rain</b> con il nome della tua entità.</div></li><li><div>Riavvia Home Assistant e controlla l’ultima lettura qui.</div></li></ol>
    {k ? <Nota ico="chiave" titolo="Chiave creata">Compare solo adesso ed è già nel testo qui sotto. Serve solo a inviare misure: non può leggere nulla.</Nota> : <button class="b pieno largo" disabled={!S.token} onClick={async () => { try { sk((await api('POST', '/api/chiavi-sensori', { nome: 'Home Assistant' })).chiave); void statoServizio(); } catch (e) { brindisi((e as Error).message); } }}><Icona n="chiave" />Genera la chiave</button>}
    <pre tabIndex={0} aria-label="Configurazione di Home Assistant">{yaml}</pre><button class="b largo" onClick={() => { void navigator.clipboard?.writeText(yaml).then(() => brindisi('Copiato'), () => brindisi('Copia non riuscita: seleziona il testo a mano')); }}><Icona n="copia" />Copia la configurazione</button>
    {(S.servizio?.chiavi ?? []).length > 0 && <section><h3>Chiavi attive</h3>{S.servizio!.chiavi!.map((c: any) => <div class="riga-l"><div><b>{c.nome}</b><div class="piccolo tenue">Creata {quando(c.creata, adesso())}{c.usata ? `, usata ${quando(c.usata, adesso())}` : ', mai usata'}</div></div><button class="b rosso" onClick={async () => { await api('DELETE', `/api/chiavi-sensori?id=${c.id}`); void statoServizio(); }}>Revoca</button></div>)}</section>}</>;
}
void ORA; void SINO;
