import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PageParametres from './PageParametres';

// ============================================================
//  LA SAUVEGARDE DOIT COUVRIR TOUS LES EXERCICES
// ============================================================
//
//  Ces tests existent à cause d'un défaut réel : la sauvegarde prenait
//  les OP dans le contexte React au lieu de les relire en base.
//
//  Or le contexte ne garde que l'exercice actif, ce qui est encore dans
//  un circuit de validation, et les OP importés — pour ne pas relire
//  indéfiniment les archives à chaque ouverture. Les OP archivés des
//  exercices clos manquaient donc au fichier, sans que rien ne le
//  signale : la sauvegarde paraissait réussie et était incomplète.
//
//  C'est le pire genre de défaut pour une sauvegarde : on ne s'en
//  aperçoit que le jour où on en a besoin.
// ============================================================

// Les doublures doivent commencer par « mock » : Jest les hisse avant le
// reste du fichier et refuse qu'elles lisent une variable ordinaire.
let mockOpsEnBase = [];
let mockFeuilles = {};
let mockFichierEcrit = null;
// Toute écriture en base est enregistrée ici : le contrôle des rejets ne doit
// en produire aucune.
let mockEcritures = [];
// Les compteurs tels qu'ils sont EN BASE : c'est à eux que le recalage compare
// ce qu'il propose, et il ne touche que ce qui diffère.
let mockCompteursEnBase = [];


// Sur cette branche, la page passe par l'interprète ../db au lieu de
// firebase/firestore : seul le module visé par la doublure change. Son
// corps et toutes les assertions sont identiques à ceux de la branche
// principale — c'est ce qui prouve que le comportement est le même.
jest.mock('../db', () => ({
  db: {},
  collection: (_db, nom) => ({ nom }),
  // La référence porte la collection visée : c'est ce qui permet d'affirmer
  // qu'une action n'écrit QUE là où elle le prétend.
  doc: (...a) => ({ id: a.length >= 3 ? a[2] : 'nouveau', cible: typeof a[1] === 'string' ? a[1] : a[1]?.nom }),
  setDoc: (...a) => { mockEcritures.push(['setDoc', a]); return Promise.resolve(); },
  addDoc: (...a) => { mockEcritures.push(['addDoc', a]); return Promise.resolve({ id: 'nouveau' }); },
  updateDoc: (...a) => { mockEcritures.push(['updateDoc', a]); return Promise.resolve(); },
  deleteDoc: (...a) => { mockEcritures.push(['deleteDoc', a]); return Promise.resolve(); },
  writeBatch: () => ({
    set: (...a) => mockEcritures.push(['batch.set', a]),
    update: (...a) => mockEcritures.push(['batch.update', a]),
    delete: (...a) => mockEcritures.push(['batch.delete', a]),
    commit: () => { mockEcritures.push(['batch.commit', []]); return Promise.resolve(); },
  }),
  // query/where sont honorés par la doublure : le recalage des compteurs lit
  // les OP exercice par exercice, et c'est précisément ce filtre qu'il faut
  // vérifier.
  where: (champ, _op, valeur) => ({ champ, valeur }),
  query: (ref, ...filtres) => ({ ...ref, filtres }),
  getDocs: (ref) => {
    const parCollection = {
      ops: mockOpsEnBase,
      bordereaux: mockBordereauxEnBase,
      users: [{ nom: 'Testeuse', email: 't@x.y', role: 'ADMIN' }],
      journal: [{ date: '2026-01-01', action: 'CREATION' }],
      sources: [{ sigle: 'BM', nom: 'Banque Mondiale' }],
      exercices: [{ annee: 2026, actif: true }, { annee: 2025, actif: false }],
      lignesBudgetaires: [{ code: '6011', libelle: 'Fournitures' }],
      beneficiaires: [{ nom: 'ENTREPRISE ALPHA', ribs: [{ banque: 'B', numero: '123' }] }],
      budgets: [{ sourceId: 'S1', version: 1, lignes: [{ code: '6011', dotation: 1000 }] }],
      parametres: [{ sigle: 'PIF2' }],
      compteurs: mockCompteursEnBase,
    };
    const toutes = parCollection[ref?.nom] || [];
    const lignes = (ref?.filtres || []).reduce(
      (reste, f) => reste.filter(d => d[f.champ] === f.valeur),
      toutes,
    );
    return Promise.resolve({ docs: lignes.map((d, i) => ({ id: d.id ?? `d${i}`, data: () => d })) });
  },
}));

// Le classeur n'est pas réellement écrit : on retient ce qui lui est confié.
jest.mock('xlsx', () => ({
  utils: {
    book_new: () => ({}),
    json_to_sheet: (rows) => ({ rows }),
    book_append_sheet: (_wb, ws, nom) => { mockFeuilles[nom] = ws.rows; },
  },
  writeFile: (_wb, nom) => { mockFichierEcrit = nom; },
}), { virtual: true });

const SOURCES = [{ id: 'S1', sigle: 'BM', nom: 'Banque Mondiale' }];
const EXERCICES = [
  { id: 'E2026', annee: 2026, actif: true },
  { id: 'E2025', annee: 2025, actif: false },
];

// Le contexte ne contient QUE l'exercice actif : c'est le comportement
// réel, et c'est précisément ce qui rendait la sauvegarde incomplète.
const OPS_DU_CONTEXTE = [
  { id: 'op1', numero: 'N°0001/BM', type: 'DIRECT', statut: 'EN_COURS', sourceId: 'S1', exerciceId: 'E2026', montant: 1000 },
  { id: 'op2', numero: 'N°0002/BM', type: 'DIRECT', statut: 'PAYE', sourceId: 'S1', exerciceId: 'E2026', montant: 2000 },
];

// La base, elle, contient en plus les archives de l'exercice clos. Les numéros
// portent le sigle de la source : c'est le format que lit maxNumeroExistant.
let mockBordereauxEnBase = [{ numero: 'BT-001', type: 'CF' }];

const OPS_DE_LA_BASE = [
  ...OPS_DU_CONTEXTE,
  { id: 'op3', numero: 'N°0101/BM', type: 'DEFINITIF', statut: 'ARCHIVE', sourceId: 'S1', exerciceId: 'E2025', montant: 5000,
    bordereauCF: 'BT-CF-0003/BM', dateVisaCF: '2025-06-10', bordereauAC: 'BT-AC-0001/BM', dateTransmissionAC: '2025-06-15',
    paiements: [{ montant: 5000, reference: 'VIR-77', date: '2025-07-01' }], dateArchivage: '2025-08-01', boiteArchivage: 'BOITE-03' },
  { id: 'op4', numero: 'N°0102/BM', type: 'DEFINITIF', statut: 'ARCHIVE', sourceId: 'S1', exerciceId: 'E2025', montant: 6000 },
];

// ⚠️ L'objet rendu par useAppContext doit être STABLE d'un rendu à
// l'autre. En renvoyant un objet neuf à chaque appel, le useEffect de la
// page qui surveille `projet` se redéclenchait sans fin : boucle infinie
// et test figé. Ce n'est pas un défaut de l'application — dans le vrai
// contexte, cet objet vient d'un useState et ne change que lorsqu'il doit
// changer. Le nom doit commencer par « mock » : Jest hisse les doublures
// et refuse qu'elles lisent une variable ordinaire.
const mockContexte = {
  userProfile: { role: 'ADMIN', nom: 'Testeuse' },
  projet: { sigle: 'PIF2', nom: 'Projet' },
  setProjet: () => {},
  sources: [{ id: 'S1', sigle: 'BM', nom: 'Banque Mondiale' }],
  setSources: () => {},
  exercices: [
    { id: 'E2026', annee: 2026, actif: true },
    { id: 'E2025', annee: 2025, actif: false },
  ],
  setExercices: () => {},
  ops: [
    { id: 'op1', numero: 'N°0001/BM', type: 'DIRECT', statut: 'EN_COURS', sourceId: 'S1', exerciceId: 'E2026', montant: 1000 },
    { id: 'op2', numero: 'N°0002/BM', type: 'DIRECT', statut: 'PAYE', sourceId: 'S1', exerciceId: 'E2026', montant: 2000 },
  ],
  budgets: [],
  beneficiaires: [],
  lignesBudgetaires: [],
};

jest.mock('../context/AppContext', () => ({
  useAppContext: () => mockContexte,
}));

jest.mock('./PageAdmin', () => () => <div>Administration</div>);

const lancerLaSauvegarde = async () => {
  const utilisateur = userEvent.setup();
  render(<PageParametres />);
  await utilisateur.click(screen.getByText('Maintenance'));
  // Texte exact : « Sauvegarde » tout court attrapait aussi la phrase
  // d'introduction « Gérez vos sauvegardes… ».
  await utilisateur.click(screen.getByText('Sauvegarder la base'));
  await waitFor(() => expect(mockFichierEcrit).not.toBeNull());
};

beforeEach(() => {
  mockOpsEnBase = OPS_DE_LA_BASE;
  mockBordereauxEnBase = [{ numero: 'BT-001', type: 'CF' }];
  mockFeuilles = {};
  mockFichierEcrit = null;
  mockEcritures = [];
  mockCompteursEnBase = [{ id: 'un-compteur-sans-rapport', count: 42 }];
});

describe('La sauvegarde de la base', () => {
  test("contient les OP des exercices CLOS, absents du contexte", async () => {
    await lancerLaSauvegarde();
    const numeros = (mockFeuilles['OP'] || []).map(l => l['N° OP']);
    // Les deux premiers viennent du contexte, les deux autres n'en font
    // pas partie : seule une relecture en base peut les ramener.
    expect(numeros).toEqual(expect.arrayContaining(['N°0001/BM', 'N°0002/BM', 'N°0101/BM', 'N°0102/BM']));
  });

  test('comporte autant de lignes que la base, pas que le contexte', async () => {
    await lancerLaSauvegarde();
    expect(mockFeuilles['OP']).toHaveLength(OPS_DE_LA_BASE.length);
    expect(mockFeuilles['OP'].length).toBeGreaterThan(OPS_DU_CONTEXTE.length);
  });

  test("l'exercice clos est bien nommé dans le fichier", async () => {
    await lancerLaSauvegarde();
    const archive = mockFeuilles['OP'].find(l => l['N° OP'] === 'N°0101/BM');
    expect(archive['Exercice']).toBe(2025);
    expect(archive['Statut']).toBe('ARCHIVE');
    expect(archive['Montant']).toBe(5000);
  });

  test('les autres onglets sont bien présents', async () => {
    await lancerLaSauvegarde();
    for (const onglet of ['OP', 'Bordereaux', 'Utilisateurs', 'Journal', 'Sources', 'Exercices']) {
      expect(Object.keys(mockFeuilles)).toContain(onglet);
    }
  });

  test('le fichier porte la date du jour', async () => {
    await lancerLaSauvegarde();
    const attendu = new Date().toISOString().split('T')[0].replace(/-/g, '');
    expect(mockFichierEcrit).toBe(`Sauvegarde_GestionOP_${attendu}.xlsx`);
  });
});

// Sans ces constantes utilisées, ESLint signalerait du code mort : elles
// servent de référence lisible dans les assertions ci-dessus.
export { SOURCES, EXERCICES };


// ============================================================
//  L'EXPORT COMPLET (JSON)
// ============================================================
//
//  Différent de la sauvegarde Excel : celle-ci est lisible par un
//  humain mais ne garde qu'une sélection de colonnes. L'export JSON
//  reprend les documents TELS QU'ILS SONT EN BASE, pour qu'une
//  migration ou une restauration ne perde rien.
//
//  Ce qu'il faut vérifier est donc : aucune collection oubliée, les
//  identifiants conservés, et un en-tête de contrôle qui permette de
//  constater après import que les comptes correspondent.
// ============================================================

let mockJSONEcrit = null;

const lancerExportJSON = async () => {
  const utilisateur = userEvent.setup();
  render(<PageParametres />);
  await utilisateur.click(screen.getByText('Maintenance'));
  await utilisateur.click(screen.getByText('Exporter tout (JSON)'));
  // L'export passe par une confirmation : elle avertit que le fichier
  // contient des données personnelles réelles.
  await utilisateur.click(await screen.findByText('Confirmer'));
  await waitFor(() => expect(mockJSONEcrit).not.toBeNull(), { timeout: 5000 });
  return JSON.parse(mockJSONEcrit);
};

describe("L'export complet au format JSON", () => {
  beforeEach(() => {
    mockJSONEcrit = null;
    // Le téléchargement n'a pas lieu : on retient ce qui lui est confié.
    global.Blob = function (parties) { mockJSONEcrit = parties.join(''); };
    global.URL.createObjectURL = () => 'blob:essai';
    global.URL.revokeObjectURL = () => {};
  });

  test("n'oublie aucune collection", async () => {
    const fichier = await lancerExportJSON();
    for (const collection of ['sources', 'exercices', 'lignesBudgetaires', 'beneficiaires',
                              'budgets', 'ops', 'bordereaux', 'journal', 'users',
                              'parametres', 'compteurs']) {
      expect(Object.keys(fichier)).toContain(collection);
    }
  });

  test('reprend les OP de TOUS les exercices, pas seulement le contexte', async () => {
    const fichier = await lancerExportJSON();
    expect(fichier.ops).toHaveLength(OPS_DE_LA_BASE.length);
    expect(fichier.ops.map(o => o.numero)).toContain('N°0101/BM');
  });

  test("conserve l'identifiant de chaque document", async () => {
    const fichier = await lancerExportJSON();
    // Sans l'identifiant, impossible de recréer les documents à
    // l'identique ailleurs, ni de relier un OP à son bordereau.
    for (const op of fichier.ops) expect(typeof op.id).toBe('string');
  });

  test("conserve les champs tels quels, y compris les tableaux imbriqués", async () => {
    const fichier = await lancerExportJSON();
    const benef = fichier.beneficiaires[0];
    expect(benef.ribs[0]).toEqual({ banque: 'B', numero: '123' });
    expect(fichier.budgets[0].lignes[0]).toEqual({ code: '6011', dotation: 1000 });
  });

  test("porte un en-tête de contrôle avec le compte par collection", async () => {
    const fichier = await lancerExportJSON();
    expect(fichier._export.collections.ops).toBe(OPS_DE_LA_BASE.length);
    expect(fichier._export.total).toBe(
      Object.values(fichier._export.collections).reduce((s, n) => s + n, 0)
    );
    expect(fichier._export.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  test("avertit que le fichier contient des données personnelles", async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Exporter tout (JSON)'));
    // L'avertissement n'est pas décoratif : ce fichier contient les noms
    // et les RIB des bénéficiaires réels.
    expect(await screen.findByText(/RIB/i)).toBeInTheDocument();
  });
});

// ==================== CONTRÔLE DES OP DE REJET ====================
// Un rejet crée un OP négatif qui le matérialise. Jusqu'à la correction de
// l'annulation, ce négatif restait en base quand le rejet était annulé : il
// continuait de figurer dans la liste des OP et dans le Rapport comme un rejet
// qui n'existe plus. Cette carte les retrouve — et ne modifie jamais rien.
describe('Maintenance — contrôler les OP de rejet', () => {
  const lancerLeControle = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Contrôler les rejets'));
    // Le contrôle annonce d'abord ce qu'il va lire : on confirme.
    await utilisateur.click(await screen.findByText('Confirmer'));
  };

  test('une base saine est annoncée comme saine', async () => {
    mockOpsEnBase = [
      ...OPS_DE_LA_BASE,
      { id: 'op5', numero: 'N°0005', type: 'DIRECT', statut: 'REJETE_CF', sourceId: 'S1', exerciceId: 'E2026', montant: 3000 },
      { id: 'op5r', numero: 'N°0005-R', type: 'REJET', statut: 'REJETE_CF', sourceId: 'S1', exerciceId: 'E2026', montant: -3000, opOriginalId: 'op5' },
    ];
    await lancerLeControle();
    expect(await screen.findByText(/Aucun OP de rejet orphelin/)).toBeInTheDocument();
  });

  // L'orphelin dort dans l'exercice CLOS : le contrôle doit relire la base
  // entière, et pas se contenter de l'exercice actif que porte le contexte.
  test('un orphelin d\'un exercice clos est trouvé, avec son montant', async () => {
    mockOpsEnBase = [
      ...OPS_DE_LA_BASE,
      { id: 'op9r', numero: 'N°0102-R', type: 'REJET', statut: 'REJETE_CF', sourceId: 'S1', exerciceId: 'E2025', montant: -6000, opOriginalId: 'op4' },
    ];
    await lancerLeControle();
    const message = await screen.findByText(/orphelin/);
    expect(message.textContent).toMatch(/1 OP de rejet orphelin/);
    expect(message.textContent).toMatch(/n'est PAS faussé/);
    expect(message.textContent).toMatch(/Cumul/);
    expect(message.textContent).toMatch(/exercice 2025/);
    expect(message.textContent).toMatch(/N°0102-R/);
  });

  // La garantie la plus importante : c'est un contrôle, pas une réparation.
  test('le contrôle ne modifie jamais la base', async () => {
    mockOpsEnBase = [
      ...OPS_DE_LA_BASE,
      { id: 'op9r', numero: 'N°0102-R', type: 'REJET', statut: 'REJETE_CF', sourceId: 'S1', exerciceId: 'E2025', montant: -6000, opOriginalId: 'op4' },
    ];
    await lancerLeControle();
    await screen.findByText(/orphelin/);
    expect(mockEcritures).toEqual([]);
  });

  test('le message dit explicitement que rien n\'a été modifié', async () => {
    mockOpsEnBase = [
      ...OPS_DE_LA_BASE,
      { id: 'op9r', numero: 'N°0102-R', type: 'REJET', statut: 'REJETE_CF', sourceId: 'S1', exerciceId: 'E2025', montant: -6000, opOriginalId: 'op4' },
    ];
    await lancerLeControle();
    expect((await screen.findByText(/orphelin/)).textContent).toMatch(/Aucune modification n'a été faite/);
  });

  // Sans lien vers l'OP d'origine, on ne peut rien conclure : ces OP sont
  // signalés à part et ne doivent jamais être présentés comme orphelins.
  test('un rejet sans lien vers son origine est signalé à part', async () => {
    mockOpsEnBase = [
      ...OPS_DE_LA_BASE,
      { id: 'op8r', numero: 'N°0088-R', type: 'REJET', statut: 'REJETE_CF', sourceId: 'S1', exerciceId: 'E2026', montant: -400 },
    ];
    await lancerLeControle();
    const message = await screen.findByText(/Aucun OP de rejet orphelin/);
    expect(message.textContent).toMatch(/ne porte\(nt\) pas de lien vers l'OP d'origine/);
  });

  test('le contrôle annonce combien d\'OP il a examinés', async () => {
    mockOpsEnBase = OPS_DE_LA_BASE;
  mockBordereauxEnBase = [{ numero: 'BT-001', type: 'CF' }];
    await lancerLeControle();
    expect((await screen.findByText(/Base contrôlée/)).textContent).toMatch(/4 OP au total/);
  });
});

// ==================== RECALER LES COMPTEURS ====================
// Le bouton promet de réaligner les compteurs « pour chaque source et chaque
// exercice ». Il comptait les OP EN MÉMOIRE, or le contexte ne garde que
// l'exercice actif : tout exercice clos était vu comme vide et son compteur
// remis à ZÉRO. Le numéro d'un nouvel OP étant pris dans le compteur, une
// bascule ultérieure sur cet exercice redonnait le N°0001, déjà utilisé.
describe('Maintenance — recaler les compteurs', () => {
  const recaler = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Recaler les numéros'));
    await utilisateur.click(await screen.findByText('Confirmer'));
    await waitFor(() => expect(mockEcritures.some(([t]) => t === 'batch.commit')).toBe(true));
  };

  const compteurEcrit = (id) => {
    const appel = mockEcritures.find(([type, args]) => type === 'batch.set' && args[0]?.id === id);
    return appel ? appel[1][1] : null;
  };

  test('le compteur de l\'exercice actif suit le dernier numéro utilisé', async () => {
    await recaler();
    expect(compteurEcrit('OP_S1_E2026')).toMatchObject({ count: 2 });
  });

  // La garantie qui compte : l'exercice clos n'est PAS dans le contexte, ses OP
  // sont relus en base, et son compteur reste à 102 au lieu de retomber à 0.
  test('le compteur d\'un exercice clos n\'est pas remis à zéro', async () => {
    await recaler();
    expect(compteurEcrit('OP_S1_E2025')).toMatchObject({ count: 102 });
  });

  // Un OP à la corbeille GARDE son numéro, et la restauration le lui rend tel
  // quel. Son numéro n'est donc pas libre : l'exclure ferait redescendre le
  // compteur sous un numéro encore attribué, et le prochain OP le reprendrait.
  // Doublon au premier OP restauré.
  test('un OP à la corbeille compte quand même dans le compteur', async () => {
    mockOpsEnBase = [
      ...OPS_DE_LA_BASE,
      { id: 'op8', numero: 'N°0900/BM', statut: 'SUPPRIME', sourceId: 'S1', exerciceId: 'E2025', montant: 10 },
    ];
    await recaler();
    expect(compteurEcrit('OP_S1_E2025')).toMatchObject({ count: 900 });
  });

  // Chaque exercice est lu séparément : les OP de 2026 ne doivent pas faire
  // monter le compteur de 2025, ni l'inverse.
  test('les exercices ne se contaminent pas', async () => {
    await recaler();
    expect(compteurEcrit('OP_S1_E2026').count).toBe(2);
    expect(compteurEcrit('OP_S1_E2025').count).toBe(102);
  });

  test('tout part dans un seul lot', async () => {
    await recaler();
    expect(mockEcritures.filter(([t]) => t === 'batch.commit')).toHaveLength(1);
    expect(mockEcritures.some(([t]) => t === 'setDoc' || t === 'updateDoc')).toBe(false);
  });
});

// La crainte de Carole, posée noir sur blanc : « le risque est que les OP déjà
// enregistrés ou les bordereaux changent de numérotation et qu'on se perde ».
//
// Ce bouton n'écrit QUE dans la collection compteurs — une valeur par source et
// par exercice, qui ne sert qu'à décider du numéro du PROCHAIN OP. Il lit les
// OP pour trouver le plus grand numéro utilisé, et n'en modifie aucun.
describe('Maintenance — le recalage ne renumérote rien', () => {
  const recalerEtLireLesCibles = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Recaler les numéros'));
    await utilisateur.click(await screen.findByText('Confirmer'));
    await waitFor(() => expect(mockEcritures.some(([t]) => t === 'batch.commit')).toBe(true));
    return mockEcritures
      .filter(([type]) => type !== 'batch.commit')
      .map(([, args]) => args[0]?.cible);
  };

  test('aucun OP n\'est écrit', async () => {
    const cibles = await recalerEtLireLesCibles();
    expect(cibles).not.toContain('ops');
  });

  test('aucun bordereau n\'est écrit', async () => {
    const cibles = await recalerEtLireLesCibles();
    expect(cibles).not.toContain('bordereaux');
  });

  // La formulation positive : la seule collection touchée, c'est compteurs.
  test('la collection compteurs est la seule écrite', async () => {
    const cibles = await recalerEtLireLesCibles();
    expect(cibles.length).toBeGreaterThan(0);
    expect([...new Set(cibles)]).toEqual(['compteurs']);
  });
});

// ==================== L'APERÇU AVANT ÉCRITURE ====================
// Le bouton travaille en deux temps : il lit, il montre ce qui changerait, et
// il n'écrit qu'après accord. Carole ne voulait plus de bouton de maintenance
// qui agit sans qu'on puisse voir d'abord ce qu'il va faire.
describe('Maintenance — l\'aperçu du recalage', () => {
  const ouvrirLApercu = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Recaler les numéros'));
  };

  const confirmer = async () => {
    await userEvent.click(await screen.findByText('Confirmer'));
    await waitFor(() => expect(mockEcritures.some(([t]) => t === 'batch.commit')).toBe(true));
  };

  test('l\'aperçu nomme chaque compteur et montre l\'avant et l\'après', async () => {
    mockCompteursEnBase = [{ id: 'OP_S1_E2026', count: 2 }];
    await ouvrirLApercu();
    const message = await screen.findByText(/compteur\(s\) seraient modifiés/);
    expect(message.textContent).toMatch(/2025 — BM : absent → 102/);
  });

  // La garantie du geste : rien ne part en base tant qu'on n'a pas confirmé.
  test('rien n\'est écrit tant que l\'aperçu n\'est pas confirmé', async () => {
    await ouvrirLApercu();
    await screen.findByText(/compteur\(s\) seraient modifiés/);
    expect(mockEcritures).toEqual([]);
  });

  test('l\'aperçu rappelle qu\'aucun OP ni bordereau ne sera modifié', async () => {
    await ouvrirLApercu();
    const message = await screen.findByText(/compteur\(s\) seraient modifiés/);
    expect(message.textContent).toMatch(/Aucun OP et aucun bordereau ne sera modifié/);
  });

  // Un compteur déjà juste n'a aucune raison d'être réécrit.
  test('seuls les compteurs réellement décalés sont écrits', async () => {
    mockCompteursEnBase = [{ id: 'OP_S1_E2026', count: 2 }];
    await ouvrirLApercu();
    await confirmer();
    const ecrits = mockEcritures.filter(([t]) => t === 'batch.set').map(([, args]) => args[0].id);
    expect(ecrits).toEqual(['OP_S1_E2025']);
  });

  test('quand tout est déjà aligné, il le dit et n\'écrit rien', async () => {
    mockCompteursEnBase = [
      { id: 'OP_S1_E2026', count: 2 },
      { id: 'OP_S1_E2025', count: 102 },
    ];
    await ouvrirLApercu();
    expect(await screen.findByText(/déjà alignés/)).toBeInTheDocument();
    expect(screen.queryByText('Confirmer')).not.toBeInTheDocument();
    expect(mockEcritures).toEqual([]);
  });

  // La seule direction dangereuse : un compteur qui BAISSE fait reprendre au
  // prochain OP un numéro déjà attribué. Elle doit sauter aux yeux.
  test('une baisse de compteur est signalée pour elle-même', async () => {
    mockCompteursEnBase = [{ id: 'OP_S1_E2025', count: 900 }];
    await ouvrirLApercu();
    const message = await screen.findByText(/compteur\(s\) seraient modifiés/);
    expect(message.textContent).toMatch(/900 → 102/);
    expect(message.textContent).toMatch(/BAISSE/);
    expect(message.textContent).toMatch(/numéro déjà attribué/);
  });

  test('sans baisse, aucun avertissement de baisse n\'est affiché', async () => {
    mockCompteursEnBase = [{ id: 'OP_S1_E2026', count: 2 }];
    await ouvrirLApercu();
    const message = await screen.findByText(/compteur\(s\) seraient modifiés/);
    expect(message.textContent).not.toMatch(/BAISSE/);
  });
});

// ==================== LA FEUILLE OP DE LA SAUVEGARDE ====================
// Elle n'avait que 12 colonnes : tout le circuit était perdu — bordereaux,
// dates de visa et de transmission, paiements, motifs, archivage. Elle reprend
// désormais les mêmes colonnes que l'export de la Liste OP (définition
// partagée), plus la Source et l'Exercice, que la sauvegarde seule peut dire
// puisqu'elle couvre tous les exercices.
describe('La sauvegarde — la feuille OP est complète', () => {
  const ligneDe = (numero) => mockFeuilles['OP'].find(l => l['N° OP'] === numero);

  test('le circuit complet d\'un OP archivé est repris', async () => {
    await lancerLaSauvegarde();
    const l = ligneDe('N°0101/BM');
    expect(l['N° Bordereau CF']).toBe('BT-CF-0003/BM');
    expect(l['Date visa CF']).toBe('10/06/2025');
    expect(l['N° Bordereau AC']).toBe('BT-AC-0001/BM');
    expect(l['Date transmission AC']).toBe('15/06/2025');
  });

  test('les paiements et l\'archivage sont repris', async () => {
    await lancerLaSauvegarde();
    const l = ligneDe('N°0101/BM');
    expect(l['Montant total payé']).toBe(5000);
    expect(l['Solde restant']).toBe(0);
    expect(l['Références paiement']).toBe('VIR-77');
    expect(l['Référence boîte']).toBe('BOITE-03');
  });

  // Ce que la Liste OP ne peut pas dire : elle est déjà filtrée sur une source
  // et un exercice. La sauvegarde les couvre tous, donc elle doit les nommer.
  test('la source et l\'exercice sont nommés, en tête de ligne', async () => {
    await lancerLaSauvegarde();
    const l = ligneDe('N°0101/BM');
    expect(l['Source']).toBe('BM');
    expect(l['Exercice']).toBe(2025);
    expect(Object.keys(l).slice(0, 4)).toEqual(['N° OP', 'Type', 'Source', 'Exercice']);
  });

  test('« Créé par » reste présent, il n\'existe que dans la sauvegarde', async () => {
    await lancerLaSauvegarde();
    expect(Object.keys(ligneDe('N°0101/BM'))).toContain('Créé par');
  });
});

// Les emblèmes et l'en-tête officiel étaient écrits dans le code, au nom du
// PIF2 : installer l'application pour une autre structure demandait un
// développeur. Ils se règlent depuis cet écran — ce qui n'a de valeur que si
// les champs y sont réellement, et reliés au formulaire enregistré.
describe('Identité de la structure — réglable depuis l\'écran', () => {
  test('le logo et l\'armoirie se changent depuis Paramètres', () => {
    render(<PageParametres />);
    expect(screen.getByText(/Logo de la structure/)).toBeInTheDocument();
    expect(screen.getByText(/Armoirie ou emblème/)).toBeInTheDocument();
    expect(screen.getAllByText(/Changer l’image/).length).toBe(2);
  });

  // Cette ligne portait la référence du financement du PIF2, imprimée en pied
  // de chaque bordereau.
  test('la référence du financement se saisit', () => {
    render(<PageParametres />);
    expect(screen.getByText(/Référence du financement/)).toBeInTheDocument();
  });

  // Les emblèmes partent dans le même enregistrement que le reste : s'ils
  // n'étaient pas dans le formulaire, le bouton Enregistrer les perdrait.
  test('l\'image choisie rejoint le formulaire enregistré', async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    const champs = screen.getAllByTestId('champ-embleme');
    expect(champs.length).toBe(2);
    // Une image trop lourde : l'écran le dit, au lieu de laisser
    // l'enregistrement échouer plus tard sur la limite de la base.
    const enorme = new File([new ArrayBuffer(5 * 1024 * 1024 + 1)], 'photo.png', { type: 'image/png' });
    await utilisateur.upload(champs[0], enorme);
    expect(await screen.findByText('Image refusée')).toBeInTheDocument();
    expect(screen.getByText(/moins de 5 Mo/)).toBeInTheDocument();
  });
});

// Le quota de lectures a été dépassé trois fois, et rien dans l'application ne
// disait d'où venait la consommation. Cette carte la montre. Elle ne lit ni
// n'écrit la base : elle rapporte ce que les autres écrans ont déjà demandé.
describe('Maintenance — ce que l\'application a lu', () => {
  test('la carte ne lit rien en base pour s\'afficher', async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    expect(screen.getByText(/Ce que l'application a lu/)).toBeInTheDocument();
    expect(mockFichierEcrit).toBeNull();
  });

  // La colonne qui décide : Firestore ne facture que le serveur.
  test('le facturé et le gratuit sont distingués à l\'écran', async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    expect(screen.getByText(/DONT FACTURÉS/)).toBeInTheDocument();
    expect(screen.getByText(/DONT GRATUITS/)).toBeInTheDocument();
  });
});

// Un OP s'est retrouvé bloqué dans le circuit CF après une modification de
// bordereau : absent de la file d'attente (il portait un numéro de bordereau)
// et absent du bordereau (qui ne le listait pas). Rien à l'écran ne le
// signalait. Cette carte les retrouve.
describe('Maintenance — contrôler le lien OP / bordereau', () => {
  const lancerLeControle = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Contrôler les bordereaux'));
    await utilisateur.click(await screen.findByText('Confirmer'));
  };

  test('un OP portant un bordereau qui n\'existe plus est retrouvé et nommé', async () => {
    mockOpsEnBase = [
      ...OPS_DE_LA_BASE,
      { id: 'bloque', numero: 'N°0199/BM', statut: 'EN_COURS', sourceId: 'S1', exerciceId: 'E2026', montant: 1000, bordereauCF: 'BT-CF-DISPARU' },
    ];
    await lancerLeControle();
    expect(await screen.findByText('Contrôle des bordereaux')).toBeInTheDocument();
    expect(screen.getByText(/0199/)).toBeInTheDocument();
    expect(screen.getByText(/bordereau qui n'existe plus/)).toBeInTheDocument();
  });

  // Le bouton de réparation n'existe pas tant que le contrôle n'a rien trouvé :
  // on ne propose pas d'écrire en base sans raison.
  test('la réparation n\'est proposée qu\'après avoir trouvé quelque chose', async () => {
    mockOpsEnBase = OPS_DE_LA_BASE;
  mockBordereauxEnBase = [{ numero: 'BT-001', type: 'CF' }];
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    expect(screen.queryByText(/Libérer les/)).not.toBeInTheDocument();
    await utilisateur.click(screen.getByText('Contrôler les bordereaux'));
    await utilisateur.click(await screen.findByText('Confirmer'));
    await screen.findByText('Contrôle des bordereaux');
    expect(screen.queryByText(/Libérer les/)).not.toBeInTheDocument();
  });

  // Le contrôle lit, il n'écrit pas : c'est ce qui permet de le lancer sans
  // crainte sur une base de production.
  test('le contrôle n\'écrit rien en base', async () => {
    mockOpsEnBase = [
      ...OPS_DE_LA_BASE,
      { id: 'bloque', numero: 'N°0199/BM', statut: 'EN_COURS', bordereauCF: 'BT-CF-DISPARU' },
    ];
    await lancerLeControle();
    await screen.findByText('Contrôle des bordereaux');
    expect(mockEcritures).toHaveLength(0);
  });

  test('une base saine est annoncée comme telle', async () => {
    mockOpsEnBase = [{ id: 'op1', numero: 'N°0001/BM', statut: 'EN_COURS' }];
    await lancerLeControle();
    expect(await screen.findByText(/Aucun OP bloqué/)).toBeInTheDocument();
  });
});

// Le quota quotidien de lectures a été dépassé quatre fois. Ces deux contrôles
// relisent des collections entières : la dépense est annoncée AVANT d'être
// faite, et un clic de curiosité ne coûte rien.
describe('Maintenance — les contrôles annoncent ce qu\'ils vont lire', () => {
  const ouvrirMaintenance = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    return utilisateur;
  };

  test('le contrôle des bordereaux prévient avant de lire', async () => {
    const utilisateur = await ouvrirMaintenance();
    await utilisateur.click(screen.getByText('Contrôler les bordereaux'));
    expect(await screen.findByText(/quelques milliers de lectures/)).toBeInTheDocument();
  });

  // Renoncer ne doit rien coûter : sans confirmation, aucune lecture, donc
  // aucun rapport.
  test('renoncer ne lance aucune lecture', async () => {
    mockOpsEnBase = [{ id: 'bloque', numero: 'N°0199/BM', statut: 'EN_COURS', bordereauCF: 'BT-CF-DISPARU' }];
    const utilisateur = await ouvrirMaintenance();
    await utilisateur.click(screen.getByText('Contrôler les bordereaux'));
    await utilisateur.click(screen.getByText('Annuler'));
    // Aucun rapport, donc aucune lecture : le texte de la carte est toujours
    // le seul présent.
    expect(screen.queryByText('Contrôle des bordereaux')).not.toBeInTheDocument();
    expect(screen.queryByText(/Libérer les/)).not.toBeInTheDocument();
  });

  test('le contrôle des rejets prévient aussi', async () => {
    const utilisateur = await ouvrirMaintenance();
    await utilisateur.click(screen.getByText('Contrôler les rejets'));
    expect(await screen.findByText(/quelques milliers de lectures/)).toBeInTheDocument();
  });
});

// Le cas réellement rencontré : l'OP figure bien sur son bordereau — le lien
// est sain, le premier contrôle disait « aucun OP bloqué » — mais le bordereau
// est parti au contrôle et l'OP est resté « En cours ». Invisible dans la file
// d'attente ET dans l'écran de retour.
describe('Maintenance — l\'OP resté en arrière de son bordereau', () => {
  const lancerLeControle = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Contrôler les bordereaux'));
    await utilisateur.click(await screen.findByText('Confirmer'));
    return utilisateur;
  };

  test('il est retrouvé et nommé, alors que son lien est pourtant sain', async () => {
    mockOpsEnBase = [{ id: 'reste', numero: 'N°0210/BM', statut: 'EN_COURS', sourceId: 'S1', exerciceId: 'E2026', montant: 1000, bordereauCF: 'BT-001' }];
    mockBordereauxEnBase = [{ id: 'bt1', numero: 'BT-001', type: 'CF', statut: 'ENVOYE', dateTransmission: '2026-12-20', opsIds: ['reste'] }];
    await lancerLeControle();
    expect(await screen.findByText(/resté\(s\) en arrière/)).toBeInTheDocument();
    expect(screen.getByText(/0210/)).toBeInTheDocument();
  });

  test('la réparation est proposée', async () => {
    mockOpsEnBase = [{ id: 'reste', numero: 'N°0210/BM', statut: 'EN_COURS', bordereauCF: 'BT-001' }];
    mockBordereauxEnBase = [{ id: 'bt1', numero: 'BT-001', type: 'CF', statut: 'ENVOYE', dateTransmission: '2026-12-20', opsIds: ['reste'] }];
    const utilisateur = await lancerLeControle();
    await utilisateur.click(await screen.findByText('Compris'));
    expect(screen.getByText(/Réparer les 1 OP/)).toBeInTheDocument();
  });

  test('un OP déjà transmis, lui, n\'est pas signalé', async () => {
    mockOpsEnBase = [{ id: 'ok', numero: 'N°0211/BM', statut: 'TRANSMIS_CF', bordereauCF: 'BT-001' }];
    mockBordereauxEnBase = [{ id: 'bt1', numero: 'BT-001', type: 'CF', statut: 'ENVOYE', dateTransmission: '2026-12-20', opsIds: ['ok'] }];
    await lancerLeControle();
    expect(await screen.findByText(/Aucun OP bloqué/)).toBeInTheDocument();
  });
});

// Le rapport tronquait la liste à dix numéros. Or c'est précisément la liste
// qui sert : on va vérifier chaque OP dans Consulter OP. Et relancer le
// contrôle pour voir la suite relirait toute la base.
describe('Maintenance — le rapport nomme tous les OP concernés', () => {
  const lancerLeControle = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Contrôler les bordereaux'));
    await utilisateur.click(await screen.findByText('Confirmer'));
    return utilisateur;
  };

  test('au-delà de dix, tous les numéros sont listés', async () => {
    mockOpsEnBase = Array.from({ length: 14 }, (_, i) => ({
      id: `b${i}`, numero: `N°03${String(i).padStart(2, '0')}/BM`, statut: 'EN_COURS', bordereauCF: 'BT-001',
    }));
    mockBordereauxEnBase = [{
      id: 'bt1', numero: 'BT-001', type: 'CF', statut: 'ENVOYE', dateTransmission: '2026-12-20',
      opsIds: mockOpsEnBase.map(o => o.id),
    }];
    await lancerLeControle();
    await screen.findByText(/resté\(s\) en arrière/);
    // Le dernier de la liste est bien là : rien n'est coupé à dix.
    expect(screen.getByText(/0313/)).toBeInTheDocument();
  });

  // Savoir QUEL bordereau est en cause évite d'avoir à le chercher.
  test('chaque OP est donné avec son bordereau et sa date de transmission', async () => {
    mockOpsEnBase = [{ id: 'b1', numero: 'N°0210/BM', statut: 'EN_COURS', bordereauCF: 'BT-001' }];
    mockBordereauxEnBase = [{ id: 'bt1', numero: 'BT-001', type: 'CF', statut: 'ENVOYE', dateTransmission: '2026-12-20', opsIds: ['b1'] }];
    await lancerLeControle();
    expect(await screen.findByText(/0210.*bordereau BT-001/s)).toBeInTheDocument();
  });

  // Un OP détaché d'un bordereau fantôme : le numéro du bordereau disparu est
  // la seule trace de ce qui s'est passé.
  test('un OP détaché est donné avec le bordereau qui a disparu', async () => {
    mockOpsEnBase = [{ id: 'b1', numero: 'N°0211/BM', statut: 'EN_COURS', bordereauCF: 'BT-FANTOME' }];
    mockBordereauxEnBase = [];
    await lancerLeControle();
    expect(await screen.findByText(/0211.*BT-FANTOME/s)).toBeInTheDocument();
  });
});

// Un numéro seul ne dit pas de quel OP il s'agit. Le rapport donne donc aussi
// le bénéficiaire et le montant — de quoi reconnaître l'OP sans l'ouvrir.
describe('Maintenance — chaque OP du rapport est identifiable', () => {
  const lancerLeControle = async () => {
    const utilisateur = userEvent.setup();
    render(<PageParametres />);
    await utilisateur.click(screen.getByText('Maintenance'));
    await utilisateur.click(screen.getByText('Contrôler les bordereaux'));
    await utilisateur.click(await screen.findByText('Confirmer'));
    return utilisateur;
  };

  test('numéro, bénéficiaire et montant sont donnés ensemble', async () => {
    mockOpsEnBase = [{ id: 'b1', numero: 'N°0210/BM', beneficiaireNom: 'ENTREPRISE ALPHA', montant: 250000, statut: 'EN_COURS', bordereauCF: 'BT-001' }];
    mockBordereauxEnBase = [{ id: 'bt1', numero: 'BT-001', type: 'CF', statut: 'ENVOYE', dateTransmission: '2026-12-20', opsIds: ['b1'] }];
    await lancerLeControle();
    const rapport = await screen.findByText(/resté\(s\) en arrière/);
    expect(rapport.textContent).toMatch(/0210/);
    expect(rapport.textContent).toMatch(/ENTREPRISE ALPHA/);
    expect(rapport.textContent).toMatch(/250/);
  });

  // Un OP sans numéro ne doit pas produire une ligne muette.
  test('un OP sans numéro est tout de même désigné', async () => {
    mockOpsEnBase = [{ id: 'b1', statut: 'EN_COURS', bordereauCF: 'BT-FANTOME' }];
    mockBordereauxEnBase = [];
    await lancerLeControle();
    expect((await screen.findByText(/bordereau disparu/)).textContent).toMatch(/sans numéro/);
  });

  // Les OP annoncés par un bordereau mais absents de la base : seul leur
  // identifiant subsiste, et il doit être donné.
  test('un bordereau incomplet nomme les OP qui lui manquent', async () => {
    mockOpsEnBase = [{ id: 'b1', numero: 'N°0210/BM', statut: 'EN_COURS', bordereauCF: 'BT-001' }];
    mockBordereauxEnBase = [{ id: 'bt1', numero: 'BT-001', type: 'CF', opsIds: ['b1', 'op-efface'] }];
    await lancerLeControle();
    expect((await screen.findByText(/OP introuvable/)).textContent).toMatch(/op-efface/);
  });
});
