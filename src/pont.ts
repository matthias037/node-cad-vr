// Pont VR de NØDE CAD.
//
// Sur le Mac : il suit la pièce ouverte dans NØDE CAD (canal de contrôle, en lecture seule),
// l'exporte en maillage (OBJ) à chaque changement et l'envoie au casque par WebSocket.
// Il sert aussi la page en réalité mixte (dossier page/) que le navigateur du Quest ouvre.
//
//   node src/pont.ts                      suit NØDE CAD (trouvé seul)
//   node src/pont.ts --fichier piece.obj  montre un fichier OBJ (et le suit s'il change)
//   node src/pont.ts --aide               toutes les options

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import zlib from 'node:zlib';
import { WebSocketServer, type WebSocket } from 'ws';
import { adressesReseau, certificatLocal } from './certificat.ts';
import { Ecran, type Disposition, type ImageEcran } from './ecran.ts';
import { CanalNodeCad, ErreurNodeCad, type EtatConception } from './nodecad.ts';
import { allegerCorps, lireMtl, lireObjFichier, repartirBudget, simplifierCorps, type CorpsMaillage } from './obj.ts';
import { avecCles, encoderImage, encoderPiece, type CorpsCle, type InfoPiece, type Parametre } from './paquet.ts';
import { direAvertissement, estPoint, ficheDepuisDefinition, lireArbre, lireFonction, nombreExpression } from './fonctions.ts';
import { Voix } from './voix.ts';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const AIDE = `Pont VR de NØDE CAD : la pièce ouverte dans NØDE CAD, en réalité mixte dans le Meta Quest.

  node src/pont.ts [options]

NØDE CAD (par défaut : la dernière appli ouverte, trouvée seule)
  --port-nodecad N        port du canal de contrôle de NØDE CAD (27878 d'habitude)
  --dossier-controle DIR  dossier des jetons (SOLIDCRAFT_CONTROL_DIR de l'appli)
  --qualite Q             finesse du maillage : standard (défaut), fine, finest
  --triangles-max N       au-delà, les corps maillés trop finement sont simplifiés pour le casque
                          (défaut 600000 ; 0 : tout part tel quel)
  (jeton : variable SOLIDCRAFT_CONTROL_TOKEN, sinon le fichier <port>.token de NØDE CAD)

Sans NØDE CAD
  --fichier piece.obj     montre ce fichier OBJ (et sa .mtl), et le suit s'il change

Page pour le casque
  --port-page N           port de la page sur ce Mac (défaut 8686) : http://localhost:N
  --reseau                ouvre aussi la page sur le réseau en HTTPS (certificat local),
                          pour un casque sans câble ; l'adresse porte un code secret
  --port-reseau N         port HTTPS du mode réseau (défaut 8687)
  --nouveau-code          tire un nouveau code secret (sinon le même d'un lancement à l'autre)

Écran de NØDE CAD dans le casque (la fenêtre de l'appli, qu'on pilote avec le rayon)
  --ecran-echelle E       finesse de l'image : 1.25 par défaut (1 = taille de la fenêtre en points)
  --ecran-ips N           images entières par seconde au plus (défaut 15) ; les petits
                          changements (un bouton, un champ) passent deux fois plus vite
  --ecran-qualite Q       qualité JPEG de 0.3 à 1 (défaut 0.75)
  --sans-ecran            ni écran ni clics : le casque ne fait que regarder la pièce

Salon
  --salon                 mode salon : dans le casque, la pièce tourne quand personne n'y touche,
                          et tout repart de zéro pour le visiteur suivant (casque posé puis
                          remis, long repos, ou bouton « Visiteur suivant » de l'écran du stand) ;
                          ce que le visiteur a modifié dans NØDE CAD est alors défait
  (écran du stand : ouvrir http://localhost:8686/?stand sur un écran pour le public)

Voix (dire « mesure », « éclate », « annule » dans le casque : reconnu sur ce Mac, sans rien de payant)
  --sans-voix             le pont n'écoute pas le micro du casque

Outils dans le casque (mesure, coupe, vue éclatée, corps, paramètres, tirer, assistant)
  --lecture-seule         le casque ne change rien dans NØDE CAD : ni écran, ni clics, ni
                          paramètres, ni face tirée, ni annulation, ni message à l'assistant
                          (la mesure exacte reste permise : elle ne fait que lire)
`;

function lireOptions() {
  try {
    return parseArgs({
      options: {
        'port-nodecad': { type: 'string' },
        'dossier-controle': { type: 'string' },
        jeton: { type: 'string' },
        qualite: { type: 'string', default: 'standard' },
        'triangles-max': { type: 'string' },
        fichier: { type: 'string' },
        'port-page': { type: 'string', default: '8686' },
        reseau: { type: 'boolean', default: false },
        'port-reseau': { type: 'string', default: '8687' },
        'nouveau-code': { type: 'boolean', default: false },
        'ecran-echelle': { type: 'string', default: '1.25' },
        'ecran-ips': { type: 'string', default: '15' },
        'ecran-qualite': { type: 'string', default: '0.75' },
        'sans-ecran': { type: 'boolean', default: false },
        'lecture-seule': { type: 'boolean', default: false },
        salon: { type: 'boolean', default: false },
        'sans-voix': { type: 'boolean', default: false },
        aide: { type: 'boolean', short: 'h', default: false },
      },
    }).values;
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${AIDE}`);
    process.exit(2);
  }
}
const options = lireOptions();
if (options.aide) {
  console.log(AIDE);
  process.exit(0);
}

function entier(nom: string, texte: string | undefined): number | undefined {
  if (texte === undefined) return undefined;
  const n = Number(texte);
  if (!Number.isInteger(n) || n <= 0 || n > 65535) {
    console.error(`--${nom} : « ${texte} » n'est pas un port valable`);
    process.exit(2);
  }
  return n;
}
const portPage = entier('port-page', options['port-page']) ?? 8686;
const portReseau = entier('port-reseau', options['port-reseau']) ?? 8687;
const portNodeCad = entier('port-nodecad', options['port-nodecad']);
const qualite = options.qualite ?? 'standard';
/** Au-delà, les corps maillés trop finement sont simplifiés pour le casque (0 : pas de limite). */
const trianglesMax = (() => {
  const texte = options['triangles-max'];
  // 600 000 : le double de ce que le Quest 3S a tenu à 90 images par seconde (moteur de 306 000
  // triangles, 12/11/2026). À remonter quand une mesure sur le casque le permet.
  if (texte === undefined) return 600_000;
  const n = Number(texte);
  if (!Number.isInteger(n) || n < 0) {
    console.error(`--triangles-max : « ${texte} » n'est pas un nombre de triangles`);
    process.exit(2);
  }
  return n;
})();
function decimal(nom: string, texte: string | undefined, min: number, max: number, defaut: number): number {
  const n = Number(texte ?? defaut);
  if (!Number.isFinite(n) || n < min || n > max) {
    console.error(`--${nom} : entre ${min} et ${max} (pas « ${texte} »)`);
    process.exit(2);
  }
  return n;
}
const ecranEchelle = decimal('ecran-echelle', options['ecran-echelle'], 0.5, 3, 1.25);
const ecranIps = Math.round(decimal('ecran-ips', options['ecran-ips'], 1, 60, 15));
const ecranQualite = decimal('ecran-qualite', options['ecran-qualite'], 0.3, 1, 0.75);
if (!['standard', 'fine', 'finest'].includes(qualite)) {
  console.error(`--qualite : standard, fine ou finest (pas « ${qualite} »)`);
  process.exit(2);
}

const heure = () => new Date().toLocaleTimeString('fr-FR');
const journal = (texte: string) => console.log(`[${heure()}] ${texte}`);
const nombre = (n: number) => n.toLocaleString('fr-FR');
const ko = (octets: number) => `${nombre(Math.round(octets / 1024))} ko`;

// ---------------------------------------------------------------------------------------------
// La pièce et les casques reliés

interface Piece {
  info: InfoPiece;
  corps: CorpsCle[];
}

interface Casque {
  ws: WebSocket;
  adresse: string;
  /** Clés des corps de la dernière pièce envoyée : le casque les a déjà. */
  connus: Set<string>;
  envoiEnCours: boolean;
  enRetard: boolean;
  /** Le casque montre l'écran de NØDE CAD : il reçoit ses images et peut cliquer dedans. */
  veutEcran: boolean;
  /** Une séance de réalité mixte est en cours dans ce casque. */
  enSeance: boolean;
  imageEnCours: boolean;
  /** Cette page est un écran du stand : elle reçoit ce que fait le visiteur dans le casque. */
  stand: boolean;
  /** Les images de l'écran à lui envoyer, dans l'ordre (une entière, puis des morceaux). */
  fileImages: ImageEcran[];
  /** Il a pris du retard : il ne reçoit plus rien jusqu'à la prochaine image entière. */
  attendEntiere: boolean;
}

/** Une fonction de l'historique de NØDE CAD (document.inspect). */
interface Fonction {
  id?: number;
  name?: string;
  suppressed?: boolean;
  rolled_back?: boolean;
  error?: string | null;
}

/** Le nom français des cotes d'une fonction (timeline.inspect les donne en anglais). */
const LIBELLES_COTES: Record<string, string> = {
  Radius: 'Rayon',
  Diameter: 'Diamètre',
  Height: 'Hauteur',
  Length: 'Longueur',
  Width: 'Largeur',
  Depth: 'Profondeur',
  Distance: 'Distance',
  Angle: 'Angle',
  Thickness: 'Épaisseur',
  Offset: 'Décalage',
  Count: 'Nombre',
  Spacing: 'Pas',
  Taper: 'Dépouille',
  Size: 'Taille',
};

interface Etat {
  type: 'etat';
  source: 'nodecad' | 'fichier';
  /** « relie », « recherche » ou « erreur ». */
  liaison: string;
  message: string;
  /** Mode salon (--salon) : les pages s'occupent des visiteurs toutes seules. */
  salon: boolean;
  /** Le casque peut-il montrer les fenêtres de NØDE CAD ? (pas en mode fichier, ni --sans-ecran, ni --lecture-seule) */
  fenetres: boolean;
}

let piece: Piece | null = null;
let etat: Etat = {
  type: 'etat',
  source: options.fichier ? 'fichier' : 'nodecad',
  liaison: 'recherche',
  message: 'Recherche de NØDE CAD…',
  salon: options.salon === true,
  fenetres: !options.fichier && !options['sans-ecran'] && options['lecture-seule'] !== true,
};
if (options.fichier) etat.message = 'Lecture du fichier…';
const casques = new Set<Casque>();
/** L'écran de NØDE CAD (absent en mode fichier, avec --sans-ecran ou --lecture-seule). */
let ecran: Ecran | null = null;
/** La liaison avec NØDE CAD (absente en mode fichier). */
let canalNodeCad: CanalNodeCad | null = null;
const lectureSeule = options['lecture-seule'] === true;
/** Les ordres dits à voix haute dans le casque, reconnus sur ce Mac (src/voix.ts). */
const voix = new Voix({ racine: RACINE, journal, coupee: options['sans-voix'] === true });

/** Les changements de paramètres demandés par les casques, envoyés ensemble, un lot à la fois. */
const changementsEnAttente = new Map<string, string>();
let changementEnCours = false;

async function envoyerChangements(): Promise<void> {
  const canal = canalNodeCad;
  if (changementEnCours || changementsEnAttente.size === 0 || !canal?.relie) return;
  changementEnCours = true;
  const changes = Object.fromEntries(changementsEnAttente);
  changementsEnAttente.clear();
  try {
    const avant = await profondeurAnnulation(canal);
    // Par engine.script, comme l'export : ni recadrage de la vue, ni autre effet de l'appli.
    await canal.requete('engine.script', { commands: [{ command: 'parameters.change', params: { changes } }] }, 120_000);
    noterModification(1);
    journal(`Paramètres changés depuis le casque : ${Object.entries(changes).map(([k, v]) => `${k} = ${v}`).join(', ')}`);
    // Un curseur qu'on fait glisser envoie plusieurs réglages à la suite : pour « Annuler », c'est
    // un seul geste (tant que les réglages se suivent à moins de trois secondes).
    const etapes = (await profondeurAnnulation(canal)) - avant;
    if (etapes > 0) {
      const g = gestes[gestes.length - 1];
      const maintenant = Date.now();
      if (g?.noms && g.apres === avant && maintenant - dernierReglage < 3000) {
        g.apres += etapes;
        g.etapes += etapes;
        for (const nom of Object.keys(changes)) g.noms.add(nom);
        g.texte = `Réglage de ${[...g.noms].join(', ')}`;
      } else gestes.push({ apres: avant + etapes, etapes, texte: `Réglage de ${Object.keys(changes).join(', ')}`, noms: new Set(Object.keys(changes)) });
      dernierReglage = maintenant;
      defaits.length = 0;
    }
  } catch (e) {
    const message = (e as Error).message;
    journal(`Paramètres refusés par NØDE CAD : ${message}`);
    const texte = JSON.stringify({ type: 'parametre-resultat', ok: false, erreur: message.slice(0, 300) });
    for (const c of casques) c.ws.send(texte);
  } finally {
    changementEnCours = false;
    if (changementsEnAttente.size) void envoyerChangements();
  }
}

/** Le casque règle un paramètre (curseur) : seulement un paramètre pilotable de la pièce affichée. */
function changerParametre(c: Casque, m: Record<string, unknown>): void {
  if (lectureSeule || !canalNodeCad) {
    c.ws.send(JSON.stringify({ type: 'parametre-resultat', ok: false, erreur: 'changements interdits (lecture seule ou sans NØDE CAD)' }));
    return;
  }
  const p = piece?.info.parametres?.find((x) => x.nom === m.nom);
  const v = m.valeur;
  if (!p || typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e7) return;
  changementsEnAttente.set(p.nom, p.unite ? `${nombreExpression(v)} ${p.unite}` : nombreExpression(v));
  void envoyerChangements();
}

/** Le casque tire ou pousse une face (outil Tirer) : solid.press_pull, annulable dans NØDE CAD. */
async function tirer(c: Casque, m: Record<string, unknown>): Promise<void> {
  const id = typeof m.id === 'number' ? m.id : 0;
  const repondre = (contenu: object) => c.ws.send(JSON.stringify({ type: 'action-resultat', id, action: 'tirer', ...contenu }));
  const canal = canalNodeCad;
  if (lectureSeule || !canal?.relie) return repondre({ ok: false, erreur: 'changements interdits (lecture seule ou sans NØDE CAD)' });
  const d = m.distance;
  if (!estPoint(m.point) || typeof d !== 'number' || !Number.isFinite(d) || Math.abs(d) < 0.01 || Math.abs(d) > 1e5) {
    return repondre({ ok: false, erreur: 'demande illisible' });
  }
  try {
    // Par engine.script, comme les paramètres : la vue de NØDE CAD ne bouge pas.
    await canal.requete('engine.script', { commands: [{ command: 'solid.press_pull', params: { face: m.point, distance: `${nombreExpression(d)} mm` } }] }, 120_000);
    noterModification(1);
    journal(`Face tirée depuis le casque : ${d > 0 ? '+' : ''}${nombreExpression(d)} mm`);
    repondre({ ok: true });
  } catch (e) {
    const message = (e as Error).message;
    journal(`Tirer refusé par NØDE CAD : ${message}`);
    repondre({ ok: false, erreur: message.slice(0, 300) });
  }
}

/** Le casque annule ou rétablit la dernière étape de NØDE CAD. */
async function histoire(c: Casque, m: Record<string, unknown>): Promise<void> {
  const id = typeof m.id === 'number' ? m.id : 0;
  const retablir = m.action === 'retablir';
  const repondre = (contenu: object) => c.ws.send(JSON.stringify({ type: 'action-resultat', id, action: retablir ? 'retablir' : 'annuler', ...contenu }));
  const canal = canalNodeCad;
  if (lectureSeule || !canal?.relie) return repondre({ ok: false, erreur: 'changements interdits (lecture seule ou sans NØDE CAD)' });
  try {
    // Un geste du casque peut avoir pris plusieurs étapes dans NØDE CAD (esquisse, dessin,
    // extrusion) : « Annuler » les défait ensemble, « Rétablir » les refait ensemble.
    const p = await profondeurAnnulation(canal);
    let n = 1;
    let texte = '';
    if (retablir) {
      while (defaits.length && defaits[defaits.length - 1].avant !== p) defaits.pop();
      const g = defaits.pop();
      if (g) {
        n = g.etapes;
        texte = g.texte;
        gestes.push({ apres: p + n, etapes: n, texte });
      }
    } else {
      while (gestes.length && gestes[gestes.length - 1].apres > p) gestes.pop();
      const g = gestes[gestes.length - 1];
      if (g && g.apres === p) {
        gestes.pop();
        n = g.etapes;
        texte = g.texte;
        defaits.push({ avant: p - n, etapes: n, texte });
      }
    }
    let quoi = '';
    for (let k = 0; k < n; k++) {
      const r = await canal.requete<{ undone?: string; redone?: string }>('engine.execute', { command: retablir ? 'edit.redo' : 'edit.undo', params: {} }, 120_000);
      quoi = r?.undone ?? r?.redone ?? quoi;
    }
    noterModification(retablir ? n : -n);
    journal(`${retablir ? 'Rétabli' : 'Annulé'} depuis le casque : ${texte || quoi || 'une étape'}`);
    repondre({ ok: true, texte: texte || quoi });
  } catch (e) {
    repondre({ ok: false, erreur: (e as Error).message.slice(0, 300) });
  }
}

/** Combien d'étapes NØDE CAD peut annuler en ce moment. */
async function profondeurAnnulation(canal: CanalNodeCad): Promise<number> {
  const r = await canal.requete<{ undo?: number }>('document.inspect', {});
  return r.undo ?? 0;
}

/**
 * Les gestes du casque qui ont pris plusieurs étapes d'annulation : où en était l'annulation
 * juste après, et combien d'étapes. « Annuler » dans le casque défait le geste entier.
 */
const gestes: { apres: number; etapes: number; texte: string; noms?: Set<string> }[] = [];
/** L'heure du dernier réglage de paramètres parti chez NØDE CAD (ms). */
let dernierReglage = 0;
const defaits: { avant: number; etapes: number; texte: string }[] = [];
/** Les fonctions partent vers NØDE CAD une à la fois, dans l'ordre des gestes. */
let fileFonctions: Promise<void> = Promise.resolve();

/**
 * Le casque lance une fonction de NØDE CAD à la main : congé, chanfrein, esquisse extrudée,
 * perçage, ou une action sur l'arbre de construction (src/fonctions.ts).
 */
function fonction(c: Casque, m: Record<string, unknown>): void {
  const id = typeof m.id === 'number' ? m.id : 0;
  const action = typeof m.action === 'string' ? m.action.slice(0, 20) : '';
  const repondre = (contenu: object) => {
    if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify({ type: 'action-resultat', id, action, ...contenu }));
  };
  const canal = canalNodeCad;
  if (lectureSeule || !canal?.relie) return repondre({ ok: false, erreur: 'changements interdits (lecture seule ou sans NØDE CAD)' });
  const arbre = piece?.info.arbre?.etapes ?? [];
  // La fiche d'une étape qui existe (ouverte dans l'Arbre du casque) : on la lit, rien ne change.
  if (action === 'fiche') {
    const etape = arbre.find((e) => e.id === m.fonction);
    if (!etape) return repondre({ ok: false, erreur: 'étape inconnue' });
    canal
      .requete<{ definition?: unknown }>('engine.script', { commands: [{ command: 'timeline.inspect', params: { feature: etape.id } }] }, 30_000)
      .then((r) => {
        const lu = (Array.isArray(r) ? r[0] : r) as { definition?: unknown } | undefined;
        const fiche = ficheDepuisDefinition(etape.type, lu?.definition);
        if (typeof fiche === 'string') repondre({ ok: false, erreur: fiche });
        else repondre({ ok: true, fiche: { ...fiche, id: etape.id, nom: etape.nom } });
      })
      .catch((e: Error) => repondre({ ok: false, erreur: e.message.slice(0, 300) }));
    return;
  }
  const demande = lireFonction(m, {
    corps: new Set(piece?.corps.map((k) => k.nom)),
    fonctions: new Set(piece?.info.arbre?.etapes.map((e) => e.id)),
  });
  if (typeof demande === 'string') return repondre({ ok: false, erreur: demande });
  fileFonctions = fileFonctions.then(async () => {
    let avant: number | null = null;
    /** Défait ce que la demande a laissé derrière elle (un lot refusé au milieu garde ses premières étapes). */
    const defaire = async () => {
      if (avant === null) return;
      const reste = (await profondeurAnnulation(canal)) - avant;
      for (let k = 0; k < Math.min(reste, 12); k++) await canal.requete('engine.execute', { command: 'edit.undo', params: {} }, 120_000);
    };
    try {
      avant = await profondeurAnnulation(canal);
      // Par engine.script, comme les paramètres : la vue de NØDE CAD ne bouge pas.
      // Sur une grande maquette, refaire une étape peut passer la minute : on attend la fin.
      const r = await canal.requeteLongue<unknown[]>('engine.script', { commands: demande.commandes }, 600_000);
      const dernier = (Array.isArray(r) ? r[r.length - 1] : null) as { warning?: string | null; feature?: unknown; name?: unknown } | null;
      if (typeof dernier?.warning === 'string' && dernier.warning) {
        // NØDE CAD a fait l'étape mais prévient qu'elle ne change rien : on ne la garde pas.
        await defaire();
        journal(`${demande.texte} : sans effet (${dernier.warning.slice(0, 120)})`);
        return repondre({ ok: false, erreur: direAvertissement(dernier.warning) });
      }
      const apres = await profondeurAnnulation(canal);
      const etapes = Math.max(0, apres - avant);
      if (etapes > 0) {
        gestes.push({ apres, etapes, texte: demande.texte });
        if (gestes.length > 200) gestes.shift();
        defaits.length = 0;
        noterModification(etapes);
      }
      journal(`Depuis le casque : ${demande.texte}`);
      // La fiche de la fonction faite ou réglée : le casque en montre les réglages, et peut les changer.
      let fiche = demande.fiche;
      if (fiche) {
        const id = fiche.id ?? (typeof dernier?.feature === 'number' ? dernier.feature : undefined);
        const nom = typeof dernier?.name === 'string' ? dernier.name : arbre.find((e) => e.id === id)?.nom;
        fiche = id === undefined ? undefined : { ...fiche, id, nom: nom ?? `Étape ${id}` };
      }
      repondre({ ok: true, texte: demande.texte, fiche });
    } catch (e) {
      const message = (e as Error).message;
      journal(`${demande.texte} : refusé par NØDE CAD (${message.slice(0, 200)})`);
      await defaire().catch(() => {});
      repondre({ ok: false, erreur: message.replace(/^step \d+ \([^)]*\): /, '').slice(0, 300) });
    }
  });
}

/**
 * Ce que le casque a modifié dans NØDE CAD (curseurs, faces tirées), pour le défaire entre deux
 * visiteurs en mode salon : le nombre d'étapes, et la profondeur de l'annulation juste après la
 * dernière (si elle a bougé depuis, quelqu'un d'autre a travaillé : on ne défait rien).
 */
const suiviCasque = { modifs: 0, profondeur: null as number | null, aNoter: false };

function noterModification(n: number): void {
  suiviCasque.modifs = Math.max(0, suiviCasque.modifs + n);
  suiviCasque.aNoter = true;
}

/** Mode salon : défait dans NØDE CAD ce que le dernier visiteur a modifié depuis le casque. */
async function remettreConception(): Promise<void> {
  const canal = canalNodeCad;
  const n = Math.min(suiviCasque.modifs, 80);
  if (options.salon !== true || lectureSeule || !canal?.relie || n === 0) return;
  suiviCasque.modifs = 0;
  try {
    const actuel = await canal.requete<{ undo?: number }>('document.inspect', {});
    if (suiviCasque.profondeur === null || actuel.undo !== suiviCasque.profondeur) {
      journal('Salon : la conception a changé ailleurs depuis le casque, rien n’est défait');
      return;
    }
    for (let k = 0; k < n; k++) await canal.requete('engine.execute', { command: 'edit.undo', params: {} }, 120_000);
    journal(`Salon : ${n} modification${n > 1 ? 's' : ''} du visiteur défaite${n > 1 ? 's' : ''} dans NØDE CAD`);
  } catch (e) {
    journal(`Salon : impossible de défaire les modifications du visiteur (${(e as Error).message})`);
  } finally {
    suiviCasque.profondeur = null;
  }
}

/** Dit à toutes les pages combien d'écrans du stand sont ouverts (elles n'envoient leur résumé que s'il y en a). */
function annoncerStands(): void {
  const texte = JSON.stringify({ type: 'stands', n: [...casques].filter((c) => c.stand).length });
  for (const c of casques) if (c.ws.readyState === c.ws.OPEN) c.ws.send(texte);
}

/** Le casque parle à l'assistant de NØDE CAD : ouvrir son panneau, ou lui envoyer un message. */
async function agent(c: Casque, m: Record<string, unknown>): Promise<void> {
  const repondre = (contenu: object) => c.ws.send(JSON.stringify({ type: 'action-resultat', id: typeof m.id === 'number' ? m.id : 0, action: 'agent', ...contenu }));
  if (!ecran || !canalNodeCad?.relie) return repondre({ ok: false, erreur: 'assistant indisponible (mode fichier, --sans-ecran ou --lecture-seule)' });
  try {
    if (m.action === 'envoyer') {
      const texte = typeof m.texte === 'string' ? m.texte.replace(/\s+/g, ' ').trim() : '';
      if (!texte || texte.length > 4000) return repondre({ ok: false, erreur: 'message vide ou trop long' });
      await ecran.envoyerAgent(texte);
      journal(`Message à l'assistant depuis le casque (${texte.length} signes)`);
      repondre({ ok: true, envoye: true });
    } else {
      const ouvert = await ecran.ouvrirAgent();
      repondre(ouvert ? { ok: true } : { ok: false, erreur: 'panneau de l’assistant introuvable dans NØDE CAD' });
    }
  } catch (e) {
    repondre({ ok: false, erreur: (e as Error).message.slice(0, 300) });
  }
}

interface Selection {
  type: 'face' | 'edge';
  body: string;
  point: [number, number, number];
}

/** Mesure exacte par NØDE CAD d'une ou deux sélections (face ou arête) visées dans le casque. */
async function mesurer(c: Casque, m: Record<string, unknown>): Promise<void> {
  const id = typeof m.id === 'number' ? m.id : 0;
  const repondre = (contenu: object) => c.ws.send(JSON.stringify({ type: 'mesure-resultat', id, ...contenu }));
  const canal = canalNodeCad;
  if (!canal?.relie) return repondre({ erreur: 'mesure exacte indisponible sans NØDE CAD' });
  const noms = new Set(piece?.corps.map((k) => k.nom));
  // Un corps entier : son volume, son aire, sa masse.
  if (typeof m.corps === 'string') {
    if (!noms.has(m.corps)) return repondre({ erreur: 'corps inconnu' });
    try {
      const r = await canal.requete<unknown[]>('engine.script', { commands: [{ command: 'inspect.measure', params: { bodies: [m.corps] } }] }, 30_000);
      repondre({ resultat: Array.isArray(r) ? r[0] : r });
    } catch (e) {
      repondre({ erreur: (e as Error).message.slice(0, 300) });
    }
    return;
  }
  const brutes = Array.isArray(m.items) ? m.items : [];
  const items = brutes.filter((it): it is Selection => {
    const s = it as Selection;
    return (
      (s?.type === 'face' || s?.type === 'edge') &&
      typeof s.body === 'string' &&
      noms.has(s.body) &&
      Array.isArray(s.point) &&
      s.point.length === 3 &&
      s.point.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7)
    );
  });
  if (items.length === 0 || items.length > 2 || items.length !== brutes.length) return repondre({ erreur: 'sélection illisible' });
  try {
    const r = await canal.requete<unknown[]>('engine.script', { commands: [{ command: 'inspect.measure', params: { items } }] }, 30_000);
    repondre({ resultat: Array.isArray(r) ? r[0] : r });
  } catch (e) {
    repondre({ erreur: (e as Error).message.slice(0, 300) });
  }
}

/**
 * Une image de l'écran arrive : entière (elle remplace ce qui attendait), ou un morceau (à poser
 * après les précédents, dans l'ordre). Un casque trop en retard repart d'une image entière.
 */
function distribuerImage(image: ImageEcran): void {
  const entiere = image.entete.x === undefined;
  for (const c of casques) {
    if (!c.veutEcran) continue;
    if (entiere) {
      c.fileImages = [image];
      c.attendEntiere = false;
    } else if (c.attendEntiere) {
      continue;
    } else {
      c.fileImages.push(image);
      if (c.fileImages.length > 24) {
        c.fileImages = [];
        c.attendEntiere = true;
        ecran?.demanderEntiere();
        continue;
      }
    }
    envoyerImage(c);
  }
}

/** Envoie au casque l'image suivante de sa file, une à la fois. */
function envoyerImage(c: Casque): void {
  if (c.imageEnCours || !c.veutEcran || c.ws.readyState !== c.ws.OPEN) return;
  const image = c.fileImages.shift();
  if (!image) return;
  c.imageEnCours = true;
  c.ws.send(encoderImage(image.entete, image.octets), { binary: true }, () => {
    c.imageEnCours = false;
    envoyerImage(c);
  });
}

/** Ce casque repart d'une image entière de l'écran (il arrive, ou il la redemande). */
function repartirEntiere(c: Casque): void {
  c.fileImages = [];
  c.attendEntiere = true;
  // Une image entière captée par NØDE CAD lui-même (repli) convient telle quelle.
  const derniere = ecran?.derniereImage;
  if (derniere && derniere.entete.x === undefined && derniere.entete.type === 'image/png') {
    c.fileImages = [derniere];
    c.attendEntiere = false;
    envoyerImage(c);
  }
  ecran?.demanderEntiere();
}

function demandeEcran(): void {
  ecran?.demander([...casques].filter((c) => c.veutEcran).length);
}

/** Un message du casque : montrer ou cacher l'écran, ou un geste à transmettre à NØDE CAD. */
function messageDuCasque(c: Casque, donnees: Buffer, binaire: boolean): void {
  // En binaire : le son du micro, pour la voix.
  if (binaire) return voix.son(c, donnees);
  if (donnees.length > 8192) return;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(donnees.toString('utf8')) as Record<string, unknown>;
  } catch {
    return;
  }
  if (m.type === 'ecran') {
    const voir = m.voir === true && ecran !== null;
    if (voir === c.veutEcran) {
      // Le casque a pris du retard sur les morceaux : il redemande une image entière.
      if (voir && m.entiere === true) repartirEntiere(c);
      return;
    }
    c.veutEcran = voir;
    journal(`Casque ${c.adresse} : écran de NØDE CAD ${voir ? 'ouvert' : 'fermé'}`);
    demandeEcran();
    if (voir && ecran?.disposition) c.ws.send(JSON.stringify(ecran.disposition));
    if (voir) repartirEntiere(c);
    else c.fileImages = [];
    if (!ecran && m.voir === true) c.ws.send(JSON.stringify({ type: 'ecran-etat', message: 'Écran indisponible (mode fichier ou --sans-ecran)' }));
  } else if (m.type === 'saisie' && c.veutEcran) {
    ecran?.saisie(m);
  } else if (m.type === 'parametre') {
    changerParametre(c, m);
  } else if (m.type === 'mesure') {
    void mesurer(c, m);
  } else if (m.type === 'tirer') {
    void tirer(c, m);
  } else if (m.type === 'histoire') {
    void histoire(c, m);
  } else if (m.type === 'fonction') {
    fonction(c, m);
  } else if (m.type === 'agent') {
    void agent(c, m);
  } else if (m.type === 'voix') {
    voix.message(c, m, (objet) => c.ws.readyState === c.ws.OPEN && c.ws.send(JSON.stringify(objet)));
  } else if (m.type === 'stand') {
    // Un écran du stand s'annonce : il recevra ce que fait le visiteur.
    if (!c.stand) {
      c.stand = true;
      journal(`Écran du stand ouvert (${c.adresse})`);
      annoncerStands();
    }
  } else if (m.type === 'seance') {
    c.enSeance = m.active === true;
    garderEveille();
  } else if (m.type === 'miroir') {
    // Ce que fait le visiteur dans le casque, pour les écrans du stand.
    const texte = donnees.toString('utf8');
    for (const autre of casques) if (autre !== c && autre.stand && autre.ws.readyState === autre.ws.OPEN) autre.ws.send(texte);
  } else if (m.type === 'salon') {
    // « Visiteur suivant » (écran du stand) : les casques repartent de zéro ; et la conception aussi.
    if (m.action === 'suivant') {
      journal('Visiteur suivant : la démo repart de zéro');
      const texte = JSON.stringify({ type: 'salon-action', action: 'suivant' });
      for (const autre of casques) if (autre !== c && !autre.stand && autre.ws.readyState === autre.ws.OPEN) autre.ws.send(texte);
    }
    void remettreConception();
  }
}

function changerEtat(liaison: string, message: string): void {
  if (etat.liaison === liaison && etat.message === message) return;
  etat = { ...etat, liaison, message };
  const texte = JSON.stringify(etat);
  for (const c of casques) c.ws.send(texte);
}

/** Envoie la dernière pièce à un casque ; s'il reçoit encore la précédente, elle partira après. */
function envoyerPiece(c: Casque): void {
  if (!piece) return;
  if (c.envoiEnCours) {
    c.enRetard = true;
    return;
  }
  const p = piece;
  const paquet = encoderPiece(p.info, p.corps, c.connus);
  c.connus = new Set(p.corps.map((k) => k.cle));
  c.envoiEnCours = true;
  c.enRetard = false;
  c.ws.send(paquet, { binary: true }, () => {
    c.envoiEnCours = false;
    if (c.enRetard && c.ws.readyState === c.ws.OPEN) envoyerPiece(c);
  });
}

/** La publication en cours : la suivante attend qu'elle soit finie. */
let publication: Promise<void> = Promise.resolve();

/**
 * Publie la pièce : elle devient la pièce du pont et part aux casques. Une pièce trop lourde est
 * d'abord simplifiée, ce qui peut prendre du temps : deux publications ne se chevauchent jamais,
 * elles passent l'une après l'autre.
 */
function publier(info: InfoPiece, tous: CorpsMaillage[], ms: number, detail = ''): Promise<void> {
  const fait = publication.then(() => publierMaintenant(info, tous, ms, detail));
  publication = fait.catch(() => {});
  return fait;
}

async function publierMaintenant(info: InfoPiece, tous: CorpsMaillage[], ms: number, detail: string): Promise<void> {
  const total = tous.reduce((s, c) => s + c.triangles, 0);
  let corps = tous;
  // Une machine de plusieurs millions de triangles ferait ramer le casque. Ses corps maillés trop
  // finement pour leur taille sont simplifiés : tout reste visible, avec moins de triangles.
  if (trianglesMax > 0 && total > trianglesMax) {
    const t0 = performance.now();
    const plafonds = repartirBudget(tous, trianglesMax);
    let simplifies = 0;
    let souffle = performance.now();
    corps = [];
    for (let k = 0; k < tous.length; k++) {
      let c = tous[k];
      if (c.triangles > plafonds[k]) {
        try {
          c = await simplifierCorps(c, plafonds[k]);
        } catch (e) {
          // Un corps que le simplificateur refuse (trop gros pour sa mémoire) part tel quel.
          journal(`Corps « ${c.nom} » (${nombre(c.triangles)} triangles) : simplification impossible (${(e as Error).message})`);
        }
      }
      if (c !== tous[k]) simplifies++;
      corps.push(c);
      // Le pont continue de répondre aux casques pendant ce long travail.
      if (performance.now() - souffle > 40) {
        await new Promise((suite) => setImmediate(suite));
        souffle = performance.now();
      }
    }
    const duree = Math.round(performance.now() - t0);
    // En dernier recours (des corps qui ne se simplifient pas assez), les plus petits restent de côté.
    const { gardes, laisses, triangles: envoyes } = allegerCorps(corps, Math.floor(trianglesMax * 1.15));
    corps = gardes;
    if (simplifies > 0 || laisses > 0) {
      info = { ...info, allegee: { laisses, triangles: total, simplifies, envoyes } };
      const faits = [`${nombre(simplifies)} corps simplifié${simplifies > 1 ? 's' : ''} en ${duree} ms`];
      if (laisses > 0) faits.push(`${nombre(laisses)} petit${laisses > 1 ? 's' : ''} corps laissé${laisses > 1 ? 's' : ''} de côté`);
      detail += ` ; trop lourde pour le casque (${nombre(total)} triangles) : ${faits.join(', ')}, ${nombre(envoyes)} triangles envoyés`;
    }
  }
  piece = { info, corps: avecCles(corps) };
  let octets = 0;
  for (const c of casques) {
    const avant = c.connus;
    envoyerPiece(c);
    octets = Math.max(octets, encoderPieceTaille(piece, avant));
  }
  const vers = casques.size ? `, envoyée à ${casques.size} casque${casques.size > 1 ? 's' : ''} (${ko(octets)})` : '';
  const rev = info.revision === null ? '' : ` rév. ${info.revision}`;
  journal(`Pièce « ${info.nom} »${rev} : ${tous.length} corps, ${nombre(total)} triangles, lue en ${Math.round(ms)} ms${detail}${vers}`);
}

/** Taille du paquet pour un casque qui connaît `connus` (pour le journal). */
function encoderPieceTaille(p: Piece, connus: ReadonlySet<string>): number {
  let octets = 0;
  for (const c of p.corps) {
    if (connus.has(c.cle)) continue;
    octets += c.positions.byteLength + c.normales.byteLength + c.indices.byteLength + c.aretes.byteLength;
  }
  return octets;
}

// ---------------------------------------------------------------------------------------------
// Source de la pièce : NØDE CAD, ou un fichier

const dossierTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'nodecad-vr-'));
let numeroExport = 0;

/** Lit un OBJ et sa bibliothèque de matières (.mtl à côté). L'OBJ est lu par morceaux : il peut peser plus d'un gigaoctet. */
async function lireFichierObj(fichier: string): Promise<CorpsMaillage[]> {
  const mtl = await fsp.readFile(fichier.replace(/\.obj$/i, '.mtl'), 'utf8').catch(() => '');
  return lireObjFichier(fichier, lireMtl(mtl));
}

function suivreFichier(fichier: string): void {
  const complet = path.resolve(fichier);
  const nom = path.basename(complet).replace(/\.obj$/i, '');
  let enCours = false;
  let aRefaire = false;
  const lire = async () => {
    // Une lecture à la fois (un gros fichier prend du temps) ; s'il change entre-temps, on le relira.
    if (enCours) {
      aRefaire = true;
      return;
    }
    enCours = true;
    aRefaire = false;
    const t0 = performance.now();
    try {
      const corps = await lireFichierObj(complet);
      changerEtat('relie', `Fichier ${path.basename(complet)}`);
      await publier({ revision: null, document: complet, nom }, corps, performance.now() - t0);
    } catch (e) {
      changerEtat('erreur', `Fichier illisible : ${(e as Error).message}`);
      journal(`Fichier ${complet} illisible : ${(e as Error).message}`);
    } finally {
      enCours = false;
      if (aRefaire) void lire();
    }
  };
  void lire();
  fs.watchFile(complet, { interval: 500 }, (now, before) => {
    if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) void lire();
  });
}

function suivreNodeCad(): void {
  const canal = new CanalNodeCad({ port: portNodeCad, dossier: options['dossier-controle'], jeton: options.jeton });
  canalNodeCad = canal;

  const simple = /^\s*(-?\d+(?:\.\d+)?)\s*(mm|cm|m|in|ft|deg|rad)?\s*$/;

  /** Les paramètres de l'utilisateur qu'un curseur peut régler : un nombre et son unité. */
  const lireParametres = async (): Promise<Parametre[]> => {
    try {
      const r = await canal.requete<unknown[]>('engine.script', { commands: [{ command: 'parameters.list', params: { filter: 'user' } }] }, 30_000);
      const liste = ((Array.isArray(r) ? r[0] : r) as { parameters?: Record<string, unknown>[] })?.parameters ?? [];
      return liste
        .filter((p) => typeof p.name === 'string' && typeof p.display_value === 'number' && Number.isFinite(p.display_value) && !p.error)
        .filter((p) => typeof p.expression === 'string' && simple.test(p.expression) && p.unit !== 'text')
        .map((p) => ({ nom: p.name as string, valeur: p.display_value as number, unite: typeof p.unit === 'string' ? p.unit : '', expression: p.expression as string }));
    } catch {
      return [];
    }
  };

  /**
   * Les cotes des fonctions de l'historique qu'un curseur peut régler (le rayon d'un cylindre,
   * la hauteur d'une extrusion…) : celles qui sont un simple nombre. Une cote liée à un paramètre
   * de l'utilisateur (« L ») se règle par ce paramètre. Les 40 dernières fonctions au plus.
   */
  const lireCotes = async (fonctions: Fonction[], deja: Set<string>): Promise<Parametre[]> => {
    const utiles = fonctions.filter((f) => typeof f.id === 'number' && !f.suppressed && !f.rolled_back && !f.error).slice(-40);
    if (utiles.length === 0) return [];
    try {
      const r = await canal.requete<unknown[]>('engine.script', { commands: utiles.map((f) => ({ command: 'timeline.inspect', params: { feature: f.id } })) }, 30_000);
      const cotes: Parametre[] = [];
      (Array.isArray(r) ? r : []).forEach((brut, k) => {
        const f = brut as { name?: string; inputs?: { label?: string; param?: string; expression?: string; unit?: string }[] };
        for (const entree of f?.inputs ?? []) {
          if (typeof entree.param !== 'string' || typeof entree.expression !== 'string' || deja.has(entree.param)) continue;
          const lu = simple.exec(entree.expression);
          const unite = typeof entree.unit === 'string' ? entree.unit : '';
          // Un nombre seul, ou dans l'unité de la cote (« 8 » ou « 8 mm » pour des millimètres).
          if (!lu || unite === 'text' || (lu[2] && lu[2] !== unite)) continue;
          const nom = f.name ?? utiles[k].name ?? `Fonction ${utiles[k].id}`;
          const libelle = LIBELLES_COTES[entree.label ?? ''] ?? entree.label ?? entree.param;
          cotes.push({ nom: entree.param, valeur: Number(lu[1]), unite, expression: entree.expression, libelle: `${nom} · ${libelle}`, fonction: nom });
          deja.add(entree.param);
        }
      });
      return cotes;
    } catch {
      return [];
    }
  };
  let conception: EtatConception | null = null;
  /** L'état de la conception au dernier export réussi : rien à refaire tant qu'il n'a pas bougé. */
  let exportee: EtatConception | null = null;
  let enCours = false;
  let aRefaire = false;
  let relance: NodeJS.Timeout | null = null;

  const exporter = async () => {
    const t0 = performance.now();
    const demandee = conception;
    const inspection = await canal.requete<{
      name?: string;
      revision?: number;
      undo?: number;
      redo?: number;
      bodies?: { name: string; visible?: boolean }[];
      timeline?: Fonction[];
      marker?: number;
    }>('document.inspect', {});
    // Le casque vient de modifier la conception : on retient où en est l'annulation (mode salon).
    if (suiviCasque.aNoter) {
      suiviCasque.aNoter = false;
      suiviCasque.profondeur = inspection.undo ?? null;
    }
    const caches = new Set((inspection.bodies ?? []).filter((b) => b.visible === false).map((b) => b.name));
    const fichier = path.join(dossierTemp, `piece-${++numeroExport}.obj`);
    let corps: CorpsMaillage[] = [];
    let detail = '';
    try {
      // Par « engine.script » et pas « engine.execute » : dans l'appli, engine.execute recadre
      // la vue après une commande quand la conception n'a qu'un corps et une ou deux étapes ;
      // engine.script exécute l'export dans la session, sans toucher à la vue ni à l'annulation.
      const etape = { command: 'file.export_obj', params: { path: fichier, quality: qualite } };
      const t1 = performance.now();
      // Un export resté là d'une lecture interrompue (plus d'un gigaoctet pour une grande maquette) part d'abord.
      for (const nom of await fsp.readdir(dossierTemp).catch(() => [] as string[])) {
        if (/^piece-\d+\.(obj|mtl)$/.test(nom)) await fsp.rm(path.join(dossierTemp, nom), { force: true });
      }
      // L'export d'une grande maquette peut passer la minute (NØDE CAD en arrière-plan est ralenti par
      // macOS) : on attend sa fin, on ne le relance pas.
      await canal.requeteLongue('engine.script', { commands: [etape] }, 900_000);
      const t2 = performance.now();
      corps = await lireFichierObj(fichier);
      detail = ` (export NØDE CAD ${Math.round(t2 - t1)} ms, lecture ${Math.round(performance.now() - t2)} ms)`;
    } catch (e) {
      // Une conception sans corps n'a rien à exporter : c'est une pièce vide, pas une panne.
      if (!/nothing to export|no bodies/i.test((e as Error).message)) throw e;
    } finally {
      await Promise.all([fsp.rm(fichier, { force: true }), fsp.rm(fichier.replace(/\.obj$/, '.mtl'), { force: true })]);
    }
    const parametres = await lireParametres();
    if (!lectureSeule) parametres.push(...(await lireCotes(inspection.timeline ?? [], new Set(parametres.map((p) => p.nom)))));
    const info: InfoPiece = {
      revision: inspection.revision ?? demandee?.revision ?? null,
      document: demandee?.document_id ?? null,
      nom: inspection.name || 'Sans titre',
      parametres,
      modifiable: !lectureSeule,
      annulable: inspection.undo ?? 0,
      retablissable: inspection.redo ?? 0,
      arbre: lireArbre(inspection.timeline, inspection.marker),
    };
    await publier(info, corps.filter((c) => !caches.has(c.nom)), performance.now() - t0, detail);
    exportee = demandee;
  };

  const rafraichir = async (): Promise<void> => {
    if (enCours) {
      aRefaire = true;
      return;
    }
    enCours = true;
    try {
      do {
        aRefaire = false;
        const deja = exportee && conception && exportee.document_id === conception.document_id && exportee.revision === conception.revision;
        if (deja) break;
        await exporter();
      } while (aRefaire && canal.relie);
      if (canal.cible) changerEtat('relie', `NØDE CAD relié (port ${canal.cible.port})`);
    } catch (e) {
      const message = (e as Error).message;
      journal(`Lecture de la pièce impossible : ${message}`);
      if (canal.relie) changerEtat('erreur', 'Pièce illisible pour l’instant : nouvel essai bientôt (détails dans le terminal du pont)');
      // Appli occupée (une longue commande) ou autre panne passagère : on réessaie.
      if (canal.relie && !relance) {
        relance = setTimeout(() => {
          relance = null;
          void rafraichir();
        }, e instanceof ErreurNodeCad && e.occupe ? 2000 : 5000);
      }
    } finally {
      enCours = false;
    }
  };

  canal.on('relie', (cible, e: EtatConception) => {
    conception = e;
    exportee = null;
    journal(`Relié à NØDE CAD sur le port ${cible.port} (jeton : ${cible.origine})`);
    changerEtat('relie', `NØDE CAD relié (port ${cible.port})`);
    void rafraichir();
  });
  canal.on('change', (e: EtatConception) => {
    conception = e;
    if (exportee && exportee.document_id === e.document_id && exportee.revision === e.revision) return;
    void rafraichir();
  });
  canal.on('attente', (message: string) => {
    // Le détail va dans le terminal ; le casque dit simplement ce qui se passe.
    journal(`En attente : ${message}`);
    changerEtat('recherche', 'En attente de NØDE CAD : appli fermée ou pas encore prête');
  });

  if (!options['sans-ecran'] && !lectureSeule) {
    ecran = new Ecran(canal, { racine: RACINE, dossierTemp, echelle: ecranEchelle, ips: ecranIps, qualite: ecranQualite, journal });
    ecran.on('image', (image: ImageEcran) => distribuerImage(image));
    ecran.on('disposition', (d: Disposition) => {
      const texte = JSON.stringify(d);
      for (const c of casques) if (c.veutEcran) c.ws.send(texte);
    });
    ecran.on('etat', (message: string) => {
      const texte = JSON.stringify({ type: 'ecran-etat', message });
      for (const c of casques) if (c.veutEcran) c.ws.send(texte);
    });
    // NØDE CAD relancé : la capture repart sur sa nouvelle fenêtre.
    canal.on('relie', () => {
      ecran?.arreter();
      demandeEcran();
    });
  }
  canal.demarrer();
}

// ---------------------------------------------------------------------------------------------
// Serveur de la page et du flux

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

/** Ce que le serveur donne : la page, three.js et l'émulateur WebXR (iwer), rien d'autre. */
const RACINES: [string, string, string[] | null][] = [
  ['/vendor/three/', path.join(RACINE, 'node_modules', 'three'), ['build/', 'examples/jsm/']],
  ['/vendor/iwer/', path.join(RACINE, 'node_modules', 'iwer', 'build'), null],
  ['/vendor/three-mesh-bvh/', path.join(RACINE, 'node_modules', 'three-mesh-bvh', 'build'), null],
  ['/', path.join(RACINE, 'page'), null],
];

function fichierDemande(chemin: string): string | null {
  let clair: string;
  try {
    clair = decodeURIComponent(chemin);
  } catch {
    return null;
  }
  for (const [prefixe, dossier, permis] of RACINES) {
    if (!clair.startsWith(prefixe)) continue;
    const complet = path.resolve(dossier, clair.slice(prefixe.length) || 'index.html');
    if (!complet.startsWith(dossier + path.sep)) return null;
    // Contrôlé après la résolution des « .. » : seulement les sous-dossiers permis.
    const relatif = path.relative(dossier, complet).split(path.sep).join('/');
    return !permis || permis.some((p) => relatif.startsWith(p)) ? complet : null;
  }
  return null;
}

function servir(hotes: Set<string>) {
  return (req: http.IncomingMessage, res: http.ServerResponse) => {
    // Un appareil du réseau (le casque en Wi-Fi) : chaque fichier demandé est noté, pour voir
    // où la page s'arrête quand elle ne démarre pas.
    const adresse = req.socket.remoteAddress ?? '?';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(adresse)) {
      const t0 = performance.now();
      res.on('finish', () => journal(`Réseau ${adresse} : ${req.method} ${req.url?.split('?')[0]} → ${res.statusCode} (${Math.round(performance.now() - t0)} ms)`));
    }
    // Le nom d'hôte doit être le nôtre : une page web d'ailleurs ne peut pas lire le pont
    // en se faisant passer pour lui (« DNS rebinding »).
    if (!hotes.has((req.headers.host ?? '').toLowerCase())) {
      res.writeHead(421, { 'content-type': 'text/plain; charset=utf-8' }).end('Hôte inconnu\n');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://pont');
    if (url.pathname === '/etat') {
      const resume = {
        ...etat,
        piece: piece && {
          ...piece.info,
          corps: piece.corps.length,
          triangles: piece.corps.reduce((s, c) => s + c.triangles, 0),
        },
        casques: casques.size,
        refus,
      };
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(resume));
      return;
    }
    const fichier = fichierDemande(url.pathname);
    if (!fichier) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Introuvable\n');
      return;
    }
    fs.stat(fichier, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Introuvable\n');
        return;
      }
      const etag = etiquette(st);
      const entetes: http.OutgoingHttpHeaders = {
        'content-type': TYPES[path.extname(fichier).toLowerCase()] ?? 'application/octet-stream',
        // three.js et les autres bibliothèques ne changent pas : gardées un jour par le casque.
        // La page, elle, est revérifiée à chaque chargement (réponse « inchangé » si rien n'a bougé).
        'cache-control': fichier.includes(`${path.sep}node_modules${path.sep}`) ? 'max-age=86400' : 'no-cache',
        'x-content-type-options': 'nosniff',
        etag,
        vary: 'accept-encoding',
      };
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, entetes).end();
        return;
      }
      const brut = () => {
        res.writeHead(200, { ...entetes, 'content-length': st.size });
        if (req.method === 'HEAD') res.end();
        else fs.createReadStream(fichier).pipe(res);
      };
      const accepte = String(req.headers['accept-encoding'] ?? '');
      const codage = /\bbr\b/.test(accepte) ? 'br' : /\bgzip\b/.test(accepte) ? 'gzip' : null;
      const travail = codage ? compresser(fichier, st) : null;
      if (!travail) return brut();
      travail.then(
        (c) => {
          const corps = codage === 'br' ? c.br : c.gzip;
          res.writeHead(200, { ...entetes, 'content-encoding': codage!, 'content-length': corps.length });
          res.end(req.method === 'HEAD' ? undefined : corps);
        },
        () => brut(),
      );
    });
  };
}

// --- Fichiers compressés (le casque charge la page bien plus vite par le Wi-Fi) -----------------

const COMPRESSIBLES = new Set(['.html', '.js', '.mjs', '.css', '.json', '.map', '.svg']);
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
/** Par fichier : sa version (taille et date) et ses deux formes compressées, faites une seule fois. */
const compresses = new Map<string, { version: string; promesse: Promise<{ br: Buffer; gzip: Buffer }> }>();

function etiquette(st: fs.Stats): string {
  return `W/"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
}

/** Les formes compressées d'un fichier texte (brotli et gzip), ou null s'il ne gagne rien à l'être. */
function compresser(fichier: string, st: fs.Stats): Promise<{ br: Buffer; gzip: Buffer }> | null {
  if (!COMPRESSIBLES.has(path.extname(fichier).toLowerCase()) || st.size < 1024) return null;
  const version = etiquette(st);
  const deja = compresses.get(fichier);
  if (deja?.version === version) return deja.promesse;
  const promesse = fsp.readFile(fichier).then(async (contenu) => {
    const [br, gz] = await Promise.all([
      brotli(contenu, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: contenu.length } }),
      gzip(contenu, { level: 9 }),
    ]);
    return { br, gzip: gz };
  });
  promesse.catch(() => compresses.delete(fichier));
  compresses.set(fichier, { version, promesse });
  return promesse;
}

/** Au lancement, en arrière-plan : la page et three.js sont compressés avant que le casque les demande. */
function preparerFichiers(): void {
  const liste = [
    ...fs.readdirSync(path.join(RACINE, 'page')).map((f) => path.join(RACINE, 'page', f)),
    path.join(RACINE, 'node_modules', 'three', 'build', 'three.module.js'),
    path.join(RACINE, 'node_modules', 'three', 'build', 'three.core.js'),
    path.join(RACINE, 'node_modules', 'three', 'examples', 'jsm', 'controls', 'OrbitControls.js'),
    path.join(RACINE, 'node_modules', 'three', 'examples', 'jsm', 'environments', 'RoomEnvironment.js'),
    path.join(RACINE, 'node_modules', 'three-mesh-bvh', 'build', 'index.module.js'),
  ];
  for (const f of liste) {
    fs.stat(f, (err, st) => {
      if (!err && st.isFile()) compresser(f, st)?.catch(() => {});
    });
  }
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
  const c: Casque = {
    ws,
    adresse: req.socket.remoteAddress ?? '?',
    connus: new Set(),
    envoiEnCours: false,
    enRetard: false,
    veutEcran: false,
    enSeance: false,
    stand: false,
    imageEnCours: false,
    fileImages: [],
    attendEntiere: false,
  };
  casques.add(c);
  journal(`Casque relié (${c.adresse}) — ${casques.size} en tout`);
  garderEveille();
  ws.send(JSON.stringify(etat));
  ws.send(JSON.stringify({ type: 'stands', n: [...casques].filter((k) => k.stand).length }));
  envoyerPiece(c);
  ws.on('message', (donnees: Buffer, binaire: boolean) => messageDuCasque(c, donnees, binaire));
  ws.on('close', () => {
    casques.delete(c);
    voix.quitter(c);
    journal(`${c.stand ? 'Écran du stand fermé' : 'Casque parti'} (${c.adresse}) — ${casques.size} en tout`);
    garderEveille();
    demandeEcran();
    if (c.stand) annoncerStands();
  });
  ws.on('error', () => ws.terminate());
});

/**
 * Les codes faux essayés par adresse, pour bloquer qui chercherait le code au hasard. On compte
 * les codes différents : une vieille page qui réessaie toute seule avec un code périmé ne fait
 * pas bloquer l'appareil (et la bonne page ouverte à côté peut se relier).
 */
const essaisFaux = new Map<string, { codes: Set<string>; jusqua: number }>();
/** Les liaisons refusées depuis le lancement (lues dans /etat, pour diagnostiquer). */
const refus = { code: 0, origine: 0 };

function brancherFlux(serveur: http.Server, hotes: Set<string>, schema: 'http' | 'https', code: string | null): void {
  serveur.on('upgrade', (req, prise, tete) => {
    const refuser = (statut: string) => {
      prise.end(`HTTP/1.1 ${statut}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    const hote = (req.headers.host ?? '').toLowerCase();
    const url = new URL(req.url ?? '/', 'http://pont');
    if (!hotes.has(hote) || url.pathname !== '/flux') return refuser('404 Not Found');
    // Seule notre page peut ouvrir le flux (pas un autre site ouvert dans le navigateur).
    const origine = req.headers.origin;
    const adresse = req.socket.remoteAddress ?? '?';
    if (origine && origine.toLowerCase() !== `${schema}://${hote}`) {
      refus.origine++;
      journal(`Flux refusé depuis ${adresse} : page d'une autre origine (${origine})`);
      return refuser('403 Forbidden');
    }
    if (code !== null) {
      const essais = essaisFaux.get(adresse);
      if (essais && essais.jusqua > Date.now()) return refuser('429 Too Many Requests');
      // Majuscules ou minuscules : le clavier du casque met parfois des minuscules.
      const donne = (url.searchParams.get('code') ?? '').toUpperCase();
      if (donne !== code) {
        const codes = essais?.codes ?? new Set<string>();
        codes.add(donne.slice(0, 32));
        essaisFaux.set(adresse, { codes, jusqua: codes.size >= 5 ? Date.now() + 60_000 : 0 });
        refus.code++;
        // Une seule ligne par code faux différent (une vieille page réessaie toutes les 5 s).
        if (refus.code === 1 || codes.size !== (essais?.codes.size ?? 0)) {
          journal(`Code ${donne ? 'faux' : 'absent'} depuis ${adresse} : fermez les vieux onglets et rouvrez l'adresse affichée plus haut`);
        }
        return refuser('403 Forbidden');
      }
      essaisFaux.delete(adresse);
    }
    wss.handleUpgrade(req, prise, tete, (ws) => wss.emit('connection', ws, req));
  });
}

function ecouter(serveur: http.Server, port: number, hote: string, quoi: string): Promise<void> {
  return new Promise((resoudre) => {
    serveur.once('error', (e: NodeJS.ErrnoException) => {
      console.error(
        e.code === 'EADDRINUSE'
          ? `Le port ${port} (${quoi}) est déjà pris : un autre pont tourne ? Choisissez-en un autre (--aide).`
          : `${quoi} : ${e.message}`,
      );
      process.exit(1);
    });
    serveur.listen(port, hote, () => resoudre());
  });
}

// La page sur ce Mac : http://localhost (sûr pour WebXR), joint par le casque avec « adb reverse ».
const hotesLocaux = new Set([`localhost:${portPage}`, `127.0.0.1:${portPage}`, `[::1]:${portPage}`]);
const serveurLocal = http.createServer(servir(hotesLocaux));
brancherFlux(serveurLocal, hotesLocaux, 'http', null);
await ecouter(serveurLocal, portPage, '127.0.0.1', 'page');

console.log('');
console.log('Pont VR de NØDE CAD');
console.log(`  Sur ce Mac             : http://localhost:${portPage}`);
console.log(`  Écran du stand         : http://localhost:${portPage}/?stand${options.salon ? '   (mode salon activé)' : ''}`);
console.log(`  Casque relié en USB    : outils/brancher-casque.sh, puis http://localhost:${portPage} dans le casque`);

if (options.reseau) {
  const adresses = adressesReseau();
  const certificat = certificatLocal(path.join(RACINE, '.certificat'), adresses);
  // 8 signes sans ceux qu'on confond (0/O, 1/I/L) : facile à taper dans le casque, dur à deviner.
  // Gardé d'un lancement à l'autre (.certificat/code), pour mettre l'adresse en favori dans le
  // casque ; --nouveau-code en tire un autre.
  const fichierCode = path.join(RACINE, '.certificat', 'code');
  let code = '';
  try {
    code = fs.readFileSync(fichierCode, 'utf8').trim();
  } catch {
    // Pas encore de code.
  }
  if (options['nouveau-code'] || !/^[A-Z2-9]{8}$/.test(code)) {
    const signes = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    code = Array.from({ length: 8 }, () => signes[randomInt(signes.length)]).join('');
    fs.writeFileSync(fichierCode, `${code}\n`, { mode: 0o600 });
  }
  const hotesReseau = new Set([`localhost:${portReseau}`, `${os.hostname().toLowerCase()}:${portReseau}`, ...adresses.map((a) => `${a}:${portReseau}`)]);
  const serveurReseau = https.createServer({ key: certificat.key, cert: certificat.cert }, servir(hotesReseau));
  brancherFlux(serveurReseau, hotesReseau, 'https', code);
  await ecouter(serveurReseau, portReseau, '0.0.0.0', 'réseau');
  for (const a of adresses) console.log(`  Casque par le réseau   : https://${a}:${portReseau}/?code=${code}`);
  if (adresses.length === 0) console.log('  Mode réseau : aucune adresse réseau trouvée (Wi-Fi coupé ?)');
  console.log(`  (certificat local${certificat.neuf ? ' neuf' : ''}, empreinte ${certificat.empreinte.slice(0, 23)}… : le casque prévient une fois)`);
}
console.log('');

/**
 * Tant qu'un casque est relié, l'écran du Mac ne s'éteint pas et ne se verrouille pas tout seul :
 * NØDE CAD ne redessine pas sa fenêtre sur un écran éteint, et les fenêtres du casque se figeraient.
 * (« caffeinate », fourni avec macOS ; il s'arrête avec le pont.)
 */
let eveil: ChildProcess | null = null;
let finEveil: NodeJS.Timeout | null = null;
function garderEveille(): void {
  // Seulement pendant une séance dans un casque (et dix minutes après : le temps de le reposer et de le remettre).
  const voulu = [...casques].some((c) => c.enSeance);
  if (voulu && finEveil) {
    clearTimeout(finEveil);
    finEveil = null;
  }
  if (voulu && !eveil && process.platform === 'darwin') {
    try {
      // -d : l'écran reste allumé ; -i : le Mac ne dort pas ; -u : « quelqu'un s'en sert », donc ni
      // économiseur d'écran ni verrouillage tout seul (douze heures au plus, ou jusqu'au départ du casque).
      const p = spawn('caffeinate', ['-d', '-i', '-u', '-t', '43200', '-w', String(process.pid)], { stdio: 'ignore' });
      p.on('error', () => {});
      p.on('exit', () => {
        if (eveil === p) eveil = null;
      });
      eveil = p;
    } catch {
      // Pas de caffeinate : tant pis, l'écran du Mac suivra ses réglages.
    }
  } else if (!voulu && eveil && !finEveil) {
    finEveil = setTimeout(() => {
      finEveil = null;
      eveil?.kill();
      eveil = null;
    }, 600_000);
  }
}

preparerFichiers();
if (options.fichier) suivreFichier(options.fichier);
else suivreNodeCad();

const finir = () => {
  if (finEveil) clearTimeout(finEveil);
  eveil?.kill();
  voix.arreter();
  fs.rmSync(dossierTemp, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', finir);
process.on('SIGTERM', finir);
