// Les doigts, dans le casque : le toucher du bout de l'index, et ce que les autres modules
// lisent des mains (le point de pincement, l'orientation du poignet, la paume, le poing serré).
//
// Le bout de l'index appuie sur les panneaux comme sur un écran tactile : on approche le doigt
// (une bille blanche au bout du doigt, un anneau sur le panneau montre où il va toucher), on
// appuie (petit clic, la bille devient carmin), on peut glisser (curseurs, fenêtres de NØDE CAD),
// on retire le doigt. Le geste est lissé (filtre « un euro ») pour ne pas trembler ; l'appui ne
// compte que si le doigt arrive par l'avant du panneau, pas s'il passe à travers par le côté.
//
// Chaque surface tactile est une « cible » : un plan (maillage à PlaneGeometry), une condition
// (actif), éventuellement la seule main qui peut la toucher (pour), et ce qu'il faut faire à
// chaque phase : survol, appui, glisse, relache, fin.

import * as THREE from 'three';

/** Filtre « un euro » (Casiez, Roussel, Vogel, 2012) : lisse les petits tremblements sans freiner les grands gestes. */
export class FiltreUnEuro {
  /**
   * @param {number} frequenceMin coupure au repos (Hz) : plus bas = plus lisse, plus de retard
   * @param {number} pente combien la coupure monte avec la vitesse : plus haut = moins de retard en mouvement
   */
  constructor(frequenceMin = 1.5, pente = 0.4, frequenceDerivee = 1.0) {
    this.frequenceMin = frequenceMin;
    this.pente = pente;
    this.frequenceDerivee = frequenceDerivee;
    this.x = null;
    this.dx = new THREE.Vector3();
    this.vitesse = new THREE.Vector3();
  }

  static alpha(frequence, dt) {
    const tau = 1 / (2 * Math.PI * frequence);
    return 1 / (1 + tau / dt);
  }

  filtrer(valeur, dt, cible = new THREE.Vector3()) {
    if (!this.x || dt <= 0) {
      this.x = valeur.clone();
      this.dx.set(0, 0, 0);
      return cible.copy(valeur);
    }
    this.vitesse.copy(valeur).sub(this.x).divideScalar(dt);
    this.dx.lerp(this.vitesse, FiltreUnEuro.alpha(this.frequenceDerivee, dt));
    const frequence = this.frequenceMin + this.pente * this.dx.length();
    this.x.lerp(valeur, FiltreUnEuro.alpha(frequence, dt));
    return cible.copy(this.x);
  }

  oublier() {
    this.x = null;
  }
}

/** Petits sons (WebAudio), pour sentir les appuis sans vibreur : les mains n'en ont pas. */
export class Son {
  constructor() {
    this.ctx = null;
  }

  /** À appeler pendant un geste de l'utilisateur (le navigateur l'exige pour le son). */
  activer() {
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  jouer(frequence, duree, volume, { glisse = 0, delai = 0, forme = 'sine' } = {}) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime + delai;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = forme;
    o.frequency.setValueAtTime(frequence, t);
    if (glisse) o.frequency.exponentialRampToValueAtTime(frequence * glisse, t + duree);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + duree + 0.02);
  }

  /** Un bouton enfoncé. */
  clic() {
    this.jouer(1500, 0.05, 0.08);
  }

  /** Le doigt se retire. */
  relache() {
    this.jouer(1050, 0.04, 0.04);
  }

  /** Une action faite au pincement (force de 0 à 1, comme un vibreur). */
  toc(force = 0.4) {
    this.jouer(700 + 700 * force, 0.05, 0.03 + 0.06 * force);
  }

  /** Le menu de la paume s'ouvre. */
  ouvrir() {
    this.jouer(660, 0.09, 0.05, { glisse: 1.5 });
  }

  /** Un corps qu'on fait disparaître. */
  pop() {
    this.jouer(900, 0.12, 0.07, { glisse: 0.4, forme: 'triangle' });
  }
}

// Le poing : on compare la distance du bout de chaque doigt au milieu de la paume avec la
// longueur de la paume (du poignet à la base du majeur). Poing serré : les bouts des doigts sont
// dans la paume (0,3 à 0,6) et le pouce est posé par-dessus, loin du bout de l'index. Pincement,
// même avec les autres doigts repliés : le pouce touche le bout de l'index. Main ouverte : 1,3 et plus.
const BOUTS = ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'];
const POING_SERRE = 0.66; // en dessous (l'index, et les trois autres en moyenne) : le poing est serré
const POING_POUCE = 0.028; // m : dans un poing, le pouce est à plus de 2,8 cm du bout de l'index (sinon c'est un pincement)
const POING_OUVERT = 0.9; // au-dessus (l'index, ou les trois autres) : la main s'est rouverte
const POING_DELAI = 0.07; // s : le poing doit tenir ce temps-là pour compter

const DEVANT = 0.06; // m : en deçà, le doigt survole le panneau (son rayon s'efface)
const DERRIERE = 0.08; // m : on peut enfoncer le doigt jusqu'à 8 cm derrière sans perdre l'appui
const APPUI = 0.006; // m : l'appui part à 6 mm du panneau
const RELACHE = 0.016; // m : on relâche en reculant à 1,6 cm (plus loin que l'appui : pas de rebond)
const MARGE_UV = 0.03; // on accepte le doigt un peu au-delà des bords

export class Doigts {
  /**
   * @param {object} o
   * @param {THREE.WebGLRenderer} o.renderer
   * @param {THREE.Scene} o.scene
   */
  constructor({ renderer, scene }) {
    this.son = new Son();
    this.cibles = [];
    this.survols = new Map(); // ce que les doigts survolent, pour l'éclairage (clé → valeur)
    this.v = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
    this.q = new THREE.Quaternion();
    this.mains = [0, 1].map((i) => this.creerMain(i, renderer, scene));
  }

  creerMain(i, renderer, scene) {
    const main = renderer.xr.getHand(i);
    scene.add(main);
    const bille = new THREE.Mesh(
      new THREE.SphereGeometry(0.0055, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }),
    );
    bille.renderOrder = 40;
    bille.visible = false;
    const ombre = new THREE.Mesh(
      new THREE.RingGeometry(0.004, 0.0075, 24),
      new THREE.MeshBasicMaterial({ color: 0xef4a68, transparent: true, opacity: 0.8, depthTest: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false }),
    );
    ombre.renderOrder = 41;
    ombre.visible = false;
    // Le repère du pincement : un point entre le pouce et l'index, qui se resserre quand les doigts
    // se rapprochent et devient carmin quand ils se touchent. On voit que le geste est pris.
    const repere = new THREE.Mesh(
      new THREE.SphereGeometry(0.004, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthTest: false, toneMapped: false }),
    );
    repere.renderOrder = 39;
    repere.visible = false;
    repere.raycast = () => {};
    scene.add(bille, ombre, repere);
    const d = {
      i,
      main,
      bille,
      ombre,
      repere,
      cote: null, // 'left' ou 'right' quand c'est une main suivie (pas une manette)
      suivi: false,
      filtreBout: new FiltreUnEuro(2.5, 25),
      filtrePince: new FiltreUnEuro(3, 15),
      bout: new THREE.Vector3(), // le bout de l'index, lissé
      brut: new THREE.Vector3(), // le même, tel que le casque le donne
      pince: new THREE.Vector3(), // entre le bout du pouce et le bout de l'index, lissé
      pinceOk: false,
      ecart: Infinity, // distance entre le bout du pouce et le bout de l'index (m)
      orientation: new THREE.Quaternion(), // le poignet, lissé
      orientationOk: false,
      paume: { centre: new THREE.Vector3(), normale: new THREE.Vector3(), ok: false },
      poing: false, // la main est-elle serrée en poing ?
      plis: { index: Infinity, autres: Infinity }, // du bout du doigt au milieu de la paume, en longueurs de paume
      tPoing: 0,
      prise: new THREE.Vector3(), // le creux de la main (là où l'on tient ce qu'on serre), lissé
      filtrePrise: new FiltreUnEuro(3, 15),
      etat: null, // { appui, c, uv } : la cible survolée ou enfoncée
      distPrec: null,
      cPrec: null,
      pres: false,
    };
    main.addEventListener('connected', (e) => {
      d.cote = e.data?.hand ? e.data.handedness : null;
    });
    main.addEventListener('disconnected', () => {
      d.cote = null;
    });
    return d;
  }

  /**
   * Ajoute une surface tactile.
   * @param {{maillage: () => THREE.Mesh | null, actif: () => boolean, pour?: 'left'|'right',
   *   toucher: (phase: string, uv: {x:number,y:number}|null, main: number, point: THREE.Vector3|null) => void,
   *   survol?: (uv: {x:number,y:number}) => [string, unknown] | null}} cible
   */
  ajouter(cible) {
    this.cibles.push(cible);
  }

  /** La main `i` est-elle suivie (et pas une manette) ? */
  suivie(i) {
    return this.mains[i].suivi;
  }

  /** La main gauche ou droite suivie, ou null. */
  main(cote) {
    return this.mains.find((d) => d.cote === cote && d.suivi) ?? null;
  }

  /** Le bout de l'index de la main `i` est-il près d'une surface tactile ? (son rayon s'efface alors) */
  proche(i) {
    return this.mains[i].pres;
  }

  /** Un doigt est-il enfoncé dans une surface ? */
  enContact() {
    return this.mains.some((d) => d.etat?.appui);
  }

  /** La surface tactile la plus proche du bout de l'index de `d`, avec où il tombe dessus. */
  chercher(d) {
    let meilleur = null;
    for (const c of this.cibles) {
      if (c.pour && c.pour !== d.cote) continue;
      if (!c.actif()) continue;
      const m = c.maillage();
      if (!m) continue;
      m.updateWorldMatrix(true, false);
      const n = this.v[2].set(0, 0, 1).transformDirection(m.matrixWorld);
      const centre = this.v[3].setFromMatrixPosition(m.matrixWorld);
      // La profondeur vient de la position brute (l'appui part sans retard) ; l'endroit visé,
      // de la position lissée (il ne tremble pas).
      const dist = this.v[4].copy(d.brut).sub(centre).dot(n);
      if (dist > DEVANT || dist < -DERRIERE) continue;
      const local = m.worldToLocal(this.v[4].copy(d.bout));
      const g = m.geometry.parameters ?? {};
      const u = local.x / (g.width ?? 1) + 0.5;
      const v = local.y / (g.height ?? 1) + 0.5;
      if (u < -MARGE_UV || u > 1 + MARGE_UV || v < -MARGE_UV || v > 1 + MARGE_UV) continue;
      // Devant le panneau d'abord ; à égalité, le plus proche.
      const rang = dist >= -0.01 ? Math.abs(dist) : 1 + Math.abs(dist);
      if (!meilleur || rang < meilleur.rang) {
        const point = d.bout.clone().addScaledVector(n, -d.bout.clone().sub(centre).dot(n));
        meilleur = { c, rang, uv: { x: Math.min(1, Math.max(0, u)), y: Math.min(1, Math.max(0, v)) }, dist, n: n.clone(), point };
      }
    }
    return meilleur;
  }

  /** À chaque image, dans le casque : mains, paumes, appuis, glissés, éclairages. */
  mettreAJour(dt) {
    this.survols.clear();
    for (const d of this.mains) {
      const j = d.main.joints;
      const bout = j?.['index-finger-tip'];
      d.suivi = d.cote !== null && d.main.visible && Boolean(bout?.visible);
      d.pres = false;
      if (!d.suivi) {
        d.bille.visible = false;
        d.ombre.visible = false;
        d.repere.visible = false;
        if (d.etat) this.finir(d);
        d.filtreBout.oublier();
        d.filtrePince.oublier();
        d.filtrePrise.oublier();
        d.pinceOk = false;
        d.orientationOk = false;
        d.paume.ok = false;
        d.poing = false;
        d.tPoing = 0;
        d.plis.index = d.plis.autres = Infinity;
        d.distPrec = null;
        d.cPrec = null;
        continue;
      }
      bout.getWorldPosition(d.brut);
      d.filtreBout.filtrer(d.brut, dt, d.bout);
      this.lireMain(d, j, dt);

      const ici = this.chercher(d);
      const e = d.etat;
      if (e?.appui) {
        if (ici && ici.c === e.c && ici.dist < RELACHE) {
          e.uv = ici.uv;
          e.c.toucher('glisse', ici.uv, d.i, ici.point);
        } else {
          d.etat = null;
          e.c.toucher('relache', e.uv, d.i, null);
          this.son.relache();
        }
      }
      if (!d.etat?.appui) {
        if (ici) {
          const parDevant = d.distPrec !== null && d.distPrec >= APPUI && d.cPrec === ici.c;
          if (ici.dist < APPUI && parDevant) {
            if (d.etat && d.etat.c !== ici.c) d.etat.c.toucher('fin', null, d.i, null);
            d.etat = { appui: true, c: ici.c, uv: ici.uv };
            ici.c.toucher('appui', ici.uv, d.i, ici.point);
            this.son.clic();
          } else {
            if (d.etat && d.etat.c !== ici.c) d.etat.c.toucher('fin', null, d.i, null);
            d.etat = { appui: false, c: ici.c, uv: ici.uv };
            ici.c.toucher('survol', ici.uv, d.i, ici.point);
          }
        } else if (d.etat) {
          this.finir(d);
        }
      }
      d.distPrec = ici ? ici.dist : null;
      d.cPrec = ici ? ici.c : null;
      d.pres = Boolean(ici);
      const s = ici && ici.c.survol ? ici.c.survol(ici.uv) : null;
      if (s && s[1] != null) this.survols.set(s[0], s[1]);

      // Le repère du pincement : il se resserre quand le pouce et l'index se rapprochent.
      const proche = d.pinceOk && !d.pres && d.ecart < 0.05 && !d.poing;
      d.repere.visible = proche;
      if (proche) {
        const f = Math.min(1, (0.05 - d.ecart) / 0.034);
        const pince = d.ecart < 0.016;
        d.repere.position.copy(d.pince);
        d.repere.scale.setScalar(pince ? 1.25 : 2.2 - 1.3 * f);
        d.repere.material.opacity = pince ? 0.95 : 0.15 + 0.45 * f;
        d.repere.material.color.setHex(pince ? 0xef4a68 : 0xffffff);
      }

      // La bille au bout du doigt et son anneau sur le panneau (il rétrécit en approchant).
      const appui = Boolean(d.etat?.appui);
      d.bille.visible = d.pres;
      d.bille.position.copy(d.bout);
      d.bille.material.color.setHex(appui ? 0xef4a68 : 0xffffff);
      d.ombre.visible = Boolean(ici) && !appui && ici.dist > -0.01;
      if (d.ombre.visible) {
        d.ombre.position.copy(ici.point).addScaledVector(ici.n, 0.0015);
        d.ombre.lookAt(this.v[1].copy(d.ombre.position).add(ici.n));
        d.ombre.scale.setScalar(1 + Math.max(0, ici.dist) * 40);
        d.ombre.material.opacity = Math.max(0.3, 0.95 - Math.max(0, ici.dist) * 10);
      }
    }
  }

  /** Lit le pincement, le poignet et la paume de la main `d` (articulations `j`). */
  lireMain(d, j, dt) {
    const pouce = j['thumb-tip'];
    if (pouce?.visible) {
      const p = pouce.getWorldPosition(this.v[0]);
      d.ecart = p.distanceTo(d.brut);
      d.filtrePince.filtrer(p.add(d.brut).multiplyScalar(0.5), dt, d.pince);
      d.pinceOk = true;
    } else {
      d.pinceOk = false;
      d.ecart = Infinity;
    }
    const poignet = j.wrist;
    if (poignet?.visible) {
      const q = poignet.getWorldQuaternion(this.q);
      if (!d.orientationOk) d.orientation.copy(q);
      else {
        // Lissage qui suit vite les vraies rotations et calme les petits tremblements.
        const vitesse = d.orientation.angleTo(q) / Math.max(dt, 1e-3);
        d.orientation.slerp(q, 1 - Math.exp(-dt * (8 + 10 * vitesse)));
      }
      d.orientationOk = true;
    } else d.orientationOk = false;
    // La paume : son centre, et la direction vers laquelle elle regarde (perpendiculaire à la
    // main, côté intérieur), d'après le poignet et les jointures de l'index et de l'auriculaire.
    const ip = j['index-finger-phalanx-proximal'];
    const pp = j['pinky-finger-phalanx-proximal'];
    const mp = j['middle-finger-phalanx-proximal'];
    d.paume.ok = Boolean(poignet?.visible && ip?.visible && pp?.visible && mp?.visible);
    if (d.paume.ok) {
      const w = poignet.getWorldPosition(this.v[1]);
      const a = ip.getWorldPosition(this.v[2]).sub(w);
      const b = pp.getWorldPosition(this.v[3]).sub(w);
      if (d.cote === 'left') d.paume.normale.crossVectors(b, a);
      else d.paume.normale.crossVectors(a, b);
      d.paume.normale.normalize();
      const base = mp.getWorldPosition(this.v[4]);
      d.paume.centre.copy(w).add(base).multiplyScalar(0.5);
      // Le creux de la main : 2,5 cm devant la paume. C'est lui que suit ce qu'on tient au poing
      // (il ne bouge pas quand les doigts se ferment ou s'ouvrent).
      d.filtrePrise.filtrer(this.v[2].copy(d.paume.centre).addScaledVector(d.paume.normale, 0.025), dt, d.prise);
      // Le poing : les quatre doigts repliés dans la paume.
      const longueur = Math.max(base.distanceTo(w), 0.04);
      let somme = 0;
      let n = 0;
      d.plis.index = Infinity;
      for (let k = 0; k < BOUTS.length; k++) {
        const b = j[BOUTS[k]];
        if (!b?.visible) continue;
        const pli = b.getWorldPosition(this.v[3]).distanceTo(d.paume.centre) / longueur;
        if (k === 0) d.plis.index = pli;
        else {
          somme += pli;
          n++;
        }
      }
      d.plis.autres = n === 3 ? somme / 3 : Infinity;
      const serre = d.plis.index < POING_SERRE && d.plis.autres < POING_SERRE && d.ecart > POING_POUCE;
      d.tPoing = serre ? d.tPoing + dt : 0;
      if (!d.poing && d.tPoing > POING_DELAI) d.poing = true;
      else if (d.poing && (d.plis.index > POING_OUVERT || d.plis.autres > POING_OUVERT)) d.poing = false;
    } else {
      d.poing = false;
      d.tPoing = 0;
      d.plis.index = d.plis.autres = Infinity;
      d.filtrePrise.oublier();
    }
  }

  /** La main `i` est-elle serrée en poing ? (un pincement vu par le casque à ce moment-là n'en est pas un) */
  enPoing(i) {
    const d = this.mains[i];
    return d.suivi && d.poing;
  }

  finir(d) {
    const e = d.etat;
    d.etat = null;
    if (!e) return;
    e.c.toucher(e.appui ? 'relache' : 'fin', e.appui ? e.uv : null, d.i, null);
  }
}
