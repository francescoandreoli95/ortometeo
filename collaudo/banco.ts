// Banco di prova: servizio vero in un processo a parte, browser vero, fonti e orologio simulati.
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Mondo } from '../test/finti.ts';
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
export const CODICE = 'codice-di-prova-123';
export async function banco(m: Mondo, porta: number, dati = mkdtempSync(join(tmpdir(), 'orto-'))) {
  const f = createServer(async (q, s) => { const p: Buffer[] = []; for await (const c of q) p.push(c as Buffer); const [, host, ...via] = q.url!.split('/'); try { const corpo = Buffer.concat(p), modulo = /multipart/.test(q.headers['content-type'] ?? '') ? await new Request('http://x', { method: 'POST', headers: { 'content-type': q.headers['content-type']! }, body: corpo }).formData() : null, r = await m.fetch(`https://${host}/${via.join('/')}`, { method: q.method, headers: q.headers, body: modulo ?? corpo }); s.writeHead(r.status, { 'access-control-allow-origin': '*', ...(r.headers.get('expires') ? { expires: r.headers.get('expires')! } : {}) }); s.end(Buffer.from(await r.arrayBuffer())); } catch { s.destroy(); } });
  await new Promise<void>((ok) => f.listen(porta + 1000, '127.0.0.1', ok)); const o = `http://127.0.0.1:${porta + 1000}`;
  let p: ChildProcess;
  const accendi = async () => { p = spawn(process.execPath, ['server/ortometeo-server.mjs'], { env: { ...process.env, PORT: String(porta), ORTOMETEO_DATI: dati, CODICE_ATTIVAZIONE: CODICE, ORTOMETEO_PROVA: JSON.stringify({ ora: m.ora, manuale: true, origini: { meteo: `${o}/api.open-meteo.com`, norvegia: `${o}/api.met.no`, meteohub: `${o}/meteohub.agenziaitaliameteo.it`, push: o, plantnet: `${o}/my-api.plantnet.org` } }) }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise<void>((ok) => p.stdout!.on('data', (d) => String(d).includes('pronto') && ok())); };
  const spegni = async () => { const c = p; if (c.exitCode == null) await new Promise((ok) => { c.once('exit', ok); c.kill(); }); }; await accendi();
  const url = `http://localhost:${porta}`; return { url, spinta: `${o}/fcm.googleapis.com/fcm/send/telefono`, dati, accendi, spegni, ora: async (t: number) => { m.ora = t; await fetch(`${url}/prova/ora?t=${t}`); }, chiudi: async () => { await spegni(); f.close(); f.closeAllConnections(); } };
}
export async function navigatore() { return chromium.launch({ headless: !process.env.DISPLAY, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--no-first-run', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--proxy-server=127.0.0.1:9', '--proxy-bypass-list=localhost;127.0.0.1'] }); }
/** Pagina da telefono con orologio simulato: le richieste alle fonti finiscono nelle fonti finte. */
export async function telefono(b: any, m: Mondo, o: Record<string, unknown> = {}) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'it-IT', timezoneId: 'Europe/Rome', acceptDownloads: true, ...o }), errori: string[] = [], esterne: string[] = [];
  await c.route((u: URL) => u.hostname !== 'localhost', async (r: any) => { const u = r.request().url(); esterne.push(new URL(u).hostname); if (/open-meteo|meteohub|api\.met\.no|brightsky|tinitaly/.test(u)) { try { const x = await m.fetch(u, { method: r.request().method() }); return r.fulfill({ status: x.status, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'expires', ...(x.headers.get('expires') ? { expires: x.headers.get('expires')! } : {}), 'content-type': x.headers.get('content-type') ?? 'application/json' }, body: Buffer.from(await x.arrayBuffer()) }); } catch { return r.abort(); } } if (/tile\.openstreetmap/.test(u)) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfe6cf"/></svg>' }); return r.abort(); });
  const nuova = async () => { const p = await c.newPage(); await p.clock.install({ time: m.ora }); p.on('pageerror', (e: Error) => errori.push(e.message)); p.on('console', (x: any) => x.type() === 'error' && !/ERR_FAILED|ERR_INTERNET|Failed to load resource/.test(x.text()) && errori.push(x.text())); return p; };
  return { c, nuova, errori, esterne };
}
