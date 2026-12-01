import assert from 'node:assert/strict';
import { test } from 'node:test';
import { direAvertissement, ficheDepuisDefinition, lireArbre, lireFonction, type Demande, type Fiche } from '../src/fonctions.ts';

const connu = { corps: new Set(['Plaque', 'Pion']), fonctions: new Set([1, 2, 3]) };
const ok = (m: Record<string, unknown>): Demande => {
  const d = lireFonction(m, connu);
  assert.equal(typeof d, 'object', `refusé : ${String(d)}`);
  return d as Demande;
};

test('un congé et un chanfrein partent avec leur arête et leur cote', () => {
  const c = ok({ action: 'conge', corps: 'Plaque', points: [[60, 0, 15]], rayon: 3 });
  assert.deepEqual(c.commandes, [{ command: 'solid.fillet', params: { edges: [[60, 0, 15]], radius: '3 mm', body: 'Plaque' } }]);
  assert.equal(c.texte, 'Congé R 3 mm');
  const k = ok({ action: 'chanfrein', corps: 'Plaque', points: [[0, 30, 15]], rayon: 2.5 });
  assert.deepEqual(k.commandes[0], { command: 'solid.chamfer', params: { edges: [[0, 30, 15]], distance: '2.5 mm', body: 'Plaque' } });
  assert.equal(k.texte, 'Chanfrein 2,5 mm');
});

test('une demande mal faite est refusée, rien ne part', () => {
  assert.equal(lireFonction({ action: 'conge', corps: 'Inconnu', points: [[0, 0, 0]], rayon: 3 }, connu), 'corps inconnu');
  assert.equal(lireFonction({ action: 'conge', corps: 'Plaque', points: [], rayon: 3 }, connu), 'arête illisible');
  assert.equal(lireFonction({ action: 'conge', corps: 'Plaque', points: [[0, 0, Number.NaN]], rayon: 3 }, connu), 'arête illisible');
  assert.equal(lireFonction({ action: 'conge', corps: 'Plaque', points: [[0, 0, 0]], rayon: 0 }, connu), 'cote illisible');
  assert.equal(lireFonction({ action: 'trou', corps: 'Plaque', point: [1, 2, 3], diametre: 1e9 }, connu), 'diamètre illisible');
  assert.equal(lireFonction({ action: 'file.delete', path: '/' }, connu), 'fonction inconnue');
  assert.equal(lireFonction({ action: 'arbre', faire: 'supprimer', fonction: 99 }, connu), 'étape inconnue');
  assert.equal(lireFonction({ action: 'esquisse', origine: [0, 0, 0], u: [1, 0, 0], v: [1, 0, 0], forme: 'cercle', rayon: 4, distance: 5 }, connu), 'plan illisible');
});

test('un perçage est débouchant, ou borgne avec sa profondeur', () => {
  const t = ok({ action: 'trou', corps: 'Plaque', point: [100, 50, 15], diametre: 6 });
  assert.deepEqual(t.commandes, [{ command: 'solid.hole', params: { position: [100, 50, 15], diameter: '6 mm', targets: ['Plaque'] } }]);
  assert.equal(t.texte, 'Perçage Ø 6 mm débouchant');
  const b = ok({ action: 'trou', corps: 'Plaque', point: [100, 50, 15], diametre: 6, profondeur: 12 });
  assert.equal(b.commandes[0].params.depth, '12 mm');
});

test('une esquisse extrudée : ajoute sur un corps, creuse dedans, ou fait un corps neuf', () => {
  const plan = { origine: [10, 10, 15], u: [1, 0, 0], v: [0, 1, 0] };
  const a = ok({ action: 'esquisse', corps: 'Plaque', ...plan, forme: 'rectangle', l: 20, h: 15, distance: 8 });
  assert.deepEqual(a.commandes.map((c) => c.command), ['sketch.create', 'sketch.rectangle.two_point', 'sketch.finish', 'solid.extrude']);
  assert.deepEqual(a.commandes[0].params, { plane: { origin: [10, 10, 15], x_dir: [1, 0, 0], y_dir: [0, 1, 0] } });
  assert.deepEqual(a.commandes[1].params, { p0: [0, 0], p1: [20, 15] });
  assert.deepEqual(a.commandes[3].params, { distance: '8 mm', direction: 'positive', operation: 'join', targets: ['Plaque'] });
  const c = ok({ action: 'esquisse', corps: 'Plaque', ...plan, forme: 'cercle', rayon: 4, distance: -5 });
  assert.deepEqual(c.commandes[1], { command: 'sketch.circle.center', params: { center: [0, 0], radius: 4 } });
  assert.deepEqual(c.commandes[3].params, { distance: '5 mm', direction: 'negative', operation: 'cut', targets: ['Plaque'] });
  assert.equal(c.texte, 'Cercle Ø 8 mm, creusé de 5 mm');
  const n = ok({ action: 'esquisse', ...plan, forme: 'rectangle', l: 30, h: 30, distance: 10 });
  assert.deepEqual(n.commandes[3].params, { distance: '10 mm', direction: 'positive', operation: 'new' });
});

test('l’arbre : reculer, revenir à la fin, masquer, supprimer', () => {
  assert.deepEqual(ok({ action: 'arbre', faire: 'reculer', position: 2 }).commandes, [{ command: 'timeline.rollback', params: { position: 2 } }]);
  assert.deepEqual(ok({ action: 'arbre', faire: 'reculer', position: 'fin' }).commandes, [{ command: 'timeline.rollback', params: { position: 'end' } }]);
  assert.deepEqual(ok({ action: 'arbre', faire: 'masquer', fonction: 3 }).commandes, [{ command: 'timeline.suppress', params: { feature: 3 } }]);
  assert.deepEqual(ok({ action: 'arbre', faire: 'supprimer', fonction: 2 }).commandes, [{ command: 'timeline.delete', params: { feature: 2 } }]);
});

test('l’arbre lu dans NØDE CAD : noms, genres en clair, états', () => {
  const a = lireArbre(
    [
      { id: 1, name: 'Box1', type: 'BoxFeature', suppressed: false, rolled_back: false, error: null },
      { id: 3, name: 'Cylinder1', type: 'CylinderFeature', suppressed: true, rolled_back: false, error: null },
      { id: 2, name: 'Hole1', type: 'HoleFeature', suppressed: false, rolled_back: true, error: 'cassé' },
      { name: 'sans numéro' },
    ],
    2,
  );
  assert.equal(a.marqueur, 2);
  assert.deepEqual(a.etapes, [
    { id: 1, nom: 'Box1', sorte: 'Boîte', type: 'box' },
    { id: 3, nom: 'Cylinder1', sorte: 'Cylindre', type: 'cylinder', masquee: true },
    { id: 2, nom: 'Hole1', sorte: 'Perçage', type: 'hole', reculee: true, erreur: 'cassé' },
  ]);
  assert.deepEqual(lireArbre(undefined, undefined), { marqueur: 0, etapes: [] });
});

test('un avertissement de NØDE CAD est dit simplement', () => {
  assert.equal(direAvertissement('the cut removes nothing: it does not meet any body. An extrusion goes…'), 'rien à enlever à cet endroit');
});

// --- Les vrais réglages des fonctions de NØDE CAD (fiches) ----------------------------------------

test('un perçage prend les vrais réglages de NØDE CAD : taille de vis, passage ou taraudé, lamé, fraisé', () => {
  const base = { action: 'trou', corps: 'Plaque', point: [30, 30, 15], diametre: 6 };
  const lame = ok({ ...base, taille: 'M6', usage: 'passage', forme: 'lame' });
  assert.deepEqual(lame.commandes[0].params, { position: [30, 30, 15], targets: ['Plaque'], clearance: 'M6', type: 'counterbore' });
  assert.equal(lame.texte, 'Perçage M6 de passage lamé débouchant');
  assert.deepEqual(lame.fiche, { sorte: 'trou', r: { point: [30, 30, 15], corps: 'Plaque', diametre: 6.6, taille: 'M6', usage: 'passage', forme: 'lame', profondeur: null } });
  // Taraudé : un trou simple, au diamètre du foret avant taraudage ; le lamage demandé est ignoré.
  const taraude = ok({ ...base, taille: 'M8', usage: 'taraude', forme: 'lame', profondeur: 16 });
  assert.deepEqual(taraude.commandes[0].params, { position: [30, 30, 15], targets: ['Plaque'], thread: 'M8', depth: '16 mm' });
  assert.equal(taraude.texte, 'Perçage M8 taraudé profond de 16 mm');
  assert.equal(taraude.fiche?.r.forme, 'simple');
  assert.equal(taraude.fiche?.r.diametre, 6.8);
  // Diamètre libre : le lamage et la fraisure reçoivent des cotes par défaut.
  const libre = ok({ ...base, diametre: 7, forme: 'lame' });
  assert.deepEqual(libre.commandes[0].params, { position: [30, 30, 15], targets: ['Plaque'], diameter: '7 mm', type: 'counterbore', cb_diameter: '12.6 mm', cb_depth: '7 mm' });
  const fraise = ok({ ...base, diametre: 7, forme: 'fraise' });
  assert.deepEqual(fraise.commandes[0].params, { position: [30, 30, 15], targets: ['Plaque'], diameter: '7 mm', type: 'countersink', cs_diameter: '14 mm', cs_angle: '90 deg' });
  assert.equal(lireFonction({ ...base, taille: 'M7' }, connu), 'taille de vis inconnue');
});

test('un congé peut ne prendre que son arête ; un chanfrein a son angle', () => {
  const c = ok({ action: 'conge', corps: 'Plaque', points: [[60, 0, 15]], rayon: 3, chaine: false });
  assert.deepEqual(c.commandes[0].params, { edges: [[60, 0, 15]], radius: '3 mm', body: 'Plaque', tangent_chain: false });
  assert.equal(c.texte, 'Congé R 3 mm, cette arête seulement');
  const k = ok({ action: 'chanfrein', corps: 'Plaque', points: [[0, 30, 15]], rayon: 2, angle: 30 });
  assert.deepEqual(k.commandes[0].params, { edges: [[0, 30, 15]], distance: '2 mm', body: 'Plaque', angle: '30 deg' });
  assert.equal(k.texte, 'Chanfrein 2 mm à 30°');
  assert.deepEqual(k.fiche, { sorte: 'chanfrein', r: { points: [[0, 30, 15]], corps: 'Plaque', rayon: 2, chaine: true, angle: 30 } });
});

test('régler une étape qui existe : elle est refaite sur place', () => {
  const t = ok({ action: 'regler', sorte: 'trou', fonction: 2, point: [30, 30, 15], diametre: 6, taille: 'M6', usage: 'passage', forme: 'fraise' });
  assert.deepEqual(t.commandes, [{ command: 'timeline.redefine', params: { feature: 2, command: 'solid.hole', params: { position: [30, 30, 15], clearance: 'M6', type: 'countersink' } } }]);
  assert.equal(t.fiche?.id, 2);
  const c = ok({ action: 'regler', sorte: 'conge', fonction: 3, corps: 'Plaque', points: [[0, 0, 7]], rayon: 6, chaine: false });
  assert.deepEqual(c.commandes[0].params, { feature: 3, command: 'solid.fillet', params: { edges: [[0, 0, 7]], radius: '6 mm', body: 'Plaque', tangent_chain: false } });
  const e = ok({ action: 'regler', sorte: 'extrusion', fonction: 1, distance: 6, sens: 'symmetric', operation: 'join', travers: false, depouille: 5 });
  // Pas de dépouille sur une extrusion des deux côtés : « null » la retire de la définition.
  assert.deepEqual(e.commandes, [{ command: 'timeline.edit', params: { feature: 1, set: { operation: 'join', extent: { direction: 'symmetric', distance: '6 mm', through_all: false, taper: null } } } }]);
  assert.equal(e.texte, 'Extrusion : ajoute, 6 mm des deux côtés');
  const x = ok({ action: 'regler', sorte: 'extrusion', fonction: 1, distance: 4, sens: 'negative', operation: 'cut', travers: true, depouille: 0 });
  assert.equal(x.texte, 'Extrusion : enlève, à travers tout');
  assert.equal(lireFonction({ action: 'regler', sorte: 'trou', fonction: 99, point: [0, 0, 0], diametre: 6 }, connu), 'étape inconnue');
  assert.equal(lireFonction({ action: 'regler', sorte: 'coque', fonction: 2 }, connu), 'cette étape n’a pas de fiche dans le casque');
});

test('la fiche d’une étape se relit dans sa définition de NØDE CAD', () => {
  const fiche = (type: string, definition: unknown): Fiche => {
    const f = ficheDepuisDefinition(type, definition);
    assert.equal(typeof f, 'object', `refusé : ${String(f)}`);
    return f as Fiche;
  };
  // Les définitions telles que NØDE CAD 0.40 les rend (timeline.inspect).
  const lame = fiche('hole', { diameter: '6.6 mm', direction: [-0, 0, -1], hole: { cb_depth: '6.4 mm', cb_diameter: '11 mm', type: 'counterbore' }, position: [60, 30, 15] });
  assert.deepEqual(lame, { sorte: 'trou', r: { point: [60, 30, 15], corps: null, diametre: 6.6, taille: 'M6', usage: 'passage', forme: 'lame', profondeur: null } });
  const taraude = fiche('hole', { depth: '10 mm', diameter: '5 mm', hole: { type: 'simple' }, position: [90, 30, 15], thread: 'M6' });
  assert.deepEqual(taraude.r, { point: [90, 30, 15], corps: null, diametre: 5, taille: 'M6', usage: 'taraude', forme: 'simple', profondeur: 10 });
  const libre = fiche('hole', { diameter: '7 mm', hole: { cs_angle: '90 deg', cs_diameter: '14 mm', type: 'countersink' }, position: [30, 30, 15] });
  assert.equal(libre.r.taille, null);
  assert.equal(libre.r.forme, 'fraise');
  assert.deepEqual(fiche('fillet', { edges: [[0, 0, 7]], radius: '6 mm', tangent_chain: false }), { sorte: 'conge', r: { points: [[0, 0, 7]], corps: null, rayon: 6, chaine: false, angle: 45 } });
  assert.deepEqual(fiche('chamfer', { angle: '30 deg', distance: '3 mm', edges: [[120, 60, 7]] }).r, { points: [[120, 60, 7]], corps: null, rayon: 3, chaine: true, angle: 30 });
  const coupe = fiche('extrude', { extent: { convention: 'total_distance', direction: 'negative', distance: '0', through_all: true }, operation: 'cut', profiles: { type: 'all' }, sketch: 8 });
  assert.deepEqual(coupe, { sorte: 'extrusion', r: { distance: 1, sens: 'negative', operation: 'cut', travers: true, depouille: 0 } });
  assert.deepEqual(fiche('extrude', { extent: { direction: 'positive', distance: '5 mm', taper: '5 deg' }, operation: 'join' }).r, { distance: 5, sens: 'positive', operation: 'join', travers: false, depouille: 5 });
  // Ce qui ne se règle pas d'ici est dit en clair.
  assert.match(String(ficheDepuisDefinition('hole', { sketch: 4, points: ['p1'], diameter: '6 mm' })), /suit une esquisse/);
  assert.match(String(ficheDepuisDefinition('hole', { position: [0, 0, 0], diameter: 'L / 4' })), /formule/);
  assert.match(String(ficheDepuisDefinition('fillet', { edges: [[0, 0, 7]], radius: '4 mm', type: 'variable' })), /genre particulier/);
  assert.match(String(ficheDepuisDefinition('shell', {})), /pas de fiche/);
});
