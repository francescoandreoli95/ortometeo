# Note tecniche

## Comandi

Serve Node.js 22.18 o successivo per sviluppare. Con la 22.13 funziona il servizio già pronto in `server/`.

| Comando | Cosa fa |
|---|---|
| `npm install` | Installa gli strumenti di sviluppo |
| `npm run build` | Ricostruisce `docs/` (app), `server/` (servizio per computer), `anteprima/` |
| `npm run controlla` | Controllo dei tipi |
| `npm test` | Motore, luna e lavori, fonti, notifiche, servizio su SQLite |
| `npm run test:d1` | Stesso servizio su D1 locale |
| `npm run collaudo` | App in un browser vero con fonti e orologio simulati (serve Playwright) |
| `npm run webkit` | Stesse schermate nel motore di Safari (serve `webkit2gtk-driver`, su Linux) |
| `npm run avvia` | Servizio su questo computer |
| `npm run deploy` | Pubblica su Cloudflare |

## Cartelle

- `src/nucleo`: calcoli puri, senza rete né schermo. Stesso codice nell'app e nel servizio.
- `src/client`: app (Preact). `viste/Meteo.tsx` è la prima schermata, `viste/Lavori.tsx` il calendario della luna, `cielo.tsx` disegna simboli del tempo e luna, `botanica.tsx` le piante, `stile.css` ha colori e misure, chiari e scuri. `src/server`: servizio per Cloudflare Workers e Node.
- `dati/clima.json`: statistiche ricavate da Open Data Umbria.
- `test`, `collaudo`: prove. I dati inventati stanno solo qui e nell'anteprima.

## Come nasce un consiglio

1. Quota e forma del terreno nel punto del campo, dal modello altimetrico e dal GPS.
2. Temperatura, umidità e pioggia al campo, adesso, dalla media pesata di tutte le stazioni.
3. Diciassette previsioni, ora per ora, in media pesata. Mai una probabilità inventata dal numero di fonti d'accordo. Se le stazioni sono più fredde del previsto, il limite prudente della notte si abbassa; non si alza mai.
4. Soglia della pianta per specie e fase, con la fonte. Fascia di attenzione per cielo sereno, vento e avvallamento: è un criterio dell'app, modificabile.
5. Per le piante rustiche (soglia sotto −4 °C) la fascia si somma alla minima più probabile, non alla previsione peggiore.
6. Acqua: bilancio FAO-56 solo in piena terra e solo dopo un controllo del terreno o una pioggia misurata. Per i vasi conta il controllo del substrato.
7. Correzione locale solo dopo almeno 30 confronti, se migliora su date tenute da parte senza aumentare le gelate mancate.

## Come si calcola il meteo del campo

**Terreno** (`src/nucleo/terreno.ts`). Un riquadro di 3 × 3,2 km del modello TINITALY a 10 m, chiesto attorno al punto arrotondato a 1 km. Quota, pendenza ed esposizione vengono da un piano adattato alle celle vicine; la forma dal confronto con i dintorni a 300 m e 1 km. La quota del GPS entra con un peso legato alla precisione dichiarata, solo se è compatibile. Alcuni telefoni danno la quota sull'ellissoide, circa 48 m in più in Umbria: l'app prova entrambe. Se il server INGV non risponde si usano 100 punti del modello Copernicus.

**Stazioni** (`src/nucleo/analisi.ts`). Tutte quelle entro 60 km con temperatura recente. Dalle stazioni a quote diverse si ricava quanto cambia la temperatura salendo in quel momento, inversione notturna compresa; ogni lettura viene riportata alla quota del campo e all'ora attuale. Il peso è `1/(1+(d/9 km)²)² × exp(−½(Δz/95 m)²)`, ridotto del 30% per la rete amatoriale e per chi è molto lontano dalle altre. La pioggia è la media dei pluviometri entro 15 km, pesata con la distanza.

**Previsioni** (`src/nucleo/pesatura.ts`). Ogni fonte viene confrontata con la temperatura al campo delle ultime 72 ore: il peso è `1/(errore²+0,25)`, con un premio del 30% ai modelli a celle fini e un tetto del 45% per famiglia. Dopo il primo giorno i pesi scivolano verso valori di partenza fissi, che valgono dal quinto. Le prossime ore si agganciano alla misura attuale, con un effetto che svanisce in circa sei ore. Le ore già passate sono quelle misurate. Per la pioggia si usa la mediana pesata.

**Prove dal vivo del 26/12/2026.** Stazioni: togliendone una alla volta fra 22 di pianura e ricostruendola dalle altre, per 72 ore, l'errore medio è 0,75 °C; con la mediana delle tre più vicine sarebbe 0,87. Previsioni: otto giorni, 24 ore in avanti, usando solo dati precedenti, 0,74 °C contro 1,07 della mediana dei quattro modelli di prima; nelle prime sei ore 0,56 contro 1,02. Il confronto è con la temperatura ricavata dalle stazioni, non con un termometro nel campo, e su previsioni a breve: non dice quanto si sbaglia a cinque giorni. Togliere a ogni modello il suo scarto medio recente peggiorava il risultato, quindi non si fa.

## Colori

Ogni colore ha un significato: verde per comandi e «fatto», arancio per «importante», rosso per «urgente», blu per l'acqua. Il riquadro in alto prende un colore pieno per ogni tempo. La priorità è sempre scritta anche a parole.

## Luna, semine e lavori

- `src/nucleo/luna.ts`: istanti di luna nuova, quarti e piena con le formule di J. Meeus. Prova: tavola 2027 dell'[osservatorio navale USA](https://aa.usno.navy.mil/calculated/moon/phases?year=2027).
- `src/nucleo/lavori.ts`: 46 lavori, ognuno con mesi, regola della luna e fonti. L'ordine è fisso: stagione, meteo, luna. Un giorno con pioggia, terreno bagnato, notti troppo fredde per quella pianta o raffiche forti non è mai «adatto», anche con la luna giusta.
- Dove i calendari si contraddicono (lattuga, cavoli) l'app scrive «luna discussa» e non sceglie. Per i trapianti segue la maggioranza (crescente) e segnala la fonte contraria.
- La [rassegna di Mayoral e altri](https://doi.org/10.3390/agronomy10070955) (2020) non trova prove di un effetto delle fasi lunari sulle piante: l'app lo dice nella stessa pagina.
- Oltre l'orizzonte affidabile delle previsioni il meteo resta «non ancora affidabile», non viene supposto buono.

## Fonti

| Fonte | Uso | Condizioni |
|---|---|---|
| [Open-Meteo](https://open-meteo.com/en/docs) | 15 modelli: ICON-2I, ICON-CH1, ICON-CH2, ICON-EU, ICON, AROME, ARPEGE, HARMONIE (KNMI e DMI), IFS, UKMO, GEM, GFS, GSM, GRAPES | Gratis non commerciale, 10.000 chiamate al giorno, CC BY 4.0. Tetto dell'app: 800 sul servizio, 700 sul telefono |
| [MET Norway](https://api.met.no/) | Locationforecast, la previsione di yr.no | CC BY 4.0, da citare. Si riscarica solo alla scadenza indicata |
| [Bright Sky](https://brightsky.dev/) | MOSMIX del servizio tedesco per Perugia | Dati DWD, CC BY 4.0 |
| [TINITALY 1.1](https://doi.org/10.13127/tinitaly/1.1) | Quote a 10 m, INGV (Tarquini e altri, 2023) | CC BY 4.0 |
| [MeteoHub](https://meteohub.agenziaitaliameteo.it/) | Osservazioni ogni 10–60 minuti, reti di Umbria, Marche, Lazio, Toscana e MeteoNetwork | Senza chiave per gli ultimi 10 giorni, al massimo 3 giorni per richiesta, CC BY 4.0 |
| [Open Data Umbria](https://dati.regione.umbria.it/) | Clima e serie storiche | CC BY 4.0 |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Mappa | ODbL, uso leggero |
| [Pl@ntNet](https://my.plantnet.org/) | Solo se lo accendi | 500 al giorno, non commerciale |

Siti commerciali come ilMeteo e 3B Meteo restano fuori: il 26/12/2026 non ho trovato un accesso gratuito con licenza di riuso.

Le soglie delle piante citano FAO 56, FAO *Frost protection*, RHS e università agricole: il collegamento è nella scheda di ogni pianta.

## Dati

**Sul telefono** (IndexedDB `ortometeo`): `zone`, `gruppi`, `eventi`, `sensori`, `misure`, `emesse` (previsioni archiviate), `correzioni`, `foto`, `kv` (impostazioni, ultime previsioni, chiave del dispositivo).

**Copia esportata** (`.zip`): `dati.json` con `formato: "ortometeo"`, `versione: 1` e tutti gli archivi, più `foto/ID.jpg`. Niente chiavi o indirizzo del servizio.

**Sul servizio** (D1 o SQLite, creato da solo da `src/server/schema.ts`):

| Tabella | Contenuto |
|---|---|
| `righe` | Zone, piante, eventi, sensori, impostazioni e pesi delle previsioni, senza foto, note o testi |
| `serie`, `emesse` | Ultime previsioni e archivio per la verifica |
| `stazioni`, `osservazioni` | Stazioni e letture recenti |
| `misure`, `chiavi_sensori` | Letture dei tuoi sensori; delle chiavi resta solo l'impronta |
| `dispositivi`, `iscrizioni`, `tentativi` | Telefoni autorizzati, avvisi, blocco dei tentativi errati |
| `notifiche`, `lavori`, `consumi` | Coda degli avvisi, stato dei controlli, conteggio delle chiamate |
| `meta` | Versione, ultimo piano, chiavi cifrate |

Orari sempre in UTC (millisecondi). Sullo schermo Europe/Rome.

## Limiti noti

- Cloudflare gratuito concede 10 ms di processore per esecuzione. Qui un calcolo del piano ha richiesto da 3 ms, a programma già avviato, fino a 14 ms al primo giro: può superarli. Su Cloudflare non è stato misurato. Il servizio fa un solo lavoro per volta e, se viene interrotto, riprova ridotto.
- La quota gratuita di Open-Meteo vale per indirizzo di rete. Un telefono ha quasi sempre il suo; Cloudflare invece condivide gli indirizzi fra molti programmi, quindi la quota può risultare già esaurita da altri. In quel caso il servizio va avanti con la sola previsione norvegese, che non passa da Open-Meteo, e l'app lo mostra in Avvisi. Alternativa: il servizio su un computer tuo.
- Per restare nei limiti di calcolo il servizio usa cinque previsioni e le stazioni entro 30 km. I pesi li riceve dal telefono, che li ricava da tre giorni di misure.
- Il controllo parte ogni 5 minuti: il riepilogo può arrivare qualche minuto dopo l'ora scelta.
- La consegna finale delle notifiche dipende da Apple o Google.

## Licenze

Preact (MIT), Leaflet (BSD-2), Lucide (ISC), Inter (SIL OFL 1.1), usato solo dove manca il carattere di sistema Apple. Simboli del tempo e piante sono disegnati per questa app. Testi completi in `docs/licenze.txt`.
