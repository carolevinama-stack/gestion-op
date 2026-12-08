// ==================== COMPTEUR DE LECTURES ====================
// Firestore facture chaque document lu, et rien dans l'application ne dit
// combien elle en lit. Trois dépassements de quota ont été diagnostiqués en
// lisant le code et en raisonnant : deux fois juste, une fois à côté. Ce
// compteur remplace le raisonnement par la mesure.
//
// Il ne lit RIEN et n'écrit RIEN : il note au passage ce que les lectures déjà
// faites ont ramené. Tout est en mémoire et disparaît en rechargeant la page —
// c'est voulu, il décrit la session en cours.
//
// `depuisLeCache` est l'information décisive. Firestore ne facture que ce qui
// vient du serveur : une mémoire locale qui fonctionne rend la plupart des
// chargements gratuits. Si tout arrive du serveur à chaque ouverture, la
// mémoire locale ne fonctionne pas, et c'est là qu'est la dépense.
const lectures = [];
const debutSession = Date.now();

// `modifies` : le nombre de documents qui ont réellement CHANGÉ dans cette
// réponse. C'est l'information la plus proche de ce qui est facturé quand une
// écoute reprend après un rechargement : Firestore renvoie alors l'ensemble
// des documents depuis la mémoire locale, mais ne fait payer que la différence.
// Sans cette colonne, une écoute qui reprend bien paraît aussi chère qu'un
// premier chargement — et on corrigerait le mauvais problème.
export const noterLecture = (source, nombre, depuisLeCache = null, modifies = null) => {
  if (!source || !Number.isFinite(nombre)) return;
  lectures.push({ source, nombre, depuisLeCache, modifies, instant: Date.now() });
};

export const lecturesDeLaSession = () => {
  const parSource = new Map();
  lectures.forEach(({ source, nombre, depuisLeCache, modifies }) => {
    const ligne = parSource.get(source) || { source, documents: 0, appels: 0, duServeur: 0, duCache: 0, modifies: 0 };
    ligne.documents += nombre;
    ligne.appels += 1;
    if (depuisLeCache === true) ligne.duCache += nombre;
    if (depuisLeCache === false) ligne.duServeur += nombre;
    if (Number.isFinite(modifies)) ligne.modifies += modifies;
    parSource.set(source, ligne);
  });
  const lignes = [...parSource.values()].sort((a, b) => b.documents - a.documents);
  return {
    total: lignes.reduce((s, l) => s + l.documents, 0),
    totalServeur: lignes.reduce((s, l) => s + l.duServeur, 0),
    totalCache: lignes.reduce((s, l) => s + l.duCache, 0),
    totalModifies: lignes.reduce((s, l) => s + l.modifies, 0),
    minutes: Math.max(1, Math.round((Date.now() - debutSession) / 60000)),
    lignes,
  };
};

export const oublierLectures = () => { lectures.length = 0; };
