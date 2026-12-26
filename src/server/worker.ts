import { daD1, prepara, type DB } from './archivio.ts';
import { gestisci } from './app.ts';
import { passo, type Ambiente } from './lavori.ts';
interface Env { DB: any; ASSETS: { fetch: typeof fetch }; CODICE_ATTIVAZIONE?: string }
const archivi = new WeakMap<object, DB>();
const ambiente = (e: Env): Ambiente => { let db = archivi.get(e.DB); if (!db) archivi.set(e.DB, (db = daD1(e.DB))); return { db, codice: e.CODICE_ATTIVAZIONE?.trim(), adesso: () => Date.now(), fetch: (...a: Parameters<typeof fetch>) => fetch(...a) }; };
export default {
  async fetch(r: Request, e: Env): Promise<Response> { return new URL(r.url).pathname.startsWith('/api/') ? gestisci(r, ambiente(e)) : e.ASSETS.fetch(r); },
  async scheduled(_: unknown, e: Env): Promise<void> { const a = ambiente(e); await prepara(a.db); console.log('passo:', await passo(a)); },
};
