import { dataISO, MESI } from './tempo.ts';
export interface ClimaTemp { sensore: string; stazione: string; nome: string; lat: number; lon: number; quota: number | null; copertura: string; serie: string; giorni: number[]; minime: number[][]; massime: number[][]; percGelo0: number[]; percSotto2: number[]; percOltre35: number[]; ultimaGelata0: number[]; ultimaSotto2: number[]; primaGelata0: number[]; sequenzaOltre35: number[]; ultimeGelateAnni: number[][] }
export interface ClimaPioggia { sensore: string; stazione: string; nome: string; lat: number; lon: number; quota: number | null; copertura: string; serie: string; giorni: number[]; cumulata: number[][]; percGiorniPiovosi: number[]; massimaGiornaliera: number[]; giorniAsciuttiEstate: number[] }
export interface Clima { generato: string; fonte: string; collegamento: { temperatura: string; pioggia: string }; periodo: number[]; ultimoDato: string; note: string; temperatura: ClimaTemp[]; pioggia: ClimaPioggia[] }
export function decade(ms: number): number { const [, m, g] = dataISO(ms).split('-').map(Number); return (m! - 1) * 3 + Math.min(2, Math.floor((g! - 1) / 10)); }
export function nomeDecade(i: number): string { return `${['1–10', '11–20', '21–fine'][i % 3]} ${MESI[Math.floor(i / 3)]}`; }
/** Giorno dell'anno (senza 29 febbraio) in forma «6 aprile». */
export function giornoAnno(n: number): string { const d = new Date(Date.UTC(2025, 0, Math.round(n))); return `${d.getUTCDate()} ${MESI[d.getUTCMonth()]}`; }
