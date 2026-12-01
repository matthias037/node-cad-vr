// Le pupitre flottant dans le casque : le nom de la pièce, l'état de la liaison et sept boutons
// (remettre à zéro, taille réelle / ajustée, écran de NØDE CAD, assistant, décor, annuler, quitter). Dessiné dans un
// canevas 2D posé sur un plan ; on vise un bouton avec le rayon d'une manette (ou d'une main) et
// on appuie, ou on le touche du bout du doigt. La barre dessous sert à le déplacer. Avec les
// mains, le menu de la paume (page/paume.js) fait tout cela : le pupitre se cache.

import * as THREE from 'three';
import { creerBarre } from './ecran.js';

const L = 1024;
const H = 420;
const LARGEUR_M = 0.42;
const CARMIN = '#ef4a68';
const POLICE = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Les boutons : identifiant et rectangle dans le canevas (x, y, largeur, hauteur). */
const BOUTONS = ['zero', 'echelle', 'ecran', 'agent', 'decor', 'annuler', 'quitter'].map((id, k) => ({ id, x: 36 + k * 138, y: 222, l: 124, h: 104 }));

export class Panneau {
  constructor() {
    this.canevas = document.createElement('canvas');
    this.canevas.width = L;
    this.canevas.height = H;
    this.ctx = this.canevas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    const materiau = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false });
    const hauteurM = (LARGEUR_M * H) / L;
    this.maillage = new THREE.Mesh(new THREE.PlaneGeometry(LARGEUR_M, hauteurM), materiau);
    this.maillage.name = 'pupitre';
    this.maillage.renderOrder = 10;
    this.barre = creerBarre();
    this.barre.position.set(0, -hauteurM / 2 - 0.022, 0);
    this.groupe = new THREE.Group();
    this.groupe.name = 'pupitre';
    this.groupe.add(this.maillage, this.barre);
    this.contenu = { nom: 'NØDE CAD', etat: 'Connexion au pont…', liaison: 'recherche', details: '', echelle: 'ajustee', ecran: false, agent: false, decor: 'reel', annulable: 0 };
    this.survol = null;
    this.presse = null;
    this.presseJusqua = 0;
    this.dessiner();
  }

  /** Change le texte (champs de `this.contenu`) et redessine si besoin. */
  montrer(champs) {
    let change = false;
    for (const [k, v] of Object.entries(champs)) {
      if (this.contenu[k] !== v) {
        this.contenu[k] = v;
        change = true;
      }
    }
    if (change) this.dessiner();
  }

  /** Ce que vise un rayon (Raycaster) : un bouton, le fond ou la barre, avec le point et la distance. */
  viser(raycaster) {
    if (!this.groupe.visible) return null;
    const touche = raycaster.intersectObjects([this.maillage, this.barre], false)[0];
    if (!touche) return null;
    if (touche.object === this.barre) return { barre: true, bouton: null, point: touche.point, distance: touche.distance };
    if (!touche.uv) return null;
    return { barre: false, bouton: this.boutonA(touche.uv), point: touche.point, distance: touche.distance };
  }

  /** Le bouton sous un endroit du pupitre (coordonnées de texture), ou null. */
  boutonA(uv) {
    const x = uv.x * L;
    const y = (1 - uv.y) * H;
    return BOUTONS.find((b) => x >= b.x && x <= b.x + b.l && y >= b.y && y <= b.y + b.h)?.id ?? null;
  }

  /** Le bouton survolé par au moins un rayon (pour l'éclairer). */
  survoler(id) {
    if (this.survol !== id) {
      this.survol = id;
      this.dessiner();
    }
  }

  /** Allume un bouton un instant quand on l'actionne. */
  presser(id) {
    this.presse = id;
    this.presseJusqua = performance.now() + 180;
    this.dessiner();
  }

  /** À chaque image : éteint le bouton pressé une fois son instant passé. */
  animer() {
    if (this.presse && performance.now() > this.presseJusqua) {
      this.presse = null;
      this.dessiner();
    }
  }

  dessiner() {
    const c = this.ctx;
    const { nom, etat, liaison, details, echelle, ecran, agent, decor, annulable } = this.contenu;
    c.clearRect(0, 0, L, H);
    arrondi(c, 4, 4, L - 8, H - 8, 36);
    c.fillStyle = 'rgba(16, 18, 24, 0.88)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    c.stroke();

    c.textBaseline = 'alphabetic';
    c.fillStyle = CARMIN;
    c.font = `700 44px ${POLICE}`;
    c.fillText('NØDE CAD', 40, 78);
    const marque = c.measureText('NØDE CAD ').width;
    c.fillStyle = '#f4f5f7';
    c.font = `600 44px ${POLICE}`;
    c.fillText(couper(c, nom, L - 80 - marque), 40 + marque, 78);

    const teinte = liaison === 'relie' ? '#3ccf7a' : liaison === 'erreur' ? '#ffb020' : '#8a909c';
    c.fillStyle = teinte;
    c.beginPath();
    c.arc(52, 126, 10, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#d6d9df';
    c.font = `400 30px ${POLICE}`;
    c.fillText(couper(c, etat, L - 120), 76, 137);
    c.fillStyle = '#9aa0ab';
    c.font = `400 28px ${POLICE}`;
    c.fillText(couper(c, details, L - 80), 40, 188);

    const libelles = {
      zero: 'Zéro',
      echelle: echelle === 'reelle' ? 'Ajustée' : 'Taille 1:1',
      ecran: 'Écran',
      agent: 'Agent',
      // Le décor : la vraie pièce, la pénombre ou l'atelier virtuel (page/atelier.js).
      decor: decor === 'atelier' ? 'Atelier' : decor === 'penombre' ? 'Pénombre' : 'Décor',
      annuler: 'Annuler',
      quitter: 'Quitter',
    };
    for (const b of BOUTONS) {
      const actif = this.presse === b.id;
      const survole = this.survol === b.id;
      const allume = (b.id === 'ecran' && ecran) || (b.id === 'agent' && agent) || (b.id === 'decor' && decor !== 'reel');
      const eteint = b.id === 'annuler' && !annulable;
      arrondi(c, b.x, b.y, b.l, b.h, 24);
      c.fillStyle = actif || allume ? CARMIN : survole ? 'rgba(239, 74, 104, 0.35)' : eteint ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.08)';
      c.fill();
      c.lineWidth = survole ? 4 : 2;
      c.strokeStyle = survole || actif ? CARMIN : 'rgba(255, 255, 255, 0.22)';
      c.stroke();
      c.fillStyle = eteint ? '#6b717c' : '#ffffff';
      c.textAlign = 'center';
      // La police rétrécit si le libellé est trop long pour le bouton.
      let taille = 32;
      do {
        c.font = `600 ${taille}px ${POLICE}`;
        taille -= 2;
      } while (c.measureText(libelles[b.id]).width > b.l - 24 && taille > 18);
      c.fillText(libelles[b.id], b.x + b.l / 2, b.y + b.h / 2 + 11);
      c.textAlign = 'left';
    }

    c.fillStyle = '#7d838f';
    c.font = `400 25px ${POLICE}`;
    const aide = ecran
      ? 'Rayon sur NØDE CAD : pincer = clic · joystick : défiler · barre sous une vitre : la déplacer'
      : 'Pincer ou gâchette : prendre la pièce · à deux mains : tourner, agrandir';
    c.fillText(couper(c, aide, L - 80), 40, 382);
    this.texture.needsUpdate = true;
  }
}

function arrondi(c, x, y, l, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + l, y, x + l, y + h, r);
  c.arcTo(x + l, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + l, y, r);
  c.closePath();
}

/** Coupe un texte trop long avec « … ». */
function couper(c, texte, largeur) {
  if (c.measureText(texte).width <= largeur) return texte;
  let t = texte;
  while (t.length > 1 && c.measureText(`${t}…`).width > largeur) t = t.slice(0, -1);
  return `${t}…`;
}
