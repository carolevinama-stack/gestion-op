import { controlerBordereaux, controlerCircuit, misesAJourLiberation } from './controleBordereaux';

// ==================== LIEN OP ↔ BORDEREAU ====================
// Un OP s'est retrouvé bloqué dans le circuit CF après une modification de
// bordereau : introuvable dans la file d'attente, introuvable sur un
// bordereau. Il n'était pas perdu — il était en base — mais il ne pouvait plus
// avancer, et RIEN à l'écran ne le signalait.
//
// La cause tient à la façon dont le lien est fait : l'OP porte le NUMÉRO de
// son bordereau, le bordereau porte la liste des IDENTIFIANTS de ses OP. Deux
// informations, deux documents. Quand elles cessent de se répondre, l'OP
// tombe entre les deux.

const op = (id, extra = {}) => ({ id, statut: 'EN_COURS', ...extra });
const bt = (numero, opsIds, extra = {}) => ({ id: 'bt-' + numero, numero, type: 'CF', statut: 'EN_COURS', opsIds, ...extra });

describe('L\'OP qui porte un bordereau disparu', () => {
  // Le cas vécu : le bordereau a été annulé ou renuméroté alors que cet OP ne
  // figurait pas dans sa liste. Les autres ont été libérés, pas lui.
  test('il est retrouvé', () => {
    const r = controlerBordereaux(
      [op('a', { bordereauCF: 'BT-CF-012' }), op('b', { bordereauCF: 'BT-CF-013' })],
      [bt('BT-CF-013', ['b'])],
    );
    expect(r.cf.disparus.map(o => o.id)).toEqual(['a']);
    expect(r.total).toBe(1);
  });

  test('et il est réparable : son statut dit qu\'il attend encore', () => {
    const r = controlerBordereaux([op('a', { bordereauCF: 'BT-CF-012' })], []);
    expect(r.cf.liberables.map(o => o.id)).toEqual(['a']);
    expect(r.totalLiberables).toBe(1);
  });

  // Un bordereau mis à la corbeille ne compte pas comme existant : les OP qui
  // le portent sont aussi bloqués.
  test('un bordereau à la corbeille ne retient pas ses OP', () => {
    const r = controlerBordereaux(
      [op('a', { bordereauCF: 'BT-CF-012' })],
      [bt('BT-CF-012', ['a'], { statut: 'SUPPRIME' })],
    );
    expect(r.cf.disparus.map(o => o.id)).toEqual(['a']);
  });
});

describe('L\'OP absent de la liste de son bordereau', () => {
  // L'autre rupture : le bordereau existe, mais ne l'annonce pas. La fenêtre
  // du bordereau n'affiche que les OP de sa liste : il est invisible des deux
  // côtés.
  test('il est retrouvé lui aussi', () => {
    const r = controlerBordereaux(
      [op('a', { bordereauCF: 'BT-CF-012' }), op('b', { bordereauCF: 'BT-CF-012' })],
      [bt('BT-CF-012', ['b'])],
    );
    expect(r.cf.nonListes.map(o => o.id)).toEqual(['a']);
    expect(r.cf.disparus).toHaveLength(0);
  });
});

describe('Ce que le contrôle ne doit PAS signaler', () => {
  test('un OP correctement rattaché', () => {
    const r = controlerBordereaux([op('a', { bordereauCF: 'BT-CF-012' })], [bt('BT-CF-012', ['a'])]);
    expect(r.total).toBe(0);
  });

  test('un OP qui n\'est sur aucun bordereau : il est dans la file, à sa place', () => {
    expect(controlerBordereaux([op('a')], []).total).toBe(0);
  });

  test('un OP à la corbeille : il n\'a plus à circuler', () => {
    const r = controlerBordereaux([op('a', { bordereauCF: 'BT-CF-012', statut: 'SUPPRIME' })], []);
    expect(r.total).toBe(0);
  });

  // Les deux circuits ne se mélangent pas : un bordereau AC ne répond pas pour
  // un numéro CF, et inversement.
  test('un bordereau de l\'autre circuit ne compte pas', () => {
    const r = controlerBordereaux(
      [op('a', { bordereauCF: 'BT-012' })],
      [bt('BT-012', ['a'], { type: 'AC' })],
    );
    expect(r.cf.disparus.map(o => o.id)).toEqual(['a']);
  });
});

describe('Les OP qui ont avancé : signalés, pas touchés', () => {
  // Libérer d'office un OP déjà visé ou payé défferait une étape du circuit.
  // On le signale et on s'arrête là.
  test('un OP visé n\'est pas proposé à la réparation', () => {
    const r = controlerBordereaux([op('a', { bordereauCF: 'BT-CF-012', statut: 'PAYE' })], []);
    expect(r.cf.bloques.map(o => o.id)).toEqual(['a']);
    expect(r.cf.liberables).toHaveLength(0);
    expect(r.cf.aVoir.map(o => o.id)).toEqual(['a']);
  });
});

describe('Le circuit AC est contrôlé de la même façon', () => {
  test('un OP transmis à l\'AC sur un bordereau disparu est retrouvé', () => {
    const r = controlerBordereaux(
      [{ id: 'a', statut: 'TRANSMIS_AC', bordereauAC: 'BT-AC-004' }],
      [],
    );
    expect(r.ac.disparus.map(o => o.id)).toEqual(['a']);
    expect(r.ac.liberables).toHaveLength(1);
  });
});

describe('Le bordereau qui annonce un OP introuvable', () => {
  // Ne bloque personne, mais fausse le nombre d'OP et le total affichés.
  test('il est signalé à part', () => {
    const r = controlerBordereaux([op('a', { bordereauCF: 'BT-CF-012' })], [bt('BT-CF-012', ['a', 'disparu'])]);
    expect(r.bordereauxIncomplets).toHaveLength(1);
    expect(r.bordereauxIncomplets[0].introuvables).toEqual(['disparu']);
    expect(r.total).toBe(0); // aucun OP bloqué pour autant
  });
});

describe('Ce que la réparation écrit, et rien de plus', () => {
  const maintenant = '2026-12-28T10:00:00.000Z';

  test('un OP en attente est simplement détaché', () => {
    const maj = misesAJourLiberation(op('a', { bordereauCF: 'BT-CF-012' }), { type: 'CF', maintenant });
    expect(maj).toEqual({ bordereauCF: null, dateTransmissionCF: null, updatedAt: maintenant });
    expect(maj.statut).toBeUndefined(); // son statut était déjà le bon
  });

  // Il annonçait une transmission vers un bordereau qui n'existe pas : elle
  // n'a pas eu lieu.
  test('un OP annoncé comme transmis revient dans la file', () => {
    const maj = misesAJourLiberation(op('a', { bordereauCF: 'BT-CF-012', statut: 'TRANSMIS_CF' }), { type: 'CF', maintenant });
    expect(maj.statut).toBe('EN_COURS');
  });

  test('côté AC, il revient au visa du contrôleur financier', () => {
    const maj = misesAJourLiberation({ id: 'a', statut: 'TRANSMIS_AC' }, { type: 'AC', maintenant });
    expect(maj).toMatchObject({ bordereauAC: null, statut: 'VISE_CF' });
    // Le circuit CF n'est pas touché : son visa reste acquis.
    expect(maj.bordereauCF).toBeUndefined();
  });

  test('la date de modification est toujours posée', () => {
    expect(misesAJourLiberation(op('a'), { type: 'CF', maintenant }).updatedAt).toBe(maintenant);
  });
});

describe('Le contrôle ne tombe jamais en panne sur des données abîmées', () => {
  test('listes vides ou absentes', () => {
    expect(controlerBordereaux([], []).total).toBe(0);
    expect(controlerBordereaux(null, null).total).toBe(0);
  });

  test('documents incomplets', () => {
    const r = controlerBordereaux([null, op('a', { bordereauCF: 'BT-CF-012' })], [null, { id: 'x' }]);
    expect(r.cf.disparus.map(o => o.id)).toEqual(['a']);
  });

  test('un bordereau sans liste d\'OP', () => {
    const r = controlerCircuit([op('a', { bordereauCF: 'BT-CF-012' })], [{ numero: 'BT-CF-012', type: 'CF' }],
      { type: 'CF', champ: 'bordereauCF', statutsLiberables: ['EN_COURS'] });
    expect(r.nonListes.map(o => o.id)).toEqual(['a']);
  });
});
