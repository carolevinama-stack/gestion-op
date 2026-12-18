import React, { useRef } from 'react';
import { useEstMobile } from '../hooks/useEcran';

// ==================== PANNEAU D'APERÇU D'UN DOCUMENT ====================
// Les documents (OP, bordereaux) s'ouvraient dans une nouvelle fenêtre. Les
// bloqueurs de fenêtres surgissantes l'arrêtent SANS RIEN DIRE : le bouton
// paraissait mort, et rien n'indiquait pourquoi.
//
// Le document s'affiche donc dans un panneau fixé à droite, et la page se
// resserre d'autant : la liste reste consultable à côté du document.
//
// Il est rendu dans un cadre isolé : il porte ses propres styles d'impression,
// qui déborderaient sur l'application s'ils étaient insérés dans la page.

export const LARGEUR_PANNEAU_APERCU = 'min(46vw, 760px)';

const PanneauApercu = ({
  titre,
  titreCadre,
  html,
  // Document à ouvrir dans la fenêtre de secours. Il peut différer de celui
  // du panneau : le document imprimé porte sa propre barre « Imprimer », que
  // le panneau retire puisqu'il a la sienne — mais dans une fenêtre séparée,
  // c'est le seul bouton disponible.
  htmlSecours = null,
  bandeau = null,
  avecImpression = true,
  couleurBouton = '#2E9940',
  onFermer,
  onErreur,
}) => {
  const cadre = useRef(null);
  // Sur un téléphone, le panneau occupe tout l'écran : il n'y a pas de place
  // pour afficher un document A4 à côté d'un formulaire.
  const mobile = useEstMobile();

  // Ce bouton est le seul chemin d'impression du document. Si le navigateur
  // refusait d'imprimer le cadre, on retombe sur l'ancienne méthode — la
  // fenêtre séparée — plutôt que de laisser l'utilisateur sans moyen
  // d'imprimer. Et si elle est bloquée à son tour, on le dit.
  const imprimer = () => {
    try {
      if (!cadre.current || !cadre.current.contentWindow) throw new Error('cadre indisponible');
      cadre.current.contentWindow.focus();
      cadre.current.contentWindow.print();
    } catch (e) {
      const fenetre = window.open('', '_blank', 'width=1100,height=700');
      if (!fenetre) {
        onErreur?.("Autorisez les fenêtres surgissantes pour ce site, puis réessayez.");
        return;
      }
      fenetre.document.write(htmlSecours || html);
      fenetre.document.close();
    }
  };

  return (
    <aside style={{
      position: 'fixed', top: 0, right: 0, bottom: 0, left: mobile ? 0 : 'auto',
      width: mobile ? '100%' : LARGEUR_PANNEAU_APERCU, zIndex: 1200,
      background: '#fff', borderLeft: '1px solid rgba(34,51,0,0.12)',
      boxShadow: '-6px 0 24px rgba(0,0,0,0.08)',
      display: 'flex', flexDirection: 'column',
    }}>
      <div style={{
        padding: '10px 14px', background: bandeau ? '#FFF8E1' : '#F7F5F2',
        borderBottom: `1px solid ${bandeau ? '#E8B931' : 'rgba(34,51,0,0.12)'}`,
        display: 'flex', alignItems: 'center', gap: 10,
      }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#223300', marginRight: 'auto', minWidth: 0, lineHeight: 1.45 }}>
          {bandeau || titre}
        </div>
        {avecImpression && (
          <button onClick={imprimer}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: couleurBouton, color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' }}>
            Imprimer
          </button>
        )}
        <button onClick={onFermer}
          style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 13, fontWeight: 700, color: '#8a6d00', whiteSpace: 'nowrap' }}>
          Fermer
        </button>
      </div>
      <iframe ref={cadre} title={titreCadre} srcDoc={html} style={{ flex: 1, width: '100%', border: 'none' }} />
    </aside>
  );
};

export default PanneauApercu;
