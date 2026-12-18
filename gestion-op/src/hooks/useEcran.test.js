import { renderHook, act } from '@testing-library/react';
import { useEstMobile, SEUIL_MOBILE } from './useEcran';

// ==================== TAILLE DE L'ÉCRAN ====================
// L'application a été dessinée pour un ordinateur. Ce crochet est ce qui
// permet aux écrans de s'adapter au téléphone — et comme il est appelé par
// l'écran de CONNEXION, une erreur ici empêcherait purement et simplement
// d'entrer dans l'application. D'où l'insistance sur les cas dégradés.

const largeur = (px) => { window.innerWidth = px; };

describe('Reconnaître un écran étroit', () => {
  afterEach(() => { largeur(1024); delete window.matchMedia; });

  test('un téléphone est reconnu comme étroit', () => {
    largeur(375);
    expect(renderHook(() => useEstMobile()).result.current).toBe(true);
  });

  test('un ordinateur ne l\'est pas', () => {
    largeur(1440);
    expect(renderHook(() => useEstMobile()).result.current).toBe(false);
  });

  test('le seuil sépare le téléphone de la tablette', () => {
    largeur(SEUIL_MOBILE);
    expect(renderHook(() => useEstMobile()).result.current).toBe(true);
    largeur(SEUIL_MOBILE + 1);
    expect(renderHook(() => useEstMobile()).result.current).toBe(false);
  });

  // Rotation du téléphone, fenêtre redimensionnée : l'affichage doit suivre.
  test('la rotation de l\'écran est prise en compte', () => {
    largeur(1440);
    const { result } = renderHook(() => useEstMobile());
    expect(result.current).toBe(false);
    act(() => { largeur(375); window.dispatchEvent(new Event('resize')); });
    expect(result.current).toBe(true);
  });

  test('matchMedia est utilisé quand le navigateur le propose', () => {
    window.matchMedia = (requete) => ({ matches: requete.includes(String(SEUIL_MOBILE)), addListener() {}, removeListener() {} });
    largeur(1440); // la largeur dit « grand écran », matchMedia dit « étroit »
    expect(renderHook(() => useEstMobile()).result.current).toBe(true);
  });

  // Si cette fonction lève une erreur, l'écran de connexion ne s'affiche plus
  // du tout. Mieux vaut l'affichage d'ordinateur — celui qui a toujours
  // fonctionné — qu'une page blanche.
  test('un navigateur qui refuse de répondre ne casse rien', () => {
    window.matchMedia = () => { throw new Error('non pris en charge'); };
    expect(renderHook(() => useEstMobile()).result.current).toBe(false);
  });
});
