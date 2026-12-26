// Tempo civile italiano. Gli istanti sono sempre millisecondi UTC.
// Le regole dell'ora legale europea sono calcolate in modo aritmetico, senza Intl:
// è molto più rapido e gira nei limiti di calcolo del piano gratuito.
export const ORA = 3600000;
export const GIORNO = 24 * ORA;

function ultimaDomenica(anno: number, mese: number): number {
  const ultimo = new Date(Date.UTC(anno, mese, 0));
  return Date.UTC(anno, mese - 1, ultimo.getUTCDate() - ultimo.getUTCDay(), 1);
}

const cache = new Map<number, [number, number]>();
/** Scarto di Europe/Rome rispetto a UTC, in ore, per l'istante dato. */
export function scartoRoma(ms: number): 1 | 2 {
  const anno = new Date(ms).getUTCFullYear();
  let c = cache.get(anno);
  if (!c) { c = [ultimaDomenica(anno, 3), ultimaDomenica(anno, 10)]; cache.set(anno, c); }
  return ms >= c[0] && ms < c[1] ? 2 : 1;
}

export interface Parti { anno: number; mese: number; giorno: number; ora: number; minuto: number; dow: number }
export function parti(ms: number): Parti {
  const d = new Date(ms + scartoRoma(ms) * ORA);
  return { anno: d.getUTCFullYear(), mese: d.getUTCMonth() + 1, giorno: d.getUTCDate(), ora: d.getUTCHours(), minuto: d.getUTCMinutes(), dow: d.getUTCDay() };
}

/** Istante corrispondente a una data e un'ora italiane. Nell'ora inesistente di marzo slitta avanti. */
export function istante(anno: number, mese: number, giorno: number, ora = 0, minuto = 0): number {
  const naif = Date.UTC(anno, mese - 1, giorno, ora, minuto);
  const conEstate = naif - 2 * ORA;
  if (scartoRoma(conEstate) === 2) return conEstate;
  return naif - ORA;
}

const due = (n: number) => (n < 10 ? '0' + n : '' + n);
/** Data italiana in forma AAAA-MM-GG. */
export function dataISO(ms: number): string { const p = parti(ms); return `${p.anno}-${due(p.mese)}-${due(p.giorno)}`; }
export function daData(iso: string, ora = 0, minuto = 0): number {
  const [a, m, g] = iso.split('-').map(Number);
  return istante(a!, m!, g!, ora, minuto);
}
/** Somma giorni di calendario, corretta anche con il cambio dell'ora. */
export function piuGiorni(iso: string, n: number): string {
  const [a, m, g] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(a!, m! - 1, g! + n));
  return `${d.getUTCFullYear()}-${due(d.getUTCMonth() + 1)}-${due(d.getUTCDate())}`;
}
export function hhmm(ms: number): string { const p = parti(ms); return `${due(p.ora)}:${due(p.minuto)}`; }
export const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
export const GIORNI_BREVI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
export const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
export function nomeGiorno(ms: number): string { return GIORNI[parti(ms).dow]!; }
export function dataBreve(ms: number): string { const p = parti(ms); return `${GIORNI_BREVI[p.dow]} ${p.giorno} ${MESI[p.mese - 1]!.slice(0, 3)}`; }
export function dataEstesa(ms: number): string { const p = parti(ms); return `${p.giorno} ${MESI[p.mese - 1]} ${p.anno}`; }

/** «oggi alle 15:30», «domani alle 07:00», «mar 3 mar alle 07:00» */
export function quando(ms: number, ora: number): string {
  const d = dataISO(ms), o = dataISO(ora);
  if (d === o) return `oggi alle ${hhmm(ms)}`;
  if (d === piuGiorni(o, 1)) return `domani alle ${hhmm(ms)}`;
  if (d === piuGiorni(o, -1)) return `ieri alle ${hhmm(ms)}`;
  return `${dataBreve(ms)} alle ${hhmm(ms)}`;
}
export function oraTonda(ms: number): string {
  const p = parti(ms); return p.minuto === 0 ? `${p.ora}` : `${p.ora}:${due(p.minuto)}`;
}
export function dalleAlle(a: number, b: number): string {
  const f = (ms: number) => { const p = parti(ms); return p.ora === 1 ? `dall'${oraTonda(ms)}` : p.ora === 0 ? 'da mezzanotte' : `dalle ${oraTonda(ms)}`; };
  const g = (ms: number) => { const p = parti(ms); return p.ora === 1 ? `all'${oraTonda(ms)}` : p.ora === 0 ? 'a mezzanotte' : `alle ${oraTonda(ms)}`; };
  return a === b ? `verso ${g(a).replace('alle ', 'le ').replace("all'", "l'").replace('a mezzanotte', 'mezzanotte')}` : `${f(a)} ${g(b)}`;
}
/** Arrotonda all'indietro ai quarti d'ora: una scadenza non va mai spostata in avanti. */
export function quartoPrima(ms: number): number { return Math.floor(ms / 900000) * 900000; }
