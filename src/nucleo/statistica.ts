// Statistica classica, robusta agli estremi. Nessun modello appreso.
export function numeri(a: readonly (number | null | undefined)[]): number[] {
  const r: number[] = [];
  for (const v of a) if (typeof v === 'number' && Number.isFinite(v)) r.push(v);
  return r;
}
export function quantile(a: readonly number[], p: number): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * p, b = Math.floor(i);
  return s[b]! + (s[Math.min(b + 1, s.length - 1)]! - s[b]!) * (i - b);
}
export const mediana = (a: readonly number[]) => quantile(a, 0.5);
export const media = (a: readonly number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const somma = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);
export const minimo = (a: readonly number[]) => (a.length ? Math.min(...a) : null);
export const massimo = (a: readonly number[]) => (a.length ? Math.max(...a) : null);
export const arrotonda = (v: number, d = 1) => { const k = 10 ** d; return Math.round(v * k) / k; };
