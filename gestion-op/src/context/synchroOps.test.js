import {
  dansLaPortee, depuisQuand, fusionner,
  MARGE_HORLOGE_MS, AGE_MAX_MEMOIRE_MS,
} from './synchroOps';

// ==================== SYNCHRONISATION DES OP ====================
// La modification la plus délicate de l'application : elle change la façon
// dont les données arrivent à l'écran. Mal faite, elle produit le pire défaut
// possible — un OP modifié par quelqu'un d'autre qui n'apparaît pas, sans
// aucun message d'erreur. Ces tests portent donc d'abord sur ce qui ne doit
// JAMAIS être manqué.

const NON_CLOS = ['EN_COURS', 'TRANSMIS_CF', 'VISE_CF'];
const portee = dansLaPortee({ exerciceActifId: 'E2026', statutsNonClos: NON_CLOS });

const op = (id, extra = {}) => ({ id, exerciceId: 'E2025', statut: 'PAYE', updatedAt: '2026-12-01T10:00:00.000Z', ...extra });

describe('Portée — ce que l\'application garde en mémoire', () => {
  test('les OP de l\'exercice actif y sont', () => {
    expect(portee(op('a', { exerciceId: 'E2026' }))).toBe(true);
  });

  test('ce qui est encore dans le circuit y est, quel que soit l\'exercice', () => {
    expect(portee(op('b', { exerciceId: 'E2019', statut: 'VISE_CF' }))).toBe(true);
  });

  test('les OP importés des années antérieures y sont', () => {
    expect(portee(op('c', { importAnterieur: true }))).toBe(true);
  });

  test('un OP clos d\'un autre exercice n\'y est pas', () => {
    expect(portee(op('d'))).toBe(false);
  });

  test('rien du tout n\'y est pas', () => {
    expect(portee(null)).toBe(false);
  });
});

describe('À partir de quand demander les modifications', () => {
  const maintenant = Date.parse('2026-12-09T12:00:00.000Z');

  // Les horloges des postes diffèrent : la date est écrite par le navigateur
  // qui enregistre. Sans marge, un poste qui retarde de dix minutes verrait
  // ses modifications ignorées par les autres.
  test('une journée de marge est prise sur le plus récent horodatage', () => {
    const depuis = depuisQuand([op('a', { updatedAt: '2026-12-09T09:00:00.000Z' })], { maintenant });
    expect(Date.parse(depuis)).toBe(Date.parse('2026-12-09T09:00:00.000Z') - MARGE_HORLOGE_MS);
  });

  test('c\'est le plus récent qui compte, pas le premier venu', () => {
    const depuis = depuisQuand([
      op('a', { updatedAt: '2026-11-01T09:00:00.000Z' }),
      op('b', { updatedAt: '2026-12-09T08:00:00.000Z' }),
      op('c', { updatedAt: '2026-12-02T09:00:00.000Z' }),
    ], { maintenant });
    expect(Date.parse(depuis)).toBe(Date.parse('2026-12-09T08:00:00.000Z') - MARGE_HORLOGE_MS);
  });

  // `null` veut dire « on ne peut pas se fier à la mémoire » : l'appelant
  // recharge tout. Mieux vaut payer un chargement complet que travailler sur
  // une liste incomplète.
  test('mémoire vide : chargement complet', () => {
    expect(depuisQuand([], { maintenant })).toBeNull();
    expect(depuisQuand(null, { maintenant })).toBeNull();
  });

  test('aucun horodatage exploitable : chargement complet', () => {
    expect(depuisQuand([{ id: 'a' }, { id: 'b', updatedAt: 'n\'importe quoi' }], { maintenant })).toBeNull();
  });

  // Une mémoire partiellement effacée par le navigateur resterait incomplète
  // indéfiniment. Au bout d'une semaine, on repart proprement.
  test('mémoire trop ancienne : chargement complet', () => {
    const vieux = new Date(maintenant - AGE_MAX_MEMOIRE_MS - 1000).toISOString();
    expect(depuisQuand([op('a', { updatedAt: vieux })], { maintenant })).toBeNull();
  });

  test('à défaut de date de modification, la date de création sert', () => {
    const depuis = depuisQuand([{ id: 'a', createdAt: '2026-12-09T09:00:00.000Z' }], { maintenant });
    expect(depuis).not.toBeNull();
  });

  // Un poste dont l'horloge avance écrirait une date dans le futur : sans
  // garde-fou, on ne redemanderait plus rien avant cette date.
  test('un horodatage dans le futur ne fait pas sauter de modifications', () => {
    const futur = new Date(maintenant + 10 * 24 * 3600 * 1000).toISOString();
    const depuis = depuisQuand([op('a', { updatedAt: futur })], { maintenant });
    expect(Date.parse(depuis)).toBe(maintenant - MARGE_HORLOGE_MS);
  });
});

describe('Fusion — ce que l\'écran finit par montrer', () => {
  test('un OP modifié remplace l\'ancien, sans doublon', () => {
    const avant = [op('a', { exerciceId: 'E2026', montant: 100 })];
    const apres = fusionner(avant, [op('a', { exerciceId: 'E2026', montant: 250 })], portee);
    expect(apres).toHaveLength(1);
    expect(apres[0].montant).toBe(250);
  });

  test('un OP nouveau s\'ajoute', () => {
    const apres = fusionner([op('a', { exerciceId: 'E2026' })], [op('b', { exerciceId: 'E2026' })], portee);
    expect(apres.map(o => o.id).sort()).toEqual(['a', 'b']);
  });

  // L'écoute d'origine faisait sortir de la liste un OP qui ne répondait plus
  // à la requête. La fusion doit en faire autant, sinon un OP clôturé
  // resterait affiché comme en cours.
  test('un OP qui sort de la portée sort de la liste', () => {
    const avant = [op('a', { exerciceId: 'E2019', statut: 'VISE_CF' })];
    const apres = fusionner(avant, [op('a', { exerciceId: 'E2019', statut: 'PAYE' })], portee);
    expect(apres).toHaveLength(0);
  });

  test('un OP hors portée reçu par hasard n\'entre pas dans la liste', () => {
    const apres = fusionner([], [op('z')], portee);
    expect(apres).toHaveLength(0);
  });

  test('ce qui n\'a pas changé reste intact', () => {
    const avant = [op('a', { exerciceId: 'E2026' }), op('b', { exerciceId: 'E2026' })];
    const apres = fusionner(avant, [op('a', { exerciceId: 'E2026', montant: 9 })], portee);
    expect(apres.find(o => o.id === 'b')).toEqual(avant[1]);
  });

  test('une réponse vide ne vide pas la liste', () => {
    const avant = [op('a', { exerciceId: 'E2026' })];
    expect(fusionner(avant, [], portee)).toHaveLength(1);
    expect(fusionner(avant, null, portee)).toHaveLength(1);
  });

  test('un document sans identifiant est ignoré', () => {
    expect(fusionner([], [{ exerciceId: 'E2026' }], portee)).toHaveLength(0);
  });
});
