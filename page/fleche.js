// La flèche « la pièce est par là ».
//
// Quand la pièce sort du champ de vision (on s'est retourné, on l'a posée loin, on cherche où
// elle est), une petite flèche carmin apparaît vers le bord de la vue et montre de quel côté
// tourner la tête. Elle s'efface dès que la pièce revient devant soi.

import * as THREE from 'three';

const CARMIN = 0xef4a68;
/** Au-delà de cet angle entre le regard et la pièce, la flèche apparaît ; en deçà de l'autre, elle part. */
const ANGLE_MONTRER = THREE.MathUtils.degToRad(48);
const ANGLE_CACHER = THREE.MathUtils.degToRad(36);

export class Fleche {
  /** @param {THREE.Scene} scene */
  constructor(scene) {
    // Un chevron qui pointe vers +X, 6 cm de long.
    const forme = new THREE.Shape();
    forme.moveTo(0.033, 0);
    forme.lineTo(-0.022, 0.036);
    forme.lineTo(-0.008, 0);
    forme.lineTo(-0.022, -0.036);
    forme.closePath();
    this.maillage = new THREE.Mesh(
      new THREE.ShapeGeometry(forme),
      new THREE.MeshBasicMaterial({ color: CARMIN, transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false }),
    );
    this.maillage.renderOrder = 40;
    this.maillage.raycast = () => {};
    this.groupe = new THREE.Group();
    this.groupe.name = 'flèche vers la pièce';
    this.groupe.visible = false;
    this.groupe.add(this.maillage);
    scene.add(this.groupe);
    this.voulue = false;
    this.opacite = 0;
    this.temps = 0;
    this.place = false;
    this.tete = new THREE.Vector3();
    this.regard = new THREE.Vector3();
    this.vers = new THREE.Vector3();
    this.cote = new THREE.Vector3();
    this.haut = new THREE.Vector3();
    this.z = new THREE.Vector3();
    this.cible = new THREE.Vector3();
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
  }

  /**
   * À chaque image, dans le casque.
   * @param {number} dt
   * @param {THREE.Camera} camera la caméra du casque (position et regard)
   * @param {THREE.Vector3 | null} piece le centre de la pièce (monde), ou null pour cacher la flèche
   */
  mettreAJour(dt, camera, piece) {
    camera.getWorldPosition(this.tete);
    camera.getWorldDirection(this.regard);
    if (piece) {
      this.vers.copy(piece).sub(this.tete);
      const loin = this.vers.length();
      this.vers.normalize();
      const angle = this.regard.angleTo(this.vers);
      this.voulue = loin > 0.05 && (this.voulue ? angle > ANGLE_CACHER : angle > ANGLE_MONTRER);
    } else {
      this.voulue = false;
    }
    this.opacite += ((this.voulue ? 1 : 0) - this.opacite) * (1 - Math.exp(-dt * 8));
    this.groupe.visible = this.opacite > 0.02;
    if (!this.groupe.visible) {
      this.place = false;
      return;
    }
    // Le côté vers lequel tourner la tête : la direction de la pièce, ramenée dans le plan de la vue.
    this.cote.copy(this.vers).addScaledVector(this.regard, -this.regard.dot(this.vers));
    if (this.cote.lengthSq() < 1e-6) this.cote.set(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(this.q));
    this.cote.normalize();
    // À 60 cm devant soi, décalée de 24 cm vers la pièce (vers le bord de la vue), tournée vers les yeux.
    this.cible.copy(this.tete).addScaledVector(this.regard, 0.6).addScaledVector(this.cote, 0.24);
    const z = this.z.copy(this.regard).negate();
    this.haut.crossVectors(z, this.cote);
    this.q.setFromRotationMatrix(this.m4.makeBasis(this.cote, this.haut, z));
    if (!this.place) {
      this.groupe.position.copy(this.cible);
      this.groupe.quaternion.copy(this.q);
      this.place = true;
    } else {
      const k = 1 - Math.exp(-dt * 12);
      this.groupe.position.lerp(this.cible, k);
      this.groupe.quaternion.slerp(this.q, k);
    }
    // Elle pousse doucement vers la pièce, pour qu'on la remarque.
    this.temps += dt;
    this.maillage.position.x = 0.01 * Math.sin(this.temps * 6);
    this.maillage.material.opacity = 0.92 * this.opacite;
  }
}
