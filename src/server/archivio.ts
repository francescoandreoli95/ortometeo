import { SCHEMA, VERSIONE_SCHEMA } from './schema.ts';
export type Valore = string | number | null;
export interface DB {
  tutte<T = Record<string, Valore>>(sql: string, ...p: Valore[]): Promise<T[]>;
  una<T = Record<string, Valore>>(sql: string, ...p: Valore[]): Promise<T | null>;
  esegui(sql: string, ...p: Valore[]): Promise<number>;
  lotto(s: [string, Valore[]][]): Promise<void>;
}
const pronti = new WeakSet<object>();
export async function prepara(db: DB): Promise<void> {
  if (pronti.has(db)) return;
  let v: { v: string } | null = null;
  try { v = await db.una<{ v: string }>(`SELECT v FROM meta WHERE k = 'schema'`); } catch { /* primo avvio */ }
  if (!v || Number(v.v) < VERSIONE_SCHEMA) {
    await db.lotto(SCHEMA.map((s) => [s, []]));
    await db.esegui(`INSERT INTO meta (k, v) VALUES ('schema', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, String(VERSIONE_SCHEMA));
  }
  pronti.add(db);
}
/** Cloudflare D1 */
export function daD1(d1: any): DB {
  return {
    async tutte(sql, ...p) { return (await d1.prepare(sql).bind(...p).all()).results; },
    async una(sql, ...p) { return (await d1.prepare(sql).bind(...p).first()) ?? null; },
    async esegui(sql, ...p) { return (await d1.prepare(sql).bind(...p).run()).meta?.changes ?? 0; },
    async lotto(s) { for (let i = 0; i < s.length; i += 50) await d1.batch(s.slice(i, i + 50).map(([q, p]) => (p.length ? d1.prepare(q).bind(...p) : d1.prepare(q)))); },
  };
}
export const meta = async (db: DB, k: string) => (await db.una<{ v: string }>(`SELECT v FROM meta WHERE k = ?`, k))?.v ?? null;
export const scriviMeta = (db: DB, k: string, v: string) => db.esegui(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, k, v);
/** Molte righe con una sola interrogazione: il piano gratuito ne ammette 50 per esecuzione. */
export async function molte(db: DB, tabella: string, colonne: string[], righe: Valore[][], conflitto: string): Promise<number> {
  let n = 0;
  for (let i = 0; i < righe.length; i += 1000) n += await db.esegui(`INSERT INTO ${tabella} (${colonne.join(', ')}) SELECT ${colonne.map((_, k) => `json_extract(value, '$[${k}]')`).join(', ')} FROM json_each(?) WHERE true ${conflitto}`, JSON.stringify(righe.slice(i, i + 1000)));
  return n;
}
