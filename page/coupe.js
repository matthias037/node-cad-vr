// Le plan de coupe dans le casque.
//
// Le plan coupe la pièce et ses arêtes (plans de découpe de three.js). Pour que la coupe montre
// de la matière pleine et pas une coque vide, chaque corps reçoit deux passes invisibles qui
// comptent, au gabarit (« stencil »), les faces avant et arrière derrière chaque pixel ; un
// carré de la couleur du corps est ensuite dessiné là où le compte dit « dedans » (même méthode
// que l'exemple webgl_clipping_stencil de three.js).
//
// Le plan suit un axe de NØDE CAD (X, Y ou Z) et une position (curseur du panneau Outils), et
// bouge avec la pièce. Pris à la main par son cadre, il devient libre et suit la main.
//
// Seuls les corps que le plan traverse reçoivent leurs passes et leur face pleine (testé à
// chaque image) : trois dessins de plus par corps coupé, aucun pour les autres.

import * as THREE from 'three';

const CARMIN = 0xef4a68;
/** Au-delà, les autres corps coupés restent creux (trop de dessins pour le casque). */
const MAX_CORPS_PLEINS = 48;
const _sphere = new THREE.Sphere();

function passesGabarit(geometrie, plan, ordre) {
  const base = new THREE.MeshBasicMaterial({ depthWrite: false, depthTest: false, colorWrite: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc });
  const arriere = base.clone();
  arriere.side = THREE.BackSide;
  arriere.clippingPlanes = [plan];
  arriere.stencilFail = arriere.stencilZFail = arriere.stencilZPass = THREE.IncrementWrapStencilOp;
  const avant = base.clone();
  avant.side = THREE.FrontSide;
  avant.clippingPlanes = [plan];
  avant.stencilFail = avant.stencilZFail = avant.stencilZPass = THREE.DecrementWrapStencilOp;
  base.dispose();
  return [arriere, avant].map((m) => {
    const maillage = new THREE.Mesh(geometrie, m);
    maillage.renderOrder = ordre;
    maillage.name = 'coupe (gabarit)';
    maillage.raycast = () => {};
    return maillage;
  });
}

export class Coupe {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {THREE.Object3D} o.centre le groupe de la pièce dans le repère de NØDE CAD (mm)
   * @param {() => THREE.Box3 | null} o.boite la boîte de la pièce (mm, repère de NØDE CAD)
   * @param {(positionMm: number|null) => void} o.surPosition la position du plan a changé (panneau)
   */
  constructor({ scene, centre, boite, surPosition }) {
    this.centre = centre;
    this.boite = boite;
    this.surPosition = surPosition;
    this.plan = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    this.actif = false;
    this.axe = 'x';
    this.inverse = false;
    this.fraction = 0.5;
    this.libre = false;
    this.pleins = new Map(); // maillage d'un corps → { passes, capuchon }
    this.materiaux = new Set();

    // Le cadre du plan : quatre bandes (on les vise pour prendre le plan) et un voile léger.
    this.poignee = new THREE.Group();
    this.poignee.name = 'plan de coupe';
    this.poignee.visible = false;
    const matCadre = new THREE.MeshBasicMaterial({ color: CARMIN, transparent: true, opacity: 0.85, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false });
    this.cadre = [0, 1, 2, 3].map(() => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), matCadre));
    this.voile = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: CARMIN, transparent: true, opacity: 0.07, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, toneMapped: false }),
    );
    this.voile.raycast = () => {};
    this.poignee.add(this.voile, ...this.cadre);
    scene.add(this.poignee);
    this.capuchons = new THREE.Group();
    this.capuchons.name = 'faces coupées';
    scene.add(this.capuchons);
    this.cote = 0.3;
    this.v = [0, 1, 2].map(() => new THREE.Vector3());
  }

  /** Les matériaux à couper (corps et arêtes). */
  suivreMateriaux(liste) {
    this.materiaux = new Set(liste);
    for (const m of this.materiaux) {
      m.clippingPlanes = this.actif ? [this.plan] : null;
      m.needsUpdate = true;
    }
  }

  activer(oui) {
    this.actif = oui;
    this.poignee.visible = oui;
    this.capuchons.visible = oui;
    for (const m of this.materiaux) {
      m.clippingPlanes = oui ? [this.plan] : null;
      m.needsUpdate = true;
    }
    // Les faces pleines s'allument ensuite, image par image, sur les corps que le plan traverse.
    if (!oui) for (const p of this.pleins.values()) this.montrerPleins(p, false);
    this.signaler();
  }

  choisirAxe(axe) {
    this.axe = axe;
    this.libre = false;
    this.fraction = 0.5;
    if (!this.actif) this.activer(true);
    this.signaler();
  }

  inverser() {
    if (this.libre) this.poignee.rotateY(Math.PI);
    else this.inverse = !this.inverse;
  }

  positionner(fraction) {
    this.fraction = fraction;
    this.libre = false;
    this.signaler();
  }

  /** Pris à la main : le plan garde sa place actuelle et suit désormais la poignée. */
  passerEnLibre() {
    this.libre = true;
    this.signaler();
  }

  signaler() {
    const b = this.boite();
    const i = { x: 0, y: 1, z: 2 }[this.axe];
    this.surPosition(b && !this.libre ? b.min.getComponent(i) + this.fraction * (b.max.getComponent(i) - b.min.getComponent(i)) : null);
  }

  /**
   * Un corps affiché (à appeler pour chacun) : ses passes et sa face pleine ne sont créées que le
   * jour où le plan le traverse.
   */
  preparerCorps(maillage, couleur, ordre) {
    const p = this.pleins.get(maillage);
    if (!p) {
      this.pleins.set(maillage, { maillage, couleur, ordre, passes: null, capuchon: null, actif: false });
      return;
    }
    // L'ordre de dessin d'un corps peut changer quand la pièce change : deux corps ne doivent
    // jamais mêler leurs passes.
    p.couleur = couleur;
    if (p.ordre !== ordre && p.passes) {
      for (const x of p.passes) x.renderOrder = 10 + 2 * ordre;
      p.capuchon.renderOrder = 11 + 2 * ordre;
    }
    p.ordre = ordre;
  }

  /** Allume ou éteint les passes et la face pleine d'un corps (créées à la première fois). */
  montrerPleins(p, oui) {
    if (!p.passes) {
      if (!oui) return;
      this.creerPleins(p);
    }
    for (const x of p.passes) x.visible = oui;
    p.capuchon.visible = oui;
    p.actif = oui;
  }

  creerPleins(p) {
    const { maillage, couleur, ordre } = p;
    p.passes = passesGabarit(maillage.geometry, this.plan, 10 + 2 * ordre);
    for (const x of p.passes) maillage.add(x);
    const capuchon = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshStandardMaterial({
        color: couleur.clone().multiplyScalar(0.82),
        metalness: 0.1,
        roughness: 0.7,
        side: THREE.DoubleSide,
        stencilWrite: true,
        stencilRef: 0,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.ReplaceStencilOp,
        stencilZFail: THREE.ReplaceStencilOp,
        stencilZPass: THREE.ReplaceStencilOp,
      }),
    );
    capuchon.renderOrder = 11 + 2 * ordre;
    capuchon.raycast = () => {};
    capuchon.onAfterRender = (renderer) => renderer.clearStencil();
    this.capuchons.add(capuchon);
    p.capuchon = capuchon;
  }

  /** Oublie les corps qui ne sont plus affichés. */
  garderSeulement(maillages) {
    const gardes = new Set(maillages);
    for (const [m, { passes, capuchon }] of this.pleins) {
      if (gardes.has(m)) continue;
      for (const p of passes ?? []) {
        m.remove(p);
        p.material.dispose();
      }
      if (capuchon) {
        this.capuchons.remove(capuchon);
        capuchon.geometry.dispose();
        capuchon.material.dispose();
      }
      this.pleins.delete(m);
    }
  }

  /** Ce que vise un rayon : le cadre du plan (pour le prendre) ; ou null. */
  viser(raycaster) {
    if (!this.actif) return null;
    const t = raycaster.intersectObjects(this.cadre, false)[0];
    return t ? { genre: 'plan', objet: this.poignee, point: t.point, distance: t.distance } : null;
  }

  /** À chaque image : le plan suit la pièce (ou la poignée, s'il est libre). */
  mettreAJour() {
    if (!this.actif) return;
    const b = this.boite();
    if (!b) return;
    this.centre.updateWorldMatrix(true, false);
    const m = this.centre.matrixWorld;
    const echelle = m.getMaxScaleOnAxis();
    const taille = b.getSize(this.v[0]);
    // Le cadre déborde un peu de la pièce.
    this.cote = Math.max(taille.x, taille.y, taille.z) * echelle * 1.25;
    if (!this.libre) {
      const i = { x: 0, y: 1, z: 2 }[this.axe];
      const normale = new THREE.Vector3().setComponent(i, this.inverse ? -1 : 1);
      const point = b.getCenter(this.v[1]);
      point.setComponent(i, b.min.getComponent(i) + this.fraction * (b.max.getComponent(i) - b.min.getComponent(i)));
      const pm = point.applyMatrix4(m);
      const nm = normale.transformDirection(m);
      this.poignee.position.copy(pm);
      this.poignee.lookAt(this.v[2].copy(pm).add(nm));
    }
    this.poignee.updateWorldMatrix(true, false);
    const n = new THREE.Vector3(0, 0, 1).transformDirection(this.poignee.matrixWorld);
    // Le côté gardé est celui où pointe la normale ; on coupe l'autre.
    this.plan.setFromNormalAndCoplanarPoint(n, this.poignee.position);
    const c = this.cote;
    const e = Math.max(0.006, c * 0.02);
    this.voile.scale.set(c, c, 1);
    const [haut, bas, gauche, droite] = this.cadre;
    haut.scale.set(c + e, e, 1);
    haut.position.set(0, c / 2, 0);
    bas.scale.set(c + e, e, 1);
    bas.position.set(0, -c / 2, 0);
    gauche.scale.set(e, c + e, 1);
    gauche.position.set(-c / 2, 0, 0);
    droite.scale.set(e, c + e, 1);
    droite.position.set(c / 2, 0, 0);
    // Les faces pleines, seulement pour les corps que le plan traverse : sur le plan, tournées
    // vers le côté coupé, assez grandes pour la pièce.
    let n2 = 0;
    for (const p of this.pleins.values()) {
      const m = p.maillage;
      let traverse = false;
      if (m.visible && n2 < MAX_CORPS_PLEINS) {
        const g = m.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        _sphere.copy(g.boundingSphere).applyMatrix4(m.matrixWorld);
        traverse = Math.abs(this.plan.distanceToPoint(_sphere.center)) < _sphere.radius;
      }
      if (traverse !== p.actif) this.montrerPleins(p, traverse);
      if (!traverse) continue;
      n2++;
      const capuchon = p.capuchon;
      capuchon.position.copy(this.poignee.position);
      capuchon.lookAt(this.v[2].copy(this.poignee.position).sub(n));
      capuchon.scale.set(c * 2, c * 2, 1);
    }
  }
}
