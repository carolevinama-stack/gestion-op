// ==================== SYNCHRONISATION DES OP ====================
// L'application retéléchargeait TOUS les OP à chaque ouverture : 2 174
// documents, dix-sept fois par jour et par poste, soit 30 000 lectures
// facturées quotidiennement sur un plafond de 50 000. La mémoire locale du
// navigateur rendait l'affichage instantané, mais ne réduisait pas la facture :
// le serveur renvoyait tout, à chaque fois.
//
// Le principe retenu : lire la liste complète dans la mémoire locale (gratuit),
// puis ne demander au serveur QUE les OP modifiés depuis. Chaque écriture
// horodate l'OP — les quarante écritures du code le font, et un test l'exige
// pour les suivantes.
//
// POURQUOI LES OP SEULEMENT, ET PAS LES BORDEREAUX. Un OP n'est jamais
// supprimé pour de bon : les règles de sécurité l'interdisent, il part à la
// corbeille et reste donc visible dans la synchronisation. Un bordereau, lui,
// peut être supprimé. Une synchronisation par date ne l'apprendrait jamais, et
// le bordereau disparu resterait affiché indéfiniment sur ce poste, sans que
// rien ne le signale. Les bordereaux gardent donc leur chargement complet.

// Les horloges des postes ne sont pas à la même seconde : la date de
// modification est écrite par le navigateur qui enregistre. On redemande donc
// une journée de plus que nécessaire. Quelques dizaines d'OP relus valent mieux
// qu'une modification manquée parce qu'un poste retarde de dix minutes.
export const MARGE_HORLOGE_MS = 24 * 60 * 60 * 1000;

// Au-delà de cette ancienneté, on repart d'un chargement complet. Cela borne
// toute dérive : une mémoire locale partiellement effacée par le navigateur se
// rattrape d'elle-même au bout d'une semaine, au lieu de rester incomplète.
export const AGE_MAX_MEMOIRE_MS = 7 * 24 * 60 * 60 * 1000;

// La portée de ce que l'application garde en mémoire : l'exercice actif, tout
// ce qui est encore dans le circuit quel que soit l'exercice, et les OP
// importés des années antérieures. C'est exactement ce que demandait la
// requête d'origine — reproduite ici pour trier les modifications reçues.
export const dansLaPortee = ({ exerciceActifId, statutsNonClos }) => (op) => {
  if (!op) return false;
  if (exerciceActifId && op.exerciceId === exerciceActifId) return true;
  if ((statutsNonClos || []).includes(op.statut)) return true;
  return op.importAnterieur === true;
};

const horodatage = (op) => {
  const t = Date.parse(op?.updatedAt || op?.createdAt || '');
  return Number.isFinite(t) ? t : 0;
};

// À partir de quelle date demander les modifications. `null` signifie « on ne
// peut pas se fier à la mémoire locale » : mémoire vide, aucun horodatage
// exploitable, ou trop ancienne. L'appelant fait alors un chargement complet.
export const depuisQuand = (ops, {
  marge = MARGE_HORLOGE_MS,
  ageMax = AGE_MAX_MEMOIRE_MS,
  maintenant = Date.now(),
} = {}) => {
  const plusRecent = (ops || []).reduce((max, op) => Math.max(max, horodatage(op)), 0);
  if (!plusRecent) return null;
  if (maintenant - plusRecent > ageMax) return null;
  return new Date(Math.min(plusRecent, maintenant) - marge).toISOString();
};

// Les OP reçus remplacent ceux que l'on avait ; ceux qui sortent de la portée
// — un OP clôturé qui appartient à un autre exercice, par exemple — en sortent
// aussi en mémoire, comme le faisait l'écoute d'origine.
export const fusionner = (existants, recus, estDansLaPortee) => {
  const parId = new Map((existants || []).map(op => [op.id, op]));
  (recus || []).forEach(op => {
    if (!op || !op.id) return;
    if (estDansLaPortee(op)) parId.set(op.id, op);
    else parId.delete(op.id);
  });
  return [...parId.values()];
};
