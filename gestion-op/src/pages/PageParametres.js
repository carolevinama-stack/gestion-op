import React, { useState, useEffect } from 'react';
import { useAppContext } from '../context/AppContext';
// Base de données : l'interprète src/db.js expose les mêmes noms que
// firebase/firestore, au-dessus de Supabase. Les lots d'écriture de ce
// fichier ne visent qu'UNE table, donc writeBatch les traite tel quel
// (l'interprète refuserait un lot à cheval sur deux tables).
import { db, collection, doc, setDoc, addDoc, updateDoc, deleteDoc, getDocs, writeBatch, query, where } from '../db';
import { styles } from '../utils/styles';
import { formatDate, formatMontant, formatNumeroOp } from '../utils/formatters';
import { idCompteurOp, maxNumeroExistant } from '../utils/opCalculs';
import { controlerRejets, orphelinsParExercice } from '../utils/controleRejets';
import { controlerBordereaux, misesAJourLiberation, misesAJourAlignement } from '../utils/controleBordereaux';
import { enregistrerJournal, nomUtilisateurJournal, ACTIONS_JOURNAL } from '../utils/journal';
import { construireLigneExportOp } from '../utils/exportOp';
import ChoixEmbleme from '../components/ChoixEmbleme';
import { LOGO_PIF2, ARMOIRIE } from '../utils/logos';
import PageAdmin from './PageAdmin';
import { lecturesDeLaSession, lecturesDuJour, noterLecture } from '../utils/compteurLectures';

// ============================================================
// PALETTE & ICÔNES
// ============================================================
const P = {
  bg: '#F6F4F1', card: '#FFFFFF', green: '#2E9940', greenDark: '#1B6B2E', greenLight: '#E8F5E9',
  olive: '#5D6A55', oliveDark: '#4A5A42', gold: '#C5961F', goldLight: '#FFF8E1', goldBorder: '#E8B931',
  red: '#C43E3E', redLight: '#FFEBEE', orange: '#D4722A',
  border: '#E2DFD8', text: '#3A3A3A', textSec: '#7A7A7A', textMuted: '#A0A0A0',
};

const I = {
  info: (c, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>,
  project: (c, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="9" y1="21" x2="9" y2="9" /></svg>,
  users: (c, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>,
  maintenance: (c, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></svg>,
  check: (c = '#fff', s = 14) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>,
  plus: (c = '#fff', s = 14) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>,
  trash: (c = P.red, s = 14) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>,
  edit: (c = P.textSec, s = 14) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>,
  eye: (c = P.textSec, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>,
  eyeOff: (c = P.textSec, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>,
  close: (c = P.textMuted, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>,
  arrowLeft: (c = P.textSec, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>,
  alertCircle: (c = P.gold, s = 40) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
};

// ============================================================
// COMPOSANTS COMMUNS (Définis hors des composants principaux)
// ============================================================
const Label = ({ children }) => (
  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: P.textSec, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>{children}</label>
);

const SettingRow = ({ title, desc, children }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 40, padding: '32px 0', borderBottom: `1px solid ${P.border}` }}>
    <div style={{ width: 300, flexShrink: 0 }}>
      <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800, color: P.text }}>{title}</h3>
      <p style={{ margin: 0, fontSize: 13, color: P.textSec, lineHeight: 1.5 }}>{desc}</p>
    </div>
    <div style={{ flex: 1 }}>
      <div style={{ background: P.card, borderRadius: 12, padding: 24, border: `1px solid ${P.border}`, boxShadow: '0 2px 12px rgba(0,0,0,0.03)', maxWidth: 800 }}>{children}</div>
    </div>
  </div>
);

const ActionBtn = ({ label, icon, color, onClick, disabled }) => (
  <button onClick={onClick} disabled={disabled} style={{ padding: '10px 24px', background: color, color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: disabled ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, opacity: disabled ? 0.6 : 1, transition: 'all .2s' }}>
    {icon}{label}
  </button>
);

const Badge = React.memo(({ bg, color, children }) => (
  <span style={{ background: bg, color, padding: '4px 8px', borderRadius: 6, fontSize: 10, fontWeight: 700, whiteSpace: 'nowrap', letterSpacing: .3 }}>{children}</span>
));

const Empty = React.memo(({ text }) => (
  <div style={{ textAlign: 'center', padding: '24px 0', color: P.textMuted }}>
    <p style={{ fontSize: 13, margin: 0, fontWeight: 600 }}>{text}</p>
  </div>
));

const ModalAlert = ({ data, onClose }) => {
  const [val, setVal] = useState('');
  useEffect(() => { setVal(''); }, [data]); 
  if (!data) return null;
  const isConfirm = data.type === 'confirm';
  const color = data.type === 'error' ? P.red : isConfirm ? P.gold : P.greenDark;
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', backdropFilter: 'blur(4px)', zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {/* Les rapports de contrôle nomment chaque OP concerné, un par ligne :
          la fenêtre doit pouvoir les contenir tous. Sans hauteur maximale ni
          défilement, une liste un peu longue sortait de l'écran — avec le
          bouton de confirmation. */}
      <div style={{ background: 'white', borderRadius: 16, padding: 24, width: 400, maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 48px)', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 50px rgba(0,0,0,.2)', textAlign: 'center', animation: 'fadeIn 0.2s ease' }}>
        <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'center' }}>{data.type === 'error' ? I.alertCircle(P.red, 48) : I.alertCircle(color, 48)}</div>
        <h3 style={{ color: P.text, margin: '0 0 12px', fontSize: 18, fontWeight: 800 }}>{data.title}</h3>
        <p style={{ color: P.textSec, fontSize: 14, marginBottom: 24, whiteSpace: 'pre-line', lineHeight: 1.5, overflowY: 'auto', textAlign: 'left', flex: '1 1 auto', minHeight: 0 }}>{data.message}</p>
        {(data.showInput || data.showPwd) && (
          <div style={{ marginBottom: 24, textAlign: 'left' }}>
            {data.inputLabel && <Label>{data.inputLabel}</Label>}
            <input type={data.showPwd ? "password" : "text"} autoFocus value={val} onChange={e => setVal(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: 8, border: `2px solid ${P.border}`, boxSizing: 'border-box', fontSize: 14, outline: 'none' }} placeholder={data.showPwd ? "Mot de passe administrateur" : "Saisissez ici..."} />
          </div>
        )}
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
          {isConfirm && <button onClick={onClose} style={{ flex: 1, padding: '10px 0', borderRadius: 8, border: `1px solid ${P.border}`, background: '#f9f9f9', cursor: 'pointer', fontWeight: 700, color: P.textSec }}>Annuler</button>}
          <button onClick={() => { if (isConfirm && (data.showInput || data.showPwd) && !val) return; const confirmFn = data.onConfirm; const fv = val; onClose(); if (isConfirm && confirmFn) setTimeout(() => confirmFn(fv), 150); }} style={{ flex: 1, padding: '10px 0', borderRadius: 8, border: 'none', background: color, color: 'white', cursor: 'pointer', fontWeight: 700 }}>{isConfirm ? 'Confirmer' : 'Compris'}</button>
        </div>
      </div>
    </div>
  );
};

// ============================================================
// PAGE PARAMÈTRES
// ============================================================
const PageParametres = () => {
  const { userProfile } = useAppContext();
  const [activeTab, setActiveTab] = useState('infos');
  const isAdmin = ['ADMIN'].includes(userProfile?.role);
  const tabs = [{ id: 'infos', label: 'Infos & Structure', icon: 'info' }];
  if (isAdmin) { 
    tabs.push({ id: 'utilisateurs', label: 'Utilisateurs', icon: 'users' }); 
    tabs.push({ id: 'maintenance', label: 'Maintenance', icon: 'maintenance' }); 
  }

  return (
    <div style={{ width: '100%', maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}><h1 style={{ fontSize: 24, fontWeight: 800, color: P.greenDark, margin: 0 }}>Paramètres</h1></div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 24, borderBottom: `2px solid ${P.border}`, paddingBottom: 10, flexWrap: 'wrap' }}>
        {tabs.map(tab => {
          const isActive = activeTab === tab.id;
          return (<div key={tab.id} onClick={() => setActiveTab(tab.id)} style={{ padding: '10px 18px', borderRadius: 8, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, background: isActive ? P.greenDark : 'transparent', color: isActive ? '#fff' : P.textSec }}>{I[tab.icon](isActive ? '#fff' : P.textSec, 16)}{tab.label}</div>);
        })}
      </div>
      {activeTab === 'infos' && <TabInfos />}
      {activeTab === 'maintenance' && isAdmin && <TabMaintenance />}
      {activeTab === 'utilisateurs' && isAdmin && <PageAdmin />}
    </div>
  );
};

// ============================================================
// ONGLET INFOS
// ============================================================
const TabInfos = () => {
  const { projet, setProjet, sources, setSources, exercices, setExercices, ops, budgets } = useAppContext();
  const [alertData, setAlertData] = useState(null);
  const notify = (type, title, msg) => setAlertData({ type, title, message: msg });
  const ask = (title, msg, onConfirm, showPwd = false) => setAlertData({ type: 'confirm', title, message: msg, onConfirm, showPwd });

  const [formProj, setFormProj] = useState({ pays: "", devise: "", ministere: "", nomProjet: "", sigle: "", codeImputation: "", nbCaracteresLigne: 4, coordonnateur: "", titreCoordonnateur: "", nbExemplairesCF: 4, nbExemplairesAC: 2, motDePasseAdmin: "" });
  const [savingProj, setSavingProj] = useState(false);
  // Indicateur « enregistré » : le déclenchement existe, la valeur n'est pas encore
  // affichée nulle part. Conservé tel quel — seul le nom inutilisé est retiré.
  const [, setSavedProj] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showSrcModal, setShowSrcModal] = useState(false);
  const [editSource, setEditSource] = useState(null);
  const [formSrc, setFormSrc] = useState({ nom: '', sigle: '', couleur: '#1B6B2E' }); 
  const [showExModal, setShowExModal] = useState(false);
  const [formEx, setFormEx] = useState({ annee: new Date().getFullYear(), actif: true });

  useEffect(() => {
    if (projet) {
      setFormProj({ pays: "République de Côte d'Ivoire", devise: "Union – Discipline – Travail", nbExemplairesCF: 4, nbExemplairesAC: 2, nbCaracteresLigne: 4, ...projet });
      setConfirmPassword(projet.motDePasseAdmin || '');
    }
  }, [projet]);

  const handleSaveProjet = async () => {
    if (formProj.motDePasseAdmin && formProj.motDePasseAdmin !== confirmPassword) { notify('error', 'Erreur de saisie', 'Les mots de passe ne correspondent pas.'); return; }
    setSavingProj(true);
    try { await setDoc(doc(db, 'parametres', 'projet'), formProj); setProjet(formProj); setSavedProj(true); setTimeout(() => setSavedProj(false), 3000); } 
    catch (e) { notify('error', 'Erreur', 'Impossible de sauvegarder.'); }
    setSavingProj(false);
  };

  const openNewSrc = () => { setFormSrc({ nom: '', sigle: '', couleur: '#1B6B2E' }); setEditSource(null); setShowSrcModal(true); };
  const openEditSrc = (s) => { setFormSrc(s); setEditSource(s); setShowSrcModal(true); };
  const handleSaveSrc = async () => {
    if (!formSrc.nom || !formSrc.sigle) return notify('error', 'Champs requis', 'Sigle et Détails obligatoires.');
    try {
      if (editSource) { await updateDoc(doc(db, 'sources', editSource.id), formSrc); setSources(sources.map(s => s.id === editSource.id ? { ...s, ...formSrc } : s)); } 
      else { const dr = await addDoc(collection(db, 'sources'), formSrc); setSources([...sources, { id: dr.id, ...formSrc }]); }
      setShowSrcModal(false);
    } catch (e) { notify('error', 'Erreur', 'Impossible de sauvegarder la source.'); }
  };

  const handleSaveEx = async () => {
    if (!formEx.annee) return notify('error', 'Saisie', "Année requise.");
    try {
      if (formEx.actif) { for (const ex of exercices.filter(e => e.actif)) await updateDoc(doc(db, 'exercices', ex.id), { actif: false }); }
      const dr = await addDoc(collection(db, 'exercices'), formEx);
      const nx = exercices.map(e => formEx.actif ? { ...e, actif: false } : e);
      setExercices([{ id: dr.id, ...formEx }, ...nx].sort((a, b) => b.annee - a.annee));
      setShowExModal(false);
    } catch (e) { notify('error', 'Erreur', 'Impossible de sauvegarder.'); }
  };

  const setActifEx = async (ex) => {
    ask('Changement d\'exercice', `Basculer l'application sur l'exercice budgétaire ${ex.annee} ?`, async () => {
      try { for (const e of exercices) await updateDoc(doc(db, 'exercices', e.id), { actif: e.id === ex.id }); setExercices(exercices.map(e => ({ ...e, actif: e.id === ex.id }))); } 
      catch (error) { notify('error', 'Erreur', 'Impossible d\'activer l\'exercice.'); }
    });
  };

  const handleDeleteEx = async (ex) => {
    const isUsed = (ops && ops.some(o => o.exerciceId === ex.id)) || (budgets && budgets.some(b => b.exerciceId === ex.id));
    if (isUsed) return notify('error', 'Sécurité activée', `Impossible de supprimer l'exercice ${ex.annee}.\nDes données y sont rattachées.`);
    ask('Suppression Exercice', `Êtes-vous sûr de vouloir supprimer définitivement l'exercice ${ex.annee} ?`, async () => {
      try { await deleteDoc(doc(db, 'exercices', ex.id)); setExercices(exercices.filter(e => e.id !== ex.id)); } catch (error) { notify('error', 'Erreur', 'Impossible de supprimer l\'exercice.'); }
    });
  };

  const handleDeleteSrc = async (source) => {
    const isUsed = (ops && ops.some(o => o.sourceId === source.id)) || (budgets && budgets.some(b => b.sourceId === source.id));
    if (isUsed) return notify('error', 'Sécurité activée', `Impossible de supprimer la source "${source.sigle}".\nDes données y sont rattachées.`);
    ask('Suppression Source', `Êtes-vous sûr de vouloir supprimer définitivement la source "${source.sigle}" ?`, async () => {
      try { await deleteDoc(doc(db, 'sources', source.id)); setSources(sources.filter(s => s.id !== source.id)); } catch (error) { notify('error', 'Erreur', 'Impossible de supprimer la source.'); }
    });
  };

  const iS = { ...styles.input, marginBottom: 0, borderRadius: 8, fontSize: 13, padding: '10px 14px', width: '100%', background: '#FAFAF8' };

  return (
    <div>
      <ModalAlert data={alertData} onClose={() => setAlertData(null)} />
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <SettingRow title="Identité du Projet" desc="Entêtes des bordereaux.">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 16 }}>
            <div style={{ gridColumn: 'span 12' }}><Label>Nom complet du projet</Label><input value={formProj.nomProjet || ''} onChange={e => setFormProj({...formProj, nomProjet: e.target.value})} style={iS} /></div>
            <div style={{ gridColumn: 'span 12' }}><Label>Ministère de tutelle</Label><input value={formProj.ministere || ''} onChange={e => setFormProj({...formProj, ministere: e.target.value})} style={iS} /></div>
            <div style={{ gridColumn: 'span 4' }}><Label>Sigle officiel</Label><input value={formProj.sigle || ''} onChange={e => setFormProj({...formProj, sigle: e.target.value})} style={iS} /></div>
            <div style={{ gridColumn: 'span 4' }}><Label>Pays</Label><input value={formProj.pays || ''} onChange={e => setFormProj({...formProj, pays: e.target.value})} style={iS} /></div>
            <div style={{ gridColumn: 'span 4' }}><Label>Devise Nationale</Label><input value={formProj.devise || ''} onChange={e => setFormProj({...formProj, devise: e.target.value})} style={iS} /></div>
            {/* Ligne imprimée en pied des bordereaux. Elle portait la référence
                du financement du PIF2, écrite dans le code : elle se saisit. */}
            <div style={{ gridColumn: 'span 12' }}><Label>Référence du financement (pied des bordereaux)</Label><input value={formProj.referenceFinancement || ''} onChange={e => setFormProj({...formProj, referenceFinancement: e.target.value})} placeholder="Ex. : Financement Groupe Banque Mondiale : Projet N° …, Crédit IDA N° …" style={iS} /></div>
          </div>
        </SettingRow>

        {/* Les emblèmes imprimés en tête des OP et des bordereaux. Ils étaient
            inscrits dans le code : ils se remplacent depuis cet écran. */}
        <SettingRow title="Logo et armoirie" desc="Entêtes des documents imprimés.">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 16 }}>
            <div style={{ gridColumn: 'span 6' }}>
              <Label>Logo de la structure (en haut à gauche)</Label>
              <ChoixEmbleme valeur={formProj.logo} defaut={LOGO_PIF2}
                onChoisir={(image) => setFormProj({ ...formProj, logo: image })}
                onErreur={(message) => notify('error', 'Image refusée', message)} />
            </div>
            <div style={{ gridColumn: 'span 6' }}>
              <Label>Armoirie ou emblème (en haut à droite)</Label>
              <ChoixEmbleme valeur={formProj.armoirie} defaut={ARMOIRIE}
                onChoisir={(image) => setFormProj({ ...formProj, armoirie: image })}
                onErreur={(message) => notify('error', 'Image refusée', message)} />
            </div>
          </div>
        </SettingRow>
        <SettingRow title="Signataire & Technique" desc="Signataire et tirages.">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 16 }}>
            <div style={{ gridColumn: 'span 6' }}><Label>Nom du Signataire</Label><input value={formProj.coordonnateur || ''} onChange={e => setFormProj({...formProj, coordonnateur: e.target.value})} style={iS} /></div>
            <div style={{ gridColumn: 'span 6' }}><Label>Titre (Bas de page)</Label><input value={formProj.titreCoordonnateur || ''} onChange={e => setFormProj({...formProj, titreCoordonnateur: e.target.value})} style={iS} /></div>
            <div style={{ gridColumn: 'span 6' }}><Label>Préfixe Budgétaire</Label><input value={formProj.codeImputation || ''} onChange={e => setFormProj({...formProj, codeImputation: e.target.value})} style={iS} /></div>
            <div style={{ gridColumn: 'span 6' }}><Label>Format Ligne</Label><select value={formProj.nbCaracteresLigne || 4} onChange={e => setFormProj({...formProj, nbCaracteresLigne: parseInt(e.target.value)})} style={iS}><option value={4}>4 chiffres</option><option value={6}>6 chiffres</option></select></div>
            <div style={{ gridColumn: 'span 3' }}><Label>Tirages CF</Label><input type="number" value={formProj.nbExemplairesCF ?? 4} onChange={e => setFormProj({...formProj, nbExemplairesCF: parseInt(e.target.value) || 4})} style={{...iS, textAlign: 'center'}} /></div>
            <div style={{ gridColumn: 'span 3' }}><Label>Tirages AC</Label><input type="number" value={formProj.nbExemplairesAC ?? 2} onChange={e => setFormProj({...formProj, nbExemplairesAC: parseInt(e.target.value) || 2})} style={{...iS, textAlign: 'center'}} /></div>
          </div>
        </SettingRow>
        <SettingRow title="Sécurité" desc="Mot de passe admin.">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 16 }}>
            <div style={{ gridColumn: 'span 6' }}><Label>Mot de passe</Label><div style={{ position: 'relative' }}><input type={showPassword ? 'text' : 'password'} value={formProj.motDePasseAdmin || ''} onChange={e => setFormProj({...formProj, motDePasseAdmin: e.target.value})} style={{ ...iS, paddingRight: 40 }} /><button type="button" onClick={() => setShowPassword(!showPassword)} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer' }}>{showPassword ? I.eyeOff(P.textSec, 18) : I.eye(P.textSec, 18)}</button></div></div>
            <div style={{ gridColumn: 'span 6' }}><Label>Confirmation</Label><input type={showPassword ? 'text' : 'password'} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} style={iS} /></div>
          </div>
        </SettingRow>
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '24px 0' }}><button onClick={handleSaveProjet} disabled={savingProj} style={{ padding: '12px 28px', background: P.greenDark, color: '#fff', border: 'none', borderRadius: 8, fontWeight: 800 }}>{savingProj ? "Enregistrement..." : "Enregistrer"}</button></div>

        <SettingRow title="Sources de financement" desc="Gérez les bailleurs.">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}><ActionBtn label="Nouvelle source" icon={I.plus()} color={P.greenDark} onClick={openNewSrc} /></div>
          {sources.length === 0 ? <Empty text="Aucune source" /> : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr><th style={{ ...styles.th, padding: '12px 16px', background: P.bg, color: P.textSec }}>Sigle</th><th style={{ ...styles.th, padding: '12px 16px', background: P.bg, color: P.textSec }}>Nom</th><th style={{ ...styles.th, padding: '12px 16px', background: P.bg, color: P.textSec, textAlign: 'right' }}>Actions</th></tr></thead>
              <tbody>{sources.map(s => (<tr key={s.id} style={{ borderBottom: `1px solid ${P.border}` }}><td style={{ padding: '16px', fontWeight: 800 }}><div style={{display:'flex', alignItems:'center', gap:10}}><div style={{width:12, height:12, borderRadius:'50%', background: s.couleur}}/>{s.sigle}</div></td><td style={{ padding: '16px' }}>{s.nom}</td><td style={{ padding: '16px', textAlign: 'right' }}><button onClick={() => openEditSrc(s)} style={{ marginRight: 8, background:'none', border:'none', cursor:'pointer' }}>{I.edit(P.textSec, 14)}</button><button onClick={() => handleDeleteSrc(s)} style={{ background:'none', border:'none', cursor:'pointer' }}>{I.trash(P.red, 14)}</button></td></tr>))}</tbody>
            </table>
          )}
        </SettingRow>

        <SettingRow title="Exercices budgétaires" desc="Activer clôture le précédent.">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}><ActionBtn label="Nouvel exercice" icon={I.plus()} color={P.greenDark} onClick={() => { setFormEx({ annee: new Date().getFullYear() + 1, actif: false }); setShowExModal(true); }} /></div>
          {exercices.length === 0 ? <Empty text="Aucun exercice" /> : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr><th style={{ ...styles.th, padding: '12px 16px', background: P.bg, color: P.textSec }}>Année</th><th style={{ ...styles.th, padding: '12px 16px', background: P.bg, color: P.textSec }}>Statut</th><th style={{ ...styles.th, padding: '12px 16px', background: P.bg, color: P.textSec, textAlign: 'right' }}>Actions</th></tr></thead>
              <tbody>{exercices.map(ex => (<tr key={ex.id} style={{ borderBottom: `1px solid ${P.border}`, background: ex.actif ? P.greenLight : 'transparent' }}><td style={{ padding: '16px', fontWeight: 800, fontSize: 16, color: ex.actif ? P.greenDark : P.text }}>{ex.annee}</td><td style={{ padding: '16px' }}>{ex.actif ? <Badge bg={P.greenDark} color="#fff">Actif</Badge> : <span style={{color:P.textMuted}}>Clôturé</span>}</td><td style={{ padding: '16px', textAlign: 'right' }}>{!ex.actif && <button onClick={() => setActifEx(ex)} style={{ marginRight: 8, padding: '6px 12px', borderRadius:6, border:`1px solid ${P.border}`, cursor:'pointer' }}>Activer</button>}{!ex.actif && <button onClick={() => handleDeleteEx(ex)} style={{ background:'none', border:'none', cursor:'pointer' }}>{I.trash(P.red, 14)}</button>}</td></tr>))}</tbody>
            </table>
          )}
        </SettingRow>
      </div>

      {showSrcModal && (<div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><div style={{ background: '#fff', borderRadius: 16, width: 450, padding: 24 }}><h3>{editSource ? 'Modifier' : 'Nouvelle'} Source</h3><Label>Sigle</Label><input value={formSrc.sigle} onChange={e => setFormSrc({...formSrc, sigle: e.target.value})} style={iS} /><Label>Nom complet</Label><input value={formSrc.nom} onChange={e => setFormSrc({...formSrc, nom: e.target.value})} style={iS} /><div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end', gap: 12 }}><button onClick={() => setShowSrcModal(false)}>Annuler</button><button onClick={handleSaveSrc}>Valider</button></div></div></div>)}
      {showExModal && (<div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><div style={{ background: '#fff', borderRadius: 16, width: 350, padding: 24 }}><h3>Nouvel exercice</h3><Label>Année</Label><input type="number" value={formEx.annee} onChange={e => setFormEx({...formEx, annee: parseInt(e.target.value)})} style={iS} /><label><input type="checkbox" checked={formEx.actif} onChange={e => setFormEx({...formEx, actif: e.target.checked})} /> Actif</label><div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end', gap: 12 }}><button onClick={() => setShowExModal(false)}>Annuler</button><button onClick={handleSaveEx}>Créer</button></div></div></div>)}
    </div>
  );
};

// ============================================================
// ONGLET MAINTENANCE (VERSION UNIQUE ET SÉCURISÉE)
// ============================================================
const TabMaintenance = () => {
  // `ops` n'est volontairement PAS pris ici : le contexte ne garde en mémoire
  // que l'exercice actif, et tout ce qui touche à plusieurs exercices dans cet
  // onglet (recalage des compteurs, sauvegarde, export) relit la base.
  const { projet, sources, exercices, beneficiaires, budgets, lignesBudgetaires, userProfile } = useAppContext();
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [alertData, setAlertData] = useState(null);
  const [exportingJSON, setExportingJSON] = useState(false);
  const [controlant, setControlant] = useState(false);
  const [controlantBT, setControlantBT] = useState(false);
  const [bloques, setBloques] = useState(null);

  const notify = (type, title, message) => setAlertData({ type, title, message });

  const ask = (title, message, onConfirm, showPwd = false) => setAlertData({ type: 'confirm', title, message, onConfirm, showPwd });

  // Sauvegarde manuelle : exporte toutes les collections de la base dans un classeur
  // Excel (un onglet par collection), à conserver comme sauvegarde. Ce n'est pas une
  // sauvegarde technique de l'infrastructure Firestore, seulement un export des données.
  const handleExportData = async () => {
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();

      const addSheet = (nom, rows) => {
        const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
        if (rows.length) {
          const colWidths = Object.keys(rows[0]).map(key => ({ wch: Math.max(String(key).length + 3, 14) }));
          ws['!cols'] = colWidths;
        }
        XLSX.utils.book_append_sheet(wb, ws, nom.substring(0, 31));
      };

      // Récupérés frais en base, et NON depuis le contexte.
      //
      // Le contexte ne garde en mémoire que l'exercice actif, ce qui est
      // encore dans un circuit de validation, et les OP importés — pour ne
      // pas relire indéfiniment les archives à chaque ouverture. Une
      // sauvegarde, elle, doit couvrir TOUT : les OP archivés des exercices
      // clos en faisaient les frais et manquaient au fichier, sans que rien
      // ne le signale.
      //
      // C'est une lecture complète de la collection, donc une opération
      // lourde : à lancer de temps en temps, pas en boucle.
      const opsSnap = await getDocs(collection(db, 'ops'));
      noterLecture('Sauvegarde Excel — OP', opsSnap.size, false);
      const tousLesOps = opsSnap.docs.map(d => ({ id: d.id, ...d.data() }));

      // Les mêmes colonnes que l'export de la Liste OP — définition partagée
      // dans utils/exportOp.js — avec la Source et l'Exercice EN PLUS devant :
      // la sauvegarde couvre tous les exercices et toutes les sources, alors
      // que la Liste OP est déjà filtrée sur l'un d'eux. « Créé par » est
      // conservé : il vient de la sauvegarde et n'existe pas dans l'autre.
      addSheet('OP', tousLesOps.map(op => {
        const ligne = construireLigneExportOp(op);
        return {
          'N° OP': ligne['N° OP'],
          'Type': ligne['Type'],
          'Source': sources.find(s => s.id === op.sourceId)?.sigle || op.sourceId || '',
          'Exercice': exercices.find(e => e.id === op.exerciceId)?.annee || op.exerciceId || '',
          ...ligne,
          'Créé par': op.creePar || '',
        };
      }));

      addSheet('Budgets', budgets.flatMap(b => (b.lignes || []).map(l => ({
        'Source': sources.find(s => s.id === b.sourceId)?.sigle || b.sourceId,
        'Exercice': exercices.find(e => e.id === b.exerciceId)?.annee || b.exerciceId,
        'Version': b.version || 1, 'Code ligne': l.code, 'Libellé': l.libelle, 'Dotation': Number(l.dotation || 0),
      }))));

      addSheet('Bénéficiaires', beneficiaires.map(b => ({
        'Nom': b.nom || '', 'N°CC': b.ncc || '',
        'RIB(s)': (b.ribs || []).map(r => `${r.banque ? r.banque + ' - ' : ''}${r.numero}`).join(' / ') || b.rib || '',
      })));

      addSheet('Sources', sources.map(s => ({ 'Sigle': s.sigle || '', 'Nom': s.nom || '' })));
      addSheet('Exercices', exercices.map(e => ({ 'Année': e.annee || '', 'Actif': e.actif ? 'Oui' : 'Non' })));
      addSheet('Lignes budgétaires', lignesBudgetaires.map(l => ({ 'Code': l.code || '', 'Libellé': l.libelle || '' })));
      // Récupéré frais en base (pas depuis le contexte) : celui-ci ne garde que
      // l'exercice actif en mémoire pour limiter la charge, alors qu'une sauvegarde
      // doit couvrir tous les exercices.
      const bordereauxSnap = await getDocs(collection(db, 'bordereaux'));
      addSheet('Bordereaux', bordereauxSnap.docs.map(d => d.data()).map(b => ({
        'N° Bordereau': b.numero, 'Type': b.type, 'Statut': b.statut,
        'Nb OP': b.nbOps || (b.opsIds || []).length, 'Montant total': Number(b.totalMontant || 0),
        'Date création': formatDate(b.dateCreation) || '', 'Date transmission': formatDate(b.dateTransmission) || '',
      })));

      const usersSnap = await getDocs(collection(db, 'users'));
      noterLecture('Sauvegarde Excel — utilisateurs', usersSnap.size, false);
      addSheet('Utilisateurs', usersSnap.docs.map(d => d.data()).map(u => ({ 'Nom': u.nom || '', 'Email': u.email || '', 'Rôle': u.role || '', 'Actif': u.actif !== false ? 'Oui' : 'Non' })));

      const journalSnap = await getDocs(collection(db, 'journal'));
      noterLecture('Sauvegarde Excel — journal', journalSnap.size, false);
      addSheet('Journal', journalSnap.docs
        .map(d => d.data())
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .map(j => ({ 'Date': formatDate(j.date) || '', 'Utilisateur': j.utilisateur || '', 'Action': j.action || '', 'N° OP': j.opNumero || '', 'Détails': j.details || '' })));

      const dateStr = new Date().toISOString().split('T')[0].replace(/-/g, '');
      XLSX.writeFile(wb, `Sauvegarde_GestionOP_${dateStr}.xlsx`);
      // Le nombre d'OP est annoncé : c'est ce qui permet de voir d'un coup
      // d'œil que la sauvegarde est complète, et non amputée des archives.
      notify("success", "Sauvegarde", `Fichier généré : ${tousLesOps.length} OP, tous exercices confondus.`);
    } catch (e) {
      notify("error", "Erreur", "Échec de l'exportation : " + e.message);
    }
    setExporting(false);
  };

  // ============================================================
  //  EXPORT COMPLET AU FORMAT JSON
  // ============================================================
  //
  //  Différent de la sauvegarde Excel, et complémentaire :
  //
  //    Excel  →  lisible par un humain, une sélection de colonnes,
  //              pour consulter, imprimer, archiver.
  //    JSON   →  les documents TELS QU'ILS SONT EN BASE, sans perte,
  //              pour migrer vers une autre base ou tout restaurer.
  //
  //  Toutes les collections sont relues en base, aucune ne vient du
  //  contexte : une migration amputée ne se voit qu'au moment où il est
  //  trop tard.
  //
  //  ATTENTION : LE FICHIER PRODUIT CONTIENT DES DONNÉES PERSONNELLES RÉELLES —
  //  noms de bénéficiaires, RIB, historique des actions. Il ne doit pas
  //  être envoyé n'importe où ni laissé traîner. L'utilisateur en est
  //  averti avant le téléchargement.
  // ============================================================
  // Contrôle des OP de rejet orphelins. Un rejet crée un OP négatif qui le
  // matérialise ; ce négatif n'a de sens que tant que le rejet tient. Jusqu'à la
  // correction de l'annulation, il restait en base quand le rejet était annulé.
  //
  // Il ne fausse PAS le budget disponible : un OP au statut rejeté est exclu des
  // engagements (STATUTS_EXCLUS_ENGAGEMENT, opCalculs.js). Il reste en revanche
  // dans la liste des OP et dans le Rapport comme un rejet qui n'existe plus, et
  // il fausse le total affiché de la liste ainsi que le compte des rejets.
  //
  // Ce contrôle ne modifie RIEN. Il lit et il compte. Supprimer un OP sur la
  // foi d'une règle déduite serait plus grave que le défaut lui-même : la
  // décision revient à l'utilisateur, au vu de la liste.
  //
  // Les OP sont relus EN BASE et non pris dans le contexte : le contexte ne
  // porte que l'exercice actif, et un négatif oublié peut dormir dans un
  // exercice clôturé.
  // ===================== CONTRÔLE DU LIEN OP ↔ BORDEREAU =====================
  // Un OP et son bordereau se tiennent par deux informations écrites dans deux
  // documents : l'OP porte le NUMÉRO du bordereau, le bordereau porte la liste
  // des IDENTIFIANTS de ses OP. Quand elles cessent de se répondre, l'OP
  // disparaît de l'écran sans qu'aucun message ne le signale : la file
  // d'attente l'écarte parce qu'il porte un bordereau, et le bordereau ne
  // l'affiche pas parce qu'il n'est pas dans sa liste.
  //
  // La base entière est relue : le contexte ne garde que l'exercice actif, et
  // un OP bloqué peut dormir dans un exercice clôturé.
  // Ce contrôle relit DEUX collections entières. C'est de loin la lecture la
  // plus lourde de cet écran après la sauvegarde, et le quota quotidien de
  // Firebase a été dépassé quatre fois. On annonce donc la dépense avant de la
  // faire : un contrôle ponctuel ne pose aucun problème, dix clics d'affilée
  // si. Le tableau en bas de cette page montre ensuite ce qu'il a coûté.
  const handleControlerBordereaux = () => ask(
    'Contrôler les bordereaux',
    "Cette vérification relit tous les OP et tous les bordereaux de la base, tous exercices confondus : quelques milliers de lectures, "
    + "l'équivalent d'une sauvegarde.\n\nÀ lancer ponctuellement, pas en boucle. Le tableau « Ce que l'application a lu » en bas de cette page "
    + "montrera ce qu'elle a coûté.\n\nLancer le contrôle ?",
    () => lancerControleBordereaux(),
  );

  const lancerControleBordereaux = async () => {
    setControlantBT(true);
    setBloques(null);
    try {
      const [snapOps, snapBT] = await Promise.all([
        getDocs(collection(db, 'ops')),
        getDocs(collection(db, 'bordereaux')),
      ]);
      noterLecture('Contrôle des bordereaux — OP', snapOps.size, false);
      noterLecture('Contrôle des bordereaux — bordereaux', snapBT.size, false);
      const tousLesOps = snapOps.docs.map(d => ({ id: d.id, ...d.data() }));
      const tousLesBT = snapBT.docs.map(d => ({ id: d.id, ...d.data() }));
      const r = controlerBordereaux(tousLesOps, tousLesBT);

      const entete = `Base contrôlée : ${r.nbOps} OP et ${r.nbBordereaux} bordereaux, tous exercices confondus.\n\n`;
      // Ces OP-là n'existent plus en base : on ne peut donner que leur
      // identifiant, qui reste retrouvable dans le journal.
      const reserve = r.bordereauxIncomplets.length
        ? `\n\n${r.bordereauxIncomplets.length} bordereau(x) annonce(nt) un OP qui n'existe plus. Cela ne bloque aucun OP, mais fausse le nombre et le total affichés sur ces bordereaux :\n`
          + r.bordereauxIncomplets.map(x => `    ${x.bordereau.numero} — ${x.introuvables.length} OP introuvable(s) : ${x.introuvables.join(', ')}`).join('\n')
        : '';

      if (r.total === 0) {
        setBloques(null);
        notify('success', 'Contrôle des bordereaux',
          entete + 'Aucun OP bloqué : chaque OP qui porte un bordereau figure bien sur ce bordereau.' + reserve);
        setControlantBT(false);
        return;
      }

      // Le rapport nomme TOUS les OP concernés, un par ligne, avec le
      // bordereau en cause : c'est ce qu'il faut pour aller les vérifier un
      // par un dans Consulter OP. Une liste tronquée obligerait à relancer le
      // contrôle pour voir la suite — et chaque contrôle relit la base.
      const PLAFOND_LISTE = 60;
      // Un numéro seul ne dit pas de quel OP il s'agit : on donne aussi le
      // bénéficiaire et le montant, de quoi le reconnaître sans ouvrir
      // Consulter OP.
      const decrireOp = (op) => `${formatNumeroOp(op.numero) || '(sans numéro)'} — ${op.beneficiaireNom || 'bénéficiaire inconnu'} — ${formatMontant(op.montant || 0)} F`;
      const enumerer = (lignes) => lignes.slice(0, PLAFOND_LISTE).map(l => `    ${l}`).join('\n')
        + (lignes.length > PLAFOND_LISTE ? `\n    … et ${lignes.length - PLAFOND_LISTE} autre(s)` : '');

      const decrireDesaccord = (circuit, nom) => circuit.desaccordes.length === 0 ? '' :
        `• Circuit ${nom} : ${circuit.desaccordes.length} OP resté(s) en arrière de leur bordereau\n`
        + `  Ils figurent bien sur un bordereau déjà transmis, mais ont gardé le statut d'avant la transmission.\n`
        + enumerer(circuit.desaccordes.map(d =>
          `${decrireOp(d.op)}\n      (bordereau ${d.bordereau?.numero || '?'}, transmis le ${d.bordereau?.dateTransmission ? formatDate(d.bordereau.dateTransmission) : '?'})`))
        + '\n';

      const decrire = (circuit, nom) => circuit.bloques.length === 0 ? '' :
        `• Circuit ${nom} : ${circuit.bloques.length} OP bloqué(s)\n`
        + (circuit.disparus.length ? `  - ${circuit.disparus.length} porte(nt) un bordereau qui n'existe plus :\n${enumerer(circuit.disparus.map(o => `${decrireOp(o)}\n      (bordereau disparu : ${(nom === 'CF' ? o.bordereauCF : o.bordereauAC) || '?'})`))}\n` : '')
        + (circuit.nonListes.length ? `  - ${circuit.nonListes.length} ne figure(nt) pas sur le bordereau qu'ils portent :\n${enumerer(circuit.nonListes.map(o => `${decrireOp(o)}\n      (bordereau ${(nom === 'CF' ? o.bordereauCF : o.bordereauAC) || '?'})`))}\n` : '')
        + (circuit.aVoir.length ? `  - dont ${circuit.aVoir.length} ont déjà avancé dans le circuit : à regarder un par un, la réparation n'y touchera pas\n` : '');

      setBloques(r);
      notify('error', 'Contrôle des bordereaux',
        entete
        + `${r.total} OP bloqué(s) dans le circuit. Ils sont en base et visibles dans la Liste des OP, mais n'apparaissent ni dans la file d'attente ni dans l'écran de retour.\n\n`
        + decrire(r.cf, 'CF') + decrire(r.ac, 'AC')
        + decrireDesaccord(r.cf, 'CF') + decrireDesaccord(r.ac, 'AC')
        + `\n${r.totalReparables} peuvent être remis d'aplomb par le bouton « Réparer » qui vient d'apparaître : les OP détachés d'un bordereau fantôme retournent dans la file d'attente, ceux restés en arrière prennent l'état de leur bordereau.`
        + reserve);
    } catch (e) {
      notify('error', 'Erreur', `Contrôle impossible : ${e.message}`);
    }
    setControlantBT(false);
  };

  // La réparation : elle détache l'OP du bordereau fantôme et le remet dans la
  // file d'attente de son circuit. Elle ne touche QUE les OP que le contrôle a
  // jugés libérables — ceux qui n'ont pas avancé au-delà de la transmission —
  // et elle demande le mot de passe administrateur, comme toute écriture qui
  // défait une étape du circuit.
  const handleLibererBloques = () => {
    if (!bloques || bloques.totalReparables === 0) return;
    ask('Réparer les OP bloqués',
      `${bloques.totalReparables} OP vont être remis d'aplomb :\n`
      + `• ${bloques.totalLiberables} détaché(s) d'un bordereau qui ne les contient pas, et remis dans la file d'attente ;\n`
      + `• ${bloques.totalDesaccordes} remis dans l'état de leur bordereau, qui est déjà parti.\n\n`
      + `Les OP qui ont déjà avancé ne sont pas touchés.\n\nMot de passe administrateur :`,
      async (motDePasse) => {
        if (!projet?.motDePasseAdmin || motDePasse !== projet.motDePasseAdmin) {
          notify('error', 'Mot de passe incorrect', 'Aucune modification n\'a été faite.');
          return;
        }
        setSaving(true);
        try {
          const maintenant = new Date().toISOString();
          const batch = writeBatch(db);
          const journal = [];
          [['CF', bloques.cf], ['AC', bloques.ac]].forEach(([type, circuit]) => {
            circuit.liberables.forEach(op => {
              batch.update(doc(db, 'ops', op.id), misesAJourLiberation(op, { type, maintenant }));
              journal.push({ op, details: `OP bloqué libéré : détaché du bordereau ${type} ${(type === 'CF' ? op.bordereauCF : op.bordereauAC) || '?'}, qui ne le contenait pas` });
            });
            circuit.desaccordes.forEach(({ op, bordereau }) => {
              batch.update(doc(db, 'ops', op.id), misesAJourAlignement({ op, bordereau }, { type, maintenant }));
              journal.push({ op, details: `OP remis dans l'état de son bordereau ${type} ${bordereau?.numero || '?'}, transmis le ${bordereau?.dateTransmission || '?'}` });
            });
          });
          await batch.commit();
          journal.forEach(({ op, details }) => enregistrerJournal({
            action: ACTIONS_JOURNAL.MODIFICATION,
            opId: op.id,
            opNumero: op.numero,
            details,
            utilisateur: nomUtilisateurJournal(userProfile),
          }));
          setBloques(null);
          notify('success', 'OP réparés',
            `${journal.length} OP ont retrouvé leur place :\n\n`
            + journal.map(({ op, details }) => `• ${formatNumeroOp(op.numero) || '(sans numéro)'} — ${op.beneficiaireNom || 'bénéficiaire inconnu'}\n  ${details}`).join('\n')
            + `\n\nIls réapparaissent dans le circuit : dans la file d'attente pour ceux qui ont été détachés, dans l'écran de retour pour ceux qui sont partis avec leur bordereau.\n\n`
            + `Chaque réparation est inscrite au journal.`);
        } catch (e) {
          notify('error', 'Erreur', `Libération impossible : ${e.message}`);
        }
        setSaving(false);
      }, true);
  };

  // Même remarque que pour le contrôle des bordereaux : une collection
  // entière relue à chaque clic.
  const handleControlerRejets = () => ask(
    'Contrôler les rejets',
    "Cette vérification relit tous les OP de la base, tous exercices confondus : quelques milliers de lectures.\n\n"
    + "À lancer ponctuellement, pas en boucle.\n\nLancer le contrôle ?",
    () => lancerControleRejets(),
  );

  const lancerControleRejets = async () => {
    setControlant(true);
    try {
      const snap = await getDocs(collection(db, 'ops'));
      noterLecture('Contrôle des rejets — OP', snap.size, false);
      const tousLesOps = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      const r = controlerRejets(tousLesOps);

      const entete = `Base contrôlée : ${r.nbOps} OP au total, tous exercices confondus, dont ${r.nbRejets} OP de rejet.\n\n`;
      const reserve = r.nonRattachables.length
        ? `\n\n${r.nonRattachables.length} OP de rejet ne porte(nt) pas de lien vers l'OP d'origine : impossible de conclure pour ceux-là, ils sont laissés de côté.`
        : '';

      if (r.orphelins.length === 0) {
        notify("success", "Contrôle des rejets",
          entete
          + `Aucun OP de rejet orphelin.\n\n`
          + `Les ${r.legitimes.length} OP de rejet rattachés correspondent tous à un OP encore rejeté : rien à corriger.`
          + reserve);
        setControlant(false);
        return;
      }

      const nomExercice = (id) => {
        const ex = exercices.find(e => e.id === id);
        return ex?.annee ? `exercice ${ex.annee}` : `exercice ${id}`;
      };
      // Groupés par exercice : un négatif oublié peut dormir dans une archive.
      const detail = orphelinsParExercice(r.orphelins)
        .map(g => `• ${nomExercice(g.exerciceId)} : ${g.nb} OP, ${formatMontant(g.montant)} F\n  ${g.numeros.slice(0, 12).join(', ')}${g.numeros.length > 12 ? `, … (+${g.numeros.length - 12})` : ''}`)
        .join('\n');

      notify("error", "Contrôle des rejets",
        entete
        + `${r.orphelins.length} OP de rejet orphelin(s) : leur OP d'origine n'est plus rejeté, le négatif aurait dû partir avec l'annulation.\n\n`
        + `Le budget disponible n'est PAS faussé : ces OP sont au statut rejeté, donc hors engagement. En revanche ils apparaissent dans la liste des OP et dans le Rapport comme des rejets qui n'existent plus, et ils faussent le total affiché de la liste ainsi que le compte des rejets. Cumul : ${formatMontant(r.montantOrphelins)} F.\n\n`
        + detail
        + reserve
        + `\n\nAucune modification n'a été faite. Transmettez cette liste avant toute suppression.`);
    } catch (e) {
      notify("error", "Erreur", e.message);
    }
    setControlant(false);
  };

  const handleExportJSON = () => {
    ask(
      "Exporter toutes les données",
      "Ce fichier contiendra l'intégralité de la base : noms de bénéficiaires, RIB, historique des actions. " +
      "Il est destiné à une migration ou à une restauration, et ne doit pas être partagé sans précaution.\n\n" +
      "L'opération relit toute la base : elle est lourde, à lancer de temps en temps seulement. Continuer ?",
      async () => {
        setExportingJSON(true);
        try {
          const COLLECTIONS = [
            'sources', 'exercices', 'lignesBudgetaires', 'beneficiaires',
            'budgets', 'ops', 'bordereaux', 'journal', 'users',
            'parametres', 'compteurs',
          ];

          const donnees = {};
          const comptes = {};
          for (const nom of COLLECTIONS) {
            const snap = await getDocs(collection(db, nom));
            noterLecture(`Export JSON — ${nom}`, snap.size, false);
            // id + champs, exactement la forme stockée : c'est ce qui
            // permet de tout recréer à l'identique ailleurs.
            donnees[nom] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            comptes[nom] = donnees[nom].length;
          }

          // Un en-tête de contrôle : il permet de vérifier, après import,
          // que rien n'a été perdu en route.
          const fichier = {
            _export: {
              date: new Date().toISOString(),
              projet: projet?.sigle || '',
              collections: comptes,
              total: Object.values(comptes).reduce((s, n) => s + n, 0),
            },
            ...donnees,
          };

          const blob = new Blob([JSON.stringify(fichier, null, 2)], { type: 'application/json' });
          const url = window.URL.createObjectURL(blob);
          const lien = document.createElement('a');
          lien.href = url;
          lien.download = `Export_Complet_${new Date().toISOString().split('T')[0].replace(/-/g, '')}.json`;
          document.body.appendChild(lien);
          lien.click();
          document.body.removeChild(lien);
          window.URL.revokeObjectURL(url);

          notify("success", "Export terminé", `${fichier._export.total} documents exportés, toutes collections confondues.`);
        } catch (e) {
          notify("error", "Erreur", "Échec de l'export : " + e.message);
        }
        setExportingJSON(false);
      }
    );
  };

  // Recalage des compteurs de numérotation, en DEUX TEMPS : on lit, on montre
  // ce qui changerait, et on n'écrit qu'après accord. Rien d'aveugle.
  //
  // Le compteur ne sert qu'à décider du numéro du PROCHAIN OP. Un numéro
  // attribué est inscrit dans l'OP lui-même et n'en bouge plus : ce bouton
  // n'écrit que dans la collection compteurs, jamais dans ops ni bordereaux,
  // et des tests le vérifient.
  //
  // Les OP sont relus EN BASE, une requête par exercice, et NON pris dans le
  // contexte : celui-ci ne garde en mémoire que l'exercice actif, et tout
  // exercice clos serait vu comme vide — son compteur retomberait à zéro.
  // Les OP à la corbeille comptent : ils gardent leur numéro, et la
  // restauration le leur rend tel quel.
  const handleRecalerCompteurs = async () => {
    setSaving(true);
    const propositions = [];
    try {
      const snapCompteurs = await getDocs(collection(db, 'compteurs'));
      const actuels = new Map(snapCompteurs.docs.map(d => [d.id, d.data()?.count]));
      for (const ex of exercices) {
        const snap = await getDocs(query(collection(db, 'ops'), where('exerciceId', '==', ex.id)));
        const opsExercice = snap.docs.map(d => d.data());
        for (const src of sources) {
          const id = idCompteurOp(src.id, ex.id);
          const avant = actuels.has(id) ? (actuels.get(id) ?? 0) : null;
          const apres = maxNumeroExistant(opsExercice.filter(o => o.sourceId === src.id));
          if (avant !== apres) {
            propositions.push({ id, libelle: `${ex.annee || ex.id} — ${src.sigle || src.id}`, avant, apres });
          }
        }
      }
    } catch (e) {
      setSaving(false);
      notify("error", "Erreur", "Impossible de lire les compteurs : " + e.message);
      return;
    }
    setSaving(false);

    if (propositions.length === 0) {
      notify("success", "Compteurs", "Tous les compteurs sont déjà alignés sur le dernier numéro d'OP utilisé. Rien à modifier.");
      return;
    }

    // Une BAISSE est la seule direction dangereuse : elle fait reprendre au
    // prochain OP un numéro déjà attribué. Elle est signalée pour elle-même.
    const baisses = propositions.filter(p => p.avant !== null && p.apres < p.avant);
    const detail = propositions
      .map(p => `• ${p.libelle} : ${p.avant === null ? 'absent' : p.avant} → ${p.apres}${p.avant !== null && p.apres < p.avant ? '   ⚠ BAISSE' : ''}`)
      .join('\n');

    ask(
      "Recaler les compteurs",
      `${propositions.length} compteur(s) seraient modifiés :\n\n${detail}\n\n`
      + (baisses.length
          ? `⚠ ${baisses.length} compteur(s) VONT BAISSER. Un compteur qui baisse fait reprendre au prochain OP un numéro déjà attribué. Ne confirmez que si vous savez pourquoi.\n\n`
          : '')
      + `Aucun OP et aucun bordereau ne sera modifié : seuls les compteurs de numérotation changent.`,
      async () => {
        setSaving(true);
        try {
          const maintenant = new Date().toISOString();
          const batch = writeBatch(db);
          for (const p of propositions) {
            batch.set(doc(db, 'compteurs', p.id), { count: p.apres, updatedAt: maintenant }, { merge: true });
          }
          await batch.commit();
          notify("success", "Réussite", `${propositions.length} compteur(s) recalé(s).`);
        } catch (e) {
          notify("error", "Erreur", "Problème de synchronisation : " + e.message);
        }
        setSaving(false);
      }
    );
  };

  return (
    <div style={{ padding: '10px 0' }}>
      <ModalAlert data={alertData} onClose={() => setAlertData(null)} />
      <div style={{ marginBottom: 30 }}>
        <h2 style={{ fontSize: 18, fontWeight: 800, color: P.text }}>Maintenance & Sécurité</h2>
        <p style={{ fontSize: 14, color: P.textSec }}>Gérez vos sauvegardes et les numéros de série.</p>
      </div>
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
        <div onClick={exporting ? undefined : handleExportData} style={{ flex: 1, minWidth: 280, padding: 30, border: `1px solid ${P.border}`, borderRadius: 16, cursor: exporting ? 'not-allowed' : 'pointer', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', opacity: exporting ? 0.6 : 1 }}>
          <div style={{ width: 48, height: 48, borderRadius: 12, background: P.greenLight, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={P.greenDark} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          </div>
          <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800, color: P.greenDark }}>Sauvegarder la base</h3>
          <p style={{ margin: 0, fontSize: 13, color: P.textSec, lineHeight: 1.5 }}>{exporting ? 'Export en cours...' : 'Télécharger toutes les données (OP, budgets, bénéficiaires, utilisateurs, journal...) au format Excel.'}</p>
        </div>
        <div onClick={exportingJSON ? undefined : handleExportJSON} style={{ flex: 1, minWidth: 280, padding: 30, border: `1px solid ${P.border}`, borderRadius: 16, cursor: exportingJSON ? 'not-allowed' : 'pointer', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', opacity: exportingJSON ? 0.6 : 1 }}>
          <div style={{ width: 48, height: 48, borderRadius: 12, background: '#EDEFEB', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={P.oliveDark} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
          </div>
          <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800, color: P.oliveDark }}>Exporter tout (JSON)</h3>
          <p style={{ margin: 0, fontSize: 13, color: P.textSec, lineHeight: 1.5 }}>{exportingJSON ? 'Export en cours...' : "L'intégralité de la base, telle qu'elle est stockée. Pour migrer ou restaurer — contient des données personnelles."}</p>
        </div>
        <div onClick={handleRecalerCompteurs} style={{ flex: 1, minWidth: 280, padding: 30, border: `1px solid ${P.border}`, borderRadius: 16, cursor: 'pointer', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
          <div style={{ width: 48, height: 48, borderRadius: 12, background: P.goldLight, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={P.gold} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 4v6h-6"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
          </div>
          <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800, color: P.gold }}>Recaler les numéros</h3>
          <p style={{ margin: 0, fontSize: 13, color: P.textSec, lineHeight: 1.5 }}>Remettre à jour les compteurs selon les OP existants.</p>
        </div>
        {/* Un OP peut se retrouver bloqué entre la file d'attente et un
            bordereau, sans qu'aucun écran ne le signale. Cette carte les
            retrouve ; le bouton de libération n'apparaît qu'ensuite. */}
        <div style={{ flex: 1, minWidth: 280, padding: 30, border: `1px solid ${P.border}`, borderRadius: 16, background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,.04)' }}>
          <div onClick={controlantBT ? undefined : handleControlerBordereaux} style={{ cursor: controlantBT ? 'not-allowed' : 'pointer' }}>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: `${P.olive}15`, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={P.olive} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
            </div>
            <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800, color: P.olive }}>Contrôler les bordereaux</h3>
            <p style={{ margin: 0, fontSize: 13, color: P.textSec, lineHeight: 1.5 }}>
              {controlantBT ? 'Contrôle en cours...' : "Chercher les OP bloqués entre la file d'attente et un bordereau."}
            </p>
          </div>
          {bloques && bloques.totalReparables > 0 && (
            <button onClick={handleLibererBloques} disabled={saving}
              style={{ marginTop: 16, width: '100%', padding: '10px 14px', borderRadius: 10, border: 'none', background: P.olive, color: '#fff', cursor: saving ? 'wait' : 'pointer', fontSize: 13, fontWeight: 700 }}>
              Réparer les {bloques.totalReparables} OP bloqués
            </button>
          )}
        </div>
        {/* Contrôle, pas réparation : cette carte ne modifie jamais la base. */}
        <div onClick={controlant ? undefined : handleControlerRejets} style={{ flex: 1, minWidth: 280, padding: 30, border: `1px solid ${P.border}`, borderRadius: 16, cursor: controlant ? 'not-allowed' : 'pointer', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,.04)' }}>
          <div style={{ width: 48, height: 48, borderRadius: 12, background: '#FFEBEE', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#C43E3E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/></svg>
          </div>
          <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800, color: '#C43E3E' }}>Contrôler les rejets</h3>
          <p style={{ margin: 0, fontSize: 13, color: P.textSec, lineHeight: 1.5 }}>{controlant ? 'Contrôle en cours...' : "Chercher les OP de rejet dont l'OP d'origine n'est plus rejeté : ils traînent dans la liste des OP et dans le Rapport. Ne modifie rien."}</p>
        </div>
      </div>

      {/* Mesure, pas réparation : cette carte ne lit ni n'écrit la base. Elle
          montre ce que l'application a déjà lu depuis l'ouverture de la page.
          C'est le seul moyen de savoir d'où vient la consommation du quota :
          rien à l'écran ne distingue une lecture économe d'une lecture
          ruineuse. */}
      <CompteurDeLectures />

      {saving && <div style={{ marginTop: 24, textAlign: 'center', color: P.gold, fontWeight: 700 }}>Synchronisation en cours...</div>}
    </div>
  );
};

// ==================== CE QUE L'APPLICATION A LU ====================
// Firestore facture chaque document lu et s'arrête à 50 000 par jour sur le
// forfait gratuit. Cette carte dit combien l'application en a lu depuis
// l'ouverture de la page, et d'où ils viennent.
//
// La colonne « serveur / mémoire » est celle qui compte : seuls les documents
// venus du SERVEUR sont facturés. Ceux qui viennent de la mémoire locale du
// navigateur sont gratuits. Si tout arrive du serveur à chaque ouverture, la
// mémoire locale ne fonctionne pas — et c'est là qu'il faut chercher.
const CompteurDeLectures = () => {
  const [mesure, setMesure] = useState(() => lecturesDeLaSession());
  const [jour, setJour] = useState(() => lecturesDuJour());

  // La page ne se redessine pas toute seule quand une lecture a lieu ailleurs :
  // on relit la mesure régulièrement, tant que la carte est affichée.
  useEffect(() => {
    const minuterie = setInterval(() => {
      setMesure(lecturesDeLaSession());
      setJour(lecturesDuJour());
    }, 2000);
    return () => clearInterval(minuterie);
  }, []);

  const cellule = { padding: '8px 10px', fontSize: 13, borderBottom: `1px solid ${P.border}` };

  return (
    <div style={{ marginTop: 32, padding: 24, border: `1px solid ${P.border}`, borderRadius: 16, background: '#fff' }}>
      <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 800, color: P.text }}>Ce que l&apos;application a lu depuis l&apos;ouverture de cette page</h3>
      <p style={{ margin: '0 0 16px', fontSize: 13, color: P.textSec, lineHeight: 1.5 }}>
        Rien n&apos;est lu ni écrit par ce tableau : il compte ce que les autres écrans ont déjà demandé.
        Seuls les documents venus du <b>serveur</b> sont facturés ; ceux qui viennent de la <b>mémoire du navigateur</b> sont gratuits.
        Le compte repart à zéro à chaque rechargement de l&apos;application.
      </p>

      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 16 }}>
        <div><div style={{ fontSize: 11, color: P.textSec, fontWeight: 700 }}>DOCUMENTS LUS</div><div style={{ fontSize: 26, fontWeight: 800, color: P.text }}>{mesure.total}</div></div>
        <div><div style={{ fontSize: 11, color: P.textSec, fontWeight: 700 }}>DONT FACTURÉS (SERVEUR)</div><div style={{ fontSize: 26, fontWeight: 800, color: '#C43E3E' }}>{mesure.totalServeur}</div></div>
        <div><div style={{ fontSize: 11, color: P.textSec, fontWeight: 700 }}>DONT GRATUITS (MÉMOIRE)</div><div style={{ fontSize: 26, fontWeight: 800, color: '#2E7D32' }}>{mesure.totalCache}</div></div>
        <div><div style={{ fontSize: 11, color: P.textSec, fontWeight: 700 }}>DONT RÉELLEMENT CHANGÉS</div><div style={{ fontSize: 26, fontWeight: 800, color: P.text }}>{mesure.totalModifies}</div></div>
        <div><div style={{ fontSize: 11, color: P.textSec, fontWeight: 700 }}>DEPUIS</div><div style={{ fontSize: 26, fontWeight: 800, color: P.text }}>{mesure.minutes} min</div></div>
      </div>

      {mesure.lignes.length === 0 ? (
        <div style={{ fontSize: 13, color: P.textSec }}>Aucune lecture enregistrée pour l&apos;instant.</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left' }}>
              <th style={{ ...cellule, fontWeight: 700 }}>Origine</th>
              <th style={{ ...cellule, fontWeight: 700, textAlign: 'right' }}>Documents</th>
              <th style={{ ...cellule, fontWeight: 700, textAlign: 'right' }}>Du serveur</th>
              <th style={{ ...cellule, fontWeight: 700, textAlign: 'right' }}>De la mémoire</th>
              <th style={{ ...cellule, fontWeight: 700, textAlign: 'right' }}>Changés</th>
              <th style={{ ...cellule, fontWeight: 700, textAlign: 'right' }}>Fois</th>
            </tr>
          </thead>
          <tbody>
            {mesure.lignes.map(l => (
              <tr key={l.source}>
                <td style={cellule}>{l.source}</td>
                <td style={{ ...cellule, textAlign: 'right', fontWeight: 700 }}>{l.documents}</td>
                <td style={{ ...cellule, textAlign: 'right', color: l.duServeur > 0 ? '#C43E3E' : P.textSec }}>{l.duServeur}</td>
                <td style={{ ...cellule, textAlign: 'right', color: l.duCache > 0 ? '#2E7D32' : P.textSec }}>{l.duCache}</td>
                <td style={{ ...cellule, textAlign: 'right', fontWeight: 700 }}>{l.modifies}</td>
                <td style={{ ...cellule, textAlign: 'right', color: P.textSec }}>{l.appels}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Le compte ci-dessus disparaît à chaque rechargement. Le quota, lui, se
          compte par jour : voici donc le cumul de la journée sur CE poste. À
          additionner entre les postes pour retrouver le relevé de Firebase. */}
      <div style={{ marginTop: 28, paddingTop: 20, borderTop: `1px solid ${P.border}` }}>
        <h4 style={{ margin: '0 0 6px', fontSize: 14, fontWeight: 800, color: P.text }}>Cumul de la journée sur ce poste</h4>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: P.textSec, lineHeight: 1.5 }}>
          Ce compte-ci survit aux rechargements et repart à zéro chaque jour. Il ne couvre que ce poste :
          pour comparer au relevé de Firebase, additionnez les trois.
        </p>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 14 }}>
          <div><div style={{ fontSize: 11, color: P.textSec, fontWeight: 700 }}>DEMANDÉS AUJOURD&apos;HUI</div><div style={{ fontSize: 26, fontWeight: 800, color: P.text }}>{jour.total}</div></div>
          <div><div style={{ fontSize: 11, color: P.textSec, fontWeight: 700 }}>DONT DU SERVEUR</div><div style={{ fontSize: 26, fontWeight: 800, color: '#C43E3E' }}>{jour.totalServeur}</div></div>
        </div>
        {jour.lignes.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {jour.lignes.map(l => (
                <tr key={l.source}>
                  <td style={cellule}>{l.source}</td>
                  <td style={{ ...cellule, textAlign: 'right', fontWeight: 700 }}>{l.documents}</td>
                  <td style={{ ...cellule, textAlign: 'right', color: l.duServeur > 0 ? '#C43E3E' : P.textSec }}>{l.duServeur} du serveur</td>
                  <td style={{ ...cellule, textAlign: 'right', color: P.textSec }}>{l.appels} fois</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default PageParametres;
