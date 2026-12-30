// ==================== FILTRER ET TRIER UNE LISTE D'OP ====================
// Les écrans de retour CF et AC n'offraient qu'une seule case de recherche,
// qui cherchait le texte saisi dans plusieurs champs à la fois. Pour retrouver
// un OP précis dans une liste longue, ou pour traiter d'abord les plus gros
// montants, cela ne suffit pas.
//
// Les critères sont ici séparés et se combinent : chacun restreint ce que les
// autres ont laissé. Un critère vide ne restreint rien.
//
// Ces fonctions sont pures : elles ne connaissent ni l'écran ni la base. Le nom
// du bénéficiaire leur est fourni, car il se lit ailleurs que dans l'OP.

const texteContient = (valeur, recherche) =>
  String(valeur ?? '').toLowerCase().includes(String(recherche).trim().toLowerCase());

const nombreOuNull = (valeur) => {
  if (valeur === '' || valeur === null || valeur === undefined) return null;
  const n = parseFloat(String(valeur).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export const FILTRES_VIDES = { numero: '', type: '', beneficiaire: '', objet: '', montantMin: '', montantMax: '' };

export const appliquerFiltres = (ops, filtres = {}, { nomBeneficiaire = () => '' } = {}) => {
  const min = nombreOuNull(filtres.montantMin);
  const max = nombreOuNull(filtres.montantMax);

  return (ops || []).filter(op => {
    if (!op) return false;
    if (filtres.numero && !texteContient(op.numero, filtres.numero)) return false;
    // Le type se choisit dans une liste : la comparaison est exacte.
    if (filtres.type && op.type !== filtres.type) return false;
    if (filtres.beneficiaire && !texteContient(nomBeneficiaire(op), filtres.beneficiaire)) return false;
    if (filtres.objet && !texteContient(op.objet, filtres.objet)) return false;
    // Un montant négatif existe (une annulation) : on compare sur la valeur
    // telle quelle, pas sur sa valeur absolue.
    const montant = parseFloat(op.montant);
    const m = Number.isFinite(montant) ? montant : 0;
    if (min !== null && m < min) return false;
    if (max !== null && m > max) return false;
    return true;
  });
};

// Les types présents dans une liste, pour n'en proposer que ce qui existe.
export const typesPresents = (ops) =>
  [...new Set((ops || []).map(op => op?.type).filter(Boolean))].sort();

const CLES_TRI = {
  numero: (op) => String(op?.numero ?? ''),
  type: (op) => String(op?.type ?? ''),
  montant: (op) => (Number.isFinite(parseFloat(op?.montant)) ? parseFloat(op.montant) : 0),
  objet: (op) => String(op?.objet ?? ''),
};

export const trierOps = (ops, { colonne, sens = 'asc' } = {}, { nomBeneficiaire = () => '', dates = {} } = {}) => {
  const liste = [...(ops || [])];
  if (!colonne) return liste;

  const cle = CLES_TRI[colonne]
    || (colonne === 'beneficiaire' ? (op) => String(nomBeneficiaire(op) ?? '') : null)
    || (dates[colonne] ? (op) => String(op?.[dates[colonne]] ?? '') : null);
  if (!cle) return liste;

  const facteur = sens === 'desc' ? -1 : 1;
  return liste.sort((a, b) => {
    const va = cle(a);
    const vb = cle(b);
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * facteur;
    // Comparaison respectant les accents et la casse du français.
    return String(va).localeCompare(String(vb), 'fr', { numeric: true, sensitivity: 'base' }) * facteur;
  });
};

// Un clic sur une colonne : on la trie, un second clic inverse le sens, un
// troisième rend la liste à son ordre d'origine.
export const triSuivant = (triActuel, colonne) => {
  if (triActuel?.colonne !== colonne) return { colonne, sens: 'asc' };
  if (triActuel.sens === 'asc') return { colonne, sens: 'desc' };
  return { colonne: null, sens: 'asc' };
};

export const filtresActifs = (filtres = {}) =>
  Object.values(filtres).some(v => String(v ?? '').trim() !== '');
