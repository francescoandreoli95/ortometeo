// Decide quali avvisi inviare. Funzione pura: chi chiama garantisce una sola consegna per chiave.
import type { Azione, Impostazioni } from './tipi.ts';
import { dalleAlle, dataISO, daData, hhmm, nomeGiorno, ORA, parti, piuGiorni } from './tempo.ts';

export type AzioneBreve = Pick<Azione, 'id' | 'tipo' | 'evento' | 'momento' | 'titolo' | 'dettaglio' | 'da' | 'entro' | 'gravita' | 'stato' | 'rimandataA' | 'zona' | 'sicurezza'>;
export interface PianoBreve { calcolato: number; alba: number; tramonto: number; albaDomani: number; rischioIgnoto: boolean; azioni: AzioneBreve[]; avvisi: { tipo: string; testo: string }[] }
export interface Inviata { chiave: string; tipo: string; t: number; azioni: { id: string; evento: string; gravita: number }[] }
export interface Messaggio { chiave: string; tipo: 'riepilogo' | 'urgente' | 'cambiamento' | 'rientro' | 'mattino' | 'rinvio'; titolo: string; corpo: string; pagina: string; urgente: boolean; scade: number; azioni: Inviata['azioni'] }

const minuti = (s: string) => { const [o, m] = s.split(':').map(Number); return o! * 60 + (m ?? 0); };
export function inSilenzio(ora: number, n: Impostazioni['notifiche']): boolean {
  const a = minuti(n.silenzioDa), b = minuti(n.silenzioA), p = parti(ora), x = p.ora * 60 + p.minuto;
  return a === b ? false : a < b ? x >= a && x < b : x >= a || x < b;
}
/** Le 16:00, o prima se il buio arriva presto. Dieci minuti in più coprono l'attesa del giro programmato,
 * così l'avviso parte davvero almeno 90 minuti prima del tramonto. */
export function oraRiepilogo(data: string, tramonto: number, n: Impostazioni['notifiche']): number {
  const [o, m] = n.ora.split(':').map(Number);
  return Math.min(daData(data, o!, m ?? 0), Math.floor((tramonto - (n.margineTramonto + 10) * 60000) / 300000) * 300000);
}
export function riduci(p: { calcolato: number; alba: number; tramonto: number; albaDomani: number; rischioIgnoto: boolean; azioni: Azione[]; avvisi: { tipo: string; testo: string }[] }): PianoBreve {
  return { calcolato: p.calcolato, alba: p.alba, tramonto: p.tramonto, albaDomani: p.albaDomani, rischioIgnoto: p.rischioIgnoto, avvisi: p.avvisi, azioni: p.azioni.map(({ id, tipo, evento, momento, titolo, dettaglio, da, entro, gravita, stato, rimandataA, zona, sicurezza }) => ({ id, tipo, evento, momento, titolo, dettaglio, da, entro, gravita, stato, zona, ...(rimandataA ? { rimandataA } : {}), ...(sicurezza ? { sicurezza } : {}) })) };
}
const seme = (a: AzioneBreve[]) => a.map((x) => ({ id: x.id, evento: x.evento, gravita: x.gravita }));
const link = (id?: string) => (id ? `#azione=${encodeURIComponent(id)}` : '#meteo');
const corta = (s: string, n = 230) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n - 1)) + '…');

export function decidi(ora: number, p: PianoBreve, imp: Impostazioni, inviate: Inviata[]): Messaggio[] {
  const n = imp.notifiche; if (!n.attive) return [];
  const oggi = dataISO(ora), fatte = new Set(inviate.map((i) => i.chiave)), out: Messaggio[] = [];
  const aperte = p.azioni.filter((a) => a.stato === 'aperta'), sera = aperte.filter((a) => (a.momento === 'sera' || a.momento === 'oggi') && a.entro > ora - ORA), mattino = aperte.filter((a) => a.momento === 'domattina'), poi = aperte.filter((a) => a.momento === 'prossimi');
  const tRiep = oraRiepilogo(oggi, p.tramonto, n), kRiep = `riepilogo:${oggi}`;
  const detto = (a: AzioneBreve) => inviate.some((i) => ora - i.t < 40 * ORA && i.azioni.some((x) => x.id === a.id && x.gravita >= a.gravita));
  const ignoto = p.rischioIgnoto;

  // 1. Riepilogo del giorno
  if (!fatte.has(kRiep) && ora >= tRiep && ora < p.tramonto + 2 * ORA) {
    const serve = sera.length + mattino.length > 0 || ignoto;
    if (n.frequenza === 'ogni_giorno' || serve) {
      const righe: string[] = [];
      if (ignoto) righe.push('Dati meteo insufficienti: rischio non valutabile. Controlla il bollettino ufficiale.');
      if (sera[0]) righe.push(`${sera[0].titolo} entro le ${hhmm(sera[0].entro)}. ${sera[0].dettaglio}.`);
      if (sera.length > 1) righe.push(sera.length === 2 ? 'Un altro intervento prima di sera.' : `Altri ${sera.length - 1} interventi prima di sera.`);
      if (mattino[0]) righe.push(`Domattina: ${mattino[0].titolo.charAt(0).toLowerCase() + mattino[0].titolo.slice(1)}.`);
      if (poi[0]) righe.push(`Poi: ${poi[0].titolo}.`);
      if (!righe.length) righe.push('Nessun intervento con i dati disponibili. Prossimo riepilogo domani.');
      const primo = sera[0] ?? mattino[0];
      out.push({ chiave: kRiep, tipo: 'riepilogo', titolo: ignoto ? 'Dati insufficienti per stanotte' : sera.length ? (ora > p.tramonto - 20 * 60000 ? 'Da fare adesso' : `Da fare prima di sera: ${sera.length}`) : 'Orto e giardino, stasera', corpo: corta(righe.join(' ')), pagina: link(primo?.id), urgente: sera.some((a) => a.gravita >= 3), scade: p.tramonto + ORA, azioni: seme([...sera, ...mattino]) });
    }
  }
  const riepOra = out.length > 0, riepFatto = fatte.has(kRiep);
  // 2. Pericolo imminente: non aspetta il pomeriggio
  if (!riepOra) {
    const urg = sera.filter((a) => a.gravita >= 2 && !detto(a) && (riepFatto ? a.entro - ora <= 3 * ORA : a.entro < tRiep + 30 * 60000));
    if (urg.length) {
      const a = urg[0]!; out.push({ chiave: `urgente:${a.id}:${a.gravita}`, tipo: riepFatto ? 'cambiamento' : 'urgente', titolo: riepFatto ? 'La situazione è cambiata' : 'Da fare adesso', corpo: corta(`${a.titolo} entro le ${hhmm(a.entro)}. ${a.dettaglio}.${a.sicurezza ? ` ${a.sicurezza}` : ''}${urg.length > 1 ? ` E altri ${urg.length - 1}.` : ''}`), pagina: link(a.id), urgente: true, scade: Math.max(a.entro, ora + ORA), azioni: seme(urg) });
    } else if (riepFatto && ora < p.tramonto + 3 * ORA) {
      const nuove = sera.filter((a) => a.gravita >= 2 && !detto(a));
      if (nuove.length && inviate.filter((i) => i.tipo === 'cambiamento' && dataISO(i.t) === oggi).length < 2) { const a = nuove[0]!; out.push({ chiave: `cambio:${oggi}:${a.id}:${a.gravita}`, tipo: 'cambiamento', titolo: 'La situazione è cambiata', corpo: corta(`${a.titolo} entro le ${hhmm(a.entro)}. ${a.dettaglio}.`), pagina: link(a.id), urgente: a.gravita >= 3, scade: Math.max(a.entro, ora + ORA), azioni: seme(nuove) }); }
    }
  }
  // 3. Rientro: l'evento annunciato non è più previsto
  const annunciati = new Map<string, number>(); for (const i of inviate) if (ora - i.t < 24 * ORA && i.tipo !== 'rientro' && i.tipo !== 'mattino') for (const a of i.azioni) if (a.gravita >= 2 && /^(gelo|freddo|caldo|vento)/.test(a.evento)) annunciati.set(a.evento, i.t);
  if (!ignoto) for (const [e, t] of annunciati) {
    const [tipo, data] = e.split(':') as [string, string], fine = tipo === 'gelo' || tipo === 'freddo' ? daData(piuGiorni(data, 1), 6) : daData(data, 14);
    if (ora > fine || p.azioni.some((a) => a.evento === e || (tipo === 'gelo' && a.evento === `freddo:${data}`)) || p.calcolato <= t) continue;
    out.push({ chiave: `rientro:${e}`, tipo: 'rientro', titolo: 'Allarme rientrato', corpo: `${{ gelo: 'Il gelo', freddo: 'Il freddo intenso', caldo: 'Il caldo intenso', vento: 'Il vento forte' }[tipo] ?? 'Il rischio'} previsto per ${nomeGiorno(daData(data, 12))} non è più probabile secondo i dati delle ${hhmm(p.calcolato)}.`, pagina: '#meteo', urgente: false, scade: fine, azioni: [] });
  }
  // 4. Controlli del mattino: un solo messaggio
  const kMat = `mattino:${oggi}`, ma = aperte.filter((a) => a.momento === 'oggi' && /^(mattino|acqua|vasi|apri)/.test(a.evento) && (a.da ?? a.entro - 2 * ORA) <= ora + 10 * 60000 && a.entro > ora && (a.gravita >= 2 || /^mattino/.test(a.evento)));
  if (!fatte.has(kMat) && parti(ora).ora < 12 && ma.length) out.push({ chiave: kMat, tipo: 'mattino', titolo: 'Controllo del mattino', corpo: corta(ma.slice(0, 3).map((a) => `${a.titolo}. ${a.dettaglio}.`).join(' ')), pagina: link(ma[0]!.id), urgente: false, scade: Math.max(...ma.map((a) => a.entro)), azioni: seme(ma) });
  // 5. «Rimanda»: torna quando scade
  for (const a of p.azioni) if (a.rimandataA && a.stato !== 'fatta' && ora >= a.rimandataA && ora < a.entro + ORA) out.push({ chiave: `rinvio:${a.id}:${a.rimandataA}`, tipo: 'rinvio', titolo: 'Avevi rimandato', corpo: corta(`${a.titolo} entro le ${hhmm(a.entro)}. ${a.dettaglio}.`), pagina: link(a.id), urgente: a.gravita >= 3, scade: a.entro + ORA, azioni: seme([a]) });
  const quieto = inSilenzio(ora, n);
  return out.filter((m) => !fatte.has(m.chiave) && m.scade > ora && (!quieto || (m.urgente && n.urgentiInSilenzio)));
}
export { dalleAlle };
