import { useEffect, useState } from 'react';

// ==================== TAILLE DE L'ÉCRAN ====================
// L'application a été dessinée pour un ordinateur : une barre latérale fixe de
// 240 px, et un écran de connexion en deux colonnes dont la gauche réclame
// 320 px à elle seule. Sur un téléphone de 360 px de large, il ne restait rien
// pour le formulaire — d'où l'impossibilité de se connecter.
//
// Les styles de l'application sont écrits dans le code, pas dans une feuille
// de style : on ne peut donc pas s'en remettre aux seules règles « @media ».
// Ce crochet donne aux composants la réponse à une question simple : sommes-
// nous sur un écran étroit ?
//
// 820 px sépare un téléphone, même en paysage, d'une tablette ou d'un petit
// ordinateur portable.
export const SEUIL_MOBILE = 820;

const estEtroit = (seuil) => {
  // matchMedia n'existe pas partout (anciens navigateurs, environnement de
  // test) : on retombe sur la largeur de la fenêtre, et à défaut on suppose un
  // grand écran — l'affichage d'origine, celui qui a toujours fonctionné.
  try {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia(`(max-width: ${seuil}px)`).matches;
    }
    return typeof window.innerWidth === 'number' ? window.innerWidth <= seuil : false;
  } catch (e) {
    return false;
  }
};

export const useEstMobile = (seuil = SEUIL_MOBILE) => {
  const [mobile, setMobile] = useState(() => estEtroit(seuil));

  useEffect(() => {
    // On suit les changements de taille : rotation du téléphone, fenêtre
    // redimensionnée, ouverture du clavier sur certains appareils.
    const relire = () => setMobile(estEtroit(seuil));
    try {
      window.addEventListener('resize', relire);
      window.addEventListener('orientationchange', relire);
    } catch (e) { /* sans événements, la valeur initiale suffit */ }
    relire();
    return () => {
      try {
        window.removeEventListener('resize', relire);
        window.removeEventListener('orientationchange', relire);
      } catch (e) { /* rien à détacher */ }
    };
  }, [seuil]);

  return mobile;
};
