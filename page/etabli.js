// L'établi : les outils posés devant soi, comme de vrais objets. Il ne sert plus qu'avec les
// manettes : avec les mains, les outils sont dans le menu de la paume (page/paume.js), et rien ne
// suit plus la tête.
//
// Un plateau bas, incliné vers soi, à portée de main sans lever le bras (debout comme assis).
// Dix outils en relief y sont rangés : pied à coulisse (Mesurer), scie (Couper), pièces écartées
// (Éclater), œil (Corps), curseurs (Cotes), bloc et flèche (Tirer), crayon (Esquisser), foret
// (Percer), coin arrondi (Congé), arbre de construction (Arbre).
//
// - On prend un outil en le pinçant, en touchant sa case du bout de l'index, ou de loin avec le
//   rayon. L'outil pris se soulève et tourne doucement ; une petite copie flotte au dos de la
//   main qui l'a pris : on sait ce qu'on tient.
// - Reprendre le même outil le repose : on retrouve ses mains nues (Prendre).
// - L'établi reste là où il a été posé ; « Zéro » le remet devant soi.
//
// Tout le relief est dessiné en un seul appel (BatchedMesh), le plateau en un autre.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const OUTILS_ETABLI = ['mesurer', 'couper', 'eclater', 'corps', 'parametres', 'tirer', 'esquisse', 'percer', 'conge', 'arbre'];
export const NOMS_OUTILS = {
  prendre: 'Prendre',
  mesurer: 'Mesurer',
  couper: 'Couper',
  eclater: 'Éclater',
  corps: 'Corps',
  parametres: 'Cotes',
  tirer: 'Tirer',
  esquisse: 'Esquisser',
  percer: 'Percer',
  conge: 'Congé',
  arbre: 'Arbre',
};

const COLONNES = 5;
const RANGEES = 2;
const CASE = 0.092; // une case : 9,2 cm (bien plus que les 6,4 cm conseillés pour un doigt)
const MARGE = 0.014;
const LARGEUR = COLONNES * CASE + 2 * MARGE;
const HAUTEUR = RANGEES * CASE + 2 * MARGE;
const PX = 2000; // points du canevas par mètre
const POLICE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const GRIS = new THREE.Color(0xc9ced6);
const SOMBRE = new THREE.Color(0x4a5060);
const CARMIN = new THREE.Color(0xef4a68);
const BOIS = new THREE.Color(0xe6c79c);
const BLANC = new THREE.Color(0xf4f5f7);

// --- Les outils en relief (cotes en mm, vus de face) ---------------------------------------------

/** Une forme colorée, placée : prête à être soudée aux autres. */
function forme(geometrie, couleur, x = 0, y = 0, z = 0, tourner = null) {
  let g = geometrie.index ? geometrie.toNonIndexed() : geometrie;
  if (tourner) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...tourner)));
  g.translate(x, y, z);
  g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  const couleurs = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) couleur.toArray(couleurs, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(couleurs, 3));
  return g;
}
const boite = (l, h, p, couleur, x, y, z = 0, rz = 0) => forme(new THREE.BoxGeometry(l, h, p), couleur, x, y, z, rz ? [0, 0, rz] : null);
/** Un cylindre d'axe Y (ou X avec `couche`). */
const cylindre = (r, h, couleur, x, y, z = 0, couche = false, cotes = 20) => forme(new THREE.CylinderGeometry(r, r, h, cotes), couleur, x, y, z, couche ? [0, 0, Math.PI / 2] : null);
const cone = (r, h, couleur, x, y, z = 0, renverse = false, cotes = 20) => forme(new THREE.ConeGeometry(r, h, cotes), couleur, x, y, z, renverse ? [0, 0, Math.PI] : null);
const boule = (r, couleur, x, y, z = 0) => forme(new THREE.SphereGeometry(r, 20, 14), couleur, x, y, z);
const extrusion = (contour, profondeur, couleur, x = 0, y = 0) =>
  forme(new THREE.ExtrudeGeometry(contour, { depth: profondeur, bevelEnabled: false, curveSegments: 14 }), couleur, x, y, -profondeur / 2);

/** Tourne un outil entier autour de l'axe qui vient vers soi. */
function pencher(morceaux, angle) {
  const m = new THREE.Matrix4().makeRotationZ(angle);
  for (const g of morceaux) g.applyMatrix4(m);
  return morceaux;
}

const MODELES = {
  // Un pied à coulisse : la règle, le bec fixe, le coulisseau et son bec.
  mesurer: () => [boite(62, 7, 3, GRIS, 0, 12), boite(6, 30, 3, GRIS, -28, 0.5), boite(17, 13, 5, SOMBRE, 5, 12), boite(6, 22, 3.4, CARMIN, -0.5, -3.5)],
  // Une scie : la lame dentée et sa poignée.
  couper: () => {
    const lame = new THREE.Shape();
    lame.moveTo(-32, 7);
    lame.lineTo(12, 7);
    lame.lineTo(12, -9);
    for (let k = 0; k < 11; k++) {
      lame.lineTo(10 - k * 4, -5.5 - (k % 1));
      lame.lineTo(8 - k * 4, -9 + k * 0.42);
    }
    lame.lineTo(-32, -3.5);
    lame.closePath();
    return pencher([extrusion(lame, 1.8, GRIS), boite(18, 24, 7, CARMIN, 21, 0), boite(7, 10, 8, SOMBRE, 21, 0)], -0.2);
  },
  // Trois pièces qui s'écartent.
  eclater: () => [boite(44, 7, 24, GRIS, 0, -19), boite(28, 11, 16, SOMBRE, 0, -3), boite(14, 11, 12, CARMIN, 0, 16), boite(1.6, 46, 1.6, BLANC, 0, -1, -9)],
  // Un œil : montrer ou cacher un corps.
  corps: () => {
    const paupiere = (sens) => forme(new THREE.TorusGeometry(27, 2.4, 8, 24, Math.PI * 0.62), SOMBRE, 0, -sens * 17.5, 0, [0, 0, sens > 0 ? Math.PI * 0.19 : Math.PI * 1.19]);
    return [boule(11.5, BLANC, 0, 0), forme(new THREE.CylinderGeometry(6, 6, 3, 20), CARMIN, 0, 0, 10.4, [Math.PI / 2, 0, 0]), paupiere(1), paupiere(-1)];
  },
  // Trois curseurs.
  parametres: () => [
    cylindre(1.9, 50, GRIS, 0, 16, 0, true),
    cylindre(1.9, 50, GRIS, 0, 0, 0, true),
    cylindre(1.9, 50, GRIS, 0, -16, 0, true),
    boule(6.2, CARMIN, 11, 16),
    boule(6.2, SOMBRE, -13, 0),
    boule(6.2, SOMBRE, 4, -16),
  ],
  // Un bloc dont on tire le dessus.
  tirer: () => [boite(42, 17, 26, GRIS, 0, -16), cylindre(2.8, 22, CARMIN, 0, 5), cone(7.5, 13, CARMIN, 0, 22)],
  // Un crayon.
  esquisse: () =>
    pencher(
      [
        cylindre(4.6, 36, CARMIN, 0, 2, 0, false, 6),
        cylindre(4.9, 5, GRIS, 0, 22.5),
        cylindre(4.4, 5, SOMBRE, 0, 27.5),
        cone(4.6, 11, BOIS, 0, -21.5, 0, true),
        cone(1.9, 4.6, SOMBRE, 0, -24.7, 0, true),
      ],
      -0.62,
    ),
  // Un foret.
  percer: () => [
    cylindre(4.2, 18, SOMBRE, 0, 19),
    cylindre(4.9, 3.2, CARMIN, 0, 9.5),
    cylindre(4.2, 30, GRIS, 0, -7),
    boite(10.5, 2.4, 9.4, SOMBRE, 0, 3, 0, 0.62),
    boite(10.5, 2.4, 9.4, SOMBRE, 0, -7, 0, 0.62),
    boite(10.5, 2.4, 9.4, SOMBRE, 0, -17, 0, 0.62),
    cone(4.2, 7, GRIS, 0, -25.5, 0, true),
  ],
  // Un bloc au coin arrondi.
  conge: () => {
    const bloc = new THREE.Shape();
    bloc.moveTo(-21, -21);
    bloc.lineTo(21, -21);
    bloc.lineTo(21, 1);
    bloc.absarc(1, 1, 20, 0, Math.PI / 2, false);
    bloc.lineTo(-21, 21);
    bloc.closePath();
    return [extrusion(bloc, 15, GRIS), forme(new THREE.TorusGeometry(20.2, 1.9, 8, 18, Math.PI / 2), CARMIN, 1, 1, 7.5)];
  },
  // Un arbre de construction : un tronc et trois étapes.
  arbre: () => [
    boite(3, 40, 3, SOMBRE, -19, 0),
    ...[15, 0, -15].flatMap((y, k) => [boite(7, 3, 3, SOMBRE, -15, y), boite(30, 10, 5, k === 0 ? CARMIN : GRIS, 4, y)]),
  ],
};

/** La géométrie soudée d'un outil (mm). */
export function modeleOutil(id) {
  return mergeGeometries(MODELES[id](), false);
}

const doux = (t) => 1 - (1 - t) ** 3;

export class Etabli {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {() => string} o.mode l'outil choisi en ce moment
   * @param {(mode: string) => void} o.choisir prendre un outil (ou 'prendre' pour le reposer)
   * @param {import('./doigts.js').Doigts} o.doigts
   * @param {(x: number, z: number, yMin: number, yMax: number) => number | null} [o.surface] la hauteur
   *   d'une vraie table sous ce point, entre ces deux hauteurs (page/salle.js), ou null
   * @param {() => ({point: THREE.Vector3, rayon: number} | null)} [o.eviter] la pièce, que l'établi
   *   ne doit pas cacher (il se met de côté)
   * @param {() => boolean} [o.aCote] l'établi doit se tenir de côté (une machine est au sol, devant soi)
   * @param {() => THREE.Vector3[]} [o.obstacles] où sont les panneaux ouverts
   */
  constructor({ scene, mode, choisir, doigts, surface, eviter, aCote, obstacles, sol }) {
    /** La hauteur du vrai sol (page/salle.js), ou rien : le zéro du casque. */
    this.sol = sol ?? null;
    /** Où sont les panneaux ouverts (l'établi ne se met pas devant eux). */
    this.obstacles = obstacles ?? null;
    this.mode = mode;
    this.choisir = choisir;
    this.doigts = doigts;
    this.surface = surface ?? null;
    /** La pièce à ne pas cacher : { point, rayon } (ou null : elle bouge, elle est trop grande). */
    this.eviter = eviter ?? null;
    /** L'établi doit-il se tenir de côté (une machine est posée au sol, devant soi) ? */
    this.aCote = aCote ?? null;
    this.decale = 0;
    /** L'établi est-il posé sur une vraie table ? */
    this.surTable = false;
    this.groupe = new THREE.Group();
    this.groupe.name = 'établi';
    this.groupe.visible = false;
    scene.add(this.groupe);
    /** L'établi est-il montré ? (avec les manettes seulement : voir app.js) */
    this.voulu = false;
    /** Revient-il devant soi quand on se tourne ? Non : un menu qui suit la tête gêne plus qu'il n'aide. */
    this.suivre = false;
    this.pose = false;
    this.canevas = document.createElement('canvas');
    this.canevas.width = Math.round(LARGEUR * PX);
    this.canevas.height = Math.round(HAUTEUR * PX);
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.plateau = new THREE.Mesh(new THREE.PlaneGeometry(LARGEUR, HAUTEUR), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }));
    this.plateau.name = 'plateau de l’établi';
    this.plateau.renderOrder = 18;
    this.groupe.add(this.plateau);

    // Les outils : une case sur le plateau et une copie pour la main, chacun.
    const modeles = OUTILS_ETABLI.map((id) => modeleOutil(id));
    const sommets = modeles.reduce((s, g) => s + g.attributes.position.count, 0);
    this.relief = new THREE.BatchedMesh(OUTILS_ETABLI.length * 2, sommets, 0, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.48 }));
    this.relief.name = 'outils de l’établi';
    this.relief.frustumCulled = false;
    this.relief.perObjectFrustumCulled = false;
    this.relief.sortObjects = false;
    this.relief.raycast = () => {};
    scene.add(this.relief);
    this.cases = OUTILS_ETABLI.map((id, k) => {
      const geometrie = this.relief.addGeometry(modeles[k]);
      const copie = this.relief.addInstance(geometrie);
      this.relief.setVisibleAt(copie, false);
      return {
        id,
        instance: this.relief.addInstance(geometrie),
        copie,
        // Le milieu de la case sur le plateau (mètres, repère du plateau).
        x: -LARGEUR / 2 + MARGE + ((k % COLONNES) + 0.5) * CASE,
        y: HAUTEUR / 2 - MARGE - (Math.floor(k / COLONNES) + 0.5) * CASE + 0.008,
        leve: 0, // 0 posé, 1 survolé, 2 pris (lissé)
        tour: 0,
      };
    });
    for (const g of modeles) g.dispose();

    this.survol = null;
    this.survolRayon = null;
    /** La main qui a pris l'outil ('left' ou 'right'), pour y accrocher sa petite copie. */
    this.main = null;
    this.cle = null;
    this.anim = 0;
    this.temps = 0;
    this.horsVue = 0;
    this.cibleP = new THREE.Vector3();
    this.cibleQ = new THREE.Quaternion();
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.v = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.e = new THREE.Euler();
    /** La surface tactile du plateau, pour page/doigts.js. */
    this.cible = {
      maillage: () => this.plateau,
      actif: () => this.groupe.visible && this.anim > 0.8,
      toucher: (phase, uv) => {
        const id = uv ? this.outilSous(uv) : null;
        if (phase === 'appui' && id) this.prendre(id, null);
      },
      survol: (uv) => ['etabli', this.outilSous(uv)],
    };
  }

  /** L'outil de la case sous un endroit du plateau (coordonnées de texture), ou null. */
  outilSous(uv) {
    const x = (uv.x - 0.5) * LARGEUR;
    const y = (uv.y - 0.5) * HAUTEUR;
    return this.cases.find((c) => Math.abs(x - c.x) < CASE / 2 && Math.abs(y - c.y + 0.008) < CASE / 2)?.id ?? null;
  }

  /** Ce que vise un rayon sur l'établi : une case (ou le plateau, entre deux cases). */
  viser(raycaster) {
    if (!this.groupe.visible) return null;
    const t = raycaster.intersectObject(this.plateau, false)[0];
    if (!t) return null;
    return { genre: 'etabli', outil: this.outilSous(t.uv), objet: this.groupe, point: t.point, distance: t.distance };
  }

  /** L'outil qu'une main pince (elle le saisit), ou null. `p` : le point de pincement. */
  sousPince(p) {
    if (!this.groupe.visible || this.anim < 0.8) return null;
    const local = this.plateau.worldToLocal(this.v[0].copy(p));
    if (local.z < -0.03 || local.z > 0.09) return null;
    return this.cases.find((c) => Math.hypot(local.x - c.x, local.y - c.y) < CASE * 0.55)?.id ?? null;
  }

  /** Prend l'outil `id` ; le même une seconde fois : on le repose. `main` : 'left', 'right' ou null. */
  prendre(id, main) {
    // Pincer un outil fait aussi passer le bout de l'index par sa case : un seul geste, une seule prise.
    const maintenant = performance.now();
    if (maintenant - (this.dernierePrise ?? -1e9) < 450) return;
    this.dernierePrise = maintenant;
    const repose = this.mode() === id;
    this.main = repose ? null : (main ?? this.main ?? this.doigts.mains.find((d) => d.suivi && d.pres)?.cote ?? null);
    this.choisir(repose ? 'prendre' : id);
    this.doigts.son[repose ? 'relache' : 'pop']();
  }

  /** L'établi devant soi : bas, incliné vers les yeux, plus près et plus haut quand on est assis. */
  viserPlace(tete, avant, manettes) {
    const devant = Math.atan2(-avant.x, -avant.z) - (manettes ? THREE.MathUtils.degToRad(34) : 0);
    this.viserVers(tete, devant);
    this.decale = 0;
    // Il cacherait la pièce (posée sur une table, plus bas que lui) : il se met de côté, à droite,
    // ou à gauche si la pièce est elle-même à droite. De côté aussi devant une machine posée au
    // sol : on la vise et on la pince sans rien entre elle et soi.
    if (!this.aCote?.() && !this.cache(tete, this.cibleP)) return;
    // À 60° de là où l'on regarde, à droite d'abord ; sinon à gauche ; sinon plus loin à droite.
    // La bonne place ne cache pas la pièce et ne tombe pas sur un panneau ouvert.
    const face = Math.atan2(-avant.x, -avant.z);
    const places = [
      [1, 60],
      [-1, 60],
      [1, 88],
    ];
    let choix = null;
    for (const [cote, angle] of places) {
      this.viserVers(tete, face - cote * THREE.MathUtils.degToRad(angle));
      const cachee = this.cache(tete, this.cibleP);
      const libre = !(this.obstacles?.() ?? []).some((o) => Math.hypot(o.x - this.cibleP.x, o.z - this.cibleP.z) < 0.42 && Math.abs(o.y - this.cibleP.y) < 0.5);
      if (!cachee && libre) {
        choix = [cote, angle];
        break;
      }
      // À défaut de mieux : la première place qui ne cache pas la pièce.
      if (!cachee) choix ??= [cote, angle];
    }
    choix ??= places[0];
    this.decale = choix[0];
    this.viserVers(tete, face - choix[0] * THREE.MathUtils.degToRad(choix[1]));
  }

  /**
   * Est-on assis ? La tête à moins de 1,32 m du sol. Le sol est celui que le casque a scanné quand
   * il le donne : sur un vrai casque, le zéro des hauteurs peut être à 35 cm du vrai sol.
   */
  assis(tete) {
    return tete.y - (this.sol?.() ?? 0) < 1.32;
  }

  /** Le plateau en `p` cacherait-il la pièce, vue de la tête ? */
  cache(tete, p) {
    const piece = this.eviter?.();
    if (!piece) return false;
    const vers = this.v[0].copy(piece.point).sub(tete);
    const l2 = vers.lengthSq();
    if (l2 < 1e-6) return false;
    // Le point du regard (de la tête à la pièce) le plus proche du milieu du plateau.
    const t = this.v[1].copy(p).sub(tete).dot(vers) / l2;
    if (t <= 0.05 || t >= 0.95) return false;
    // Le plateau est large (49 cm) et bas (21 cm, penché) ; la pièce paraît d'autant plus petite qu'elle est loin.
    const ecart = this.v[1].copy(tete).addScaledVector(vers, t).sub(p);
    const marge = Math.min(piece.rayon, 0.15) * t;
    return Math.hypot(ecart.x, ecart.z) < LARGEUR / 2 + marge && Math.abs(ecart.y) < 0.14 + marge;
  }

  /** L'établi dans cette direction (un cap autour de la tête), posé sur une vraie table s'il y en a une. */
  viserVers(tete, lacet) {
    const assis = this.assis(tete);
    const loin = assis ? 0.34 : 0.38;
    this.cibleP.set(tete.x - Math.sin(lacet) * loin, tete.y - (assis ? 0.35 : 0.45), tete.z - Math.cos(lacet) * loin);
    // Le plateau regarde les yeux, sans se coucher tout à fait : on voit bien le relief des outils.
    const orienter = () => {
      this.m4.lookAt(this.v[0].set(tete.x, tete.y - 0.1, tete.z), this.cibleP, this.v[1].set(0, 1, 0));
      this.cibleQ.setFromRotationMatrix(this.m4);
    };
    orienter();
    // Une vraie table juste là, à portée de main : l'établi se pose dessus (son bord du bas la touche).
    // (Pas plus de 80 cm sous les yeux : debout devant un bureau bas, il reste en l'air, plus près.)
    const table = this.surface?.(this.cibleP.x, this.cibleP.z, tete.y - 0.8, tete.y - 0.22) ?? null;
    this.surTable = table !== null;
    if (table === null) return;
    for (let k = 0; k < 2; k++) {
      this.cibleP.y = table + 0.008 + (HAUTEUR / 2) * this.v[2].set(0, 1, 0).applyQuaternion(this.cibleQ).y;
      orienter();
    }
  }

  /** Pose l'établi devant soi, tout de suite. */
  placer(tete, avant, manettes = false) {
    this.viserPlace(tete, avant, manettes);
    this.groupe.position.copy(this.cibleP);
    this.groupe.quaternion.copy(this.cibleQ);
    this.pose = true;
    this.horsVue = 0;
  }

  montrer(oui) {
    this.voulu = oui;
    if (oui) this.anim = Math.min(this.anim, 0.2);
  }

  cacher() {
    this.groupe.visible = false;
    this.relief.visible = false;
    this.pose = false;
  }

  /**
   * À chaque image, dans le casque.
   * @param {number} dt
   * @param {THREE.Vector3} tete la tête
   * @param {THREE.Vector3} avant où elle regarde (à plat, normalisé)
   * @param {boolean} manettes on joue avec les manettes
   * @param {string | null} survolRayon la case que vise un rayon
   */
  mettreAJour(dt, tete, avant, manettes, survolRayon) {
    const visible = this.voulu;
    this.anim = THREE.MathUtils.clamp(this.anim + (visible ? dt : -dt) / 0.25, 0, 1);
    this.groupe.visible = this.relief.visible = this.anim > 0.01;
    if (!this.groupe.visible) return;
    if (!this.pose) this.placer(tete, avant, manettes);
    // (S'il devait suivre : sorti de la vue ou trop loin, il reviendrait devant soi après un instant.)
    const vers = this.v[0].copy(this.groupe.position).sub(tete);
    const plat = Math.hypot(vers.x, vers.z);
    const angle = Math.abs(Math.atan2(vers.x * avant.z - vers.z * avant.x, vers.x * avant.x + vers.z * avant.z));
    // (Posé sur une vraie table, il y reste quelle que soit la hauteur de la tête.)
    const loin = plat > 0.72 || plat < 0.16 || (!this.surTable && Math.abs(tete.y - this.groupe.position.y - (this.assis(tete) ? 0.35 : 0.45)) > 0.2);
    this.horsVue = this.suivre && (angle > THREE.MathUtils.degToRad(manettes ? 95 : 72) || loin) ? this.horsVue + dt : 0;
    if (this.horsVue > (loin ? 0.8 : 2.2)) {
      this.viserPlace(tete, avant, manettes);
      this.suit = true;
    }
    // Le casque vient de donner (ou de retirer) la table qui est dessous : l'établi s'y pose (ou en repart).
    this.tempsTable = (this.tempsTable ?? 0) + dt;
    if (this.surface && this.tempsTable > 0.7 && !this.suit) {
      this.tempsTable = 0;
      const p = this.groupe.position;
      const dessous = this.surface(p.x, p.z, tete.y - 0.8, tete.y - 0.22) !== null;
      if (dessous !== this.surTable) {
        this.viserPlace(tete, avant, manettes);
        this.suit = true;
      }
    }
    // La pièce vient d'être posée derrière lui (sur une table, plus bas), ou elle y a glissé : il
    // se met de côté. Pas plus d'une fois toutes les deux secondes, et seulement si sa nouvelle
    // place est vraiment ailleurs : il ne tourne pas autour de soi sans fin.
    const gene = this.aCote?.() ? this.decale === 0 : this.cache(tete, this.groupe.position);
    this.tempsCache = gene ? (this.tempsCache ?? 0) + dt : 0;
    this.reposCache = Math.max(0, (this.reposCache ?? 0) - dt);
    if (this.tempsCache > 0.5 && this.reposCache === 0 && !this.suit) {
      this.tempsCache = 0;
      this.reposCache = 2;
      this.viserPlace(tete, avant, manettes);
      this.suit = this.groupe.position.distanceToSquared(this.cibleP) > 0.0025;
    }
    if (this.suit) {
      const k = 1 - Math.exp(-dt * 5);
      this.groupe.position.lerp(this.cibleP, k);
      this.groupe.quaternion.slerp(this.cibleQ, k);
      if (this.groupe.position.distanceToSquared(this.cibleP) < 1e-6) {
        this.suit = false;
        this.horsVue = 0;
      }
    }
    this.groupe.scale.setScalar(0.85 + 0.15 * doux(this.anim));
    this.groupe.updateMatrixWorld(true);

    // Le plateau : redessiné seulement quand l'outil pris ou survolé change.
    const mode = this.mode();
    this.survol = survolRayon ?? this.doigts.survols.get('etabli') ?? this.pincePres();
    const cle = `${mode}|${this.survol}`;
    if (cle !== this.cle) {
      this.cle = cle;
      this.dessiner(mode);
    }

    // Le relief : chaque outil au-dessus de sa case ; survolé, il se soulève ; pris, il flotte et tourne.
    // Rien ne bouge (aucun outil pris ni survolé, établi immobile) : rien à renvoyer au casque.
    const pose = `${this.groupe.position.x},${this.groupe.position.y},${this.groupe.position.z},${this.groupe.quaternion.x},${this.groupe.quaternion.w},${this.groupe.scale.x}`;
    const calme = mode === 'prendre' && !this.survol && pose === this.poseDessinee && this.cases.every((c) => c.leve < 1e-3 && Math.abs(c.tour) < 1e-3);
    this.poseDessinee = pose;
    if (calme) return;
    this.temps += dt;
    const k = 1 - Math.exp(-dt * 12);
    const echelle = this.groupe.scale.x * 0.001;
    for (const c of this.cases) {
      const pris = c.id === mode;
      c.leve += ((pris ? 2 : c.id === this.survol ? 1 : 0) - c.leve) * k;
      c.tour = pris ? c.tour + dt * 0.9 : c.tour * (1 - k);
      const haut = 0.014 + 0.012 * Math.min(1, c.leve) + 0.022 * Math.max(0, c.leve - 1);
      this.v[1].set(c.x, c.y, haut).applyMatrix4(this.groupe.matrixWorld);
      this.q.copy(this.groupe.quaternion).multiply(this.q0(0, Math.sin(c.tour) * 0.5, 0));
      const taille = echelle * (1 + 0.1 * Math.min(1, c.leve)) * doux(this.anim);
      this.relief.setMatrixAt(c.instance, this.m4.compose(this.v[1], this.q, this.v[2].setScalar(taille)));
      // La petite copie au dos de la main qui tient l'outil.
      const d = pris && this.main ? this.doigts.main(this.main) : null;
      const montre = Boolean(d?.suivi && d.paume.ok);
      if (montre !== c.copieVisible) {
        c.copieVisible = montre;
        this.relief.setVisibleAt(c.copie, montre);
      }
      if (montre) {
        this.v[1].copy(d.paume.centre).addScaledVector(d.paume.normale, -0.05);
        this.m4.lookAt(tete, this.v[1], this.v[3].set(0, 1, 0));
        this.relief.setMatrixAt(c.copie, this.m4.compose(this.v[1], this.q.setFromRotationMatrix(this.m4), this.v[2].setScalar(0.00042)));
      }
    }
  }

  q0(x, y, z) {
    return (this.qTemp ??= new THREE.Quaternion()).setFromEuler(this.e.set(x, y, z));
  }

  /** L'outil qu'une main pas encore pincée approche (pour l'éclairer avant le geste). */
  pincePres() {
    for (const d of this.doigts.mains) {
      if (!d.suivi || !d.pinceOk || d.ecart > 0.06) continue;
      const id = this.sousPince(d.pince);
      if (id) return id;
    }
    return null;
  }

  dessiner(mode) {
    const c = this.canevas.getContext('2d');
    const L = this.canevas.width;
    const H = this.canevas.height;
    c.clearRect(0, 0, L, H);
    c.beginPath();
    c.roundRect(3, 3, L - 6, H - 6, 46);
    c.fillStyle = 'rgba(16, 18, 24, 0.82)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    c.stroke();
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    for (const k of this.cases) {
      const x = (k.x + LARGEUR / 2) * PX;
      const y = (HAUTEUR / 2 - k.y + 0.008) * PX;
      const t = CASE * PX - 16;
      const pris = k.id === mode;
      const survole = k.id === this.survol;
      c.beginPath();
      c.roundRect(x - t / 2, y - t / 2, t, t, 30);
      c.fillStyle = pris ? 'rgba(239, 74, 104, 0.9)' : survole ? 'rgba(239, 74, 104, 0.3)' : 'rgba(255, 255, 255, 0.07)';
      c.fill();
      c.lineWidth = survole || pris ? 5 : 2;
      c.strokeStyle = pris ? '#ffd0d9' : survole ? '#ef4a68' : 'rgba(255, 255, 255, 0.18)';
      c.stroke();
      c.fillStyle = '#ffffff';
      // 15 mm de haut : lisible d'un coup d'œil à 60 cm.
      c.font = `600 31px ${POLICE}`;
      c.fillText(NOMS_OUTILS[k.id], x, y + t / 2 - 11);
    }
    this.texture.needsUpdate = true;
  }
}
