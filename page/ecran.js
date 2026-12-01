// L'écran de NØDE CAD dans le casque.
//
// La fenêtre de l'appli arrive en images (src/ecran.ts). On la découpe en « vitres » posées
// autour de soi : la fenêtre entière, le ruban, le navigateur, la boîte de la commande en cours,
// l'historique. Toutes partagent la même image (une seule texture), chacune en montre sa zone.
// On vise une vitre avec le rayon : le pointeur suit dans NØDE CAD ; pincer ou gâchette = clic,
// pincer et bouger = glisser, joystick = défiler, bouton B ou Y = clic droit. Une vitre proche se
// touche aussi du bout du doigt, comme un écran tactile. La barre sous chaque vitre sert à la
// prendre et à la poser ailleurs. Un pavé numérique sert à taper des cotes ; sa touche « Clavier »
// ouvre le clavier du casque (page/texte.js) pour écrire ou dicter un nom, une cote, une formule.
//
// L'assistant de NØDE CAD a sa propre vitre (bouton « Agent » du menu) : son panneau, et dessous
// de quoi lui parler : « Écrire ou dicter » ouvre le clavier du casque (sa touche micro dicte),
// le message s'écrit au fil des mots, « Envoyer » le donne à l'assistant.
//
// L'image arrive entière la première fois, puis par morceaux : seul le rectangle qui a changé
// est envoyé, décodé et recopié dans la texture (bien moins de travail pour le casque).

import * as THREE from 'three';
import { dessinerIcone } from './paume.js';

const NOIR = new THREE.Color(0x0d0f14);

/**
 * Les vitres : leur zone de la fenêtre, la taille d'un point de NØDE CAD en millimètres (le
 * texte garde la même taille quand la zone grandit), et leur place autour de soi : angle à
 * gauche (+) ou à droite (−) en degrés, distance et hauteur par rapport aux yeux, en mètres.
 */
const VITRES = {
  // La fenêtre entière : un grand écran derrière la pièce (mode « entier »).
  fenetre: { titre: 'NØDE CAD', mmParPoint: 1.35, lacet: 0, distance: 1.7, hauteur: 0.22 },
  // Les fenêtres d'outils, comme dans NØDE CAD (mode « fenêtres ») : le ruban au-dessus de la
  // pièce, le navigateur à gauche, l'historique dessous.
  ruban: { titre: 'Ruban', mmParPoint: 0.72, lacet: 0, distance: 0.78, hauteur: 0.34 },
  navigateur: { titre: 'Navigateur', mmParPoint: 1.0, lacet: 70, distance: 0.72, hauteur: 0.1 },
  dialogue: { titre: 'Commande', mmParPoint: 1.15, lacet: -44, distance: 0.6, hauteur: 0.0 },
  historique: { titre: 'Historique', mmParPoint: 0.72, lacet: 0, distance: 0.75, hauteur: -0.44 },
  // Le panneau de l'assistant : à droite, à portée de main (montré par « Agent », pas par « Écran »).
  assistant: { titre: 'Assistant', mmParPoint: 0.85, lacet: -74, distance: 0.66, hauteur: 0.06 },
};

/** Une barre à prendre, sous un panneau (comme sous les fenêtres d'un casque). */
export function creerBarre() {
  const barre = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.006, 0.09, 4, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, toneMapped: false }),
  );
  barre.rotation.z = Math.PI / 2;
  barre.name = 'barre';
  return barre;
}

class Vitre {
  constructor(id, def, base) {
    this.id = id;
    this.def = def;
    this.zone = null;
    this.placee = false;
    this.texture = base.clone();
    this.groupe = new THREE.Group();
    this.groupe.name = `vitre ${def.titre}`;
    this.groupe.visible = false;
    this.cadre = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: NOIR, transparent: true, opacity: 0.88, toneMapped: false }));
    this.cadre.position.z = -0.002;
    this.contenu = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false }));
    this.contenu.name = def.titre;
    this.barre = creerBarre();
    this.groupe.add(this.cadre, this.contenu, this.barre);
    /** Ce qui est accroché sous la vitre (le composeur de l'assistant) : { groupe, hauteur }. */
    this.suite = null;
  }

  /** Montre la zone `zone` ([x, y, l, h] en points) d'une image de `lp` × `hp` points. */
  regler(zone, lp, hp) {
    this.zone = zone;
    const [x, y, l, h] = zone;
    this.texture.offset.set(x / lp, 1 - (y + h) / hp);
    this.texture.repeat.set(l / lp, h / hp);
    this.tailler((l * this.def.mmParPoint) / 1000, (h * this.def.mmParPoint) / 1000);
  }

  /** Sans zone à montrer (panneau pas encore ouvert) : un cadre vide, à une taille d'attente. */
  vider(largeur, hauteur) {
    this.zone = null;
    this.tailler(largeur, hauteur);
  }

  tailler(largeur, hauteur) {
    this.contenu.scale.set(largeur, hauteur, 1);
    this.contenu.visible = this.zone !== null;
    this.cadre.scale.set(largeur + 0.012, hauteur + 0.012, 1);
    this.barre.position.set(0, -hauteur / 2 - 0.022, 0);
    if (this.suite) this.suite.groupe.position.set(0, -hauteur / 2 - 0.05 - this.suite.hauteur / 2, 0);
  }

  /** Le point de NØDE CAD (en points) sous un endroit de la vitre (coordonnées de texture). */
  versPoints(uv) {
    const [x, y, l, h] = this.zone;
    return { x: x + uv.x * l, y: y + (1 - uv.y) * h };
  }
}

/** Le pavé numérique : chiffres, signe, virgule, effacer, tabulation, Échap, Entrée. */
const TOUCHES = [
  ['7', '8', '9', '⌫'],
  ['4', '5', '6', '−'],
  ['1', '2', '3', '.'],
  ['0', 'Tab', 'Échap', 'OK'],
];
/** Sous le pavé, une touche large : le clavier du casque (écrire ou dicter). */
const TOUCHE_CLAVIER = 'Clavier';
const ACTIONS = {
  '⌫': { action: 'touche', touche: 'Backspace' },
  '−': { action: 'texte', texte: '-' },
  Tab: { action: 'touche', touche: 'Tab' },
  'Échap': { action: 'touche', touche: 'Escape' },
  OK: { action: 'touche', touche: 'Enter' },
};

class Clavier {
  constructor() {
    this.canevas = document.createElement('canvas');
    this.canevas.width = 512;
    this.canevas.height = 636;
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.contenu = new THREE.Mesh(new THREE.PlaneGeometry(0.2, (0.2 * 636) / 512), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }));
    this.contenu.name = 'pavé numérique';
    this.barre = creerBarre();
    this.barre.position.set(0, -(0.2 * 636) / 512 / 2 - 0.022, 0);
    /** Ce qu'on est en train d'écrire au clavier du casque (montré sur la touche large). */
    this.apercu = null;
    this.groupe = new THREE.Group();
    this.groupe.name = 'vitre pavé numérique';
    this.groupe.visible = false;
    this.groupe.add(this.contenu, this.barre);
    this.survol = null;
    this.presse = null;
    this.placee = false;
    this.dessiner();
  }

  toucheA(uv) {
    const y = (1 - uv.y) * 636;
    if (y >= 508) return TOUCHE_CLAVIER;
    const colonne = Math.floor(uv.x * 4);
    const ligne = Math.floor(y / 124);
    return TOUCHES[ligne]?.[colonne] ?? null;
  }

  dessiner() {
    const c = this.canevas.getContext('2d');
    c.clearRect(0, 0, 512, 636);
    c.fillStyle = 'rgba(16, 18, 24, 0.9)';
    c.beginPath();
    c.roundRect(2, 2, 508, 632, 28);
    c.fill();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let l = 0; l < 4; l++) {
      for (let k = 0; k < 4; k++) {
        const t = TOUCHES[l][k];
        const x = 12 + k * 124;
        const y = 12 + l * 124;
        c.beginPath();
        c.roundRect(x, y, 116, 116, 18);
        c.fillStyle = this.presse === t ? '#ef4a68' : this.survol === t ? 'rgba(239, 74, 104, 0.35)' : 'rgba(255, 255, 255, 0.09)';
        c.fill();
        c.fillStyle = '#fff';
        c.font = `600 ${t.length > 2 ? 34 : 52}px system-ui, -apple-system, sans-serif`;
        c.fillText(t, x + 58, y + 60);
      }
    }
    // La touche large : le clavier du casque. Pendant la frappe, elle montre ce qu'on écrit.
    const actif = this.apercu !== null;
    c.beginPath();
    c.roundRect(12, 508, 488, 112, 18);
    c.fillStyle = actif || this.presse === TOUCHE_CLAVIER ? '#ef4a68' : this.survol === TOUCHE_CLAVIER ? 'rgba(239, 74, 104, 0.35)' : 'rgba(255, 255, 255, 0.09)';
    c.fill();
    c.fillStyle = '#fff';
    if (actif) {
      c.font = '600 32px system-ui, -apple-system, sans-serif';
      c.fillText(couperDebut(c, this.apercu ? `${this.apercu}▍` : 'Tapez ou dictez…', 460), 256, 566);
    } else {
      dessinerIcone(c, 'ecrire', 76, 564, 64, '#ffffff');
      c.font = '600 32px system-ui, -apple-system, sans-serif';
      c.fillText('Clavier · dicter', 290, 566);
    }
    this.texture.needsUpdate = true;
  }
}

/** Garde la fin d'un texte trop long (« …la fin »). */
function couperDebut(c, texte, largeur) {
  if (c.measureText(texte).width <= largeur) return texte;
  let t = texte;
  while (t.length > 1 && c.measureText(`…${t}`).width > largeur) t = t.slice(1);
  return `…${t}`;
}

/** Coupe un texte en lignes qui tiennent dans `largeur` (au plus `max` lignes : les dernières). */
function enLignes(c, texte, largeur, max) {
  const lignes = [];
  let ligne = '';
  for (const mot of texte.split(' ')) {
    const essai = ligne ? `${ligne} ${mot}` : mot;
    if (c.measureText(essai).width <= largeur || !ligne) ligne = essai;
    else {
      lignes.push(ligne);
      ligne = mot;
    }
  }
  if (ligne) lignes.push(ligne);
  if (lignes.length <= max) return lignes;
  const fin = lignes.slice(-max);
  fin[0] = `…${fin[0]}`;
  return fin;
}

const COMPOSEUR_L = 960;
const COMPOSEUR_H = 316;
const COMPOSEUR_M = 0.34; // largeur dans le casque (m)
const BOUTONS_AGENT = [
  { id: 'agent:ecrire', x: 20, y: 184, l: 404, h: 112 },
  { id: 'agent:effacer', x: 440, y: 184, l: 196, h: 112 },
  { id: 'agent:envoyer', x: 652, y: 184, l: 288, h: 112 },
];

/** De quoi parler à l'assistant, sous sa vitre : le message en cours et trois gros boutons. */
class Composeur {
  constructor() {
    this.canevas = document.createElement('canvas');
    this.canevas.width = COMPOSEUR_L;
    this.canevas.height = COMPOSEUR_H;
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.hauteur = (COMPOSEUR_M * COMPOSEUR_H) / COMPOSEUR_L;
    this.contenu = new THREE.Mesh(new THREE.PlaneGeometry(COMPOSEUR_M, this.hauteur), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }));
    this.contenu.name = 'message à l’assistant';
    this.groupe = new THREE.Group();
    this.groupe.name = 'composeur de l’assistant';
    this.groupe.add(this.contenu);
    this.survol = null;
    this.presse = null;
    this.presseJusqua = 0;
    this.cle = null;
  }

  toucheA(uv) {
    const x = uv.x * COMPOSEUR_L;
    const y = (1 - uv.y) * COMPOSEUR_H;
    return BOUTONS_AGENT.find((b) => x >= b.x && x <= b.x + b.l && y >= b.y && y <= b.y + b.h)?.id ?? null;
  }

  /** Redessine si quelque chose a changé. `etat` : { brouillon, ecriture, message, possible }. */
  montrer(etat) {
    const cle = JSON.stringify([etat, this.survol, this.presse]);
    if (cle === this.cle) return;
    this.cle = cle;
    const c = this.canevas.getContext('2d');
    c.clearRect(0, 0, COMPOSEUR_L, COMPOSEUR_H);
    c.fillStyle = 'rgba(16, 18, 24, 0.92)';
    c.beginPath();
    c.roundRect(3, 3, COMPOSEUR_L - 6, COMPOSEUR_H - 6, 34);
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    c.stroke();
    // Le message en cours.
    c.beginPath();
    c.roundRect(20, 20, COMPOSEUR_L - 40, 148, 22);
    c.fillStyle = etat.ecriture ? 'rgba(239, 74, 104, 0.14)' : 'rgba(255, 255, 255, 0.06)';
    c.fill();
    c.lineWidth = etat.ecriture ? 4 : 2;
    c.strokeStyle = etat.ecriture ? '#ef4a68' : 'rgba(255, 255, 255, 0.18)';
    c.stroke();
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.font = '500 38px system-ui, -apple-system, sans-serif';
    const texte = etat.brouillon + (etat.ecriture ? '▍' : '');
    if (texte) {
      c.fillStyle = '#f4f5f7';
      enLignes(c, texte, COMPOSEUR_L - 88, 2).forEach((ligne, k) => c.fillText(ligne, 44, 78 + k * 54));
    } else {
      c.fillStyle = etat.message ? '#ffd27a' : '#8a909c';
      const attente = etat.possible ? 'Votre message à l’assistant…' : 'Clavier du casque indisponible dans ce navigateur';
      enLignes(c, etat.message ?? attente, COMPOSEUR_L - 88, 2).forEach((ligne, k) => c.fillText(ligne, 44, 78 + k * 54));
    }
    const bouton = (b, libelle, { actif = false, inactif = false, icone = null } = {}) => {
      const presse = this.presse === b.id;
      const survole = this.survol === b.id && !inactif;
      const r = presse ? 5 : 0;
      c.beginPath();
      c.roundRect(b.x + r, b.y + r, b.l - 2 * r, b.h - 2 * r, 26);
      c.fillStyle = actif ? '#ef4a68' : presse ? 'rgba(255, 255, 255, 0.35)' : survole ? 'rgba(239, 74, 104, 0.32)' : inactif ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.09)';
      c.fill();
      c.lineWidth = survole ? 5 : 2;
      c.strokeStyle = survole || actif ? '#ef4a68' : 'rgba(255, 255, 255, 0.2)';
      c.stroke();
      const couleur = inactif ? '#6b717c' : '#ffffff';
      if (icone) dessinerIcone(c, icone, b.x + 62, b.y + b.h / 2, 62, couleur, '#ffffff');
      c.fillStyle = couleur;
      c.textAlign = 'center';
      c.font = '600 34px system-ui, -apple-system, sans-serif';
      c.fillText(libelle, b.x + b.l / 2 + (icone ? 44 : 0), b.y + b.h / 2 + 12);
    };
    bouton(BOUTONS_AGENT[0], etat.ecriture ? 'Clavier ouvert…' : 'Écrire ou dicter', { actif: etat.ecriture, icone: 'ecrire', inactif: !etat.possible });
    bouton(BOUTONS_AGENT[1], 'Effacer', { inactif: !etat.brouillon });
    bouton(BOUTONS_AGENT[2], 'Envoyer', { actif: Boolean(etat.brouillon) && !etat.ecriture, inactif: !etat.brouillon });
    this.texture.needsUpdate = true;
  }
}

export class Ecran {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {(message: object) => void} o.envoyer envoie un message au pont
   * @param {(texte: string) => void} o.surEtat dit où en est l'écran (pupitre)
   * @param {THREE.WebGLRenderer} [o.renderer] pour recopier les morceaux d'image dans la texture
   * @param {import('./texte.js').SaisieTexte} [o.clavierMeta] le clavier du casque (écrire, dicter)
   */
  constructor({ scene, envoyer, surEtat, renderer = null, clavierMeta = null }) {
    this.envoyer = envoyer;
    this.surEtat = surEtat;
    this.renderer = renderer;
    this.clavierMeta = clavierMeta;
    this.visible = false;
    /**
     * Ce qui est montré de NØDE CAD : 'rien', 'fenetres' (ses fenêtres d'outils autour de la pièce :
     * ruban, navigateur, historique) ou 'entier' (toute sa fenêtre, en grand écran derrière la pièce).
     */
    this.mode = 'rien';
    this.modeVoulu = 'fenetres';
    /** La vitre de l'assistant est-elle montrée (bouton « Agent ») ? */
    this.agent = false;
    this.brouillon = ''; // le message à l'assistant, en cours d'écriture
    this.ecriture = false; // le clavier du casque est ouvert pour ce message
    this.messageAgent = null; // ce que le pont vient de dire (envoyé, refusé…)
    this.prochainId = 1;
    this.taille = null; // { lp, hp } : la fenêtre de NØDE CAD en points
    this.zones = {};
    this.base = new THREE.Texture();
    this.base.colorSpace = THREE.SRGBColorSpace;
    this.base.flipY = false; // l'image arrive déjà retournée (createImageBitmap)
    this.base.anisotropy = 8;
    this.base.minFilter = THREE.LinearMipmapLinearFilter;
    this.vitres = new Map(Object.entries(VITRES).map(([id, def]) => [id, new Vitre(id, def, this.base)]));
    this.clavier = new Clavier();
    this.composeur = new Composeur();
    const assistant = this.vitres.get('assistant');
    assistant.suite = this.composeur;
    assistant.groupe.add(this.composeur.groupe);
    assistant.vider(COMPOSEUR_M, 0.2);
    this.racine = new THREE.Group();
    this.racine.name = 'écran NØDE CAD';
    this.racine.visible = false;
    for (const v of this.vitres.values()) this.racine.add(v.groupe);
    this.racine.add(this.clavier.groupe);
    scene.add(this.racine);
    this.decodage = false;
    this.file = []; // les images reçues, à décoder dans l'ordre
    this.pleine = null; // { l, h } : la taille de la dernière image entière posée
    this.attendEntiere = false;
    this.position = new THREE.Vector2();
    this.images = 0;
    this.morceaux = 0;
    this.appuis = new Map(); // main → { vitre, x, y, t }
    this.mainActive = null;
    this.dernierSurvol = null;
    this.defilement = 0;
  }

  /** Montre ou cache les vitres ; le pont capte la fenêtre seulement quand elles sont montrées. */
  montrer(oui, mode = this.modeVoulu) {
    this.mode = oui ? mode : 'rien';
    if (oui) this.modeVoulu = mode;
    const etait = this.visible;
    this.visible = oui;
    this.demander();
    if (oui !== etait) this.surEtat(oui ? 'Fenêtres de NØDE CAD : connexion…' : null);
    this.majVisibilite();
  }

  /** Le bouton « Écran » : les fenêtres d'outils, puis la fenêtre entière, puis rien. */
  suivant() {
    if (this.mode === 'rien') this.montrer(true, 'fenetres');
    else if (this.mode === 'fenetres') this.montrer(true, 'entier');
    else {
      this.modeVoulu = 'fenetres';
      this.montrer(false);
    }
    return this.mode;
  }

  /** Montre ou cache la vitre de l'assistant ; la première fois, son panneau s'ouvre dans NØDE CAD. */
  montrerAgent(oui) {
    this.agent = oui;
    this.demander();
    if (oui) {
      this.messageAgent = 'L’assistant s’ouvre dans NØDE CAD…';
      this.envoyer({ type: 'agent', action: 'ouvrir', id: this.prochainId++ });
    } else {
      this.clavierMeta?.fermer();
    }
    this.majVisibilite();
  }

  /** Dit au pont si le casque veut l'image de la fenêtre (une vitre au moins est montrée). */
  demander() {
    const voir = this.visible || this.agent;
    this.racine.visible = voir;
    if (!voir) {
      this.file.length = 0;
      this.pleine = null;
    }
    this.envoyer({ type: 'ecran', voir });
  }

  majVisibilite() {
    for (const v of this.vitres.values()) {
      // La fenêtre entière en mode « entier » ; ses fenêtres d'outils en mode « fenêtres » ; la
      // boîte de la commande en cours dans les deux (de près, pour la lire et y taper).
      const voulue = v.id === 'assistant' ? this.agent : v.id === 'fenetre' ? this.mode === 'entier' : v.id === 'dialogue' ? this.visible : this.mode === 'fenetres';
      // La vitre de l'assistant se montre tout de suite (avec de quoi écrire), même sans son image.
      v.groupe.visible = voulue && (v.id === 'assistant' || (this.taille !== null && v.zone !== null));
      v.contenu.visible = this.taille !== null && v.zone !== null && this.pleine !== null;
    }
    // Le pavé numérique ne vient qu'avec une boîte de commande (une cote à taper).
    this.clavier.groupe.visible = this.visible && Boolean(this.zones.dialogue);
  }

  /** La réponse du pont à une demande faite à l'assistant (ouvrir, envoyer). */
  recevoirAgent(e) {
    const texte = e.ok === false ? (e.erreur ?? 'refusé') : e.envoye ? 'Message envoyé à l’assistant.' : null;
    this.messageAgent = texte;
    if (texte) setTimeout(() => this.messageAgent === texte && (this.messageAgent = null), e.ok === false ? 8000 : 3500);
  }

  /**
   * Une image de la fenêtre arrive : entière (elle remplace tout), ou un morceau (« x », « y »
   * dans l'en-tête : le rectangle qui a changé). Les morceaux se posent dans l'ordre.
   */
  recevoirImage(entete, octets) {
    if (!this.visible && !this.agent) return;
    const morceau = entete.x !== undefined;
    if (!morceau) {
      this.file.length = 0;
      this.attendEntiere = false;
    } else if (this.attendEntiere) return;
    this.file.push({ entete, octets });
    // Trop de morceaux en retard : on repart d'une image entière plutôt que de courir après.
    if (this.file.length > 24) {
      this.file.length = 0;
      this.attendEntiere = true;
      this.envoyer({ type: 'ecran', voir: true, entiere: true });
      return;
    }
    if (!this.decodage) void this.decoder();
  }

  async decoder() {
    this.decodage = true;
    while (this.file.length) {
      const { entete, octets } = this.file.shift();
      const morceau = entete.x !== undefined;
      try {
        const image = await createImageBitmap(new Blob([octets], { type: entete.type }), { imageOrientation: 'flipY' });
        if (!this.visible && !this.agent) image.close();
        else if (morceau) this.poserMorceau(entete, image);
        else this.poserEntiere(entete, image);
      } catch (e) {
        console.error('Image de l’écran illisible', e);
      }
    }
    this.decodage = false;
  }

  poserEntiere(entete, image) {
    const ancienne = this.base.image;
    this.base.image = image;
    this.base.needsUpdate = true;
    for (const v of this.vitres.values()) v.texture.needsUpdate = true;
    if (ancienne && typeof ancienne.close === 'function') ancienne.close();
    const premiere = this.pleine === null;
    this.pleine = { l: entete.l, h: entete.h };
    this.images++;
    if (!this.taille || this.taille.lp !== entete.lp || this.taille.hp !== entete.hp) {
      this.taille = { lp: entete.lp, hp: entete.hp };
      this.appliquerZones();
    } else if (premiere) this.majVisibilite();
    if (this.images === 1) this.surEtat(null);
    // La texture part tout de suite au processeur graphique : les morceaux suivants s'y posent.
    this.renderer?.initTexture(this.cible());
  }

  /** La texture où se posent les morceaux : celle d'une vitre (toutes partagent la même image). */
  cible() {
    return this.vitres.get('fenetre').texture;
  }

  poserMorceau(entete, image) {
    const p = this.pleine;
    // Un morceau d'une autre taille d'image (fenêtre redimensionnée) : il faut une image entière.
    if (!p || !this.renderer || entete.L !== p.l || entete.H !== p.h) {
      image.close();
      if (!this.attendEntiere) {
        this.attendEntiere = true;
        this.envoyer({ type: 'ecran', voir: true, entiere: true });
      }
      return;
    }
    // L'image est retournée (flipY) : le haut du morceau est compté depuis le bas de la texture.
    this.position.set(entete.x, p.h - entete.y - entete.h);
    this.source ??= new THREE.Texture();
    this.source.image = image;
    this.renderer.copyTextureToTexture(this.source, this.cible(), null, this.position);
    image.close();
    this.morceaux++;
  }

  recevoirDisposition(d) {
    this.zones = d.zones ?? {};
    this.taille ??= { lp: d.lp, hp: d.hp };
    this.appliquerZones();
  }

  appliquerZones() {
    if (!this.taille) return;
    const { lp, hp } = this.taille;
    for (const v of this.vitres.values()) {
      const zone = v.id === 'fenetre' ? [0, 0, lp, hp] : this.zones[v.id];
      if (zone) v.regler(zone, lp, hp);
      else if (v.id === 'assistant') v.vider(COMPOSEUR_M, 0.2);
      else v.zone = null;
    }
    // Le panneau de l'assistant est là : plus besoin de dire qu'il s'ouvre.
    if (this.zones.assistant && this.messageAgent?.startsWith('L’assistant s’ouvre')) this.messageAgent = null;
    this.majVisibilite();
  }

  /** Pose les vitres autour de la tête (au début, et après « Remettre à zéro »). */
  placer(tete, avant) {
    const lacetTete = Math.atan2(-avant.x, -avant.z);
    const poser = (groupe, def) => {
      const lacet = lacetTete + THREE.MathUtils.degToRad(def.lacet);
      groupe.position.set(tete.x - Math.sin(lacet) * def.distance, tete.y + def.hauteur, tete.z - Math.cos(lacet) * def.distance);
      groupe.lookAt(tete);
    };
    for (const v of this.vitres.values()) poser(v.groupe, v.def);
    poser(this.clavier.groupe, { lacet: -24, distance: 0.48, hauteur: -0.3 });
  }

  /** Pose la vitre de l'assistant à droite du regard (36°), à 62 cm, un peu sous les yeux. */
  placerAgent(tete, avant) {
    const lacet = Math.atan2(-avant.x, -avant.z) + THREE.MathUtils.degToRad(-36);
    const groupe = this.vitres.get('assistant').groupe;
    groupe.position.set(tete.x - Math.sin(lacet) * 0.62, tete.y + 0.02, tete.z - Math.cos(lacet) * 0.62);
    groupe.lookAt(tete);
  }

  /** Ce que vise un rayon : une vitre (et où), une barre, une touche du pavé ; ou null. */
  viser(raycaster) {
    if (!this.visible && !this.agent) return null;
    const cibles = [];
    for (const v of this.vitres.values()) {
      if (!v.groupe.visible) continue;
      if (v.contenu.visible) cibles.push(v.contenu);
      cibles.push(v.barre);
    }
    if (this.clavier.groupe.visible) cibles.push(this.clavier.contenu, this.clavier.barre);
    if (this.agent) cibles.push(this.composeur.contenu);
    const t = raycaster.intersectObjects(cibles, false)[0];
    if (!t) return null;
    if (t.object === this.composeur.contenu) {
      return { genre: 'touche', touche: this.composeur.toucheA(t.uv), objet: this.vitres.get('assistant').groupe, point: t.point, distance: t.distance };
    }
    if (t.object === this.clavier.barre) return { genre: 'barre', objet: this.clavier.groupe, point: t.point, distance: t.distance };
    if (t.object === this.clavier.contenu) {
      return { genre: 'touche', touche: this.clavier.toucheA(t.uv), objet: this.clavier.groupe, point: t.point, distance: t.distance };
    }
    for (const v of this.vitres.values()) {
      if (t.object === v.barre) return { genre: 'barre', objet: v.groupe, point: t.point, distance: t.distance };
      if (t.object === v.contenu) return { genre: 'vitre', vitre: v, objet: v.groupe, uv: t.uv.clone(), point: t.point, distance: t.distance };
    }
    return null;
  }

  /** Le rayon d'une main passe sur une vitre : le pointeur de NØDE CAD suit. */
  survoler(main, vise) {
    if (this.mainActive !== null && this.mainActive !== main && this.appuis.size) return;
    this.mainActive = main;
    const p = vise.vitre.versPoints(vise.uv);
    const cle = `${Math.round(p.x)},${Math.round(p.y)}`;
    if (cle === this.dernierSurvol) return;
    this.dernierSurvol = cle;
    this.envoyer({ type: 'saisie', action: 'deplacer', ...p });
  }

  /** Pincer ou gâchette sur une vitre : on note où ; le clic (ou le glisser) part au relâcher. */
  appuyer(main, vise) {
    this.mainActive = main;
    this.appuis.set(main, { vitre: vise.vitre, ...vise.vitre.versPoints(vise.uv), t: performance.now() });
  }

  relacher(main, vise) {
    const a = this.appuis.get(main);
    this.appuis.delete(main);
    if (!a) return false;
    const ici = vise && vise.vitre === a.vitre ? vise.vitre.versPoints(vise.uv) : null;
    const bouge = ici ? Math.hypot(ici.x - a.x, ici.y - a.y) : 0;
    if (ici && bouge > 6 && performance.now() - a.t > 120) {
      this.envoyer({ type: 'saisie', action: 'glisser', x0: a.x, y0: a.y, x1: ici.x, y1: ici.y });
    } else {
      // Au point d'appui : la main tremble un peu entre l'appui et le relâcher.
      this.envoyer({ type: 'saisie', action: 'cliquer', x: a.x, y: a.y });
    }
    return true;
  }

  clicDroit(vise) {
    this.envoyer({ type: 'saisie', action: 'cliquer', bouton: 'droit', ...vise.vitre.versPoints(vise.uv) });
  }

  /** Les surfaces tactiles de l'écran (vitres et pavé), pour page/doigts.js. */
  ciblesTactiles() {
    const cibles = [...this.vitres.values()].map((vitre) => ({
      maillage: () => vitre.contenu,
      actif: () => vitre.groupe.visible && vitre.contenu.visible,
      toucher: (phase, uv, main) => this.toucher(phase, vitre, uv, main),
    }));
    cibles.push({
      maillage: () => this.clavier.contenu,
      actif: () => this.clavier.groupe.visible,
      toucher: (phase, uv) => {
        if (phase === 'appui') this.taper(this.clavier.toucheA(uv));
      },
      survol: (uv) => ['touche', this.clavier.toucheA(uv)],
    });
    cibles.push({
      maillage: () => this.composeur.contenu,
      actif: () => this.agent,
      toucher: (phase, uv) => {
        if (phase === 'appui') this.taper(this.composeur.toucheA(uv));
      },
      survol: (uv) => ['touche', this.composeur.toucheA(uv)],
    });
    return cibles;
  }

  /**
   * Le bout du doigt sur une vitre : le pointeur de NØDE CAD suit le doigt ; appuyer puis retirer
   * le doigt = clic, appuyer et glisser = glisser (comme sur un écran tactile).
   */
  toucher(phase, vitre, uv, main) {
    const vise = { vitre, uv };
    if (phase === 'survol' || phase === 'glisse') this.survoler(main, vise);
    else if (phase === 'appui') {
      this.survoler(main, vise);
      this.appuyer(main, vise);
    } else if (phase === 'relache') this.relacher(main, vise);
  }

  /** Joystick sur une vitre : défile (haut = vers le haut), par petits pas. */
  defiler(vise, axe, dt) {
    this.defilement += -axe * 900 * dt;
    if (Math.abs(this.defilement) < 12) return;
    this.envoyer({ type: 'saisie', action: 'defiler', delta: Math.round(this.defilement), ...vise.vitre.versPoints(vise.uv) });
    this.defilement = 0;
  }

  /** Une touche du pavé numérique, ou un bouton du composeur de l'assistant. */
  taper(touche) {
    if (!touche) return;
    if (touche.startsWith('agent:')) {
      this.composeur.presse = touche;
      this.composeur.presseJusqua = performance.now() + 200;
      this.boutonAgent(touche);
      return;
    }
    this.clavier.presse = touche;
    this.clavier.presseJusqua = performance.now() + 160;
    if (touche === TOUCHE_CLAVIER) this.ecrireDansNodeCad();
    else this.envoyer({ type: 'saisie', ...(ACTIONS[touche] ?? { action: 'texte', texte: touche }) });
    this.clavier.dessiner();
  }

  /** Le clavier du casque pour NØDE CAD : ce qu'on écrit part dans le champ qui a la main là-bas. */
  ecrireDansNodeCad() {
    const k = this.clavierMeta;
    if (!k?.possible) return;
    this.clavier.apercu = '';
    k.ouvrir({
      surTexte: (texte) => {
        this.clavier.apercu = texte;
        this.clavier.dessiner();
      },
      surFin: (texte) => {
        this.clavier.apercu = null;
        this.clavier.dessiner();
        if (texte) this.envoyer({ type: 'saisie', action: 'texte', texte: texte.slice(0, 2000) });
      },
    });
  }

  /** Les trois boutons sous la vitre de l'assistant. */
  boutonAgent(id) {
    if (id === 'agent:ecrire') {
      const k = this.clavierMeta;
      if (!k?.possible || this.ecriture) return;
      // Chaque ouverture du clavier ajoute à la suite du message déjà écrit.
      const debut = this.brouillon ? `${this.brouillon} ` : '';
      this.ecriture = true;
      this.messageAgent = null;
      k.ouvrir({
        surTexte: (texte) => {
          this.brouillon = debut + texte;
        },
        surFin: (texte) => {
          this.brouillon = (debut + texte).trim();
          this.ecriture = false;
        },
      });
    } else if (id === 'agent:effacer') {
      this.brouillon = '';
    } else if (id === 'agent:envoyer' && this.brouillon && !this.ecriture) {
      this.envoyer({ type: 'agent', action: 'envoyer', texte: this.brouillon.slice(0, 4000), id: this.prochainId++ });
      this.messageAgent = 'Envoi à l’assistant…';
      this.brouillon = '';
    }
  }

  /** À chaque image : l'éclairage des barres et des touches survolées. */
  animer(survols) {
    for (const v of this.vitres.values()) v.barre.material.opacity = survols.has(v.groupe) ? 0.95 : 0.5;
    this.clavier.barre.material.opacity = survols.has(this.clavier.groupe) ? 0.95 : 0.5;
    const touche = survols.get('touche') ?? null;
    let redessiner = false;
    if (this.clavier.survol !== touche) {
      this.clavier.survol = touche;
      redessiner = true;
    }
    if (this.clavier.presse && performance.now() > this.clavier.presseJusqua) {
      this.clavier.presse = null;
      redessiner = true;
    }
    if (redessiner) this.clavier.dessiner();
    if (this.agent) {
      const k = this.composeur;
      k.survol = typeof touche === 'string' && touche.startsWith('agent:') ? touche : null;
      if (k.presse && performance.now() > k.presseJusqua) k.presse = null;
      k.montrer({ brouillon: this.brouillon, ecriture: this.ecriture, message: this.messageAgent, possible: this.clavierMeta?.possible ?? false });
    }
  }
}
