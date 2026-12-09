import fs from 'fs';
import path from 'path';

// ==================== COÛT DU CHARGEMENT ====================
// Firebase facture CHAQUE document lu, et le forfait gratuit s'arrête à
// 50 000 lectures par jour. Au-delà, l'application se bloque jusqu'au
// lendemain — c'est arrivé le 9 septembre 2026, puis de nouveau fin novembre.
//
// Deux réglages évitent cela, et aucun ne se voit à l'écran : ils peuvent donc
// être défaits par inadvertance sans que personne ne s'en aperçoive, jusqu'au
// jour où le quota saute. Ces tests les verrouillent.
//
// Ils lisent le code source plutôt que de monter l'application : ce qu'on
// vérifie ici, c'est une façon d'écrire, pas un comportement à l'écran.

const lire = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');

// Les commentaires de ces fichiers racontent les incidents passés, et citent
// donc les tournures à ne plus employer. On ne vérifie que le code.
const sansCommentaires = (texte) => texte
  .split('\n')
  .filter(l => !l.trim().startsWith('//'))
  .join('\n');

// La mémoire locale est une particularité de Firebase, qui facture chaque
// document lu. La branche Supabase n'a pas de fichier firebase.js et pas de
// quota de lectures : ces deux vérifications n'y ont pas d'objet.
const avecFirebase = fs.existsSync(path.join(__dirname, '../firebase.js'));

(avecFirebase ? describe : describe.skip)('Mémoire locale du navigateur', () => {
  // Sans mémoire locale, chaque rechargement de page relit toute la base.
  test('la mémoire locale est déclarée à l\'initialisation', () => {
    expect(lire('../firebase.js')).toMatch(/persistentLocalCache/);
  });

  // enableIndexedDbPersistence ne fonctionne que sur UN onglet : dès qu'un
  // deuxième s'ouvrait, la mémoire se désactivait pour tout le monde. C'est la
  // cause du dépassement de septembre.
  test('elle est partagée entre les onglets, et non limitée à un seul', () => {
    const firebase = sansCommentaires(lire('../firebase.js'));
    expect(firebase).toMatch(/persistentMultipleTabManager/);
    expect(firebase).not.toMatch(/enableIndexedDbPersistence/);
  });
});

describe('Collections stables : écouteur, et non relecture', () => {
  const contexte = () => sansCommentaires(lire('./AppContext.js'));

  // Les bénéficiaires sont plus de trois cents. Les relire à chaque ouverture
  // de page coûtait autant que toute une journée de saisie.
  test('les bénéficiaires ne sont pas relus à chaque chargement', () => {
    const lignesGetDocs = contexte().split('\n').filter(l => l.includes('getDocs') && l.includes('beneficiaires'));
    expect(lignesGetDocs).toEqual([]);
  });

  test('les lignes budgétaires non plus', () => {
    const lignesGetDocs = contexte().split('\n').filter(l => l.includes('getDocs') && l.includes('lignesBudgetaires'));
    expect(lignesGetDocs).toEqual([]);
  });

  // Elles passent par un écouteur : avec la mémoire locale, un rechargement ne
  // redemande alors au serveur que ce qui a changé.
  test('les deux passent par un écouteur de collection stable', () => {
    const c = contexte();
    expect(c).toMatch(/ecouterCollectionStable\(\s*\n?\s*query\(collection\(db, 'beneficiaires'\)/);
    expect(c).toMatch(/ecouterCollectionStable\(\s*\n?\s*collection\(db, 'lignesBudgetaires'\)/);
  });

  // Un écouteur jamais arrêté reste branché après la déconnexion : il continue
  // de recevoir — et de faire payer — des mises à jour.
  test('chaque écouteur est arrêté au démontage', () => {
    expect(contexte()).toMatch(/arretsStables\.forEach\(arreter => arreter\(\)\)/);
  });
});

// ==================== HORODATAGE DES OP ====================
// La synchronisation incrémentale ne demande au serveur que les OP modifiés
// depuis la dernière fois. Tout repose donc sur une règle : CHAQUE écriture
// sur un OP doit poser une date de modification.
//
// Un oubli ne se verrait pas. L'écriture réussirait, l'écran de celui qui la
// fait serait juste — et la modification resterait invisible sur les autres
// postes, indéfiniment, sans message d'erreur. C'est exactement le genre de
// défaut qui dort des semaines. D'où ce test.
describe('Horodatage des écritures sur les OP', () => {
  const PAGES = ['PageNouvelOp.js', 'PageConsulterOp.js', 'PageCircuitCF.js', 'PageCircuitAC.js', 'PageListeOP.js', 'PageArchives.js'];

  // Ce que l'on écrit est soit un objet écrit sur place, soit une variable
  // préparée plus haut. Regarder « autour » de l'écriture ne suffit pas : un
  // updatedAt voisin, appartenant à une AUTRE écriture, ferait passer le test
  // à tort. On suit donc la variable jusqu'à sa déclaration.
  const objetALaPosition = (texte, debut) => {
    let profondeur = 0;
    for (let i = debut; i < texte.length; i += 1) {
      if (texte[i] === '{') profondeur += 1;
      else if (texte[i] === '}') {
        profondeur -= 1;
        if (profondeur === 0) return texte.slice(debut, i + 1);
      }
    }
    return texte.slice(debut);
  };

  // Tout ce qui définit la variable : sa déclaration, ses réaffectations, et
  // les champs posés un par un (upd.updatedAt = ...).
  const definitionDe = (texte, nom) => {
    const morceaux = [];
    const declaration = new RegExp(`(?:const|let|var)\\s+${nom}\\s*=\\s*\\{`, 'g');
    let trouve = declaration.exec(texte);
    while (trouve) {
      morceaux.push(objetALaPosition(texte, trouve.index + trouve[0].length - 1));
      trouve = declaration.exec(texte);
    }
    const champs = new RegExp(`${nom}\\.[A-Za-z]+\\s*=`, 'g');
    morceaux.push((texte.match(champs) || []).join('\n'));
    return morceaux.join('\n');
  };

  const ecrituresSansHorodatage = (fichier) => {
    const texte = sansCommentaires(lire(`../pages/${fichier}`));
    const ecriture = /(?:batch\.update|updateDoc)\(\s*doc\(\s*db\s*,\s*'ops'[^)]*\)\s*,\s*/g;
    const manquantes = [];
    let trouve = ecriture.exec(texte);
    while (trouve) {
      const suite = texte.slice(trouve.index + trouve[0].length);
      const ligne = texte.slice(0, trouve.index).split('\n').length;
      let ecrit;
      if (suite.trimStart().startsWith('{')) {
        ecrit = objetALaPosition(texte, trouve.index + trouve[0].length + (suite.length - suite.trimStart().length));
      } else {
        const nom = (suite.match(/^\s*([A-Za-z_$][\w$]*)/) || [])[1];
        ecrit = nom ? definitionDe(texte, nom) : '';
      }
      if (!ecrit.includes('updatedAt')) manquantes.push(`${fichier}:${ligne}`);
      trouve = ecriture.exec(texte);
    }
    return manquantes;
  };

  PAGES.filter(f => fs.existsSync(path.join(__dirname, '../pages/', f))).forEach(fichier => {
    test(`${fichier} : chaque écriture sur un OP pose une date de modification`, () => {
      expect(ecrituresSansHorodatage(fichier)).toEqual([]);
    });
  });
});

// La synchronisation elle-même : ces deux lignes ne se voient pas à l'écran.
// Si quelqu'un revenait à l'écoute complète, l'application fonctionnerait
// exactement pareil — et le quota sauterait de nouveau au bout d'un jour.
(avecFirebase ? describe : describe.skip)('Synchronisation incrémentale des OP', () => {
  const contexte = () => sansCommentaires(lire('AppContext.js'));

  test('la liste est d\'abord lue dans la mémoire locale', () => {
    expect(contexte()).toMatch(/getDocsFromCache/);
  });

  test('le serveur n\'est interrogé que sur les modifications', () => {
    expect(contexte()).toMatch(/where\('updatedAt', '>=', depuis\)/);
  });

  // Les bordereaux, eux, peuvent être supprimés pour de bon : une
  // synchronisation par date ne l'apprendrait jamais. Ils gardent donc leur
  // chargement complet, et ce test empêche de l'« optimiser » par erreur.
  test('les bordereaux gardent leur chargement complet', () => {
    expect(contexte()).toMatch(/onSnapshot\(btQuery/);
  });
});
