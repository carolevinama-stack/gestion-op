import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LoginPage from './LoginPage';

// ==================== ÉCRAN DE CONNEXION ====================
// Une collègue n'arrivait pas à se connecter depuis son téléphone. La cause
// n'était pas le mot de passe : l'écran se partageait en deux colonnes, dont
// la gauche réclamait 320 px à elle seule. Sur un téléphone de 360 px, il ne
// restait rien pour le formulaire.
//
// C'est la porte d'entrée de l'application : si elle ne s'ouvre pas, rien
// d'autre n'existe. Ces tests vérifient qu'on peut saisir et envoyer ses
// identifiants, quelle que soit la taille de l'écran.

const largeur = (px) => { window.innerWidth = px; };

const champs = () => ({
  email: screen.getByPlaceholderText(/nom@exemple|exemple\.com/i),
  bouton: screen.getByRole('button', { name: /Se connecter/i }),
});

describe('Connexion depuis un téléphone', () => {
  afterEach(() => largeur(1024));

  test('le formulaire est présent et utilisable', async () => {
    largeur(375);
    const onLogin = jest.fn();
    render(<LoginPage onLogin={onLogin} />);
    const { email, bouton } = champs();
    await userEvent.type(email, 'moi@exemple.com');
    expect(email).toHaveValue('moi@exemple.com');
    expect(bouton).toBeInTheDocument();
  });

  // Le défaut exact : le formulaire existait, mais écrasé à quelques pixels
  // par le panneau de gauche. Les deux panneaux doivent se superposer.
  test('les deux panneaux se superposent au lieu de se partager la largeur', () => {
    largeur(375);
    const { container } = render(<LoginPage onLogin={jest.fn()} />);
    expect(container.firstChild).toHaveStyle({ flexDirection: 'column' });
  });

  test('le panneau de présentation ne réclame plus de largeur minimale', () => {
    largeur(375);
    const { container } = render(<LoginPage onLogin={jest.fn()} />);
    const presentation = container.firstChild.firstChild;
    expect(presentation).toHaveStyle({ width: '100%' });
  });

  test('les identifiants partent bien à la connexion', async () => {
    largeur(375);
    const onLogin = jest.fn();
    render(<LoginPage onLogin={onLogin} />);
    const { email, bouton } = champs();
    await userEvent.type(email, 'moi@exemple.com');
    const motDePasse = document.querySelector('input[type="password"]');
    await userEvent.type(motDePasse, 'motdepasse');
    await userEvent.click(bouton);
    expect(onLogin).toHaveBeenCalledWith('moi@exemple.com', 'motdepasse');
  });
});

describe('Connexion depuis un ordinateur — rien ne change', () => {
  test('les deux panneaux restent côte à côte', () => {
    largeur(1440);
    const { container } = render(<LoginPage onLogin={jest.fn()} />);
    expect(container.firstChild).toHaveStyle({ flexDirection: 'row' });
  });
});
