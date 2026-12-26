# OrtoMeteo Cannara

App web in italiano per iPhone e Android. Nella prima schermata: temperatura, tempo, stanotte e prossimi giorni. Sotto: ora per ora, cose da fare per orto, giardino e vasi, luna e lavori di stagione. Segue il tema chiaro o scuro del telefono.
Uso personale e non commerciale. Nessun abbonamento, nessuna carta, nessuna pubblicità. Intelligenza artificiale spenta.

## Da dove cominciare

1. [Mettere l'app su iPhone o Android](guida/1-installazione.md). Da qui è già utilizzabile.
2. [Attivare gli avvisi](guida/2-attivare-gli-avvisi.md) ad app chiusa, con un servizio gratuito tuo.
3. [Collegare sensori](guida/3-sensori.md), se ne hai.
4. [Riconoscimento foto con Pl@ntNet](guida/4-riconoscimento-facoltativo.md), facoltativo.

Per chi mette mano al codice: [note tecniche](guida/5-note-tecniche.md), con fonti, schema dei dati e comandi.

## Cosa è operativo e cosa no

Situazione al 26 dicembre 2026. Tre livelli diversi:
**codice** = scritto e provato con dati simulati; **connessione** = la fonte reale ha risposto; **dispositivo** = provato su un telefono o sensore fisico.

| Funzione | Stato | Prova eseguita | Limite | Cosa serve |
|---|---|---|---|---|
| Piano del giorno: gelo, caldo, acqua, vento, pioggia | Codice pronto | Prove automatiche e app in Chrome con fonti simulate | Soglie prudenziali: osserva le tue piante | Niente |
| 17 previsioni in media pesata (15 modelli da Open-Meteo, MET Norway, DWD) | Operativo | L'app pubblicata ha ricevuto tutte e 17 per Cannara il 26/12/2026 | Uso non commerciale. I pesi vengono dagli errori degli ultimi tre giorni | Niente |
| Tutte le stazioni entro 60 km (MeteoHub) in media pesata | Operativo | L'app pubblicata ha mediato 156 stazioni il 26/12/2026 | La più vicina è Bevagna, a 7 km: a Cannara non c'è un termometro pubblico | Niente |
| Quota e forma del terreno (INGV TINITALY) incrociate con il GPS | Operativo | L'app pubblicata ha letto 192 m, pianura, per il punto di partenza di Cannara il 26/12/2026 | L'incrocio con il GPS è provato solo con un GPS simulato | Aprire «Posizione del campo» quando sei lì |
| Clima storico (Open Data Umbria) | Operativo | Calcolato dagli archivi reali della Regione | Cannara ha pluviometro, non termometro; la sua pioggia si ferma al 15/09/2026 | Niente |
| Luna, semine e lavori | Codice pronto | 49 fasi del 2027 confrontate con la tavola dell'osservatorio navale USA: scarto entro 2 minuti. Meteo e stagione provati con dati simulati | La luna è tradizione, senza prove scientifiche. Mesi indicativi per il Centro Italia, presi da calendari italiani; per rinvasi e diserbo è pratica comune | Niente |
| Archivio piante, foto, diario | Codice pronto | Salvataggio, ricarica, copia e ripristino in Chrome | I dati stanno sul telefono: fai una copia ogni tanto | Niente |
| Uso senza rete | Codice pronto | Provato in Chrome | Mostra l'età dei dati | Un'apertura con rete |
| Guida botanica senza IA | Codice pronto | Provata in Chrome | 20 piante in catalogo | Niente |
| Riconoscimento con Pl@ntNet | Da configurare | Provato con risposte simulate | 500 richieste al giorno; mai provato con una chiave vera | Servizio e chiave gratuita |
| Avvisi ad app chiusa | Da configurare | Servizio provato su SQLite e su D1 locale; messaggio decifrato e mostrato in Chrome | Mai provato su un account Cloudflare né su un iPhone. Il calcolo può superare i 10 ms del piano gratuito: in quel caso riprova ridotto. Da Cloudflare la quota di Open-Meteo può essere già esaurita da altri, perché gli indirizzi sono condivisi: resta la previsione norvegese | Installare il servizio |
| Promemoria fisso nel calendario | Codice pronto | File controllato | Non è un avviso meteo | Niente |
| Sensori a mano e da CSV | Codice pronto | Doppioni, unità, azzeramento del contatore | | Un sensore |
| Sensori via HTTPS e Home Assistant | Da configurare | Ricezione provata con dati simulati | Ecowitt e Home Assistant scritti dai manuali, non provati | Servizio e gateway |
| Correzione locale delle previsioni | Codice pronto | Provata con serie simulate | Si attiva solo dopo almeno 30 giorni di confronti e solo se migliora | Una sonda vicino alle piante |
| iPhone | Da provare | Tutte le schermate nel motore WebKit 2.52, lo stesso di Safari; schermi da 390 e 393 px, testo fino al 200% | Mai su un iPhone vero, né con le notifiche Apple | Il tuo iPhone |
| Android | Da provare | App completa in Chrome a 360 e 412 px, gesto indietro, installazione, offline, notifiche | Mai su un telefono Android vero | Un telefono Android |

**Fonti escluse**: siti commerciali come ilMeteo e 3B Meteo (nessun accesso gratuito con licenza di riuso), Centro Funzionale Umbria (serve un consenso scritto per riusare i dati: l'app apre solo il sito), CREA (stazione più vicina a 64 km), radar della Protezione Civile (solo collegamento).

Le previsioni possono sbagliare. Prima vengono la sicurezza personale e le allerte ufficiali.
