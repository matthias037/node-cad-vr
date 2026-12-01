// Essais du pont : lecture OBJ (comme NØDE CAD l'écrit), arêtes vives, paquet binaire,
// lecture par morceaux d'un gros fichier et simplification des corps trop lourds.
//   npm test

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { allegerCorps, lireMtl, lireObj, lireObjFichier, repartirBudget, simplifierCorps, type CorpsMaillage } from '../src/obj.ts';
import { avecCles, encoderPiece } from '../src/paquet.ts';
// Le décodeur de la page (JavaScript du navigateur, sans dépendance) : aller-retour complet.
import { decoderPiece } from '../page/reception.js';

/** Un cube de côté `a` comme l'écrit NØDE CAD : 8 sommets soudés, une normale par face. */
function cubeObj(nom: string, a: number, decalage = 0, base = 0): string {
  const v: string[] = [];
  for (const [x, y, z] of [
    [0, 0, 0], [a, 0, 0], [a, a, 0], [0, a, 0],
    [0, 0, a], [a, 0, a], [a, a, a], [0, a, a],
  ]) v.push(`v ${x + decalage} ${y} ${z}`);
  const n = ['vn 0 0 -1', 'vn 0 0 1', 'vn 0 -1 0', 'vn 1 0 0', 'vn 0 1 0', 'vn -1 0 0'];
  // Faces (sommets 1..8) et leur normale (1..6), en deux triangles chacune.
  const faces: [number[], number][] = [
    [[1, 3, 2, 1, 4, 3], 1], [[5, 6, 7, 5, 7, 8], 2], [[1, 2, 6, 1, 6, 5], 3],
    [[2, 3, 7, 2, 7, 6], 4], [[3, 4, 8, 3, 8, 7], 5], [[4, 1, 5, 4, 5, 8], 6],
  ];
  const f: string[] = [];
  for (const [s, k] of faces) {
    for (let t = 0; t < 6; t += 3) f.push(`f ${s.slice(t, t + 3).map((i) => `${i + base * 8}//${k + base * 6}`).join(' ')}`);
  }
  return [`o ${nom}`, `usemtl ${nom}`, ...v, ...n, ...f].join('\n');
}

test('un cube : 24 sommets (8 coins × 3 normales), 12 triangles, 12 arêtes vives', () => {
  const [c] = lireObj(cubeObj('Cube', 10), lireMtl('newmtl Cube\nKd 0.2 0.4 0.8\n'));
  assert.equal(c.nom, 'Cube');
  assert.deepEqual(c.couleur, [0.2, 0.4, 0.8]);
  assert.equal(c.triangles, 12);
  assert.equal(c.positions.length / 3, 24);
  assert.equal(c.aretes.length / 6, 12, 'les diagonales des faces ne sont pas des arêtes');
  assert.ok(c.indices instanceof Uint16Array);
  assert.deepEqual(c.min, [0, 0, 0]);
  assert.deepEqual(c.max, [10, 10, 10]);
  // Les normales gardent leur sens (entiers sur 32767).
  const n = Array.from(c.normales.slice(0, 3)).map((x) => x / 32767);
  assert.ok(Math.abs(Math.hypot(n[0], n[1], n[2]) - 1) < 1e-3);
});

test('deux corps : index globaux, couleur par corps, corps sans matière', () => {
  const texte = `${cubeObj('A', 10)}\n${cubeObj('B', 5, 20, 1).replace('usemtl B\n', '')}`;
  const corps = lireObj(texte, lireMtl('newmtl A\nKd 1 0 0\n'));
  assert.deepEqual(corps.map((c) => c.nom), ['A', 'B']);
  assert.deepEqual(corps[0].couleur, [1, 0, 0]);
  assert.equal(corps[1].couleur, null);
  assert.deepEqual(corps[1].min, [20, 0, 0]);
  assert.deepEqual(corps[1].max, [25, 5, 5]);
});

test('surface lisse : pas d’arête entre triangles qui partagent leurs normales', () => {
  // Deux triangles d'un même pan courbe : mêmes normales aux deux bouts de l'arête commune.
  const texte = ['o Pan', 'v 0 0 0', 'v 1 0 0', 'v 1 1 0.2', 'v 0 1 0.2', 'vn 0 -0.1 1', 'vn 0 -0.1 1', 'f 1//1 2//1 3//2', 'f 1//1 3//2 4//2'].join('\n');
  const [c] = lireObj(texte);
  // Seul le bord du pan (4 côtés, surface ouverte) est tracé, pas la diagonale.
  assert.equal(c.aretes.length / 6, 4);
});

test('faces sans normales et polygones : normales calculées, éventail', () => {
  const [c] = lireObj(['v 0 0 0', 'v 2 0 0', 'v 2 2 0', 'v 0 2 0', 'f 1 2 3 4'].join('\n'));
  assert.equal(c.nom, 'Pièce');
  assert.equal(c.triangles, 2);
  assert.equal(c.normales[2], 32767, 'normale +Z');
});

test('paquet : aller-retour avec la page, corps déjà connus sans données', () => {
  const corps = avecCles(lireObj(`${cubeObj('A', 10)}\n${cubeObj('B', 5, 20, 1)}`, lireMtl('newmtl A\nKd 1 0 0\n')));
  const info = { revision: 7, document: 'doc-1', nom: 'Essai' };
  const complet = encoderPiece(info, corps);
  const tampon = complet.buffer.slice(complet.byteOffset, complet.byteOffset + complet.byteLength);
  const lu = decoderPiece(tampon);
  assert.equal(lu.entete.nom, 'Essai');
  assert.equal(lu.entete.revision, 7);
  assert.deepEqual(lu.entete.boite, { min: [0, 0, 0], max: [25, 10, 10] });
  for (let k = 0; k < corps.length; k++) {
    const d = lu.corps[k].donnees;
    assert.ok(d);
    assert.deepEqual(Array.from(d.positions), Array.from(corps[k].positions));
    assert.deepEqual(Array.from(d.normales), Array.from(corps[k].normales));
    assert.deepEqual(Array.from(d.indices), Array.from(corps[k].indices));
    assert.deepEqual(Array.from(d.aretes), Array.from(corps[k].aretes));
  }
  // Le casque a déjà A : seul B part avec ses données.
  const partiel = encoderPiece(info, corps, new Set([corps[0].cle]));
  const lu2 = decoderPiece(partiel.buffer.slice(partiel.byteOffset, partiel.byteOffset + partiel.byteLength));
  assert.equal(lu2.corps[0].donnees, null);
  assert.ok(lu2.corps[1].donnees);
  assert.ok(partiel.length < complet.length);
});

test('clés : même corps, même clé ; une couleur changée en donne une autre', () => {
  const a = avecCles(lireObj(cubeObj('A', 10), lireMtl('newmtl A\nKd 1 0 0\n')))[0];
  const b = avecCles(lireObj(cubeObj('A', 10), lireMtl('newmtl A\nKd 1 0 0\n')))[0];
  const c = avecCles(lireObj(cubeObj('A', 10), lireMtl('newmtl A\nKd 0 1 0\n')))[0];
  assert.equal(a.cle, b.cle);
  assert.notEqual(a.cle, c.cle);
});

test('pièce trop lourde : les plus petits corps restent de côté, l’ordre est gardé', () => {
  const corps = (nom: string, taille: number, triangles: number) => ({ nom, triangles, min: [0, 0, 0] as [number, number, number], max: [taille, 0, 0] as [number, number, number] });
  const machine = [corps('vis 1', 5, 400), corps('bâti', 1800, 500), corps('carter', 600, 300), corps('vis 2', 5, 400), corps('moteur', 300, 600)];
  // Tout tient : rien ne change.
  assert.equal(allegerCorps(machine, 5000).gardes, machine);
  assert.equal(allegerCorps(machine, 0).laisses, 0, 'zéro : pas de limite');
  // 1 500 triangles au plus : le bâti, le carter et le moteur passent (1 400) ; les vis restent.
  const r = allegerCorps(machine, 1500);
  assert.deepEqual(r.gardes.map((c) => c.nom), ['bâti', 'carter', 'moteur']);
  assert.equal(r.laisses, 2);
  assert.equal(r.triangles, 1400);
  // Un corps moyen trop gros est sauté (le moteur), un plus petit qui tient encore passe (une vis).
  assert.deepEqual(allegerCorps(machine, 1250).gardes.map((c) => c.nom), ['vis 1', 'bâti', 'carter']);
  // Le plus grand corps est toujours gardé, même seul au-dessus de la limite.
  assert.deepEqual(allegerCorps(machine, 100).gardes.map((c) => c.nom), ['bâti']);
});

// ---------------------------------------------------------------------------------------------
// Gros fichiers : lecture par morceaux, budget de triangles, simplification

const EXEMPLE = path.join(import.meta.dirname, '..', 'exemple', 'palier.obj');

/** Les mêmes corps : mêmes champs, mêmes tableaux (type et contenu, bit pour bit). */
function memesCorps(a: CorpsMaillage[], b: CorpsMaillage[]): void {
  assert.equal(a.length, b.length);
  const octets = (t: ArrayBufferView) => Buffer.from(t.buffer, t.byteOffset, t.byteLength);
  for (let k = 0; k < a.length; k++) {
    for (const champ of ['nom', 'couleur', 'opacite', 'triangles', 'min', 'max'] as const) assert.deepEqual(a[k][champ], b[k][champ], `${a[k].nom} : ${champ}`);
    for (const champ of ['positions', 'normales', 'indices', 'aretes', 'soudes'] as const) {
      const [x, y] = [a[k][champ], b[k][champ]];
      assert.ok(x && y, `${a[k].nom} : ${champ}`);
      assert.equal(x.constructor, y.constructor, `${a[k].nom} : type de ${champ}`);
      assert.ok(octets(x).equals(octets(y)), `${a[k].nom} : ${champ}`);
    }
  }
}

/** Écrit un texte dans un fichier de passage (hors du projet), le temps d'un essai. */
async function avecFichier<T>(texte: string, essai: (fichier: string) => Promise<T>): Promise<T> {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'nodecad-vr-essai-'));
  const fichier = path.join(dossier, 'essai.obj');
  try {
    fs.writeFileSync(fichier, texte);
    return await essai(fichier);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true });
  }
}

test('lecture en flux : le même résultat que lireObj, bit pour bit (exemple/palier.obj)', async () => {
  const materiaux = lireMtl(fs.readFileSync(EXEMPLE.replace(/\.obj$/, '.mtl'), 'utf8'));
  const attendu = lireObj(fs.readFileSync(EXEMPLE, 'utf8'), materiaux);
  assert.ok(attendu.length >= 2 && attendu[0].triangles > 1000);
  memesCorps(await lireObjFichier(EXEMPLE, materiaux), attendu);
  // Par tout petits morceaux : les lignes coupées en deux se recollent.
  memesCorps(await lireObjFichier(EXEMPLE, materiaux, 5, 1021), attendu);
  // Un autre angle d'arêtes passe aussi.
  memesCorps(await lireObjFichier(EXEMPLE, materiaux, 30, 65536), lireObj(fs.readFileSync(EXEMPLE, 'utf8'), materiaux, 30));
});

test('lecture en flux : accents coupés en deux, fins de ligne Windows, écritures rares', async () => {
  // Noms accentués (plusieurs octets par lettre), « \r\n », index négatifs, polygone, coin sans
  // normale, coin hors du fichier, dernière ligne sans retour à la ligne.
  const texte = [
    '# essai', 'mtllib essai.mtl', 'o Pièce à œil ø12 — été', 'usemtl Acier trempé', 'v 0 0 0', 'v 10 0 0', 'v 10 10 0', 'v 0 10 0', 'v\t5 5 8.5e0',
    'vn 0 0 1', 'vn 0 -0.6 0.8', 'vt 0 0', 'f 1//1 2//1 3//1 4//1', 'f -5//2 -4//2 -1//2', 'f 2/1/2 3/1 5', 'f 3 4 5 99', 'f 4//1 1//0 5//2',
    'o ', 'v 20 0 0', 'v 30 0 0', 'v 30 10 0', 'f 6 7 8', 'o Vide', 'o Dernier corps', 'usemtl Laiton', 'f 6//1 8//1 7//1',
  ].join('\r\n');
  const materiaux = lireMtl('newmtl Acier trempé\nKd 0.5 0.5 0.6\nnewmtl Laiton\nKd 0.8 0.7 0.3\nd 0.5\n');
  const attendu = lireObj(texte, materiaux);
  assert.deepEqual(attendu.map((c) => c.nom), ['Pièce à œil ø12 — été', 'Corps 2', 'Dernier corps']);
  assert.deepEqual(attendu.map((c) => c.triangles), [6, 1, 1]);
  assert.deepEqual(attendu[0].couleur, [0.5, 0.5, 0.6]);
  assert.equal(attendu[2].opacite, 0.5);
  await avecFichier(texte, async (fichier) => {
    // De 1 à 9 octets à la fois : chaque lettre accentuée est coupée au moins une fois.
    for (const morceau of [1, 2, 3, 5, 7, 9, 4096]) memesCorps(await lireObjFichier(fichier, materiaux, 5, morceau), attendu);
  });
});

test('budget de triangles : un plafond par corps, selon sa taille', () => {
  const corps = (nom: string, taille: number, triangles: number) => ({ nom, triangles, min: [0, 0, 0] as [number, number, number], max: [taille, 0, 0] as [number, number, number] });
  const maquette = [corps('fuselage', 12000, 12000), corps('joint fin', 1000, 1_700_000), corps('trappe', 1000, 150_000), corps('disque', 400, 98_000), corps('vis', 20, 2000), corps('rondelle', 10, 120)];
  const total = maquette.reduce((s, c) => s + c.triangles, 0);
  // Tout tient, ou pas de limite : chacun garde ses triangles.
  assert.deepEqual(repartirBudget(maquette, total), maquette.map((c) => c.triangles));
  assert.deepEqual(repartirBudget(maquette, 0), maquette.map((c) => c.triangles));
  // 30 000 triangles : le budget est tenu, et presque tout dépensé.
  const p = repartirBudget(maquette, 30_000);
  const somme = p.reduce((s, x) => s + x, 0);
  assert.ok(somme <= 30_000 && somme > 29_900, `somme ${somme}`);
  p.forEach((x, k) => assert.ok(x <= maquette[k].triangles));
  // Le fuselage, grand et peu maillé, n'est pas touché ; la rondelle non plus (sous le plancher).
  assert.equal(p[0], 12000);
  assert.equal(p[5], 120);
  // Le joint et la trappe ont la même taille : le même plafond, quel que soit leur maillage.
  assert.equal(p[1], p[2]);
  assert.ok(p[1] < 150_000 && p[1] > 300);
  // Le plafond suit la taille : le disque (400 mm) a 0,4 fois celui de la trappe (1 000 mm).
  assert.ok(Math.abs(p[3] / p[2] - 0.4) < 0.01, `disque ${p[3]}, trappe ${p[2]}`);
  // La vis est petite : elle tombe au plancher de 300 triangles, pas en dessous.
  assert.equal(p[4], 300);
  // Un plancher choisi.
  assert.equal(repartirBudget(maquette, 30_000, 1000)[4], 1000);
  // Budget trop petit pour les planchers seuls : chacun au plancher (ou à ses triangles), le total dépasse.
  assert.deepEqual(repartirBudget(maquette, 1000), [300, 300, 300, 300, 300, 120]);
});

/** Un cylindre plein, finement maillé comme l'écrit NØDE CAD : flanc lisse, deux bouts plats. */
function cylindreObj(anneaux: number, tour: number, rayon: number, hauteur: number): string {
  const l: string[] = ['o Cylindre'];
  for (let i = 0; i <= anneaux; i++) {
    for (let j = 0; j < tour; j++) {
      const a = (2 * Math.PI * j) / tour;
      l.push(`v ${rayon * Math.cos(a)} ${rayon * Math.sin(a)} ${(hauteur * i) / anneaux}`);
    }
  }
  l.push('v 0 0 0', `v 0 0 ${hauteur}`);
  for (let j = 0; j < tour; j++) l.push(`vn ${Math.cos((2 * Math.PI * j) / tour)} ${Math.sin((2 * Math.PI * j) / tour)} 0`);
  l.push('vn 0 0 -1', 'vn 0 0 1');
  const flanc = (i: number, j: number) => `${i * tour + (j % tour) + 1}//${(j % tour) + 1}`;
  for (let i = 0; i < anneaux; i++) {
    for (let j = 0; j < tour; j++) l.push(`f ${flanc(i, j)} ${flanc(i, j + 1)} ${flanc(i + 1, j)}`, `f ${flanc(i, j + 1)} ${flanc(i + 1, j + 1)} ${flanc(i + 1, j)}`);
  }
  const [bas, haut] = [(anneaux + 1) * tour + 1, (anneaux + 1) * tour + 2];
  for (let j = 0; j < tour; j++) {
    l.push(`f ${bas}//${tour + 1} ${((j + 1) % tour) + 1}//${tour + 1} ${j + 1}//${tour + 1}`);
    l.push(`f ${haut}//${tour + 2} ${anneaux * tour + j + 1}//${tour + 2} ${anneaux * tour + ((j + 1) % tour) + 1}//${tour + 2}`);
  }
  return l.join('\n');
}

/** Un tore lisse et fermé : un joint fin de rayon `r` qui fait le tour d'un cercle de rayon `R`. */
function toreObj(tour: number, section: number, R: number, r: number): string {
  const l: string[] = ['o Joint'];
  for (let i = 0; i < tour; i++) {
    for (let j = 0; j < section; j++) {
      const [a, b] = [(2 * Math.PI * i) / tour, (2 * Math.PI * j) / section];
      l.push(`v ${(R + r * Math.cos(b)) * Math.cos(a)} ${(R + r * Math.cos(b)) * Math.sin(a)} ${r * Math.sin(b)}`);
      l.push(`vn ${Math.cos(b) * Math.cos(a)} ${Math.cos(b) * Math.sin(a)} ${Math.sin(b)}`);
    }
  }
  const s = (i: number, j: number) => `${(i % tour) * section + (j % section) + 1}//${(i % tour) * section + (j % section) + 1}`;
  for (let i = 0; i < tour; i++) {
    for (let j = 0; j < section; j++) l.push(`f ${s(i, j)} ${s(i + 1, j)} ${s(i, j + 1)}`, `f ${s(i, j + 1)} ${s(i + 1, j)} ${s(i + 1, j + 1)}`);
  }
  return l.join('\n');
}

/** Un corps simplifié reste un maillage juste : compte, type des indices, boîte, sommets tous utiles. */
function maillageJuste(c: CorpsMaillage): void {
  const sommets = c.positions.length / 3;
  assert.equal(c.indices.length, 3 * c.triangles);
  assert.equal(c.normales.length, 3 * sommets);
  assert.equal(c.soudes?.length, sommets);
  assert.equal(c.indices instanceof Uint16Array, sommets <= 65535, 'Uint16Array jusqu’à 65 535 sommets, Uint32Array au-delà');
  const vus = new Uint8Array(sommets);
  for (const i of c.indices) {
    assert.ok(i < sommets);
    vus[i] = 1;
  }
  assert.ok(vus.every((v) => v === 1), 'aucun sommet inutile');
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let q = 0; q < c.positions.length; q++) {
    min[q % 3] = Math.min(min[q % 3], c.positions[q]);
    max[q % 3] = Math.max(max[q % 3], c.positions[q]);
  }
  assert.deepEqual(c.min, min);
  assert.deepEqual(c.max, max);
  // Les normales restent unitaires (entiers sur 32767).
  for (let q = 0; q < c.normales.length; q += 3) assert.ok(Math.abs(Math.hypot(c.normales[q], c.normales[q + 1], c.normales[q + 2]) / 32767 - 1) < 1e-3);
}

/** Le plus grand recul de la boîte d'un corps simplifié, en part de la diagonale d'origine. */
function reculBoite(avant: CorpsMaillage, apres: CorpsMaillage): number {
  const diagonale = Math.hypot(avant.max[0] - avant.min[0], avant.max[1] - avant.min[1], avant.max[2] - avant.min[2]);
  let recul = 0;
  for (let a = 0; a < 3; a++) {
    assert.ok(apres.min[a] >= avant.min[a] && apres.max[a] <= avant.max[a], 'la boîte ne grandit pas');
    recul = Math.max(recul, apres.min[a] - avant.min[a], avant.max[a] - apres.max[a]);
  }
  return recul / diagonale;
}

const longueurAretes = (c: CorpsMaillage) => {
  let l = 0;
  for (let q = 0; q < c.aretes.length; q += 6) l += Math.hypot(c.aretes[q] - c.aretes[q + 3], c.aretes[q + 1] - c.aretes[q + 4], c.aretes[q + 2] - c.aretes[q + 5]);
  return l;
};

test('simplification : un cylindre finement maillé garde sa forme et ses deux arêtes rondes', async () => {
  const [cylindre] = lireObj(cylindreObj(80, 240, 50, 200));
  assert.equal(cylindre.triangles, 80 * 240 * 2 + 2 * 240);
  assert.equal(cylindre.aretes.length / 6, 2 * 240, 'les deux cercles des bouts');
  const simple = await simplifierCorps(cylindre, 1500);
  assert.ok(Math.abs(simple.triangles - 1500) <= 150, `${simple.triangles} triangles pour 1 500 visés`);
  maillageJuste(simple);
  assert.ok(simple.indices instanceof Uint16Array);
  assert.ok(reculBoite(cylindre, simple) < 0.01, 'boîte presque inchangée');
  assert.deepEqual([simple.min[2], simple.max[2]], [0, 200]);
  // Les arêtes vives sont cherchées de nouveau : il en reste, toutes sur les deux cercles des bouts.
  const segments = simple.aretes.length / 6;
  assert.ok(segments >= 16 && segments < 2 * 240, `${segments} segments d'arêtes`);
  for (let q = 0; q < simple.aretes.length; q += 3) {
    const [x, y, z] = simple.aretes.subarray(q, q + 3);
    assert.ok(z === 0 || z === 200, 'une arête hors des bouts');
    assert.ok(Math.abs(Math.hypot(x, y) - 50) < 1e-3, 'une arête hors du cercle');
  }
  // Deux cercles entiers, à peine raccourcis par leurs côtés plus longs.
  const tour = 2 * 2 * Math.PI * 50;
  assert.ok(longueurAretes(simple) > 0.97 * tour && longueurAretes(simple) <= tour * 1.0001, `${longueurAretes(simple)} mm d'arêtes pour ${tour}`);
  // Le corps d'origine n'a pas bougé, et le reste du corps est repris tel quel.
  assert.equal(cylindre.triangles, 80 * 240 * 2 + 2 * 240);
  assert.equal(simple.nom, 'Cylindre');
});

test('simplification : un joint fin reste visible sur tout son tour', async () => {
  // Un tube de 4 mm qui fait un tour de 1 m de diamètre : 96 000 triangles.
  const [joint] = lireObj(toreObj(2000, 24, 500, 2));
  assert.equal(joint.triangles, 96_000);
  assert.equal(joint.aretes.length, 0, 'surface lisse et fermée : pas d’arête');
  const simple = await simplifierCorps(joint, 2000);
  assert.ok(Math.abs(simple.triangles - 2000) <= 200, `${simple.triangles} triangles pour 2 000 visés`);
  maillageJuste(simple);
  assert.ok(reculBoite(joint, simple) < 0.01, 'le joint fait toujours tout le tour');
  assert.ok(simple.max[2] - simple.min[2] > 3, 'le tube garde son épaisseur');
  assert.equal(simple.aretes.length, 0, 'toujours lisse et fermé');
  // Chaque quart du tour a encore des triangles.
  const quarts = [0, 0, 0, 0];
  for (let q = 0; q < simple.positions.length; q += 3) quarts[(simple.positions[q] >= 0 ? 0 : 1) + (simple.positions[q + 1] >= 0 ? 0 : 2)]++;
  assert.ok(quarts.every((n) => n > 100), `sommets par quart : ${quarts}`);
});

test('simplification : corps déjà léger, corps sans sommets soudés, facettes, gros corps', async () => {
  const [cylindre] = lireObj(cylindreObj(40, 120, 50, 200));
  // Sous la cible : le même objet, rien n'est refait.
  assert.equal(await simplifierCorps(cylindre, cylindre.triangles), cylindre);
  assert.equal(await simplifierCorps(cylindre, 1e9), cylindre);
  // Sans le tableau des sommets soudés (corps venu d'ailleurs) : retrouvés par leur position, mêmes arêtes.
  const avec = await simplifierCorps(cylindre, 800);
  const sans = await simplifierCorps({ ...cylindre, soudes: undefined }, 800);
  assert.equal(sans.triangles, avec.triangles);
  assert.deepEqual(Array.from(sans.aretes), Array.from(avec.aretes));
  maillageJuste(sans);
  // Des facettes sans normales (chaque coin a son sommet) : le second essai, qui passe les arêtes, y arrive.
  const sansNormales = cylindreObj(40, 120, 50, 200).split('\n').filter((ligne) => !ligne.startsWith('vn ')).map((ligne) => ligne.replace(/\/\/\d+/g, '')).join('\n');
  const [facettes] = lireObj(sansNormales);
  assert.equal(facettes.positions.length / 3, 3 * facettes.triangles);
  const lisse = await simplifierCorps(facettes, 800);
  assert.ok(lisse.triangles <= 880, `${lisse.triangles} triangles pour 800 visés`);
  maillageJuste(lisse);
  assert.ok(reculBoite(facettes, lisse) < 0.02);
  // Plus de 65 535 sommets après simplification : les indices restent sur 32 bits.
  const [gros] = lireObj(toreObj(700, 120, 500, 100));
  assert.ok(gros.indices instanceof Uint32Array);
  const encoreGros = await simplifierCorps(gros, 150_000);
  assert.ok(Math.abs(encoreGros.triangles - 150_000) <= 15_000);
  assert.ok(encoreGros.positions.length / 3 > 65535 && encoreGros.indices instanceof Uint32Array);
  maillageJuste(encoreGros);
});

test('paquet : un corps simplifié part entier, sans son tableau de sommets soudés', async () => {
  const [cylindre] = lireObj(cylindreObj(40, 120, 50, 200), lireMtl('newmtl x\nKd 1 0 0\n'));
  const [simple] = avecCles([await simplifierCorps(cylindre, 600)]);
  assert.ok(simple.soudes, 'le tableau reste dans le pont');
  const paquet = encoderPiece({ revision: null, document: null, nom: 'Essai', allegee: { laisses: 0, triangles: cylindre.triangles, simplifies: 1, envoyes: simple.triangles } }, [simple]);
  const lu = decoderPiece(paquet.buffer.slice(paquet.byteOffset, paquet.byteOffset + paquet.byteLength));
  assert.deepEqual(lu.entete.allegee, { laisses: 0, triangles: cylindre.triangles, simplifies: 1, envoyes: simple.triangles });
  assert.ok(!JSON.stringify(lu.entete).includes('soudes'));
  assert.equal(lu.corps[0].triangles, simple.triangles);
  const d = lu.corps[0].donnees;
  assert.ok(d);
  assert.deepEqual(Array.from(d.positions), Array.from(simple.positions));
  assert.deepEqual(Array.from(d.normales), Array.from(simple.normales));
  assert.deepEqual(Array.from(d.indices), Array.from(simple.indices));
  assert.deepEqual(Array.from(d.aretes), Array.from(simple.aretes));
  // Les quatre tableaux font tout le paquet : rien d'autre ne part.
  const donnees = simple.positions.byteLength + simple.normales.byteLength + simple.indices.byteLength + simple.aretes.byteLength;
  assert.ok(paquet.length - donnees < 1024, `${paquet.length - donnees} octets en plus des tableaux`);
});
