// ==================== CE QUI A ÉTÉ PAYÉ SUR UN OP ====================
// Trois écrans affichaient trois montants différents pour le même OP, parce
// qu'ils lisaient trois choses différentes :
//
//   - la Liste des OP refait la somme des paiements enregistrés ;
//   - le Rapport lisait d'abord un champ `montantPaye` que l'application
//     N'ÉCRIT JAMAIS — il ne peut venir que de la reprise des données — et
//     affichait donc 0 dans l'onglet « Non soldés » ;
//   - Circuit AC additionne les paiements de l'OP ET ceux des provisoires
//     qu'il régularise, ce qui est la règle métier : un provisoire est une
//     avance déjà versée.
//
// Une seule règle ici, que tous peuvent appeler.
import { provisoiresVisesParDefinitif } from './opCalculs';

const sommeDesPaiements = (paiements) =>
  (paiements || []).reduce((somme, p) => somme + (Number(p?.montant) || 0), 0);

// Ce qui a été payé SUR CET OP, sans regarder ses rattachements.
//
// La liste des paiements fait foi : c'est elle qu'alimente l'écran de
// paiement, et le total enregistré en est recalculé à chaque fois. On ne
// retombe sur ce total — puis sur le champ de reprise — que pour les OP venus
// de l'ancien système, qui n'ont pas de liste de paiements.
export const montantPayeDeLOp = (op) => {
  if (Array.isArray(op?.paiements) && op.paiements.length > 0) return sommeDesPaiements(op.paiements);
  const enregistre = Number(op?.totalPaye);
  if (Number.isFinite(enregistre) && enregistre !== 0) return enregistre;
  const repris = Number(op?.montantPaye);
  return Number.isFinite(repris) ? repris : 0;
};

// Ce qui a été payé POUR cet OP, avances comprises.
//
// Un Définitif régularise un ou plusieurs Provisoires, déjà payés : ce qu'ils
// ont reçu compte dans ce qui a été versé au bénéficiaire. Le Rapport ne
// regardait que le PREMIER provisoire, et ignorait les paiements faits sur le
// Définitif lui-même — d'où des soldes très éloignés de ceux de Circuit AC.
export const montantPayeConsolide = (op, opsParId) => {
  let total = montantPayeDeLOp(op);
  if (op?.type !== 'DEFINITIF' || !opsParId) return total;

  const vus = new Set();
  provisoiresVisesParDefinitif(op).forEach(id => {
    if (vus.has(id)) return;
    vus.add(id);
    const prov = typeof opsParId.get === 'function' ? opsParId.get(id) : opsParId[id];
    if (prov) total += montantPayeDeLOp(prov);
  });
  return total;
};

// Ce qui reste à verser. Positif : il reste à payer. Négatif : trop versé —
// le cas d'un définitif inférieur à l'avance qu'il régularise, qui appelle un
// reversement.
//
// Arrondi au franc, comme l'écran de paiement : un écart de centimes ne doit
// pas faire apparaître un OP comme non soldé.
export const resteAPayer = (op, opsParId) =>
  Math.round((Number(op?.montant) || 0) - montantPayeConsolide(op, opsParId));
