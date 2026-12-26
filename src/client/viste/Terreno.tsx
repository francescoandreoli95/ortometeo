import { useEffect, useState } from 'preact/hooks';
import { COSA_FORMA, NOME_FORMA, puntoCardinale, type Terreno } from '../../nucleo/terreno.ts';
import { adesso } from '../orologio.ts';
import { misuraTerreno } from '../rete.ts';
import { S } from '../stato.ts';
import { Nota } from '../ui.tsx';
import type { Posizione } from './Mappa.tsx';

const d1 = (v: number) => v.toFixed(1).replace('.', ',').replace(',0', '');
/** Quota e forma del terreno nel punto scelto, lette appena il segnaposto si ferma. */
export function DatiTerreno({ v, su }: { v: Posizione; su: (t: Terreno | null) => void }) {
  const noto = S.imp.luogo.terreno, stesso = noto && noto.lat === v.lat && noto.lon === v.lon && v.altitudine == null ? noto : null, [t, st] = useState<Terreno | null>(stesso), [ko, sk] = useState('');
  useEffect(() => {
    if (stesso) { st(stesso); su(stesso); return; } if (S.anteprima) return; st(null); su(null); sk(''); let vivo = true;
    const h = setTimeout(() => { misuraTerreno(v, adesso()).then((x) => { if (vivo) { st(x); su(x); } }).catch(() => { if (vivo) sk('Altimetria non raggiungibile adesso: l’app riproverà da sola.'); }); }, 450); return () => { vivo = false; clearTimeout(h); };
  }, [v.lat, v.lon, v.altitudine]);
  if (ko) return <Nota ico="info">{ko}</Nota>; if (!t) return S.anteprima ? null : <p class="piccolo tenue" aria-live="polite">Leggo la quota del terreno…</p>;
  const g = t.gps; return <dl class="dati carta"><div><dt>Quota del campo</dt><dd>{t.quota} m</dd><small>{t.fonte === 'TINITALY' ? 'Modello altimetrico INGV, celle di 10 m' : 'Modello Copernicus, celle di 90 m'}</small></div>
    <div><dt>GPS</dt><dd>{g ? `${g.quota} m ± ${g.errore}` : '–'}</dd><small>{!g ? 'Quando sei al campo tocca «Usa la mia posizione adesso»: confronto le due quote.' : g.usato ? Math.abs(g.scarto) <= 5 ? 'Conferma la quota del modello.' : `${Math.abs(g.scarto)} m più ${g.scarto > 0 ? 'in alto' : 'in basso'}: uso una media, pesata con la precisione.` : 'Troppo impreciso o lontano dal modello: non lo uso.'}</small></div>
    <div><dt>Forma del terreno</dt><dd>{NOME_FORMA[t.forma]}</dd><small>{COSA_FORMA[t.forma]}</small></div><div><dt>Pendenza</dt><dd>{t.pendenza < 1 ? 'Quasi in piano' : `${d1(t.pendenza)}°${t.esposizione != null ? `, verso ${puntoCardinale(t.esposizione)}` : ''}`}</dd></div></dl>;
}
