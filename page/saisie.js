// Les mains et les manettes dans le casque.
//
// - Un rayon part de chaque main ou manette ; un point blanc montre ce qu'il touche. Avec les
//   mains, le rayon est lissé, il n'apparaît que s'il vise quelque chose, et il s'efface quand le
//   bout de l'index est près d'un panneau (on touche alors du doigt : page/doigts.js).
// - Au pincement, c'est ce que visait la main un instant avant qui compte : le geste de pincer
//   fait bouger le rayon, on garde donc la visée d'avant le geste.
// - La pièce : pincer (mains) ou gâchette (manettes) dessus pour la prendre. La main dans la
//   pièce : elle est tenue au point de pincement et suit la main comme un objet réel. De loin :
//   elle suit la main et tourne sur elle-même. Les deux mains : on la tourne et on change sa
//   taille (on écarte les mains).
// - En mode Éclater (page/assemblage.js) : pincer un corps le sort de l'assemblage, il suit la
//   main ; un corps dans chaque main, c'est permis. Le même corps pris à deux mains (ou un vide
//   de la pièce) : écarter les mains éclate tout l'assemblage.
// - Le poing (mains seulement, avec n'importe quel outil) : serrer le poing sur une pièce de
//   l'assemblage la sort, comme on prend un objet ; de loin (le rayon dessus), elle vient dans la
//   main. Ouvrir la main la lâche : près de sa place elle s'y remet, ailleurs elle reste là. Sur
//   une pièce d'un seul corps, le poing prend la pièce entière. Pincer reste le geste des outils.
// - En mode Tirer (page/tirer.js) : pincer une face plane, puis bouger la main le long de la
//   face ; au lâcher, NØDE CAD ajoute ou enlève la matière.
// - En mode Esquisser, Percer ou Congé (page/gestes.js) : pincer sur la pièce commence le geste de
//   l'outil, la main le règle, lâcher l'envoie à NØDE CAD.
//   Joystick : tourner (gauche-droite), changer la taille (haut-bas). A ou X : tout remettre à zéro.
// - L'établi (page/etabli.js) : pincer un outil le prend (ou le rayon dessus, de loin).
// - En visite (page/visite.js), la pièce est géante et on est dedans : pincer dans le vide tire
//   l'espace ; à deux mains, on tourne autour de la verticale et on change la taille.
// - Le pupitre : pincer ou gâchette sur un bouton l'actionne.
// - L'écran de NØDE CAD (page/ecran.js) : le rayon sur une vitre fait suivre le pointeur ;
//   pincer ou gâchette = clic (ou glisser si la main bouge) ; joystick = défiler ; B ou Y = clic droit.
// - Les vitres, le pavé et les panneaux se déplacent par la barre sous eux (pincer ou gâchette),
//   ou d'où qu'on vise avec le bouton de poignée. Ils se tournent vers soi quand on les pose.
//   Pendant qu'une main en tient un, pincer de l'autre main (n'importe où) et écarter ou
//   rapprocher les mains change sa taille ; elle est gardée d'une séance à l'autre (page/tailles.js).
// - Le panneau Outils (page/outils.js) : pincer un bouton, ou pincer un curseur et le faire glisser.
//   En mode Mesurer, pincer sur la pièce pose un point (page/mesure.js) ; en mode Corps, pincer
//   un corps le cache. Le cadre du plan de coupe (page/coupe.js) se prend à la main : le plan
//   suit alors la main.

import * as THREE from 'three';
import { FiltreUnEuro } from './doigts.js';
import { tourVertical } from './reel.js';
import { garderTaille, TAILLE_MAX, TAILLE_MIN } from './tailles.js';

const Y = new THREE.Vector3(0, 1, 0);
const AVANT = new THREE.Vector3(0, 0, -1);
const CARMIN = 0xef4a68;
const ECHELLE_MIN = 0.02;
const ECHELLE_MAX = 60;
const AVANT_PINCEMENT = 90; // ms : la visée retenue au pincement est celle d'il y a 90 ms
const AVANT_POING = 220; // ms : fermer le poing prend plus de temps et fait bouger le rayon davantage
const VENUE = 0.3; // s : le temps que met une pièce prise au poing, de loin, pour venir dans la main
const SUR_PIECE = ['piece', 'point', 'corps', 'element', 'face', 'geste'];
const doux = (t) => 1 - (1 - t) ** 3;

const zoneMorte = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);

export class Saisie {
  /**
   * @param {object} o
   * @param {THREE.WebGLRenderer} o.renderer
   * @param {THREE.Scene} o.scene
   * @param {THREE.Object3D} o.support ce que les mains déplacent (la pièce)
   * @param {() => ({objet: THREE.Object3D, boite: THREE.Box3} | null)} o.zonePiece la boîte de la pièce, dans le repère de `objet`
   * @param {import('./panneau.js').Panneau} o.panneau le pupitre
   * @param {import('./ecran.js').Ecran} o.ecran l'écran de NØDE CAD
   * @param {import('./outils.js').Outils} o.outils le panneau Outils (son `mode` dit l'outil choisi)
   * @param {import('./mesure.js').Mesure} o.mesure
   * @param {import('./coupe.js').Coupe} o.coupe
   * @param {import('./doigts.js').Doigts} [o.doigts] les doigts suivis (toucher, pincement, poignet)
   * @param {{bloque: (cote: string) => boolean}} [o.paume] le menu de la paume
   * @param {{lire: () => number, regler: (f: number) => void}} [o.eclatement] la vue éclatée (0 à 1)
   * @param {import('./assemblage.js').Assemblage} [o.assemblage] les corps qu'on sort à la main (mode Éclater)
   * @param {import('./tirer.js').Tirer} [o.tirer] la face qu'on tire ou qu'on pousse (mode Tirer)
   * @param {Record<string, object>} [o.gestes] les outils qui se règlent à la main, par mode (page/gestes.js)
   * @param {import('./etabli.js').Etabli} [o.etabli] l'établi et ses outils
   * @param {import('./visite.js').Visite} [o.visite] la visite de la pièce en géant
   * @param {import('./reel.js').Reel} [o.reel] la pièce dans la vraie pièce (table, sol, comparaison)
   * @param {(nom: string) => void} [o.surCorps] un corps pincé en mode Corps
   * @param {() => number | null} [o.echelleReelle] l'échelle du support où la pièce est en taille réelle
   * @param {(id: string) => void} o.surBouton
   * @param {() => void} o.surRemiseAZero
   */
  constructor(o) {
    Object.assign(this, o);
    this.raycaster = new THREE.Raycaster();
    this.tenue = null;
    this.dejaPris = false; // la pièce a-t-elle déjà été prise ? (pour l'aide)
    this.corpsVise = null; // en mode Corps ou Éclater, le corps sous un rayon
    this.pointCorps = new THREE.Vector3(); // là où le rayon le touche
    this.pieceVisee = false; // une main libre peut prendre la pièce (elle brille un peu)
    this.elementTenu = null; // le dernier corps pris en mode Éclater, tant qu'on le tient (pour l'aide)
    this.dejaDeuxMains = false; // la pièce a-t-elle déjà été prise à deux mains ? (pour la découverte)
    this.dejaPoing = false; // une pièce a-t-elle déjà été prise au poing ? (pour la découverte)
    this.dt = 0;
    this.actif = false; // une main vise ou tient quelque chose (pour savoir si quelqu'un joue)
    this.v = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
    this.q = [0, 1, 2].map(() => new THREE.Quaternion());
    this.m4 = new THREE.Matrix4();
    this.rayLocal = new THREE.Ray();
    this.survols = new Map();
    this.mains = [0, 1].map((i) => this.creerMain(i));
  }

  creerMain(i) {
    const rayon = this.renderer.xr.getController(i);
    const poigne = this.renderer.xr.getControllerGrip(i);
    this.scene.add(rayon, poigne);
    const geometrie = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
    const ligne = new THREE.Line(geometrie, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    ligne.visible = false;
    rayon.add(ligne);
    const curseur = new THREE.Mesh(new THREE.SphereGeometry(0.005, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    curseur.visible = false;
    this.scene.add(curseur);
    const m = {
      i,
      rayon,
      poigne,
      ligne,
      curseur,
      source: null,
      vise: null,
      tient: null,
      appuiEcran: false,
      glisse: null,
      element: null, // le corps que tient cette main (mode Éclater) : la prise de page/assemblage.js
      tire: false, // cette main tire une face (mode Tirer)
      geste: null, // l'outil que cette main règle (esquisse, perçage, congé : page/gestes.js)
      rayMonde: new THREE.Ray(), // son rayon à cette image
      boutonA: false,
      boutonB: false,
      historique: [], // [{ t, vise }] : les visées des 300 dernières ms
      rayons: Array.from({ length: 36 }, () => ({ t: -1, ray: new THREE.Ray() })), // ses derniers rayons (environ 400 ms)
      iRayon: 0,
      serre: false, // la main est fermée en poing
      filtreOrigine: new FiltreUnEuro(2.5, 25),
      filtreDirection: new FiltreUnEuro(2.5, 4),
      dansPiece: false,
    };
    rayon.addEventListener('connected', (e) => {
      m.source = e.data;
      ligne.visible = !e.data?.hand;
    });
    rayon.addEventListener('disconnected', () => {
      if (m.tient) this.lacher(m, m.tient);
      if (m.appuiEcran) this.lacher(m, 'select');
      m.serre = false;
      m.source = null;
      ligne.visible = false;
      curseur.visible = false;
    });
    rayon.addEventListener('selectstart', () => this.debutSelect(m));
    rayon.addEventListener('selectend', () => this.lacher(m, 'select'));
    rayon.addEventListener('squeezestart', () => this.appuyer(m, 'squeeze'));
    rayon.addEventListener('squeezeend', () => this.lacher(m, 'squeeze'));
    return m;
  }

  /** Une main suivie (et pas une manette) ? */
  estMain(m) {
    return Boolean(m.source?.hand);
  }

  /**
   * Position de la main : le point de pincement pour une main (le creux de la main quand elle
   * tient quelque chose au poing), sinon la poignée ou l'origine du rayon.
   */
  posMain(m, cible) {
    const d = this.estMain(m) ? this.doigts?.mains[m.i] : null;
    if (d?.suivi && d.paume.ok && (m.tient === 'poing' || (m.serre && !m.tient))) return cible.copy(d.prise);
    if (d?.suivi && d.pinceOk) return cible.copy(d.pince);
    return (m.poigne.visible ? m.poigne : m.rayon).getWorldPosition(cible);
  }

  /** Orientation de la main : le poignet (lissé) pour une main, sinon la poignée ou le rayon. */
  quatMain(m, cible) {
    const d = this.estMain(m) ? this.doigts?.mains[m.i] : null;
    if (d?.suivi && d.orientationOk) return cible.copy(d.orientation);
    return (m.poigne.visible ? m.poigne : m.rayon).getWorldQuaternion(cible);
  }

  /** Un retour au toucher : vibreur des manettes, petit son pour les mains. */
  vibrer(m, force, ms) {
    if (this.estMain(m)) {
      this.doigts?.son.toc(force);
      return;
    }
    try {
      m.source?.gamepad?.hapticActuators?.[0]?.pulse?.(force, ms);
    } catch {
      // Pas de vibreur : tant pis.
    }
  }

  /** La main pince : ce que le doigt ou le menu de la paume ne prennent pas déjà. */
  debutSelect(m) {
    if (this.estMain(m)) {
      // Un poing serré que le casque prend pour un pincement : ce n'en est pas un.
      if (m.serre || m.tient === 'poing' || this.doigts?.enPoing(m.i)) return;
      // Une fenêtre est tenue par l'autre main : cette main-ci la prend aussi, pour changer sa
      // taille, même tout près d'elle (on pose volontiers les deux mains sur ses bords).
      const tenue = this.tenue;
      if (tenue?.mode === 'vitre' && tenue.mains.length === 1 && tenue.mains[0] !== m && !m.tient) {
        this.prendre(m, 'select', tenue.objet, 'vitre');
        return;
      }
      // La main pince un outil de l'établi : elle le prend.
      const outil = this.etabli?.sousPince(this.posMain(m, this.v[0]));
      if (outil) {
        this.etabli.prendre(outil, m.source.handedness);
        return;
      }
      // Le bout du doigt touche un panneau : c'est le toucher qui agit, pas le rayon.
      if (this.doigts?.proche(m.i)) return;
      // La main gauche montre son menu : elle ne vise rien.
      if (this.paume?.bloque(m.source.handedness)) return;
      const avant = this.viseAvant(m, AVANT_PINCEMENT);
      if (avant) m.vise = avant;
    }
    this.appuyer(m, 'select');
  }

  /** La visée de la main il y a `ms` millisecondes (ou null). */
  viseAvant(m, ms) {
    const limite = performance.now() - ms;
    let trouve = null;
    for (const h of m.historique) {
      if (h.t > limite) break;
      trouve = h.vise;
    }
    return trouve;
  }

  appuyer(m, genre) {
    const v = m.vise;
    // Une fenêtre est tenue par l'autre main : cette main-ci la prend aussi, pour changer sa taille.
    const tenue = this.tenue;
    if (tenue?.mode === 'vitre' && tenue.mains.length === 1 && tenue.mains[0] !== m && !m.tient) {
      this.prendre(m, genre, tenue.objet, 'vitre');
      return;
    }
    if (genre === 'select' && v?.genre === 'bouton') {
      this.panneau.presser(v.bouton);
      this.vibrer(m, 0.35, 30);
      this.surBouton(v.bouton);
      return;
    }
    if (genre === 'select' && v?.genre === 'touche') {
      this.ecran.taper(v.touche);
      this.vibrer(m, 0.3, 25);
      return;
    }
    if (v?.genre === 'etabli') {
      if (genre === 'select' && v.outil) {
        this.etabli.prendre(v.outil, m.source?.handedness ?? null);
        this.vibrer(m, 0.35, 30);
      }
      return;
    }
    if (genre === 'select' && v?.genre === 'outil') {
      if (this.outils.appuyer(v)) m.glisse = this.outils;
      this.vibrer(m, 0.3, 25);
      return;
    }
    if (v?.genre === 'barre' || (genre === 'squeeze' && ['vitre', 'touche', 'panneau', 'bouton', 'outil'].includes(v?.genre))) {
      this.prendre(m, genre, v.objet, 'vitre');
      return;
    }
    if (v?.genre === 'plan') {
      // Le plan de coupe pris par son cadre : il devient libre et suit la main.
      this.coupe.passerEnLibre();
      this.prendre(m, genre, v.objet, 'objet');
      return;
    }
    if (genre === 'select' && v?.genre === 'point') {
      this.mesure.placer(v);
      this.vibrer(m, 0.4, 30);
      return;
    }
    if (genre === 'select' && v?.genre === 'corps') {
      this.surCorps?.(v.nom);
      return;
    }
    if (genre === 'select' && v?.genre === 'face') {
      // Mode Tirer : la face suit la main le long de sa normale.
      if (!m.tient && this.tirer.commencer(v, this.posMain(m, new THREE.Vector3()))) {
        m.tient = 'select';
        m.tire = true;
        this.vibrer(m, 0.5, 40);
      }
      return;
    }
    if (genre === 'select' && v?.genre === 'geste') {
      // Esquisser, Percer, Congé : l'outil commence, la main le règle jusqu'au lâcher.
      if (!m.tient && v.outil.commencer(v, this.posMain(m, new THREE.Vector3()))) {
        m.tient = 'select';
        m.geste = v.outil;
        this.vibrer(m, 0.5, 40);
      }
      return;
    }
    if (genre === 'select' && v?.genre === 'element' && this.tenue?.mode !== 'piece') {
      const autre = this.mains.find((x) => x !== m && x.element);
      if (autre && autre.element.e === v.e) {
        // Le même corps pris à deux mains : on ne le déchire pas, on écarte tout l'assemblage.
        const genreAutre = autre.tient ?? 'select';
        this.assemblage.annuler(autre.element);
        autre.element = null;
        autre.tient = null;
        autre.dansPiece = false;
        m.dansPiece = false;
        this.prendre(autre, genreAutre, this.support, 'piece');
        this.prendre(m, 'select', this.support, 'piece');
        return;
      }
      this.prendreElement(m, v);
      return;
    }
    if (v?.genre === 'vitre') {
      this.ecran.appuyer(m.i, v);
      m.appuiEcran = true;
      this.vibrer(m, 0.2, 15);
      return;
    }
    if (v?.genre === 'panneau' || v?.genre === 'touche') return;
    // Comparaison verrouillée sur la vraie pièce (page/reel.js) : la pièce ne se prend plus.
    if (this.reel?.verrouille()) return;
    const autreTient = this.tenue && this.tenue.mode === 'piece' && this.tenue.mains.length === 1 && this.tenue.mains[0] !== m;
    // En visite, pincer dans le vide tire l'espace.
    const dansLeVide = !v && Boolean(this.visite?.active);
    if (genre === 'squeeze' || v?.genre === 'piece' || v?.genre === 'point' || v?.genre === 'corps' || v?.genre === 'element' || autreTient || dansLeVide) {
      // La main dans la boîte de la pièce : on la tient comme un objet réel.
      m.dansPiece = v?.genre === 'piece' && v.distance === 0;
      this.prendre(m, genre, this.support, 'piece');
    }
  }

  /** Prend un objet : la pièce (une ou deux mains) ou un panneau (une main). */
  prendre(m, genre, objet, mode) {
    if (m.tient) return;
    if (this.tenue && this.tenue.objet !== objet) return;
    this.tenue ??= { objet, mode, mains: [] };
    if (this.tenue.mains.length >= (mode === 'piece' || mode === 'vitre' ? 2 : 1)) return;
    m.tient = genre;
    this.tenue.mains.push(m);
    if (mode === 'piece') this.dejaPris = true;
    if (mode === 'piece' && this.tenue.mains.length === 2) this.dejaDeuxMains = true;
    this.vibrer(m, 0.5, 40);
    this.depart();
  }

  /**
   * Une main sort un corps de l'assemblage : il la suit comme un objet réel. `genre` : 'select'
   * (pincé, en mode Éclater) ou 'poing' (serré dans la main, avec n'importe quel outil).
   */
  prendreElement(m, v, genre = 'select') {
    if (m.tient) return;
    const prise = this.assemblage.prendre(v.e);
    m.tient = genre;
    m.element = prise;
    this.elementTenu = prise;
    prise.p0 = this.posMain(m, new THREE.Vector3());
    prise.q0 = this.quatMain(m, new THREE.Quaternion());
    prise.objP0 = prise.position.clone();
    prise.objQ0 = prise.quaternion.clone();
    // Pris de près : le corps tourne autour des doigts. De loin : autour de son milieu, et il
    // suit la main un peu plus vite, pour le ramener sans marcher.
    // Au poing, le corps est tenu dans la main, même pris de loin.
    prise.poing = genre === 'poing';
    prise.rigide = v.distance === 0 || prise.poing;
    prise.pivot = prise.rigide ? prise.p0.clone() : prise.milieu.clone();
    prise.gain = prise.rigide ? 1 : THREE.MathUtils.clamp(prise.p0.distanceTo(prise.milieu) / 0.35, 1, 4);
    // Pris au poing de loin : il vient dans la main (l'endroit visé arrive au creux de la main).
    prise.venue = prise.poing && v.distance > 0 ? { k: 0, trajet: prise.p0.clone().sub(v.point) } : null;
    if (prise.venue) this.doigts?.son.ouvrir();
    this.vibrer(m, 0.5, 40);
  }

  /** Le corps tenu par une main suit cette main. */
  suivreElement(m) {
    const t = m.element;
    const p = this.posMain(m, this.v[0]);
    const dq = this.q[1].copy(t.q0).invert().premultiply(this.quatMain(m, this.q[0]));
    t.quaternion.copy(dq).multiply(t.objQ0);
    const depart = this.v[2].copy(t.objP0);
    if (t.venue) {
      t.venue.k = Math.min(1, t.venue.k + this.dt / VENUE);
      depart.addScaledVector(t.venue.trajet, doux(t.venue.k));
    }
    t.position.copy(depart).sub(t.pivot).applyQuaternion(dq).add(t.pivot).addScaledVector(this.v[1].copy(p).sub(t.p0), t.gain);
    this.assemblage.poser(t);
  }

  lacher(m, genre) {
    if (genre === 'select' && m.glisse) {
      m.glisse.relacher();
      m.glisse = null;
    }
    if (genre === 'select' && m.appuiEcran) {
      m.appuiEcran = false;
      if (this.ecran.relacher(m.i, m.vise?.genre === 'vitre' ? m.vise : null)) this.vibrer(m, 0.25, 15);
    }
    if (genre === 'select' && m.tire) {
      m.tire = false;
      m.tient = null;
      this.tirer.finir();
      this.vibrer(m, 0.4, 30);
      return;
    }
    if (genre === 'select' && m.geste) {
      const outil = m.geste;
      m.geste = null;
      m.tient = null;
      outil.finir();
      this.vibrer(m, 0.4, 30);
      return;
    }
    if (m.element && genre === m.tient) {
      if (this.elementTenu === m.element) this.elementTenu = this.mains.find((x) => x !== m && x.element)?.element ?? null;
      this.assemblage.lacher(m.element);
      m.element = null;
      m.tient = null;
      return;
    }
    if (!m.tient || m.tient !== genre) return;
    m.tient = null;
    if (!this.tenue) return;
    this.tenue.mains = this.tenue.mains.filter((x) => x !== m);
    if (this.tenue.mains.length === 0) {
      // Une fenêtre lâchée garde sa taille pour les prochaines séances.
      if (this.tenue.mode === 'vitre') garderTaille(this.tenue.objet.name, this.tenue.objet.scale.x);
      this.tenue = null;
    } else this.depart();
  }

  toutLacher() {
    for (const m of this.mains) {
      m.tient = null;
      m.appuiEcran = false;
      if (m.glisse) m.glisse.relacher();
      m.glisse = null;
      if (m.element) this.assemblage.lacher(m.element);
      m.element = null;
      if (m.tire) this.tirer.annuler();
      m.tire = false;
      if (m.geste) m.geste.annuler();
      m.geste = null;
    }
    this.elementTenu = null;
    this.tenue = null;
  }

  /** Note l'état de départ d'une prise (à une ou deux mains). */
  depart() {
    const t = this.tenue;
    const s = t.objet;
    t.objP0 = s.position.clone();
    t.objQ0 = s.quaternion.clone();
    t.objS0 = s.scale.x;
    // En visite, on est dans la pièce : elle ne tourne qu'autour de la verticale.
    t.visite = t.mode === 'piece' && Boolean(this.visite?.active);
    // Dans la vraie pièce (page/reel.js) : la machine au sol ou la pièce comparée glissent sur
    // leur surface (un tour autour de la verticale seulement), gardent leur vraie taille, et
    // bougent moins que la main en prise fine.
    const reel = t.mode === 'piece' && !t.visite ? this.reel : null;
    t.lacet = t.visite || reel?.contrainte() === 'lacet';
    t.echelleFixe = Boolean(reel?.echelleFixe());
    t.fin = reel?.finesse() ?? 1;
    const [a, b] = t.mains;
    if (!b) {
      t.p0 = this.posMain(a, new THREE.Vector3());
      t.q0 = this.quatMain(a, new THREE.Quaternion());
      // Prise dans la pièce : elle suit la main comme un objet tenu (elle tourne autour des doigts).
      t.rigide = t.mode === 'piece' && a.dansPiece && !t.visite && t.fin === 1;
      // Prise de loin : l'objet suit la main un peu plus vite, pour le ramener sans marcher.
      t.gain = t.visite ? 1.6 : t.fin < 1 ? t.fin : THREE.MathUtils.clamp(t.p0.distanceTo(t.objP0) / 0.35, 1, 4);
    } else {
      const pa = this.posMain(a, new THREE.Vector3());
      const pb = this.posMain(b, new THREE.Vector3());
      t.mil0 = pa.clone().add(pb).multiplyScalar(0.5);
      t.dir0 = pb.clone().sub(pa);
      t.dist0 = Math.max(t.dir0.length(), 0.02);
      t.dir0.normalize();
      t.eclat0 = this.eclatement?.lire() ?? 0;
    }
  }

  /** L'objet tenu suit la ou les mains. Un panneau se tourne vers la tête. */
  suivre() {
    for (const m of this.mains) {
      if (m.element) this.suivreElement(m);
      if (m.tire) this.tirer.suivre(this.posMain(m, this.v[0]));
      if (m.geste) m.geste.suivre(this.posMain(m, this.v[0]), m.rayMonde);
    }
    const t = this.tenue;
    if (!t) return;
    const s = t.objet;
    const [a, b] = t.mains;
    if (t.mode === 'vitre' && b) {
      // Une fenêtre tenue à deux mains : écarter les mains l'agrandit, les rapprocher la réduit ;
      // elle suit le milieu des mains et reste tournée vers soi.
      const pa = this.posMain(a, this.v[0]);
      const pb = this.posMain(b, this.v[1]);
      const dist = Math.max(pa.distanceTo(pb), 0.02);
      const echelle = THREE.MathUtils.clamp((t.objS0 * dist) / t.dist0, TAILLE_MIN, TAILLE_MAX);
      s.scale.setScalar(echelle);
      s.position.copy(pa).add(pb).multiplyScalar(0.5).sub(t.mil0).add(t.objP0);
      s.lookAt(this.renderer.xr.getCamera().getWorldPosition(this.v[2]));
    } else if (t.mode === 'vitre') {
      const p = this.posMain(a, this.v[0]);
      s.position.copy(p).sub(t.p0).multiplyScalar(t.gain).add(t.objP0);
      s.lookAt(this.renderer.xr.getCamera().getWorldPosition(this.v[1]));
    } else if (!b) {
      const p = this.posMain(a, this.v[0]);
      const q = this.quatMain(a, this.q[0]);
      const dq = this.q[1].copy(t.q0).invert().premultiply(q);
      // Sur sa surface, la pièce ne tourne qu'autour de la verticale ; en prise fine, moins que la main.
      if (t.lacet) tourVertical(dq, dq);
      if (t.fin < 1) dq.copy(this.q[2].identity().slerp(dq, t.fin));
      // En visite, la main tire l'espace sans le faire tourner.
      if (!t.visite) s.quaternion.copy(dq).multiply(t.objQ0);
      if (t.rigide) s.position.copy(t.objP0).sub(t.p0).applyQuaternion(dq).add(p);
      else s.position.copy(p).sub(t.p0).multiplyScalar(t.gain).add(t.objP0);
    } else {
      const pa = this.posMain(a, this.v[0]);
      const pb = this.posMain(b, this.v[1]);
      const mil = this.v[2].copy(pa).add(pb).multiplyScalar(0.5);
      const dir = this.v[3].copy(pb).sub(pa);
      const dist = Math.max(dir.length(), 0.02);
      dir.normalize();
      const rot = this.q[0];
      if (t.lacet) rot.setFromAxisAngle(Y, Math.atan2(dir.x, dir.z) - Math.atan2(t.dir0.x, t.dir0.z));
      else rot.setFromUnitVectors(t.dir0, dir);
      if (t.fin < 1) {
        // Prise fine : la pièce tourne et avance moins que les mains.
        rot.copy(this.q[2].identity().slerp(rot, t.fin));
        mil.sub(t.mil0).multiplyScalar(t.fin).add(t.mil0);
      }
      s.quaternion.copy(rot).multiply(t.objQ0);
      if (t.mode === 'piece' && this.outils?.mode === 'eclater' && this.eclatement) {
        // Mode Éclater : écarter les mains éclate la pièce (30 cm de plus = tout éclaté), sans l'agrandir.
        this.eclatement.regler(THREE.MathUtils.clamp(t.eclat0 + (dist - t.dist0) / 0.3, 0, 1));
        s.position.copy(t.objP0).sub(t.mil0).applyQuaternion(rot).add(mil);
      } else {
        let echelle = t.echelleFixe ? t.objS0 : THREE.MathUtils.clamp((t.objS0 * dist) / t.dist0, ECHELLE_MIN, ECHELLE_MAX);
        // La taille réelle est aimantée : à 6 % près du 1:1, la pièce s'y arrête, avec un « toc ».
        const reelle = t.mode === 'piece' && !t.echelleFixe ? (this.echelleReelle?.() ?? null) : null;
        const aimant = reelle !== null && Math.abs(Math.log(echelle / reelle)) < Math.log(1.06);
        if (aimant) echelle = reelle;
        if (aimant && !t.aimant) {
          this.vibrer(a, 0.5, 40);
          this.vibrer(b, 0.5, 40);
        }
        t.aimant = aimant;
        s.scale.setScalar(echelle);
        s.position.copy(t.objP0).sub(t.mil0).multiplyScalar(echelle / t.objS0).applyQuaternion(rot).add(mil);
      }
    }
  }

  /** Le rayon de la main il y a `ms` millisecondes (le plus ancien qu'on ait, à défaut). */
  rayAvant(m, ms) {
    const limite = performance.now() - ms;
    let trouve = null;
    let ancien = null;
    for (const r of m.rayons) {
      if (r.t < 0) continue;
      if (r.t <= limite && (!trouve || r.t > trouve.t)) trouve = r;
      if (!ancien || r.t < ancien.t) ancien = r;
    }
    return (trouve ?? ancien)?.ray ?? m.rayMonde;
  }

  /**
   * Le poing : la main qui se ferme prend la pièce de l'assemblage qu'elle touche (ou que visait
   * son rayon : elle vient alors dans la main) ; la main qui s'ouvre la lâche. Sans assemblage à
   * démonter, ou à côté de tout corps, le poing prend la pièce entière.
   */
  poing(m, zone) {
    const d = this.doigts?.mains[m.i];
    const serre = Boolean(d?.suivi && d.poing);
    if (serre === m.serre) return;
    m.serre = serre;
    if (!serre) {
      this.lacher(m, 'poing');
      return;
    }
    if (m.tient || m.glisse || m.appuiEcran || !zone) return;
    if (this.doigts.proche(m.i) || this.paume?.bloque(m.source.handedness)) return;
    if (this.visite?.active || this.reel?.verrouille()) return;
    // Une main qui pend le long du corps se ferme souvent toute seule : seul compte un poing qu'on regarde.
    const camera = this.renderer.xr.getCamera();
    const vers = this.v[0].copy(d.prise).sub(camera.getWorldPosition(this.v[1])).normalize();
    if (vers.dot(camera.getWorldDirection(this.v[2])) < 0.25) return;
    // Ce que visait la main avant de se fermer ; un panneau ou une vitre devant : on ne prend rien à travers.
    const v = this.viseAvant(m, AVANT_POING) ?? m.vise;
    if (v && !SUR_PIECE.includes(v.genre)) return;
    this.raycaster.ray.copy(this.rayAvant(m, AVANT_POING));
    const touche = this.assemblage?.demontable() ? this.assemblage.viser(this.raycaster, d.prise) : null;
    this.raycaster.ray.copy(m.rayMonde);
    if (touche) {
      this.prendreElement(m, touche, 'poing');
      this.dejaPoing = true;
      return;
    }
    if (!v) return;
    m.dansPiece = v.genre === 'piece' && v.distance === 0;
    this.prendre(m, 'poing', this.support, 'piece');
  }

  /** Ce que vise une main sur la pièce (sa boîte, un peu agrandie), ou null. */
  viserPiece(m, zone) {
    const { objet, boite } = zone;
    objet.updateWorldMatrix(true, false);
    const inverse = this.m4.copy(objet.matrixWorld).invert();
    const main = this.posMain(m, this.v[0]);
    // (En visite, on est toujours dedans : la pièce ne passe pas devant les panneaux pour autant.)
    if (!this.visite?.active && boite.containsPoint(this.v[1].copy(main).applyMatrix4(inverse))) return { point: main.clone(), distance: 0 };
    const rayon = this.rayLocal.copy(this.raycaster.ray).applyMatrix4(inverse);
    const touche = rayon.intersectBox(boite, this.v[2]);
    if (!touche) return null;
    const point = touche.clone().applyMatrix4(objet.matrixWorld);
    return { point, distance: point.distanceTo(this.raycaster.ray.origin) };
  }

  /** Ce que vise une main : le plus proche du pupitre, de l'écran et de la pièce. */
  viser(m, zone) {
    const candidats = [];
    const surPanneau = this.panneau.viser(this.raycaster);
    if (surPanneau) {
      const genre = surPanneau.barre ? 'barre' : surPanneau.bouton ? 'bouton' : 'panneau';
      candidats.push({ ...surPanneau, genre, objet: this.panneau.groupe });
    }
    const surEcran = this.ecran?.viser(this.raycaster);
    if (surEcran) candidats.push(surEcran);
    const surOutils = this.outils?.viser(this.raycaster);
    if (surOutils) candidats.push(surOutils);
    const surPlan = this.coupe?.viser(this.raycaster);
    if (surPlan) candidats.push(surPlan);
    const surEtabli = this.etabli?.viser(this.raycaster);
    if (surEtabli) candidats.push(surEtabli);
    // La boîte de la pièce d'abord (presque gratuit) : un rayon qui passe à côté ne cherche
    // pas plus loin, même sur une grosse machine.
    const versPiece = zone ? this.viserPiece(m, zone) : null;
    // En mode Mesurer ou Corps, le rayon touche la pièce elle-même (et pas sa boîte).
    const mode = this.outils?.mode;
    const surface = versPiece && (mode === 'mesurer' || mode === 'corps') ? this.mesure.viser(this.raycaster) : null;
    const surPoint = mode === 'mesurer' ? surface : null;
    if (surPoint) candidats.push(surPoint);
    const surCorps = mode === 'corps' && surface ? { genre: 'corps', nom: surface.info.corps, point: surface.point, distance: surface.distance } : null;
    if (surCorps) candidats.push(surCorps);
    // En mode Éclater, chaque corps se prend à part (même sorti de la boîte de la pièce).
    const trouve = mode === 'eclater' && this.assemblage?.demontable() ? this.assemblage.viser(this.raycaster, this.posMain(m, this.v[4])) : null;
    const surElement = trouve ? { genre: 'element', e: trouve.e, nom: trouve.e.nom, point: trouve.point, distance: trouve.distance } : null;
    if (surElement) candidats.push(surElement);
    // En mode Tirer, le rayon touche une face (sans accroche aux arêtes).
    const touche = mode === 'tirer' && versPiece && this.tirer ? this.mesure.viser(this.raycaster, { accroche: false }) : null;
    const surFace = touche ? { ...touche, genre: 'face' } : null;
    if (surFace) candidats.push(surFace);
    // Esquisser, Percer, Congé : l'outil dit lui-même ce qu'il peut prendre sous ce rayon.
    const outil = this.gestes?.[mode];
    const surGeste = outil && (versPiece || outil.partout) ? outil.viser(this.raycaster, this.posMain(m, this.v[4]), this.mesure) : null;
    if (surGeste) candidats.push(surGeste);
    if (versPiece && !surPoint && !surCorps && !surElement && !surFace && !surGeste) candidats.push({ genre: 'piece', ...versPiece });
    // La pièce ne passe devant que si la main est dedans (distance 0) ou vraiment plus près.
    candidats.sort((a, b) => a.distance - b.distance);
    return candidats[0] ?? null;
  }

  /** Le rayon d'une main : lissé (il ne tremble pas), et le trait affiché le suit. */
  lisserRayon(m, dt) {
    const ray = this.raycaster.ray;
    m.filtreOrigine.filtrer(ray.origin, dt, ray.origin);
    m.filtreDirection.filtrer(ray.direction, dt, ray.direction).normalize();
    // Le trait est rangé sous le rayon brut : on le pose sur le rayon lissé, dans ce repère.
    const inverse = this.m4.copy(m.rayon.matrixWorld).invert();
    m.ligne.position.copy(ray.origin).applyMatrix4(inverse);
    const dir = this.v[5].copy(ray.direction).transformDirection(inverse);
    m.ligne.quaternion.setFromUnitVectors(AVANT, dir);
  }

  /** À chaque image, dans le casque. */
  mettreAJour(dt) {
    this.dt = dt;
    const zone = this.zonePiece();
    const maintenant = performance.now();
    this.survols.clear();
    let region = null;
    let point = null;
    let corps = null;
    let face = null;
    let geste = null;
    this.pieceVisee = false;
    for (const m of this.mains) {
      m.vise = null;
      if (!m.source) continue;
      const main = this.estMain(m);
      m.rayon.updateWorldMatrix(true, false);
      this.raycaster.setFromXRController(m.rayon);
      if (main) this.lisserRayon(m, dt);
      else {
        m.filtreOrigine.oublier();
        m.filtreDirection.oublier();
        m.ligne.position.set(0, 0, 0);
        m.ligne.quaternion.identity();
      }
      m.rayMonde.copy(this.raycaster.ray);
      const note = m.rayons[m.iRayon];
      m.iRayon = (m.iRayon + 1) % m.rayons.length;
      note.t = maintenant;
      note.ray.copy(m.rayMonde);
      // Un curseur tenu suit le rayon, même s'il sort du panneau.
      if (m.glisse) m.glisse.glisser(this.raycaster.ray);
      // Une main dont le doigt touche un panneau, ou qui montre son menu, ne vise rien.
      const libre = !main || !(this.doigts?.proche(m.i) || this.paume?.bloque(m.source.handedness));
      m.vise = libre ? this.viser(m, zone) : null;
      m.historique.push({ t: maintenant, vise: m.vise });
      while (m.historique.length && maintenant - m.historique[0].t > 300) m.historique.shift();
      if (main) this.poing(m, zone);
      const v = m.vise;
      if (v?.genre === 'bouton') this.survols.set('bouton', v.bouton);
      if (v?.genre === 'touche') this.survols.set('touche', v.touche);
      if (v?.genre === 'barre' || v?.genre === 'plan') this.survols.set(v.objet, true);
      if (v?.genre === 'outil') region ??= v.region;
      if (v?.genre === 'etabli' && v.outil) this.survols.set('etabli', v.outil);
      const enVisite = Boolean(this.visite?.active);
      if (v?.genre === 'piece' && !m.tient && !enVisite && !this.reel?.verrouille()) this.pieceVisee = true;
      if (v?.genre === 'point' && !m.tient) point ??= v;
      if ((v?.genre === 'corps' || v?.genre === 'element') && !m.tient && corps === null) {
        corps = v.nom;
        this.pointCorps.copy(v.point);
      }
      if (v?.genre === 'face' && !m.tient) face ??= v;
      if (v?.genre === 'geste' && !m.tient) geste ??= v;
      if (v?.genre === 'vitre' && !m.tient) this.ecran.survoler(m.i, v);
      m.ligne.scale.z = v ? Math.max(0.01, v.distance) : 1.2;
      const actif = m.tient || m.glisse || v?.genre === 'bouton' || v?.genre === 'touche' || v?.genre === 'barre' || v?.genre === 'plan' || (v?.genre === 'outil' && v.region) || v?.genre === 'corps' || v?.genre === 'element' || v?.genre === 'face' || v?.genre === 'geste' || (v?.genre === 'etabli' && v.outil) || m.appuiEcran;
      m.ligne.material.color.setHex(actif ? CARMIN : 0xffffff);
      m.ligne.material.opacity = v || m.tient ? 0.9 : 0.4;
      // Une main ne montre son rayon que s'il vise quelque chose : moins de traits dans la vue.
      // (En visite, le rayon qui ne touche que le fond de la pièce ne se montre pas.)
      const montre = libre && Boolean(v) && v.distance > 0 && !(enVisite && v.genre === 'piece');
      if (main) m.ligne.visible = montre;
      else if (enVisite && v?.genre === 'piece') m.ligne.scale.z = 1.2;
      m.curseur.visible = montre && !m.tient;
      if (v) m.curseur.position.copy(v.point);
    }
    // Ce que survolent les doigts s'éclaire aussi.
    if (this.doigts) {
      for (const [k, val] of this.doigts.survols) if (!this.survols.has(k)) this.survols.set(k, val);
      region ??= this.doigts.survols.get('outil') ?? null;
    }
    this.corpsVise = corps;
    this.actif = this.mains.some((m) => m.source && (m.tient || m.glisse || m.appuiEcran || m.vise));
    this.panneau.survoler(this.survols.get('bouton') ?? null);
    this.panneau.barre.material.opacity = this.survols.has(this.panneau.groupe) ? 0.95 : 0.5;
    this.ecran?.animer(this.survols);
    if (this.outils) {
      this.outils.survoler(region);
      this.outils.barre.material.opacity = this.survols.has(this.outils.groupe) ? 0.95 : 0.5;
    }
    this.mesure?.survoler(point);
    this.tirer?.survoler(face);
    this.gestes?.[this.outils?.mode]?.survoler(geste);
    this.suivre();
    this.manettes(dt);
  }

  manettes(dt) {
    const s = this.support;
    for (const m of this.mains) {
      const gp = m.source?.gamepad;
      if (!gp || m.source.hand) continue;
      const a = Boolean(gp.buttons[4]?.pressed);
      if (a && !m.boutonA) this.surRemiseAZero();
      m.boutonA = a;
      const b = Boolean(gp.buttons[5]?.pressed);
      if (b && !m.boutonB && m.vise?.genre === 'vitre') this.ecran.clicDroit(m.vise);
      m.boutonB = b;
      if (gp.axes.length < 4) continue;
      const x = zoneMorte(gp.axes[2]);
      const y = zoneMorte(gp.axes[3]);
      // Sur une vitre, le joystick fait défiler NØDE CAD.
      if (m.vise?.genre === 'vitre' && !m.tient) {
        if (y) this.ecran.defiler(m.vise, y, dt);
        continue;
      }
      // En tenant un panneau, haut-bas change sa taille.
      if (this.tenue?.mode === 'vitre' && this.tenue.mains[0] === m) {
        if (y) this.tenue.objet.scale.setScalar(THREE.MathUtils.clamp(this.tenue.objet.scale.x * Math.exp(-y * 1.2 * dt), 0.3, 4));
        continue;
      }
      if (this.tenue || this.reel?.verrouille()) continue;
      if (x) s.rotateOnWorldAxis(Y, -x * 1.8 * dt * (this.reel?.finesse() ?? 1));
      // (À sa vraie taille dans la vraie pièce, la pièce ne change pas de taille.)
      if (y && !this.reel?.echelleFixe()) s.scale.setScalar(THREE.MathUtils.clamp(s.scale.x * Math.exp(-y * 1.2 * dt), ECHELLE_MIN, ECHELLE_MAX));
    }
  }
}
