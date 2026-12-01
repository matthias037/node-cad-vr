// Commander à la voix depuis le casque.
//
// Le casque envoie le son de son micro (PCM 16 kHz, mono, 16 bits) par le WebSocket. Le pont le
// donne à outils/dictee.swift, qui le fait reconnaître en français par macOS, sur ce Mac : rien
// ne part ailleurs, rien n'est payant. Chaque phrase reconnue est transformée en ordre
// (`comprendre`) et renvoyée au casque, qui l'exécute comme s'il avait touché le bouton.
//
// La voix ne parle jamais à l'assistant de NØDE CAD (un message à l'assistant coûte de l'argent).

import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { promisify } from 'node:util';

const executer = promisify(execFile);

/** Un ordre dit à voix haute. */
export type Ordre =
  | { action: 'mode'; mode: string }
  | { action: 'annuler' }
  | { action: 'retablir' }
  | { action: 'zero' }
  | { action: 'taille-reelle' }
  | { action: 'rassembler' }
  | { action: 'eclater'; valeur: number }
  | { action: 'echelle'; facteur: number }
  | { action: 'ecran'; voir?: boolean }
  | { action: 'assistant'; ouvrir?: boolean }
  | { action: 'decor'; decor: 'reel' | 'penombre' | 'atelier' }
  | { action: 'visite'; entrer: boolean }
  | { action: 'reel'; quoi: 'table' | 'sol' | 'comparer' | 'fin' }
  | { action: 'stop' };

/** Une phrase en minuscules, sans accents ni ponctuation, les mots séparés par une espace. */
export function normaliser(texte: string): string {
  return texte
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Les outils : le mot (ou le début de mot) qui les désigne, une fois la phrase normalisée. */
const OUTILS: [string, RegExp][] = [
  ['mesurer', /\b(mesur\w*|metre|regle|diametres?|distances?)\b/],
  ['couper', /\b(coup\w*|sections?)\b/],
  ['corps', /\b(corps|corp|cors|pieces de l assemblage|liste des pieces)\b/],
  ['parametres', /\b(parametr\w*|cotes?|reglages?)\b/],
  ['conge', /\b(conges?|arrondi\w*)\b/],
  ['chanfrein', /\b(chanfrein\w*|champ ?freins?|chant ?freins?)\b/],
  ['percer', /\b(percages?|perce\w*|trous?|forets?)\b/],
  ['esquisse', /\b(esquiss\w*|dessin\w*|extru\w*|formes?|boites?|cylindres?|rectangles?|cercles?)\b/],
  ['arbre', /\b(arbres?|historique|etapes?)\b/],
  ['tirer', /\b(tir(e|er|es|ez|ee|ees)?|pouss\w*)\b/],
  ['prendre', /\b(prendre|prends?|attrap\w*|saisi\w*|deplac\w*)\b/],
];

/**
 * Transforme une phrase dite en ordre, ou null si elle n'en contient pas. Tolérante : « mesure »,
 * « mesurer », « je veux mesurer », « outil mesure » donnent le même ordre.
 */
export function comprendre(texte: string): Ordre | null {
  const t = normaliser(texte);
  if (!t) return null;
  const a = (motif: RegExp) => motif.test(t);

  // Arrêter l'écoute (avant « coupe » : « coupe le micro » n'est pas l'outil Couper).
  if (a(/\b(stop|n ecoute plus|arret\w* (d|de) (m )?ecout\w*|arret\w* l ecoute|fin de l ecoute|coupe le micro|etein\w* le micro|tais toi|silence)\b/)) return { action: 'stop' };

  if (a(/\b(annul\w*|defai[st]|defaire|reviens en arriere|retour en arriere)\b/)) return { action: 'annuler' };
  if (a(/\b(retabli\w*|refai[st]|refaire)\b/)) return { action: 'retablir' };
  if (a(/\b(a (zero|0)|recentr\w*|re centr\w*|reinitialis\w*|remet\w* (la piece )?(devant|au milieu|en place)|place d origine)\b/)) return { action: 'zero' };
  if (a(/\b(taille reel\w*|grandeur nature|vraie taille|echelle (un|1)|un pour un|1 pour 1|1 1)\b/)) return { action: 'taille-reelle' };
  if (a(/\b(rassembl\w*|remont\w*|reassembl\w*|referm\w*|remets? (tout )?ensemble)\b/)) return { action: 'rassembler' };
  if (a(/\b(eclat\w*|demont\w*|ecart\w*)\b/)) return { action: 'eclater', valeur: a(/\b(moitie|demi|un peu|a peine)\b/) ? 0.5 : 1 };
  if (a(/\b(plus petit\w*|retreci\w*|redui\w*|dezoom\w*|rapetiss\w*|diminu\w*)\b/)) return { action: 'echelle', facteur: 1 / 1.5 };
  if (a(/\b(plus (grand|gros)\w*|agrandi\w*|grossi\w*|zoom\w*)\b/)) return { action: 'echelle', facteur: 1.5 };

  // La pièce dans la vraie salle : sur la table, à sa place au sol, comparée avec la pièce fabriquée
  // (avant le décor : « compare avec la vraie pièce » n'est pas « pièce réelle »).
  if (a(/\b(fin de (la )?comparaison|arret\w* (de |la )?compar\w*|quitt\w* la comparaison)\b/)) return { action: 'reel', quoi: 'fin' };
  if (a(/\b(compar\w*|superpos\w*)\b/)) return { action: 'reel', quoi: 'comparer' };
  if (a(/\b(a sa place|au sol|sur le sol|par terre)\b/)) return { action: 'reel', quoi: 'sol' };
  if (a(/\btables?\b/)) return { action: 'reel', quoi: 'table' };

  // L'écran de NØDE CAD et la vitre de l'assistant : montrer, cacher, ou basculer.
  const montrer = a(/\b(montr\w*|affich\w*|ouvr\w*|voir|appel\w*)\b/);
  const cacher = a(/\b(cach\w*|ferm\w*|enlev\w*|masqu\w*|retir\w*)\b/);
  if (a(/\b(assistant\w*|agent)\b/)) return cacher ? { action: 'assistant', ouvrir: false } : montrer ? { action: 'assistant', ouvrir: true } : { action: 'assistant' };
  if (a(/\b(ecran|fenetre)\b/)) return cacher ? { action: 'ecran', voir: false } : montrer ? { action: 'ecran', voir: true } : { action: 'ecran' };

  if (a(/\b(pieces? reel\w*|vraie piece|monde reel|vrai monde|realite|sor\w* de l atelier|quitt\w* l atelier)\b/)) return { action: 'decor', decor: 'reel' };
  if (a(/\b(penombre|assombri\w*|plus sombre)\b/)) return { action: 'decor', decor: 'penombre' };
  if (a(/\bateliers?\b/)) return { action: 'decor', decor: 'atelier' };

  // Entrer dans la pièce agrandie en géant, en sortir.
  if (a(/\b(sor[st]\w*|quitt\w* la piece|fin de (la )?visite)\b/)) return { action: 'visite', entrer: false };
  if (a(/\b(visit\w*|entr\w* dans la piece|a l interieur|en geant)\b/)) return { action: 'visite', entrer: true };

  for (const [mode, motif] of OUTILS) if (motif.test(t)) return { action: 'mode', mode };
  return null;
}

const NOMS_OUTILS: Record<string, string> = {
  prendre: 'Prendre',
  mesurer: 'Mesurer',
  couper: 'Couper',
  corps: 'Corps',
  parametres: 'Paramètres',
  tirer: 'Tirer',
  conge: 'Congé',
  chanfrein: 'Chanfrein',
  esquisse: 'Esquisser',
  percer: 'Percer',
  arbre: 'Arbre',
};

/** L'ordre en deux mots, pour le sous-titre dans le casque (« Mesurer », « Éclater à moitié »). */
export function direOrdre(o: Ordre): string {
  switch (o.action) {
    case 'mode':
      return NOMS_OUTILS[o.mode] ?? o.mode;
    case 'annuler':
      return 'Annuler';
    case 'retablir':
      return 'Rétablir';
    case 'zero':
      return 'Remettre à zéro';
    case 'taille-reelle':
      return 'Taille réelle';
    case 'rassembler':
      return 'Rassembler';
    case 'eclater':
      return o.valeur < 1 ? 'Éclater à moitié' : 'Éclater';
    case 'echelle':
      return o.facteur > 1 ? 'Plus grand' : 'Plus petit';
    case 'ecran':
      return o.voir === false ? "Cacher l'écran" : "Montrer l'écran";
    case 'assistant':
      return o.ouvrir === false ? "Fermer l'assistant" : "Ouvrir l'assistant";
    case 'decor':
      return o.decor === 'atelier' ? 'Atelier' : o.decor === 'penombre' ? 'Pénombre' : 'Pièce réelle';
    case 'visite':
      return o.entrer ? 'Entrer dans la pièce' : 'Sortir de la pièce';
    case 'reel':
      return o.quoi === 'table' ? 'Sur la table' : o.quoi === 'sol' ? 'À sa place, au sol' : o.quoi === 'comparer' ? 'Comparer' : 'Fin de la comparaison';
    case 'stop':
      return "Fin de l'écoute";
  }
}

/** Les mots du métier, soufflés à macOS pour qu'il les reconnaisse mieux. */
export const MOTS = [
  'mesure', 'mesurer', 'coupe', 'couper', 'éclate', 'éclater', 'rassemble', 'rassembler', 'corps', 'paramètres', 'tirer', 'prendre',
  'congé', 'chanfrein', 'esquisse', 'percer', 'perce', 'arbre', 'visiter', 'sortir', 'pénombre', 'annule', 'annuler', 'rétablir', 'recentre', 'remets à zéro', 'taille réelle',
  'plus grand', 'plus petit', "montre l'écran", "cache l'écran", "ouvre l'assistant", "ferme l'assistant", 'atelier', 'pièce réelle',
  'pose sur la table', 'à sa place', 'au sol', 'compare', 'comparer', 'fin de la comparaison',
  'stop', "arrête d'écouter",
];

/** Une ligne écrite par outils/dictee.swift. */
interface Ligne {
  type?: string;
  pret?: boolean;
  attente?: boolean;
  raison?: string;
  texte?: string;
  ms?: number;
}

/** L'écoute d'un casque : son outil de dictée, et de quoi lui répondre. */
interface Ecoute {
  envoyer: (objet: unknown) => void;
  processus: ChildProcess | null;
  pret: boolean;
  /** Le casque a éteint l'écoute pendant que l'outil se préparait. */
  annulee: boolean;
}

export interface OptionsVoix {
  /** Le dossier de nodecad-vr (outils/dictee.swift, .bin/). */
  racine: string;
  journal: (texte: string) => void;
  /** `--sans-voix` : le pont refuse l'écoute. */
  coupee?: boolean;
  /** Le silence qui finit une phrase, en secondes (0,45 par défaut). */
  silence?: number;
}

/** Pourquoi la voix ne marche pas, en une phrase pour le casque. */
const SANS_MAC = 'La voix demande un Mac (reconnaissance vocale de macOS)';

export class Voix {
  private readonly o: OptionsVoix;
  private readonly ecoutes = new Map<object, Ecoute>();
  private compilation: Promise<string | null> | null = null;

  constructor(o: OptionsVoix) {
    this.o = o;
  }

  /** Un message « voix » du casque : allumer ou éteindre l'écoute. */
  message(cle: object, m: Record<string, unknown>, envoyer: (objet: unknown) => void): void {
    if (m.ecoute === true) void this.allumer(cle, envoyer);
    else this.eteindre(cle, true);
  }

  /** Un paquet de son du casque (binaire). Ignoré si ce casque n'écoute pas. */
  son(cle: object, pcm: Buffer): void {
    const e = this.ecoutes.get(cle);
    if (!e?.pret || !e.processus?.stdin?.writable || pcm.length === 0 || pcm.length % 2 !== 0) return;
    e.processus.stdin.write(pcm);
  }

  /** Le casque est parti. */
  quitter(cle: object): void {
    this.eteindre(cle, false);
  }

  /** Le pont s'arrête. */
  arreter(): void {
    for (const cle of [...this.ecoutes.keys()]) this.eteindre(cle, false);
  }

  /** L'outil de dictée, compilé s'il manque ou si sa source est plus récente. */
  private outil(): Promise<string | null> {
    this.compilation ??= (async () => {
      // Pour les essais : un autre programme à la place de la dictée de macOS.
      if (process.env.NODECAD_VR_DICTEE) return process.env.NODECAD_VR_DICTEE;
      if (process.platform !== 'darwin') return null;
      const source = path.join(this.o.racine, 'outils', 'dictee.swift');
      const fiche = path.join(this.o.racine, 'outils', 'dictee-Info.plist');
      const programme = path.join(this.o.racine, '.bin', 'dictee');
      try {
        const fait = fs.statSync(programme).mtimeMs;
        if (fait >= fs.statSync(source).mtimeMs && fait >= fs.statSync(fiche).mtimeMs) return programme;
      } catch {
        // Pas encore compilé.
      }
      this.o.journal('Voix : préparation de la dictée (une seule fois, quelques secondes)…');
      try {
        await fsp.mkdir(path.dirname(programme), { recursive: true });
        // La fiche (Info.plist) est glissée dans le programme, puis signée avec lui : macOS
        // l'exige pour demander l'autorisation « Reconnaissance vocale ».
        const fichier = `${programme}.neuf`;
        await executer('swiftc', ['-O', '-swift-version', '5', '-o', fichier, source, '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', fiche], { timeout: 600_000 });
        await executer('codesign', ['--force', '--sign', '-', fichier], { timeout: 60_000 });
        await fsp.rename(fichier, programme);
        return programme;
      } catch (e) {
        this.o.journal(`Voix : compilation de la dictée impossible (${(e as Error).message.split('\n')[0]})`);
        // On réessaiera à la prochaine demande.
        this.compilation = null;
        return null;
      }
    })();
    return this.compilation;
  }

  private async allumer(cle: object, envoyer: (objet: unknown) => void): Promise<void> {
    const dire = (etat: string, raison?: string) => envoyer({ type: 'voix', etat, ...(raison ? { raison } : {}) });
    if (this.o.coupee) return dire('indisponible', 'La voix est coupée sur ce pont (--sans-voix)');
    const deja = this.ecoutes.get(cle);
    if (deja) {
      deja.envoyer = envoyer;
      deja.annulee = false;
      if (deja.pret) dire('pret');
      return;
    }
    const e: Ecoute = { envoyer, processus: null, pret: false, annulee: false };
    this.ecoutes.set(cle, e);
    dire('preparation');
    const programme = await this.outil();
    if (e.annulee || this.ecoutes.get(cle) !== e) return;
    if (!programme) {
      this.ecoutes.delete(cle);
      return dire('indisponible', process.platform === 'darwin' ? 'La dictée de ce Mac ne se lance pas (voir le terminal du pont)' : SANS_MAC);
    }
    const p = spawn(programme, ['--mots', MOTS.join(','), '--silence', String(this.o.silence ?? 0.45)], { stdio: ['pipe', 'pipe', 'pipe'] });
    e.processus = p;
    p.stdin.on('error', () => {});
    let raison = '';
    readline.createInterface({ input: p.stdout }).on('line', (texte) => {
      let l: Ligne;
      try {
        l = JSON.parse(texte) as Ligne;
      } catch {
        return;
      }
      if (this.ecoutes.get(cle) !== e) return;
      if (l.type === 'etat') {
        if (l.pret) {
          e.pret = true;
          this.o.journal('Voix : le casque écoute (reconnaissance sur ce Mac)');
          e.envoyer({ type: 'voix', etat: 'pret' });
        } else if (l.attente) {
          this.o.journal('Voix : macOS demande l\'autorisation « Reconnaissance vocale » : répondez « Autoriser » sur le Mac');
          e.envoyer({ type: 'voix', etat: 'attente', raison: 'Sur le Mac : autorisez la « Reconnaissance vocale »' });
        } else {
          raison = l.raison ?? '';
        }
      } else if (l.type === 'parole') {
        e.envoyer({ type: 'voix', etat: 'parole' });
      } else if (l.type === 'partiel' && l.texte) {
        e.envoyer({ type: 'voix', etat: 'partiel', texte: l.texte });
      } else if (l.type === 'final' && l.texte) {
        const ordre = comprendre(l.texte);
        this.o.journal(`Voix : « ${l.texte} » → ${ordre ? direOrdre(ordre) : 'pas un ordre'}`);
        e.envoyer({ type: 'voix', etat: 'phrase', texte: l.texte, ordre, dit: ordre ? direOrdre(ordre) : null, ms: l.ms ?? 0 });
      } else if (l.type === 'fin') {
        e.envoyer({ type: 'voix', etat: 'rien' });
      }
    });
    p.stderr.on('data', () => {});
    // L'outil s'est arrêté (ou n'a pas pu se lancer) sans qu'on le lui demande : on dit pourquoi.
    const fini = (code: number | null, erreur?: Error) => {
      if (this.ecoutes.get(cle) !== e) return;
      this.ecoutes.delete(cle);
      if (e.annulee) return;
      const pourquoi =
        raison ||
        (erreur
          ? `La dictée du Mac ne se lance pas (${erreur.message})`
          : code === 3
            ? 'Reconnaissance vocale refusée sur le Mac'
            : `La dictée du Mac s'est arrêtée (code ${code ?? '?'})`);
      this.o.journal(`Voix : ${pourquoi}`);
      e.envoyer({ type: 'voix', etat: 'indisponible', raison: pourquoi });
    };
    p.on('error', (erreur) => fini(null, erreur));
    p.on('close', (code) => fini(code));
  }

  private eteindre(cle: object, repondre: boolean): void {
    const e = this.ecoutes.get(cle);
    if (!e) return;
    e.annulee = true;
    this.ecoutes.delete(cle);
    if (e.processus) {
      // L'entrée fermée, l'outil conclut la phrase en cours puis s'en va ; sinon on l'arrête.
      const p = e.processus;
      p.stdin?.end();
      setTimeout(() => p.kill(), 5000).unref();
    }
    if (repondre) e.envoyer({ type: 'voix', etat: 'eteinte' });
  }
}
