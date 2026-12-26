// Web Push standard: VAPID (RFC 8292) e cifratura aes128gcm (RFC 8291), con la sola WebCrypto.
import { b64u, daB64u } from './cripto.ts';
const te = new TextEncoder();
const unisci = (...a: Uint8Array[]) => { const r = new Uint8Array(new ArrayBuffer(a.reduce((s, x) => s + x.length, 0))); let o = 0; for (const x of a) { r.set(x, o); o += x.length; } return r; };
export interface ChiaviVapid { pubblica: string; privata: JsonWebKey }
export async function generaVapid(): Promise<ChiaviVapid> {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return { pubblica: b64u((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer), privata: (await crypto.subtle.exportKey('jwk', k.privateKey)) as JsonWebKey };
}
export async function intestazioneVapid(endpoint: string, v: ChiaviVapid, soggetto: string, ora: number): Promise<string> {
  const p = `${b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))}.${b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(ora / 1000) + 12 * 3600, sub: soggetto })))}`;
  const k = await crypto.subtle.importKey('jwk', { ...v.privata, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return `vapid t=${p}.${b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, te.encode(p)))}, k=${v.pubblica}`;
}
async function hkdf(sale: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, n: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sale, info }, k, n * 8));
}
export async function cifraPush(testo: string, p256dh: string, auth: string): Promise<Uint8Array<ArrayBuffer>> {
  const ua = daB64u(p256dh), segreto = daB64u(auth), sale = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const eph = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const as = new Uint8Array((await crypto.subtle.exportKey('raw', eph.publicKey)) as ArrayBuffer), pub = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const comune = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub } as any, eph.privateKey, 256));
  const ikm = await hkdf(segreto, comune, unisci(te.encode('WebPush: info\0'), ua, as), 32);
  const cek = await hkdf(sale, ikm, unisci(te.encode('Content-Encoding: aes128gcm\0')), 16), nonce = await hkdf(sale, ikm, unisci(te.encode('Content-Encoding: nonce\0')), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, unisci(te.encode(testo), new Uint8Array([2]))));
  const testa = new Uint8Array(new ArrayBuffer(21)); testa.set(sale); new DataView(testa.buffer).setUint32(16, 4096); testa[20] = as.length;
  return unisci(testa, as, c);
}
const OSPITI = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
/** Accetta solo i servizi push dei browser: il servizio non deve poter chiamare indirizzi qualsiasi. */
export function endpointValido(u: string, extra?: string): boolean { try { const x = new URL(u); return (x.protocol === 'https:' && OSPITI.some((o) => o.test(x.hostname))) || (!!extra && x.origin === extra); } catch { return false; } }
export interface EsitoPush { ok: boolean; codice: number; scaduta: boolean; riprova: boolean }
export async function invia(f: typeof fetch, isc: { endpoint: string; p256dh: string; auth: string }, dati: unknown, v: ChiaviVapid, soggetto: string, o: { ttl: number; urgente: boolean; argomento: string; ora: number }): Promise<EsitoPush> {
  const corpo = await cifraPush(JSON.stringify(dati), isc.p256dh, isc.auth);
  try {
    const r = await f(isc.endpoint, { method: 'POST', headers: { authorization: await intestazioneVapid(isc.endpoint, v, soggetto, o.ora), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(Math.max(60, Math.round(o.ttl))), urgency: o.urgente ? 'high' : 'normal', topic: o.argomento }, body: corpo, signal: AbortSignal.timeout(15000) });
    await r.body?.cancel();
    return { ok: r.status >= 200 && r.status < 300, codice: r.status, scaduta: r.status === 404 || r.status === 410, riprova: r.status === 429 || r.status >= 500 };
  } catch { return { ok: false, codice: 0, scaduta: false, riprova: true }; }
}
