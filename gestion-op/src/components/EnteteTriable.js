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
      <span style={{ color: actif ? couleur : undefined }}>{libelle}</span>
      <span aria-hidden="true" style={{ marginLeft: 4, opacity: actif ? 1 : 0.25, color: actif ? couleur : undefined }}>
        {actif && tri.sens === 'desc' ? '▼' : '▲'}
      </span>
    </th>
  );
};

export default EnteteTriable;
