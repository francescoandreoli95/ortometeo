import type { TipoSensore } from './tipi.ts';
/** Unità accettate per ogni tipo di sensore e conversione verso l'unità interna. */
export const UNITA: Record<TipoSensore, { interna: string; nome: string; conv: Record<string, (v: number) => number> }> = {
  pluviometro: { interna: 'mm', nome: 'Pluviometro', conv: { mm: (v) => v, 'mm/h': (v) => v, in: (v) => v * 25.4, 'in/h': (v) => v * 25.4, cm: (v) => v * 10 } },
  termoigrometro: { interna: '°C', nome: 'Termoigrometro schermato', conv: { '°C': (v) => v, C: (v) => v, '°F': (v) => ((v - 32) * 5) / 9, F: (v) => ((v - 32) * 5) / 9 } },
  temp_colture: { interna: '°C', nome: 'Temperatura vicino alle colture', conv: { '°C': (v) => v, C: (v) => v, '°F': (v) => ((v - 32) * 5) / 9, F: (v) => ((v - 32) * 5) / 9 } },
  temp_terreno: { interna: '°C', nome: 'Temperatura del terreno', conv: { '°C': (v) => v, C: (v) => v, '°F': (v) => ((v - 32) * 5) / 9, F: (v) => ((v - 32) * 5) / 9 } },
  umidita_terreno: { interna: '%', nome: 'Umidità del terreno', conv: { '%': (v) => v } },
  vento: { interna: 'km/h', nome: 'Vento', conv: { 'km/h': (v) => v, 'm/s': (v) => v * 3.6, mph: (v) => v * 1.609344, kn: (v) => v * 1.852 } },
  luce: { interna: 'lx', nome: 'Luce', conv: { lx: (v) => v, klx: (v) => v * 1000, 'W/m²': (v) => v, 'W/m2': (v) => v } },
  bagnatura: { interna: '%', nome: 'Bagnatura fogliare', conv: { '%': (v) => v } },
};
export function converti(tipo: TipoSensore, v: number, unita: string | undefined): number | null {
  const u = UNITA[tipo]; if (!unita) return v; const f = u.conv[unita]; return f ? Math.round(f(v) * 1000) / 1000 : null;
}
