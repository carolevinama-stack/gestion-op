import { montantPayeDeLOp, montantPayeConsolide, resteAPayer } from './paiements';

// ==================== CE QUI A ÉTÉ PAYÉ SUR UN OP ====================
// Trois écrans donnaient trois montants différents pour le même OP. Ces tests
// fixent la règle unique — et portent d'abord sur les écarts constatés, car
// ce sont eux qui faussaient les rapports.

const paiement = (montant) => ({ date: '2026-12-01', reference: 'VIR', montant });

describe('Ce qui a été payé sur un OP, pris seul', () => {
  test('la liste des paiements fait foi', () => {
    expect(montantPayeDeLOp({ paiements: [paiement(100000), paiement(50000)] })).toBe(150000);
  });

  // Le défaut constaté : le Rapport lisait d'abord `montantPaye`, un champ que
  // l'application n'écrit jamais. Un OP repris du système précédent gardait
  // donc son ancien montant, même après des paiements enregistrés depuis.
  test('un ancien montant repris ne masque pas les paiements réels', () => {
    expect(montantPayeDeLOp({ montantPaye: 999999, paiements: [paiement(100000)] })).toBe(100000);
  });

  test('sans liste de paiements, le total enregistré sert', () => {
    expect(montantPayeDeLOp({ totalPaye: 250000 })).toBe(250000);
  });

  // Les OP venus de l'ancien système n'ont ni liste ni total : c'est le seul
  // cas où le champ de reprise a encore un sens.
  test('et à défaut, le montant repris de l\'ancien système', () => {
    expect(montantPayeDeLOp({ montantPaye: 80000 })).toBe(80000);
  });

  test('un OP sans aucun paiement vaut zéro, pas son montant', () => {
    expect(montantPayeDeLOp({ montant: 500000 })).toBe(0);
    expect(montantPayeDeLOp({ montant: 500000, paiements: [] })).toBe(0);
  });

  test('des données abîmées ne produisent pas NaN', () => {
    expect(montantPayeDeLOp(null)).toBe(0);
    expect(montantPayeDeLOp({ paiements: [{ montant: 'beaucoup' }, paiement(100)] })).toBe(100);
    expect(montantPayeDeLOp({ totalPaye: 'inconnu' })).toBe(0);
  });
});

describe('Un définitif compte les avances qu\'il régularise', () => {
  const parId = new Map([
    ['p1', { id: 'p1', type: 'PROVISOIRE', paiements: [paiement(500000)] }],
    ['p2', { id: 'p2', type: 'PROVISOIRE', paiements: [paiement(300000)] }],
  ]);

  // LE CAS QUI FAUSSAIT LE RAPPORT. Deux provisoires payés 500 000 et
  // 300 000, un définitif de 900 000 : Circuit AC annonçait 100 000 à payer,
  // le Rapport un écart de 400 000. Le Rapport ne comptait que le premier
  // provisoire.
  test('TOUS les provisoires rattachés comptent, pas seulement le premier', () => {
    const definitif = { type: 'DEFINITIF', montant: 900000, opProvisoireId: 'p1', opProvisoireIds: ['p1', 'p2'] };
    expect(montantPayeConsolide(definitif, parId)).toBe(800000);
    expect(resteAPayer(definitif, parId)).toBe(100000);
  });

  // L'autre moitié de l'écart : les paiements faits sur le définitif lui-même
  // étaient ignorés.
  test('les paiements du définitif lui-même comptent aussi', () => {
    const definitif = { type: 'DEFINITIF', montant: 900000, opProvisoireIds: ['p1'], paiements: [paiement(200000)] };
    expect(montantPayeConsolide(definitif, parId)).toBe(700000);
  });

  test('un seul provisoire, à l\'ancienne forme, fonctionne pareil', () => {
    const definitif = { type: 'DEFINITIF', montant: 600000, opProvisoireId: 'p1' };
    expect(resteAPayer(definitif, parId)).toBe(100000);
  });

  // Les deux formes coexistent dans les données : le premier identifiant est
  // recopié dans le champ au singulier. Il ne doit pas compter deux fois.
  test('un provisoire cité deux fois ne compte qu\'une', () => {
    const definitif = { type: 'DEFINITIF', montant: 900000, opProvisoireId: 'p1', opProvisoireIds: ['p1'] };
    expect(montantPayeConsolide(definitif, parId)).toBe(500000);
  });

  test('un provisoire introuvable est ignoré, sans faire échouer le calcul', () => {
    const definitif = { type: 'DEFINITIF', montant: 900000, opProvisoireIds: ['p1', 'disparu'] };
    expect(montantPayeConsolide(definitif, parId)).toBe(500000);
  });

  // Seuls les définitifs consolident : un direct ne regarde que ses propres
  // paiements.
  test('un OP direct ne consolide rien', () => {
    const direct = { type: 'DIRECT', montant: 400000, paiements: [paiement(100000)], opProvisoireId: 'p1' };
    expect(montantPayeConsolide(direct, parId)).toBe(100000);
  });
});

describe('Le reste à payer', () => {
  test('positif : il reste à verser', () => {
    expect(resteAPayer({ montant: 500000, paiements: [paiement(200000)] })).toBe(300000);
  });

  // Un définitif inférieur à l'avance qu'il régularise : le bénéficiaire doit
  // rembourser. Le signe doit le dire.
  test('négatif : trop versé, un reversement est attendu', () => {
    const parId = new Map([['p1', { paiements: [paiement(800000)] }]]);
    expect(resteAPayer({ type: 'DEFINITIF', montant: 500000, opProvisoireIds: ['p1'] }, parId)).toBe(-300000);
  });

  // Arrondi au franc, comme l'écran de paiement : sans cela un OP soldé à
  // quelques centimes près resterait affiché comme non soldé.
  test('un écart de centimes ne laisse pas un OP non soldé', () => {
    expect(resteAPayer({ montant: 100000.4, paiements: [paiement(100000)] })).toBe(0);
  });

  test('un OP sans montant ne produit pas NaN', () => {
    expect(resteAPayer({})).toBe(0);
  });
});
