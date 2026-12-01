// L'assemblage qu'on démonte à la main (outil Éclater).
//
// Chaque corps a sa place dans la pièce : rassemblée, ou écartée du milieu par la vue éclatée.
// En mode Éclater, on pince un corps pour le sortir : il suit la main comme un objet réel, on le
// pose où l'on veut. Pendant qu'on le tient, un fantôme montre sa place ; ramené tout près, le
// fantôme s'allume et le corps s'y remet de lui-même quand on le lâche (« toc »). « Rassembler »,
// « À moitié » et « Éclater » remettent toutes les pièces déplacées à leur place.
//
// Rien de tout cela ne change la conception dans NØDE CAD : c'est une façon de regarder.

import * as THREE from 'three';

const CARMIN = 0xef4a68;
/** Un corps se prend quand on pince à moins de 2,5 cm de sa surface (ou dans sa boîte). */
const PRES = 0.025;
/** Lâché à moins de 3,5 cm et de 40° de sa place, un corps s'y remet tout seul. */
const AIMANT_DISTANCE = 0.035;
const AIMANT_ANGLE = THREE.MathUtils.degToRad(40);

const IDENTITE = new THREE.Quaternion();
const doux = (t) => 1 - (1 - t) ** 3;

export class Assemblage {
  /**
   * @param {object} o
   * @param {THREE.Object3D} o.centre le groupe des corps, dans le repère de NØDE CAD (mm)
   * @param {{decaler: (e: object) => void}} o.rendu le dessin des corps (page/rendu.js)
   * @param {() => Iterable<object>} o.corps les corps de la pièce affichée (entrées d'app.js)
   * @param {() => number} o.eclat l'écartement actuel de la vue éclatée (0 à 1)
   * @param {() => THREE.Vector3 | null} o.milieu le milieu de la pièce (mm), ou null sans pièce
   * @param {() => {toc: (force: number) => void} | null} [o.son] les petits sons (page/doigts.js)
   */
  constructor({ centre, rendu, corps, eclat, milieu, son }) {
    this.centre = centre;
    this.rendu = rendu;
    this.corps = corps;
    this.eclat = eclat;
    this.milieu = milieu;
    this.son = son ?? (() => null);
    this.retours = new Set(); // les corps qui reviennent à leur place
    this.prises = new Set(); // les corps tenus
    this.matFantome = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false });
    this.matFantomePres = new THREE.MeshBasicMaterial({ color: CARMIN, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false });
    this.v = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.q = new THREE.Quaternion();
    this.m4 = new THREE.Matrix4();
    this.m4b = new THREE.Matrix4();
    this.touche = {};
  }

  /** Y a-t-il quelque chose à démonter (au moins deux corps) ? */
  demontable() {
    let n = 0;
    for (const _ of this.corps()) if (++n >= 2) return true;
    return false;
  }

  /** Le nombre de corps déplacés à la main. */
  get deplaces() {
    let n = 0;
    for (const e of this.corps()) if (e.libre) n++;
    return n;
  }

  /** La place d'un corps dans la pièce (rassemblée ou éclatée), dans le repère de NØDE CAD. */
  place(e, cible) {
    const milieu = this.milieu();
    if (!milieu) return cible.set(0, 0, 0);
    return cible.copy(e.centre).sub(milieu).multiplyScalar(this.eclat() * 1.1);
  }

  /** L'écartement ou la pièce a changé : chaque corps qu'on n'a pas déplacé va à sa place. */
  appliquer() {
    for (const e of this.corps()) {
      if (e.libre || e.tenu || e.retour) continue;
      this.place(e, e.maillage.position);
      e.maillage.quaternion.identity();
      this.rendu.decaler(e);
    }
  }

  /**
   * Le corps que désigne une main : celui qu'elle touche presque (point de pincement tout près
   * de sa surface, ou dans sa boîte), sinon celui que touche son rayon. Ou null.
   */
  viser(raycaster, pince) {
    let meilleur = null;
    const maillages = [];
    for (const e of this.corps()) {
      const m = e.maillage;
      if (!m.visible || e.libere) continue;
      maillages.push(m);
      const g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      m.updateWorldMatrix(true, false);
      const echelle = m.matrixWorld.getMaxScaleOnAxis();
      const r = PRES / echelle;
      const local = this.v[0].copy(pince).applyMatrix4(this.m4.copy(m.matrixWorld).invert());
      if (g.boundingBox.distanceToPoint(local) > r) continue;
      const pres = g.boundsTree?.closestPointToPoint(local, this.touche, 0, r) ?? null;
      // La surface tout près d'abord ; sinon la main est dans la boîte : la plus petite gagne.
      let note;
      if (pres) note = pres.distance * echelle;
      else if (g.boundingBox.containsPoint(local)) note = PRES + g.boundingBox.getSize(this.v[1]).length() * echelle;
      else continue;
      if (!meilleur || note < meilleur.note) meilleur = { e, note };
    }
    if (meilleur) return { e: meilleur.e, point: pince.clone(), distance: 0 };
    if (!maillages.length) return null;
    raycaster.firstHitOnly = true;
    const t = raycaster.intersectObjects(maillages, false)[0];
    raycaster.firstHitOnly = false;
    if (!t) return null;
    for (const e of this.corps()) if (e.maillage === t.object) return { e, point: t.point, distance: t.distance };
    return null;
  }

  /** Une main prend un corps. Renvoie la prise : sa place dans la scène, que la main fait bouger. */
  prendre(e) {
    const prise = {
      e,
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      milieu: new THREE.Vector3(),
      avant: { position: e.maillage.position.clone(), quaternion: e.maillage.quaternion.clone(), libre: Boolean(e.libre) },
      pres: false,
      fantome: null,
    };
    if (e.retour) {
      this.retours.delete(e);
      e.retour = null;
    }
    e.tenu = true;
    e.libre = true;
    e.maillage.updateWorldMatrix(true, false);
    e.maillage.matrixWorld.decompose(prise.position, prise.quaternion, this.v[0]);
    // Le milieu du corps dans la scène : il tourne autour quand on le tient de loin.
    const g = e.maillage.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    g.boundingBox.getCenter(prise.milieu).applyMatrix4(e.maillage.matrixWorld);
    // Le fantôme : la forme du corps, à sa place dans la pièce.
    prise.fantome = new THREE.Mesh(g, this.matFantome);
    prise.fantome.name = `place de ${e.nom}`;
    prise.fantome.renderOrder = 5;
    prise.fantome.raycast = () => {};
    this.centre.add(prise.fantome);
    this.prises.add(prise);
    this.poser(prise);
    return prise;
  }

  /** La main a bougé : le corps va là où dit la prise (place dans la scène). */
  poser(prise) {
    const e = prise.e;
    if (e.libere) return;
    this.centre.updateWorldMatrix(true, false);
    const s = this.centre.matrixWorld.getMaxScaleOnAxis();
    this.m4.compose(prise.position, prise.quaternion, this.v[0].setScalar(s));
    this.m4b.copy(this.centre.matrixWorld).invert().multiply(this.m4);
    this.m4b.decompose(e.maillage.position, e.maillage.quaternion, this.v[0]);
    this.rendu.decaler(e);
    // Tout près de sa place ? Le fantôme s'allume : lâché là, le corps s'y remet.
    const place = this.place(e, this.v[1]);
    const loin = e.maillage.position.distanceTo(place) * s;
    const angle = 2 * Math.acos(Math.min(1, Math.abs(e.maillage.quaternion.w)));
    const pres = loin < AIMANT_DISTANCE && angle < AIMANT_ANGLE;
    if (pres && !prise.pres) this.son()?.toc(0.3);
    prise.pres = pres;
    prise.fantome.position.copy(place);
    prise.fantome.material = pres ? this.matFantomePres : this.matFantome;
  }

  /** La main lâche le corps. Renvoie vrai s'il se remet à sa place. */
  lacher(prise) {
    const e = prise.e;
    this.finir(prise);
    if (e.libere) return false;
    if (!prise.pres) return false;
    e.libre = false;
    this.retourner(e, 0.16);
    this.son()?.toc(0.9);
    return true;
  }

  /** La prise est annulée : le corps retourne là où il était avant qu'on le prenne. */
  annuler(prise) {
    const e = prise.e;
    this.finir(prise);
    if (e.libere) return;
    e.maillage.position.copy(prise.avant.position);
    e.maillage.quaternion.copy(prise.avant.quaternion);
    e.libre = prise.avant.libre;
    this.rendu.decaler(e);
  }

  finir(prise) {
    prise.e.tenu = false;
    prise.fantome?.removeFromParent();
    prise.fantome = null;
    this.prises.delete(prise);
  }

  /** Le corps glisse vers sa place (en `duree` secondes). */
  retourner(e, duree) {
    e.retour = { position: e.maillage.position.clone(), quaternion: e.maillage.quaternion.clone(), t: 0, duree };
    this.retours.add(e);
  }

  /** Toutes les pièces déplacées à la main reviennent à leur place. Renvoie leur nombre. */
  rassembler() {
    let n = 0;
    for (const e of this.corps()) {
      if (!e.libre || e.tenu) continue;
      e.libre = false;
      this.retourner(e, 0.45);
      n++;
    }
    return n;
  }

  /** À chaque image : les corps qui reviennent à leur place avancent. */
  mettreAJour(dt) {
    for (const e of this.retours) {
      const r = e.retour;
      if (!r || e.libere || e.tenu) {
        this.retours.delete(e);
        continue;
      }
      r.t = Math.min(1, r.t + dt / r.duree);
      const k = doux(r.t);
      e.maillage.position.lerpVectors(r.position, this.place(e, this.v[0]), k);
      e.maillage.quaternion.slerpQuaternions(r.quaternion, IDENTITE, k);
      this.rendu.decaler(e);
      if (r.t >= 1) {
        e.retour = null;
        this.retours.delete(e);
      }
    }
  }
}
