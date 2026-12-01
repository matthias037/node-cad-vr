// L'écran du stand : ce que fait le visiteur dans le casque, montré au public sur un écran.
//
// Dans le casque, la page résume une douzaine de fois par seconde ce qu'on y voit (lireMiroir) :
// comment la pièce est tournée et agrandie, l'écartement de la vue éclatée, les corps cachés ou
// sortis à la main, le plan de coupe, l'outil choisi, et où sont les doigts par rapport à la
// pièce. Le pont le fait suivre aux pages ouvertes avec « ?stand » dans l'adresse, qui montrent
// la même pièce, tournée pareil, avec les mains du visiteur en fils de lumière (MainsFantomes).

import * as THREE from 'three';

/** Les 25 articulations d'une main, dans l'ordre de WebXR. */
export const ARTICULATIONS = ['wrist'];
for (const doigt of ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']) {
  const os = doigt === 'thumb' ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip'] : ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
  for (const o of os) ARTICULATIONS.push(`${doigt}-${o}`);
}
/** Les os : du poignet au bout de chaque doigt (paires d'articulations). */
const OS = [];
for (const [debut, n] of [[1, 4], [5, 5], [10, 5], [15, 5], [20, 5]]) {
  OS.push([0, debut]);
  for (let k = 0; k < n - 1; k++) OS.push([debut + k, debut + k + 1]);
}

const Y = new THREE.Vector3(0, 1, 0);
const arrondi = (x, d) => Math.round(x * d) / d;

/**
 * Ce qu'on voit dans le casque, en peu de mots, pour l'écran du stand.
 * @param {object} o
 * @param {THREE.Object3D} o.support la pièce (ce que les mains déplacent)
 * @param {THREE.Camera} o.camera la tête du visiteur
 * @param {Iterable<any>} o.corps les corps de la pièce (entrées d'app.js)
 * @param {string} o.mode l'outil choisi
 * @param {boolean} o.mains le visiteur joue avec les mains (et pas les manettes)
 * @param {number} o.eclat l'écartement de la vue éclatée (0 à 1)
 * @param {Iterable<string>} o.caches les noms des corps cachés
 * @param {{actif: boolean, axe: string, fraction: number, inverse: boolean}} o.coupe le plan de coupe
 * @param {{mains: any[]}} o.doigts les doigts suivis (page/doigts.js)
 */
export function lireMiroir({ support, camera, corps, mode, mains, eclat, caches, coupe, doigts }) {
  const v = new THREE.Vector3();
  // La pièce comme la voit le visiteur : on retire le tour que fait sa tête.
  camera.getWorldDirection(v);
  const lacet = Math.atan2(-v.x, -v.z);
  const q = new THREE.Quaternion().setFromAxisAngle(Y, -lacet).multiply(support.quaternion);
  const libres = [];
  for (const e of corps) {
    if (!(e.libre || e.tenu || e.retour) || libres.length >= 24) continue;
    const p = e.maillage.position;
    const r = e.maillage.quaternion;
    libres.push([e.nom, arrondi(p.x, 100), arrondi(p.y, 100), arrondi(p.z, 100), arrondi(r.x, 1e4), arrondi(r.y, 1e4), arrondi(r.z, 1e4), arrondi(r.w, 1e4)]);
  }
  support.updateWorldMatrix(true, false);
  const lesDoigts = doigts.mains.map((d) => {
    if (!d.suivi) return null;
    const points = [];
    for (const nom of ARTICULATIONS) {
      const j = d.main.joints?.[nom];
      if (!j) return null;
      support.worldToLocal(j.getWorldPosition(v));
      points.push(arrondi(v.x, 1e4), arrondi(v.y, 1e4), arrondi(v.z, 1e4));
    }
    return { p: points, pince: d.ecart < 0.016 };
  });
  return {
    type: 'miroir',
    xr: true,
    mode,
    mains,
    q: q.toArray().map((x) => arrondi(x, 1e4)),
    s: arrondi(support.scale.x, 1e3),
    e: arrondi(eclat, 1e3),
    caches: [...caches].slice(0, 60),
    libres,
    coupe: coupe.actif ? [coupe.axe, arrondi(coupe.fraction, 1e3), coupe.inverse ? 1 : 0] : null,
    doigts: lesDoigts,
  };
}

/** Les deux mains du visiteur sur l'écran du stand : des points aux articulations, des traits entre. */
export class MainsFantomes {
  /** @param {THREE.Scene} scene */
  constructor(scene) {
    this.points = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, toneMapped: false }), 50);
    this.points.count = 0;
    this.points.frustumCulled = false;
    this.traits = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(OS.length * 2 * 2 * 3), 3)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, toneMapped: false }),
    );
    this.traits.frustumCulled = false;
    this.traits.geometry.setDrawRange(0, 0);
    // Le point de pincement, carmin quand le visiteur pince.
    this.pinces = [0, 1].map(() => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.009, 16, 12), new THREE.MeshBasicMaterial({ color: 0xef4a68, toneMapped: false }));
      m.visible = false;
      scene.add(m);
      return m;
    });
    for (const o of [this.points, this.traits]) {
      o.raycast = () => {};
      scene.add(o);
    }
    this.m4 = new THREE.Matrix4();
    this.v = [0, 1].map(() => new THREE.Vector3());
    this.monde = new Float32Array(25 * 3);
  }

  /**
   * Montre les mains reçues du casque (`doigts` du miroir, ou null), placées par rapport à la
   * pièce de cet écran (`support`).
   */
  montrer(doigts, support) {
    let n = 0;
    let t = 0;
    const pos = this.traits.geometry.attributes.position;
    support.updateWorldMatrix(true, false);
    (doigts ?? []).forEach((main, i) => {
      this.pinces[i].visible = false;
      if (!main || main.p.length !== 75) return;
      for (let k = 0; k < 25; k++) {
        const p = this.v[0].fromArray(main.p, k * 3).applyMatrix4(support.matrixWorld);
        p.toArray(this.monde, k * 3);
        // Les bouts des doigts un peu plus gros que les autres articulations.
        const bout = k === 4 || k === 9 || k === 14 || k === 19 || k === 24;
        this.points.setMatrixAt(n++, this.m4.makeScale(bout ? 0.006 : 0.004, bout ? 0.006 : 0.004, bout ? 0.006 : 0.004).setPosition(p));
      }
      for (const [a, b] of OS) {
        pos.setXYZ(t++, this.monde[a * 3], this.monde[a * 3 + 1], this.monde[a * 3 + 2]);
        pos.setXYZ(t++, this.monde[b * 3], this.monde[b * 3 + 1], this.monde[b * 3 + 2]);
      }
      if (main.pince) {
        this.pinces[i].visible = true;
        this.pinces[i].position.fromArray(this.monde, 4 * 3).add(this.v[1].fromArray(this.monde, 9 * 3)).multiplyScalar(0.5);
      }
    });
    this.points.count = n;
    this.points.instanceMatrix.needsUpdate = true;
    pos.needsUpdate = true;
    this.traits.geometry.setDrawRange(0, t);
  }

  cacher() {
    this.points.count = 0;
    this.traits.geometry.setDrawRange(0, 0);
    for (const p of this.pinces) p.visible = false;
  }
}
