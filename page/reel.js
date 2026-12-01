// La pièce de CAO dans la vraie pièce où l'on est.
//
// - Sur la table : on lâche la pièce au-dessus d'une vraie table, elle s'y pose à plat ; son ombre
//   tombe sur le plateau. Tant qu'on la tient, elle ne passe pas à travers la table. Le bouton
//   « Sur la table » la pose devant soi, sur la table la plus proche ; « Zéro » l'y ramène ensuite.
//   Sans scan de la salle, on montre la table en la touchant du bout de l'index.
// - À sa place (« Au sol ») : la machine à sa vraie taille, debout sur le vrai sol. On la fait
//   glisser en la pinçant, on la tourne à deux mains ; près d'un mur, elle s'y aligne. La distance
//   aux murs et au plafond s'affiche : on voit si elle passe.
// - Comparer : la pièce à sa vraie taille, en transparence ou en arêtes seules, à amener sur la
//   pièce fabriquée. Prise fine (la main bouge cinq fois plus que la pièce), petits pas d'un
//   millimètre au panneau, puis on verrouille : elle ne bouge plus, on mesure et on tourne autour.
//
// Ce module ne déplace que le support de la pièce ; il ne change rien dans NØDE CAD.

import * as THREE from 'three';
import { etiquette } from './mesure.js';
import { marge } from './salle.js';

const HAUT = new THREE.Vector3(0, 1, 0);
const AXES = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
].map(([x, y, z]) => new THREE.Vector3(x, y, z));
const AMBRE = 0xffb020;
const CARMIN = 0xef4a68;
const PAS = [1, 0.2, 5]; // millimètres (et degrés pour tourner)
export const VUES = ['transparent', 'aretes', 'plein'];

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * Tourne `q` le moins possible pour que la pièce repose à plat : son côté le plus proche de la
 * verticale devient vertical.
 */
export function aPlat(q, cible = new THREE.Quaternion()) {
  let meilleur = AXES[2];
  let max = -Infinity;
  for (const a of AXES) {
    const y = _v.copy(a).applyQuaternion(q).y;
    if (y > max) {
      max = y;
      meilleur = a;
    }
  }
  _v.copy(meilleur).applyQuaternion(q);
  return cible.setFromUnitVectors(_v, HAUT).multiply(q).normalize();
}

/** Le tour de `q` autour de la verticale seulement (le reste est oublié). */
export function tourVertical(q, cible = new THREE.Quaternion()) {
  const l = Math.hypot(q.y, q.w);
  // (`cible` peut être `q` lui-même.)
  return l < 1e-6 ? cible.identity() : cible.set(0, q.y / l, 0, q.w / l);
}

/**
 * L'écart entre des points (les coins d'une boîte) et un plan : la plus petite distance le long
 * de la normale (négative si un point a traversé), et le numéro du point le plus proche.
 */
export function ecartAuPlan(points, origine, normale) {
  let ecart = Infinity;
  let indice = -1;
  points.forEach((p, k) => {
    const d = (p.x - origine.x) * normale.x + (p.y - origine.y) * normale.y + (p.z - origine.z) * normale.z;
    if (d < ecart) {
      ecart = d;
      indice = k;
    }
  });
  return { ecart, indice };
}

const nombre = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

/** Une longueur dite simplement : « 8 mm », « 42 cm », « 1,25 m ». */
export function direLongueur(m) {
  const a = Math.abs(m);
  if (a < 0.0195) return `${Math.round(a * 1000)} mm`;
  if (a < 0.995) return `${Math.round(a * 100)} cm`;
  return `${nombre.format(a)} m`;
}

function ligne(couleur, opacite, boucle = false) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(boucle ? 12 : 6), 3));
  // Le contour au sol se cache derrière la machine ; les cotes vers les murs se voient toujours.
  const m = new THREE.LineBasicMaterial({ color: couleur, transparent: true, opacity: opacite, depthTest: boucle, toneMapped: false });
  const l = boucle ? new THREE.LineLoop(g, m) : new THREE.Line(g, m);
  l.frustumCulled = false;
  l.visible = false;
  l.renderOrder = 29;
  l.raycast = () => {};
  return l;
}

export class Reel {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {import('./salle.js').Salle} o.salle
   * @param {THREE.Object3D} o.support ce que les mains déplacent (la pièce)
   * @param {THREE.Object3D} o.centre le groupe de la pièce dans le repère de NØDE CAD (mm)
   * @param {() => THREE.Box3 | null} o.boite la boîte de la pièce (mm)
   * @param {{estomper: (vue: string | null) => void}} o.rendu le dessin des corps (page/rendu.js)
   * @param {import('./doigts.js').Doigts} o.doigts
   * @param {() => void} o.tailleReelle met la pièce à sa vraie taille (1:1)
   * @param {() => number} o.solParDefaut la hauteur du sol quand le casque n'a pas scanné la salle
   * @param {(aide: object, ms: number) => void} o.annoncer un mot dans la bulle d'aide
   * @param {() => void} o.surChangement quelque chose a changé (menus et panneau à redessiner)
   */
  constructor({ scene, salle, support, centre, boite, rendu, doigts, tailleReelle, solParDefaut, annoncer, surChangement }) {
    Object.assign(this, { salle, support, centre, boite, rendu, doigts, tailleReelle, solParDefaut, annoncer });
    this.surChangement = surChangement ?? (() => {});
    /** null, 'sol' (la machine à sa place) ou 'comparer' (avec la vraie pièce). */
    this.mode = null;
    /** La surface où la pièce repose : { plan, y, sorte: 'table' | 'sol' }, ou null. */
    this.surface = null;
    /** La table au-dessus de laquelle on tient la pièce (elle ne passe pas à travers). */
    this.dessus = null;
    /** La table où la pièce va se poser si on la lâche (son contour s'allume). */
    this.apercu = null;
    /** Là où « Zéro » ramène la pièce : { plan, x, z }, donné par le bouton « Sur la table ». */
    this.domicile = null;
    this.aReposer = false;
    this.suspendue = null;
    this.glissade = null; // la pièce glisse vers { q, x, z }
    this.attente = null; // on attend que l'index touche la table
    this.vue = VUES[0];
    this.fin = false;
    this.verrou = false;
    this.pas = PAS[0];
    this.etaitTenue = false;
    this.solEstime = 0;
    this.bas = 0;
    this.haut = 0;
    this.milieu = new THREE.Vector3();
    this.tete = new THREE.Vector3();
    this.coins = [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Vector3());
    this.infos = { emprise: '', murs: '', plafond: '' };
    this.cleInfos = '';
    this.quandInfos = 0;

    // À sa place : le contour de la machine au sol, son ombre, et les cotes vers les murs.
    this.groupe = new THREE.Group();
    this.groupe.name = 'réel';
    scene.add(this.groupe);
    this.empreinte = ligne(CARMIN, 0.9, true);
    const tache = document.createElement('canvas');
    tache.width = tache.height = 128;
    const c = tache.getContext('2d');
    const degrade = c.createRadialGradient(64, 64, 20, 64, 64, 64);
    degrade.addColorStop(0, 'rgba(0, 0, 0, 0.6)');
    degrade.addColorStop(0.7, 'rgba(0, 0, 0, 0.32)');
    degrade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.fillStyle = degrade;
    c.fillRect(0, 0, 128, 128);
    this.ombre = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(tache), transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.ombre.visible = false;
    this.ombre.renderOrder = 1;
    this.ombre.raycast = () => {};
    this.cotes = [0, 1, 2].map(() => ({ trait: ligne(0xffffff, 0.9), texte: etiquette() }));
    this.cotePlafond = etiquette();
    this.groupe.add(this.empreinte, this.ombre, this.cotePlafond, ...this.cotes.flatMap((k) => [k.trait, k.texte]));
    for (const k of this.cotes) k.texte.visible = false;
    this.cotePlafond.visible = false;
  }

  // --- Ce que lisent les mains (page/saisie.js) -----------------------------------------------------

  /** La pièce ne se prend plus (comparaison verrouillée). */
  verrouille() {
    return this.mode === 'comparer' && this.verrou;
  }

  /** 'lacet' : la pièce glisse sur sa surface et ne tourne qu'autour de la verticale. */
  contrainte() {
    return this.mode === 'sol' || (this.mode === 'comparer' && this.surface) ? 'lacet' : null;
  }

  /** La pièce garde sa vraie taille (les deux mains ne l'agrandissent pas). */
  echelleFixe() {
    return this.mode !== null;
  }

  /** La pièce bouge moins que la main (1 : autant). */
  finesse() {
    return this.mode === 'comparer' && this.fin ? 0.2 : 1;
  }

  /** La hauteur où poser l'ombre de la pièce (table ou sol), ou null : le présentoir flotte. */
  hauteurOmbre() {
    return this.surface?.y ?? this.apercu?.y ?? null;
  }

  // --- Mesurer la pièce là où elle est -----------------------------------------------------------------

  mesurer() {
    const b = this.boite();
    if (!b) return false;
    this.centre.updateWorldMatrix(true, false);
    const m = this.centre.matrixWorld;
    let bas = Infinity;
    let haut = -Infinity;
    for (let k = 0; k < 8; k++) {
      const p = this.coins[k].set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).applyMatrix4(m);
      bas = Math.min(bas, p.y);
      haut = Math.max(haut, p.y);
    }
    this.bas = bas;
    this.haut = haut;
    b.getCenter(this.milieu).applyMatrix4(m);
    return true;
  }

  /** Monte (ou descend) la pièce de `dy`. */
  monter(dy) {
    if (!dy) return;
    this.support.position.y += dy;
    this.bas += dy;
    this.haut += dy;
    this.milieu.y += dy;
    for (const p of this.coins) p.y += dy;
  }

  /** Le rayon de la pièce vue de dessus (mètres), là où elle est. */
  rayonAuSol() {
    let r = 0;
    for (const p of this.coins) r = Math.max(r, Math.hypot(p.x - this.milieu.x, p.z - this.milieu.z));
    return r;
  }

  // --- Poser -----------------------------------------------------------------------------------------

  /** La pièce repose désormais sur `surface` ; elle y glisse doucement, à plat. */
  poser(surface, { x = null, z = null, quaternion = null } = {}) {
    this.surface = surface;
    this.dessus = surface.plan ?? null;
    this.glissade = { q: quaternion ?? aPlat(this.support.quaternion), x, z };
    this.doigts?.son.toc(0.5);
    this.surChangement();
  }

  /**
   * Le bouton « Sur la table » : la pièce se pose devant soi, sur la table la plus proche. Posée,
   * le même bouton la reprend (elle revient flotter devant soi : renvoie 'reprise').
   */
  basculerTable(tete, avant, mains) {
    if (this.attente) {
      this.attente = null;
      this.surChangement();
      return 'annule';
    }
    if (this.surface?.sorte === 'table') {
      this.surface = null;
      this.dessus = null;
      this.domicile = null;
      this.glissade = null;
      this.surChangement();
      return 'reprise';
    }
    if (!this.mesurer()) return null;
    if (this.mode === 'sol') this.quitterMode();
    const table = this.salle.tableProche(tete.x + avant.x * 0.5, tete.z + avant.z * 0.5, 0.9, tete.y - 0.15);
    if (table) {
      this.attente = null;
      this.poserDevant(table, tete, avant);
      return 'posee';
    }
    if (!mains) {
      this.annoncer({ icone: 'table', titre: 'Pas de table connue', texte: 'Scannez la salle dans les réglages du casque (Configuration de l’espace)', teinte: 'alerte' }, 7000);
      return null;
    }
    // Pas de table connue : on la montre en la touchant du bout de l'index.
    this.attente = { jusqua: performance.now() + 25000, reperes: [null, null] };
    this.surChangement();
    return 'attente';
  }

  /** Pose la pièce sur `table`, devant soi, sans dépasser du plateau si elle y tient. */
  poserDevant(table, tete, avant, loin = 0.5) {
    const retrait = Math.min(this.rayonAuSol(), 0.25);
    const p = this.salle.pointSur(table, tete.x + avant.x * loin, tete.z + avant.z * loin, retrait, _w);
    this.domicile = { plan: table, x: p.x, z: p.z };
    this.poser({ plan: table, y: table.y, sorte: 'table' }, { x: p.x, z: p.z });
    this.annoncer({ icone: 'table', titre: 'Posée sur la table', texte: 'Prenez-la pour la soulever · « Zéro » la ramène ici' }, 3500);
  }

  /** « Zéro » vient de remettre la pièce devant soi : si elle a une place sur une table, elle y retourne. */
  retournerAuDomicile() {
    this.aReposer = false;
    const d = this.domicile;
    if (!d || !this.salle.plans.includes(d.plan)) {
      this.domicile = null;
      return;
    }
    this.poser({ plan: d.plan, y: d.plan.y, sorte: 'table' }, { x: d.x, z: d.z });
  }

  /** En attendant le doigt : l'index posé sur la table, immobile, et qu'on regarde. */
  guetterDoigt(dt, tete, regard) {
    const a = this.attente;
    if (!a) return;
    if (performance.now() > a.jusqua) {
      this.attente = null;
      this.surChangement();
      return;
    }
    this.doigts.mains.forEach((d, k) => {
      const p = d.bout;
      const vers = _v.copy(p).sub(tete);
      const distance = vers.length();
      const ok = d.suivi && distance > 0.2 && distance < 0.95 && p.y < tete.y - 0.2 && vers.divideScalar(distance).dot(regard) > 0.8 && d.ecart > 0.03;
      const r = a.reperes[k];
      if (!ok) a.reperes[k] = null;
      else if (!r || r.p.distanceTo(p) > 0.008) a.reperes[k] = { p: p.clone(), t: 0 };
      else {
        r.t += dt;
        if (r.t < 0.8 || this.attente !== a) return;
        // Le plateau est juste sous la pulpe du doigt.
        const table = this.salle.ajouterTable(_w.set(r.p.x, r.p.y - 0.006, r.p.z));
        this.attente = null;
        this.doigts.son.pop();
        this.mesurer();
        // La pièce se pose un peu plus loin que le doigt : la main n'est pas dedans.
        const loin = Math.hypot(r.p.x - tete.x, r.p.z - tete.z) + Math.min(this.rayonAuSol(), 0.2) + 0.05;
        this.poserDevant(table, tete, _v.set(r.p.x - tete.x, 0, r.p.z - tete.z).normalize(), loin);
      }
    });
  }

  // --- Les modes : à sa place, comparer ------------------------------------------------------------------

  /** Commence « À sa place » ('sol') ou « Comparer » ('comparer'). */
  commencer(mode, tete, avant) {
    const b = this.boite();
    if (!b) return false;
    this.quitterMode();
    this.attente = null;
    this.tailleReelle();
    this.support.scale.setScalar(1);
    this.mode = mode;
    if (mode === 'sol') {
      // La machine debout (le Z de NØDE CAD vers le haut), face à soi, un peu plus loin que sa demi-largeur.
      const t = b.getSize(_v);
      const rayon = 0.0005 * Math.hypot(t.x, t.y);
      const q = new THREE.Quaternion().setFromAxisAngle(HAUT, Math.atan2(-avant.x, -avant.z));
      // (Sans sol connu du casque, sa hauteur est estimée une fois : elle ne suit pas la tête.)
      this.solEstime = this.solParDefaut();
      this.surface = { plan: null, y: this.salle.sol ?? this.solEstime, sorte: 'sol' };
      this.dessus = null;
      this.glissade = { q, x: tete.x + avant.x * (rayon + 0.9), z: tete.z + avant.z * (rayon + 0.9) };
    } else {
      this.verrou = false;
      this.fin = false;
      this.rendu.estomper(this.vue);
    }
    this.doigts?.son.ouvrir();
    this.surChangement();
    return true;
  }

  /** Quitte le mode en cours ; la pièce reste où elle est, à sa vraie taille. */
  quitterMode() {
    if (!this.mode) return;
    if (this.mode === 'comparer') this.rendu.estomper(null);
    this.mode = null;
    this.verrou = false;
    this.fin = false;
    if (this.surface?.sorte === 'sol') {
      this.surface = null;
      this.glissade = null;
    }
  }

  quitter() {
    if (!this.mode) return;
    this.quitterMode();
    this.surChangement();
  }

  /** Tout oublier : mode, surface, attente (remise à zéro, visite, fin de séance). Le domicile reste. */
  toutOublier() {
    this.quitterMode();
    this.surface = null;
    this.dessus = null;
    this.apercu = null;
    this.glissade = null;
    this.attente = null;
    this.suspendue = null;
    this.etaitTenue = false;
    this.cacher();
    this.surChangement();
  }

  /** Pendant la visite en géant, la pièce quitte sa table ; elle y revient à la sortie. */
  suspendre() {
    this.quitterMode();
    this.suspendue = this.surface;
    this.surface = null;
    this.glissade = null;
    this.attente = null;
    this.etaitTenue = false;
    this.surChangement();
  }

  reprendre() {
    const s = this.suspendue;
    this.suspendue = null;
    if (s?.plan && this.salle.plans.includes(s.plan)) this.poser(s);
  }

  // --- Comparer : la vue, le réglage fin, le verrou ----------------------------------------------------

  choisirVue(vue) {
    if (!VUES.includes(vue)) return;
    this.vue = vue;
    if (this.mode === 'comparer') this.rendu.estomper(vue);
    this.surChangement();
  }

  basculerFin() {
    this.fin = !this.fin;
    this.surChangement();
  }

  basculerVerrou() {
    this.verrou = !this.verrou;
    this.doigts?.son[this.verrou ? 'pop' : 'relache']();
    this.surChangement();
  }

  changerPas() {
    this.pas = PAS[(PAS.indexOf(this.pas) + 1) % PAS.length];
    this.surChangement();
  }

  /** Pousse la pièce d'un pas : `dx` vers la droite, `dy` vers le haut, `dz` vers le fond (vu de soi). */
  pousser(dx, dy, dz, avant) {
    if (this.mode !== 'comparer' || this.verrou) return;
    const pas = this.pas / 1000;
    const p = this.support.position;
    p.x += (-avant.z * dx + avant.x * dz) * pas;
    p.z += (avant.x * dx + avant.z * dz) * pas;
    if (!this.surface) p.y += dy * pas;
    this.glissade = null;
    this.doigts?.son.toc(0.25);
  }

  /** Tourne la pièce sur elle-même, autour de la verticale, d'un pas (en degrés). */
  pivoter(sens) {
    if (this.mode !== 'comparer' || this.verrou) return;
    this.support.quaternion.premultiply(_q.setFromAxisAngle(HAUT, THREE.MathUtils.degToRad(sens * this.pas)));
    this.glissade = null;
    this.doigts?.son.toc(0.25);
  }

  /** En comparaison : la pièce reste sur la table (elle y glisse), ou en est libérée. */
  basculerAppui(tete, avant) {
    if (this.surface) {
      this.surface = null;
      this.dessus = null;
      this.glissade = null;
      this.surChangement();
      return;
    }
    if (!this.mesurer()) return;
    const table = this.salle.tableSous(this.milieu.x, this.milieu.z, { yMax: this.milieu.y + 0.3 }) ?? this.salle.tableProche(tete.x + avant.x * 0.5, tete.z + avant.z * 0.5, 0.9, tete.y - 0.15);
    if (!table) {
      this.annoncer({ icone: 'table', titre: 'Pas de table connue', texte: 'Quittez la comparaison, puis « Sur la table » pour la montrer du doigt', teinte: 'alerte' }, 6000);
      return;
    }
    const dedans = this.salle.margeSur(table, this.milieu.x, this.milieu.z) >= 0;
    const p = dedans ? _w.set(this.milieu.x, 0, this.milieu.z) : this.salle.pointSur(table, tete.x + avant.x * 0.5, tete.z + avant.z * 0.5, Math.min(this.rayonAuSol(), 0.25), _w);
    this.poser({ plan: table, y: table.y, sorte: 'table' }, { x: p.x, z: p.z });
  }

  /** À sa place : un quart de tour. */
  quartDeTour() {
    if (this.mode !== 'sol') return;
    const o = this.support;
    const q = (this.glissade?.q ?? o.quaternion).clone().premultiply(_q.setFromAxisAngle(HAUT, Math.PI / 2));
    // Une fois tournée, elle ne doit pas être entrée dans un mur : elle s'en écarte de ce qu'il faut.
    const q0 = o.quaternion.clone();
    o.quaternion.copy(q);
    let dx = 0;
    let dz = 0;
    if (this.mesurer()) {
      for (const m of this.salle.murs()) {
        const e = this.ecartMur(m);
        if (!e || e.ecart >= 0 || e.ecart < -1.5) continue;
        dx -= e.normale.x * e.ecart;
        dz -= e.normale.z * e.ecart;
      }
    }
    o.quaternion.copy(q0);
    this.mesurer();
    this.glissade = { q, x: (this.glissade?.x ?? o.position.x) + dx, z: (this.glissade?.z ?? o.position.z) + dz };
    this.doigts?.son.toc(0.4);
  }

  // --- À chaque image ----------------------------------------------------------------------------------

  /**
   * @param {number} dt
   * @param {THREE.Vector3} tete
   * @param {THREE.Vector3} avant où regarde la tête, à plat
   * @param {THREE.Vector3} regard où regarde la tête, vraiment
   * @param {boolean} tenue une main tient la pièce
   */
  mettreAJour(dt, tete, avant, regard, tenue) {
    this.tete.copy(tete);
    this.apercu = null;
    this.cacher();
    if (this.mode && this.support.scale.x !== 1) this.support.scale.setScalar(1);
    if (!this.mesurer()) return;
    const lache = this.etaitTenue && !tenue;
    this.etaitTenue = tenue;
    let s = this.surface;
    if (s) {
      // La surface suit ce que dit le casque ; une table qu'il ne donne plus est oubliée.
      if (s.plan && !this.salle.plans.includes(s.plan)) s = this.surface = null;
      else s.y = s.plan ? s.plan.y : (this.salle.sol ?? this.solEstime);
    }
    if (tenue) {
      this.glissade = null;
      if (s && this.contrainte()) this.monter(s.y - this.bas);
      else this.tenirLibre();
    } else {
      if (lache) this.auLacher();
      s = this.surface;
      // Glissée hors du plateau (petits pas, joystick), elle ne reste pas posée dans le vide.
      if (s?.plan && !this.glissade && this.salle.margeSur(s.plan, this.milieu.x, this.milieu.z) < -0.02) {
        s = this.surface = null;
        this.dessus = null;
        this.surChangement();
      }
      if (s) this.reposer(dt, s);
    }
    this.guetterDoigt(dt, tete, regard);
    if (this.mode === 'sol' && this.surface) this.dessinerSol(tete);
    else if (this.cleInfos) {
      this.cleInfos = '';
      this.infos = { emprise: '', murs: '', plafond: '' };
    }
  }

  /** On tient la pièce, libre : elle ne traverse pas la table qu'elle survole, et la table s'annonce. */
  tenirLibre() {
    const { x, z } = this.milieu;
    if (this.dessus && this.salle.plans.includes(this.dessus) && this.salle.margeSur(this.dessus, x, z) >= 0) {
      if (this.bas < this.dessus.y) this.monter(this.dessus.y - this.bas);
    } else this.dessus = this.salle.tableSous(x, z, { yMax: this.bas + 0.012 });
    const t = this.dessus;
    if (!t) return;
    const hauteur = this.bas - t.y;
    const seuil = this.seuilPose();
    if (hauteur <= seuil * 2) {
      this.salle.eclairer(t, hauteur <= seuil ? 0.95 : 0.95 * (2 - hauteur / seuil));
      if (hauteur <= seuil) this.apercu = t;
    }
  }

  /** Lâchée à moins de cette hauteur au-dessus d'une table, la pièce s'y pose. */
  seuilPose() {
    return 0.07 + 0.08 * Math.min(1, this.haut - this.bas);
  }

  /** On vient de lâcher la pièce. */
  auLacher() {
    if (this.contrainte()) {
      if (this.mode === 'sol') this.aimanterAuMur();
      return;
    }
    const t = this.dessus;
    if (t && this.bas - t.y <= this.seuilPose()) this.poser({ plan: t, y: t.y, sorte: 'table' });
    else if (this.surface) {
      // Soulevée et lâchée en l'air : elle ne repose plus sur rien.
      this.surface = null;
      this.surChangement();
    }
  }

  /** La pièce posée : elle finit de glisser à sa place, et son dessous reste sur la surface. */
  reposer(dt, s) {
    const k = 1 - Math.exp(-dt * 12);
    const g = this.glissade;
    const o = this.support;
    if (g) {
      o.quaternion.slerp(g.q, k);
      let reste = o.quaternion.angleTo(g.q);
      if (g.x !== null) {
        o.position.x += (g.x - o.position.x) * k;
        o.position.z += (g.z - o.position.z) * k;
        reste = Math.max(reste, Math.hypot(g.x - o.position.x, g.z - o.position.z));
      }
      if (reste < 4e-4) {
        o.quaternion.copy(g.q);
        if (g.x !== null) o.position.set(g.x, o.position.y, g.z);
        this.glissade = null;
      }
      this.mesurer();
    }
    const dy = s.y - this.bas;
    this.monter(Math.abs(dy) < 2e-4 ? dy : dy * k);
  }

  /** L'écart entre la pièce et le mur `m` (du côté où l'on est), ou null si elle n'est pas devant lui. */
  ecartMur(m) {
    const n = _v.copy(m.normale);
    if (n.dot(_w.copy(this.tete).sub(m.centre)) < 0) n.negate();
    n.y = 0;
    if (n.lengthSq() < 0.25) return null;
    n.normalize();
    const { ecart } = ecartAuPlan(this.coins, m.centre, n);
    // Parmi les coins les plus proches du mur : le plus bas, puis le plus près de soi.
    let coin = null;
    let note = Infinity;
    for (const p of this.coins) {
      if ((p.x - m.centre.x) * n.x + (p.z - m.centre.z) * n.z > ecart + 0.002) continue;
      const v = (p.y - this.bas) * 10 + Math.hypot(p.x - this.tete.x, p.z - this.tete.z);
      if (v < note) {
        note = v;
        coin = p;
      }
    }
    // La pièce est-elle bien devant ce mur (et pas à côté de son bout, à 30 cm près) ?
    const local = this.salle.versLocal(m, coin, _w);
    if (marge(m.poly, local.x, local.z) < -0.3) return null;
    return { mur: m, ecart, coin: coin.clone(), normale: n.clone() };
  }

  /** Lâchée près d'un mur et presque parallèle à lui : la machine s'aligne, et s'y appuie si elle le touche. */
  aimanterAuMur() {
    let proche = null;
    for (const m of this.salle.murs()) {
      const e = this.ecartMur(m);
      if (e && e.ecart < 0.25 && e.ecart > -0.2 && (!proche || e.ecart < proche.ecart)) proche = e;
    }
    if (!proche) return;
    const o = this.support;
    const n = proche.normale;
    // Le côté de la machine le plus tourné vers le mur.
    let angle = Infinity;
    for (const a of [AXES[0], AXES[1], AXES[4], AXES[5]]) {
      const c = _v.copy(a).applyQuaternion(o.quaternion);
      const t = Math.atan2(c.z * n.x - c.x * n.z, c.x * n.x + c.z * n.z);
      if (Math.abs(t) < Math.abs(angle)) angle = t;
    }
    if (Math.abs(angle) > THREE.MathUtils.degToRad(12)) return;
    const q0 = o.quaternion.clone();
    const q = q0.clone().premultiply(_q.setFromAxisAngle(HAUT, angle));
    // Son écart au mur une fois alignée.
    o.quaternion.copy(q);
    this.mesurer();
    const apres = this.ecartMur(proche.mur);
    o.quaternion.copy(q0);
    this.mesurer();
    // Elle touchait le mur par un coin, ou elle en est à moins de 6 cm une fois droite : elle s'y appuie.
    const colle = apres && (apres.ecart < 0.06 || proche.ecart < 0.03) ? apres.ecart : 0;
    this.glissade = { q, x: o.position.x - n.x * colle, z: o.position.z - n.z * colle };
    if (colle) this.doigts?.son.toc(0.5);
  }

  // --- Le dessin de « À sa place » ---------------------------------------------------------------------

  cacher() {
    this.empreinte.visible = false;
    this.ombre.visible = false;
    this.cotePlafond.visible = false;
    for (const k of this.cotes) k.trait.visible = k.texte.visible = false;
  }

  dessinerSol(tete) {
    const y = this.surface.y;
    // Le contour au sol : les quatre coins du dessous, dans l'ordre du tour.
    const dessous = [...this.coins].sort((a, b) => a.y - b.y).slice(0, 4);
    const cx = dessous.reduce((s, p) => s + p.x, 0) / 4;
    const cz = dessous.reduce((s, p) => s + p.z, 0) / 4;
    dessous.sort((a, b) => Math.atan2(a.z - cz, a.x - cx) - Math.atan2(b.z - cz, b.x - cx));
    const pos = this.empreinte.geometry.attributes.position;
    dessous.forEach((p, k) => pos.setXYZ(k, p.x, y + 0.004, p.z));
    pos.needsUpdate = true;
    this.empreinte.visible = true;
    const largeur = Math.hypot(dessous[1].x - dessous[0].x, dessous[1].z - dessous[0].z);
    const profondeur = Math.hypot(dessous[2].x - dessous[1].x, dessous[2].z - dessous[1].z);
    // L'ombre : une tache sombre sous la machine, un peu plus large qu'elle (une petite pièce a
    // déjà la sienne, plus fine : page/presentoir.js).
    this.ombre.visible = this.coins[0].distanceTo(this.coins[7]) / 2 > 0.8;
    this.ombre.position.set(cx, y + 0.002, cz);
    this.ombre.rotation.y = -Math.atan2(dessous[1].z - dessous[0].z, dessous[1].x - dessous[0].x);
    this.ombre.scale.set(largeur * 1.5 + 0.1, 1, profondeur * 1.5 + 0.1);

    // Les murs : les trois plus proches, avec la distance (ou de combien la machine dépasse).
    const ecarts = this.salle
      .murs()
      .map((m) => this.ecartMur(m))
      .filter((e) => e && e.ecart < 3)
      .sort((a, b) => a.ecart - b.ecart);
    this.cotes.forEach((k, i) => {
      const e = ecarts[i];
      if (!e) return;
      const a = _v.copy(e.coin).setY(Math.max(e.coin.y, y) + 0.03);
      const b = _w.copy(a).addScaledVector(e.normale, -e.ecart);
      const p = k.trait.geometry.attributes.position;
      p.setXYZ(0, a.x, a.y, a.z);
      p.setXYZ(1, b.x, b.y, b.z);
      p.needsUpdate = true;
      k.trait.material.color.setHex(e.ecart < 0 ? AMBRE : 0xffffff);
      k.trait.visible = Math.abs(e.ecart) > 0.004;
      this.placerTexte(k.texte, a.add(b).multiplyScalar(0.5), tete, e.ecart < -0.004 ? `dépasse de ${direLongueur(e.ecart)}` : e.ecart < 0.004 ? 'contre le mur' : direLongueur(e.ecart));
    });
    // Le plafond.
    const plafond = this.salle.plafond;
    const sousPlafond = plafond === null ? null : plafond - this.haut;
    if (sousPlafond !== null && sousPlafond < 1) {
      // Au coin du dessus le plus près de soi (la bulle d'aide est au-dessus du milieu).
      let coin = null;
      for (const p of this.coins) {
        if (p.y < this.haut - 0.002) continue;
        if (!coin || Math.hypot(p.x - tete.x, p.z - tete.z) < Math.hypot(coin.x - tete.x, coin.z - tete.z)) coin = p;
      }
      this.placerTexte(this.cotePlafond, _v.copy(coin ?? this.milieu).setY(this.haut + 0.03), tete, sousPlafond < 0 ? `dépasse le plafond de ${direLongueur(sousPlafond)}` : `sous le plafond : ${direLongueur(sousPlafond)}`);
    }

    // Le résumé pour le panneau (redessiné quatre fois par seconde au plus).
    const murs = !this.salle.murs().length
      ? 'Salle pas scannée : pas de distance aux murs'
      : !ecarts.length
        ? 'Pas de mur à moins de 3 m'
        : ecarts[0].ecart < -0.004
          ? `Elle dépasse d’un mur de ${direLongueur(ecarts[0].ecart)}`
          : ecarts[0].ecart < 0.004
            ? 'Elle est contre un mur'
            : `Mur le plus proche : ${direLongueur(ecarts[0].ecart)}`;
    const infos = {
      emprise: `Au sol : ${direLongueur(Math.max(largeur, profondeur))} × ${direLongueur(Math.min(largeur, profondeur))} · hauteur : ${direLongueur(this.haut - this.bas)}`,
      murs,
      plafond: sousPlafond === null ? '' : sousPlafond < 0 ? `Elle dépasse le plafond de ${direLongueur(sousPlafond)}` : `Sous le plafond : ${direLongueur(sousPlafond)}`,
    };
    const cle = `${infos.emprise}|${infos.murs}|${infos.plafond}`;
    const maintenant = performance.now();
    if (cle !== this.cleInfos && maintenant - this.quandInfos > 250) {
      this.cleInfos = cle;
      this.quandInfos = maintenant;
      this.infos = infos;
      this.surChangement();
    }
  }

  /** Une étiquette en `p`, lisible de loin (elle grandit avec la distance). */
  placerTexte(texte, p, tete, mots) {
    texte.montrer(mots);
    const k = THREE.MathUtils.clamp(p.distanceTo(tete) / 0.7, 1, 5);
    texte.scale.set(0.12 * k, 0.0375 * k, 1);
    texte.position.copy(p);
    texte.position.y += 0.03 * k;
    texte.visible = true;
  }

  /** Ce que montrent les menus et le panneau. */
  etat() {
    return {
      mode: this.mode,
      table: this.surface?.sorte === 'table',
      attente: Boolean(this.attente),
      vue: this.vue,
      fin: this.fin,
      verrou: this.verrou,
      pas: this.pas,
      scannable: this.salle.scannable,
      salleConnue: this.salle.connue,
      infos: this.infos,
    };
  }
}

