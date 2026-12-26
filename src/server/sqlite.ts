import { DatabaseSync } from 'node:sqlite';
import type { DB } from './archivio.ts';
export function daSqlite(percorso: string): DB & { chiudi(): void } {
  const d = new DatabaseSync(percorso); d.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  const mem = new Map<string, ReturnType<DatabaseSync['prepare']>>(); const st = (s: string) => { let x = mem.get(s); if (!x) mem.set(s, (x = d.prepare(s))); return x; };
  return {
    async tutte(sql, ...p) { return st(sql).all(...p) as any; },
    async una(sql, ...p) { return (st(sql).get(...p) as any) ?? null; },
    async esegui(sql, ...p) { return Number(st(sql).run(...p).changes); },
    async lotto(s) { d.exec('BEGIN'); try { for (const [q, p] of s) p.length ? st(q).run(...p) : d.exec(q); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; } },
    chiudi() { d.close(); },
  };
}
