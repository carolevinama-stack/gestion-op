// ==================== CONTRÔLE DU LIEN OP ↔ BORDEREAU ====================
// Un OP et son bordereau se tiennent par DEUX informations distinctes, écrites
// dans deux documents : l'OP porte le NUMÉRO de son bordereau (bordereauCF ou
// bordereauAC), et le bordereau porte la liste des IDENTIFIANTS de ses OP
// (opsIds). Les deux doivent se répondre.
//
// Quand elles ne se répondent plus, l'OP DISPARAÎT DE L'ÉCRAN sans qu'aucun
// message ne le signale :
//   - la file d'attente du circuit écarte tout OP qui porte un numéro de
//     bordereau — il est censé être sur un bordereau ;
//   - le bordereau, lui, n'affiche que les OP de sa liste d'identifiants.
// Un OP qui porte un numéro sans figurer dans la liste correspondante n'est
// donc nulle part. Il n'est pas perdu — il est en base, et la Liste des OP le
// montre — mais il ne peut plus avancer dans le circuit.
//
// Ce fichier retrouve ces OP. Il ne modifie RIEN : il lit et il compte. La
// réparation est un geste à part, demandé explicitement.

// Un OP encore à sa place dans la file d'attente du circuit : le libérer le
// remet exactement là où il doit être. Au-delà, l'OP a avancé (visé, payé,
// archivé) et le libérer d'office pourrait défaire une étape du circuit.
const STATUTS_LIBERABLES_CF = ['EN_COURS', 'DIFFERE_CF', 'TRANSMIS_CF'];
const STATUTS_LIBERABLES_AC = ['VISE_CF', 'DIFFERE_AC', 'TRANSMIS_AC'];

const numerosExistants = (bordereaux, type) => new Set(
  (bordereaux || [])
    .filter(bt => bt && bt.type === type && bt.statut !== 'SUPPRIME' && bt.numero)
    .map(bt => bt.numero)
);

const parNumero = (bordereaux, type) => {
  const index = new Map();
  (bordereaux || [])
    .filter(bt => bt && bt.type === type && bt.statut !== 'SUPPRIME' && bt.numero)
    .forEach(bt => index.set(bt.numero, bt));
  return index;
};

// Les deux ruptures possibles, pour un circuit donné :
//
// « disparu »  : l'OP porte un numéro de bordereau qui n'existe plus. Le
//                bordereau a été annulé ou renuméroté alors que cet OP ne
//                figurait pas dans sa liste — il n'a donc pas été libéré avec
//                les autres.
// « non listé » : le bordereau existe, mais sa liste d'identifiants ne contient
//                pas cet OP. Il est invisible des deux côtés.
export const controlerCircuit = (ops, bordereaux, { type, champ, statutsLiberables }) => {
  const existants = numerosExistants(bordereaux, type);
  const index = parNumero(bordereaux, type);

  const concernes = (ops || []).filter(op => op && op[champ] && op.statut !== 'SUPPRIME');

  const disparus = [];
  const nonListes = [];
  concernes.forEach(op => {
    const numero = op[champ];
    if (!existants.has(numero)) { disparus.push(op); return; }
    const bt = index.get(numero);
    if (!(bt.opsIds || []).includes(op.id)) nonListes.push(op);
  });

  const bloques = [...disparus, ...nonListes];
  return {
    type,
    disparus,
    nonListes,
    bloques,
    // Ceux que la réparation peut remettre dans la file sans rien défaire.
    liberables: bloques.filter(op => statutsLiberables.includes(op.statut)),
    // Ceux qui ont avancé au-delà : on les signale, on n'y touche pas.
    aVoir: bloques.filter(op => !statutsLiberables.includes(op.statut)),
  };
};

export const controlerBordereaux = (ops, bordereaux) => {
  const cf = controlerCircuit(ops, bordereaux, { type: 'CF', champ: 'bordereauCF', statutsLiberables: STATUTS_LIBERABLES_CF });
  const ac = controlerCircuit(ops, bordereaux, { type: 'AC', champ: 'bordereauAC', statutsLiberables: STATUTS_LIBERABLES_AC });

  // L'autre sens du lien : un bordereau qui annonce un OP qui n'existe plus.
  // Il ne bloque personne, mais il fausse le nombre d'OP et le total affichés
  // sur le bordereau.
  const idsOps = new Set((ops || []).filter(Boolean).map(o => o.id));
  const bordereauxIncomplets = (bordereaux || [])
    .filter(bt => bt && bt.statut !== 'SUPPRIME')
    .map(bt => ({ bordereau: bt, introuvables: (bt.opsIds || []).filter(id => !idsOps.has(id)) }))
    .filter(x => x.introuvables.length > 0);

  return {
    nbOps: (ops || []).filter(Boolean).length,
    nbBordereaux: (bordereaux || []).filter(Boolean).length,
    cf,
    ac,
    bordereauxIncomplets,
    total: cf.bloques.length + ac.bloques.length,
    totalLiberables: cf.liberables.length + ac.liberables.length,
  };
};

// Ce qu'il faut écrire pour remettre un OP dans la file d'attente de son
// circuit. On ne touche qu'au strict nécessaire : le lien au bordereau, la date
// de transmission qui n'a plus d'objet, et le statut seulement s'il annonçait
// une transmission qui n'a pas eu lieu.
export const misesAJourLiberation = (op, { type, maintenant }) => {
  if (type === 'CF') {
    const maj = { bordereauCF: null, dateTransmissionCF: null, updatedAt: maintenant };
    if (op.statut === 'TRANSMIS_CF') maj.statut = 'EN_COURS';
    return maj;
  }
  const maj = { bordereauAC: null, dateTransmissionAC: null, updatedAt: maintenant };
  if (op.statut === 'TRANSMIS_AC') maj.statut = 'VISE_CF';
  return maj;
};
