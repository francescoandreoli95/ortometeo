const te = new TextEncoder(), td = new TextDecoder();
export const b64u = (b: ArrayBuffer | Uint8Array) => { const u = b instanceof Uint8Array ? b : new Uint8Array(b); let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const daB64u = (s: string) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(new ArrayBuffer(b.length)); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
export const casuale = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const impronta = async (s: string) => b64u(await crypto.subtle.digest('SHA-256', te.encode(s)));
export async function uguali(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', te.encode(a)), crypto.subtle.digest('SHA-256', te.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y); let d = 0; for (let i = 0; i < 32; i++) d |= u[i]! ^ v[i]!; return d === 0;
}
async function chiave(segreto: string) {
  const k = await crypto.subtle.importKey('raw', te.encode(segreto), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('ortometeo'), info: te.encode('archivio') }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** Le chiavi dei servizi restano nel database del servizio, cifrate con il codice di attivazione. */
export async function cifra(segreto: string, v: string) { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64u(iv) + '.' + b64u(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chiave(segreto), te.encode(v))); }
export async function decifra(segreto: string, v: string): Promise<string | null> { try { const [i, c] = v.split('.'); return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: daB64u(i!) }, await chiave(segreto), daB64u(c!))); } catch { return null; } }
