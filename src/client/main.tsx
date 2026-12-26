import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './stile.css';
import { avvia, aggiornaMeteo, ricalcola, S, sincronizza, subito, useStato } from './stato.ts';
import { rinnova } from './avvisi.ts';
import { Brindisi, Icona, type NomeIcona } from './ui.tsx';
import { Meteo, type Dettaglio } from './viste/Meteo.tsx';
import { Piante, type SezionePiante } from './viste/Piante.tsx';
import { Analizza } from './viste/Analizza.tsx';
import { Impostazioni } from './viste/Impostazioni.tsx';
import { Avvio } from './viste/Avvio.tsx';
import { Anteprima, preparaAnteprima } from './anteprima.tsx';

type Pagina = 'meteo' | 'piante' | 'analizza';
const VOCI: [Pagina, string][] = [['meteo', 'Meteo'], ['piante', 'Piante'], ['analizza', 'Analizzatore']];
const SEGNO: Record<Pagina, NomeIcona> = { meteo: 'nuvolesole', piante: 'germoglio', analizza: 'camera' };
function rotta(): { p: Pagina; azione?: string; imp?: boolean; sez?: SezionePiante } { const h = decodeURIComponent(location.hash.slice(1)); if (h.startsWith('azione=')) return { p: 'meteo', azione: h.slice(7) }; if (h === 'impostazioni') return { p: 'meteo', imp: true }; if (h === 'lavori') return { p: 'piante', sez: 'lavori' }; return { p: h === 'piante' || h === 'analizza' ? h : 'meteo' }; }
function App() {
  const s = useStato(), [r, sr] = useState(rotta), [imp, si] = useState(!!r.imp), [det, sd] = useState<Dettaglio>(null);
  useEffect(() => { const f = () => { const x = rotta(); sr(x); if (x.imp) si(true); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  // Un avviso apre direttamente la sua scheda.
  useEffect(() => { if (!r.azione || !s.piano) return; const t = setTimeout(() => { const e = document.getElementById(`az-${r.azione}`); if (e) { e.scrollIntoView({ block: 'center' }); e.focus({ preventScroll: true }); } }, 120); return () => clearTimeout(t); }, [r.azione, !!s.piano]);
  useEffect(() => { document.title = s.imp.nomeApp; }, [s.imp.nomeApp]);
  if (!s.pronto) return <main class="app" aria-busy="true" />;
  // Su Android il gesto «indietro» da Piante o Analizzatore riporta al meteo, non chiude l’app.
  const vai = (p: Pagina, sez: SezionePiante = 'piante') => { if (!__ANTEPRIMA__) { const u = p === 'meteo' ? location.pathname + location.search : `#${sez === 'lavori' ? 'lavori' : p}`; if (r.p === 'meteo' && p !== 'meteo') history.pushState({ dentro: 1 }, '', u); else if (p === 'meteo' && r.p !== 'meteo' && history.state?.dentro) { history.back(); scrollTo({ top: 0 }); return; } else history.replaceState(history.state, '', u); } sr({ p, sez }); scrollTo({ top: 0 }); };
  return <>{!s.avviato ? <>{__ANTEPRIMA__ && <div class="app stretto" style="padding-bottom:0"><Anteprima /></div>}<Avvio /></> : <><main class="app">{__ANTEPRIMA__ && <Anteprima />}{r.p === 'meteo' ? <Meteo impostazioni={() => si(true)} dettaglio={det} apriDettaglio={sd} apriLavori={() => vai('piante', 'lavori')} /> : r.p === 'piante' ? <Piante impostazioni={() => si(true)} sezione={r.sez ?? 'piante'} vai={(x) => vai('piante', x)} /> : <Analizza impostazioni={() => si(true)} />}</main>
    <nav class="nav" aria-label="Sezioni"><ul>{VOCI.map(([k, n]) => <li><button onClick={() => vai(k)} aria-current={r.p === k ? 'page' : undefined}><Icona n={SEGNO[k]} d={25} />{n}</button></li>)}</ul></nav></>}{imp && <Impostazioni chiudi={() => { si(false); if (location.hash === '#impostazioni') history.replaceState(null, '', location.pathname); }} {...(r.imp ? { inizio: 'avvisi' as const } : {})} />}<Brindisi /></>;
}
async function inizio() {
  // Testo di sistema molto grande: oltre 28 px la pagina non starebbe più nello schermo di un telefono.
  const r = document.documentElement, px = parseFloat(getComputedStyle(r).fontSize); if (px > 28) r.style.fontSize = '28px';
  if (__ANTEPRIMA__) await preparaAnteprima(); else await avvia();
  render(<App />, document.getElementById('app')!);
  if (__ANTEPRIMA__) return;
  if ('serviceWorker' in navigator) { void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => undefined); navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.pagina) location.hash = e.data.pagina; }); }
  void navigator.storage?.persist?.();
  const giro = async () => { ricalcola(); if (S.avviato || S.imp.luogo.confermato) await aggiornaMeteo(); await sincronizza(); await rinnova(); };
  void giro(); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void giro(); else void subito(true); }); addEventListener('online', () => void giro()); addEventListener('offline', () => ricalcola());
  setInterval(() => { if (document.visibilityState === 'visible') ricalcola(); }, 60000); setInterval(() => { if (document.visibilityState === 'visible') void giro(); }, 15 * 60000);
}
void inizio();
