// Fonti e servizio push SIMULATI per il collaudo. Nessuna rete reale.
import { createECDH, randomBytes } from 'node:crypto';
import * as ece from 'http_ece';
import type { IdModello } from '../src/nucleo/tipi.ts';
import { variabili } from '../src/nucleo/fonti/openmeteo.ts';
import { ORA } from '../src/nucleo/tempo.ts';
import { serieFinta, type Scenario } from './aiuto.ts';

const NOMI: Record<string, string> = { temp: 'temperature_2m', ur: 'relative_humidity_2m', rugiada: 'dew_point_2m', pioggia: 'precipitation', neve: 'snowfall', nubi: 'cloud_cover', vento: 'wind_speed_10m', raffica: 'wind_gusts_10m', rad: 'shortwave_radiation', et0: 'et0_fao_evapotranspiration', tsuolo: 'soil_temperature_0cm', usuolo: 'soil_moisture_0_to_1cm', prob: 'precipitation_probability', codice: 'weather_code' };
const META: Record<string, string> = { italia_meteo_arpae_icon_2i: 'italia_meteo_arpae_icon_2i', ecmwf_ifs: 'ecmwf_ifs', dwd_icon_eu_native: 'dwd_icon_eu', ncep_gfs013: 'ncep_gfs_global' };
export class Mondo {
  ora: number; scenario: Scenario; rotto = false; limite = false; richieste: string[] = []; push: { t: number; endpoint: string; dati: any; ttl: number; urgenza: string }[] = []; pushStato = 201; pianta: { stato: number; json: any } = { stato: 200, json: { results: [] } }; foto: { n: number; exif: boolean; organi: string[] }[] = [];
  ecdh = createECDH('prime256v1'); auth = randomBytes(16);
  constructor(ora: number, s: Scenario) { this.ora = ora; this.scenario = s; this.ecdh.generateKeys(); }
  iscrizione(n = 'a') { return { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: this.ecdh.getPublicKey().toString('base64url'), auth: this.auth.toString('base64url') } }; }
  fetch = async (i: any, o: any = {}): Promise<Response> => {
    const u = new URL(String(i)); this.richieste.push(u.hostname + u.pathname); const J = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s });
    if (u.hostname === 'fcm.googleapis.com') {
      if (this.pushStato >= 300) return new Response('', { status: this.pushStato });
      const chiaro = ece.decrypt(Buffer.from(o.body), { version: 'aes128gcm', privateKey: this.ecdh, authSecret: this.auth.toString('base64url') });
      if (!/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/.test(o.headers.authorization)) return new Response('', { status: 403 });
      this.push.push({ t: this.ora, endpoint: u.href, dati: JSON.parse(chiaro.toString()), ttl: +o.headers.ttl, urgenza: o.headers.urgency }); return new Response('', { status: 201 });
    }
    if (u.hostname === 'my-api.plantnet.org') { const f = o.body as FormData, img = f.getAll('images') as File[]; this.foto.push({ n: img.length, exif: (await Promise.all(img.map(async (x) => Buffer.from(await x.arrayBuffer()).includes('Exif')))).some(Boolean), organi: f.getAll('organs').map(String) }); return J(this.pianta.json, this.pianta.stato); }
    if (this.rotto) throw new Error('rete assente');
    if (u.pathname.startsWith('/data/')) return J({ last_run_initialisation_time: Math.floor((this.ora - 5 * ORA) / (6 * ORA)) * 6 * 3600 });
    if (u.pathname === '/v1/forecast') {
      if (this.limite) return J({ error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }, 429);
      const m = (META[u.searchParams.get('models')!] ?? u.searchParams.get('models')) as IdModello, s = serieFinta(m, this.ora, this.scenario, m.startsWith('italia') ? 3 : m === 'dwd_icon_eu' ? 5 : 15);
      return J({ elevation: 195, hourly: { time: Array.from({ length: s.n }, (_, k) => (s.t0 + k * ORA) / 1000), ...Object.fromEntries(variabili(m).map((v) => [NOMI[v]!, s.var[v]])) } });
    }
    if (u.pathname === '/api/observations') {
      const [da, a] = [...u.searchParams.get('q')!.matchAll(/=(\d{4}-\d\d-\d\d \d\d:\d\d)/g)].map((x) => Date.parse(x[1]!.replace(' ', 'T') + 'Z')) as [number, number];
      if (a - da > 3 * 24 * ORA) return J('maximum 3 days can be requested', 401);
      const t = Math.floor(this.ora / 600000) * 600000, ref = (x: number) => new Date(x).toISOString().slice(0, 19), s = serieFinta('ecmwf_ifs', this.ora, this.scenario), v = s.var.temp![Math.round((t - s.t0) / ORA)]!, st = (n: string, lat: number, lon: number, prod: any[]) => ({ stat: { lat, lon, net: 'dpcn-umbria', details: [{ var: 'B01019', val: n }] }, prod });
      if (/B13011/.test(u.searchParams.get('q')!)) return J({ descr: {}, data: [st('Bevagna', 42.94403, 12.63867, [{ var: 'B13011', lev: '1,0,0,0', trange: '1,0,60', val: Array.from({ length: Math.max(0, Math.floor((Math.min(a, t) - da) / 60000) + 1) }, (_, k) => ({ val: 0, ref: ref(da + k * 60000), rel: 1 })) }])] });
      return J({ descr: {}, data: [['Bevagna', 42.94403, 12.63867], ['Bastia Umbra', 43.06102, 12.54195]].map(([n, a, b]) => st(n as string, a as number, b as number, [{ var: 'B12101', lev: '103,2000,0,0', trange: '254,0,0', val: [{ val: v + 273.15, ref: ref(t), rel: 1 }] }])) });
    }
    return J({}, 404);
  };
}
