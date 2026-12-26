// Avvio su un computer esistente: Node 22.13 o successivo, SQLite incluso, nessuna dipendenza.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { daSqlite } from './sqlite.ts';
import { prepara } from './archivio.ts';
import { gestisci } from './app.ts';
import { passo, type Ambiente } from './lavori.ts';

const qui = dirname(fileURLToPath(import.meta.url)), radice = [resolve(qui, '../../docs'), resolve(qui, '../docs')].find((p) => existsSync(join(p, 'index.html'))) ?? resolve(qui, '../../docs');
const dati = resolve(process.env.ORTOMETEO_DATI ?? join(process.cwd(), 'dati-locali')); mkdirSync(dati, { recursive: true, mode: 0o700 });
const fc = join(dati, 'codice-attivazione.txt'); let codice = process.env.CODICE_ATTIVAZIONE?.trim() ?? '';
if (!codice) { if (!existsSync(fc)) { writeFileSync(fc, randomBytes(9).toString('base64url'), { mode: 0o600 }); try { chmodSync(fc, 0o600); } catch { /* Windows */ } } codice = readFileSync(fc, 'utf8').trim(); }
// Le variabili con «PROVA» servono solo al collaudo automatico: orologio e fonti simulate.
const prova = process.env.ORTOMETEO_PROVA ? JSON.parse(process.env.ORTOMETEO_PROVA) : null; let spostamento = prova?.ora ? prova.ora - Date.now() : 0;
const db = daSqlite(join(dati, 'ortometeo.sqlite')); await prepara(db);
const am: Ambiente = { db, codice, adesso: () => Date.now() + spostamento, fetch: (...a) => fetch(...a), ...(prova?.origini ? { origini: prova.origini } : {}) };

if (process.argv.includes('--aggiorna')) { for (let i = 0; i < 14; i++) { const l = await passo(am); console.log(new Date().toISOString(), l); if (l === 'notifiche' || l.startsWith('in attesa')) break; } db.chiudi(); process.exit(0); }

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const porta = Number(process.env.PORT ?? 8787), ospite = process.argv.includes('--rete') ? '0.0.0.0' : '127.0.0.1';
createServer(async (q, s) => {
  try {
    const url = new URL(q.url ?? '/', `${q.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${q.headers.host ?? 'localhost'}`);
    if (prova && url.pathname === '/prova/ora') { spostamento = Number(url.searchParams.get('t')) - Date.now(); s.end('ok'); return; }
    if (url.pathname.startsWith('/api/')) {
      const pezzi: Buffer[] = []; let n = 0; for await (const c of q) { n += c.length; if (n > 13_000_000) { s.writeHead(413).end(); return; } pezzi.push(c as Buffer); }
      const h = new Headers(); for (const [k, v] of Object.entries(q.headers)) if (typeof v === 'string') h.set(k, v); h.delete('cf-connecting-ip'); h.set('cf-connecting-ip', q.socket.remoteAddress ?? '');
      const r = await gestisci(new Request(url, { method: q.method ?? 'GET', headers: h, ...(q.method === 'GET' || q.method === 'HEAD' || !n ? {} : { body: Buffer.concat(pezzi) }) }), am);
      s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let f = normalize(join(radice, decodeURIComponent(url.pathname))); if (!f.startsWith(radice)) { s.writeHead(403).end(); return; }
    if (!existsSync(f) || statSync(f).isDirectory()) f = existsSync(join(f, 'index.html')) ? join(f, 'index.html') : join(radice, 'index.html');
    s.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream', 'cache-control': /\/assets\//.test(f) ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' }); s.end(readFileSync(f));
  } catch (e) { console.error((e as Error).message); if (!s.headersSent) s.writeHead(500); s.end(); }
}).listen(porta, ospite, () => { console.log(`OrtoMeteo pronto su http://localhost:${porta}`); console.log(`Codice di attivazione: ${process.env.CODICE_ATTIVAZIONE ? '(impostato da te)' : codice}`); });
if (!prova?.manuale) { let occupato = false; const giro = async () => { if (occupato) return; occupato = true; try { await passo(am); } catch (e) { console.error('Aggiornamento non riuscito:', (e as Error).message); } finally { occupato = false; } }; setInterval(giro, 60000); void giro(); }
