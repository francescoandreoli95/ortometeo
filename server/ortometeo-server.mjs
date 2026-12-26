// src/server/nodo.ts
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

// src/server/sqlite.ts
import { DatabaseSync } from "node:sqlite";
function daSqlite(percorso) {
  const d = new DatabaseSync(percorso);
  d.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  const mem = /* @__PURE__ */ new Map();
  const st = (s) => {
    let x = mem.get(s);
    if (!x) mem.set(s, x = d.prepare(s));
    return x;
  };
  return {
    async tutte(sql, ...p) {
      return st(sql).all(...p);
    },
    async una(sql, ...p) {
      return st(sql).get(...p) ?? null;
    },
    async esegui(sql, ...p) {
      return Number(st(sql).run(...p).changes);
    },
    async lotto(s) {
      d.exec("BEGIN");
      try {
        for (const [q, p] of s) p.length ? st(q).run(...p) : d.exec(q);
        d.exec("COMMIT");
      } catch (e) {
        d.exec("ROLLBACK");
        throw e;
      }
    },
    chiudi() {
      d.close();
    }
  };
}

// src/server/schema.ts
var VERSIONE_SCHEMA = 1;
var SCHEMA = [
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
  `CREATE TABLE IF NOT EXISTS consumi (giorno TEXT NOT NULL, fonte TEXT NOT NULL, n REAL NOT NULL, PRIMARY KEY (giorno, fonte))`
];

// src/server/archivio.ts
var pronti = /* @__PURE__ */ new WeakSet();
async function prepara(db2) {
  if (pronti.has(db2)) return;
  let v = null;
  try {
    v = await db2.una(`SELECT v FROM meta WHERE k = 'schema'`);
  } catch {
  }
  if (!v || Number(v.v) < VERSIONE_SCHEMA) {
    await db2.lotto(SCHEMA.map((s) => [s, []]));
    await db2.esegui(`INSERT INTO meta (k, v) VALUES ('schema', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, String(VERSIONE_SCHEMA));
  }
  pronti.add(db2);
}
var meta = async (db2, k) => (await db2.una(`SELECT v FROM meta WHERE k = ?`, k))?.v ?? null;
var scriviMeta = (db2, k, v) => db2.esegui(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, k, v);
async function molte(db2, tabella, colonne, righe2, conflitto) {
  let n = 0;
  for (let i = 0; i < righe2.length; i += 1e3) n += await db2.esegui(`INSERT INTO ${tabella} (${colonne.join(", ")}) SELECT ${colonne.map((_, k) => `json_extract(value, '$[${k}]')`).join(", ")} FROM json_each(?) WHERE true ${conflitto}`, JSON.stringify(righe2.slice(i, i + 1e3)));
  return n;
}

// src/nucleo/tempo.ts
var ORA = 36e5;
var GIORNO = 24 * ORA;
function ultimaDomenica(anno, mese) {
  const ultimo = new Date(Date.UTC(anno, mese, 0));
  return Date.UTC(anno, mese - 1, ultimo.getUTCDate() - ultimo.getUTCDay(), 1);
}
var cache = /* @__PURE__ */ new Map();
function scartoRoma(ms) {
  const anno = new Date(ms).getUTCFullYear();
  let c = cache.get(anno);
  if (!c) {
    c = [ultimaDomenica(anno, 3), ultimaDomenica(anno, 10)];
    cache.set(anno, c);
  }
  return ms >= c[0] && ms < c[1] ? 2 : 1;
}
function parti(ms) {
  const d = new Date(ms + scartoRoma(ms) * ORA);
  return { anno: d.getUTCFullYear(), mese: d.getUTCMonth() + 1, giorno: d.getUTCDate(), ora: d.getUTCHours(), minuto: d.getUTCMinutes(), dow: d.getUTCDay() };
}
function istante(anno, mese, giorno2, ora = 0, minuto = 0) {
  const naif = Date.UTC(anno, mese - 1, giorno2, ora, minuto);
  const conEstate = naif - 2 * ORA;
  if (scartoRoma(conEstate) === 2) return conEstate;
  return naif - ORA;
}
var due = (n) => n < 10 ? "0" + n : "" + n;
function dataISO(ms) {
  const p = parti(ms);
  return `${p.anno}-${due(p.mese)}-${due(p.giorno)}`;
}
function daData(iso, ora = 0, minuto = 0) {
  const [a, m, g] = iso.split("-").map(Number);
  return istante(a, m, g, ora, minuto);
}
function piuGiorni(iso, n) {
  const [a, m, g] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, g + n));
  return `${d.getUTCFullYear()}-${due(d.getUTCMonth() + 1)}-${due(d.getUTCDate())}`;
}
function hhmm(ms) {
  const p = parti(ms);
  return `${due(p.ora)}:${due(p.minuto)}`;
}
var GIORNI = ["domenica", "luned\xEC", "marted\xEC", "mercoled\xEC", "gioved\xEC", "venerd\xEC", "sabato"];
var GIORNI_BREVI = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
var MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
function nomeGiorno(ms) {
  return GIORNI[parti(ms).dow];
}
function dataBreve(ms) {
  const p = parti(ms);
  return `${GIORNI_BREVI[p.dow]} ${p.giorno} ${MESI[p.mese - 1].slice(0, 3)}`;
}
function quando(ms, ora) {
  const d = dataISO(ms), o = dataISO(ora);
  if (d === o) return `oggi alle ${hhmm(ms)}`;
  if (d === piuGiorni(o, 1)) return `domani alle ${hhmm(ms)}`;
  if (d === piuGiorni(o, -1)) return `ieri alle ${hhmm(ms)}`;
  return `${dataBreve(ms)} alle ${hhmm(ms)}`;
}
function oraTonda(ms) {
  const p = parti(ms);
  return p.minuto === 0 ? `${p.ora}` : `${p.ora}:${due(p.minuto)}`;
}
function dalleAlle(a, b) {
  const f = (ms) => {
    const p = parti(ms);
    return p.ora === 1 ? `dall'${oraTonda(ms)}` : p.ora === 0 ? "da mezzanotte" : `dalle ${oraTonda(ms)}`;
  };
  const g = (ms) => {
    const p = parti(ms);
    return p.ora === 1 ? `all'${oraTonda(ms)}` : p.ora === 0 ? "a mezzanotte" : `alle ${oraTonda(ms)}`;
  };
  return a === b ? `verso ${g(a).replace("alle ", "le ").replace("all'", "l'").replace("a mezzanotte", "mezzanotte")}` : `${f(a)} ${g(b)}`;
}
function quartoPrima(ms) {
  return Math.floor(ms / 9e5) * 9e5;
}

// src/nucleo/fonti/csv.ts
function dataOra(s, istante2) {
  const t = s.trim();
  if (/^\d{10}$/.test(t)) return +t * 1e3;
  if (/^\d{13}$/.test(t)) return +t;
  if (/T.*(Z|[+-]\d\d:?\d\d)$/.test(t)) {
    const v = Date.parse(t);
    return Number.isFinite(v) ? v : null;
  }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(t);
  if (m) return controlla2(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[T ,]+(\d{1,2})[:.](\d{2})(?::\d{2})?)?$/.exec(t);
  if (m) return controlla2(+m[3], +m[2], +m[1], +(m[4] ?? 0), +(m[5] ?? 0));
  return null;
  function controlla2(a, me, g, o, mi) {
    return me < 1 || me > 12 || g < 1 || g > 31 || o > 23 || mi > 59 || g > new Date(Date.UTC(a, me, 0)).getUTCDate() ? null : istante2(a, me, g, o, mi);
  }
}

// src/nucleo/unita.ts
var UNITA = {
  pluviometro: { interna: "mm", nome: "Pluviometro", conv: { mm: (v) => v, "mm/h": (v) => v, in: (v) => v * 25.4, "in/h": (v) => v * 25.4, cm: (v) => v * 10 } },
  termoigrometro: { interna: "\xB0C", nome: "Termoigrometro schermato", conv: { "\xB0C": (v) => v, C: (v) => v, "\xB0F": (v) => (v - 32) * 5 / 9, F: (v) => (v - 32) * 5 / 9 } },
  temp_colture: { interna: "\xB0C", nome: "Temperatura vicino alle colture", conv: { "\xB0C": (v) => v, C: (v) => v, "\xB0F": (v) => (v - 32) * 5 / 9, F: (v) => (v - 32) * 5 / 9 } },
  temp_terreno: { interna: "\xB0C", nome: "Temperatura del terreno", conv: { "\xB0C": (v) => v, C: (v) => v, "\xB0F": (v) => (v - 32) * 5 / 9, F: (v) => (v - 32) * 5 / 9 } },
  umidita_terreno: { interna: "%", nome: "Umidit\xE0 del terreno", conv: { "%": (v) => v } },
  vento: { interna: "km/h", nome: "Vento", conv: { "km/h": (v) => v, "m/s": (v) => v * 3.6, mph: (v) => v * 1.609344, kn: (v) => v * 1.852 } },
  luce: { interna: "lx", nome: "Luce", conv: { lx: (v) => v, klx: (v) => v * 1e3, "W/m\xB2": (v) => v, "W/m2": (v) => v } },
  bagnatura: { interna: "%", nome: "Bagnatura fogliare", conv: { "%": (v) => v } }
};
function converti(tipo, v, unita) {
  const u = UNITA[tipo];
  if (!unita) return v;
  const f = u.conv[unita];
  return f ? Math.round(f(v) * 1e3) / 1e3 : null;
}

// src/nucleo/immagini.ts
function togliMetadati(b) {
  if (b[0] !== 255 || b[1] !== 216) return b;
  const pezzi = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 255) {
    const m = b[i + 1];
    if (m === 218) break;
    const n = b[i + 2] << 8 | b[i + 3];
    if (n < 2) break;
    if (m !== 225 && m !== 237 && m !== 254) pezzi.push(b.subarray(i, i + 2 + n));
    i += 2 + n;
  }
  pezzi.push(b.subarray(i));
  const r = new Uint8Array(pezzi.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of pezzi) {
    r.set(p, o);
    o += p.length;
  }
  return r;
}

// src/server/cripto.ts
var te = new TextEncoder();
var td = new TextDecoder();
var b64u = (b) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
var daB64u = (s) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const u = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
};
var casuale = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
var impronta = async (s) => b64u(await crypto.subtle.digest("SHA-256", te.encode(s)));
async function uguali(a, b) {
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", te.encode(a)), crypto.subtle.digest("SHA-256", te.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < 32; i++) d |= u[i] ^ v[i];
  return d === 0;
}
async function chiave(segreto) {
  const k = await crypto.subtle.importKey("raw", te.encode(segreto), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: te.encode("ortometeo"), info: te.encode("archivio") }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function cifra(segreto, v) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64u(iv) + "." + b64u(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await chiave(segreto), te.encode(v)));
}
async function decifra(segreto, v) {
  try {
    const [i, c] = v.split(".");
    return td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: daB64u(i) }, await chiave(segreto), daB64u(c)));
  } catch {
    return null;
  }
}

// src/nucleo/tipi.ts
var IMPOSTAZIONI = {
  nomeApp: "OrtoMeteo Cannara",
  luogo: { nome: "Cannara (PG)", lat: 42.9945, lon: 12.5822, quota: null, precisione: null, confermato: false },
  approssima: true,
  minConfronti: 30,
  correzioneDaStazione: false,
  margini: { favorevoli: 4, parziali: 2, sfavorevoli: 1, avvallamento: 1 },
  soglieGenerali: { raffica: 50, rafficaTrapianti: 39, pioggia24: 30, pioggiaOra: 10, vasoCaldo: 25 },
  notifiche: { attive: false, frequenza: "ogni_giorno", ora: "16:00", margineTramonto: 90, silenzioDa: "22:00", silenzioA: "07:00", urgentiInSilenzio: false },
  ia: false,
  servizio: ""
};

// src/nucleo/fonti/openmeteo.ts
var MODELLI = {
  italia_meteo_arpae_icon_2i: { nome: "ICON-2I", ente: "ItaliaMeteo / ARPAE", griglia: "2 km", giorni: 4, meta: "italia_meteo_arpae_icon_2i", nota: "Il pi\xF9 dettagliato sull\u2019Italia, fino a 72 ore.", famiglia: "icon", fine: true, base: 1 },
  meteofrance_arome_france: { nome: "AROME", ente: "M\xE9t\xE9o-France", griglia: "2,5 km", giorni: 3, meta: "meteofrance_arome_france0025", nota: "Dettagliato, fino a 48 ore.", famiglia: "arome", fine: true, base: 1 },
  meteoswiss_icon_ch1: { nome: "ICON-CH1", ente: "MeteoSwiss", griglia: "1 km", giorni: 3, meta: "meteoswiss_icon_ch1", nota: "Il pi\xF9 fitto di tutti, fino a 33 ore.", famiglia: "icon", fine: true, base: 1 },
  meteoswiss_icon_ch2: { nome: "ICON-CH2", ente: "MeteoSwiss", griglia: "2 km", giorni: 6, meta: "meteoswiss_icon_ch2", nota: "Dettagliato, fino a 5 giorni.", famiglia: "icon", fine: true, base: 1 },
  knmi_harmonie_arome_europe: { nome: "HARMONIE", ente: "KNMI", griglia: "5,5 km", giorni: 3, meta: "knmi_harmonie_arome_europe", nota: "Modello olandese per l\u2019Europa, fino a 60 ore.", famiglia: "arome", fine: true, base: 0.9 },
  dmi_harmonie_arome_europe: { nome: "HARMONIE DINI", ente: "DMI", griglia: "2 km", giorni: 3, meta: "dmi_harmonie_arome_europe", nota: "Modello danese per l\u2019Europa, fino a 60 ore.", famiglia: "arome", fine: true, base: 0.9 },
  dwd_icon_eu: { nome: "ICON-EU", ente: "DWD", griglia: "7 km", giorni: 6, meta: "dwd_icon_eu_native", nota: "Modello tedesco per l\u2019Europa, fino a 5 giorni.", famiglia: "icon", fine: false, base: 1 },
  meteofrance_arpege_europe: { nome: "ARPEGE", ente: "M\xE9t\xE9o-France", griglia: "11 km", giorni: 5, meta: "meteofrance_arpege_europe", nota: "Modello francese per l\u2019Europa, fino a 4 giorni.", famiglia: "arome", fine: false, base: 0.9 },
  ecmwf_ifs: { nome: "IFS", ente: "ECMWF", griglia: "9 km", giorni: 15, meta: "ecmwf_ifs", nota: "Modello fisico europeo, fino a 15 giorni.", famiglia: "ifs", fine: false, base: 1.6 },
  dwd_icon_global: { nome: "ICON", ente: "DWD", griglia: "11 km", giorni: 8, meta: "dwd_icon", nota: "Modello tedesco globale, fino a 7 giorni.", famiglia: "icon", fine: false, base: 1 },
  ukmo_global_deterministic_10km: { nome: "UKMO", ente: "Met Office", griglia: "10 km", giorni: 8, meta: "ukmo_global_deterministic_10km", nota: "Modello britannico globale, fino a 7 giorni.", famiglia: "ukmo", fine: false, base: 1.1 },
  cmc_gem_gdps: { nome: "GEM", ente: "ECCC Canada", griglia: "15 km", giorni: 11, meta: "cmc_gem_gdps", nota: "Modello canadese globale, fino a 10 giorni.", famiglia: "gem", fine: false, base: 0.8 },
  ncep_gfs_global: { nome: "GFS", ente: "NOAA", griglia: "13\u201325 km", giorni: 15, meta: "ncep_gfs013", nota: "Modello globale statunitense, fino a 16 giorni.", famiglia: "gfs", fine: false, base: 0.8 },
  jma_gsm: { nome: "GSM", ente: "JMA", griglia: "55 km", giorni: 11, meta: "jma_gsm", nota: "Modello giapponese globale, celle grandi: conta poco.", famiglia: "jma", fine: false, base: 0.5 },
  cma_grapes_global: { nome: "GRAPES", ente: "CMA", griglia: "15 km", giorni: 6, meta: "cma_grapes_global", nota: "Modello cinese globale, fino a 5 giorni.", famiglia: "cma", fine: false, base: 0.4 },
  met_norway: { nome: "Locationforecast", ente: "MET Norway", griglia: "punto", giorni: 10, meta: "", nota: "La previsione dell\u2019istituto norvegese, la stessa del sito yr.no.", famiglia: "ifs", fine: false, base: 1 },
  dwd_mosmix: { nome: "MOSMIX", ente: "DWD, tramite Bright Sky", griglia: "punto", giorni: 10, meta: "", nota: "Previsione tedesca corretta con la statistica di una stazione vicina.", famiglia: "mosmix", fine: false, base: 1 }
};
var ID_MODELLI = Object.keys(MODELLI);
var ID_OPENMETEO = ID_MODELLI.filter((m) => MODELLI[m].meta);
var ID_SERVIZIO = ["italia_meteo_arpae_icon_2i", "meteofrance_arome_france", "dwd_icon_eu", "ecmwf_ifs", "met_norway"];
var NOMI = {
  temp: "temperature_2m",
  ur: "relative_humidity_2m",
  rugiada: "dew_point_2m",
  pioggia: "precipitation",
  neve: "snowfall",
  nubi: "cloud_cover",
  vento: "wind_speed_10m",
  raffica: "wind_gusts_10m",
  rad: "shortwave_radiation",
  et0: "et0_fao_evapotranspiration",
  tsuolo: "soil_temperature_0cm",
  usuolo: "soil_moisture_0_to_1cm",
  prob: "precipitation_probability",
  codice: "weather_code"
};
var SUOLO = ["italia_meteo_arpae_icon_2i", "ecmwf_ifs", "dwd_icon_eu"];
var ALTRE = { met_norway: ["temp", "ur", "rugiada", "pioggia", "neve", "nubi", "vento", "codice"], dwd_mosmix: ["temp", "ur", "rugiada", "pioggia", "neve", "nubi", "vento", "raffica", "prob", "codice"] };
function variabili(m) {
  return ALTRE[m] ?? Object.keys(NOMI).filter((v) => !((v === "tsuolo" || v === "usuolo") && !SUOLO.includes(m)) && !(v === "prob" && m !== "ecmwf_ifs") && !(m === "jma_gsm" && (v === "raffica" || v === "rad" || v === "et0")));
}
var ORIGINE_METEO = "https://api.open-meteo.com";
function urlPrevisione(m, lat, lon, quota, passati = 7, origine = ORIGINE_METEO, giorni = MODELLI[m].giorni, altri = 3) {
  const p = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: variabili(m).map((v) => NOMI[v]).join(","),
    models: m,
    forecast_days: String(giorni),
    past_days: String(m === "ecmwf_ifs" ? passati : altri),
    timeformat: "unixtime",
    timezone: "GMT",
    wind_speed_unit: "kmh"
  });
  if (quota != null) p.set("elevation", String(quota));
  return `${origine}/v1/forecast?${p}`;
}
var urlMeta = (m, origine = ORIGINE_METEO) => `${origine}/data/${MODELLI[m].meta}/static/meta.json`;
function peso(nVar, giorni) {
  return Math.max(1, nVar / 10) * Math.max(1, giorni / 14);
}
function leggiPrevisione(j, m, scaricata, emissione) {
  const h = j?.hourly;
  if (!h || !Array.isArray(h.time) || !h.time.length) throw new Error(j?.reason ? `Open-Meteo: ${j.reason}` : "Open-Meteo: risposta senza dati orari");
  const tempi = h.time;
  if (typeof tempi[0] !== "number") throw new Error("Open-Meteo: orari in formato inatteso");
  for (let i = 1; i < tempi.length; i++) if (tempi[i] - tempi[i - 1] !== 3600) throw new Error("Open-Meteo: serie oraria non continua");
  const s = { modello: m, emissione, scaricata, quota: typeof j.elevation === "number" ? j.elevation : null, t0: tempi[0] * 1e3, n: tempi.length, var: {} };
  for (const v of variabili(m)) {
    const a = h[NOMI[v]] ?? h[`${NOMI[v]}_${m}`];
    if (Array.isArray(a) && a.some((x) => typeof x === "number")) s.var[v] = a.map((x) => typeof x === "number" && Number.isFinite(x) ? x : null);
  }
  if (!s.var.temp) throw new Error(`Open-Meteo: ${MODELLI[m].nome} senza temperatura per questo punto`);
  let fine = s.n;
  while (fine > 0 && s.var.temp[fine - 1] == null) fine--;
  if (fine < s.n) {
    s.n = fine;
    for (const k of Object.keys(s.var)) s.var[k] = s.var[k].slice(0, fine);
  }
  return s;
}
function leggiEmissione(j, ora) {
  const t = j?.last_run_initialisation_time;
  return typeof t === "number" && t > 1e9 && ora - t * 1e3 < 72 * ORA ? t * 1e3 : null;
}
var valore = (s, v, t) => {
  const i = Math.round((t - s.t0) / ORA);
  return i >= 0 && i < s.n ? s.var[v]?.[i] ?? null : null;
};

// src/nucleo/fonti/quote.ts
var T = `42.94403,12.63867=212;43.06102,12.54195=189;43.04444,12.65833=753;42.94992,12.69172=229;43.06806,12.69861=705;43.10277,12.53751=212;43.0089,12.42546=170;42.8675,12.55833=312;43.14401,12.56509=233;43.1072,12.4356=297;43.12695,12.43469=191;43.105,12.37194=294;43.11333,12.785=504;42.82,12.68833=240;43.17722,12.65972=696;43.11361,12.37667=348;43.18806,12.59611=334;42.91649,12.33732=167;42.96955,12.29143=191;42.94194,12.28806=186;42.77472,12.52389=330;42.75,12.67111=346;42.77694,12.405=315;43.18,12.33833=423;42.755,12.73861=346;43.26028,12.68083=347;43.24083,12.78139=596;43.28472,12.53056=524;42.70694,12.50528=230;43.25977,12.38177=239;42.87556,12.20056=511;42.83983,12.9477=397;42.67028,12.65417=773;43.305,12.41917=520;42.6775,12.43694=482;43.1167,12.1417=285;43.11639,12.13694=291;43.34667,12.56583=470;42.70713,12.26381=156;43.18333,12.14167=258;42.64694,12.77361=598;43.04889,12.05917=267;42.60889,12.54056=300;42.6081,12.5428=284;43.375,12.72917=1091;42.93889,12.0275=513;43.4064,12.6589=646;43.12556,12.04028=265;42.89595,12.02092=241;42.72508,12.13591=109;42.71639,13.03111=609;42.78861,13.09944=615;42.55967,12.65037=123;42.64667,12.94889=932;42.55111,12.54278=105;43.43194,12.46111=638;42.71611,12.10639=269;42.55694,12.41694=322;43.3475,12.15917=299;42.53227,12.77353=373;43.16111,11.95278=297;42.75,13.19444=1434;43.45667,12.23833=289;43.51592,12.35595=736;42.98,12.32=220;43.01246,12.19865=228;43.25,12.77=468;42.97386,12.08164=331;43.13171,12.04229=261;42.87347,12.01516=250;42.86026,12.01229=388;43.04944,11.96143=249;43.02156,11.93772=358;42.52092,12.61282=259;42.96422,11.90034=346;43.02049,11.89145=357;42.94089,11.87056=1022;43.116,11.86165=292;43.03055,12.9175=756;43.11957,12.95295=668;42.98368,12.99405=956;43.19405,12.90042=471;43.15903,12.97075=470;43.18112,12.97333=442;43.3103,12.8242=476;43.25313,12.94332=561;43.07257,13.0869=414;43.1461,13.0661=496;43.33027,12.90403=354;42.9436,13.1425=730;43.0347,13.156=746;42.88622,13.16578=996;42.9119,13.1892=1911;42.9539,13.205=1798;42.8736,13.205=1792;43.46707,12.64052=393;43.42498,12.85635=303;42.9911,13.2392=1348;43.0067,13.2417=1353;43.4711,12.7264=679;43.43372,12.90434=250;43.22954,13.18845=221;43.40635,12.98029=190;42.895,13.27=1737;43.3886,13.0417=605;43.51215,12.55335=397;43.08003,13.28157=469;43.36842,13.07953=596;43.5153,12.62183=1097;42.9181,13.2989=1227;42.73848,13.23818=847;43.3158,13.1886=526;43.27486,12.0878=916;43.2692,11.99636=427;43.08453,11.84632=341;42.57611,12.20333=177;42.57611,12.96583=932;42.62694,12.10167=453;42.52528,12.86417=901;42.57611,13.01694=885;42.49139,12.79639=372;42.66083,11.98278=464`;
var MAPPA = new Map(T.split(";").map((x) => {
  const [k, v] = x.split("=");
  return [k, +v];
}));
var DICHIARATE = { Bevagna: 205, "Bastia Umbra": 197, "La Bolsella": 696, Foligno: 222, Armenzano: 725, Petrignano: 210, "Ponte Nuovo di Torg.": 182, Bastardo: 325, Pianello: 249, "La Bruna": 247 };
var quotaStazione = (rete, nome, lat, lon) => (rete === "dpcn-umbria" ? DICHIARATE[nome] : void 0) ?? MAPPA.get(`${lat},${lon}`) ?? null;
var STAZIONI_QUOTATE = MAPPA.size;

// src/nucleo/fonti/meteohub.ts
var ORIGINE_METEOHUB = "https://meteohub.agenziaitaliameteo.it";
var utc = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
var PRODOTTI = { termo: "B12101 or B13003", temp: "B12101", pioggia: "B13011", vento: "B11001 or B11002 or B11041", rad: "B14198" };
function urlOsservazioni(f, da, a, lat, lon, raggioKm, origine = ORIGINE_METEOHUB) {
  const dLat = raggioKm / 111.2, dLon = raggioKm / (111.2 * Math.cos(lat * Math.PI / 180));
  const p = new URLSearchParams({
    q: `reftime: >=${utc(da)},<=${utc(a)};product:${PRODOTTI[f]};license:CCBY_COMPLIANT`,
    lonmin: (lon - dLon).toFixed(3),
    latmin: (lat - dLat).toFixed(3),
    lonmax: (lon + dLon).toFixed(3),
    latmax: (lat + dLat).toFixed(3)
  });
  return `${origine}/api/observations?${p}`;
}
var CODICI = {
  B12101: { var: "temp", conv: (v) => Math.round((v - 273.15) * 10) / 10, lev: "103,2000,0,0" },
  B13003: { var: "ur", conv: (v) => v, lev: "103,2000,0,0" },
  B11001: { var: "direzione", conv: (v) => v, lev: "103,10000,0,0" },
  B11002: { var: "vento", conv: (v) => Math.round(v * 36) / 10, lev: "103,10000,0,0" },
  B11041: { var: "raffica", conv: (v) => Math.round(v * 36) / 10, lev: "103,10000,0,0" },
  B14198: { var: "rad", conv: (v) => v, lev: "1,0,0,0" }
};
function leggiOsservazioni(j) {
  if (!j || !Array.isArray(j.data)) throw new Error("MeteoHub: risposta in formato inatteso");
  const stazioni = [], osservazioni = [];
  for (const d of j.data) {
    const s = d?.stat;
    if (!s || typeof s.lat !== "number" || typeof s.lon !== "number") continue;
    const det = (k) => (s.details ?? []).find((x) => x.var === k)?.val;
    const id = `${s.net}:${s.lat},${s.lon}`;
    const nome = String(det("B01019") ?? s.ident ?? "Senza nome");
    stazioni.push({ id, nome, rete: String(s.net), lat: s.lat, lon: s.lon, quota: typeof det("B07030") === "number" ? det("B07030") : quotaStazione(String(s.net), nome, s.lat, s.lon) });
    let pioggia = null;
    for (const p of d.prod ?? []) {
      if (p.var === "B13011") {
        const m = /^1,0,(\d+)$/.exec(p.trange ?? "");
        if (!m) continue;
        const passo2 = +m[1];
        if (passo2 > 0 && passo2 <= 3600 && (!pioggia || p.val.length * passo2 > pioggia.val.length * pioggia.passo)) pioggia = { passo: passo2, val: p.val };
        continue;
      }
      const c = CODICI[p.var];
      if (!c || p.lev !== c.lev) continue;
      for (const v of p.val ?? []) {
        const t = Date.parse(v.ref + "Z");
        if (!Number.isFinite(t) || typeof v.val !== "number") continue;
        osservazioni.push({ st: id, var: c.var, t, v: c.conv(v.val), q: v.rel === 0 ? "sospetta" : "valida", ...v.rel === 0 ? { motivo: "Segnalata come poco affidabile dalla fonte" } : {} });
      }
    }
    if (pioggia) osservazioni.push(...oreDiPioggia(id, pioggia.passo, pioggia.val));
  }
  return { stazioni, osservazioni };
}
function oreDiPioggia(st, passo2, val) {
  const visti = /* @__PURE__ */ new Set(), ore = /* @__PURE__ */ new Map();
  for (const v of val) {
    const t = Date.parse(v.ref + "Z");
    if (!Number.isFinite(t) || typeof v.val !== "number" || visti.has(t)) continue;
    visti.add(t);
    const k = Math.ceil(t / ORA) * ORA, o = ore.get(k) ?? { mm: 0, s: 0, dubbio: false };
    if (v.val < 0 || v.val > 200) {
      o.dubbio = true;
      ore.set(k, o);
      continue;
    }
    o.mm += v.val;
    o.s += passo2;
    if (v.rel === 0) o.dubbio = true;
    ore.set(k, o);
  }
  return [...ore].map(([t, o]) => ({ st, var: "pioggia", t, v: Math.round(o.mm * 10) / 10, dur: Math.min(3600, o.s), q: o.dubbio ? "sospetta" : "valida" }));
}

// src/nucleo/sole.ts
var R = Math.PI / 180;
function sole(lat, lon, dataIso) {
  const [a, m, g] = dataIso.split("-").map(Number);
  const base = Date.UTC(a, m - 1, g);
  const calcola = (segno) => {
    let frazione = 0.5 - lon / 360 + segno * 0.25;
    for (let i = 0; i < 3; i++) {
      const jd = (base + frazione * GIORNO) / GIORNO + 24405875e-1;
      const T2 = (jd - 2451545) / 36525;
      const L0 = (280.46646 + T2 * (36000.76983 + 3032e-7 * T2)) % 360;
      const M = 357.52911 + T2 * (35999.05029 - 1537e-7 * T2);
      const e = 0.016708634 - T2 * (42037e-9 + 1267e-10 * T2);
      const C = Math.sin(M * R) * (1.914602 - T2 * (4817e-6 + 14e-6 * T2)) + Math.sin(2 * M * R) * (0.019993 - 101e-6 * T2) + Math.sin(3 * M * R) * 289e-6;
      const om = 125.04 - 1934.136 * T2;
      const lam = L0 + C - 569e-5 - 478e-5 * Math.sin(om * R);
      const eps = 23 + (26 + (21.448 - T2 * (46.815 + T2 * (59e-5 - T2 * 1813e-6))) / 60) / 60 + 256e-5 * Math.cos(om * R);
      const dec = Math.asin(Math.sin(eps * R) * Math.sin(lam * R)) / R;
      const y = Math.tan(eps / 2 * R) ** 2;
      const eqt = 4 / R * (y * Math.sin(2 * L0 * R) - 2 * e * Math.sin(M * R) + 4 * e * y * Math.sin(M * R) * Math.cos(2 * L0 * R) - 0.5 * y * y * Math.sin(4 * L0 * R) - 1.25 * e * e * Math.sin(2 * M * R));
      const cosH = (Math.cos(90.833 * R) - Math.sin(lat * R) * Math.sin(dec * R)) / (Math.cos(lat * R) * Math.cos(dec * R));
      const H = Math.acos(Math.max(-1, Math.min(1, cosH))) / R;
      frazione = (720 - 4 * lon - eqt + segno * 4 * H) / 1440;
    }
    return base + frazione * GIORNO;
  };
  return { alba: calcola(-1), tramonto: calcola(1) };
}
function distanzaKm(lat1, lon1, lat2, lon2) {
  const h = Math.sin((lat2 - lat1) * R / 2) ** 2 + Math.cos(lat1 * R) * Math.cos(lat2 * R) * Math.sin((lon2 - lon1) * R / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// src/nucleo/analisi.ts
var RAGGI = { attuali: 60, storico: 30, pioggia: 15, servizio: 30 };
var TARATURA = { distanza: 9, dislivello: 95, tipico: -65e-4, larga: 22 };
var VICINANZA_MINIMA = 0.15;
function mediaPesata(v, w) {
  let s = 0, t = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i] * w[i];
    t += w[i];
  }
  return t > 0 ? s / t : null;
}
function quantilePesato(v, w, p) {
  if (!v.length) return null;
  const i = v.map((_, k) => k).sort((a, b) => v[a] - v[b]);
  let tot = 0;
  for (const x of w) tot += x;
  if (!(tot > 0)) return null;
  let c = 0, vp = v[i[0]], cp = -Infinity;
  for (const k of i) {
    const q = (c + w[k] / 2) / tot;
    if (q >= p) return cp === -Infinity || q === cp ? v[k] : vp + (v[k] - vp) * (p - cp) / (q - cp);
    c += w[k];
    vp = v[k];
    cp = q;
  }
  return vp;
}
var medianaPesata = (v, w) => quantilePesato(v, w, 0.5);
var vicinanza = (d, dz) => 1 / (1 + (d / TARATURA.distanza) ** 2) ** 2 * Math.exp(-((dz / TARATURA.dislivello) ** 2) / 2);
var fiduciaRete = (rete) => rete === "mnw" ? 0.7 : 1;
function stima(l, z0) {
  if (!l.length) return null;
  const T2 = TARATURA, r = l.filter((x) => Math.abs(x.z - z0) <= 700), g = r.map((x) => x.fiducia / (1 + (x.d / T2.larga) ** 2));
  let sw = 0, sz = 0, sv = 0, a = 0, b = 0;
  r.forEach((x, i) => {
    sw += g[i];
    sz += g[i] * x.z;
    sv += g[i] * x.v;
  });
  const mz = sz / (sw || 1), mv = sv / (sw || 1);
  r.forEach((x, i) => {
    a += g[i] * (x.z - mz) * (x.v - mv);
    b += g[i] * (x.z - mz) ** 2;
  });
  const freno = 2160 * Math.max(1, sw), k = r.length < 4 ? T2.tipico : Math.max(-0.012, Math.min(0.015, (a + freno * T2.tipico) / (b + freno)));
  const val = l.map((x) => x.v + k * (z0 - x.z)), base = l.map((x) => x.fiducia * vicinanza(x.d, x.z - z0)), somma2 = base.reduce((x, y) => x + y, 0);
  if (!(somma2 > 0)) return null;
  const med = medianaPesata(val, base), sc = Math.max(1, medianaPesata(val.map((v) => Math.abs(v - med)), base) * 1.5), w = base.map((x, i) => x * Math.min(1, 2 * sc / Math.max(1e-6, Math.abs(val[i] - med)))), tot = w.reduce((x, y) => x + y, 0);
  const pesi = /* @__PURE__ */ new Map(), valori = /* @__PURE__ */ new Map();
  l.forEach((x, i) => {
    pesi.set(x.id, w[i] / tot);
    valori.set(x.id, val[i]);
  });
  return { v: mediaPesata(val, w), gradiente: k, n: l.length, vicinanza: somma2, pesi, valori };
}
function analisiOraria(stazioni, oss, lat, lon, z0, da, a) {
  const s = new Map(stazioni.filter((x) => x.quota != null).map((x) => [x.id, { z: x.quota, d: distanzaKm(lat, lon, x.lat, x.lon), f: fiduciaRete(x.rete) }])), ore = /* @__PURE__ */ new Map();
  for (const o of oss) {
    if (o.var !== "temp" || o.q !== "valida" || o.t < da - ORA / 2 || o.t > a) continue;
    const t = Math.round(o.t / ORA) * ORA, sc = Math.abs(o.t - t);
    if (sc > 16 * 6e4 || t > a || !s.has(o.st)) continue;
    let m = ore.get(t);
    if (!m) ore.set(t, m = /* @__PURE__ */ new Map());
    const v = m.get(o.st);
    if (!v || sc < v.sc) m.set(o.st, { v: o.v, sc });
  }
  const out = /* @__PURE__ */ new Map();
  for (const [t, m] of [...ore].sort((x, y) => x[0] - y[0])) {
    if (m.size < 3) continue;
    const r = stima([...m].map(([id, o]) => {
      const x = s.get(id);
      return { id, v: o.v, z: x.z, d: x.d, fiducia: x.f };
    }), z0);
    if (r && r.vicinanza >= VICINANZA_MINIMA) out.set(t, r.v);
  }
  return out;
}
function pioggiaAlCampo(stazioni, oss, lat, lon) {
  const s = new Map(stazioni.map((x) => [x.id, { d: distanzaKm(lat, lon, x.lat, x.lon), nome: x.nome, f: fiduciaRete(x.rete) }])), ore = /* @__PURE__ */ new Map(), nomi = /* @__PURE__ */ new Map();
  for (const o of oss) {
    if (o.var !== "pioggia" || o.q !== "valida" || (o.dur ?? 3600) < 3e3) continue;
    const x = s.get(o.st);
    if (!x || x.d > RAGGI.pioggia) continue;
    let m = ore.get(o.t);
    if (!m) ore.set(o.t, m = { v: [], w: [] });
    m.v.push(o.v);
    m.w.push(x.f / (1 + (x.d / 5) ** 2) ** 1.5);
    nomi.set(x.nome, x.d);
  }
  return { ore: [...ore].sort((a, b) => a[0] - b[0]).map(([t, m]) => ({ t, mm: Math.round(mediaPesata(m.v, m.w) * 100) / 100 })), stazioni: [...nomi].sort((a, b) => a[1] - b[1]).map((x) => x[0]) };
}
var es = (t) => Math.exp(17.625 * t / (243.04 + t));
var rugiadaDa = (t, ur) => {
  const g = Math.log(Math.max(1, Math.min(100, ur)) / 100) + 17.625 * t / (243.04 + t);
  return 243.04 * g / (17.625 - g);
};
var umiditaDa = (t, td2) => Math.max(1, Math.min(100, 100 * es(Math.min(td2, t)) / es(t)));

// src/nucleo/fonti/altre.ts
var ORIGINE_NORVEGIA = "https://api.met.no";
var urlNorvegia = (lat, lon, quota, origine = ORIGINE_NORVEGIA) => `${origine}/weatherapi/locationforecast/2.0/complete?lat=${+lat.toFixed(4)}&lon=${+lon.toFixed(4)}${quota == null ? "" : `&altitude=${Math.round(quota)}`}`;
var num = (x) => typeof x === "number" && Number.isFinite(x) ? x : null;
var vuote = (k, n) => Object.fromEntries(k.map((v) => [v, Array(n).fill(null)]));
function leggiNorvegia(j, scaricata, quota, scade = null) {
  const p = j?.properties?.timeseries;
  if (!Array.isArray(p) || p.length < 2) throw new Error("MET Norway: risposta senza previsioni");
  const passi = p.map((x) => ({ t: Date.parse(x.time), d: x.data })).filter((x) => x.t % ORA === 0 && num(x.d?.instant?.details?.air_temperature) != null);
  if (passi.length < 2) throw new Error("MET Norway: formato inatteso");
  const t0 = passi[0].t, n = Math.round((passi[passi.length - 1].t - t0) / ORA) + 1, v = vuote(["temp", "ur", "rugiada", "pioggia", "neve", "nubi", "vento", "codice"], n);
  const CAMPI = [["temp", "air_temperature", 1], ["ur", "relative_humidity", 1], ["rugiada", "dew_point_temperature", 1], ["nubi", "cloud_area_fraction", 1], ["vento", "wind_speed", 3.6]];
  for (let i = 0; i < passi.length; i++) {
    const a = passi[i], b = passi[i + 1], h = b ? Math.round((b.t - a.t) / ORA) : 0, i0 = Math.round((a.t - t0) / ORA), ia = a.d.instant.details;
    for (const [k, nome, f] of CAMPI) {
      const x = num(ia[nome]);
      if (x == null) continue;
      v[k][i0] = Math.round(x * f * 10) / 10;
      const y = b ? num(b.d.instant.details[nome]) : null;
      if (y != null && h > 1 && h <= 6) for (let q = 1; q < h; q++) v[k][i0 + q] = Math.round((x + (y - x) * q / h) * f * 10) / 10;
    }
    if (!b || h < 1 || h > 6) continue;
    const s = h === 1 ? a.d.next_1_hours : a.d.next_6_hours ?? a.d.next_1_hours, mm2 = num(s?.details?.precipitation_amount), sim = String(s?.summary?.symbol_code ?? "");
    for (let q = 1; q <= h; q++) {
      const i1 = i0 + q;
      if (mm2 != null) {
        v.pioggia[i1] = Math.round(mm2 / h * 100) / 100;
        v.neve[i1] = /snow/.test(sim) ? Math.round(mm2 / h * 70) / 100 : /sleet/.test(sim) ? Math.round(mm2 / h * 30) / 100 : 0;
      }
      if (sim) v.codice[i1] = /thunder/.test(sim) ? 95 : /fog/.test(sim) ? 45 : 1;
    }
    if (h === 6 && s) {
      const mx = num(s.details?.air_temperature_max), mn = num(s.details?.air_temperature_min), tr = [...v.temp.slice(i0, i0 + 6), num(b.d.instant.details.air_temperature)].filter((x) => x != null);
      if (mx != null && mx > Math.max(...tr)) v.temp[i0 + 2] = mx;
      if (mn != null && mn < Math.min(...tr)) v.temp[i0 + 4] = mn;
    }
  }
  const em = Date.parse(j.properties?.meta?.updated_at ?? "");
  return { modello: "met_norway", emissione: Number.isFinite(em) ? em : null, scaricata, quota, t0, n, var: v, ...scade ? { scade } : {} };
}

// src/nucleo/statistica.ts
function numeri(a) {
  const r = [];
  for (const v of a) if (typeof v === "number" && Number.isFinite(v)) r.push(v);
  return r;
}
function quantile(a, p) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * p, b = Math.floor(i);
  return s[b] + (s[Math.min(b + 1, s.length - 1)] - s[b]) * (i - b);
}
var mediana = (a) => quantile(a, 0.5);
var somma = (a) => a.reduce((x, y) => x + y, 0);
var minimo = (a) => a.length ? Math.min(...a) : null;
var massimo = (a) => a.length ? Math.max(...a) : null;
var arrotonda = (v, d = 1) => {
  const k = 10 ** d;
  return Math.round(v * k) / k;
};

// src/nucleo/qualita.ts
var LIMITI = { temp: [-30, 48], ur: [0, 100], pioggia: [0, 200], vento: [0, 200], raffica: [0, 250], direzione: [0, 360], rad: [0, 1400], usuolo: [0, 100], tsuolo: [-20, 60], luce: [0, 2e5], bagnatura: [0, 100], batteria: [0, 100] };
function controlla(serie, ora) {
  const out = [];
  const s = [...serie].sort((a, b) => a.t - b.t);
  let ultimo = null, inizioUguali = 0;
  for (const o of s) {
    const x = { ...o };
    const segna = (q, m) => {
      if (x.q === "valida" || x.q === "sospetta" && q === "scartata") {
        x.q = q;
        x.motivo = m;
      }
    };
    if (out.length && out[out.length - 1].t === x.t) {
      if (out[out.length - 1].v === x.v) continue;
      segna("scartata", "Due letture diverse per lo stesso orario");
    }
    const [lo, hi] = LIMITI[x.var] ?? [-Infinity, Infinity];
    if (!Number.isFinite(x.v) || x.v < lo || x.v > hi) segna("scartata", "Valore fuori dai limiti fisici");
    if (x.t > ora + 10 * 6e4) segna("scartata", "Orario nel futuro");
    if (ultimo && x.q !== "scartata") {
      const dt = (x.t - ultimo.t) / ORA;
      if (x.var === "temp" && dt > 0 && dt <= 1 && Math.abs(x.v - ultimo.v) > 8) segna("sospetta", `Salto di ${Math.abs(x.v - ultimo.v).toFixed(1)} \xB0C in meno di un\u2019ora`);
      if (x.v !== ultimo.v) inizioUguali = x.t;
      else if (x.var === "temp" && x.t - inizioUguali >= 6 * ORA) segna("sospetta", "Valore identico da oltre 6 ore: sensore forse bloccato");
    } else if (!ultimo) inizioUguali = x.t;
    if (x.q !== "scartata") ultimo = x;
    out.push(x);
  }
  return out;
}
function confrontaVicine(o, vicine) {
  if (o.var !== "temp" || o.q === "scartata" || vicine.length < 2) return o;
  const m = mediana(vicine);
  if (Math.abs(o.v - m) > 10) return { ...o, q: "sospetta", motivo: `Lontana ${Math.abs(o.v - m).toFixed(1)} \xB0C dalle stazioni vicine` };
  if (o.q === "sospetta" && Math.abs(o.v - m) <= 4) return { ...o, q: "valida", motivo: "Valore insolito confermato dalle stazioni vicine" };
  return o;
}
function daContatore(letture) {
  const s = [...letture].sort((a, b) => a.t - b.t), r = { intervalli: [], doppioni: 0, azzeramenti: 0 };
  let p = null;
  for (const l of s) {
    if (!Number.isFinite(l.v) || l.v < 0) continue;
    if (p && l.t === p.t) {
      r.doppioni++;
      continue;
    }
    if (p) {
      let mm2 = l.v - p.v, motivo;
      if (mm2 < 0) {
        r.azzeramenti++;
        mm2 = l.v;
        motivo = "Contatore azzerato: conta solo la pioggia dopo l\u2019azzeramento";
      }
      mm2 = Math.round(mm2 * 100) / 100;
      const h = (l.t - p.t) / ORA, troppo = mm2 / Math.max(h, 1 / 12) > 200;
      r.intervalli.push({ da: p.t, a: l.t, mm: mm2, q: troppo ? "scartata" : "valida", ...troppo ? { motivo: "Aumento impossibile per la pioggia reale" } : motivo ? { motivo } : {} });
    }
    p = l;
  }
  return r;
}
function daIntervalli(letture, passoMin) {
  const visti = /* @__PURE__ */ new Set(), r = { intervalli: [], doppioni: 0, azzeramenti: 0 };
  for (const l of [...letture].sort((a, b) => a.t - b.t)) {
    if (!Number.isFinite(l.v) || l.v < 0) continue;
    if (visti.has(l.t)) {
      r.doppioni++;
      continue;
    }
    visti.add(l.t);
    const troppo = l.v / Math.max(passoMin / 60, 1 / 12) > 200;
    r.intervalli.push({ da: l.t - passoMin * 6e4, a: l.t, mm: l.v, q: troppo ? "scartata" : "valida", ...troppo ? { motivo: "Intensit\xE0 impossibile" } : {} });
  }
  return r;
}
function daIntensita(letture, passoMin) {
  const s = [...letture].sort((a, b) => a.t - b.t), r = { intervalli: [], doppioni: 0, azzeramenti: 0 };
  for (let i = 0; i < s.length; i++) {
    const l = s[i];
    if (i && s[i - 1].t === l.t) {
      r.doppioni++;
      continue;
    }
    if (!Number.isFinite(l.v) || l.v < 0) continue;
    const fine = Math.min(s[i + 1]?.t ?? l.t + passoMin * 6e4, l.t + 2 * passoMin * 6e4);
    r.intervalli.push({ da: l.t, a: fine, mm: Math.round(l.v * (fine - l.t) / ORA * 100) / 100, q: l.v > 200 ? "scartata" : "valida" });
  }
  return r;
}
function pioggiaSensore(s, letture) {
  const c = letture.map((l) => ({ t: l.t, v: l.v * s.calScala + s.calScarto }));
  return s.modoPioggia === "contatore" ? daContatore(c) : s.modoPioggia === "intensita" ? daIntensita(c, s.frequenzaMin) : daIntervalli(c, s.frequenzaMin);
}
function statoSensore(s, ultima, ora) {
  if (s.inPausa) return "in_pausa";
  if (ultima == null) return "mai_letto";
  const r = (ora - ultima) / 6e4;
  return r <= Math.max(30, s.frequenzaMin * 3) ? "attivo" : r <= Math.max(180, s.frequenzaMin * 12) ? "in_ritardo" : "offline";
}

// src/nucleo/pesatura.ts
var ORE_MINIME = 24;
var ORE_CONFRONTO = 72;
var TAU = 6;
var TETTO_FAMIGLIA = 0.45;
var PREMIO_FINE = 1.3;
function tara(serie, misure2, ora, quota = null) {
  const voci = {}, e = /* @__PURE__ */ new Map();
  let ore = 0;
  for (const s of serie) {
    const dq = corrediQuota(s, quota);
    let q = 0, a = 0, n = 0;
    for (const [t, v] of misure2) {
      if (t > ora || t < ora - (ORE_CONFRONTO + 1) * ORA) continue;
      const p = valore(s, "temp", t);
      if (p == null) continue;
      const d = p - dq - v;
      q += d * d;
      a += Math.abs(d);
      n++;
    }
    if (n) e.set(s.modello, { mse: q / n, mae: a / n, n });
    ore = Math.max(ore, n);
  }
  const premio = (m) => MODELLI[m].fine ? PREMIO_FINE : 1, tarati = serie.filter((s) => (e.get(s.modello)?.n ?? 0) >= ORE_MINIME), w = /* @__PURE__ */ new Map();
  for (const s of tarati) w.set(s.modello, premio(s.modello) / (e.get(s.modello).mse + 0.25));
  const tipico = mediana([...w.values()]);
  for (const s of serie) if (!w.has(s.modello)) w.set(s.modello, tipico != null ? 0.8 * tipico : MODELLI[s.modello].base * premio(s.modello));
  if (w.size >= 6) for (let i = 0; i < 20; i++) {
    let tot = 0;
    const f = /* @__PURE__ */ new Map();
    for (const [m, x] of w) {
      tot += x;
      f.set(MODELLI[m].famiglia, (f.get(MODELLI[m].famiglia) ?? 0) + x);
    }
    for (const [m, x] of w) {
      const q = f.get(MODELLI[m].famiglia) / tot;
      if (q > TETTO_FAMIGLIA) w.set(m, x * TETTO_FAMIGLIA / q);
    }
  }
  const media2 = [...w.values()].reduce((a, b) => a + b, 0) / (w.size || 1);
  for (const [m, x] of w) {
    const r = e.get(m);
    voci[m] = { breve: x / media2, lungo: MODELLI[m].base, errore: r && r.n >= ORE_MINIME ? Math.round(r.mae * 100) / 100 : null, ore: r?.n ?? 0 };
  }
  return { il: ora, ore, voci };
}
function pesoA(s, t) {
  const p = s.pesi;
  if (!p) return 1;
  const k = Math.max(0, Math.min(1, (t - p.ora - GIORNO) / (4 * GIORNO)));
  return p.breve + (p.lungo - p.breve) * k;
}
function interpola(s, k, t) {
  const t0 = Math.floor(t / ORA) * ORA, a = valore(s, k, t0);
  if (t === t0) return a;
  const b = valore(s, k, t0 + ORA);
  return a == null || b == null ? a ?? b : a + (b - a) * (t - t0) / ORA;
}
var corrediQuota = (s, quota) => quota == null || s.quota == null ? 0 : TARATURA.tipico * (s.quota - quota);
var eta = (s, ora) => Math.max(0.05, Math.exp(-Math.max(0, (ora - s.scaricata) / ORA - 12) / 24));
function attesa(serie, tar, quota, ora) {
  let a = 0, w = 0;
  for (const s of serie) {
    const v = interpola(s, "temp", ora), p = (tar.voci[s.modello]?.breve ?? 1) * eta(s, ora);
    if (v != null) {
      a += (v - corrediQuota(s, quota)) * p;
      w += p;
    }
  }
  return w > 0 ? a / w : null;
}
function prepara2(serie, tar, m, ora) {
  return serie.map((s) => {
    const temp = s.var.temp;
    if (!temp) return s;
    const T2 = temp.slice(), dq = corrediQuota(s, m.quota), i0 = (t) => Math.round((t - s.t0) / ORA), v = tar?.voci[s.modello], var2 = { ...s.var, temp: T2 };
    if (Math.abs(dq) >= 0.05) {
      for (let i = 0; i < T2.length; i++) if (T2[i] != null) T2[i] = T2[i] - dq;
    }
    const td2 = s.var.rugiada?.slice() ?? null, base = { ...s, var: var2 };
    if (m.adesso) {
      const a = interpola(base, "temp", ora), b = td2 ? interpola(s, "rugiada", ora) : null, d = a == null ? 0 : m.adesso.temp - a, e = b == null || m.adesso.rugiada == null ? 0 : m.adesso.rugiada - b;
      for (let i = Math.max(0, i0(ora - 12 * ORA)); i < Math.min(s.n, i0(ora + 36 * ORA)); i++) {
        const f = Math.exp(-Math.max(0, Math.abs(s.t0 + i * ORA - ora) - ORA / 2) / (TAU * ORA));
        if (T2[i] != null) T2[i] = T2[i] + d * f;
        if (td2 && td2[i] != null) td2[i] = td2[i] + e * f;
      }
    }
    for (const [t, x] of m.passate) {
      const i = i0(t);
      if (t <= ora && i >= 0 && i < s.n && T2[i] != null) T2[i] = x;
    }
    if (m.pioggia.length && s.var.pioggia) {
      const p = s.var.pioggia.slice();
      for (const x of m.pioggia) {
        const i = i0(x.t);
        if (x.t <= ora && i >= 0 && i < s.n && p[i] != null) p[i] = x.mm;
      }
      var2.pioggia = p;
    }
    if (td2) {
      var2.rugiada = td2;
      const ur = s.var.ur ? s.var.ur.slice() : null;
      for (let i = 0; i < T2.length; i++) {
        if (T2[i] == null || td2[i] == null) continue;
        if (td2[i] > T2[i]) td2[i] = T2[i];
        if (ur && (T2[i] !== temp[i] || td2[i] !== s.var.rugiada[i])) ur[i] = Math.round(umiditaDa(T2[i], td2[i]));
      }
      if (ur) var2.ur = ur;
    }
    return { ...base, ...v ? { pesi: { breve: v.breve * eta(s, ora), lungo: v.lungo * eta(s, ora), ora } } : {} };
  });
}
function quote(serie, t) {
  const w = serie.filter((s) => valore(s, "temp", t) != null).map((s) => [s.modello, pesoA(s, t)]), tot = w.reduce((a, x) => a + x[1], 0) || 1;
  return new Map(w.map(([m, x]) => [m, x / tot]));
}

// src/nucleo/previsione.ts
var fascia = (a) => a.length ? { min: minimo(a), med: mediana(a), max: massimo(a) } : null;
var med1 = (a) => mediana(numeri(a));
var buf = Array(32).fill(0);
var pes = Array(32).fill(0);
function raccogli(serie, k, t, w) {
  let n = 0;
  for (let j = 0; j < serie.length; j++) {
    const s = serie[j], a = s.var[k];
    if (!a) continue;
    const i = Math.round((t - s.t0) / ORA);
    if (i < 0 || i >= s.n) continue;
    const v = a[i];
    if (v == null) continue;
    let p = n++;
    while (p > 0 && buf[p - 1] > v) {
      buf[p] = buf[p - 1];
      pes[p] = pes[p - 1];
      p--;
    }
    buf[p] = v;
    pes[p] = w[j];
  }
  return n;
}
var medBuf = (n) => n === 0 ? null : n % 2 ? buf[(n - 1) / 2] : (buf[n / 2 - 1] + buf[n / 2]) / 2;
var mpBuf = (n) => {
  if (!n) return null;
  let s = 0, t = 0;
  for (let i = 0; i < n; i++) {
    s += buf[i] * pes[i];
    t += pes[i];
  }
  return t > 0 ? s / t : medBuf(n);
};
var qBuf = (n, p) => {
  let tot = 0;
  for (let i = 0; i < n; i++) tot += pes[i];
  let c = 0, vp = buf[0], cp = -1;
  for (let i = 0; i < n; i++) {
    const q = (c + pes[i] / 2) / tot;
    if (q >= p) return cp < 0 || q === cp ? buf[i] : vp + (buf[i] - vp) * (p - cp) / (q - cp);
    c += pes[i];
    vp = buf[i];
    cp = q;
  }
  return vp;
};
var MOLTE = 6;
var estremo = (n, alto) => n < MOLTE ? buf[alto ? n - 1 : 0] : qBuf(n, alto ? 0.9 : 0.1);
function riassumi(v, w, pesata, tipo = "media") {
  if (!v.length) return null;
  if (!pesata) return fascia(v);
  const n = v.length, i = v.map((_, k) => k).sort((a, b) => v[a] - v[b]);
  i.forEach((k, p) => {
    buf[p] = v[k];
    pes[p] = w[k];
  });
  return { min: estremo(n, false), med: tipo === "media" ? mpBuf(n) : qBuf(n, 0.5), max: estremo(n, true) };
}
var conPesi = (serie) => serie.some((s) => s.pesi);
function creaOra(serie, t) {
  const pesata = conPesi(serie), w = serie.map((s) => pesoA(s, t)), centro2 = pesata ? mpBuf : medBuf;
  let n = raccogli(serie, "temp", t, w);
  if (!n) return null;
  const temp = { min: estremo(n, false), med: centro2(n), max: estremo(n, true) }, nT = n;
  const modelli = {};
  let temporali = [], grandine = [], nebbia = 0, cod = 0, tuoni = 0, foschia = 0;
  serie.forEach((s, j) => {
    const v = valore(s, "temp", t), c = valore(s, "codice", t);
    if (v != null) modelli[s.modello] = v;
    if (c == null) return;
    cod += w[j];
    if (c >= 95) {
      tuoni += w[j];
      temporali.push(s.modello);
      if (c === 96 || c === 99) grandine.push(s.modello);
    }
    if (c === 45 || c === 48) {
      nebbia++;
      foschia += w[j];
    }
  });
  if (nT >= MOLTE && tuoni < 0.12 * cod) {
    temporali = [];
    grandine = [];
  }
  const m = (k) => centro2(raccogli(serie, k, t, w));
  n = raccogli(serie, "pioggia", t, w);
  const pioggia = n ? { min: estremo(n, false), med: pesata ? qBuf(n, 0.5) : medBuf(n), max: estremo(n, true) } : null;
  n = raccogli(serie, "raffica", t, w);
  const raffica = centro2(n), rafficaMax = n ? estremo(n, true) : null;
  const ifs = serie.find((s) => s.modello === "ecmwf_ifs"), p0 = ifs ? valore(ifs, "prob", t) : null;
  n = p0 == null ? raccogli(serie, "prob", t, w) : 0;
  const prob = p0 ?? (n ? buf[n - 1] : null);
  return { t, n: nT, temp, modelli, rugiada: m("rugiada"), ur: m("ur"), nubi: m("nubi"), vento: m("vento"), raffica, rafficaMax, pioggia, prob, neve: m("neve"), rad: m("rad"), et0: m("et0"), tsuolo: m("tsuolo"), usuolo: m("usuolo"), temporali, grandine, nebbia, tuona: nT >= MOLTE ? tuoni >= 0.25 * cod && tuoni > 0 : temporali.length > 0 && temporali.length >= Math.min(2, nT), annebbia: nT >= MOLTE ? foschia >= 0.3 * cod && foschia > 0 : nebbia > 0 && nebbia >= Math.min(2, nT) };
}
var memoria = /* @__PURE__ */ new WeakMap();
function combina(serie, da, a) {
  let m = memoria.get(serie);
  if (!m) memoria.set(serie, m = /* @__PURE__ */ new Map());
  const out = [];
  for (let t = Math.floor(da / ORA) * ORA; t <= a; t += ORA) {
    let o = m.get(t);
    if (o === void 0) m.set(t, o = creaOra(serie, t));
    if (o) out.push(o);
  }
  return out;
}
function condizioniNotte(nubi, vento) {
  if (nubi == null || vento == null) return "ignote";
  if (nubi <= 35 && vento <= 8) return "favorevoli";
  if (nubi <= 70 && vento <= 15) return "parziali";
  return "sfavorevoli";
}
function notte(serie, lat, lon, sera, ora, ritocco, corr) {
  const inizio = sole(lat, lon, sera).tramonto, fine = sole(lat, lon, piuGiorni(sera, 1)).alba + ORA;
  const ore = combina(serie, inizio, fine);
  const perModello = {};
  const mm2 = [], ww = [], mezza = (inizio + fine) / 2;
  const attese = Math.floor(fine / ORA) - Math.floor(inizio / ORA) + 1;
  for (const s of serie) {
    const v = numeri(ore.map((o) => o.modelli[s.modello]));
    if (v.length >= attese - 1) {
      let m = minimo(v);
      if (corr?.applicata && corr.periodo === "notte") m += corr.scarto;
      perModello[s.modello] = m;
      mm2.push(m);
      ww.push(pesoA(s, mezza));
    }
  }
  const tmin = riassumi(mm2, ww, conPesi(serie));
  let oraMinima = null, min2 = Infinity;
  for (const o of ore) if (o.temp.med < min2) {
    min2 = o.temp.med;
    oraMinima = o.t;
  }
  const fredde = ore.filter((o) => o.t >= fine - 7 * ORA);
  const nubi = med1(fredde.map((o) => o.nubi)), vento = med1(fredde.map((o) => o.vento)), rugiada = med1(fredde.map((o) => o.rugiada));
  let tminPrudente = tmin?.min ?? null, notaPrudente = null;
  if (tmin && ritocco && ritocco.scarto < -1 && inizio - ora < 12 * ORA && ora < fine) {
    const peso2 = Math.max(0, 1 - Math.max(0, (oraMinima ?? fine) - ora) / (24 * ORA));
    tminPrudente = Math.min(tmin.min, tmin.med + ritocco.scarto * peso2);
    if (tminPrudente < tmin.min) notaPrudente = `Le stazioni sono pi\xF9 fredde dei modelli di ${Math.abs(ritocco.scarto).toFixed(1)} \xB0C: il limite inferiore \xE8 stato abbassato.`;
  }
  return { sera, inizio, fine, ore, completa: ore.length >= attese - 1, nModelli: mm2.length, tmin, perModello, oraMinima, tminPrudente, notaPrudente, nubi, vento, rugiada, raggelamento: condizioniNotte(nubi, vento), anticipoOre: Math.max(0, ((oraMinima ?? fine) - ora) / ORA) };
}
function giorno(serie, data, corr = null) {
  const da = daData(data), a = daData(piuGiorni(data, 1)) - ORA, ore = combina(serie, da, a), attese = (a - da) / ORA + 1;
  const mn = [], mx = [], pp = [], ee = [], w = [], wp = [], we = [], pesata = conPesi(serie), mezzo = da + 14 * ORA;
  for (const s of serie) {
    let n = 0, lo = Infinity, hi = -Infinity, p = 0, np = 0, e = 0, ne = 0;
    for (const o of ore) {
      const v = o.modelli[s.modello];
      if (v != null) {
        n++;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      const x = valore(s, "pioggia", o.t);
      if (x != null) {
        p += x;
        np++;
      }
      const y = valore(s, "et0", o.t);
      if (y != null) {
        e += y;
        ne++;
      }
    }
    if (n < attese - 2) continue;
    const k = pesoA(s, mezzo);
    w.push(k);
    mn.push(lo);
    mx.push(hi + (corr?.applicata && corr.periodo === "giorno" ? corr.scarto : 0));
    if (np >= attese - 2) {
      pp.push(p);
      wp.push(k);
    }
    if (ne >= attese - 2) {
      ee.push(e);
      we.push(k);
    }
  }
  let oraMax = null, m = -Infinity;
  for (const o of ore) if (o.temp.med > m) {
    m = o.temp.med;
    oraMax = o.t;
  }
  const unici = (k) => [...new Set(ore.flatMap((o) => o[k]))];
  const pioggia = riassumi(pp, wp, pesata, "mediana"), nubi = med1(ore.filter((o) => (o.rad ?? 0) > 20).map((o) => o.nubi)), temporali = unici("temporali"), neveSerie = numeri(ore.map((o) => o.neve)), neve = neveSerie.length ? somma(neveSerie) : null;
  const codice2 = ore.some((o) => o.tuona) ? "temporale" : (neve ?? 0) >= 1 ? "neve" : (pioggia?.med ?? 0) >= 1 ? "pioggia" : nubi == null ? "variabile" : nubi < 30 ? "sereno" : nubi < 75 ? "variabile" : "coperto";
  return {
    data,
    ore,
    completo: ore.length >= attese - 2,
    nModelli: mx.length,
    tmin: riassumi(mn, w, pesata),
    tmax: riassumi(mx, w, pesata),
    oraMax,
    pioggia,
    prob: massimo(numeri(ore.map((o) => o.prob))),
    pioggiaOraMax: massimo(numeri(ore.map((o) => o.pioggia?.med))),
    raffica: massimo(numeri(ore.map((o) => o.raffica))),
    rafficaMax: massimo(numeri(ore.map((o) => o.rafficaMax))),
    neve,
    et0: riassumi(ee, we, pesata)?.med ?? null,
    radMax: massimo(numeri(ore.map((o) => o.rad))),
    temporali,
    grandine: unici("grandine"),
    codice: codice2
  };
}
function attendibilita(n, ampiezza, anticipoOre, etaOre) {
  if (n === 0 || ampiezza == null) return "insufficiente";
  if (etaOre != null && etaOre > 36) return "bassa";
  let p = 0;
  p += n >= 3 ? 2 : n === 2 ? 1 : 0;
  p += ampiezza <= 2 ? 2 : ampiezza <= 4 ? 1 : 0;
  p += anticipoOre <= 36 ? 1 : anticipoOre <= 96 ? 0 : -1;
  if (etaOre != null && etaOre > 14) p -= 1;
  return p >= 4 ? "alta" : p >= 2 ? "media" : "bassa";
}
function etaDati(serie, ora) {
  if (!serie.length) return null;
  return Math.min(...serie.map((s) => (ora - s.scaricata) / ORA));
}
function quadroStazioni(stazioni, oss, serie, lat, lon, quota, ora) {
  const perStaz = /* @__PURE__ */ new Map();
  for (const o of oss) {
    if (o.t < ora - 8 * ORA && !(o.var === "pioggia" && o.t > ora - 12 * ORA)) continue;
    let m = perStaz.get(o.st);
    if (!m) perStaz.set(o.st, m = /* @__PURE__ */ new Map());
    const a = m.get(o.var);
    if (a) a.push(o);
    else m.set(o.var, [o]);
  }
  const q0 = quota ?? serie.find((s) => s.quota != null && s.modello !== "dwd_mosmix")?.quota ?? (distanzaKm(lat, lon, 42.9945, 12.5822) < 3 ? 192 : null);
  const schede = stazioni.map((s) => {
    const letture = {};
    for (const [v, a] of perStaz.get(s.id) ?? []) {
      const c = controlla(a, ora).filter((x) => x.q !== "scartata"), u = c[c.length - 1];
      if (u) letture[v] = { v: u.v, t: u.t, q: u.q, ...u.motivo ? { motivo: u.motivo } : {} };
    }
    return { stazione: s, distanza: distanzaKm(lat, lon, s.lat, s.lon), dislivello: s.quota != null && q0 != null ? s.quota - q0 : null, letture, impiego: "contesto", motivo: "", stato: "Attivo", peso: 0, alCampo: null };
  }).filter((s) => Object.keys(s.letture).length > 0).sort((a, b) => a.distanza - b.distanza);
  const fresca = (s) => s.letture.temp != null && ora - s.letture.temp.t <= 100 * 6e4;
  const simili = schede.filter((s) => fresca(s) && s.dislivello != null && Math.abs(s.dislivello) <= 150 && s.distanza <= 30).map((s) => s.letture.temp.v);
  for (const s of schede) {
    const l = s.letture.temp;
    if (!l || s.dislivello == null || Math.abs(s.dislivello) > 150) continue;
    const altre = simili.filter((_, i, a) => a[i] !== l.v || a.length > 3);
    const c = confrontaVicine({ st: "", var: "temp", t: l.t, v: l.v, q: l.q, ...l.motivo ? { motivo: l.motivo } : {} }, altre);
    l.q = c.q;
    if (c.motivo) l.motivo = c.motivo;
  }
  const previsto = (t) => mediaPesata(...serie.map((s) => [interpola(s, "temp", t), pesoA(s, t)]).filter((x) => x[0] != null).reduce((a, x) => (a[0].push(x[0]), a[1].push(x[1]), a), [[], []]));
  const p0 = previsto(ora), sposta = /* @__PURE__ */ new Map(), aAdesso = (t) => {
    let d = sposta.get(t);
    if (d === void 0) {
      const p = previsto(t);
      sposta.set(t, d = p == null || p0 == null ? 0 : p0 - p);
    }
    return d;
  };
  const valide = schede.filter((s) => fresca(s) && s.dislivello != null && s.letture.temp.q === "valida" && s.distanza <= RAGGI.attuali + 2);
  const st = q0 == null ? null : stima(valide.map((s) => ({ id: s.stazione.id, v: s.letture.temp.v + aAdesso(s.letture.temp.t), z: s.stazione.quota, d: s.distanza, fiducia: fiduciaRete(s.stazione.rete) })), q0), ok = !!st && st.vicinanza >= VICINANZA_MINIMA;
  for (const s of schede) {
    const l = s.letture.temp, ultima = Math.max(0, ...Object.values(s.letture).map((x) => x.t));
    if (ora - ultima > 3 * ORA) {
      s.stato = "Dato vecchio";
      s.impiego = "esclusa";
      s.motivo = "Ultima lettura troppo vecchia.";
    } else if (!l) s.motivo = "Non misura la temperatura dell\u2019aria.";
    else if (!fresca(s)) {
      s.stato = "Dato vecchio";
      s.impiego = "esclusa";
      s.motivo = "Temperatura non aggiornata da oltre 100 minuti.";
    } else if (s.dislivello == null) s.motivo = "Quota non nota: mostrata, ma non usata nella media.";
    else if (l.q !== "valida") {
      s.stato = "Escluso";
      s.impiego = "esclusa";
      s.motivo = l.motivo ?? "Lettura non affidabile.";
    } else if (st) {
      s.peso = st.pesi.get(s.stazione.id) ?? 0;
      s.alCampo = st.valori.get(s.stazione.id) ?? null;
      if (ok) s.impiego = "usata";
      else s.motivo = "Troppo lontana dal campo per stimarlo da sola.";
    }
  }
  if (!st || !ok) return { schede, ritocco: null, campo: null, quota: q0 };
  const usate = schede.filter((s) => s.impiego === "usata").sort((a, b) => b.peso - a.peso), um = usate.filter((s) => s.letture.ur && s.letture.ur.q !== "scartata" && Math.abs(s.letture.ur.t - s.letture.temp.t) <= ORA / 2);
  const td2 = um.length ? mediaPesata(um.map((s) => rugiadaDa(s.letture.temp.v, s.letture.ur.v) - 18e-4 * (q0 - s.stazione.quota)), um.map((s) => s.peso)) : null, rug = td2 == null ? null : Math.min(td2, st.v);
  const campo = { temp: st.v, rugiada: rug, ur: rug == null ? null : Math.round(umiditaDa(st.v, rug)), stazioni: usate.length, gradiente: st.gradiente, t: Math.max(...usate.map((s) => s.letture.temp.t)), vicine: usate.slice(0, 5).map((s) => s.stazione.nome) };
  const m0 = p0 == null ? null : p0, dettaglio = m0 == null ? [] : usate.slice(0, 5).map((s) => ({ nome: s.stazione.nome, osservata: Math.round(s.alCampo * 10) / 10, modello: Math.round(m0 * 10) / 10 }));
  return { schede, campo, quota: q0, ritocco: m0 == null ? null : { scarto: st.v - m0, stazioni: usate.length, t: ora, dettaglio } };
}
var nomiModelli = (ids) => ids.length > 3 ? `${ids.length} fonti` : ids.map((i) => MODELLI[i].nome).join(", ");

// src/nucleo/terreno.ts
var avvallato = (f) => f === "conca" || f === "fondovalle";

// src/nucleo/catalogo.ts
var FONTI = {
  fao_gelo: { nome: "FAO, Frost protection vol. 1, cap. 4", url: "https://www.fao.org/4/y7223e/y7223e0a.htm", cosa: "Temperature critiche per ortaggi, piccoli frutti e agrumi (tabelle 4.4, 4.5, 4.9, 4.10)" },
  fao_rugiada: { nome: "FAO, Frost protection vol. 1, cap. 3", url: "https://www.fao.org/4/y7223e/y7223e09.htm", cosa: "Con aria secca il danno \xE8 possibile anche con aria sopra 0 \xB0C" },
  fao_teli: { nome: "FAO, Frost protection vol. 1, cap. 6", url: "https://www.fao.org/4/y7223e/y7223e0c.htm", cosa: "I teli appoggiati proteggono fino a circa \u22122 \xB0C, i tunnel forati per circa 1 \xB0C" },
  fao_kc: { nome: "FAO-56, cap. 6 (coefficienti Kc)", url: "https://www.fao.org/4/X0490E/x0490e0b.htm", cosa: "Coefficienti colturali, tabella 12" },
  fao_acqua: { nome: "FAO-56, cap. 8 (riserva del suolo)", url: "https://www.fao.org/4/X0490E/x0490e0e.htm", cosa: "Profondit\xE0 delle radici e quota di acqua facilmente utilizzabile, tabella 22" },
  fao_suoli: { nome: "FAO-56, cap. 7 (tipi di suolo)", url: "https://www.fao.org/4/X0490E/x0490e0c.htm", cosa: "Acqua trattenuta dai diversi suoli, tabella 19" },
  rhs_classi: { nome: "RHS, classi di rusticit\xE0", url: "https://www.rhs.org.uk/plants/trials-awards/award-of-garden-merit/rhs-hardiness-rating", cosa: "Intervalli di temperatura minima da H1c a H7" },
  rhs_teli: { nome: "RHS, teli e coperture", url: "https://www.rhs.org.uk/prevention-protection/fleece-and-crop-covers", cosa: "Pesi dei teli, limiti di notte, aerazione" },
  rhs_vasi: { nome: "RHS, cura dei vasi", url: "https://www.rhs.org.uk/container-gardening/maintenance", cosa: "Controllo quotidiano dell\u2019umidit\xE0, protezione dei vasi dal gelo" },
  umn_caldo: { nome: "University of Minnesota Extension", url: "https://extension.umn.edu/garden-and-home/yard-and-garden/gardening-in-minnesota/yard-and-garden-problems/how-excessive-heat-affects-the-vegetable-garden", cosa: "Effetti del caldo prolungato su pomodoro e altri ortaggi" },
  umn_ondata: { nome: "University of Minnesota Extension, ondate di caldo", url: "https://extension.umn.edu/yard-and-garden-news/heatwave-makes-vegetables-misbehave", cosa: "Fagiolini: perdita dei fiori oltre 35 \xB0C, soprattutto con terreno asciutto" },
  sdsu_caldo: { nome: "South Dakota State University Extension", url: "https://extension.sdstate.edu/heat-causes-problems-garden-produce", cosa: "Pomodoro: caduta dei fiori oltre 32 \xB0C di giorno e 21 \xB0C di notte" },
  purdue_caldo: { nome: "Purdue Extension", url: "https://www.purdue.edu/hla/sites/yardandgarden/hot-weather-tough-on-plants-and-gardeners/", cosa: "Caduta dei fiori oltre 32 \xB0C; lattuga che monta a seme" },
  osu_caldo: { nome: "Oregon State University Extension EM 9556", url: "https://extension.oregonstate.edu/gardening/flowers-shrubs-trees/heatwave-garden-how-identify-prevent-heat-stress-plants", cosa: "Stress da caldo oltre 32 \xB0C prolungati, segni evidenti oltre 40 \xB0C; vasi da portare all\u2019ombra" },
  app: { nome: "Criterio prudenziale dell\u2019app", cosa: "Valore scelto dall\u2019app, non da una fonte agronomica. Si pu\xF2 modificare." }
};
var CLASSI = { H1c: [5, 10], H2: [1, 5], H3: [-5, 1], H4: [-10, -5], H5: [-15, -10], H6: [-20, -15], H7: [-30, -20] };
var PRECEDENTE = { H7: "H6", H6: "H5", H5: "H4", H4: "H3", H3: "H2", H2: "H1c", H1c: "H1c" };
var centro = (c) => (CLASSI[c][0] + CLASSI[c][1]) / 2;
var FASI = { semenzaio: "Semina o piantina", trapianto: "Appena trapiantata", crescita: "In crescita", germogli: "Con nuovi germogli", fioritura: "In fiore", frutti: "Con frutti", adulta: "Adulta", riposo: "In riposo" };
var rhs = (p) => `https://www.rhs.org.uk/plants/${p}/details`;
var tenera = (nota) => ({ v: 0, fonte: "app", nota });
var GEN = { giorno: 32, fonte: "osu_caldo", nota: "Crescita rallentata con molti giorni oltre 32 \xB0C." };
var MED = { giorno: 40, fonte: "osu_caldo", nota: "Resiste alla siccit\xE0: attenzione solo con caldo estremo o in vaso." };
var SVUOTA = "Teme il ristagno: serve un terreno che sgrondi bene.";
var CATALOGO = [
  {
    id: "cipolla",
    nome: "cipolla",
    plurale: "cipolle",
    genere: "f",
    scientifico: "Allium cepa",
    categoria: "ortaggi",
    rhs: "H3",
    rhsUrl: rhs("184519/allium-cepa-cepa-group-stuttgarter"),
    caldo: GEN,
    luce: "Pieno sole",
    acqua: "Regolare in crescita, da ridurre quando il bulbo matura",
    drenaggio: SVUOTA,
    vento: "Poco sensibile",
    vulnerabile: "Piantine appena trapiantate e bulbi raccolti (congelano a circa \u22120,8 \xB0C)",
    protezioni: ["Telo traspirante sulle piantine"],
    limiti: "La classe RHS vale per clima britannico e variet\xE0 campione.",
    kc: { ini: 0.7, med: 1.05, fin: 0.75, radici: 0.3, p: 0.3 },
    caratteri: { portamento: ["erbacea"], foglia: ["tubolare"], margine: ["liscio"], odore: ["aglio_cipolla"], disposizione: ["basali"], fiore: ["bianco"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "aglio",
    nome: "aglio",
    plurale: "agli",
    genere: "m",
    scientifico: "Allium sativum",
    categoria: "ortaggi",
    rhs: "H4",
    rhsUrl: rhs("522569/allium-sativum-var-sativum-solent-wight"),
    caldo: GEN,
    luce: "Pieno sole",
    acqua: "Scarsa, sospendere vicino alla raccolta",
    drenaggio: SVUOTA,
    vento: "Poco sensibile",
    vulnerabile: "Bulbi raccolti (congelano a circa \u22122 \xB0C)",
    protezioni: ["Di solito nessuna in piena terra"],
    limiti: "La classe RHS vale per clima britannico e variet\xE0 campione.",
    kc: { ini: 0.7, med: 1, fin: 0.7, radici: 0.3, p: 0.3 },
    caratteri: { portamento: ["erbacea"], foglia: ["nastriforme"], margine: ["liscio"], odore: ["aglio_cipolla"], disposizione: ["basali", "alterne"], fiore: ["bianco", "rosa_viola", "nessuno"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "pomodoro",
    nome: "pomodoro",
    plurale: "pomodori",
    genere: "m",
    scientifico: "Solanum lycopersicum",
    categoria: "ortaggi",
    rhs: "H1c",
    rhsUrl: rhs("293972/solanum-lycopersicum-shirley"),
    gelo: { v: 0, fonte: "fao_gelo", nota: "Danni fra 0 e \u22121 \xB0C in ogni fase" },
    caldo: { giorno: 32, notte: 21, fonte: "sdsu_caldo", nota: "Oltre 32 \xB0C di giorno e 21 \xB0C di notte i fiori tendono a cadere." },
    luce: "Pieno sole",
    acqua: "Costante: gli sbalzi rovinano i frutti",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Steli e tutori da legare con vento forte",
    vulnerabile: "Trapianti, fiori e frutti esposti al sole",
    protezioni: ["Telo traspirante di notte", "Rete ombreggiante nelle ondate di caldo"],
    limiti: "Le variet\xE0 differiscono nella tolleranza al caldo.",
    kc: { ini: 0.6, med: 1.15, fin: 0.8, radici: 0.7, p: 0.4 },
    caratteri: { portamento: ["erbacea", "rampicante"], foglia: ["composta"], margine: ["dentato"], odore: ["pomodoro"], disposizione: ["alterne"], fiore: ["giallo"], spine: ["no"], frutto: ["bacca_rossa"] }
  },
  {
    id: "peperone",
    nome: "peperone",
    plurale: "peperoni",
    genere: "m",
    scientifico: "Capsicum annuum",
    categoria: "ortaggi",
    rhs: "H1c",
    rhsUrl: rhs("241707/capsicum-annuum-var-annuum-grossum-group-redskin"),
    gelo: { v: -0.7, fonte: "fao_gelo", nota: "Temperatura di congelamento dei tessuti del frutto" },
    caldo: { giorno: 32, fonte: "purdue_caldo", nota: "Oltre 32 \xB0C pu\xF2 perdere i fiori." },
    luce: "Pieno sole",
    acqua: "Costante",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Rami fragili quando \xE8 carico",
    vulnerabile: "Trapianti e fiori",
    protezioni: ["Telo traspirante di notte", "Rete ombreggiante"],
    limiti: "Soglia riferita al frutto: le foglie dei trapianti possono soffrire prima.",
    kc: { ini: 0.6, med: 1.05, fin: 0.9, radici: 0.5, p: 0.3 },
    caratteri: { portamento: ["erbacea"], foglia: ["intera"], margine: ["liscio"], odore: ["nessuno"], disposizione: ["alterne"], fiore: ["bianco"], spine: ["no"], frutto: ["peperone"] }
  },
  {
    id: "melanzana",
    nome: "melanzana",
    plurale: "melanzane",
    genere: "f",
    scientifico: "Solanum melongena",
    categoria: "ortaggi",
    rhs: "H1c",
    rhsUrl: rhs("105486/solanum-melongena"),
    gelo: { v: -0.8, fonte: "fao_gelo", nota: "Temperatura di congelamento dei tessuti del frutto" },
    caldo: GEN,
    luce: "Pieno sole",
    acqua: "Abbondante e regolare",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Da legare al tutore",
    vulnerabile: "Trapianti",
    protezioni: ["Telo traspirante di notte"],
    limiti: "Soglia riferita al frutto: le foglie dei trapianti possono soffrire prima.",
    kc: { ini: 0.6, med: 1.05, fin: 0.9, radici: 0.7, p: 0.45 },
    caratteri: { portamento: ["erbacea"], foglia: ["intera", "lobata"], margine: ["liscio", "ondulato"], odore: ["nessuno"], disposizione: ["alterne"], fiore: ["rosa_viola"], spine: ["no", "si"], frutto: ["melanzana"] }
  },
  {
    id: "zucchina",
    nome: "zucchina",
    plurale: "zucchine",
    genere: "f",
    scientifico: "Cucurbita pepo",
    categoria: "ortaggi",
    rhs: "H2",
    rhsUrl: rhs("388706/cucurbita-pepo-syros"),
    gelo: { v: -0.5, fonte: "fao_gelo", nota: "Temperatura di congelamento dei tessuti del frutto" },
    caldo: { giorno: 32, fonte: "purdue_caldo", nota: "Oltre 32 \xB0C pu\xF2 perdere i fiori." },
    luce: "Pieno sole",
    acqua: "Abbondante, senza bagnare le foglie",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Foglie grandi, si strappano",
    vulnerabile: "Trapianti e fiori. Il telo va aperto in fioritura per gli impollinatori",
    protezioni: ["Telo traspirante fino alla fioritura"],
    limiti: "Soglia riferita al frutto.",
    kc: { ini: 0.5, med: 0.95, fin: 0.75, radici: 0.6, p: 0.5 },
    caratteri: { portamento: ["erbacea", "strisciante"], foglia: ["cuoriforme", "lobata"], margine: ["dentato"], odore: ["nessuno"], disposizione: ["alterne"], fiore: ["giallo"], spine: ["si", "no"], frutto: ["zucchina"] }
  },
  {
    id: "cetriolo",
    nome: "cetriolo",
    plurale: "cetrioli",
    genere: "m",
    scientifico: "Cucumis sativus",
    categoria: "ortaggi",
    rhs: "H1c",
    rhsUrl: rhs("119342/cucumis-sativus-marketmore"),
    gelo: { v: -0.5, fonte: "fao_gelo", nota: "Danni fra \u22120,5 e \u22121 \xB0C" },
    caldo: { giorno: 32, fonte: "purdue_caldo", nota: "Oltre 32 \xB0C pu\xF2 perdere i fiori." },
    luce: "Pieno sole",
    acqua: "Abbondante e costante",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Sensibile: i tralci si spezzano",
    vulnerabile: "Trapianti e fiori",
    protezioni: ["Telo traspirante fino alla fioritura"],
    limiti: "Soglia riferita a germinazione e frutto.",
    kc: { ini: 0.6, med: 1, fin: 0.75, radici: 0.7, p: 0.5 },
    caratteri: { portamento: ["rampicante", "strisciante"], foglia: ["cuoriforme", "lobata"], margine: ["dentato"], odore: ["nessuno"], disposizione: ["alterne"], fiore: ["giallo"], spine: ["no", "si"], frutto: ["cetriolo"] }
  },
  {
    id: "lattuga",
    nome: "lattuga",
    plurale: "lattughe",
    genere: "f",
    scientifico: "Lactuca sativa",
    categoria: "ortaggi",
    rhs: "H2",
    rhsUrl: rhs("112416/lactuca-sativa-little-gem"),
    gelo: { v: -0.2, fonte: "fao_gelo", nota: "Temperatura di congelamento delle foglie raccolte" },
    caldo: { giorno: 32, fonte: "purdue_caldo", nota: "Con il caldo monta a seme e diventa amara. Il valore di 32 \xB0C \xE8 quello generale di stress." },
    luce: "Sole, mezz\u2019ombra in estate",
    acqua: "Poca e spesso",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Poco sensibile",
    vulnerabile: "Trapianti al sole pieno e cespi pronti in caso di gelo",
    protezioni: ["Telo traspirante", "Rete ombreggiante ventilata"],
    limiti: "Le piante induritesi al freddo e le variet\xE0 invernali possono reggere di pi\xF9.",
    kc: { ini: 0.7, med: 1, fin: 0.95, radici: 0.3, p: 0.3 },
    caratteri: { portamento: ["erbacea"], foglia: ["cespo", "intera"], margine: ["liscio", "ondulato"], odore: ["nessuno"], disposizione: ["basali"], fiore: ["giallo", "nessuno"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "cavolo",
    nome: "cavolo",
    plurale: "cavoli",
    genere: "m",
    scientifico: "Brassica oleracea",
    categoria: "ortaggi",
    rhs: "H5",
    rhsUrl: rhs("139298/brassica-oleracea-capitata-group-tundra"),
    gelo: { v: -6, fonte: "fao_gelo", nota: "Pianta formata: danni fra \u22126 e \u22129 \xB0C" },
    geloFasi: { semenzaio: { v: -5, fonte: "fao_gelo", nota: "Germinazione: danni fra \u22125 e \u22127 \xB0C" }, trapianto: { v: -5, fonte: "fao_gelo", nota: "Valore delle piantine" }, fioritura: { v: -2, fonte: "fao_gelo", nota: "Fioritura: danni fra \u22122 e \u22123 \xB0C" } },
    caldo: GEN,
    luce: "Sole",
    acqua: "Regolare",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Rincalzare le piante alte",
    vulnerabile: "Trapianti estivi con il caldo",
    protezioni: ["Rete ombreggiante sui trapianti estivi"],
    limiti: "Cavolfiori e broccoli sono pi\xF9 delicati dei cavoli cappuccio.",
    kc: { ini: 0.7, med: 1.05, fin: 0.95, radici: 0.5, p: 0.45 },
    caratteri: { portamento: ["erbacea"], foglia: ["cespo", "intera", "lobata"], margine: ["ondulato", "liscio"], odore: ["nessuno", "pungente"], disposizione: ["alterne", "basali"], fiore: ["giallo", "nessuno"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "fagiolino",
    nome: "fagiolino",
    plurale: "fagiolini",
    genere: "m",
    scientifico: "Phaseolus vulgaris",
    categoria: "ortaggi",
    rhs: "H2",
    rhsUrl: rhs("112383/phaseolus-vulgaris-sprite"),
    gelo: { v: -0.7, fonte: "fao_gelo", nota: "Temperatura di congelamento dei baccelli" },
    caldo: { giorno: 35, fonte: "umn_ondata", nota: "Oltre 35 \xB0C pu\xF2 perdere i fiori, soprattutto con terreno asciutto." },
    luce: "Pieno sole",
    acqua: "Regolare in fioritura",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Rampicanti da legare ai sostegni",
    vulnerabile: "Piantine e fiori",
    protezioni: ["Telo traspirante sulle semine precoci"],
    limiti: "Soglia riferita al baccello.",
    kc: { ini: 0.5, med: 1.05, fin: 0.9, radici: 0.5, p: 0.45 },
    caratteri: { portamento: ["erbacea", "rampicante"], foglia: ["trifogliata", "composta"], margine: ["liscio"], odore: ["nessuno"], disposizione: ["alterne"], fiore: ["bianco", "rosa_viola"], spine: ["no"], frutto: ["baccello"] }
  },
  {
    id: "fragola",
    nome: "fragola",
    plurale: "fragole",
    genere: "f",
    scientifico: "Fragaria \xD7 ananassa",
    categoria: "fruttiferi",
    rhs: "H6",
    rhsUrl: rhs("69875/fragaria-%C3%97-ananassa-cambridge-favourite-f"),
    geloFasi: { germogli: { v: -5.6, fonte: "fao_gelo", nota: "Bottone chiuso: \u22125,6 \xB0C; con petali bianchi \u22122,2 \xB0C" }, fioritura: { v: -0.6, fonte: "fao_gelo", nota: "Piena fioritura" }, frutti: { v: -2.2, fonte: "fao_gelo", nota: "Frutto immaturo" } },
    caldo: GEN,
    luce: "Pieno sole",
    acqua: "Regolare, radici superficiali",
    drenaggio: "Terreno fresco ma ben drenato",
    vento: "Poco sensibile",
    vulnerabile: "Fiori aperti in primavera",
    protezioni: ["Telo traspirante di notte, da aprire di giorno per gli impollinatori"],
    limiti: "In riposo la pianta \xE8 molto rustica: conta soprattutto la fase del fiore.",
    kc: { ini: 0.4, med: 0.85, fin: 0.75, radici: 0.2, p: 0.2 },
    caratteri: { portamento: ["erbacea", "strisciante"], foglia: ["trifogliata"], margine: ["dentato"], odore: ["nessuno"], disposizione: ["basali"], fiore: ["bianco"], spine: ["no"], frutto: ["fragola"] }
  },
  {
    id: "basilico",
    nome: "basilico",
    plurale: "basilici",
    genere: "m",
    scientifico: "Ocimum basilicum",
    categoria: "aromatiche",
    rhs: "H1c",
    rhsUrl: rhs("69873/ocimum-basilicum-var-purpurascens-purple-ruffles"),
    caldo: GEN,
    luce: "Sole riparato",
    acqua: "Regolare al piede",
    drenaggio: SVUOTA,
    vento: "Sensibile: tenere al riparo",
    vulnerabile: "Tutte le fasi con notti sotto 10 \xB0C",
    protezioni: ["Portare i vasi al chiuso"],
    limiti: "Soglia dalla classe RHS H1c (5\u201310 \xB0C), non da prove su singole variet\xE0.",
    caratteri: { portamento: ["erbacea"], foglia: ["intera"], margine: ["liscio", "dentato"], odore: ["basilico"], disposizione: ["opposte"], fiore: ["bianco", "rosa_viola"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "rosmarino",
    nome: "rosmarino",
    plurale: "rosmarini",
    genere: "m",
    scientifico: "Salvia rosmarinus",
    categoria: "aromatiche",
    rhs: "H4",
    rhsUrl: rhs("384683/salvia-rosmarinus-miss-jessopps-upright-ro"),
    caldo: MED,
    luce: "Pieno sole",
    acqua: "Poca",
    drenaggio: SVUOTA,
    vento: "Resistente",
    vulnerabile: "Piante giovani in vaso e terreno zuppo d\u2019inverno",
    protezioni: ["Vaso contro un muro soleggiato"],
    limiti: "La classe RHS vale per clima britannico.",
    caratteri: { portamento: ["cespuglio"], foglia: ["aghiforme"], margine: ["liscio"], odore: ["balsamico"], disposizione: ["opposte"], fiore: ["azzurro", "rosa_viola"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "salvia",
    nome: "salvia",
    plurale: "salvie",
    genere: "f",
    scientifico: "Salvia officinalis",
    categoria: "aromatiche",
    rhs: "H5",
    rhsUrl: rhs("16356/salvia-officinalis"),
    caldo: MED,
    luce: "Pieno sole",
    acqua: "Poca quando \xE8 ben radicata",
    drenaggio: SVUOTA + " Proteggere dall\u2019umidit\xE0 invernale.",
    vento: "Resistente",
    vulnerabile: "Piante giovani in vaso",
    protezioni: ["Riparo dalla pioggia invernale"],
    limiti: "La classe RHS vale per clima britannico.",
    caratteri: { portamento: ["cespuglio"], foglia: ["intera"], margine: ["dentato", "liscio"], odore: ["balsamico"], disposizione: ["opposte"], fiore: ["rosa_viola", "azzurro"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "geranio",
    nome: "geranio",
    plurale: "gerani",
    genere: "m",
    scientifico: "Pelargonium \xD7 hortorum",
    categoria: "fiori",
    rhs: "H2",
    rhsUrl: rhs("160286/pelargonium-%C3%97-hortorum"),
    caldo: MED,
    luce: "Sole o leggera ombra",
    acqua: "Moderata, molto scarsa d\u2019inverno",
    drenaggio: SVUOTA,
    vento: "Rami fragili",
    vulnerabile: "Tutta la pianta con il gelo",
    protezioni: ["Ricovero luminoso e senza gelo"],
    limiti: "La classe H2 indica che non sopravvive al congelamento.",
    caratteri: { portamento: ["erbacea", "cespuglio"], foglia: ["cuoriforme", "lobata"], margine: ["ondulato", "dentato"], odore: ["pungente"], disposizione: ["alterne", "opposte"], fiore: ["rosso", "rosa_viola", "bianco"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "ortensia",
    nome: "ortensia",
    plurale: "ortensie",
    genere: "f",
    scientifico: "Hydrangea macrophylla",
    categoria: "ornamentali",
    rhs: "H5",
    rhsUrl: rhs("98866/hydrangea-macrophylla-altona-h"),
    geloFasi: { germogli: tenera("Nessuna soglia documentata nel catalogo per i germogli: avviso a 0 \xB0C per prudenza"), fioritura: tenera("Nessuna soglia documentata nel catalogo per i fiori: avviso a 0 \xB0C per prudenza") },
    caldo: GEN,
    luce: "Mezz\u2019ombra; al sole solo con terreno sempre fresco",
    acqua: "Abbondante",
    drenaggio: "Terreno fresco ma drenato",
    vento: "Preferisce il riparo",
    vulnerabile: "Germogli di fine inverno",
    protezioni: ["Telo traspirante sui germogli", "Ombra nelle ore calde"],
    limiti: "La rusticit\xE0 H5 vale per la pianta in riposo, non per i germogli.",
    caratteri: { portamento: ["cespuglio"], foglia: ["intera"], margine: ["dentato"], odore: ["nessuno"], disposizione: ["opposte"], fiore: ["azzurro", "rosa_viola", "bianco"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "rosa",
    nome: "rosa",
    plurale: "rose",
    genere: "f",
    scientifico: "Rosa",
    categoria: "ornamentali",
    rhs: "H6",
    rhsUrl: rhs("360054/rosa-anniversary-wishes-noa140721-f"),
    geloFasi: { germogli: tenera("Nessuna soglia documentata nel catalogo per i germogli: avviso a 0 \xB0C per prudenza") },
    caldo: GEN,
    luce: "Pieno sole",
    acqua: "Regolare al piede",
    drenaggio: "Terreno fertile e drenato",
    vento: "Legare le rampicanti",
    vulnerabile: "Germogli teneri dopo la potatura",
    protezioni: ["Pacciamatura al piede", "Telo sui germogli"],
    limiti: "La classe vale per una variet\xE0 campione: ibridi e tipi diversi cambiano.",
    caratteri: { portamento: ["cespuglio", "rampicante"], foglia: ["composta"], margine: ["dentato"], odore: ["nessuno"], disposizione: ["alterne"], fiore: ["rosso", "rosa_viola", "bianco", "giallo"], spine: ["si"], frutto: ["cinorrodo", "nessuno"] }
  },
  {
    id: "lavanda",
    nome: "lavanda",
    plurale: "lavande",
    genere: "f",
    scientifico: "Lavandula angustifolia",
    categoria: "ornamentali",
    rhs: "H5",
    rhsUrl: rhs("96353/lavandula-angustifolia-hidcote"),
    caldo: MED,
    luce: "Pieno sole",
    acqua: "Poca",
    drenaggio: SVUOTA,
    vento: "Resistente",
    vulnerabile: "Terreno zuppo d\u2019inverno",
    protezioni: ["Drenaggio, pi\xF9 che copertura"],
    limiti: "Altre lavande (stoechas, dentata) sono meno rustiche.",
    caratteri: { portamento: ["cespuglio"], foglia: ["aghiforme"], margine: ["liscio"], odore: ["balsamico"], disposizione: ["opposte"], fiore: ["rosa_viola", "azzurro"], spine: ["no"], frutto: ["nessuno"] }
  },
  {
    id: "limone",
    nome: "limone",
    plurale: "limoni",
    genere: "m",
    scientifico: "Citrus \xD7 limon",
    categoria: "fruttiferi",
    rhs: "H2",
    rhsUrl: rhs("91243/citrus-%C3%97-limon-f"),
    gelo: { v: -0.8, fonte: "fao_gelo", nota: "Limoni maturi e frutticini: danni fra \u22121,4 e \u22120,8 \xB0C" },
    caldo: { giorno: 35, fonte: "app", nota: "Nessuna soglia documentata nel catalogo: controllo dell\u2019acqua oltre 35 \xB0C." },
    luce: "Pieno sole, ombra leggera nelle ore pi\xF9 calde",
    acqua: "Generosa in estate, scarsa d\u2019inverno",
    drenaggio: SVUOTA,
    vento: "Va riparato",
    vulnerabile: "Frutti, germogli e vasi esposti",
    protezioni: ["Limonaia o ricovero luminoso", "Telo pesante su chioma e vaso"],
    limiti: "La classe H2 indica che la pianta non sopravvive al congelamento.",
    kc: { ini: 0.65, med: 0.6, fin: 0.65, radici: 1.1, p: 0.5 },
    caratteri: { portamento: ["albero", "cespuglio"], foglia: ["intera"], margine: ["liscio", "dentato"], odore: ["agrumi"], disposizione: ["alterne"], fiore: ["bianco"], spine: ["si", "no"], frutto: ["agrume"] }
  },
  {
    id: "olivo",
    nome: "olivo",
    plurale: "olivi",
    genere: "m",
    scientifico: "Olea europaea",
    categoria: "fruttiferi",
    rhs: "H4",
    rhsUrl: rhs("11735/olea-europaea-f"),
    geloFasi: { germogli: tenera("Nessuna soglia documentata nel catalogo per i germogli: avviso a 0 \xB0C per prudenza"), fioritura: tenera("Nessuna soglia documentata nel catalogo per la mignolatura: avviso a 0 \xB0C per prudenza"), frutti: { v: -1.4, fonte: "fao_gelo", nota: "Congelamento delle olive fresche" } },
    caldo: MED,
    luce: "Pieno sole",
    acqua: "Poca in piena terra, regolare in vaso",
    drenaggio: SVUOTA,
    vento: "Resistente",
    vulnerabile: "Piante giovani, vasi e germogli",
    protezioni: ["Telo sulla chioma delle piante giovani", "Isolare il vaso"],
    limiti: "Le variet\xE0 umbre possono comportarsi in modo diverso dalla classe generale.",
    kc: { ini: 0.65, med: 0.7, fin: 0.7, radici: 1.2, p: 0.65 },
    caratteri: { portamento: ["albero", "cespuglio"], foglia: ["intera"], margine: ["liscio"], odore: ["nessuno"], disposizione: ["opposte"], fiore: ["bianco"], spine: ["no"], frutto: ["oliva"] }
  }
];
var SPECIE = new Map(CATALOGO.map((s) => [s.id, s]));
function soglie(g) {
  const s = g.specie ? SPECIE.get(g.specie) : void 0;
  const personale = [];
  let gelo = null, freddo = null, caldo = null;
  if (s) {
    const giovane = g.fase === "semenzaio" || g.fase === "trapianto", delicata = s.rhs === "H1c" || s.rhs === "H2";
    gelo = s.geloFasi?.[g.fase] ?? s.gelo ?? null;
    if (!gelo) {
      if (delicata) gelo = { v: 0, fonte: "rhs_classi", nota: `Classe ${s.rhs}: non sopporta il congelamento` };
      else if (giovane || g.contenitore === "vaso") {
        const c = PRECEDENTE[s.rhs];
        gelo = { v: c === "H2" ? 0 : centro(c), fonte: "rhs_classi", nota: `Classe ${s.rhs}, considerata un gradino pi\xF9 delicata perch\xE9 ${g.contenitore === "vaso" ? "in vaso" : "giovane"}` };
      } else gelo = { v: centro(s.rhs), fonte: "rhs_classi", nota: `Classe ${s.rhs} (da ${meno(CLASSI[s.rhs][0])} a ${meno(CLASSI[s.rhs][1])} \xB0C): si usa il centro dell\u2019intervallo` };
    }
    if (delicata) {
      const [lo, hi] = CLASSI[s.rhs];
      const v = giovane ? hi : lo;
      freddo = { v, fonte: "rhs_classi", nota: `Classe ${s.rhs}: minima consigliata ${lo}\u2013${hi} \xB0C${giovane ? ", valore alto per piante giovani" : ""}` };
    }
    caldo = { ...s.caldo };
    if (giovane && caldo.giorno > 32) caldo = { giorno: 32, fonte: "osu_caldo", nota: "Pianta giovane: si usa la soglia generale di stress." };
  }
  const d = g.sensibilita === "delicata" ? 1 : g.sensibilita === "resistente" ? -1 : 0;
  if (d && gelo) {
    gelo = { ...gelo, v: gelo.v + d, nota: gelo.nota + `; spostata di ${d > 0 ? "+1" : "\u22121"} \xB0C per la sensibilit\xE0 che hai osservato` };
    personale.push("sensibilit\xE0");
  }
  if (g.soglie.gelo != null) {
    gelo = { v: g.soglie.gelo, fonte: "app", nota: "Soglia scelta da te" };
    personale.push("gelo");
  }
  if (g.soglie.freddo != null) {
    freddo = { v: g.soglie.freddo, fonte: "app", nota: "Soglia scelta da te" };
    personale.push("freddo");
  }
  if (g.soglie.caldo != null) {
    caldo = { giorno: g.soglie.caldo, fonte: "app", nota: "Soglia scelta da te" };
    personale.push("caldo");
  }
  return { gelo, freddo, caldo, personale };
}
var SUOLI = {
  sabbioso: { nome: "Sabbioso", cc: 0.12, pa: 0.045 },
  franco_sabbioso: { nome: "Franco sabbioso", cc: 0.23, pa: 0.11 },
  franco: { nome: "Franco (medio impasto)", cc: 0.25, pa: 0.12 },
  franco_limoso: { nome: "Franco limoso", cc: 0.29, pa: 0.15 },
  limoso: { nome: "Limoso", cc: 0.32, pa: 0.17 },
  franco_argilloso: { nome: "Franco argilloso limoso", cc: 0.335, pa: 0.205 },
  argilloso: { nome: "Argilloso", cc: 0.36, pa: 0.22 }
};
function kcFase(s, f) {
  const k = s.kc;
  if (!k) return null;
  if (f === "semenzaio" || f === "trapianto") return { kc: k.ini, nota: "fase iniziale" };
  if (f === "crescita" || f === "germogli") return { kc: (k.ini + k.med) / 2, nota: "fase di sviluppo, valore intermedio" };
  if (f === "riposo") return { kc: k.fin, nota: "fase finale" };
  return { kc: k.med, nota: "fase centrale" };
}
function meno(v) {
  return String(v).replace("-", "\u2212");
}
var min = (s) => s.charAt(0).toLowerCase() + s.slice(1);
function etichetta(g) {
  const s = g.specie ? SPECIE.get(g.specie) : void 0;
  if (s && (!g.nome || min(g.nome) === s.nome || min(g.nome) === s.plurale)) return g.quantita === 1 ? `1 ${s.nome}` : `${g.quantita} ${s.plurale}`;
  return g.quantita === 1 ? g.nome : `${g.nome} (${g.quantita})`;
}
function conArticolo(g) {
  const s = g.specie ? SPECIE.get(g.specie) : void 0;
  if (!s || g.nome && min(g.nome) !== s.nome && min(g.nome) !== s.plurale) return etichetta(g);
  if (g.quantita === 1) return /^[aeiou]/.test(s.nome) ? `l\u2019${s.nome}` : `${s.genere === "m" ? "il" : "la"} ${s.nome}`;
  return `${s.genere === "f" ? "le" : g.quantita === 8 || g.quantita === 11 || g.quantita >= 80 && g.quantita < 90 ? "gli" : "i"} ${g.quantita} ${s.plurale}`;
}
var PREP = { di: { il: "del", lo: "dello", la: "della", "l\u2019": "dell\u2019", i: "dei", gli: "degli", le: "delle" }, da: { il: "dal", lo: "dallo", la: "dalla", "l\u2019": "dall\u2019", i: "dai", gli: "dagli", le: "dalle" } };
function conPreposizione(p, g) {
  const t = conArticolo(g), m = /^(il|lo|la|i|gli|le) (.+)$/.exec(t);
  if (m) return `${PREP[p][m[1]]} ${m[2]}`;
  return t.startsWith("l\u2019") ? PREP[p]["l\u2019"] + t.slice(2) : `${p} ${t}`;
}
function elenco(a) {
  return a.length < 2 ? a[0] ?? "" : `${a.slice(0, -1).join(", ")} e ${a[a.length - 1]}`;
}

// src/nucleo/gelo.ts
var RUSTICA = -4;
function valutaGelo(g, z, n, imp) {
  const s = soglie(g), r = { livello: "nessuno", tipo: "gelo", gravita: 0, soglia: s.gelo?.v ?? null, margine: 0, soloSuperficie: false, discordi: false, da: null, a: null, ore: 0, profondo: false, soglie: s, rustica: false };
  if (!s.gelo) {
    r.livello = n.tmin ? "nessuno" : "ignoto";
    if (n.tmin && n.tminPrudente <= 0) {
      r.livello = "possibile";
      r.gravita = 1;
    }
    return r;
  }
  if (!n.tmin || !n.ore.length) {
    r.livello = "ignoto";
    return r;
  }
  const coperta = z.copertura === "serra" || z.copertura === "tunnel", m = imp.margini;
  let margine = coperta ? m.sfavorevoli : n.raggelamento === "favorevoli" ? m.favorevoli : n.raggelamento === "sfavorevoli" ? m.sfavorevoli : m.parziali;
  if (!coperta && z.avvallamento === "si") margine += m.avvallamento;
  r.margine = margine;
  const T2 = n.tmin.med, L = n.tminPrudente, S = s.gelo.v, giovane = g.fase === "semenzaio" || g.fase === "trapianto" || g.fase === "fioritura" || g.fase === "germogli";
  r.rustica = S <= RUSTICA;
  const vicino = r.rustica ? L <= S || T2 - margine < S : L <= S + margine;
  r.discordi = n.tmin.min <= S && n.tmin.max > S;
  const finestra = (limite, prudente) => {
    const o = n.ore.filter((x) => (prudente ? Math.min(x.temp.min, x.temp.med) : x.temp.med) <= limite);
    if (o.length) {
      r.da = o[0].t;
      r.a = o[o.length - 1].t;
      r.ore = o.length;
    } else if (n.oraMinima) {
      r.da = r.a = n.oraMinima;
      r.ore = 1;
    }
  };
  if (T2 <= S) {
    r.livello = "probabile";
    r.gravita = 3;
    r.profondo = T2 <= S - 2;
    finestra(S, false);
  } else if (vicino) {
    r.livello = "possibile";
    r.soloSuperficie = L > S;
    r.gravita = L <= S || n.raggelamento === "favorevoli" && (z.avvallamento === "si" || giovane || T2 <= S + 2) ? 2 : 1;
    finestra(S + margine, true);
  } else if (s.freddo && T2 <= s.freddo.v) {
    r.livello = "possibile";
    r.tipo = "freddo";
    r.soglia = s.freddo.v;
    r.gravita = giovane ? 2 : 1;
    finestra(s.freddo.v, false);
  }
  return r;
}
function oraTiepida(ore, soglia, da, a) {
  const limite = Math.max(soglia + 3, 3);
  const o = ore.find((x) => x.t >= da && x.t <= a && x.temp.med >= limite && x.temp.min > Math.max(soglia, 0));
  return o ? o.t : null;
}

// src/nucleo/acqua.ts
var litriNetti = (mm2, m2) => mm2 * m2;
var litriLordi = (netti, efficienza) => efficienza && efficienza > 0 && efficienza <= 1 ? netti / efficienza : null;
var minutiIrrigazione = (lordi, portata) => lordi != null && portata && portata > 0 ? lordi / portata : null;
var eventiDi = (g, ev) => ev.filter((e) => !e.annullato && (e.gruppi?.length ? e.gruppi.includes(g.id) : e.zonaId === g.zonaId));
function ultimaLettura(g, ev) {
  let u = null;
  for (const e of eventiDi(g, ev)) if (e.tipo === "terreno" && e.valore != null && (!u || e.t > u.t)) u = e;
  return u ? { valore: u.valore, t: u.t } : null;
}
function ultimaAcqua(g, ev) {
  let t = null;
  for (const e of eventiDi(g, ev)) if (e.tipo === "irrigato" && (t == null || e.t > t)) t = e.t;
  return t;
}
function et0Fra(serie, da, a) {
  const s = serie.find((x) => x.modello === "ecmwf_ifs") ?? serie[0];
  if (!s) return null;
  let tot = 0, n = 0, attese = 0;
  for (let t = Math.ceil(da / ORA) * ORA; t <= a; t += ORA) {
    attese++;
    const v = valore(s, "et0", t);
    if (v != null) {
      tot += v;
      n++;
    }
  }
  return attese === 0 ? 0 : n >= attese * 0.95 ? tot : null;
}
function copre(p, da, a) {
  if (a - da <= 2 * ORA) return true;
  if (!p?.length) return false;
  let tot = 0, fino = da;
  for (const x of [...p].sort((q, r) => q.da - r.da)) {
    const i = Math.max(fino, x.da), f = Math.min(a, x.a);
    if (f > i) {
      tot += f - i;
      fino = f;
    }
  }
  return tot >= (a - da - 3 * ORA) * 0.9;
}
function bilancio(g, z, ev, serie, locale, vicina, ora) {
  const r = { modo: "condizionale", deficit: null, raw: null, taw: null, kc: null, et0: null, litri: null, lordi: null, minuti: null, lettura: ultimaLettura(g, ev), mancano: [], note: [] };
  const s = g.specie ? SPECIE.get(g.specie) : void 0, k = s ? kcFase(s, g.fase) : null;
  if (g.contenitore === "vaso") {
    r.mancano.push("Per i vasi il calcolo di campo non vale: conta il controllo del substrato.");
    return r;
  }
  if (!s?.kc || !k) r.mancano.push("Manca un coefficiente colturale verificato per questa pianta.");
  if (z.suolo === "ns") r.mancano.push("Manca il tipo di suolo della zona.");
  const l = r.lettura;
  if (!l || ora - l.t > 14 * GIORNO) r.mancano.push("Manca un controllo recente del terreno da cui partire.");
  if (r.mancano.length || !s?.kc || !k || z.suolo === "ns" || !l) return r;
  const suolo = SUOLI[z.suolo], taw = 1e3 * (suolo.cc - suolo.pa) * s.kc.radici;
  const et0 = et0Fra(serie, l.t, ora);
  if (et0 == null) {
    r.mancano.push("Manca l\u2019evapotraspirazione dei giorni trascorsi dall\u2019ultimo controllo.");
    return r;
  }
  const riparata = z.riparoPioggia === "si" || z.copertura === "serra" || z.copertura === "tunnel";
  if (locale && !copre(locale, l.t, ora)) {
    r.note.push("Il pluviometro non copre tutto il tempo dall\u2019ultimo controllo.");
    locale = null;
  }
  if (!riparata && !locale && !copre(vicina, l.t, ora)) {
    r.mancano.push("Non \xE8 nota la pioggia caduta dall\u2019ultimo controllo del terreno.");
    return r;
  }
  const giorni = Math.max(1, (ora - l.t) / GIORNO), etc = et0 * k.kc / giorni;
  const p = Math.max(0.1, Math.min(0.8, s.kc.p + 0.04 * (5 - etc))), raw = p * taw;
  const irr = eventiDi(g, ev).filter((e) => e.tipo === "irrigato" && e.t > l.t && e.t <= ora).sort((a, b) => a.t - b.t);
  const sup = g.superficie ?? null;
  const m = serie.find((x) => x.modello === "ecmwf_ifs") ?? serie[0];
  const corri = (piogge) => {
    let d = l.valore === 2 ? 0 : l.valore === 1 ? raw / 2 : raw;
    const eventi = [];
    const perGiorno = /* @__PURE__ */ new Map();
    if (!riparata) {
      for (const x of piogge) if (x.a > l.t && x.a <= ora) {
        const g0 = Math.floor(x.a / GIORNO);
        perGiorno.set(g0, (perGiorno.get(g0) ?? 0) + x.mm);
      }
    }
    for (const [g0, mm2] of perGiorno) {
      const soglia = 0.2 * (et0 / giorni);
      if (mm2 >= soglia) eventi.push({ t: Math.min(ora, (g0 + 1) * GIORNO - 1), f: (x) => x - mm2 });
    }
    for (const e of irr) {
      const mm2 = e.valore != null && sup ? e.valore * (z.efficienza ?? 1) / sup : null;
      eventi.push({ t: e.t, f: (x) => mm2 == null ? Math.min(x, raw / 2) : x - mm2 });
    }
    eventi.sort((a, b) => a.t - b.t);
    let i = 0;
    for (let t = Math.ceil(l.t / ORA) * ORA; t <= ora; t += ORA) {
      while (i < eventi.length && eventi[i].t <= t) d = Math.max(0, eventi[i++].f(d));
      d = Math.min(taw, d + (valore(m, "et0", t) ?? 0) * k.kc);
    }
    while (i < eventi.length) d = Math.max(0, eventi[i++].f(d));
    return d;
  };
  const max = corri(locale ?? []), min2 = locale ? max : corri(vicina ?? []);
  if (irr.some((e) => e.valore == null)) r.note.push("Un\u2019irrigazione \xE8 senza quantit\xE0: \xE8 stata considerata parziale.");
  if (irr.some((e) => e.valore != null) && z.efficienza == null) r.note.push("Efficienza dell\u2019impianto non indicata: tutta l\u2019acqua data \xE8 considerata utile.");
  if (!locale && !riparata) r.note.push(vicina?.length ? "La pioggia viene da stazioni vicine, non dal tuo campo: il deficit \xE8 un intervallo." : "Nessuna pioggia misurata nella zona.");
  if (riparata) r.note.push("Zona riparata: la pioggia non \xE8 conteggiata.");
  r.modo = "numerico";
  r.deficit = { min: arrotonda(min2), max: arrotonda(max) };
  r.raw = arrotonda(raw);
  r.taw = arrotonda(taw);
  r.kc = arrotonda(k.kc, 2);
  r.et0 = arrotonda(et0);
  if (sup) {
    r.litri = arrotonda(litriNetti(max, sup), 0);
    r.lordi = litriLordi(litriNetti(max, sup), z.efficienza);
    r.minuti = minutiIrrigazione(r.lordi, z.portata);
  }
  return r;
}

// src/nucleo/piano.ts
var chiavePunto = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;
var gradi = (v) => {
  const s = arrotonda(v, 1).toFixed(1).replace(".", ",").replace(",0", "").replace("-", "\u2212");
  return (s === "\u22120" ? "0" : s) + "\xA0\xB0C";
};
var mm = (v) => arrotonda(v, 1).toString().replace(".", ",") + "\xA0mm";
var PESO = { ignoto: 0, nessuno: 0, possibile: 1, probabile: 2 };
var peggiore = (a, b) => {
  const o = ["alta", "media", "bassa", "insufficiente"];
  return o[Math.max(o.indexOf(a), o.indexOf(b))];
};
var fonte = (k) => {
  const f = FONTI[k];
  return { nome: f.nome, ...f.url ? { url: f.url } : {} };
};
var maiuscola = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function calcolaPiano(d) {
  const { ora, imp } = d, L = imp.luogo;
  const T2 = L.terreno, zone = d.zone.filter((z) => !z.eliminato).map((z) => T2 && z.tipo !== "vasi" && distanzaKm(z.lat, z.lon, T2.lat, T2.lon) < 0.3 ? { ...z, avvallamento: z.avvallamento === "ns" && avvallato(T2.forma) ? "si" : z.avvallamento, giacitura: z.giacitura === "ns" ? T2.forma === "pendio" ? "pendio" : "pianura" : z.giacitura } : z), gruppi = d.gruppi.filter((g) => !g.eliminato && !g.archiviato);
  const eventi = d.eventi.filter((e) => !e.annullato);
  const grezze = d.serie["*"] ?? [], q = quadroStazioni(d.stazioni, d.osservazioni, pesate(grezze, d.taratura ?? null, ora), L.lat, L.lon, L.quota, ora);
  const passate = q.quota == null ? /* @__PURE__ */ new Map() : analisiOraria(d.stazioni, d.osservazioni, L.lat, L.lon, q.quota, ora - (ORE_CONFRONTO + 1) * ORA, ora);
  const misurata = tara(grezze, passate, ora, q.quota), taratura = misurata.ore < 24 && d.taratura && ora - d.taratura.il < 10 * GIORNO ? d.taratura : misurata;
  const m0 = attesa(grezze, taratura, q.quota, ora);
  if (q.campo && q.ritocco && m0 != null) q.ritocco = { ...q.ritocco, scarto: q.campo.temp - m0, dettaglio: q.ritocco.dettaglio.map((x) => ({ ...x, modello: arrotonda(m0, 1) })) };
  const acquaVicina = pioggiaAlCampo(d.stazioni, d.osservazioni, L.lat, L.lon);
  const serie = {};
  for (const [k, s] of Object.entries(d.serie)) {
    if (k === "*") {
      serie[k] = prepara2(s, taratura, { quota: q.quota, adesso: q.campo, passate, pioggia: acquaVicina.ore }, ora);
      continue;
    }
    const z = zone.find((x) => chiavePunto(x.lat, x.lon) === k);
    if (!z) continue;
    const y = quadroStazioni(d.stazioni, d.osservazioni, s, z.lat, z.lon, z.quota, ora);
    serie[k] = prepara2(s, taratura, { quota: y.quota, adesso: y.campo, passate: /* @__PURE__ */ new Map(), pioggia: [] }, ora);
  }
  const seriePer = (lat, lon) => serie[chiavePunto(lat, lon)] ?? serie["*"] ?? [];
  const serieBase = seriePer(L.lat, L.lon), oggi = dataISO(ora), domani = piuGiorni(oggi, 1);
  const s0 = sole(L.lat, L.lon, oggi), s1 = sole(L.lat, L.lon, domani);
  const eta2 = etaDati(serieBase, ora);
  const seraOggi = ora < s0.alba + ORA ? piuGiorni(oggi, -1) : oggi;
  const correzione = (zonaId, per) => d.correzioni?.find((c) => c.applicata && c.periodo === per && c.zonaId === zonaId && (c.localeVerificata || imp.correzioneDaStazione)) ?? null;
  const cacheN = /* @__PURE__ */ new Map();
  const nottePer = (z, sera) => {
    const lat = z?.lat ?? L.lat, lon = z?.lon ?? L.lon, k = `${chiavePunto(lat, lon)}|${sera}|${z?.id ?? ""}`;
    let n = cacheN.get(k);
    if (!n) {
      n = notte(seriePer(lat, lon), lat, lon, sera, ora, sera === seraOggi ? q.ritocco : null, correzione(z?.id ?? null, "notte"));
      cacheN.set(k, n);
    }
    return n;
  };
  const cacheG = /* @__PURE__ */ new Map();
  const giornoPer = (z, data) => {
    const lat = z?.lat ?? L.lat, lon = z?.lon ?? L.lon, k = `${chiavePunto(lat, lon)}|${data}|${z?.id ?? ""}`;
    let g = cacheG.get(k);
    if (!g) {
      g = giorno(seriePer(lat, lon), data, correzione(z?.id ?? null, "giorno"));
      cacheG.set(k, g);
    }
    return g;
  };
  const azioni = [], avvisi = [], acqua = {};
  const fattoPer = (id) => eventi.filter((e) => e.azioneId === id && (e.tipo === "fatto" || e.tipo === "rimandato")).sort((a, b) => b.t - a.t)[0];
  const prossime = giornoPer(null, oggi).ore.concat(giornoPer(null, domani).ore).filter((o) => o.t >= ora - ORA && o.t <= ora + 24 * ORA);
  const temporali = prossime.filter((o) => o.temporali.length >= 1);
  const sicurezza = (entro) => {
    const t = temporali.filter((o) => o.t <= entro + ORA), v = prossime.filter((o) => o.t <= entro + ORA && (o.raffica ?? 0) >= 60);
    if (t.length) return `Possibili temporali ${dalleAlle(t[0].t, t[t.length - 1].t)}: esci solo se il cielo \xE8 tranquillo. Durante il temporale resta al chiuso.`;
    if (v.length) return `Raffiche forti ${dalleAlle(v[0].t, v[v.length - 1].t)}: non lavorare vicino ad alberi, scale e coperture.`;
    return void 0;
  };
  if (temporali.length) {
    const m = [...new Set(temporali.flatMap((o) => o.temporali))], gr = [...new Set(temporali.flatMap((o) => o.grandine))];
    avvisi.push({ tipo: "sicurezza", testo: `Possibili temporali ${quando(temporali[0].t, ora).split(" alle ")[0]} ${dalleAlle(temporali[0].t, temporali[temporali.length - 1].t)} secondo ${nomiModelli(m)}. Non uscire durante il temporale.${gr.length ? ` ${nomiModelli(gr)} segnala anche possibile grandine.` : ""}` });
  }
  const aggiungi = (a) => {
    const e = fattoPer(a.id);
    let stato = "aperta", rimandataA, titolo = a.titolo, dettaglio = a.dettaglio;
    if (e?.tipo === "fatto") {
      const f = e.firma, freddo = /^(gelo|freddo)/.test(a.evento);
      const peggio = f && (a.gravita > f.gravita && a.gravita >= 2 || f.riferimento != null && a.riferimento != null && (freddo ? a.riferimento <= f.riferimento - 2 : a.riferimento >= f.riferimento + 3));
      if (peggio) {
        titolo = freddo ? `Rinforza la protezione: ${elenco(a.gruppi.map((g) => g.nome))}` : a.titolo;
        dettaglio = `Le condizioni sono peggiorate da quando hai segnato \xABFatto\xBB. ${a.dettaglio}`;
      } else stato = "fatta";
    } else if (e?.tipo === "rimandato" && e.fino) {
      rimandataA = e.fino;
      if (ora < e.fino) stato = "rimandata";
    }
    const sic = stato === "aperta" && a.momento !== "prossimi" ? sicurezza(a.entro) : void 0;
    azioni.push({ ...a, titolo, dettaglio, stato, ...rimandataA ? { rimandataA } : {}, ...e ? { eventoStato: e.id } : {}, ...sic ? { sicurezza: sic } : {} });
  };
  const attNotte = (n) => attendibilita(n.nModelli, n.tmin ? n.tmin.max - n.tmin.min : null, n.anticipoOre, eta2);
  const attGiorno = (g) => attendibilita(g.nModelli, g.tmax ? g.tmax.max - g.tmax.min : null, Math.max(0, ((g.oraMax ?? ora) - ora) / ORA), eta2);
  const inAzione = (g) => ({ id: g.id, nome: etichetta(g), quantita: g.quantita });
  const minimeModelli = (n) => {
    const w = quote(serieBase, (n.inizio + n.fine) / 2 - (n.inizio + n.fine) / 2 % ORA), v = Object.entries(n.perModello).sort((a, b) => (w.get(b[0]) ?? 0) - (w.get(a[0]) ?? 0));
    return v.slice(0, v.length > 6 ? 5 : 6).map(([m, x]) => ({ voce: `Minima ${MODELLI[m].nome}`, valore: gradi(x), fonte: `${MODELLI[m].ente}, ${emissione(m)}${v.length > 6 ? `, pesa il ${Math.round((w.get(m) ?? 0) * 100)}%` : ""}` }));
  };
  const emissione = (m) => {
    const s = serieBase.find((x) => x.modello === m);
    return s?.emissione ? `corsa delle ${hhmm(s.emissione)} del ${dataBreve(s.emissione)}` : s ? `scaricato ${quando(s.scaricata, ora)}` : "orario non noto";
  };
  const sensib = (g) => {
    const s = soglie(g), sp = g.specie ? SPECIE.get(g.specie) : void 0;
    return `${maiuscola(etichetta(g))} (${FASI[g.fase].toLowerCase()}${g.contenitore === "vaso" ? ", in vaso" : ""}): ${s.gelo ? `gelo ${gradi(s.gelo.v)}, ${s.gelo.nota}` : "nessuna soglia di gelo"}${sp ? `. Classe RHS ${sp.rhs} (${CLASSI[sp.rhs].map((x) => gradi(x)).join(" / ")})` : ". Specie non in catalogo: consiglio generico"}`;
  };
  const datiNotte = (n) => [
    { voce: "Minima prevista (aria a 2 m)", valore: n.tmin ? `${gradi(n.tmin.med)}, da ${gradi(n.tmin.min)} a ${gradi(n.tmin.max)}` : "non disponibile", fonte: `media pesata di ${n.nModelli} previsioni` },
    ...minimeModelli(n),
    { voce: "Cielo nelle ore pi\xF9 fredde", valore: n.nubi == null ? "non disponibile" : `${Math.round(n.nubi)}% di nubi` },
    { voce: "Vento medio", valore: n.vento == null ? "non disponibile" : `${Math.round(n.vento)} km/h` },
    { voce: "Punto di rugiada", valore: n.rugiada == null ? "non disponibile" : gradi(n.rugiada) },
    ...q.ritocco && n.sera === seraOggi ? [{ voce: "Stazioni ora rispetto ai modelli", valore: `${q.ritocco.scarto > 0 ? "+" : ""}${arrotonda(q.ritocco.scarto, 1).toString().replace(".", ",").replace("-", "\u2212")} \xB0C`, fonte: `media pesata di ${q.ritocco.stazioni} stazioni MeteoHub${q.ritocco.dettaglio.length ? `, soprattutto ${elenco(q.ritocco.dettaglio.slice(0, 3).map((x) => x.nome))}` : ""}` }] : []
  ];
  const TESTO_CIELO = { favorevoli: "cielo sereno e poco vento", parziali: "cielo o vento solo in parte favorevoli al gelo al suolo", sfavorevoli: "nubi o vento", ignote: "cielo e vento non noti" };
  const geloZona = (z, sera) => {
    const n = nottePer(z, sera);
    return { n, v: gruppi.filter((g) => g.zonaId === z.id).map((g) => ({ g, e: valutaGelo(g, z, n, imp) })) };
  };
  const azioneProtezione = (z, g) => {
    if (g.contenitore === "vaso" && g.vasoSpostabile !== "no" && z.ricovero !== "no") return "sposta";
    if (z.copertura === "serra" || z.copertura === "tunnel") return "chiudi";
    return g.contenitore === "vaso" ? "avvolgi" : "copri";
  };
  const VERBO = { sposta: "Sposta al riparo", copri: "Copri", avvolgi: "Avvolgi vaso e chioma:", chiudi: "Chiudi serra o tunnel per", rinforza: "Rinforza la copertura per" };
  let ignoti = 0, valutati = 0;
  for (const z of zone) {
    const { n, v } = geloZona(z, seraOggi);
    for (const x of v) {
      valutati++;
      if (x.e.livello === "ignoto") ignoti++;
    }
    const perTipo = /* @__PURE__ */ new Map();
    const tardi = n.oraMinima != null && ora >= n.oraMinima - ORA / 2;
    for (const x of v) {
      if (PESO[x.e.livello] === 0 || tardi) continue;
      const t = azioneProtezione(z, x.g), id = `gelo:${z.id}:${seraOggi}:${t}`, p = x.g.protezione;
      let tipo = t;
      if (p.stato === "riparato") {
        if (fattoPer(id)?.gruppi?.includes(x.g.id)) tipo = t;
        else continue;
      } else if (p.stato === "coperto" && !fattoPer(id)?.gruppi?.includes(x.g.id)) {
        if (x.e.profondo && z.tnt !== "pesante") tipo = "rinforza";
        else continue;
      }
      const a = perTipo.get(tipo) ?? [];
      a.push(x);
      perTipo.set(tipo, a);
    }
    for (const [tipo, xs] of perTipo) {
      const inizio = Math.min(...xs.map((x) => x.e.da ?? n.fine)), fine = Math.max(...xs.map((x) => x.e.a ?? n.fine)), grav = Math.max(...xs.map((x) => x.e.gravita));
      const prob = xs.some((x) => x.e.livello === "probabile"), gelo = xs.some((x) => x.e.tipo === "gelo"), superf = xs.every((x) => x.e.soloSuperficie || x.e.tipo === "freddo"), disc = xs.some((x) => x.e.discordi);
      const buio = quartoPrima(Math.min(n.inizio - 5 * 6e4, inizio - ORA));
      const entro = ora < buio - 10 * 6e4 ? buio : Math.max(ora + 30 * 6e4, Math.min(inizio - 30 * 6e4, ora + 2 * ORA));
      const rischio = !gelo ? `Notte fredda per queste piante ${dalleAlle(inizio, fine)}` : prob ? `Gelo probabile ${dalleAlle(inizio, fine)}` : superf ? `Possibile gelo al suolo ${dalleAlle(inizio, fine)}` : `Possibile gelo ${dalleAlle(inizio, fine)}`;
      const profondo = xs.some((x) => x.e.profondo), nomi = elenco(xs.map((x) => conArticolo(x.g)));
      const motivo = [
        n.tmin ? `Minima prevista ${gradi(n.tmin.med)} a 2 m, ${n.tmin.max - n.tmin.min < 0.3 ? "modelli concordi" : `tra ${gradi(n.tmin.min)} e ${gradi(n.tmin.max)} secondo i modelli`}.` : "",
        superf && gelo ? `Con ${TESTO_CIELO[n.raggelamento]}${z.avvallamento === "si" ? " e la zona in avvallamento" : ""} foglie e terreno possono essere pi\xF9 freddi dell\u2019aria. Il gelo non \xE8 certo.` : `Condizioni: ${TESTO_CIELO[n.raggelamento]}${z.avvallamento === "si" ? ", zona in avvallamento" : ""}.`,
        disc ? "I modelli non concordano sulla soglia: conviene essere prudenti." : "",
        n.notaPrudente ?? "",
        profondo && (tipo === "copri" || tipo === "rinforza") ? "Un telo leggero pu\xF2 non bastare: usa due strati, un telo pesante o un ricovero." : "",
        tipo === "copri" && z.tnt === "no" ? "Non hai segnato teli in questa zona: vanno bene anche lenzuola asciutte sollevate dalle foglie." : "",
        tipo === "copri" || tipo === "avvolgi" ? "Telo traspirante, fissato ai bordi prima del buio." : ""
      ].filter(Boolean).join(" ");
      const fk = /* @__PURE__ */ new Set(["fao_rugiada", ...xs.map((x) => (x.e.tipo === "freddo" ? x.e.soglie.freddo : x.e.soglie.gelo)?.fonte ?? "app"), ...profondo || tipo === "copri" ? ["fao_teli", "rhs_teli"] : [], ...tipo === "sposta" || tipo === "avvolgi" ? ["rhs_vasi"] : []]);
      aggiungi({
        id: `gelo:${z.id}:${seraOggi}:${tipo}`,
        tipo,
        evento: `${gelo ? "gelo" : "freddo"}:${seraOggi}`,
        momento: "sera",
        titolo: `${VERBO[tipo]} ${nomi}`,
        dettaglio: rischio,
        zonaId: z.id,
        zona: z.nome,
        gruppi: xs.map((x) => inAzione(x.g)),
        da: null,
        entro,
        gravita: grav,
        attendibilita: disc ? peggiore(attNotte(n), "media") : attNotte(n),
        motivo,
        riferimento: n.tminPrudente,
        prossimoControllo: n.fine,
        perche: {
          regola: `Avviso quando la minima pi\xF9 bassa credibile scende sotto la soglia della pianta pi\xF9 una fascia di attenzione di ${gradi(Math.max(...xs.map((x) => x.e.margine)))} (${TESTO_CIELO[n.raggelamento]}${z.avvallamento === "si" ? ", avvallamento" : ""}). ${xs.some((x) => x.e.rustica) ? "Per le piante rustiche la fascia si applica alla minima pi\xF9 probabile. " : ""}La fascia \xE8 un criterio prudenziale dell\u2019app, modificabile, non uno scarto misurato.`,
          dati: datiNotte(n),
          sensibilita: xs.map((x) => sensib(x.g)),
          fonti: [...fk].map(fonte),
          cambia: `Nubi o vento nella notte riducono il rischio al suolo. Una sonda all\u2019altezza delle piante direbbe quanto \xE8 pi\xF9 fredda la zona \xAB${z.nome}\xBB rispetto ai modelli.`
        }
      });
    }
    const giaVisti = /* @__PURE__ */ new Set();
    for (const mattina of new Set(parti(ora).ora < 14 && ora >= s0.alba - 3 * ORA ? [oggi, piuGiorni(seraOggi, 1)] : [piuGiorni(seraOggi, 1)])) {
      const sm = sole(z.lat, z.lon, mattina), protetti = gruppi.filter((g) => g.zonaId === z.id && !giaVisti.has(g.id) && g.protezione.stato === "coperto" && (g.protezione.dal ?? 0) < sm.alba);
      if (!protetti.length) continue;
      for (const g of protetti) giaVisti.add(g.id);
      const gm = giornoPer(z, mattina), prossima = geloZona(z, mattina), perEsito = /* @__PURE__ */ new Map();
      for (const g of protetti) {
        const s = soglie(g).gelo?.v ?? 0, t = oraTiepida(gm.ore, s, Math.max(sm.alba + 0.5 * ORA, 0), sm.alba + 5 * ORA), tardi2 = oraTiepida(gm.ore, s, sm.alba, sm.tramonto - 2 * ORA);
        const ancora = PESO[prossima.v.find((x) => x.g.id === g.id)?.e.livello ?? "nessuno"] > 0;
        const k = t != null ? ancora ? "arieggia" : "scopri" : "lascia", quandoT = t ?? tardi2 ?? sole(z.lat, z.lon, piuGiorni(mattina, 1)).alba + ORA;
        const a = perEsito.get(k) ?? [];
        a.push({ g, t: quandoT });
        perEsito.set(k, a);
      }
      for (const [k, xs] of perEsito) {
        const t = Math.max(...xs.map((x) => x.t)), nomi = elenco(xs.map((x) => conArticolo(x.g))), dalle = Math.round(t / ORA) * ORA;
        const chiudi = quartoPrima(sm.tramonto - 10 * 6e4), dtm = `${gm.tmax ? `Massima prevista ${gradi(gm.tmax.med)}. ` : ""}`;
        const testo = k === "scopri" ? [`Scopri ${nomi}`, `Dalle ${hhmm(dalle)} l\u2019aria torna mite`, `${dtm}La notte successiva non mostra rischi per queste piante: togli il telo e fallo asciugare.`] : k === "arieggia" ? [`Arieggia ${nomi}`, `Apri dalle ${hhmm(dalle)}, richiudi entro le ${hhmm(chiudi)}`, `${dtm}Anche la prossima notte pu\xF2 essere fredda: apri di giorno per evitare condensa e calore, poi richiudi prima del buio.`] : [`Lascia coperti ${nomi}`, "Fa ancora freddo: non scoprire", `${dtm}Nelle prime ore l\u2019aria resta sotto il limite prudente. Il nuovo controllo \xE8 ${quando(t, ora)}.`];
        aggiungi({
          id: `mattino:${z.id}:${mattina}:${k}`,
          tipo: k,
          evento: `mattino:${mattina}`,
          momento: mattina === oggi && ora >= sm.alba - ORA ? "oggi" : "domattina",
          titolo: testo[0],
          dettaglio: testo[1],
          zonaId: z.id,
          zona: z.nome,
          gruppi: xs.map((x) => inAzione(x.g)),
          da: k === "lascia" ? null : dalle,
          entro: k === "lascia" ? quartoPrima(sm.alba + 1.75 * ORA) : Math.min(dalle + 2 * ORA, sm.tramonto - ORA),
          gravita: 1,
          attendibilita: attGiorno(gm),
          motivo: testo[2],
          riferimento: gm.tmin?.min ?? null,
          prossimoControllo: k === "arieggia" ? chiudi : t,
          perche: { regola: "Si scopre solo quando la temperatura prevista supera di 3 \xB0C la soglia della pianta (almeno 3 \xB0C) e la notte dopo non \xE8 a rischio.", dati: [{ voce: "Massima prevista", valore: gm.tmax ? `${gradi(gm.tmax.med)}, da ${gradi(gm.tmax.min)} a ${gradi(gm.tmax.max)}` : "non disponibile" }, ...datiNotte(prossima.n).slice(0, 1).map((x) => ({ ...x, voce: "Minima della notte dopo" }))], sensibilita: xs.map((x) => sensib(x.g)), fonti: [fonte("rhs_teli"), fonte("app")], cambia: "Una mattina pi\xF9 calda o pi\xF9 nuvolosa del previsto sposta l\u2019orario." }
        });
      }
    }
    const daVedere = v.filter((x) => x.e.gravita >= 2 && x.g.protezione.stato !== "coperto" && !(perTipo.has("copri") && perTipo.get("copri").includes(x)));
    if (daVedere.length && ora < n.fine + 2 * ORA) aggiungi({
      id: `mattino:${z.id}:${piuGiorni(seraOggi, 1)}:controlla`,
      tipo: "controlla_piante",
      evento: `mattino:${piuGiorni(seraOggi, 1)}`,
      momento: ora > n.fine - ORA ? "oggi" : "domattina",
      titolo: `Controlla ${elenco(daVedere.map((x) => conArticolo(x.g)))}`,
      dettaglio: `Verso le ${hhmm(quartoPrima(n.fine))}, dopo la notte fredda`,
      zonaId: z.id,
      zona: z.nome,
      gruppi: daVedere.map((x) => inAzione(x.g)),
      da: n.fine - ORA / 2,
      entro: n.fine + 2 * ORA,
      gravita: 1,
      attendibilita: attNotte(n),
      motivo: "Guarda foglie e germogli. Se c\u2019\xE8 brina lascia che si sciolga da sola, senza toccare le piante.",
      riferimento: null,
      prossimoControllo: null,
      perche: { regola: "Dopo una notte a rischio l\u2019app propone sempre un controllo al mattino.", dati: datiNotte(n).slice(0, 1), sensibilita: daVedere.map((x) => sensib(x.g)), fonti: [fonte("app")], cambia: "Se la minima reale resta alta il controllo \xE8 solo una conferma." }
    });
  }
  const calde = (z, soglia, data) => {
    let n = 0;
    for (let i = 0; i < 8; i++) {
      const g = giornoPer(z, piuGiorni(data, -i));
      if (g.tmax && g.tmax.med >= soglia) n++;
      else break;
    }
    return n;
  };
  const OMBRA = /* @__PURE__ */ new Set(["lattuga", "ortensia", "basilico", "cavolo", "fragola"]);
  const gOggi = giornoPer(null, oggi), utileOggi = gOggi.oraMax != null && ora < gOggi.oraMax - 1.5 * ORA;
  const bersaglio = utileOggi && parti(ora).ora >= 5 ? oggi : domani;
  for (const z of zone) {
    const gz = giornoPer(z, bersaglio), qui2 = gruppi.filter((g) => g.zonaId === z.id);
    if (!gz.tmax) continue;
    const sb = sole(z.lat, z.lon, bersaglio), sera = bersaglio === domani, quandoG = sera ? "domani" : "oggi";
    const xs = qui2.map((g) => ({ g, s: soglie(g).caldo })).filter((x) => {
      if (!x.s || x.g.protezione.stato === "ombreggiato" && !fattoPer(`caldo:${z.id}:${bersaglio}`)?.gruppi?.includes(x.g.id)) return false;
      const giovane = x.g.fase === "semenzaio" || x.g.fase === "trapianto", seq = calde(z, x.s.giorno, bersaglio);
      if (gz.tmax.max < x.s.giorno) return false;
      const serve = giovane || OMBRA.has(x.g.specie ?? "") || x.g.contenitore === "vaso" || gz.tmax.med >= x.s.giorno + 3;
      return serve && (seq >= 2 || gz.tmax.med >= x.s.giorno + 3 || giovane || x.g.contenitore === "vaso");
    });
    if (xs.length && z.reteOmbra !== "no" || xs.some((x) => x.g.contenitore === "vaso" && x.g.vasoSpostabile !== "no")) {
      const seq = Math.max(...xs.map((x) => calde(z, x.s.giorno, bersaglio))), prob = gz.tmax.med >= Math.min(...xs.map((x) => x.s.giorno)), notteCalda = xs.find((x) => x.s.notte != null && gz.tmin && gz.tmin.med >= x.s.notte);
      const vasi = xs.every((x) => x.g.contenitore === "vaso" && x.g.vasoSpostabile !== "no");
      const picco = gz.oraMax ?? sb.alba + 8 * ORA, entro = sera ? quartoPrima(s0.tramonto > ora + ORA ? s0.tramonto - 10 * 6e4 : sb.alba + 3 * ORA) : quartoPrima(Math.max(ora + 45 * 6e4, picco - 3 * ORA));
      aggiungi({
        id: `caldo:${z.id}:${bersaglio}`,
        tipo: "ombreggia",
        evento: `caldo:${bersaglio}`,
        momento: sera ? "sera" : "oggi",
        titolo: vasi ? `Sposta all\u2019ombra ${elenco(xs.map((x) => conArticolo(x.g)))}` : `${sera ? "Prepara la rete ombreggiante per" : "Ombreggia"} ${elenco(xs.map((x) => conArticolo(x.g)))}`,
        dettaglio: `${maiuscola(quandoG)} caldo${gz.tmax.med >= 35 ? " intenso" : ""}${seq >= 2 ? ` per il ${ordinale(seq)} giorno` : ""}, picco verso le ${hhmm(Math.round(picco / ORA) * ORA)}`,
        zonaId: z.id,
        zona: z.nome,
        gruppi: xs.map((x) => inAzione(x.g)),
        da: null,
        entro,
        gravita: gz.tmax.med >= 38 || seq >= 3 && prob ? 3 : prob ? 2 : 1,
        attendibilita: attGiorno(gz),
        riferimento: gz.tmax.med,
        prossimoControllo: sb.tramonto - ORA,
        motivo: `Massima prevista ${gradi(gz.tmax.med)}, tra ${gradi(gz.tmax.min)} e ${gradi(gz.tmax.max)}.${notteCalda ? ` Anche la notte resta calda (${gradi(gz.tmin.med)}).` : ""} Usa una rete ventilata e sollevata: il telo antigelo trattiene calore.`,
        perche: { regola: "Avviso quando la massima prevista raggiunge la soglia di stress della pianta, con pi\xF9 peso a giorni consecutivi, piante giovani e vasi.", dati: [{ voce: "Massima prevista", valore: `${gradi(gz.tmax.med)}, da ${gradi(gz.tmax.min)} a ${gradi(gz.tmax.max)}`, fonte: `media pesata di ${gz.nModelli} previsioni` }, { voce: "Giorni consecutivi sopra soglia", valore: String(seq) }, { voce: "Radiazione massima", valore: gz.radMax == null ? "non disponibile" : `${Math.round(gz.radMax)} W/m\xB2` }], sensibilita: xs.map((x) => `${maiuscola(etichetta(x.g))} (${FASI[x.g.fase].toLowerCase()}): ${gradi(x.s.giorno)}${x.s.notte ? ` di giorno e ${gradi(x.s.notte)} di notte` : ""}. ${x.s.nota}`), fonti: [...new Set(xs.map((x) => x.s.fonte))].map(fonte), cambia: "Nubi, vento fresco o un terreno ben umido riducono lo stress." }
      });
    }
    const chiusa = z.copertura === "serra" || z.copertura === "tunnel", recente = eventi.some((e) => e.tipo === "fatto" && e.azioneId?.startsWith(`apri:${z.id}:`) && e.azioneId !== `apri:${z.id}:${bersaglio}` && ora - e.t < 4 * GIORNO);
    const telati = qui2.filter((g) => g.protezione.stato === "coperto");
    if (gz.tmax.med >= 25 && (chiusa && qui2.length && !recente || telati.length)) aggiungi({
      id: `apri:${z.id}:${bersaglio}`,
      tipo: chiusa ? "apri" : "togli_telo",
      evento: `apri:${bersaglio}`,
      momento: sera ? "domattina" : "oggi",
      titolo: chiusa ? `Apri ${z.copertura === "serra" ? "la serra" : "il tunnel"}: ${z.nome}` : `Togli il telo ${elenco(telati.map((g) => conPreposizione("da", g)))}`,
      dettaglio: `Entro le ${hhmm(quartoPrima(Math.max(ora + 30 * 6e4, sb.alba + 3 * ORA)))}, prima che il sole scaldi`,
      zonaId: z.id,
      zona: z.nome,
      gruppi: (chiusa ? qui2 : telati).map(inAzione),
      da: sb.alba,
      entro: quartoPrima(Math.max(ora + 30 * 6e4, sb.alba + 3 * ORA)),
      gravita: gz.tmax.med >= 30 ? 2 : 1,
      attendibilita: attGiorno(gz),
      riferimento: gz.tmax.med,
      prossimoControllo: sb.tramonto - ORA,
      motivo: `Massima prevista ${gradi(gz.tmax.med)}: sotto plastica o telo la temperatura sale molto di pi\xF9.`,
      perche: { regola: "Con massima prevista di almeno 25 \xB0C le coperture vanno aperte al mattino. Il valore \xE8 un criterio dell\u2019app.", dati: [{ voce: "Massima prevista", valore: gradi(gz.tmax.med) }], sensibilita: [], fonti: [fonte("rhs_teli"), fonte("app")], cambia: "Con cielo coperto il riscaldamento \xE8 minore." }
    });
  }
  const vicina = acquaVicina.ore.length ? acquaVicina.ore.map((p) => ({ da: p.t - ORA, a: p.t, mm: p.mm })) : null;
  const gDom = giornoPer(null, domani), seiCaldo = (g) => (g.tmax?.med ?? -99) >= imp.soglieGenerali.vasoCaldo;
  const mattinaAcqua = ora < s0.alba + 3 * ORA ? oggi : domani, sAcqua = mattinaAcqua === oggi ? s0 : s1, momentoAcqua = mattinaAcqua === oggi ? "oggi" : "domattina";
  const pioggiaFra = (z) => {
    const g1 = giornoPer(z, mattinaAcqua);
    return g1.pioggia ? { med: g1.pioggia.med, prob: g1.prob, max: g1.pioggia.max } : null;
  };
  for (const z of zone) {
    const terra = gruppi.filter((g) => g.zonaId === z.id && g.contenitore === "terra"), vasi = gruppi.filter((g) => g.zonaId === z.id && g.contenitore === "vaso");
    const serie2 = seriePer(z.lat, z.lon), locale = d.pioggiaZona?.[z.id] ?? null, sonda = d.terrenoZona?.[z.id], evZ = sonda ? [...eventi, { id: "sonda", t: sonda.t, tipo: "terreno", zonaId: z.id, valore: sonda.valore, aggiornato: sonda.t }] : eventi;
    const daIrrigare = [], daControllare = [], umidi = [];
    for (const g of terra) {
      const a = bilancio(g, z, evZ, serie2, locale, vicina, ora);
      acqua[g.id] = a;
      const let1 = ultimaLettura(g, evZ), irr = ultimaAcqua(g, evZ), base = Math.max(let1 && let1.valore > 0 ? let1.t : 0, irr ?? 0);
      if (let1 && let1.valore > 0 && ora - let1.t < 30 * ORA) {
        umidi.push(g);
        continue;
      }
      if (a.modo === "numerico" && a.deficit) {
        if (a.deficit.min >= a.raw) daIrrigare.push({ g, a });
        else if (a.deficit.max >= a.raw) daControllare.push(g);
        continue;
      }
      const e0 = giornoPer(z, oggi).et0;
      if (e0 == null || e0 < 2 && !(let1?.valore === 0)) continue;
      if (let1?.valore === 0 && (irr ?? 0) < let1.t) {
        daIrrigare.push({ g, a });
        continue;
      }
      const cons = base && ora - base < 7 * GIORNO ? et0Fra(serie2, base, ora) : null;
      if (cons == null || cons >= 15) daControllare.push(g);
    }
    const caldo = seiCaldo(giornoPer(z, oggi)) || seiCaldo(gDom), pf = pioggiaFra(z), dettPioggia = pf ? [{ voce: `Scenario di pioggia (${mattinaAcqua === oggi ? "oggi" : "domani"})`, valore: `${mm(pf.med)}, fino a ${mm(pf.max)}${pf.prob != null ? `, probabilit\xE0 ${Math.round(pf.prob)}% (insieme ECMWF)` : ""}`, fonte: "previsione, non entra nel bilancio" }] : [];
    const fontiAcqua = [fonte("fao_kc"), fonte("fao_acqua"), fonte("fao_suoli")], entroM = quartoPrima(sAcqua.alba + 2.5 * ORA);
    if (daIrrigare.length) {
      const num2 = daIrrigare.filter((x) => x.a.litri != null), asciutto = daIrrigare.some((x) => x.a.modo !== "numerico"), tot = num2.reduce((s, x) => s + x.a.litri, 0), lordi = num2.length && num2.every((x) => x.a.lordi != null) ? num2.reduce((s, x) => s + x.a.lordi, 0) : null, minuti2 = num2.length && num2.every((x) => x.a.minuti != null) ? num2.reduce((s, x) => s + x.a.minuti, 0) : null;
      const maxD = Math.max(0, ...daIrrigare.map((x) => x.a.deficit?.max ?? 0)), aspetta = !!pf && z.riparoPioggia !== "si" && z.copertura !== "serra" && z.copertura !== "tunnel" && pf.med >= maxD && pf.med >= 3 && (pf.prob ?? 0) >= 60;
      const acquaTesto = num2.length === daIrrigare.length && tot > 0 ? `circa ${Math.round(tot)} litri netti${lordi != null ? `, ${Math.round(lordi)} dall\u2019impianto` : ""}${minuti2 != null ? `, ${Math.round(minuti2)} minuti` : ""}` : "bagna lentamente al piede e ricontrolla dopo un\u2019ora";
      aggiungi({
        id: `acqua:${z.id}:${mattinaAcqua}:${aspetta ? "aspetta" : "irriga"}`,
        tipo: aspetta ? "aspetta_acqua" : "irriga",
        evento: `acqua:${mattinaAcqua}`,
        momento: momentoAcqua,
        titolo: aspetta ? `Aspetta a irrigare ${elenco(daIrrigare.map((x) => conArticolo(x.g)))}` : `Irriga ${elenco(daIrrigare.map((x) => conArticolo(x.g)))}`,
        dettaglio: aspetta ? `Possibile pioggia (${mm(pf.med)}): ricontrolla il terreno ${quando(entroM, ora)}` : maiuscola(acquaTesto),
        zonaId: z.id,
        zona: z.nome,
        gruppi: daIrrigare.map((x) => inAzione(x.g)),
        da: sAcqua.alba,
        entro: entroM,
        gravita: caldo ? 2 : 1,
        attendibilita: asciutto ? "media" : locale ? "alta" : "media",
        riferimento: maxD,
        prossimoControllo: entroM + GIORNO,
        motivo: aspetta ? "La pioggia prevista potrebbe bastare. Non \xE8 ancora caduta: se non arriva, l\u2019irrigazione resta da fare." : asciutto ? "Hai segnato il terreno asciutto." : `Deficit stimato ${mm(maxD)}, oltre la riserva facile (${mm(Math.min(...daIrrigare.map((x) => x.a.raw)))}).`,
        perche: { regola: "Bilancio FAO-56: ETc = ET\u2080 \xD7 Kc, meno pioggia efficace e irrigazione, entro la riserva del suolo. Si irriga quando il deficit supera la riserva facilmente utilizzabile.", dati: [...daIrrigare.flatMap((x) => x.a.deficit ? [{ voce: `Deficit ${etichetta(x.g)}`, valore: x.a.deficit.min === x.a.deficit.max ? mm(x.a.deficit.max) : `da ${mm(x.a.deficit.min)} a ${mm(x.a.deficit.max)}`, fonte: `Kc ${String(x.a.kc).replace(".", ",")}, ET\u2080 ${mm(x.a.et0)}, riserva facile ${mm(x.a.raw)}` }] : [{ voce: etichetta(x.g), valore: "terreno segnato asciutto" }]), ...dettPioggia], sensibilita: daIrrigare.flatMap((x) => [...x.a.note, ...x.a.mancano]), fonti: fontiAcqua, cambia: "Un pluviometro nella zona toglie l\u2019incertezza sulla pioggia. Suolo, superficie e portata permettono litri e minuti." }
      });
    }
    if (daControllare.length) aggiungi({
      id: `terreno:${z.id}:${mattinaAcqua}`,
      tipo: "controlla_terreno",
      evento: `acqua:${mattinaAcqua}`,
      momento: momentoAcqua,
      titolo: `Controlla il terreno: ${z.nome}`,
      dettaglio: `A 5\u201310 cm vicino alle radici ${elenco(daControllare.map((g) => conPreposizione("di", g)))}`,
      zonaId: z.id,
      zona: z.nome,
      gruppi: daControllare.map(inAzione),
      da: sAcqua.alba,
      entro: entroM,
      gravita: caldo ? 2 : 1,
      attendibilita: "media",
      riferimento: null,
      prossimoControllo: entroM + GIORNO,
      motivo: "Se \xE8 asciutto irriga al piede, se \xE8 umido aspetta. Segna l\u2019esito: l\u2019app riparte da l\xEC.",
      perche: { regola: "Senza dati sufficienti l\u2019app non inventa litri: propone un controllo e un\u2019azione che dipende dall\u2019esito.", dati: [...daControllare.flatMap((g) => acqua[g.id]?.deficit ? [{ voce: `Deficit ${etichetta(g)}`, valore: `da ${mm(acqua[g.id].deficit.min)} a ${mm(acqua[g.id].deficit.max)}` }] : []), ...dettPioggia], sensibilita: [...new Set(daControllare.flatMap((g) => [...acqua[g.id]?.mancano ?? [], ...acqua[g.id]?.note ?? []]))], fonti: fontiAcqua, cambia: "La pioggia prevista non annulla il controllo: conta quella davvero caduta." }
    });
    if (umidi.length && caldo && giornoPer(z, mattinaAcqua).tmax && ora - Math.max(...umidi.map((g) => ultimaLettura(g, evZ).t)) > 3 * ORA) aggiungi({
      id: `terreno:${z.id}:${mattinaAcqua}:umido`,
      tipo: "controlla_terreno",
      evento: `acqua:${mattinaAcqua}`,
      momento: momentoAcqua,
      titolo: `Ricontrolla il terreno: ${z.nome}`,
      dettaglio: `Alle 7, prima di decidere se irrigare`,
      zonaId: z.id,
      zona: z.nome,
      gruppi: umidi.map(inAzione),
      da: sAcqua.alba,
      entro: entroM,
      gravita: 1,
      attendibilita: "media",
      riferimento: null,
      prossimoControllo: entroM + GIORNO,
      motivo: "Il terreno risulta ancora umido: con il caldo pu\xF2 bastare l\u2019ombra. Non irrigare a prescindere.",
      perche: { regola: "Un terreno gi\xE0 umido non va bagnato solo perch\xE9 fa caldo.", dati: dettPioggia, sensibilita: [], fonti: [fonte("fao_acqua")], cambia: "Se al mattino \xE8 asciutto a 5\u201310 cm, irriga." }
    });
    const secchi = vasi.filter((g) => {
      const l = ultimaLettura(g, evZ);
      return l?.valore === 0 && (ultimaAcqua(g, evZ) ?? 0) < l.t && ora - l.t < 3 * GIORNO;
    });
    if (secchi.length) aggiungi({
      id: `vasi:${z.id}:${oggi}:bagna`,
      tipo: "irriga",
      evento: `vasi:${oggi}`,
      momento: ora < s0.tramonto - ORA ? "sera" : "domattina",
      titolo: `Bagna ${elenco(secchi.map((g) => conArticolo(g)))}`,
      dettaglio: "Substrato asciutto: acqua lenta finch\xE9 esce dal fondo",
      zonaId: z.id,
      zona: z.nome,
      gruppi: secchi.map(inAzione),
      da: null,
      entro: ora < s0.tramonto - ORA ? quartoPrima(s0.tramonto) : entroM,
      gravita: caldo ? 3 : 2,
      attendibilita: "alta",
      riferimento: null,
      prossimoControllo: ora + 20 * ORA,
      motivo: "Hai segnato il substrato asciutto. Con il caldo i vasi si svuotano in fretta. Svuota poi il sottovaso.",
      perche: { regola: "I vasi si regolano sul controllo del substrato, non sul bilancio di campo.", dati: [{ voce: "Ultimo controllo", valore: "asciutto" }], sensibilita: [], fonti: [fonte("rhs_vasi")], cambia: "Dopo \xABHo irrigato\xBB il piano si aggiorna." }
    });
    const incerti = vasi.filter((g) => !secchi.includes(g)).filter((g) => {
      const l = ultimaLettura(g, evZ), b = Math.max(l && l.valore > 0 ? l.t : 0, ultimaAcqua(g, evZ) ?? 0), c = b ? et0Fra(serie2, b, ora) : null;
      return caldo ? ora - b > 20 * ORA : (gDom.et0 ?? 0) >= 2 && (c == null || c >= 6);
    });
    if (incerti.length) aggiungi({
      id: `vasi:${z.id}:${mattinaAcqua}:controlla`,
      tipo: "controlla_vasi",
      evento: `vasi:${mattinaAcqua}`,
      momento: momentoAcqua,
      titolo: `Controlla ${incerti.length === 1 ? "il vaso" : "i vasi"}: ${elenco(incerti.map((g) => etichetta(g)))}`,
      dettaglio: (gDom.tmax?.med ?? 0) >= 32 ? "Due volte al giorno con questo caldo" : "Un dito nel substrato, vicino alle radici",
      zonaId: z.id,
      zona: z.nome,
      gruppi: incerti.map(inAzione),
      da: sAcqua.alba,
      entro: entroM,
      gravita: caldo ? 2 : 1,
      attendibilita: "media",
      riferimento: null,
      prossimoControllo: ora + GIORNO,
      motivo: "Se \xE8 asciutto bagna finch\xE9 l\u2019acqua esce dal fondo. Se \xE8 umido aspetta.",
      perche: { regola: "Nei periodi caldi o ventosi i vasi vanno controllati ogni giorno, due volte con molto caldo.", dati: [{ voce: "Massima prevista", valore: gDom.tmax ? gradi(gDom.tmax.med) : "non disponibile" }], sensibilita: [], fonti: [fonte("rhs_vasi")], cambia: "Vasi grandi, ombra e pacciamatura allungano i tempi." }
    });
  }
  const fin = giornoPer(null, oggi).ore.concat(giornoPer(null, domani).ore, giornoPer(null, piuGiorni(domani, 1)).ore.slice(0, 7)).filter((o) => o.t >= ora && o.t <= ora + 36 * ORA);
  const entroPrima = (inizio) => {
    const l = Math.min(inizio - ORA, ora < s0.tramonto ? Math.max(s0.tramonto - 10 * 6e4, 0) : inizio - ORA);
    return quartoPrima(Math.max(ora + 30 * 6e4, l));
  };
  for (const z of zone) {
    const qui2 = gruppi.filter((g) => g.zonaId === z.id);
    if (!qui2.length) continue;
    const giovani = qui2.some((g) => g.fase === "trapianto" || g.fase === "semenzaio"), extra = z.riparoVento === "si" ? 15 : 0, sg = (giovani ? imp.soglieGenerali.rafficaTrapianti : imp.soglieGenerali.raffica) + extra;
    const v = fin.filter((o) => (o.rafficaMax ?? 0) >= sg);
    if (v.length && z.copertura !== "serra") {
      const prob = v.filter((o) => (o.raffica ?? 0) >= sg), max = Math.max(...v.map((o) => o.rafficaMax)), g0 = dataISO(v[0].t), coperti = qui2.some((g) => g.protezione.stato === "coperto" || g.protezione.stato === "ombreggiato");
      aggiungi({
        id: `vento:${z.id}:${g0}`,
        tipo: "fissa",
        evento: `vento:${g0}`,
        momento: dataISO(entroPrima(v[0].t)) === oggi ? "sera" : "domattina",
        titolo: `Fissa ${[coperti ? "teli e reti" : "", z.tipo === "vasi" ? "i vasi" : "i tutori"].filter(Boolean).join(" e ")}: ${z.nome}`,
        dettaglio: `Raffiche ${prob.length ? "probabili" : "possibili"} fino a ${Math.round(max)} km/h ${quando(v[0].t, ora).split(" alle ")[0]} ${dalleAlle(v[0].t, v[v.length - 1].t)}`,
        zonaId: z.id,
        zona: z.nome,
        gruppi: qui2.map(inAzione),
        da: null,
        entro: entroPrima(v[0].t),
        gravita: max >= 75 && prob.length ? 3 : prob.length ? 2 : 1,
        attendibilita: attGiorno(giornoPer(z, g0)),
        riferimento: max,
        prossimoControllo: v[v.length - 1].t + 2 * ORA,
        motivo: `${giovani ? "Ci sono piante giovani. " : ""}${z.riparoVento === "si" ? "La zona \xE8 riparata: la soglia \xE8 pi\xF9 alta. " : ""}Lega i rami lunghi e zavorra i bordi dei teli.`,
        perche: { regola: `Avviso con raffiche previste oltre ${sg} km/h. \xC8 un criterio generale dell\u2019app (scala Beaufort), non una soglia di specie.`, dati: [{ voce: "Raffica massima", valore: `${Math.round(max)} km/h`, fonte: "fonti pi\xF9 ventose" }, { voce: "Raffica pi\xF9 probabile", valore: `${Math.round(Math.max(...v.map((o) => o.raffica ?? 0)))} km/h` }], sensibilita: [...new Set(qui2.map((g) => g.specie ? SPECIE.get(g.specie)?.vento : void 0).filter((x) => !!x))], fonti: [fonte("app")], cambia: "Muri e siepi possono riparare o creare vortici: osserva la tua zona." }
      });
    }
    for (const data of [oggi, domani]) {
      const g = giornoPer(z, data);
      if (!g.pioggia || z.copertura === "serra" || z.copertura === "tunnel") continue;
      const piove = g.ore.filter((o) => (o.pioggia?.med ?? 0) >= 0.5 && o.t >= ora);
      if (!piove.length) continue;
      if (g.pioggia.max >= imp.soglieGenerali.pioggia24 || (g.pioggiaOraMax ?? 0) >= imp.soglieGenerali.pioggiaOra) {
        const lento = z.drenaggio === "lento" || z.avvallamento === "si", vs = qui2.some((x) => x.contenitore === "vaso"), prob = g.pioggia.med >= imp.soglieGenerali.pioggia24;
        if (!lento && !vs && !prob) continue;
        aggiungi({
          id: `pioggia:${z.id}:${data}`,
          tipo: "drenaggio",
          evento: `pioggia:${data}`,
          momento: dataISO(entroPrima(piove[0].t)) === oggi ? "sera" : "domattina",
          titolo: vs ? `Svuota i sottovasi e libera gli scoli: ${z.nome}` : `Libera scoli e canalette: ${z.nome}`,
          dettaglio: `Pioggia forte ${prob ? "probabile" : "possibile"} ${data === oggi ? "oggi" : "domani"}: ${mm(g.pioggia.med)}${g.pioggia.max - g.pioggia.med >= 1 ? `, fino a ${mm(g.pioggia.max)}` : ""}`,
          zonaId: z.id,
          zona: z.nome,
          gruppi: qui2.map(inAzione),
          da: null,
          entro: entroPrima(piove[0].t),
          gravita: lento && prob ? 2 : 1,
          attendibilita: attGiorno(g),
          riferimento: g.pioggia.med,
          prossimoControllo: piove[piove.length - 1].t + 2 * ORA,
          motivo: `${lento ? "Il terreno drena lentamente o \xE8 in avvallamento. " : ""}Dopo la pioggia controlla i ristagni e sospendi le irrigazioni.`,
          perche: { regola: `Avviso oltre ${imp.soglieGenerali.pioggia24} mm in un giorno o ${imp.soglieGenerali.pioggiaOra} mm in un\u2019ora: criterio generale dell\u2019app, modificabile.`, dati: [{ voce: "Pioggia prevista", valore: `${mm(g.pioggia.med)}, da ${mm(g.pioggia.min)} a ${mm(g.pioggia.max)}` }, { voce: "Probabilit\xE0", valore: g.prob == null ? "non disponibile" : `${Math.round(g.prob)}%`, fonte: "insieme ECMWF" }], sensibilita: [], fonti: [fonte("app")], cambia: "I rovesci sono molto locali: la quantit\xE0 sul campo pu\xF2 essere diversa." }
        });
      }
      if ((g.neve ?? 0) >= 5) aggiungi({ id: `neve:${z.id}:${data}`, tipo: "neve", evento: `neve:${data}`, momento: "sera", titolo: `Sostieni rami e coperture: ${z.nome}`, dettaglio: `Possibili ${Math.round(g.neve)} cm di neve ${data === oggi ? "oggi" : "domani"}`, zonaId: z.id, zona: z.nome, gruppi: qui2.map(inAzione), da: null, entro: entroPrima(piove[0].t), gravita: 2, attendibilita: attGiorno(g), riferimento: g.neve, prossimoControllo: daData(piuGiorni(data, 1), 8), motivo: "Il peso pu\xF2 piegare teli e rami. Dopo la nevicata scuoti piano dal basso, senza salire su scale.", perche: { regola: "Avviso con almeno 5 cm previsti: criterio dell\u2019app.", dati: [{ voce: "Neve prevista", valore: `${Math.round(g.neve)} cm` }], sensibilita: [], fonti: [fonte("app")], cambia: "La quota neve pu\xF2 cambiare in poche ore." } });
    }
  }
  const giorni = [], notti = [];
  for (let i = 0; i < (d.orizzonte ?? 14); i++) {
    const data = piuGiorni(oggi, i), g = giornoPer(null, data);
    if (!g.ore.length || !g.completo && i > 0) break;
    const n = nottePer(null, data);
    if (i < 7 && n.tmin) notti.push(n);
    const dettaglio = i < 3 ? "orario" : i < 7 ? "preparazione" : "tendenza", at = attGiorno(g);
    giorni.push({ data, giorno: g, notte: n, dettaglio, attendibilita: dettaglio === "tendenza" ? peggiore(at, "bassa") : at, zone: zone.map((z) => ({ zonaId: z.id, zona: z.nome, voci: rischiGiorno(z, data) })) });
  }
  function rischiGiorno(z, data) {
    const out = [], g = giornoPer(z, data), { v } = geloZona(z, data), qui2 = gruppi.filter((x) => x.zonaId === z.id);
    for (const tipo of ["gelo", "freddo"]) {
      const x = v.filter((y) => y.e.tipo === tipo && PESO[y.e.livello] > 0);
      if (x.length) {
        const l = x.some((y) => y.e.livello === "probabile") ? "probabile" : "possibile";
        out.push({ tipo, livello: l, gravita: Math.max(...x.map((y) => y.e.gravita)), testo: `${tipo === "gelo" ? "Gelo" : "Notte fredda"} ${l} per ${elenco(x.map((y) => conArticolo(y.g)))}`, intervento: "Prepara teli o ricovero prima del buio" });
      }
    }
    const c = qui2.map((x) => ({ x, s: soglie(x).caldo })).filter((y) => y.s && g.tmax && g.tmax.max >= y.s.giorno);
    if (c.length && g.tmax) out.push({ tipo: "caldo", livello: c.some((y) => g.tmax.med >= y.s.giorno) ? "probabile" : "possibile", gravita: g.tmax.med >= 35 ? 2 : 1, testo: `Caldo, massima ${gradi(g.tmax.med)}: ${elenco(c.map((y) => conArticolo(y.x)))}`, intervento: "Ombra ventilata e controllo del terreno al mattino" });
    if (qui2.length && (g.rafficaMax ?? 0) >= imp.soglieGenerali.raffica) out.push({ tipo: "vento", livello: (g.raffica ?? 0) >= imp.soglieGenerali.raffica ? "probabile" : "possibile", gravita: 2, testo: `Raffiche fino a ${Math.round(g.rafficaMax)} km/h`, intervento: "Fissa teli, tutori e vasi" });
    if (g.pioggia && g.pioggia.max >= imp.soglieGenerali.pioggia24) out.push({ tipo: "pioggia", livello: g.pioggia.med >= imp.soglieGenerali.pioggia24 ? "probabile" : "possibile", gravita: 1, testo: `Pioggia abbondante, fino a ${mm(g.pioggia.max)}`, intervento: "Libera gli scoli e sospendi l\u2019irrigazione" });
    if (g.temporali.length) out.push({ tipo: "temporale", livello: g.codice === "temporale" ? "probabile" : "possibile", gravita: 2, testo: `Temporali secondo ${nomiModelli(g.temporali)}${g.grandine.length ? ", con possibile grandine" : ""}`, intervento: "Sistema prima, poi resta al chiuso" });
    if ((g.neve ?? 0) >= 1) out.push({ tipo: "neve", livello: "possibile", gravita: 1, testo: `Possibile neve, ${Math.round(g.neve)} cm`, intervento: "Controlla coperture e rami" });
    return out;
  }
  const primoSerio = giorni.slice(1, 7).find((g) => g.data !== seraOggi && g.zone.some((z) => z.voci.some((v) => v.gravita >= 2 && (v.tipo === "gelo" || v.tipo === "caldo" || v.tipo === "vento"))));
  if (primoSerio) {
    const z0 = primoSerio.zone.filter((z) => z.voci.some((v) => v.gravita >= 2)), voci = z0.flatMap((z) => z.voci.filter((v) => v.gravita >= 2 && v.tipo !== "temporale")), t = voci[0], n = primoSerio.notte;
    const giaCoperto = azioni.some((a) => a.evento.startsWith(t.tipo) && a.evento.endsWith(primoSerio.data));
    if (!giaCoperto) aggiungi({
      id: `prossimi:${primoSerio.data}:${t.tipo}`,
      tipo: "controlla_piante",
      evento: `prossimi:${primoSerio.data}`,
      momento: "prossimi",
      titolo: `${maiuscola(nomeGiorno(daData(primoSerio.data, 12)))}: ${t.testo.charAt(0).toLowerCase() + t.testo.slice(1)}`,
      dettaglio: t.intervento,
      zonaId: z0[0].zonaId,
      zona: elenco(z0.map((z) => z.zona)),
      gruppi: [],
      da: null,
      entro: quartoPrima(sole(L.lat, L.lon, primoSerio.data).tramonto),
      gravita: 1,
      attendibilita: primoSerio.attendibilita,
      motivo: "\xC8 presto per i dettagli: controlla di avere teli, reti e spazio al riparo.",
      riferimento: null,
      prossimoControllo: daData(piuGiorni(primoSerio.data, -1), 16),
      perche: { regola: "Dal quarto al settimo giorno l\u2019app indica solo come prepararsi.", dati: [{ voce: "Minima", valore: n.tmin ? gradi(n.tmin.med) : "\u2014" }, { voce: "Massima", valore: primoSerio.giorno.tmax ? gradi(primoSerio.giorno.tmax.med) : "\u2014" }], sensibilita: [], fonti: [fonte("app")], cambia: "Le previsioni oltre tre giorni cambiano spesso." }
    });
  }
  const modelli = serieBase.map((s) => MODELLI[s.modello].nome), usate = q.schede.filter((s) => s.impiego === "usata").length, nBase = nottePer(null, seraOggi);
  const livello = !serieBase.length || !nBase.tmin ? "insufficiente" : eta2 > 18 ? "vecchia" : modelli.length < 3 || !usate ? "parziale" : "buona";
  const testoQ = livello === "insufficiente" ? "Dati insufficienti" : livello === "vecchia" ? `Dati vecchi di ${Math.round(eta2)} ore` : `${modelli.length} prevision${modelli.length === 1 ? "e" : "i"}, ${usate ? `${usate} stazion${usate === 1 ? "e" : "i"}` : "nessuna stazione"}`;
  const rischioIgnoto = livello === "insufficiente" || valutati > 0 && ignoti === valutati || (eta2 ?? 99) > 36;
  if (rischioIgnoto) avvisi.push({ tipo: "dati", testo: "Rischio non valutabile: mancano previsioni aggiornate. Non considerare la notte tranquilla, controlla il bollettino ufficiale e proteggi le piante pi\xF9 delicate se il cielo \xE8 sereno." });
  else if (livello === "vecchia") avvisi.push({ tipo: "dati", testo: `Le previsioni hanno ${Math.round(eta2)} ore: valgono come indicazione, da confermare appena torna la connessione.` });
  if (!usate && livello !== "insufficiente") avvisi.push({ tipo: "dati", testo: "Nessuna stazione aggiornata: le stime vengono solo dalle previsioni." });
  const ordine = { sera: 0, oggi: 0, domattina: 1, prossimi: 2 };
  const aperte = (a) => a.stato === "aperta" ? 0 : a.stato === "rimandata" ? 1 : 2;
  azioni.sort((a, b) => aperte(a) - aperte(b) || ordine[a.momento] - ordine[b.momento] || a.entro - b.entro || b.gravita - a.gravita);
  const lim = Math.max(s0.tramonto, ora + 2 * ORA), i0 = azioni.findIndex((a) => a.stato === "aperta" && a.momento !== "prossimi" && a.momento !== "domattina" && a.entro <= lim && a.gravita === Math.max(...azioni.filter((x) => x.stato === "aperta" && x.momento !== "prossimi" && x.momento !== "domattina" && x.entro <= lim).map((x) => x.gravita)));
  if (i0 > 0) azioni.unshift(...azioni.splice(i0, 1));
  return { calcolato: ora, alba: s0.alba, tramonto: s0.tramonto, albaDomani: s1.alba, qualita: { livello, testo: testoQ, etaOre: eta2, modelli, stazioniUsate: usate }, azioni, notti, giorni, avvisi, schede: q.schede, ritocco: q.ritocco, campo: q.campo, quota: q.quota, taratura, serie, pioggia: acquaVicina.ore, pluviometri: acquaVicina.stazioni, acqua, rischioIgnoto };
}
var pesate = (s, t, ora) => t ? s.map((x) => {
  const v = t.voci[x.modello];
  return v ? { ...x, pesi: { breve: v.breve, lungo: v.lungo, ora } } : x;
}) : s;
var ORD = ["", "primo", "secondo", "terzo", "quarto", "quinto", "sesto", "settimo", "ottavo"];
var ordinale = (n) => ORD[n] ?? `${n}\xB0`;

// src/nucleo/notifiche.ts
var minuti = (s) => {
  const [o, m] = s.split(":").map(Number);
  return o * 60 + (m ?? 0);
};
function inSilenzio(ora, n) {
  const a = minuti(n.silenzioDa), b = minuti(n.silenzioA), p = parti(ora), x = p.ora * 60 + p.minuto;
  return a === b ? false : a < b ? x >= a && x < b : x >= a || x < b;
}
function oraRiepilogo(data, tramonto, n) {
  const [o, m] = n.ora.split(":").map(Number);
  return Math.min(daData(data, o, m ?? 0), Math.floor((tramonto - (n.margineTramonto + 10) * 6e4) / 3e5) * 3e5);
}
function riduci(p) {
  return { calcolato: p.calcolato, alba: p.alba, tramonto: p.tramonto, albaDomani: p.albaDomani, rischioIgnoto: p.rischioIgnoto, avvisi: p.avvisi, azioni: p.azioni.map(({ id, tipo, evento, momento, titolo, dettaglio, da, entro, gravita, stato, rimandataA, zona, sicurezza }) => ({ id, tipo, evento, momento, titolo, dettaglio, da, entro, gravita, stato, zona, ...rimandataA ? { rimandataA } : {}, ...sicurezza ? { sicurezza } : {} })) };
}
var seme = (a) => a.map((x) => ({ id: x.id, evento: x.evento, gravita: x.gravita }));
var link = (id) => id ? `#azione=${encodeURIComponent(id)}` : "#meteo";
var corta = (s, n = 230) => s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n - 1)) + "\u2026";
function decidi(ora, p, imp, inviate) {
  const n = imp.notifiche;
  if (!n.attive) return [];
  const oggi = dataISO(ora), fatte = new Set(inviate.map((i) => i.chiave)), out = [];
  const aperte = p.azioni.filter((a) => a.stato === "aperta"), sera = aperte.filter((a) => (a.momento === "sera" || a.momento === "oggi") && a.entro > ora - ORA), mattino = aperte.filter((a) => a.momento === "domattina"), poi = aperte.filter((a) => a.momento === "prossimi");
  const tRiep = oraRiepilogo(oggi, p.tramonto, n), kRiep = `riepilogo:${oggi}`;
  const detto = (a) => inviate.some((i) => ora - i.t < 40 * ORA && i.azioni.some((x) => x.id === a.id && x.gravita >= a.gravita));
  const ignoto = p.rischioIgnoto;
  if (!fatte.has(kRiep) && ora >= tRiep && ora < p.tramonto + 2 * ORA) {
    const serve = sera.length + mattino.length > 0 || ignoto;
    if (n.frequenza === "ogni_giorno" || serve) {
      const righe2 = [];
      if (ignoto) righe2.push("Dati meteo insufficienti: rischio non valutabile. Controlla il bollettino ufficiale.");
      if (sera[0]) righe2.push(`${sera[0].titolo} entro le ${hhmm(sera[0].entro)}. ${sera[0].dettaglio}.`);
      if (sera.length > 1) righe2.push(sera.length === 2 ? "Un altro intervento prima di sera." : `Altri ${sera.length - 1} interventi prima di sera.`);
      if (mattino[0]) righe2.push(`Domattina: ${mattino[0].titolo.charAt(0).toLowerCase() + mattino[0].titolo.slice(1)}.`);
      if (poi[0]) righe2.push(`Poi: ${poi[0].titolo}.`);
      if (!righe2.length) righe2.push("Nessun intervento con i dati disponibili. Prossimo riepilogo domani.");
      const primo = sera[0] ?? mattino[0];
      out.push({ chiave: kRiep, tipo: "riepilogo", titolo: ignoto ? "Dati insufficienti per stanotte" : sera.length ? ora > p.tramonto - 20 * 6e4 ? "Da fare adesso" : `Da fare prima di sera: ${sera.length}` : "Orto e giardino, stasera", corpo: corta(righe2.join(" ")), pagina: link(primo?.id), urgente: sera.some((a) => a.gravita >= 3), scade: p.tramonto + ORA, azioni: seme([...sera, ...mattino]) });
    }
  }
  const riepOra = out.length > 0, riepFatto = fatte.has(kRiep);
  if (!riepOra) {
    const urg = sera.filter((a) => a.gravita >= 2 && !detto(a) && (riepFatto ? a.entro - ora <= 3 * ORA : a.entro < tRiep + 30 * 6e4));
    if (urg.length) {
      const a = urg[0];
      out.push({ chiave: `urgente:${a.id}:${a.gravita}`, tipo: riepFatto ? "cambiamento" : "urgente", titolo: riepFatto ? "La situazione \xE8 cambiata" : "Da fare adesso", corpo: corta(`${a.titolo} entro le ${hhmm(a.entro)}. ${a.dettaglio}.${a.sicurezza ? ` ${a.sicurezza}` : ""}${urg.length > 1 ? ` E altri ${urg.length - 1}.` : ""}`), pagina: link(a.id), urgente: true, scade: Math.max(a.entro, ora + ORA), azioni: seme(urg) });
    } else if (riepFatto && ora < p.tramonto + 3 * ORA) {
      const nuove = sera.filter((a) => a.gravita >= 2 && !detto(a));
      if (nuove.length && inviate.filter((i) => i.tipo === "cambiamento" && dataISO(i.t) === oggi).length < 2) {
        const a = nuove[0];
        out.push({ chiave: `cambio:${oggi}:${a.id}:${a.gravita}`, tipo: "cambiamento", titolo: "La situazione \xE8 cambiata", corpo: corta(`${a.titolo} entro le ${hhmm(a.entro)}. ${a.dettaglio}.`), pagina: link(a.id), urgente: a.gravita >= 3, scade: Math.max(a.entro, ora + ORA), azioni: seme(nuove) });
      }
    }
  }
  const annunciati = /* @__PURE__ */ new Map();
  for (const i of inviate) if (ora - i.t < 24 * ORA && i.tipo !== "rientro" && i.tipo !== "mattino") {
    for (const a of i.azioni) if (a.gravita >= 2 && /^(gelo|freddo|caldo|vento)/.test(a.evento)) annunciati.set(a.evento, i.t);
  }
  if (!ignoto) for (const [e, t] of annunciati) {
    const [tipo, data] = e.split(":"), fine = tipo === "gelo" || tipo === "freddo" ? daData(piuGiorni(data, 1), 6) : daData(data, 14);
    if (ora > fine || p.azioni.some((a) => a.evento === e || tipo === "gelo" && a.evento === `freddo:${data}`) || p.calcolato <= t) continue;
    out.push({ chiave: `rientro:${e}`, tipo: "rientro", titolo: "Allarme rientrato", corpo: `${{ gelo: "Il gelo", freddo: "Il freddo intenso", caldo: "Il caldo intenso", vento: "Il vento forte" }[tipo] ?? "Il rischio"} previsto per ${nomeGiorno(daData(data, 12))} non \xE8 pi\xF9 probabile secondo i dati delle ${hhmm(p.calcolato)}.`, pagina: "#meteo", urgente: false, scade: fine, azioni: [] });
  }
  const kMat = `mattino:${oggi}`, ma = aperte.filter((a) => a.momento === "oggi" && /^(mattino|acqua|vasi|apri)/.test(a.evento) && (a.da ?? a.entro - 2 * ORA) <= ora + 10 * 6e4 && a.entro > ora && (a.gravita >= 2 || /^mattino/.test(a.evento)));
  if (!fatte.has(kMat) && parti(ora).ora < 12 && ma.length) out.push({ chiave: kMat, tipo: "mattino", titolo: "Controllo del mattino", corpo: corta(ma.slice(0, 3).map((a) => `${a.titolo}. ${a.dettaglio}.`).join(" ")), pagina: link(ma[0].id), urgente: false, scade: Math.max(...ma.map((a) => a.entro)), azioni: seme(ma) });
  for (const a of p.azioni) if (a.rimandataA && a.stato !== "fatta" && ora >= a.rimandataA && ora < a.entro + ORA) out.push({ chiave: `rinvio:${a.id}:${a.rimandataA}`, tipo: "rinvio", titolo: "Avevi rimandato", corpo: corta(`${a.titolo} entro le ${hhmm(a.entro)}. ${a.dettaglio}.`), pagina: link(a.id), urgente: a.gravita >= 3, scade: a.entro + ORA, azioni: seme([a]) });
  const quieto = inSilenzio(ora, n);
  return out.filter((m) => !fatte.has(m.chiave) && m.scade > ora && (!quieto || m.urgente && n.urgentiInSilenzio));
}

// src/nucleo/verifica.ts
function emissioni(serie, lat, lon, punto, ora, giorni = 3) {
  const out = [], oggi = dataISO(ora);
  for (let i = 0; i <= giorni; i++) for (const periodo of ["notte", "giorno"]) {
    const data = piuGiorni(oggi, i), s = sole(lat, lon, data), da = periodo === "notte" ? s.tramonto : s.alba, a = periodo === "notte" ? sole(lat, lon, piuGiorni(data, 1)).alba + ORA : s.tramonto;
    if (da <= ora) continue;
    const modelli = {};
    const v = [], w = [];
    for (const x of serie) {
      const o = [];
      for (let t = Math.ceil(da / ORA) * ORA; t <= a; t += ORA) o.push(valore(x, "temp", t));
      const b = numeri(o);
      if (b.length < o.length) continue;
      const e = periodo === "notte" ? Math.min(...b) : Math.max(...b);
      modelli[x.modello] = e;
      v.push(e);
      w.push(pesoA(x, (da + a) / 2));
    }
    if (!v.length) continue;
    const em = numeri(serie.map((x) => x.emissione));
    out.push({ chiave: `${punto}|${data}|${periodo}|${i}`, punto, data, periodo, anticipoG: i, emissione: em.length ? Math.max(...em) : null, registrata: ora, valida: da, mediana: arrotonda(serie.some((x) => x.pesi) ? mediaPesata(v, w) : mediana(v)), min: Math.min(...v), max: Math.max(...v), modelli });
  }
  return out;
}

// src/nucleo/sensori.ts
function condizioniSensori(sensori, misure2, ora) {
  const pioggiaZona = {}, terrenoZona = {};
  for (const s of sensori) {
    if (s.eliminato || s.inPausa) continue;
    const l = [...misure2[s.id] ?? []].sort((a, b) => a.t - b.t), u = l[l.length - 1];
    if (!u) continue;
    const st = statoSensore(s, u.t, ora);
    if (s.tipo === "pluviometro") {
      if (st === "offline" || pioggiaZona[s.zonaId]) continue;
      const buco = s.modoPioggia !== "contatore" && l.some((x, i) => i > 0 && x.t - l[i - 1].t > Math.max(3 * ORA, s.frequenzaMin * 12 * 6e4) && x.t > ora - 14 * GIORNO);
      if (buco) continue;
      pioggiaZona[s.zonaId] = pioggiaSensore(s, l).intervalli.filter((i) => i.q !== "scartata" && i.a > ora - 14 * GIORNO).map(({ da, a, mm: mm2 }) => ({ da, a, mm: mm2 }));
    }
    if (s.tipo === "umidita_terreno" && s.calibrato && s.secco != null && s.bagnato != null && s.secco !== s.bagnato && ora - u.t < 6 * ORA) {
      const q = (u.v - s.secco) / (s.bagnato - s.secco);
      terrenoZona[s.zonaId] = { valore: q < 0.3 ? 0 : q < 0.8 ? 1 : 2, t: u.t, nome: s.nome };
    }
  }
  return { pioggiaZona, terrenoZona };
}

// src/server/push.ts
var te2 = new TextEncoder();
var unisci = (...a) => {
  const r = new Uint8Array(new ArrayBuffer(a.reduce((s, x) => s + x.length, 0)));
  let o = 0;
  for (const x of a) {
    r.set(x, o);
    o += x.length;
  }
  return r;
};
async function generaVapid() {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return { pubblica: b64u(await crypto.subtle.exportKey("raw", k.publicKey)), privata: await crypto.subtle.exportKey("jwk", k.privateKey) };
}
async function intestazioneVapid(endpoint, v, soggetto, ora) {
  const p = `${b64u(te2.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })))}.${b64u(te2.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(ora / 1e3) + 12 * 3600, sub: soggetto })))}`;
  const k = await crypto.subtle.importKey("jwk", { ...v.privata, key_ops: ["sign"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return `vapid t=${p}.${b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, te2.encode(p)))}, k=${v.pubblica}`;
}
async function hkdf(sale, ikm, info, n) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sale, info }, k, n * 8));
}
async function cifraPush(testo, p256dh, auth) {
  const ua = daB64u(p256dh), segreto = daB64u(auth), sale = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey)), pub = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const comune = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, eph.privateKey, 256));
  const ikm = await hkdf(segreto, comune, unisci(te2.encode("WebPush: info\0"), ua, as), 32);
  const cek = await hkdf(sale, ikm, unisci(te2.encode("Content-Encoding: aes128gcm\0")), 16), nonce = await hkdf(sale, ikm, unisci(te2.encode("Content-Encoding: nonce\0")), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, unisci(te2.encode(testo), new Uint8Array([2]))));
  const testa = new Uint8Array(new ArrayBuffer(21));
  testa.set(sale);
  new DataView(testa.buffer).setUint32(16, 4096);
  testa[20] = as.length;
  return unisci(testa, as, c);
}
var OSPITI = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
function endpointValido(u, extra) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && OSPITI.some((o) => o.test(x.hostname)) || !!extra && x.origin === extra;
  } catch {
    return false;
  }
}
async function invia(f, isc, dati2, v, soggetto, o) {
  const corpo2 = await cifraPush(JSON.stringify(dati2), isc.p256dh, isc.auth);
  try {
    const r = await f(isc.endpoint, { method: "POST", headers: { authorization: await intestazioneVapid(isc.endpoint, v, soggetto, o.ora), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(Math.max(60, Math.round(o.ttl))), urgency: o.urgente ? "high" : "normal", topic: o.argomento }, body: corpo2, signal: AbortSignal.timeout(15e3) });
    await r.body?.cancel();
    return { ok: r.status >= 200 && r.status < 300, codice: r.status, scaduta: r.status === 404 || r.status === 410, riprova: r.status === 429 || r.status >= 500 };
  } catch {
    return { ok: false, codice: 0, scaduta: false, riprova: true };
  }
}

// src/server/lavori.ts
var TETTO_METEO = 800;
async function impostazioni(db2) {
  const r = await db2.una(`SELECT json FROM righe WHERE tipo = 'impostazioni' AND id = 'uniche'`), j = r ? JSON.parse(r.json) : {};
  return { ...IMPOSTAZIONI, ...j, notifiche: { ...IMPOSTAZIONI.notifiche, ...j.notifiche }, margini: { ...IMPOSTAZIONI.margini, ...j.margini }, soglieGenerali: { ...IMPOSTAZIONI.soglieGenerali, ...j.soglieGenerali }, luogo: { ...IMPOSTAZIONI.luogo, ...j.luogo } };
}
var righe = async (db2, tipo) => (await db2.tutte(`SELECT json FROM righe WHERE tipo = ?`, tipo)).map((r) => JSON.parse(r.json));
async function conta(db2, ora, fonte2, n, tetto) {
  const g = dataISO(ora), r = await db2.una(`SELECT n FROM consumi WHERE giorno = ? AND fonte = ?`, g, fonte2);
  if ((r?.n ?? 0) + n > tetto) return false;
  await db2.esegui(`INSERT INTO consumi (giorno, fonte, n) VALUES (?, ?, ?) ON CONFLICT (giorno, fonte) DO UPDATE SET n = n + excluded.n`, g, fonte2, n);
  return true;
}
function punti(imp, zone) {
  const a = (v) => imp.approssima ? Math.round(v * 100) / 100 : v, L = imp.luogo;
  const p = [{ chiave: "*", lat: a(L.lat), lon: a(L.lon), quota: L.quota }];
  for (const z of zone) if (!z.eliminato && distanzaKm(z.lat, z.lon, L.lat, L.lon) > 3 && !p.some((x) => x.chiave === chiavePunto(z.lat, z.lon)) && p.length < 3) p.push({ chiave: chiavePunto(z.lat, z.lon), lat: a(z.lat), lon: a(z.lon), quota: z.quota });
  return p;
}
var CHI = "OrtoMeteo/1.3 (uso personale; https://github.com/francescoandreoli95/ortometeo)";
async function json(am2, u, ms = 2e4, testate) {
  const r = await am2.fetch(u, { headers: { accept: "application/json", "user-agent": CHI }, signal: AbortSignal.timeout(ms) });
  testate?.(r.headers);
  const t = await r.text();
  if (!r.ok) {
    let m = "";
    try {
      m = JSON.parse(t).reason ?? "";
    } catch {
    }
    throw new Error(`${new URL(u).hostname}: risposta ${r.status}${m ? ` (${m})` : ""}`);
  }
  return JSON.parse(t);
}
function accorcia(s, ora) {
  const da = Math.max(0, Math.floor((ora - (s.modello === "ecmwf_ifs" ? 8 : 2) * GIORNO - s.t0) / ORA)), a = Math.min(s.n, Math.ceil((ora + 5 * GIORNO - s.t0) / ORA)), v = {};
  for (const k of Object.keys(s.var)) v[k] = s.var[k].slice(da, a);
  return { ...s, t0: s.t0 + da * ORA, n: a - da, var: v };
}
var salvaSerie = (db2, punto, s) => db2.esegui(`INSERT INTO serie (punto, modello, emissione, scaricata, json) VALUES (?, ?, ?, ?, ?) ON CONFLICT (punto, modello) DO UPDATE SET emissione = excluded.emissione, scaricata = excluded.scaricata, json = excluded.json`, punto, s.modello, s.emissione, s.scaricata, JSON.stringify(s));
async function lavoroModello(am2, p, m, ora) {
  const o = am2.origini?.meteo ?? ORIGINE_METEO, vecchia = await am2.db.una(`SELECT emissione, scaricata FROM serie WHERE punto = ? AND modello = ?`, p.chiave, m);
  if (m === "met_norway") {
    let scade = ora + ORA;
    const s2 = accorcia(leggiNorvegia(await json(am2, urlNorvegia(p.lat, p.lon, p.quota, am2.origini?.norvegia), 2e4, (h) => {
      const x = Date.parse(h.get("expires") ?? "");
      if (x > scade) scade = x;
    }), ora, p.quota), ora);
    await salvaSerie(am2.db, p.chiave, s2);
    await sporca(am2.db);
    return Math.min(scade + 6e4, ora + 3 * ORA);
  }
  const giorni = Math.min(6, MODELLI[m].giorni);
  let em = null;
  try {
    em = leggiEmissione(await json(am2, urlMeta(m, o), 1e4), ora);
  } catch {
  }
  if (vecchia && em != null && vecchia.emissione === em && ora - vecchia.scaricata < 10 * ORA) return ora + ORA;
  if (vecchia && em == null && ora - vecchia.scaricata < 3 * ORA) return ora + ORA;
  if (!await conta(am2.db, ora, "open-meteo", peso(variabili(m).length, giorni + 7), TETTO_METEO)) throw new Error("Limite giornaliero prudenziale raggiunto: riprendo domani");
  const s = accorcia(leggiPrevisione(await json(am2, urlPrevisione(m, p.lat, p.lon, p.quota, 7, o, giorni, 1)), m, ora, em), ora);
  await salvaSerie(am2.db, p.chiave, s);
  await sporca(am2.db);
  return ora + ORA;
}
async function lavoroOsservazioni(am2, f, imp, ora) {
  const p = punti(imp, [])[0], u = await am2.db.una(`SELECT MAX(o.t) AS t FROM osservazioni o WHERE o.var = ?`, f === "pioggia" ? "pioggia" : "temp");
  const da = Math.floor(Math.max(ora - (f === "pioggia" ? 48 : 6) * ORA, (u?.t ?? 0) - ORA) / ORA) * ORA, r = leggiOsservazioni(await json(am2, urlOsservazioni(f, da, ora, p.lat, p.lon, f === "pioggia" ? RAGGI.pioggia : RAGGI.servizio, am2.origini?.meteohub ?? ORIGINE_METEOHUB)));
  await molte(am2.db, "stazioni", ["id", "json", "visto"], r.stazioni.map((s) => [s.id, JSON.stringify(s), ora]), `ON CONFLICT (id) DO UPDATE SET visto = excluded.visto`);
  await molte(am2.db, "osservazioni", ["st", "var", "t", "v", "dur", "q", "motivo"], r.osservazioni.filter((o) => f === "pioggia" || o.t % (30 * 6e4) === 0 || o.t > ora - 40 * 6e4).map((o) => [o.st, o.var, o.t, o.v, o.dur ?? null, o.q, o.motivo ?? null]), `ON CONFLICT (st, var, t) DO UPDATE SET v = excluded.v, dur = excluded.dur, q = excluded.q WHERE excluded.dur IS NULL OR osservazioni.dur IS NULL OR excluded.dur >= osservazioni.dur`);
  if (r.osservazioni.length) await sporca(am2.db);
  return ora + (f === "pioggia" ? ORA : ORA / 2);
}
var sporca = (db2) => scriviMeta(db2, "da_ricalcolare", "1");
async function datiPiano(am2, ora) {
  const { db: db2 } = am2, imp = await impostazioni(db2), zone = await righe(db2, "zona"), gruppi = await righe(db2, "gruppo"), sensori = (await righe(db2, "sensore")).filter((s) => !s.eliminato);
  const eventi = (await db2.tutte(`SELECT json FROM righe WHERE tipo = 'evento' AND aggiornato > ?`, ora - 20 * GIORNO)).map((r) => JSON.parse(r.json)), correzioni = await righe(db2, "correzione");
  const serie = {};
  for (const r of await db2.tutte(`SELECT punto, modello, json FROM serie WHERE scaricata > ?`, ora - 4 * GIORNO)) if (ID_SERVIZIO.includes(r.modello)) (serie[r.punto] ??= []).push(JSON.parse(r.json));
  const stazioni = (await db2.tutte(`SELECT json FROM stazioni WHERE visto > ?`, ora - 2 * GIORNO)).map((r) => JSON.parse(r.json));
  const oss = await db2.tutte(`SELECT st, var, t, v, dur, q, motivo FROM osservazioni WHERE t > ? AND (var = 'pioggia' OR t > ?)`, ora - 5 * GIORNO, ora - 8 * ORA);
  const mis = {};
  for (const m of await db2.tutte(`SELECT sensore, t, v FROM misure WHERE t > ? ORDER BY t`, ora - 14 * GIORNO)) (mis[m.sensore] ??= []).push({ t: m.t, v: m.v });
  const taratura = (await righe(db2, "taratura"))[0] ?? null;
  return { ora, imp, zone, gruppi, eventi, serie, stazioni, osservazioni: oss, correzioni, taratura, ...condizioniSensori(sensori, mis, ora) };
}
var INTERROTTO = "Interrotto prima della fine";
async function lavoroPiano(am2, ora, orizzonte) {
  await scriviMeta(am2.db, "da_ricalcolare", "0");
  const d = await datiPiano(am2, ora), p = calcolaPiano({ ...d, orizzonte });
  await scriviMeta(am2.db, "piano", JSON.stringify(riduci(p)));
  return ora + ORA / 2;
}
async function lavoroArchivio(am2, ora) {
  const imp = await impostazioni(am2.db), s = (await am2.db.tutte(`SELECT json FROM serie WHERE punto = '*'`)).map((r) => JSON.parse(r.json));
  if (s.length) await molte(am2.db, "emesse", ["chiave", "punto", "data", "periodo", "anticipo", "emissione", "registrata", "json"], emissioni(s, imp.luogo.lat, imp.luogo.lon, "*", ora).map((e) => [e.chiave, e.punto, e.data, e.periodo, e.anticipoG, e.emissione, e.registrata, JSON.stringify(e)]), `ON CONFLICT (chiave) DO NOTHING`);
  await am2.db.lotto([[`DELETE FROM osservazioni WHERE t < ?`, [ora - 15 * GIORNO]], [`DELETE FROM tentativi WHERE t < ?`, [ora - GIORNO]], [`DELETE FROM notifiche WHERE creata < ?`, [ora - 90 * GIORNO]], [`DELETE FROM consumi WHERE giorno < ?`, [dataISO(ora - 40 * GIORNO)]]]);
  return ora + 6 * ORA;
}
async function vapid(am2) {
  if (!am2.codice) return null;
  const v = await meta(am2.db, "vapid");
  if (v) {
    const j = await decifra(am2.codice, v);
    if (j) return JSON.parse(j);
  }
  const n = await generaVapid();
  if (v) {
    await am2.db.esegui(`DELETE FROM iscrizioni`);
    await scriviMeta(am2.db, "vapid", await cifra(am2.codice, JSON.stringify(n)));
    return n;
  }
  await am2.db.esegui(`INSERT INTO meta (k, v) VALUES ('vapid', ?) ON CONFLICT (k) DO NOTHING`, await cifra(am2.codice, JSON.stringify(n)));
  const w = await decifra(am2.codice, await meta(am2.db, "vapid"));
  return w ? JSON.parse(w) : null;
}
async function accoda(db2, ora, m) {
  const id = casuale(12), n = await db2.esegui(`INSERT INTO notifiche (id, chiave, tipo, creata, scade, json, stato, prossimo) VALUES (?, ?, ?, ?, ?, ?, 'in_coda', ?) ON CONFLICT (chiave) DO NOTHING`, id, m.chiave, m.tipo, ora, m.scade, JSON.stringify(m), ora);
  return n ? id : null;
}
async function consegna(am2, ora) {
  await am2.db.esegui(`UPDATE notifiche SET stato = 'scaduta' WHERE stato = 'in_coda' AND scade <= ?`, ora);
  const coda = await am2.db.tutte(`SELECT id, json, scade, tentativi FROM notifiche WHERE stato = 'in_coda' AND prossimo <= ? ORDER BY creata LIMIT 3`, ora);
  if (!coda.length) return 0;
  const isc = await am2.db.tutte(`SELECT i.id, i.endpoint, i.p256dh, i.auth FROM iscrizioni i JOIN dispositivi d ON d.id = i.dispositivo WHERE d.revocato IS NULL LIMIT 5`), v = await vapid(am2), sog = await meta(am2.db, "indirizzo") ?? "https://ortometeo.invalid";
  let n = 0;
  for (const c of coda) {
    if (!isc.length || !v) {
      await am2.db.esegui(`UPDATE notifiche SET stato = 'senza_dispositivi' WHERE id = ?`, c.id);
      continue;
    }
    if (!await am2.db.esegui(`UPDATE notifiche SET tentativi = tentativi + 1, prossimo = ? WHERE id = ? AND stato = 'in_coda' AND tentativi = ?`, ora + [5, 15, 40, 90][Math.min(3, c.tentativi)] * 6e4, c.id, c.tentativi)) continue;
    const m = JSON.parse(c.json), topic = (await impronta(m.chiave)).slice(0, 32);
    let ok = 0, riprova = false;
    const cod = [];
    for (const i of isc) {
      const r = await invia(am2.fetch, i, { id: c.id, titolo: m.titolo, corpo: m.corpo, pagina: m.pagina, chiave: m.chiave, scade: c.scade }, v, sog, { ttl: (c.scade - ora) / 1e3, urgente: m.urgente, argomento: topic, ora });
      cod.push(r.codice);
      if (r.ok) {
        ok++;
        await am2.db.esegui(`UPDATE iscrizioni SET ultima = ?, errori = 0 WHERE id = ?`, ora, i.id);
      } else if (r.scaduta) await am2.db.esegui(`DELETE FROM iscrizioni WHERE id = ?`, i.id);
      else {
        riprova ||= r.riprova;
        await am2.db.esegui(`UPDATE iscrizioni SET errori = errori + 1 WHERE id = ?`, i.id);
      }
    }
    if (ok) {
      n++;
      await am2.db.esegui(`UPDATE notifiche SET stato = 'accettata', inviata = ?, errore = NULL WHERE id = ?`, ora, c.id);
    } else await am2.db.esegui(`UPDATE notifiche SET stato = ?, errore = ? WHERE id = ?`, riprova && c.tentativi < 4 ? "in_coda" : "non_consegnata", `Risposta del servizio push: ${cod.join(", ") || "nessuna"}`, c.id);
  }
  return n;
}
async function lavoroNotifiche(am2, ora) {
  const j = await meta(am2.db, "piano");
  if (j) {
    const p = JSON.parse(j), imp = await impostazioni(am2.db);
    if (imp.notifiche.attive) {
      if (ora - p.calcolato > 8 * ORA) p.rischioIgnoto = true;
      const inviate = (await am2.db.tutte(`SELECT chiave, tipo, creata, json FROM notifiche WHERE creata > ? AND tipo <> 'prova'`, ora - 3 * GIORNO)).map((r) => ({ chiave: r.chiave, tipo: r.tipo, t: r.creata, azioni: JSON.parse(r.json).azioni ?? [] }));
      for (const m of decidi(ora, p, imp, inviate)) await accoda(am2.db, ora, m);
    }
  }
  await consegna(am2, ora);
}
async function passo(am2) {
  const ora = am2.adesso(), { db: db2 } = am2, nz = await db2.una(`SELECT COUNT(*) AS n FROM righe`);
  await scriviMeta(db2, "ultimo_battito", String(ora));
  if (!nz?.n) return "in attesa: nessun giardino sincronizzato";
  const imp = await impostazioni(db2), zone = await righe(db2, "zona");
  const nomi = [];
  for (const p of punti(imp, zone)) for (const m of ID_SERVIZIO) nomi.push(`modello|${p.chiave}|${m}`);
  nomi.push("osservazioni|termo", "osservazioni|pioggia", "archivio");
  const stato = new Map((await db2.tutte(`SELECT * FROM lavori`)).map((l) => [l.nome, l]));
  const sporco = await meta(db2, "da_ricalcolare") === "1", lp = stato.get("piano"), haSerie = await db2.una(`SELECT 1 AS x FROM serie LIMIT 1`);
  const dovuti = nomi.filter((n) => (stato.get(n)?.prossimo ?? 0) <= ora).sort((a, b) => (stato.get(a)?.finito ?? 0) - (stato.get(b)?.finito ?? 0));
  const inAttesa = dovuti.some((n) => n.startsWith("modello") && !stato.get(n)?.finito);
  const pianoVecchio = !lp || ora - (lp.finito ?? 0) > 25 * 6e4, nome = sporco && (!lp || ora - (lp.iniziato ?? 0) >= 4 * 6e4) && haSerie && !inAttesa || pianoVecchio && (!dovuti.length || lp && ora - (lp.finito ?? 0) > 50 * 6e4) ? "piano" : dovuti[0];
  if (!nome) {
    await lavoroNotifiche(am2, ora);
    return "notifiche";
  }
  await db2.esegui(`INSERT INTO lavori (nome, prossimo, iniziato, errore) VALUES (?, ?, ?, ?) ON CONFLICT (nome) DO UPDATE SET prossimo = excluded.prossimo, iniziato = excluded.iniziato, errore = excluded.errore`, nome, ora + 15 * 6e4, ora, INTERROTTO);
  try {
    const [t, a, b] = nome.split("|");
    const pros = t === "piano" ? await lavoroPiano(am2, ora, stato.get(nome)?.errore === INTERROTTO ? 2 : 3) : t === "archivio" ? await lavoroArchivio(am2, ora) : t === "osservazioni" ? await lavoroOsservazioni(am2, a, imp, ora) : await lavoroModello(am2, punti(imp, zone).find((p) => p.chiave === a), b, ora);
    await db2.esegui(`UPDATE lavori SET prossimo = ?, finito = ?, riuscito = ?, errore = NULL, falliti = 0 WHERE nome = ?`, pros, ora, ora, nome);
  } catch (e) {
    const f = (stato.get(nome)?.falliti ?? 0) + 1;
    await db2.esegui(`UPDATE lavori SET prossimo = ?, finito = ?, errore = ?, falliti = ? WHERE nome = ?`, ora + Math.min(120, 10 * 2 ** Math.min(4, f - 1)) * 6e4, ora, String(e.message ?? e).slice(0, 300), f, nome);
  }
  if (nome !== "piano") await lavoroNotifiche(am2, ora);
  return nome;
}

// src/server/app.ts
var VERSIONE = "1.3.0";
var CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, x-consenso", "access-control-allow-methods": "GET, POST, DELETE, OPTIONS", "access-control-max-age": "86400" };
var risposta = (d, stato = 200) => new Response(JSON.stringify(d), { status: stato, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...CORS } });
var Errore = class extends Error {
  stato;
  constructor(stato, m) {
    super(m);
    this.stato = stato;
  }
};
var no = (stato, m) => {
  throw new Errore(stato, m);
};
async function corpo(r, max = 4e5) {
  if (Number(r.headers.get("content-length") ?? 0) > max) no(413, "Richiesta troppo grande");
  const t = await r.text();
  if (t.length > max) no(413, "Richiesta troppo grande");
  try {
    return JSON.parse(t);
  } catch {
    return no(400, "JSON non valido");
  }
}
var portatore = (r) => /^Bearer (\S{20,200})$/.exec(r.headers.get("authorization") ?? "")?.[1] ?? null;
async function dispositivo(db2, r, ora) {
  const t = portatore(r);
  if (!t) no(401, "Dispositivo non abbinato");
  const d = await db2.una(`SELECT id, nome, visto FROM dispositivi WHERE impronta = ? AND revocato IS NULL`, await impronta(t));
  if (!d) no(401, "Dispositivo non abbinato o revocato");
  if (ora - d.visto > ORA) await db2.esegui(`UPDATE dispositivi SET visto = ? WHERE id = ?`, ora, d.id);
  return d;
}
var TIPI = /* @__PURE__ */ new Set(["zona", "gruppo", "evento", "sensore", "correzione", "taratura", "impostazioni"]);
var PRIVATI = ["note", "foto", "esposizione", "testo", "varieta"];
async function gestisci(req, am2) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    return await instrada(req, am2);
  } catch (e) {
    if (e instanceof Errore) return risposta({ errore: e.message }, e.stato);
    console.error("Errore interno:", e?.message);
    return risposta({ errore: "Errore interno del servizio" }, 500);
  }
}
async function instrada(req, am2) {
  const u = new URL(req.url), via = `${req.method} ${u.pathname.replace(/\/+$/, "")}`, ora = am2.adesso(), { db: db2 } = am2;
  await prepara(db2);
  if (via === "GET /api/stato") {
    const base = { app: "ortometeo", versione: VERSIONE, configurato: !!am2.codice && am2.codice.length >= 10 };
    if (!portatore(req)) return risposta(base);
    const d2 = await dispositivo(db2, req, ora), v = await vapid(am2), imp = await impostazioni(db2);
    const n = await db2.tutte(`SELECT id, tipo, creata, scade, stato, tentativi, inviata, ricevuta, errore, json FROM notifiche ORDER BY creata DESC LIMIT 20`);
    return risposta({
      ...base,
      dispositivo: d2.nome,
      dispositivoId: d2.id,
      vapid: v?.pubblica ?? null,
      battito: Number(await meta(db2, "ultimo_battito")) || null,
      ia: { chiave: !!await meta(db2, "plantnet"), attiva: imp.ia },
      lavori: await db2.tutte(`SELECT nome, prossimo, iniziato, finito, riuscito, errore, falliti FROM lavori ORDER BY nome`),
      consumi: await db2.tutte(`SELECT giorno, fonte, n FROM consumi ORDER BY giorno DESC LIMIT 10`),
      iscrizioni: (await db2.una(`SELECT COUNT(*) AS n FROM iscrizioni WHERE dispositivo = ?`, d2.id))?.n ?? 0,
      dispositivi: await db2.tutte(`SELECT id, nome, creato, visto FROM dispositivi WHERE revocato IS NULL ORDER BY creato`),
      chiavi: await db2.tutte(`SELECT id, nome, creata, usata FROM chiavi_sensori WHERE revocata IS NULL ORDER BY creata`),
      notifiche: n.map(({ json: json2, ...x }) => {
        const j = JSON.parse(json2);
        return { ...x, titolo: j.titolo, corpo: j.corpo, pagina: j.pagina };
      })
    });
  }
  if (via === "POST /api/abbina") {
    if (!am2.codice || am2.codice.length < 10) no(503, "Il servizio non ha ancora un codice di attivazione di almeno 10 caratteri");
    const ip = await impronta("ip" + (req.headers.get("cf-connecting-ip") ?? "locale")), f = (await db2.una(`SELECT COUNT(*) AS n FROM tentativi WHERE k = ? AND t > ?`, ip, ora - ORA / 4))?.n ?? 0, tot = (await db2.una(`SELECT COUNT(*) AS n FROM tentativi WHERE t > ?`, ora - ORA))?.n ?? 0;
    if (f >= 5 || tot >= 30) no(429, "Troppi tentativi: riprova fra 15 minuti");
    const b = await corpo(req, 2e3);
    if (typeof b.codice !== "string" || !await uguali(b.codice.trim(), am2.codice)) {
      await db2.esegui(`INSERT INTO tentativi (k, t) VALUES (?, ?)`, ip, ora);
      no(403, "Codice di attivazione errato");
    }
    const token = casuale(32), id = casuale(9);
    await db2.esegui(`INSERT INTO dispositivi (id, nome, impronta, creato, visto) VALUES (?, ?, ?, ?, ?)`, id, String(b.nome ?? "Dispositivo").slice(0, 60), await impronta(token), ora, ora);
    if (u.protocol === "https:") await scriviMeta(db2, "indirizzo", u.origin);
    return risposta({ token, id });
  }
  if (via === "POST /api/misure") return misure(req, am2, ora);
  const d = await dispositivo(db2, req, ora);
  switch (via) {
    case "POST /api/sincronizza": {
      const b = await corpo(req, 15e5), righe2 = Array.isArray(b.righe) ? b.righe : [];
      if (righe2.length > 2e3) no(413, "Troppe righe");
      const st = [];
      for (const r of righe2) {
        if (!TIPI.has(r?.tipo) || typeof r.id !== "string" || r.id.length > 80 || typeof r.aggiornato !== "number" || typeof r.dati !== "object" || !r.dati) no(400, "Riga non valida");
        const x = { ...r.dati };
        for (const k of PRIVATI) delete x[k];
        st.push([r.tipo, r.id, JSON.stringify(x), Math.min(r.aggiornato, ora + 5 * 6e4), ora, d.id]);
      }
      if (st.length) {
        await molte(db2, "righe", ["tipo", "id", "json", "aggiornato", "ricevuto", "dispositivo"], st, `ON CONFLICT (tipo, id) DO UPDATE SET json = excluded.json, aggiornato = excluded.aggiornato, ricevuto = excluded.ricevuto, dispositivo = excluded.dispositivo WHERE excluded.aggiornato > righe.aggiornato`);
        await sporca(db2);
      }
      const da = Number(b.da) || 0, altre = await db2.tutte(`SELECT tipo, id, json, aggiornato FROM righe WHERE ricevuto > ? AND dispositivo <> ? LIMIT 2000`, da, d.id);
      return risposta({ ora, righe: altre.map((r) => ({ tipo: r.tipo, id: r.id, aggiornato: r.aggiornato, dati: JSON.parse(r.json) })) });
    }
    case "GET /api/misure": {
      const da = Number(u.searchParams.get("da")) || 0;
      return risposta({ ora, misure: await db2.tutte(`SELECT sensore, t, v, ricevuta FROM misure WHERE ricevuta > ? ORDER BY ricevuta LIMIT 5000`, da) });
    }
    case "GET /api/emesse":
      return risposta({ emesse: (await db2.tutte(`SELECT json FROM emesse WHERE registrata > ? ORDER BY registrata LIMIT 4000`, ora - 200 * GIORNO)).map((r) => JSON.parse(r.json)) });
    case "POST /api/chiavi-sensori": {
      const b = await corpo(req, 2e3), t = "om_" + casuale(24), id = casuale(9);
      await db2.esegui(`INSERT INTO chiavi_sensori (id, nome, impronta, creata) VALUES (?, ?, ?, ?)`, id, String(b.nome ?? "Sensori").slice(0, 60), await impronta(t), ora);
      return risposta({ id, chiave: t });
    }
    case "DELETE /api/chiavi-sensori":
      await db2.esegui(`UPDATE chiavi_sensori SET revocata = ? WHERE id = ?`, ora, u.searchParams.get("id") ?? "");
      return risposta({ ok: true });
    case "DELETE /api/dispositivi": {
      const id = u.searchParams.get("id") ?? d.id;
      await db2.lotto([[`UPDATE dispositivi SET revocato = ? WHERE id = ?`, [ora, id]], [`DELETE FROM iscrizioni WHERE dispositivo = ?`, [id]]]);
      return risposta({ ok: true });
    }
    case "POST /api/push/iscrizione": {
      const b = await corpo(req, 5e3), k = b.keys ?? {};
      if (!endpointValido(b.endpoint, am2.origini?.push) || !/^[\w-]{80,100}={0,2}$/.test(k.p256dh ?? "") || !/^[\w-]{20,30}={0,2}$/.test(k.auth ?? "")) no(400, "Iscrizione non valida");
      await db2.lotto([[`DELETE FROM iscrizioni WHERE dispositivo = ? AND endpoint <> ?`, [d.id, b.endpoint]], [`INSERT INTO iscrizioni (id, dispositivo, endpoint, p256dh, auth, creata) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET dispositivo = excluded.dispositivo, p256dh = excluded.p256dh, auth = excluded.auth, errori = 0`, [casuale(9), d.id, b.endpoint, k.p256dh, k.auth, ora]]]);
      return risposta({ ok: true });
    }
    case "DELETE /api/push/iscrizione":
      await db2.esegui(`DELETE FROM iscrizioni WHERE dispositivo = ?`, d.id);
      return risposta({ ok: true });
    case "POST /api/push/prova": {
      if (!await conta(db2, ora, "prove", 1, 30)) no(429, "Troppe prove per oggi");
      const id = await accoda(db2, ora, { chiave: `prova:${ora}`, tipo: "prova", titolo: "Notifica di prova", corpo: "Gli avvisi arrivano anche ad app chiusa. Tocca per aprire OrtoMeteo.", pagina: "#impostazioni", urgente: true, scade: ora + 10 * 6e4, azioni: [] });
      await consegna(am2, ora);
      return risposta(await db2.una(`SELECT id, stato, errore, inviata, ricevuta FROM notifiche WHERE id = ?`, id));
    }
    case "POST /api/push/ricevuta": {
      const b = await corpo(req, 1e3);
      await db2.esegui(`UPDATE notifiche SET ricevuta = COALESCE(ricevuta, ?) WHERE id = ?`, ora, String(b.id));
      return risposta({ ok: true });
    }
    case "GET /api/notifica":
      return risposta(await db2.una(`SELECT id, stato, errore, inviata, ricevuta FROM notifiche WHERE id = ?`, u.searchParams.get("id") ?? ""));
    case "POST /api/aggiorna": {
      if (!await conta(db2, ora, "aggiorna", 1, 200)) no(429, "Troppi aggiornamenti per oggi");
      return risposta({ lavoro: await passo(am2) });
    }
    case "POST /api/pianta/chiave": {
      const b = await corpo(req, 1e3);
      if (!/^[\w-]{10,80}$/.test(b.chiave ?? "")) no(400, "La chiave Pl@ntNet non sembra valida");
      await scriviMeta(db2, "plantnet", await cifra(am2.codice, b.chiave));
      return risposta({ ok: true });
    }
    case "DELETE /api/pianta/chiave":
      await db2.esegui(`DELETE FROM meta WHERE k = 'plantnet'`);
      return risposta({ ok: true });
    case "POST /api/pianta/identifica":
      return identifica(req, am2, ora);
    case "GET /api/esporta":
      return risposta({ app: "ortometeo", esportato: ora, righe: (await db2.tutte(`SELECT tipo, id, json, aggiornato FROM righe`)).map((r) => ({ ...r, json: void 0, dati: JSON.parse(r.json) })), misure: await db2.tutte(`SELECT sensore, t, v FROM misure ORDER BY t LIMIT 100000`), emesse: (await db2.tutte(`SELECT json FROM emesse`)).map((r) => JSON.parse(r.json)) });
    case "DELETE /api/tutto":
      await db2.lotto(["righe", "serie", "emesse", "osservazioni", "stazioni", "misure", "chiavi_sensori", "iscrizioni", "notifiche", "lavori", "consumi", "dispositivi"].map((t) => [`DELETE FROM ${t}`, []]));
      await db2.esegui(`DELETE FROM meta WHERE k <> 'schema'`);
      return risposta({ ok: true });
  }
  return no(404, "Indirizzo non trovato");
}
async function misure(req, am2, ora) {
  const { db: db2 } = am2, t = portatore(req), k = t ? await db2.una(`SELECT id FROM chiavi_sensori WHERE impronta = ? AND revocata IS NULL`, await impronta(t)) : null;
  if (!k) no(401, "Chiave del sensore mancante o revocata");
  const b = await corpo(req, 2e5), a = Array.isArray(b) ? b : Array.isArray(b.misure) ? b.misure : [b];
  if (a.length > 500) no(413, "Al massimo 500 misure per volta");
  if (!await conta(db2, ora, "misure", a.length, 2e4)) no(429, "Troppe misure per oggi");
  const s = new Map((await db2.tutte(`SELECT id, json FROM righe WHERE tipo = 'sensore'`)).map((r) => [r.id, JSON.parse(r.json)])), st = [], scartate = [];
  const visti = /* @__PURE__ */ new Set();
  let doppie = 0;
  a.forEach((m, i) => {
    const se = s.get(m?.sensore);
    if (!se || se.eliminato) return scartate.push({ indice: i, motivo: "Sensore sconosciuto" });
    const v0 = typeof m.valore === "string" && /^-?\d+([.,]\d+)?$/.test(m.valore.trim()) ? Number(m.valore.replace(",", ".")) : m.valore;
    if (typeof v0 !== "number" || !Number.isFinite(v0)) return scartate.push({ indice: i, motivo: "Valore assente o non numerico" });
    const v = converti(se.tipo, v0, m.unita ?? se.unita);
    if (v == null) return scartate.push({ indice: i, motivo: `Unit\xE0 non prevista: ${m.unita}` });
    const q = m.istante == null ? ora : typeof m.istante === "number" ? m.istante < 1e11 ? m.istante * 1e3 : m.istante : dataOra(String(m.istante), istante);
    if (q == null || q > ora + 10 * 6e4 || q < ora - 31 * GIORNO) return scartate.push({ indice: i, motivo: "Orario non valido" });
    const c = `${se.id}|${Math.round(q / 1e3)}`;
    if (visti.has(c)) {
      doppie++;
      return;
    }
    visti.add(c);
    st.push([se.id, Math.round(q / 1e3) * 1e3, v, JSON.stringify({ valore: m.valore, unita: m.unita ?? se.unita }), ora]);
  });
  const prima = (await db2.una(`SELECT COUNT(*) AS n FROM misure`)).n;
  if (st.length) await molte(db2, "misure", ["sensore", "t", "v", "grezzo", "ricevuta"], st, `ON CONFLICT (sensore, t) DO NOTHING`);
  const dopo = (await db2.una(`SELECT COUNT(*) AS n FROM misure`)).n;
  await db2.esegui(`UPDATE chiavi_sensori SET usata = ? WHERE id = ?`, ora, k.id);
  if (dopo > prima) await sporca(db2);
  return risposta({ accettate: dopo - prima, doppie: doppie + st.length - (dopo - prima), scartate });
}
async function identifica(req, am2, ora) {
  const imp = await impostazioni(am2.db);
  if (!imp.ia) no(403, "Il riconoscimento con IA \xE8 spento");
  if (req.headers.get("x-consenso") !== "foto-confermate") no(400, "Manca la conferma di invio delle foto");
  const c = await meta(am2.db, "plantnet"), chiave2 = c && am2.codice ? await decifra(am2.codice, c) : null;
  if (!chiave2) no(409, "Manca la chiave Pl@ntNet");
  if (Number(req.headers.get("content-length") ?? 0) > 12e6) no(413, "Foto troppo grandi");
  const f = await req.formData(), foto = f.getAll("foto").filter((x2) => typeof x2 !== "string"), organi = f.getAll("organo").map(String);
  if (!foto.length || foto.length > 5) no(400, "Servono da una a cinque foto della stessa pianta");
  if (!await conta(am2.db, ora, "plantnet", 1, 450)) no(429, "Quota giornaliera di riconoscimenti terminata: usa la guida manuale");
  const x = new FormData();
  for (let i = 0; i < foto.length; i++) {
    const b = new Uint8Array(await foto[i].arrayBuffer()), jpg = b[0] === 255 && b[1] === 216;
    if (!jpg) no(415, "Sono accettate solo foto JPEG");
    x.append("images", new Blob([togliMetadati(b)], { type: "image/jpeg" }), `foto${i + 1}.jpg`);
    x.append("organs", ["leaf", "flower", "fruit", "bark"].includes(organi[i]) ? organi[i] : "auto");
  }
  let r;
  try {
    r = await am2.fetch(`${am2.origini?.plantnet ?? "https://my-api.plantnet.org"}/v2/identify/all?api-key=${encodeURIComponent(chiave2)}&lang=it&nb-results=3`, { method: "POST", body: x, signal: AbortSignal.timeout(3e4) });
  } catch {
    return no(502, "Pl@ntNet non risponde: usa la guida manuale");
  }
  if (r.status === 404) return risposta({ candidati: [], nota: "Pl@ntNet non ha riconosciuto una pianta in queste foto." });
  if (r.status === 401 || r.status === 403) no(409, "Pl@ntNet ha rifiutato la chiave: controllala nelle impostazioni");
  if (r.status === 429) no(429, "Quota Pl@ntNet terminata per oggi: usa la guida manuale");
  if (!r.ok) no(502, `Pl@ntNet ha risposto con errore ${r.status}: usa la guida manuale`);
  const j = await r.json();
  return risposta({ candidati: (j.results ?? []).slice(0, 3).map((k) => ({ punteggio: Number(k.score) || 0, scientifico: String(k.species?.scientificNameWithoutAuthor ?? ""), comuni: (k.species?.commonNames ?? []).slice(0, 3).map(String), famiglia: String(k.species?.family?.scientificNameWithoutAuthor ?? "") })), restanti: typeof j.remainingIdentificationRequests === "number" ? j.remainingIdentificationRequests : null, attribuzione: "Identificazione basata su Pl@ntNet, https://plantnet.org" });
}

// src/server/nodo.ts
var qui = dirname(fileURLToPath(import.meta.url));
var radice = [resolve(qui, "../../docs"), resolve(qui, "../docs")].find((p) => existsSync(join(p, "index.html"))) ?? resolve(qui, "../../docs");
var dati = resolve(process.env.ORTOMETEO_DATI ?? join(process.cwd(), "dati-locali"));
mkdirSync(dati, { recursive: true, mode: 448 });
var fc = join(dati, "codice-attivazione.txt");
var codice = process.env.CODICE_ATTIVAZIONE?.trim() ?? "";
if (!codice) {
  if (!existsSync(fc)) {
    writeFileSync(fc, randomBytes(9).toString("base64url"), { mode: 384 });
    try {
      chmodSync(fc, 384);
    } catch {
    }
  }
  codice = readFileSync(fc, "utf8").trim();
}
var prova = process.env.ORTOMETEO_PROVA ? JSON.parse(process.env.ORTOMETEO_PROVA) : null;
var spostamento = prova?.ora ? prova.ora - Date.now() : 0;
var db = daSqlite(join(dati, "ortometeo.sqlite"));
await prepara(db);
var am = { db, codice, adesso: () => Date.now() + spostamento, fetch: (...a) => fetch(...a), ...prova?.origini ? { origini: prova.origini } : {} };
if (process.argv.includes("--aggiorna")) {
  for (let i = 0; i < 14; i++) {
    const l = await passo(am);
    console.log((/* @__PURE__ */ new Date()).toISOString(), l);
    if (l === "notifiche" || l.startsWith("in attesa")) break;
  }
  db.chiudi();
  process.exit(0);
}
var MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
var porta = Number(process.env.PORT ?? 8787);
var ospite = process.argv.includes("--rete") ? "0.0.0.0" : "127.0.0.1";
createServer(async (q, s) => {
  try {
    const url = new URL(q.url ?? "/", `${q.headers["x-forwarded-proto"] === "https" ? "https" : "http"}://${q.headers.host ?? "localhost"}`);
    if (prova && url.pathname === "/prova/ora") {
      spostamento = Number(url.searchParams.get("t")) - Date.now();
      s.end("ok");
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      const pezzi = [];
      let n = 0;
      for await (const c of q) {
        n += c.length;
        if (n > 13e6) {
          s.writeHead(413).end();
          return;
        }
        pezzi.push(c);
      }
      const h = new Headers();
      for (const [k, v] of Object.entries(q.headers)) if (typeof v === "string") h.set(k, v);
      h.delete("cf-connecting-ip");
      h.set("cf-connecting-ip", q.socket.remoteAddress ?? "");
      const r = await gestisci(new Request(url, { method: q.method ?? "GET", headers: h, ...q.method === "GET" || q.method === "HEAD" || !n ? {} : { body: Buffer.concat(pezzi) } }), am);
      s.writeHead(r.status, Object.fromEntries(r.headers));
      s.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    let f = normalize(join(radice, decodeURIComponent(url.pathname)));
    if (!f.startsWith(radice)) {
      s.writeHead(403).end();
      return;
    }
    if (!existsSync(f) || statSync(f).isDirectory()) f = existsSync(join(f, "index.html")) ? join(f, "index.html") : join(radice, "index.html");
    s.writeHead(200, { "content-type": MIME[extname(f)] ?? "application/octet-stream", "cache-control": /\/assets\//.test(f) ? "public, max-age=31536000, immutable" : "no-cache", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin" });
    s.end(readFileSync(f));
  } catch (e) {
    console.error(e.message);
    if (!s.headersSent) s.writeHead(500);
    s.end();
  }
}).listen(porta, ospite, () => {
  console.log(`OrtoMeteo pronto su http://localhost:${porta}`);
  console.log(`Codice di attivazione: ${process.env.CODICE_ATTIVAZIONE ? "(impostato da te)" : codice}`);
});
if (!prova?.manuale) {
  let occupato = false;
  const giro = async () => {
    if (occupato) return;
    occupato = true;
    try {
      await passo(am);
    } catch (e) {
      console.error("Aggiornamento non riuscito:", e.message);
    } finally {
      occupato = false;
    }
  };
  setInterval(giro, 6e4);
  void giro();
}
