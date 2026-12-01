// La visite : entrer dans la pièce, agrandie en géant.
//
// « Visiter » (menu de la paume) : un court fondu au noir, comme un clignement d'yeux, et la pièce
// est devenue une salle de plusieurs mètres ; l'endroit qu'on visait est juste devant soi. La
// pièce reste droite (son haut vers le haut). On s'y déplace en tirant l'espace : pincer dans le
// vide et ramener la main ; à deux mains, on tourne autour de soi et on change encore la taille.
// Tous les outils marchent dedans (mesurer un alésage de l'intérieur, par exemple).
//
// Une petite carte flotte au-dessus de l'établi : la boîte de la pièce, et un point carmin là où
// l'on est, avec un trait vers où l'on regarde. « Sortir » ramène la pièce comme elle était.
//
// La vue de l'utilisateur ne bouge jamais toute seule : c'est la pièce qui bouge, et seulement
// quand la main la tire. Le saut d'échelle se fait dans le noir (pas de zoom vu de face).

import * as THREE from 'three';

/** La plus grande dimension de la pièce, en visite (mètres). */
const TAILLE_VISITE = 6;
const CARTE = 0.1; // la plus grande dimension de la petite carte (mètres)
const HAUT = new THREE.Vector3(0, 1, 0);

/** Ne garde d'une orientation que son tour autour de la verticale. */
export function lacetSeul(q, cible = new THREE.Quaternion()) {
  const avant = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  // Une pièce couchée (son avant pointe en l'air) : on prend son côté à la place.
  if (Math.hypot(avant.x, avant.z) < 0.2) avant.set(1, 0, 0).applyQuaternion(q);
  return cible.setFromAxisAngle(HAUT, Math.atan2(avant.x, avant.z));
}

export class Visite {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {THREE.Object3D} o.support ce que les mains déplacent (la pièce)
   * @param {THREE.Object3D} o.centre le groupe de la pièce dans le repère de NØDE CAD (mm)
   * @param {() => THREE.Box3 | null} o.boite la boîte de la pièce (mm)
   * @param {() => number} o.taille la plus grande dimension affichée de la pièce (mètres)
   * @param {(active: boolean) => void} [o.surChangement] on vient d'entrer ou de sortir
   */
  constructor({ scene, support, centre, boite, taille, surChangement }) {
    this.support = support;
    this.centre = centre;
    this.boite = boite;
    this.taille = taille;
    this.surChangement = surChangement ?? (() => {});
    this.active = false;
    this.retour = null; // la place de la pièce avant la visite
    this.saut = null; // ce qui se fera dans le noir
    this.noir = 0; // 0 : on voit ; 1 : noir complet
    this.sens = 0;
    // Le clignement : une boule noire autour de la tête, le temps du saut.
    this.voile = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }),
    );
    this.voile.renderOrder = 1000;
    this.voile.visible = false;
    this.voile.frustumCulled = false;
    this.voile.raycast = () => {};
    scene.add(this.voile);
    // La petite carte : la boîte de la pièce, soi (point carmin), son regard (trait).
    this.carte = new THREE.Group();
    this.carte.name = 'carte de la visite';
    this.carte.visible = false;
    this.cadre = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, toneMapped: false }));
    this.sol = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, toneMapped: false }),
    );
    this.moi = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 14, 10), new THREE.MeshBasicMaterial({ color: 0xef4a68, toneMapped: false }));
    this.regard = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]),
      new THREE.LineBasicMaterial({ color: 0xef4a68, toneMapped: false }),
    );
    for (const o of [this.cadre, this.sol, this.moi, this.regard]) {
      o.raycast = () => {};
      this.carte.add(o);
    }
    scene.add(this.carte);
    this.v = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.q = new THREE.Quaternion();
    this.m4 = new THREE.Matrix4();
  }

  /** Un saut est-il en cours (on ne voit rien un instant) ? */
  get enSaut() {
    return this.sens !== 0;
  }

  /**
   * Entre dans la pièce. `point` : l'endroit de la pièce (monde) qui viendra devant soi, ou null
   * pour son milieu.
   */
  entrer(tete, avant, point) {
    const boite = this.boite();
    if (this.active || this.enSaut || !boite) return false;
    const s = this.support;
    this.retour = { position: s.position.clone(), quaternion: s.quaternion.clone(), echelle: s.scale.x };
    s.updateWorldMatrix(true, true);
    // Le point de la pièce qui viendra devant soi, dans le repère du support (avant le saut).
    const local = s.worldToLocal(point ? point.clone() : boite.getCenter(new THREE.Vector3()).applyMatrix4(this.centre.matrixWorld));
    const echelle = THREE.MathUtils.clamp((s.scale.x * TAILLE_VISITE) / Math.max(this.taille(), 1e-6), 0.02, 60);
    const quaternion = lacetSeul(s.quaternion);
    const devant = tete.clone().addScaledVector(avant, 1).setY(tete.y - 0.15);
    this.saut = { position: devant.sub(local.multiplyScalar(echelle).applyQuaternion(quaternion)), quaternion, echelle, active: true };
    this.sens = 1;
    return true;
  }

  /** Sort de la pièce : elle revient où elle était. */
  sortir() {
    if (!this.active || this.enSaut || !this.retour) return false;
    this.saut = { ...this.retour, active: false };
    this.sens = 1;
    return true;
  }

  /** Sort tout de suite, sans fondu (remise à zéro, fin de séance). */
  quitter() {
    this.sens = 0;
    this.noir = 0;
    this.saut = null;
    this.voile.visible = false;
    this.carte.visible = false;
    if (!this.active) return;
    this.active = false;
    this.surChangement(false);
  }

  /**
   * À chaque image, dans le casque.
   * @param {number} dt
   * @param {THREE.Vector3} tete
   * @param {THREE.Vector3} avant où regarde la tête (à plat)
   * @param {THREE.Vector3 | null} ancre où poser la petite carte (au-dessus du menu de la paume, ou
   *   de l'établi avec les manettes), ou null : pas de carte (rien ne suit la tête)
   */
  mettreAJour(dt, tete, avant, ancre) {
    if (this.sens) {
      // On ferme les yeux (0,12 s), la pièce saute, on les rouvre (0,22 s).
      this.noir = THREE.MathUtils.clamp(this.noir + (this.sens > 0 ? dt / 0.12 : -dt / 0.22), 0, 1);
      if (this.sens > 0 && this.noir >= 1) {
        const { position, quaternion, echelle, active } = this.saut;
        this.support.position.copy(position);
        this.support.quaternion.copy(quaternion);
        this.support.scale.setScalar(echelle);
        this.saut = null;
        this.active = active;
        this.sens = -1;
        this.surChangement(active);
      } else if (this.sens < 0 && this.noir <= 0) this.sens = 0;
      this.voile.visible = this.noir > 0;
      this.voile.material.opacity = this.noir;
      this.voile.position.copy(tete);
    }
    const boite = this.active && ancre ? this.boite() : null;
    this.carte.visible = Boolean(boite);
    if (!boite) return;
    // La carte a l'orientation de la pièce ; sa plus grande dimension fait 10 cm.
    const taille = boite.getSize(this.v[0]);
    const k = CARTE / Math.max(taille.x, taille.y, taille.z, 1e-6);
    this.centre.updateWorldMatrix(true, false);
    this.carte.quaternion.setFromRotationMatrix(this.m4.extractRotation(this.centre.matrixWorld));
    this.carte.position.copy(ancre);
    this.cadre.scale.copy(taille).multiplyScalar(k);
    this.sol.scale.set(taille.x * k, taille.y * k, 1);
    this.sol.position.set(0, 0, (-taille.z * k) / 2);
    // Soi : la tête dans le repère de la pièce, ramenée à la taille de la carte (elle peut sortir un peu de la boîte).
    const milieu = boite.getCenter(this.v[1]);
    const ici = this.centre.worldToLocal(this.v[2].copy(tete)).sub(milieu).multiplyScalar(k);
    const limite = CARTE * 0.9;
    ici.set(THREE.MathUtils.clamp(ici.x, -limite, limite), THREE.MathUtils.clamp(ici.y, -limite, limite), THREE.MathUtils.clamp(ici.z, -limite, limite));
    this.moi.position.copy(ici);
    const vers = this.v[3].copy(avant).applyQuaternion(this.q.copy(this.carte.quaternion).invert());
    this.regard.position.copy(ici);
    this.regard.quaternion.setFromUnitVectors(this.v[1].set(0, 0, 1), vers.normalize());
    this.regard.scale.setScalar(0.02);
  }
}
