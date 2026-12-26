/// <reference lib="webworker" />
// Service worker: app disponibile offline, avvisi ad app chiusa, conferma di ricezione.
declare const self: ServiceWorkerGlobalScope; declare const __FILE__: string[]; declare const __BUILD__: string;
const C = `ortometeo-${__BUILD__}`;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(__FILE__.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('ortometeo-') && x !== C).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/') || u.pathname.includes('/prova/')) return;
  if (e.request.mode === 'navigate') { e.respondWith(fetch(e.request, { signal: AbortSignal.timeout(4000) }).then((r) => { if (r.ok) { const k = r.clone(); void caches.open(C).then((c) => c.put('./', k)); return r; } throw new Error(); }).catch(async () => (await caches.match('./', { cacheName: C })) ?? Response.error())); return; }
  e.respondWith(caches.match(e.request, { cacheName: C, ignoreSearch: true }).then((r) => r ?? fetch(e.request)));
});
const kv = (k: string): Promise<any> => new Promise((ok) => { try { const r = indexedDB.open('ortometeo'); r.onupgradeneeded = () => r.transaction?.abort(); r.onerror = () => ok(undefined); r.onsuccess = () => { const db = r.result; try { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { ok(q.result); db.close(); }; q.onerror = () => { ok(undefined); db.close(); }; } catch { ok(undefined); db.close(); } }; } catch { ok(undefined); } });
async function chiama(via: string, dati: unknown) { const [t, b] = await Promise.all([kv('token'), kv('servizio')]); if (!t) return; await fetch(`${b ?? ''}${via}`, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(dati) }); }
self.addEventListener('push', (e) => {
  let d: any = {}; try { d = e.data?.json() ?? {}; } catch { /* messaggio senza dati */ }
  const scaduto = d.scade && Date.now() > d.scade;
  e.waitUntil(Promise.all([self.registration.showNotification(scaduto ? 'Avviso superato' : (d.titolo ?? 'OrtoMeteo'), { body: scaduto ? `Era valido prima: ${d.corpo}` : (d.corpo ?? 'Apri l’app per il piano aggiornato.'), tag: d.chiave ?? 'ortometeo', icon: './icone/icona-192.png', badge: './icone/badge.png', lang: 'it', data: { pagina: d.pagina ?? '#meteo' } }), d.id ? chiama('/api/push/ricevuta', { id: d.id }).catch(() => undefined) : undefined]));
});
self.addEventListener('notificationclick', (e) => { e.notification.close(); const p = e.notification.data?.pagina ?? '#meteo'; e.waitUntil((async () => { const c = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) as WindowClient[]; const w = c[0]; if (w) { w.postMessage({ pagina: p }); await w.focus(); } else await self.clients.openWindow(`./${p}`); })()); });
self.addEventListener('pushsubscriptionchange', (e: any) => { e.waitUntil((async () => { const o = e.oldSubscription?.options ?? (await self.registration.pushManager.getSubscription())?.options; if (!o?.applicationServerKey) return; const n = e.newSubscription ?? (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: o.applicationServerKey })), j = n.toJSON(); await chiama('/api/push/iscrizione', { endpoint: j.endpoint, keys: j.keys }); })()); });
export {};
