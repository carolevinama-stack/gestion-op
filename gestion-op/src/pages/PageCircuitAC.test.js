import React from 'react';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// ==================== CIRCUIT AC ====================
// Le dernier maillon : c'est ici que l'argent sort. Un paiement est enregistré
// dans une transaction Firestore — la base est relue à l'intérieur pour qu'un
// paiement concurrent n'en écrase pas un autre — et c'est ce que la transaction
// écrit que ces tests vérifient.

const mockBatchSet = jest.fn();
const mockBatchUpdate = jest.fn();
const mockBatchDelete = jest.fn();
const mockCommit = jest.fn(async () => {});
const mockUpdateDoc = jest.fn(async () => {});
const mockTxUpdate = jest.fn();
const mockRunTransaction = jest.fn();

// La transaction est jouée pour de vrai : on lui fournit un tx.get qui rend l'OP
// tel qu'il est en base, et on observe le tx.update qui en sort. Le corps est une
// fonction simple — Create React App remet les jest.fn à zéro avant chaque test,
// ce qui effacerait son comportement ; le jest.fn ne sert qu'à compter les appels.
let opEnBase = null;
// Deux usages de la transaction dans cette page, et la doublure sert les deux.
//
// Le paiement relit l'OP. Composer un bordereau relit le BORDEREAU : sa liste
// d'OP est relue avant d'être réécrite, pour ne pas effacer ce qu'un autre
// poste vient d'y ajouter. On reconnaît l'un de l'autre à la collection visée,
// et les écritures sur un bordereau vont aux mêmes témoins que le lot — ce que
// les tests vérifient, les deux écritures ensemble, vaut pour l'un comme pour
// l'autre.
const jouerTransaction = async (_db, fn) => {
  mockRunTransaction();
  let surBordereau = false;
  const resultat = await fn({
    get: async (ref) => {
      if (ref?.cible === 'bordereaux') {
        surBordereau = true;
        const bt = (mockContexte.bordereaux || []).find(b => b.id === ref.id);
        return { exists: () => !!bt, id: ref.id, data: () => bt };
      }
      return { exists: () => !!opEnBase, data: () => opEnBase };
    },
    update: (...a) => (surBordereau ? mockBatchUpdate(...a) : mockTxUpdate(...a)),
  });
  if (surBordereau) await mockCommit();
  return resultat;
};


// La page passe par l'interprète ../db : seul le module visé change.
jest.mock('../db', () => ({
  db: {},
  collection: (_db, nom) => ({ nom }),
  doc: (...a) => ({ id: a.length >= 3 ? a[2] : 'nouveau-doc', cible: a[1]?.nom || a[1] }),
  updateDoc: (...a) => mockUpdateDoc(...a),
  writeBatch: () => ({ set: mockBatchSet, update: mockBatchUpdate, delete: mockBatchDelete, commit: mockCommit }),
  runTransaction: (...a) => jouerTransaction(...a),
}));

jest.mock('../utils/journal', () => ({
  enregistrerJournal: jest.fn(),
  nomUtilisateurJournal: () => 'Testeuse',
  ACTIONS_JOURNAL: { CHANGEMENT_STATUT: 'CHANGEMENT_STATUT' },
}));

jest.mock('../utils/bordereauPrint', () => ({ buildBordereauPrintHtml: () => '<html></html>' }));

const opBase = {
  sourceId: 'S1', exerciceId: 'E1', beneficiaireId: 'B1', beneficiaireNom: 'ENTREPRISE ALPHA',
  ligneBudgetaire: 'L1', objet: 'Achat de ramettes', montant: 1000000,
  dateCreation: '2026-03-01', createdAt: '2026-03-01T08:00:00.000Z',
};

const ops = () => [
  // Visé par le CF, pas encore sur un bordereau AC : éligible
  { ...opBase, id: 'op1', numero: 'N°0001/SP', type: 'DIRECT', statut: 'VISE_CF', dateVisaCF: '2026-03-07' },
  // Déjà sur un bordereau AC : plus éligible
  { ...opBase, id: 'op2', numero: 'N°0002/SP', type: 'DIRECT', statut: 'VISE_CF',
    dateVisaCF: '2026-03-07', bordereauAC: 'BT-AC-0001/PIF2-SP/2026' },
  // Transmis à l'AC : c'est lui qu'on paie
  { ...opBase, id: 'op3', numero: 'N°0003/SP', type: 'DIRECT', statut: 'TRANSMIS_AC',
    bordereauAC: 'BT-AC-0001/PIF2-SP/2026', dateTransmissionAC: '2026-03-12' },
  // Déjà payé à moitié
  { ...opBase, id: 'op4', numero: 'N°0004/SP', type: 'DIRECT', statut: 'PAYE_PARTIEL',
    bordereauAC: 'BT-AC-0001/PIF2-SP/2026', dateTransmissionAC: '2026-03-12',
    paiements: [{ date: '2026-04-01', montant: 400000, reference: 'VIR-10' }] },
  // Différé par l'AC
  { ...opBase, id: 'op5', numero: 'N°0005/SP', type: 'DIRECT', statut: 'DIFFERE_AC',
    dateTransmissionAC: '2026-03-12', dateDiffere: '2026-03-15', motifDiffere: 'Compte à vérifier' },
  // Encore en cours : l'AC ne doit jamais le voir
  { ...opBase, id: 'op6', numero: 'N°0006/SP', type: 'DIRECT', statut: 'EN_COURS' },
  // Rejeté par l'AC. Il garde son bordereau AC et son visa CF ; son OP de rejet
  // — le négatif qui annule l'engagement — vit à côté, sans bordereau.
  { ...opBase, id: 'op7', numero: 'N°0007/SP', type: 'DIRECT', statut: 'REJETE_AC',
    dateVisaCF: '2026-03-07', bordereauAC: 'BT-AC-0001/PIF2-SP/2026',
    dateTransmissionAC: '2026-03-12', dateRejet: '2026-04-02', motifRejet: 'Imputation erronée' },
  { ...opBase, id: 'op7r', numero: 'N°0007/SP-R', type: 'REJET', statut: 'REJETE_AC',
    montant: -1000000, opOriginalId: 'op7', bordereauCF: null, bordereauAC: null,
    dateRejet: '2026-04-02', motifRejet: 'Imputation erronée' },
];

const mockContexte = {
  projet: { sigle: 'PIF2', motDePasseAdmin: 'secret' },
  sources: [{ id: 'S1', nom: 'Source principale', sigle: 'SP', couleur: '#2E9940' }],
  exercices: [{ id: 'E1', annee: 2026, actif: true }],
  beneficiaires: [{ id: 'B1', nom: 'ENTREPRISE ALPHA' }],
  ops: ops(),
  setOps: jest.fn(),
  bordereaux: [
    { id: 'bt1', numero: 'BT-AC-0001/PIF2-SP/2026', type: 'AC', sourceId: 'S1', exerciceId: 'E1',
      statut: 'ENVOYE', opsIds: ['op3', 'op4'], nbOps: 2, totalMontant: 2000000,
      dateCreation: '2026-03-11', dateTransmission: '2026-03-12' },
  ],
  setBordereaux: jest.fn(),
  userProfile: { nom: 'Testeuse', role: 'OPERATEUR' },
  chargerExerciceBordereaux: jest.fn(),
};

jest.mock('../context/AppContext', () => ({
  useAppContext: () => mockContexte,
}));

const PageCircuitAC = require('./PageCircuitAC').default;

const boutons = (regex) => screen.getAllByRole('button').filter(b => regex.test(b.textContent));
const allerA = async (nom) => userEvent.click(boutons(new RegExp('^' + nom))[0]);
const boutonAction = (regex) => boutons(regex).slice(-1)[0];
const ligneDe = (numero) => screen.getAllByRole('row').find(r => r.textContent.includes(numero));
const confirmer = async () => userEvent.click(await screen.findByText('Confirmer'));
const refus = (titre) => screen.findByRole('heading', { level: 3, name: titre });

const aujourdhui = new Date().toISOString().split('T')[0];

// Les écritures du lot, ramenées à { id de l'OP, champs écrits }.
const ecrituresOps = () => mockBatchUpdate.mock.calls.map(([ref, data]) => ({ id: ref.id, ...data }));

// Les annulations de différé et de rejet réclament le mot de passe
// administrateur : la confirmation seule ne suffit plus.
const confirmerAvecMotDePasse = async (motDePasse = 'secret') => {
  await userEvent.type(await screen.findByPlaceholderText('Mot de passe administrateur'), motDePasse);
  await userEvent.click(screen.getByText('Confirmer'));
};

// Ouvre la fiche financière d'un OP depuis l'onglet Paiements.
const ouvrirFiche = async (numero) => {
  await allerA('Paiements');
  await userEvent.click(within(ligneDe(numero)).getByText(numero));
  return screen.findByText('Gestion Financière OP');
};

const saisirPaiement = async (montant) => {
  await userEvent.type(screen.getByPlaceholderText(/Montant \(négatif/), String(montant));
  await userEvent.click(boutonAction(/^Valider Paiement/));
};

// Ce que la transaction a écrit sur l'OP.
const ecriturePaiement = () => mockTxUpdate.mock.calls[0][1];

beforeEach(() => {
  jest.clearAllMocks();
  mockContexte.ops = ops();
  opEnBase = null;
});

describe('Circuit AC — la file d\'attente', () => {
  test('seuls les OP visés par le CF et hors bordereau AC sont proposés', () => {
    render(<PageCircuitAC />);
    const file = screen.getByRole('table').textContent;
    expect(file).toContain('N° 0001/SP');
    expect(file).not.toContain('N° 0002/SP');   // déjà sur un bordereau AC
    expect(file).not.toContain('N° 0006/SP');   // pas encore visé par le CF
  });

  test('la date du visa CF est rappelée, c\'est elle qui autorise le paiement', () => {
    render(<PageCircuitAC />);
    expect(screen.getByText('07/03/2026')).toBeInTheDocument();
  });

  test('rien n\'est écrit à l\'affichage de la page', () => {
    render(<PageCircuitAC />);
    expect(mockCommit).not.toHaveBeenCalled();
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  test('un OP peut être renvoyé au CF plutôt que mis sur un bordereau', async () => {
    render(<PageCircuitAC />);
    await userEvent.click(within(ligneDe('N° 0001/SP')).getByRole('checkbox'));
    expect(boutonAction(/^Renvoyer au CF/)).toBeInTheDocument();
  });
});

describe('Circuit AC — l\'onglet Paiements', () => {
  test('les OP transmis et partiellement payés y figurent', async () => {
    render(<PageCircuitAC />);
    await allerA('Paiements');
    const tableau = screen.getByRole('table').textContent;
    expect(tableau).toContain('N° 0003/SP');
    expect(tableau).toContain('N° 0004/SP');
  });

  test('l\'avancement d\'un paiement partiel est affiché en pourcentage', async () => {
    render(<PageCircuitAC />);
    await allerA('Paiements');
    expect(within(ligneDe('N° 0004/SP')).getByText('40%')).toBeInTheDocument();
  });
});

describe('Circuit AC — enregistrer un paiement', () => {
  test('un montant vide est refusé, et rien n\'est écrit', async () => {
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0003/SP');
    await userEvent.click(boutonAction(/^Valider Paiement/));
    expect(await refus('Erreur')).toBeInTheDocument();
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  test('un paiement partiel laisse l\'OP en « payé partiel »', async () => {
    opEnBase = { ...ops()[2], paiements: [] };
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0003/SP');
    await saisirPaiement(300000);
    await confirmer();
    await waitFor(() => expect(mockTxUpdate).toHaveBeenCalled());
    expect(ecriturePaiement()).toMatchObject({ statut: 'PAYE_PARTIEL', totalPaye: 300000 });
    expect(ecriturePaiement().paiements).toHaveLength(1);
  });

  test('un paiement qui solde exactement l\'OP le passe à « payé »', async () => {
    opEnBase = { ...ops()[2], paiements: [] };
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0003/SP');
    await saisirPaiement(1000000);
    await confirmer();
    await waitFor(() => expect(mockTxUpdate).toHaveBeenCalled());
    expect(ecriturePaiement()).toMatchObject({ statut: 'PAYE', totalPaye: 1000000 });
  });

  // Le total est recalculé depuis la base, pas depuis l'écran : c'est ce qui
  // empêche deux paiements simultanés de s'écraser.
  test('le total cumule le paiement déjà en base, relu dans la transaction', async () => {
    opEnBase = { ...ops()[3] };   // porte déjà 400 000
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0004/SP');
    await saisirPaiement(600000);
    await confirmer();
    await waitFor(() => expect(mockTxUpdate).toHaveBeenCalled());
    expect(ecriturePaiement()).toMatchObject({ statut: 'PAYE', totalPaye: 1000000 });
    expect(ecriturePaiement().paiements).toHaveLength(2);
  });

  test('un paiement supérieur au reste demande confirmation avant tout', async () => {
    opEnBase = { ...ops()[2], paiements: [] };
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0003/SP');
    await saisirPaiement(1500000);
    expect(await screen.findByText('Dépassement')).toBeInTheDocument();
    expect(mockTxUpdate).not.toHaveBeenCalled();
  });

  // Un trop-perçu doit être signalé : il appelle un reversement. L'OP reste en
  // « payé partiel » exprès, pour rester visible.
  test('un trop-perçu est signalé à l\'utilisateur', async () => {
    opEnBase = { ...ops()[2], paiements: [] };
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0003/SP');
    await saisirPaiement(1500000);
    await confirmer();
    await waitFor(() => expect(mockTxUpdate).toHaveBeenCalled());
    expect(ecriturePaiement().statut).toBe('PAYE_PARTIEL');
    expect(await screen.findByText(/en trop/)).toBeInTheDocument();
  });

  test('un montant négatif est traité comme un reversement', async () => {
    opEnBase = { ...ops()[3] };
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0004/SP');
    await saisirPaiement(-100000);
    expect(await screen.findByText('Reversement')).toBeInTheDocument();
  });

  test('annuler le dernier paiement ramène l\'OP à « transmis »', async () => {
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0004/SP');
    await userEvent.click(screen.getByText(/Annuler dernier paiement/i));
    await confirmer();
    await waitFor(() => expect(mockUpdateDoc).toHaveBeenCalled());
    expect(mockUpdateDoc.mock.calls[0][1]).toMatchObject({ statut: 'TRANSMIS_AC', totalPaye: 0 });
  });
});

describe('Circuit AC — la décision de l\'Agent Comptable', () => {
  test('une décision sans motif est refusée, et rien n\'est écrit', async () => {
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0003/SP');
    await userEvent.click(boutonAction(/^Valider$/));
    expect(await refus('Erreur')).toBeInTheDocument();
    expect(mockCommit).not.toHaveBeenCalled();
  });

  test('un différé motivé enregistre la date et le motif', async () => {
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0003/SP');
    await userEvent.click(screen.getByText('Différer'));
    await userEvent.type(screen.getByPlaceholderText(/Motif de la décision/), 'Compte clôturé');
    await userEvent.click(boutonAction(/^Valider$/));
    await confirmer();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());
    expect(mockBatchUpdate.mock.calls[0][1]).toMatchObject({
      statut: 'DIFFERE_AC', motifDiffere: 'Compte clôturé',
    });
  });

  test('un rejet crée une écriture inverse du montant', async () => {
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0003/SP');
    await userEvent.click(screen.getByText('Rejeter'));
    await userEvent.type(screen.getByPlaceholderText(/Motif de la décision/), 'Bénéficiaire inconnu');
    await userEvent.click(boutonAction(/^Valider$/));
    await confirmer();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());
    const clone = mockBatchSet.mock.calls[0][1];
    expect(clone).toMatchObject({ type: 'REJET', numero: 'N°0003/SP-R', opOriginalId: 'op3' });
    expect(clone.montant).toBe(-1000000);
  });
});

describe('Circuit AC — l\'archivage', () => {
  test('un OP non soldé ne peut pas être archivé, et la page le dit', async () => {
    render(<PageCircuitAC />);
    await ouvrirFiche('N° 0004/SP');
    expect(screen.getByText(/Impossible/)).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText(/BOX-/), 'BOX-2026-001');
    expect(boutonAction(/^Archiver/)).toBeDisabled();
  });
});

describe('Circuit AC — le suivi des différés', () => {
  test('un différé AC est listé avec son motif', async () => {
    render(<PageCircuitAC />);
    await allerA('Suivi');
    expect(screen.getByText('Compte à vérifier')).toBeInTheDocument();
  });

  // Côté AC aussi, réintroduire c'est retransmettre : la nouvelle date devient
  // la date de transmission à l'AC, et le différé rejoint l'historique.
  test('réintroduire redate la transmission AC et conserve le différé', async () => {
    render(<PageCircuitAC />);
    await allerA('Suivi');
    await userEvent.click(within(ligneDe('N° 0005/SP')).getByRole('checkbox'));
    await userEvent.click(boutonAction(/^Réintroduire \(1\)/));
    await confirmer();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());

    const ecriture = mockBatchUpdate.mock.calls[0][1];
    expect(ecriture.statut).toBe('TRANSMIS_AC');
    expect(ecriture.dateTransmissionAC).toBe(ecriture.dateReintroduction);
    expect(ecriture.historiqueDifferes[0]).toMatchObject({ motifDiffere: 'Compte à vérifier', type: 'AC' });
    expect(ecriture.dateDiffere).toBeNull();
  });

  test('la flèche d\'annulation annonce qu\'elle efface', async () => {
    render(<PageCircuitAC />);
    await allerA('Suivi');
    expect(screen.getByTitle(/efface la date et le motif/)).toBeInTheDocument();
  });
});

describe('Circuit AC — cocher une ligne', () => {
  test('cliquer la case à cocher coche la ligne', async () => {
    render(<PageCircuitAC />);
    await userEvent.click(within(ligneDe('N° 0001/SP')).getByRole('checkbox'));
    expect(within(ligneDe('N° 0001/SP')).getByRole('checkbox')).toBeChecked();
  });
});

// ==================== ANNULER UN REJET DE L'AC ====================
// Mêmes règles que côté CF : la trace du rejet est conservée, son OP de rejet
// est supprimé dans le même lot, et le geste réclame le mot de passe
// administrateur. Une particularité ici : le visa du CF est acquis, un rejet de
// l'AC ne le remet pas en cause — l'annulation ne doit donc pas l'effacer.
describe('Circuit AC — annuler un rejet', () => {
  const ouvrirAnnulationRejet = async () => {
    await allerA('Suivi');
    await userEvent.click(screen.getByText('Rejetés'));
    await userEvent.click(screen.getByTitle(/Annuler le rejet/));
  };

  test('l\'avertissement annonce la trace conservée et le négatif supprimé', async () => {
    render(<PageCircuitAC />);
    await ouvrirAnnulationRejet();
    expect(await screen.findByText(/CONSERVÉ dans l'historique des rejets/)).toBeInTheDocument();
    expect(screen.getByText(/sera mis à la corbeille/)).toBeInTheDocument();
  });

  test('un mauvais mot de passe refuse l\'annulation, et n\'écrit rien', async () => {
    render(<PageCircuitAC />);
    await ouvrirAnnulationRejet();
    await confirmerAvecMotDePasse('faux');
    expect(await refus('Erreur')).toBeInTheDocument();
    expect(mockBatchUpdate).not.toHaveBeenCalled();
  });

  test('le rejet est conservé dans l\'historique de l\'OP', async () => {
    render(<PageCircuitAC />);
    await ouvrirAnnulationRejet();
    await confirmerAvecMotDePasse();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());

    const ecriture = ecrituresOps().find(e => e.id === 'op7');
    expect(ecriture.statut).toBe('TRANSMIS_AC');
    expect(ecriture.historiqueRejets[0]).toMatchObject({
      dateRejet: '2026-04-02', motifRejet: 'Imputation erronée', dateAnnulation: aujourdhui, type: 'AC',
    });
    expect(ecriture.dateRejet).toBeNull();
  });

  test('l\'OP de rejet part à la corbeille dans le même lot', async () => {
    render(<PageCircuitAC />);
    await ouvrirAnnulationRejet();
    await confirmerAvecMotDePasse();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());
    expect(ecrituresOps().find(e => e.id === 'op7r')).toMatchObject({ statut: 'SUPPRIME' });
  });

  // firestore.rules porte « allow delete: if false » sur ops : un lot qui tente
  // un delete est refusé EN ENTIER.
  test('aucune suppression n\'est tentée : les règles l\'interdisent', async () => {
    render(<PageCircuitAC />);
    await ouvrirAnnulationRejet();
    await confirmerAvecMotDePasse();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());
    expect(mockBatchDelete).not.toHaveBeenCalled();
  });

  // Le rejet venait de l'AC : le visa du CF reste acquis, sinon l'OP
  // repartirait bien plus loin en arrière qu'il ne doit.
  test('le visa du CF et le bordereau ne sont pas touchés', async () => {
    render(<PageCircuitAC />);
    await ouvrirAnnulationRejet();
    await confirmerAvecMotDePasse();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());
    const ecriture = ecrituresOps().find(e => e.id === 'op7');
    expect(ecriture).not.toHaveProperty('dateVisaCF');
    expect(ecriture).not.toHaveProperty('bordereauAC');
  });
});

// ==================== RATTACHEMENT À UN BORDEREAU ====================
// Mêmes règles que côté CF : le bordereau liste l'OP, l'OP porte le numéro du
// bordereau, et les deux doivent toujours concorder. Ces quatre gestes les
// écrivaient en allers-retours séparés : une panne entre les deux laissait le
// bordereau compter un OP qui s'ignorait, libre de partir sur un SECOND
// bordereau. Un seul lot : la base applique tout, ou rien.
describe('Circuit AC — bordereau et OP écrits ensemble', () => {
  // op4 est payé à moitié, ce qui verrouille le bordereau : on le ramène à
  // « transmis » pour pouvoir le modifier.
  const ouvrirLeBordereau = async () => {
    mockContexte.ops = ops().map(o => o.id === 'op4'
      ? { ...o, statut: 'TRANSMIS_AC', paiements: [] }
      : o);
    render(<PageCircuitAC />);
    await allerA('Bordereaux');
    await userEvent.click(screen.getByTitle('Modifier'));
    await screen.findByText(/Gestion Bordereau AC/);
  };

  const ecritures = () => mockBatchUpdate.mock.calls.map(([ref, data]) => ({ id: ref.id, ...data }));

  test('ajouter un OP écrit le bordereau et l\'OP dans le même lot', async () => {
    await ouvrirLeBordereau();
    await userEvent.click(screen.getAllByTitle('Ajouter')[0]);
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());

    expect(ecritures()).toHaveLength(2);
    expect(ecritures().find(e => e.id === 'bt1')).toMatchObject({ nbOps: 3 });
    expect(ecritures().find(e => e.id !== 'bt1')).toMatchObject({ bordereauAC: 'BT-AC-0001/PIF2-SP/2026' });
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  test('retirer un OP écrit le bordereau et l\'OP dans le même lot', async () => {
    await ouvrirLeBordereau();
    await userEvent.click(screen.getAllByTitle('Retirer')[0]);
    await confirmer();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());

    expect(ecritures()).toHaveLength(2);
    expect(ecritures().find(e => e.id === 'bt1')).toMatchObject({ nbOps: 1 });
    expect(ecritures().find(e => e.id !== 'bt1')).toMatchObject({ bordereauAC: null, statut: 'VISE_CF' });
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  test('renuméroter réécrit le bordereau et TOUS ses OP dans le même lot', async () => {
    await ouvrirLeBordereau();
    const champ = screen.getByDisplayValue('BT-AC-0001/PIF2-SP/2026');
    await userEvent.clear(champ);
    await userEvent.type(champ, 'BT-AC-0007/PIF2-SP/2026');
    await userEvent.click(screen.getByText('Sauver'));
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());

    expect(ecritures()).toHaveLength(3);   // le bordereau + ses deux OP
    expect(ecritures().filter(e => e.id !== 'bt1').map(e => e.id).sort()).toEqual(['op3', 'op4']);
    expect(ecritures().filter(e => e.id !== 'bt1').every(e => e.bordereauAC === 'BT-AC-0007/PIF2-SP/2026')).toBe(true);
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  test('corriger la date de transmission réécrit le bordereau et TOUS ses OP dans le même lot', async () => {
    await ouvrirLeBordereau();
    fireEvent.change(screen.getByDisplayValue('2026-03-12'), { target: { value: '2026-03-18' } });
    await userEvent.click(screen.getByText('Sauver Date'));
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());

    expect(ecritures()).toHaveLength(3);
    expect(ecritures().find(e => e.id === 'bt1')).toMatchObject({ dateTransmission: '2026-03-18' });
    expect(ecritures().filter(e => e.id !== 'bt1').every(e => e.dateTransmissionAC === '2026-03-18')).toBe(true);
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });
});

// Voir la note du même test côté CF : le bouton effaçait des rattachements
// valides dès qu'un exercice clos avait été consulté.
test('le bouton « Actualiser » n\'existe plus', async () => {
  render(<PageCircuitAC />);
  expect(screen.queryByText('Actualiser')).not.toBeInTheDocument();
});

// Voir la note du même bloc côté CF : un fantôme retiré d'un bordereau ne doit
// pas retrouver le statut « visé par le CF » au passage.
describe('Circuit AC — retirer un OP à la corbeille', () => {
  const retirerLeFantome = async () => {
    mockContexte.ops = ops().map(o => {
      if (o.id === 'op3') return { ...o, statut: 'SUPPRIME' };
      if (o.id === 'op4') return { ...o, statut: 'TRANSMIS_AC', paiements: [] };
      return o;
    });
    render(<PageCircuitAC />);
    await allerA('Bordereaux');
    await userEvent.click(screen.getByTitle('Modifier'));
    await screen.findByText(/Gestion Bordereau AC/);
    await userEvent.click(screen.getAllByTitle('Retirer')[0]);
    await confirmer();
    await waitFor(() => expect(mockCommit).toHaveBeenCalled());
    return mockBatchUpdate.mock.calls.map(([ref, data]) => ({ id: ref.id, ...data }));
  };

  test('le retrait détache l\'OP sans le ressusciter', async () => {
    const ecritures = await retirerLeFantome();
    const op = ecritures.find(e => e.id === 'op3');
    expect(op).toMatchObject({ bordereauAC: null });
    expect(op).not.toHaveProperty('statut');
  });
});

// Le bordereau s'ouvrait dans une nouvelle fenêtre. Les bloqueurs de fenêtres
// surgissantes l'arrêtent SANS RIEN DIRE : le bouton paraissait mort, et rien
// n'indiquait pourquoi. Le document s'affiche maintenant dans la page même.
describe('Circuit AC — l\'aperçu du bordereau', () => {
  const apercu = () => screen.queryByTitle('Aperçu du bordereau');

  const ouvrirApercu = async () => {
    await allerA('Bordereaux');
    await userEvent.click(screen.getAllByTitle('Imprimer')[0]);
  };

  test('le bordereau s\'affiche dans la page, sans ouvrir de fenêtre', async () => {
    const ouvrirFenetre = jest.spyOn(window, 'open').mockImplementation(() => null);
    render(<PageCircuitAC />);
    await ouvrirApercu();
    expect(apercu()).toBeInTheDocument();
    expect(ouvrirFenetre).not.toHaveBeenCalled();
    ouvrirFenetre.mockRestore();
  });

  test('l\'impression est proposée depuis le panneau', async () => {
    render(<PageCircuitAC />);
    await ouvrirApercu();
    expect(screen.getByText('Imprimer')).toBeInTheDocument();
  });

  test('le panneau se referme', async () => {
    render(<PageCircuitAC />);
    await ouvrirApercu();
    await userEvent.click(screen.getByText('Fermer'));
    expect(apercu()).not.toBeInTheDocument();
  });

  // Ce bouton devient le seul chemin d'impression : s'il échouait, plus rien
  // ne permettrait d'imprimer un bordereau.
  test('si le cadre refuse d\'imprimer, la fenêtre séparée prend le relais', async () => {
    const fausseFenetre = { document: { write: jest.fn(), close: jest.fn() } };
    const ouvrirFenetre = jest.spyOn(window, 'open').mockImplementation(() => fausseFenetre);
    render(<PageCircuitAC />);
    await ouvrirApercu();
    apercu().contentWindow.print = () => { throw new Error('impression refusée'); };
    await userEvent.click(screen.getByText('Imprimer'));
    expect(fausseFenetre.document.write).toHaveBeenCalled();
    ouvrirFenetre.mockRestore();
  });
});

// Une seule case de recherche cherchait le même texte dans plusieurs champs à
// la fois : retrouver un OP précis dans une liste longue, ou traiter d'abord
// les gros montants, demandait de faire défiler. Les critères sont désormais
// séparés, et les colonnes se trient.
describe('Circuit AC — filtrer et trier l\'écran de retour', () => {
  const allerAuRetour = async () => {
    render(<PageCircuitAC />);
    await allerA('Paiement');
  };

  const numerosAffiches = () => screen.getAllByText(/N° ?\d{4}/).map(e => e.textContent.trim());

  test('les cinq critères sont proposés', async () => {
    await allerAuRetour();
    expect(screen.getByLabelText('N° OP')).toBeInTheDocument();
    expect(screen.getByLabelText('TYPE')).toBeInTheDocument();
    expect(screen.getByLabelText('BÉNÉFICIAIRE')).toBeInTheDocument();
    expect(screen.getByLabelText('MONTANT MIN')).toBeInTheDocument();
    expect(screen.getByLabelText('MONTANT MAX')).toBeInTheDocument();
  });

  test('filtrer par numéro restreint la liste', async () => {
    await allerAuRetour();
    const avant = numerosAffiches().length;
    await userEvent.type(screen.getByLabelText('N° OP'), numerosAffiches()[0].replace(/\D/g, '').slice(0, 4));
    expect(numerosAffiches().length).toBeLessThanOrEqual(avant);
    expect(numerosAffiches().length).toBeGreaterThan(0);
  });

  // Une liste vide doit se distinguer d'une absence d'OP : sinon on croit que
  // le circuit est vide alors que le critère est trop étroit.
  test('un filtre sans résultat le dit, et s\'efface', async () => {
    await allerAuRetour();
    await userEvent.type(screen.getByLabelText('N° OP'), 'ZZZZ');
    expect(screen.getByText('Aucun OP')).toBeInTheDocument();
    expect(screen.getByText('Effacer les filtres')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Effacer les filtres'));
    expect(screen.queryByText('Aucun OP')).not.toBeInTheDocument();
  });

  test('le nombre affiché est rappelé dès qu\'un filtre est actif', async () => {
    await allerAuRetour();
    expect(screen.queryByText(/OP affiché/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('N° OP'), '0');
    expect(screen.getByText(/OP affiché/)).toBeInTheDocument();
  });

  test('cliquer une colonne la trie, puis inverse le sens', async () => {
    await allerAuRetour();
    // On trie sur le numéro : il est unique, donc l'inversion est exacte.
    // Deux OP de même montant resteraient dans le même ordre relatif.
    const entete = screen.getByTitle('Trier par n° op');
    await userEvent.click(entete);
    const croissant = numerosAffiches();
    await userEvent.click(entete);
    expect(numerosAffiches()).toEqual([...croissant].reverse());
  });
});
