import React from 'react';
import { FILTRES_VIDES, filtresActifs, typesPresents } from '../utils/filtreOps';

// ==================== BARRE DE FILTRES D'UNE LISTE D'OP ====================
// Une seule case de recherche ne suffit pas pour retrouver un OP dans une
// liste longue : elle cherche le même texte partout à la fois. Ici chaque
// critère est séparé, et ils se combinent.
//
// Le même composant sert aux retours CF et AC : un seul endroit à corriger, et
// les deux écrans se ressemblent — ce qui compte pour des gens qui passent de
// l'un à l'autre toute la journée.
const FiltresOps = ({ ops, filtres, setFiltres, couleur = '#C5961F', nbAffiches, nbTotal }) => {
  const changer = (champ) => (e) => setFiltres({ ...filtres, [champ]: e.target.value });
  const actifs = filtresActifs(filtres);

  // boxSizing est indispensable : sans lui, la largeur de 100 % s'ajoute au
  // rembourrage et à la bordure, et chaque champ déborde d'une vingtaine de
  // pixels sur la colonne voisine. Les pages de circuit n'ont pas la règle
  // générale que portent les écrans de saisie.
  const champ = {
    padding: '8px 10px', borderRadius: 8, border: '1.5px solid #e0e0e0',
    fontSize: 13, background: '#fff', color: '#000', minWidth: 0,
    width: '100%', boxSizing: 'border-box', maxWidth: '100%', display: 'block',
  };
  const etiquette = { display: 'block', fontSize: 10, fontWeight: 700, color: '#7a7a7a', marginBottom: 4, letterSpacing: 0.4 };

  return (
    <div style={{ marginBottom: 14, padding: 12, border: '1px solid #e8e8e8', borderRadius: 10, background: '#FAFAF8' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px 14px' }}>
        <div>
          <label style={etiquette} htmlFor="filtre-numero">N° OP</label>
          <input id="filtre-numero" type="text" value={filtres.numero} onChange={changer('numero')} placeholder="0210" style={champ} />
        </div>
        <div>
          <label style={etiquette} htmlFor="filtre-type">TYPE</label>
          <select id="filtre-type" value={filtres.type} onChange={changer('type')} style={champ}>
            <option value="">Tous</option>
            {typesPresents(ops).map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label style={etiquette} htmlFor="filtre-beneficiaire">BÉNÉFICIAIRE</label>
          <input id="filtre-beneficiaire" type="text" value={filtres.beneficiaire} onChange={changer('beneficiaire')} placeholder="Nom" style={champ} />
        </div>
        <div>
          <label style={etiquette} htmlFor="filtre-montant-min">MONTANT MIN</label>
          <input id="filtre-montant-min" type="text" inputMode="numeric" value={filtres.montantMin} onChange={changer('montantMin')} placeholder="0" style={champ} />
        </div>
        <div>
          <label style={etiquette} htmlFor="filtre-montant-max">MONTANT MAX</label>
          <input id="filtre-montant-max" type="text" inputMode="numeric" value={filtres.montantMax} onChange={changer('montantMax')} placeholder="—" style={champ} />
        </div>
      </div>

      {/* Un filtre actif se voit : sinon une liste vide passe pour une absence
          d'OP, alors qu'elle n'est qu'un critère trop étroit. */}
      {actifs && (
        <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: couleur, fontWeight: 700 }}>
            {nbAffiches} OP affiché{nbAffiches > 1 ? 's' : ''} sur {nbTotal}
          </span>
          <button type="button" onClick={() => setFiltres({ ...FILTRES_VIDES })}
            style={{ border: 'none', background: 'transparent', color: '#7a7a7a', cursor: 'pointer', fontSize: 12, fontWeight: 700, textDecoration: 'underline' }}>
            Effacer les filtres
          </button>
        </div>
      )}
    </div>
  );
};

export default FiltresOps;
