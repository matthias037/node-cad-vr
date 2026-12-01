// La vraie salle : ce que le casque sait de la pièce où l'on est.
//
// Le Quest connaît la table, le sol, les murs et le plafond une fois la pièce scannée (réglages du
// casque : « Configuration de l'espace »). La page les reçoit comme des surfaces planes : un
// contour, une place, une étiquette (« table », « wall »…). Ici, on les range par genre et on
// répond aux questions simples : quelle table est sous ce point ? à quelle hauteur ? où sont les
// murs ? Rien n'est dessiné dans le casque, sauf le contour d'une table quand la pièce s'en
// approche (page/reel.js) ; « ?salle=voir » montre toutes les surfaces, pour vérifier le scan.
//
// Sans scan, une table peut être donnée à la main : on la touche du bout de l'index (page/reel.js).

import * as THREE from 'three';

/** Le point (x, z) est-il dans le polygone `poly` ([[x, z], …]) ? */
export function dansPolygone(poly, x, z) {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) dedans = !dedans;
  }
  return dedans;
}

/** La distance de (x, z) au bord du polygone le plus proche. */
export function distanceAuBord(poly, x, z) {
  let d2 = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const [bx, bz] = poly[i];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const ex = ax + t * dx - x;
    const ez = az + t * dz - z;
    d2 = Math.min(d2, ex * ex + ez * ez);
  }
  return Math.sqrt(d2);
}

/** Positif : (x, z) est dedans, à cette distance du bord. Négatif : dehors, à cette distance. */
export function marge(poly, x, z) {
  const d = distanceAuBord(poly, x, z);
  return dansPolygone(poly, x, z) ? d : -d;
}

/** Ramène (x, z) dans le polygone, à `retrait` du bord au moins, en glissant vers son milieu. */
export function ramener(poly, x, z, retrait = 0) {
  if (marge(poly, x, z) >= retrait) return [x, z];
  let mx = 0;
  let mz = 0;
  for (const [px, pz] of poly) {
    mx += px;
    mz += pz;
  }
  mx /= poly.length;
  mz /= poly.length;
  if (marge(poly, mx, mz) < retrait) return [mx, mz];
  let bas = 0;
  let haut = 1;
  for (let k = 0; k < 24; k++) {
    const t = (bas + haut) / 2;
    if (marge(poly, x + (mx - x) * t, z + (mz - z) * t) >= retrait) haut = t;
    else bas = t;
  }
  return [x + (mx - x) * haut, z + (mz - z) * haut];
}

const MURS = new Set(['wall', 'door', 'window', 'wall art', 'screen']);
const COULEURS = { sol: 0x30353f, table: 0xb9905c, mur: 0x7d8ca6, plafond: 0x30353f };
const OPACITES = { sol: 0.55, table: 0.8, mur: 0.2, plafond: 0 };

const _v = new THREE.Vector3();

export class Salle {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {boolean} [o.voir] dessiner toutes les surfaces (essais, vérification du scan)
   */
  constructor({ scene, voir = false }) {
    this.groupe = new THREE.Group();
    this.groupe.name = 'vraie salle';
    scene.add(this.groupe);
    this.voir = voir;
    /** Les surfaces connues : { sorte: 'sol' | 'table' | 'mur' | 'plafond', y, centre, normale, poly, … } */
    this.plans = [];
    this.parSource = new Map();
    this.session = null;
    /** Le casque donne-t-il ses surfaces à la page ? */
    this.dispo = false;
    this.scanDemande = false;
    this.images = 0;
    this.lueurs = new Map();
  }

  /** On entre dans le casque. */
  entrer(session) {
    this.session = session ?? null;
    this.dispo = Boolean(session?.enabledFeatures?.includes('plane-detection'));
    this.scanDemande = false;
    this.images = 0;
  }

  /** On sort du casque : tout est oublié. */
  sortir() {
    for (const p of [...this.plans]) this.retirer(p);
    this.session = null;
    this.dispo = false;
  }

  /** Le casque a-t-il donné au moins une surface ? */
  get connue() {
    return this.plans.some((p) => !p.manuel);
  }

  /** Peut-on lancer d'ici le scan de la pièce par le casque ? (une seule fois par séance) */
  get scannable() {
    return this.dispo && !this.scanDemande && typeof this.session?.initiateRoomCapture === 'function';
  }

  /** Demande au casque de scanner la pièce (son propre écran s'ouvre). */
  scanner() {
    if (!this.scannable) return false;
    this.scanDemande = true;
    try {
      Promise.resolve(this.session.initiateRoomCapture()).catch(() => {});
    } catch {
      return false;
    }
    return true;
  }

  /** La hauteur du sol, si le casque la connaît. */
  get sol() {
    return this.plans.find((p) => p.sorte === 'sol')?.y ?? null;
  }

  /** La hauteur du plafond, si le casque la connaît. */
  get plafond() {
    return this.plans.find((p) => p.sorte === 'plafond')?.y ?? null;
  }

  tables() {
    return this.plans.filter((p) => p.sorte === 'table');
  }

  murs() {
    return this.plans.filter((p) => p.sorte === 'mur');
  }

  /** Un point de la salle, vu de la surface `p` : x et z sur elle, y au-dessus d'elle. */
  versLocal(p, point, cible = new THREE.Vector3()) {
    return cible.copy(point).applyMatrix4(p.inverse);
  }

  /** De combien (x, z) est à l'intérieur de la surface `p` (négatif : à côté). */
  margeSur(p, x, z) {
    const l = _v.set(x, p.y, z).applyMatrix4(p.inverse);
    return marge(p.poly, l.x, l.z);
  }

  /**
   * La table la plus haute sous le point (x, z), entre `yMin` et `yMax`, où ce point est à
   * `retrait` du bord au moins. Ou null.
   */
  tableSous(x, z, { retrait = 0, yMin = -Infinity, yMax = Infinity } = {}) {
    let trouvee = null;
    for (const p of this.plans) {
      if (p.sorte !== 'table' || p.y < yMin || p.y > yMax) continue;
      if (trouvee && p.y <= trouvee.y) continue;
      if (this.margeSur(p, x, z) >= retrait) trouvee = p;
    }
    return trouvee;
  }

  /** La hauteur de cette table-là, ou null (pour l'établi, qui se pose dessus). */
  hauteurTable(x, z, yMin, yMax) {
    return this.tableSous(x, z, { retrait: 0.1, yMin, yMax })?.y ?? null;
  }

  /**
   * La table la plus proche de (x, z), à moins de `rayon`, pas plus haute que `yMax`. Ou null.
   * Une vraie table (ou un bureau) passe avant un lit, un canapé ou une étagère à la même portée.
   */
  tableProche(x, z, rayon, yMax = Infinity) {
    let trouvee = null;
    let mieux = Infinity;
    for (const p of this.plans) {
      if (p.sorte !== 'table' || p.y > yMax) continue;
      const d = Math.max(0, -this.margeSur(p, x, z));
      if (d > rayon) continue;
      // Un meuble qui n'est pas une table compte comme s'il était 60 cm plus loin.
      const note = d + (p.manuel || p.label === 'table' || p.label === 'desk' || !p.label ? 0 : 0.6);
      if (note > mieux || (note === mieux && trouvee && p.y <= trouvee.y)) continue;
      mieux = note;
      trouvee = p;
    }
    return trouvee;
  }

  /** Le point de la table `p` le plus proche de (x, z) qui reste à `retrait` du bord. */
  pointSur(p, x, z, retrait, cible = new THREE.Vector3()) {
    const l = _v.set(x, p.y, z).applyMatrix4(p.inverse);
    const [lx, lz] = ramener(p.poly, l.x, l.z, retrait);
    return cible.set(lx, 0, lz).applyMatrix4(p.matrice);
  }

  /** Une table donnée à la main : un rond de 45 cm de rayon autour du point touché. */
  ajouterTable(point) {
    for (const p of this.plans.filter((x) => x.manuel)) this.retirer(p);
    const poly = [];
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      poly.push([0.45 * Math.cos(a), 0.45 * Math.sin(a)]);
    }
    const p = this.creer(null);
    p.manuel = true;
    p.label = 'table';
    this.lirePolygone(p, poly);
    this.placer(p, new THREE.Matrix4().makeTranslation(point.x, point.y, point.z).elements, 'horizontal');
    return p;
  }

  creer(source) {
    const groupe = new THREE.Group();
    groupe.matrixAutoUpdate = false;
    this.groupe.add(groupe);
    const p = {
      source,
      manuel: false,
      label: null,
      sorte: 'table',
      horizontal: true,
      quand: -1,
      poly: [],
      matrice: new THREE.Matrix4(),
      inverse: new THREE.Matrix4(),
      centre: new THREE.Vector3(),
      normale: new THREE.Vector3(0, 1, 0),
      y: 0,
      groupe,
      contour: null,
      fond: null,
    };
    this.plans.push(p);
    if (source) this.parSource.set(source, p);
    return p;
  }

  retirer(p) {
    this.plans = this.plans.filter((x) => x !== p);
    if (p.source) this.parSource.delete(p.source);
    p.groupe.removeFromParent();
    for (const o of [p.contour, p.fond]) {
      o?.geometry.dispose();
      o?.material.dispose();
    }
  }

  /** Le contour de la surface, dans son propre repère (x et z ; y vaut 0). */
  lirePolygone(p, points) {
    let poly = [...points].map((q) => (Array.isArray(q) ? q : [q.x, q.z]));
    // Certains casques répètent le premier point à la fin.
    if (poly.length > 3 && Math.hypot(poly[0][0] - poly.at(-1)[0], poly[0][1] - poly.at(-1)[1]) < 1e-6) poly = poly.slice(0, -1);
    p.poly = poly;
    for (const o of [p.contour, p.fond]) {
      o?.removeFromParent();
      o?.geometry.dispose();
      o?.material.dispose();
    }
    p.contour = p.fond = null;
    if (poly.length < 3) return;
    const contour = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(poly.map(([x, z]) => new THREE.Vector3(x, 0.002, z))),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
    );
    contour.visible = false;
    contour.raycast = () => {};
    contour.renderOrder = 6;
    p.contour = contour;
    p.groupe.add(contour);
  }

  /** La surface `p` est là (matrice du casque, 16 nombres) : sa place, sa hauteur, son genre. */
  placer(p, elements, orientation) {
    p.matrice.fromArray(elements);
    p.inverse.copy(p.matrice).invert();
    p.normale.set(0, 1, 0).transformDirection(p.matrice);
    p.horizontal = orientation ? orientation === 'horizontal' : Math.abs(p.normale.y) > 0.7;
    let mx = 0;
    let mz = 0;
    for (const [x, z] of p.poly) {
      mx += x;
      mz += z;
    }
    const n = Math.max(1, p.poly.length);
    p.centre.set(mx / n, 0, mz / n).applyMatrix4(p.matrice);
    p.y = p.centre.y;
    const sorte = !p.horizontal || MURS.has(p.label) ? 'mur' : p.label === 'floor' ? 'sol' : p.label === 'ceiling' ? 'plafond' : p.label ? 'table' : p.y < 0.2 ? 'sol' : p.y > 1.9 ? 'plafond' : 'table';
    if (sorte !== p.sorte || (this.voir && !p.fond)) {
      p.sorte = sorte;
      this.habiller(p);
    }
    p.groupe.matrix.copy(p.matrice);
    p.groupe.matrixWorldNeedsUpdate = true;
  }

  /** Le fond coloré d'une surface, quand on veut les voir toutes. */
  habiller(p) {
    if (p.fond) {
      p.fond.removeFromParent();
      p.fond.geometry.dispose();
      p.fond.material.dispose();
      p.fond = null;
    }
    if (!this.voir || p.poly.length < 3 || !OPACITES[p.sorte]) return;
    const contour = p.poly.map(([x, z]) => new THREE.Vector2(x, z));
    const triangles = THREE.ShapeUtils.triangulateShape(contour, []);
    const g = new THREE.BufferGeometry().setFromPoints(p.poly.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    g.setIndex(triangles.flat());
    const fond = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: COULEURS[p.sorte], transparent: true, opacity: OPACITES[p.sorte], side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    fond.renderOrder = -5;
    fond.raycast = () => {};
    p.fond = fond;
    p.groupe.add(fond);
  }

  /**
   * À chaque image, dans le casque : les surfaces que le casque donne. Leur contour n'est relu que
   * quand il change ; leur place est revérifiée de temps en temps (le casque la corrige parfois).
   */
  mettreAJour(frame, espace) {
    const detectes = frame?.detectedPlanes;
    if (!detectes || !espace) return;
    this.images++;
    const tout = this.images % 45 === 1;
    for (const [source, p] of this.parSource) if (!detectes.has(source)) this.retirer(p);
    for (const source of detectes) {
      let p = this.parSource.get(source);
      const change = !p || p.quand !== source.lastChangedTime;
      if (!change && !tout) continue;
      const pose = frame.getPose(source.planeSpace, espace);
      if (!pose) continue;
      p ??= this.creer(source);
      if (change) {
        p.quand = source.lastChangedTime;
        p.label = source.semanticLabel ?? null;
        this.lirePolygone(p, source.polygon);
      }
      this.placer(p, pose.transform.matrix, source.orientation);
    }
  }

  /** Fait briller le contour de la surface `p` à cette image (0 à 1). */
  eclairer(p, force) {
    this.lueurs.set(p, Math.max(force, this.lueurs.get(p) ?? 0));
  }

  /** En fin d'image : les contours éclairés se montrent, les autres s'éteignent. */
  dessiner() {
    for (const p of this.plans) {
      if (!p.contour) continue;
      const k = Math.max(this.lueurs.get(p) ?? 0, this.voir && p.sorte !== 'plafond' ? 0.45 : 0);
      p.contour.visible = k > 0.01;
      p.contour.material.opacity = k;
    }
    this.lueurs.clear();
  }
}
