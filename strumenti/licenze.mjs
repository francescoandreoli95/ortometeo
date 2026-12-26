import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const p = { Preact: 'preact', Leaflet: 'leaflet', Lucide: 'lucide-static', Inter: '@fontsource-variable/inter' }; let o = 'OrtoMeteo usa questi componenti, con le rispettive licenze.\n';
for (const [n, d] of Object.entries(p)) { const f = readdirSync('node_modules/' + d).find((x) => /^licen[sc]e/i.test(x)); o += `\n${'='.repeat(60)}\n${n}\n${'='.repeat(60)}\n${readFileSync(`node_modules/${d}/${f}`, 'utf8')}\n`; }
writeFileSync('pubblico/licenze.txt', o);
