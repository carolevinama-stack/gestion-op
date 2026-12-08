import { noterLecture, lecturesDeLaSession, oublierLectures } from './compteurLectures';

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
