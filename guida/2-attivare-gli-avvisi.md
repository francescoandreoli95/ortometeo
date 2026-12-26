# Attivare gli avvisi

Un piccolo servizio, tuo, controlla il meteo ogni 5 minuti e manda il riepilogo anche ad app chiusa.

Due strade. Scegline una.

## A. Cloudflare, gratuito (consigliata per i telefoni)

Piano Workers Free con archivio D1: non chiede carta. Se finisci la quota il servizio si ferma fino al giorno dopo, non addebita nulla. **Non passare al piano a pagamento.**

1. Crea un account su [cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Apri `https://deploy.workers.cloudflare.com/?url=https://github.com/TUONOME/ortometeo`, con il tuo nome al posto di TUONOME.
3. Collega GitHub quando lo chiede. Nel campo **CODICE_ATTIVAZIONE** scrivi una frase inventata di almeno 10 caratteri, senza spazi. Tienila da parte.
4. Conferma. Alla fine Cloudflare mostra un indirizzo tipo `https://ortometeo.qualcosa.workers.dev`.

Se il pulsante non funziona: *Workers & Pages*, *Create*, *Import a repository*, scegli `ortometeo`, comando di pubblicazione `npx wrangler deploy`. Poi *Settings*, *Variables and Secrets*, aggiungi il segreto `CODICE_ATTIVAZIONE`.

### Collegare il telefono

1. Apri OrtoMeteo **dall'icona**.
2. Impostazioni, **Avvisi**. Incolla l'indirizzo, scrivi il codice, tocca **Collega**.
3. Tocca **Attiva gli avvisi** e consenti.
4. Tocca **Invia notifica di prova**. L'app distingue «accettata» da «ricevuta».

Su iPhone serve iOS 16.4 o successivo. Su Android serve Chrome.

In alternativa puoi usare direttamente l'indirizzo Cloudflare come app: contiene la stessa pagina.

## B. Un computer già acceso

Serve [Node.js](https://nodejs.org) 22.13 o successivo. L'archivio è un file SQLite.

```
cd ortometeo
node server/ortometeo-server.mjs
```

Apri `http://localhost:8787`. Il codice di attivazione compare nel terminale. Gli avvisi arrivano sul browser di quel computer, finché è acceso.

Per l'iPhone serve anche un indirizzo HTTPS che porti a quel computer senza aprire porte del router, per esempio con una rete privata tipo Tailscale. Questa parte non è stata provata.

Per farlo partire a orari fissi invece di tenerlo acceso: `node server/ortometeo-server.mjs --aggiorna`, da programmare ogni 15 minuti con cron, launchd o l'Utilità di pianificazione.

## Come ragiona

- Un riepilogo al giorno alle 16:00, anticipato se fa buio presto: a fine dicembre arriva verso le 15.
- Un pericolo che inizia prima viene segnalato subito.
- Niente doppioni. Se il rischio cambia arriva un aggiornamento, se svanisce arriva «Allarme rientrato».
- Silenzio dalle 22 alle 7, salvo urgenze se le autorizzi.
- Se i dati sono vecchi o mancano lo dice: non scrive mai «tutto tranquillo» al buio.

## Se qualcosa non va

- **«Fermo da oltre 30 minuti»** in Avvisi: apri il progetto su Cloudflare e guarda *Triggers*, dove deve esserci `*/5 * * * *`.
- **«Interrotto prima della fine»**: il calcolo ha superato i 10 ms di processore del piano gratuito. Il servizio riprova da solo con un calcolo ridotto. Se si ripete spesso usa la strada B.
- **Telefono perso**: Avvisi, Dispositivi autorizzati, **Revoca**.
