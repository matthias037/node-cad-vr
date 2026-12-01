// Essais de l'écran de NØDE CAD : découpage de la fenêtre et filtre des gestes du casque.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ecran, calculerZones } from '../src/ecran.ts';
import type { CanalNodeCad } from '../src/nodecad.ts';

/** Des éléments relevés par ui.handles dans NØDE CAD 0.40 (fenêtre de 1512 × 860 points),
 * avec la boîte « Créer une esquisse » ouverte. */
const POIGNEES = [
  { name: 'appbar:home', x: 206, y: 17 },
  { name: 'titlebar:save', x: 305.6, y: 17 },
  { name: 'tab:home', x: 206, y: 17 },
  { name: 'tab:MODEL', x: 140, y: 56 },
  { name: 'ribbon:workspace', x: 51, y: 56 },
  { name: 'toolbar:sketch.create', x: 137.5, y: 103 },
  { name: 'button:solid.extrude', x: 209.4, y: 103 },
  { name: 'panel:MODEL:SKETCH', x: 138, y: 144 },
  { name: 'axis_view:y', x: 1417, y: 182 },
  { name: 'browser:header', x: 132, y: 183 },
  { name: 'row:palier', x: 132, y: 216 },
  { name: 'row:palier:1', x: 208.5, y: 320 },
  { name: 'eye:Origin', x: 232.5, y: 294 },
  { name: 'left-browser-rail', x: 254, y: 251.5 },
  { name: 'nav:slot:orbit', x: 742, y: 779 },
  { name: 'history:grip', x: 59.8, y: 833 },
  { name: 'timeline:components', x: 324.4, y: 833 },
  { name: 'dialog:title', x: 1373, y: 302 },
  { name: 'dialog:close', x: 1482, y: 302 },
  { name: 'dialog:Plane', x: 1412, y: 373.5 },
  { name: 'dialog:ok', x: 1455, y: 428.5 },
  { name: 'dialog:cancel', x: 1378.9, y: 428.5 },
];

test('découpage : ruban, navigateur, historique et boîte de commande', () => {
  const z = calculerZones(POIGNEES, 1512, 860);
  assert.deepEqual(z.ruban, [0, 0, 1512, 162]);
  assert.deepEqual(z.navigateur, [0, 157, 262, 185]);
  assert.deepEqual(z.historique, [0, 809, 1512, 51]);
  assert.deepEqual(z.dialogue, [1244, 282, 258, 170.5]);
});

test('découpage : les boutons du panneau de l’assistant ne font pas une boîte de commande', () => {
  // Dans NØDE CAD 0.40, les boutons de l'assistant portent deux noms : « agent_chat:… » et « dialog:… ».
  const assistant = [
    { name: 'agent_chat:grip', x: 1174, y: 187 },
    { name: 'agent_chat:connect', x: 1174, y: 268 },
    { name: 'agent_chat:add', x: 1148, y: 695 },
    { name: 'agent_chat:send', x: 1477, y: 695 },
    { name: 'agent_chat:resize', x: 1127, y: 476 },
    { name: 'dialog:button::Connecter', x: 1174, y: 268 },
    { name: 'dialog:menu:+', x: 1148, y: 695 },
    { name: 'dialog:', x: 1477, y: 695 },
  ];
  const z = calculerZones([...POIGNEES.filter((p) => !p.name.startsWith('dialog')), ...assistant], 1512, 860);
  assert.equal(z.dialogue, undefined);
  assert.ok(z.assistant, 'le panneau de l’assistant a sa zone');
  // Avec une vraie boîte ouverte en plus, elle garde sa zone.
  const avecBoite = calculerZones([...POIGNEES, ...assistant], 1512, 860);
  assert.deepEqual(avecBoite.dialogue, [1244, 282, 258, 170.5]);
});

test('découpage : sans boîte ouverte, pas de zone « dialogue » ; zones bornées à la fenêtre', () => {
  const z = calculerZones(POIGNEES.filter((p) => !p.name.startsWith('dialog')), 1512, 860);
  assert.equal(z.dialogue, undefined);
  for (const [x, y, l, h] of Object.values(z)) {
    assert.ok(x >= 0 && y >= 0 && x + l <= 1512 && y + h <= 860);
  }
});

test('découpage : le panneau de l’assistant, rangé à droite ou à gauche', () => {
  // Relevé dans NØDE CAD 0.40 (fenêtre de 1512 × 863 points), panneau de l'assistant ouvert à droite.
  const agent = [
    { name: 'agent_chat:grip', x: 1174.3, y: 187 },
    { name: 'agent_chat:close', x: 1482, y: 187 },
    { name: 'agent_chat:switcher', x: 1267, y: 235 },
    { name: 'agent_chat:add', x: 1147.8, y: 716 },
    { name: 'agent_chat:send', x: 1477, y: 716 },
    { name: 'agent_chat:confidential', x: 1180, y: 785 },
    { name: 'agent_chat:resize', x: 1127, y: 487 },
  ];
  assert.deepEqual(calculerZones([...POIGNEES, ...agent], 1512, 863).assistant, [1119, 163, 381, 646]);
  // Rangé à gauche : sa poignée de largeur est sur son bord droit.
  const aGauche = agent.map((p) => (p.name === 'agent_chat:resize' ? { ...p, x: 380 } : { ...p, x: p.x - 1110 }));
  assert.deepEqual(calculerZones(aGauche, 1512, 863).assistant?.map((v) => Math.round(v * 10) / 10), [7.8, 163, 380.2, 646]);
  // Replié ou fermé (pas de bouton Envoyer) : pas de zone.
  assert.equal(calculerZones([...POIGNEES, { name: 'agent_chat:unfold', x: 1490, y: 300 }], 1512, 863).assistant, undefined);
});

test('gestes : seules les méthodes permises partent, et seulement dans la fenêtre', async () => {
  const envois: [string, Record<string, unknown>][] = [];
  const canal = {
    relie: true,
    cible: { port: 1, jeton: 'x', origine: 'essai' },
    requete: (methode: string, params: Record<string, unknown>) => {
      envois.push([methode, params]);
      return Promise.resolve(null);
    },
  } as unknown as CanalNodeCad;
  const ecran = new Ecran(canal, { racine: '.', dossierTemp: '.', echelle: 1, ips: 1, qualite: 0.5, journal: () => {} });
  // La taille de la fenêtre vient normalement de la capture.
  (ecran as unknown as { taille: { lp: number; hp: number } }).taille = { lp: 1512, hp: 860 };

  ecran.saisie({ action: 'cliquer', x: 137.5, y: 103 });
  ecran.saisie({ action: 'cliquer', x: 2000, y: 103 }); // hors de la fenêtre : ignoré
  ecran.saisie({ action: 'cliquer', x: 10, y: 10, bouton: 'droit' });
  ecran.saisie({ action: 'glisser', x0: 10, y0: 10, x1: 50, y1: 60 });
  ecran.saisie({ action: 'defiler', x: 100, y: 300, delta: 99999 });
  ecran.saisie({ action: 'texte', texte: '25' });
  ecran.saisie({ action: 'texte', texte: 'x'.repeat(500) }); // long (clavier du casque) : en deux morceaux
  ecran.saisie({ action: 'texte', texte: 'x'.repeat(2500) }); // trop long : ignoré
  ecran.saisie({ action: 'touche', touche: 'Enter' });
  ecran.saisie({ action: 'touche', touche: 'F13' }); // pas dans la liste : ignorée
  ecran.saisie({ action: 'touche', touche: 'Z', cmd: true });
  ecran.saisie({ action: 'engine.execute', command: 'file.new' }); // inconnu : ignoré
  ecran.saisie({ action: 'deplacer', x: 5, y: 5 });
  ecran.saisie({ action: 'deplacer', x: 6, y: 6 }); // regroupé avec le précédent
  await new Promise((r) => setTimeout(r, 60));

  assert.deepEqual(envois, [
    ['ui.click', { x: 137.5, y: 103, button: 'left', double: false }],
    ['ui.click', { x: 10, y: 10, button: 'right', double: false }],
    ['ui.drag', { x0: 10, y0: 10, x1: 50, y1: 60, steps: 12 }],
    ['ui.scroll', { x: 100, y: 300, delta: 2000, unit: 'point' }],
    ['ui.text', { text: '25' }],
    ['ui.text', { text: 'x'.repeat(300) }],
    ['ui.text', { text: 'x'.repeat(200) }],
    ['ui.key', { key: 'Enter', cmd: false, shift: false }],
    ['ui.key', { key: 'Z', cmd: true, shift: false }],
    ['ui.move', { x: 6, y: 6 }],
  ]);
});
