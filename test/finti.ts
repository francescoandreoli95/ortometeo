// Fonti e servizio push SIMULATI per il collaudo. Nessuna rete reale.
import { createECDH, randomBytes } from 'node:crypto';
import * as ece from 'http_ece';
import type { IdModello } from '../src/nucleo/tipi.ts';
import { ID_OPENMETEO, MODELLI, variabili } from '../src/nucleo/fonti/openmeteo.ts';
import { utm32 } from '../src/nucleo/terreno.ts';
import { ORA } from '../src/nucleo/tempo.ts';
import { serieFinta, STAZIONI, type Scenario } from './aiuto.ts';

const NOMI: Record<string, string> = { temp: 'temperature_2m', ur: 'relative_humidity_2m', rugiada: 'dew_point_2m', pioggia: 'precipitation', neve: 'snowfall', nubi: 'cloud_cover', vento: 'wind_speed_10m', raffica: 'wind_gusts_10m', rad: 'shortwave_radiation', et0: 'et0_fao_evapotranspiration', tsuolo: 'soil_temperature_0cm', usuolo: 'soil_moisture_0_to_1cm', prob: 'precipitation_probability', codice: 'weather_code' };
/** TIFF come quello del server INGV: 32 bit, non compresso, a riquadri. */
export function tiffFinto(W: number, H: number, f: (x: number, y: number) => number, lato = 16): ArrayBuffer {
  const nx = Math.ceil(W / lato), ny = Math.ceil(H / lato), k = nx * ny, voci: [number, number, number[]][] = [[256, 3, [W]], [257, 3, [H]], [258, 3, [32]], [259, 3, [1]], [322, 3, [lato]], [323, 3, [lato]], [324, 4, []], [325, 4, []], [339, 3, [3]]], ifd = 8, dopo = ifd + 2 + voci.length * 12 + 4, inizio = dopo + 8 * k, b = new ArrayBuffer(inizio + k * lato * lato * 4), v = new DataView(b);
  v.setUint16(0, 0x4d4d); v.setUint16(2, 42); v.setUint32(4, ifd); v.setUint16(ifd, voci.length); voci[6]![2] = Array.from({ length: k }, (_, i) => inizio + i * lato * lato * 4); voci[7]![2] = Array(k).fill(lato * lato * 4); let coda = dopo;
  voci.forEach(([t, tipo, val], i) => { const o = ifd + 2 + i * 12; v.setUint16(o, t); v.setUint16(o + 2, tipo); v.setUint32(o + 4, val.length); const w = tipo === 3 ? 2 : 4; let p = o + 8; if (val.length * w > 4) { v.setUint32(o + 8, coda); p = coda; coda += val.length * w; } val.forEach((x, j) => (tipo === 3 ? v.setUint16(p + j * 2, x) : v.setUint32(p + j * 4, x))); });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) v.setFloat32(inizio + (Math.floor(y / lato) * nx + Math.floor(x / lato)) * lato * lato * 4 + ((y % lato) * lato + (x % lato)) * 4, f(x, y)); return b;
}
/** Quota del terreno finto in coordinate UTM: pianura a 192 m con un rilievo a est. */
export const pianura = (E: number, _N: number) => 192 + Math.max(0, (E - 793200) * 0.05);
export class Mondo {
  ora: number; scenario: Scenario; rotto = false; limite = false; altimetria = true; terreno: (E: number, N: number) => number = pianura; richieste: string[] = []; indirizzi: string[] = []; push: { t: number; endpoint: string; dati: any; ttl: number; urgenza: string }[] = []; pushStato = 201; pianta: { stato: number; json: any } = { stato: 200, json: { results: [] } }; foto: { n: number; exif: boolean; organi: string[] }[] = [];
  ecdh = createECDH('prime256v1'); auth = randomBytes(16);
  constructor(ora: number, s: Scenario) { this.ora = ora; this.scenario = s; this.ecdh.generateKeys(); }
  iscrizione(n = 'a') { return { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: this.ecdh.getPublicKey().toString('base64url'), auth: this.auth.toString('base64url') } }; }
  /** Come il servizio vero: oltre sei richieste insieme risponde di no. */
  insieme = 0; massimo = 0;
  fetch = async (i: any, o: any = {}): Promise<Response> => { const om = /open-meteo/.test(String(i)); if (!om) return this.risposta(i, o); this.insieme++; this.massimo = Math.max(this.massimo, this.insieme); try { if (this.insieme > 6) return new Response(JSON.stringify({ error: true, reason: 'Too many concurrent requests' }), { status: 429 }); await new Promise((ok) => setTimeout(ok, 15)); return await this.risposta(i, o); } finally { this.insieme--; } };
  risposta = async (i: any, o: any = {}): Promise<Response> => {
    const u = new URL(String(i)); this.richieste.push(u.hostname + u.pathname); this.indirizzi.push(decodeURIComponent(u.href)); const J = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s });
    if (u.hostname === 'fcm.googleapis.com') {
      if (this.pushStato >= 300) return new Response('', { status: this.pushStato });
      const chiaro = ece.decrypt(Buffer.from(o.body), { version: 'aes128gcm', privateKey: this.ecdh, authSecret: this.auth.toString('base64url') });
      if (!/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/.test(o.headers.authorization)) return new Response('', { status: 403 });
      this.push.push({ t: this.ora, endpoint: u.href, dati: JSON.parse(chiaro.toString()), ttl: +o.headers.ttl, urgenza: o.headers.urgency }); return new Response('', { status: 201 });
    }
    if (u.hostname === 'my-api.plantnet.org') { const f = o.body as FormData, img = f.getAll('images') as File[]; this.foto.push({ n: img.length, exif: (await Promise.all(img.map(async (x) => Buffer.from(await x.arrayBuffer()).includes('Exif')))).some(Boolean), organi: f.getAll('organs').map(String) }); return J(this.pianta.json, this.pianta.stato); }
    if (this.rotto) throw new Error('rete assente');
    if (u.pathname === '/v1/elevation') { if (this.limite) return J({ error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }, 429); const la = u.searchParams.get('latitude')!.split(','), lo = u.searchParams.get('longitude')!.split(','); return J({ elevation: la.map((x, i) => Math.round(this.terreno(...utm32(+x, +lo[i]!)))) }); }
    if (u.hostname === 'tinitaly.pi.ingv.it') { if (!this.altimetria) return new Response('', { status: 503 }); const [E0, E1] = /E\((\d+),(\d+)\)/.exec(u.search)!.slice(1).map(Number) as [number, number], [N0, N1] = /N\((\d+),(\d+)\)/.exec(u.search)!.slice(1).map(Number) as [number, number]; return new Response(tiffFinto((E1 - E0) / 10, (N1 - N0) / 10, (x, y) => this.terreno(E0 + x * 10 + 5, N1 - y * 10 - 5)), { headers: { 'content-type': 'image/tiff' } }); }
    if (u.hostname === 'api.met.no') {
      if (!u.searchParams.get('lat') || (u.searchParams.get('lat')!.split('.')[1] ?? '').length > 4) return J({}, 403); const s = serieFinta('met_norway', this.ora, this.scenario, 10), i0 = Math.floor((this.ora - s.t0) / ORA), T = s.var.temp!, passi = [...Array.from({ length: 60 }, (_, i) => i), ...Array.from({ length: 28 }, (_, i) => 60 + i * 6)].filter((i) => i0 + i + 6 < s.n);
      return new Response(JSON.stringify({ properties: { meta: { updated_at: new Date(this.ora - ORA).toISOString() }, timeseries: passi.map((i) => ({ time: new Date(s.t0 + (i0 + i) * ORA).toISOString(), data: { instant: { details: { air_temperature: T[i0 + i], relative_humidity: 80, dew_point_temperature: s.var.rugiada![i0 + i], cloud_area_fraction: s.var.nubi![i0 + i], wind_speed: s.var.vento![i0 + i]! / 3.6 } }, ...(i < 59 ? { next_1_hours: { summary: { symbol_code: s.var.codice![i0 + i + 1]! >= 95 ? 'rainandthunder' : 'cloudy' }, details: { precipitation_amount: s.var.pioggia![i0 + i + 1] } } } : {}), next_6_hours: { summary: { symbol_code: 'cloudy' }, details: { precipitation_amount: Array.from({ length: 6 }, (_, q) => s.var.pioggia![i0 + i + 1 + q] ?? 0).reduce((a, b) => a! + b!, 0), air_temperature_max: Math.max(...(T.slice(i0 + i, i0 + i + 7) as number[])), air_temperature_min: Math.min(...(T.slice(i0 + i, i0 + i + 7) as number[])) } } } })) } }), { headers: { expires: new Date(this.ora + 1800000).toUTCString() } });
    }
    if (u.hostname === 'api.brightsky.dev') { const s = serieFinta('dwd_mosmix', this.ora, this.scenario, 10), i0 = Math.floor((this.ora - s.t0) / ORA) - 3, V = s.var; return J({ sources: [{ id: 1, station_name: 'PERUGIA', height: 208 }], weather: Array.from({ length: 200 }, (_, k) => i0 + k).filter((i) => i < s.n).map((i) => ({ timestamp: new Date(s.t0 + i * ORA).toISOString(), source_id: 1, temperature: V.temp![i]! - 0.1, dew_point: V.rugiada![i], relative_humidity: null, precipitation: V.pioggia![i], cloud_cover: V.nubi![i], wind_speed: V.vento![i], wind_gust_speed: V.raffica![i], condition: V.codice![i]! >= 95 ? 'thunderstorm' : 'dry' })) }); }
    if (u.pathname.startsWith('/data/')) return J({ last_run_initialisation_time: Math.floor((this.ora - 5 * ORA) / (6 * ORA)) * 6 * 3600 });
    if (u.pathname === '/v1/forecast') {
      if (this.limite) return J({ error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }, 429);
      const m = u.searchParams.get('models') as IdModello; if (!ID_OPENMETEO.includes(m)) return J({ error: true, reason: `modello ignoto ${m}` }, 400); const s = serieFinta(m, this.ora, this.scenario, MODELLI[m].giorni);
      return J({ elevation: 195, hourly: { time: Array.from({ length: s.n }, (_, k) => (s.t0 + k * ORA) / 1000), ...Object.fromEntries(variabili(m).map((v) => [NOMI[v]!, s.var[v]])) } });
    }
    if (u.pathname === '/api/observations') {
      const [da, a] = [...u.searchParams.get('q')!.matchAll(/=(\d{4}-\d\d-\d\d \d\d:\d\d)/g)].map((x) => Date.parse(x[1]!.replace(' ', 'T') + 'Z')) as [number, number];
      if (a - da > 3 * 24 * ORA) return J('maximum 3 days can be requested', 401);
      if (u.searchParams.get('q')!.includes('license:') === false) return J('license required', 400);
      const q = u.searchParams.get('q')!, t = Math.floor(this.ora / 600000) * 600000, ref = (x: number) => new Date(x).toISOString().slice(0, 19), s = serieFinta('ecmwf_ifs', this.ora, this.scenario), lim = (k: string) => +u.searchParams.get(k)!, dentro = STAZIONI.filter(([, la, lo]) => la >= lim('latmin') && la <= lim('latmax') && lo >= lim('lonmin') && lo <= lim('lonmax'));
      const temp = (x: number, z: number) => { const h = Math.floor((x - s.t0) / ORA), f = (x - s.t0) / ORA - h, T = s.var.temp!; return T[h]! * (1 - f) + (T[h + 1] ?? T[h]!) * f - 0.0065 * (z - 192); }, voce = (n: string, la: number, lo: number, net: string, prod: any[]) => ({ stat: { lat: la, lon: lo, net, details: [{ var: 'B01019', val: n }] }, prod });
      if (/B13011/.test(q)) return J({ descr: {}, data: dentro.filter(([, , , z]) => z < 300).map(([n, la, lo, , net]) => voce(n, la, lo, net, [{ var: 'B13011', lev: '1,0,0,0', trange: '1,0,60', val: Array.from({ length: Math.max(0, Math.floor((Math.min(a, t) - da) / 60000) + 1) }, (_, k) => ({ val: 0, ref: ref(da + k * 60000), rel: 1 })) }])) });
      if (/B11002/.test(q)) return J({ descr: {}, data: [] });
      const istanti: number[] = []; for (let x = Math.ceil(da / 1800000) * 1800000; x <= Math.min(a, t); x += 1800000) istanti.push(x); if (t >= da && t <= a && istanti.at(-1) !== t) istanti.push(t);
      return J({ descr: {}, data: dentro.map(([n, la, lo, z, net]) => voce(n, la, lo, net, [{ var: 'B12101', lev: '103,2000,0,0', trange: '254,0,0', val: istanti.map((x) => ({ val: temp(x, z) + 273.15, ref: ref(x), rel: 1 })) }, ...(/B13003/.test(q) ? [{ var: 'B13003', lev: '103,2000,0,0', trange: '254,0,0', val: istanti.map((x) => ({ val: 80, ref: ref(x), rel: 1 })) }] : [])])) });
    }
    return J({}, 404);
  };
}
