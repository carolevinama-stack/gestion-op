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
  ajouterAuCumul(source, nombre, depuisLeCache);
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

// ---------------------------------------------------------------------------
// LE CUMUL DE LA JOURNÉE
//
// Le compte ci-dessus disparaît à chaque rechargement : il décrit une page
// ouverte, pas une journée de travail. Or le quota, lui, se compte par jour et
// pour tout le monde. On garde donc un cumul dans la mémoire du navigateur,
// remis à zéro quand la date change.
//
// C'est un cumul PAR POSTE : chacun voit ce que son propre navigateur a
// demandé. Trois postes, trois cumuls à additionner pour retrouver le relevé
// de Firebase. Cette mémoire peut être vide ou refusée (navigation privée,
// données effacées) : chaque accès est protégé, et l'écran s'affiche sans.
const CLE_JOUR = 'lectures_du_jour_v1';

const aujourdhui = () => new Date().toISOString().slice(0, 10);

const lireCumul = () => {
  try {
    const brut = window.localStorage.getItem(CLE_JOUR);
    const lu = brut ? JSON.parse(brut) : null;
    if (!lu || lu.date !== aujourdhui()) return { date: aujourdhui(), parSource: {} };
    return lu;
  } catch (e) {
    return { date: aujourdhui(), parSource: {} };
  }
};

const ajouterAuCumul = (source, nombre, depuisLeCache) => {
  try {
    const cumul = lireCumul();
    const ligne = cumul.parSource[source] || { documents: 0, duServeur: 0, appels: 0 };
    ligne.documents += nombre;
    ligne.appels += 1;
    if (depuisLeCache === false) ligne.duServeur += nombre;
    cumul.parSource[source] = ligne;
    window.localStorage.setItem(CLE_JOUR, JSON.stringify(cumul));
  } catch (e) { /* mémoire indisponible : seul le compte de la page reste */ }
};

export const lecturesDuJour = () => {
  const cumul = lireCumul();
  const lignes = Object.entries(cumul.parSource)
    .map(([source, l]) => ({ source, ...l }))
    .sort((a, b) => b.duServeur - a.duServeur || b.documents - a.documents);
  return {
    date: cumul.date,
    total: lignes.reduce((s, l) => s + l.documents, 0),
    totalServeur: lignes.reduce((s, l) => s + l.duServeur, 0),
    lignes,
  };
};

export const oublierLecturesDuJour = () => {
  try { window.localStorage.removeItem(CLE_JOUR); } catch (e) { /* rien à faire */ }
};
