// Le dessin des corps de la pièce.
//
// Groupé (par défaut) : tous les corps opaques en un seul appel de dessin (BatchedMesh de
// three.js), les transparents en un appel par opacité, toutes les arêtes en un seul trait. Le
// casque perd beaucoup de temps à chaque appel de dessin : une machine de 400 corps passe de
// 1 470 appels par image à une dizaine. Chaque corps garde son propre maillage pour viser (rayons,
// mesure, coupe) ; ce maillage est rangé dans un calque que la caméra ne dessine pas.
//
// Séparé (« ?groupe=0 » dans l'adresse, pour comparer ou dépanner) : un maillage et un trait par
// corps, comme dans les premières versions.
//
// Les deux font la même chose pour app.js : nouveauCorps, mettreAJour (la liste des corps de la
// pièce affichée), decaler (le corps a bougé : vue éclatée, pièce déplacée à la main ; sa place
// et son orientation sont lues dans `e.maillage`), montrer (corps caché ou non), teinter (corps
// qui brille), briller (toute la pièce), materiaux (pour le plan de coupe).

import * as THREE from 'three';

/** Le calque des maillages qui servent à viser sans être dessinés (les calques 1 et 2 sont aux yeux). */
export const CALQUE_VISEE = 10;
/** Le calque de ce qui fait de l'ombre sur le présentoir : les corps dessinés (page/presentoir.js). */
export const CALQUE_OMBRE = 11;

const CARMIN = new THREE.Color(0xef4a68);
const NOIR_ARETES = 0x0e1014;
/** En comparaison avec la vraie pièce, les faces ne gardent que cette part de leur opacité. */
const VOILE = 0.3;
/** Place réservée en plus quand un lot est (re)construit, pour les corps qui arriveront. */
const MARGE = 1.5;
/** Le maillage pour viser n'est jamais dessiné ; sa matière dit seulement « les deux faces ». */
const MATIERE_VISEE = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

const _m4 = new THREE.Matrix4();
const _couleur = new THREE.Color();
const _un = new THREE.Vector3(1, 1, 1);

/** La place d'un corps dans la pièce (décalage et orientation de son maillage). */
const matricePose = (e) => _m4.compose(e.maillage.position, e.maillage.quaternion, _un);

function matiereCorps(opacite, couleur = 0xffffff) {
  const transparent = opacite < 0.999;
  return new THREE.MeshStandardMaterial({
    color: couleur,
    metalness: 0.2,
    roughness: 0.48,
    side: THREE.DoubleSide,
    transparent,
    opacity: opacite,
    depthWrite: !transparent,
    // Un seul passage pour les deux faces : sinon three.js dessine un corps transparent en deux
    // fois et change sa matière entre les deux, ce qui lui fait tout recalculer à chaque image.
    forceSinglePass: true,
    // Les faces reculent un peu : les arêtes noires restent devant.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

/** Le lot d'un corps : les opaques ensemble, les transparents par opacité. */
function cleLot(opacite) {
  return opacite < 0.999 ? `transparent:${opacite.toFixed(2)}` : 'opaque';
}

// --- Groupé ----------------------------------------------------------------------------------------

/** Des corps de même matière, dessinés en un seul appel. */
class Lot {
  constructor(cle, opacite) {
    this.cle = cle;
    this.opacite = opacite;
    this.transparent = opacite < 0.999;
    this.materiau = matiereCorps(opacite);
    this.maillage = null;
    this.entrees = new Set();
  }

  /**
   * La vue de comparaison avec la vraie pièce (page/reel.js) : 'transparent' (on voit à travers),
   * 'aretes' (les faces disparaissent), ou rien de spécial (null, 'plein').
   */
  estomper(vue) {
    const m = this.materiau;
    const opacite = this.opacite * (vue === 'transparent' ? VOILE : 1);
    const transparent = opacite < 0.999;
    if (m.transparent !== transparent) m.needsUpdate = true;
    m.transparent = transparent;
    m.opacity = opacite;
    m.depthWrite = !transparent;
    if (this.maillage) {
      this.maillage.sortObjects = transparent;
      this.maillage.visible = vue !== 'aretes';
    }
  }

  /** Repart de zéro avec ces corps (et de la place pour d'autres). */
  construire(entrees, parent) {
    let sommets = 0;
    let indices = 0;
    for (const e of entrees) {
      sommets += e.maillage.geometry.attributes.position.count;
      indices += e.maillage.geometry.index.count;
    }
    const ancien = this.maillage;
    const m = new THREE.BatchedMesh(Math.ceil(entrees.length * MARGE) + 8, Math.ceil(sommets * MARGE) + 1024, Math.ceil(indices * MARGE) + 3072, this.materiau);
    m.name = this.transparent ? 'corps transparents' : 'corps';
    // La boîte du lot ne suivrait pas les corps écartés : on le dessine toujours (il est devant soi).
    m.frustumCulled = false;
    m.perObjectFrustumCulled = false;
    // Les transparents se dessinent du plus loin au plus proche ; les opaques n'en ont pas besoin.
    m.sortObjects = this.transparent;
    m.layers.enable(CALQUE_OMBRE);
    m.raycast = () => {};
    this.maillage = m;
    this.entrees = new Set();
    for (const e of entrees) this.ajouterDedans(e);
    parent.add(m);
    if (ancien) {
      ancien.removeFromParent();
      ancien.dispose();
    }
  }

  ajouterDedans(e) {
    const m = this.maillage;
    e.idGeo = m.addGeometry(e.maillage.geometry);
    e.idInst = m.addInstance(e.idGeo);
    e.lot = this;
    this.entrees.add(e);
    m.setColorAt(e.idInst, _couleur.copy(e.couleur).lerp(CARMIN, e.teinte ?? 0));
    m.setMatrixAt(e.idInst, matricePose(e));
    m.setVisibleAt(e.idInst, e.maillage.visible);
  }

  retirer(e) {
    this.maillage.deleteGeometry(e.idGeo);
    this.entrees.delete(e);
    e.lot = null;
  }

  /** Reste-t-il la place d'ajouter ces corps (en tassant le lot si besoin) ? */
  aDeLaPlace(ajouts) {
    let sommets = 0;
    let indices = 0;
    for (const e of ajouts) {
      sommets += e.maillage.geometry.attributes.position.count;
      indices += e.maillage.geometry.index.count;
    }
    const m = this.maillage;
    const tient = () => m.maxInstanceCount - m.instanceCount >= ajouts.length && m.unusedVertexCount >= sommets && m.unusedIndexCount >= indices;
    if (tient()) return true;
    m.optimize();
    return tient();
  }

  liberer() {
    this.maillage?.removeFromParent();
    this.maillage?.dispose();
    this.materiau.dispose();
  }
}

/**
 * Toutes les arêtes en un seul trait. Chaque sommet sait à quel corps il appartient ; une petite
 * texture donne pour chaque corps (deux cases) son décalage, s'il est montré, et son orientation.
 */
class AretesGroupees {
  constructor() {
    this.uniformes = { decalages: { value: null } };
    this.materiau = new THREE.LineBasicMaterial({ color: NOIR_ARETES });
    this.materiau.onBeforeCompile = (shader) => {
      shader.uniforms.decalages = this.uniformes.decalages;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float corps;\nuniform highp sampler2D decalages;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  int iCorps = int(corps + 0.5) * 2;
  int largeurDecalages = textureSize(decalages, 0).x;
  vec4 decalage = texelFetch(decalages, ivec2(iCorps % largeurDecalages, iCorps / largeurDecalages), 0);
  vec4 tour = texelFetch(decalages, ivec2((iCorps + 1) % largeurDecalages, (iCorps + 1) / largeurDecalages), 0);
  transformed += 2.0 * cross(tour.xyz, cross(tour.xyz, transformed) + tour.w * transformed);
  transformed += decalage.xyz;`,
        )
        // Corps caché : ses arêtes partent hors de la vue (rien n'est dessiné).
        .replace('#include <fog_vertex>', '#include <fog_vertex>\n  if (decalage.w < 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
    };
    this.materiau.customProgramCacheKey = () => 'aretes-groupees-2';
    this.lignes = new THREE.LineSegments(new THREE.BufferGeometry(), this.materiau);
    this.lignes.name = 'arêtes';
    this.lignes.frustumCulled = false;
    this.lignes.raycast = () => {};
    this.texture = null;
  }

  /** Repart de la liste des corps : un seul tableau de segments, et la texture des décalages. */
  reconstruire(entrees) {
    let n = 0;
    for (const e of entrees) n += e.aretes.length;
    const positions = new Float32Array(n);
    const corps = new Float32Array(n / 3);
    let k = 0;
    entrees.forEach((e, i) => {
      e.indice = i;
      positions.set(e.aretes, k);
      corps.fill(i, k / 3, (k + e.aretes.length) / 3);
      k += e.aretes.length;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('corps', new THREE.BufferAttribute(corps, 1));
    this.lignes.geometry.dispose();
    this.lignes.geometry = g;
    this.lignes.visible = n > 0;
    // Deux cases par corps, côte à côte : la largeur est paire.
    const largeur = Math.max(2, Math.min(1024, entrees.length * 2));
    const hauteur = Math.max(1, Math.ceil((entrees.length * 2) / largeur));
    if (!this.texture || this.texture.image.width !== largeur || this.texture.image.height !== hauteur) {
      this.texture?.dispose();
      this.texture = new THREE.DataTexture(new Float32Array(largeur * hauteur * 4), largeur, hauteur, THREE.RGBAFormat, THREE.FloatType);
      this.uniformes.decalages.value = this.texture;
    }
    for (const e of entrees) this.ecrire(e);
  }

  ecrire(e) {
    if (!this.texture || e.indice === undefined) return;
    const d = this.texture.image.data;
    const j = e.indice * 8;
    const p = e.maillage.position;
    const q = e.maillage.quaternion;
    d[j] = p.x;
    d[j + 1] = p.y;
    d[j + 2] = p.z;
    d[j + 3] = e.maillage.visible ? 1 : 0;
    d[j + 4] = q.x;
    d[j + 5] = q.y;
    d[j + 6] = q.z;
    d[j + 7] = q.w;
    this.texture.needsUpdate = true;
  }
}

export class RenduGroupe {
  /** @param {THREE.Object3D} parent le groupe de la pièce, dans le repère de NØDE CAD (mm) */
  constructor(parent) {
    this.parent = parent;
    this.groupe = true;
    this.lots = new Map();
    /** Change à chaque fois qu'un corps arrive, part, bouge ou se cache (pour l'ombre du présentoir). */
    this.version = 0;
    this.aretes = new AretesGroupees();
    parent.add(this.aretes.lignes);
    this.entrees = [];
  }

  /** Le corps `c` (paquet du pont) : son maillage pour viser, pas encore dessiné. */
  nouveauCorps(c, geometrie, couleur) {
    const maillage = new THREE.Mesh(geometrie, MATIERE_VISEE);
    maillage.layers.set(CALQUE_VISEE);
    maillage.name = c.nom;
    return {
      maillage,
      materiau: null,
      lignes: null,
      cleLot: cleLot(c.opacite),
      liberer() {
        geometrie.disposeBoundsTree?.();
        geometrie.dispose();
      },
    };
  }

  /** La pièce affichée est maintenant ces corps (dans cet ordre). */
  mettreAJour(entrees) {
    this.version++;
    const nouvelles = new Set(entrees);
    for (const e of this.entrees) {
      if (nouvelles.has(e)) continue;
      e.lot?.retirer(e);
      e.maillage.removeFromParent();
    }
    const parLot = new Map();
    for (const e of entrees) {
      if (!parLot.has(e.cleLot)) parLot.set(e.cleLot, []);
      parLot.get(e.cleLot).push(e);
      if (e.maillage.parent !== this.parent) this.parent.add(e.maillage);
    }
    for (const [cle, lot] of this.lots) {
      if (parLot.has(cle)) continue;
      lot.liberer();
      this.lots.delete(cle);
    }
    for (const [cle, liste] of parLot) {
      let lot = this.lots.get(cle);
      if (!lot) {
        lot = new Lot(cle, liste[0].opacite);
        this.lots.set(cle, lot);
        lot.construire(liste, this.parent);
        continue;
      }
      const ajouts = liste.filter((e) => e.lot !== lot);
      if (ajouts.length === 0) continue;
      if (lot.aDeLaPlace(ajouts)) for (const e of ajouts) lot.ajouterDedans(e);
      else lot.construire(liste, this.parent);
    }
    this.aretes.reconstruire(entrees);
    this.entrees = entrees;
    // Les lots refaits gardent la vue de comparaison en cours.
    if (this.vue) for (const lot of this.lots.values()) lot.estomper(this.vue);
  }

  /**
   * Comparer avec la vraie pièce (page/reel.js) : 'transparent' (les faces à 30 %), 'aretes' (les
   * arêtes seules), 'plein' ou null (comme d'habitude). Les arêtes passent au carmin : on les voit
   * sur une pièce en métal comme sur une table sombre.
   */
  estomper(vue) {
    this.vue = vue ?? null;
    this.version++;
    for (const lot of this.lots.values()) lot.estomper(this.vue);
    this.aretes.materiau.color.set(this.vue === 'transparent' || this.vue === 'aretes' ? CARMIN : NOIR_ARETES);
  }

  /** Le corps a bougé (vue éclatée, pièce déplacée à la main) : `e.maillage` dit où il est. */
  decaler(e) {
    this.version++;
    e.lot?.maillage.setMatrixAt(e.idInst, matricePose(e));
    this.aretes.ecrire(e);
  }

  /** `e.maillage.visible` a changé. */
  montrer(e) {
    this.version++;
    e.lot?.maillage.setVisibleAt(e.idInst, e.maillage.visible);
    this.aretes.ecrire(e);
  }

  /** Un corps qui brille : 0 sa couleur, 1 tout carmin. */
  teinter(e, k) {
    e.teinte = k;
    e.lot?.maillage.setColorAt(e.idInst, _couleur.copy(e.couleur).lerp(CARMIN, k));
  }

  /** Toute la pièce brille un peu (la main peut la prendre). */
  briller(k) {
    for (const lot of this.lots.values()) lot.materiau.emissive.copy(CARMIN).multiplyScalar(k);
  }

  /** Les matières que le plan de coupe doit couper. */
  materiaux() {
    return [...[...this.lots.values()].map((l) => l.materiau), this.aretes.materiau];
  }
}

// --- Séparé ----------------------------------------------------------------------------------------

export class RenduSepare {
  constructor(parent) {
    this.parent = parent;
    this.groupe = false;
    this.matAretes = new THREE.LineBasicMaterial({ color: NOIR_ARETES });
    this.entrees = [];
    this.lueur = 0;
    this.version = 0;
  }

  nouveauCorps(c, geometrie, couleur) {
    const materiau = matiereCorps(c.opacite, couleur);
    materiau.emissive.copy(CARMIN).multiplyScalar(this.lueur);
    const maillage = new THREE.Mesh(geometrie, materiau);
    maillage.name = c.nom;
    maillage.layers.enable(CALQUE_OMBRE);
    let lignes = null;
    if (c.donnees.aretes.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(c.donnees.aretes, 3));
      lignes = new THREE.LineSegments(g, this.matAretes);
      lignes.name = `${c.nom} (arêtes)`;
      lignes.raycast = () => {};
    }
    return {
      maillage,
      materiau,
      lignes,
      cleLot: null,
      liberer() {
        geometrie.disposeBoundsTree?.();
        geometrie.dispose();
        materiau.dispose();
        lignes?.geometry.dispose();
      },
    };
  }

  mettreAJour(entrees) {
    this.version++;
    const nouvelles = new Set(entrees);
    for (const e of this.entrees) {
      if (nouvelles.has(e)) continue;
      e.maillage.removeFromParent();
      e.lignes?.removeFromParent();
    }
    for (const e of entrees) {
      if (e.maillage.parent !== this.parent) this.parent.add(e.maillage);
      if (e.lignes && e.lignes.parent !== this.parent) this.parent.add(e.lignes);
    }
    this.entrees = entrees;
    if (this.vue) this.estomper(this.vue);
  }

  /** Comparer avec la vraie pièce : voir RenduGroupe.estomper. */
  estomper(vue) {
    this.vue = vue ?? null;
    this.version++;
    for (const e of this.entrees) {
      const m = e.materiau;
      const opacite = e.opacite * (this.vue === 'transparent' ? VOILE : 1);
      const transparent = opacite < 0.999;
      if (m.transparent !== transparent) m.needsUpdate = true;
      m.transparent = transparent;
      m.opacity = opacite;
      m.depthWrite = !transparent;
      // Les faces disparaissent sans que le corps cesse d'être visé (mesure, outils).
      m.colorWrite = this.vue !== 'aretes';
      if (this.vue === 'aretes') m.depthWrite = false;
    }
    this.matAretes.color.set(this.vue === 'transparent' || this.vue === 'aretes' ? CARMIN : NOIR_ARETES);
  }

  decaler(e) {
    this.version++;
    e.lignes?.position.copy(e.maillage.position);
    e.lignes?.quaternion.copy(e.maillage.quaternion);
  }

  montrer(e) {
    this.version++;
    if (e.lignes) e.lignes.visible = e.maillage.visible;
  }

  teinter(e, k) {
    e.teinte = k;
    e.materiau.emissive.copy(CARMIN).multiplyScalar(Math.max(k, this.lueur));
  }

  briller(k) {
    this.lueur = k;
    for (const e of this.entrees) this.teinter(e, e.teinte ?? 0);
  }

  materiaux() {
    return [...this.entrees.map((e) => e.materiau), this.matAretes];
  }
}
