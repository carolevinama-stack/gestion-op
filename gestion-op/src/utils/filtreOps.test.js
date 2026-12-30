import {
  appliquerFiltres, trierOps, triSuivant, typesPresents, filtresActifs, FILTRES_VIDES,
} from './filtreOps';

// ==================== FILTRER ET TRIER LES OP ====================
// Les écrans de retour CF et AC n'avaient qu'une case de recherche unique.
// Retrouver un OP précis dans une liste longue, ou traiter d'abord les gros
// montants, demandait de faire défiler. Les critères sont désormais séparés et
// se combinent.

const BEN = { b1: 'ENTREPRISE ALPHA', b2: 'SOCIETE BETA', b3: 'ÉTABLISSEMENT GAMMA' };
const nomBeneficiaire = (op) => BEN[op.beneficiaireId] || '';

const ops = [
  { id: '1', numero: 'N°0101/BM', type: 'DIRECT', beneficiaireId: 'b1', objet: 'Achat de ramettes', montant: 250000 },
  { id: '2', numero: 'N°0102/BM', type: 'PROVISOIRE', beneficiaireId: 'b2', objet: 'Mission terrain', montant: 1400000 },
  { id: '3', numero: 'N°0210/BM', type: 'DIRECT', beneficiaireId: 'b3', objet: 'Carburant', montant: 75000 },
  { id: '4', numero: 'N°0211/BM', type: 'ANNULATION', beneficiaireId: 'b1', objet: 'Annulation', montant: -250000 },
];
const ids = (liste) => liste.map(o => o.id);

describe('Chaque critère pris séparément', () => {
  test('le numéro se cherche par fragment', () => {
    expect(ids(appliquerFiltres(ops, { numero: '021' }))).toEqual(['3', '4']);
  });

  test('le type se choisit, donc se compare exactement', () => {
    expect(ids(appliquerFiltres(ops, { type: 'DIRECT' }))).toEqual(['1', '3']);
  });

  test('le bénéficiaire se cherche par fragment, sans souci de casse', () => {
    expect(ids(appliquerFiltres(ops, { beneficiaire: 'beta' }, { nomBeneficiaire }))).toEqual(['2']);
  });

  test('le montant se borne par le bas', () => {
    expect(ids(appliquerFiltres(ops, { montantMin: 250000 }))).toEqual(['1', '2']);
  });

  test('et par le haut', () => {
    expect(ids(appliquerFiltres(ops, { montantMax: 250000 }))).toEqual(['1', '3', '4']);
  });

  // Une annulation porte un montant négatif : elle doit rester trouvable, et
  // ne pas se comporter comme un gros montant positif.
  test('un montant négatif est comparé tel quel', () => {
    expect(ids(appliquerFiltres(ops, { montantMax: 0 }))).toEqual(['4']);
  });

  test('un montant saisi avec des espaces ou une virgule est compris', () => {
    expect(ids(appliquerFiltres(ops, { montantMin: '1 400 000' }))).toEqual(['2']);
    expect(ids(appliquerFiltres(ops, { montantMin: '250000,00' }))).toEqual(['1', '2']);
  });
});

describe('Les critères se combinent', () => {
  test('type et bénéficiaire ensemble', () => {
    expect(ids(appliquerFiltres(ops, { type: 'DIRECT', beneficiaire: 'alpha' }, { nomBeneficiaire }))).toEqual(['1']);
  });

  test('une fourchette de montants', () => {
    expect(ids(appliquerFiltres(ops, { montantMin: 70000, montantMax: 300000 }))).toEqual(['1', '3']);
  });

  test('aucun critère : la liste entière', () => {
    expect(ids(appliquerFiltres(ops, FILTRES_VIDES, { nomBeneficiaire }))).toEqual(['1', '2', '3', '4']);
  });

  test('un critère qui ne correspond à rien donne une liste vide, pas une erreur', () => {
    expect(appliquerFiltres(ops, { numero: 'inexistant' })).toEqual([]);
  });

  test('une liste absente ne fait rien échouer', () => {
    expect(appliquerFiltres(null, { numero: 'x' })).toEqual([]);
  });
});

describe('Le tri', () => {
  test('par montant, du plus petit au plus grand', () => {
    expect(ids(trierOps(ops, { colonne: 'montant', sens: 'asc' }))).toEqual(['4', '3', '1', '2']);
  });

  test('et dans l\'autre sens', () => {
    expect(ids(trierOps(ops, { colonne: 'montant', sens: 'desc' }))).toEqual(['2', '1', '3', '4']);
  });

  // Les noms français : les accents ne doivent pas rejeter un nom en fin de
  // liste.
  test('par bénéficiaire, en respectant les accents', () => {
    expect(ids(trierOps(ops, { colonne: 'beneficiaire', sens: 'asc' }, { nomBeneficiaire })))
      .toEqual(['1', '4', '3', '2']); // ALPHA, ALPHA, ÉTABLISSEMENT, SOCIETE
  });

  test('par numéro', () => {
    expect(ids(trierOps(ops, { colonne: 'numero', sens: 'asc' }))).toEqual(['1', '2', '3', '4']);
  });

  test('par date de transmission', () => {
    const avecDates = [
      { id: 'a', dateTransmissionCF: '2026-12-20' },
      { id: 'b', dateTransmissionCF: '2026-03-10' },
    ];
    expect(ids(trierOps(avecDates, { colonne: 'transmis', sens: 'asc' }, { dates: { transmis: 'dateTransmissionCF' } })))
      .toEqual(['b', 'a']);
  });

  // La liste d'origine ne doit pas être réordonnée sous les pieds de l'écran.
  test('la liste d\'origine n\'est pas modifiée', () => {
    const avant = ids(ops);
    trierOps(ops, { colonne: 'montant', sens: 'desc' });
    expect(ids(ops)).toEqual(avant);
  });

  test('sans colonne, l\'ordre est conservé', () => {
    expect(ids(trierOps(ops, {}))).toEqual(['1', '2', '3', '4']);
  });

  test('une colonne inconnue ne réordonne rien', () => {
    expect(ids(trierOps(ops, { colonne: 'couleur' }))).toEqual(['1', '2', '3', '4']);
  });
});

describe('Le clic sur une colonne', () => {
  test('premier clic : croissant', () => {
    expect(triSuivant(null, 'montant')).toEqual({ colonne: 'montant', sens: 'asc' });
  });

  test('deuxième clic : décroissant', () => {
    expect(triSuivant({ colonne: 'montant', sens: 'asc' }, 'montant')).toEqual({ colonne: 'montant', sens: 'desc' });
  });

  // Un troisième clic rend la liste à son ordre d'origine — celui du circuit,
  // qui a du sens pour le traitement.
  test('troisième clic : retour à l\'ordre d\'origine', () => {
    expect(triSuivant({ colonne: 'montant', sens: 'desc' }, 'montant')).toEqual({ colonne: null, sens: 'asc' });
  });

  test('changer de colonne repart en croissant', () => {
    expect(triSuivant({ colonne: 'montant', sens: 'desc' }, 'numero')).toEqual({ colonne: 'numero', sens: 'asc' });
  });
});

describe('Ce que l\'écran a besoin de savoir', () => {
  test('les types réellement présents, et eux seuls', () => {
    expect(typesPresents(ops)).toEqual(['ANNULATION', 'DIRECT', 'PROVISOIRE']);
  });

  test('savoir si un filtre est actif, pour le signaler', () => {
    expect(filtresActifs(FILTRES_VIDES)).toBe(false);
    expect(filtresActifs({ ...FILTRES_VIDES, numero: '021' })).toBe(true);
    expect(filtresActifs({ ...FILTRES_VIDES, numero: '   ' })).toBe(false);
  });
});

// Les champs de filtre débordaient d'une vingtaine de pixels sur la colonne
// voisine : la largeur de 100 % s'ajoutait au rembourrage et à la bordure. Les
// pages de circuit n'ont pas la règle générale que portent les écrans de
// saisie, d'où ce garde-fou sur le composant lui-même.
describe('La barre de filtres ne déborde pas de ses colonnes', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '../components/FiltresOps.js'), 'utf8');

  test('les champs comptent leur bordure dans leur largeur', () => {
    expect(source).toMatch(/boxSizing: 'border-box'/);
  });

  test('et ne dépassent jamais leur colonne', () => {
    expect(source).toMatch(/maxWidth: '100%'/);
  });
});

// Sans flèche, rien ne distingue une colonne triable d'une colonne ordinaire.
describe('Une colonne triable se voit', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '../components/EnteteTriable.js'), 'utf8');

  test('une marque reste visible sur une colonne non triée', () => {
    expect(source).toMatch(/⇅/);
  });

  test('et la colonne triée se distingue des autres', () => {
    expect(source).toMatch(/textDecoration: actif/);
  });
});
