import type { Terreno } from './terreno.ts';
/** Modelli da Open-Meteo, più due previsioni già elaborate: quella norvegese (yr.no) e quella del servizio tedesco per l'aeroporto di Perugia. */
export type IdModello = 'italia_meteo_arpae_icon_2i' | 'ecmwf_ifs' | 'dwd_icon_eu' | 'meteofrance_arome_france' | 'meteofrance_arpege_europe' | 'meteoswiss_icon_ch1' | 'meteoswiss_icon_ch2' | 'knmi_harmonie_arome_europe' | 'dmi_harmonie_arome_europe' | 'dwd_icon_global' | 'ukmo_global_deterministic_10km' | 'cmc_gem_gdps' | 'ncep_gfs_global' | 'jma_gsm' | 'cma_grapes_global' | 'met_norway' | 'dwd_mosmix';
export type Variabile = 'temp' | 'ur' | 'rugiada' | 'pioggia' | 'neve' | 'nubi' | 'vento' | 'raffica' | 'rad' | 'et0' | 'tsuolo' | 'usuolo' | 'prob' | 'codice';

/** Una corsa di un modello numerico su un punto. Passo orario, ore UTC. Valore assente = null, mai zero. */
export interface SerieModello {
  modello: IdModello;
  emissione: number | null;
  scaricata: number;
  quota: number | null;
  t0: number;
  n: number;
  var: Partial<Record<Variabile, (number | null)[]>>;
  /** Quando la fonte dice che ne pubblicherà una nuova. */
  scade?: number;
  /** Nome del punto, se la previsione non è per il campo ma per una località vicina. */
  punto?: string;
  /** Quanto conta nella media: `breve` nelle prime 24 ore da `ora`, poi scivola verso `lungo` in quattro giorni. Assente = tutti uguali. */
  pesi?: { breve: number; lungo: number; ora: number };
}
/** Quanto conta ogni previsione e quanto ha sbagliato di recente nel punto del campo. */
export interface Taratura { il: number; ore: number; voci: Partial<Record<IdModello, { breve: number; lungo: number; errore: number | null; ore: number }>> }

export type SiNo = 'si' | 'no' | 'ns';
export type Suolo = 'ns' | 'sabbioso' | 'franco_sabbioso' | 'franco' | 'franco_limoso' | 'limoso' | 'franco_argilloso' | 'argilloso';

export interface Zona {
  id: string; nome: string; tipo: 'orto' | 'giardino' | 'vasi';
  lat: number; lon: number; quota: number | null; precisione: number | null; confermata: boolean;
  giacitura: 'pianura' | 'pendio' | 'ns'; avvallamento: SiNo;
  oreSole: number | null; solePomeriggio: SiNo; riparoVento: SiNo; riparoPioggia: SiNo; vicinoMuro: SiNo;
  copertura: 'nessuna' | 'serra' | 'tunnel' | 'ns';
  suolo: Suolo; drenaggio: 'buono' | 'lento' | 'ns'; pacciamatura: SiNo; superficie: number | null;
  tnt: 'leggero' | 'pesante' | 'no' | 'ns'; reteOmbra: SiNo; ricovero: SiNo;
  irrigazione: SiNo; portata: number | null; efficienza: number | null;
  aggiornato: number; eliminato?: boolean;
}

export type Fase = 'semenzaio' | 'trapianto' | 'crescita' | 'germogli' | 'fioritura' | 'frutti' | 'adulta' | 'riposo';
export type StatoProtezione = 'nessuna' | 'coperto' | 'riparato' | 'ombreggiato';
export interface Gruppo {
  id: string; specie: string | null; nome: string; varieta: string; quantita: number; zonaId: string;
  fase: Fase; contenitore: 'terra' | 'vaso';
  vasoDiametro: number | null; vasoSpostabile: SiNo; substrato: string;
  dataMessa: string | null; superficie: number | null;
  sensibilita: 'normale' | 'delicata' | 'resistente';
  soglie: { gelo?: number; freddo?: number; caldo?: number };
  protezione: { stato: StatoProtezione; dal: number | null };
  archiviato: boolean; aggiornato: number; eliminato?: boolean;
  /** Solo sul dispositivo: mai inviati al servizio. */
  note?: string; foto?: string[]; esposizione?: string;
}

export type TipoEvento = 'fatto' | 'rimandato' | 'irrigato' | 'terreno' | 'coperto' | 'scoperto' | 'riparato' | 'ombreggiato' | 'nota' | 'archiviato';
export interface Evento {
  id: string; t: number; tipo: TipoEvento;
  azioneId?: string; zonaId?: string; gruppi?: string[];
  valore?: number | null; testo?: string; fino?: number;
  /** Condizioni al momento della registrazione, per capire se dopo sono peggiorate. */
  firma?: { gravita: number; riferimento: number | null };
  /** Protezioni com’erano prima: servono ad annullare. */
  prima?: Record<string, { stato: StatoProtezione; dal: number | null }>;
  annullato?: boolean; aggiornato: number;
}

export type GrandezzaOss = 'temp' | 'ur' | 'pioggia' | 'vento' | 'raffica' | 'direzione' | 'rad' | 'usuolo' | 'tsuolo' | 'luce' | 'bagnatura' | 'batteria';
export type Qualita = 'valida' | 'sospetta' | 'scartata';
export interface Osservazione { st: string; var: GrandezzaOss; t: number; v: number; dur?: number; q: Qualita; motivo?: string }
export interface Stazione { id: string; nome: string; rete: string; lat: number; lon: number; quota: number | null }

export type TipoSensore = 'pluviometro' | 'termoigrometro' | 'temp_colture' | 'umidita_terreno' | 'temp_terreno' | 'vento' | 'luce' | 'bagnatura';
export interface Sensore {
  id: string; zonaId: string; nome: string; tipo: TipoSensore; marca: string; modello: string; unita: string;
  altezza: number | null; calScala: number; calScarto: number; calibrato: boolean;
  /** Per l'umidità del terreno: letture della sonda a terreno asciutto e bagnato. */
  secco: number | null; bagnato: number | null;
  frequenzaMin: number; modoPioggia: 'intervallo' | 'contatore' | 'intensita';
  verificato: boolean; inPausa: boolean; aggiornato: number; eliminato?: boolean;
}

export interface Impostazioni {
  nomeApp: string;
  luogo: { nome: string; lat: number; lon: number; quota: number | null; precisione: number | null; confermato: boolean; terreno?: Terreno | null };
  approssima: boolean;
  minConfronti: number;
  correzioneDaStazione: boolean;
  margini: { favorevoli: number; parziali: number; sfavorevoli: number; avvallamento: number };
  soglieGenerali: { raffica: number; rafficaTrapianti: number; pioggia24: number; pioggiaOra: number; vasoCaldo: number };
  notifiche: { attive: boolean; frequenza: 'ogni_giorno' | 'solo_intervento'; ora: string; margineTramonto: number; silenzioDa: string; silenzioA: string; urgentiInSilenzio: boolean };
  ia: boolean;
  servizio: string;
}
export const IMPOSTAZIONI: Impostazioni = {
  nomeApp: 'OrtoMeteo Cannara',
  luogo: { nome: 'Cannara (PG)', lat: 42.9945, lon: 12.5822, quota: null, precisione: null, confermato: false },
  approssima: true,
  minConfronti: 30,
  correzioneDaStazione: false,
  margini: { favorevoli: 4, parziali: 2, sfavorevoli: 1, avvallamento: 1 },
  soglieGenerali: { raffica: 50, rafficaTrapianti: 39, pioggia24: 30, pioggiaOra: 10, vasoCaldo: 25 },
  notifiche: { attive: false, frequenza: 'ogni_giorno', ora: '16:00', margineTramonto: 90, silenzioDa: '22:00', silenzioA: '07:00', urgentiInSilenzio: false },
  ia: false,
  servizio: '',
};

/** Correzione locale verificata su date tenute da parte. */
export interface Correzione {
  zonaId: string; periodo: 'notte' | 'giorno'; riferimento: string; localeVerificata: boolean;
  scarto: number; confronti: number; dal: string; al: string;
  erroreSenza: number; erroreCon: number; gelateMancateSenza: number; gelateMancateCon: number; falsiSenza: number; falsiCon: number;
  applicata: boolean; motivo: string;
}

export type Attendibilita = 'alta' | 'media' | 'bassa' | 'insufficiente';
export type Livello = 'nessuno' | 'possibile' | 'probabile' | 'ignoto';

export interface Dato { voce: string; valore: string; fonte?: string }
export interface FonteRegola { nome: string; url?: string }
export interface Perche { regola: string; dati: Dato[]; sensibilita: string[]; fonti: FonteRegola[]; cambia: string }

export type TipoAzione = 'sposta' | 'copri' | 'avvolgi' | 'chiudi' | 'rinforza' | 'scopri' | 'arieggia' | 'lascia' | 'riporta' | 'ombreggia' | 'apri' | 'togli_telo' | 'irriga' | 'controlla_terreno' | 'controlla_vasi' | 'aspetta_acqua' | 'fissa' | 'drenaggio' | 'neve' | 'controlla_piante';
export interface GruppoInAzione { id: string; nome: string; quantita: number }
export interface Azione {
  id: string; tipo: TipoAzione; evento: string;
  momento: 'sera' | 'domattina' | 'oggi' | 'prossimi';
  titolo: string; dettaglio: string;
  zonaId: string; zona: string; gruppi: GruppoInAzione[];
  da: number | null; entro: number; gravita: 0 | 1 | 2 | 3;
  attendibilita: Attendibilita; motivo: string; perche: Perche;
  prossimoControllo: number | null; sicurezza?: string;
  riferimento: number | null;
  stato: 'aperta' | 'fatta' | 'rimandata'; rimandataA?: number; eventoStato?: string;
}
