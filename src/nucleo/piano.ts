import type { Attendibilita, Azione, Correzione, Dato, Evento, Gruppo, Impostazioni, Livello, Osservazione, Perche, SerieModello, Stazione, Taratura, TipoAzione, Zona } from './tipi.ts';
import { attendibilita, etaDati, giorno, notte, nomiModelli, quadroStazioni, type AlCampo, type GiornoPrev, type Notte, type Ritocco, type SchedaStazione } from './previsione.ts';
import { analisiOraria, pioggiaAlCampo } from './analisi.ts';
import { attesa, ORE_CONFRONTO, prepara, quote, tara } from './pesatura.ts';
import { avvallato } from './terreno.ts';
import { distanzaKm } from './sole.ts';
import { CLASSI, conArticolo, conPreposizione, elenco, etichetta, FASI, FONTI, soglie, SPECIE, VERIFICA_FONTI } from './catalogo.ts';
import { oraTiepida, valutaGelo, type EsitoGelo } from './gelo.ts';
import { bilancio, et0Fra, ultimaAcqua, ultimaLettura, type PioggiaLocale, type StatoAcqua } from './acqua.ts';
import { dalleAlle, dataBreve, dataISO, daData, GIORNO, hhmm, nomeGiorno, ORA, parti, piuGiorni, quando, quartoPrima } from './tempo.ts';
import { sole } from './sole.ts';
import { MODELLI, valore } from './fonti/openmeteo.ts';
import { arrotonda } from './statistica.ts';

export const chiavePunto = (lat: number, lon: number) => `${lat.toFixed(2)},${lon.toFixed(2)}`;
export interface DatiPiano {
  ora: number; imp: Impostazioni; zone: Zona[]; gruppi: Gruppo[]; eventi: Evento[];
  /** Serie per punto. La chiave è chiavePunto(lat, lon); «*» vale per tutte le zone. */
  serie: Record<string, SerieModello[]>;
  stazioni: Stazione[]; osservazioni: Osservazione[];
  /** Pioggia misurata da un pluviometro valido della zona. Assente = nessuna misura, non zero. */
  pioggiaZona?: Record<string, PioggiaLocale[]>;
  /** Umidità del terreno da sonda calibrata: 0 asciutto, 1 umido, 2 bagnato. */
  terrenoZona?: Record<string, { valore: 0 | 1 | 2; t: number; nome: string }>;
  correzioni?: Correzione[];
  /** Giorni da riepilogare. Il servizio programmato ne usa pochi per restare nei limiti di calcolo gratuiti. */
  orizzonte?: number;
  /** Pesi delle previsioni già misurati sul telefono: il servizio li riusa invece di ricalcolarli. */
  taratura?: Taratura | null;
}
export interface VoceRischio { tipo: 'gelo' | 'freddo' | 'caldo' | 'vento' | 'pioggia' | 'neve' | 'temporale'; livello: Livello; gravita: number; testo: string; intervento: string }
export interface GiornoPiano { data: string; giorno: GiornoPrev; notte: Notte; dettaglio: 'orario' | 'preparazione' | 'tendenza'; attendibilita: Attendibilita; zone: { zonaId: string; zona: string; voci: VoceRischio[] }[] }
export interface Piano {
  calcolato: number; alba: number; tramonto: number; albaDomani: number;
  qualita: { livello: 'buona' | 'parziale' | 'vecchia' | 'insufficiente'; testo: string; etaOre: number | null; modelli: string[]; stazioniUsate: number };
  azioni: Azione[]; notti: Notte[]; giorni: GiornoPiano[]; avvisi: { tipo: 'sicurezza' | 'dati' | 'info'; testo: string }[];
  schede: SchedaStazione[]; ritocco: Ritocco | null; campo: AlCampo | null; quota: number | null; taratura: Taratura | null;
  /** Serie già pesate, portate alla quota del campo e agganciate alle misure: sono quelle da mostrare. */
  serie: Record<string, SerieModello[]>; pioggia: { t: number; mm: number }[]; pluviometri: string[]; acqua: Record<string, StatoAcqua>; rischioIgnoto: boolean;
}

const gradi = (v: number) => { const s = arrotonda(v, 1).toFixed(1).replace('.', ',').replace(',0', '').replace('-', '−'); return (s === '−0' ? '0' : s) + '\u00a0°C'; };
const mm = (v: number) => arrotonda(v, 1).toString().replace('.', ',') + '\u00a0mm';
export { gradi, mm };
const PESO: Record<Livello, number> = { ignoto: 0, nessuno: 0, possibile: 1, probabile: 2 };
const peggiore = (a: Attendibilita, b: Attendibilita): Attendibilita => { const o: Attendibilita[] = ['alta', 'media', 'bassa', 'insufficiente']; return o[Math.max(o.indexOf(a), o.indexOf(b))]!; };
const fonte = (k: string) => { const f = FONTI[k]!; return { nome: f.nome, ...(f.url ? { url: f.url } : {}) }; };
const maiuscola = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function calcolaPiano(d: DatiPiano): Piano {
  const { ora, imp } = d, L = imp.luogo;
  // Dove non hai risposto, la forma del terreno viene dal modello altimetrico. La tua risposta vale sempre di più.
  const T = L.terreno, zone = d.zone.filter((z) => !z.eliminato).map((z) => (T && z.tipo !== 'vasi' && distanzaKm(z.lat, z.lon, T.lat, T.lon) < 0.3 ? { ...z, avvallamento: z.avvallamento === 'ns' && avvallato(T.forma) ? 'si' as const : z.avvallamento, giacitura: z.giacitura === 'ns' ? (T.forma === 'pendio' ? 'pendio' as const : 'pianura' as const) : z.giacitura } : z)), gruppi = d.gruppi.filter((g) => !g.eliminato && !g.archiviato);
  const eventi = d.eventi.filter((e) => !e.annullato);
  const grezze = d.serie['*'] ?? [], q = quadroStazioni(d.stazioni, d.osservazioni, pesate(grezze, d.taratura ?? null, ora), L.lat, L.lon, L.quota, ora);
  const passate = q.quota == null ? new Map<number, number>() : analisiOraria(d.stazioni, d.osservazioni, L.lat, L.lon, q.quota, ora - (ORE_CONFRONTO + 1) * ORA, ora);
  const misurata = tara(grezze, passate, ora, q.quota), taratura = misurata.ore < 24 && d.taratura && ora - d.taratura.il < 10 * GIORNO ? d.taratura : misurata;
  const m0 = attesa(grezze, taratura, q.quota, ora); if (q.campo && q.ritocco && m0 != null) q.ritocco = { ...q.ritocco, scarto: q.campo.temp - m0, dettaglio: q.ritocco.dettaglio.map((x) => ({ ...x, modello: arrotonda(m0, 1) })) };
  const acquaVicina = pioggiaAlCampo(d.stazioni, d.osservazioni, L.lat, L.lon);
  const serie: Record<string, SerieModello[]> = {}; for (const [k, s] of Object.entries(d.serie)) {
    if (k === '*') { serie[k] = prepara(s, taratura, { quota: q.quota, adesso: q.campo, passate, pioggia: acquaVicina.ore }, ora); continue; }
    // Una zona lontana dal punto principale ha le sue stazioni e la sua quota.
    const z = zone.find((x) => chiavePunto(x.lat, x.lon) === k); if (!z) continue; const y = quadroStazioni(d.stazioni, d.osservazioni, s, z.lat, z.lon, z.quota, ora);
    serie[k] = prepara(s, taratura, { quota: y.quota, adesso: y.campo, passate: new Map(), pioggia: [] }, ora);
  }
  const seriePer = (lat: number, lon: number) => serie[chiavePunto(lat, lon)] ?? serie['*'] ?? [];
  const serieBase = seriePer(L.lat, L.lon), oggi = dataISO(ora), domani = piuGiorni(oggi, 1);
  const s0 = sole(L.lat, L.lon, oggi), s1 = sole(L.lat, L.lon, domani);
  const eta = etaDati(serieBase, ora);
  // Prima dell’alba la notte in corso è ancora quella di ieri sera.
  const seraOggi = ora < s0.alba + ORA ? piuGiorni(oggi, -1) : oggi;
  const correzione = (zonaId: string | null, per: 'notte' | 'giorno') => d.correzioni?.find((c) => c.applicata && c.periodo === per && (c.zonaId === zonaId) && (c.localeVerificata || imp.correzioneDaStazione)) ?? null;
  const cacheN = new Map<string, Notte>();
  const nottePer = (z: Zona | null, sera: string): Notte => {
    const lat = z?.lat ?? L.lat, lon = z?.lon ?? L.lon, k = `${chiavePunto(lat, lon)}|${sera}|${z?.id ?? ''}`; let n = cacheN.get(k);
    if (!n) { n = notte(seriePer(lat, lon), lat, lon, sera, ora, sera === seraOggi ? q.ritocco : null, correzione(z?.id ?? null, 'notte')); cacheN.set(k, n); }
    return n;
  };
  const cacheG = new Map<string, GiornoPrev>();
  const giornoPer = (z: Zona | null, data: string): GiornoPrev => {
    const lat = z?.lat ?? L.lat, lon = z?.lon ?? L.lon, k = `${chiavePunto(lat, lon)}|${data}|${z?.id ?? ''}`; let g = cacheG.get(k);
    if (!g) { g = giorno(seriePer(lat, lon), data, correzione(z?.id ?? null, 'giorno')); cacheG.set(k, g); }
    return g;
  };
  const azioni: Azione[] = [], avvisi: Piano['avvisi'] = [], acqua: Record<string, StatoAcqua> = {};
  const fattoPer = (id: string) => eventi.filter((e) => e.azioneId === id && (e.tipo === 'fatto' || e.tipo === 'rimandato')).sort((a, b) => b.t - a.t)[0];

  // ——— Temporali e vento forte da qui a domattina: prima la sicurezza di chi esce ———
  const prossime = giornoPer(null, oggi).ore.concat(giornoPer(null, domani).ore).filter((o) => o.t >= ora - ORA && o.t <= ora + 24 * ORA);
  const temporali = prossime.filter((o) => o.temporali.length >= 1);
  const sicurezza = (entro: number): string | undefined => {
    const t = temporali.filter((o) => o.t <= entro + ORA), v = prossime.filter((o) => o.t <= entro + ORA && (o.raffica ?? 0) >= 60);
    if (t.length) return `Possibili temporali ${dalleAlle(t[0]!.t, t[t.length - 1]!.t)}: esci solo se il cielo è tranquillo. Durante il temporale resta al chiuso.`;
    if (v.length) return `Raffiche forti ${dalleAlle(v[0]!.t, v[v.length - 1]!.t)}: non lavorare vicino ad alberi, scale e coperture.`;
    return undefined;
  };
  if (temporali.length) {
    const m = [...new Set(temporali.flatMap((o) => o.temporali))], gr = [...new Set(temporali.flatMap((o) => o.grandine))];
    avvisi.push({ tipo: 'sicurezza', testo: `Possibili temporali ${quando(temporali[0]!.t, ora).split(' alle ')[0]} ${dalleAlle(temporali[0]!.t, temporali[temporali.length - 1]!.t)} secondo ${nomiModelli(m)}. Non uscire durante il temporale.${gr.length ? ` ${nomiModelli(gr)} segnala anche possibile grandine.` : ''}` });
  }

  const aggiungi = (a: Omit<Azione, 'stato' | 'sicurezza'>) => {
    const e = fattoPer(a.id); let stato: Azione['stato'] = 'aperta', rimandataA: number | undefined, titolo = a.titolo, dettaglio = a.dettaglio;
    if (e?.tipo === 'fatto') {
      const f = e.firma, freddo = /^(gelo|freddo)/.test(a.evento);
      const peggio = f && (a.gravita > f.gravita && a.gravita >= 2 || (f.riferimento != null && a.riferimento != null && (freddo ? a.riferimento <= f.riferimento - 2 : a.riferimento >= f.riferimento + 3)));
      if (peggio) { titolo = freddo ? `Rinforza la protezione: ${elenco(a.gruppi.map((g) => g.nome))}` : a.titolo; dettaglio = `Le condizioni sono peggiorate da quando hai segnato «Fatto». ${a.dettaglio}`; }
      else stato = 'fatta';
    } else if (e?.tipo === 'rimandato' && e.fino) { rimandataA = e.fino; if (ora < e.fino) stato = 'rimandata'; }
    const sic = stato === 'aperta' && a.momento !== 'prossimi' ? sicurezza(a.entro) : undefined;
    azioni.push({ ...a, titolo, dettaglio, stato, ...(rimandataA ? { rimandataA } : {}), ...(e ? { eventoStato: e.id } : {}), ...(sic ? { sicurezza: sic } : {}) });
  };
  const attNotte = (n: Notte) => attendibilita(n.nModelli, n.tmin ? n.tmin.max - n.tmin.min : null, n.anticipoOre, eta);
  const attGiorno = (g: GiornoPrev) => attendibilita(g.nModelli, g.tmax ? g.tmax.max - g.tmax.min : null, Math.max(0, ((g.oraMax ?? ora) - ora) / ORA), eta);
  const inAzione = (g: Gruppo) => ({ id: g.id, nome: etichetta(g), quantita: g.quantita });
  // Con tante fonti si mostrano le cinque che pesano di più in quella notte.
  const minimeModelli = (n: Notte): Dato[] => { const w = quote(serieBase, (n.inizio + n.fine) / 2 - (((n.inizio + n.fine) / 2) % ORA)), v = Object.entries(n.perModello).sort((a, b) => (w.get(b[0] as any) ?? 0) - (w.get(a[0] as any) ?? 0)); return v.slice(0, v.length > 6 ? 5 : 6).map(([m, x]) => ({ voce: `Minima ${MODELLI[m as keyof typeof MODELLI].nome}`, valore: gradi(x!), fonte: `${MODELLI[m as keyof typeof MODELLI].ente}, ${emissione(m)}${v.length > 6 ? `, pesa il ${Math.round((w.get(m as any) ?? 0) * 100)}%` : ''}` })); };
  const emissione = (m: string) => { const s = serieBase.find((x) => x.modello === m); return s?.emissione ? `corsa delle ${hhmm(s.emissione)} del ${dataBreve(s.emissione)}` : s ? `scaricato ${quando(s.scaricata, ora)}` : 'orario non noto'; };
  const sensib = (g: Gruppo): string => {
    const s = soglie(g), sp = g.specie ? SPECIE.get(g.specie) : undefined;
    return `${maiuscola(etichetta(g))} (${FASI[g.fase].toLowerCase()}${g.contenitore === 'vaso' ? ', in vaso' : ''}): ${s.gelo ? `gelo ${gradi(s.gelo.v)}, ${s.gelo.nota}` : 'nessuna soglia di gelo'}${sp ? `. Classe RHS ${sp.rhs} (${CLASSI[sp.rhs]!.map((x) => gradi(x)).join(' / ')})` : '. Specie non in catalogo: consiglio generico'}`;
  };
  const datiNotte = (n: Notte): Dato[] => [
    { voce: 'Minima prevista (aria a 2 m)', valore: n.tmin ? `${gradi(n.tmin.med)}, da ${gradi(n.tmin.min)} a ${gradi(n.tmin.max)}` : 'non disponibile', fonte: `media pesata di ${n.nModelli} previsioni` },
    ...minimeModelli(n),
    { voce: 'Cielo nelle ore più fredde', valore: n.nubi == null ? 'non disponibile' : `${Math.round(n.nubi)}% di nubi` },
    { voce: 'Vento medio', valore: n.vento == null ? 'non disponibile' : `${Math.round(n.vento)} km/h` },
    { voce: 'Punto di rugiada', valore: n.rugiada == null ? 'non disponibile' : gradi(n.rugiada) },
    ...(q.ritocco && n.sera === seraOggi ? [{ voce: 'Stazioni ora rispetto ai modelli', valore: `${q.ritocco.scarto > 0 ? '+' : ''}${arrotonda(q.ritocco.scarto, 1).toString().replace('.', ',').replace('-', '−')} °C`, fonte: `media pesata di ${q.ritocco.stazioni} stazioni MeteoHub${q.ritocco.dettaglio.length ? `, soprattutto ${elenco(q.ritocco.dettaglio.slice(0, 3).map((x) => x.nome))}` : ''}` }] : []),
  ];

  // ——— Gelo e freddo ———
  const TESTO_CIELO: Record<Notte['raggelamento'], string> = { favorevoli: 'cielo sereno e poco vento', parziali: 'cielo o vento solo in parte favorevoli al gelo al suolo', sfavorevoli: 'nubi o vento', ignote: 'cielo e vento non noti' };
  type VG = { g: Gruppo; e: EsitoGelo };
  const geloZona = (z: Zona, sera: string): { n: Notte; v: VG[] } => { const n = nottePer(z, sera); return { n, v: gruppi.filter((g) => g.zonaId === z.id).map((g) => ({ g, e: valutaGelo(g, z, n, imp) })) }; };
  const azioneProtezione = (z: Zona, g: Gruppo): TipoAzione => {
    if (g.contenitore === 'vaso' && g.vasoSpostabile !== 'no' && z.ricovero !== 'no') return 'sposta';
    if (z.copertura === 'serra' || z.copertura === 'tunnel') return 'chiudi';
    return g.contenitore === 'vaso' ? 'avvolgi' : 'copri';
  };
  const VERBO: Partial<Record<TipoAzione, string>> = { sposta: 'Sposta al riparo', copri: 'Copri', avvolgi: 'Avvolgi vaso e chioma:', chiudi: 'Chiudi serra o tunnel per', rinforza: 'Rinforza la copertura per' };
  let ignoti = 0, valutati = 0;
  for (const z of zone) {
    const { n, v } = geloZona(z, seraOggi);
    for (const x of v) { valutati++; if (x.e.livello === 'ignoto') ignoti++; }
    const perTipo = new Map<TipoAzione, VG[]>();
    // Passata l'ora più fredda, coprire non serve più: resta il controllo del mattino.
    const tardi = n.oraMinima != null && ora >= n.oraMinima - ORA / 2;
    for (const x of v) {
      if (PESO[x.e.livello] === 0 || tardi) continue;
      const t = azioneProtezione(z, x.g), id = `gelo:${z.id}:${seraOggi}:${t}`, p = x.g.protezione;
      let tipo = t;
      if (p.stato === 'riparato') { if (fattoPer(id)?.gruppi?.includes(x.g.id)) tipo = t; else continue; }
      else if (p.stato === 'coperto' && !fattoPer(id)?.gruppi?.includes(x.g.id)) { if (x.e.profondo && z.tnt !== 'pesante') tipo = 'rinforza'; else continue; }
      const a = perTipo.get(tipo) ?? []; a.push(x); perTipo.set(tipo, a);
    }
    for (const [tipo, xs] of perTipo) {
      const inizio = Math.min(...xs.map((x) => x.e.da ?? n.fine)), fine = Math.max(...xs.map((x) => x.e.a ?? n.fine)), grav = Math.max(...xs.map((x) => x.e.gravita)) as Azione['gravita'];
      const prob = xs.some((x) => x.e.livello === 'probabile'), gelo = xs.some((x) => x.e.tipo === 'gelo'), superf = xs.every((x) => x.e.soloSuperficie || x.e.tipo === 'freddo'), disc = xs.some((x) => x.e.discordi);
      const buio = quartoPrima(Math.min(n.inizio - 5 * 60000, inizio - ORA));
      const entro = ora < buio - 10 * 60000 ? buio : Math.max(ora + 30 * 60000, Math.min(inizio - 30 * 60000, ora + 2 * ORA));
      const rischio = !gelo ? `Notte fredda per queste piante ${dalleAlle(inizio, fine)}` : prob ? `Gelo probabile ${dalleAlle(inizio, fine)}` : superf ? `Possibile gelo al suolo ${dalleAlle(inizio, fine)}` : `Possibile gelo ${dalleAlle(inizio, fine)}`;
      const profondo = xs.some((x) => x.e.profondo), nomi = elenco(xs.map((x) => conArticolo(x.g)));
      const motivo = [
        n.tmin ? `Minima prevista ${gradi(n.tmin.med)} a 2 m, ${n.tmin.max - n.tmin.min < 0.3 ? 'modelli concordi' : `tra ${gradi(n.tmin.min)} e ${gradi(n.tmin.max)} secondo i modelli`}.` : '',
        superf && gelo ? `Con ${TESTO_CIELO[n.raggelamento]}${z.avvallamento === 'si' ? ' e la zona in avvallamento' : ''} foglie e terreno possono essere più freddi dell’aria. Il gelo non è certo.` : `Condizioni: ${TESTO_CIELO[n.raggelamento]}${z.avvallamento === 'si' ? ', zona in avvallamento' : ''}.`,
        disc ? 'I modelli non concordano sulla soglia: conviene essere prudenti.' : '', n.notaPrudente ?? '',
        profondo && (tipo === 'copri' || tipo === 'rinforza') ? 'Un telo leggero può non bastare: usa due strati, un telo pesante o un ricovero.' : '',
        tipo === 'copri' && (z.tnt === 'no') ? 'Non hai segnato teli in questa zona: vanno bene anche lenzuola asciutte sollevate dalle foglie.' : '',
        tipo === 'copri' || tipo === 'avvolgi' ? 'Telo traspirante, fissato ai bordi prima del buio.' : '',
      ].filter(Boolean).join(' ');
      const fk = new Set(['fao_rugiada', ...xs.map((x) => (x.e.tipo === 'freddo' ? x.e.soglie.freddo : x.e.soglie.gelo)?.fonte ?? 'app'), ...(profondo || tipo === 'copri' ? ['fao_teli', 'rhs_teli'] : []), ...(tipo === 'sposta' || tipo === 'avvolgi' ? ['rhs_vasi'] : [])]);
      aggiungi({
        id: `gelo:${z.id}:${seraOggi}:${tipo}`, tipo, evento: `${gelo ? 'gelo' : 'freddo'}:${seraOggi}`, momento: 'sera',
        titolo: `${VERBO[tipo]} ${nomi}`, dettaglio: rischio, zonaId: z.id, zona: z.nome, gruppi: xs.map((x) => inAzione(x.g)),
        da: null, entro, gravita: grav, attendibilita: disc ? peggiore(attNotte(n), 'media') : attNotte(n), motivo, riferimento: n.tminPrudente, prossimoControllo: n.fine,
        perche: {
          regola: `Avviso quando la minima più bassa credibile scende sotto la soglia della pianta più una fascia di attenzione di ${gradi(Math.max(...xs.map((x) => x.e.margine)))} (${TESTO_CIELO[n.raggelamento]}${z.avvallamento === 'si' ? ', avvallamento' : ''}). ${xs.some((x) => x.e.rustica) ? 'Per le piante rustiche la fascia si applica alla minima più probabile. ' : ''}La fascia è un criterio prudenziale dell’app, modificabile, non uno scarto misurato.`,
          dati: datiNotte(n), sensibilita: xs.map((x) => sensib(x.g)), fonti: [...fk].map(fonte),
          cambia: `Nubi o vento nella notte riducono il rischio al suolo. Una sonda all’altezza delle piante direbbe quanto è più fredda la zona «${z.nome}» rispetto ai modelli.`,
        },
      });
    }

    // ——— Mattino: aprire, scoprire o aspettare ———
    const giaVisti = new Set<string>();
    for (const mattina of new Set(parti(ora).ora < 14 && ora >= s0.alba - 3 * ORA ? [oggi, piuGiorni(seraOggi, 1)] : [piuGiorni(seraOggi, 1)])) {
      const sm = sole(z.lat, z.lon, mattina), protetti = gruppi.filter((g) => g.zonaId === z.id && !giaVisti.has(g.id) && g.protezione.stato === 'coperto' && (g.protezione.dal ?? 0) < sm.alba); if (!protetti.length) continue; for (const g of protetti) giaVisti.add(g.id);
      const gm = giornoPer(z, mattina), prossima = geloZona(z, mattina), perEsito = new Map<string, { g: Gruppo; t: number }[]>();
      for (const g of protetti) {
        const s = soglie(g).gelo?.v ?? 0, t = oraTiepida(gm.ore, s, Math.max(sm.alba + 0.5 * ORA, 0), sm.alba + 5 * ORA), tardi = oraTiepida(gm.ore, s, sm.alba, sm.tramonto - 2 * ORA);
        const ancora = PESO[prossima.v.find((x) => x.g.id === g.id)?.e.livello ?? 'nessuno'] > 0;
        const k = t != null ? (ancora ? 'arieggia' : 'scopri') : 'lascia', quandoT = t ?? tardi ?? sole(z.lat, z.lon, piuGiorni(mattina, 1)).alba + ORA;
        const a = perEsito.get(k) ?? []; a.push({ g, t: quandoT }); perEsito.set(k, a);
      }
      for (const [k, xs] of perEsito) {
        const t = Math.max(...xs.map((x) => x.t)), nomi = elenco(xs.map((x) => conArticolo(x.g))), dalle = Math.round(t / ORA) * ORA;
        const chiudi = quartoPrima(sm.tramonto - 10 * 60000), dtm = `${gm.tmax ? `Massima prevista ${gradi(gm.tmax.med)}. ` : ''}`;
        const testo = k === 'scopri' ? [`Scopri ${nomi}`, `Dalle ${hhmm(dalle)} l’aria torna mite`, `${dtm}La notte successiva non mostra rischi per queste piante: togli il telo e fallo asciugare.`]
          : k === 'arieggia' ? [`Arieggia ${nomi}`, `Apri dalle ${hhmm(dalle)}, richiudi entro le ${hhmm(chiudi)}`, `${dtm}Anche la prossima notte può essere fredda: apri di giorno per evitare condensa e calore, poi richiudi prima del buio.`]
          : [`Lascia coperti ${nomi}`, 'Fa ancora freddo: non scoprire', `${dtm}Nelle prime ore l’aria resta sotto il limite prudente. Il nuovo controllo è ${quando(t, ora)}.`];
        aggiungi({
          id: `mattino:${z.id}:${mattina}:${k}`, tipo: k as TipoAzione, evento: `mattino:${mattina}`, momento: mattina === oggi && ora >= sm.alba - ORA ? 'oggi' : 'domattina',
          titolo: testo[0]!, dettaglio: testo[1]!, zonaId: z.id, zona: z.nome, gruppi: xs.map((x) => inAzione(x.g)), da: k === 'lascia' ? null : dalle, entro: k === 'lascia' ? quartoPrima(sm.alba + 1.75 * ORA) : Math.min(dalle + 2 * ORA, sm.tramonto - ORA), gravita: 1,
          attendibilita: attGiorno(gm), motivo: testo[2]!, riferimento: gm.tmin?.min ?? null, prossimoControllo: k === 'arieggia' ? chiudi : t,
          perche: { regola: 'Si scopre solo quando la temperatura prevista supera di 3 °C la soglia della pianta (almeno 3 °C) e la notte dopo non è a rischio.', dati: [{ voce: 'Massima prevista', valore: gm.tmax ? `${gradi(gm.tmax.med)}, da ${gradi(gm.tmax.min)} a ${gradi(gm.tmax.max)}` : 'non disponibile' }, ...datiNotte(prossima.n).slice(0, 1).map((x) => ({ ...x, voce: 'Minima della notte dopo' }))], sensibilita: xs.map((x) => sensib(x.g)), fonti: [fonte('rhs_teli'), fonte('app')], cambia: 'Una mattina più calda o più nuvolosa del previsto sposta l’orario.' },
        });
      }
    }
    // Controllo del mattino per le piante a rischio non coperte
    const daVedere = v.filter((x) => x.e.gravita >= 2 && x.g.protezione.stato !== 'coperto' && !(perTipo.has('copri') && perTipo.get('copri')!.includes(x)));
    if (daVedere.length && ora < n.fine + 2 * ORA) aggiungi({
      id: `mattino:${z.id}:${piuGiorni(seraOggi, 1)}:controlla`, tipo: 'controlla_piante', evento: `mattino:${piuGiorni(seraOggi, 1)}`, momento: ora > n.fine - ORA ? 'oggi' : 'domattina', titolo: `Controlla ${elenco(daVedere.map((x) => conArticolo(x.g)))}`, dettaglio: `Verso le ${hhmm(quartoPrima(n.fine))}, dopo la notte fredda`,
      zonaId: z.id, zona: z.nome, gruppi: daVedere.map((x) => inAzione(x.g)), da: n.fine - ORA / 2, entro: n.fine + 2 * ORA, gravita: 1, attendibilita: attNotte(n), motivo: 'Guarda foglie e germogli. Se c’è brina lascia che si sciolga da sola, senza toccare le piante.', riferimento: null, prossimoControllo: null,
      perche: { regola: 'Dopo una notte a rischio l’app propone sempre un controllo al mattino.', dati: datiNotte(n).slice(0, 1), sensibilita: daVedere.map((x) => sensib(x.g)), fonti: [fonte('app')], cambia: 'Se la minima reale resta alta il controllo è solo una conferma.' },
    });
  }

  // ——— Caldo ———
  const calde = (z: Zona, soglia: number, data: string) => { let n = 0; for (let i = 0; i < 8; i++) { const g = giornoPer(z, piuGiorni(data, -i)); if (g.tmax && g.tmax.med >= soglia) n++; else break; } return n; };
  const OMBRA = new Set(['lattuga', 'ortensia', 'basilico', 'cavolo', 'fragola']);
  const gOggi = giornoPer(null, oggi), utileOggi = gOggi.oraMax != null && ora < gOggi.oraMax - 1.5 * ORA;
  const bersaglio = utileOggi && parti(ora).ora >= 5 ? oggi : domani;
  for (const z of zone) {
    const gz = giornoPer(z, bersaglio), qui = gruppi.filter((g) => g.zonaId === z.id); if (!gz.tmax) continue;
    const sb = sole(z.lat, z.lon, bersaglio), sera = bersaglio === domani, quandoG = sera ? 'domani' : 'oggi';
    const xs = qui.map((g) => ({ g, s: soglie(g).caldo })).filter((x) => {
      if (!x.s || x.g.protezione.stato === 'ombreggiato' && !fattoPer(`caldo:${z.id}:${bersaglio}`)?.gruppi?.includes(x.g.id)) return false;
      const giovane = x.g.fase === 'semenzaio' || x.g.fase === 'trapianto', seq = calde(z, x.s.giorno, bersaglio);
      if (gz.tmax!.max < x.s.giorno) return false;
      const serve = giovane || OMBRA.has(x.g.specie ?? '') || x.g.contenitore === 'vaso' || gz.tmax!.med >= x.s.giorno + 3;
      return serve && (seq >= 2 || gz.tmax!.med >= x.s.giorno + 3 || giovane || x.g.contenitore === 'vaso');
    });
    if (xs.length && z.reteOmbra !== 'no' || xs.some((x) => x.g.contenitore === 'vaso' && x.g.vasoSpostabile !== 'no')) {
      const seq = Math.max(...xs.map((x) => calde(z, x.s!.giorno, bersaglio))), prob = gz.tmax.med >= Math.min(...xs.map((x) => x.s!.giorno)), notteCalda = xs.find((x) => x.s!.notte != null && gz.tmin && gz.tmin.med >= x.s!.notte);
      const vasi = xs.every((x) => x.g.contenitore === 'vaso' && x.g.vasoSpostabile !== 'no');
      const picco = gz.oraMax ?? sb.alba + 8 * ORA, entro = sera ? quartoPrima(s0.tramonto > ora + ORA ? s0.tramonto - 10 * 60000 : sb.alba + 3 * ORA) : quartoPrima(Math.max(ora + 45 * 60000, picco - 3 * ORA));
      aggiungi({
        id: `caldo:${z.id}:${bersaglio}`, tipo: 'ombreggia', evento: `caldo:${bersaglio}`, momento: sera ? 'sera' : 'oggi',
        titolo: vasi ? `Sposta all’ombra ${elenco(xs.map((x) => conArticolo(x.g)))}` : `${sera ? 'Prepara la rete ombreggiante per' : 'Ombreggia'} ${elenco(xs.map((x) => conArticolo(x.g)))}`,
        dettaglio: `${maiuscola(quandoG)} caldo${gz.tmax.med >= 35 ? ' intenso' : ''}${seq >= 2 ? ` per il ${ordinale(seq)} giorno` : ''}, picco verso le ${hhmm(Math.round(picco / ORA) * ORA)}`,
        zonaId: z.id, zona: z.nome, gruppi: xs.map((x) => inAzione(x.g)), da: null, entro, gravita: gz.tmax.med >= 38 || (seq >= 3 && prob) ? 3 : prob ? 2 : 1, attendibilita: attGiorno(gz), riferimento: gz.tmax.med, prossimoControllo: sb.tramonto - ORA,
        motivo: `Massima prevista ${gradi(gz.tmax.med)}, tra ${gradi(gz.tmax.min)} e ${gradi(gz.tmax.max)}.${notteCalda ? ` Anche la notte resta calda (${gradi(gz.tmin!.med)}).` : ''} Usa una rete ventilata e sollevata: il telo antigelo trattiene calore.`,
        perche: { regola: 'Avviso quando la massima prevista raggiunge la soglia di stress della pianta, con più peso a giorni consecutivi, piante giovani e vasi.', dati: [{ voce: 'Massima prevista', valore: `${gradi(gz.tmax.med)}, da ${gradi(gz.tmax.min)} a ${gradi(gz.tmax.max)}`, fonte: `media pesata di ${gz.nModelli} previsioni` }, { voce: 'Giorni consecutivi sopra soglia', valore: String(seq) }, { voce: 'Radiazione massima', valore: gz.radMax == null ? 'non disponibile' : `${Math.round(gz.radMax)} W/m²` }], sensibilita: xs.map((x) => `${maiuscola(etichetta(x.g))} (${FASI[x.g.fase].toLowerCase()}): ${gradi(x.s!.giorno)}${x.s!.notte ? ` di giorno e ${gradi(x.s!.notte)} di notte` : ''}. ${x.s!.nota}`), fonti: [...new Set(xs.map((x) => x.s!.fonte))].map(fonte), cambia: 'Nubi, vento fresco o un terreno ben umido riducono lo stress.' },
      });
    }
    // Serre, tunnel e teli che trattengono calore
    const chiusa = z.copertura === 'serra' || z.copertura === 'tunnel', recente = eventi.some((e) => e.tipo === 'fatto' && e.azioneId?.startsWith(`apri:${z.id}:`) && e.azioneId !== `apri:${z.id}:${bersaglio}` && ora - e.t < 4 * GIORNO);
    const telati = qui.filter((g) => g.protezione.stato === 'coperto');
    if (gz.tmax.med >= 25 && ((chiusa && qui.length && !recente) || telati.length)) aggiungi({
      id: `apri:${z.id}:${bersaglio}`, tipo: chiusa ? 'apri' : 'togli_telo', evento: `apri:${bersaglio}`, momento: sera ? 'domattina' : 'oggi', titolo: chiusa ? `Apri ${z.copertura === 'serra' ? 'la serra' : 'il tunnel'}: ${z.nome}` : `Togli il telo ${elenco(telati.map((g) => conPreposizione('da', g)))}`,
      dettaglio: `Entro le ${hhmm(quartoPrima(Math.max(ora + 30 * 60000, sb.alba + 3 * ORA)))}, prima che il sole scaldi`, zonaId: z.id, zona: z.nome, gruppi: (chiusa ? qui : telati).map(inAzione), da: sb.alba, entro: quartoPrima(Math.max(ora + 30 * 60000, sb.alba + 3 * ORA)), gravita: gz.tmax.med >= 30 ? 2 : 1, attendibilita: attGiorno(gz), riferimento: gz.tmax.med, prossimoControllo: sb.tramonto - ORA,
      motivo: `Massima prevista ${gradi(gz.tmax.med)}: sotto plastica o telo la temperatura sale molto di più.`,
      perche: { regola: 'Con massima prevista di almeno 25 °C le coperture vanno aperte al mattino. Il valore è un criterio dell’app.', dati: [{ voce: 'Massima prevista', valore: gradi(gz.tmax.med) }], sensibilita: [], fonti: [fonte('rhs_teli'), fonte('app')], cambia: 'Con cielo coperto il riscaldamento è minore.' },
    });
  }

  // ——— Acqua ———
  const vicina: PioggiaLocale[] | null = acquaVicina.ore.length ? acquaVicina.ore.map((p) => ({ da: p.t - ORA, a: p.t, mm: p.mm })) : null;
  const gDom = giornoPer(null, domani), seiCaldo = (g: GiornoPrev) => (g.tmax?.med ?? -99) >= imp.soglieGenerali.vasoCaldo;
  const mattinaAcqua = ora < s0.alba + 3 * ORA ? oggi : domani, sAcqua = mattinaAcqua === oggi ? s0 : s1, momentoAcqua = mattinaAcqua === oggi ? 'oggi' as const : 'domattina' as const;
  const pioggiaFra = (z: Zona) => { const g1 = giornoPer(z, mattinaAcqua); return g1.pioggia ? { med: g1.pioggia.med, prob: g1.prob, max: g1.pioggia.max } : null; };
  for (const z of zone) {
    const terra = gruppi.filter((g) => g.zonaId === z.id && g.contenitore === 'terra'), vasi = gruppi.filter((g) => g.zonaId === z.id && g.contenitore === 'vaso');
    const serie = seriePer(z.lat, z.lon), locale = d.pioggiaZona?.[z.id] ?? null, sonda = d.terrenoZona?.[z.id], evZ: Evento[] = sonda ? [...eventi, { id: 'sonda', t: sonda.t, tipo: 'terreno', zonaId: z.id, valore: sonda.valore, aggiornato: sonda.t }] : eventi;
    const daIrrigare: { g: Gruppo; a: StatoAcqua }[] = [], daControllare: Gruppo[] = [], umidi: Gruppo[] = [];
    for (const g of terra) {
      const a = bilancio(g, z, evZ, serie, locale, vicina, ora); acqua[g.id] = a;
      const let1 = ultimaLettura(g, evZ), irr = ultimaAcqua(g, evZ), base = Math.max(let1 && let1.valore > 0 ? let1.t : 0, irr ?? 0);
      if (let1 && let1.valore > 0 && ora - let1.t < 30 * ORA) { umidi.push(g); continue; }
      if (a.modo === 'numerico' && a.deficit) { if (a.deficit.min >= a.raw!) daIrrigare.push({ g, a }); else if (a.deficit.max >= a.raw!) daControllare.push(g); continue; }
      const e0 = giornoPer(z, oggi).et0; if (e0 == null || (e0 < 2 && !(let1?.valore === 0))) continue; // stagione fredda: consumi minimi
      if (let1?.valore === 0 && (irr ?? 0) < let1.t) { daIrrigare.push({ g, a }); continue; }
      const cons = base && ora - base < 7 * GIORNO ? et0Fra(serie, base, ora) : null;
      if (cons == null || cons >= 15) daControllare.push(g);
    }
    const caldo = seiCaldo(giornoPer(z, oggi)) || seiCaldo(gDom), pf = pioggiaFra(z), dettPioggia: Dato[] = pf ? [{ voce: `Scenario di pioggia (${mattinaAcqua === oggi ? 'oggi' : 'domani'})`, valore: `${mm(pf.med)}, fino a ${mm(pf.max)}${pf.prob != null ? `, probabilità ${Math.round(pf.prob)}% (insieme ECMWF)` : ''}`, fonte: 'previsione, non entra nel bilancio' }] : [];
    const fontiAcqua = [fonte('fao_kc'), fonte('fao_acqua'), fonte('fao_suoli')], entroM = quartoPrima(sAcqua.alba + 2.5 * ORA);
    if (daIrrigare.length) {
      const num = daIrrigare.filter((x) => x.a.litri != null), asciutto = daIrrigare.some((x) => x.a.modo !== 'numerico'), tot = num.reduce((s, x) => s + x.a.litri!, 0), lordi = num.length && num.every((x) => x.a.lordi != null) ? num.reduce((s, x) => s + x.a.lordi!, 0) : null, minuti = num.length && num.every((x) => x.a.minuti != null) ? num.reduce((s, x) => s + x.a.minuti!, 0) : null;
      const maxD = Math.max(0, ...daIrrigare.map((x) => x.a.deficit?.max ?? 0)), aspetta = !!pf && z.riparoPioggia !== 'si' && z.copertura !== 'serra' && z.copertura !== 'tunnel' && pf.med >= maxD && pf.med >= 3 && (pf.prob ?? 0) >= 60;
      const acquaTesto = num.length === daIrrigare.length && tot > 0 ? `circa ${Math.round(tot)} litri netti${lordi != null ? `, ${Math.round(lordi)} dall’impianto` : ''}${minuti != null ? `, ${Math.round(minuti)} minuti` : ''}` : 'bagna lentamente al piede e ricontrolla dopo un’ora';
      aggiungi({
        id: `acqua:${z.id}:${mattinaAcqua}:${aspetta ? 'aspetta' : 'irriga'}`, tipo: aspetta ? 'aspetta_acqua' : 'irriga', evento: `acqua:${mattinaAcqua}`, momento: momentoAcqua,
        titolo: aspetta ? `Aspetta a irrigare ${elenco(daIrrigare.map((x) => conArticolo(x.g)))}` : `Irriga ${elenco(daIrrigare.map((x) => conArticolo(x.g)))}`, dettaglio: aspetta ? `Possibile pioggia (${mm(pf!.med)}): ricontrolla il terreno ${quando(entroM, ora)}` : maiuscola(acquaTesto),
        zonaId: z.id, zona: z.nome, gruppi: daIrrigare.map((x) => inAzione(x.g)), da: sAcqua.alba, entro: entroM, gravita: caldo ? 2 : 1, attendibilita: asciutto ? 'media' : locale ? 'alta' : 'media', riferimento: maxD, prossimoControllo: entroM + GIORNO,
        motivo: aspetta ? 'La pioggia prevista potrebbe bastare. Non è ancora caduta: se non arriva, l’irrigazione resta da fare.' : asciutto ? 'Hai segnato il terreno asciutto.' : `Deficit stimato ${mm(maxD)}, oltre la riserva facile (${mm(Math.min(...daIrrigare.map((x) => x.a.raw!)))}).`,
        perche: { regola: 'Bilancio FAO-56: ETc = ET₀ × Kc, meno pioggia efficace e irrigazione, entro la riserva del suolo. Si irriga quando il deficit supera la riserva facilmente utilizzabile.', dati: [...daIrrigare.flatMap((x) => (x.a.deficit ? [{ voce: `Deficit ${etichetta(x.g)}`, valore: x.a.deficit.min === x.a.deficit.max ? mm(x.a.deficit.max) : `da ${mm(x.a.deficit.min)} a ${mm(x.a.deficit.max)}`, fonte: `Kc ${String(x.a.kc).replace('.', ',')}, ET₀ ${mm(x.a.et0!)}, riserva facile ${mm(x.a.raw!)}` }] : [{ voce: etichetta(x.g), valore: 'terreno segnato asciutto' }])), ...dettPioggia], sensibilita: daIrrigare.flatMap((x) => [...x.a.note, ...x.a.mancano]), fonti: fontiAcqua, cambia: 'Un pluviometro nella zona toglie l’incertezza sulla pioggia. Suolo, superficie e portata permettono litri e minuti.' },
      });
    }
    if (daControllare.length) aggiungi({
      id: `terreno:${z.id}:${mattinaAcqua}`, tipo: 'controlla_terreno', evento: `acqua:${mattinaAcqua}`, momento: momentoAcqua, titolo: `Controlla il terreno: ${z.nome}`, dettaglio: `A 5–10 cm vicino alle radici ${elenco(daControllare.map((g) => conPreposizione('di', g)))}`,
      zonaId: z.id, zona: z.nome, gruppi: daControllare.map(inAzione), da: sAcqua.alba, entro: entroM, gravita: caldo ? 2 : 1, attendibilita: 'media', riferimento: null, prossimoControllo: entroM + GIORNO,
      motivo: 'Se è asciutto irriga al piede, se è umido aspetta. Segna l’esito: l’app riparte da lì.',
      perche: { regola: 'Senza dati sufficienti l’app non inventa litri: propone un controllo e un’azione che dipende dall’esito.', dati: [...daControllare.flatMap((g) => (acqua[g.id]?.deficit ? [{ voce: `Deficit ${etichetta(g)}`, valore: `da ${mm(acqua[g.id]!.deficit!.min)} a ${mm(acqua[g.id]!.deficit!.max)}` }] : [])), ...dettPioggia], sensibilita: [...new Set(daControllare.flatMap((g) => [...(acqua[g.id]?.mancano ?? []), ...(acqua[g.id]?.note ?? [])]))], fonti: fontiAcqua, cambia: 'La pioggia prevista non annulla il controllo: conta quella davvero caduta.' },
    });
    if (umidi.length && caldo && giornoPer(z, mattinaAcqua).tmax && ora - Math.max(...umidi.map((g) => ultimaLettura(g, evZ)!.t)) > 3 * ORA) aggiungi({
      id: `terreno:${z.id}:${mattinaAcqua}:umido`, tipo: 'controlla_terreno', evento: `acqua:${mattinaAcqua}`, momento: momentoAcqua, titolo: `Ricontrolla il terreno: ${z.nome}`, dettaglio: `Alle 7, prima di decidere se irrigare`, zonaId: z.id, zona: z.nome, gruppi: umidi.map(inAzione), da: sAcqua.alba, entro: entroM, gravita: 1, attendibilita: 'media', riferimento: null, prossimoControllo: entroM + GIORNO,
      motivo: 'Il terreno risulta ancora umido: con il caldo può bastare l’ombra. Non irrigare a prescindere.', perche: { regola: 'Un terreno già umido non va bagnato solo perché fa caldo.', dati: dettPioggia, sensibilita: [], fonti: [fonte('fao_acqua')], cambia: 'Se al mattino è asciutto a 5–10 cm, irriga.' },
    });
    // Vasi: mai il bilancio di campo
    const secchi = vasi.filter((g) => { const l = ultimaLettura(g, evZ); return l?.valore === 0 && (ultimaAcqua(g, evZ) ?? 0) < l.t && ora - l.t < 3 * GIORNO; });
    if (secchi.length) aggiungi({
      id: `vasi:${z.id}:${oggi}:bagna`, tipo: 'irriga', evento: `vasi:${oggi}`, momento: ora < s0.tramonto - ORA ? 'sera' : 'domattina', titolo: `Bagna ${elenco(secchi.map((g) => conArticolo(g)))}`, dettaglio: 'Substrato asciutto: acqua lenta finché esce dal fondo', zonaId: z.id, zona: z.nome, gruppi: secchi.map(inAzione), da: null, entro: ora < s0.tramonto - ORA ? quartoPrima(s0.tramonto) : entroM, gravita: caldo ? 3 : 2, attendibilita: 'alta', riferimento: null, prossimoControllo: ora + 20 * ORA,
      motivo: 'Hai segnato il substrato asciutto. Con il caldo i vasi si svuotano in fretta. Svuota poi il sottovaso.', perche: { regola: 'I vasi si regolano sul controllo del substrato, non sul bilancio di campo.', dati: [{ voce: 'Ultimo controllo', valore: 'asciutto' }], sensibilita: [], fonti: [fonte('rhs_vasi')], cambia: 'Dopo «Ho irrigato» il piano si aggiorna.' },
    });
    const incerti = vasi.filter((g) => !secchi.includes(g)).filter((g) => { const l = ultimaLettura(g, evZ), b = Math.max(l && l.valore > 0 ? l.t : 0, ultimaAcqua(g, evZ) ?? 0), c = b ? et0Fra(serie, b, ora) : null; return caldo ? ora - b > 20 * ORA : ((gDom.et0 ?? 0) >= 2 && (c == null || c >= 6)); });
    if (incerti.length) aggiungi({
      id: `vasi:${z.id}:${mattinaAcqua}:controlla`, tipo: 'controlla_vasi', evento: `vasi:${mattinaAcqua}`, momento: momentoAcqua, titolo: `Controlla ${incerti.length === 1 ? 'il vaso' : 'i vasi'}: ${elenco(incerti.map((g) => etichetta(g)))}`, dettaglio: (gDom.tmax?.med ?? 0) >= 32 ? 'Due volte al giorno con questo caldo' : 'Un dito nel substrato, vicino alle radici', zonaId: z.id, zona: z.nome, gruppi: incerti.map(inAzione), da: sAcqua.alba, entro: entroM, gravita: caldo ? 2 : 1, attendibilita: 'media', riferimento: null, prossimoControllo: ora + GIORNO,
      motivo: 'Se è asciutto bagna finché l’acqua esce dal fondo. Se è umido aspetta.', perche: { regola: 'Nei periodi caldi o ventosi i vasi vanno controllati ogni giorno, due volte con molto caldo.', dati: [{ voce: 'Massima prevista', valore: gDom.tmax ? gradi(gDom.tmax.med) : 'non disponibile' }], sensibilita: [], fonti: [fonte('rhs_vasi')], cambia: 'Vasi grandi, ombra e pacciamatura allungano i tempi.' },
    });
  }

  // ——— Vento, pioggia forte, neve ———
  const fin = giornoPer(null, oggi).ore.concat(giornoPer(null, domani).ore, giornoPer(null, piuGiorni(domani, 1)).ore.slice(0, 7)).filter((o) => o.t >= ora && o.t <= ora + 36 * ORA);
  const entroPrima = (inizio: number) => { const l = Math.min(inizio - ORA, ora < s0.tramonto ? Math.max(s0.tramonto - 10 * 60000, 0) : inizio - ORA); return quartoPrima(Math.max(ora + 30 * 60000, l)); };
  for (const z of zone) {
    const qui = gruppi.filter((g) => g.zonaId === z.id); if (!qui.length) continue;
    const giovani = qui.some((g) => g.fase === 'trapianto' || g.fase === 'semenzaio'), extra = z.riparoVento === 'si' ? 15 : 0, sg = (giovani ? imp.soglieGenerali.rafficaTrapianti : imp.soglieGenerali.raffica) + extra;
    const v = fin.filter((o) => (o.rafficaMax ?? 0) >= sg);
    if (v.length && z.copertura !== 'serra') {
      const prob = v.filter((o) => (o.raffica ?? 0) >= sg), max = Math.max(...v.map((o) => o.rafficaMax!)), g0 = dataISO(v[0]!.t), coperti = qui.some((g) => g.protezione.stato === 'coperto' || g.protezione.stato === 'ombreggiato');
      aggiungi({ id: `vento:${z.id}:${g0}`, tipo: 'fissa', evento: `vento:${g0}`, momento: dataISO(entroPrima(v[0]!.t)) === oggi ? 'sera' : 'domattina', titolo: `Fissa ${[coperti ? 'teli e reti' : '', z.tipo === 'vasi' ? 'i vasi' : 'i tutori'].filter(Boolean).join(' e ')}: ${z.nome}`, dettaglio: `Raffiche ${prob.length ? 'probabili' : 'possibili'} fino a ${Math.round(max)} km/h ${quando(v[0]!.t, ora).split(' alle ')[0]} ${dalleAlle(v[0]!.t, v[v.length - 1]!.t)}`, zonaId: z.id, zona: z.nome, gruppi: qui.map(inAzione), da: null, entro: entroPrima(v[0]!.t), gravita: max >= 75 && prob.length ? 3 : prob.length ? 2 : 1, attendibilita: attGiorno(giornoPer(z, g0)), riferimento: max, prossimoControllo: v[v.length - 1]!.t + 2 * ORA,
        motivo: `${giovani ? 'Ci sono piante giovani. ' : ''}${z.riparoVento === 'si' ? 'La zona è riparata: la soglia è più alta. ' : ''}Lega i rami lunghi e zavorra i bordi dei teli.`, perche: { regola: `Avviso con raffiche previste oltre ${sg} km/h. È un criterio generale dell’app (scala Beaufort), non una soglia di specie.`, dati: [{ voce: 'Raffica massima', valore: `${Math.round(max)} km/h`, fonte: 'fonti più ventose' }, { voce: 'Raffica più probabile', valore: `${Math.round(Math.max(...v.map((o) => o.raffica ?? 0)))} km/h` }], sensibilita: [...new Set(qui.map((g) => (g.specie ? SPECIE.get(g.specie)?.vento : undefined)).filter((x): x is string => !!x))], fonti: [fonte('app')], cambia: 'Muri e siepi possono riparare o creare vortici: osserva la tua zona.' } });
    }
    for (const data of [oggi, domani]) {
      const g = giornoPer(z, data); if (!g.pioggia || z.copertura === 'serra' || z.copertura === 'tunnel') continue;
      const piove = g.ore.filter((o) => (o.pioggia?.med ?? 0) >= 0.5 && o.t >= ora); if (!piove.length) continue;
      if (g.pioggia.max >= imp.soglieGenerali.pioggia24 || (g.pioggiaOraMax ?? 0) >= imp.soglieGenerali.pioggiaOra) {
        const lento = z.drenaggio === 'lento' || z.avvallamento === 'si', vs = qui.some((x) => x.contenitore === 'vaso'), prob = g.pioggia.med >= imp.soglieGenerali.pioggia24;
        if (!lento && !vs && !prob) continue;
        aggiungi({ id: `pioggia:${z.id}:${data}`, tipo: 'drenaggio', evento: `pioggia:${data}`, momento: dataISO(entroPrima(piove[0]!.t)) === oggi ? 'sera' : 'domattina', titolo: vs ? `Svuota i sottovasi e libera gli scoli: ${z.nome}` : `Libera scoli e canalette: ${z.nome}`, dettaglio: `Pioggia forte ${prob ? 'probabile' : 'possibile'} ${data === oggi ? 'oggi' : 'domani'}: ${mm(g.pioggia.med)}${g.pioggia.max - g.pioggia.med >= 1 ? `, fino a ${mm(g.pioggia.max)}` : ''}`, zonaId: z.id, zona: z.nome, gruppi: qui.map(inAzione), da: null, entro: entroPrima(piove[0]!.t), gravita: lento && prob ? 2 : 1, attendibilita: attGiorno(g), riferimento: g.pioggia.med, prossimoControllo: piove[piove.length - 1]!.t + 2 * ORA,
          motivo: `${lento ? 'Il terreno drena lentamente o è in avvallamento. ' : ''}Dopo la pioggia controlla i ristagni e sospendi le irrigazioni.`, perche: { regola: `Avviso oltre ${imp.soglieGenerali.pioggia24} mm in un giorno o ${imp.soglieGenerali.pioggiaOra} mm in un’ora: criterio generale dell’app, modificabile.`, dati: [{ voce: 'Pioggia prevista', valore: `${mm(g.pioggia.med)}, da ${mm(g.pioggia.min)} a ${mm(g.pioggia.max)}` }, { voce: 'Probabilità', valore: g.prob == null ? 'non disponibile' : `${Math.round(g.prob)}%`, fonte: 'insieme ECMWF' }], sensibilita: [], fonti: [fonte('app')], cambia: 'I rovesci sono molto locali: la quantità sul campo può essere diversa.' } });
      }
      if ((g.neve ?? 0) >= 5) aggiungi({ id: `neve:${z.id}:${data}`, tipo: 'neve', evento: `neve:${data}`, momento: 'sera', titolo: `Sostieni rami e coperture: ${z.nome}`, dettaglio: `Possibili ${Math.round(g.neve!)} cm di neve ${data === oggi ? 'oggi' : 'domani'}`, zonaId: z.id, zona: z.nome, gruppi: qui.map(inAzione), da: null, entro: entroPrima(piove[0]!.t), gravita: 2, attendibilita: attGiorno(g), riferimento: g.neve, prossimoControllo: daData(piuGiorni(data, 1), 8), motivo: 'Il peso può piegare teli e rami. Dopo la nevicata scuoti piano dal basso, senza salire su scale.', perche: { regola: 'Avviso con almeno 5 cm previsti: criterio dell’app.', dati: [{ voce: 'Neve prevista', valore: `${Math.round(g.neve!)} cm` }], sensibilita: [], fonti: [fonte('app')], cambia: 'La quota neve può cambiare in poche ore.' } });
    }
  }

  // ——— Giorni e notti successivi ———
  const giorni: GiornoPiano[] = [], notti: Notte[] = [];
  for (let i = 0; i < (d.orizzonte ?? 14); i++) {
    const data = piuGiorni(oggi, i), g = giornoPer(null, data); if (!g.ore.length || (!g.completo && i > 0)) break;
    const n = nottePer(null, data); if (i < 7 && n.tmin) notti.push(n);
    const dettaglio = i < 3 ? 'orario' : i < 7 ? 'preparazione' : 'tendenza', at = attGiorno(g);
    giorni.push({ data, giorno: g, notte: n, dettaglio, attendibilita: dettaglio === 'tendenza' ? peggiore(at, 'bassa') : at, zone: zone.map((z) => ({ zonaId: z.id, zona: z.nome, voci: rischiGiorno(z, data) })) });
  }
  function rischiGiorno(z: Zona, data: string): VoceRischio[] {
    const out: VoceRischio[] = [], g = giornoPer(z, data), { v } = geloZona(z, data), qui = gruppi.filter((x) => x.zonaId === z.id);
    for (const tipo of ['gelo', 'freddo'] as const) { const x = v.filter((y) => y.e.tipo === tipo && PESO[y.e.livello] > 0); if (x.length) { const l = x.some((y) => y.e.livello === 'probabile') ? 'probabile' : 'possibile'; out.push({ tipo, livello: l, gravita: Math.max(...x.map((y) => y.e.gravita)), testo: `${tipo === 'gelo' ? 'Gelo' : 'Notte fredda'} ${l} per ${elenco(x.map((y) => conArticolo(y.g)))}`, intervento: 'Prepara teli o ricovero prima del buio' }); } }
    const c = qui.map((x) => ({ x, s: soglie(x).caldo })).filter((y) => y.s && g.tmax && g.tmax.max >= y.s.giorno); if (c.length && g.tmax) out.push({ tipo: 'caldo', livello: c.some((y) => g.tmax!.med >= y.s!.giorno) ? 'probabile' : 'possibile', gravita: g.tmax.med >= 35 ? 2 : 1, testo: `Caldo, massima ${gradi(g.tmax.med)}: ${elenco(c.map((y) => conArticolo(y.x)))}`, intervento: 'Ombra ventilata e controllo del terreno al mattino' });
    if (qui.length && (g.rafficaMax ?? 0) >= imp.soglieGenerali.raffica) out.push({ tipo: 'vento', livello: (g.raffica ?? 0) >= imp.soglieGenerali.raffica ? 'probabile' : 'possibile', gravita: 2, testo: `Raffiche fino a ${Math.round(g.rafficaMax!)} km/h`, intervento: 'Fissa teli, tutori e vasi' });
    if (g.pioggia && g.pioggia.max >= imp.soglieGenerali.pioggia24) out.push({ tipo: 'pioggia', livello: g.pioggia.med >= imp.soglieGenerali.pioggia24 ? 'probabile' : 'possibile', gravita: 1, testo: `Pioggia abbondante, fino a ${mm(g.pioggia.max)}`, intervento: 'Libera gli scoli e sospendi l’irrigazione' });
    if (g.temporali.length) out.push({ tipo: 'temporale', livello: g.codice === 'temporale' ? 'probabile' : 'possibile', gravita: 2, testo: `Temporali secondo ${nomiModelli(g.temporali)}${g.grandine.length ? ', con possibile grandine' : ''}`, intervento: 'Sistema prima, poi resta al chiuso' });
    if ((g.neve ?? 0) >= 1) out.push({ tipo: 'neve', livello: 'possibile', gravita: 1, testo: `Possibile neve, ${Math.round(g.neve!)} cm`, intervento: 'Controlla coperture e rami' });
    return out;
  }
  const primoSerio = giorni.slice(1, 7).find((g) => g.data !== seraOggi && g.zone.some((z) => z.voci.some((v) => v.gravita >= 2 && (v.tipo === 'gelo' || v.tipo === 'caldo' || v.tipo === 'vento'))));
  if (primoSerio) {
    const z0 = primoSerio.zone.filter((z) => z.voci.some((v) => v.gravita >= 2)), voci = z0.flatMap((z) => z.voci.filter((v) => v.gravita >= 2 && v.tipo !== 'temporale')), t = voci[0]!, n = primoSerio.notte;
    const giaCoperto = azioni.some((a) => a.evento.startsWith(t.tipo) && a.evento.endsWith(primoSerio.data));
    if (!giaCoperto) aggiungi({ id: `prossimi:${primoSerio.data}:${t.tipo}`, tipo: 'controlla_piante', evento: `prossimi:${primoSerio.data}`, momento: 'prossimi', titolo: `${maiuscola(nomeGiorno(daData(primoSerio.data, 12)))}: ${t.testo.charAt(0).toLowerCase() + t.testo.slice(1)}`, dettaglio: t.intervento, zonaId: z0[0]!.zonaId, zona: elenco(z0.map((z) => z.zona)), gruppi: [], da: null, entro: quartoPrima(sole(L.lat, L.lon, primoSerio.data).tramonto), gravita: 1, attendibilita: primoSerio.attendibilita, motivo: 'È presto per i dettagli: controlla di avere teli, reti e spazio al riparo.', riferimento: null, prossimoControllo: daData(piuGiorni(primoSerio.data, -1), 16),
      perche: { regola: 'Dal quarto al settimo giorno l’app indica solo come prepararsi.', dati: [{ voce: 'Minima', valore: n.tmin ? gradi(n.tmin.med) : '—' }, { voce: 'Massima', valore: primoSerio.giorno.tmax ? gradi(primoSerio.giorno.tmax.med) : '—' }], sensibilita: [], fonti: [fonte('app')], cambia: 'Le previsioni oltre tre giorni cambiano spesso.' } });
  }

  // ——— Qualità dei dati ———
  const modelli = serieBase.map((s) => MODELLI[s.modello].nome), usate = q.schede.filter((s) => s.impiego === 'usata').length, nBase = nottePer(null, seraOggi);
  const livello: Piano['qualita']['livello'] = !serieBase.length || !nBase.tmin ? 'insufficiente' : eta! > 18 ? 'vecchia' : modelli.length < 3 || !usate ? 'parziale' : 'buona';
  const testoQ = livello === 'insufficiente' ? 'Dati insufficienti' : livello === 'vecchia' ? `Dati vecchi di ${Math.round(eta!)} ore` : `${modelli.length} prevision${modelli.length === 1 ? 'e' : 'i'}, ${usate ? `${usate} stazion${usate === 1 ? 'e' : 'i'}` : 'nessuna stazione'}`;
  const rischioIgnoto = livello === 'insufficiente' || (valutati > 0 && ignoti === valutati) || (eta ?? 99) > 36;
  if (rischioIgnoto) avvisi.push({ tipo: 'dati', testo: 'Rischio non valutabile: mancano previsioni aggiornate. Non considerare la notte tranquilla, controlla il bollettino ufficiale e proteggi le piante più delicate se il cielo è sereno.' });
  else if (livello === 'vecchia') avvisi.push({ tipo: 'dati', testo: `Le previsioni hanno ${Math.round(eta!)} ore: valgono come indicazione, da confermare appena torna la connessione.` });
  if (!usate && livello !== 'insufficiente') avvisi.push({ tipo: 'dati', testo: 'Nessuna stazione aggiornata: le stime vengono solo dalle previsioni.' });

  const ordine = { sera: 0, oggi: 0, domattina: 1, prossimi: 2 };
  const aperte = (a: Azione) => (a.stato === 'aperta' ? 0 : a.stato === 'rimandata' ? 1 : 2);
  azioni.sort((a, b) => aperte(a) - aperte(b) || ordine[a.momento] - ordine[b.momento] || a.entro - b.entro || b.gravita - a.gravita);
  // In testa la più urgente: gravità alta e scadenza prima del buio.
  const lim = Math.max(s0.tramonto, ora + 2 * ORA), i0 = azioni.findIndex((a) => a.stato === 'aperta' && a.momento !== 'prossimi' && a.momento !== 'domattina' && a.entro <= lim && a.gravita === Math.max(...azioni.filter((x) => x.stato === 'aperta' && x.momento !== 'prossimi' && x.momento !== 'domattina' && x.entro <= lim).map((x) => x.gravita)));
  if (i0 > 0) azioni.unshift(...azioni.splice(i0, 1));
  return { calcolato: ora, alba: s0.alba, tramonto: s0.tramonto, albaDomani: s1.alba, qualita: { livello, testo: testoQ, etaOre: eta, modelli, stazioniUsate: usate }, azioni, notti, giorni, avvisi, schede: q.schede, ritocco: q.ritocco, campo: q.campo, quota: q.quota, taratura, serie, pioggia: acquaVicina.ore, pluviometri: acquaVicina.stazioni, acqua, rischioIgnoto };
}
/** Prima stima dei pesi, senza toccare i valori: serve solo a portare le letture delle stazioni alla stessa ora. */
const pesate = (s: SerieModello[], t: Taratura | null, ora: number): SerieModello[] => (t ? s.map((x) => { const v = t.voci[x.modello]; return v ? { ...x, pesi: { breve: v.breve, lungo: v.lungo, ora } } : x; }) : s);
const ORD = ['', 'primo', 'secondo', 'terzo', 'quarto', 'quinto', 'sesto', 'settimo', 'ottavo'];
const ordinale = (n: number) => ORD[n] ?? `${n}°`;
export { VERIFICA_FONTI, valore, type Perche };
