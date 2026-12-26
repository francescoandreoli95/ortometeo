import { api, avvisa, S, salvaImp, statoServizio, subito } from './stato.ts';
export const iPhone = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installata = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const android = () => /Android/.test(navigator.userAgent);
/** Android offre l'installazione con un tocco: si conserva l'invito finché l'utente non lo usa. */
let invito: any = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); invito = e; avvisa(); }); addEventListener('appinstalled', () => { invito = null; avvisa(); });
export const installabile = () => !!invito;
export async function installa(): Promise<boolean> { if (!invito) return false; const i = invito; invito = null; await i.prompt(); const s = await i.userChoice; avvisa(); return s?.outcome === 'accepted'; }
export type Supporto = 'pronto' | 'da_installare' | 'non_supportato' | 'negato';
export function supporto(): Supporto { if (iPhone() && !installata()) return 'da_installare'; if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'non_supportato'; return Notification.permission === 'denied' ? 'negato' : 'pronto'; }
const byte = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
/** Va chiamata da un tocco dell'utente: è una regola di iOS e Android. */
export async function attiva(): Promise<string> {
  if (!S.token) throw new Error('Prima collega il servizio di avvisi'); const s = supporto(); if (s !== 'pronto') throw new Error(s === 'da_installare' ? 'Su iPhone prima aggiungi l’app alla schermata Home' : s === 'negato' ? 'Le notifiche sono bloccate nelle impostazioni del telefono' : 'Questo browser non supporta gli avvisi');
  if ((await Notification.requestPermission()) !== 'granted') { avvisa(); throw new Error('Permesso non concesso'); }
  if (!S.servizio?.vapid) await statoServizio(); const v = S.servizio?.vapid; if (!v) throw new Error('Il servizio non ha fornito la chiave per gli avvisi');
  const r = await navigator.serviceWorker.ready; let i = await r.pushManager.getSubscription(); const k = i?.options.applicationServerKey; if (i && k && btoa(String.fromCharCode(...new Uint8Array(k))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== v) { await i.unsubscribe(); i = null; }
  i ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: byte(v) }); const j = i.toJSON(); await api('POST', '/api/push/iscrizione', { endpoint: j.endpoint, keys: j.keys });
  await salvaImp({ notifiche: { ...S.imp.notifiche, attive: true } }); await subito(); return 'Avvisi attivi';
}
export async function disattiva() { const r = await navigator.serviceWorker?.getRegistration(); const i = await r?.pushManager?.getSubscription(); await i?.unsubscribe(); try { await api('DELETE', '/api/push/iscrizione'); } catch { /* già scollegato */ } await salvaImp({ notifiche: { ...S.imp.notifiche, attive: false } }); await statoServizio(); }
/** Rinnova l'iscrizione se il browser l'ha cambiata mentre l'app era chiusa. */
export async function rinnova() { if (!S.token || !S.imp.notifiche.attive || supporto() !== 'pronto' || Notification.permission !== 'granted') return; try { const r = await navigator.serviceWorker.ready, i = await r.pushManager.getSubscription(); if (!i) await attiva(); else if (!S.servizio?.iscrizioni) { const j = i.toJSON(); await api('POST', '/api/push/iscrizione', { endpoint: j.endpoint, keys: j.keys }); } } catch { /* si riprova alla prossima apertura */ } }
export async function prova(su: (t: string) => void): Promise<void> {
  su('Invio…'); const r = await api('POST', '/api/push/prova', {}); if (r.stato === 'senza_dispositivi') return su('Nessun dispositivo iscritto: attiva gli avvisi.'); if (r.stato !== 'accettata') return su(`Non consegnata. ${r.errore ?? ''}`);
  su('Accettata dal servizio push. Aspetto la conferma del telefono…'); for (let i = 0; i < 12; i++) { await new Promise((o) => setTimeout(o, 2000)); const n = await api('GET', `/api/notifica?id=${r.id}`); if (n?.ricevuta) return su('Inviata e ricevuta da questo dispositivo.'); }
  su('Accettata dal servizio push, ma ricezione non confermata. Controlla le impostazioni di notifica del telefono.');
}
/** Un lavoro in campo come evento di un giorno intero. */
export function eventoGiorno(titolo: string, data: string, nota: string): Blob {
  const p = (s: string) => s.replace(/([,;\\])/g, '\\$1'), g = data.replace(/-/g, ''), d = new Date(`${data}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1);
  return new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OrtoMeteo//IT', 'BEGIN:VEVENT', `UID:${g}-${titolo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}@ortometeo`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART;VALUE=DATE:${g}`, `DTEND;VALUE=DATE:${d.toISOString().slice(0, 10).replace(/-/g, '')}`, `SUMMARY:${p(titolo)}`, `DESCRIPTION:${p(nota)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT8H', `DESCRIPTION:${p(titolo)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n'], { type: 'text/calendar' });
}
export function calendario(ora: string): Blob {
  const [h, m] = ora.split(':'), oggi = new Date().toISOString().slice(0, 10).replace(/-/g, ''), u = location.href.split('#')[0]!;
  return new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OrtoMeteo//IT', 'BEGIN:VTIMEZONE', 'TZID:Europe/Rome', 'BEGIN:STANDARD', 'DTSTART:19961027T030000', 'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'END:STANDARD', 'BEGIN:DAYLIGHT', 'DTSTART:19960331T020000', 'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'END:DAYLIGHT', 'END:VTIMEZONE', 'BEGIN:VEVENT', `UID:promemoria@ortometeo`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART;TZID=Europe/Rome:${oggi}T${h}${m}00`, 'DURATION:PT10M', 'RRULE:FREQ=DAILY', 'SUMMARY:Apri OrtoMeteo: cosa fare prima di sera', `DESCRIPTION:Promemoria fisso\\, non è un avviso meteo. ${u}`, `URL:${u}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', 'DESCRIPTION:Apri OrtoMeteo', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n'], { type: 'text/calendar' });
}
