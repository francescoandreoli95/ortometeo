// Costruisce tutto: app in docs/, servizio per computer in server/, anteprima in anteprima/.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const R = join(dirname(fileURLToPath(import.meta.url)), '..'), D = join(R, 'docs'); process.chdir(R);
const versione = JSON.parse(readFileSync('package.json', 'utf8')).version;
const tutti = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? tutti(join(d, n)) : [join(d, n)]));
const comune = { bundle: true, minify: true, target: ['es2022', 'safari16.4'], format: 'esm', jsx: 'automatic', jsxImportSource: 'preact', legalComments: 'none', logLevel: 'warning', loader: { '.svg': 'text', '.png': 'dataurl' } };
const pagina = (testa, corpo, csp) => `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
${csp ? `<meta http-equiv="Content-Security-Policy" content="${csp}">\n` : ''}<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
${testa}
</head>
<body>
<div id="app"></div>
${corpo}
</body>
</html>
`;
// Nell'app vera il modulo dell'anteprima (dati inventati) non entra proprio.
const senzaAnteprima = { name: 'senza-anteprima', setup(b) { b.onResolve({ filter: /anteprima\.tsx$/ }, () => ({ path: 'vuota', namespace: 'vuota' })); b.onLoad({ filter: /.*/, namespace: 'vuota' }, () => ({ contents: 'export const Anteprima=()=>null;export const preparaAnteprima=async()=>{};', loader: 'js' })); } };

rmSync(D, { recursive: true, force: true }); mkdirSync(D, { recursive: true }); cpSync('pubblico', D, { recursive: true, filter: (f) => !f.endsWith('badge.svg') });
const r = await build({ ...comune, entryPoints: { app: 'src/client/main.tsx' }, outdir: join(D, 'assets'), entryNames: '[name]-[hash]', assetNames: '[name]-[hash]', metafile: true, loader: { ...comune.loader, '.woff2': 'file', '.png': 'file' }, define: { __ANTEPRIMA__: 'false', __VERSIONE__: JSON.stringify(versione) }, plugins: [senzaAnteprima] });
const usc = Object.keys(r.metafile.outputs).map((f) => './' + relative(D, f).replace(/\\/g, '/')), js = usc.find((f) => /app-.*\.js$/.test(f)), css = usc.find((f) => /app-.*\.css$/.test(f));
const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; font-src 'self'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";
writeFileSync(join(D, 'index.html'), pagina(`<title>OrtoMeteo Cannara</title>
<meta name="description" content="Cosa fare per orto, giardino e vasi prima di sera.">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#F2F2F7" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="OrtoMeteo">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="robots" content="noindex">
<link rel="manifest" href="./manifest.webmanifest">
<link rel="icon" href="./icone/icona.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="./icone/icona-180.png">
<link rel="stylesheet" href="${css}">`, `<noscript>OrtoMeteo ha bisogno di JavaScript.</noscript>\n<script type="module" src="${js}"></script>`, csp));
const file = tutti(D).map((f) => './' + relative(D, f).replace(/\\/g, '/')).filter((f) => !/_headers|sw\.js|licenze\.txt/.test(f)), impronta = createHash('sha256').update(file.map((f) => f + readFileSync(join(D, f), 'base64')).join('')).digest('hex').slice(0, 12);
await build({ ...comune, format: 'iife', entryPoints: ['src/client/sw.ts'], outfile: join(D, 'sw.js'), define: { __FILE__: JSON.stringify(['./', ...file.filter((f) => f !== './index.html')]), __BUILD__: JSON.stringify(impronta) } });
await build({ ...comune, minify: false, target: 'node22', platform: 'node', entryPoints: ['src/server/nodo.ts'], outfile: 'server/ortometeo-server.mjs' });
// Anteprima: un solo file, senza rete, con dati inventati dichiarati.
const a = await build({ ...comune, entryPoints: { app: 'src/client/main.tsx' }, outdir: 'anteprima', write: false, loader: { ...comune.loader, '.woff2': 'dataurl' }, define: { __ANTEPRIMA__: 'true', __VERSIONE__: JSON.stringify(versione) } });
const testo = (x) => a.outputFiles.find((f) => f.path.endsWith(x)).text;
mkdirSync('anteprima', { recursive: true }); writeFileSync('anteprima/index.html', pagina(`<title>OrtoMeteo Cannara, anteprima</title>
<meta name="description" content="Anteprima interattiva dell'app per orto, giardino e vasi, con dati inventati.">
<meta name="claude:search" content="ortometeo cannara orto giardino vasi gelo caldo irrigazione anteprima">
<style>${testo('.css')}</style>`, `<script type="module">${testo('.js').replace(/<\/script/g, '<\\/script')}</script>`));
const kb = (f) => Math.round(statSync(f).size / 1024);
console.log(`docs: ${tutti(D).length} file, ${tutti(D).reduce((s, f) => s + kb(f), 0)} kB (js ${kb(join(D, js))} kB) · servizio ${kb('server/ortometeo-server.mjs')} kB · anteprima ${kb('anteprima/index.html')} kB · impronta ${impronta}`);
