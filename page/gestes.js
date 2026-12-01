// Les fonctions de NØDE CAD faites à la main, directement sur la pièce.
//
// - Congé et chanfrein : le rayon se pose sur une arête, elle s'allume. On pince et on écarte la
//   main : la cote grandit, un trait épais montre la matière touchée. On lâche : NØDE CAD arrondit
//   ou casse l'arête (solid.fillet, solid.chamfer).
// - Percer : le rayon se pose sur une face, un cercle montre le trou. On pince (même diamètre que
//   la dernière fois) ou on pince et on écarte la main (le diamètre grandit). On lâche : NØDE CAD
//   perce (solid.hole), débouchant ou borgne.
// - Esquisser : on pince sur une face plane et on glisse : un rectangle ou un cercle se dessine,
//   par pas ronds. Puis on pince la forme et on la tire (matière ajoutée) ou on la pousse (matière
//   enlevée). À côté de la pièce, sur le plan de sa base, la forme tirée fait un corps neuf.
//   NØDE CAD crée une esquisse et une extrusion (sketch.create, solid.extrude).
//
// Chaque geste finit en étapes ordinaires de l'historique de NØDE CAD : elles se règlent ensuite
// au curseur (outil Paramètres), se voient dans l'arbre, et « Annuler » défait le geste entier.
//
// Ces outils se branchent tous de la même façon dans page/saisie.js : viser, survoler, commencer,
// suivre, finir, annuler.

import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { etiquette } from './mesure.js';
import { facePlane, pasPour } from './tirer.js';

const CARMIN = 0xef4a68;
const Z = new THREE.Vector3(0, 0, 1);
/** Les 12 premiers millimètres de la main ne règlent rien : c'est ce qu'elle bouge en pinçant. */
const COURSE_MORTE = 0.012;
/** De loin (au rayon), la cote suit la main un peu plus vite, mais pas plus de 1,6 fois. */
const GAIN_MAX = 1.6;
const chiffres = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const arrondi4 = (v) => Math.round(v * 1e4) / 1e4;
const triplet = (p) => [arrondi4(p.x), arrondi4(p.y), arrondi4(p.z)];

/**
 * Le repère d'une esquisse sur un plan de normale `n` : `u` à l'horizontale, `v` vers le haut de
 * la face (Z de NØDE CAD), et u × v = n. Sur une face horizontale, `u` suit le plus long côté de
 * la face (`cote`, un vecteur) s'il est donné, sinon l'axe X.
 */
export function repereFace(n, cote = null) {
  const u = new THREE.Vector3();
  if (Math.abs(n.z) > 0.999) {
    if (cote && cote.lengthSq() > 1e-12) {
      u.copy(cote).addScaledVector(n, -cote.dot(n)).normalize();
      // Toujours dans le même sens : la plus grande composante est positive.
      const k = Math.abs(u.x) >= Math.abs(u.y) ? u.x : u.y;
      if (k < 0) u.negate();
    } else u.set(1, 0, 0);
    // Sur le dessus, v = n × u ; vu du dessous, le repère se retourne tout seul.
  } else u.crossVectors(Z, n).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return { u, v };
}

/** Ramène `p` sur la grille de pas `pas` du plan (u, v), sans le sortir du plan. */
export function accrocher(p, u, v, pas) {
  const a = p.dot(u);
  const b = p.dot(v);
  return p.addScaledVector(u, Math.round(a / pas) * pas - a).addScaledVector(v, Math.round(b / pas) * pas - b);
}

/**
 * La direction des bords d'une face horizontale : celle qui totalise le plus de longueur de
 * contour (un grand côté coupé en petits morceaux compte en entier ; un bord rond ne compte
 * presque pas). À égalité, la plus proche de l'axe X. Renvoie un vecteur, ou null.
 */
export function coteDominant(geometrie, contour) {
  const pos = geometrie.attributes.position;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  // Un casier par degré, de 0° (l'axe X) à 179°.
  const longueurs = new Float64Array(180);
  const sommes = Array.from({ length: 180 }, () => new THREE.Vector3());
  for (const [i, j] of contour) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, j).sub(a);
    const l = Math.hypot(b.x, b.y);
    if (l < 1e-9) continue;
    // Le même sens pour tous : on ramène la direction dans le demi-plan des y positifs.
    if (b.y < 0 || (b.y === 0 && b.x < 0)) b.negate();
    const k = Math.round(THREE.MathUtils.radToDeg(Math.atan2(b.y, b.x))) % 180;
    longueurs[k] += l;
    // (Autour de 0° et 180°, deux morceaux du même bord peuvent pointer en sens contraires.)
    if (sommes[k].dot(b) < 0) sommes[k].sub(b);
    else sommes[k].add(b);
  }
  let meilleur = -1;
  for (let k = 0; k < 180; k++) if (longueurs[k] > (meilleur < 0 ? 0 : longueurs[meilleur] * 1.001)) meilleur = k;
  return meilleur < 0 ? null : sommes[meilleur].clone().setZ(0);
}

/**
 * La chaîne d'arêtes qui passe par le segment `depart` : les segments voisins qui continuent
 * tout droit ou en tournant doucement (une arête ronde, un contour tangent), sans passer un coin.
 * `aretes` : 6 nombres par segment. Renvoie les segments de la chaîne (leur place dans `aretes`)
 * et leurs positions, à tracer.
 */
export function chaineAretes(aretes, depart, voisins = voisinsAretes(aretes)) {
  const cle = (k) => `${Math.round(aretes[k] * 200)},${Math.round(aretes[k + 1] * 200)},${Math.round(aretes[k + 2] * 200)}`;
  const direction = (s, depuis, cible) => {
    const autre = depuis === s ? s + 3 : s;
    return cible.set(aretes[autre] - aretes[depuis], aretes[autre + 1] - aretes[depuis + 1], aretes[autre + 2] - aretes[depuis + 2]).normalize();
  };
  const pris = new Set([depart]);
  const d1 = new THREE.Vector3();
  const d2 = new THREE.Vector3();
  // On avance des deux bouts du segment de départ.
  for (const bout of [depart, depart + 3]) {
    let s = depart;
    let extremite = bout;
    while (pris.size < 4000) {
      // On arrive à `extremite` en venant de l'autre bout de `s`.
      direction(s, extremite === s ? s + 3 : s, d1);
      let suite = null;
      let meilleur = Math.cos(THREE.MathUtils.degToRad(32));
      let nombre = 0;
      for (const k of voisins.get(cle(extremite)) ?? []) {
        const autre = Math.floor(k / 6) * 6;
        if (autre === s) continue;
        nombre++;
        const cos = direction(autre, k, d2).dot(d1);
        if (cos > meilleur) {
          meilleur = cos;
          suite = k;
        }
      }
      // Un coin où plusieurs arêtes se rejoignent arrête la chaîne, sauf si l'une file tout droit.
      if (suite === null || (nombre > 1 && meilleur < 0.985)) break;
      const segment = Math.floor(suite / 6) * 6;
      if (pris.has(segment)) break;
      pris.add(segment);
      s = segment;
      extremite = suite === segment ? segment + 3 : segment;
    }
  }
  const positions = new Float32Array(pris.size * 6);
  let n = 0;
  for (const s of pris) for (let k = 0; k < 6; k++) positions[n++] = aretes[s + k];
  return { segments: pris, positions };
}

/** Pour chaque bout d'arête (à 5 µm près), les bouts de segments qui s'y rejoignent. */
export function voisinsAretes(aretes) {
  const voisins = new Map();
  for (let k = 0; k < aretes.length; k += 3) {
    const cle = `${Math.round(aretes[k] * 200)},${Math.round(aretes[k + 1] * 200)},${Math.round(aretes[k + 2] * 200)}`;
    const liste = voisins.get(cle);
    if (liste) liste.push(k);
    else voisins.set(cle, [k]);
  }
  return voisins;
}

function creerTraits(epaisseur) {
  const traits = new LineSegments2(
    new LineSegmentsGeometry(),
    new LineMaterial({
      color: CARMIN,
      linewidth: epaisseur,
      worldUnits: true,
      depthTest: false,
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
      // Chaque point de l'image n'est peint qu'une fois (gabarit) : un trait épais et translucide
      // ne fonce pas là où deux segments se recouvrent.
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }),
  );
  traits.onAfterRender = (renderer) => renderer.clearStencil();
  traits.renderOrder = 30;
  traits.frustumCulled = false;
  traits.visible = false;
  traits.raycast = () => {};
  /** Remplace les segments (6 nombres chacun, dans le repère du parent). */
  traits.tracer = (positions) => {
    traits.geometry.dispose();
    traits.geometry = new LineSegmentsGeometry();
    traits.geometry.setPositions(positions);
  };
  return traits;
}

const voile = (opacite) =>
  new THREE.MeshBasicMaterial({
    color: CARMIN,
    transparent: true,
    opacity: opacite,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
  });

/** Ce que les trois outils ont en commun : le pas des cotes, l'envoi à NØDE CAD, l'attente. */
class Geste {
  /**
   * @param {object} o
   * @param {(nom: string) => ({maillage: THREE.Mesh, aretes: Float32Array} | null)} o.corps un corps par son nom
   * @param {(message: object) => void} o.envoyer envoie un message au pont
   * @param {() => {toc: (force: number) => void} | null} [o.son]
   * @param {(etat: object) => void} [o.surEtat] ce qui se passe (pour la bulle d'aide)
   * @param {() => number | null} [o.pasChoisi] le pas des cotes choisi au menu (mm), ou null
   */
  constructor({ corps, envoyer, son, surEtat, pasChoisi }) {
    this.corps = corps;
    this.envoyer = envoyer;
    this.son = son ?? (() => null);
    this.surEtat = surEtat ?? (() => {});
    this.pasChoisi = pasChoisi ?? (() => null);
    this.prise = null;
    this.enAttente = null;
    this.prochainId = 1;
    this.texte = etiquette();
    this.texte.visible = false;
    this.v = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
    this.m4 = new THREE.Matrix4();
    this.rayon = new THREE.Ray();
    this.plan = new THREE.Plane();
  }

  /** À ajouter à la scène : l'étiquette de la cote. */
  get objets() {
    return [this.texte];
  }

  pas(echelle) {
    return this.pasChoisi() ?? pasPour(echelle);
  }

  /** La course de la main depuis le pincement (mètres), une fois les doigts posés. */
  course(main) {
    const p = this.prise;
    // Les doigts finissent de se fermer juste après le pincement : on part de zéro 120 ms après.
    if (performance.now() - p.debut < 120) {
      p.main0.copy(main);
      return null;
    }
    return this.v[0].copy(main).sub(p.main0);
  }

  /**
   * La course utile de la main (mètres), ou null si le geste vient de commencer. Une vraie main
   * bouge d'un ou deux centimètres rien qu'en pinçant et en lâchant : ce début ne compte pas.
   */
  courseUtile(main) {
    const course = this.course(main);
    return course ? Math.max(0, course.length() - COURSE_MORTE) * this.prise.gain : null;
  }

  /**
   * La plus grande cote raisonnable sur ce corps (mm) : une part de sa dimension du milieu. Un
   * geste trop ample ne perce pas un trou plus grand que la pièce.
   */
  plafond(e, part) {
    const g = e.maillage.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const t = g.boundingBox.getSize(this.v[1]);
    const [, milieu] = [t.x, t.y, t.z].sort((a, b) => a - b);
    return Math.max(1, milieu * part);
  }

  /** La demande part chez NØDE CAD ; l'aperçu reste jusqu'à ce que la pièce revienne. */
  attendre(message, dit) {
    const id = this.prochainId++;
    this.enAttente = { id, depuis: performance.now(), dit };
    this.envoyer({ type: 'fonction', id, ...message });
    this.texte.montrer(this.texte.cle?.split('|')[0] ?? '', 'NØDE CAD reconstruit…');
  }

  /** La réponse du pont : refusé, l'aperçu s'efface ; fait, il attend la pièce reconstruite. */
  recevoirResultat(message) {
    if (!this.enAttente || this.enAttente.id !== message.id) return;
    if (message.ok === false) this.annuler();
    else {
      this.enAttente.fait = true;
      this.enAttente.depuis = performance.now();
    }
  }

  /**
   * Une pièce est arrivée. Si on attendait NØDE CAD, l'aperçu laisse la place à la vraie matière.
   * Un geste en cours continue, sauf si son corps vient d'être reconstruit (l'IA travaille peut-être
   * en même temps : ses changements ne doivent pas faire lâcher la main).
   */
  surPiece() {
    if (this.enAttente) {
      this.enAttente = null;
      this.cacher();
      return;
    }
    const p = this.prise;
    if (p && !(p.e && p.e.maillage.parent === null)) return;
    this.prise = null;
    this.cacher();
  }

  annuler() {
    this.prise = null;
    this.enAttente = null;
    this.cacher();
  }

  /** À chaque image : une demande sans réponse finit par s'effacer. */
  mettreAJour() {
    const a = this.enAttente;
    if (!a) return;
    const age = performance.now() - a.depuis;
    if (a.fait && age > 5000) this.surPiece();
    else if (!a.fait && age > 20000) {
      this.enAttente = null;
      this.cacher();
      this.surEtat({ erreur: 'NØDE CAD ne répond pas' });
    }
  }
}

// --- Congé et chanfrein -----------------------------------------------------------------------

export class Conge extends Geste {
  constructor(o) {
    super(o);
    /** 'conge' (arrondir) ou 'chanfrein' (casser l'arête). */
    this.sorte = 'conge';
    /** Toute la chaîne d'arêtes tangentes (comme dans NØDE CAD), ou la seule arête prise. */
    this.chaine = true;
    /** L'angle du chanfrein, en degrés (45 : les deux côtés égaux). */
    this.angle = 45;
    this.traits = creerTraits(0.003);
    this.survol = null; // { corps, segment, positions: Set }
  }

  /** Une arête sous le rayon (à 15 mm près dans la pièce où l'on est), ou null. */
  viser(raycaster, main, mesure) {
    if (this.prise || this.enAttente) return null;
    const t = mesure.viser(raycaster, { accroche: false });
    const e = t ? this.corps(t.info.corps) : null;
    const s = e?.aretes;
    if (!s?.length) return null;
    const echelle = e.maillage.matrixWorld.getMaxScaleOnAxis();
    const p = t.info.local;
    let meilleur = 0.015 / echelle;
    let segment = -1;
    const proche = this.v[0];
    const essai = this.v[1];
    for (let i = 0; i < s.length; i += 6) {
      const dx = s[i + 3] - s[i];
      const dy = s[i + 4] - s[i + 1];
      const dz = s[i + 5] - s[i + 2];
      const l2 = dx * dx + dy * dy + dz * dz;
      const k = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - s[i]) * dx + (p.y - s[i + 1]) * dy + (p.z - s[i + 2]) * dz) / l2)) : 0;
      essai.set(s[i] + k * dx, s[i + 1] + k * dy, s[i + 2] + k * dz);
      const d = essai.distanceTo(p);
      if (d < meilleur) {
        meilleur = d;
        segment = i;
        proche.copy(essai);
      }
    }
    if (segment < 0) return null;
    return { genre: 'geste', outil: this, point: e.maillage.localToWorld(proche.clone()), distance: t.distance, corps: t.info.corps, segment };
  }

  /** L'arête visée s'allume, avec toute sa chaîne. */
  survoler(vise) {
    if (this.prise || this.enAttente) return;
    if (!vise) {
      if (this.survol) this.cacher();
      return;
    }
    if (this.survol && this.survol.corps === vise.corps && this.survol.segments.has(vise.segment)) return;
    const e = this.corps(vise.corps);
    if (!e) return;
    e.voisinsAretes ??= voisinsAretes(e.aretes);
    const { segments, positions } = chaineAretes(e.aretes, vise.segment, e.voisinsAretes);
    this.survol = { corps: vise.corps, segments };
    this.traits.tracer(positions);
    this.traits.material.linewidth = 0.003;
    this.traits.material.opacity = 0.95;
    this.traits.visible = true;
    e.maillage.add(this.traits);
  }

  commencer(vise, main) {
    if (this.prise || this.enAttente) return false;
    this.survoler(vise);
    const e = this.corps(vise.corps);
    if (!e || !this.survol) return false;
    const s = e.aretes;
    const i = vise.segment;
    e.maillage.updateWorldMatrix(true, false);
    this.prise = {
      e,
      corps: vise.corps,
      // Le milieu du segment visé : un point de l'arête, pour NØDE CAD.
      point: new THREE.Vector3((s[i] + s[i + 3]) / 2, (s[i + 1] + s[i + 4]) / 2, (s[i + 2] + s[i + 5]) / 2),
      main0: main.clone(),
      echelle: e.maillage.matrixWorld.getMaxScaleOnAxis(),
      gain: THREE.MathUtils.clamp(main.distanceTo(vise.point) / 0.35, 1, GAIN_MAX),
      rayon: 0,
      debut: performance.now(),
    };
    this.regler(0);
    return true;
  }

  /** La main s'écarte de l'arête : la cote grandit, par pas ronds. */
  suivre(main) {
    const p = this.prise;
    const metres = p ? this.courseUtile(main) : null;
    if (metres === null) return;
    const pas = this.pas(p.echelle);
    const max = Math.max(pas, Math.floor(this.plafond(p.e, 0.45) / pas) * pas);
    const rayon = Math.min(max, Math.round(metres / p.echelle / pas) * pas);
    if (rayon !== p.rayon) {
      this.son()?.toc(0.12);
      this.regler(rayon);
    }
  }

  regler(rayon) {
    const p = this.prise;
    p.rayon = rayon;
    // Le trait a la largeur de la matière touchée (deux fois la cote), au moins 3 mm pour rester visible.
    this.traits.material.linewidth = Math.max(0.003, 2 * rayon * p.echelle);
    this.traits.material.opacity = rayon > 0 ? 0.6 : 0.95;
    this.texte.visible = true;
    const conge = this.sorte === 'conge';
    this.texte.montrer(rayon > 0 ? `${conge ? 'R ' : ''}${chiffres.format(rayon)} mm` : conge ? 'Congé' : 'Chanfrein', rayon > 0 ? (conge ? 'congé' : 'chanfrein') : 'écartez la main');
    this.placerTexte();
  }

  placerTexte() {
    const p = this.prise ?? this.enAttente?.prise;
    if (!p) return;
    p.e.maillage.updateWorldMatrix(true, false);
    this.texte.position.copy(p.point).applyMatrix4(p.e.maillage.matrixWorld);
    this.texte.position.y += 0.045;
  }

  finir() {
    const p = this.prise;
    if (!p) return;
    this.prise = null;
    if (p.rayon <= 0) {
      this.cacher();
      return;
    }
    const conge = this.sorte === 'conge';
    const message = { action: this.sorte, corps: p.corps, points: [triplet(p.point)], rayon: p.rayon, chaine: this.chaine };
    if (!conge) message.angle = this.angle;
    this.attendre(message, `${conge ? 'Congé R' : 'Chanfrein'} ${chiffres.format(p.rayon)} mm`);
    this.enAttente.prise = p;
  }

  cacher() {
    this.traits.visible = false;
    this.traits.removeFromParent();
    this.texte.visible = false;
    this.survol = null;
  }

  mettreAJour() {
    super.mettreAJour();
    if (this.prise || this.enAttente) this.placerTexte();
  }
}

// --- Percer -----------------------------------------------------------------------------------

/** Un cercle de rayon 1 dans le plan XY, et une croix au centre (segments). */
function cercleEtCroix() {
  const p = [];
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2;
    const b = ((k + 1) / 48) * Math.PI * 2;
    p.push(Math.cos(a), Math.sin(a), 0, Math.cos(b), Math.sin(b), 0);
  }
  p.push(-0.35, 0, 0, 0.35, 0, 0, 0, -0.35, 0, 0, 0.35, 0);
  return p;
}

/**
 * Les tailles de vis du perçage (les mêmes que dans src/fonctions.ts) : le diamètre nominal, le
 * trou de passage moyen (ISO 273) et le foret avant taraudage. NØDE CAD a ces tables : on lui
 * donne la taille ; ici elles servent à dessiner le bon cercle avant de percer.
 */
export const TAILLES_VIS = {
  M3: { nominal: 3, passage: 3.4, taraudage: 2.5 },
  M4: { nominal: 4, passage: 4.5, taraudage: 3.3 },
  M5: { nominal: 5, passage: 5.5, taraudage: 4.2 },
  M6: { nominal: 6, passage: 6.6, taraudage: 5 },
  M8: { nominal: 8, passage: 9, taraudage: 6.8 },
  M10: { nominal: 10, passage: 11, taraudage: 8.5 },
  M12: { nominal: 12, passage: 13.5, taraudage: 10.2 },
};

/** Un perçage dit en deux mots : « M6 taraudé », « Ø 8 mm lamé ». */
export function direPercage({ taille, usage, forme, diametre }) {
  const quoi = taille ? `${taille} ${usage === 'taraude' ? 'taraudé' : 'de passage'}` : `Ø ${chiffres.format(diametre)} mm`;
  const taraude = Boolean(taille) && usage === 'taraude';
  return `${quoi}${!taraude && forme === 'lame' ? ' lamé' : !taraude && forme === 'fraise' ? ' fraisé' : ''}`;
}

export class Percer extends Geste {
  constructor(o) {
    super(o);
    /** Le diamètre du prochain trou (mm) : celui du dernier percé. */
    this.diametre = 6;
    /** Borgne : profond de deux fois son diamètre (ou de `profondeur`). Sinon débouchant. */
    this.borgne = false;
    /** La profondeur choisie pour les trous borgnes (mm), ou null : deux fois le diamètre. */
    this.profondeur = null;
    /** Les vrais réglages du perçage de NØDE CAD : la taille de vis (« M6 », ou null : diamètre libre)… */
    this.taille = null;
    /** … pour un trou de passage ('passage') ou taraudé ('taraude')… */
    this.usage = 'passage';
    /** … et sa forme : 'simple', 'lame' (logement d'une tête de vis) ou 'fraise'. */
    this.forme = 'simple';
    this.rond = creerTraits(0.002);
    this.rond.tracer(cercleEtCroix());
    this.fond = new THREE.Mesh(new THREE.CircleGeometry(1, 48), voile(0.35));
    this.fond.renderOrder = 6;
    this.fond.raycast = () => {};
    this.rond.add(this.fond);
    this.survol = null;
  }

  /** Un point d'une face sous le rayon, ou null. */
  viser(raycaster, main, mesure) {
    if (this.prise || this.enAttente) return null;
    const t = mesure.viser(raycaster, { accroche: false });
    if (!t?.info.normale) return null;
    return { genre: 'geste', outil: this, point: t.point, distance: t.distance, corps: t.info.corps, local: t.info.local, normale: t.info.normale };
  }

  /** Le diamètre du cercle montré : celui de la taille de vis choisie, sinon le diamètre libre. */
  diametreVu() {
    const vis = this.taille ? TAILLES_VIS[this.taille] : null;
    return vis ? (this.usage === 'taraude' ? vis.nominal : vis.passage) : this.diametre;
  }

  /** La profondeur d'un trou borgne de ce diamètre (mm) : celle qu'on a choisie, sinon deux diamètres. */
  profondeurPour(diametre) {
    return this.profondeur ?? arrondi4(diametre * 2);
  }

  /** Le centre du trou : sur la grille des cotes quand la face suit les axes de la pièce. */
  centre(vise, echelle) {
    const n = vise.normale;
    const centre = vise.local.clone();
    if (Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)) > 0.9999) {
      const { u, v } = repereFace(n);
      accrocher(centre, u, v, this.pas(echelle));
    }
    return centre;
  }

  poser(e, centre, normale, diametre) {
    this.rond.position.copy(centre);
    this.rond.quaternion.setFromUnitVectors(Z, normale);
    this.rond.scale.setScalar(diametre / 2);
    this.rond.visible = true;
    if (this.rond.parent !== e.maillage) e.maillage.add(this.rond);
  }

  survoler(vise) {
    if (this.prise || this.enAttente) return;
    const e = vise ? this.corps(vise.corps) : null;
    if (!e) {
      if (this.survol) this.cacher();
      return;
    }
    this.survol = vise.corps;
    this.poser(e, this.centre(vise, e.maillage.matrixWorld.getMaxScaleOnAxis()), vise.normale, this.diametreVu());
  }

  commencer(vise, main) {
    if (this.prise || this.enAttente) return false;
    const e = this.corps(vise.corps);
    if (!e) return false;
    e.maillage.updateWorldMatrix(true, false);
    const echelle = e.maillage.matrixWorld.getMaxScaleOnAxis();
    this.prise = {
      e,
      corps: vise.corps,
      point: this.centre(vise, echelle),
      normale: vise.normale.clone(),
      main0: main.clone(),
      echelle,
      gain: THREE.MathUtils.clamp(main.distanceTo(vise.point) / 0.35, 1, GAIN_MAX),
      diametre: this.diametre,
      debut: performance.now(),
    };
    // Le diamètre de la dernière fois, ramené à ce que cette pièce-ci peut recevoir. Une taille de
    // vis garde son diamètre : c'est celui de la norme.
    if (this.taille) this.prise.diametre = this.diametreVu();
    else this.diametre = this.prise.diametre = Math.min(this.diametre, this.plafond(e, 0.6));
    this.regler(this.prise.diametre);
    return true;
  }

  /** La main s'écarte du centre : le diamètre grandit. Sans bouger : le diamètre de la dernière fois. */
  suivre(main) {
    const p = this.prise;
    // Une taille de vis ne se règle pas à la main : elle se choisit au panneau.
    if (this.taille) return;
    const metres = p ? this.courseUtile(main) : null;
    if (metres === null) return;
    // Sans vraie course (la main n'a fait que pincer), c'est un simple pincement : le diamètre de la dernière fois.
    if (metres <= 0 && !p.regle) return;
    p.regle = true;
    const pas = this.pas(p.echelle);
    const max = Math.max(pas, Math.floor(this.plafond(p.e, 0.6) / pas) * pas);
    const diametre = THREE.MathUtils.clamp(Math.round((2 * metres) / p.echelle / pas) * pas, pas, max);
    if (diametre !== p.diametre) {
      this.son()?.toc(0.12);
      this.regler(diametre);
    }
  }

  regler(diametre) {
    const p = this.prise;
    p.diametre = diametre;
    this.poser(p.e, p.point, p.normale, diametre);
    this.texte.visible = true;
    const nominal = this.taille ? TAILLES_VIS[this.taille].nominal : diametre;
    this.texte.montrer(direPercage({ taille: this.taille, usage: this.usage, forme: this.forme, diametre }), this.borgne ? `borgne, profond de ${chiffres.format(this.profondeurPour(nominal))} mm` : 'débouchant');
    this.placerTexte();
  }

  placerTexte() {
    const p = this.prise ?? this.enAttente?.prise;
    if (!p) return;
    p.e.maillage.updateWorldMatrix(true, false);
    this.texte.position.copy(p.point).applyMatrix4(p.e.maillage.matrixWorld);
    this.texte.position.y += 0.045;
  }

  finir() {
    const p = this.prise;
    if (!p) return;
    this.prise = null;
    if (!this.taille) this.diametre = p.diametre;
    const message = { action: 'trou', corps: p.corps, point: triplet(p.point), diametre: this.taille ? this.diametre : p.diametre, taille: this.taille, usage: this.usage, forme: this.forme };
    if (this.borgne) message.profondeur = this.profondeurPour(this.taille ? TAILLES_VIS[this.taille].nominal : p.diametre);
    this.attendre(message, `Perçage ${direPercage({ taille: this.taille, usage: this.usage, forme: this.forme, diametre: p.diametre })}`);
    this.enAttente.prise = p;
  }

  cacher() {
    this.rond.visible = false;
    this.rond.removeFromParent();
    this.texte.visible = false;
    this.survol = null;
  }

  mettreAJour() {
    super.mettreAJour();
    if (this.prise || this.enAttente) this.placerTexte();
  }
}

// --- Esquisser et extruder ----------------------------------------------------------------------

export class Esquisse extends Geste {
  /**
   * @param {object} o comme les autres gestes, plus :
   * @param {() => THREE.Object3D} o.repere le groupe de la pièce dans le repère de NØDE CAD (mm)
   * @param {() => THREE.Box3 | null} o.boite la boîte de la pièce (mm), ou null sans pièce
   */
  constructor(o) {
    super(o);
    this.repere = o.repere;
    this.boite = o.boite;
    /** 'rectangle' ou 'cercle'. */
    this.forme = 'rectangle';
    /** La forme dessinée, en attente d'être tirée. */
    this.dessin = null;
    this.traits = creerTraits(0.002);
    this.fond = new THREE.Mesh(new THREE.BufferGeometry(), voile(0.3));
    this.fond.renderOrder = 6;
    this.fond.frustumCulled = false;
    this.fond.raycast = () => {};
    this.traits.add(this.fond);
    // Le réticule : là où la forme commencera.
    this.reticule = creerTraits(0.0016);
    this.reticule.tracer([-1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0]);
    this.cache = null; // la dernière face trouvée : { corps, triangles: Set, face }
    this.survolDessin = false;
    /** Cet outil vise aussi à côté de la pièce (le plan de sa base). */
    this.partout = true;
    // Le plan de base : un quadrillage léger autour de la pièce, là où l'on peut dessiner un corps neuf.
    const lignes = [];
    for (let k = -10; k <= 10; k++) lignes.push(k / 10, -1, 0, k / 10, 1, 0, -1, k / 10, 0, 1, k / 10, 0);
    this.base = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lignes, 3)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }),
    );
    this.base.name = 'plan de base';
    this.base.visible = false;
    this.base.raycast = () => {};
  }

  /** La portée du plan de base autour du milieu de la pièce (mm), et sa hauteur. */
  planDeBase() {
    const boite = this.boite();
    const repere = this.repere();
    repere.updateWorldMatrix(true, false);
    const echelle = repere.matrixWorld.getMaxScaleOnAxis();
    return {
      repere,
      echelle,
      z: boite ? boite.min.z : 0,
      milieu: boite ? boite.getCenter(new THREE.Vector3()) : new THREE.Vector3(),
      portee: boite ? Math.max(boite.max.x - boite.min.x, boite.max.y - boite.min.y) * 0.9 + 20 : 0.4 / echelle,
    };
  }

  /** Montre (ou cache) le plan de base : il suit la pièce. */
  montrerBase(oui) {
    this.base.visible = oui;
    if (!oui) {
      this.base.removeFromParent();
      return;
    }
    const b = this.planDeBase();
    if (this.base.parent !== b.repere) b.repere.add(this.base);
    this.base.position.set(b.milieu.x, b.milieu.y, b.z);
    this.base.scale.setScalar(b.portee);
  }

  /** La face plane d'un corps sous un triangle (gardée tant qu'on reste dessus). */
  faceDe(e, info) {
    const c = this.cache;
    if (c && c.corps === info.corps && c.geometrie === e.maillage.geometry && c.triangles.has(info.triangle)) return c.face;
    const face = facePlane(e.maillage.geometry, info.triangle);
    this.cache = { corps: info.corps, geometrie: e.maillage.geometry, triangles: new Set(face?.triangles ?? [info.triangle]), face };
    return face;
  }

  /** Le rayon dans le repère d'un objet. */
  rayonLocal(rayonMonde, objet) {
    objet.updateWorldMatrix(true, false);
    return this.rayon.copy(rayonMonde).applyMatrix4(this.m4.copy(objet.matrixWorld).invert());
  }

  /** Le rayon touche-t-il la forme en attente ? Renvoie le point (monde) et sa distance. */
  surDessin(rayonMonde) {
    const d = this.dessin;
    if (!d) return null;
    const r = this.rayonLocal(rayonMonde, d.parent);
    const p = r.intersectPlane(this.plan.setFromNormalAndCoplanarPoint(d.n, d.origine), this.v[2]);
    if (!p) return null;
    const a = this.v[3].copy(p).sub(d.origine).dot(d.u);
    const b = this.v[3].dot(d.v);
    // Un peu de marge autour de la forme : elle se prend facilement.
    const dedans = d.forme === 'rectangle' ? a > -0.15 * d.l && a < 1.15 * d.l && b > -0.15 * d.h && b < 1.15 * d.h : Math.hypot(a, b) < 1.2 * d.rayon;
    if (!dedans) return null;
    const point = p.clone().applyMatrix4(d.parent.matrixWorld);
    return { point, distance: point.distanceTo(rayonMonde.origin) };
  }

  /** Ce que vise la main : la forme en attente, une face plane, ou le plan de base à côté de la pièce. */
  viser(raycaster, main, mesure) {
    if (this.prise || this.enAttente) return null;
    const sur = this.surDessin(raycaster.ray);
    if (sur) return { genre: 'geste', outil: this, phase: 'tirer', ...sur };
    const t = mesure.viser(raycaster, { accroche: false });
    if (t) {
      const e = this.corps(t.info.corps);
      const face = e ? this.faceDe(e, t.info) : null;
      // Une face courbe ne se dessine pas d'ici : la main prend la pièce, comme d'habitude.
      if (!face) return null;
      return { genre: 'geste', outil: this, phase: 'dessiner', point: t.point, distance: t.distance, corps: t.info.corps, e, local: t.info.local, face };
    }
    // À côté de la pièce : le plan de sa base, quadrillé (ou le plan XY d'une conception vide).
    const b = this.planDeBase();
    const r = this.rayonLocal(raycaster.ray, b.repere);
    const p = r.intersectPlane(this.plan.setFromNormalAndCoplanarPoint(Z, this.v[2].set(0, 0, b.z)), this.v[3]);
    if (!p || Math.max(Math.abs(p.x - b.milieu.x), Math.abs(p.y - b.milieu.y)) > b.portee) return null;
    const point = p.clone().applyMatrix4(b.repere.matrixWorld);
    const distance = point.distanceTo(raycaster.ray.origin);
    if (distance > 3) return null;
    return { genre: 'geste', outil: this, phase: 'dessiner', point, distance, corps: null, e: null, local: p.clone(), face: null };
  }

  /** Le repère et le point de départ d'une forme, pour ce que vise la main. */
  depart(vise) {
    const parent = vise.e ? vise.e.maillage : this.repere();
    parent.updateWorldMatrix(true, false);
    const echelle = parent.matrixWorld.getMaxScaleOnAxis();
    const n = vise.face ? vise.face.normale.clone() : Z.clone();
    const { u, v } = repereFace(n, vise.face && vise.e && Math.abs(n.z) > 0.999 ? coteDominant(vise.e.maillage.geometry, vise.face.contour) : null);
    const pas = this.pas(echelle);
    return { parent, echelle, n, u, v, pas, A: accrocher(vise.local.clone(), u, v, pas) };
  }

  survoler(vise) {
    if (this.prise || this.enAttente) return;
    const surDessin = vise?.phase === 'tirer';
    if (surDessin !== this.survolDessin) {
      this.survolDessin = surDessin;
      this.traits.material.linewidth = surDessin ? 0.0035 : 0.002;
    }
    if (!vise || vise.phase !== 'dessiner') {
      this.reticule.visible = false;
      return;
    }
    const d = this.depart(vise);
    // Une croix de 12 mm (dans la pièce où l'on est) à l'endroit où la forme commencera.
    const m = this.m4.makeBasis(d.u, d.v, d.n).setPosition(d.A);
    this.reticule.quaternion.setFromRotationMatrix(m);
    this.reticule.position.copy(d.A);
    this.reticule.scale.setScalar(0.006 / d.echelle);
    this.reticule.visible = true;
    if (this.reticule.parent !== d.parent) d.parent.add(this.reticule);
  }

  commencer(vise, main) {
    if (this.prise || this.enAttente) return false;
    if (vise.phase === 'tirer') {
      const d = this.dessin;
      this.prise = {
        phase: 'tirer',
        main0: main.clone(),
        normaleMonde: d.n.clone().transformDirection(d.parent.matrixWorld),
        echelle: d.echelle,
        gain: THREE.MathUtils.clamp(main.distanceTo(vise.point) / 0.35, 1, GAIN_MAX),
        distance: 0,
        debut: performance.now(),
      };
      this.reglerHauteur(0);
      return true;
    }
    const d = this.depart(vise);
    this.reticule.visible = false;
    this.dessin = { ...d, corps: vise.corps, forme: this.forme, origine: d.A.clone(), l: 0, h: 0, rayon: 0, distance: 0 };
    // Pincé tout près de la face : la forme suit les doigts. De loin : elle suit le rayon.
    this.prise = { phase: 'dessiner', debut: performance.now(), pres: main.distanceTo(vise.point) < 0.08 };
    if (this.traits.parent !== d.parent) d.parent.add(this.traits);
    this.tracer();
    return true;
  }

  /** La main bouge : la forme s'étire sur son plan, puis (seconde prise) monte ou s'enfonce. */
  suivre(main, rayonMonde) {
    const p = this.prise;
    const d = this.dessin;
    if (!p || !d) return;
    if (p.phase === 'tirer') {
      const course = this.course(main);
      if (!course) return;
      const pas = this.pas(p.echelle);
      const distance = Math.round((course.dot(p.normaleMonde) * p.gain) / p.echelle / pas) * pas;
      if (distance !== d.distance) {
        this.son()?.toc(0.12);
        this.reglerHauteur(distance);
      }
      return;
    }
    // Le point courant sur le plan : sous les doigts quand on a pincé tout près de la face, sinon
    // là où passe le rayon.
    d.parent.updateWorldMatrix(true, false);
    const inverse = this.m4.copy(d.parent.matrixWorld).invert();
    const plan = this.plan.setFromNormalAndCoplanarPoint(d.n, d.A);
    const mainLocale = this.v[2].copy(main).applyMatrix4(inverse);
    let P = null;
    if (p.pres) P = plan.projectPoint(mainLocale, this.v[3]);
    else if (rayonMonde) P = this.rayon.copy(rayonMonde).applyMatrix4(inverse).intersectPlane(plan, this.v[3]);
    if (!P) return;
    const a = Math.round(this.v[4].copy(P).sub(d.A).dot(d.u) / d.pas) * d.pas;
    const b = Math.round(this.v[4].dot(d.v) / d.pas) * d.pas;
    let change;
    if (d.forme === 'rectangle') {
      change = Math.abs(a) !== d.l || Math.abs(b) !== d.h || d.sa !== Math.sign(a) || d.sb !== Math.sign(b);
      d.l = Math.abs(a);
      d.h = Math.abs(b);
      d.sa = Math.sign(a);
      d.sb = Math.sign(b);
      // Le coin de départ reste où on l'a posé : l'origine est le coin le plus bas des deux axes.
      d.origine.copy(d.A).addScaledVector(d.u, Math.min(0, a)).addScaledVector(d.v, Math.min(0, b));
    } else {
      const rayon = Math.round(Math.hypot(this.v[4].dot(d.u), this.v[4].dot(d.v)) / d.pas) * d.pas;
      change = rayon !== d.rayon;
      d.rayon = rayon;
    }
    if (change) {
      this.son()?.toc(0.1);
      this.tracer();
    }
  }

  /** La forme est-elle assez grande pour exister ? */
  valide() {
    const d = this.dessin;
    return Boolean(d) && (d.forme === 'rectangle' ? d.l > 0 && d.h > 0 : d.rayon > 0);
  }

  /** Le contour de la forme à la hauteur `k` (mm le long de la normale) : des points du plan. */
  contour(k) {
    const d = this.dessin;
    const points = [];
    const o = this.v[5].copy(d.origine).addScaledVector(d.n, k);
    if (d.forme === 'rectangle') {
      for (const [a, b] of [[0, 0], [d.l, 0], [d.l, d.h], [0, d.h]]) points.push(o.clone().addScaledVector(d.u, a).addScaledVector(d.v, b));
    } else {
      for (let i = 0; i < 48; i++) {
        const t = (i / 48) * Math.PI * 2;
        points.push(o.clone().addScaledVector(d.u, d.rayon * Math.cos(t)).addScaledVector(d.v, d.rayon * Math.sin(t)));
      }
    }
    return points;
  }

  /** Dessine la forme, et son volume quand on la tire. */
  tracer() {
    const d = this.dessin;
    const base = this.contour(0);
    const haut = d.distance ? this.contour(d.distance) : null;
    const segments = [];
    const boucle = (points) => points.forEach((p, i) => segments.push(...p.toArray(), ...points[(i + 1) % points.length].toArray()));
    boucle(base);
    if (haut) {
      boucle(haut);
      // Les arêtes du volume : aux quatre coins du rectangle, ou quatre génératrices du cylindre.
      const saut = d.forme === 'rectangle' ? 1 : 12;
      for (let i = 0; i < base.length; i += saut) segments.push(...base[i].toArray(), ...haut[i].toArray());
    }
    this.traits.tracer(segments);
    this.traits.visible = true;
    // Le fond : la forme pleine, à la hauteur tirée.
    const dessus = haut ?? base;
    const sommets = new Float32Array((dessus.length - 2) * 9);
    for (let i = 1; i < dessus.length - 1; i++) {
      dessus[0].toArray(sommets, (i - 1) * 9);
      dessus[i].toArray(sommets, (i - 1) * 9 + 3);
      dessus[i + 1].toArray(sommets, (i - 1) * 9 + 6);
    }
    this.fond.geometry.dispose();
    this.fond.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(sommets, 3));
    this.fond.visible = this.valide();
    this.ecrire();
  }

  ecrire() {
    const d = this.dessin;
    const taille = d.forme === 'rectangle' ? `${chiffres.format(d.l)} × ${chiffres.format(d.h)} mm` : `Ø ${chiffres.format(d.rayon * 2)} mm`;
    let bas = 'glissez pour dessiner';
    if (this.prise?.phase === 'tirer' || d.distance) {
      const k = d.distance;
      const sens = !d.corps ? 'corps neuf' : k > 0 ? 'ajoute de la matière' : 'enlève de la matière';
      bas = k ? `${k > 0 ? '+' : '−'}${chiffres.format(Math.abs(k))} mm · ${sens}` : 'tirez ou poussez';
    } else if (!this.prise && this.valide()) bas = 'pincez la forme, puis tirez';
    this.texte.visible = true;
    this.texte.montrer(taille, bas);
    this.placerTexte();
  }

  placerTexte() {
    const d = this.dessin;
    if (!d) return;
    d.parent.updateWorldMatrix(true, false);
    const milieu = this.v[5].copy(d.origine).addScaledVector(d.n, d.distance);
    if (d.forme === 'rectangle') milieu.addScaledVector(d.u, d.l / 2).addScaledVector(d.v, d.h / 2);
    this.texte.position.copy(milieu).applyMatrix4(d.parent.matrixWorld);
    this.texte.position.y += 0.05;
  }

  reglerHauteur(distance) {
    this.dessin.distance = distance;
    this.tracer();
  }

  finir() {
    const p = this.prise;
    const d = this.dessin;
    if (!p || !d) return;
    this.prise = null;
    if (p.phase === 'dessiner') {
      // Trop petite pour exister : on l'oublie. Sinon elle attend qu'on la tire.
      if (!this.valide()) {
        this.dessin = null;
        this.cacher();
      } else {
        this.ecrire();
        this.surEtat({ dessin: true });
      }
      return;
    }
    if (d.distance === 0) {
      this.ecrire();
      return;
    }
    const message = { action: 'esquisse', origine: triplet(d.origine), u: d.u.toArray(), v: d.v.toArray(), forme: d.forme, distance: d.distance };
    if (d.corps) message.corps = d.corps;
    if (d.forme === 'rectangle') Object.assign(message, { l: d.l, h: d.h });
    else message.rayon = d.rayon;
    this.attendre(message, d.forme === 'rectangle' ? 'Rectangle extrudé' : 'Cercle extrudé');
  }

  /** Change de forme (bouton du menu) : la forme en attente est oubliée. */
  choisirForme(forme) {
    this.forme = forme;
    if (!this.enAttente) this.annuler();
  }

  annuler() {
    this.dessin = null;
    super.annuler();
  }

  surPiece() {
    // Le plan de base suit la nouvelle boîte de la pièce.
    if (this.base.visible) this.montrerBase(true);
    // Une pièce qui arrive pendant qu'on dessine ne doit pas effacer la forme : seulement celle
    // qu'on vient d'envoyer.
    if (this.enAttente) {
      this.dessin = null;
      super.surPiece();
    }
    this.cache = null;
  }

  cacher() {
    this.traits.visible = false;
    this.traits.removeFromParent();
    this.reticule.visible = false;
    this.reticule.removeFromParent();
    this.texte.visible = false;
  }

  mettreAJour() {
    super.mettreAJour();
    // Le corps de la forme a été reconstruit ailleurs (une autre fonction) : la forme n'a plus de support.
    if (this.dessin && !this.enAttente && this.dessin.parent.parent === null) this.annuler();
    if (this.dessin) this.placerTexte();
  }
}
