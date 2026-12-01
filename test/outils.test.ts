// Essais des outils de la page : texte des mesures exactes et plages des curseurs de paramètres.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { resumeCorps, resumeElement, resumeEntreDeux, texteExact } from '../page/mesure.js';
import { plagePour } from '../page/outils.js';
import { facePlane, pasPour } from '../page/tirer.js';
import { ARTICULATIONS, lireMiroir } from '../page/stand.js';
import { accrocher, chaineAretes, coteDominant, repereFace } from '../page/gestes.js';
import { modeleOutil, OUTILS_ETABLI } from '../page/etabli.js';
import { lacetSeul } from '../page/visite.js';
import { dansPolygone, marge, ramener, Salle } from '../page/salle.js';
import { aPlat, direLongueur, ecartAuPlan, tourVertical } from '../page/reel.js';

test('mesure exacte : un trou, une arête, une face, deux éléments', () => {
  // Réponses réelles de NØDE CAD 0.40 (inspect.measure, items) sur le palier d'exemple.
  assert.deepEqual(texteExact({ diameter: 35, radius: 17.5, items: [{ round: 'cylinder', type: 'face', diameter: 35 }] }), ['Ø 35,000 mm (cylindre)']);
  assert.deepEqual(texteExact({ items: [{ length_mm: 1.414213562373085, type: 'edge' }] }), ['longueur 1,414 mm']);
  // Le séparateur de milliers français est une espace fine insécable.
  assert.deepEqual(texteExact({ items: [{ area_mm2: 7087.6, planar: true, type: 'face' }] }), ['aire 7 087,6 mm²']);
  assert.deepEqual(texteExact({ items: [{ round: 'arc', angle_deg: 90, diameter: 16, type: 'edge' }] }), ['Ø 16,000 mm (arc de 90,0°)']);
  assert.deepEqual(texteExact({ distance_mm: 14, angle_deg: 180, items: [{}, {}] }), ['distance mini 14,000 mm']);
  assert.deepEqual(texteExact({ distance_mm: 51.32857, center_distance: 68.76772, angle_deg: 90, items: [{}, {}] }), [
    'distance mini 51,329 mm',
    'entre centres 68,768 mm',
    'angle 90,00°',
  ]);
  assert.equal(texteExact(null), null);
  assert.equal(texteExact({ items: [{ type: 'face' }] }), null);
});

test('curseurs de paramètres : plage autour de la valeur, pas lisible', () => {
  assert.deepEqual(plagePour({ valeur: 120, unite: 'mm' }), { min: 30, max: 360, pas: 1 });
  assert.deepEqual(plagePour({ valeur: 12, unite: 'mm' }), { min: 3, max: 36, pas: 0.5 });
  assert.deepEqual(plagePour({ valeur: 1.5, unite: 'mm' }), { min: 0.375, max: 4.5, pas: 0.05 });
  assert.deepEqual(plagePour({ valeur: 45, unite: 'deg' }), { min: 0, max: 180, pas: 1 });
  assert.deepEqual(plagePour({ valeur: 6, unite: '' }), { min: 2, max: 18, pas: 1 });
  const negatif = plagePour({ valeur: -20, unite: 'mm' });
  assert.ok(negatif.min < -20 && negatif.max > -20);
});

test('étiquettes de mesure : un élément, deux éléments, un corps', () => {
  // Réponses réelles de NØDE CAD 0.40 sur la plaque d'essai (trou Ø 12, pion Ø 16).
  assert.deepEqual(resumeElement({ diameter: 12, radius: 6, items: [{ round: 'cylinder', type: 'face', diameter: 12, area_mm2: 565.4867 }] }), {
    titre: 'Ø 12,000 mm',
    detail: 'cylindre · aire 565,5 mm²',
  });
  assert.deepEqual(resumeElement({ diameter: 12, items: [{ round: 'circle', type: 'edge', circumference: 37.69911, length_mm: 37.69911 }] }), {
    titre: 'Ø 12,000 mm',
    detail: 'cercle · périmètre 37,699 mm',
  });
  assert.deepEqual(resumeElement({ items: [{ round: 'arc', type: 'edge', diameter: 16, radius: 8, angle_deg: 90, arc_length: 12.566 }] }), {
    titre: 'R 8,000 mm',
    detail: 'arc de 90,0° · longueur 12,566 mm',
  });
  assert.deepEqual(resumeElement({ items: [{ length_mm: 120, type: 'edge' }] }), { titre: '120,000 mm', detail: 'arête' });
  assert.equal(resumeElement({ items: [{ area_mm2: 7087.6324, planar: true, type: 'face' }] })?.detail, 'face plane');
  assert.equal(resumeElement({ items: [{ type: 'face' }] }), null);

  // Deux trous ou cylindres : la distance entre axes d'abord.
  assert.deepEqual(resumeEntreDeux({ center_distance: 65, distance_mm: 51, items: [{}, {}] }), { titre: '65,000 mm', detail: 'entre axes · mini 51,000 mm', axes: true });
  // Deux faces parallèles, deux faces qui se coupent, deux éléments en biais.
  assert.deepEqual(resumeEntreDeux({ distance_mm: 15, angle_deg: 180, items: [{}, {}] }), { titre: '15,000 mm', detail: 'distance mini · parallèles' });
  assert.deepEqual(resumeEntreDeux({ distance_mm: 0, angle_deg: 90, items: [{}, {}] }), { titre: '90,00°', detail: 'angle entre les deux' });
  assert.deepEqual(resumeEntreDeux({ distance_mm: 8, angle_deg: 30, items: [{}, {}] }), { titre: '8,000 mm', detail: 'distance mini · angle 30,00°' });
  assert.equal(resumeEntreDeux({ items: [{}] }), null);

  assert.equal(resumeCorps([16, 16, 40], { volume_mm3: 8042.477, mass_g: 10.3748 }), '16 × 16 × 40 mm · 8,04 cm³ · 10,4 g');
  assert.equal(resumeCorps([120, 60, 15], null), '120 × 60 × 15 mm');
  assert.equal(resumeCorps(null, { volume_mm3: 2_500_000, mass_g: 19_600 }), '2,5 L · 19,6 kg');
});

test('tirer : la face plane sous un triangle, son contour ; pas de face sur un cylindre ; le pas des cotes', () => {
  // Un pavé de three.js : quatre sommets par face (normales franches), deux triangles par face.
  const pave = new THREE.BoxGeometry(120, 60, 15);
  const face = facePlane(pave, 0);
  assert.ok(face);
  assert.equal(face.triangles.length, 2);
  assert.equal(face.contour.length, 4);
  assert.deepEqual(face.normale.toArray().map((v: number) => Math.round(v)), [1, 0, 0]);
  // Le dessus (troisième face du pavé de three.js) : normale +Y, toujours deux triangles.
  assert.deepEqual(facePlane(pave, 4)?.normale.toArray().map((v: number) => Math.round(v)), [0, 1, 0]);
  // Une face découpée en 8 × 8 carrés reste une seule face : 128 triangles, un contour de 32 côtés.
  const fin = facePlane(new THREE.BoxGeometry(10, 10, 10, 8, 8, 8), 0);
  assert.equal(fin?.triangles.length, 128);
  assert.equal(fin?.contour.length, 32);
  // Le flanc d'un cylindre est lissé : ce n'est pas une face plane.
  assert.equal(facePlane(new THREE.CylinderGeometry(8, 8, 40, 48), 0), null);
  assert.equal(facePlane(pave, 999), null);

  // Le pas : au moins 1,5 mm de course de la main (échelle en mètres par millimètre de pièce).
  assert.equal(pasPour(0.0029), 1); // la plaque de 120 mm affichée à 35 cm
  assert.equal(pasPour(0.001), 5); // taille réelle
  assert.equal(pasPour(0.02), 0.1); // une petite pièce très agrandie
});

test('écran du stand : le résumé de ce que fait le visiteur', () => {
  // Les 25 articulations d'une main, dans l'ordre de WebXR.
  assert.equal(ARTICULATIONS.length, 25);
  assert.equal(ARTICULATIONS[0], 'wrist');
  assert.equal(ARTICULATIONS[4], 'thumb-tip');
  assert.equal(ARTICULATIONS[24], 'pinky-finger-tip');

  // Une pièce tournée d'un quart de tour, regardée par une tête tournée elle aussi d'un quart
  // de tour : sur l'écran du stand, elle est vue de face (la tête ne compte pas).
  const quart = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const support = new THREE.Object3D();
  support.quaternion.copy(quart);
  const camera = new THREE.PerspectiveCamera();
  camera.quaternion.copy(quart);
  camera.updateMatrixWorld();
  const pion = { nom: 'Pion', libre: true, maillage: { position: new THREE.Vector3(10, 0, 5.126), quaternion: new THREE.Quaternion() } };
  const plaque = { nom: 'Plaque', maillage: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() } };
  const m = lireMiroir({
    support,
    camera,
    corps: [plaque, pion],
    mode: 'eclater',
    mains: true,
    eclat: 0.5,
    caches: new Set(['Vis']),
    coupe: { actif: true, axe: 'y', fraction: 0.25, inverse: false },
    doigts: { mains: [{ suivi: false }, { suivi: false }] },
  });
  assert.deepEqual(m.q.map((x: number) => Math.abs(x)), [0, 0, 0, 1]);
  assert.deepEqual(m.libres, [['Pion', 10, 0, 5.13, 0, 0, 0, 1]]);
  assert.deepEqual(m.caches, ['Vis']);
  assert.deepEqual(m.coupe, ['y', 0.25, 0]);
  assert.deepEqual(m.doigts, [null, null]);
  assert.equal(m.e, 0.5);
});

test('esquisse : le repère d’une face (u à plat, v vers le haut, u × v = la normale) et la grille des cotes', () => {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (const n of [V(0, 0, 1), V(0, 0, -1), V(1, 0, 0), V(0, -1, 0), V(0, 1, 0), V(0.6, 0, 0.8)]) {
    const { u, v } = repereFace(n);
    assert.ok(Math.abs(u.length() - 1) < 1e-9 && Math.abs(v.length() - 1) < 1e-9, 'axes de longueur 1');
    assert.ok(Math.abs(u.dot(v)) < 1e-9 && Math.abs(u.dot(n)) < 1e-9, 'axes perpendiculaires');
    assert.ok(new THREE.Vector3().crossVectors(u, v).distanceTo(n) < 1e-9, 'u × v = n');
  }
  // Sur une face verticale, v monte ; sur le dessus, u suit X (ou le plus long côté donné).
  assert.deepEqual(repereFace(V(0, -1, 0)).v.toArray().map(Math.round), [0, 0, 1]);
  assert.deepEqual(repereFace(V(0, 0, 1)).u.toArray(), [1, 0, 0]);
  const biais = repereFace(V(0, 0, 1), V(-3, -4, 0)).u;
  assert.ok(biais.distanceTo(V(0.6, 0.8, 0)) < 1e-9, 'u suit le plus long côté, toujours dans le même sens');
  // La grille : le point reste dans son plan, ses deux cotes deviennent rondes.
  const { u, v } = repereFace(V(0, 0, 1));
  assert.deepEqual(accrocher(V(10.2, 9.7, 15), u, v, 1).toArray(), [10, 10, 15]);
  assert.deepEqual(accrocher(V(10.2, 9.7, 15), u, v, 5).toArray(), [10, 10, 15]);
  assert.deepEqual(accrocher(V(12.6, 9.7, 15), u, v, 5).toArray(), [15, 10, 15]);
});

test('esquisse : la direction des bords d’une face compte tout un côté, même coupé en morceaux', () => {
  // Un dessus de 120 × 60 : le grand côté du bas est en 12 morceaux, les petits côtés d'un seul tenant.
  const points: number[] = [];
  for (let k = 0; k <= 12; k++) points.push(k * 10, 0, 15);
  points.push(120, 60, 15, 0, 60, 15);
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const contour: [number, number][] = [];
  for (let k = 0; k < 12; k++) contour.push([k, k + 1]);
  contour.push([12, 13], [13, 14], [14, 0]);
  const d = coteDominant(g, contour).normalize();
  assert.ok(Math.abs(d.x) > 0.9999 && Math.abs(d.y) < 1e-6, 'le grand côté gagne, pas le plus long morceau');
  // Un carré : à égalité, l'axe X.
  const carre = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 50, 0, 0, 50, 50, 0, 0, 50, 0], 3));
  const dc = coteDominant(carre, [[0, 1], [1, 2], [2, 3], [3, 0]]).normalize();
  assert.ok(Math.abs(dc.x) > 0.9999);
  assert.equal(coteDominant(carre, []), null);
  // Des morceaux presque à plat, un peu au-dessus et un peu au-dessous : ils s'ajoutent, ils ne s'annulent pas.
  const bruit = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 10, 1e-6, 0, 20, 0, 0, 30, -1e-6, 0], 3));
  const db = coteDominant(bruit, [[0, 1], [1, 2], [2, 3]]);
  assert.ok(db.length() > 29.9, 'les trois morceaux comptent');
});

test('congé : la chaîne d’arêtes suit une arête coupée en morceaux et s’arrête aux coins', () => {
  // Le tour d'un rectangle 40 × 20 : le grand côté du bas est en trois morceaux.
  const aretes = new Float32Array([
    0, 0, 0, 10, 0, 0,
    10, 0, 0, 30, 0, 0,
    30, 0, 0, 40, 0, 0,
    40, 0, 0, 40, 20, 0,
    40, 20, 0, 0, 20, 0,
    0, 20, 0, 0, 0, 0,
    // Une arête qui part du coin vers le haut : trois arêtes se rejoignent en (0, 0, 0).
    0, 0, 0, 0, 0, 15,
  ]);
  const bas = chaineAretes(aretes, 6);
  assert.deepEqual([...bas.segments].sort((a, b) => a - b), [0, 6, 12], 'les trois morceaux du bas, pas plus');
  assert.equal(bas.positions.length, 18);
  assert.deepEqual([...chaineAretes(aretes, 18).segments], [18], 'un côté seul : il s’arrête à ses deux coins');
  // Un cercle en 24 segments : toute la boucle vient.
  const rond: number[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const b = ((k + 1) / 24) * Math.PI * 2;
    rond.push(8 * Math.cos(a), 8 * Math.sin(a), 0, 8 * Math.cos(b), 8 * Math.sin(b), 0);
  }
  assert.equal(chaineAretes(new Float32Array(rond), 30).segments.size, 24);
});

test('établi : chaque outil a son relief, coloré, de la taille d’une case', () => {
  for (const id of OUTILS_ETABLI) {
    const g = modeleOutil(id);
    assert.ok(g.attributes.position.count > 30, `${id} : des sommets`);
    assert.equal(g.attributes.color.count, g.attributes.position.count, `${id} : une couleur par sommet`);
    assert.equal(g.index, null);
    g.computeBoundingBox();
    const t = g.boundingBox.getSize(new THREE.Vector3());
    assert.ok(Math.max(t.x, t.y) > 35 && Math.max(t.x, t.y) < 75, `${id} : entre 3,5 et 7,5 cm (${t.x.toFixed(0)} × ${t.y.toFixed(0)} mm)`);
  }
  assert.equal(OUTILS_ETABLI.length, 10);
});

test('visite : la pièce reste droite (on ne garde que son tour autour de la verticale)', () => {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1.1, -0.3, 'YXZ'));
  const droit = lacetSeul(q);
  const haut = new THREE.Vector3(0, 1, 0).applyQuaternion(droit);
  assert.ok(haut.distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-9, 'le haut reste en haut');
  const avant = new THREE.Vector3(0, 0, 1).applyQuaternion(droit);
  assert.ok(Math.abs(Math.atan2(avant.x, avant.z) - 1.1) < 1e-9, 'le cap est gardé');
});

test('salle : dedans, dehors, et ramener un point sur la table', () => {
  const table = [[-0.7, -0.35], [0.7, -0.35], [0.7, 0.35], [-0.7, 0.35]];
  assert.ok(dansPolygone(table, 0, 0));
  assert.ok(!dansPolygone(table, 0.8, 0));
  assert.ok(Math.abs(marge(table, 0, 0) - 0.35) < 1e-9, 'au milieu : à 35 cm du bord');
  assert.ok(Math.abs(marge(table, 1, 0) + 0.3) < 1e-9, 'dehors : à 30 cm du bord');
  // Un point hors de la table revient dessus, à 10 cm du bord, sans aller jusqu'au milieu.
  const [x, z] = ramener(table, 1.2, 0.1, 0.1);
  assert.ok(marge(table, x, z) >= 0.1 - 1e-6);
  assert.ok(x > 0.5 && x <= 0.6 + 1e-6, `x = ${x}`);
  // Un point déjà bien dedans ne bouge pas.
  assert.deepEqual(ramener(table, 0.2, 0.1, 0.1), [0.2, 0.1]);
});

test('salle : les surfaces du casque rangées par genre, la table sous un point', () => {
  const salle = new Salle({ scene: new THREE.Scene() });
  const carre = (l: number, p: number) => [[-l / 2, -p / 2], [l / 2, -p / 2], [l / 2, p / 2], [-l / 2, p / 2], [-l / 2, -p / 2]].map(([x, z]) => ({ x, y: 0, z }));
  const surface = (label: string, orientation: string, position: number[], tour: number[], l: number, p: number) => ({
    semanticLabel: label,
    orientation,
    lastChangedTime: 1,
    polygon: carre(l, p),
    planeSpace: { matrice: new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion(...tour), new THREE.Vector3(1, 1, 1)).elements },
  });
  const demi = Math.SQRT1_2;
  const plans = new Set([
    surface('floor', 'horizontal', [0, 0, 0], [0, 0, 0, 1], 5, 4),
    surface('ceiling', 'horizontal', [0, 2.5, 0], [1, 0, 0, 0], 5, 4),
    surface('table', 'horizontal', [0, 0.74, -0.85], [0, 0, 0, 1], 1.4, 0.7),
    surface('wall', 'vertical', [0, 1.25, -2], [demi, 0, 0, demi], 5, 2.5),
  ]);
  const frame = { detectedPlanes: plans, getPose: (espace: { matrice: number[] }) => ({ transform: { matrix: espace.matrice } }) };
  salle.mettreAJour(frame, {});
  assert.equal(salle.connue, true);
  assert.equal(salle.sol, 0);
  assert.equal(salle.plafond, 2.5);
  assert.equal(salle.tables().length, 1);
  assert.equal(salle.murs().length, 1);
  // Le contour répété à la fin par le casque n'est compté qu'une fois.
  assert.equal(salle.tables()[0].poly.length, 4);
  // Le mur du fond regarde vers soi (+Z).
  assert.ok(salle.murs()[0].normale.distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-6);
  assert.ok(Math.abs(salle.tableSous(0.3, -0.7)!.y - 0.74) < 1e-6);
  assert.equal(salle.tableSous(1.2, -0.7), null, 'à côté de la table');
  assert.equal(salle.tableSous(0.3, -0.7, { yMax: 0.5 }), null, 'la table est plus haute que ça');
  assert.ok(Math.abs(salle.hauteurTable(0, -0.85, 0.5, 1)! - 0.74) < 1e-6);
  assert.equal(salle.hauteurTable(0.68, -0.85, 0.5, 1), null, 'trop près du bord pour y poser l’établi');
  assert.equal(salle.tableProche(0, -0.3, 0.9), salle.tables()[0]);
  const p = salle.pointSur(salle.tables()[0], 0, -0.3, 0.1);
  assert.ok(Math.abs(p.z + 0.6) < 1e-3 && Math.abs(p.y - 0.74) < 1e-6, `posé à 10 cm du bord : ${p.toArray()}`);
  // Une surface que le casque ne donne plus est oubliée.
  frame.detectedPlanes = new Set([...plans].slice(0, 2));
  salle.mettreAJour(frame, {});
  assert.equal(salle.tables().length, 0);
  // Sans scan : une table montrée du doigt.
  const main = salle.ajouterTable(new THREE.Vector3(0.2, 0.9, -0.5));
  assert.equal(main.manuel, true);
  assert.ok(Math.abs(salle.tableSous(0.4, -0.5)!.y - 0.9) < 1e-9);
});

test('réel : poser à plat, glisser sans basculer, écart à un mur, longueurs dites simplement', () => {
  // Une pièce un peu penchée se redresse : son dessus redevient vertical, son cap reste presque le même.
  const penchee = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.7, -0.15, 'YXZ'));
  const droite = aPlat(penchee);
  assert.ok(new THREE.Vector3(0, 1, 0).applyQuaternion(droite).distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-9);
  assert.ok(droite.angleTo(penchee) < 0.3);
  // Une pièce couchée sur le côté reste couchée : c'est son côté qui se pose à plat.
  const couchee = new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(85), 0.3, 0, 'YXZ'));
  const posee = aPlat(couchee);
  assert.ok(new THREE.Vector3(0, 0, -1).applyQuaternion(posee).distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-9);
  assert.ok(posee.angleTo(couchee) < THREE.MathUtils.degToRad(6));
  // Le tour de la main, sans la bascule du poignet.
  const lacet = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.8);
  assert.ok(tourVertical(lacet).angleTo(lacet) < 1e-9);
  const avecBascule = lacet.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.3));
  const tour = tourVertical(avecBascule);
  assert.ok(new THREE.Vector3(0, 1, 0).applyQuaternion(tour).distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-9, 'pas de bascule');
  assert.ok(Math.abs(tour.angleTo(new THREE.Quaternion()) - 0.8) < 0.05, 'le tour est gardé');
  // (Le résultat peut être écrit dans le quaternion de départ.)
  assert.equal(tourVertical(avecBascule, avecBascule), avecBascule);
  // L'écart à un mur : le coin le plus proche, négatif s'il a traversé.
  const coins = [new THREE.Vector3(0, 0, 0.5), new THREE.Vector3(0, 0, 1.2), new THREE.Vector3(1, 0, 0.42)];
  assert.deepEqual(ecartAuPlan(coins, new THREE.Vector3(), new THREE.Vector3(0, 0, 1)), { ecart: 0.42, indice: 2 });
  coins.push(new THREE.Vector3(0, 0, -0.12));
  assert.equal(ecartAuPlan(coins, new THREE.Vector3(), new THREE.Vector3(0, 0, 1)).ecart, -0.12);
  assert.equal(direLongueur(0.008), '8 mm');
  assert.equal(direLongueur(0.42), '42 cm');
  assert.equal(direLongueur(-0.12), '12 cm');
  assert.equal(direLongueur(1.25), '1,25 m');
});
