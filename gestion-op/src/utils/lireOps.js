// ==================== LECTURE CIBLÉE D'OP ====================
// Firestore facture chaque document lu, et le forfait gratuit s'arrête à
// 50 000 lectures par jour. Relire une collection entière pour n'en afficher
// que quelques documents est donc une dépense, pas seulement une lenteur :
// c'est ce qui a épuisé le quota à trois reprises.
//
// Cette fonction lit exactement les OP demandés, et rien d'autre. Un bordereau
// de douze OP coûte douze lectures, qu'il y en ait cent ou dix mille en base.
import { collection, documentId, getDocs, query, where } from 'firebase/firestore';
import { noterLecture } from './compteurLectures';

// Firestore n'accepte pas plus de 30 valeurs dans un « in » : au-delà, la
// lecture se fait en plusieurs requêtes. Les doublons et les trous sont
// écartés — un identifiant vide ferait échouer la requête entière.
export const TAILLE_LOT = 30;

export const lotsDIdentifiants = (ids, taille = TAILLE_LOT) => {
  const propres = [...new Set((ids || []).filter(Boolean))];
  const lots = [];
  for (let i = 0; i < propres.length; i += taille) lots.push(propres.slice(i, i + taille));
  return lots;
};

export const lireOpsParIds = async (db, ids) => {
  const lots = lotsDIdentifiants(ids);
  if (lots.length === 0) return [];
  const reponses = await Promise.all(
    lots.map(lot => getDocs(query(collection(db, 'ops'), where(documentId(), 'in', lot))))
  );
  const lus = reponses.flatMap(snap => snap.docs.map(d => ({ id: d.id, ...d.data() })));
  noterLecture("OP d'un bordereau ouvert", lus.length, false);
  return lus;
};
