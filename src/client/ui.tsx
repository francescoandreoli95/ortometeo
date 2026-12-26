import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { Icona, type NomeIcona } from './icone.tsx';

export function Foglio({ titolo, chiudi, children, indietro }: { titolo: string; chiudi: () => void; children: ComponentChildren; indietro?: () => void }) {
  const r = useRef<HTMLDialogElement>(null), id = useId(), c = useRef(chiudi); c.current = chiudi;
  useEffect(() => { const d = r.current!; d.showModal(); document.documentElement.style.overflow = 'hidden'; return () => { if (d.open) d.close(); if (!document.querySelector('dialog[open]')) document.documentElement.style.overflow = ''; }; }, []);
  return <dialog ref={r} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); c.current(); }} onClick={(e) => { if (e.target === r.current) c.current(); }}>
    <div class="cima">{indietro && <button class="tondo" onClick={indietro} aria-label="Indietro"><Icona n="sinistra" /></button>}<h2 id={id}>{titolo}</h2><button class="tondo chiudi" onClick={chiudi} aria-label="Chiudi"><Icona n="chiudi" d={18} /></button></div>
    <div class="dentro">{children}</div>
  </dialog>;
}
export function Campo({ et, aiuto, children, id }: { et: string; aiuto?: string; children: ComponentChildren; id?: string }) { return <div class="campo">{id ? <label for={id}>{et}</label> : <span class="et">{et}</span>}{children}{aiuto && <small>{aiuto}</small>}</div>; }
export function Testo({ et, v, su, tipo = 'text', aiuto, segna, area, modo }: { et: string; v: string; su: (v: string) => void; tipo?: string; aiuto?: string; segna?: string; area?: boolean; modo?: any }) {
  const id = useId(); return <Campo et={et} id={id} {...(aiuto ? { aiuto } : {})}>{area ? <textarea id={id} value={v} onInput={(e) => su(e.currentTarget.value)} placeholder={segna} /> : <input id={id} type={tipo as any} value={v} inputMode={modo} onInput={(e) => su(e.currentTarget.value)} placeholder={segna} autocomplete="off" />}</Campo>;
}
/** Numero facoltativo: vuoto resta vuoto, non diventa zero. Accetta la virgola. */
export function Numero({ et, v, su, unita, aiuto, min }: { et: string; v: number | null | undefined; su: (v: number | null) => void; unita?: string; aiuto?: string; min?: number }) {
  const id = useId(), [t, m] = useState(v == null ? '' : String(v).replace('.', ',')); useEffect(() => { const x = t.trim() ? Number(t.replace(',', '.').replace('−', '-')) : null; if ((x ?? null) !== (v ?? null)) m(v == null ? '' : String(v).replace('.', ',')); }, [v]);
  return <Campo et={unita ? `${et} (${unita})` : et} id={id} {...(aiuto ? { aiuto } : {})}><input id={id} type="text" inputMode={min != null && min >= 0 ? 'decimal' : 'text'} value={t} onInput={(e) => { const s = e.currentTarget.value; m(s); const n = s.trim() ? Number(s.replace(',', '.').replace('−', '-')) : null; if (n === null || (Number.isFinite(n) && (min == null || n >= min))) su(n); }} /></Campo>;
}
export function Scelta<T extends string>({ et, v, su, opz, aiuto }: { et: string; v: T; su: (v: T) => void; opz: readonly (readonly [T, string])[]; aiuto?: string }) {
  const id = useId(); return <div class="campo"><span class="et" id={id}>{et}</span><div class="opz" role="radiogroup" aria-labelledby={id}>{opz.map(([k, n]) => <button type="button" role="radio" aria-checked={v === k} class="chip" onClick={() => su(k)}>{v === k && <Icona n="ok" d={17} />}{n}</button>)}</div>{aiuto && <small>{aiuto}</small>}</div>;
}
/** Comando a segmenti: poche viste alternative della stessa pagina. */
export function Segmenti<T extends string>({ et, v, su, opz }: { et: string; v: T; su: (v: T) => void; opz: readonly (readonly [T, string])[] }) { return <div class="segmenti" role="tablist" aria-label={et}>{opz.map(([k, n]) => <button role="tab" aria-selected={v === k} onClick={() => su(k)}>{n}</button>)}</div>; }
export const SINO = [['si', 'Sì'], ['no', 'No'], ['ns', 'Non lo so']] as const;
export function Menu<T extends string>({ et, v, su, opz, aiuto }: { et: string; v: T; su: (v: T) => void; opz: readonly (readonly [T, string])[]; aiuto?: string }) { const id = useId(); return <Campo et={et} id={id} {...(aiuto ? { aiuto } : {})}><select id={id} value={v} onChange={(e) => su(e.currentTarget.value as T)}>{opz.map(([k, n]) => <option value={k}>{n}</option>)}</select></Campo>; }
/** Ora in formato 24 ore anche se il telefono è impostato su AM/PM. */
export function Ora({ et, v, su }: { et: string; v: string; su: (v: string) => void }) { const o = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`); return <Menu et={et} v={v} su={su} opz={[...new Set([...o, v])].sort().map((x) => [x, x] as const)} />; }
export function Interruttore({ et, v, su, aiuto, spento }: { et: string; v: boolean; su: (v: boolean) => void; aiuto?: string; spento?: boolean }) { return <label class="int"><span><b>{et}</b>{aiuto && <span class="piccolo tenue" style="display:block">{aiuto}</span>}</span><input type="checkbox" role="switch" checked={v} disabled={spento} onChange={(e) => su(e.currentTarget.checked)} /><span class="lev" aria-hidden="true" /></label>; }
export function Passi({ et, v, su, min = 1, max = 999 }: { et: string; v: number; su: (n: number) => void; min?: number; max?: number }) { const id = useId(); return <Campo et={et} id={id}><div class="passi"><button type="button" aria-label="Uno in meno" onClick={() => su(Math.max(min, v - 1))}><Icona n="meno" /></button><input id={id} inputMode="numeric" value={v} onInput={(e) => { const n = parseInt(e.currentTarget.value, 10); if (n >= min && n <= max) su(n); }} /><button type="button" aria-label="Uno in più" onClick={() => su(Math.min(max, v + 1))}><Icona n="piu" /></button></div></Campo>; }
export function Nota({ tipo = '', ico = 'info', titolo, children }: { tipo?: '' | 'ambra' | 'rossa'; ico?: NomeIcona; titolo?: string; children?: ComponentChildren }) { return <div class={`nota ${tipo}`} role={tipo === 'rossa' ? 'alert' : undefined}><Icona n={ico} /><div>{titolo && <b>{titolo}</b>}{children}</div></div>; }
export function RigaLink({ ico, disegno, titolo, sotto, su, destra }: { ico?: NomeIcona; disegno?: ComponentChildren; titolo: string; sotto?: ComponentChildren; su: () => void; destra?: ComponentChildren }) { return <button class="riga-l" onClick={su}>{disegno ?? (ico && <Icona n={ico} />)}<div><b>{titolo}</b>{sotto && <div class="piccolo tenue">{sotto}</div>}</div>{destra && <span class="destra piccolo">{destra}</span>}<Icona n="destra" d={20} /></button>; }

let mostra: ((t: string, a?: { et: string; f: () => void }) => void) | null = null;
export const brindisi = (t: string, a?: { et: string; f: () => void }) => mostra?.(t, a);
export function Brindisi() {
  const [m, s] = useState<{ t: string; a?: { et: string; f: () => void }; n: number } | null>(null); mostra = (t, a) => s({ t, ...(a ? { a } : {}), n: Date.now() });
  useEffect(() => { if (!m) return; const x = setTimeout(() => s(null), m.a ? 8000 : 4500); return () => clearTimeout(x); }, [m?.n]);
  return <div aria-live="polite">{m && <div class="brindisi"><span>{m.t}</span>{m.a && <button onClick={() => { m.a!.f(); s(null); }}>{m.a.et}</button>}</div>}</div>;
}
/** Conferma dentro l'app: serve per le azioni che non si possono annullare. */
export function Conferma({ titolo, testo, si, fai, chiudi }: { titolo: string; testo: string; si: string; fai: () => void; chiudi: () => void }) { return <Foglio titolo={titolo} chiudi={chiudi}><p>{testo}</p><div class="due"><button class="b" onClick={chiudi}>Annulla</button><button class="b rosso" onClick={() => { fai(); chiudi(); }}>{si}</button></div></Foglio>; }
export async function salvaFile(nome: string, dati: Blob) { if (__ANTEPRIMA__) return brindisi('Nell’anteprima non si salvano file: funziona nell’app installata.');
  const f = new File([dati], nome, { type: dati.type });
  if (/iP(hone|ad|od)|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: nome }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
  const u = URL.createObjectURL(dati), a = document.createElement('a'); a.href = u; a.download = nome; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 20000);
}
export { Icona, type NomeIcona };
