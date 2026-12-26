// Archivio locale su IndexedDB. Se il browser lo nega, i dati restano in memoria e l'app lo dice.
export type Deposito = 'kv' | 'zone' | 'gruppi' | 'eventi' | 'sensori' | 'misure' | 'emesse' | 'correzioni' | 'foto';
const DEPOSITI: Record<Deposito, string | null> = { kv: null, zone: 'id', gruppi: 'id', eventi: 'id', sensori: 'id', misure: 'k', emesse: 'chiave', correzioni: 'k', foto: 'id' };
let aperto: Promise<IDBDatabase | null> | null = null; const memoria = new Map<Deposito, Map<string, any>>(); let inMemoria = false;
export const soloMemoria = () => inMemoria;
export function usaMemoria() { inMemoria = true; aperto = Promise.resolve(null); }
function apri(): Promise<IDBDatabase | null> {
  return (aperto ??= new Promise((ok) => {
    try {
      const r = indexedDB.open('ortometeo', 1);
      r.onupgradeneeded = () => { for (const [n, k] of Object.entries(DEPOSITI)) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, k ? { keyPath: k } : undefined); };
      r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = () => { inMemoria = true; ok(null); }; r.onblocked = () => { inMemoria = true; ok(null); };
    } catch { inMemoria = true; ok(null); }
  }));
}
const mem = (d: Deposito) => { let m = memoria.get(d); if (!m) memoria.set(d, (m = new Map())); return m; };
async function con<T>(d: Deposito, modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await apri(); if (!db) return undefined;
  return new Promise((ok, no) => { const t = db.transaction(d, modo), r = f(t.objectStore(d)); t.oncomplete = () => ok(r ? r.result : undefined); t.onerror = t.onabort = () => no(t.error ?? new Error('Archivio non disponibile')); });
}
export async function tutti<T>(d: Deposito): Promise<T[]> { if (await apri()) return ((await con(d, 'readonly', (s) => s.getAll())) ?? []) as T[]; return [...mem(d).values()]; }
export async function leggi<T>(d: Deposito, k: string): Promise<T | undefined> { if (await apri()) return (await con(d, 'readonly', (s) => s.get(k))) as T | undefined; return mem(d).get(k); }
export async function scrivi(d: Deposito, v: any | any[], k?: string): Promise<void> {
  const a = k === undefined && Array.isArray(v) ? v : [v], kp = DEPOSITI[d]; if (!a.length) return;
  if (await apri()) await con(d, 'readwrite', (s) => { for (const x of a) kp ? s.put(x) : s.put(x, k); }); else for (const x of a) mem(d).set(kp ? x[kp] : k!, x);
}
export async function togli(d: Deposito, k: string): Promise<void> { if (await apri()) await con(d, 'readwrite', (s) => { s.delete(k); }); else mem(d).delete(k); }
export async function svuota(d?: Deposito): Promise<void> { for (const x of d ? [d] : (Object.keys(DEPOSITI) as Deposito[])) { if (await apri()) await con(x, 'readwrite', (s) => { s.clear(); }); mem(x).clear(); } }
