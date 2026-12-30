import React from 'react';
import { triSuivant } from '../utils/filtreOps';

// En-tête de colonne sur lequel on peut cliquer pour trier. Un clic trie en
// croissant, un deuxième inverse, un troisième rend la liste à son ordre
// d'origine — celui du circuit, qui a son sens pour le traitement.
//
// La flèche dit l'état : sans elle, rien ne distinguerait une colonne triée
// d'une colonne qui ne l'est pas.
const EnteteTriable = ({ colonne, libelle, tri, setTri, style, couleur = '#C5961F' }) => {
  const actif = tri?.colonne === colonne;
  return (
    <th style={{ ...style, cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
      title={`Trier par ${libelle.toLowerCase()}`}
      onClick={() => setTri(triSuivant(tri, colonne))}>
      <span style={{ color: actif ? couleur : undefined, textDecoration: actif ? 'underline' : undefined }}>{libelle}</span>
      {/* La flèche reste visible même sur une colonne non triée : c'est elle
          qui dit que la colonne EST triable. Discrète, mais pas invisible. */}
      <span aria-hidden="true" style={{ marginLeft: 4, fontSize: 9, opacity: actif ? 1 : 0.45, color: actif ? couleur : '#9e9e9e' }}>
        {actif ? (tri.sens === 'desc' ? '▼' : '▲') : '⇅'}
      </span>
    </th>
  );
};

export default EnteteTriable;
