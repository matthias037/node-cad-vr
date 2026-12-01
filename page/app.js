// NØDE CAD VR : la pièce ouverte dans NØDE CAD, devant soi, dans le Meta Quest (réalité mixte).
//
// Sur ordinateur, la page montre la pièce dans une vue 3D ordinaire (souris : tourner, molette :
// zoom). Dans le casque, « Entrer en réalité mixte » la pose devant soi, dans la pièce réelle.
// Ajouter « ?emulateur » à l'adresse simule un Quest 3 (iwer) pour essayer sans casque.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Panneau } from './panneau.js';
import { relier } from './reception.js';
import { Saisie } from './saisie.js';
import { Ecran } from './ecran.js';
import { Outils } from './outils.js';
import { Mesure } from './mesure.js';
import { Coupe } from './coupe.js';
import { Doigts } from './doigts.js';
import { MenuPaume, Bulle } from './paume.js';
import { RenduGroupe, RenduSepare, CALQUE_VISEE } from './rendu.js';
import { Fleche } from './fleche.js';
import { Assemblage } from './assemblage.js';
import { Tirer } from './tirer.js';
import { SaisieTexte } from './texte.js';
import { Presentoir } from './presentoir.js';
import { lireMiroir, MainsFantomes } from './stand.js';
import { Conge, Percer, Esquisse, TAILLES_VIS } from './gestes.js';
import { Etabli, NOMS_OUTILS } from './etabli.js';
import { Visite } from './visite.js';
import { Atelier, DECORS } from './atelier.js';
import { MainsDessinees } from './mains.js';
import { Voix } from './voix.js';
import { Salle } from './salle.js';
import { Reel } from './reel.js';
import { lireTaille } from './tailles.js';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';

// Rayons rapides sur les grosses pièces (three-mesh-bvh) : la mesure vise la surface exacte.
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const parametres = new URLSearchParams(location.search);
if (parametres.has('emulateur')) {
  const iwer = await import('/vendor/iwer/iwer.module.js');
  const appareil = new iwer.XRDevice(iwer.metaQuest3);
  // « ?emulateur&salle » : une salle simulée (sol, murs, une table devant soi), comme si le casque
  // avait scanné la pièce (page/salle-simulee.js).
  if (parametres.has('salle')) (await import('./salle-simulee.js')).installerSalle(appareil, iwer);
  // forceInstall : remplace aussi un WebXR déjà là (Chrome en a un, même sans casque).
  appareil.installRuntime({ forceInstall: true });
  window.appareilXR = appareil;
}

const $ = (id) => document.getElementById(id);
const FOND = new THREE.Color(0x15171c);
const CARMIN = new THREE.Color(0xef4a68);
/** En « taille ajustée », la plus grande dimension de la pièce mesure ceci (mètres). */
const TAILLE_AJUSTEE = 0.35;
const COULEUR_DEFAUT = new THREE.Color().setRGB(0.74, 0.76, 0.8, THREE.SRGBColorSpace);

// --- Rendu -----------------------------------------------------------------------------------

// stencil : pour les faces pleines de la coupe (page/coupe.js).
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.localClippingEnabled = true;
renderer.xr.enabled = true;
renderer.xr.setFoveation(0.5);
$('scene').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = FOND;
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.85;
pmrem.dispose();
scene.add(new THREE.HemisphereLight(0xffffff, 0x3b404c, 0.9));
const soleil = new THREE.DirectionalLight(0xffffff, 1.4);
soleil.position.set(0.8, 3, 1.5);
scene.add(soleil);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.01, 500);
const controles = new OrbitControls(camera, renderer.domElement);
controles.enableDamping = true;

// support : ce que les mains déplacent (position, rotation, taille choisie à la main)
//  └ modele : NØDE CAD a Z vers le haut, three.js Y vers le haut ; mm → m (taille ajustée ou réelle)
//     └ centre : met le milieu de la boîte de la pièce à l'origine du support
const support = new THREE.Group();
support.name = 'support';
const modele = new THREE.Group();
modele.rotation.x = -Math.PI / 2;
const centre = new THREE.Group();
modele.add(centre);
support.add(modele);
scene.add(support);

const panneau = new Panneau();
panneau.groupe.visible = false;
scene.add(panneau.groupe);

// L'écran de NØDE CAD : la fenêtre de l'appli en vitres autour de soi (page/ecran.js).
let liaison = null;
let etatEcran = null;
// Le clavier du casque (celui de Meta, avec sa touche micro) : écrire ou dicter (page/texte.js).
const clavierMeta = new SaisieTexte({ renderer });
const ecran = new Ecran({
  scene,
  renderer,
  clavierMeta,
  envoyer: (message) => liaison?.envoyer(message),
  surEtat: (texte) => {
    etatEcran = texte;
    majTextes();
  },
});
let ecranPlace = false;
// Chaque vitre retrouve la taille qu'on lui a donnée à deux mains (page/tailles.js).
for (const vitre of ecran.vitres.values()) vitre.groupe.scale.setScalar(lireTaille(vitre.groupe.name));
ecran.clavier.groupe.scale.setScalar(lireTaille(ecran.clavier.groupe.name));

// --- Les outils : mesure, coupe, vue éclatée, corps, paramètres (page/outils.js) ---------------

const mesure = new Mesure({
  scene,
  maillages: () => [...corpsParNom.values()].filter((e) => e.maillage.visible).map((e) => e.maillage),
  corps: (nom) => corpsParNom.get(nom) ?? null,
  envoyer: (message) => liaison?.envoyer(message),
  surChangement: (m, n) => outils.montrer({ mesure: m, nbMesures: n }),
});

const coupe = new Coupe({
  scene,
  centre,
  boite: () => vue.boite,
  surPosition: (mm) =>
    outils.montrer({ coupe: { actif: coupe.actif, axe: coupe.axe, inverse: coupe.inverse, fraction: coupe.fraction, libre: coupe.libre, positionMm: mm } }),
});
// La mesure ne vise pas la partie coupée.
mesure.filtre = () => (coupe.actif ? (p) => coupe.plan.distanceToPoint(p) >= -1e-6 : null);

/** Les réglages de paramètres partent au pont au plus toutes les 300 ms, le dernier toujours. */
const reglages = new Map(); // nom → { dernierEnvoi, attente: valeur | null, minuterie }
function changerParametre(nom, valeur, fini) {
  const liste = piece?.parametres ?? [];
  if (!liste.some((p) => p.nom === nom)) return;
  // Affiché tout de suite ; la pièce reconstruite suivra.
  piece.parametres = liste.map((p) => (p.nom === nom ? { ...p, valeur } : p));
  outils.montrer({ parametres: piece.parametres });
  const r = reglages.get(nom) ?? { dernierEnvoi: 0, attente: null, minuterie: null };
  reglages.set(nom, r);
  const envoyer = () => {
    r.dernierEnvoi = performance.now();
    r.attente = null;
    liaison?.envoyer({ type: 'parametre', nom, valeur: r.valeur });
  };
  r.valeur = valeur;
  if (fini || performance.now() - r.dernierEnvoi > 300) {
    clearTimeout(r.minuterie);
    r.minuterie = null;
    envoyer();
  } else if (!r.minuterie) {
    r.minuterie = setTimeout(() => {
      r.minuterie = null;
      envoyer();
    }, 300);
  }
}

/** L'étape de NØDE CAD dont le panneau montre les réglages : { id, nom, sorte, r }, ou null (voir « la fiche », plus bas). */
let fiche = null;
/** Le réglage parti chez NØDE CAD, pas encore confirmé : { id (de la demande), avant (les réglages d'avant) }. */
let reglageEnCours = null;
const OUTIL_DE_FICHE = { trou: 'percer', conge: 'conge', chanfrein: 'conge', extrusion: 'esquisse' };

const outils = new Outils({
  surMode: (mode) => {
    // Presque tous les outils visent la pièce elle-même : les rayons rapides servent à tous.
    if (!['prendre', 'couper', 'parametres', 'arbre'].includes(mode)) mesure.preparer();
    if (mode !== 'mesurer') mesure.survoler(null);
    if (mode === 'couper' && !coupe.actif) coupe.activer(true);
    // Un geste commencé avec un autre outil est oublié (sauf s'il est déjà parti chez NØDE CAD).
    for (const [id, g] of Object.entries(gestes)) if (id !== mode && !g.enAttente) g.annuler();
    // Esquisser : le plan de base apparaît autour de la pièce (on peut y dessiner un corps neuf).
    gestes.esquisse.montrerBase(mode === 'esquisse');
    if (mode !== 'prendre') outilChoisi = true;
    // L'étape qu'on réglait avec un autre outil est lâchée.
    if (fiche && OUTIL_DE_FICHE[fiche.sorte] !== mode) choisirFiche(null);
  },
  actions: {
    fermer: () => ouvrirOutils(false),
    annuler: () => histoire('annuler'),
    retablir: () => histoire('retablir'),
    // Les réglages des gestes (rectangle ou cercle, débouchant ou borgne, congé ou chanfrein, pas).
    reglages: () => ({ forme: gestes.esquisse.forme, borgne: gestes.percer.borgne, conge: gestes.conge.sorte, pas: tirer.pasChoisi }),
    reglerGeste,
    // Les vrais réglages de la fonction de NØDE CAD (perçage, congé, chanfrein, extrusion) : ceux
    // de l'étape choisie, sinon ceux du prochain geste.
    fonction: () => reglagesFonction(),
    reglerFonction,
    terminerFiche: () => choisirFiche(null),
    ouvrirFiche: (id) => liaison?.envoyer({ type: 'fonction', id: prochaineAction++, action: 'fiche', fonction: id }),
    // L'arbre de construction : revenir après une étape, la masquer, la supprimer.
    arbre: (faire, quoi) => liaison?.envoyer({ type: 'fonction', id: prochaineAction++, action: 'arbre', faire, ...quoi }),
    // La pièce dans la vraie pièce : sur la table, à sa place au sol, comparée (page/reel.js).
    reel: (quoi, ...valeurs) => actionsReel[quoi]?.(...valeurs),
    effacerMesures: () => mesure.effacer(),
    basculerAccroche: () => {
      mesure.accroche = !mesure.accroche;
      outils.montrer({ accroche: mesure.accroche });
    },
    coupe: {
      activer: (oui) => coupe.activer(oui),
      axe: (axe) => coupe.choisirAxe(axe),
      inverser: () => {
        coupe.inverser();
        coupe.signaler();
      },
      position: (f) => coupe.positionner(f),
    },
    eclater: (f, remettre) => eclater(f, remettre),
    voirCorps: (nom, oui) => {
      if (oui) corpsCaches.delete(nom);
      else corpsCaches.add(nom);
      appliquerVisibilite();
    },
    isolerCorps: (nom) => {
      corpsCaches.clear();
      for (const n of corpsParNom.keys()) if (n !== nom) corpsCaches.add(n);
      appliquerVisibilite();
    },
    toutMontrer: () => {
      corpsCaches.clear();
      appliquerVisibilite();
    },
    survolCorps: (nom) => {
      corpsSurligne = nom;
    },
    parametre: changerParametre,
  },
});
scene.add(outils.groupe);
let dernierSurligne = null;

/** Ce qui fait briller un corps : survolé, ou tout nouveau (un éclat qui s'éteint). */
function majTeinte(e) {
  const k = Math.max(e.nom === dernierSurligne ? 0.35 : 0, e.eclat ?? 0);
  if (Math.abs((e.teinte ?? 0) - k) > 1e-3) rendu.teinter(e, k);
}

/** Le corps survolé dans la liste, ou visé en mode Corps, brille doucement. */
function surligner() {
  const nom = (renderer.xr.isPresenting ? saisie.corpsVise : null) ?? corpsSurligne;
  if (dernierSurligne === nom) return;
  const ancien = corpsParNom.get(dernierSurligne);
  dernierSurligne = nom;
  if (ancien) majTeinte(ancien);
  const e = corpsParNom.get(nom);
  if (e) majTeinte(e);
}

// --- La pièce ----------------------------------------------------------------------------------

const vue = {
  mode: 'ajustee', // ou « reelle » (1:1)
  echelle: 0.001, // échelle visée de `modele`
  centre: new THREE.Vector3(), // position visée de `centre`
  boite: null, // boîte de la pièce (mm, repère NØDE CAD)
  boiteMarge: null, // la même, un peu agrandie, pour la prendre facilement
  premiere: true,
};
let piece = null; // en-tête de la dernière pièce reçue
let recueA = null; // heure (ms) où elle est arrivée
const corpsAffiches = new Map(); // clé → { nom, maillage, couleur, opacite, aretes, centre, liberer, … (rendu.js) }
const corpsParNom = new Map(); // nom → la même entrée, pour la pièce affichée
const corpsCaches = new Set(); // noms des corps cachés depuis le casque (outil Corps)
let corpsSurligne = null; // nom du corps survolé dans la liste
const eclatement = { cible: 0, valeur: 0 }; // vue éclatée : 0 rassemblée, 1 éclatée
const eclats = []; // corps nouveaux qui brillent un instant : { e, debut }
// Le dessin des corps : groupé en quelques appels (par défaut), ou un par corps avec « ?groupe=0 ».
const rendu = parametres.get('groupe') === '0' ? new RenduSepare(centre) : new RenduGroupe(centre);

function construire(c) {
  const d = c.donnees;
  const geometrie = new THREE.BufferGeometry();
  geometrie.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
  geometrie.setAttribute('normal', new THREE.BufferAttribute(d.normales, 3, true));
  geometrie.setIndex(new THREE.BufferAttribute(d.indices, 1));
  geometrie.computeBoundingSphere();
  const couleur = c.couleur ? new THREE.Color().setRGB(c.couleur[0], c.couleur[1], c.couleur[2], THREE.SRGBColorSpace) : COULEUR_DEFAUT.clone();
  return {
    nom: c.nom,
    cle: c.cle,
    ...rendu.nouveauCorps(c, geometrie, couleur),
    couleur,
    opacite: c.opacite,
    aretes: d.aretes,
    centre: new THREE.Vector3(),
  };
}

const milieuPiece = new THREE.Vector3();
// Les corps qu'on sort de l'assemblage à la main, en mode Éclater (page/assemblage.js).
const assemblage = new Assemblage({
  centre,
  rendu,
  corps: () => corpsParNom.values(),
  eclat: () => eclatement.valeur,
  milieu: () => (vue.boite ? vue.boite.getCenter(milieuPiece) : null),
  son: () => doigts.son,
});
// Le présentoir : l'anneau de lumière sous la pièce, son ombre, son étiquette (page/presentoir.js).
let trianglesPiece = 0;
const presentoir = new Presentoir({
  renderer,
  scene,
  centre,
  boite: () => zonePiece()?.boite ?? null,
  version: () => rendu.version,
  triangles: () => trianglesPiece,
});

// L'outil Tirer : une face plane qu'on tire ou qu'on pousse (page/tirer.js).
const signe = (d) => `${d > 0 ? '+' : '−'}${chiffres.format(Math.abs(d))} mm`;
const tirer = new Tirer({
  corps: (nom) => corpsParNom.get(nom) ?? null,
  envoyer: (message) => liaison?.envoyer(message),
  son: () => doigts.son,
  surEtat: (e) => {
    if (e.erreur) annoncer({ icone: 'alerte', titre: 'NØDE CAD refuse', texte: e.erreur, teinte: 'alerte' }, 6000);
    else if (e.fait !== undefined) {
      doigts.son.pop();
      annoncer({ icone: 'tirer', titre: `Fait : ${signe(e.fait)}`, texte: 'Pour défaire : Annuler, dans le menu' }, 3500);
    }
  },
});
scene.add(...tirer.objets);

// Les fonctions faites à la main : congé et chanfrein, perçage, esquisse extrudée (page/gestes.js).
const pourGeste = {
  corps: (nom) => corpsParNom.get(nom) ?? null,
  envoyer: (message) => liaison?.envoyer(message),
  son: () => doigts.son,
  pasChoisi: () => tirer.pasChoisi,
  surEtat: (e) => {
    if (e.erreur) annoncer({ icone: 'alerte', titre: 'NØDE CAD refuse', texte: e.erreur, teinte: 'alerte' }, 6000);
  },
};
const gestes = {
  conge: new Conge(pourGeste),
  percer: new Percer(pourGeste),
  esquisse: new Esquisse({ ...pourGeste, repere: () => centre, boite: () => vue.boite }),
};
for (const g of Object.values(gestes)) scene.add(...g.objets);
/** À quel outil rendre la réponse de NØDE CAD. */
const GESTE_DE = { conge: 'conge', chanfrein: 'conge', trou: 'percer', esquisse: 'esquisse' };

/** Ce que le casque vient de faire dans NØDE CAD, dit un instant dans la bulle d'aide. */
let annonce = null;
function annoncer(aide, ms) {
  annonce = { aide, jusqua: performance.now() + ms };
}

/** On quitte « À sa place » ou « Comparer » : leur mot d'accueil ne reste pas dans la bulle. */
function oublierAnnonceReel() {
  if (['sol', 'comparer', 'table'].includes(annonce?.aide.icone)) annonce = null;
}

/** Annuler ou rétablir la dernière étape de NØDE CAD. */
let prochaineAction = 1;
function histoire(action) {
  liaison?.envoyer({ type: 'histoire', id: prochaineAction++, action });
}

const zone = { objet: centre, boite: new THREE.Box3() };
const zoneMilieu = new THREE.Vector3();
const zoneDemi = new THREE.Vector3();

/** Là où la main prend la pièce (repère de NØDE CAD) : sa boîte, un peu agrandie. */
function zonePiece() {
  if (!vue.boiteMarge) return null;
  // Écartée, la pièce déborde de sa boîte : la zone grandit avec elle.
  const k = 1 + 1.1 * eclatement.valeur;
  vue.boiteMarge.getCenter(zoneMilieu);
  vue.boiteMarge.getSize(zoneDemi).multiplyScalar(0.5 * k);
  zone.boite.min.copy(zoneMilieu).sub(zoneDemi);
  zone.boite.max.copy(zoneMilieu).add(zoneDemi);
  return zone;
}

/**
 * Vue éclatée : chaque corps s'écarte du milieu de la pièce, d'autant plus qu'il en est loin
 * (sauf ceux qu'on a déplacés à la main : ils restent où on les a posés).
 */
function appliquerEclatement() {
  if (vue.boite) assemblage.appliquer();
}

/** Les corps cachés depuis le casque, et la liste du panneau Outils. */
function appliquerVisibilite() {
  for (const e of corpsParNom.values()) {
    const visible = !corpsCaches.has(e.nom);
    if (e.maillage.visible === visible) continue;
    e.maillage.visible = visible;
    rendu.montrer(e);
  }
  outils.montrer({
    corps: [...corpsParNom.values()].map((e) => ({ nom: e.nom, couleur: `#${e.couleur.getHexString(THREE.SRGBColorSpace)}`, visible: !corpsCaches.has(e.nom) })),
  });
}

function appliquerPiece({ entete, corps }) {
  recueA = Date.now();
  // Une face tirée, un congé, un perçage attendaient NØDE CAD : la pièce reconstruite arrive.
  tirer.surPiece();
  for (const g of Object.values(gestes)) g.surPiece();
  const garder = new Set();
  const entrees = [];
  for (const c of corps) {
    let e = corpsAffiches.get(c.cle);
    if (!e && c.donnees) {
      e = construire(c);
      corpsAffiches.set(c.cle, e);
      if (!vue.premiere) eclats.push({ e, debut: performance.now() });
    }
    if (!e) {
      console.warn('Corps annoncé sans ses données', c.nom);
      continue;
    }
    if (garder.has(c.cle)) continue;
    garder.add(c.cle);
    e.centre.set((c.min[0] + c.max[0]) / 2, (c.min[1] + c.max[1]) / 2, (c.min[2] + c.max[2]) / 2);
    entrees.push(e);
  }
  const partis = [];
  for (const [cle, e] of corpsAffiches) {
    if (!garder.has(cle)) {
      partis.push(e);
      corpsAffiches.delete(cle);
    }
  }
  rendu.mettreAJour(entrees);
  trianglesPiece = entrees.reduce((s, e) => s + e.maillage.geometry.index.count / 3, 0);
  for (const e of partis) {
    e.libere = true;
    e.liberer();
  }
  corpsParNom.clear();
  for (const e of entrees) corpsParNom.set(e.nom, e);
  // Les corps qui n'existent plus sortent de la liste des cachés.
  for (const nom of corpsCaches) if (!corpsParNom.has(nom)) corpsCaches.delete(nom);
  coupe.garderSeulement(entrees.map((e) => e.maillage));
  entrees.forEach((e, k) => coupe.preparerCorps(e.maillage, e.couleur, k));
  coupe.suivreMateriaux(rendu.materiaux());
  // Les rayons rapides de la mesure se préparent en douce, image après image.
  preparation.ajouter(entrees);
  if (outils.mode === 'mesurer' || outils.mode === 'corps') mesure.preparer();
  // Une pièce trop lourde pour le casque : le pont a simplifié le dessin de ses corps les plus
  // fins ; en dernier recours seulement, il a laissé les plus petits de côté.
  const allegee = entete.allegee;
  if (allegee && (allegee.laisses !== piece?.allegee?.laisses || (allegee.simplifies ?? 0) !== (piece?.allegee?.simplifies ?? 0))) {
    if (allegee.laisses) annoncer({ icone: 'alerte', titre: 'Pièce lourde', texte: `${allegee.laisses} petits corps laissés de côté, pour que l’image reste fluide`, teinte: 'alerte' }, 7000);
    else if (allegee.simplifies) annoncer({ icone: 'corps', titre: 'Grande maquette', texte: `${allegee.simplifies} pièces dessinées plus simplement, pour que l’image reste fluide` }, 6000);
  }
  piece = entete;
  // L'étape qu'on réglait n'est plus là (annulée, supprimée, masquée) : le panneau la lâche.
  if (fiche && !(entete.arbre?.etapes ?? []).some((e) => e.id === fiche.id && !e.masquee && !e.reculee)) choisirFiche(null);
  outils.montrer({
    parametres: entete.parametres ?? [],
    modifiable: entete.modifiable !== false,
    annulable: entete.annulable ?? 0,
    retablissable: entete.retablissable ?? 0,
    arbre: entete.arbre ?? { marqueur: 0, etapes: [] },
  });
  if (entete.boite) {
    vue.boite = new THREE.Box3(new THREE.Vector3(...entete.boite.min), new THREE.Vector3(...entete.boite.max));
    const taille = vue.boite.getSize(new THREE.Vector3());
    vue.boiteMarge = vue.boite.clone().expandByScalar(Math.max(taille.x, taille.y, taille.z) * 0.05 + 0.5);
  } else {
    vue.boite = null;
    vue.boiteMarge = null;
  }
  const immediat = vue.premiere && vue.boite !== null;
  cadrer(immediat);
  if (immediat) {
    vue.premiere = false;
    if (!renderer.xr.isPresenting) cadrerCameraBureau();
  }
  appliquerEclatement();
  appliquerVisibilite();
  coupe.signaler();
  majTextes();
}

/** L'échelle et le centrage visés pour la boîte actuelle (lissés ensuite, image par image). */
function cadrer(immediat) {
  if (!vue.boite) return;
  const taille = vue.boite.getSize(new THREE.Vector3());
  const plusGrande = Math.max(taille.x, taille.y, taille.z, 1e-3);
  vue.echelle = vue.mode === 'reelle' ? 0.001 : TAILLE_AJUSTEE / plusGrande;
  vue.boite.getCenter(vue.centre).negate();
  if (immediat) {
    modele.scale.setScalar(vue.echelle);
    centre.position.copy(vue.centre);
  }
}

/** Taille de la pièce dans la scène (mètres), sur sa plus grande dimension. */
const tailleBoite = new THREE.Vector3();
function tailleAffichee() {
  if (!vue.boite) return TAILLE_AJUSTEE;
  const t = vue.boite.getSize(tailleBoite);
  return Math.max(t.x, t.y, t.z) * vue.echelle * support.scale.x;
}

/**
 * Les rayons rapides de la mesure (three-mesh-bvh) se préparent en douce : quelques corps à chaque
 * image, 2 ms au plus, les petits d'abord. Choisir Mesurer ou Corps ne fige plus la vue. Les très
 * gros corps attendent qu'on en ait besoin (ils prendraient plus d'une image à eux seuls).
 */
const preparation = {
  file: [],
  ajouter(entrees) {
    for (const e of entrees) if (!e.maillage.geometry.boundsTree) this.file.push(e);
    this.file.sort((a, b) => a.maillage.geometry.index.count - b.maillage.geometry.index.count);
  },
  avancer(budgetMs) {
    if (!this.file.length) return;
    const fin = performance.now() + budgetMs;
    while (this.file.length && performance.now() < fin) {
      const e = this.file.shift();
      const g = e.maillage.geometry;
      if (e.libere || g.boundsTree || g.index.count > 60000) continue;
      g.computeBoundsTree();
      g.index.needsUpdate = true;
    }
  },
};

function animerEclats(maintenant) {
  for (let k = eclats.length - 1; k >= 0; k--) {
    const { e, debut } = eclats[k];
    const t = (maintenant - debut) / 1400;
    e.eclat = t >= 1 ? 0 : 0.6 * (1 - t) ** 2;
    majTeinte(e);
    if (t >= 1) eclats.splice(k, 1);
  }
}

// --- Textes -------------------------------------------------------------------------------------

let pontRelie = false;
let etatPont = null;
const chiffres = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

function detailsPiece() {
  if (!piece) return pontRelie ? 'En attente de la pièce…' : '';
  if (!piece.boite) return 'Pièce vide : aucun corps visible';
  const d = piece.boite.max.map((v, i) => v - piece.boite.min[i]);
  const dimensions = `${chiffres.format(d[0])} × ${chiffres.format(d[1])} × ${chiffres.format(d[2])} mm`;
  const corps = `${piece.corps.length} corps`;
  const revision = piece.revision != null ? ` · révision ${piece.revision}` : '';
  const taille = vue.mode === 'reelle' && support.scale.x === 1 ? 'taille réelle' : `échelle ${echelleTexte()}`;
  return `${dimensions} · ${corps}${revision} · ${taille}`;
}

/** L'étiquette du présentoir : les dimensions et l'échelle, sans rien de technique. */
function texteEtiquette() {
  if (!piece?.boite) return 'En attente de la pièce…';
  const d = piece.boite.max.map((v, i) => v - piece.boite.min[i]);
  const taille = vue.mode === 'reelle' && support.scale.x === 1 ? 'taille réelle' : `échelle ${echelleTexte()}`;
  return `${chiffres.format(d[0])} × ${chiffres.format(d[1])} × ${chiffres.format(d[2])} mm · ${taille}`;
}

function echelleTexte() {
  const e = vue.echelle * support.scale.x * 1000;
  return e >= 1 ? `${chiffres.format(e)}:1` : `1:${chiffres.format(1 / e)}`;
}

/** Pourquoi le pont ne répond pas, dit simplement (en Wi-Fi, c'est presque toujours le code). */
function texteInjoignable() {
  if (location.protocol !== 'https:') return 'Pont VR injoignable : est-il lancé sur le Mac ?';
  if (!new URLSearchParams(location.search).get('code')) return 'Il manque le code : l’adresse doit finir par ?code=… (affiché dans le terminal du Mac)';
  return 'Pont injoignable : code refusé ou pont arrêté (regardez le terminal du Mac)';
}

function majTextes() {
  const nom = piece?.nom ?? '—';
  const etat = !pontRelie ? texteInjoignable() : (etatPont?.message ?? 'Relié au pont VR');
  const liaison = !pontRelie ? 'erreur' : (etatPont?.liaison ?? 'recherche');
  const details = detailsPiece();
  $('nom').textContent = nom;
  $('details').textContent = details;
  $('etat').textContent = etat;
  $('etat').dataset.liaison = liaison;
  $('echelle').textContent = vue.mode === 'reelle' ? 'Taille ajustée' : 'Taille réelle 1:1';
  // Dans le casque, un message de l'écran (connexion, capture lente) passe devant un moment.
  const etatPupitre = ecran.visible && etatEcran && pontRelie ? etatEcran : etat;
  panneau.montrer({ nom, etat: etatPupitre, liaison, details, echelle: vue.mode, ecran: ecran.visible, agent: ecran.agent, decor: atelier.etat, annulable: piece?.annulable ?? 0 });
  presentoir.ecrire(nom, texteEtiquette());
}

// --- Placement -----------------------------------------------------------------------------------

let aPlacer = false;
/** À l'entrée dans le casque, les fenêtres de NØDE CAD s'ouvrent (« ?fenetres=non » pour ne pas ; pas au salon). */
let fenetresAOuvrir = false;

/** Dans le casque : la pièce à 60 cm devant soi, un peu sous les yeux ; le pupitre plus bas. */
function placerDevant(tete, orientation) {
  const avant = new THREE.Vector3(0, 0, -1).applyQuaternion(orientation);
  avant.y = 0;
  if (avant.lengthSq() < 1e-6) avant.set(0, 0, -1);
  avant.normalize();
  const lacet = Math.atan2(-avant.x, -avant.z);
  const rayon = vue.mode === 'reelle' ? tailleAffichee() / 2 : 0;
  support.position.copy(tete).addScaledVector(avant, Math.max(0.6, rayon + 0.4));
  support.position.y = tete.y - 0.12;
  // Un peu de biais : on voit la face avant et le côté droit, comme une vue isométrique.
  support.quaternion.setFromEuler(new THREE.Euler(0, lacet - Math.PI / 6, 0));
  panneau.groupe.position.copy(tete).addScaledVector(avant, 0.45);
  panneau.groupe.position.y = tete.y - 0.37;
  panneau.groupe.rotation.set(-0.65, lacet, 0, 'YXZ');
  panneau.groupe.scale.setScalar(lireTaille(panneau.groupe.name));
  // Le panneau Outils : à gauche et un peu bas, à portée de la main gauche, tourné vers soi,
  // assez loin de la pièce pour ne pas cacher son côté gauche.
  const lacetOutils = lacet + THREE.MathUtils.degToRad(50);
  outils.groupe.position.set(tete.x - Math.sin(lacetOutils) * 0.5, tete.y - 0.2, tete.z - Math.cos(lacetOutils) * 0.5);
  outils.groupe.scale.setScalar(lireTaille(outils.groupe.name));
  outils.groupe.lookAt(tete);
  ecran.placer(tete, avant);
  ecranPlace = true;
  etabli.placer(tete, avant, !modeMains);
  // L'atelier : sa baie de lumière sur la gauche (la première fois), son sol au niveau du vrai sol.
  atelier.poser(lacet, salle.sol ?? (solConnu ? 0 : tete.y - 1.55), tete);
}

/** Ouvre ou ferme l'écran de NØDE CAD ; la première fois, les vitres se posent autour de soi. */
function basculerEcran() {
  if (!ecran.visible && !ecranPlace && renderer.xr.isPresenting) {
    const cam = renderer.xr.getCamera();
    const avant = cam.getWorldDirection(new THREE.Vector3());
    avant.y = 0;
    if (avant.lengthSq() < 1e-6) avant.set(0, 0, -1);
    ecran.placer(cam.getWorldPosition(new THREE.Vector3()), avant.normalize());
    ecranPlace = true;
  }
  // Les fenêtres d'outils de NØDE CAD autour de la pièce, puis sa fenêtre entière, puis rien.
  const mode = ecran.suivant();
  annoncer(
    mode === 'fenetres'
      ? { icone: 'ecran', titre: 'Fenêtres de NØDE CAD', texte: 'Ruban au-dessus, navigateur à gauche, historique dessous · elles se touchent du doigt' }
      : mode === 'entier'
        ? { icone: 'ecran', titre: 'NØDE CAD en entier', texte: 'Toute sa fenêtre, en grand, derrière la pièce' }
        : { icone: 'ecran', titre: 'Fenêtres fermées', texte: 'Le bouton Écran les rouvre' },
    3000,
  );
  majTextes();
}

/** Montre ou cache la vitre de l'assistant de NØDE CAD (et de quoi lui écrire ou lui dicter). */
function basculerAgent() {
  if (!ecran.agent && !ecranPlace && renderer.xr.isPresenting) {
    const cam = renderer.xr.getCamera();
    const avant = cam.getWorldDirection(new THREE.Vector3());
    avant.y = 0;
    if (avant.lengthSq() < 1e-6) avant.set(0, 0, -1);
    ecran.placer(cam.getWorldPosition(new THREE.Vector3()), avant.normalize());
    ecranPlace = true;
  }
  // La vitre de l'assistant vient se poser à droite de là où l'on regarde, à portée de main.
  if (!ecran.agent && renderer.xr.isPresenting) {
    const cam = renderer.xr.getCamera();
    const avant = cam.getWorldDirection(new THREE.Vector3());
    avant.y = 0;
    if (avant.lengthSq() < 1e-6) avant.set(0, 0, -1);
    ecran.placerAgent(cam.getWorldPosition(new THREE.Vector3()), avant.normalize());
  }
  ecran.montrerAgent(!ecran.agent);
  majTextes();
}

/** Sur ordinateur : la pièce au milieu, vue de trois quarts. */
function placerBureau() {
  support.position.set(0, 0, 0);
  support.quaternion.setFromEuler(new THREE.Euler(0, -Math.PI / 6, 0));
  cadrerCameraBureau();
}

function cadrerCameraBureau() {
  const d = Math.max(0.25, tailleAffichee() * 1.75);
  camera.position.set(0, d * 0.3, d);
  controles.target.set(0, 0, 0);
  camera.near = Math.max(0.001, d / 200);
  camera.far = Math.max(50, d * 50);
  camera.updateProjectionMatrix();
  controles.update();
}

function remettreAZero() {
  visite.quitter();
  reel.toutOublier();
  oublierAnnonceReel();
  vue.mode = 'ajustee';
  support.scale.setScalar(1);
  cadrer(false);
  if (renderer.xr.isPresenting) {
    aPlacer = true;
    // La pièce a une place sur une vraie table (bouton « Sur la table ») : elle y retourne.
    reel.aReposer = true;
  } else {
    modele.scale.setScalar(vue.echelle);
    centre.position.copy(vue.centre);
    placerBureau();
  }
  majTextes();
}

/** Met la pièce à sa vraie taille (pour la poser à sa place ou la comparer : page/reel.js). */
function passerEnTailleReelle() {
  visite.quitter();
  vue.mode = 'reelle';
  support.scale.setScalar(1);
  cadrer(false);
  majTextes();
}

function basculerEchelle() {
  visite.quitter();
  // « À sa place » et « Comparer » tiennent la pièce à sa vraie taille : en changer les quitte.
  reel.quitter();
  oublierAnnonceReel();
  vue.mode = vue.mode === 'ajustee' ? 'reelle' : 'ajustee';
  support.scale.setScalar(1);
  cadrer(false);
  if (renderer.xr.isPresenting) {
    // Une grande pièce en taille réelle : on la recule pour ne pas être dedans.
    if (vue.mode === 'reelle') {
      const tete = renderer.xr.getCamera().getWorldPosition(new THREE.Vector3());
      const vers = support.position.clone().sub(tete);
      vers.y = 0;
      const loin = tailleAffichee() / 2 + 0.4;
      if (vers.length() < loin && vers.lengthSq() > 1e-6) support.position.copy(tete).addScaledVector(vers.normalize(), loin).setY(support.position.y);
    }
  } else {
    modele.scale.setScalar(vue.echelle);
    cadrerCameraBureau();
  }
  majTextes();
}

$('zero').addEventListener('click', remettreAZero);
$('echelle').addEventListener('click', basculerEchelle);

// --- Réalité mixte ---------------------------------------------------------------------------------

function surBouton(id) {
  if (id === 'zero') remettreAZero();
  else if (id === 'echelle') basculerEchelle();
  else if (id === 'ecran') basculerEcran();
  else if (id === 'agent') basculerAgent();
  else if (id === 'decor') changerDecor();
  else if (id === 'annuler') histoire('annuler');
  else if (id === 'quitter') renderer.xr.getSession()?.end();
}

// Les doigts : toucher du bout de l'index, pincement, paume (page/doigts.js).
const doigts = new Doigts({ renderer, scene });

/**
 * La vue éclatée, réglée au menu, au panneau ou en écartant les mains. `remettre` : les pièces
 * déplacées à la main reviennent aussi à leur place (boutons Rassembler, À moitié, Éclater).
 */
function eclater(f, remettre = false) {
  if (remettre && assemblage.rassembler()) doigts.son.ouvrir();
  eclatement.cible = f;
  outils.montrer({ eclatement: f, deplaces: assemblage.deplaces });
}

/** Règle un geste (menu de la paume, panneau de l'outil, voix) : sa forme, son genre, ou le pas des cotes. */
function reglerGeste(quoi, valeur) {
  if (quoi === 'esquisse') gestes.esquisse.choisirForme(valeur);
  else if (quoi === 'percer') reglerFonction('borgne', Boolean(valeur));
  else if (quoi === 'conge') {
    // Un congé ne devient pas un chanfrein : l'étape choisie est lâchée, le prochain geste change.
    if (fiche && (fiche.sorte === 'conge' || fiche.sorte === 'chanfrein') && fiche.sorte !== valeur) choisirFiche(null);
    gestes.conge.sorte = valeur;
  } else if (quoi === 'pas') tirer.changerPas();
  outils.aRedessiner = true;
}

// --- Les vraies fonctions de NØDE CAD et leurs réglages (la « fiche ») ---------------------------
//
// Un perçage, un congé, un chanfrein, une extrusion faits à la main sont de vraies étapes de
// NØDE CAD, avec leurs vrais réglages (src/fonctions.ts). Le panneau de l'outil les montre en gros
// boutons. Tant qu'une étape est « choisie » (celle qu'on vient de faire, ou une étape ouverte dans
// l'Arbre), un réglage touché la refait sur place dans NØDE CAD ; sinon il vaut pour le prochain geste.

function choisirFiche(f) {
  fiche = f;
  reglageEnCours = null;
  outils.montrer({ fiche: f ? { id: f.id, nom: f.nom, sorte: f.sorte } : null });
}

/** La fiche qui va avec l'outil en main, ou null. */
function ficheDeLOutil() {
  return fiche && OUTIL_DE_FICHE[fiche.sorte] === outils.mode ? fiche : null;
}

/** Ce que montre le panneau : les réglages de l'étape choisie, sinon ceux du prochain geste. */
function reglagesFonction() {
  const f = ficheDeLOutil();
  if (f) return { choisie: true, nom: f.nom, sorte: f.sorte, r: f.r };
  const p = gestes.percer;
  if (outils.mode === 'percer') {
    const vis = p.taille ? TAILLES_VIS[p.taille] : null;
    // Avec une taille de vis, le diamètre montré est celui de la norme (passage, ou foret avant taraudage).
    const diametre = vis ? (p.usage === 'taraude' ? vis.taraudage : vis.passage) : p.diametre;
    return { choisie: false, sorte: 'trou', r: { diametre, taille: p.taille, usage: p.usage, forme: p.forme, profondeur: p.borgne ? p.profondeurPour(vis ? vis.nominal : p.diametre) : null } };
  }
  if (outils.mode === 'conge') return { choisie: false, sorte: gestes.conge.sorte, r: { rayon: null, chaine: gestes.conge.chaine, angle: gestes.conge.angle } };
  return { choisie: false, sorte: null, r: {} };
}

const arrondiCote = (v) => Math.round(v * 100) / 100;

/**
 * Un réglage touché dans le panneau (ou le menu de la paume). `champ` : le réglage ; `valeur` : sa
 * nouvelle valeur, ou un pas (+1, −1) pour les cotes (« diametre », « profondeur », « rayon »,
 * « distance »). L'étape choisie est refaite dans NØDE CAD ; les prochains gestes suivent.
 */
function reglerFonction(champ, valeur) {
  const f = ficheDeLOutil();
  const pas = tirer.pasChoisi ?? 1;
  const r = f ? { ...f.r } : { ...reglagesFonction().r };
  const sorte = f?.sorte ?? reglagesFonction().sorte;
  if (sorte === 'trou') {
    const nominal = () => (r.taille ? TAILLES_VIS[r.taille].nominal : r.diametre);
    if (champ === 'borgne') r.profondeur = valeur ? (r.profondeur ?? arrondiCote(nominal() * 2)) : null;
    else if (champ === 'profondeur') r.profondeur = Math.max(pas, arrondiCote((r.profondeur ?? nominal() * 2) + valeur * pas));
    else if (champ === 'diametre') r.diametre = Math.max(pas, arrondiCote(r.diametre + valeur * pas));
    else if (champ === 'taille') r.taille = valeur;
    else if (champ === 'usage' || champ === 'forme') r[champ] = valeur;
    // Un trou taraudé est un trou simple.
    if (r.taille && r.usage === 'taraude') r.forme = 'simple';
    // Les prochains perçages prennent les mêmes réglages.
    const p = gestes.percer;
    Object.assign(p, { taille: r.taille, usage: r.usage, forme: r.forme, borgne: r.profondeur !== null, profondeur: r.profondeur });
    if (!r.taille) p.diametre = r.diametre;
  } else if (sorte === 'conge' || sorte === 'chanfrein') {
    if (champ === 'rayon') {
      if (r.rayon === null) return;
      r.rayon = Math.max(pas, arrondiCote(r.rayon + valeur * pas));
    } else if (champ === 'chaine' || champ === 'angle') r[champ] = valeur;
    gestes.conge.chaine = r.chaine;
    gestes.conge.angle = r.angle;
  } else if (sorte === 'extrusion') {
    if (!f) return;
    if (champ === 'distance') r.distance = Math.max(pas, arrondiCote(r.distance + valeur * pas));
    else if (['operation', 'sens', 'travers', 'depouille'].includes(champ)) r[champ] = valeur;
    // NØDE CAD ne fait pas de dépouille sur une extrusion des deux côtés.
    if (r.sens === 'symmetric') r.depouille = 0;
  } else return;
  outils.aRedessiner = true;
  if (!f) return;
  // L'étape choisie est refaite sur place ; si NØDE CAD refuse, ses réglages d'avant reviennent.
  const id = prochaineAction++;
  reglageEnCours = { id, avant: reglageEnCours?.avant ?? f.r };
  f.r = r;
  liaison?.envoyer({ type: 'fonction', id, action: 'regler', fonction: f.id, sorte: f.sorte, ...r });
}

/** La réponse du pont à une fiche demandée (Arbre), faite (geste) ou réglée. */
function recevoirFiche(e) {
  if (e.action === 'fiche') {
    if (!e.ok) {
      annoncer({ icone: 'arbre', titre: 'Pas de réglages ici', texte: e.erreur ?? 'cette étape se règle dans NØDE CAD', teinte: 'alerte' }, 6000);
      return;
    }
    // Une étape ouverte dans l'Arbre : son outil vient en main, le panneau montre ses réglages.
    if (e.fiche.sorte === 'conge' || e.fiche.sorte === 'chanfrein') gestes.conge.sorte = e.fiche.sorte;
    choisirOutil(OUTIL_DE_FICHE[e.fiche.sorte]);
    choisirFiche(e.fiche);
    ouvrirOutils(true);
    annoncer({ icone: OUTIL_DE_FICHE[e.fiche.sorte], titre: `Réglages de ${e.fiche.nom}`, texte: 'Touchez un réglage du panneau : NØDE CAD refait l’étape' }, 4500);
    return;
  }
  if (e.action === 'regler') {
    if (e.ok) {
      if (reglageEnCours?.id === e.id) reglageEnCours = null;
      if (fiche && e.fiche && fiche.id === e.fiche.id && !reglageEnCours) fiche.r = e.fiche.r;
    } else if (reglageEnCours && fiche) {
      fiche.r = reglageEnCours.avant;
      reglageEnCours = null;
    }
    outils.aRedessiner = true;
    return;
  }
  // Un geste vient de faire une étape : c'est elle que le panneau règle maintenant.
  if (e.ok && e.fiche && OUTIL_DE_FICHE[e.fiche.sorte] === outils.mode) choisirFiche(e.fiche);
}

/** Prend un outil (établi, voix) ; ceux qui ont un panneau l'ouvrent à portée de main. */
function choisirOutil(mode) {
  outils.choisir(mode);
  // Cotes, Arbre, et les fonctions de NØDE CAD (leurs vrais réglages sont dans le panneau).
  if (['parametres', 'arbre', 'percer', 'conge', 'esquisse'].includes(mode)) ouvrirOutils(true);
}

// La vraie salle (page/salle.js) : la table, le sol, les murs que le casque a scannés.
// « ?salle=voir » les montre tous, pour vérifier le scan ; la salle simulée se voit toujours.
const salle = new Salle({ scene, voir: parametres.get('salle') === 'voir' || (parametres.has('emulateur') && parametres.has('salle')) });

// L'établi : les outils posés devant soi, à prendre comme de vrais objets (page/etabli.js). Avec
// les manettes seulement : avec les mains, les outils sont dans le menu de la paume.
const pieceAEviter = { point: support.position, rayon: 0 };
const etabli = new Etabli({
  scene,
  doigts,
  mode: () => outils.mode,
  choisir: choisirOutil,
  surface: (x, z, yMin, yMax) => salle.hauteurTable(x, z, yMin, yMax),
  // L'établi ne se met pas entre les yeux et la pièce (posée sur une table, elle est plus bas que lui).
  eviter: () => {
    const taille = tailleAffichee();
    if (!vue.boite || saisie.tenue || visite.active || taille > 1) return null;
    pieceAEviter.rayon = taille / 2;
    return pieceAEviter;
  },
  aCote: () => reel.mode === 'sol',
  sol: () => salle.sol ?? 0,
  obstacles: () => [outils.groupe, panneau.groupe].filter((g) => g.visible).map((g) => g.position),
});
doigts.ajouter(etabli.cible);

// La pièce dans la vraie pièce (page/reel.js) : posée sur la table, à sa place au sol, comparée
// avec la pièce fabriquée.
const reel = new Reel({
  scene,
  salle,
  support,
  centre,
  boite: () => vue.boite,
  rendu,
  doigts,
  tailleReelle: passerEnTailleReelle,
  solParDefaut: () => (solConnu ? 0 : teteXR.y - 1.55),
  annoncer: (aide, ms) => annoncer(aide, ms),
  surChangement: () => {
    outils.montrer({ reel: reel.etat() });
    majTextes();
  },
});

/** Le bouton « Sur la table » : la pièce se pose sur la vraie table, devant soi (ou en repart). */
function reelTable() {
  if (!renderer.xr.isPresenting || !vue.boite) return;
  // Au sortir d'une visite, la pièce retrouve d'elle-même la table où elle était.
  const enVisite = visite.active;
  visite.quitter();
  if (enVisite && reel.surface) return;
  saisie.toutLacher();
  // En comparaison, la pièce reste où on l'a réglée : elle s'appuie sur la table ou s'en libère, sans repartir.
  if (reel.mode === 'comparer' && !reel.attente && (reel.surface || salle.tables().length)) {
    reel.basculerAppui(teteXR, avantXR);
    return;
  }
  if (reel.basculerTable(teteXR, avantXR, modeMains) !== 'reprise') return;
  // Reprise : elle revient flotter devant soi, un peu sous les yeux.
  const rayon = vue.mode === 'reelle' ? tailleAffichee() / 2 : 0;
  support.position.copy(teteXR).addScaledVector(avantXR, Math.max(0.6, rayon + 0.4));
  support.position.y = teteXR.y - 0.12;
  annoncer({ icone: 'prendre', titre: 'Reprise', texte: 'La pièce flotte de nouveau devant vous' }, 2500);
}

/** « À sa place » ('sol') ou « Comparer » ('comparer') : on y entre, ou on en sort. */
function reelMode(mode) {
  if (!renderer.xr.isPresenting || !vue.boite) return;
  if (reel.mode === mode) {
    reel.quitter();
    oublierAnnonceReel();
    return;
  }
  visite.quitter();
  saisie.toutLacher();
  if (!reel.commencer(mode, teteXR, avantXR)) return;
  // Le panneau vient à portée de main, sur la page du mode.
  outils.voirReel();
  ouvrirOutils(true);
  annoncer(
    mode === 'sol'
      ? { icone: 'sol', titre: 'À sa place · taille réelle', texte: 'Pincez la machine et glissez : elle reste au sol · à deux mains : la tourner' }
      : { icone: 'comparer', titre: 'Comparer · taille réelle', texte: 'Amenez-la sur la pièce fabriquée · panneau : réglage fin, puis Verrouiller' },
    7000,
  );
}

/** Ce que font les boutons du panneau « Réel » (page/outils.js). */
const actionsReel = {
  table: reelTable,
  sol: () => reelMode('sol'),
  comparer: () => reelMode('comparer'),
  quitter: () => {
    reel.quitter();
    oublierAnnonceReel();
  },
  vue: (v) => reel.choisirVue(v),
  fin: () => reel.basculerFin(),
  verrou: () => reel.basculerVerrou(),
  pas: () => reel.changerPas(),
  pousser: (dx, dy, dz) => reel.pousser(dx, dy, dz, avantXR),
  pivoter: (sens) => reel.pivoter(sens),
  appui: () => reel.basculerAppui(teteXR, avantXR),
  quart: () => reel.quartDeTour(),
  scanner: () => {
    if (salle.scanner()) annoncer({ icone: 'sol', titre: 'Scan de la salle', texte: 'Suivez l’écran du casque, puis revenez ici' }, 5000);
    outils.montrer({ reel: reel.etat() });
  },
};

// La visite : entrer dans la pièce agrandie en géant (page/visite.js).
const visite = new Visite({
  scene,
  support,
  centre,
  boite: () => vue.boite,
  taille: tailleAffichee,
  surChangement: (active) => {
    doigts.son.ouvrir();
    if (active) annoncer({ icone: 'visiter', titre: `Dans la pièce · échelle ${echelleCourte()}`, texte: 'Pincez dans le vide et tirez : vous avancez · à deux mains : tourner, grandir · menu de la paume : Sortir' }, 10000);
    else {
      annonce = null;
      // La pièce retrouve la table où elle était posée avant la visite.
      reel.reprendre();
    }
    majTextes();
  },
});

/** Entre dans la pièce (là où une main la vise, sinon en son milieu), ou en sort. */
function basculerVisite() {
  if (!renderer.xr.isPresenting || !vue.boite) return;
  if (visite.active) {
    visite.sortir();
    return;
  }
  const cam = renderer.xr.getCamera();
  const avant = cam.getWorldDirection(new THREE.Vector3());
  avant.y = 0;
  if (avant.lengthSq() < 1e-6) avant.set(0, 0, -1);
  saisie.toutLacher();
  // En géant, la pièce n'est plus posée sur la table ni à sa place (elle y revient à la sortie).
  reel.suspendre();
  visite.entrer(cam.getWorldPosition(new THREE.Vector3()), avant.normalize(), saisie.corpsVise ? saisie.pointCorps.clone() : null);
}

// Le menu dans la paume (page/paume.js) : avec les mains, c'est le seul menu (outils et affichage).
const paume = new MenuPaume({
  scene,
  doigts,
  occupee: (i) => Boolean(saisie.mains[i]?.tient || saisie.mains[i]?.glisse || saisie.mains[i]?.appuiEcran),
  etat: () => ({
    mode: outils.mode,
    nom: piece?.nom ?? 'NØDE CAD',
    liaison: !pontRelie ? 'erreur' : (etatPont?.liaison ?? 'recherche'),
    texte: !pontRelie
      ? texteInjoignable()
      : (ecran.visible && etatEcran) || (etatPont?.liaison !== 'relie' && etatPont?.message) || detailsPiece() || 'Relié au pont VR',
    ecran: ecran.visible,
    ecranMode: ecran.mode,
    echelle: vue.mode,
    panneau: outils.groupe.visible,
    accroche: mesure.accroche,
    nbMesures: outils.etat.nbMesures,
    coupe: { actif: coupe.actif, axe: coupe.axe, libre: coupe.libre },
    eclatement: eclatement.cible,
    deplaces: assemblage.deplaces,
    demontable: assemblage.demontable(),
    caches: corpsCaches.size,
    agent: ecran.agent,
    annulable: piece?.annulable ?? 0,
    retablissable: piece?.retablissable ?? 0,
    pas: tirer.pasChoisi,
    salon,
    piece: vue.boite !== null,
    visite: visite.active,
    decor: DECORS.indexOf(atelier.etat),
    voix: voix.etat,
    forme: gestes.esquisse.forme,
    borgne: gestes.percer.borgne,
    conge: gestes.conge.sorte,
    recule: (piece?.arbre?.marqueur ?? 0) < (piece?.arbre?.etapes.length ?? 0),
    reel: reel.mode,
    table: reel.surface?.sorte === 'table',
    doigtAttendu: Boolean(reel.attente),
  }),
  actions: {
    choisir: choisirOutil,
    table: reelTable,
    sol: () => reelMode('sol'),
    comparer: () => reelMode('comparer'),
    visiter: basculerVisite,
    decor: () => changerDecor(),
    voix: () => voix.basculer(),
    forme: (forme) => reglerGeste('esquisse', forme),
    borgne: (oui) => reglerGeste('percer', oui),
    sorteConge: (sorte) => reglerGeste('conge', sorte),
    arbreFin: () => liaison?.envoyer({ type: 'fonction', id: prochaineAction++, action: 'arbre', faire: 'reculer', position: 'fin' }),
    ecran: basculerEcran,
    agent: basculerAgent,
    echelle: basculerEchelle,
    zero: remettreAZero,
    annuler: () => histoire('annuler'),
    retablir: () => histoire('retablir'),
    pasTirer: () => reglerGeste('pas'),
    panneau: () => ouvrirOutils(!outils.groupe.visible),
    quitter: () => renderer.xr.getSession()?.end(),
    effacerMesures: () => mesure.effacer(),
    accroche: () => {
      mesure.accroche = !mesure.accroche;
      outils.montrer({ accroche: mesure.accroche });
    },
    axe: (axe) => coupe.choisirAxe(axe),
    inverser: () => {
      coupe.inverser();
      coupe.signaler();
    },
    coupe: (oui) => coupe.activer(oui),
    eclater: (f) => eclater(f, true),
    rassembler: () => eclater(0, true),
    toutMontrer: () => {
      corpsCaches.clear();
      appliquerVisibilite();
    },
    liste: () => {
      outils.choisir('corps');
      ouvrirOutils(!outils.groupe.visible);
    },
  },
});
doigts.ajouter(paume.cible);
const bulle = new Bulle(scene);
const fleche = new Fleche(scene);

// Le décor (page/atelier.js) : la vraie pièce, la pénombre, ou un atelier virtuel à sa place. Quand
// il cache la vraie pièce, les mains sont dessinées (page/mains.js).
const atelier = new Atelier({ scene, renderer });
const mainsDessinees = new MainsDessinees({ scene, renderer });
/** Le casque connaît-il le vrai sol ? (sinon l'atelier pose le sien 1,55 m sous la tête) */
let solConnu = true;

/** Change de décor : `etat` vaut 'reel', 'penombre' ou 'atelier' ; sans lui, le suivant. */
function changerDecor(etat) {
  const choisi = etat ? atelier.choisir(etat) : atelier.suivant();
  const texte = { reel: 'Vous voyez la vraie pièce', penombre: 'La vraie pièce, très assombrie', atelier: 'Un atelier calme, sans rien autour' }[choisi];
  annoncer({ icone: 'decor', titre: `Décor : ${atelier.nom.toLowerCase()}`, texte }, 2500);
  majTextes();
  return choisi;
}

// --- La voix : « mesure », « éclate », « annule »… (page/voix.js) --------------------------------

/**
 * Un ordre dit à voix haute : il fait ce que ferait le bouton du même nom. Renvoie faux si
 * l'ordre ne peut pas se faire.
 */
function executerOrdre(ordre) {
  dernierGeste = performance.now();
  switch (ordre.action) {
    case 'mode':
      // « Chanfrein » prend l'outil Congé, réglé sur chanfrein.
      if (ordre.mode === 'conge' || ordre.mode === 'chanfrein') reglerGeste('conge', ordre.mode);
      if (!NOMS_OUTILS[ordre.mode === 'chanfrein' ? 'conge' : ordre.mode]) return false;
      choisirOutil(ordre.mode === 'chanfrein' ? 'conge' : ordre.mode);
      return true;
    case 'annuler':
    case 'retablir':
      histoire(ordre.action);
      return true;
    case 'zero':
      remettreAZero();
      return true;
    case 'taille-reelle':
      if (vue.mode !== 'reelle') basculerEchelle();
      return true;
    case 'rassembler':
      eclater(0, true);
      return true;
    case 'eclater':
      choisirOutil('eclater');
      eclater(ordre.valeur, true);
      return true;
    case 'echelle':
      support.scale.setScalar(THREE.MathUtils.clamp(support.scale.x * ordre.facteur, 0.02, 60));
      majTextes();
      return true;
    case 'ecran':
      // « Cache l'écran » ferme tout ; « montre l'écran » ouvre les fenêtres ; « écran » passe au suivant.
      if (ordre.voir === false) {
        if (ecran.visible) ecran.montrer(false);
        majTextes();
      } else if (ordre.voir === undefined || !ecran.visible) basculerEcran();
      return true;
    case 'assistant':
      // La vitre seulement : la voix n'envoie jamais de message à l'assistant (il est payant).
      if (ordre.ouvrir === undefined || ordre.ouvrir !== ecran.agent) basculerAgent();
      return true;
    case 'decor':
      changerDecor(ordre.decor);
      return true;
    case 'visite':
      if (ordre.entrer !== visite.active) basculerVisite();
      return true;
    case 'reel':
      // « Pose sur la table », « à sa place », « compare », « fin de la comparaison ».
      if (ordre.quoi === 'table') {
        if (!reel.surface || reel.surface.sorte !== 'table') reelTable();
      } else if (ordre.quoi === 'fin') {
        reel.quitter();
        oublierAnnonceReel();
      } else if (reel.mode !== ordre.quoi) reelMode(ordre.quoi);
      return true;
    case 'stop':
      voix.eteindre();
      return true;
    default:
      return false;
  }
}

const voix = new Voix({
  scene,
  envoyer: (message) => liaison?.envoyer(message),
  envoyerSon: (tampon) => liaison?.envoyerSon(tampon),
  son: doigts.son,
  surOrdre: executerOrdre,
});

const saisie = new Saisie({
  renderer,
  scene,
  support,
  panneau,
  ecran,
  outils,
  mesure,
  coupe,
  doigts,
  paume,
  eclatement: { lire: () => eclatement.cible, regler: (f) => eclater(f) },
  assemblage,
  tirer,
  gestes,
  etabli,
  visite,
  reel,
  // Mode Corps : le corps pincé disparaît (le dernier visible reste).
  surCorps: (nom) => {
    const visibles = [...corpsParNom.keys()].filter((n) => !corpsCaches.has(n));
    if (visibles.length <= 1 || !visibles.includes(nom)) return;
    corpsCaches.add(nom);
    appliquerVisibilite();
    doigts.son.pop();
  },
  zonePiece,
  // L'échelle du support où la pièce est à sa vraie taille (aimantée quand on l'agrandit à deux mains).
  echelleReelle: () => (vue.boite ? 0.001 / vue.echelle : null),
  surBouton,
  surRemiseAZero: remettreAZero,
});
// Le rayon des mains vise aussi les maillages des corps, rangés à part (page/rendu.js).
saisie.raycaster.layers.enable(CALQUE_VISEE);

// Les surfaces qu'on touche du bout du doigt : pupitre, panneau Outils, vitres et pavé.
doigts.ajouter({
  maillage: () => panneau.maillage,
  actif: () => panneau.groupe.visible,
  toucher: (phase, uv) => {
    const id = phase === 'appui' ? panneau.boutonA(uv) : null;
    if (!id) return;
    panneau.presser(id);
    surBouton(id);
  },
  survol: (uv) => ['bouton', panneau.boutonA(uv)],
});
doigts.ajouter({
  maillage: () => outils.maillage,
  actif: () => outils.groupe.visible,
  toucher: (phase, uv) => outils.toucher(phase, uv),
  survol: (uv) => ['outil', outils.regionSous(uv)],
});
for (const cible of ecran.ciblesTactiles()) doigts.ajouter(cible);

// --- Mains ou manettes ---------------------------------------------------------------------------
//
// Avec les mains, tout passe par le menu de la paume et le bout des doigts : le pupitre se cache,
// le panneau Outils ne s'ouvre qu'à la demande (et à portée de main). Avec les manettes, les deux
// restent là, comme avant.

let modeMains = false;
let outilsOuvert = false;
/** Des manettes sont-elles là ? (l'établi n'est montré qu'avec elles) */
let manettesLa = false;

function afficherFenetres() {
  if (!renderer.xr.isPresenting) return;
  panneau.groupe.visible = !modeMains;
  outils.groupe.visible = !modeMains || outilsOuvert;
  outils.montrer({ fermable: modeMains });
}

/** Ouvre ou ferme le panneau Outils ; avec les mains, il vient se poser à portée de main. */
function ouvrirOutils(oui) {
  const etaitVisible = outils.groupe.visible;
  outilsOuvert = oui;
  if (oui && !etaitVisible && modeMains && renderer.xr.isPresenting) {
    const cam = renderer.xr.getCamera();
    const tete = cam.getWorldPosition(new THREE.Vector3());
    const avant = cam.getWorldDirection(new THREE.Vector3());
    avant.y = 0;
    if (avant.lengthSq() < 1e-6) avant.set(0, 0, -1);
    avant.normalize();
    // À gauche, à 50 cm : on le touche sans tendre le bras. Assez de côté (58°) pour que le rayon
    // passe encore à gauche de la pièce : on perce, on esquisse là aussi, panneau ouvert.
    const lacet = Math.atan2(-avant.x, -avant.z) + THREE.MathUtils.degToRad(58);
    outils.groupe.position.set(tete.x - Math.sin(lacet) * 0.5, tete.y - 0.14, tete.z - Math.cos(lacet) * 0.5);
    outils.groupe.scale.setScalar(lireTaille(outils.groupe.name));
    outils.groupe.lookAt(tete);
  }
  afficherFenetres();
}

/** Les mains ou les manettes ont changé : les fenêtres suivent. */
function majModeSaisie() {
  const sources = [...(renderer.xr.getSession()?.inputSources ?? [])];
  const mains = sources.some((s) => s.hand);
  const manettes = sources.some((s) => !s.hand && s.targetRayMode === 'tracked-pointer');
  const avant = modeMains;
  modeMains = mains && !manettes;
  if (modeMains !== avant) afficherFenetres();
  if (manettes !== manettesLa) {
    manettesLa = manettes;
    etabli.montrer(manettes);
  }
}

let modeXR = null;

async function preparerXR() {
  const aide = $('aide-xr');
  if (!window.isSecureContext) {
    aide.textContent = 'Réalité mixte impossible ici : la page doit être ouverte en https:// ou sur http://localhost (voir le LISEZ-MOI).';
    return;
  }
  if (!navigator.xr) {
    aide.textContent = 'Ce navigateur ne connaît pas WebXR. Ouvrez la page dans le navigateur du Quest, ou ajoutez ?emulateur à l’adresse pour essayer sur ordinateur.';
    return;
  }
  const ar = await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  const vr = ar ? false : await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
  modeXR = ar ? 'immersive-ar' : vr ? 'immersive-vr' : null;
  if (!modeXR) {
    aide.textContent = 'Pas de casque trouvé par ce navigateur. Ouvrez la page dans le navigateur du Quest.';
    return;
  }
  const bouton = $('entrer');
  bouton.textContent = ar ? 'Entrer en réalité mixte' : 'Entrer en réalité virtuelle';
  bouton.hidden = stand;
  bouton.addEventListener('click', entrer);
  aide.textContent = parametres.has('emulateur') ? 'Émulateur WebXR (Quest 3 simulé) actif.' : '';
}

async function entrer() {
  // Le son des appuis ne peut démarrer que pendant un geste de l'utilisateur : ce clic.
  doigts.son.activer();
  try {
    // Une image plus fine que le réglage d'usine du casque (1,25 fois ; « ?nettete=1 » pour y revenir).
    renderer.xr.setFramebufferScaleFactor(THREE.MathUtils.clamp(Number(parametres.get('nettete')) || 1.25, 0.7, 1.6));
    const demande = { optionalFeatures: ['local-floor', 'hand-tracking'] };
    // La vraie salle (table, sol, murs scannés par le casque) ; « ?salle=non » pour ne pas la demander.
    if (parametres.get('salle') !== 'non') demande.optionalFeatures.push('plane-detection');
    // « ?profondeur » : les vraies mains passent devant la pièce (le casque mesure la profondeur).
    if (parametres.has('profondeur')) {
      demande.optionalFeatures.push('depth-sensing');
      demande.depthSensing = { usagePreference: ['gpu-optimized'], dataFormatPreference: [] };
    }
    const session = await navigator.xr.requestSession(modeXR, demande);
    const sol = !session.enabledFeatures || session.enabledFeatures.includes('local-floor');
    renderer.xr.setReferenceSpaceType(sol ? 'local-floor' : 'local');
    await renderer.xr.setSession(session);
  } catch (e) {
    $('aide-xr').textContent = `Impossible d’entrer en réalité mixte : ${e.message}`;
    console.error(e);
  }
}

renderer.xr.addEventListener('sessionstart', () => {
  scene.background = modeXR === 'immersive-ar' ? null : FOND;
  controles.enabled = false;
  modeMains = false;
  outilsOuvert = false;
  panneau.groupe.visible = true;
  outils.groupe.visible = true;
  outils.aRedessiner = true;
  aPlacer = true;
  fenetresAOuvrir = parametres.get('fenetres') !== 'non' && !salon;
  manettesLa = false;
  etabli.montrer(false);
  etabli.pose = false;
  // La pièce entre en scène : elle grandit jusqu'à sa taille en une demi-seconde.
  if (vue.boite) modele.scale.setScalar(vue.echelle * 0.3);
  dernierGeste = performance.now();
  const session = renderer.xr.getSession();
  solConnu = !session?.enabledFeatures || session.enabledFeatures.includes('local-floor');
  salle.entrer(session);
  atelier.entrer(modeXR === 'immersive-ar');
  // 90 images par seconde si le casque le permet (« ?hz=72 » pour rester à 72).
  cadence.cible = session ? viserCadence(session, Number(parametres.get('hz')) || 90) : null;
  cadence.t0 = performance.now();
  cadence.images = 0;
  cadence.lentes = 0;
  session?.addEventListener('visibilitychange', () => {
    // Mode salon : le casque a été posé puis remis (un autre visiteur) : tout repart de zéro.
    if (session.visibilityState === 'hidden') poseDepuis = performance.now();
    else if (session.visibilityState === 'visible' && poseDepuis) {
      const absent = performance.now() - poseDepuis;
      poseDepuis = 0;
      if (salon && absent > 6000 && visiteEntamee()) visiteurSuivant(true);
    }
  });
  session?.addEventListener('inputsourceschange', majModeSaisie);
  // « ?voix » dans l'adresse : l'écoute s'allume dès l'entrée (pratique avec les manettes).
  if (parametres.has('voix')) void voix.allumer();
  // Le clavier du casque : redemandé pendant un geste s'il n'est pas venu, refermé quand la
  // scène reprend la main.
  session?.addEventListener('select', () => clavierMeta.surGeste());
  session?.addEventListener('visibilitychange', () => clavierMeta.surVisibilite(session.visibilityState));
  majModeSaisie();
  // Le pont garde le Mac éveillé tant qu'une séance est en cours (sinon les fenêtres de NØDE CAD se figent).
  liaison?.envoyer({ type: 'seance', active: true });
  document.body.classList.add('en-xr');
});

renderer.xr.addEventListener('sessionend', () => {
  scene.background = FOND;
  controles.enabled = true;
  panneau.groupe.visible = false;
  outils.groupe.visible = false;
  paume.fermer();
  bulle.montrer(null);
  fleche.groupe.visible = false;
  presentoir.cacher();
  atelier.sortir();
  mainsDessinees.cacher();
  voix.eteindre();
  voix.cacher();
  cadence.cible = null;
  if (standsOuverts) liaison?.envoyer({ type: 'miroir', xr: false });
  tirer.annuler();
  for (const g of Object.values(gestes)) g.annuler();
  etabli.cacher();
  visite.quitter();
  reel.toutOublier();
  reel.domicile = null;
  salle.sortir();
  mesure.montrerCorps(null, null);
  lueur = 0;
  rendu.briller(0);
  mesure.survoler(null);
  saisie.toutLacher();
  // Hors du casque, l'écran ne sert à rien : la capture s'arrête.
  clavierMeta.retirer();
  if (ecran.agent) ecran.montrerAgent(false);
  if (ecran.visible) ecran.montrer(false);
  ecranPlace = false;
  support.scale.setScalar(1);
  placerBureau();
  liaison?.envoyer({ type: 'seance', active: false });
  document.body.classList.remove('en-xr');
  majTextes();
});

// --- La bulle d'aide, au-dessus de la pièce -------------------------------------------------------

/** Quoi faire avec l'outil choisi : [icône, titre, avec les mains, avec les manettes]. */
const AIDES = {
  mesurer: ['mesurer', 'Mesurer', 'Posez le rayon sur un trou, une arête, une face · pincez pour garder la cote', 'Posez le rayon sur un trou, une arête, une face · gâchette pour garder la cote'],
  couper: ['couper', 'Couper', 'Pincez le cadre rouge pour bouger le plan', 'Gâchette sur le cadre rouge pour bouger le plan'],
  eclater: ['eclater', 'Éclater', 'Pincez une pièce pour la sortir · la même à deux mains : tout écarter', 'Gâchette sur une pièce pour la sortir · la même à deux manettes : tout écarter'],
  corps: ['corps', 'Corps', 'Pincez un corps pour le cacher', 'Gâchette sur un corps pour le cacher'],
  parametres: ['parametres', 'Paramètres', 'Touchez les curseurs du panneau', 'Gâchette sur les curseurs du panneau'],
  tirer: ['tirer', 'Tirer', 'Pincez une face plane, puis tirez-la ou poussez-la', 'Gâchette sur une face plane, puis tirez ou poussez'],
  esquisse: ['esquisse', 'Esquisser', 'Pincez sur une face plane et glissez : la forme se dessine', 'Gâchette sur une face plane et glissez : la forme se dessine'],
  percer: ['percer', 'Percer', 'Pincez sur une face : le trou se perce · écartez la main pour l’agrandir', 'Gâchette sur une face : le trou se perce · écartez la manette pour l’agrandir'],
  conge: ['conge', 'Congé', 'Pincez une arête et écartez la main : la cote grandit', 'Gâchette sur une arête et écartez la manette : la cote grandit'],
  arbre: ['arbre', 'Arbre', 'Touchez une étape du panneau pour l’ouvrir', 'Gâchette sur une étape du panneau pour l’ouvrir'],
};
const teteXR = new THREE.Vector3();
const avantXR = new THREE.Vector3(0, 0, -1); // où regarde la tête, à plat
const regardXR = new THREE.Vector3(0, 0, -1); // où elle regarde vraiment
const posBulle = new THREE.Vector3();
const ancreCarte = new THREE.Vector3();
const deuxChiffres = new Intl.NumberFormat('fr-FR', { maximumSignificantDigits: 2 });

/** L'échelle affichée, arrondie à deux chiffres (« 2,4:1 », « 1:12 ») : la bulle change moins souvent. */
function echelleCourte() {
  const e = vue.echelle * support.scale.x * 1000;
  return e >= 1 ? `${deuxChiffres.format(e)}:1` : `1:${deuxChiffres.format(1 / e)}`;
}

/** La découverte, pour qui met le casque la première fois : cinq gestes, un à la fois. */
const DECOUVERTE = [
  { fait: () => saisie.dejaPris, icone: 'prendre', texte: 'Pincez la pièce (pouce contre index) et bougez la main' },
  { fait: () => saisie.dejaDeuxMains, icone: 'echelle', texte: 'Prenez-la à deux mains : tournez-la, écartez pour l’agrandir' },
  { fait: () => paume.dejaOuvert, icone: 'prendre', texte: 'Ouvrez une main, paume vers vous : le menu apparaît à côté' },
  { fait: () => outilChoisi, icone: 'mesurer', texte: 'Dans le menu, touchez un outil du bout de l’index : Mesurer, Éclater…' },
  { fait: () => saisie.dejaPoing || !assemblage.demontable(), icone: 'poing', texte: 'Serrez le poing sur une pièce de l’assemblage : elle vient dans la main' },
];
const decouverte = { etape: 0 };
let outilChoisi = false;

/** L'étape de la découverte où en est le visiteur ; -1 quand elle est finie. */
function etapeDecouverte() {
  return DECOUVERTE.findIndex((e) => !e.fait());
}

// --- Le mode salon : la démo s'occupe des visiteurs toute seule ------------------------------------

/** Mode salon (pont lancé avec --salon, ou « ?salon ») : attente animée, remise à zéro entre deux visiteurs. */
let salon = parametres.has('salon');
/** L'écran du stand (« ?stand ») : cette page montre au public ce que fait le visiteur. */
const stand = parametres.has('stand');
let standsOuverts = 0;
let dernierGeste = performance.now();
let dernierMiroir = 0;
let poseDepuis = 0;
const AXE_Y = new THREE.Vector3(0, 1, 0);

/** Le visiteur a-t-il touché à quelque chose (y a-t-il quelque chose à remettre) ? */
function visiteEntamee() {
  return saisie.dejaPris || paume.dejaOuvert || outils.mode !== 'prendre' || eclatement.cible > 0 || corpsCaches.size > 0 || mesure.mesures.length > 0 || assemblage.deplaces > 0 || coupe.actif || ecran.visible || ecran.agent || visite.active || reel.mode !== null;
}

/**
 * Tout repart de zéro pour le visiteur suivant : la pièce devant soi, rassemblée, entière, sans
 * mesure ni coupe, les vitres fermées, la découverte au début. `conception` : demander aussi au
 * pont de défaire dans NØDE CAD ce que le visiteur a modifié (mode salon).
 */
function visiteurSuivant(conception = false) {
  saisie.toutLacher();
  outils.choisir('prendre');
  eclater(0, true);
  if (corpsCaches.size) {
    corpsCaches.clear();
    appliquerVisibilite();
  }
  mesure.effacer();
  if (coupe.actif) coupe.activer(false);
  tirer.annuler();
  if (ecran.agent) ecran.montrerAgent(false);
  if (ecran.visible) ecran.montrer(false);
  ouvrirOutils(false);
  paume.fermer();
  paume.dejaOuvert = false;
  saisie.dejaPris = false;
  saisie.dejaDeuxMains = false;
  outilChoisi = false;
  decouverte.etape = 0;
  annonce = null;
  for (const g of Object.values(gestes)) g.annuler();
  etabli.montrer(manettesLa);
  etabli.pose = false;
  saisie.dejaPoing = false;
  voix.eteindre();
  remettreAZero();
  if (renderer.xr.isPresenting && vue.boite) modele.scale.setScalar(vue.echelle * 0.3);
  dernierGeste = performance.now();
  doigts.son.ouvrir();
  if (conception) liaison?.envoyer({ type: 'salon', action: 'retour' });
}

// --- L'image : 90 fois par seconde si le casque suit, sinon 72 -------------------------------------

const cadence = { cible: null, t0: 0, images: 0, lentes: 0 };

/** Demande au casque la cadence la plus haute qui ne dépasse pas `hz`. Renvoie celle qui est visée. */
function viserCadence(session, hz) {
  const possibles = session.supportedFrameRates ? [...session.supportedFrameRates] : [];
  const cible = possibles.filter((f) => f <= hz + 0.5).sort((a, b) => b - a)[0];
  if (cible && session.updateTargetFrameRate && Math.abs((session.frameRate ?? 0) - cible) > 0.5) session.updateTargetFrameRate(cible).catch(() => {});
  return cible ?? session.frameRate ?? null;
}

/** Si le casque ne tient pas la cadence pendant six secondes, on redescend à 72 images par seconde. */
function surveillerCadence(maintenant) {
  const c = cadence;
  if (!c.cible) return;
  c.images++;
  if (maintenant - c.t0 < 3000) return;
  const moyenne = (maintenant - c.t0) / c.images;
  // Les images par seconde vraiment tenues sur les trois dernières secondes (pour le suivi depuis le Mac).
  c.mesure = Math.round(1000 / moyenne);
  c.t0 = maintenant;
  c.images = 0;
  c.lentes = moyenne > 1300 / c.cible ? c.lentes + 1 : 0;
  if (c.lentes >= 2 && c.cible > 72.5) {
    c.cible = viserCadence(renderer.xr.getSession(), 72);
    // Et les bords de la vue sont dessinés moins finement : on ne le voit presque pas.
    renderer.xr.setFoveation(1);
    c.lentes = 0;
  }
}

// --- L'écran du stand : cette page suit ce que fait le visiteur (page/stand.js) --------------------

const miroir = { recu: null, quand: 0, actif: false };
const mainsFantomes = stand ? new MainsFantomes(scene) : null;
const qMiroir = new THREE.Quaternion();
const vMiroir = new THREE.Vector3();

function direAuStand(texte) {
  const p = $('stand-etat');
  if (p && p.textContent !== texte) p.textContent = texte;
}

/** À chaque image sur l'écran du stand : la pièce fait ce qu'elle fait dans le casque. */
function appliquerMiroir(dt, maintenant) {
  const m = miroir.recu;
  if (!m || !m.xr || maintenant - miroir.quand > 2500) {
    if (miroir.actif) {
      // Le casque est parti : la pièce revient à sa place, entière.
      miroir.actif = false;
      mainsFantomes.cacher();
      eclatement.cible = 0;
      assemblage.rassembler();
      corpsCaches.clear();
      appliquerVisibilite();
      if (coupe.actif) coupe.activer(false);
      support.scale.setScalar(1);
      placerBureau();
    }
    direAuStand('En attente du casque…');
    // En attendant, la pièce tourne doucement.
    support.rotateOnWorldAxis(AXE_Y, dt * 0.25);
    return;
  }
  miroir.actif = true;
  const k = 1 - Math.exp(-dt * 14);
  support.quaternion.slerp(qMiroir.fromArray(m.q), k);
  support.scale.setScalar(support.scale.x + (THREE.MathUtils.clamp(m.s, 0.25, 3) - support.scale.x) * k);
  eclatement.cible = m.e;
  if (m.caches.length !== corpsCaches.size || m.caches.some((n) => !corpsCaches.has(n))) {
    corpsCaches.clear();
    for (const n of m.caches) corpsCaches.add(n);
    appliquerVisibilite();
  }
  // Les corps sortis à la main suivent ceux du casque ; les autres retournent à leur place.
  const sortis = new Set();
  for (const [nom, px, py, pz, qx, qy, qz, qw] of m.libres) {
    const e = corpsParNom.get(nom);
    if (!e) continue;
    sortis.add(e);
    e.libre = true;
    e.retour = null;
    e.maillage.position.lerp(vMiroir.set(px, py, pz), k);
    e.maillage.quaternion.slerp(qMiroir.set(qx, qy, qz, qw), k);
    rendu.decaler(e);
  }
  for (const e of corpsParNom.values()) {
    if (!e.libre || sortis.has(e)) continue;
    e.libre = false;
    assemblage.retourner(e, 0.3);
  }
  if (m.coupe) {
    const [axe, fraction, inverse] = m.coupe;
    if (!coupe.actif) coupe.activer(true);
    if (coupe.axe !== axe || coupe.libre) coupe.choisirAxe(axe);
    if (Math.abs(coupe.fraction - fraction) > 1e-3) coupe.positionner(fraction);
    if (coupe.inverse !== Boolean(inverse)) coupe.inverser();
  } else if (coupe.actif) coupe.activer(false);
  mainsFantomes.montrer(m.doigts, support);
  direAuStand(`Dans le casque : outil ${NOMS_OUTILS[m.mode] ?? m.mode} · échelle ${m.echelle}`);
}

/** Sur l'écran du stand, la pièce reste entière à l'image, même agrandie ou éclatée par le visiteur. */
function cadrerStand(dt) {
  const z = zonePiece();
  if (!z) return;
  const rayon = (z.boite.getSize(vMiroir).length() / 2) * modele.scale.x * support.scale.x;
  const distance = Math.max(0.25, rayon * 3.3);
  const vers = vMiroir.copy(camera.position).sub(controles.target);
  const actuelle = vers.length();
  if (actuelle < 1e-6) return;
  camera.position.copy(controles.target).addScaledVector(vers.divideScalar(actuelle), actuelle + (distance - actuelle) * (1 - Math.exp(-dt * 5)));
}

if (stand) {
  document.body.classList.add('stand');
  $('suivant').hidden = false;
  $('suivant').addEventListener('click', () => liaison?.envoyer({ type: 'salon', action: 'suivant' }));
}

function majBulle() {
  let aide = null;
  const t = saisie.tenue;
  if (!pontRelie) aide = { icone: 'alerte', titre: 'Pont injoignable', texte: 'Regardez le terminal du Mac', teinte: 'alerte' };
  else if (reel.attente) aide = { icone: 'table', titre: 'Où est votre table ?', texte: 'Posez le bout de l’index dessus, sans bouger, en le regardant' };
  else if (annonce && performance.now() < annonce.jusqua) aide = annonce.aide;
  else if (t?.mode === 'piece' && reel.apercu) aide = { icone: 'table', titre: 'Votre table', texte: 'Lâchez : la pièce se pose dessus' };
  else if (t?.mode === 'vitre' && modeMains) {
    // Une fenêtre tenue par sa barre : comment changer sa taille.
    aide =
      t.mains.length === 2
        ? { icone: 'ecran', titre: `Taille ${Math.round(t.objet.scale.x * 100)} %`, texte: 'Écartez ou rapprochez les mains · lâchez : la taille est gardée' }
        : { icone: 'ecran', titre: 'Fenêtre tenue', texte: 'Pincez de l’autre main et écartez : sa taille change' };
  }
  else if (saisie.elementTenu) {
    // Une pièce sortie de l'assemblage : comment la remettre.
    const prise = saisie.elementTenu;
    const lacher = prise.poing ? 'Ouvrez la main' : 'Lâchez';
    aide = { icone: prise.poing ? 'poing' : 'eclater', titre: prise.e.nom, texte: prise.pres ? `${lacher} : elle se remet à sa place` : prise.poing ? 'Ouvrez la main pour la poser · près de sa place, elle s’y remet' : 'Posez-la où vous voulez · près de sa place, elle s’y remet' };
  } else if (t?.mode === 'piece' && t.mains.length === 2 && outils.mode !== 'eclater' && !reel.echelleFixe()) {
    // Pendant qu'on agrandit à deux mains : l'échelle, et la taille réelle quand elle accroche.
    aide = t.aimant
      ? { icone: 'echelle', titre: 'Taille réelle 1:1', texte: 'La pièce est à sa vraie taille' }
      : { icone: 'echelle', titre: `Échelle ${echelleCourte()}`, texte: 'Près du 1:1, la taille réelle accroche' };
  } else if (reel.mode === 'comparer' && outils.mode === 'prendre') {
    aide = reel.verrou
      ? { icone: 'comparer', titre: 'Comparaison verrouillée', texte: 'Tournez autour, mesurez · panneau : Déverrouiller' }
      : { icone: 'comparer', titre: `Comparer · taille réelle${reel.fin ? ' · prise fine' : ''}`, texte: 'Amenez-la sur la pièce fabriquée · panneau : petits pas, puis Verrouiller' };
  } else if (reel.mode === 'sol' && outils.mode === 'prendre') {
    aide = { icone: 'sol', titre: 'À sa place · taille réelle', texte: reel.infos.murs || 'Pincez la machine et glissez : elle reste au sol' };
  } else if (modeMains && outils.mode === 'prendre' && !visite.active && etapeDecouverte() >= 0) {
    // La découverte : un geste à la fois, dans l'ordre (elle se tait dès qu'on travaille avec un outil).
    const k = etapeDecouverte();
    if (k > decouverte.etape) doigts.son.ouvrir();
    decouverte.etape = k;
    aide = { icone: DECOUVERTE[k].icone, titre: `Découverte · ${k + 1} sur ${DECOUVERTE.length}`, texte: DECOUVERTE[k].texte };
  } else if (outils.mode === 'tirer' && tirer.survol && !tirer.survol.face && !tirer.prise) {
    aide = { icone: 'tirer', titre: 'Face courbe', texte: 'Seules les faces planes se tirent d’ici' };
  } else if (outils.mode === 'esquisse' && gestes.esquisse.dessin && !gestes.esquisse.prise) {
    aide = { icone: 'esquisse', titre: 'Forme dessinée', texte: 'Pincez-la : tirez pour ajouter de la matière, poussez pour creuser' };
  } else if (AIDES[outils.mode]) {
    const [icone, titre, mains, manettes] = AIDES[outils.mode];
    aide = { icone, titre, texte: modeMains ? mains : manettes };
  }
  const cleAvant = bulle.cle;
  bulle.montrer(aide);
  if (!aide) return;
  if (visite.active) {
    // Dans la pièce, la bulle se pose devant soi, un peu bas, quand elle apparaît ou change ; puis
    // elle reste là : rien ne suit la tête. (Mains nues, elle s'efface après l'annonce de l'entrée.)
    if (bulle.cle !== cleAvant || bulle.sprite.position.distanceToSquared(teteXR) > 6) bulle.sprite.position.copy(teteXR).addScaledVector(avantXR, 0.85).setY(teteXR.y - 0.3);
    return;
  }
  // Juste au-dessus de la pièce, quelle que soit sa taille affichée.
  const rayon = vue.boite ? (vue.boite.getSize(posBulle).length() / 2) * modele.scale.x * support.scale.x : 0.15;
  bulle.sprite.position.copy(support.position);
  bulle.sprite.position.y += Math.min(rayon, 0.8) + 0.07;
}

// --- Boucle -----------------------------------------------------------------------------------------

let avant = performance.now();
let lueur = 0;
renderer.setAnimationLoop((_temps, frame) => {
  const maintenant = performance.now();
  const dt = Math.min(0.1, (maintenant - avant) / 1000);
  avant = maintenant;
  // La vraie salle : les surfaces que le casque a scannées (avant de placer quoi que ce soit dessus).
  if (frame && renderer.xr.isPresenting) salle.mettreAJour(frame, renderer.xr.getReferenceSpace());
  if (frame && aPlacer) {
    const pose = frame.getViewerPose(renderer.xr.getReferenceSpace());
    if (pose) {
      const { position: p, orientation: o } = pose.transform;
      placerDevant(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(o.x, o.y, o.z, o.w));
      aPlacer = false;
      // « Zéro » : la pièce qui a sa place sur une vraie table y retourne.
      if (reel.aReposer) reel.retournerAuDomicile();
      // À l'entrée : les vraies fenêtres de NØDE CAD (ruban, navigateur, historique) autour de la pièce.
      if (fenetresAOuvrir) {
        fenetresAOuvrir = false;
        if (!ecran.visible && etatPont?.source !== 'fichier' && etatPont?.fenetres !== false) {
          ecran.montrer(true, 'fenetres');
          majTextes();
        }
      }
    }
  }
  // Cadrage lissé : la pièce glisse vers sa nouvelle place quand elle change de taille.
  const k = 1 - Math.exp(-dt * 9);
  const s = modele.scale.x;
  if (Math.abs(s - vue.echelle) > 1e-12) modele.scale.setScalar(s * (vue.echelle / s) ** k);
  centre.position.lerp(vue.centre, k);
  if (Math.abs(eclatement.valeur - eclatement.cible) > 1e-4) {
    eclatement.valeur += (eclatement.cible - eclatement.valeur) * (1 - Math.exp(-dt * 6));
    appliquerEclatement();
  }
  assemblage.mettreAJour(dt);
  tirer.mettreAJour();
  for (const g of Object.values(gestes)) g.mettreAJour();
  animerEclats(maintenant);
  surligner();
  preparation.avancer(2);
  if (renderer.xr.isPresenting) {
    const cameraXR = renderer.xr.getCamera();
    const tete = cameraXR.getWorldPosition(teteXR);
    cameraXR.getWorldDirection(avantXR);
    regardXR.copy(avantXR);
    avantXR.y = 0;
    if (avantXR.lengthSq() < 1e-6) avantXR.set(0, 0, -1);
    avantXR.normalize();
    doigts.mettreAJour(dt);
    paume.mettreAJour(dt, tete);
    saisie.mettreAJour(dt);
    // La pièce dans la vraie pièce : elle reste sur sa table ou sur le sol, s'y pose quand on la lâche.
    if (visite.active || visite.enSaut) reel.cacher();
    else reel.mettreAJour(dt, tete, avantXR, regardXR, saisie.tenue?.mode === 'piece');
    salle.dessiner();
    etabli.mettreAJour(dt, tete, avantXR, !modeMains, saisie.survols.get('etabli') ?? null);
    // La carte de la visite flotte au-dessus du menu de la paume quand il est ouvert (au-dessus de
    // l'établi avec les manettes) ; sinon elle n'est pas là : rien ne suit la tête.
    const sousCarte = etabli.groupe.visible ? etabli.groupe : paume.visible ? paume.groupe : null;
    visite.mettreAJour(dt, tete, avantXR, sousCarte ? ancreCarte.copy(sousCarte.position).setY(sousCarte.position.y + (sousCarte === paume.groupe ? paume.hauteur / 2 + 0.09 : 0.17)) : null);
    panneau.animer();
    outils.animer();
    majBulle();
    voix.mettreAJour(dt, bulle.sprite.position, cameraXR);
    // La pièce brille un peu quand une main peut la prendre (et un rien pendant qu'on la tient).
    const voulue = saisie.tenue?.mode === 'piece' ? 0.04 : saisie.pieceVisee ? 0.12 : 0;
    if (lueur !== voulue) {
      lueur += (voulue - lueur) * Math.min(1, dt * 12);
      if (Math.abs(voulue - lueur) < 0.004) lueur = voulue;
      rendu.briller(lueur);
    }
    // Le corps visé (modes Corps et Éclater) : son nom, ses dimensions, son volume, sa masse.
    mesure.montrerCorps(saisie.corpsVise && !saisie.elementTenu ? (corpsParNom.get(saisie.corpsVise) ?? null) : null, saisie.pointCorps);
    if (outils.mode === 'eclater' && outils.etat.deplaces !== assemblage.deplaces) outils.montrer({ deplaces: assemblage.deplaces });
    if (visite.active) presentoir.cacher();
    else presentoir.mettreAJour(dt, tete, saisie.tenue?.mode === 'piece', reel.hauteurOmbre());
    // Le sol de l'atelier suit le vrai sol dès que le casque le donne (son zéro peut en être à 35 cm).
    if (salle.sol !== null && Math.abs(atelier.sol.position.y - salle.sol) > 0.005) atelier.sol.position.y = salle.sol;
    atelier.mettreAJour(dt, tete, presentoir);
    mainsDessinees.mettreAJour(doigts, atelier.cache);
    surveillerCadence(maintenant);
    if (saisie.actif || paume.visible) dernierGeste = maintenant;
    if (salon) {
      // Personne ne touche à rien : la pièce tourne doucement ; au bout d'un moment, tout repart de zéro.
      const repos = (maintenant - dernierGeste) / 1000;
      if (repos > 10 && !saisie.tenue && !visite.active) support.rotateOnWorldAxis(AXE_Y, dt * 0.14);
      if (repos > 75 && visiteEntamee()) visiteurSuivant(true);
    }
    // L'écran du stand suit : une douzaine de résumés par seconde, seulement s'il y en a un d'ouvert.
    if (standsOuverts && maintenant - dernierMiroir > 80) {
      dernierMiroir = maintenant;
      const resume = lireMiroir({
        support,
        camera: cameraXR,
        corps: corpsParNom.values(),
        mode: outils.mode,
        mains: modeMains,
        eclat: eclatement.valeur,
        caches: corpsCaches,
        coupe,
        doigts,
      });
      resume.s = Math.round((tailleAffichee() / TAILLE_AJUSTEE) * 1000) / 1000;
      resume.echelle = echelleTexte();
      liaison?.envoyer(resume);
    }
    // Pièce hors de la vue : une flèche montre où tourner la tête.
    fleche.mettreAJour(dt, cameraXR, vue.boite && !saisie.tenue && !visite.active ? support.position : null);
  } else {
    if (stand) {
      appliquerMiroir(dt, maintenant);
      presentoir.mettreAJour(dt, camera.position, false);
      cadrerStand(dt);
    }
    controles.update(dt);
  }
  coupe.mettreAJour();
  mesure.mettreAJour();
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Le texte du pupitre suit l'échelle choisie à la main (deux mains, joystick).
let echelleNotee = 1;
setInterval(() => {
  if (Math.abs(support.scale.x - echelleNotee) > 1e-3) {
    echelleNotee = support.scale.x;
    majTextes();
  }
}, 300);

// --- Liaison avec le pont ------------------------------------------------------------------------------

liaison = relier({
  surPiece: appliquerPiece,
  surImage: ({ entete, octets }) => void ecran.recevoirImage(entete, octets),
  surEtat: (e) => {
    if (e.type === 'disposition') ecran.recevoirDisposition(e);
    else if (e.type === 'mesure-resultat') mesure.recevoirResultat(e);
    else if (e.type === 'voix') {
      voix.recevoir(e);
      return;
    } else if (e.type === 'miroir') {
      miroir.recu = e;
      miroir.quand = performance.now();
      return;
    } else if (e.type === 'stands') {
      standsOuverts = e.n;
      return;
    } else if (e.type === 'salon-action') {
      // Le bouton « Visiteur suivant » de l'écran du stand.
      if (e.action === 'suivant' && renderer.xr.isPresenting) visiteurSuivant(false);
      return;
    } else if (e.type === 'action-resultat') {
      if (e.action === 'tirer') tirer.recevoirResultat(e);
      else if (e.action === 'agent') ecran.recevoirAgent(e);
      else if (e.action === 'fiche') recevoirFiche(e);
      else if (GESTE_DE[e.action] || e.action === 'arbre' || e.action === 'regler') {
        // Un geste fait à la main (congé, perçage, esquisse), un réglage, ou une action sur l'arbre.
        gestes[GESTE_DE[e.action]]?.recevoirResultat(e);
        recevoirFiche(e);
        if (e.ok) {
          doigts.son.pop();
          const icone = e.action === 'arbre' ? 'arbre' : e.action === 'regler' ? (OUTIL_DE_FICHE[e.fiche?.sorte] ?? 'parametres') : GESTE_DE[e.action];
          annoncer({ icone, titre: e.action === 'regler' ? 'Réglé dans NØDE CAD' : 'Fait dans NØDE CAD', texte: `${e.texte ?? ''} · pour défaire : Annuler` }, 3500);
        } else annoncer({ icone: 'alerte', titre: 'NØDE CAD refuse', texte: e.erreur ?? 'demande refusée', teinte: 'alerte' }, 6000);
      } else if (e.ok) annoncer({ icone: 'annuler', titre: e.action === 'retablir' ? 'Rétabli' : 'Annulé', texte: e.texte || 'La dernière modification' }, 2500);
      else annoncer({ icone: 'alerte', titre: e.action === 'retablir' ? 'Rien à rétablir' : 'Rien à annuler', texte: e.erreur ?? '', teinte: 'alerte' }, 3500);
    }
    else if (e.type === 'parametre-resultat') {
      const message = e.ok === false ? `NØDE CAD refuse : ${e.erreur}` : null;
      outils.montrer({ message });
      if (message) setTimeout(() => outils.etat.message === message && outils.montrer({ message: null }), 8000);
    } else if (e.type === 'ecran-etat') {
      etatEcran = e.message;
      // Les fenêtres de NØDE CAD sont figées ou ralenties (Mac verrouillé, fenêtre cachée) : on le dit en grand.
      if (/figées|ralenti/.test(e.message ?? '') && (ecran.visible || ecran.agent)) {
        annoncer({ icone: 'alerte', titre: 'Fenêtres de NØDE CAD', texte: e.message, teinte: 'alerte' }, 9000);
      }
      // Le message s'efface tout seul après quelques secondes.
      setTimeout(() => {
        if (etatEcran === e.message) etatEcran = null;
        majTextes();
      }, 6000);
    } else {
      etatPont = e;
      if (e.salon === true) salon = true;
    }
    majTextes();
  },
  surLiaison: (ouverte) => {
    pontRelie = ouverte;
    voix.surLiaison(ouverte);
    if (ouverte && stand) liaison?.envoyer({ type: 'stand' });
    if (ouverte && renderer.xr.isPresenting) liaison?.envoyer({ type: 'seance', active: true });
    majTextes();
  },
});

placerBureau();
// Le programme a démarré : l'affichage de chargement d'index.html laisse la place à l'état réel.
window.__pageDemarree = true;
majTextes();
await preparerXR();

// Pour les essais (console, émulateur) : l'état de la page.
window.vr = {
  THREE,
  scene,
  support,
  modele,
  centre,
  panneau,
  saisie,
  ecran,
  outils,
  mesure,
  coupe,
  doigts,
  paume,
  bulle,
  fleche,
  rendu,
  assemblage,
  tirer,
  gestes,
  etabli,
  visite,
  atelier,
  mainsDessinees,
  changerDecor,
  voix,
  executerOrdre,
  choisirOutil,
  basculerVisite,
  salle,
  reel,
  reelTable,
  reelMode,
  clavierMeta,
  presentoir,
  visiteurSuivant,
  miroir,
  eclatement,
  corpsParNom,
  renderer,
  vue,
  etat: () => ({
    piece: piece && { nom: piece.nom, revision: piece.revision, corps: piece.corps.length },
    recueA,
    affiches: corpsAffiches.size,
    enXR: renderer.xr.isPresenting,
    mode: vue.mode,
    support: { position: support.position.toArray(), echelle: support.scale.x },
    tailleAfficheeM: tailleAffichee(),
    // La cadence visée par le casque, et les images par seconde vraiment tenues.
    cadence: { visee: cadence.cible, tenue: cadence.mesure ?? null },
  }),
};
