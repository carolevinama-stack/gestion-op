import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
// Base de données et authentification : les interprètes src/db.js et
// src/auth.js exposent les mêmes noms que firebase, au-dessus de Supabase.
import {
  db, collection, doc, getDocs, getDoc, query, orderBy, onSnapshot, where, or, getDocsFromCache,
} from '../db';
import { auth, signOut } from '../auth';
import { trierLignesParCode } from '../utils/lignesBudgetaires';
import { retenirIdentite } from '../utils/identiteCache';
import { noterLecture } from '../utils/compteurLectures';
import { dansLaPortee, depuisQuand, fusionner } from './synchroOps';

// Statuts "non clos" : un OP dans un de ces statuts est encore quelque part dans un
// circuit de validation et doit rester chargé en permanence, quel que soit l'exercice.
// Liste positive (plutôt qu'une exclusion "not-in") car Firestore interdit de combiner
// not-in avec or() dans une même requête — ce qui a fait échouer une première tentative.
const STATUTS_NON_CLOS = ['EN_COURS', 'TRANSMIS_CF', 'VISE_CF', 'DIFFERE_CF', 'REJETE_CF', 'TRANSMIS_AC', 'DIFFERE_AC', 'REJETE_AC', 'PAYE_PARTIEL', 'PAYE', 'ANNULE'];

const AppContext = createContext(null);

// ==================== PERMISSIONS PAR RÔLE ====================
// Toute page rendue par App.js doit figurer ici pour au moins un rôle : App.js
// renvoie au tableau de bord toute page non autorisée. 'lignes' y manquait, et
// comme on n'y accède que par l'engrenage du Budget — elle n'est pas au menu —
// la page est devenue inatteignable pour tout le monde dès l'ajout de ce
// garde-fou. permissions.test.js le vérifie maintenant à chaque exécution.
const ROLE_PERMISSIONS = {
  ADMIN: {
    pages: ['dashboard', 'nouvelOp', 'consulterOp', 'ops', 'bordereaux', 'circuitCF', 'circuitAC', 'archives', 'suivi', 'budget', 'lignes', 'beneficiaires', 'parametres', 'admin', 'historique', 'journal'],
    canCreate: true, canEdit: true, canDelete: true, canVisa: true, canPay: true, canArchive: true, canManageUsers: true
  },
  OPERATEUR: {
    pages: ['dashboard', 'nouvelOp', 'consulterOp', 'ops', 'bordereaux', 'circuitCF', 'circuitAC', 'archives', 'suivi', 'budget', 'lignes', 'beneficiaires', 'historique'],
    canCreate: true, canEdit: true, canDelete: true, canVisa: true, canPay: true, canArchive: true, canManageUsers: false
  },
  CONSULTATION: {
    pages: ['dashboard', 'consulterOp', 'ops', 'suivi', 'historique'],
    canCreate: false, canEdit: false, canDelete: false, canVisa: false, canPay: false, canArchive: false, canManageUsers: false
  }
};

export function AppProvider({ user, children }) {
  // User profile (role, nom...)
  const [userProfile, setUserProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(true);
  // null | 'AUCUN_PROFIL' (compte sans profil) | 'ERREUR' (profil illisible)
  const [accesRefuse, setAccesRefuse] = useState(null);
  // Navigation - avec persistance localStorage
  const [currentPage, setCurrentPageState] = useState(() => {
    const saved = localStorage.getItem('gestion-op-currentPage');
    return saved || 'dashboard';
  });
  const [historiqueParams, setHistoriqueParamsState] = useState(() => {
    const saved = localStorage.getItem('gestion-op-historiqueParams');
    return saved ? JSON.parse(saved) : { sourceId: null, exerciceId: null };
  });
  const [activeBudgetSource, setActiveBudgetSourceState] = useState(() => {
    const saved = localStorage.getItem('gestion-op-activeBudgetSource');
    return saved || null;
  });
  const [consultOpId, setConsultOpId] = useState(null);
  const [consultOpData, setConsultOpData] = useState(null);

  // Wrappers pour sauvegarder dans localStorage
  const setCurrentPage = useCallback((page) => {
    setCurrentPageState(page);
    localStorage.setItem('gestion-op-currentPage', page);
  }, []);
  const setHistoriqueParams = useCallback((params) => {
    setHistoriqueParamsState(params);
    localStorage.setItem('gestion-op-historiqueParams', JSON.stringify(params));
  }, []);
  const setActiveBudgetSource = useCallback((sourceId) => {
    setActiveBudgetSourceState(sourceId);
    if (sourceId) {
      localStorage.setItem('gestion-op-activeBudgetSource', sourceId);
    } else {
      localStorage.removeItem('gestion-op-activeBudgetSource');
    }
  }, []);

  // Data state
  const [projet, setProjet] = useState(null);
  const [sources, setSources] = useState([]);
  const [exercices, setExercices] = useState([]);
  const [lignesBudgetaires, setLignesBudgetaires] = useState([]);
  const [beneficiaires, setBeneficiaires] = useState([]);
  const [budgets, setBudgets] = useState([]);
  // `ops` combine deux sources : opsLive (chargement temps réel, exercice actif +
  // tout ce qui est encore "en cours" ailleurs) et opsHistorique (exercices clos
  // chargés à la demande via chargerExerciceOps, voir plus bas).
  const [opsLive, setOpsLive] = useState([]);
  const [opsHistorique, setOpsHistorique] = useState([]);
  const exercicesChargeesRef = useRef(new Set());
  const setOps = setOpsLive; // les mises à jour optimistes ciblent toujours des OP "vivants"
  const ops = useMemo(() => {
    if (opsHistorique.length === 0) return opsLive;
    const ids = new Set(opsLive.map(o => o.id));
    const extra = opsHistorique.filter(o => !ids.has(o.id));
    return extra.length ? [...opsLive, ...extra] : opsLive;
  }, [opsLive, opsHistorique]);

  const chargerExerciceOps = useCallback(async (exerciceId) => {
    if (!exerciceId || exercicesChargeesRef.current.has(exerciceId)) return;
    exercicesChargeesRef.current.add(exerciceId);
    try {
      const snap = await getDocs(query(collection(db, 'ops'), where('exerciceId', '==', exerciceId)));
      noterLecture("OP d'un exercice antérieur", snap.size, false);
      setOpsHistorique(prev => [...prev, ...snap.docs.map(d => ({ id: d.id, ...d.data() }))]);
    } catch (e) {
      exercicesChargeesRef.current.delete(exerciceId);
      console.error('Erreur chargement OP historique:', e);
    }
  }, []);
  // Même principe que pour `ops` : les bordereaux se limitent à l'exercice actif,
  // le reste se charge à la demande via chargerExerciceBordereaux. Contrairement aux
  // OP, un bordereau n'a pas de statut "clos" à part entière (juste EN_COURS/ENVOYE),
  // donc il n'y a pas besoin de branche "encore en cours" ici.
  const [bordereauxLive, setBordereauxLive] = useState([]);
  const [bordereauxHistorique, setBordereauxHistorique] = useState([]);
  const exercicesChargeesBTRef = useRef(new Set());
  const setBordereaux = setBordereauxLive;
  const bordereaux = useMemo(() => {
    if (bordereauxHistorique.length === 0) return bordereauxLive;
    const ids = new Set(bordereauxLive.map(b => b.id));
    const extra = bordereauxHistorique.filter(b => !ids.has(b.id));
    return extra.length ? [...bordereauxLive, ...extra] : bordereauxLive;
  }, [bordereauxLive, bordereauxHistorique]);

  const chargerExerciceBordereaux = useCallback(async (exerciceId) => {
    if (!exerciceId || exercicesChargeesBTRef.current.has(exerciceId)) return;
    exercicesChargeesBTRef.current.add(exerciceId);
    try {
      const snap = await getDocs(query(collection(db, 'bordereaux'), where('exerciceId', '==', exerciceId)));
      noterLecture("Bordereaux d'un exercice antérieur", snap.size, false);
      setBordereauxHistorique(prev => [...prev, ...snap.docs.map(d => ({ id: d.id, ...d.data() }))]);
    } catch (e) {
      exercicesChargeesBTRef.current.delete(exerciceId);
      console.error('Erreur chargement bordereaux historique:', e);
    }
  }, []);
  
  // Loading
  const [loading, setLoading] = useState(true);

  // Connectivité
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // ==================== LOAD USER PROFILE ====================
  useEffect(() => {
    if (!user) { setProfileLoading(false); return; }
    
    const loadProfile = async () => {
      try {
        const profileDoc = await getDoc(doc(db, 'users', user.uid));
        if (profileDoc.exists()) {
          setUserProfile(profileDoc.data());
        } else {
          // Compte authentifié mais sans profil : l'inscription Firebase étant
          // ouverte, n'importe qui peut créer un compte de connexion. On ne crée
          // SURTOUT pas de profil ici — seul un administrateur en crée un depuis
          // la page Administration. Sans profil, les règles Firestore refusent
          // déjà tout accès aux données ; on l'annonce clairement à l'écran.
          setUserProfile(null);
          setAccesRefuse('AUCUN_PROFIL');
        }
      } catch (error) {
        console.error('Erreur chargement profil:', error);
        setUserProfile(null);
        setAccesRefuse('ERREUR');
      }
      setProfileLoading(false);
    };
    
    loadProfile();
  }, [user]);

  // Permissions calculées (avec rétrocompatibilité anciens rôles)
  const mapRole = (r) => ['SAISIE', 'CF', 'AC'].includes(r) ? 'OPERATEUR' : r;
  const userRole = mapRole(userProfile?.role) || 'CONSULTATION';
  const permissions = ROLE_PERMISSIONS[userRole] || ROLE_PERMISSIONS.CONSULTATION;
  const canAccessPage = useCallback((page) => permissions.pages.includes(page), [permissions]);

  // ==================== LOAD DATA ====================
  useEffect(() => {
    if (!user) return;

    // Références pour désinscrire les écouteurs temps réel
    let unsubOps = null;
    let unsubBordereaux = null;
    const arretsStables = [];

    // Les collections STABLES (bénéficiaires, lignes budgétaires) passent par un
    // écouteur plutôt que par une lecture ponctuelle. Avec la mémoire locale
    // déclarée dans firebase.js, un rechargement de page ne redemande alors au
    // serveur que ce qui a changé, au lieu de relire les quelque 350 documents
    // à chaque fois. C'est ce qui épuisait le quota quotidien de lectures : à
    // trois personnes qui rechargent une vingtaine de fois par jour, on dépasse
    // les 50 000 lectures sans avoir saisi un seul OP.
    //
    // La promesse se résout à la PREMIÈRE réponse, pour que l'écran de
    // chargement attende les données comme auparavant. Elle se résout aussi en
    // cas d'erreur : rester bloqué sur le chargement serait pire que démarrer
    // sans cette liste.
    const ecouterCollectionStable = (requete, appliquer, libelle) => new Promise((resoudre) => {
      let premiereReponse = true;
      const arreter = onSnapshot(requete, (snapshot) => {
        noterLecture(libelle, snapshot.size, snapshot.metadata.fromCache, snapshot.docChanges().length);
        appliquer(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
        if (premiereReponse) { premiereReponse = false; resoudre(); }
      }, (erreur) => {
        console.error(`Erreur écoute temps réel ${libelle} :`, erreur);
        if (premiereReponse) { premiereReponse = false; resoudre(); }
      });
      arretsStables.push(arreter);
    });


    const loadData = async () => {
      setLoading(true);
      console.log("AppContext: Début chargement des données");
      try {
        // --- CHARGEMENT UNIQUE (PARAMÈTRES) ---
        // Les 6 lectures sont indépendantes : on les lance en parallèle (Promise.all)
        // plutôt qu'en attendant chacune séquentiellement.
        const [projetDoc, sourcesSnap, exercicesSnap, budgetsSnap] = await Promise.all([
          getDoc(doc(db, 'parametres', 'projet')),
          getDocs(collection(db, 'sources')),
          getDocs(query(collection(db, 'exercices'), orderBy('annee', 'desc'))),
          getDocs(collection(db, 'budgets'))
        ]);

        if (projetDoc.exists()) {
          setProjet(projetDoc.data());
          // L'écran de connexion ne peut pas lire ces paramètres : on en retient
          // le nom et le logo pour qu'il affiche la bonne structure.
          retenirIdentite(projetDoc.data());
        }
        // Ces quatre lectures passent toujours par le serveur : getDocs ne
        // consulte pas la mémoire locale. Petites, mais payées à chaque
        // ouverture de l'application.
        noterLecture('Paramètres du projet', projetDoc.exists() ? 1 : 0, false);
        noterLecture('Sources de financement', sourcesSnap.size, false);
        noterLecture('Exercices', exercicesSnap.size, false);
        noterLecture('Budgets', budgetsSnap.size, false);

        setSources(sourcesSnap.docs.map(d => ({ id: d.id, ...d.data() })));
        setExercices(exercicesSnap.docs.map(d => ({ id: d.id, ...d.data() })));
        setBudgets(budgetsSnap.docs.map(d => ({ id: d.id, ...d.data() })));

        // Les deux plus grosses collections stables, en écouteurs (voir plus haut).
        // Les lignes sont triées dès l'arrivée : c'est la liste que tous les
        // écrans utilisent.
        await Promise.all([
          ecouterCollectionStable(
            query(collection(db, 'beneficiaires'), orderBy('nom')),
            setBeneficiaires,
            'bénéficiaires',
          ),
          ecouterCollectionStable(
            collection(db, 'lignesBudgetaires'),
            (lignes) => setLignesBudgetaires(trierLignesParCode(lignes)),
            'lignes budgétaires',
          ),
        ]);

        // --- CHARGEMENT TEMPS RÉEL (onSnapshot) ---
        console.log("AppContext: Accrochage des écouteurs temps réel");

        // Écouteur OPs — se limite à l'exercice actif + tout ce qui est encore "en
        // cours" (non clos) dans n'importe quel exercice + les OP importés historiques,
        // pour éviter de charger indéfiniment tous les OP archivés des années passées.
        // Le reste (exercices clos consultés via "afficher exercice antérieur") est
        // chargé à la demande par chargerExerciceOps.
        const activeExerciceId = exercicesSnap.docs.find(d => d.data().actif)?.id;
        const opsQuery = activeExerciceId
          ? query(collection(db, 'ops'), or(
              where('exerciceId', '==', activeExerciceId),
              where('statut', 'in', STATUTS_NON_CLOS),
              where('importAnterieur', '==', true)
            ))
          : query(collection(db, 'ops'), where('statut', 'in', STATUTS_NON_CLOS));
        // SYNCHRONISATION INCRÉMENTALE DES OP.
        //
        // Cette écoute renvoyait l'intégralité des OP à chaque ouverture de
        // l'application — 2 174 documents, dix-sept fois par jour et par poste.
        // La mémoire locale rendait l'affichage instantané mais ne réduisait
        // pas la facture : le serveur renvoyait tout, à chaque fois. C'est la
        // cause des dépassements de quota, mesurée et non plus supposée.
        //
        // On lit donc la liste complète dans la mémoire locale, qui ne coûte
        // rien, puis on ne demande au serveur que les OP modifiés depuis. Si la
        // mémoire est vide, trop ancienne ou illisible, on retombe sur le
        // chargement complet : mieux vaut payer une fois que travailler sur une
        // liste incomplète.
        const estDansLaPortee = dansLaPortee({ exerciceActifId: activeExerciceId, statutsNonClos: STATUTS_NON_CLOS });

        let opsEnMemoire = [];
        try {
          const enCache = await getDocsFromCache(opsQuery);
          opsEnMemoire = enCache.docs.map(d => ({ id: d.id, ...d.data() }));
          noterLecture('OP (mémoire locale)', opsEnMemoire.length, true, 0);
        } catch (e) {
          // Mémoire locale indisponible ou requête qu'elle ne sait pas servir :
          // on repart d'un chargement complet, sans rien casser.
          console.warn('Mémoire locale des OP indisponible, chargement complet :', e?.code || e);
          opsEnMemoire = [];
        }
        if (opsEnMemoire.length) setOpsLive(opsEnMemoire);

        const depuis = depuisQuand(opsEnMemoire);
        const suiviOps = depuis
          ? query(collection(db, 'ops'), where('updatedAt', '>=', depuis))
          : opsQuery;

        unsubOps = onSnapshot(suiviOps, (snapshot) => {
          noterLecture(
            depuis ? 'OP (modifications depuis la dernière fois)' : 'OP (chargement complet)',
            snapshot.size, snapshot.metadata.fromCache, snapshot.docChanges().length,
          );
          const recus = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
          setOpsLive(prev => fusionner(prev.length ? prev : opsEnMemoire, recus, estDansLaPortee));
        }, (error) => {
          console.error('Erreur écoute temps réel OPs:', error);
          window.alert("Impossible de recevoir les mises à jour des ordres de paiement en temps réel (session expirée ou permissions insuffisantes). Veuillez recharger la page.");
        });

        // Écouteur Bordereaux — se limite à l'exercice actif (même logique que les OP),
        // le reste est chargé à la demande par chargerExerciceBordereaux. Le tri se fait
        // côté client (et non via orderBy) pour éviter d'exiger un index composite.
        const btQuery = activeExerciceId
          ? query(collection(db, 'bordereaux'), where('exerciceId', '==', activeExerciceId))
          : query(collection(db, 'bordereaux'));
        unsubBordereaux = onSnapshot(btQuery, (snapshot) => {
          noterLecture('Bordereaux (écoute temps réel)', snapshot.size, snapshot.metadata.fromCache, snapshot.docChanges().length);
          console.log(`AppContext: Mise à jour reçue pour Bordereaux (${snapshot.size})`);
          setBordereauxLive(snapshot.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
        }, (error) => {
          console.error('Erreur écoute temps réel Bordereaux:', error);
          window.alert("Impossible de recevoir les mises à jour des bordereaux en temps réel (session expirée ou permissions insuffisantes). Veuillez recharger la page.");
        });

        } catch (error) {
        console.error('Erreur chargement données:', error);
      }
      // --- FIN DE LA FONCTION ASYNCHRONE ---
      // Nous coupons le chargement ICI, une fois que getDocs est fini ET onSnapshot accroché
      console.log("AppContext: Fin du chargement initial");
      setLoading(false);
    };

    loadData();
    
    return () => {
      // Désinscription des écouteurs pour éviter les fuites de mémoire
      if (unsubOps) unsubOps();
      if (unsubBordereaux) unsubBordereaux();
      arretsStables.forEach(arreter => arreter());
    };
  }, [user]); // Ne redémarre que si l'utilisateur change

  // Computed
  const exerciceActif = exercices.find(e => e.actif);

  // Logout
  const handleLogout = useCallback(async () => {
    try {
      await signOut(auth);
      localStorage.removeItem('gestion-op-currentPage');
      localStorage.removeItem('gestion-op-historiqueParams');
      localStorage.removeItem('gestion-op-activeBudgetSource');
      setCurrentPageState('dashboard');
    } catch (error) {
      console.error('Erreur de déconnexion:', error);
    }
  }, []);

  const value = useMemo(() => ({
    // Data
    projet, setProjet,
    sources, setSources,
    exercices, setExercices,
    lignesBudgetaires, setLignesBudgetaires,
    beneficiaires, setBeneficiaires,
    budgets, setBudgets,
    ops, setOps,
    chargerExerciceOps,
    chargerExerciceBordereaux,
    bordereaux, setBordereaux,
    // Navigation
    currentPage, setCurrentPage,
    historiqueParams, setHistoriqueParams,
    activeBudgetSource, setActiveBudgetSource,
    consultOpId, setConsultOpId,
    consultOpData, setConsultOpData,
    // Auth & Profil
    user, handleLogout,
    userProfile, setUserProfile,
    userRole, permissions, canAccessPage,
    profileLoading,
    accesRefuse,
    // Connectivité
    isOnline,
    // Computed
    exerciceActif,
    // Loading
    loading,
  }), [
    projet, setProjet,
    sources, setSources,
    exercices, setExercices,
    lignesBudgetaires, setLignesBudgetaires,
    beneficiaires, setBeneficiaires,
    budgets, setBudgets,
    ops, setOps,
    chargerExerciceOps,
    chargerExerciceBordereaux,
    bordereaux, setBordereaux,
    currentPage, setCurrentPage,
    historiqueParams, setHistoriqueParams,
    activeBudgetSource, setActiveBudgetSource,
    consultOpId, setConsultOpId,
    consultOpData, setConsultOpData,
    user, handleLogout,
    userProfile, setUserProfile,
    userRole, permissions, canAccessPage,
    profileLoading,
    accesRefuse,
    isOnline,
    exerciceActif,
    loading,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return context;
}

export default AppContext;
