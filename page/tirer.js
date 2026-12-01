// L'outil Tirer : on prend une face plane de la pièce et on la tire ou on la pousse.
//
// Le rayon se pose sur une face : elle s'allume. On pince et on bouge la main le long de la
// face : un volume fantôme montre ce qui sera ajouté (ou enlevé), une étiquette donne la cote,
// par pas ronds. On lâche : NØDE CAD fait le travail (solid.press_pull, la fonction « Appuyer /
// Tirer » de son ruban), la pièce reconstruite revient dans le casque, et « Annuler » défait.
//
// La face est retrouvée dans le maillage : les triangles voisins qui partagent leurs sommets
// (le pont soude les sommets par position et par normale, donc une face plane tient ensemble
// et s'arrête à ses arêtes vives). Les faces courbes ne se tirent pas d'ici.

import * as THREE from 'three';
import { etiquette } from './mesure.js';

const CARMIN = 0xef4a68;
const PAS = [0.1, 0.5, 1, 5, 10, 50, 100];
const chiffres = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** Pour chaque sommet d'une géométrie, les triangles qui l'utilisent (calculé une fois par corps). */
function voisinage(g) {
  if (g.userData.voisinage) return g.userData.voisinage;
  const index = g.index.array;
  const sommets = g.attributes.position.count;
  const debut = new Uint32Array(sommets + 1);
  for (let i = 0; i < index.length; i++) debut[index[i] + 1]++;
  for (let s = 0; s < sommets; s++) debut[s + 1] += debut[s];
  const liste = new Uint32Array(index.length);
  const place = debut.slice(0, sommets);
  for (let i = 0; i < index.length; i++) liste[place[index[i]]++] = Math.floor(i / 3);
  g.userData.voisinage = { debut, liste };
  return g.userData.voisinage;
}

/**
 * La face plane d'un corps qui contient le triangle `depart` : ses triangles, sa normale, un
 * point dedans, son contour. Ou null si la face est courbe.
 */
export function facePlane(g, depart) {
  const index = g.index.array;
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  if (depart < 0 || depart * 3 + 2 >= index.length) return null;
  const a = new THREE.Vector3().fromBufferAttribute(pos, index[depart * 3]);
  const b = new THREE.Vector3().fromBufferAttribute(pos, index[depart * 3 + 1]);
  const c = new THREE.Vector3().fromBufferAttribute(pos, index[depart * 3 + 2]);
  const normale = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  if (normale.lengthSq() < 0.5) return null;
  // La normale des sommets dit vers où est la matière ; le triangle peut être enroulé à l'envers.
  const ns = new THREE.Vector3();
  if (ns.fromBufferAttribute(nor, index[depart * 3]).dot(normale) < 0) normale.negate();
  // Sur une face plane, les trois sommets ont la normale du triangle ; sur une surface lissée
  // (cylindre, congé), non : celle-là ne se tire pas d'ici.
  for (let k = 0; k < 3; k++) {
    if (ns.fromBufferAttribute(nor, index[depart * 3 + k]).normalize().dot(normale) < 0.999999) return null;
  }
  const { debut, liste } = voisinage(g);
  const vus = new Uint8Array(index.length / 3);
  const pile = [depart];
  vus[depart] = 1;
  const triangles = [];
  const d0 = normale.dot(a);
  const p = new THREE.Vector3();
  const tolerance = 1e-3 + Math.abs(d0) * 1e-6;
  const dansLePlan = (t) => {
    for (let k = 0; k < 3; k++) if (Math.abs(normale.dot(p.fromBufferAttribute(pos, index[t * 3 + k])) - d0) > tolerance) return false;
    return true;
  };
  while (pile.length) {
    const t = pile.pop();
    triangles.push(t);
    if (triangles.length > 60000) return null;
    for (let k = 0; k < 3; k++) {
      const s = index[t * 3 + k];
      for (let j = debut[s]; j < debut[s + 1]; j++) {
        const v = liste[j];
        if (vus[v]) continue;
        vus[v] = 1;
        // Un voisin qui sort du plan (un congé qui part de la face) ne fait pas partie de la face.
        if (dansLePlan(v)) pile.push(v);
      }
    }
  }
  // Le contour : les côtés qu'un seul triangle de la face utilise.
  const cotes = new Map();
  const sommets = g.attributes.position.count;
  for (const t of triangles) {
    for (let k = 0; k < 3; k++) {
      const i = index[t * 3 + k];
      const j = index[t * 3 + ((k + 1) % 3)];
      const cle = i < j ? i * sommets + j : j * sommets + i;
      cotes.set(cle, cotes.has(cle) ? null : [i, j]);
    }
  }
  const contour = [...cotes.values()].filter(Boolean);
  const milieu = a.clone().add(b).add(c).divideScalar(3);
  return { triangles, normale, milieu, contour };
}

/** Le pas des cotes pour une échelle donnée (mètres de la scène par millimètre de la pièce). */
export function pasPour(echelle) {
  // Un pas doit faire au moins 1,5 mm de course de la main.
  return PAS.find((p) => p * echelle >= 0.0015) ?? PAS.at(-1);
}

export class Tirer {
  /**
   * @param {object} o
   * @param {(nom: string) => ({maillage: THREE.Mesh} | null)} o.corps un corps par son nom
   * @param {(message: object) => void} o.envoyer envoie un message au pont
   * @param {() => {toc: (force: number) => void} | null} [o.son]
   * @param {(etat: object) => void} [o.surEtat] ce qui se passe (pour la bulle d'aide)
   */
  constructor({ corps, envoyer, son, surEtat }) {
    this.corps = corps;
    this.envoyer = envoyer;
    this.son = son ?? (() => null);
    this.surEtat = surEtat ?? (() => {});
    /** Le pas choisi au menu (mm) ; null : choisi d'après la taille affichée. */
    this.pasChoisi = null;
    this.survol = null; // { cle, corps, face }
    this.prise = null;
    this.enAttente = null; // la demande partie chez NØDE CAD, tant que la pièce n'est pas revenue
    this.prochainId = 1;
    const voile = (opacite) =>
      new THREE.MeshBasicMaterial({
        color: CARMIN,
        transparent: true,
        opacity: opacite,
        depthWrite: false,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
    this.matSurvol = voile(0.3);
    this.matVolume = voile(0.42);
    this.dessus = new THREE.Mesh(new THREE.BufferGeometry(), this.matSurvol);
    this.dessus.name = 'face visée';
    this.murs = new THREE.Mesh(new THREE.BufferGeometry(), this.matVolume);
    this.murs.name = 'volume tiré';
    this.murs.matrixAutoUpdate = false;
    for (const m of [this.dessus, this.murs]) {
      m.visible = false;
      m.renderOrder = 6;
      m.frustumCulled = false;
      m.raycast = () => {};
    }
    this.texte = etiquette();
    this.texte.visible = false;
    this.v = [0, 1, 2].map(() => new THREE.Vector3());
    this.m4 = new THREE.Matrix4();
  }

  /** À ajouter à la scène : l'étiquette de la cote (le reste s'accroche au corps visé). */
  get objets() {
    return [this.texte];
  }

  /** Le pas des cotes en ce moment (mm). */
  pas(echelle) {
    return this.pasChoisi ?? pasPour(echelle);
  }

  /** Bouton « Pas » du menu : auto, 0,5, 1, 5, 10 mm, puis auto. */
  changerPas() {
    const choix = [null, 0.5, 1, 5, 10];
    this.pasChoisi = choix[(choix.indexOf(this.pasChoisi) + 1) % choix.length];
  }

  /** Le rayon est sur une face (ce que rend Mesure.viser sans accroche), ou sur rien. */
  survoler(vise) {
    if (this.prise || this.enAttente) return;
    if (!vise) {
      this.montrerFace(null);
      return;
    }
    const cle = `${vise.info.corps}:${vise.info.triangle}`;
    if (this.survol && (this.survol.cle === cle || (this.survol.corps === vise.info.corps && this.survol.triangles?.has(vise.info.triangle)))) return;
    const e = this.corps(vise.info.corps);
    const face = e ? facePlane(e.maillage.geometry, vise.info.triangle) : null;
    this.survol = { cle, corps: vise.info.corps, face, triangles: face ? new Set(face.triangles) : null };
    this.montrerFace(face ? e : null, face);
    this.surEtat({ courbe: !face });
  }

  /** Dessine la face visée sur son corps (ou rien). */
  montrerFace(e, face) {
    if (!e || !face) {
      this.dessus.visible = false;
      this.dessus.removeFromParent();
      if (!e) this.survol = null;
      return;
    }
    const g = e.maillage.geometry;
    const index = g.index.array;
    const pos = g.attributes.position;
    const points = new Float32Array(face.triangles.length * 9);
    face.triangles.forEach((t, k) => {
      for (let c = 0; c < 3; c++) {
        const s = index[t * 3 + c];
        points[k * 9 + c * 3] = pos.getX(s);
        points[k * 9 + c * 3 + 1] = pos.getY(s);
        points[k * 9 + c * 3 + 2] = pos.getZ(s);
      }
    });
    this.dessus.geometry.dispose();
    this.dessus.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(points, 3));
    this.dessus.material = this.matSurvol;
    this.dessus.position.set(0, 0, 0);
    this.dessus.visible = true;
    e.maillage.add(this.dessus);
  }

  /** La main pince une face plane : on commence à la tirer. Renvoie vrai si c'est parti. */
  commencer(vise, main) {
    if (this.prise || this.enAttente) return false;
    this.survoler(vise);
    const face = this.survol?.face;
    const e = this.corps(vise.info.corps);
    if (!face || !e) {
      this.son()?.toc(0.2);
      return false;
    }
    const g = e.maillage.geometry;
    const pos = g.attributes.position;
    // Les murs du volume : un rectangle par côté du contour, de hauteur 1 le long de la normale.
    const points = new Float32Array(face.contour.length * 18);
    const a = this.v[0];
    const b = this.v[1];
    const n = face.normale;
    face.contour.forEach(([i, j], k) => {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, j);
      const q = [a.x, a.y, a.z, b.x, b.y, b.z, b.x + n.x, b.y + n.y, b.z + n.z, a.x, a.y, a.z, b.x + n.x, b.y + n.y, b.z + n.z, a.x + n.x, a.y + n.y, a.z + n.z];
      points.set(q, k * 18);
    });
    this.murs.geometry.dispose();
    this.murs.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(points, 3));
    e.maillage.add(this.murs);
    e.maillage.updateWorldMatrix(true, false);
    const echelle = e.maillage.matrixWorld.getMaxScaleOnAxis();
    this.prise = {
      e,
      face,
      corps: vise.info.corps,
      point: vise.info.local.clone(),
      main0: main.clone(),
      normaleMonde: face.normale.clone().transformDirection(e.maillage.matrixWorld),
      echelle,
      // De loin, la main fait plus de chemin : la face suit un peu plus vite.
      gain: THREE.MathUtils.clamp(main.distanceTo(vise.point) / 0.35, 1, 4),
      distance: 0,
      debut: performance.now(),
    };
    this.dessus.material = this.matVolume;
    this.regler(0);
    return true;
  }

  /** La main a bougé : la face suit le long de sa normale, par pas ronds. */
  suivre(main) {
    const p = this.prise;
    if (!p) return;
    // Les doigts finissent de se fermer juste après le pincement : la cote part de zéro une fois
    // la main posée (120 ms), pas du petit saut du geste.
    if (performance.now() - p.debut < 120) {
      p.main0.copy(main);
      return;
    }
    const course = this.v[0].copy(main).sub(p.main0).dot(p.normaleMonde) * p.gain;
    const pas = this.pas(p.echelle);
    const distance = Math.round(course / p.echelle / pas) * pas;
    if (distance !== p.distance) {
      this.son()?.toc(0.12);
      this.regler(distance);
    }
  }

  /** Met le volume fantôme et l'étiquette à la cote `distance` (mm). */
  regler(distance) {
    const p = this.prise;
    p.distance = distance;
    const n = p.face.normale;
    this.dessus.position.copy(n).multiplyScalar(distance);
    // Les murs s'étirent le long de la normale, à partir du plan de la face.
    const d = distance;
    const m = this.murs.matrix.identity();
    const e = m.elements;
    const k = d - 1;
    e[0] += k * n.x * n.x;
    e[1] += k * n.y * n.x;
    e[2] += k * n.z * n.x;
    e[4] += k * n.x * n.y;
    e[5] += k * n.y * n.y;
    e[6] += k * n.z * n.y;
    e[8] += k * n.x * n.z;
    e[9] += k * n.y * n.z;
    e[10] += k * n.z * n.z;
    const d0 = n.dot(p.face.milieu);
    e[12] = -k * d0 * n.x;
    e[13] = -k * d0 * n.y;
    e[14] = -k * d0 * n.z;
    this.murs.visible = distance !== 0;
    this.murs.matrixWorldNeedsUpdate = true;
    this.texte.visible = true;
    const signe = distance > 0 ? '+' : distance < 0 ? '−' : '';
    this.texte.montrer(`${signe}${chiffres.format(Math.abs(distance))} mm`, distance > 0 ? 'ajoute de la matière' : distance < 0 ? 'enlève de la matière' : 'tirez ou poussez');
    this.placerTexte();
  }

  placerTexte() {
    const p = this.prise ?? this.enAttente;
    if (!p) return;
    p.e.maillage.updateWorldMatrix(true, false);
    this.texte.position.copy(p.face.milieu).addScaledVector(p.face.normale, p.distance).applyMatrix4(p.e.maillage.matrixWorld);
    this.texte.position.y += 0.04;
  }

  /** La main lâche : la cote part chez NØDE CAD (si elle n'est pas nulle). */
  finir() {
    const p = this.prise;
    if (!p) return;
    this.prise = null;
    if (p.distance === 0) {
      this.cacher();
      return;
    }
    const id = this.prochainId++;
    this.enAttente = { ...p, id, depuis: performance.now() };
    this.envoyer({ type: 'tirer', id, point: p.point.toArray().map((v) => Math.round(v * 1e4) / 1e4), distance: p.distance });
    this.texte.montrer(this.texte.cle.split('|')[0], 'NØDE CAD reconstruit…');
    this.surEtat({ envoye: p.distance });
  }

  /** La prise est abandonnée (main perdue, sortie du casque). */
  annuler() {
    this.prise = null;
    this.enAttente = null;
    this.cacher();
  }

  cacher() {
    this.dessus.visible = false;
    this.murs.visible = false;
    this.dessus.removeFromParent();
    this.murs.removeFromParent();
    this.texte.visible = false;
    this.survol = null;
  }

  /** La réponse du pont : refus de NØDE CAD (la réussite, c'est la pièce qui revient). */
  recevoirResultat(message) {
    if (!this.enAttente || this.enAttente.id !== message.id) return;
    if (message.ok === false) {
      this.enAttente = null;
      this.cacher();
      this.surEtat({ erreur: message.erreur ?? 'refusé' });
    }
  }

  /** Une pièce est arrivée : si on attendait NØDE CAD, c'est fait. */
  surPiece() {
    this.survol = null;
    if (!this.enAttente) return;
    const distance = this.enAttente.distance;
    this.enAttente = null;
    this.cacher();
    this.surEtat({ fait: distance });
  }

  /** À chaque image : l'étiquette suit la pièce ; une demande sans réponse finit par s'effacer. */
  mettreAJour() {
    if (this.prise || this.enAttente) this.placerTexte();
    if (this.enAttente && performance.now() - this.enAttente.depuis > 20000) {
      this.enAttente = null;
      this.cacher();
      this.surEtat({ erreur: 'NØDE CAD ne répond pas' });
    }
  }
}
