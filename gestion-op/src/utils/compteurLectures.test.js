import { noterLecture, lecturesDeLaSession, lecturesDuJour, oublierLectures, oublierLecturesDuJour } from './compteurLectures';

// ==================== COMPTEUR DE LECTURES ====================
// Trois dépassements du quota Firebase ont été diagnostiqués en lisant le code
// et en raisonnant. Deux fois juste, une fois à côté. Ce compteur remplace le
// raisonnement par la mesure — encore faut-il qu'il compte juste, et surtout
// qu'il sépare ce qui est facturé de ce qui ne l'est pas.

beforeEach(() => oublierLectures());

describe('Compteur de lectures — ce qu\'il mesure', () => {
  test('les lectures d\'une même origine s\'additionnent', () => {
    noterLecture('OP', 300, false);
    noterLecture('OP', 12, false);
    const { lignes, total } = lecturesDeLaSession();
    expect(total).toBe(312);
    expect(lignes[0]).toMatchObject({ source: 'OP', documents: 312, appels: 2 });
  });

  // La distinction qui décide de tout : Firestore ne facture pas ce qui vient
  // de la mémoire locale du navigateur.
  test('le facturé et le gratuit sont comptés séparément', () => {
    noterLecture('Bénéficiaires', 315, false); // du serveur : facturé
    noterLecture('Bénéficiaires', 315, true);  // de la mémoire : gratuit
    const { totalServeur, totalCache, total } = lecturesDeLaSession();
    expect(totalServeur).toBe(315);
    expect(totalCache).toBe(315);
    expect(total).toBe(630);
  });

  test('les origines les plus lourdes viennent en tête', () => {
    noterLecture('Petite', 5, false);
    noterLecture('Énorme', 4000, false);
    noterLecture('Moyenne', 300, false);
    expect(lecturesDeLaSession().lignes.map(l => l.source)).toEqual(['Énorme', 'Moyenne', 'Petite']);
  });

  // Une lecture dont on ignore la provenance ne doit pas être comptée comme
  // gratuite : ce serait rassurant à tort.
  test('une provenance inconnue n\'est comptée ni facturée ni gratuite', () => {
    noterLecture('Origine inconnue', 50);
    const { total, totalServeur, totalCache } = lecturesDeLaSession();
    expect(total).toBe(50);
    expect(totalServeur).toBe(0);
    expect(totalCache).toBe(0);
  });
});

describe('Compteur de lectures — il ne doit jamais gêner', () => {
  // Il est appelé depuis le chemin critique de l'application : une erreur ici
  // casserait le chargement des données. Il encaisse tout en silence.
  test('une mesure absurde est ignorée, sans erreur', () => {
    expect(() => {
      noterLecture('', 10);
      noterLecture('Sans nombre');
      noterLecture('Pas un nombre', NaN);
      noterLecture(null, 5);
    }).not.toThrow();
    expect(lecturesDeLaSession().total).toBe(0);
  });

  test('zéro document est une mesure valable : la lecture a bien eu lieu', () => {
    noterLecture('Exercices antérieurs', 0, false);
    expect(lecturesDeLaSession().lignes[0]).toMatchObject({ documents: 0, appels: 1 });
  });

  test('sans aucune lecture, le tableau est vide et non en erreur', () => {
    expect(lecturesDeLaSession()).toMatchObject({ total: 0, lignes: [] });
  });
});

// Quand une écoute reprend après un rechargement, Firestore renvoie TOUS les
// documents — depuis la mémoire locale — mais ne fait payer que ceux qui ont
// changé. Sans cette distinction, une écoute qui reprend parfaitement bien
// paraît aussi coûteuse qu'un premier chargement, et on corrigerait le mauvais
// problème.
describe('Compteur de lectures — ce qui a réellement changé', () => {
  beforeEach(() => oublierLectures());

  test('les documents changés sont comptés à part du volume renvoyé', () => {
    noterLecture('OP', 1182, false, 1182); // premier chargement : tout est nouveau
    noterLecture('OP', 1182, false, 3);    // reprise : trois OP ont bougé
    const { lignes, totalModifies } = lecturesDeLaSession();
    expect(lignes[0].documents).toBe(2364);
    expect(totalModifies).toBe(1185);
    expect(lignes[0].modifies).toBe(1185);
  });

  test('une lecture sans cette information ne fausse pas le total', () => {
    noterLecture('Budgets', 4, false);
    expect(lecturesDeLaSession().totalModifies).toBe(0);
  });
});

// Le compte d'une page ouverte ne dit rien d'une journée de travail : il
// disparaît à chaque rechargement, alors que le quota, lui, se compte par
// jour. Ce cumul-ci survit aux rechargements.
describe('Compteur de lectures — le cumul de la journée', () => {
  beforeEach(() => {
    oublierLectures();
    oublierLecturesDuJour();
  });

  test('les lectures s\'accumulent par origine', () => {
    noterLecture('OP', 1182, false);
    noterLecture('OP', 11, false);
    noterLecture('Journal consulté', 500, false);
    const { total, totalServeur, lignes } = lecturesDuJour();
    expect(total).toBe(1693);
    expect(totalServeur).toBe(1693);
    // Ce qui coûte vient en tête : c'est là qu'on cherche.
    expect(lignes[0].source).toBe('OP');
  });

  // La mémoire locale ne coûte rien : elle ne doit pas gonfler la colonne qui
  // sert à expliquer la facture.
  test('ce qui vient de la mémoire ne compte pas comme facturé', () => {
    noterLecture('OP', 1182, true);
    const { total, totalServeur } = lecturesDuJour();
    expect(total).toBe(1182);
    expect(totalServeur).toBe(0);
  });

  test('le cumul repart à zéro quand la date change', () => {
    noterLecture('OP', 100, false);
    const veille = JSON.parse(window.localStorage.getItem('lectures_du_jour_v1'));
    window.localStorage.setItem('lectures_du_jour_v1', JSON.stringify({ ...veille, date: '2020-01-01' }));
    expect(lecturesDuJour().total).toBe(0);
  });

  // Mode privé, données effacées : l'écran doit s'afficher quand même.
  test('une mémoire indisponible ne fait rien échouer', () => {
    const refuse = () => { throw new Error('mode privé'); };
    const ecrire = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    const lire = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    expect(() => noterLecture('OP', 100, false)).not.toThrow();
    expect(lecturesDuJour()).toMatchObject({ total: 0, lignes: [] });
    // Le compte de la page, lui, continue de fonctionner.
    expect(lecturesDeLaSession().total).toBe(100);
    ecrire.mockRestore();
    lire.mockRestore();
  });
});
