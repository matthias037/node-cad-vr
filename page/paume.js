// Le menu dans la paume, et la bulle d'aide au-dessus de la pièce.
//
// Ouvrez une main, paume vers vous (la gauche ou la droite : gauchers comme droitiers) : le menu
// apparaît à côté de la main, du côté de l'autre main. On appuie du bout de l'index de l'autre
// main (page/doigts.js). C'est le seul menu : rien ne suit la tête.
//
// Deux pages, de gros boutons de 5 cm :
// - « Outils » : Mesurer, Couper, Éclater, Corps, Cotes, Tirer, Esquisser, Percer, Congé, Arbre,
//   Annuler, Rétablir. L'outil pris reste allumé ; le toucher encore le repose (mains nues).
// - « Affichage » : Zéro, Taille réelle, Visiter, Décor ; les fenêtres de NØDE CAD, son assistant
//   (Agent), le panneau de l'outil, Voix ; Sur la table, Au sol, Comparer, Quitter.
// Tout en bas, les réglages de l'outil pris (effacer les mesures, axe de coupe, rectangle ou
// cercle…) et « Rassembler » quand des pièces ont été sorties de l'assemblage.
//
// Sa taille se règle par les boutons − et + de son en-tête (de 70 % à 150 %), et reste d'une
// séance à l'autre (page/tailles.js).
//
// Le menu ne tremble pas avec la main : il ne la rejoint que si elle s'est vraiment déplacée, et
// il ne bouge plus du tout quand le doigt s'en approche : la cible reste stable pendant l'appui.
//
// La bulle, au-dessus de la pièce, dit en une ligne quoi faire avec l'outil choisi.

import * as THREE from 'three';
import { garderTaille, lireTaille } from './tailles.js';

const MM = 0.00025; // un point du canevas = 0,25 mm dans le casque
const B = 196; // côté d'un bouton : 4,9 cm
const COLONNES = 4;
const E = 14; // écart entre deux boutons
const M = 20; // marge
const ENTETE = 84;
const ONGLET = 100; // hauteur des deux onglets : 2,5 cm (ils font 10 cm de large)
const BAS = 116; // la rangée des réglages de l'outil
const L = 2 * M + COLONNES * B + (COLONNES - 1) * E;
const Y_ONGLETS = M + ENTETE + 6;
const Y_GRILLE = Y_ONGLETS + ONGLET + 12;
const Y_BAS = Y_GRILLE + 3 * B + 2 * E + 14;
const H = Y_BAS + BAS + M;
const CARMIN = '#ef4a68';
const POLICE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const HAUT = new THREE.Vector3(0, 1, 0);
const COTES = ['left', 'right'];
const NOM = 'menu de la paume';
const TAILLE_MENU_MIN = 0.7;
const TAILLE_MENU_MAX = 1.5;
const L_TAILLE = 70; // largeur des boutons − et + de l'en-tête
const autreCote = (cote) => (cote === 'left' ? 'right' : 'left');

/** Les outils du menu (ceux de NØDE CAD dans le casque), dans l'ordre de la page « Outils ». */
export const OUTILS_MENU = ['mesurer', 'couper', 'eclater', 'corps', 'parametres', 'tirer', 'esquisse', 'percer', 'conge', 'arbre'];
const PAGES = {
  outils: [...OUTILS_MENU, 'annuler', 'retablir'],
  vue: ['zero', 'echelle', 'visiter', 'decor', 'ecran', 'agent', 'panneau', 'voix', 'table', 'sol', 'comparer', 'quitter'],
};
const ONGLETS = [
  ['outils', 'Outils'],
  ['vue', 'Affichage'],
];
const LIBELLES = {
  mesurer: 'Mesurer',
  couper: 'Couper',
  eclater: 'Éclater',
  corps: 'Corps',
  parametres: 'Cotes',
  tirer: 'Tirer',
  esquisse: 'Esquisser',
  percer: 'Percer',
  conge: 'Congé',
  arbre: 'Arbre',
  annuler: 'Annuler',
  retablir: 'Rétablir',
  zero: 'Zéro',
  sol: 'Au sol',
  comparer: 'Comparer',
  visiter: 'Visiter',
  decor: 'Décor',
  voix: 'Voix',
  ecran: 'Écran',
  agent: 'Agent',
  panneau: 'Panneau',
  quitter: 'Quitter',
};
const DECORS = ['Pièce réelle', 'Pénombre', 'Atelier'];

/** Une icône simple, dessinée au trait, centrée en (cx, cy), dans un carré de côté `t`. */
export function dessinerIcone(c, id, cx, cy, t, couleur, accent = CARMIN) {
  c.save();
  c.translate(cx, cy);
  c.scale(t / 100, t / 100);
  c.strokeStyle = couleur;
  c.fillStyle = couleur;
  c.lineWidth = 8;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const trait = (...p) => {
    c.beginPath();
    c.moveTo(p[0], p[1]);
    for (let k = 2; k < p.length; k += 2) c.lineTo(p[k], p[k + 1]);
    c.stroke();
  };
  switch (id) {
    case 'prendre': // une main ouverte
      c.beginPath();
      c.roundRect(-24, -4, 46, 44, 16);
      c.stroke();
      for (const [x, h] of [[-17, 30], [-5, 38], [7, 36], [17, 27]]) trait(x, -4, x, -4 - h);
      trait(-24, 20, -42, 2);
      break;
    case 'mesurer': // une règle en biais, graduée
      c.rotate(-Math.PI / 4);
      c.beginPath();
      c.roundRect(-46, -15, 92, 30, 6);
      c.stroke();
      c.lineWidth = 6;
      for (let k = -3; k <= 3; k++) trait(k * 12, -15, k * 12, k % 2 ? -5 : 1);
      break;
    case 'couper': // un bloc coupé : moitié pleine, et le plan qui le traverse
      c.beginPath();
      c.rect(-34, -28, 68, 56);
      c.stroke();
      c.globalAlpha = 0.45;
      c.fillRect(-34, -28, 34, 56);
      c.globalAlpha = 1;
      c.strokeStyle = accent;
      trait(0, -44, 0, 44);
      break;
    case 'eclater': // quatre morceaux qui s'écartent
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        c.beginPath();
        c.rect(sx * 25 - 12, sy * 25 - 12, 24, 24);
        c.stroke();
      }
      c.beginPath();
      c.arc(0, 0, 6, 0, Math.PI * 2);
      c.fill();
      break;
    case 'corps': // des calques
      trait(-38, -12, 0, -30, 38, -12, 0, 6, -38, -12);
      trait(-38, 6, 0, 24, 38, 6);
      trait(-38, 22, 0, 40, 38, 22);
      break;
    case 'parametres': // trois curseurs
      for (const [y, x] of [[-26, 16], [0, -16], [26, 6]]) {
        trait(-40, y, 40, y);
        c.beginPath();
        c.arc(x, y, 10, 0, Math.PI * 2);
        c.fill();
      }
      break;
    case 'ecran': // un moniteur
      c.beginPath();
      c.roundRect(-42, -32, 84, 54, 8);
      c.stroke();
      trait(0, 22, 0, 34);
      trait(-20, 36, 20, 36);
      break;
    case 'echelle': // « 1:1 »
      c.font = `800 46px ${POLICE}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('1:1', 0, 2);
      break;
    case 'zero': { // une flèche qui fait le tour
      c.beginPath();
      c.arc(0, 4, 30, -Math.PI * 0.3, Math.PI * 1.42);
      c.stroke();
      const a = Math.PI * 1.42;
      const x = 30 * Math.cos(a);
      const y = 4 + 30 * Math.sin(a);
      c.beginPath();
      c.moveTo(x + 14, y);
      c.lineTo(x - 6, y - 11);
      c.lineTo(x - 6, y + 11);
      c.closePath();
      c.fill();
      break;
    }
    case 'tirer': // un bloc dont on tire le dessus
      c.beginPath();
      c.rect(-32, 6, 64, 32);
      c.stroke();
      c.strokeStyle = accent;
      trait(0, 0, 0, -40);
      trait(-15, -25, 0, -41, 15, -25);
      break;
    case 'agent': // une bulle de parole, trois points dedans
      c.beginPath();
      c.roundRect(-42, -34, 84, 56, 16);
      c.stroke();
      trait(-18, 22, -26, 40, -2, 22);
      for (const x of [-20, 0, 20]) {
        c.beginPath();
        c.arc(x, -6, 5.5, 0, Math.PI * 2);
        c.fill();
      }
      break;
    case 'annuler': { // une flèche qui revient en arrière
      c.beginPath();
      c.arc(2, 8, 28, Math.PI * 1.15, Math.PI * 0.3);
      c.stroke();
      c.beginPath();
      c.moveTo(-31, 9);
      c.lineTo(-13, 0);
      c.lineTo(-33, -11);
      c.closePath();
      c.fill();
      break;
    }
    case 'retablir': { // la flèche d'Annuler, dans l'autre sens
      c.scale(-1, 1);
      c.beginPath();
      c.arc(2, 8, 28, Math.PI * 1.15, Math.PI * 0.3);
      c.stroke();
      c.beginPath();
      c.moveTo(-31, 9);
      c.lineTo(-13, 0);
      c.lineTo(-33, -11);
      c.closePath();
      c.fill();
      break;
    }
    case 'etabli': // un plateau et trois outils dessus
      trait(-44, 24, 44, 24);
      trait(-36, 24, -36, 38);
      trait(36, 24, 36, 38);
      c.strokeStyle = accent;
      trait(-28, 8, -28, -26);
      c.strokeStyle = couleur;
      c.beginPath();
      c.arc(0, -4, 13, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.rect(20, -14, 18, 24);
      c.stroke();
      break;
    case 'visiter': // un cube où l'on entre
      c.beginPath();
      c.rect(-14, -30, 54, 58);
      c.stroke();
      c.strokeStyle = accent;
      trait(-44, 0, 6, 0);
      trait(-8, -15, 8, 0, -8, 15);
      break;
    case 'decor': // un demi-disque plein : le jour et la nuit
      c.beginPath();
      c.arc(0, 0, 32, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.arc(0, 0, 32, Math.PI / 2, Math.PI * 1.5);
      c.fill();
      break;
    case 'voix': // un micro
      c.beginPath();
      c.roundRect(-13, -40, 26, 48, 13);
      c.stroke();
      c.beginPath();
      c.arc(0, 2, 26, Math.PI * 0.05, Math.PI * 0.95);
      c.stroke();
      trait(0, 28, 0, 40);
      trait(-16, 40, 16, 40);
      break;
    case 'panneau': // une fenêtre avec des lignes
      c.beginPath();
      c.roundRect(-40, -32, 80, 64, 10);
      c.stroke();
      c.lineWidth = 6;
      trait(-24, -12, 24, -12);
      trait(-24, 4, 24, 4);
      trait(-24, 20, 6, 20);
      break;
    case 'quitter': // une porte et une flèche qui sort
      trait(8, -34, -34, -34, -34, 34, 8, 34);
      c.strokeStyle = accent;
      trait(-10, 0, 40, 0);
      trait(26, -14, 40, 0, 26, 14);
      break;
    case 'esquisse': // un crayon en biais
      c.rotate(Math.PI / 4);
      c.beginPath();
      c.rect(-9, -40, 18, 58);
      c.stroke();
      trait(-9, 18, 0, 40, 9, 18);
      trait(-9, -26, 9, -26);
      break;
    case 'percer': // un trou vu de dessus, avec sa croix
      c.beginPath();
      c.arc(0, 0, 28, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = accent;
      trait(-42, 0, 42, 0);
      trait(0, -42, 0, 42);
      break;
    case 'conge': // un coin arrondi
      trait(-36, 36, -36, -36, 4, -36);
      c.beginPath();
      c.arc(4, -4, 32, -Math.PI / 2, 0);
      c.stroke();
      trait(36, -4, 36, 36, -36, 36);
      break;
    case 'arbre': // un tronc et trois étapes
      trait(-34, -34, -34, 34);
      for (const y of [-24, 2, 28]) {
        trait(-34, y, -18, y);
        c.beginPath();
        c.roundRect(-16, y - 9, 54, 18, 5);
        c.stroke();
      }
      break;
    case 'micro': // comme Voix
      c.beginPath();
      c.roundRect(-13, -40, 26, 48, 13);
      c.stroke();
      c.beginPath();
      c.arc(0, 2, 26, Math.PI * 0.05, Math.PI * 0.95);
      c.stroke();
      trait(0, 28, 0, 40);
      break;
    case 'ecrire': // un clavier : trois rangées de touches
      c.beginPath();
      c.roundRect(-44, -26, 88, 52, 10);
      c.stroke();
      c.lineWidth = 6;
      for (const x of [-26, -9, 9, 26]) trait(x, -10, x + 1, -10);
      trait(-22, 10, 22, 10);
      break;
    case 'table': // une table, et un bloc posé dessus
      trait(-42, 6, 42, 6);
      trait(-32, 6, -32, 40);
      trait(32, 6, 32, 40);
      c.strokeStyle = accent;
      c.beginPath();
      c.rect(-16, -30, 32, 30);
      c.stroke();
      break;
    case 'sol': // une machine debout sur le sol, entre deux murs
      trait(-44, 38, 44, 38);
      trait(-44, -38, -44, 38);
      trait(44, -38, 44, 38);
      c.strokeStyle = accent;
      c.beginPath();
      c.rect(-18, -18, 36, 56);
      c.stroke();
      break;
    case 'comparer': // deux contours presque superposés
      c.beginPath();
      c.rect(-36, -24, 54, 44);
      c.stroke();
      c.strokeStyle = accent;
      c.setLineDash([10, 9]);
      c.beginPath();
      c.rect(-20, -34, 54, 44);
      c.stroke();
      c.setLineDash([]);
      break;
    case 'poing': // un poing serré, vu de face
      c.beginPath();
      c.roundRect(-30, -24, 60, 52, 16);
      c.stroke();
      c.lineWidth = 6;
      for (const x of [-15, 0, 15]) trait(x, -24, x, -4);
      c.lineWidth = 8;
      c.strokeStyle = accent;
      trait(-30, 8, -4, 8, 6, 20);
      break;
    case 'alerte': // un point d'exclamation
      trait(0, -34, 0, 10);
      c.beginPath();
      c.arc(0, 32, 6, 0, Math.PI * 2);
      c.fill();
      break;
    default:
      break;
  }
  c.restore();
}

function arrondi(c, x, y, l, h, r) {
  c.beginPath();
  c.roundRect(x, y, l, h, r);
}

/** Coupe un texte trop long avec « … ». */
function couper(c, texte, largeur) {
  if (c.measureText(texte).width <= largeur) return texte;
  let t = texte;
  while (t.length > 1 && c.measureText(`${t}…`).width > largeur) t = t.slice(0, -1);
  return `${t}…`;
}

const doux = (t) => 1 - (1 - t) ** 3;

export class MenuPaume {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {import('./doigts.js').Doigts} o.doigts
   * @param {Record<string, Function>} o.actions ce que font les boutons (voir app.js)
   * @param {() => object} o.etat ce qu'il faut montrer (outil choisi, liaison, réglages…)
   * @param {(i: number) => boolean} o.occupee la main `i` tient-elle quelque chose ?
   */
  constructor({ scene, doigts, actions, etat, occupee }) {
    this.doigts = doigts;
    this.actions = actions;
    this.etat = etat;
    this.occupee = occupee;
    this.canevas = document.createElement('canvas');
    this.canevas.width = L;
    this.canevas.height = H;
    this.ctx = this.canevas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.maillage = new THREE.Mesh(
      new THREE.PlaneGeometry(L * MM, H * MM),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }),
    );
    this.maillage.name = 'menu de la paume';
    this.maillage.renderOrder = 20;
    this.groupe = new THREE.Group();
    this.groupe.name = 'menu de la paume';
    this.groupe.visible = false;
    this.groupe.add(this.maillage);
    scene.add(this.groupe);
    this.visible = false;
    /** La taille choisie pour le menu (1 : 21,6 × 24,7 cm), gardée d'une séance à l'autre. */
    this.taille = lireTaille(NOM, TAILLE_MENU_MIN, TAILLE_MENU_MAX);
    /** La page montrée : 'outils' ou 'vue'. On retrouve celle qu'on a quittée. */
    this.page = 'outils';
    /** Le menu est-il en train de rejoindre la main ? (sinon il reste où il est : il ne tremble pas) */
    this.suit = false;
    this.dejaOuvert = false;
    /** La main qui montre le menu (l'index de l'autre main le touche). */
    this.cote = 'left';
    this.tOui = { left: 0, right: 0 };
    this.tNon = 0;
    this.anim = 0;
    this.survol = null;
    this.presse = null;
    this.presseJusqua = 0;
    this.quitterArme = 0; // heure jusqu'à laquelle « Quitter » attend une confirmation
    this.regions = [];
    this.cle = null;
    this.v = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
    this.m4 = new THREE.Matrix4();
    this.P = new THREE.Vector3();
    this.Q = new THREE.Quaternion();
    /** La surface tactile du menu, pour page/doigts.js : seul l'index de l'autre main la touche. */
    const menu = this;
    this.cible = {
      get pour() {
        return autreCote(menu.cote);
      },
      maillage: () => this.maillage,
      actif: () => this.visible && this.anim > 0.8,
      toucher: (phase, uv) => this.toucher(phase, uv),
    };
  }

  /** La hauteur du menu, en mètres (la carte de la visite se pose au-dessus). */
  get hauteur() {
    return H * MM * this.taille;
  }

  /** Les boutons − et + : le menu rapetisse ou grandit de 10 %. */
  changerTaille(pas) {
    this.taille = Math.round(THREE.MathUtils.clamp(this.taille + pas, TAILLE_MENU_MIN, TAILLE_MENU_MAX) * 10) / 10;
    garderTaille(NOM, this.taille);
    this.cle = null;
  }

  /** La main qui montre son menu : son rayon ne sert plus à rien pendant ce temps. */
  bloque(cote) {
    return this.visible && cote === this.cote;
  }

  /** La paume de `g` est-elle tournée vers la tête (au-delà de `seuil`), assez près, main libre et pas en poing ? */
  paumeTournee(g, tete, seuil) {
    if (!g?.paume.ok || g.poing || this.occupee(g.i)) return false;
    const vers = this.v[0].copy(tete).sub(g.paume.centre);
    if (vers.length() > 0.8) return false;
    return g.paume.normale.dot(vers.normalize()) > seuil;
  }

  /** Le point `p` (monde) est-il tout près du menu (devant ou un peu derrière) ? */
  pres(p) {
    const local = this.maillage.worldToLocal(this.v[0].copy(p));
    const l = (L * MM) / 2 + 0.03;
    const h = (H * MM) / 2 + 0.03;
    return Math.abs(local.x) < l && Math.abs(local.y) < h && local.z < 0.12 && local.z > -0.06;
  }

  /** Où poser le menu : à côté de la paume, du côté de l'autre main, tourné vers la tête. */
  viser(g, tete) {
    const z = this.v[1].copy(tete).sub(g.paume.centre).normalize();
    const x = this.v[2].crossVectors(HAUT, z);
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
    x.normalize();
    const y = this.v[3].crossVectors(z, x);
    const cote = this.cote === 'left' ? 1 : -1;
    this.P.copy(g.paume.centre).addScaledVector(x, cote * ((L * MM * this.taille) / 2 + 0.05)).addScaledVector(y, (H * MM * this.taille) / 2 - 0.07);
    this.Q.setFromRotationMatrix(this.m4.makeBasis(x, y, z));
  }

  /** À chaque image, dans le casque. */
  mettreAJour(dt, tete) {
    if (!this.visible) {
      // L'une ou l'autre main, ouverte (doigts dépliés, sans pincer), paume bien tournée vers soi :
      // la première ouvre le menu.
      for (const cote of COTES) {
        const g = this.doigts.main(cote);
        const veut = this.paumeTournee(g, tete, 0.7) && g.ecart > 0.035 && g.plis.autres > 0.7;
        this.tOui[cote] = veut ? this.tOui[cote] + dt : 0;
      }
      const cote = COTES.find((c) => this.tOui[c] > 0.12);
      if (!cote) return;
      this.cote = cote;
      this.ouvrir(this.doigts.main(cote), tete);
    }
    const g = this.doigts.main(this.cote);
    const autre = this.doigts.main(autreCote(this.cote));
    const doigtPres = autre !== null && this.pres(autre.bout);
    // Pour le garder : la paume un peu moins tournée, et presque pas quand le doigt est dessus
    // (la main qui le montre bouge toujours un peu quand l'autre appuie).
    this.tNon = this.paumeTournee(g, tete, doigtPres ? -0.15 : 0.4) ? 0 : this.tNon + dt;
    if (this.tNon > (doigtPres ? 0.6 : 0.35)) {
      this.fermer();
      return;
    }

    this.anim = Math.min(1, this.anim + dt / 0.18);
    this.groupe.scale.setScalar((0.7 + 0.3 * doux(this.anim)) * this.taille);
    if (g?.paume.ok && !doigtPres) {
      this.viser(g, tete);
      // Le menu ne tremble pas avec la main : il ne la rejoint que si elle s'est déplacée de plus
      // de 3 cm (ou tournée de plus de 10°), et s'arrête dès qu'il y est.
      const ecart = this.groupe.position.distanceTo(this.P);
      const angle = this.groupe.quaternion.angleTo(this.Q);
      if (!this.suit && (ecart > 0.03 || angle > 0.18)) this.suit = true;
      if (this.suit) {
        const k = 1 - Math.exp(-dt * 11);
        this.groupe.position.lerp(this.P, k);
        this.groupe.quaternion.slerp(this.Q, k);
        if (ecart < 0.004 && angle < 0.02) this.suit = false;
      }
    } else this.suit = false;
    const maintenant = performance.now();
    if (this.presse && maintenant > this.presseJusqua) this.presse = null;
    if (this.quitterArme && maintenant > this.quitterArme) this.quitterArme = 0;
    const etat = this.etat();
    const cle = JSON.stringify([etat, this.page, this.taille, this.survol, this.presse, this.quitterArme > 0]);
    if (cle !== this.cle) {
      this.cle = cle;
      this.dessiner(etat);
    }
  }

  ouvrir(g, tete) {
    this.visible = true;
    this.groupe.visible = true;
    this.anim = 0;
    this.viser(g, tete);
    this.groupe.position.copy(this.P);
    this.groupe.quaternion.copy(this.Q);
    this.suit = false;
    this.dejaOuvert = true;
    this.cle = null;
    this.doigts.son.ouvrir();
  }

  fermer() {
    this.visible = false;
    this.groupe.visible = false;
    this.survol = null;
    this.quitterArme = 0;
    this.tOui.left = this.tOui.right = 0;
    this.tNon = 0;
  }

  /** Le doigt de l'autre main sur le menu (page/doigts.js). */
  toucher(phase, uv) {
    const r = uv ? this.regionA(uv) : null;
    if (phase === 'survol' || phase === 'glisse') this.survol = r?.id ?? null;
    else if (phase === 'appui') {
      this.survol = r?.id ?? null;
      if (r && !r.inactif) {
        this.presse = r.id;
        this.presseJusqua = performance.now() + 220;
        r.action();
      }
    } else this.survol = null;
  }

  regionA(uv) {
    const x = uv.x * L;
    const y = (1 - uv.y) * H;
    return this.regions.find((r) => x >= r.x && x <= r.x + r.l && y >= r.y && y <= r.y + r.h) ?? null;
  }

  quitter() {
    if (this.quitterArme) this.actions.quitter();
    else this.quitterArme = performance.now() + 3000;
  }

  /** Les réglages de l'outil choisi (rangée du bas). */
  options(etat) {
    const a = this.actions;
    // Des pièces sorties de l'assemblage (au poing, ou avec l'outil Éclater) : de quoi les remettre.
    const sorties = etat.deplaces && etat.mode !== 'eclater' ? [{ id: 'o:rassembler', libelle: `Rassembler (${etat.deplaces})`, action: a.rassembler }] : [];
    return [...sorties, ...this.reglages(etat, a)];
  }

  reglages(etat, a) {
    switch (etat.mode) {
      case 'mesurer':
        return [
          { id: 'o:effacer', libelle: etat.nbMesures ? `Effacer (${etat.nbMesures})` : 'Effacer', action: a.effacerMesures, inactif: !etat.nbMesures },
          { id: 'o:accroche', libelle: etat.accroche ? 'Accroche : oui' : 'Accroche : non', action: a.accroche, actif: etat.accroche },
        ];
      case 'couper':
        return [
          ...['x', 'y', 'z'].map((axe) => ({
            id: `o:${axe}`,
            libelle: axe.toUpperCase(),
            action: () => a.axe(axe),
            actif: etat.coupe.actif && !etat.coupe.libre && etat.coupe.axe === axe,
          })),
          { id: 'o:inverser', libelle: 'Inverser', action: a.inverser, inactif: !etat.coupe.actif },
          { id: 'o:coupe', libelle: etat.coupe.actif ? 'Arrêt' : 'Activer', action: () => a.coupe(!etat.coupe.actif) },
        ];
      case 'eclater':
        return [
          { id: 'o:0', libelle: etat.deplaces ? `Rassembler (${etat.deplaces})` : 'Rassembler', action: () => a.eclater(0), actif: etat.eclatement < 0.01 && !etat.deplaces },
          { id: 'o:50', libelle: 'À moitié', action: () => a.eclater(0.5), actif: Math.abs(etat.eclatement - 0.5) < 0.01 },
          { id: 'o:100', libelle: 'Éclater', action: () => a.eclater(1), actif: etat.eclatement > 0.99 },
        ];
      case 'corps':
        return [
          { id: 'o:tout', libelle: etat.caches ? `Tout montrer (${etat.caches})` : 'Tout montrer', action: a.toutMontrer, inactif: !etat.caches },
          { id: 'o:liste', libelle: 'Liste', action: a.liste, actif: etat.panneau },
        ];
      case 'parametres':
        return [
          { id: 'o:panneau', libelle: etat.panneau ? 'Cacher le panneau' : 'Montrer le panneau', action: a.panneau, actif: etat.panneau },
          { id: 'o:retablir', libelle: 'Rétablir', action: a.retablir, inactif: !etat.retablissable },
        ];
      case 'tirer':
        return [{ id: 'o:pas', libelle: etat.pas ? `Pas : ${etat.pas} mm` : 'Pas : auto', action: a.pasTirer }];
      case 'esquisse':
        return [
          { id: 'o:rectangle', libelle: 'Rectangle', action: () => a.forme('rectangle'), actif: etat.forme === 'rectangle' },
          { id: 'o:cercle', libelle: 'Cercle', action: () => a.forme('cercle'), actif: etat.forme === 'cercle' },
          { id: 'o:pas', libelle: etat.pas ? `Pas : ${etat.pas} mm` : 'Pas : auto', action: a.pasTirer },
        ];
      case 'percer':
        return [
          { id: 'o:debouchant', libelle: 'Débouchant', action: () => a.borgne(false), actif: !etat.borgne },
          { id: 'o:borgne', libelle: 'Borgne', action: () => a.borgne(true), actif: etat.borgne },
          // Taille de vis, taraudé, lamé, fraisé : les vrais réglages du perçage sont dans le panneau.
          { id: 'o:reglages', libelle: 'Réglages', action: a.panneau, actif: etat.panneau },
        ];
      case 'conge':
        return [
          { id: 'o:conge', libelle: 'Congé', action: () => a.sorteConge('conge'), actif: etat.conge === 'conge' },
          { id: 'o:chanfrein', libelle: 'Chanfrein', action: () => a.sorteConge('chanfrein'), actif: etat.conge === 'chanfrein' },
          { id: 'o:reglages', libelle: 'Réglages', action: a.panneau, actif: etat.panneau },
        ];
      case 'arbre':
        return [{ id: 'o:fin', libelle: 'Revenir à la fin', action: a.arbreFin, inactif: !etat.recule }];
      default:
        return [];
    }
  }

  dessiner(etat) {
    const c = this.ctx;
    this.regions = [];
    c.clearRect(0, 0, L, H);
    arrondi(c, 3, 3, L - 6, H - 6, 44);
    c.fillStyle = 'rgba(16, 18, 24, 0.9)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    c.stroke();

    // En-tête : la liaison, le nom de la pièce, l'état.
    c.fillStyle = etat.liaison === 'relie' ? '#3ccf7a' : etat.liaison === 'erreur' ? '#ffb020' : '#8a909c';
    c.beginPath();
    c.arc(M + 16, M + 26, 10, 0, Math.PI * 2);
    c.fill();
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    c.fillStyle = '#f4f5f7';
    c.font = `650 32px ${POLICE}`;
    const lTexte = L - 2 * M - 2 * L_TAILLE - 28;
    c.fillText(couper(c, etat.nom, lTexte - 40), M + 38, M + 37);
    c.fillStyle = '#9aa0ab';
    c.font = `400 24px ${POLICE}`;
    c.fillText(couper(c, etat.texte, lTexte), M + 2, M + 74);
    // La taille du menu : − et +, en haut à droite.
    const xTaille = L - M - 2 * L_TAILLE - 10;
    this.bouton({ id: 'taille:-', x: xTaille, y: M + 2, l: L_TAILLE, h: 72, libelle: '−', action: () => this.changerTaille(-0.1), inactif: this.taille <= TAILLE_MENU_MIN + 1e-6, taille: 46 });
    this.bouton({ id: 'taille:+', x: xTaille + L_TAILLE + 10, y: M + 2, l: L_TAILLE, h: 72, libelle: '+', action: () => this.changerTaille(0.1), inactif: this.taille >= TAILLE_MENU_MAX - 1e-6, taille: 46 });

    // Les deux onglets : la page des outils, celle de l'affichage.
    const lOnglet = (L - 2 * M - E) / 2;
    ONGLETS.forEach(([page, libelle], k) => {
      this.bouton({ id: `p:${page}`, x: M + k * (lOnglet + E), y: Y_ONGLETS, l: lOnglet, h: ONGLET, libelle, action: () => this.ouvrirPage(page), onglet: true, actif: this.page === page, taille: 38 });
    });

    PAGES[this.page].forEach((id, k) => {
      const x = M + (k % COLONNES) * (B + E);
      const y = Y_GRILLE + Math.floor(k / COLONNES) * (B + E);
      // En mode salon, pas de « Quitter » : le visiteur ne sort pas de la démo par mégarde.
      if (id === 'quitter' && etat.salon) return;
      const outil = OUTILS_MENU.includes(id);
      const actif =
        (outil && etat.mode === id) ||
        (id === 'ecran' && etat.ecran) ||
        (id === 'agent' && etat.agent) ||
        (id === 'echelle' && etat.echelle === 'reelle') ||
        (id === 'visiter' && etat.visite) ||
        (id === 'decor' && etat.decor > 0) ||
        (id === 'voix' && etat.voix === 'ecoute') ||
        (id === 'panneau' && etat.panneau) ||
        (id === 'table' && (etat.table || etat.doigtAttendu)) ||
        (id === 'sol' && etat.reel === 'sol') ||
        (id === 'comparer' && etat.reel === 'comparer') ||
        (id === 'quitter' && this.quitterArme > 0);
      let libelle = LIBELLES[id];
      if (id === 'echelle') libelle = etat.echelle === 'reelle' ? 'Ajustée' : 'Taille réelle';
      else if (id === 'ecran') libelle = etat.ecranMode === 'entier' ? 'Entier' : 'Fenêtres';
      else if (id === 'visiter' && etat.visite) libelle = 'Sortir';
      else if (id === 'decor') libelle = DECORS[etat.decor] ?? 'Décor';
      else if (id === 'voix' && etat.voix === 'ecoute') libelle = 'J’écoute';
      else if (id === 'voix' && ['demande', 'preparation', 'attente'].includes(etat.voix)) libelle = 'Voix…';
      else if (id === 'table') libelle = etat.doigtAttendu ? 'Touchez-la…' : etat.table ? 'Reprendre' : 'Sur la table';
      else if (id === 'quitter' && this.quitterArme) libelle = 'Sûr ?';
      // Un outil : on le prend ; le même une seconde fois : on le repose (mains nues).
      const action = outil ? () => this.actions.choisir(etat.mode === id ? 'prendre' : id) : id === 'quitter' ? () => this.quitter() : () => this.actions[id]();
      // Annuler, Rétablir : seulement s'il y a quelque chose à défaire ou à refaire dans NØDE CAD.
      const inactif =
        (id === 'annuler' && !etat.annulable) ||
        (id === 'retablir' && !etat.retablissable) ||
        (['visiter', 'table', 'sol', 'comparer'].includes(id) && !etat.piece);
      this.bouton({ id, x, y, l: B, h: B, libelle, action, actif, icone: id, inactif });
    });

    // La rangée du bas : les réglages de l'outil pris, et de quoi le reposer.
    const options = this.options(etat);
    if (etat.mode !== 'prendre') options.push({ id: 'o:poser', libelle: 'Poser l’outil', action: () => this.actions.choisir('prendre') });
    const ecart = 10;
    // Mains nues : un rappel des deux gestes, à côté de « Rassembler » s'il est là.
    const rappel = etat.mode === 'prendre';
    const lRappel = rappel ? (options.length ? (L - 2 * M) * 0.6 : L - 2 * M) : 0;
    if (options.length) {
      const place = L - 2 * M - (rappel ? lRappel + ecart : 0);
      const l = (place - (options.length - 1) * ecart) / options.length;
      options.forEach((o, k) => this.bouton({ ...o, x: M + k * (l + ecart), y: Y_BAS, l, h: BAS }));
    }
    if (rappel) {
      const x = L - M - lRappel;
      c.fillStyle = '#9aa0ab';
      c.textAlign = 'center';
      c.font = `400 27px ${POLICE}`;
      c.fillText('Pincer : toute la pièce', x + lRappel / 2, Y_BAS + BAS / 2 - 8);
      c.fillText(etat.demontable ? 'Poing serré : une pièce de l’assemblage' : 'Les deux mains : tourner, agrandir', x + lRappel / 2, Y_BAS + BAS / 2 + 28);
      c.textAlign = 'left';
    }
    this.texture.needsUpdate = true;
  }

  /** Change de page (onglet touché). */
  ouvrirPage(page) {
    this.page = page;
    this.cle = null;
  }

  bouton({ id, x, y, l, h, libelle, action, actif = false, inactif = false, icone = null, onglet = false, taille = 0 }) {
    const c = this.ctx;
    const presse = this.presse === id;
    const survole = this.survol === id && !inactif;
    // Enfoncé : le bouton rentre un peu.
    const r = presse ? 6 : 0;
    arrondi(c, x + r, y + r, l - 2 * r, h - 2 * r, onglet ? 26 : 34);
    // Un onglet choisi est clair (ce n'est pas un réglage allumé) ; un bouton allumé est carmin.
    c.fillStyle = actif && onglet ? 'rgba(255, 255, 255, 0.92)' : actif ? CARMIN : presse ? 'rgba(255, 255, 255, 0.35)' : survole ? 'rgba(239, 74, 104, 0.32)' : inactif ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.09)';
    c.fill();
    c.lineWidth = survole ? 5 : 2;
    c.strokeStyle = survole || actif ? (actif ? (onglet ? '#ffffff' : '#ffd0d9') : CARMIN) : 'rgba(255, 255, 255, 0.2)';
    c.stroke();
    const couleur = inactif ? '#6b717c' : actif && onglet ? '#14161c' : '#ffffff';
    if (icone) dessinerIcone(c, icone, x + l / 2, y + h * 0.41, 96, couleur, actif ? '#ffffff' : CARMIN);
    c.fillStyle = couleur;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    let t = taille || (icone ? 31 : 30);
    do {
      c.font = `600 ${t}px ${POLICE}`;
      t -= 1;
    } while (c.measureText(libelle).width > l - 18 && t > 16);
    c.fillText(libelle, x + l / 2, icone ? y + h - 24 : y + h / 2 + (t + 1) * 0.36);
    c.textAlign = 'left';
    this.regions.push({ id, x, y, l, h, action, inactif });
  }
}

/** La bulle d'aide : une icône, un titre, une ligne ; toujours tournée vers soi. */
export class Bulle {
  constructor(scene) {
    this.canevas = document.createElement('canvas');
    this.canevas.width = 900;
    this.canevas.height = 190;
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthTest: false, transparent: true, toneMapped: false }));
    this.sprite.scale.set(0.24, (0.24 * 190) / 900, 1);
    this.sprite.renderOrder = 35;
    this.sprite.visible = false;
    this.sprite.name = 'bulle d’aide';
    scene.add(this.sprite);
    this.cle = null;
  }

  /** Montre une aide (null : rien). `teinte` : 'normal' ou 'alerte'. */
  montrer(aide) {
    const cle = aide ? JSON.stringify(aide) : null;
    if (cle === this.cle) return;
    this.cle = cle;
    this.sprite.visible = Boolean(aide);
    if (aide) this.dessiner(aide);
  }

  dessiner({ icone, titre, texte, teinte = 'normal' }) {
    const c = this.canevas.getContext('2d');
    const L2 = this.canevas.width;
    const H2 = this.canevas.height;
    c.clearRect(0, 0, L2, H2);
    c.beginPath();
    c.roundRect(4, 4, L2 - 8, H2 - 8, 40);
    c.fillStyle = 'rgba(16, 18, 24, 0.88)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = teinte === 'alerte' ? '#ffb020' : 'rgba(255, 255, 255, 0.16)';
    c.stroke();
    const accent = teinte === 'alerte' ? '#ffb020' : CARMIN;
    c.beginPath();
    c.arc(98, H2 / 2, 66, 0, Math.PI * 2);
    c.fillStyle = accent;
    c.fill();
    dessinerIcone(c, icone ?? 'prendre', 98, H2 / 2, 84, '#ffffff', '#ffffff');
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    const largeur = L2 - 220;
    // Le texte tient sur une ligne, en plus petit s'il le faut ; sinon sur deux.
    const t = texte ?? '';
    c.font = `400 36px ${POLICE}`;
    let lignes = [t];
    let taille = 36;
    if (c.measureText(t).width > largeur) {
      taille = 32;
      c.font = `400 ${taille}px ${POLICE}`;
      if (c.measureText(t).width > largeur) lignes = enDeux(t);
    }
    const deux = lignes.length === 2;
    c.fillStyle = '#ffffff';
    c.font = `700 ${deux ? 42 : 50}px ${POLICE}`;
    c.fillText(couper(c, titre, largeur), 190, deux ? 62 : 82);
    c.fillStyle = '#d6d9df';
    c.font = `400 ${taille}px ${POLICE}`;
    lignes.forEach((ligne, k) => c.fillText(couper(c, ligne, largeur), 190, deux ? 112 + k * 40 : 140));
    this.texture.needsUpdate = true;
  }
}

/** Coupe une phrase en deux lignes, à l'espace le plus près du milieu. */
function enDeux(texte) {
  const milieu = texte.length / 2;
  let meilleur = -1;
  for (let k = 0; k < texte.length; k++) {
    if (texte[k] === ' ' && (meilleur < 0 || Math.abs(k - milieu) < Math.abs(meilleur - milieu))) meilleur = k;
  }
  if (meilleur < 0) return [texte];
  return [texte.slice(0, meilleur).replace(/ ·$/, ''), texte.slice(meilleur + 1).replace(/^· /, '')];
}
