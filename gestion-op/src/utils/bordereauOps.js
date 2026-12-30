// ==================== COMPOSITION D'UN BORDEREAU ====================
// Ajouter ou retirer un OP d'un bordereau réécrit la LISTE ENTIÈRE de ses OP.
// Tant que cette liste est calculée à partir de la copie affichée à l'écran,
// deux personnes qui travaillent en même temps sur le même bordereau
// s'effacent l'une l'autre :
//
//   La fenêtre d'Awa s'est ouverte sur [1, 2, 3].
//   Koffi ajoute l'OP 4  →  la base contient [1, 2, 3, 4].
//   Awa ajoute l'OP 5    →  elle écrit [1, 2, 3, 5], calculé sur SA copie.
//
// L'OP 4 disparaît de la liste du bordereau — mais il porte toujours le numéro
// de ce bordereau. Il n'est donc plus nulle part : la file d'attente l'écarte
// (il porte un bordereau), le bordereau ne l'affiche pas (il n'est pas dans sa
// liste). C'est le défaut qui a bloqué plusieurs OP dans le circuit.
//
// La correction tient en un mot : la liste se calcule sur la version que la
// base contient À CET INSTANT, relue dans une transaction, et non sur celle
// qu'on a sous les yeux. Les fonctions ci-dessous sont la partie calculable de
// ce geste ; la relecture est faite par les pages.
//
// Le total, lui, se corrige par différence plutôt qu'en additionnant toute la
// liste : les OP d'un autre exercice ne sont pas en mémoire, et leur montant
// compterait pour zéro dans une somme refaite.

export const listeApresAjout = (opsIds, opId) => {
  const liste = (opsIds || []).filter(Boolean);
  return liste.includes(opId) ? liste : [...liste, opId];
};

export const listeApresRetrait = (opsIds, opId) =>
  (opsIds || []).filter(id => id && id !== opId);

const montantValide = (m) => {
  const v = parseFloat(m);
  return Number.isFinite(v) ? v : 0;
};

export const majApresAjout = (bordereauEnBase, opId, montantOp, maintenant) => {
  const opsIds = listeApresAjout(bordereauEnBase?.opsIds, opId);
  // Un OP déjà présent ne doit pas être compté deux fois dans le total.
  const dejaPresent = (bordereauEnBase?.opsIds || []).includes(opId);
  return {
    opsIds,
    nbOps: opsIds.length,
    totalMontant: montantValide(bordereauEnBase?.totalMontant) + (dejaPresent ? 0 : montantValide(montantOp)),
    updatedAt: maintenant,
  };
};

export const majApresRetrait = (bordereauEnBase, opId, montantOp, maintenant) => {
  const etaitPresent = (bordereauEnBase?.opsIds || []).includes(opId);
  const opsIds = listeApresRetrait(bordereauEnBase?.opsIds, opId);
  return {
    opsIds,
    nbOps: opsIds.length,
    totalMontant: montantValide(bordereauEnBase?.totalMontant) - (etaitPresent ? montantValide(montantOp) : 0),
    updatedAt: maintenant,
  };
};

// Un bordereau ne peut pas devenir vide : c'est la règle de l'écran, et elle
// doit être vérifiée sur la version relue, pas sur celle affichée. Le dernier
// OP se retire en annulant le bordereau.
export const retraitLaisseraitVide = (bordereauEnBase, opId) =>
  listeApresRetrait(bordereauEnBase?.opsIds, opId).length === 0;

// ---------------------------------------------------------------------------
// L'ÉTAT DE L'OP DOIT SUIVRE CELUI DU BORDEREAU
//
// Transmettre un bordereau fait passer TOUS les OP qu'il contient À CET
// INSTANT au statut « transmis ». Un OP ajouté APRÈS la transmission ne
// recevait que le numéro du bordereau, pas le statut : il restait « En cours »
// sur un bordereau déjà parti.
//
// Il devenait alors invisible dans le circuit, des deux côtés à la fois :
//   - la file d'attente l'écarte, puisqu'il porte un bordereau ;
//   - l'écran de retour ne le montre pas, puisqu'il n'est pas « transmis ».
// L'OP figurait bien sur le bordereau, et la Liste des OP l'affichait « En
// cours ». Rien ne signalait l'incohérence.
//
// Un OP rejoint donc un bordereau DANS L'ÉTAT DU BORDEREAU : s'il est déjà
// parti, l'OP part avec lui, à la même date.

export const STATUT_TRANSMIS = { CF: 'TRANSMIS_CF', AC: 'TRANSMIS_AC' };
export const CHAMP_DATE_TRANSMISSION = { CF: 'dateTransmissionCF', AC: 'dateTransmissionAC' };

export const bordereauDejaTransmis = (bordereau) =>
  !!bordereau && (bordereau.statut === 'ENVOYE' || !!bordereau.dateTransmission);

// Ce qu'il faut écrire sur l'OP qu'on rattache, selon l'état du bordereau.
export const majOpRattachee = (bordereauEnBase, { type, champBordereau, maintenant }) => {
  const maj = { [champBordereau]: bordereauEnBase?.numero, updatedAt: maintenant };
  if (bordereauDejaTransmis(bordereauEnBase)) {
    maj.statut = STATUT_TRANSMIS[type];
    maj[CHAMP_DATE_TRANSMISSION[type]] = bordereauEnBase.dateTransmission || null;
  }
  return maj;
};
