// Le panneau de l'outil pris (dans le menu de la paume, ou sur l'établi avec les manettes) : ses
// réglages, ses listes, son aide.
//
// - Prendre : la pièce se prend, se tourne et s'agrandit (rappel des gestes).
// - Mesurer : pincer deux points sur la pièce (accrochés aux arêtes et aux coins) ; NØDE CAD
//   donne la mesure exacte (diamètre d'un trou visé seul, distance mini entre deux éléments…).
// - Couper : un plan de coupe le long de X, Y ou Z, qu'on règle au curseur ou qu'on prend à la main.
// - Éclater : les corps s'écartent du centre, au curseur.
// - Corps : la liste des corps, pour en cacher, en isoler ou les tout remontrer.
// - Paramètres : un curseur par paramètre de la conception et par cote de fonction (le rayon
//   d'un cylindre, la hauteur d'une extrusion…) ; NØDE CAD reconstruit la pièce en direct.
// - Tirer : pincer une face plane et la tirer ou la pousser ; Annuler et Rétablir.
// - Esquisser, Percer, Congé : le rappel du geste ; Annuler et Rétablir.
// - Arbre : les étapes de la pièce, comme dans NØDE CAD. On touche une étape pour l'ouvrir :
//   régler ses cotes, revenir juste après elle, la masquer, la supprimer.
//
// Dessiné dans un canevas posé sur un plan, comme le pupitre. Chaque dessin note les zones
// actives (boutons, curseurs, lignes) ; viser et pincer, ou toucher du bout du doigt et glisser,
// agissent sur elles.

import * as THREE from 'three';
import { creerBarre } from './ecran.js';

const L = 1024;
const H = 800;
const LARGEUR_M = 0.4;
const CARMIN = '#ef4a68';
const POLICE = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const TITRES = {
  prendre: 'Prendre',
  mesurer: 'Mesurer',
  couper: 'Couper',
  eclater: 'Éclater',
  corps: 'Corps',
  parametres: 'Cotes et paramètres',
  tirer: 'Tirer',
  esquisse: 'Esquisser',
  percer: 'Percer',
  conge: 'Congé et chanfrein',
  arbre: 'Arbre de construction',
};
const CORPS_PAR_PAGE = 8;
const PARAMETRES_PAR_PAGE = 5;
const ETAPES_PAR_PAGE = 8;

const chiffres = (d) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Une cote des fiches de fonctions : deux décimales au plus. */
const nombre = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

/** Le pas et les bornes d'un curseur de paramètre, d'après sa valeur de départ. */
export function plagePour(p) {
  const v = p.valeur;
  const unite = p.unite;
  if (unite === 'deg' || unite === 'rad') {
    const max = unite === 'deg' ? Math.max(180, Math.ceil(Math.abs(v) * 2)) : Math.max(Math.PI, Math.abs(v) * 2);
    return { min: Math.min(0, v), max, pas: unite === 'deg' ? 1 : 0.01 };
  }
  if (!unite && Number.isInteger(v)) return { min: Math.min(v, Math.max(1, Math.round(v / 4))), max: Math.max(v * 3, v + 10), pas: 1 };
  if (v === 0) return { min: -50, max: 50, pas: 0.5 };
  const a = Math.abs(v);
  const pas = a >= 20 ? 1 : a >= 2 ? 0.5 : 0.05;
  return v > 0 ? { min: Math.max(pas, v / 4), max: v * 3, pas } : { min: v * 3, max: v / 4, pas };
}

export class Outils {
  /**
   * @param {object} o
   * @param {(mode: string) => void} o.surMode
   * @param {Record<string, Function>} o.actions ce que font les boutons et curseurs (voir app.js)
   */
  constructor({ surMode, actions }) {
    this.surMode = surMode;
    this.actions = actions;
    this.canevas = document.createElement('canvas');
    this.canevas.width = L;
    this.canevas.height = H;
    this.ctx = this.canevas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    const hauteurM = (LARGEUR_M * H) / L;
    this.maillage = new THREE.Mesh(
      new THREE.PlaneGeometry(LARGEUR_M, hauteurM),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }),
    );
    this.maillage.name = 'outils';
    this.barre = creerBarre();
    this.barre.position.set(0, -hauteurM / 2 - 0.022, 0);
    this.groupe = new THREE.Group();
    this.groupe.name = 'panneau Outils';
    this.groupe.add(this.maillage, this.barre);
    this.groupe.visible = false;
    this.mode = 'prendre';
    this.etat = {
      mesure: null, // { distance, delta: [x,y,z], exact: [lignes], attente: bool }
      nbMesures: 0,
      accroche: true,
      coupe: { actif: false, axe: 'x', inverse: false, fraction: 0.5, libre: false, positionMm: null },
      eclatement: 0,
      deplaces: 0, // corps déplacés à la main (mode Éclater)
      corps: [], // [{ nom, couleur: '#rrggbb', visible }]
      parametres: [], // [{ nom, valeur, unite, expression }]
      modifiable: true,
      annulable: 0, // étapes qu'on peut annuler dans NØDE CAD
      retablissable: 0,
      arbre: { marqueur: 0, etapes: [] }, // l'arbre de construction de NØDE CAD
      // La pièce dans la vraie pièce (page/reel.js) : mode 'sol' ou 'comparer', posée sur une table…
      reel: { mode: null, table: false, attente: false, vue: 'transparent', fin: false, verrou: false, pas: 1, scannable: false, salleConnue: false, infos: { emprise: '', murs: '', plafond: '' } },
      message: null,
      fermable: false, // une croix pour fermer le panneau (avec les mains)
      fiche: null, // l'étape de NØDE CAD qu'on règle : { id, nom, sorte } (ses réglages : actions.fonction())
    };
    /** Pendant « À sa place » ou « Comparer » : la page du mode ('reel') ou celle de l'outil ('outil'). */
    this.onglet = 'outil';
    this.pageCorps = 0;
    this.pageParametres = 0;
    this.pageArbre = null; // null : la dernière page (les étapes les plus récentes)
    this.etapeOuverte = null; // l'étape de l'arbre qu'on regarde de près (son numéro dans NØDE CAD)
    this.suppressionArmee = 0; // « Supprimer » attend une confirmation jusqu'à cette heure
    this.plages = new Map(); // nom du paramètre → { min, max, pas }
    this.regions = [];
    this.survol = null;
    this.presse = null;
    this.presseJusqua = 0;
    this.glisse = null;
    this.aRedessiner = true;
    this.plan = new THREE.Plane();
    this.local = new THREE.Vector3();
    this.inverse = new THREE.Matrix4();
  }

  /** Change ce qui est affiché (champs de `this.etat`) ; redessiné à la prochaine image. */
  montrer(champs) {
    Object.assign(this.etat, champs);
    if (champs.parametres) {
      for (const p of champs.parametres) {
        const plage = this.plages.get(p.nom);
        // Une plage reste fixe pendant qu'on règle ; elle s'élargit si la valeur en sort.
        if (!plage || p.valeur < plage.min || p.valeur > plage.max) this.plages.set(p.nom, plagePour(p));
      }
    }
    this.aRedessiner = true;
  }

  choisir(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    // Un outil qu'on prend montre sa page ; reposé, la page du mode en cours revient.
    this.onglet = mode === 'prendre' ? 'reel' : 'outil';
    this.aRedessiner = true;
    this.surMode(mode);
  }

  /** Montre la page de « À sa place » ou de « Comparer » (page/reel.js). */
  voirReel() {
    this.onglet = 'reel';
    this.aRedessiner = true;
  }

  /** Ce que vise un rayon : une zone du panneau (avec où), ou la barre. */
  viser(raycaster) {
    if (!this.groupe.visible) return null;
    const t = raycaster.intersectObjects([this.maillage, this.barre], false)[0];
    if (!t) return null;
    if (t.object === this.barre) return { genre: 'barre', objet: this.groupe, point: t.point, distance: t.distance };
    const x = t.uv.x * L;
    const y = (1 - t.uv.y) * H;
    return { genre: 'outil', region: this.regionA(x, y), x, y, objet: this.groupe, point: t.point, distance: t.distance };
  }

  /** La zone active sous un point du canevas, ou null. */
  regionA(x, y) {
    return this.regions.find((r) => x >= r.x && x <= r.x + r.l && y >= r.y && y <= r.y + r.h) ?? null;
  }

  /** La zone sous un endroit du panneau (coordonnées de texture), pour l'éclairer au survol du doigt. */
  regionSous(uv) {
    return this.regionA(uv.x * L, (1 - uv.y) * H);
  }

  /** Le bout du doigt sur le panneau (page/doigts.js) : appui, glissé d'un curseur, relâcher. */
  toucher(phase, uv) {
    const x = uv ? uv.x * L : 0;
    if (phase === 'appui') {
      const r = this.regionA(x, (1 - uv.y) * H);
      if (!r) return;
      this.presse = r.id;
      this.presseJusqua = performance.now() + 200;
      if (r.type === 'curseur') {
        this.glisse = r;
        r.changer(this.fractionCurseur(r, x), false);
      } else r.action?.();
      this.aRedessiner = true;
    } else if (phase === 'glisse' && this.glisse) {
      this.glisse.changer(this.fractionCurseur(this.glisse, x), false);
      this.aRedessiner = true;
    } else if (phase === 'relache' && this.glisse) {
      this.relacher();
    }
  }

  survoler(region) {
    const id = region?.id ?? null;
    if (this.survol !== id) {
      this.survol = id;
      this.aRedessiner = true;
      if (region?.surSurvol) region.surSurvol();
      else this.actions.survolCorps?.(null);
    }
  }

  /** Pincer ou gâchette sur le panneau. Renvoie vrai si un curseur suit ensuite la main. */
  appuyer(vise) {
    const r = vise.region;
    if (!r) return false;
    if (r.type === 'curseur') {
      this.glisse = r;
      r.changer(this.fractionCurseur(r, vise.x), false);
      this.aRedessiner = true;
      return true;
    }
    r.action?.();
    this.aRedessiner = true;
    return false;
  }

  /** Le rayon bouge pendant qu'un curseur est tenu : on suit sa trace sur le plan du panneau. */
  glisser(rayon) {
    const r = this.glisse;
    if (!r) return;
    this.maillage.updateWorldMatrix(true, false);
    this.plan.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1).transformDirection(this.maillage.matrixWorld), this.maillage.getWorldPosition(this.local));
    const point = rayon.intersectPlane(this.plan, new THREE.Vector3());
    if (!point) return;
    const local = this.maillage.worldToLocal(point);
    const x = (local.x / LARGEUR_M + 0.5) * L;
    r.changer(this.fractionCurseur(r, x), false);
    this.aRedessiner = true;
  }

  relacher() {
    const r = this.glisse;
    this.glisse = null;
    if (r) r.changer(r.derniere ?? r.valeur, true);
    this.aRedessiner = true;
  }

  fractionCurseur(r, x) {
    const f = Math.min(1, Math.max(0, (x - r.x0) / (r.x1 - r.x0)));
    r.derniere = f;
    return f;
  }

  /** À chaque image : redessine si quelque chose a changé. */
  animer() {
    const maintenant = performance.now();
    if (this.presse && maintenant > this.presseJusqua) {
      this.presse = null;
      this.aRedessiner = true;
    }
    if (this.suppressionArmee && maintenant > this.suppressionArmee) {
      this.suppressionArmee = 0;
      this.aRedessiner = true;
    }
    // Chaque dessin renvoie toute l'image du panneau au processeur graphique du casque : un
    // curseur qu'on fait glisser ne le redessine que 25 fois par seconde.
    const tropTot = this.glisse && maintenant - (this.dernierDessin ?? 0) < 40;
    if (this.aRedessiner && this.groupe.visible && !tropTot) this.dessiner();
  }

  // --- Dessin --------------------------------------------------------------------------------

  dessiner() {
    this.aRedessiner = false;
    this.dernierDessin = performance.now();
    const c = this.ctx;
    this.regions = [];
    c.clearRect(0, 0, L, H);
    arrondi(c, 4, 4, L - 8, H - 8, 34);
    c.fillStyle = 'rgba(16, 18, 24, 0.9)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    c.stroke();
    c.textBaseline = 'alphabetic';
    c.fillStyle = CARMIN;
    c.font = `700 40px ${POLICE}`;
    // Pendant « À sa place » ou « Comparer », le panneau a deux pages : celle du mode, celle de l'outil.
    const reel = this.etat.reel;
    const pageReel = Boolean(reel.mode) && this.onglet === 'reel';
    c.fillText(pageReel ? (reel.mode === 'sol' ? 'À sa place' : 'Comparer') : (TITRES[this.mode] ?? 'Outils'), 36, 62);
    if (reel.mode) {
      const x = L - 24 - 96 - 14 - 2 * 168;
      this.bouton('onglet:reel', x, 14, 160, 58, reel.mode === 'sol' ? 'À sa place' : 'Comparer', () => this.voirReel(), { actif: pageReel, taille: 24 });
      this.bouton(
        'onglet:outil',
        x + 168,
        14,
        160,
        58,
        TITRES[this.mode]?.split(' ')[0] ?? 'Outil',
        () => {
          this.onglet = 'outil';
          this.aRedessiner = true;
        },
        { actif: !pageReel, taille: 24 },
      );
    }
    // Avec les mains, le panneau s'ouvre depuis le menu de la paume : une croix le referme.
    if (this.etat.fermable) {
      this.bouton('fermer', L - 24 - 96, 14, 96, 58, '', () => this.actions.fermer?.());
      c.strokeStyle = '#ffffff';
      c.lineWidth = 5;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(L - 24 - 60, 31);
      c.lineTo(L - 24 - 36, 55);
      c.moveTo(L - 24 - 36, 31);
      c.lineTo(L - 24 - 60, 55);
      c.stroke();
    }

    c.fillStyle = 'rgba(255, 255, 255, 0.14)';
    c.fillRect(36, 84, L - 72, 2);

    c.save();
    const zone = { x: 36, y: 110, l: L - 72, h: H - 110 - 36 };
    if (pageReel) this.dessinerReel(zone, reel);
    else if (this.mode === 'prendre') this.dessinerPrendre(zone);
    else if (this.mode === 'mesurer') this.dessinerMesurer(zone);
    else if (this.mode === 'couper') this.dessinerCouper(zone);
    else if (this.mode === 'eclater') this.dessinerEclater(zone);
    else if (this.mode === 'corps') this.dessinerCorps(zone);
    else if (this.mode === 'parametres') this.dessinerParametres(zone);
    else if (this.mode === 'tirer') this.dessinerTirer(zone);
    else if (this.mode === 'arbre') this.dessinerArbre(zone);
    else if (this.mode === 'percer' && this.etat.modifiable) this.dessinerPercer(zone);
    else if (this.mode === 'conge' && this.etat.modifiable) this.dessinerConge(zone);
    else if (this.mode === 'esquisse' && this.etat.modifiable && this.etat.fiche?.sorte === 'extrusion') this.dessinerExtrusion(zone);
    else if (AIDES_GESTES[this.mode]) this.dessinerGeste(zone, AIDES_GESTES[this.mode]);
    c.restore();

    if (this.etat.message) {
      c.fillStyle = '#ffb020';
      c.font = `400 25px ${POLICE}`;
      c.fillText(couper(c, this.etat.message, L - 72), 36, H - 30);
    }
    this.texture.needsUpdate = true;
  }

  texte(t, x, y, { taille = 30, poids = 400, couleur = '#d6d9df', largeur = L - 72 } = {}) {
    const c = this.ctx;
    c.fillStyle = couleur;
    c.font = `${poids} ${taille}px ${POLICE}`;
    c.fillText(couper(c, t, largeur), x, y);
  }

  bouton(id, x, y, l, h, libelle, action, { actif = false, taille = 28, inactif = false } = {}) {
    const c = this.ctx;
    const survole = this.survol === id && !inactif;
    const presse = this.presse === id && !inactif;
    arrondi(c, x, y, l, h, 18);
    c.fillStyle = actif ? CARMIN : presse ? 'rgba(255, 255, 255, 0.35)' : survole ? 'rgba(239, 74, 104, 0.35)' : inactif ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.08)';
    c.fill();
    c.lineWidth = survole ? 4 : 2;
    c.strokeStyle = survole || actif ? CARMIN : 'rgba(255, 255, 255, 0.2)';
    c.stroke();
    c.fillStyle = inactif ? '#6b717c' : '#fff';
    c.textAlign = 'center';
    let t = taille;
    do {
      c.font = `600 ${t}px ${POLICE}`;
      t -= 2;
    } while (c.measureText(libelle).width > l - 16 && t > 14);
    c.fillText(libelle, x + l / 2, y + h / 2 + t / 3 + 2);
    c.textAlign = 'left';
    if (!inactif) this.regions.push({ id, type: 'bouton', x, y, l, h, action });
  }

  /** Un curseur : piste de x0 à x1, bouton rond à la fraction `valeur` (0 à 1). */
  curseur(id, x, y, l, valeur, changer) {
    const c = this.ctx;
    const survole = this.survol === id || this.glisse?.id === id;
    c.fillStyle = 'rgba(255, 255, 255, 0.15)';
    arrondi(c, x, y + 26, l, 12, 6);
    c.fill();
    c.fillStyle = CARMIN;
    arrondi(c, x, y + 26, Math.max(12, l * valeur), 12, 6);
    c.fill();
    c.beginPath();
    c.arc(x + l * valeur, y + 32, survole ? 26 : 22, 0, Math.PI * 2);
    c.fillStyle = '#fff';
    c.fill();
    this.regions.push({ id, type: 'curseur', x: x - 20, y, l: l + 40, h: 64, x0: x, x1: x + l, valeur, changer });
  }

  dessinerPrendre(z) {
    const lignes = [
      'Pincer ou gâchette sur la pièce : la prendre, la tourner.',
      'À deux mains : tourner et changer la taille.',
      'Poing serré sur une pièce de l’assemblage : la sortir.',
      'Main ouverte, paume vers soi : le menu ; l’autre index appuie.',
      'Manettes : joystick pour tourner, A ou X pour tout remettre.',
    ];
    lignes.forEach((t, k) => this.texte(t, z.x, z.y + 50 + k * 62, { taille: 31 }));
    // La pièce dans la vraie pièce où l'on est (page/reel.js).
    const r = this.etat.reel;
    const y = z.y + z.h - 196;
    this.texte('Dans la salle où vous êtes :', z.x, y - 18, { taille: 25, couleur: '#9aa0ab' });
    const l = (z.l - 2 * 20) / 3;
    this.bouton('reel:table', z.x, y, l, 84, r.attente ? 'Touchez la table…' : r.table ? 'Reprendre de la table' : 'Sur la table', () => this.actions.reel('table'), { actif: r.table || r.attente, taille: 27 });
    this.bouton('reel:sol', z.x + l + 20, y, l, 84, 'À sa place, au sol', () => this.actions.reel('sol'), { actif: r.mode === 'sol', taille: 27 });
    this.bouton('reel:comparer', z.x + 2 * (l + 20), y, l, 84, 'Comparer', () => this.actions.reel('comparer'), { actif: r.mode === 'comparer', taille: 27 });
    this.texte('Table : la pièce s’y pose. Au sol : la machine en vraie taille. Comparer : sur la pièce fabriquée.', z.x, y + 124, { taille: 22, couleur: '#9aa0ab' });
  }

  /** « À sa place » (la machine au sol, en vraie taille) et « Comparer » (avec la pièce fabriquée). */
  dessinerReel(z, r) {
    const a = (quoi, ...valeurs) => () => this.actions.reel(quoi, ...valeurs);
    const bas = z.y + z.h - 84;
    if (r.mode === 'sol') {
      this.texte('La machine est à sa vraie taille, posée sur votre sol.', z.x, z.y + 44, { taille: 30 });
      this.texte(r.infos.emprise || 'Elle se pose…', z.x, z.y + 112, { taille: 32, poids: 600, couleur: '#fff' });
      const alerte = /dépasse/.test(r.infos.murs);
      this.texte(r.infos.murs, z.x, z.y + 166, { taille: 30, couleur: alerte ? '#ffb020' : '#d6d9df' });
      if (r.infos.plafond) this.texte(r.infos.plafond, z.x, z.y + 216, { taille: 30, couleur: /dépasse/.test(r.infos.plafond) ? '#ffb020' : '#d6d9df' });
      this.texte('Pincez-la et glissez : elle reste au sol. À deux mains : la tourner.', z.x, z.y + 296, { taille: 26, couleur: '#9aa0ab' });
      this.texte('Près d’un mur et presque droite, elle s’aligne et s’y appuie.', z.x, z.y + 336, { taille: 26, couleur: '#9aa0ab' });
      const l = (z.l - 20) / 2;
      this.bouton('reel:quart', z.x, bas - 104, l, 84, 'Tourner d’un quart', a('quart'), { taille: 27 });
      this.bouton('reel:scanner', z.x + l + 20, bas - 104, l, 84, r.salleConnue ? 'Salle scannée' : 'Scanner la salle', a('scanner'), { inactif: !r.scannable, taille: 27 });
      this.bouton('reel:quitter', z.x, bas, z.l, 84, 'Quitter « À sa place »', a('quitter'), { taille: 27 });
      return;
    }
    // Comparer : la vue, les petits pas, le verrou.
    const l3 = (z.l - 2 * 16) / 3;
    [
      ['transparent', 'Transparente'],
      ['aretes', 'Arêtes seules'],
      ['plein', 'Pleine'],
    ].forEach(([v, libelle], k) => this.bouton(`reel:vue:${v}`, z.x + k * (l3 + 16), z.y + 4, l3, 78, libelle, a('vue', v), { actif: r.vue === v, taille: 27 }));
    const bloque = r.verrou;
    const pas = `${String(r.pas).replace('.', ',')} mm`;
    this.texte(bloque ? 'Verrouillée : elle ne bouge plus.' : `Petits pas de ${pas} (et de ${String(r.pas).replace('.', ',')}° pour tourner) :`, z.x, z.y + 128, { taille: 27, couleur: bloque ? '#ffb020' : '#d6d9df' });
    // Huit touches : gauche, droite, plus loin, plus près, plus haut, plus bas, tourner dans un sens, dans l'autre.
    const touches = [
      ['◀', a('pousser', -1, 0, 0), false],
      ['▶', a('pousser', 1, 0, 0), false],
      ['Loin', a('pousser', 0, 0, 1), false],
      ['Près', a('pousser', 0, 0, -1), false],
      ['Haut', a('pousser', 0, 1, 0), r.table],
      ['Bas', a('pousser', 0, -1, 0), r.table],
      ['↺', a('pivoter', 1), false],
      ['↻', a('pivoter', -1), false],
    ];
    const lt = (z.l - 7 * 10) / 8;
    touches.forEach(([libelle, action, sans], k) => this.bouton(`reel:pas:${k}`, z.x + k * (lt + 10), z.y + 148, lt, 92, libelle, action, { inactif: bloque || sans, taille: 30 }));
    const l2 = (z.l - 20) / 2;
    this.bouton('reel:pas', z.x, z.y + 260, l2, 78, `Pas : ${pas}`, a('pas'), { inactif: bloque, taille: 27 });
    this.bouton('reel:fin', z.x + l2 + 20, z.y + 260, l2, 78, r.fin ? 'Prise fine : oui' : 'Prise fine : non', a('fin'), { actif: r.fin, inactif: bloque, taille: 27 });
    this.bouton('reel:appui', z.x, z.y + 354, l2, 78, r.table ? 'Sur la table : oui' : 'Sur la table : non', a('appui'), { actif: r.table, inactif: bloque, taille: 27 });
    this.bouton('reel:verrou', z.x + l2 + 20, z.y + 354, l2, 78, r.verrou ? 'Déverrouiller' : 'Verrouiller', a('verrou'), { actif: r.verrou, taille: 27 });
    this.texte('Prise fine : la pièce bouge cinq fois moins que la main.', z.x, z.y + 470, { taille: 23, couleur: '#9aa0ab' });
    this.texte('Le casque se repère à quelques millimètres près : on voit un écart, on ne le mesure pas.', z.x, z.y + 502, { taille: 23, couleur: '#9aa0ab' });
    this.bouton('reel:quitter', z.x, bas, z.l, 84, 'Quitter la comparaison', a('quitter'), { taille: 27 });
  }

  dessinerMesurer(z) {
    const m = this.etat.mesure;
    if (!m) {
      this.texte('Posez le rayon sur un trou, une arête, une face : sa mesure s’affiche.', z.x, z.y + 50, { taille: 29 });
      this.texte('Pincez pour la garder. Un second élément : distance, entre axes, angle.', z.x, z.y + 100, { taille: 27, couleur: '#9aa0ab' });
    } else {
      if (m.distance !== null) {
        this.texte(`${chiffres(2).format(m.distance)} mm`, z.x, z.y + 70, { taille: 64, poids: 700, couleur: '#fff' });
        const d = m.delta.map((v) => chiffres(2).format(v));
        this.texte(`ΔX ${d[0]}   ΔY ${d[1]}   ΔZ ${d[2]} mm`, z.x, z.y + 120, { taille: 27, couleur: '#9aa0ab' });
      } else {
        this.texte('Premier point posé : pincez le second.', z.x, z.y + 60, { taille: 31 });
      }
      const exact = m.attente ? ['NØDE CAD mesure…'] : (m.exact ?? []);
      exact.slice(0, 3).forEach((t, k) => this.texte(k === 0 ? `Exact : ${t}` : t, z.x, z.y + 182 + k * 46, { taille: 31, couleur: k === 0 ? '#3ccf7a' : '#d6d9df' }));
    }
    const y = z.y + z.h - 96;
    this.bouton('mesure:effacer', z.x, y, 400, 84, `Effacer les mesures${this.etat.nbMesures ? ` (${this.etat.nbMesures})` : ''}`, () => this.actions.effacerMesures());
    this.bouton('mesure:accroche', z.x + 420, y, 532, 84, `Accrocher aux arêtes : ${this.etat.accroche ? 'oui' : 'non'}`, () => this.actions.basculerAccroche(), {
      actif: this.etat.accroche,
    });
  }

  dessinerCouper(z) {
    const k = this.etat.coupe;
    this.bouton('coupe:actif', z.x, z.y + 10, 320, 84, k.actif ? 'Coupe activée' : 'Coupe désactivée', () => this.actions.coupe.activer(!k.actif), { actif: k.actif });
    ['x', 'y', 'z'].forEach((axe, i) => {
      this.bouton(`coupe:${axe}`, z.x + 340 + i * 112, z.y + 10, 100, 84, axe.toUpperCase(), () => this.actions.coupe.axe(axe), { actif: k.actif && !k.libre && k.axe === axe });
    });
    this.bouton('coupe:inverser', z.x + 690, z.y + 10, 262, 84, 'Inverser', () => this.actions.coupe.inverser(), { inactif: !k.actif });
    const position = k.positionMm === null ? '' : ` : ${chiffres(1).format(k.positionMm)} mm`;
    this.texte(k.libre ? 'Plan libre (pris à la main)' : `Position le long de ${k.axe.toUpperCase()}${position}`, z.x, z.y + 160, { taille: 30 });
    if (!k.libre) this.curseur('coupe:position', z.x + 20, z.y + 185, z.l - 40, k.fraction, (f, fini) => this.actions.coupe.position(f, fini));
    this.texte('Bouton de poignée (ou pincer) sur le cadre du plan : le déplacer à la main.', z.x, z.y + 330, { taille: 25, couleur: '#9aa0ab' });
  }

  dessinerEclater(z) {
    const n = this.etat.corps.length;
    if (n < 2) {
      this.texte('Une seule pièce : rien à éclater.', z.x, z.y + 60, { taille: 31 });
      return;
    }
    this.texte(`Écartement des ${n} corps : ${Math.round(this.etat.eclatement * 100)} %`, z.x, z.y + 60, { taille: 31 });
    this.curseur('eclater:curseur', z.x + 20, z.y + 90, z.l - 40, this.etat.eclatement, (f) => this.actions.eclater(f, false));
    this.bouton('eclater:rassembler', z.x, z.y + 220, 460, 84, 'Rassembler', () => this.actions.eclater(0, true));
    this.bouton('eclater:eclater', z.x + 492, z.y + 220, 460, 84, 'Éclater', () => this.actions.eclater(1, true));
    this.texte('Pincez une pièce pour la sortir et la poser où vous voulez.', z.x, z.y + 372, { taille: 27 });
    this.texte('Ramenée près de sa place, elle s’y remet. Les boutons remettent tout.', z.x, z.y + 414, { taille: 25, couleur: '#9aa0ab' });
    if (this.etat.deplaces) this.texte(`${this.etat.deplaces} pièce${this.etat.deplaces > 1 ? 's' : ''} déplacée${this.etat.deplaces > 1 ? 's' : ''} à la main`, z.x, z.y + 470, { taille: 27, couleur: '#ef4a68' });
  }

  dessinerCorps(z) {
    const liste = this.etat.corps;
    if (!liste.length) {
      this.texte('Pas de corps.', z.x, z.y + 60, { taille: 31 });
      return;
    }
    const pages = Math.max(1, Math.ceil(liste.length / CORPS_PAR_PAGE));
    this.pageCorps = Math.min(this.pageCorps, pages - 1);
    const debut = this.pageCorps * CORPS_PAR_PAGE;
    liste.slice(debut, debut + CORPS_PAR_PAGE).forEach((k, i) => {
      const y = z.y + i * 62;
      const id = `corps:ligne:${k.nom}`;
      if (this.survol === id) {
        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        arrondi(this.ctx, z.x - 8, y, z.l + 16, 56, 12);
        this.ctx.fill();
      }
      this.ctx.beginPath();
      this.ctx.arc(z.x + 18, y + 28, 13, 0, Math.PI * 2);
      this.ctx.fillStyle = k.couleur;
      this.ctx.fill();
      this.texte(k.nom, z.x + 46, y + 38, { taille: 29, couleur: k.visible ? '#f2f3f5' : '#6b717c', largeur: z.l - 420 });
      this.regions.push({ id, type: 'ligne', x: z.x, y, l: z.l - 380, h: 56, surSurvol: () => this.actions.survolCorps(k.nom) });
      this.bouton(`corps:voir:${k.nom}`, z.x + z.l - 368, y + 4, 176, 50, k.visible ? 'Visible' : 'Caché', () => this.actions.voirCorps(k.nom, !k.visible), {
        taille: 24,
      });
      this.bouton(`corps:isoler:${k.nom}`, z.x + z.l - 180, y + 4, 180, 50, 'Isoler', () => this.actions.isolerCorps(k.nom), { taille: 24 });
    });
    const y = z.y + z.h - 84;
    this.bouton('corps:precedent', z.x, y, 90, 70, '◀', () => this.page('corps', -1), { inactif: this.pageCorps === 0 });
    this.texte(`${this.pageCorps + 1} / ${pages}`, z.x + 110, y + 46, { taille: 28, couleur: '#9aa0ab' });
    this.bouton('corps:suivant', z.x + 200, y, 90, 70, '▶', () => this.page('corps', 1), { inactif: this.pageCorps >= pages - 1 });
    this.bouton('corps:tout', z.x + z.l - 300, y, 300, 70, 'Tout montrer', () => this.actions.toutMontrer());
  }

  dessinerParametres(z) {
    const liste = this.etat.parametres;
    if (!this.etat.modifiable) {
      this.texte('Lecture seule : les paramètres ne se changent pas d’ici.', z.x, z.y + 50, { taille: 29 });
      return;
    }
    if (!liste.length) {
      this.texte('Pas de paramètre réglable dans cette conception.', z.x, z.y + 50, { taille: 29 });
      this.texte('(un nombre avec son unité, par exemple L = 120 mm)', z.x, z.y + 96, { taille: 25, couleur: '#9aa0ab' });
      return;
    }
    const pages = Math.max(1, Math.ceil(liste.length / PARAMETRES_PAR_PAGE));
    this.pageParametres = Math.min(this.pageParametres, pages - 1);
    const debut = this.pageParametres * PARAMETRES_PAR_PAGE;
    liste.slice(debut, debut + PARAMETRES_PAR_PAGE).forEach((p, i) => this.ligneParametre(p, z, z.y + i * 112));
    const y = z.y + z.h - 70;
    if (pages > 1) {
      this.bouton('param:precedent', z.x, y, 90, 64, '◀', () => this.page('parametres', -1), { inactif: this.pageParametres === 0 });
      this.texte(`${this.pageParametres + 1} / ${pages}`, z.x + 110, y + 42, { taille: 26, couleur: '#9aa0ab' });
      this.bouton('param:suivant', z.x + 200, y, 90, 64, '▶', () => this.page('parametres', 1), { inactif: this.pageParametres >= pages - 1 });
    }
    this.texte('Chaque réglage part dans NØDE CAD.', z.x + 320, y + 42, { taille: 23, couleur: '#9aa0ab', largeur: 330 });
    this.bouton('param:annuler', z.x + z.l - 300, y, 300, 64, 'Annuler', () => this.actions.annuler(), { inactif: !this.etat.annulable, taille: 26 });
  }

  /** Un paramètre ou une cote : son nom, sa valeur, un curseur et deux boutons pour l'ajuster. */
  ligneParametre(p, z, y, libelle = p.libelle ?? p.nom) {
    const plage = this.plages.get(p.nom) ?? plagePour(p);
    const unite = p.unite === 'deg' ? '°' : p.unite ? ` ${p.unite}` : '';
    const decimales = plage.pas >= 1 ? 0 : plage.pas >= 0.1 ? 1 : 2;
    // Une cote de fonction porte le nom de sa fonction (« Cylinder1 · Rayon »).
    this.texte(`${libelle} = ${chiffres(decimales).format(p.valeur)}${unite}`, z.x, y + 34, { taille: 29, couleur: '#f2f3f5', largeur: 700 });
    const vers = (f) => Math.round((plage.min + f * (plage.max - plage.min)) / plage.pas) * plage.pas;
    const fraction = (p.valeur - plage.min) / (plage.max - plage.min);
    this.curseur(`param:${p.nom}`, z.x + 20, y + 44, z.l - 280, Math.min(1, Math.max(0, fraction)), (f, fini) => this.actions.parametre(p.nom, vers(f), fini));
    this.bouton(`param:moins:${p.nom}`, z.x + z.l - 220, y + 40, 100, 70, '−', () => this.actions.parametre(p.nom, p.valeur - plage.pas, true));
    this.bouton(`param:plus:${p.nom}`, z.x + z.l - 104, y + 40, 100, 70, '+', () => this.actions.parametre(p.nom, p.valeur + plage.pas, true));
  }

  /** Esquisser, Percer, Congé : le rappel du geste, et de quoi défaire. */
  dessinerGeste(z, lignes) {
    if (!this.etat.modifiable) {
      this.texte('Lecture seule : la pièce ne se change pas d’ici.', z.x, z.y + 50, { taille: 29 });
      return;
    }
    lignes.forEach((t, k) => this.texte(t, z.x, z.y + 50 + k * 58, { taille: 30 }));
    this.texte('Chaque geste devient une étape de NØDE CAD : on la retrouve dans l’Arbre.', z.x, z.y + 80 + lignes.length * 58, { taille: 24, couleur: '#9aa0ab' });
    // Les réglages de l'outil (les mêmes que dans le menu de la paume) : ici pour les manettes aussi.
    const r = this.actions.reglages?.() ?? {};
    const choix = { esquisse: [['rectangle', 'Rectangle'], ['cercle', 'Cercle']], percer: [[false, 'Débouchant'], [true, 'Borgne']], conge: [['conge', 'Congé'], ['chanfrein', 'Chanfrein']] }[this.mode] ?? [];
    const valeur = { esquisse: r.forme, percer: r.borgne, conge: r.conge }[this.mode];
    const yr = z.y + z.h - 210;
    choix.forEach(([v, libelle], k) => this.bouton(`geste:choix:${v}`, z.x + k * 316, yr, 300, 84, libelle, () => this.actions.reglerGeste?.(this.mode, v), { actif: valeur === v }));
    this.bouton('geste:pas', z.x + 632, yr, 320, 84, r.pas ? `Pas : ${r.pas} mm` : 'Pas : auto', () => this.actions.reglerGeste?.('pas'));
    const y = z.y + z.h - 100;
    this.bouton('geste:annuler', z.x, y, 460, 84, 'Annuler', () => this.actions.annuler(), { inactif: !this.etat.annulable });
    this.bouton('geste:retablir', z.x + 492, y, 460, 84, 'Rétablir', () => this.actions.retablir(), { inactif: !this.etat.retablissable });
  }

  // --- Les vraies fonctions de NØDE CAD : leurs réglages, en gros boutons ------------------------

  /** L'en-tête d'une fiche : l'étape qu'on règle (et « Terminé »), ou « pour le prochain… ». */
  enTeteFiche(z, f, prochain) {
    const c = this.ctx;
    if (f.choisie) {
      c.fillStyle = 'rgba(239, 74, 104, 0.2)';
      arrondi(c, z.x - 8, z.y, z.l + 16, 68, 16);
      c.fill();
      this.texte(`Réglages de « ${f.nom} »`, z.x + 12, z.y + 44, { taille: 31, poids: 700, couleur: '#fff', largeur: z.l - 290 });
      this.bouton('fiche:termine', z.x + z.l - 250, z.y + 6, 250, 56, 'Terminé ✓', () => this.actions.terminerFiche(), { taille: 26 });
    } else {
      this.texte(prochain, z.x, z.y + 32, { taille: 29, poids: 600, couleur: '#f2f3f5' });
      this.texte('Ce sont les réglages de la fonction de NØDE CAD. Faite, l’étape se règle encore ici.', z.x, z.y + 64, { taille: 22, couleur: '#9aa0ab' });
    }
  }

  /** Une rangée de choix : un libellé à gauche, des boutons dont un allumé. */
  rangee(z, id, y, libelle, choix, valeur, action, inactif = () => false) {
    this.texte(libelle, z.x, y + 45, { taille: 26, couleur: '#9aa0ab', largeur: 150 });
    const x0 = z.x + 158;
    const ecart = 10;
    const l = (z.l - 158 - (choix.length - 1) * ecart) / choix.length;
    choix.forEach(([v, nom], k) => this.bouton(`${id}:${v}`, x0 + k * (l + ecart), y, l, 72, nom, () => action(v), { actif: valeur === v, inactif: inactif(v), taille: 27 }));
  }

  /** Une cote qu'on règle par pas : − valeur +. */
  cote(id, x, y, l, libelle, valeur, changer, inactif = false, lLibelle = 158) {
    this.texte(libelle, x, y + 45, { taille: 26, couleur: '#9aa0ab', largeur: lLibelle - 8 });
    const x0 = x + lLibelle;
    const lb = l < 600 ? 70 : 84;
    this.bouton(`${id}:-`, x0, y, lb, 72, '−', () => changer(-1), { inactif, taille: 40 });
    const c = this.ctx;
    c.fillStyle = inactif ? '#6b717c' : '#fff';
    c.textAlign = 'center';
    c.font = `600 30px ${POLICE}`;
    c.fillText(couper(c, valeur, l - lLibelle - 2 * lb - 12), x0 + lb + (l - lLibelle - 2 * lb) / 2, y + 47);
    c.textAlign = 'left';
    this.bouton(`${id}:+`, x + l - lb, y, lb, 72, '+', () => changer(1), { inactif, taille: 40 });
  }

  /** Annuler, Rétablir et le pas des cotes, en bas d'une fiche. */
  basFiche(z) {
    const y = z.y + z.h - 84;
    const r = this.actions.reglages?.() ?? {};
    this.bouton('geste:annuler', z.x, y, 300, 76, 'Annuler', () => this.actions.annuler(), { inactif: !this.etat.annulable });
    this.bouton('geste:retablir', z.x + 316, y, 300, 76, 'Rétablir', () => this.actions.retablir(), { inactif: !this.etat.retablissable });
    this.bouton('geste:pas', z.x + 632, y, 320, 76, r.pas ? `Pas : ${r.pas} mm` : 'Pas : 1 mm', () => this.actions.reglerGeste?.('pas'));
  }

  /** Le perçage de NØDE CAD : taille de vis, passage ou taraudé, simple, lamé ou fraisé, débouchant ou borgne. */
  dessinerPercer(z) {
    const f = this.actions.fonction();
    const r = f.r;
    const regler = (champ) => (v) => this.actions.reglerFonction(champ, v);
    this.enTeteFiche(z, f, 'Pincez sur une face : le trou se perce. Ses réglages :');
    const y = z.y + 86;
    const tailles = [[null, 'Libre'], ...['M3', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12'].map((t) => [t, t])];
    this.rangee(z, 'trou:taille', y, 'Taille', tailles, r.taille, regler('taille'));
    const taraude = Boolean(r.taille) && r.usage === 'taraude';
    this.rangee(z, 'trou:usage', y + 86, 'Pour', [['passage', 'Passage de vis'], ['taraude', 'Taraudé']], r.taille ? r.usage : null, regler('usage'), () => !r.taille);
    this.rangee(z, 'trou:forme', y + 172, 'Forme', [['simple', 'Simple'], ['lame', 'Lamé'], ['fraise', 'Fraisé']], r.forme, regler('forme'), (v) => taraude && v !== 'simple');
    const borgne = r.profondeur !== null;
    this.rangee(z, 'trou:fond', y + 258, 'Fond', [[false, 'Débouchant'], [true, 'Borgne']], borgne, regler('borgne'));
    const l1 = z.l * 0.46 - 12;
    const l2 = z.l * 0.54 - 12;
    this.cote('trou:diametre', z.x, y + 344, l1, 'Diamètre', `${nombre.format(r.diametre)} mm`, regler('diametre'), Boolean(r.taille), 124);
    this.cote('trou:profondeur', z.x + l1 + 24, y + 344, l2, 'Profondeur', borgne ? `${nombre.format(r.profondeur)} mm` : 'tout', regler('profondeur'), !borgne, 150);
    this.basFiche(z);
  }

  /** Le congé et le chanfrein de NØDE CAD : la chaîne d'arêtes, l'angle, la cote. */
  dessinerConge(z) {
    const f = this.actions.fonction();
    const r = f.r;
    const regler = (champ) => (v) => this.actions.reglerFonction(champ, v);
    const conge = f.sorte === 'conge';
    this.enTeteFiche(z, f, 'Pincez une arête et écartez la main : la cote grandit.');
    const y = z.y + 86;
    this.rangee(z, 'arete:genre', y, 'Genre', [['conge', 'Congé (arrondir)'], ['chanfrein', 'Chanfrein (casser)']], f.sorte, (v) => this.actions.reglerGeste?.('conge', v));
    this.rangee(z, 'arete:chaine', y + 86, 'Arêtes', [[true, 'Toute la chaîne'], [false, 'Cette arête seule']], r.chaine, regler('chaine'));
    this.rangee(z, 'arete:angle', y + 172, 'Angle', [[30, '30°'], [45, '45°'], [60, '60°']], conge ? null : r.angle, regler('angle'), () => conge);
    this.cote('arete:rayon', z.x, y + 258, z.l, conge ? 'Rayon' : 'Distance', r.rayon === null ? 'réglée par la main' : `${conge ? 'R ' : ''}${nombre.format(r.rayon)} mm`, regler('rayon'), r.rayon === null);
    this.texte(f.choisie ? 'Chaque réglage refait l’étape dans NØDE CAD.' : 'Une fois l’arête faite, sa cote et ses réglages se changent ici.', z.x, y + 380, { taille: 23, couleur: '#9aa0ab' });
    this.basFiche(z);
  }

  /** L'extrusion de NØDE CAD (la forme esquissée, tirée ou poussée) : matière, sens, étendue, dépouille. */
  dessinerExtrusion(z) {
    const f = this.actions.fonction();
    const r = f.r;
    const regler = (champ) => (v) => this.actions.reglerFonction(champ, v);
    this.enTeteFiche(z, f, '');
    const y = z.y + 86;
    this.rangee(z, 'extrusion:operation', y, 'Matière', [['join', 'Ajouter'], ['cut', 'Enlever'], ['new', 'Corps neuf']], r.operation, regler('operation'));
    this.rangee(z, 'extrusion:sens', y + 86, 'Sens', [['positive', 'Vers le dehors'], ['negative', 'Vers le dedans'], ['symmetric', 'Des deux côtés']], r.sens, regler('sens'));
    this.rangee(z, 'extrusion:travers', y + 172, 'Étendue', [[false, 'Une hauteur'], [true, 'À travers tout']], r.travers, regler('travers'));
    this.rangee(z, 'extrusion:depouille', y + 258, 'Dépouille', [0, 1, 2, 3, 5, 10].map((d) => [d, `${d}°`]), r.depouille, regler('depouille'), () => r.sens === 'symmetric');
    this.cote('extrusion:distance', z.x, y + 344, z.l, 'Hauteur', r.travers ? 'à travers tout' : `${nombre.format(r.distance)} mm`, regler('distance'), r.travers);
    this.basFiche(z);
  }

  /** L'arbre de construction : la liste des étapes, ou une étape ouverte. */
  dessinerArbre(z) {
    const { etapes, marqueur } = this.etat.arbre;
    if (!etapes.length) {
      this.texte('Pas encore d’étape dans cette conception.', z.x, z.y + 50, { taille: 29 });
      this.texte('(ou la pièce vient d’un fichier, sans NØDE CAD)', z.x, z.y + 96, { taille: 25, couleur: '#9aa0ab' });
      return;
    }
    const ouverte = etapes.findIndex((e) => e.id === this.etapeOuverte);
    if (ouverte >= 0) {
      this.dessinerEtape(z, etapes[ouverte], ouverte, etapes.length, marqueur);
      return;
    }
    this.etapeOuverte = null;
    const pages = Math.max(1, Math.ceil(etapes.length / ETAPES_PAR_PAGE));
    const page = Math.min(this.pageArbre ?? pages - 1, pages - 1);
    const debut = page * ETAPES_PAR_PAGE;
    const c = this.ctx;
    etapes.slice(debut, debut + ETAPES_PAR_PAGE).forEach((e, i) => {
      const k = debut + i;
      const y = z.y + i * 62;
      const id = `arbre:etape:${e.id}`;
      const eteinte = e.reculee || e.masquee;
      if (this.survol === id) {
        c.fillStyle = 'rgba(239, 74, 104, 0.22)';
        arrondi(c, z.x - 8, y, z.l + 16, 56, 12);
        c.fill();
      }
      this.texte(String(k + 1), z.x + 4, y + 38, { taille: 26, couleur: '#9aa0ab', largeur: 50 });
      this.texte(e.sorte, z.x + 62, y + 38, { taille: 29, poids: 600, couleur: eteinte ? '#6b717c' : '#f2f3f5', largeur: 250 });
      this.texte(e.nom, z.x + 320, y + 38, { taille: 27, couleur: eteinte ? '#6b717c' : '#b9bec8', largeur: 330 });
      const etat = e.erreur ? 'en erreur' : e.masquee ? 'masquée' : e.reculee ? 'en attente' : '';
      if (etat) this.texte(etat, z.x + z.l - 250, y + 38, { taille: 25, couleur: e.erreur ? '#ffb020' : '#9aa0ab', largeur: 190 });
      this.texte('›', z.x + z.l - 30, y + 40, { taille: 38, couleur: '#9aa0ab' });
      this.regions.push({ id, type: 'bouton', x: z.x - 8, y, l: z.l + 16, h: 58, action: () => this.ouvrirEtape(e.id) });
      // Le marqueur de NØDE CAD : un trait carmin après la dernière étape active.
      if (k + 1 === marqueur && marqueur < etapes.length) {
        c.fillStyle = CARMIN;
        c.fillRect(z.x, y + 58, z.l, 4);
      }
    });
    const y = z.y + z.h - 84;
    if (pages > 1) {
      this.bouton('arbre:precedent', z.x, y, 90, 70, '◀', () => this.page('arbre', -1), { inactif: page === 0 });
      this.texte(`${page + 1} / ${pages}`, z.x + 110, y + 46, { taille: 28, couleur: '#9aa0ab' });
      this.bouton('arbre:suivant', z.x + 200, y, 90, 70, '▶', () => this.page('arbre', 1), { inactif: page >= pages - 1 });
    } else this.texte('Touchez une étape pour l’ouvrir.', z.x, y + 46, { taille: 25, couleur: '#9aa0ab', largeur: 520 });
    this.bouton('arbre:fin', z.x + z.l - 380, y, 380, 70, 'Revenir à la fin', () => this.actions.arbre('reculer', { position: 'fin' }), { inactif: marqueur >= etapes.length, taille: 26 });
  }

  ouvrirEtape(id) {
    this.etapeOuverte = id;
    this.suppressionArmee = 0;
    this.aRedessiner = true;
  }

  /** Une étape ouverte : ses cotes au curseur, et ce qu'on peut en faire. */
  dessinerEtape(z, e, k, n, marqueur) {
    // Un perçage, un congé, un chanfrein, une extrusion : tous leurs réglages, avec leur outil.
    const reglable = ['hole', 'fillet', 'chamfer', 'extrude'].includes(e.type) && this.etat.modifiable && !e.masquee && !e.reculee && !e.erreur;
    this.texte(`${e.sorte} · ${e.nom}`, z.x, z.y + 44, { taille: 36, poids: 700, couleur: '#fff', largeur: reglable ? z.l - 330 : z.l });
    if (reglable) this.bouton('etape:fiche', z.x + z.l - 310, z.y, 310, 62, 'Tous ses réglages ›', () => this.actions.ouvrirFiche(e.id), { taille: 25 });
    const etat = e.erreur ? `En erreur : ${e.erreur}` : e.masquee ? 'Masquée : elle ne compte plus dans la pièce' : e.reculee ? 'En attente : la pièce est revenue avant elle' : 'Active';
    this.texte(`Étape ${k + 1} sur ${n} · ${etat}`, z.x, z.y + 88, { taille: 25, couleur: e.erreur ? '#ffb020' : '#9aa0ab' });
    // Ses cotes : celles que l'outil Cotes montre aussi, pour cette étape seulement.
    const cotes = this.etat.parametres.filter((p) => p.fonction === e.nom).slice(0, 3);
    if (!this.etat.modifiable) this.texte('Lecture seule : rien ne se change d’ici.', z.x, z.y + 150, { taille: 27 });
    else if (!cotes.length) this.texte(e.reculee || e.masquee ? 'Ses cotes reviennent quand elle est active.' : 'Pas de cote réglable au curseur pour cette étape.', z.x, z.y + 150, { taille: 27, couleur: '#b9bec8' });
    else cotes.forEach((p, i) => this.ligneParametre(p, z, z.y + 110 + i * 112, (p.libelle ?? p.nom).split(' · ').pop()));
    const y = z.y + z.h - 196;
    const l = (z.l - 24) / 2;
    const libre = this.etat.modifiable;
    this.bouton('etape:ici', z.x, y, l, 84, k + 1 === marqueur ? 'La pièce s’arrête ici' : 'Revenir juste après elle', () => this.actions.arbre('reculer', { position: k + 1 }), { inactif: !libre || k + 1 === marqueur, taille: 27 });
    this.bouton('etape:masquer', z.x + l + 24, y, l, 84, e.masquee ? 'Remettre' : 'Masquer', () => this.actions.arbre('masquer', { fonction: e.id }), { inactif: !libre, taille: 27 });
    const arme = this.suppressionArmee > 0;
    this.bouton('etape:liste', z.x, y + 104, l, 84, '◀ Toutes les étapes', () => this.ouvrirEtape(null), { taille: 27 });
    this.bouton(
      'etape:supprimer',
      z.x + l + 24,
      y + 104,
      l,
      84,
      arme ? 'Sûr ? Touchez encore' : 'Supprimer',
      () => {
        if (this.suppressionArmee) {
          this.suppressionArmee = 0;
          this.etapeOuverte = null;
          this.actions.arbre('supprimer', { fonction: e.id });
        } else this.suppressionArmee = performance.now() + 3000;
      },
      { inactif: !libre, actif: arme, taille: 27 },
    );
  }

  dessinerTirer(z) {
    if (!this.etat.modifiable) {
      this.texte('Lecture seule : la pièce ne se change pas d’ici.', z.x, z.y + 50, { taille: 29 });
      return;
    }
    const lignes = [
      'Posez le rayon sur une face plane : elle s’allume.',
      'Pincez, puis tirez ou poussez : la cote suit la main.',
      'Lâchez : NØDE CAD ajoute ou enlève la matière.',
    ];
    lignes.forEach((t, k) => this.texte(t, z.x, z.y + 50 + k * 58, { taille: 31 }));
    this.texte('C’est la fonction « Appuyer / Tirer » de NØDE CAD : elle reste dans l’historique.', z.x, z.y + 236, { taille: 24, couleur: '#9aa0ab' });
    const y = z.y + 300;
    this.bouton('tirer:annuler', z.x, y, 460, 84, 'Annuler', () => this.actions.annuler(), { inactif: !this.etat.annulable });
    this.bouton('tirer:retablir', z.x + 492, y, 460, 84, 'Rétablir', () => this.actions.retablir(), { inactif: !this.etat.retablissable });
  }

  page(liste, sens) {
    if (liste === 'corps') this.pageCorps = Math.max(0, this.pageCorps + sens);
    else if (liste === 'arbre') {
      const pages = Math.max(1, Math.ceil(this.etat.arbre.etapes.length / ETAPES_PAR_PAGE));
      const page = Math.min(pages - 1, Math.max(0, Math.min(this.pageArbre ?? pages - 1, pages - 1) + sens));
      // Sur la dernière page, on y reste quand de nouvelles étapes arrivent.
      this.pageArbre = page === pages - 1 ? null : page;
    } else this.pageParametres = Math.max(0, this.pageParametres + sens);
    this.aRedessiner = true;
  }
}

/** Le rappel du geste des outils qui se règlent à la main (page/gestes.js). */
const AIDES_GESTES = {
  esquisse: [
    'Pincez sur une face plane et glissez : la forme se dessine.',
    'Pincez ensuite la forme : tirez pour ajouter, poussez pour creuser.',
    'À côté de la pièce, sur sa base : la forme tirée fait un corps neuf.',
  ],
  percer: [
    'Posez le rayon sur une face : un cercle montre le trou.',
    'Pincez : même diamètre que la dernière fois.',
    'Pincez et écartez la main : le diamètre grandit.',
  ],
  conge: [
    'Posez le rayon sur une arête : elle s’allume.',
    'Pincez et écartez la main : la cote grandit.',
    'Lâchez : NØDE CAD arrondit ou casse l’arête.',
  ],
};

function arrondi(c, x, y, l, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + l, y, x + l, y + h, r);
  c.arcTo(x + l, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + l, y, r);
  c.closePath();
}

function couper(c, texte, largeur) {
  if (c.measureText(texte).width <= largeur) return texte;
  let t = texte;
  while (t.length > 1 && c.measureText(`${t}…`).width > largeur) t = t.slice(0, -1);
  return `${t}…`;
}
