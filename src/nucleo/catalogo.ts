import type { Fase, FonteRegola, Gruppo, Suolo } from './tipi.ts';

export const VERIFICA_FONTI = '26/12/2026';
export const FONTI: Record<string, FonteRegola & { cosa: string }> = {
  fao_gelo: { nome: 'FAO, Frost protection vol. 1, cap. 4', url: 'https://www.fao.org/4/y7223e/y7223e0a.htm', cosa: 'Temperature critiche per ortaggi, piccoli frutti e agrumi (tabelle 4.4, 4.5, 4.9, 4.10)' },
  fao_rugiada: { nome: 'FAO, Frost protection vol. 1, cap. 3', url: 'https://www.fao.org/4/y7223e/y7223e09.htm', cosa: 'Con aria secca il danno è possibile anche con aria sopra 0 °C' },
  fao_teli: { nome: 'FAO, Frost protection vol. 1, cap. 6', url: 'https://www.fao.org/4/y7223e/y7223e0c.htm', cosa: 'I teli appoggiati proteggono fino a circa −2 °C, i tunnel forati per circa 1 °C' },
  fao_kc: { nome: 'FAO-56, cap. 6 (coefficienti Kc)', url: 'https://www.fao.org/4/X0490E/x0490e0b.htm', cosa: 'Coefficienti colturali, tabella 12' },
  fao_acqua: { nome: 'FAO-56, cap. 8 (riserva del suolo)', url: 'https://www.fao.org/4/X0490E/x0490e0e.htm', cosa: 'Profondità delle radici e quota di acqua facilmente utilizzabile, tabella 22' },
  fao_suoli: { nome: 'FAO-56, cap. 7 (tipi di suolo)', url: 'https://www.fao.org/4/X0490E/x0490e0c.htm', cosa: 'Acqua trattenuta dai diversi suoli, tabella 19' },
  rhs_classi: { nome: 'RHS, classi di rusticità', url: 'https://www.rhs.org.uk/plants/trials-awards/award-of-garden-merit/rhs-hardiness-rating', cosa: 'Intervalli di temperatura minima da H1c a H7' },
  rhs_teli: { nome: 'RHS, teli e coperture', url: 'https://www.rhs.org.uk/prevention-protection/fleece-and-crop-covers', cosa: 'Pesi dei teli, limiti di notte, aerazione' },
  rhs_vasi: { nome: 'RHS, cura dei vasi', url: 'https://www.rhs.org.uk/container-gardening/maintenance', cosa: 'Controllo quotidiano dell’umidità, protezione dei vasi dal gelo' },
  umn_caldo: { nome: 'University of Minnesota Extension', url: 'https://extension.umn.edu/garden-and-home/yard-and-garden/gardening-in-minnesota/yard-and-garden-problems/how-excessive-heat-affects-the-vegetable-garden', cosa: 'Effetti del caldo prolungato su pomodoro e altri ortaggi' },
  umn_ondata: { nome: 'University of Minnesota Extension, ondate di caldo', url: 'https://extension.umn.edu/yard-and-garden-news/heatwave-makes-vegetables-misbehave', cosa: 'Fagiolini: perdita dei fiori oltre 35 °C, soprattutto con terreno asciutto' },
  sdsu_caldo: { nome: 'South Dakota State University Extension', url: 'https://extension.sdstate.edu/heat-causes-problems-garden-produce', cosa: 'Pomodoro: caduta dei fiori oltre 32 °C di giorno e 21 °C di notte' },
  purdue_caldo: { nome: 'Purdue Extension', url: 'https://www.purdue.edu/hla/sites/yardandgarden/hot-weather-tough-on-plants-and-gardeners/', cosa: 'Caduta dei fiori oltre 32 °C; lattuga che monta a seme' },
  osu_caldo: { nome: 'Oregon State University Extension EM 9556', url: 'https://extension.oregonstate.edu/gardening/flowers-shrubs-trees/heatwave-garden-how-identify-prevent-heat-stress-plants', cosa: 'Stress da caldo oltre 32 °C prolungati, segni evidenti oltre 40 °C; vasi da portare all’ombra' },
  app: { nome: 'Criterio prudenziale dell’app', cosa: 'Valore scelto dall’app, non da una fonte agronomica. Si può modificare.' },
};

/** Classi RHS: intervallo in °C della minima invernale sopportata. */
export const CLASSI: Record<string, [number, number]> = { H1c: [5, 10], H2: [1, 5], H3: [-5, 1], H4: [-10, -5], H5: [-15, -10], H6: [-20, -15], H7: [-30, -20] };
const PRECEDENTE: Record<string, string> = { H7: 'H6', H6: 'H5', H5: 'H4', H4: 'H3', H3: 'H2', H2: 'H1c', H1c: 'H1c' };
const centro = (c: string) => (CLASSI[c]![0] + CLASSI[c]![1]) / 2;

export type Categoria = 'ortaggi' | 'fiori' | 'aromatiche' | 'fruttiferi' | 'ornamentali';
export const CATEGORIE: Record<Categoria, string> = { ortaggi: 'Ortaggi', fiori: 'Fiori', aromatiche: 'Aromatiche', fruttiferi: 'Fruttiferi', ornamentali: 'Ornamentali' };
export const FASI: Record<Fase, string> = { semenzaio: 'Semina o piantina', trapianto: 'Appena trapiantata', crescita: 'In crescita', germogli: 'Con nuovi germogli', fioritura: 'In fiore', frutti: 'Con frutti', adulta: 'Adulta', riposo: 'In riposo' };

export interface Soglia { v: number; fonte: string; nota: string }
export interface Caratteri { portamento: string[]; foglia: string[]; margine: string[]; odore: string[]; disposizione: string[]; fiore: string[]; spine: string[]; frutto: string[] }
export interface Specie {
  id: string; nome: string; plurale: string; genere: 'm' | 'f'; scientifico: string; categoria: Categoria;
  rhs: string; rhsUrl: string;
  /** Temperatura critica da tabella FAO. Se manca si usa la classe RHS. */
  gelo?: Soglia; geloFasi?: Partial<Record<Fase, Soglia>>;
  caldo: { giorno: number; notte?: number; fonte: string; nota: string };
  luce: string; acqua: string; drenaggio: string; vento: string; vulnerabile: string; protezioni: string[]; limiti: string;
  kc?: { ini: number; med: number; fin: number; radici: number; p: number };
  caratteri: Caratteri;
}
const rhs = (p: string) => `https://www.rhs.org.uk/plants/${p}/details`;
const tenera = (nota: string): Soglia => ({ v: 0, fonte: 'app', nota });
const GEN = { giorno: 32, fonte: 'osu_caldo', nota: 'Crescita rallentata con molti giorni oltre 32 °C.' };
const MED = { giorno: 40, fonte: 'osu_caldo', nota: 'Resiste alla siccità: attenzione solo con caldo estremo o in vaso.' };
const SVUOTA = 'Teme il ristagno: serve un terreno che sgrondi bene.';

export const CATALOGO: Specie[] = [
  { id: 'cipolla', nome: 'cipolla', plurale: 'cipolle', genere: 'f', scientifico: 'Allium cepa', categoria: 'ortaggi', rhs: 'H3', rhsUrl: rhs('184519/allium-cepa-cepa-group-stuttgarter'),
    caldo: GEN, luce: 'Pieno sole', acqua: 'Regolare in crescita, da ridurre quando il bulbo matura', drenaggio: SVUOTA, vento: 'Poco sensibile', vulnerabile: 'Piantine appena trapiantate e bulbi raccolti (congelano a circa −0,8 °C)', protezioni: ['Telo traspirante sulle piantine'], limiti: 'La classe RHS vale per clima britannico e varietà campione.',
    kc: { ini: 0.7, med: 1.05, fin: 0.75, radici: 0.3, p: 0.3 }, caratteri: { portamento: ['erbacea'], foglia: ['tubolare'], margine: ['liscio'], odore: ['aglio_cipolla'], disposizione: ['basali'], fiore: ['bianco'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'aglio', nome: 'aglio', plurale: 'agli', genere: 'm', scientifico: 'Allium sativum', categoria: 'ortaggi', rhs: 'H4', rhsUrl: rhs('522569/allium-sativum-var-sativum-solent-wight'),
    caldo: GEN, luce: 'Pieno sole', acqua: 'Scarsa, sospendere vicino alla raccolta', drenaggio: SVUOTA, vento: 'Poco sensibile', vulnerabile: 'Bulbi raccolti (congelano a circa −2 °C)', protezioni: ['Di solito nessuna in piena terra'], limiti: 'La classe RHS vale per clima britannico e varietà campione.',
    kc: { ini: 0.7, med: 1.0, fin: 0.7, radici: 0.3, p: 0.3 }, caratteri: { portamento: ['erbacea'], foglia: ['nastriforme'], margine: ['liscio'], odore: ['aglio_cipolla'], disposizione: ['basali', 'alterne'], fiore: ['bianco', 'rosa_viola', 'nessuno'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'pomodoro', nome: 'pomodoro', plurale: 'pomodori', genere: 'm', scientifico: 'Solanum lycopersicum', categoria: 'ortaggi', rhs: 'H1c', rhsUrl: rhs('293972/solanum-lycopersicum-shirley'),
    gelo: { v: 0, fonte: 'fao_gelo', nota: 'Danni fra 0 e −1 °C in ogni fase' }, caldo: { giorno: 32, notte: 21, fonte: 'sdsu_caldo', nota: 'Oltre 32 °C di giorno e 21 °C di notte i fiori tendono a cadere.' },
    luce: 'Pieno sole', acqua: 'Costante: gli sbalzi rovinano i frutti', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Steli e tutori da legare con vento forte', vulnerabile: 'Trapianti, fiori e frutti esposti al sole', protezioni: ['Telo traspirante di notte', 'Rete ombreggiante nelle ondate di caldo'], limiti: 'Le varietà differiscono nella tolleranza al caldo.',
    kc: { ini: 0.6, med: 1.15, fin: 0.8, radici: 0.7, p: 0.4 }, caratteri: { portamento: ['erbacea', 'rampicante'], foglia: ['composta'], margine: ['dentato'], odore: ['pomodoro'], disposizione: ['alterne'], fiore: ['giallo'], spine: ['no'], frutto: ['bacca_rossa'] } },
  { id: 'peperone', nome: 'peperone', plurale: 'peperoni', genere: 'm', scientifico: 'Capsicum annuum', categoria: 'ortaggi', rhs: 'H1c', rhsUrl: rhs('241707/capsicum-annuum-var-annuum-grossum-group-redskin'),
    gelo: { v: -0.7, fonte: 'fao_gelo', nota: 'Temperatura di congelamento dei tessuti del frutto' }, caldo: { giorno: 32, fonte: 'purdue_caldo', nota: 'Oltre 32 °C può perdere i fiori.' },
    luce: 'Pieno sole', acqua: 'Costante', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Rami fragili quando è carico', vulnerabile: 'Trapianti e fiori', protezioni: ['Telo traspirante di notte', 'Rete ombreggiante'], limiti: 'Soglia riferita al frutto: le foglie dei trapianti possono soffrire prima.',
    kc: { ini: 0.6, med: 1.05, fin: 0.9, radici: 0.5, p: 0.3 }, caratteri: { portamento: ['erbacea'], foglia: ['intera'], margine: ['liscio'], odore: ['nessuno'], disposizione: ['alterne'], fiore: ['bianco'], spine: ['no'], frutto: ['peperone'] } },
  { id: 'melanzana', nome: 'melanzana', plurale: 'melanzane', genere: 'f', scientifico: 'Solanum melongena', categoria: 'ortaggi', rhs: 'H1c', rhsUrl: rhs('105486/solanum-melongena'),
    gelo: { v: -0.8, fonte: 'fao_gelo', nota: 'Temperatura di congelamento dei tessuti del frutto' }, caldo: GEN,
    luce: 'Pieno sole', acqua: 'Abbondante e regolare', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Da legare al tutore', vulnerabile: 'Trapianti', protezioni: ['Telo traspirante di notte'], limiti: 'Soglia riferita al frutto: le foglie dei trapianti possono soffrire prima.',
    kc: { ini: 0.6, med: 1.05, fin: 0.9, radici: 0.7, p: 0.45 }, caratteri: { portamento: ['erbacea'], foglia: ['intera', 'lobata'], margine: ['liscio', 'ondulato'], odore: ['nessuno'], disposizione: ['alterne'], fiore: ['rosa_viola'], spine: ['no', 'si'], frutto: ['melanzana'] } },
  { id: 'zucchina', nome: 'zucchina', plurale: 'zucchine', genere: 'f', scientifico: 'Cucurbita pepo', categoria: 'ortaggi', rhs: 'H2', rhsUrl: rhs('388706/cucurbita-pepo-syros'),
    gelo: { v: -0.5, fonte: 'fao_gelo', nota: 'Temperatura di congelamento dei tessuti del frutto' }, caldo: { giorno: 32, fonte: 'purdue_caldo', nota: 'Oltre 32 °C può perdere i fiori.' },
    luce: 'Pieno sole', acqua: 'Abbondante, senza bagnare le foglie', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Foglie grandi, si strappano', vulnerabile: 'Trapianti e fiori. Il telo va aperto in fioritura per gli impollinatori', protezioni: ['Telo traspirante fino alla fioritura'], limiti: 'Soglia riferita al frutto.',
    kc: { ini: 0.5, med: 0.95, fin: 0.75, radici: 0.6, p: 0.5 }, caratteri: { portamento: ['erbacea', 'strisciante'], foglia: ['cuoriforme', 'lobata'], margine: ['dentato'], odore: ['nessuno'], disposizione: ['alterne'], fiore: ['giallo'], spine: ['si', 'no'], frutto: ['zucchina'] } },
  { id: 'cetriolo', nome: 'cetriolo', plurale: 'cetrioli', genere: 'm', scientifico: 'Cucumis sativus', categoria: 'ortaggi', rhs: 'H1c', rhsUrl: rhs('119342/cucumis-sativus-marketmore'),
    gelo: { v: -0.5, fonte: 'fao_gelo', nota: 'Danni fra −0,5 e −1 °C' }, caldo: { giorno: 32, fonte: 'purdue_caldo', nota: 'Oltre 32 °C può perdere i fiori.' },
    luce: 'Pieno sole', acqua: 'Abbondante e costante', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Sensibile: i tralci si spezzano', vulnerabile: 'Trapianti e fiori', protezioni: ['Telo traspirante fino alla fioritura'], limiti: 'Soglia riferita a germinazione e frutto.',
    kc: { ini: 0.6, med: 1.0, fin: 0.75, radici: 0.7, p: 0.5 }, caratteri: { portamento: ['rampicante', 'strisciante'], foglia: ['cuoriforme', 'lobata'], margine: ['dentato'], odore: ['nessuno'], disposizione: ['alterne'], fiore: ['giallo'], spine: ['no', 'si'], frutto: ['cetriolo'] } },
  { id: 'lattuga', nome: 'lattuga', plurale: 'lattughe', genere: 'f', scientifico: 'Lactuca sativa', categoria: 'ortaggi', rhs: 'H2', rhsUrl: rhs('112416/lactuca-sativa-little-gem'),
    gelo: { v: -0.2, fonte: 'fao_gelo', nota: 'Temperatura di congelamento delle foglie raccolte' }, caldo: { giorno: 32, fonte: 'purdue_caldo', nota: 'Con il caldo monta a seme e diventa amara. Il valore di 32 °C è quello generale di stress.' },
    luce: 'Sole, mezz’ombra in estate', acqua: 'Poca e spesso', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Poco sensibile', vulnerabile: 'Trapianti al sole pieno e cespi pronti in caso di gelo', protezioni: ['Telo traspirante', 'Rete ombreggiante ventilata'], limiti: 'Le piante induritesi al freddo e le varietà invernali possono reggere di più.',
    kc: { ini: 0.7, med: 1.0, fin: 0.95, radici: 0.3, p: 0.3 }, caratteri: { portamento: ['erbacea'], foglia: ['cespo', 'intera'], margine: ['liscio', 'ondulato'], odore: ['nessuno'], disposizione: ['basali'], fiore: ['giallo', 'nessuno'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'cavolo', nome: 'cavolo', plurale: 'cavoli', genere: 'm', scientifico: 'Brassica oleracea', categoria: 'ortaggi', rhs: 'H5', rhsUrl: rhs('139298/brassica-oleracea-capitata-group-tundra'),
    gelo: { v: -6, fonte: 'fao_gelo', nota: 'Pianta formata: danni fra −6 e −9 °C' }, geloFasi: { semenzaio: { v: -5, fonte: 'fao_gelo', nota: 'Germinazione: danni fra −5 e −7 °C' }, trapianto: { v: -5, fonte: 'fao_gelo', nota: 'Valore delle piantine' }, fioritura: { v: -2, fonte: 'fao_gelo', nota: 'Fioritura: danni fra −2 e −3 °C' } }, caldo: GEN,
    luce: 'Sole', acqua: 'Regolare', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Rincalzare le piante alte', vulnerabile: 'Trapianti estivi con il caldo', protezioni: ['Rete ombreggiante sui trapianti estivi'], limiti: 'Cavolfiori e broccoli sono più delicati dei cavoli cappuccio.',
    kc: { ini: 0.7, med: 1.05, fin: 0.95, radici: 0.5, p: 0.45 }, caratteri: { portamento: ['erbacea'], foglia: ['cespo', 'intera', 'lobata'], margine: ['ondulato', 'liscio'], odore: ['nessuno', 'pungente'], disposizione: ['alterne', 'basali'], fiore: ['giallo', 'nessuno'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'fagiolino', nome: 'fagiolino', plurale: 'fagiolini', genere: 'm', scientifico: 'Phaseolus vulgaris', categoria: 'ortaggi', rhs: 'H2', rhsUrl: rhs('112383/phaseolus-vulgaris-sprite'),
    gelo: { v: -0.7, fonte: 'fao_gelo', nota: 'Temperatura di congelamento dei baccelli' }, caldo: { giorno: 35, fonte: 'umn_ondata', nota: 'Oltre 35 °C può perdere i fiori, soprattutto con terreno asciutto.' },
    luce: 'Pieno sole', acqua: 'Regolare in fioritura', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Rampicanti da legare ai sostegni', vulnerabile: 'Piantine e fiori', protezioni: ['Telo traspirante sulle semine precoci'], limiti: 'Soglia riferita al baccello.',
    kc: { ini: 0.5, med: 1.05, fin: 0.9, radici: 0.5, p: 0.45 }, caratteri: { portamento: ['erbacea', 'rampicante'], foglia: ['trifogliata', 'composta'], margine: ['liscio'], odore: ['nessuno'], disposizione: ['alterne'], fiore: ['bianco', 'rosa_viola'], spine: ['no'], frutto: ['baccello'] } },
  { id: 'fragola', nome: 'fragola', plurale: 'fragole', genere: 'f', scientifico: 'Fragaria × ananassa', categoria: 'fruttiferi', rhs: 'H6', rhsUrl: rhs('69875/fragaria-%C3%97-ananassa-cambridge-favourite-f'),
    geloFasi: { germogli: { v: -5.6, fonte: 'fao_gelo', nota: 'Bottone chiuso: −5,6 °C; con petali bianchi −2,2 °C' }, fioritura: { v: -0.6, fonte: 'fao_gelo', nota: 'Piena fioritura' }, frutti: { v: -2.2, fonte: 'fao_gelo', nota: 'Frutto immaturo' } }, caldo: GEN,
    luce: 'Pieno sole', acqua: 'Regolare, radici superficiali', drenaggio: 'Terreno fresco ma ben drenato', vento: 'Poco sensibile', vulnerabile: 'Fiori aperti in primavera', protezioni: ['Telo traspirante di notte, da aprire di giorno per gli impollinatori'], limiti: 'In riposo la pianta è molto rustica: conta soprattutto la fase del fiore.',
    kc: { ini: 0.4, med: 0.85, fin: 0.75, radici: 0.2, p: 0.2 }, caratteri: { portamento: ['erbacea', 'strisciante'], foglia: ['trifogliata'], margine: ['dentato'], odore: ['nessuno'], disposizione: ['basali'], fiore: ['bianco'], spine: ['no'], frutto: ['fragola'] } },
  { id: 'basilico', nome: 'basilico', plurale: 'basilici', genere: 'm', scientifico: 'Ocimum basilicum', categoria: 'aromatiche', rhs: 'H1c', rhsUrl: rhs('69873/ocimum-basilicum-var-purpurascens-purple-ruffles'),
    caldo: GEN, luce: 'Sole riparato', acqua: 'Regolare al piede', drenaggio: SVUOTA, vento: 'Sensibile: tenere al riparo', vulnerabile: 'Tutte le fasi con notti sotto 10 °C', protezioni: ['Portare i vasi al chiuso'], limiti: 'Soglia dalla classe RHS H1c (5–10 °C), non da prove su singole varietà.',
    caratteri: { portamento: ['erbacea'], foglia: ['intera'], margine: ['liscio', 'dentato'], odore: ['basilico'], disposizione: ['opposte'], fiore: ['bianco', 'rosa_viola'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'rosmarino', nome: 'rosmarino', plurale: 'rosmarini', genere: 'm', scientifico: 'Salvia rosmarinus', categoria: 'aromatiche', rhs: 'H4', rhsUrl: rhs('384683/salvia-rosmarinus-miss-jessopps-upright-ro'),
    caldo: MED, luce: 'Pieno sole', acqua: 'Poca', drenaggio: SVUOTA, vento: 'Resistente', vulnerabile: 'Piante giovani in vaso e terreno zuppo d’inverno', protezioni: ['Vaso contro un muro soleggiato'], limiti: 'La classe RHS vale per clima britannico.',
    caratteri: { portamento: ['cespuglio'], foglia: ['aghiforme'], margine: ['liscio'], odore: ['balsamico'], disposizione: ['opposte'], fiore: ['azzurro', 'rosa_viola'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'salvia', nome: 'salvia', plurale: 'salvie', genere: 'f', scientifico: 'Salvia officinalis', categoria: 'aromatiche', rhs: 'H5', rhsUrl: rhs('16356/salvia-officinalis'),
    caldo: MED, luce: 'Pieno sole', acqua: 'Poca quando è ben radicata', drenaggio: SVUOTA + ' Proteggere dall’umidità invernale.', vento: 'Resistente', vulnerabile: 'Piante giovani in vaso', protezioni: ['Riparo dalla pioggia invernale'], limiti: 'La classe RHS vale per clima britannico.',
    caratteri: { portamento: ['cespuglio'], foglia: ['intera'], margine: ['dentato', 'liscio'], odore: ['balsamico'], disposizione: ['opposte'], fiore: ['rosa_viola', 'azzurro'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'geranio', nome: 'geranio', plurale: 'gerani', genere: 'm', scientifico: 'Pelargonium × hortorum', categoria: 'fiori', rhs: 'H2', rhsUrl: rhs('160286/pelargonium-%C3%97-hortorum'),
    caldo: MED, luce: 'Sole o leggera ombra', acqua: 'Moderata, molto scarsa d’inverno', drenaggio: SVUOTA, vento: 'Rami fragili', vulnerabile: 'Tutta la pianta con il gelo', protezioni: ['Ricovero luminoso e senza gelo'], limiti: 'La classe H2 indica che non sopravvive al congelamento.',
    caratteri: { portamento: ['erbacea', 'cespuglio'], foglia: ['cuoriforme', 'lobata'], margine: ['ondulato', 'dentato'], odore: ['pungente'], disposizione: ['alterne', 'opposte'], fiore: ['rosso', 'rosa_viola', 'bianco'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'ortensia', nome: 'ortensia', plurale: 'ortensie', genere: 'f', scientifico: 'Hydrangea macrophylla', categoria: 'ornamentali', rhs: 'H5', rhsUrl: rhs('98866/hydrangea-macrophylla-altona-h'),
    geloFasi: { germogli: tenera('Nessuna soglia documentata nel catalogo per i germogli: avviso a 0 °C per prudenza'), fioritura: tenera('Nessuna soglia documentata nel catalogo per i fiori: avviso a 0 °C per prudenza') }, caldo: GEN,
    luce: 'Mezz’ombra; al sole solo con terreno sempre fresco', acqua: 'Abbondante', drenaggio: 'Terreno fresco ma drenato', vento: 'Preferisce il riparo', vulnerabile: 'Germogli di fine inverno', protezioni: ['Telo traspirante sui germogli', 'Ombra nelle ore calde'], limiti: 'La rusticità H5 vale per la pianta in riposo, non per i germogli.',
    caratteri: { portamento: ['cespuglio'], foglia: ['intera'], margine: ['dentato'], odore: ['nessuno'], disposizione: ['opposte'], fiore: ['azzurro', 'rosa_viola', 'bianco'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'rosa', nome: 'rosa', plurale: 'rose', genere: 'f', scientifico: 'Rosa', categoria: 'ornamentali', rhs: 'H6', rhsUrl: rhs('360054/rosa-anniversary-wishes-noa140721-f'),
    geloFasi: { germogli: tenera('Nessuna soglia documentata nel catalogo per i germogli: avviso a 0 °C per prudenza') }, caldo: GEN,
    luce: 'Pieno sole', acqua: 'Regolare al piede', drenaggio: 'Terreno fertile e drenato', vento: 'Legare le rampicanti', vulnerabile: 'Germogli teneri dopo la potatura', protezioni: ['Pacciamatura al piede', 'Telo sui germogli'], limiti: 'La classe vale per una varietà campione: ibridi e tipi diversi cambiano.',
    caratteri: { portamento: ['cespuglio', 'rampicante'], foglia: ['composta'], margine: ['dentato'], odore: ['nessuno'], disposizione: ['alterne'], fiore: ['rosso', 'rosa_viola', 'bianco', 'giallo'], spine: ['si'], frutto: ['cinorrodo', 'nessuno'] } },
  { id: 'lavanda', nome: 'lavanda', plurale: 'lavande', genere: 'f', scientifico: 'Lavandula angustifolia', categoria: 'ornamentali', rhs: 'H5', rhsUrl: rhs('96353/lavandula-angustifolia-hidcote'),
    caldo: MED, luce: 'Pieno sole', acqua: 'Poca', drenaggio: SVUOTA, vento: 'Resistente', vulnerabile: 'Terreno zuppo d’inverno', protezioni: ['Drenaggio, più che copertura'], limiti: 'Altre lavande (stoechas, dentata) sono meno rustiche.',
    caratteri: { portamento: ['cespuglio'], foglia: ['aghiforme'], margine: ['liscio'], odore: ['balsamico'], disposizione: ['opposte'], fiore: ['rosa_viola', 'azzurro'], spine: ['no'], frutto: ['nessuno'] } },
  { id: 'limone', nome: 'limone', plurale: 'limoni', genere: 'm', scientifico: 'Citrus × limon', categoria: 'fruttiferi', rhs: 'H2', rhsUrl: rhs('91243/citrus-%C3%97-limon-f'),
    gelo: { v: -0.8, fonte: 'fao_gelo', nota: 'Limoni maturi e frutticini: danni fra −1,4 e −0,8 °C' }, caldo: { giorno: 35, fonte: 'app', nota: 'Nessuna soglia documentata nel catalogo: controllo dell’acqua oltre 35 °C.' },
    luce: 'Pieno sole, ombra leggera nelle ore più calde', acqua: 'Generosa in estate, scarsa d’inverno', drenaggio: SVUOTA, vento: 'Va riparato', vulnerabile: 'Frutti, germogli e vasi esposti', protezioni: ['Limonaia o ricovero luminoso', 'Telo pesante su chioma e vaso'], limiti: 'La classe H2 indica che la pianta non sopravvive al congelamento.',
    kc: { ini: 0.65, med: 0.6, fin: 0.65, radici: 1.1, p: 0.5 }, caratteri: { portamento: ['albero', 'cespuglio'], foglia: ['intera'], margine: ['liscio', 'dentato'], odore: ['agrumi'], disposizione: ['alterne'], fiore: ['bianco'], spine: ['si', 'no'], frutto: ['agrume'] } },
  { id: 'olivo', nome: 'olivo', plurale: 'olivi', genere: 'm', scientifico: 'Olea europaea', categoria: 'fruttiferi', rhs: 'H4', rhsUrl: rhs('11735/olea-europaea-f'),
    geloFasi: { germogli: tenera('Nessuna soglia documentata nel catalogo per i germogli: avviso a 0 °C per prudenza'), fioritura: tenera('Nessuna soglia documentata nel catalogo per la mignolatura: avviso a 0 °C per prudenza'), frutti: { v: -1.4, fonte: 'fao_gelo', nota: 'Congelamento delle olive fresche' } }, caldo: MED,
    luce: 'Pieno sole', acqua: 'Poca in piena terra, regolare in vaso', drenaggio: SVUOTA, vento: 'Resistente', vulnerabile: 'Piante giovani, vasi e germogli', protezioni: ['Telo sulla chioma delle piante giovani', 'Isolare il vaso'], limiti: 'Le varietà umbre possono comportarsi in modo diverso dalla classe generale.',
    kc: { ini: 0.65, med: 0.7, fin: 0.7, radici: 1.2, p: 0.65 }, caratteri: { portamento: ['albero', 'cespuglio'], foglia: ['intera'], margine: ['liscio'], odore: ['nessuno'], disposizione: ['opposte'], fiore: ['bianco'], spine: ['no'], frutto: ['oliva'] } },
];
export const SPECIE = new Map(CATALOGO.map((s) => [s.id, s]));

export interface SoglieEffettive { gelo: Soglia | null; freddo: Soglia | null; caldo: { giorno: number; notte?: number; fonte: string; nota: string } | null; personale: string[] }
/** Soglie valide per quel gruppo: specie, fase, vaso, sensibilità osservata, modifiche personali. */
export function soglie(g: Gruppo): SoglieEffettive {
  const s = g.specie ? SPECIE.get(g.specie) : undefined; const personale: string[] = [];
  let gelo: Soglia | null = null, freddo: Soglia | null = null, caldo: SoglieEffettive['caldo'] = null;
  if (s) {
    const giovane = g.fase === 'semenzaio' || g.fase === 'trapianto', delicata = s.rhs === 'H1c' || s.rhs === 'H2';
    gelo = s.geloFasi?.[g.fase] ?? s.gelo ?? null;
    if (!gelo) {
      if (delicata) gelo = { v: 0, fonte: 'rhs_classi', nota: `Classe ${s.rhs}: non sopporta il congelamento` };
      else if (giovane || g.contenitore === 'vaso') { const c = PRECEDENTE[s.rhs]!; gelo = { v: c === 'H2' ? 0 : centro(c), fonte: 'rhs_classi', nota: `Classe ${s.rhs}, considerata un gradino più delicata perché ${g.contenitore === 'vaso' ? 'in vaso' : 'giovane'}` }; }
      else gelo = { v: centro(s.rhs), fonte: 'rhs_classi', nota: `Classe ${s.rhs} (da ${meno(CLASSI[s.rhs]![0])} a ${meno(CLASSI[s.rhs]![1])} °C): si usa il centro dell’intervallo` };
    }
    if (delicata) { const [lo, hi] = CLASSI[s.rhs]!; const v = giovane ? hi : lo; freddo = { v, fonte: 'rhs_classi', nota: `Classe ${s.rhs}: minima consigliata ${lo}–${hi} °C${giovane ? ', valore alto per piante giovani' : ''}` }; }
    caldo = { ...s.caldo };
    if (giovane && caldo.giorno > 32) caldo = { giorno: 32, fonte: 'osu_caldo', nota: 'Pianta giovane: si usa la soglia generale di stress.' };
  }
  const d = g.sensibilita === 'delicata' ? 1 : g.sensibilita === 'resistente' ? -1 : 0;
  if (d && gelo) { gelo = { ...gelo, v: gelo.v + d, nota: gelo.nota + `; spostata di ${d > 0 ? '+1' : '−1'} °C per la sensibilità che hai osservato` }; personale.push('sensibilità'); }
  if (g.soglie.gelo != null) { gelo = { v: g.soglie.gelo, fonte: 'app', nota: 'Soglia scelta da te' }; personale.push('gelo'); }
  if (g.soglie.freddo != null) { freddo = { v: g.soglie.freddo, fonte: 'app', nota: 'Soglia scelta da te' }; personale.push('freddo'); }
  if (g.soglie.caldo != null) { caldo = { giorno: g.soglie.caldo, fonte: 'app', nota: 'Soglia scelta da te' }; personale.push('caldo'); }
  return { gelo, freddo, caldo, personale };
}

/** FAO-56 tabella 19: capacità di campo e punto di appassimento, centro dell’intervallo. */
export const SUOLI: Record<Exclude<Suolo, 'ns'>, { nome: string; cc: number; pa: number }> = {
  sabbioso: { nome: 'Sabbioso', cc: 0.12, pa: 0.045 }, franco_sabbioso: { nome: 'Franco sabbioso', cc: 0.23, pa: 0.11 }, franco: { nome: 'Franco (medio impasto)', cc: 0.25, pa: 0.12 },
  franco_limoso: { nome: 'Franco limoso', cc: 0.29, pa: 0.15 }, limoso: { nome: 'Limoso', cc: 0.32, pa: 0.17 }, franco_argilloso: { nome: 'Franco argilloso limoso', cc: 0.335, pa: 0.205 }, argilloso: { nome: 'Argilloso', cc: 0.36, pa: 0.22 },
};
export function kcFase(s: Specie, f: Fase): { kc: number; nota: string } | null {
  const k = s.kc; if (!k) return null;
  if (f === 'semenzaio' || f === 'trapianto') return { kc: k.ini, nota: 'fase iniziale' };
  if (f === 'crescita' || f === 'germogli') return { kc: (k.ini + k.med) / 2, nota: 'fase di sviluppo, valore intermedio' };
  if (f === 'riposo') return { kc: k.fin, nota: 'fase finale' };
  return { kc: k.med, nota: 'fase centrale' };
}

function meno(v: number): string { return String(v).replace('-', '−'); }
const min = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** «3 gerani», «1 limone», «Pesco della nonna (2)». */
export function etichetta(g: { specie: string | null; nome: string; quantita: number }): string {
  const s = g.specie ? SPECIE.get(g.specie) : undefined;
  if (s && (!g.nome || min(g.nome) === s.nome || min(g.nome) === s.plurale)) return g.quantita === 1 ? `1 ${s.nome}` : `${g.quantita} ${s.plurale}`;
  return g.quantita === 1 ? g.nome : `${g.nome} (${g.quantita})`;
}
/** Con l’articolo, per le frasi: «i 3 gerani», «il limone», «le 20 lattughe». */
export function conArticolo(g: { specie: string | null; nome: string; quantita: number }): string {
  const s = g.specie ? SPECIE.get(g.specie) : undefined;
  if (!s || (g.nome && min(g.nome) !== s.nome && min(g.nome) !== s.plurale)) return etichetta(g);
  if (g.quantita === 1) return /^[aeiou]/.test(s.nome) ? `l’${s.nome}` : `${s.genere === 'm' ? 'il' : 'la'} ${s.nome}`;
  return `${s.genere === 'f' ? 'le' : g.quantita === 8 || g.quantita === 11 || (g.quantita >= 80 && g.quantita < 90) ? 'gli' : 'i'} ${g.quantita} ${s.plurale}`;
}
const PREP: Record<string, Record<string, string>> = { di: { il: 'del', lo: 'dello', la: 'della', 'l’': 'dell’', i: 'dei', gli: 'degli', le: 'delle' }, da: { il: 'dal', lo: 'dallo', la: 'dalla', 'l’': 'dall’', i: 'dai', gli: 'dagli', le: 'dalle' } };
/** «dei 3 gerani», «dal limone», «dall’olivo». I nomi scelti dall’utente restano senza articolo. */
export function conPreposizione(p: 'di' | 'da', g: Parameters<typeof conArticolo>[0]): string { const t = conArticolo(g), m = /^(il|lo|la|i|gli|le) (.+)$/.exec(t); if (m) return `${PREP[p]![m[1]!]} ${m[2]}`; return t.startsWith('l’') ? PREP[p]!['l’'] + t.slice(2) : `${p} ${t}`; }
export function elenco(a: string[]): string { return a.length < 2 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} e ${a[a.length - 1]}`; }
