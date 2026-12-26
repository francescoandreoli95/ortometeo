// Schema unico per Cloudflare D1 e SQLite locale. Si applica da solo al primo avvio.
export const VERSIONE_SCHEMA = 1;
export const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS dispositivi (id TEXT PRIMARY KEY, nome TEXT NOT NULL, impronta TEXT NOT NULL UNIQUE, creato INTEGER NOT NULL, visto INTEGER NOT NULL, revocato INTEGER)`,
  `CREATE TABLE IF NOT EXISTS tentativi (k TEXT NOT NULL, t INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS tentativi_k ON tentativi (k, t)`,
  `CREATE TABLE IF NOT EXISTS righe (tipo TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, aggiornato INTEGER NOT NULL, ricevuto INTEGER NOT NULL, dispositivo TEXT NOT NULL, PRIMARY KEY (tipo, id))`,
  `CREATE INDEX IF NOT EXISTS righe_ricevuto ON righe (ricevuto)`,
  `CREATE TABLE IF NOT EXISTS serie (punto TEXT NOT NULL, modello TEXT NOT NULL, emissione INTEGER, scaricata INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (punto, modello))`,
  `CREATE TABLE IF NOT EXISTS emesse (chiave TEXT PRIMARY KEY, punto TEXT NOT NULL, data TEXT NOT NULL, periodo TEXT NOT NULL, anticipo INTEGER NOT NULL, emissione INTEGER, registrata INTEGER NOT NULL, json TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS stazioni (id TEXT PRIMARY KEY, json TEXT NOT NULL, visto INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS osservazioni (st TEXT NOT NULL, var TEXT NOT NULL, t INTEGER NOT NULL, v REAL NOT NULL, dur INTEGER, q TEXT NOT NULL, motivo TEXT, PRIMARY KEY (st, var, t))`,
  `CREATE INDEX IF NOT EXISTS osservazioni_t ON osservazioni (t)`,
  `CREATE TABLE IF NOT EXISTS chiavi_sensori (id TEXT PRIMARY KEY, nome TEXT NOT NULL, impronta TEXT NOT NULL UNIQUE, creata INTEGER NOT NULL, usata INTEGER, revocata INTEGER)`,
  `CREATE TABLE IF NOT EXISTS misure (sensore TEXT NOT NULL, t INTEGER NOT NULL, v REAL NOT NULL, grezzo TEXT NOT NULL, ricevuta INTEGER NOT NULL, PRIMARY KEY (sensore, t))`,
  `CREATE INDEX IF NOT EXISTS misure_ricevuta ON misure (ricevuta)`,
  `CREATE TABLE IF NOT EXISTS iscrizioni (id TEXT PRIMARY KEY, dispositivo TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, creata INTEGER NOT NULL, ultima INTEGER, errori INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS notifiche (id TEXT PRIMARY KEY, chiave TEXT NOT NULL UNIQUE, tipo TEXT NOT NULL, creata INTEGER NOT NULL, scade INTEGER NOT NULL, json TEXT NOT NULL, stato TEXT NOT NULL, tentativi INTEGER NOT NULL DEFAULT 0, prossimo INTEGER NOT NULL, inviata INTEGER, ricevuta INTEGER, errore TEXT)`,
  `CREATE TABLE IF NOT EXISTS lavori (nome TEXT PRIMARY KEY, prossimo INTEGER NOT NULL, iniziato INTEGER, finito INTEGER, riuscito INTEGER, errore TEXT, falliti INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS consumi (giorno TEXT NOT NULL, fonte TEXT NOT NULL, n REAL NOT NULL, PRIMARY KEY (giorno, fonte))`,
];
