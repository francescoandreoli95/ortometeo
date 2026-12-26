// La stessa serie di prove su un database D1 locale, quello usato da Cloudflare Workers.
import { getPlatformProxy } from 'wrangler';
import { after } from 'node:test';
import { daD1 } from '../src/server/archivio.ts';
import { suite } from './suite-servizio.ts';
const px = await getPlatformProxy<{ DB: any }>({ configPath: new URL('../wrangler.jsonc', import.meta.url).pathname, persist: false });
after(() => px.dispose());
suite('D1', async () => {
  const t = (await px.env.DB.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf%'`).all()).results as { name: string }[];
  if (t.length) await px.env.DB.batch(t.map((x) => px.env.DB.prepare(`DROP TABLE ${x.name}`)));
  return { db: daD1(px.env.DB), chiudi() {} };
});
