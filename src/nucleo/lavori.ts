// Semine, trapianti e lavori: prima la stagione, poi il meteo, infine la luna secondo la tradizione.
import type { Gruppo } from './tipi.ts';
import type { GiornoPiano } from './piano.ts';
import { soglie } from './catalogo.ts';
import { luna } from './luna.ts';
import { daData, parti, piuGiorni } from './tempo.ts';

export type TipoLavoro = 'semenzaio' | 'semina' | 'pianta' | 'trapianta' | 'rinvasa' | 'pota' | 'innesta' | 'talea' | 'concima' | 'terreno' | 'raccogli' | 'pulisci' | 'legna';
/** 'discorde': le fonti della tradizione si contraddicono. 'libera': nessuna regola lunare trovata. */
export type RegolaLuna = 'crescente' | 'calante' | 'discorde' | 'libera';
export interface Lavoro { id: string; tipo: TipoLavoro; specie: string | null; titolo: string; mesi: number[]; luna: RegolaLuna; fonti: string[]; nota?: string }
export const FONTI_LAVORI: Record<string, { nome: string; url?: string }> = {
  cb: { nome: 'Coltivazione Biologica, calendario lunare 2024', url: 'https://www.coltivazionebiologica.it/wp-content/uploads/2023/12/definitivo-calendario-2024-pdf.pdf' },
  ml: { nome: 'Macrolibrarsi, calendario dell’orto', url: 'https://www.macrolibrarsi.it/speciali/il-calendario-dell-orto.php' },
  gs: { nome: 'GreenStyle, calendario delle semine', url: 'https://www.greenstyle.it/?p=342905' },
  id: { nome: 'idealista, semine e luna 2026', url: 'https://www.idealista.it/news/node/403930' },
  cc: { nome: 'Cose di Casa, calendario lunare', url: 'https://www.cosedicasa.com/casa-in-fiore/il-calendario-lunare-23955' },
  fr: { nome: 'Cose di Casa, fragole', url: 'https://www.cosedicasa.com/casa-in-fiore/orto/fragole-moltiplicarle-per-stolone-11815' },
  gf: { nome: 'greenMe, coltivare le fragole', url: 'https://www.greenme.it/casa-e-giardino/coltivare/coltivare-fragole-guida/' },
  gm: { nome: 'greenMe, lavori di settembre', url: 'https://www.greenme.it/abitare/orto-e-giardino/8442-lavori-orto-settembre-semina-raccolto' },
  va: { nome: 'Regione Valle d’Aosta, coltivazione degli ortaggi', url: 'https://gestionewww.regione.vda.it/allegato.aspx?pk=107248' },
  ol: { nome: 'idealista, potatura degli olivi', url: 'https://www.idealista.it/news/node/464771' },
  ra: { nome: 'Rivista di Agraria, potatura dell’olivo', url: 'https://www.rivistadiagraria.org/articoli/anno-2009/potatura-dellolivo/?print=pdf' },
  rm: { nome: 'RHS, lavori di marzo', url: 'https://www.rhs.org.uk/advice/in-month/march/trees-shrubs' },
  ra8: { nome: 'RHS, lavori di agosto', url: 'https://rhs.org.uk/advice/in-month/august/trees-shrubs' },
  rg: { nome: 'RHS, lavori di giugno', url: 'https://www.rhs.org.uk/advice/in-month/june/trees-shrubs' },
  ro: { nome: 'RHS, potatura delle ortensie', url: 'https://www.rhs.org.uk/advice/profile?pid=516' },
  rs: { nome: 'RHS, potatura dei sempreverdi', url: 'https://www.rhs.org.uk/advice/profile?pid=168' },
  app: { nome: 'Pratica comune, criterio dell’app' },
};
export const SCIENZA = { nome: 'Mayoral e altri, «Agronomy», 2020', url: 'https://doi.org/10.3390/agronomy10070955' };
const L = (specie: string | null, tipo: TipoLavoro, titolo: string, mesi: number[], l: RegolaLuna, fonti: string, nota?: string): Lavoro => ({ id: `${specie ?? 'campo'}:${tipo}:${mesi[0]}`, specie, tipo, titolo, mesi, luna: l, fonti: fonti.split(' '), ...(nota ? { nota } : {}) });
export const LAVORI: Lavoro[] = [
  L('cipolla', 'semenzaio', 'Semina le cipolle in semenzaio', [1, 2, 3, 7, 8, 9], 'calante', 'ml gs'), L('cipolla', 'pianta', 'Pianta i bulbilli di cipolla', [2, 3, 4], 'calante', 'cb ml'), L('cipolla', 'trapianta', 'Trapianta le cipolle', [4, 5, 6, 7, 12], 'calante', 'cb ml'), L('cipolla', 'raccogli', 'Raccogli le cipolle da conservare', [6, 7, 8], 'calante', 'gm app', 'Quando le foglie si piegano e ingialliscono. Poi asciugale all’ombra ventilata.'),
  L('aglio', 'pianta', 'Pianta gli spicchi d’aglio', [10, 11, 12, 1, 2], 'calante', 'cb ml gs', 'Punta in su, in terreno che sgronda bene.'), L('aglio', 'raccogli', 'Raccogli l’aglio', [6, 7], 'calante', 'va gm', 'Quando la parte aerea è quasi tutta secca.'),
  L('pomodoro', 'semenzaio', 'Semina i pomodori in semenzaio', [2, 3, 4], 'crescente', 'cb ml id'), L('pomodoro', 'trapianta', 'Trapianta i pomodori', [5, 6, 7], 'crescente', 'cb ml'),
  L('peperone', 'semenzaio', 'Semina i peperoni in semenzaio', [2, 3, 4], 'crescente', 'cb ml id'), L('peperone', 'trapianta', 'Trapianta i peperoni', [5, 6], 'crescente', 'cb ml'),
  L('melanzana', 'semenzaio', 'Semina le melanzane in semenzaio', [2, 3, 4], 'crescente', 'cb ml'), L('melanzana', 'trapianta', 'Trapianta le melanzane', [5, 6], 'crescente', 'cb ml'),
  L('zucchina', 'semenzaio', 'Semina le zucchine in semenzaio', [3], 'crescente', 'cb ml'), L('zucchina', 'semina', 'Semina le zucchine in campo', [4, 5, 6, 7], 'crescente', 'cb ml gs'), L('zucchina', 'trapianta', 'Trapianta le zucchine', [4, 5, 6, 7], 'crescente', 'cb'),
  L('cetriolo', 'semenzaio', 'Semina i cetrioli in semenzaio', [2, 3], 'crescente', 'cb ml'), L('cetriolo', 'semina', 'Semina i cetrioli in campo', [4, 5, 6], 'crescente', 'ml gs'), L('cetriolo', 'trapianta', 'Trapianta i cetrioli', [4, 5, 6, 7], 'crescente', 'cb ml'),
  L('lattuga', 'semina', 'Semina la lattuga', [2, 3, 4, 5, 6, 7, 8, 9], 'discorde', 'cb ml gm', 'Alcune fonti la vogliono in luna crescente, altre in calante perché non vada a fiore.'), L('lattuga', 'trapianta', 'Trapianta la lattuga', [3, 4, 5, 6, 8, 9, 10], 'discorde', 'cb ml'),
  L('cavolo', 'semenzaio', 'Semina i cavoli in semenzaio', [5, 6, 7, 8], 'discorde', 'cb ml'), L('cavolo', 'trapianta', 'Trapianta i cavoli', [7, 8, 9, 10], 'discorde', 'cb ml'),
  L('fagiolino', 'semina', 'Semina i fagiolini', [4, 5, 6, 7], 'crescente', 'cb ml gs'), L('fragola', 'pianta', 'Pianta le fragole', [8, 9, 10], 'libera', 'fr gf'),
  L('basilico', 'semenzaio', 'Semina il basilico in semenzaio', [2, 3], 'crescente', 'cb ml'), L('basilico', 'trapianta', 'Metti a dimora il basilico', [4, 5, 6], 'crescente', 'cb ml'),
  L('salvia', 'semenzaio', 'Semina la salvia in vaso', [3], 'crescente', 'cb'), L('salvia', 'pota', 'Accorcia la salvia', [4, 5], 'calante', 'rs id'), L('rosmarino', 'pota', 'Accorcia il rosmarino', [4, 5], 'calante', 'rs id'), L('rosmarino', 'talea', 'Prendi talee di rosmarino', [5, 6], 'libera', 'rg'),
  L('lavanda', 'pota', 'Taglia la lavanda dopo la fioritura', [8], 'calante', 'ra8 id', 'Non arrivare al legno vecchio.'), L('lavanda', 'talea', 'Prendi talee di lavanda', [5, 6, 8], 'libera', 'rg ra8'), L('ortensia', 'pota', 'Togli i fiori secchi delle ortensie', [3, 4], 'calante', 'ro id', 'I fiori secchi riparano le gemme: aspetta la fine delle gelate forti.'), L('ortensia', 'talea', 'Prendi talee di ortensia', [5, 6], 'libera', 'rg'),
  L('rosa', 'pota', 'Pota le rose', [2, 3], 'calante', 'cb rm'), L('rosa', 'concima', 'Concima le rose', [3], 'calante', 'rm cc'), L('geranio', 'rinvasa', 'Accorcia e rinvasa i gerani', [3, 4], 'libera', 'app'), L('limone', 'rinvasa', 'Rinvasa il limone', [3, 4], 'libera', 'app'),
  L('olivo', 'pota', 'Pota gli olivi', [2, 3, 4], 'calante', 'cb ol ra', 'Meglio dopo le gelate forti: i tagli freschi le temono.'), L('olivo', 'innesta', 'Innesta gli olivi', [3, 4], 'crescente', 'id'), L('olivo', 'raccogli', 'Raccogli le olive', [10, 11], 'libera', 'cb'),
  L(null, 'terreno', 'Lavora il terreno', [2, 3, 4, 9, 10, 11], 'calante', 'cc app'), L(null, 'concima', 'Interra compost o letame maturo', [3, 11], 'calante', 'cb cc'), L(null, 'pulisci', 'Togli le erbacce', [3, 4, 5, 6, 7, 8, 9, 10], 'libera', 'app'), L(null, 'raccogli', 'Raccogli gli ortaggi per le conserve', [7, 8, 9], 'calante', 'gm app'), L(null, 'legna', 'Taglia la legna', [11, 12, 1, 2], 'calante', 'cc app'),
];
export type EsitoMeteo = { stato: 'buono' | 'cattivo' | 'ignoto'; motivo: string };
const num = (v: number) => String(Math.round(v)).replace('-', '−'), finto = (specie: string): Gruppo => ({ id: '', specie, nome: '', varieta: '', quantita: 1, zonaId: '', fase: 'trapianto', contenitore: 'terra', vasoDiametro: null, vasoSpostabile: 'ns', substrato: '', dataMessa: null, superficie: null, sensibilita: 'normale', soglie: {}, protezione: { stato: 'nessuna', dal: null }, archiviato: false, aggiornato: 0 });
/** Il meteo ha l'ultima parola: pioggia, terreno bagnato o gelato, notti fredde, vento, caldo. */
export function meteoPer(l: Lavoro, data: string, giorni: GiornoPiano[]): EsitoMeteo {
  if (l.tipo === 'semenzaio') return { stato: 'buono', motivo: 'Al riparo, il meteo non conta' };
  const i = giorni.findIndex((g) => g.data === data), g = giorni[i]; if (!g || g.dettaglio === 'tendenza' || !g.giorno.tmax) return { stato: 'ignoto', motivo: 'Previsioni non ancora affidabili' };
  const no = (motivo: string): EsitoMeteo => ({ stato: 'cattivo', motivo }), x = g.giorno, mm = x.pioggia?.med ?? 0, ieri = giorni[i - 1]?.giorno.pioggia?.med ?? 0, notti = giorni.slice(i, i + 6).map((y) => y.notte.tmin?.med).filter((v): v is number => v != null), fredda = notti.length ? Math.min(...notti) : null, terra = ['semina', 'pianta', 'trapianta', 'terreno', 'concima'].includes(l.tipo);
  if (x.codice === 'temporale') return no('Temporali previsti'); if (x.codice === 'neve') return no('Neve prevista'); if (mm >= (terra ? 3 : 1)) return no(`Pioggia prevista, ${num(Math.max(1, mm))} mm`);
  if (terra && ieri >= 8) return no('Terreno ancora bagnato'); if (terra && (x.tmin?.med ?? 9) <= -1 && x.tmax!.med < 5) return no('Terreno gelato'); if ((x.raffica ?? 0) >= 50) return no(`Raffiche a ${num(x.raffica!)} km/h`);
  if ((l.tipo === 'trapianta' || l.tipo === 'semina' || l.tipo === 'rinvasa') && l.specie && fredda != null) { const s = soglie(finto(l.specie)), lim = s.freddo?.v ?? (s.gelo ? s.gelo.v + 3 : 3); if (fredda < lim) return no(`Notti fino a ${num(fredda)} °C`); }
  if ((l.tipo === 'pota' || l.tipo === 'innesta') && fredda != null && fredda <= -2) return no(`Gelo in arrivo, ${num(fredda)} °C`);
  if (l.tipo === 'trapianta' && x.tmax!.med >= 33) return { stato: 'buono', motivo: 'Molto caldo: trapianta verso sera' };
  return { stato: 'buono', motivo: 'Asciutto' };
}
export interface Valutazione { l: Lavoro; meteo: EsitoMeteo; luna: 'si' | 'no' | 'libera'; voto: 0 | 1 | 2 | 3; mio: boolean }
/** I lavori di stagione di un giorno. voto 3: meteo e luna a favore, 2: luna contraria o libera con meteo buono, 1: meteo ignoto, 0: meteo contrario. */
export function lavoriDel(data: string, giorni: GiornoPiano[], mie: Set<string>): Valutazione[] {
  const m = parti(daData(data, 12)).mese, c = luna(daData(data, 12)).cresce;
  return LAVORI.filter((l) => l.mesi.includes(m)).map((l): Valutazione => { const w = meteoPer(l, data, giorni), lu = l.luna === 'libera' || l.luna === 'discorde' ? 'libera' : (l.luna === 'crescente') === c ? 'si' : 'no'; return { l, meteo: w, luna: lu, mio: l.specie == null || mie.has(l.specie), voto: w.stato === 'cattivo' ? 0 : w.stato === 'ignoto' ? 1 : lu === 'no' ? 2 : 3 }; })
    .sort((a, b) => Number(b.mio) - Number(a.mio) || b.voto - a.voto || Number(a.l.specie == null) - Number(b.l.specie == null));
}
/** Primo giorno, da quello dopo in poi, con stagione e luna giuste e nessun motivo meteo contrario noto. */
export function prossimoBuono(l: Lavoro, dopo: string, giorni: GiornoPiano[]): string | null {
  for (let i = 1; i <= 60; i++) { const d = piuGiorni(dopo, i), t = daData(d, 12); if (!l.mesi.includes(parti(t).mese)) continue; const c = luna(t).cresce; if ((l.luna === 'crescente' && !c) || (l.luna === 'calante' && c)) continue; if (meteoPer(l, d, giorni).stato !== 'cattivo') return d; }
  return null;
}
