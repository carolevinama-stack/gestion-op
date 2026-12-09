import React, { useState, useEffect, useRef } from 'react';
import { useAppContext } from '../context/AppContext';
import { trierLignesParCode } from '../utils/lignesBudgetaires';
import { formatMontant, libelleRib, escapeHtml } from '../utils/formatters';
import {
  calculerEngagementsAnterieurs,
  calculerEngagementActuel,
  calculerDisponible,
  prochainNumero,
  construireNumeroOp,
  maxNumeroExistant,
  calculerMontantTVA,
  montantDoitEtrePositif,
  filtrerOpProvisoiresPourAnnulation,
  filtrerOpProvisoiresPourDefinitif,
  idCompteurOp,
} from '../utils/opCalculs';
import { enregistrerJournal, nomUtilisateurJournal, ACTIONS_JOURNAL } from '../utils/journal';
import { buildOpPrintHtml } from '../utils/opPrint';
import { ARMOIRIE, LOGO_PIF2 } from '../utils/logos';
import { messageErreur } from '../utils/erreursFirebase';
// Base de données : l'interprète src/db.js expose les mêmes noms que
// firebase/firestore, au-dessus de Supabase — y compris writeBatch et
// runTransaction, qui gardent leurs garanties (lot validé d'un bloc,
// transaction rejouée si un document lu a changé). Seule cette ligne
// change ; aucun calcul n'est modifié.
import { db, collection, doc, getDocs, getDoc, query, where, runTransaction } from '../db';
import MontantInput from '../components/MontantInput';
import Autocomplete from '../components/Autocomplete';
import { noterLecture } from '../utils/compteurLectures';

// ==================== CONFIGURATION MODALE ====================
const MODAL_STYLES = {
  success: { 
    color: '#2e7d32', 
    bgIcon: '#e8f5e9', 
    btnBg: '#2e7d32',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#2e7d32" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-5"/></svg>
  },
  error: { 
    color: '#C43E3E', 
    bgIcon: '#ffebee', 
    btnBg: '#C43E3E',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#C43E3E" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
  },
  warning: { 
    color: '#C5961F', 
    bgIcon: '#fff3e0', 
    btnBg: '#C5961F',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#C5961F" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
  },
};

const ModalMessage = ({ data, onClose }) => {
  useEffect(() => {
    if (data && data.type === 'success') {
      const timer = setTimeout(() => {
        onClose();
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [data, onClose]);

  if (!data) return null;
  const style = MODAL_STYLES[data.type] || MODAL_STYLES.success;

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.4)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 10000, animation: 'fadeIn 0.2s ease-out'
    }} onClick={data.type === 'success' ? onClose : undefined}>
      <div style={{
        background: 'white', borderRadius: 20, padding: '32px',
        width: '90%', maxWidth: 400, textAlign: 'center',
        boxShadow: '0 10px 40px rgba(0,0,0,0.15)',
        transform: 'scale(1)', animation: 'scaleUp 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)'
      }} onClick={e => e.stopPropagation()}>
        
        <div style={{
          width: 64, height: 64, borderRadius: '50%', background: style.bgIcon,
          display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px auto'
        }}>
          {style.icon}
        </div>

        <h3 style={{ margin: '0 0 10px 0', color: '#1a1a1a', fontSize: 18, fontWeight: 700 }}>
          {data.title}
        </h3>
        
        <p style={{ margin: '0 0 24px 0', color: '#666', fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-line' }}>
          {data.message}
        </p>

        <button onClick={onClose} style={{
          background: style.btnBg, color: 'white', border: 'none',
          padding: '12px 24px', borderRadius: 12, fontSize: 14, fontWeight: 600,
          width: '100%', cursor: 'pointer', transition: 'transform 0.1s'
        }}>
          {data.type === 'success' ? 'Fermer' : 'D\'accord'}
        </button>
      </div>
    </div>
  );
};

const ConfirmModal = ({ data, onCancel, onConfirm }) => {
  if (!data) return null;
  const style = MODAL_STYLES.warning;

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.4)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 10000, animation: 'fadeIn 0.2s ease-out'
    }}>
      <div style={{
        background: 'white', borderRadius: 20, padding: '32px',
        width: '90%', maxWidth: 420, textAlign: 'center',
        boxShadow: '0 10px 40px rgba(0,0,0,0.15)',
        animation: 'scaleUp 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)'
      }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%', background: style.bgIcon,
          display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px auto'
        }}>
          {style.icon}
        </div>
        <h3 style={{ margin: '0 0 10px 0', color: '#1a1a1a', fontSize: 18, fontWeight: 700 }}>
          {data.title}
        </h3>
        <p style={{ margin: '0 0 24px 0', color: '#666', fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-line' }}>
          {data.message}
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onCancel} style={{
            flex: 1, background: '#f5f5f5', color: '#555', border: 'none',
            padding: '12px 20px', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer'
          }}>
            Annuler
          </button>
          <button onClick={onConfirm} style={{
            flex: 1, background: style.btnBg, color: 'white', border: 'none',
            padding: '12px 20px', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer'
          }}>
            Confirmer
          </button>
        </div>
      </div>
    </div>
  );
};

// ==================== PAGE NOUVEL OP ====================
const typeColors = { PROVISOIRE: '#ff9800', DIRECT: '#D4722A', DEFINITIF: '#D4722A', ANNULATION: '#C43E3E' };

// Largeur du panneau d'aperçu. Assez large pour lire le document, assez
// étroite pour que le formulaire reste confortable à côté.
const LARGEUR_APERCU = 'min(46vw, 760px)';

const PageNouvelOp = () => {
  const { sources, beneficiaires, budgets, ops, exercices, exerciceActif, projet, consultOpData, setConsultOpData, setCurrentPage, userProfile } = useAppContext();
  
  const defaultForm = { type: '', beneficiaireId: '', ribIndex: 0, modeReglement: 'VIREMENT', objet: '', piecesJustificatives: '', montant: '', ligneBudgetaire: '', montantTVA: '', tvaRecuperable: null, opProvisoireNumero: '', opProvisoireId: '', opProvisoireIds: [], opProvisoireManuel: '' };

  const loadDraft = () => {
    try {
      const saved = localStorage.getItem('op_draft_v3');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return defaultForm;
  };
  const loadSource = () => {
    try {
      const saved = localStorage.getItem('op_draft_source');
      if (saved && sources.find(s => s.id === saved)) return saved;
    } catch (e) {}
    return sources[0]?.id || null;
  };

  const [activeSource, setActiveSource] = useState(loadSource);
  const [modal, setModal] = useState(null);
  const [apercuOuvert, setApercuOuvert] = useState(false);
  const [apercuHtml, setApercuHtml] = useState('');
  const [confirmData, setConfirmData] = useState(null);
  const confirmResolveRef = useRef(null);
  const askConfirm = (title, message) => new Promise((resolve) => {
    confirmResolveRef.current = resolve;
    setConfirmData({ title, message });
  });
  const closeConfirm = (result) => {
    if (confirmResolveRef.current) confirmResolveRef.current(result);
    setConfirmData(null);
  }; 
  const [form, setForm] = useState(loadDraft);
  const [saving, setSaving] = useState(false);
  const [autresBeneficiairesDefinitif, setAutresBeneficiairesDefinitif] = useState(false);

  useEffect(() => {
    try { localStorage.setItem('op_draft_v3', JSON.stringify(form)); } catch (e) {}
  }, [form]);
  useEffect(() => {
    try { if (activeSource) localStorage.setItem('op_draft_source', activeSource); } catch (e) {}
  }, [activeSource]);

  const currentSourceObj = sources.find(s => s.id === activeSource);
  const selectedBeneficiaire = beneficiaires.find(b => b.id === form.beneficiaireId);

  useEffect(() => {
    if (consultOpData && consultOpData._duplicate) {
      const op = consultOpData;
      if (op.sourceId) setActiveSource(op.sourceId);
      setForm({
        type: op.type === 'ANNULATION' ? 'PROVISOIRE' : op.type,
        beneficiaireId: op.beneficiaireId || '',
        ribIndex: 0,
        modeReglement: op.modeReglement || 'VIREMENT',
        objet: op.objet || '',
        piecesJustificatives: op.piecesJustificatives || '',
        montant: '',
        ligneBudgetaire: op.ligneBudgetaire || '',
        montantTVA: '',
        tvaRecuperable: op.tvaRecuperable === true ? true : op.tvaRecuperable === false ? false : null,
        opProvisoireNumero: '',
        opProvisoireId: '',
        opProvisoireIds: [],
        opProvisoireManuel: ''
      });
      if (setConsultOpData) setConsultOpData(null);
    }
    // Volontairement déclenché par le seul consultOpData : cet effet doit
    // s'exécuter à l'arrivée d'un OP à charger, pas à chaque recréation des
    // fonctions qu'il appelle — ce qui rechargerait le formulaire en cours de saisie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consultOpData]);
  
  const getBeneficiaireRibs = (ben) => {
    if (!ben) return [];
    if (ben.ribs && ben.ribs.length > 0) return ben.ribs;
    if (ben.rib) return [{ banque: '', numero: ben.rib }];
    return [];
  };
  
  const beneficiaireRibs = getBeneficiaireRibs(selectedBeneficiaire);
  const selectedRib = beneficiaireRibs[form.ribIndex] || beneficiaireRibs[0] || null;

  const currentBudget = budgets
    .filter(b => b.sourceId === activeSource && b.exerciceId === exerciceActif?.id)
    .sort((a, b) => (b.version || 1) - (a.version || 1))[0];

  const selectedLigne = currentBudget?.lignes?.find(l => l.code === form.ligneBudgetaire);

  const getDotation = () => selectedLigne?.dotation || 0;
  
  const getEngagementsAnterieurs = () => calculerEngagementsAnterieurs(ops, { sourceId: activeSource, exerciceId: exerciceActif?.id, ligneBudgetaire: form.ligneBudgetaire });

  const getEngagementActuel = () => calculerEngagementActuel(form.montant, form.type);

  const getEngagementsCumules = () => getEngagementsAnterieurs() + getEngagementActuel();
  const getDisponible = () => calculerDisponible(getDotation(), getEngagementsAnterieurs(), getEngagementActuel());

  const opProvisoiresAnnulation = filtrerOpProvisoiresPourAnnulation(ops, { beneficiaireId: form.beneficiaireId, sourceId: activeSource });

  const opProvisoiresDefinitif = filtrerOpProvisoiresPourDefinitif(ops, { beneficiaireId: form.beneficiaireId, sourceId: activeSource, autresBeneficiaires: autresBeneficiairesDefinitif });


  const getOpProvLabel = (op) => {
    const ben = beneficiaires.find(b => b.id === op.beneficiaireId);
    const ex = exercices.find(e => e.id === op.exerciceId);
    const isExtra = op.importAnterieur ? ' [Extra]' : '';
    const isAutreEx = (exerciceActif && op.exerciceId !== exerciceActif.id && ex) ? ` (${ex.annee})` : '';
    return `${op.numero}${isExtra}${isAutreEx} - ${ben?.nom || 'N/A'} - ${formatMontant(op.montant)} F`;
  };

  // ==================== APERÇU AVANT ENREGISTREMENT ====================
  // Le même gabarit que l'impression depuis Consulter OP, nourri par le
  // formulaire en cours de saisie plutôt que par un OP enregistré. Il n'écrit
  // rien : il ne fait que montrer ce que donnera le document.
  //
  // Le numéro affiché est PROVISOIRE. Le vrai est attribué à l'enregistrement,
  // à l'intérieur de la transaction : deux personnes qui saisissent en même
  // temps ne peuvent ainsi pas recevoir le même. L'aperçu le signale, pour
  // qu'un numéro lu ici ne soit pas recopié ailleurs comme s'il était acquis.
  const apercuIncomplet = () => !selectedBeneficiaire || !form.montant || !form.ligneBudgetaire;

  const construireApercu = () => buildOpPrintHtml({
    selectedOp: {
      numero: genererNumero(),
      type: form.type,
      objet: form.objet,
      piecesJustificatives: form.piecesJustificatives,
      ligneBudgetaire: form.ligneBudgetaire,
      modeReglement: form.modeReglement,
    },
    ben: selectedBeneficiaire,
    src: currentSourceObj,
    projet,
    exerciceActif,
    selectedRib,
    engAnterieurs: getEngagementsAnterieurs(),
    engActuel: getEngagementActuel(),
    dotation: getDotation(),
    formatMontant,
    escapeHtml,
    LOGO_PIF2,
    ARMOIRIE,
    integre: true,
  });

  const handleApercu = () => {
    if (apercuOuvert) { setApercuOuvert(false); return; }
    if (apercuIncomplet()) {
      setModal({
        type: 'error',
        title: 'Aperçu impossible',
        message: "Renseignez au moins le bénéficiaire, le montant et la ligne budgétaire pour voir l'aperçu.",
      });
      return;
    }
    setApercuHtml(construireApercu());
    setApercuOuvert(true);
  };

  // Le panneau suit la saisie. On attend un court silence avant de recalculer :
  // le document est rendu dans un cadre isolé, qui se recharge entièrement à
  // chaque changement et perdrait sa position de lecture à chaque frappe.
  // Tant que le formulaire est incomplet, on garde le dernier document affiché
  // plutôt que de le vider.
  useEffect(() => {
    if (!apercuOuvert || apercuIncomplet()) return undefined;
    const minuterie = setTimeout(() => setApercuHtml(construireApercu()), 400);
    return () => clearTimeout(minuterie);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apercuOuvert, form, selectedBeneficiaire, selectedRib, currentSourceObj, exerciceActif, ops]);

  const genererNumero = () => {
    const sigleProjet = projet?.sigle || 'PROJET';
    const sigleSource = currentSourceObj?.sigle || 'OP';
    const annee = exerciceActif?.annee || new Date().getFullYear();
    const nextNum = prochainNumero(ops, { sourceId: activeSource, exerciceId: exerciceActif?.id });
    return construireNumeroOp(nextNum, { sigleProjet, sigleSource, annee });
  };

  const handleSelectOpProvisoire = (opId) => {
    if (!opId) { setForm({ ...form, opProvisoireId: '', opProvisoireNumero: '', opProvisoireManuel: '' }); return; }
    const op = ops.find(o => o.id === opId);
    if (op) {
      setForm({
        ...form, opProvisoireId: opId, opProvisoireNumero: op.numero, opProvisoireManuel: '',
        beneficiaireId: op.beneficiaireId, ligneBudgetaire: op.ligneBudgetaire,
        modeReglement: op.modeReglement || 'VIREMENT',
        montant: String(-Math.abs(op.montant || 0)), 
        objet: `Annulation OP ${op.numero} - ${op.objet || ''}`,
        piecesJustificatives: `OP ${op.numero}`
      });
    }
  };

  const handleSelectOpProvisoiresMulti = (opId, checked) => {
    const currentIds = form.opProvisoireIds || [];
    const newIds = checked ? [...currentIds, opId] : currentIds.filter(id => id !== opId);
    const selectedOps = newIds.map(id => ops.find(o => o.id === id)).filter(Boolean);
    const numeros = selectedOps.map(o => o.numero).join(', ');
    const libelles = [...new Set(selectedOps.map(o => o.objet).filter(Boolean))].join(' / ');
    
    const updates = { ...form, opProvisoireIds: newIds, opProvisoireId: newIds[0] || '', opProvisoireManuel: '' };
    if (newIds.length > 0) {
      updates.objet = `Régularisation OP ${numeros} - ${libelles}`;
    }
    if (selectedOps.length === 1) {
      updates.beneficiaireId = selectedOps[0].beneficiaireId;
      updates.ligneBudgetaire = selectedOps[0].ligneBudgetaire;
      updates.modeReglement = selectedOps[0].modeReglement || 'VIREMENT';
    }
    setForm(updates);
  };

  const handleClear = () => {
    setForm(defaultForm);
    try { localStorage.removeItem('op_draft_v3'); } catch (e) {}
  };

  const handleSave = async () => {
    if (!form.type) { setModal({ type: 'error', title: 'Type manquant', message: 'Veuillez sélectionner un type d\'OP' }); return; }
    if (!activeSource) { setModal({ type: 'error', title: 'Source manquante', message: 'Veuillez sélectionner une source de financement' }); return; }
    if (!exerciceActif) { setModal({ type: 'error', title: 'Exercice manquant', message: 'Aucun exercice actif' }); return; }
    if (!form.beneficiaireId) { setModal({ type: 'error', title: 'Champ obligatoire', message: 'Veuillez sélectionner un bénéficiaire' }); return; }
    if (form.modeReglement === 'VIREMENT' && !selectedRib) { setModal({ type: 'error', title: 'RIB manquant', message: 'Veuillez renseigner un RIB pour le bénéficiaire' }); return; }
    if (!form.ligneBudgetaire) { setModal({ type: 'error', title: 'Champ obligatoire', message: 'Veuillez sélectionner une ligne budgétaire' }); return; }
    if (!form.objet.trim()) { setModal({ type: 'error', title: 'Champ obligatoire', message: 'Veuillez saisir l\'objet de la dépense' }); return; }
    if (!form.piecesJustificatives.trim()) { setModal({ type: 'error', title: 'Champ obligatoire', message: 'Veuillez renseigner les pièces justificatives' }); return; }
    
    let finalMontant = parseFloat(form.montant);
    if (isNaN(finalMontant) || finalMontant === 0) { 
      setModal({ type: 'error', title: 'Champ obligatoire', message: 'Veuillez saisir un montant valide' }); return; 
    }

    if (montantDoitEtrePositif(form.type) && finalMontant < 0) {
      setModal({ type: 'error', title: 'Montant invalide', message: 'Le montant d\'un OP Provisoire doit être positif.' }); return;
    }
    if (['DIRECT', 'DEFINITIF'].includes(form.type) && finalMontant < 0) {
      const okNeg = await askConfirm('Montant négatif', `Le montant saisi est négatif (${formatMontant(finalMontant)} FCFA). Voulez-vous vraiment enregistrer cet OP ${form.type === 'DIRECT' ? 'Direct' : 'Définitif'} avec un montant négatif ?`);
      if (!okNeg) return;
    }
    if (form.type === 'ANNULATION') {
      finalMontant = -Math.abs(finalMontant);
    }

    if (['DIRECT', 'DEFINITIF'].includes(form.type) && form.tvaRecuperable === null) {
      setModal({ type: 'error', title: 'Champ obligatoire', message: 'Veuillez indiquer si la TVA est récupérable (OUI / NON)' }); return;
    }
    if (['DIRECT', 'DEFINITIF'].includes(form.type) && form.tvaRecuperable === true && (!form.montantTVA || parseFloat(form.montantTVA) === 0)) {
      setModal({ type: 'error', title: 'Champ obligatoire', message: 'TVA récupérable : veuillez saisir le montant de la TVA' }); return;
    }
    if (form.type === 'ANNULATION' && !form.opProvisoireId && !form.opProvisoireManuel.trim()) {
      setModal({ type: 'error', title: 'Champ obligatoire', message: 'Veuillez sélectionner ou saisir le N° d\'OP Provisoire à annuler' }); return;
    }
    if (form.type === 'DEFINITIF' && (form.opProvisoireIds || []).length === 0 && !form.opProvisoireManuel.trim()) {
      setModal({ type: 'error', title: 'Champ obligatoire', message: 'Veuillez sélectionner ou saisir le(s) N° d\'OP Provisoire à régulariser' }); return;
    }
    if (form.type === 'DEFINITIF' && (form.opProvisoireIds || []).length > 0) {
      const autresBens = [...new Set(
        (form.opProvisoireIds || [])
          .map(id => ops.find(o => o.id === id))
          .filter(op => op && op.beneficiaireId !== form.beneficiaireId)
          .map(op => beneficiaires.find(b => b.id === op.beneficiaireId)?.nom || 'N/A')
      )];
      if (autresBens.length > 0) {
        const okAutreBen = await askConfirm('Bénéficiaire différent', `Cet OP Définitif sera rattaché à (au moins) un OP Provisoire du bénéficiaire "${autresBens.join('", "')}", différent du bénéficiaire de cet OP. Voulez-vous continuer ?`);
        if (!okAutreBen) return;
      }
    }
    if (form.type !== 'ANNULATION' && getDisponible() < 0) {
      setModal({ type: 'error', title: 'Budget insuffisant', message: `Disponible : ${formatMontant(getDisponible())} FCFA` }); return;
    }

    setSaving(true);
    try {
      let opProvFields = {};
      if (form.type === 'ANNULATION') {
        opProvFields.opProvisoireId = form.opProvisoireId || null;
        opProvFields.opProvisoireNumero = form.opProvisoireId ? form.opProvisoireNumero : form.opProvisoireManuel.trim() || null;
      } else if (form.type === 'DEFINITIF') {
        const ids = form.opProvisoireIds || [];
        const numeros = ids.map(id => ops.find(o => o.id === id)?.numero || '').filter(Boolean);
        opProvFields.opProvisoireId = ids[0] || null;
        opProvFields.opProvisoireIds = ids.length > 0 ? ids : null;
        opProvFields.opProvisoireNumero = ids.length > 0 ? numeros.join(', ') : form.opProvisoireManuel.trim() || null;
        opProvFields.opProvisoireNumeros = numeros.length > 0 ? numeros : null;
      }

      // Attribution du numéro : mêmes règles qu'avant (compteur dédié par source/exercice,
      // avec repli sur le scan de la collection ops si le compteur n'existe pas encore).
      const sigleProjet = projet?.sigle || 'PROJET';
      const sigleSource = currentSourceObj?.sigle || 'OP';
      const annee = exerciceActif?.annee || new Date().getFullYear();
      const compteurId = idCompteurOp(activeSource, exerciceActif?.id);
      const compteurRef = doc(db, 'compteurs', compteurId);

      let initCount = 0;
      const snapCheck = await getDoc(compteurRef);
      if (!snapCheck.exists()) {
        const allOpsSnap = await getDocs(query(
          collection(db, 'ops'),
          where('sourceId', '==', activeSource),
          where('exerciceId', '==', exerciceActif.id)
        ));
        initCount = maxNumeroExistant(allOpsSnap.docs.map(d => d.data()));
      }

      const newOpRef = doc(collection(db, 'ops'));

      // Tout est regroupé dans UNE seule transaction, dans cet ordre :
      // 1) vérifier le budget disponible en relisant les engagements depuis Firestore
      //    (pas depuis le cache React `ops`) 2) rejeter si insuffisant 3) attribuer le
      // numéro chronologique 4) créer l'OP. Ainsi aucun numéro n'est consommé si le
      // budget ne le permet pas.
      const opData = await runTransaction(db, async (tx) => {
        const dotation = getDotation(); // FIGÉ

        if (form.type !== 'ANNULATION') {
          // Le budget est revérifié ici depuis Firestore, et non depuis le cache
          // React : c'est ce qui garantit qu'un OP saisi entre-temps par
          // quelqu'un d'autre est bien pris en compte.
          //
          // La requête ne ramène que les OP de la LIGNE BUDGÉTAIRE concernée.
          // Elle ramenait auparavant tous les OP de l'exercice à chaque création,
          // alors que le calcul ci-dessous les filtre de toute façon sur cette
          // ligne : sur un exercice bien rempli, c'est des centaines de lectures
          // économisées par OP créé. C'est la première cause du dépassement du
          // quota du 9 septembre 2026.
          //
          // Repli prudent : si cette requête à trois filtres devait exiger un
          // index que le projet n'a pas, on retombe sur l'ancienne, plus large.
          // Le résultat du calcul est identique dans les deux cas.
          let docsPourEngagements;
          try {
            const snapLigne = await getDocs(query(
              collection(db, 'ops'),
              where('sourceId', '==', activeSource),
              where('exerciceId', '==', exerciceActif.id),
              where('ligneBudgetaire', '==', form.ligneBudgetaire)
            ));
            docsPourEngagements = snapLigne.docs;
          } catch (e) {
            console.warn('Requête par ligne budgétaire indisponible, repli sur l\'exercice complet :', e?.code || e);
            const snapExercice = await getDocs(query(collection(db, 'ops'), where('sourceId', '==', activeSource), where('exerciceId', '==', exerciceActif.id)));
            docsPourEngagements = snapExercice.docs;
          }

          noterLecture("Budget revérifié à l'enregistrement", docsPourEngagements.length, false);

          const engagementsReels = calculerEngagementsAnterieurs(
            docsPourEngagements.map(d => d.data()),
            { sourceId: activeSource, exerciceId: exerciceActif.id, ligneBudgetaire: form.ligneBudgetaire }
          );

          const disponibleReel = calculerDisponible(dotation, engagementsReels, finalMontant);

          if (disponibleReel < 0) {
            throw new Error(`BUDGET_INSUFFISANT:${formatMontant(dotation - engagementsReels)}`);
          }
        }

        const snap = await tx.get(compteurRef);
        const currentCount = snap.exists() ? (snap.data().count || 0) : initCount;
        const nextNum = currentCount + 1;
        const numero = construireNumeroOp(nextNum, { sigleProjet, sigleSource, annee });
        tx.set(compteurRef, { count: nextNum, type: 'OP', sourceId: activeSource, exerciceId: exerciceActif?.id, updatedAt: new Date().toISOString() });

        // MODIFICATION : Capturer les données "Figées" (Nom, Libellé, Dotation)
        const newOpData = {
          numero,
          type: form.type,
          sourceId: activeSource,
          exerciceId: exerciceActif.id,
          beneficiaireId: form.beneficiaireId,
          beneficiaireNom: selectedBeneficiaire?.nom || 'N/A', // FIGÉ
          modeReglement: form.modeReglement,
          rib: selectedRib || null,
          ligneBudgetaire: form.ligneBudgetaire,
          libelleLigne: selectedLigne?.libelle || '', // FIGÉ
          dotationFigee: dotation, // FIGÉ
          objet: form.objet.trim(),
          piecesJustificatives: form.piecesJustificatives.trim(),
          montant: finalMontant,
          montantTVA: calculerMontantTVA(finalMontant, form.montantTVA),
          tvaRecuperable: form.tvaRecuperable === true,
          statut: 'EN_COURS',
          ...opProvFields,
          dateCreation: new Date().toISOString().split('T')[0],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          creePar: userProfile?.nom || userProfile?.email || 'Inconnu'
        };

        tx.set(newOpRef, newOpData);
        return newOpData;
      });

      // La liste des OP n'est volontairement pas mise à jour ici : l'écouteur
      // temps réel d'AppContext s'en charge. L'ajouter à la main en plus
      // faisait apparaître le nouvel OP deux fois, le temps que l'écouteur
      // livre sa propre version.

      enregistrerJournal({
        action: ACTIONS_JOURNAL.CREATION,
        opId: newOpRef.id,
        opNumero: opData.numero,
        details: `OP ${opData.type} créé — ${formatMontant(opData.montant)} FCFA — ${opData.objet}`,
        utilisateur: nomUtilisateurJournal(userProfile),
      });

      setModal({ type: 'success', title: 'OP créé avec succès', message: `L'ordre de paiement N° ${opData.numero} a été enregistré.` });
      handleClear();
    } catch (error) {
      console.error('Erreur:', error);
      if (typeof error.message === 'string' && error.message.startsWith('BUDGET_INSUFFISANT:')) {
        const disponibleReel = error.message.split(':')[1];
        setModal({ type: 'error', title: 'Budget insuffisant', message: `Le budget a changé pendant votre saisie. Disponible réel : ${disponibleReel} FCFA.` });
      } else {
        // Le code d'erreur renvoyé par Firebase est repris tel quel dans le
        // message : sans lui, un refus de droits et une coupure réseau se
        // ressemblaient, et il fallait la console du navigateur pour trancher.
        const { titre, message } = messageErreur(error);
        setModal({ type: 'error', title: titre, message });
      }
    }
    setSaving(false);
  };

  const accent = currentSourceObj?.couleur || '#2E9940';
  const labelStyle = { display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 8, color: '#6c757d', letterSpacing: 0.3 };
  const fieldStyle = { padding: '12px 14px', background: '#f8f9fa', borderRadius: 8, fontSize: 14, border: '1.5px solid #e0e0e0', width: '100%', boxSizing: 'border-box', height: 44, color: '#000000' };
  const editFieldStyle = { ...fieldStyle, background: '#fffde7', border: `1.5px solid ${accent}40`, color: '#000000' };
  const sectionTitle = (icon, label) => (
    <div style={{ fontSize: 13, fontWeight: 700, color: accent, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ fontSize: 14 }}>{icon}</span> {label}
    </div>
  );

  return (
    <div className="nouvelop-form" style={{ paddingRight: apercuOuvert ? LARGEUR_APERCU : 0, transition: 'padding-right 0.2s' }}>
      <style>{`
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes scaleUp { from { transform: scale(0.9); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        .nouvelop-form *, .nouvelop-form *::before, .nouvelop-form *::after { box-sizing: border-box; }
        .nouvelop-form input, .nouvelop-form select, .nouvelop-form textarea { box-sizing: border-box; color: #000000; }
      `}</style>
      
      {/* L'aperçu est rendu dans un cadre isolé : le document imprimé porte ses
          propres styles, qui déborderaient sur l'application s'ils étaient
          insérés directement dans la page. Le panneau est fixé à droite et la
          page se resserre d'autant : le formulaire reste utilisable pendant que
          le document se met à jour, à côté. */}
      {apercuOuvert && (
        <aside style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: LARGEUR_APERCU, background: '#fff', borderLeft: '1px solid #e0e0e0', boxShadow: '-6px 0 24px rgba(0,0,0,0.08)', zIndex: 1200, display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '12px 16px', background: '#FFF8E1', borderBottom: '1px solid #E8B931', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div style={{ fontSize: 12, color: '#8a6d00', lineHeight: 1.45 }}>
              <b>Aperçu avant enregistrement.</b> Le numéro affiché est provisoire : le numéro définitif est attribué à l'enregistrement.
            </div>
            <button onClick={() => setApercuOuvert(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 13, fontWeight: 700, color: '#8a6d00', whiteSpace: 'nowrap' }}>Fermer</button>
          </div>
          <iframe title="Aperçu de l'ordre de paiement" srcDoc={apercuHtml} style={{ flex: 1, width: '100%', border: 'none' }} />
        </aside>
      )}

      <ModalMessage data={modal} onClose={() => setModal(null)} />
      <ConfirmModal data={confirmData} onCancel={() => closeConfirm(false)} onConfirm={() => closeConfirm(true)} />

      <div style={{ maxWidth: 1020, margin: '0 auto', marginBottom: 4 }}>
        <label style={{ ...labelStyle, fontSize: 12, marginBottom: 10 }}>SOURCE DE FINANCEMENT</label>
        <div style={{ display: 'flex', gap: 12 }}>
          {sources.map(s => {
            const isActive = activeSource === s.id;
            return (
              <div key={s.id} onClick={() => setActiveSource(s.id)}
                style={{ flex: 1, padding: '16px 20px', borderRadius: 12, cursor: 'pointer', background: isActive ? s.couleur : 'white', border: isActive ? `2px solid ${s.couleur}` : '2px solid #e0e0e0', boxShadow: isActive ? `0 4px 16px ${s.couleur}33` : '0 1px 3px rgba(0,0,0,0.04)', transition: 'all 0.25s' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: isActive ? 'white' : s.couleur }}>{s.sigle || s.nom}</div>
                    <div style={{ fontSize: 11, color: isActive ? 'rgba(255,255,255,0.8)' : '#999', marginTop: 2 }}>{s.nom}</div>
                  </div>
                  {isActive && <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'rgba(255,255,255,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ color: 'white', fontSize: 16, fontWeight: 700 }}>✓</span></div>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {!exerciceActif ? (
        <div style={{ maxWidth: 1020, margin: '0 auto', background: 'white', borderRadius: 12, textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 14, color: '#C43E3E', fontWeight: 700 }}>Attention</div>
          <p style={{ color: '#C5961F', fontWeight: 600 }}>Aucun exercice actif</p>
          <p style={{ color: '#6c757d' }}>Veuillez définir un exercice actif dans les <span style={{ color: accent, cursor: 'pointer', textDecoration: 'underline' }} onClick={() => setCurrentPage('parametres')}>Paramètres</span></p>
        </div>
      ) : (
        <div style={{ maxWidth: 1020, margin: '0 auto', background: 'white', borderRadius: 12, boxShadow: '0 2px 8px rgba(0,0,0,0.06)', borderTop: `3px solid ${accent}` }}>
          <div style={{ padding: '24px 28px 20px' }}>

            <div style={{ display: 'flex', gap: 8, alignItems: 'end', marginBottom: 16, flexWrap: 'wrap' }}>
              <div style={{ flex: '0 1 auto' }}>
                <label style={labelStyle}>N° OP (auto)</label>
                <span style={{ padding: '10px 12px', background: '#f8f9fa', border: '1.5px solid #e0e0e0', borderRadius: 8, fontFamily: 'monospace', fontWeight: 800, fontSize: 13, display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap', height: 44, color: '#000000' }}>{genererNumero()}</span>
              </div>
              <div style={{ flex: '0 0 auto' }}>
                <label style={labelStyle}>TYPE *</label>
                <select value={form.type}
                  onChange={(e) => { setForm({ ...form, type: e.target.value, opProvisoireId: '', opProvisoireNumero: '', opProvisoireIds: [], opProvisoireManuel: '', tvaRecuperable: ['DIRECT', 'DEFINITIF'].includes(e.target.value) ? null : form.tvaRecuperable }); setAutresBeneficiairesDefinitif(false); }}
                  style={{ padding: '10px 10px', border: `1.5px solid ${(typeColors[form.type] || '#999')}40`, borderRadius: 8, fontWeight: 700, fontSize: 13, color: typeColors[form.type] || '#000000', cursor: 'pointer', background: '#fff', height: 44 }}>
                  <option value="" disabled>-- Sélectionner --</option>
                  <option value="PROVISOIRE">Provisoire</option>
                  <option value="DIRECT">Direct</option>
                  <option value="DEFINITIF">Définitif</option>
                  <option value="ANNULATION">✕ Annulation</option>
                </select>
              </div>
              <div style={{ flex: '0 0 auto' }}>
                <label style={labelStyle}>DATE</label>
                <span style={{ padding: '10px 12px', background: '#f8f9fa', border: '1.5px solid #e0e0e0', borderRadius: 8, fontFamily: 'monospace', fontSize: 13, display: 'inline-flex', alignItems: 'center', height: 44, color: '#000000' }}>{new Date().toISOString().split('T')[0]}</span>
              </div>

              {form.type === 'ANNULATION' && (
                <div style={{ flex: '1 1 auto', minWidth: 280 }}>
                  <label style={{ display: 'block', fontSize: 9, fontWeight: 700, marginBottom: 3, color: '#C43E3E' }}>OP PROV. À ANNULER *</label>
                  <Autocomplete
                    options={opProvisoiresAnnulation.map(op => ({ value: op.id, label: getOpProvLabel(op), searchFields: [op.numero, beneficiaires.find(b => b.id === op.beneficiaireId)?.nom || '', String(op.montant)] }))}
                    value={form.opProvisoireId ? opProvisoiresAnnulation.filter(o => o.id === form.opProvisoireId).map(op => ({ value: op.id, label: getOpProvLabel(op) }))[0] || null : null}
                    onChange={(option) => {
                      if (option?.value) { handleSelectOpProvisoire(option.value); }
                      else { setForm({ ...form, opProvisoireId: '', opProvisoireNumero: '' }); }
                    }}
                    placeholder="Sélectionner un OP provisoire..."
                    noOptionsMessage="Aucun OP provisoire disponible"
                    accentColor="#C43E3E"
                  />
                  <div style={{ marginTop: 6 }}>
                    <div style={{ fontSize: 10, color: '#999', marginBottom: 3 }}>Hors système :</div>
                    <input type="text" value={form.opProvisoireManuel}
                      onChange={(e) => setForm({ ...form, opProvisoireManuel: e.target.value, opProvisoireId: '', opProvisoireNumero: '' })}
                      placeholder="Saisir N° manuellement..."
                      style={{ padding: '8px 12px', fontSize: 12, borderRadius: 6, border: '1.5px solid #e0e0e0', width: '100%', boxSizing: 'border-box', background: '#fffde7', color: '#000000' }}
                    />
                  </div>
                </div>
              )}
              {form.type === 'DEFINITIF' && (
                <div style={{ flex: '1 1 auto', minWidth: 320 }}>
                  <label style={{ display: 'block', fontSize: 9, fontWeight: 700, marginBottom: 3, color: '#2e7d32' }}>OP PROV. À RÉGULARISER *</label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#666', marginBottom: 4, cursor: 'pointer' }}>
                    <input type="checkbox" checked={autresBeneficiairesDefinitif} onChange={(e) => setAutresBeneficiairesDefinitif(e.target.checked)} />
                    Afficher aussi les OP provisoires d'un autre bénéficiaire
                  </label>
                  <Autocomplete
                    isMulti
                    options={opProvisoiresDefinitif.map(op => ({ value: op.id, label: getOpProvLabel(op), searchFields: [op.numero, beneficiaires.find(b => b.id === op.beneficiaireId)?.nom || '', String(op.montant)] }))}
                    value={(form.opProvisoireIds || []).map(id => {
                      const op = ops.find(o => o.id === id);
                      return op ? { value: op.id, label: getOpProvLabel(op) } : null;
                    }).filter(Boolean)}
                    onChange={(selected) => {
                      if (!selected || selected.length === 0) {
                        setForm({ ...form, opProvisoireIds: [], opProvisoireId: '', opProvisoireNumero: '', objet: '' });
                      } else {
                        const newIds = selected.map(s => s.value);
                        const removedId = (form.opProvisoireIds || []).find(id => !newIds.includes(id));
                        const addedId = newIds.find(id => !(form.opProvisoireIds || []).includes(id));
                        if (addedId) handleSelectOpProvisoiresMulti(addedId, true);
                        else if (removedId) handleSelectOpProvisoiresMulti(removedId, false);
                      }
                    }}
                    placeholder={form.beneficiaireId ? "Sélectionner un ou plusieurs OP provisoires..." : "Sélectionner d'abord un bénéficiaire"}
                    isDisabled={!form.beneficiaireId}
                    noOptionsMessage="Aucun OP provisoire disponible"
                    accentColor="#2e7d32"
                  />
                  <div style={{ marginTop: 6 }}>
                    <div style={{ fontSize: 10, color: '#999', marginBottom: 3 }}>Hors système :</div>
                    <input type="text" value={form.opProvisoireManuel}
                      onChange={(e) => setForm({ ...form, opProvisoireManuel: e.target.value, opProvisoireIds: [], opProvisoireId: '' })}
                      placeholder="Saisir N° manuellement..."
                      style={{ padding: '8px 12px', fontSize: 12, borderRadius: 6, border: '1.5px solid #e0e0e0', width: '100%', boxSizing: 'border-box', background: '#fffde7', color: '#000000' }}
                    />
                  </div>
                </div>
              )}

              <div style={{ marginLeft: 'auto' }}>
                <button onClick={handleClear} style={{ padding: '10px 18px', borderRadius: 8, border: 'none', background: '#C43E3E', fontSize: 12, fontWeight: 600, color: 'white', cursor: 'pointer', whiteSpace: 'nowrap' }}>EFFACER</button>
              </div>
            </div>

            <div style={{ height: 1, background: '#f0f0f0', marginBottom: 20 }} />

            <div style={{ marginBottom: 24 }}>
              {sectionTitle('', 'Bénéficiaire & Règlement')}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 3fr', gap: 16, alignItems: 'end' }}>
                <div style={{ gridColumn: '1 / 3' }}>
                  <label style={labelStyle}>NOM / RAISON SOCIALE *</label>
                  <Autocomplete
                    options={beneficiaires.map(b => ({ value: b.id, label: b.nom, searchFields: [b.nom, b.ncc || '', ...(b.ribs || []).map(r => r.numero), ...(b.ribs || []).map(r => r.banque), b.rib || ''] }))}
                    value={form.beneficiaireId ? { value: form.beneficiaireId, label: beneficiaires.find(b => b.id === form.beneficiaireId)?.nom || '' } : null}
                    onChange={(option) => setForm({ ...form, beneficiaireId: option?.value || '', ribIndex: 0 })}
                    placeholder="Rechercher par nom ou NCC..."
                    isDisabled={form.type === 'ANNULATION' && !!form.opProvisoireId}
                    noOptionsMessage="Aucun bénéficiaire trouvé"
                    accentColor={accent}
                  />
                </div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'end' }}>
                  <div>
                    <label style={labelStyle}>N°CC</label>
                    <div style={{ ...fieldStyle, height: 44, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap', minWidth: 100 }}>{selectedBeneficiaire?.ncc || ''}</div>
                  </div>
                  <div>
                    <label style={labelStyle}>RÈGLEMENT</label>
                    <div style={{ display: 'flex', gap: 4, height: 44, alignItems: 'center' }}>
                      {['ESPECES', 'CHEQUE', 'VIREMENT'].map(mode => {
                        const active = form.modeReglement === mode;
                        return (
                          <div key={mode} onClick={() => setForm({ ...form, modeReglement: mode })} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0 12px', height: 44, borderRadius: 8, border: `1.5px solid ${active ? accent : '#e0e0e0'}`, background: active ? accent + '08' : 'white', cursor: 'pointer', boxSizing: 'border-box' }}>
                            <div style={{ width: 10, height: 10, borderRadius: '50%', border: `2px solid ${active ? accent : '#ccc'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {active && <div style={{ width: 4, height: 4, borderRadius: '50%', background: accent }} />}
                            </div>
                            <span style={{ fontSize: 12, fontWeight: active ? 600 : 400, color: active ? accent : '#000000' }}>{mode}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
              {form.modeReglement === 'VIREMENT' && (
                <div style={{ marginTop: 12 }}>
                  <label style={labelStyle}>RIB</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 3fr', gap: 16 }}>
                    <div style={{ gridColumn: '1 / 3' }}>
                      {!selectedBeneficiaire ? (
                        <div style={{ ...fieldStyle, display: 'flex', alignItems: 'center', background: '#E8F5E9', border: '1.5px solid #c8e6c9', color: '#000000', fontStyle: 'italic', fontSize: 13 }}>Sélectionnez un bénéficiaire</div>
                      ) : beneficiaireRibs.length === 0 ? (
                        <div style={{ ...fieldStyle, display: 'flex', alignItems: 'center', background: '#fff3e0', color: '#C5961F', border: '1.5px solid #ffe0b2', fontSize: 13 }}>Aucun RIB</div>
                      ) : beneficiaireRibs.length === 1 ? (
                        <div style={{ ...fieldStyle, display: 'flex', alignItems: 'center', gap: 10, fontFamily: 'monospace', background: '#E8F5E9', border: '1.5px solid #c8e6c9' }}>
                          {beneficiaireRibs[0].banque && <span style={{ background: '#E8F5E9', color: '#2E9940', padding: '4px 10px', borderRadius: 6, fontWeight: 600, fontSize: 12 }}>{beneficiaireRibs[0].banque}</span>}
                          <span style={{ fontSize: 13, color: '#000000' }}>{libelleRib({ numero: beneficiaireRibs[0].numero })}</span>
                        </div>
                      ) : (
                        <select value={form.ribIndex} onChange={(e) => setForm({ ...form, ribIndex: parseInt(e.target.value) })} style={{ ...fieldStyle, cursor: 'pointer', fontFamily: 'monospace', fontSize: 13 }}>
                          {beneficiaireRibs.map((rib, index) => <option key={index} value={index}>{libelleRib(rib)}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div style={{ marginBottom: 24 }}>
              {sectionTitle('', 'Détails de la dépense')}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 3fr', gap: 16 }}>
                <div style={{ gridColumn: '1 / 3' }}>
                  <label style={labelStyle}>OBJET *</label>
                  <textarea value={form.objet} onChange={(e) => setForm({ ...form, objet: e.target.value })}
                    style={{ ...editFieldStyle, height: 'auto', minHeight: 130, resize: 'vertical', fontFamily: 'inherit', fontSize: 14, outline: 'none' }} placeholder="Décrire l'objet de la dépense..." />
                </div>
                <div>
                  <label style={labelStyle}>PIÈCES JUSTIFICATIVES</label>
                  <textarea value={form.piecesJustificatives} onChange={(e) => setForm({ ...form, piecesJustificatives: e.target.value })}
                    style={{ ...editFieldStyle, height: 'auto', minHeight: 130, resize: 'vertical', fontFamily: 'inherit', fontSize: 14, outline: 'none' }} placeholder="Lister les pièces jointes..." />
                </div>
              </div>
            </div>

            <div style={{ marginBottom: 24 }}>
              {sectionTitle('', 'Montant et budget')}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 3fr', gap: 16, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>MONTANT (FCFA) *</label>
                  <MontantInput value={form.montant} onChange={(val) => setForm({ ...form, montant: val })}
                    style={{ ...editFieldStyle, fontFamily: 'monospace', fontSize: 18, textAlign: 'right' }} placeholder="0"
                    disabled={form.type === 'ANNULATION' && form.opProvisoireId} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={labelStyle}>LIGNE BUDG. *</label>
                  <Autocomplete
                    options={trierLignesParCode(currentBudget?.lignes).map(l => ({ value: l.code, label: l.code, searchFields: [l.code, l.libelle] }))}
                    value={form.ligneBudgetaire ? { value: form.ligneBudgetaire, label: form.ligneBudgetaire } : null}
                    onChange={(option) => setForm({ ...form, ligneBudgetaire: option?.value || '' })}
                    placeholder="Code..."
                    isDisabled={form.type === 'ANNULATION' && !!form.opProvisoireId}
                    noOptionsMessage="Aucune ligne"
                    accentColor={accent}
                  />
                </div>
                <div>
                  <label style={labelStyle}>LIBELLÉ</label>
                  <div style={{ padding: '12px 14px', background: '#E8F5E9', borderRadius: 8, fontSize: 14, color: '#000000', height: 44, display: 'flex', alignItems: 'center', border: '1.5px solid #c8e6c9' }}>{selectedLigne?.libelle || ''}</div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 3fr', gap: 16 }}>
                <div style={{ gridColumn: '1 / 3', background: '#f8faf9', padding: 18, borderRadius: 10, border: '1px solid #e8ece9' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 16px' }}>
                    <span style={{ fontSize: 13, color: '#6c757d' }}>Dotation</span>
                    <span style={{ fontSize: 14, fontFamily: 'monospace', textAlign: 'right', fontWeight: 500, color: '#000000' }}>{formatMontant(getDotation())}</span>
                    <span style={{ fontSize: 13, color: '#6c757d' }}>Engag. antérieurs</span>
                    <span style={{ fontSize: 14, fontFamily: 'monospace', textAlign: 'right', fontWeight: 500, color: '#000000' }}>{formatMontant(getEngagementsAnterieurs())}</span>
                    <span style={{ fontSize: 13, color: '#6c757d' }}>Engag. actuel</span>
                    <span style={{ fontSize: 14, fontFamily: 'monospace', textAlign: 'right', fontWeight: 600, color: getEngagementActuel() < 0 ? '#2e7d32' : '#C5961F' }}>{getEngagementActuel() >= 0 ? '+' : ''}{formatMontant(getEngagementActuel())}</span>
                    <span style={{ fontSize: 13, color: '#6c757d' }}>Engag. cumulés</span>
                    <span style={{ fontSize: 14, fontFamily: 'monospace', textAlign: 'right', fontWeight: 500, color: '#000000' }}>{formatMontant(getEngagementsCumules())}</span>
                    <div style={{ gridColumn: '1 / -1', height: 1, background: '#d0d8d3', margin: '6px 0' }} />
                    <span style={{ fontSize: 14, fontWeight: 700, color: '#333' }}>Disponible</span>
                    <span style={{ fontSize: 16, fontFamily: 'monospace', textAlign: 'right', fontWeight: 800, color: getDisponible() >= 0 ? '#2e7d32' : '#C43E3E' }}>{formatMontant(getDisponible())}</span>
                  </div>
                  {getDisponible() < 0 && form.type !== 'ANNULATION' && (
                    <div style={{ marginTop: 10, padding: 8, background: '#ffebee', borderRadius: 6, color: '#C43E3E', fontSize: 11, fontWeight: 600 }}>Budget insuffisant</div>
                  )}
                </div>
                <div>
                  {['DIRECT', 'DEFINITIF'].includes(form.type) && (
                    <div>
                      <label style={labelStyle}>TVA RÉCUPÉRABLE *</label>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {[{ val: true, lbl: 'OUI' }, { val: false, lbl: 'NON' }].map(opt => {
                          const active = form.tvaRecuperable === opt.val;
                          return (
                            <div key={opt.lbl} onClick={() => setForm({ ...form, tvaRecuperable: opt.val })}
                              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 6, border: `1.5px solid ${active ? accent : form.tvaRecuperable === null ? '#ffcc8040' : '#e0e0e0'}`, background: active ? accent + '08' : 'white', cursor: 'pointer' }}>
                              <div style={{ width: 10, height: 10, borderRadius: '50%', border: `2px solid ${active ? accent : '#ccc'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                {active && <div style={{ width: 4, height: 4, borderRadius: '50%', background: accent }} />}
                              </div>
                              <span style={{ fontSize: 10, fontWeight: active ? 600 : 400, color: active ? accent : '#000000' }}>{opt.lbl}</span>
                            </div>
                          );
                        })}
                        {form.tvaRecuperable && (
                          <MontantInput value={form.montantTVA} onChange={(val) => setForm({ ...form, montantTVA: val })} style={{ ...editFieldStyle, fontFamily: 'monospace', fontSize: 11, textAlign: 'right', width: 90, padding: '4px 8px' }} placeholder="0" />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 12, paddingTop: 20, borderTop: '1px solid #f0f0f0' }}>
              {/* Voir le document avant de consommer un numéro d'OP : une fois
                  enregistré, le corriger demande le mot de passe administrateur. */}
              <button onClick={handleApercu} type="button"
                style={{
                  padding: '14px 24px', borderRadius: 10, border: `1px solid ${accent}55`,
                  background: '#fff', color: accent, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 700,
                }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
                {apercuOuvert ? "Masquer l'aperçu" : 'Prévisualiser'}
              </button>
              <button onClick={handleSave} disabled={saving || (getDisponible() < 0 && form.type !== 'ANNULATION')}
                style={{
                  padding: '14px 28px', borderRadius: 10, border: 'none',
                  background: (getDisponible() < 0 && form.type !== 'ANNULATION') ? '#bdbdbd' : accent,
                  cursor: (saving || (getDisponible() < 0 && form.type !== 'ANNULATION')) ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', gap: 8,
                  boxShadow: `0 3px 12px ${accent}44`, transition: 'all 0.2s',
                  color: 'white', fontSize: 15, fontWeight: 700
                }}>
                {saving ? 'Enregistrement...' : (
                  <>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                    Enregistrer l'OP
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PageNouvelOp;
