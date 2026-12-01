import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comprendre, direOrdre, normaliser, MOTS } from '../src/voix.ts';

test('normaliser : minuscules, sans accents ni ponctuation', () => {
  assert.equal(normaliser('  Éclate, à MOITIÉ !  '), 'eclate a moitie');
  assert.equal(normaliser("Arrête d'écouter."), 'arrete d ecouter');
  assert.equal(normaliser('Contre-mesure'), 'contre mesure');
});

test('comprendre : les outils, dits de plusieurs façons', () => {
  const outil = (texte: string) => {
    const o = comprendre(texte);
    return o?.action === 'mode' ? o.mode : o;
  };
  for (const t of ['mesure', 'Mesurer', 'je veux mesurer', 'Je vais mesurer', 'outil mesure', 'Contre-mesure', 'mesure le diamètre']) assert.equal(outil(t), 'mesurer', t);
  for (const t of ['couper', 'coupe', 'Coupé', 'plan de coupe', 'fais une section']) assert.equal(outil(t), 'couper', t);
  for (const t of ['prendre', 'prends la pièce', 'attrape']) assert.equal(outil(t), 'prendre', t);
  for (const t of ['corps', 'les corps']) assert.equal(outil(t), 'corps', t);
  for (const t of ['paramètres', 'Paramètre', 'les cotes']) assert.equal(outil(t), 'parametres', t);
  for (const t of ['tirer', 'tire une face', 'Tirez']) assert.equal(outil(t), 'tirer', t);
  assert.equal(outil('congé'), 'conge');
  assert.equal(outil('Congés'), 'conge');
  assert.equal(outil('chanfrein'), 'chanfrein');
  assert.equal(outil('esquisse'), 'esquisse');
  assert.equal(outil('formes'), 'esquisse');
  assert.equal(outil('dessine un rectangle'), 'esquisse');
  assert.equal(outil('fais un trou'), 'percer');
  assert.equal(outil('Percer'), 'percer');
  assert.equal(outil('arbre'), 'arbre');
});

test('comprendre : les actions', () => {
  assert.deepEqual(comprendre('annule'), { action: 'annuler' });
  assert.deepEqual(comprendre('Annuler la dernière'), { action: 'annuler' });
  assert.deepEqual(comprendre('rétablir'), { action: 'retablir' });
  assert.deepEqual(comprendre('Rétablis'), { action: 'retablir' });
  assert.deepEqual(comprendre('remets à zéro'), { action: 'zero' });
  assert.deepEqual(comprendre('Recentre'), { action: 'zero' });
  assert.deepEqual(comprendre('taille réelle'), { action: 'taille-reelle' });
  assert.deepEqual(comprendre('rassemble'), { action: 'rassembler' });
  assert.deepEqual(comprendre('éclate'), { action: 'eclater', valeur: 1 });
  assert.deepEqual(comprendre('Vue éclatée'), { action: 'eclater', valeur: 1 });
  assert.deepEqual(comprendre('éclate à moitié'), { action: 'eclater', valeur: 0.5 });
  assert.deepEqual(comprendre('plus grand'), { action: 'echelle', facteur: 1.5 });
  assert.deepEqual(comprendre('plus petit'), { action: 'echelle', facteur: 1 / 1.5 });
  assert.deepEqual(comprendre("montre l'écran"), { action: 'ecran', voir: true });
  assert.deepEqual(comprendre("cache l'écran"), { action: 'ecran', voir: false });
  assert.deepEqual(comprendre('écran'), { action: 'ecran' });
  assert.deepEqual(comprendre("ouvre l'assistant"), { action: 'assistant', ouvrir: true });
  assert.deepEqual(comprendre("ferme l'assistant"), { action: 'assistant', ouvrir: false });
  assert.deepEqual(comprendre('atelier'), { action: 'decor', decor: 'atelier' });
  assert.deepEqual(comprendre('pénombre'), { action: 'decor', decor: 'penombre' });
  assert.deepEqual(comprendre('pièce réelle'), { action: 'decor', decor: 'reel' });
  assert.deepEqual(comprendre("sors de l'atelier"), { action: 'decor', decor: 'reel' });
  assert.deepEqual(comprendre('visiter'), { action: 'visite', entrer: true });
  assert.deepEqual(comprendre('Entre dans la pièce'), { action: 'visite', entrer: true });
  assert.deepEqual(comprendre('sortir'), { action: 'visite', entrer: false });
  assert.deepEqual(comprendre('stop'), { action: 'stop' });
  assert.deepEqual(comprendre("arrête d'écouter"), { action: 'stop' });
  assert.deepEqual(comprendre('coupe le micro'), { action: 'stop' });
});

test('comprendre : la pièce dans la vraie salle (table, sol, comparaison)', () => {
  assert.deepEqual(comprendre('pose sur la table'), { action: 'reel', quoi: 'table' });
  assert.deepEqual(comprendre('Sur la table'), { action: 'reel', quoi: 'table' });
  assert.deepEqual(comprendre('à sa place'), { action: 'reel', quoi: 'sol' });
  assert.deepEqual(comprendre('pose-la au sol'), { action: 'reel', quoi: 'sol' });
  assert.deepEqual(comprendre('Comparer'), { action: 'reel', quoi: 'comparer' });
  // « la vraie pièce » n'est pas ici le décor « pièce réelle ».
  assert.deepEqual(comprendre('compare avec la vraie pièce'), { action: 'reel', quoi: 'comparer' });
  assert.deepEqual(comprendre('fin de la comparaison'), { action: 'reel', quoi: 'fin' });
  assert.deepEqual(comprendre('arrête de comparer'), { action: 'reel', quoi: 'fin' });
  assert.equal(direOrdre({ action: 'reel', quoi: 'sol' }), 'À sa place, au sol');
  assert.equal(direOrdre({ action: 'reel', quoi: 'table' }), 'Sur la table');
});

test('comprendre : ce que la dictée écrit parfois autrement', () => {
  assert.deepEqual(comprendre('Remet à 0'), { action: 'zero' });
  assert.deepEqual(comprendre('Remettre à zéro'), { action: 'zero' });
  assert.deepEqual(comprendre('Taille réel'), { action: 'taille-reelle' });
  assert.deepEqual(comprendre('1 pour 1'), { action: 'taille-reelle' });
  assert.deepEqual(comprendre("Arrêter d'écouter"), { action: 'stop' });
  assert.deepEqual(comprendre('Champ frein'), { action: 'mode', mode: 'chanfrein' });
  assert.deepEqual(comprendre('Annulé'), { action: 'annuler' });
  assert.deepEqual(comprendre('Éclats'), { action: 'eclater', valeur: 1 });
  assert.deepEqual(comprendre('Pièce réel'), { action: 'decor', decor: 'reel' });
  // « encore » n'est pas « corps ».
  assert.equal(comprendre('encore une fois'), null);
});

test('comprendre : ce qui n’est pas un ordre', () => {
  for (const t of ['', '   ', 'bonjour comment ça va', "il fait beau aujourd'hui", 'merci beaucoup', 'attends je réfléchis']) assert.equal(comprendre(t), null, t);
});

test('direOrdre : deux mots pour le sous-titre', () => {
  assert.equal(direOrdre({ action: 'mode', mode: 'mesurer' }), 'Mesurer');
  assert.equal(direOrdre({ action: 'eclater', valeur: 0.5 }), 'Éclater à moitié');
  assert.equal(direOrdre({ action: 'echelle', facteur: 0.5 }), 'Plus petit');
  assert.equal(direOrdre({ action: 'assistant', ouvrir: false }), "Fermer l'assistant");
});

test('les mots soufflés à macOS sont tous des ordres', () => {
  for (const mot of MOTS) assert.notEqual(comprendre(mot), null, mot);
});
