import { daSqlite } from '../src/server/sqlite.ts';
import { suite } from './suite-servizio.ts';
suite('SQLite', async () => { const db = daSqlite(':memory:'); return { db, chiudi: () => db.chiudi() }; });
