import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockSetCurrentPage = jest.fn();

const mockContexte = {
  currentPage: 'dashboard',
  setCurrentPage: (...a) => mockSetCurrentPage(...a),
  projet: { sigle: 'PIF2' },
  exerciceActif: { annee: 2026 },
  user: { email: 'moi@exemple.com' },
  handleLogout: jest.fn(),
  userProfile: { nom: 'Testeuse', role: 'ADMIN' },
  canAccessPage: () => true,
};

jest.mock('../context/AppContext', () => ({ useAppContext: () => mockContexte }));

const Sidebar = require('./Sidebar').default;

// ==================== MENU DE NAVIGATION ====================
// Le menu occupait 240 px en permanence. Sur un téléphone de 360 px, il ne
// restait que 120 px pour la page elle-même. Il se range donc hors de l'écran
// et se fait appeler par un bouton — sur ordinateur, rien ne change.

const largeur = (px) => { window.innerWidth = px; };

describe('Menu sur téléphone', () => {
  afterEach(() => largeur(1024));

  test('le menu est caché au départ, et un bouton permet de l\'appeler', () => {
    largeur(375);
    render(<Sidebar />);
    expect(screen.getByTitle('Menu')).toBeInTheDocument();
  });

  // La place prise par le menu est rendue à la page : c'est tout l'objet.
  test('la page occupe toute la largeur', () => {
    largeur(375);
    render(<Sidebar />);
    expect(document.documentElement.style.getPropertyValue('--sidebar-w')).toBe('0px');
  });

  test('le bouton ouvre le menu, et disparaît une fois ouvert', async () => {
    largeur(375);
    render(<Sidebar />);
    await userEvent.click(screen.getByTitle('Menu'));
    expect(screen.queryByTitle('Menu')).not.toBeInTheDocument();
    expect(screen.getByTitle('Fermer le menu')).toBeInTheDocument();
  });

  test('le menu se referme', async () => {
    largeur(375);
    render(<Sidebar />);
    await userEvent.click(screen.getByTitle('Menu'));
    await userEvent.click(screen.getByTitle('Fermer le menu'));
    expect(screen.getByTitle('Menu')).toBeInTheDocument();
  });

  test('la navigation reste possible : les entrées du menu sont là', async () => {
    largeur(375);
    render(<Sidebar />);
    await userEvent.click(screen.getByTitle('Menu'));
    await userEvent.click(screen.getByText('Tableau de bord'));
    expect(mockSetCurrentPage).toHaveBeenCalledWith('dashboard');
  });
});

describe('Menu sur ordinateur — rien ne change', () => {
  test('aucun bouton d\'appel, et le menu garde sa largeur', () => {
    largeur(1440);
    render(<Sidebar />);
    expect(screen.queryByTitle('Menu')).not.toBeInTheDocument();
    expect(document.documentElement.style.getPropertyValue('--sidebar-w')).toBe('240px');
  });

  test('le menu se replie toujours, comme avant', async () => {
    largeur(1440);
    render(<Sidebar />);
    await userEvent.click(screen.getByTitle('Replier'));
    expect(screen.getByTitle('Déplier')).toBeInTheDocument();
  });
});
