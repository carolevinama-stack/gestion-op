import {
  listeApresAjout, listeApresRetrait, majApresAjout, majApresRetrait, retraitLaisseraitVide,
  majOpRattachee, bordereauDejaTransmis,
} from './bordereauOps';

// ==================== COMPOSITION D'UN BORDEREAU ====================
// Plusieurs OP se sont retrouvés bloqués dans le circuit : ils portaient le
// numéro d'un bordereau qui ne les listait pas. La cause est une écriture qui
// réécrit la LISTE ENTIÈRE des OP d'un bordereau à partir de la copie affichée
// à l'écran — ce qui efface ce qu'un autre poste vient d'y ajouter.
//
// Ces fonctions calculent la nouvelle liste à partir de la version RELUE EN
// BASE. Les tests portent donc sur ce point précis : ce que donne le calcul
// quand la base a changé depuis l'affichage.

const maintenant = '2026-12-28T10:00:00.000Z';

describe('Ajouter un OP', () => {
  test('l\'OP rejoint la liste, le compte et le total suivent', () => {
    const maj = majApresAjout({ opsIds: ['a', 'b'], totalMontant: 300 }, 'c', 250, maintenant);
    expect(maj).toEqual({ opsIds: ['a', 'b', 'c'], nbOps: 3, totalMontant: 550, updatedAt: maintenant });
  });

  // LE CAS QUI A BLOQUÉ LES OP. La fenêtre affiche [a, b] ; entre-temps un
  // autre poste a ajouté « z ». Le calcul doit partir de la base, pas de
  // l'écran : « z » doit survivre.
  test('un OP ajouté entre-temps par quelqu\'un d\'autre n\'est pas effacé', () => {
    const enBase = { opsIds: ['a', 'b', 'z'], totalMontant: 800 };
    const maj = majApresAjout(enBase, 'c', 250, maintenant);
    expect(maj.opsIds).toEqual(['a', 'b', 'z', 'c']);
    expect(maj.nbOps).toBe(4);
  });

  // Deux clics, ou deux postes qui ajoutent le même OP : il ne doit figurer
  // qu'une fois, et ne compter qu'une fois dans le total.
  test('un OP déjà présent n\'est ni dupliqué ni compté deux fois', () => {
    const maj = majApresAjout({ opsIds: ['a', 'b'], totalMontant: 300 }, 'b', 100, maintenant);
    expect(maj.opsIds).toEqual(['a', 'b']);
    expect(maj.totalMontant).toBe(300);
  });

  // Le total se corrige par différence : refaire la somme sur la liste
  // demanderait tous les OP en mémoire, or ceux d'un autre exercice n'y sont
  // pas et compteraient pour zéro.
  test('le total part de celui enregistré, jamais d\'une somme refaite', () => {
    const maj = majApresAjout({ opsIds: ['inconnu'], totalMontant: 1000000 }, 'c', 250, maintenant);
    expect(maj.totalMontant).toBe(1000250);
  });

  test('un bordereau encore vide accepte son premier OP', () => {
    expect(majApresAjout({}, 'a', 500, maintenant)).toMatchObject({ opsIds: ['a'], nbOps: 1, totalMontant: 500 });
  });

  test('un montant illisible ne détruit pas le total', () => {
    expect(majApresAjout({ opsIds: [], totalMontant: 300 }, 'a', undefined, maintenant).totalMontant).toBe(300);
  });
});

describe('Retirer un OP', () => {
  test('l\'OP quitte la liste, le compte et le total suivent', () => {
    const maj = majApresRetrait({ opsIds: ['a', 'b', 'c'], totalMontant: 550 }, 'b', 250, maintenant);
    expect(maj).toEqual({ opsIds: ['a', 'c'], nbOps: 2, totalMontant: 300, updatedAt: maintenant });
  });

  test('un OP ajouté entre-temps par quelqu\'un d\'autre n\'est pas effacé non plus', () => {
    const maj = majApresRetrait({ opsIds: ['a', 'b', 'z'], totalMontant: 800 }, 'b', 250, maintenant);
    expect(maj.opsIds).toEqual(['a', 'z']);
  });

  // Si l'OP a déjà été retiré par quelqu'un d'autre, le retirer une seconde
  // fois ne doit pas soustraire son montant deux fois.
  test('retirer un OP absent ne touche pas au total', () => {
    const maj = majApresRetrait({ opsIds: ['a'], totalMontant: 300 }, 'z', 250, maintenant);
    expect(maj.opsIds).toEqual(['a']);
    expect(maj.totalMontant).toBe(300);
  });
});

describe('Un bordereau ne devient pas vide', () => {
  // La règle doit être vérifiée sur la version relue : l'écran peut montrer
  // trois OP alors que la base n'en a plus qu'un.
  test('retirer le dernier OP est refusé', () => {
    expect(retraitLaisseraitVide({ opsIds: ['a'] }, 'a')).toBe(true);
  });

  test('retirer l\'un de plusieurs est permis', () => {
    expect(retraitLaisseraitVide({ opsIds: ['a', 'b'] }, 'a')).toBe(false);
  });

  test('retirer un OP qui n\'y est pas ne vide rien', () => {
    expect(retraitLaisseraitVide({ opsIds: ['a'] }, 'z')).toBe(false);
  });
});

describe('Les listes résistent aux données abîmées', () => {
  test('liste absente', () => {
    expect(listeApresAjout(undefined, 'a')).toEqual(['a']);
    expect(listeApresRetrait(undefined, 'a')).toEqual([]);
  });

  test('entrées vides écartées', () => {
    expect(listeApresAjout(['a', null, ''], 'b')).toEqual(['a', 'b']);
    expect(listeApresRetrait(['a', null, 'b'], 'a')).toEqual(['b']);
  });
});

// ==================== L'ÉTAT DE L'OP SUIT CELUI DU BORDEREAU ====================
// Le défaut vécu : un OP ajouté à un bordereau DÉJÀ TRANSMIS ne recevait que
// le numéro du bordereau, pas le statut. Il restait « En cours » sur un
// bordereau parti — donc invisible dans la file d'attente (il porte un
// bordereau) ET dans l'écran de retour (il n'est pas transmis). Il figurait
// pourtant bien sur le bordereau, et la Liste des OP l'affichait « En cours ».
describe('Un OP rejoint un bordereau dans l\'état du bordereau', () => {
  const maintenant = '2026-12-28T10:00:00.000Z';
  const options = { type: 'CF', champBordereau: 'bordereauCF', maintenant };

  test('sur un bordereau encore en préparation, l\'OP garde son statut', () => {
    const maj = majOpRattachee({ numero: 'BT-CF-012', statut: 'EN_COURS' }, options);
    expect(maj).toEqual({ bordereauCF: 'BT-CF-012', updatedAt: maintenant });
    expect(maj.statut).toBeUndefined();
  });

  // LE CAS QUI A BLOQUÉ L'OP.
  test('sur un bordereau déjà transmis, l\'OP part avec lui, à sa date', () => {
    const maj = majOpRattachee({ numero: 'BT-CF-012', statut: 'ENVOYE', dateTransmission: '2026-12-20' }, options);
    expect(maj).toMatchObject({ bordereauCF: 'BT-CF-012', statut: 'TRANSMIS_CF', dateTransmissionCF: '2026-12-20' });
  });

  // Un bordereau peut porter une date de transmission sans que son statut ait
  // été mis à jour : la date fait foi elle aussi.
  test('une date de transmission suffit à dire que le bordereau est parti', () => {
    expect(majOpRattachee({ numero: 'BT', dateTransmission: '2026-12-20' }, options).statut).toBe('TRANSMIS_CF');
  });

  test('côté AC, c\'est le statut et la date de l\'AC qui sont posés', () => {
    const maj = majOpRattachee({ numero: 'BT-AC-004', statut: 'ENVOYE', dateTransmission: '2026-12-22' },
      { type: 'AC', champBordereau: 'bordereauAC', maintenant });
    expect(maj).toMatchObject({ bordereauAC: 'BT-AC-004', statut: 'TRANSMIS_AC', dateTransmissionAC: '2026-12-22' });
    // Le circuit CF n'est pas touché.
    expect(maj.bordereauCF).toBeUndefined();
  });

  test('bordereauDejaTransmis ne se trompe pas sur un bordereau en préparation', () => {
    expect(bordereauDejaTransmis({ statut: 'EN_COURS' })).toBe(false);
    expect(bordereauDejaTransmis(null)).toBe(false);
  });
});
