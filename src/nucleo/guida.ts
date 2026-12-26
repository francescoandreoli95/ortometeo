// Guida botanica senza IA: caratteri osservabili, risposte dell'utente, confronto con il catalogo.
import { CATALOGO, type Caratteri, type Specie } from './catalogo.ts';
export interface Domanda { id: keyof Caratteri; testo: string; aiuto: string; opzioni: [string, string][] }
export const DOMANDE: Domanda[] = [
  { id: 'portamento', testo: 'Che forma ha la pianta?', aiuto: 'Guarda il fusto alla base: è legnoso o tenero?', opzioni: [['erbacea', 'Fusto verde e tenero'], ['cespuglio', 'Cespuglio con rami legnosi'], ['albero', 'Alberello con tronco'], ['rampicante', 'Si arrampica'], ['strisciante', 'Striscia a terra']] },
  { id: 'foglia', testo: 'Com’è una foglia?', aiuto: 'Prendi una foglia adulta e sana.', opzioni: [['intera', 'Unica, ovale o allungata'], ['aghiforme', 'Stretta, come un ago'], ['composta', 'Divisa in 5 o più foglioline'], ['trifogliata', 'Divisa in 3 foglioline'], ['lobata', 'Con rientranze profonde'], ['cuoriforme', 'Larga, tonda o a cuore'], ['tubolare', 'Cava, come un tubo'], ['nastriforme', 'Lunga e piatta, come un nastro'], ['cespo', 'Foglie raccolte in un cespo']] },
  { id: 'margine', testo: 'Com’è il bordo della foglia?', aiuto: 'Passa il dito lungo il bordo.', opzioni: [['liscio', 'Liscio'], ['dentato', 'Dentellato'], ['ondulato', 'Ondulato']] },
  { id: 'odore', testo: 'Che odore lascia sulle dita?', aiuto: 'Strofina piano una foglia. Non assaggiarla.', opzioni: [['nessuno', 'Quasi nessuno'], ['balsamico', 'Aromatico, balsamico'], ['aglio_cipolla', 'Aglio o cipolla'], ['basilico', 'Dolce, da basilico'], ['agrumi', 'Agrumi'], ['pomodoro', 'Verde e intenso, da orto'], ['pungente', 'Pungente']] },
  { id: 'disposizione', testo: 'Come sono messe le foglie?', aiuto: 'Osserva due foglie vicine sul fusto.', opzioni: [['alterne', 'Una alla volta, alternate'], ['opposte', 'A coppie, una di fronte all’altra'], ['basali', 'Tutte alla base']] },
  { id: 'fiore', testo: 'Di che colore è il fiore?', aiuto: 'Se non c’è, scegli «Senza fiori».', opzioni: [['bianco', 'Bianco'], ['giallo', 'Giallo'], ['rosa_viola', 'Rosa o viola'], ['azzurro', 'Azzurro'], ['rosso', 'Rosso'], ['nessuno', 'Senza fiori']] },
  { id: 'spine', testo: 'Ha spine o peli rigidi?', aiuto: 'Attenzione alle mani.', opzioni: [['no', 'No'], ['si', 'Sì']] },
  { id: 'frutto', testo: 'Vedi un frutto?', aiuto: 'Anche piccolo o acerbo.', opzioni: [['nessuno', 'Nessun frutto'], ['bacca_rossa', 'Bacca tonda, rossa o verde'], ['peperone', 'Peperone'], ['melanzana', 'Melanzana'], ['zucchina', 'Zucchina'], ['cetriolo', 'Cetriolo'], ['baccello', 'Baccello'], ['fragola', 'Fragola'], ['agrume', 'Agrume'], ['oliva', 'Oliva'], ['cinorrodo', 'Bacca di rosa']] },
];
const VOCI: Record<keyof Caratteri, string> = { portamento: 'forma della pianta', foglia: 'tipo di foglia', margine: 'bordo della foglia', odore: 'odore', disposizione: 'posizione delle foglie', fiore: 'colore del fiore', spine: 'spine', frutto: 'frutto' };
export type Risposte = Partial<Record<keyof Caratteri, string>>;
export interface Candidato { specie: Specie; concordi: number; contrari: string[]; risposte: number }
export function candidati(r: Risposte): { elenco: Candidato[]; incerta: boolean; motivo: string } {
  const date = Object.entries(r).filter(([, v]) => v) as [keyof Caratteri, string][];
  const tutti = CATALOGO.map((s) => {
    let concordi = 0, neutre = 0; const contrari: string[] = [];
    for (const [k, v] of date) {
      if (s.caratteri[k].includes(v)) concordi++;
      else if ((k === 'fiore' || k === 'frutto') && v === 'nessuno') neutre++; // fuori stagione: non è una prova contraria
      else contrari.push(VOCI[k]);
    }
    return { specie: s, concordi, contrari, risposte: date.length - neutre };
  }).sort((a, b) => a.contrari.length - b.contrari.length || b.concordi - a.concordi);
  const primi = tutti.filter((c) => c.contrari.length <= 1 && c.concordi > 0).slice(0, 3), migliore = primi[0];
  if (date.length < 3) return { elenco: primi, incerta: true, motivo: 'Rispondi ad almeno tre domande per restringere la scelta.' };
  if (!migliore || migliore.contrari.length > 0) return { elenco: primi, incerta: true, motivo: 'Nessuna pianta del catalogo corrisponde a tutte le risposte. Può essere una specie non presente: scegli «Specie sconosciuta».' };
  const pari = primi.filter((c) => c.contrari.length === 0 && c.concordi === migliore.concordi).length;
  return { elenco: primi, incerta: pari > 1, motivo: pari > 1 ? `${pari} piante corrispondono allo stesso modo: rispondi ad altre domande o confronta le foto.` : 'Una sola pianta del catalogo corrisponde a tutte le risposte. Confermala solo se la riconosci.' };
}
