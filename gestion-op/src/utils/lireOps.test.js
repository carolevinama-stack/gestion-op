// Les doublures sont de simples fonctions, et les appels sont notés à la main :
// Create React App remet les jest.fn à zéro avant chaque test, ce qui effacerait
// leur comportement.
const mockAppelsWhere = [];
const mockAppelsGetDocs = [];

jest.mock('firebase/firestore', () => ({
  collection: (_db, nom) => ({ nom }),
  documentId: () => '__name__',
  getDocs: async (requete) => {
    mockAppelsGetDocs.push(requete);
    return { docs: requete.contrainte.valeurs.map(id => ({ id, data: () => ({ numero: id }) })) };
  },
  query: (_col, contrainte) => ({ contrainte }),
  where: (champ, operateur, valeurs) => {
    const contrainte = { champ, operateur, valeurs };
    mockAppelsWhere.push(contrainte);
    return contrainte;
  },
}));

const { lireOpsParIds, lotsDIdentifiants, TAILLE_LOT } = require('./lireOps');

// ==================== LECTURE CIBLÉE D'OP ====================
// Firestore facture chaque document lu. Le dépassement du quota venait de là :
// pour afficher les douze OP d'un bordereau, l'application en lisait plusieurs
// milliers. Ces tests portent sur la DÉPENSE, pas seulement sur le résultat —
// le résultat était déjà juste avant.

beforeEach(() => {
  mockAppelsWhere.length = 0;
  mockAppelsGetDocs.length = 0;
});

describe('Lecture ciblée — ce qui est réellement demandé à la base', () => {
  test('seuls les OP demandés sont lus', async () => {
    await lireOpsParIds({}, ['op1', 'op2', 'op3']);
    expect(mockAppelsWhere).toHaveLength(1);
    expect(mockAppelsWhere[0].valeurs).toEqual(['op1', 'op2', 'op3']);
  });

  test('aucun identifiant : aucune lecture du tout', async () => {
    expect(await lireOpsParIds({}, [])).toEqual([]);
    expect(await lireOpsParIds({}, null)).toEqual([]);
    expect(mockAppelsGetDocs).toHaveLength(0);
  });

  // Un identifiant vide ou répété ferait échouer la requête entière, ou la
  // ferait payer deux fois le même document.
  test('les trous et les doublons sont écartés avant la requête', async () => {
    await lireOpsParIds({}, ['op1', null, 'op1', undefined, 'op2', '']);
    expect(mockAppelsWhere[0].valeurs).toEqual(['op1', 'op2']);
  });

  test('les OP reviennent avec leur identifiant et leurs données', async () => {
    const lus = await lireOpsParIds({}, ['op1', 'op2']);
    expect(lus).toEqual([{ id: 'op1', numero: 'op1' }, { id: 'op2', numero: 'op2' }]);
  });
});

describe('Lecture ciblée — la limite de Firestore', () => {
  // Firestore refuse plus de 30 valeurs dans un « in ». Un gros bordereau doit
  // donc partir en plusieurs requêtes, sans qu'aucun OP ne se perde.
  test('au-delà de 30 OP, la lecture se découpe', async () => {
    const ids = Array.from({ length: 70 }, (_, i) => `op${i}`);
    const lus = await lireOpsParIds({}, ids);
    expect(mockAppelsGetDocs).toHaveLength(3);
    expect(lus.map(o => o.id)).toEqual(ids);
  });

  test('aucun lot ne dépasse la limite', () => {
    const lots = lotsDIdentifiants(Array.from({ length: 95 }, (_, i) => `op${i}`));
    lots.forEach(lot => expect(lot.length).toBeLessThanOrEqual(TAILLE_LOT));
    expect(lots.flat()).toHaveLength(95);
  });

  test('un bordereau ordinaire tient en une seule requête', async () => {
    await lireOpsParIds({}, Array.from({ length: 12 }, (_, i) => `op${i}`));
    expect(mockAppelsGetDocs).toHaveLength(1);
  });
});
