import type { Evento, Gruppo, Sensore, Zona } from '../nucleo/tipi.ts';
import { scriviCSV } from '../nucleo/fonti/csv.ts';
import { dataISO, hhmm } from '../nucleo/tempo.ts';
import { UNITA } from '../nucleo/unita.ts';
import { adesso } from './orologio.ts';
import { scrivi, svuota, tutti } from './db.ts';
import { avvia, S, type Misura } from './stato.ts';
import { creaZip, leggiZip } from './zip.ts';
interface Foto { id: string; blob: Blob; t: number; parte?: string }
/** Tutto tranne le credenziali: né chiavi, né indirizzo del servizio. */
export async function esporta(): Promise<Blob> {
  const foto = await tutti<Foto>('foto'), { servizio: _s, ...imp } = S.imp;
  const dati = { formato: 'ortometeo', versione: 1, esportato: adesso(), imp, zone: S.zone, gruppi: S.gruppi, eventi: S.eventi, sensori: S.sensori, misure: S.misure, emesse: S.emesse, correzioni: S.correzioni, foto: foto.map((f) => ({ id: f.id, t: f.t, parte: f.parte })) };
  return creaZip([{ nome: 'dati.json', dati: new TextEncoder().encode(JSON.stringify(dati)) }, ...(await Promise.all(foto.map(async (f) => ({ nome: `foto/${f.id}.jpg`, dati: new Uint8Array(await f.blob.arrayBuffer()) }))))]);
}
export async function ripristina(f: Blob): Promise<{ piante: number; foto: number; eventi: number }> {
  const z = leggiZip(new Uint8Array(await f.arrayBuffer())), d = z.get('dati.json'); if (!d) throw new Error('Nel file mancano i dati di OrtoMeteo'); const j = JSON.parse(new TextDecoder().decode(d));
  if (j.formato !== 'ortometeo' || j.versione > 1) throw new Error('Formato dell’archivio non riconosciuto'); for (const k of ['zone', 'gruppi', 'eventi', 'sensori', 'misure']) if (!Array.isArray(j[k])) throw new Error(`Archivio incompleto: ${k}`);
  const ora = adesso(), nuovi = <T extends { aggiornato: number }>(a: T[]) => a.map((x) => ({ ...x, aggiornato: ora })), foto = (j.foto as { id: string; t: number; parte?: string }[]).filter((x) => z.has(`foto/${x.id}.jpg`)).map((x) => ({ ...x, blob: new Blob([z.get(`foto/${x.id}.jpg`)! as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }) }));
  for (const k of ['zone', 'gruppi', 'eventi', 'sensori', 'misure', 'emesse', 'correzioni', 'foto'] as const) await svuota(k);
  await Promise.all([scrivi('zone', nuovi(j.zone as Zona[])), scrivi('gruppi', nuovi(j.gruppi as Gruppo[])), scrivi('eventi', nuovi(j.eventi as Evento[])), scrivi('sensori', nuovi(j.sensori as Sensore[])), scrivi('misure', j.misure as Misura[]), scrivi('emesse', j.emesse ?? []), scrivi('correzioni', j.correzioni ?? []), scrivi('foto', foto), scrivi('kv', { ...j.imp, servizio: S.imp.servizio }, 'imp'), scrivi('kv', ora, 'impAggiornate'), scrivi('kv', true, 'avviato')]);
  await avvia(); return { piante: j.gruppi.filter((g: Gruppo) => !g.eliminato).length, foto: foto.length, eventi: j.eventi.length };
}
export function csvMisure(): Blob { return new Blob([scriviCSV([['data', 'ora', 'sensore', 'codice', 'tipo', 'valore', 'unita', 'origine'], ...[...S.misure].sort((a, b) => a.t - b.t).map((m) => { const s = S.sensori.find((x) => x.id === m.sensore); return [dataISO(m.t), hhmm(m.t), s?.nome ?? '', m.sensore, s ? UNITA[s.tipo].nome : '', m.v, s ? UNITA[s.tipo].interna : '', m.origine]; })])], { type: 'text/csv' }); }
