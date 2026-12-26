# Collegare sensori

Non servono per usare l'app. Il più utile è un termometro vicino alle piante, poi un pluviometro.

## A mano o da CSV (senza servizio)

Meteo, **I tuoi sensori**, **Aggiungi sensore**. Poi scrivi una lettura o importa un file CSV: l'app mostra le colonne e chiede quale contiene data, ora e valore. Importare due volte lo stesso file non crea doppioni.

Per il pluviometro scegli bene cosa invia: totale che cresce, millimetri per intervallo o intensità in mm/h.

## Da Home Assistant o Ecowitt (serve il servizio)

1. In Home Assistant aggiungi l'integrazione **Ecowitt**. Nell'app del gateway: *Weather Services*, *Customized*, protocollo Ecowitt, con i dati che Home Assistant ti mostra. I dati restano sulla tua rete.
2. In OrtoMeteo crea i sensori, poi apri **Home Assistant**: l'app prepara la chiave e il testo da incollare in `configuration.yaml`.
3. Metti la chiave in `secrets.yaml`, controlla i nomi delle tue entità, riavvia.

Solo Home Assistant chiama verso l'esterno. Non aprire porte del router.

Questa parte è scritta dalla documentazione ufficiale e provata con dati simulati, non con un gateway vero.

## Qualsiasi altro dispositivo

```
POST https://INDIRIZZO-DEL-SERVIZIO/api/misure
Authorization: Bearer CHIAVE-DEL-SENSORE
Content-Type: application/json

{"misure":[{"sensore":"CODICE","valore":-1.4,"unita":"°C","istante":"2026-12-26T05:30:00Z"}]}
```

La risposta dice quante letture sono state accettate, quante erano doppie e perché le altre sono state scartate. Codice e chiave sono nella scheda del sensore.

## Calibrazione

- **Termometro**: schermato dal sole, all'altezza delle piante. Segna «posizione verificata» solo quando è così: dopo almeno 30 giorni l'app prova a correggere le previsioni per quella zona, e lo fa solo se migliora davvero.
- **Umidità del terreno**: leggi il valore in terra ben asciutta e in terra bagnata e sgocciolata. Senza questi due numeri la percentuale non viene usata.
