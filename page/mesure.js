// La mesure dans le casque, avec les mêmes bases que la mesure de NØDE CAD.
//
// Le rayon touche la pièce elle-même (pas sa boîte) : un point blanc sur une face, un anneau
// carmin quand il s'accroche à une arête ou à un coin (les arêtes vives envoyées par le pont).
//
// - Poser le rayon sur une face ou une arête, sans pincer : NØDE CAD dit ce que c'est
//   (inspect.measure) et une étiquette suit le rayon : le diamètre d'un trou ou d'un cylindre
//   (son cercle et son diamètre sont tracés), la longueur d'une arête, l'aire d'une face.
// - Pincer pose un point : la mesure de l'élément reste en l'air. Un trait pointillé suit alors
//   le rayon avec la cote en direct ; un second point donne la cote entre les deux éléments :
//   distance mini (tracée entre les deux points les plus proches), entre axes pour deux trous ou
//   cylindres (tracée d'un axe à l'autre), angle entre deux faces.
// - En mode Corps ou Éclater, l'étiquette donne le nom du corps visé, ses dimensions, son volume
//   et sa masse.
//
// Les points sont gardés dans le repère de NØDE CAD (mm), avec le nom de leur corps : ils
// suivent la pièce quand on la prend, l'agrandit, l'éclate ou qu'on en sort un corps.

import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const CARMIN = 0xef4a68;
const VERT = 0x3ccf7a;
const Z = new THREE.Vector3(0, 0, 1);
const chiffres = (d) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const souple = (d) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d });
const SORTES = { cylinder: 'cylindre', circle: 'cercle', arc: 'arc', sphere: 'sphère', cone: 'cône', torus: 'tore' };

/** Trois nombres finis ? (NØDE CAD renvoie des cases vides quand deux éléments se touchent.) */
const triplet = (t) => Array.isArray(t) && t.length === 3 && t.every((n) => typeof n === 'number' && Number.isFinite(n));

/** Le texte de la mesure exacte rendue par NØDE CAD (inspect.measure), pour le panneau Outils. */
export function texteExact(r) {
  if (!r || typeof r !== 'object') return null;
  const f = (n, d = 3) => chiffres(d).format(n);
  const lignes = [];
  if (Array.isArray(r.items) && r.items.length >= 2) {
    if (typeof r.distance_mm === 'number') lignes.push(`distance mini ${f(r.distance_mm)} mm`);
    if (typeof r.center_distance === 'number') lignes.push(`entre centres ${f(r.center_distance)} mm`);
    if (typeof r.angle_deg === 'number' && r.angle_deg > 0.05 && r.angle_deg < 179.95) lignes.push(`angle ${f(r.angle_deg, 2)}°`);
    return lignes.length ? lignes : null;
  }
  const it = Array.isArray(r.items) && r.items[0] ? { ...r.items[0], ...r } : r;
  if (typeof it.diameter === 'number') {
    const sorte = it.round === 'cylinder' ? ' (cylindre)' : it.round === 'arc' && typeof it.angle_deg === 'number' ? ` (arc de ${f(it.angle_deg, 1)}°)` : '';
    lignes.push(`Ø ${f(it.diameter)} mm${sorte}`);
  } else if (typeof it.length_mm === 'number') {
    lignes.push(`longueur ${f(it.length_mm)} mm`);
  } else if (typeof it.area_mm2 === 'number') {
    lignes.push(`aire ${f(it.area_mm2, 1)} mm²`);
  }
  return lignes.length ? lignes : null;
}

/**
 * Ce que NØDE CAD dit d'un seul élément (face ou arête), pour l'étiquette : un titre (le nombre
 * qui compte) et un détail. Ou null.
 */
export function resumeElement(r) {
  if (!r || typeof r !== 'object') return null;
  const it = Array.isArray(r.items) && r.items[0] ? { ...r.items[0], ...r } : r;
  const f = (n, d = 3) => chiffres(d).format(n);
  if (typeof it.diameter === 'number') {
    if (it.round === 'arc') {
      const rayon = typeof it.radius === 'number' ? it.radius : it.diameter / 2;
      const longueur = typeof it.arc_length === 'number' ? it.arc_length : it.length_mm;
      const suite = [typeof it.angle_deg === 'number' ? `arc de ${f(it.angle_deg, 1)}°` : 'arc', typeof longueur === 'number' ? `longueur ${f(longueur)} mm` : null];
      return { titre: `R ${f(rayon)} mm`, detail: suite.filter(Boolean).join(' · ') };
    }
    const suite = it.type === 'face' && typeof it.area_mm2 === 'number' ? `aire ${f(it.area_mm2, 1)} mm²` : typeof it.circumference === 'number' ? `périmètre ${f(it.circumference)} mm` : null;
    return { titre: `Ø ${f(it.diameter)} mm`, detail: [SORTES[it.round] ?? 'rond', suite].filter(Boolean).join(' · ') };
  }
  if (typeof it.length_mm === 'number') return { titre: `${f(it.length_mm)} mm`, detail: 'arête' };
  if (typeof it.area_mm2 === 'number') return { titre: `${f(it.area_mm2, 1)} mm²`, detail: it.planar ? 'face plane' : 'face courbe' };
  return null;
}

/**
 * La cote entre deux éléments, pour l'étiquette : le nombre qui compte et un détail.
 * Deux trous ou cylindres : la distance entre axes. Deux faces qui se coupent : leur angle.
 * Sinon : la distance mini.
 */
export function resumeEntreDeux(r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.items) || r.items.length < 2) return null;
  const f = (n, d = 3) => chiffres(d).format(n);
  const mini = typeof r.distance_mm === 'number' ? r.distance_mm : null;
  const angle = typeof r.angle_deg === 'number' && r.angle_deg > 0.05 && r.angle_deg < 179.95 ? r.angle_deg : null;
  if (typeof r.center_distance === 'number') {
    return { titre: `${f(r.center_distance)} mm`, detail: mini !== null ? `entre axes · mini ${f(mini)} mm` : 'entre axes', axes: true };
  }
  if (angle !== null && (mini === null || mini < 1e-6)) return { titre: `${f(angle, 2)}°`, detail: 'angle entre les deux' };
  if (mini === null) return null;
  const suite = angle !== null ? ` · angle ${f(angle, 2)}°` : typeof r.angle_deg === 'number' ? ' · parallèles' : '';
  return { titre: `${f(mini)} mm`, detail: `distance mini${suite}` };
}

/** Le volume, la masse et les dimensions d'un corps, sur une ligne. */
export function resumeCorps(dimensions, info) {
  const morceaux = [];
  if (dimensions) morceaux.push(`${dimensions.map((v) => souple(1).format(v)).join(' × ')} mm`);
  if (info && typeof info.volume_mm3 === 'number') {
    const cm3 = info.volume_mm3 / 1000;
    morceaux.push(cm3 >= 1000 ? `${souple(2).format(cm3 / 1000)} L` : `${souple(cm3 >= 100 ? 0 : 2).format(cm3)} cm³`);
  }
  if (info && typeof info.mass_g === 'number') {
    morceaux.push(info.mass_g >= 1000 ? `${souple(2).format(info.mass_g / 1000)} kg` : `${souple(info.mass_g >= 100 ? 0 : 1).format(info.mass_g)} g`);
  }
  return morceaux.join(' · ');
}

/** Le point d'un segment [a, b] le plus proche de p (tous en tableaux de 3 nombres). */
function plusProcheSurSegment(s, i, p, cible) {
  const ax = s[i];
  const ay = s[i + 1];
  const az = s[i + 2];
  const dx = s[i + 3] - ax;
  const dy = s[i + 4] - ay;
  const dz = s[i + 5] - az;
  const l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.y - ay) * dy + (p.z - az) * dz) / l2)) : 0;
  return cible.set(ax + t * dx, ay + t * dy, az + t * dz);
}

/** Une étiquette (sprite) avec une ou deux lignes de texte, toujours tournée vers soi. */
export function etiquette() {
  const canevas = document.createElement('canvas');
  canevas.width = 640;
  canevas.height = 200;
  const texture = new THREE.CanvasTexture(canevas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true, toneMapped: false }));
  sprite.scale.set(0.12, 0.0375, 1);
  sprite.renderOrder = 32;
  sprite.raycast = () => {};
  sprite.ecrire = (haut, bas) => {
    const c = canevas.getContext('2d');
    c.clearRect(0, 0, 640, 200);
    c.fillStyle = 'rgba(16, 18, 24, 0.88)';
    c.beginPath();
    c.roundRect(4, 4, 632, bas ? 192 : 112, 26);
    c.fill();
    c.textAlign = 'center';
    // Chaque ligne tient dans l'étiquette : son texte rétrécit s'il le faut.
    const ecrire = (texte, y, taille, poids, couleur) => {
      let t = taille;
      do {
        c.font = `${poids} ${t}px system-ui, -apple-system, sans-serif`;
        t -= 2;
      } while (c.measureText(texte).width > 600 && t > 22);
      c.fillStyle = couleur;
      c.fillText(texte, 320, y);
    };
    ecrire(haut, 86, 72, 700, '#fff');
    if (bas) ecrire(bas, 166, 46, 500, '#3ccf7a');
    texture.needsUpdate = true;
  };
  /** Écrit seulement si le texte a changé (chaque écriture renvoie l'image au casque). */
  sprite.montrer = (haut, bas = '') => {
    const cle = `${haut}|${bas}`;
    if (sprite.cle === cle) return;
    sprite.cle = cle;
    sprite.ecrire(haut, bas);
  };
  return sprite;
}

/** Un trait épais (1 à 2 mm dans la pièce où l'on est), qu'on tend entre deux points. */
function creerTrait(materiau) {
  const g = new LineGeometry();
  g.setPositions([0, 0, 0, 0, 0, 1]);
  const trait = new Line2(g, materiau);
  trait.computeLineDistances();
  trait.renderOrder = 30;
  trait.frustumCulled = false;
  trait.visible = false;
  trait.raycast = () => {};
  const d = new THREE.Vector3();
  /** Tend le trait de a à b (points de la scène) ; renvoie sa longueur. */
  trait.tendre = (a, b) => {
    d.copy(b).sub(a);
    const longueur = d.length();
    trait.position.copy(a);
    trait.scale.set(1, 1, Math.max(longueur, 1e-6));
    if (longueur > 1e-9) trait.quaternion.setFromUnitVectors(Z, d.divideScalar(longueur));
    return longueur;
  };
  return trait;
}

/** Un cercle épais, de rayon 1 dans son plan XY : on le pose, on l'oriente, on le met à la taille. */
function creerRond(materiau) {
  const points = [];
  for (let k = 0; k <= 72; k++) {
    const a = (k / 72) * Math.PI * 2;
    points.push(Math.cos(a), Math.sin(a), 0);
  }
  const g = new LineGeometry();
  g.setPositions(points);
  const rond = new Line2(g, materiau);
  rond.renderOrder = 30;
  rond.frustumCulled = false;
  rond.visible = false;
  rond.raycast = () => {};
  return rond;
}

const materiauTrait = (couleur, epaisseur, plus = {}) =>
  new LineMaterial({ color: couleur, linewidth: epaisseur, worldUnits: true, depthTest: false, transparent: true, toneMapped: false, ...plus });

export class Mesure {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {() => THREE.Mesh[]} o.maillages les corps visibles de la pièce
   * @param {(nom: string) => ({maillage: THREE.Mesh, aretes: Float32Array} | null)} o.corps un corps par son nom
   * @param {(message: object) => void} o.envoyer envoie un message au pont
   * @param {(mesure: object) => void} o.surChangement la mesure courante a changé (panneau Outils)
   */
  constructor({ scene, maillages, corps, envoyer, surChangement }) {
    this.maillages = maillages;
    this.corps = corps;
    this.envoyer = envoyer;
    this.surChangement = surChangement;
    this.accroche = true;
    this.groupe = new THREE.Group();
    this.groupe.name = 'mesures';
    scene.add(this.groupe);
    const marque = (couleur, rayon) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(rayon, 16, 12), new THREE.MeshBasicMaterial({ color: couleur, depthTest: false, transparent: true, toneMapped: false }));
      m.renderOrder = 31;
      m.visible = false;
      m.raycast = () => {};
      return m;
    };
    this.repere = marque(0xffffff, 0.004);
    this.anneau = new THREE.Mesh(
      new THREE.TorusGeometry(0.008, 0.0015, 8, 24),
      new THREE.MeshBasicMaterial({ color: CARMIN, depthTest: false, transparent: true, toneMapped: false }),
    );
    this.anneau.renderOrder = 31;
    this.anneau.visible = false;
    this.anneau.raycast = () => {};
    this.groupe.add(this.repere, this.anneau);
    this.marque = marque;
    this.matCarmin = materiauTrait(CARMIN, 0.002);
    this.matVert = materiauTrait(VERT, 0.0018);
    this.matSonde = materiauTrait(0xffffff, 0.0016, { opacity: 0.95 });
    this.mesures = [];
    this.enCours = null;
    this.prochainId = 1;
    this.v = [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Vector3());
    // Après le premier point : un trait pointillé qui suit le rayon, avec la cote en direct.
    this.apercu = creerTrait(materiauTrait(0xffffff, 0.0015, { dashed: true, dashSize: 0.006, gapSize: 0.004, opacity: 0.9 }));
    this.apercuTexte = etiquette();
    this.apercuTexte.visible = false;
    this.groupe.add(this.apercu, this.apercuTexte);
    // La sonde : ce que NØDE CAD dit de l'élément sous le rayon, avant même de pincer.
    this.sonde = { vu: null, resultat: null, dernierEnvoi: 0, repos: 0 };
    this.sondeTexte = etiquette();
    this.sondeTexte.visible = false;
    this.sondeRond = creerRond(this.matSonde);
    this.sondeDiametre = creerTrait(this.matSonde);
    this.groupe.add(this.sondeTexte, this.sondeRond, this.sondeDiametre);
    // L'étiquette d'un corps (modes Corps et Éclater).
    this.corpsTexte = etiquette();
    this.corpsTexte.visible = false;
    this.corpsTexte.scale.set(0.15, 0.0469, 1);
    this.groupe.add(this.corpsTexte);
    this.infosCorps = new Map(); // nom → { cle, info | null, demande }
  }

  /** Un point d'un corps (coordonnées de NØDE CAD) dans la scène, ou null si le corps est caché. */
  versMonde(p, cible) {
    return this.pointDuCorps(p.corps, p.local, cible);
  }

  pointDuCorps(nom, local, cible) {
    const corps = this.corps(nom);
    if (!corps || !corps.maillage.visible) return null;
    corps.maillage.updateWorldMatrix(true, false);
    return cible.copy(local).applyMatrix4(corps.maillage.matrixWorld);
  }

  /** Prépare l'accélération des rayons (three-mesh-bvh) des corps qui n'en ont pas encore. */
  preparer() {
    for (const m of this.maillages()) {
      const g = m.geometry;
      if (!g.boundsTree && g.computeBoundsTree) {
        g.computeBoundsTree();
        if (g.index) g.index.needsUpdate = true;
      }
    }
  }

  /**
   * Ce que touche le rayon sur la pièce, accroché aux coins et aux arêtes ; ou null.
   * `accroche: false` : le point touché tel quel, sur sa face (outil Tirer).
   */
  viser(raycaster, { accroche = this.accroche } = {}) {
    const maillages = this.maillages();
    if (!maillages.length) return null;
    // Avec une coupe, la partie coupée est invisible mais toujours là : on l'ignore.
    const garder = this.filtre?.() ?? null;
    raycaster.firstHitOnly = garder === null;
    const touches = raycaster.intersectObjects(maillages, false);
    raycaster.firstHitOnly = false;
    const t = garder ? touches.find((x) => garder(x.point)) : touches[0];
    if (!t) return null;
    const maillage = t.object;
    const local = maillage.worldToLocal(t.point.clone());
    let sorte = 'face';
    let point = local;
    let segment = -1;
    const corps = this.corps(maillage.name);
    if (accroche && corps?.aretes?.length) {
      // Rayon d'accroche : 8 mm dans la pièce réelle autour de soi, quelle que soit l'échelle.
      const echelle = maillage.matrixWorld.getMaxScaleOnAxis();
      const r = 0.008 / echelle;
      const s = corps.aretes;
      let meilleur = r;
      let coin = null;
      for (let i = 0; i < s.length; i += 6) {
        for (const j of [i, i + 3]) {
          const d = Math.hypot(s[j] - local.x, s[j + 1] - local.y, s[j + 2] - local.z);
          if (d < meilleur) {
            meilleur = d;
            coin = j;
            segment = i;
          }
        }
      }
      if (coin !== null) {
        point = new THREE.Vector3(s[coin], s[coin + 1], s[coin + 2]);
        sorte = 'sommet';
      } else {
        meilleur = r * 0.75;
        const essai = this.v[0];
        for (let i = 0; i < s.length; i += 6) {
          plusProcheSurSegment(s, i, local, essai);
          const d = essai.distanceTo(local);
          if (d < meilleur) {
            meilleur = d;
            point = essai.clone();
            sorte = 'arete';
            segment = i;
          }
        }
      }
    }
    return {
      genre: 'point',
      point: maillage.localToWorld(point.clone()),
      distance: t.distance,
      info: { corps: maillage.name, sorte, local: point.clone(), normale: t.face?.normal?.clone() ?? null, segment, triangle: t.faceIndex ?? -1 },
    };
  }

  /** Le repère de survol suit le rayon de la main qui vise la pièce ; après un premier point, la cote suit aussi. */
  survoler(vise) {
    this.repere.visible = Boolean(vise) && vise.info.sorte === 'face';
    this.anneau.visible = Boolean(vise) && vise.info.sorte !== 'face';
    if (vise) {
      this.repere.position.copy(vise.point);
      this.anneau.position.copy(vise.point);
    }
    this.sonder(vise);
    const m = this.enCours;
    const pa = m && vise ? this.versMonde(m.a, this.v[3]) : null;
    this.apercu.visible = pa !== null;
    this.apercuTexte.visible = pa !== null;
    if (!pa) return;
    this.apercu.material.dashScale = this.apercu.tendre(pa, vise.point);
    this.apercuTexte.position.copy(pa).add(vise.point).multiplyScalar(0.5);
    this.apercuTexte.position.y += 0.03;
    const texte = `${chiffres(1).format(vise.info.local.distanceTo(m.a.local))} mm`;
    // La cote se réécrit 12 fois par seconde au plus : assez pour la lire, sans renvoyer son
    // image au processeur graphique à chaque image.
    const maintenant = performance.now();
    if (this.apercuTexte.cle !== texte && maintenant - (this.apercuTexte.quand ?? 0) > 80) {
      this.apercuTexte.cle = texte;
      this.apercuTexte.quand = maintenant;
      this.apercuTexte.ecrire(texte, '');
    }
  }

  // --- La sonde : l'élément sous le rayon ------------------------------------------------------

  /** Ce qu'on sait d'un élément d'après la réponse de NØDE CAD : de quoi le reconnaître ensuite. */
  signature(info, resultat) {
    const it = Array.isArray(resultat?.items) && resultat.items[0] ? { ...resultat.items[0], ...resultat } : {};
    const s = { corps: info.corps, type: info.sorte === 'face' ? 'face' : 'edge', local: info.local.clone(), rond: null, plan: null, droite: null };
    if (triplet(it.center) && triplet(it.axis) && typeof it.radius === 'number' && it.round !== 'sphere') {
      s.rond = { centre: new THREE.Vector3(...it.center), axe: new THREE.Vector3(...it.axis).normalize(), rayon: it.radius };
    } else if (s.type === 'face' && it.planar && info.normale) {
      s.plan = { normale: info.normale.clone(), d: info.normale.dot(info.local) };
    } else if (s.type === 'edge' && info.segment >= 0) {
      const a = this.corps(info.corps)?.aretes;
      if (a) {
        const p = new THREE.Vector3(a[info.segment], a[info.segment + 1], a[info.segment + 2]);
        const dir = new THREE.Vector3(a[info.segment + 3], a[info.segment + 4], a[info.segment + 5]).sub(p).normalize();
        s.droite = { point: p, dir };
      }
    }
    return s;
  }

  /** Le rayon est-il toujours sur l'élément dont on a déjà la mesure ? */
  memeElement(s, info) {
    if (s.corps !== info.corps || s.type !== (info.sorte === 'face' ? 'face' : 'edge')) return false;
    const p = info.local;
    if (s.rond) {
      const { centre, axe, rayon } = s.rond;
      const v = this.v[4].copy(p).sub(centre);
      const le_long = v.dot(axe);
      const ecart = Math.abs(v.addScaledVector(axe, -le_long).length() - rayon);
      const tolerance = Math.max(0.05, rayon * 0.03);
      return ecart < tolerance && (s.type === 'face' || Math.abs(le_long) < tolerance);
    }
    if (s.plan) return Boolean(info.normale) && info.normale.dot(s.plan.normale) > 0.999 && Math.abs(s.plan.normale.dot(p) - s.plan.d) < 0.02;
    if (s.droite) {
      const v = this.v[4].copy(p).sub(s.droite.point);
      return v.addScaledVector(s.droite.dir, -v.dot(s.droite.dir)).length() < 0.02;
    }
    // Une face courbe quelconque : tant que le rayon ne s'éloigne pas de plus de 6 mm (dans la scène).
    const echelle = this.corps(info.corps)?.maillage.matrixWorld.getMaxScaleOnAxis() ?? 0.001;
    return p.distanceTo(s.local) * echelle < 0.006;
  }

  /** À chaque image : la sonde demande à NØDE CAD ce qu'est l'élément visé, une fois le rayon posé. */
  sonder(vise) {
    const s = this.sonde;
    const montrer = (oui) => {
      this.sondeTexte.visible = oui;
      if (!oui) {
        this.sondeRond.visible = false;
        this.sondeDiametre.visible = false;
      }
    };
    // Pas pendant qu'on mesure d'un point à l'autre : le trait pointillé et sa cote suffisent.
    if (!vise || this.enCours) {
      s.vu = null;
      montrer(false);
      return;
    }
    const info = vise.info;
    const r = s.resultat;
    if (r?.resume && this.memeElement(r, info)) {
      montrer(true);
      this.sondeTexte.position.copy(vise.point);
      this.sondeTexte.position.y += 0.034;
      this.sondeTexte.montrer(r.resume.titre, r.resume.detail);
      this.tracerRond(r.rond, info.corps, info.local, this.sondeRond, this.sondeDiametre);
      return;
    }
    montrer(false);
    const maintenant = performance.now();
    const type = info.sorte === 'face' ? 'face' : 'edge';
    const vu = s.vu;
    // Le rayon doit rester posé (à 4 mm près) un instant avant qu'on dérange NØDE CAD.
    if (!vu || vu.corps !== info.corps || vu.type !== type || vu.point.distanceToSquared(vise.point) > 1.6e-5) {
      s.vu = { corps: info.corps, type, point: vise.point.clone(), info, t: maintenant, demande: 0 };
      return;
    }
    if (!vu.demande && maintenant - vu.t > 130 && maintenant - s.dernierEnvoi > 160 && maintenant > s.repos) {
      vu.demande = this.prochainId++;
      s.dernierEnvoi = maintenant;
      this.envoyer({ type: 'mesure', id: vu.demande, items: [this.element(info)] });
    }
  }

  /** Un point visé, comme NØDE CAD l'attend : face ou arête, corps, coordonnées. */
  element(p) {
    return { type: p.sorte === 'face' ? 'face' : 'edge', body: p.corps, point: p.local.toArray().map((v) => Math.round(v * 1e5) / 1e5) };
  }

  /**
   * Trace le cercle d'un trou ou d'un cylindre à la hauteur du point visé, et son diamètre qui
   * passe sous ce point. `rond` : { centre, axe, rayon } dans le repère de NØDE CAD, ou null.
   */
  tracerRond(rond, corps, local, cercle, diametre) {
    const e = rond ? this.corps(corps) : null;
    if (!e || !e.maillage.visible) {
      cercle.visible = false;
      diametre.visible = false;
      return;
    }
    const m = e.maillage.matrixWorld;
    // Le centre du cercle : sur l'axe, à la hauteur du point visé.
    const versPoint = this.v[5].copy(local).sub(rond.centre);
    const centre = this.v[6].copy(rond.centre).addScaledVector(rond.axe, versPoint.dot(rond.axe));
    const rayonne = versPoint.addScaledVector(rond.axe, -versPoint.dot(rond.axe));
    if (rayonne.lengthSq() < 1e-12) {
      // Le point visé est sur l'axe : n'importe quel diamètre fait l'affaire.
      rayonne.set(1, 0, 0).cross(rond.axe);
      if (rayonne.lengthSq() < 1e-6) rayonne.set(0, 1, 0).cross(rond.axe);
    }
    rayonne.setLength(rond.rayon);
    const a = this.v[7].copy(centre).add(rayonne).applyMatrix4(m);
    const b = this.v[4].copy(centre).sub(rayonne).applyMatrix4(m);
    diametre.visible = true;
    diametre.tendre(a, b);
    cercle.visible = true;
    cercle.position.copy(centre).applyMatrix4(m);
    cercle.quaternion.setFromUnitVectors(Z, this.v[5].copy(rond.axe).transformDirection(m));
    cercle.scale.setScalar(rond.rayon * m.getMaxScaleOnAxis());
  }

  // --- Les mesures posées ------------------------------------------------------------------------

  /** Pose un point ; au second, la cote est tracée. Chaque fois, NØDE CAD donne la mesure exacte. */
  placer(vise) {
    const p = { corps: vise.info.corps, sorte: vise.info.sorte, local: vise.info.local.clone(), normale: vise.info.normale, segment: vise.info.segment };
    // NØDE CAD mesure des faces et des arêtes : un point accroché à un sommet part comme l'arête
    // qui y passe. Entre deux sommets, la cote du maillage est déjà juste (ses sommets sont sur
    // les vraies arêtes) : pas besoin de demander.
    if (!this.enCours) {
      const m = { a: p, b: null, objets: this.creerObjets(), exact: null, resultat: null, attente: false, id: this.prochainId++ };
      this.mesures.push(m);
      this.enCours = m;
      // La sonde a peut-être déjà la réponse pour cet élément : pas besoin de redemander.
      const connu = this.sonde.resultat;
      if (connu?.brut && this.memeElement(connu, vise.info)) {
        m.resultat = connu.brut;
        m.exact = texteExact(connu.brut);
        m.rond = connu.rond;
      } else this.demanderExact(m, [p]);
    } else {
      const m = this.enCours;
      m.b = p;
      this.enCours = null;
      m.exact = null;
      m.resultat = null;
      m.rond = null;
      m.attente = false;
      if (m.a.sorte !== 'sommet' || p.sorte !== 'sommet') this.demanderExact(m, [m.a, p]);
    }
    this.signaler();
  }

  creerObjets() {
    const a = this.marque(CARMIN, 0.0045);
    const b = this.marque(CARMIN, 0.0045);
    const ligne = creerTrait(this.matCarmin);
    const axes = creerTrait(this.matVert);
    const rond = creerRond(this.matCarmin);
    const diametre = creerTrait(this.matCarmin);
    const texte = etiquette();
    texte.visible = false;
    this.groupe.add(a, b, ligne, axes, rond, diametre, texte);
    return { a, b, ligne, axes, rond, diametre, texte };
  }

  demanderExact(m, points) {
    m.exact = null;
    m.resultat = null;
    m.attente = true;
    const id = this.prochainId++;
    m.demande = id;
    this.envoyer({ type: 'mesure', id, items: points.map((p) => this.element(p)) });
  }

  /** La réponse du pont à une demande : mesure posée, sonde ou corps. */
  recevoirResultat(message) {
    const vu = this.sonde.vu;
    if (vu && vu.demande === message.id) {
      // Sans NØDE CAD (fichier seul, appli fermée) : la sonde se tait un moment au lieu d'insister.
      if (message.erreur) this.sonde.repos = performance.now() + 8000;
      const resume = message.erreur ? null : resumeElement(message.resultat);
      this.sonde.resultat = { ...this.signature(vu.info, message.erreur ? null : message.resultat), resume, brut: message.erreur ? null : message.resultat };
      return;
    }
    for (const [nom, c] of this.infosCorps) {
      if (c.demande !== message.id) continue;
      c.demande = 0;
      c.info = message.erreur ? null : (message.resultat?.bodies?.[0] ?? null);
      c.pret = true;
      if (!this.corps(nom)) this.infosCorps.delete(nom);
      return;
    }
    const m = this.mesures.find((x) => x.demande === message.id);
    if (!m) return;
    m.attente = false;
    m.resultat = message.erreur ? null : message.resultat;
    m.exact = message.erreur ? [`pas de mesure exacte (${message.erreur})`] : texteExact(message.resultat);
    m.rond = !m.b && m.resultat ? this.signature({ ...m.a, sorte: m.a.sorte }, m.resultat).rond : null;
    this.signaler();
  }

  /**
   * Les deux points les plus proches de deux éléments mesurés (repère de NØDE CAD), ou null :
   * [sur le premier, sur le second], dans this.v[5] et this.v[6].
   */
  temoins(m, r) {
    const mini = typeof r.distance_mm === 'number' ? r.distance_mm : null;
    if (mini === null) return null;
    if (triplet(r.from) && triplet(r.to)) {
      const de = this.v[5].fromArray(r.from);
      const vers = this.v[6].fromArray(r.to);
      if (Math.abs(de.distanceTo(vers) - mini) <= 1e-3 + mini * 1e-3) return [de, vers];
    }
    // Deux faces planes parallèles : le premier point posé, et son pied sur le plan de la seconde.
    const paralleles = typeof r.angle_deg === 'number' && (r.angle_deg < 0.05 || r.angle_deg > 179.95);
    if (paralleles && m.a.sorte === 'face' && m.b.sorte === 'face' && m.b.normale) {
      const de = this.v[5].copy(m.a.local);
      const vers = this.v[6].copy(de).addScaledVector(m.b.normale, -m.b.normale.dot(this.v[4].copy(de).sub(m.b.local)));
      if (Math.abs(de.distanceTo(vers) - mini) <= 1e-2 + mini * 1e-2) return [de, vers];
    }
    return null;
  }

  /** La distance entre deux points posés (mm, repère de NØDE CAD) et ses écarts. */
  ecart(m) {
    if (!m.b) return null;
    const d = m.b.local.clone().sub(m.a.local);
    return { distance: d.length(), delta: d.toArray() };
  }

  signaler() {
    const m = this.mesures.at(-1);
    if (!m) {
      this.surChangement(null, 0);
      return;
    }
    const e = this.ecart(m);
    this.surChangement({ distance: e ? e.distance : null, delta: e ? e.delta : [0, 0, 0], exact: m.exact, attente: m.attente }, this.mesures.length);
  }

  effacer() {
    for (const m of this.mesures) {
      for (const o of Object.values(m.objets)) {
        this.groupe.remove(o);
        // Les traits partagent leur matière (et les ronds leur forme tient en peu de chose).
        if (o.isLine2) {
          o.geometry.dispose();
          continue;
        }
        o.geometry?.dispose();
        o.material.map?.dispose();
        o.material.dispose();
      }
    }
    this.mesures = [];
    this.enCours = null;
    this.signaler();
  }

  /** À chaque image : les points, les traits et les cotes suivent la pièce (prise, agrandie, éclatée). */
  mettreAJour() {
    for (const m of this.mesures) {
      const { a, b, ligne, axes, rond, diametre, texte } = m.objets;
      const pa = this.versMonde(m.a, this.v[1]);
      const pb = m.b ? this.versMonde(m.b, this.v[2]) : null;
      a.visible = pa !== null;
      if (pa) a.position.copy(pa);
      b.visible = pb !== null;
      if (pb) b.position.copy(pb);
      const deux = pa !== null && pb !== null;
      ligne.visible = deux;
      axes.visible = false;
      let haut = '';
      let bas = '';
      if (deux) {
        const r = m.resultat;
        const resume = resumeEntreDeux(r);
        // Le trait de la cote : entre les deux points les plus proches (NØDE CAD les donne ; entre
        // deux faces parallèles, c'est le premier point et son pied sur l'autre face).
        const temoins = r ? this.temoins(m, r) : null;
        const de = temoins ? this.pointDuCorps(m.a.corps, temoins[0], this.v[5]) : null;
        const vers = de ? this.pointDuCorps(m.b.corps, temoins[1], this.v[6]) : null;
        const debut = vers ? de : pa;
        const fin = vers ? vers : pb;
        ligne.tendre(debut, fin);
        texte.position.copy(debut).add(fin).multiplyScalar(0.5);
        if (resume?.axes && triplet(r.center_from) && triplet(r.center_to)) {
          // Deux trous ou cylindres : le trait vert va d'un axe à l'autre, la cote est dessus.
          const ca = this.pointDuCorps(m.a.corps, this.v[5].fromArray(r.center_from), this.v[5]);
          const cb = this.pointDuCorps(m.b.corps, this.v[6].fromArray(r.center_to), this.v[6]);
          if (ca && cb) {
            axes.visible = true;
            axes.tendre(ca, cb);
            texte.position.copy(ca).add(cb).multiplyScalar(0.5);
          }
        }
        texte.position.y += 0.03;
        if (resume) {
          haut = resume.titre;
          bas = resume.detail;
        } else {
          const e = this.ecart(m);
          haut = `${chiffres(2).format(e.distance)} mm`;
          bas = m.attente ? '…' : `ΔX ${souple(1).format(Math.abs(e.delta[0]))} · ΔY ${souple(1).format(Math.abs(e.delta[1]))} · ΔZ ${souple(1).format(Math.abs(e.delta[2]))}`;
        }
        rond.visible = false;
        diametre.visible = false;
      } else if (pa && !m.b) {
        // Un seul élément : sa mesure reste en l'air, avec son cercle si c'est un rond.
        const resume = resumeElement(m.resultat);
        if (resume) {
          haut = resume.titre;
          bas = resume.detail;
        }
        texte.position.copy(pa);
        texte.position.y += 0.035;
        this.tracerRond(m.rond ?? null, m.a.corps, m.a.local, rond, diametre);
      } else {
        rond.visible = false;
        diametre.visible = false;
      }
      texte.visible = haut !== '';
      if (texte.visible) texte.montrer(haut, bas);
    }
  }

  // --- L'étiquette d'un corps ---------------------------------------------------------------------

  /**
   * Montre le nom, les dimensions, le volume et la masse d'un corps près du point visé (ou rien
   * si `e` est null). `e` : une entrée d'app.js ({ nom, cle, maillage }).
   */
  montrerCorps(e, point) {
    this.corpsTexte.visible = Boolean(e && point);
    if (!e || !point) return;
    let c = this.infosCorps.get(e.nom);
    if (!c || c.cle !== e.cle) {
      // Le volume et la masse viennent de NØDE CAD, une fois par forme de corps.
      c = { cle: e.cle, info: null, pret: false, demande: this.prochainId++ };
      this.infosCorps.set(e.nom, c);
      this.envoyer({ type: 'mesure', id: c.demande, corps: e.nom });
    }
    const g = e.maillage.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const t = g.boundingBox.getSize(this.v[4]);
    this.corpsTexte.position.copy(point);
    this.corpsTexte.position.y += 0.04;
    this.corpsTexte.montrer(e.nom, resumeCorps([t.x, t.y, t.z], c.info));
  }
}
