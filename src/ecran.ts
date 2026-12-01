// L'écran de NØDE CAD dans le casque.
//
// - Image : la fenêtre de NØDE CAD, captée par outils/capture-fenetre.swift (ScreenCaptureKit,
//   compilé ici à la première utilisation), en JPEG, seulement quand elle change : une image
//   entière d'abord, puis seulement les rectangles qui ont changé (demanderEntiere en redemande
//   une). Sans l'autorisation « Enregistrement de l'écran », repli sur ui.screenshot (PNG,
//   ~3 images/s, toujours entières).
// - Découpage : toutes les 1,5 s, ui.handles donne la place des éléments de l'interface ; on en
//   tire les zones du ruban, du navigateur, de l'historique et de la boîte de la commande en cours.
// - Saisie : ce que le casque envoie (pointer, cliquer, glisser, défiler, taper) devient
//   ui.move, ui.click, ui.drag, ui.scroll, ui.text, ui.key. Rien d'autre ne passe.
// - Assistant : le panneau de l'agent de NØDE CAD a sa zone ; le pont sait l'ouvrir et y écrire
//   un message (un clic dans son champ, le texte, un clic sur Envoyer).

import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CanalNodeCad } from './nodecad.ts';

const executer = promisify(execFile);

export interface EnteteImage {
  n: number;
  /** Taille de l'image en pixels (ou du morceau, quand « x » est là). */
  l: number;
  h: number;
  /** Pour un morceau : son coin haut gauche dans l'image entière, et la taille de celle-ci (px). */
  x?: number;
  y?: number;
  L?: number;
  H?: number;
  /** Taille de la fenêtre en points (les coordonnées des clics). */
  lp: number;
  hp: number;
  type: 'image/jpeg' | 'image/png';
}

export interface ImageEcran {
  entete: EnteteImage;
  octets: Buffer;
}

/** Une zone de la fenêtre, en points : x, y, largeur, hauteur. */
export type Zone = [number, number, number, number];

export interface Disposition {
  type: 'disposition';
  lp: number;
  hp: number;
  zones: Record<string, Zone>;
  /** Titre de la boîte de la commande en cours, s'il y en a une. */
  dialogue: string | null;
}

export interface OptionsEcran {
  racine: string;
  dossierTemp: string;
  echelle: number;
  ips: number;
  qualite: number;
  journal: (texte: string) => void;
}

interface Poignee {
  name: string;
  x: number;
  y: number;
}

/** Les touches que le casque peut envoyer (noms d'egui), en plus des lettres et chiffres seuls. */
const TOUCHES = new Set([
  'Enter', 'Escape', 'Tab', 'Backspace', 'Delete', 'Space', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Minus', 'Plus', 'Equals', 'Period', 'Comma',
]);

const nombre = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/** Les zones utiles de la fenêtre, d'après les éléments publiés par ui.handles. */
export function calculerZones(poignees: Poignee[], lp: number, hp: number): Record<string, Zone> {
  const groupe = (prefixes: string[]) => poignees.filter((p) => prefixes.some((pre) => p.name === pre || p.name.startsWith(`${pre}:`)));
  const borne = (v: number, max: number) => Math.min(max, Math.max(0, v));
  const zone = (x0: number, y0: number, x1: number, y1: number): Zone | null => {
    const [a, b, c, d] = [borne(x0, lp), borne(y0, hp), borne(x1, lp), borne(y1, hp)];
    return c - a >= 20 && d - b >= 12 ? [a, b, c - a, d - b] : null;
  };
  const zones: Record<string, Zone> = {};

  // Ruban : de la barre du haut jusque sous les noms des groupes d'outils.
  const ruban = groupe(['ribbon', 'panel', 'toolbar', 'button', 'tab', 'appbar', 'titlebar']).filter((p) => p.y < hp * 0.4);
  if (ruban.length) {
    const z = zone(0, 0, lp, Math.max(...ruban.map((p) => p.y)) + 18);
    if (z) zones.ruban = z;
  }
  // Navigateur : le panneau flottant de gauche (en-tête, lignes de l'arbre, yeux).
  const tete = poignees.find((p) => p.name === 'browser:header');
  if (tete) {
    const lignes = groupe(['row', 'eye', 'fold', 'indent', 'activate']).filter((p) => p.y > tete.y);
    const rail = poignees.find((p) => p.name === 'left-browser-rail');
    const droite = rail ? rail.x + 8 : Math.max(tete.x * 2, ...lignes.map((p) => p.x + 24));
    const bas = lignes.length ? Math.max(...lignes.map((p) => p.y)) + 22 : tete.y + 40;
    const z = zone(0, tete.y - 26, droite, bas);
    if (z) zones.navigateur = z;
  }
  // Historique : la barre du bas.
  const histoire = groupe(['history', 'timeline']);
  if (histoire.length) {
    const z = zone(0, Math.min(...histoire.map((p) => p.y)) - 24, lp, hp);
    if (z) zones.historique = z;
  }
  // Boîte de la commande en cours : centrée sur son titre, la croix tout à droite.
  // (Les boutons du panneau de l'assistant portent aussi un nom en « dialog: » : ce n'est pas une boîte.)
  const chez = groupe(['agent_chat']);
  const boite = groupe(['dialog']).filter((p) => !chez.some((q) => Math.abs(q.x - p.x) < 3 && Math.abs(q.y - p.y) < 3));
  if (boite.some((p) => p.name === 'dialog:title' || p.name === 'dialog:close' || p.name === 'dialog:ok' || p.name === 'dialog:cancel')) {
    const titre = boite.find((p) => p.name === 'dialog:title') ?? boite[0];
    const croix = boite.find((p) => p.name === 'dialog:close');
    const droite = croix ? croix.x + 20 : Math.max(...boite.map((p) => p.x)) + 60;
    const gauche = Math.min(2 * titre.x - droite, ...boite.map((p) => p.x - 40));
    const z = zone(gauche, Math.min(...boite.map((p) => p.y)) - 20, droite, Math.max(...boite.map((p) => p.y)) + 24);
    if (z) zones.dialogue = z;
  }
  // Assistant : le panneau de l'agent (ouvert et déplié : il a son bouton Envoyer). Son bord
  // est donné par sa poignée de largeur, à gauche ou à droite selon le côté où il est rangé.
  const agent = groupe(['agent_chat']);
  if (agent.some((p) => p.name === 'agent_chat:send')) {
    const rail = agent.find((p) => p.name === 'agent_chat:resize');
    const autres = agent.filter((p) => p !== rail);
    let gauche = Math.min(...autres.map((p) => p.x)) - 30;
    let droite = Math.max(...autres.map((p) => p.x)) + 18;
    if (rail && rail.x <= gauche + 40) gauche = rail.x - 8;
    else if (rail && rail.x >= droite - 40) droite = rail.x + 8;
    const z = zone(gauche, Math.min(...autres.map((p) => p.y)) - 24, droite, Math.max(...autres.map((p) => p.y)) + 24);
    if (z) zones.assistant = z;
  }
  return zones;
}

/** Le Mac est-il verrouillé (écran de connexion) ? Faux si on ne sait pas. */
async function macVerrouille(): Promise<boolean> {
  if (process.platform !== 'darwin') return false;
  try {
    const { stdout } = await executer('ioreg', ['-n', 'Root', '-d1', '-a'], { timeout: 5000, maxBuffer: 4_000_000 });
    return /<key>CGSSessionScreenIsLocked<\/key>\s*<true\/>/.test(stdout);
  } catch {
    return false;
  }
}

export class Ecran extends EventEmitter {
  private readonly canal: CanalNodeCad;
  private readonly o: OptionsEcran;
  private processus: ChildProcess | null = null;
  private secours = false;
  private boucleSecours: NodeJS.Timeout | null = null;
  private boucleDisposition: NodeJS.Timeout | null = null;
  private arret: NodeJS.Timeout | null = null;
  private relance: NodeJS.Timeout | null = null;
  private demandes = 0;
  private compilation: Promise<string | null> | null = null;
  private taille: { lp: number; hp: number } | null = null;
  private derniereDisposition = '';
  private mouvement: { x: number; y: number } | null = null;
  private mouvementPrevu: NodeJS.Timeout | null = null;
  derniereImage: ImageEcran | null = null;
  disposition: Disposition | null = null;
  /** La fenêtre de NØDE CAD est cachée sur le Mac (Mac verrouillé, autre bureau, fenêtre recouverte). */
  cachee = false;
  private cacheeDite = false;
  private prevenu = false;
  /** Tant que la fenêtre est cachée, NØDE CAD donne lui-même son image (plus lent). */
  private relais: NodeJS.Timeout | null = null;
  private sansImage: NodeJS.Timeout | null = null;
  /** Le Mac est verrouillé : macOS ne donne alors qu'une image grise de la fenêtre. */
  private verrouille = false;
  private boucleVerrou: NodeJS.Timeout | null = null;
  private numeroRelais = 0;

  constructor(canal: CanalNodeCad, options: OptionsEcran) {
    super();
    this.canal = canal;
    this.o = options;
  }

  get actif(): boolean {
    return this.processus !== null || this.boucleSecours !== null;
  }

  /** Nombre de casques qui veulent l'écran : la capture tourne tant qu'il y en a un. */
  demander(n: number): void {
    this.demandes = n;
    if (n > 0) {
      if (this.arret) clearTimeout(this.arret);
      this.arret = null;
      if (!this.actif) void this.demarrer();
    } else if (this.actif && !this.arret) {
      this.arret = setTimeout(() => this.arreter(), 3000);
    }
  }

  arreter(): void {
    this.arret = null;
    if (this.relance) clearTimeout(this.relance);
    this.relance = null;
    this.processus?.kill();
    this.processus = null;
    if (this.boucleSecours) clearTimeout(this.boucleSecours);
    this.boucleSecours = null;
    if (this.boucleDisposition) clearInterval(this.boucleDisposition);
    this.boucleDisposition = null;
    this.cachee = false;
    this.cacheeDite = false;
    this.prevenu = false;
    if (this.relais) clearTimeout(this.relais);
    this.relais = null;
    if (this.sansImage) clearTimeout(this.sansImage);
    this.sansImage = null;
    if (this.boucleVerrou) clearInterval(this.boucleVerrou);
    this.boucleVerrou = null;
    this.verrouille = false;
  }

  /** Toutes les trois secondes : le Mac est-il verrouillé ? (ses images ne valent alors rien) */
  private async surveillerVerrou(): Promise<void> {
    const v = await macVerrouille();
    if (v === this.verrouille || !this.actif) return;
    this.verrouille = v;
    if (v) {
      this.prevenu = true;
      this.etat('fenêtres figées : le Mac est verrouillé, déverrouillez-le');
      this.demarrerRelais();
    } else {
      this.prevenu = false;
      this.etat('Mac déverrouillé : les fenêtres de NØDE CAD reprennent');
      this.demanderEntiere();
    }
  }

  private etat(texte: string): void {
    this.o.journal(`Écran : ${texte}`);
    this.emit('etat', texte);
  }

  /** Un casque a besoin d'une image entière (il arrive, ou il a pris du retard sur les morceaux). */
  demanderEntiere(): void {
    const entree = this.processus?.stdin;
    if (entree && !entree.destroyed) entree.write('E\n');
  }

  private reessayer(ms: number): void {
    if (this.relance || this.demandes === 0) return;
    this.relance = setTimeout(() => {
      this.relance = null;
      if (this.demandes > 0 && !this.actif) void this.demarrer();
    }, ms);
  }

  /** Le processus qui écoute sur le port de NØDE CAD (sa fenêtre est celle à capter). */
  private async pidNodeCad(): Promise<number | null> {
    const port = this.canal.cible?.port;
    if (!port) return null;
    try {
      const { stdout } = await executer('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']);
      const pid = Number.parseInt(stdout.trim().split('\n')[0] ?? '', 10);
      return Number.isInteger(pid) && pid > 0 ? pid : null;
    } catch {
      return null;
    }
  }

  /** Le programme de capture, compilé s'il manque ou si sa source est plus récente. */
  private capteur(): Promise<string | null> {
    this.compilation ??= (async () => {
      if (process.platform !== 'darwin') return null;
      const source = path.join(this.o.racine, 'outils', 'capture-fenetre.swift');
      const programme = path.join(this.o.racine, '.bin', 'capture-fenetre');
      try {
        if (fs.statSync(programme).mtimeMs >= fs.statSync(source).mtimeMs) return programme;
      } catch {
        // Pas encore compilé.
      }
      this.etat('préparation de la capture (une seule fois, environ une minute)…');
      try {
        await fsp.mkdir(path.dirname(programme), { recursive: true });
        await executer('swiftc', ['-O', '-swift-version', '5', '-o', programme, source], { timeout: 600_000 });
        return programme;
      } catch (e) {
        this.o.journal(`Écran : compilation impossible (${(e as Error).message.split('\n')[0]}) : capture lente par NØDE CAD`);
        return null;
      }
    })();
    return this.compilation;
  }

  private async demarrer(): Promise<void> {
    if (this.actif || !this.canal.relie) return this.reessayer(2000);
    // Deux fois par seconde : une boîte de commande qui s'ouvre a sa vitre presque aussitôt.
    this.boucleDisposition ??= setInterval(() => void this.lireDisposition(), 500);
    void this.lireDisposition();
    const programme = this.secours ? null : await this.capteur();
    const pid = await this.pidNodeCad();
    if (this.demandes === 0 || this.actif) return;
    if (!programme || !pid) {
      if (!pid) this.o.journal('Écran : processus de NØDE CAD introuvable, capture par NØDE CAD');
      return this.demarrerSecours();
    }
    const p = spawn(programme, ['--pid', String(pid), '--echelle', String(this.o.echelle), '--ips', String(this.o.ips), '--qualite', String(this.o.qualite)], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    p.stdin?.on('error', () => {});
    this.processus = p;
    this.boucleVerrou ??= setInterval(() => void this.surveillerVerrou(), 3000);
    void this.surveillerVerrou();
    this.etat(`capture de la fenêtre de NØDE CAD (processus ${pid})`);
    let tampon: Buffer = Buffer.alloc(0);
    p.stdout.on('data', (morceau: Buffer) => {
      tampon = tampon.length ? Buffer.concat([tampon, morceau]) : morceau;
      while (tampon.length >= 8) {
        if (tampon.toString('ascii', 0, 4) !== 'NVRF') {
          this.o.journal('Écran : flux de capture illisible, arrêt');
          p.kill();
          return;
        }
        const l = tampon.readUInt32LE(4);
        if (tampon.length < 12 + l) break;
        const j = tampon.readUInt32LE(8 + l);
        if (tampon.length < 12 + l + j) break;
        const brut = JSON.parse(tampon.toString('utf8', 8, 8 + l)) as Omit<EnteteImage, 'type'>;
        const octets = Buffer.from(tampon.subarray(12 + l, 12 + l + j));
        tampon = tampon.subarray(12 + l + j);
        if (this.sansImage) clearTimeout(this.sansImage);
        this.sansImage = null;
        // Mac verrouillé : macOS ne capte qu'un fond gris, on ne l'envoie pas.
        if (!this.verrouille) this.recevoir({ entete: { ...brut, type: 'image/jpeg' }, octets });
      }
    });
    let erreurs = '';
    let manuel = false;
    p.stderr.on('data', (d: Buffer) => {
      const texte = d.toString('utf8');
      // L'outil dit si la fenêtre de NØDE CAD est visible sur le Mac (cachée, son image est figée).
      for (const ligne of texte.split('\n')) {
        if (ligne === 'ETAT sans-appli') manuel = true;
        else if (ligne === 'ETAT cachee') {
          this.cachee = true;
          this.demarrerRelais();
          // Le plus souvent, l'outil la remet devant en deux secondes : on ne le dit au casque que si ça dure.
          setTimeout(() => {
            if (!this.cachee || this.processus !== p || this.verrouille) return;
            this.cacheeDite = true;
            this.etat('la fenêtre de NØDE CAD est cachée sur le Mac : image au ralenti');
          }, 4000);
        } else if (ligne === 'ETAT visible') {
          if (this.cacheeDite) this.etat('la fenêtre de NØDE CAD est de nouveau visible');
          this.cachee = false;
          this.cacheeDite = false;
          this.demanderEntiere();
        } else if (ligne) erreurs += `${ligne}\n`;
      }
      void manuel;
    });
    // Aucune image au bout de trois secondes (Mac verrouillé : macOS ne laisse rien capter) : NØDE CAD prend le relais.
    if (this.sansImage) clearTimeout(this.sansImage);
    this.sansImage = setTimeout(() => {
      this.sansImage = null;
      if (this.processus !== p || this.cachee) return;
      this.cachee = true;
      this.etat('pas d’image de la fenêtre de NØDE CAD (Mac verrouillé ?) : image au ralenti');
      this.demarrerRelais();
    }, 3000);
    p.on('exit', (code) => {
      if (this.processus === p) this.processus = null;
      const raison = erreurs.trim().split('\n').at(-1) ?? '';
      if (code === 3) {
        this.o.journal(`Écran : ${raison}`);
        this.etat('capture lente : autorisez « Enregistrement de l’écran » pour le terminal (voir le LISEZ-MOI)');
        this.secours = true;
        if (this.demandes > 0) void this.demarrerSecours();
      } else if (code !== null && this.demandes > 0) {
        this.o.journal(`Écran : capture arrêtée (code ${code}${raison ? ` : ${raison}` : ''}), nouvel essai`);
        this.reessayer(2000);
      }
    });
  }

  /**
   * Une image entière de la fenêtre, faite par NØDE CAD lui-même (ui.screenshot). Elle marche Mac
   * verrouillé, mais pas fenêtre réduite ou sur un autre bureau. macOS (sips) la réduit et la met
   * en JPEG : dix fois moins lourde pour le casque. Renvoie vrai si une image est partie.
   */
  private async imageParNodeCad(): Promise<boolean> {
    const png = path.join(this.o.dossierTemp, 'ecran.png');
    const jpeg = path.join(this.o.dossierTemp, 'ecran.jpg');
    try {
      const r = await this.canal.requete<{ width: number; height: number }>('ui.screenshot', { path: png }, 15_000);
      // La taille en points vient de la vue 3D (lireDisposition) ; à défaut, un écran Retina.
      const taille = this.taille ?? { lp: r.width / 2, hp: r.height / 2 };
      const largeur = Math.min(r.width, Math.round(taille.lp * this.o.echelle));
      const hauteur = Math.round((r.height * largeur) / r.width);
      const n = ++this.numeroRelais;
      try {
        await executer('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(Math.round(this.o.qualite * 100)), '--resampleWidth', String(largeur), png, '--out', jpeg], { timeout: 10_000 });
        this.recevoir({ entete: { n, l: largeur, h: hauteur, lp: taille.lp, hp: taille.hp, type: 'image/jpeg' }, octets: await fsp.readFile(jpeg) });
      } catch {
        // Pas de sips : l'image part telle quelle, en PNG.
        this.recevoir({ entete: { n, l: r.width, h: r.height, lp: taille.lp, hp: taille.hp, type: 'image/png' }, octets: await fsp.readFile(png) });
      }
      this.prevenu = false;
      return true;
    } catch (e) {
      const message = (e as Error).message;
      if (!this.prevenu) {
        this.prevenu = true;
        if (/hidden|no frame/i.test(message)) {
          // NØDE CAD ne dessine plus sa fenêtre : le Mac est verrouillé, ou la fenêtre n'est pas à l'écran.
          const verrou = this.verrouille || (await macVerrouille());
          this.etat(verrou ? 'fenêtres figées : le Mac est verrouillé, déverrouillez-le' : 'fenêtres figées : sur le Mac, montrez la fenêtre de NØDE CAD (réduite ou sur un autre bureau)');
        } else this.o.journal(`Écran : capture par NØDE CAD impossible (${message})`);
      }
      return false;
    }
  }

  /** Repli sans autorisation : NØDE CAD fait lui-même les images, environ trois fois par seconde. */
  private async demarrerSecours(): Promise<void> {
    if (this.boucleSecours || this.demandes === 0) return;
    const tour = async () => {
      if (this.demandes === 0 || !this.canal.relie) {
        this.boucleSecours = null;
        return;
      }
      const ok = await this.imageParNodeCad();
      this.boucleSecours = setTimeout(() => void tour(), ok ? 250 : 1500);
    };
    this.boucleSecours = setTimeout(() => void tour(), 0);
    this.etat('capture par NØDE CAD (lente)');
  }

  /** Relais : la fenêtre est cachée (Mac verrouillé…), la capture ne donne rien ; NØDE CAD donne ses images en attendant. */
  private demarrerRelais(): void {
    if (this.relais || this.boucleSecours || this.demandes === 0) return;
    const tour = async () => {
      if ((!this.cachee && !this.verrouille) || this.demandes === 0 || !this.canal.relie || !this.processus) {
        this.relais = null;
        return;
      }
      const ok = await this.imageParNodeCad();
      this.relais = setTimeout(() => void tour(), ok ? 250 : 1500);
    };
    this.relais = setTimeout(() => void tour(), 0);
  }

  private recevoir(image: ImageEcran): void {
    this.taille = { lp: image.entete.lp, hp: image.entete.hp };
    this.derniereImage = image;
    this.emit('image', image);
  }

  /** Les éléments de l'interface de NØDE CAD dont le nom commence par `prefixe`. */
  private async poignees(prefixe: string): Promise<Poignee[]> {
    const liste = await this.canal.requete<Poignee[]>('ui.handles', { prefix: prefixe }, 10_000);
    return Array.isArray(liste) ? liste.filter((p) => typeof p?.name === 'string' && nombre(p.x) !== null && nombre(p.y) !== null) : [];
  }

  private cliquer(p: { x: number; y: number }): Promise<unknown> {
    return this.canal.requete('ui.click', { x: p.x, y: p.y, button: 'left', double: false }, 10_000);
  }

  /** Ouvre (ou déplie) le panneau de l'assistant de NØDE CAD. Renvoie vrai s'il est là. */
  async ouvrirAgent(): Promise<boolean> {
    for (let essai = 0; essai < 3; essai++) {
      const panneau = await this.poignees('agent_chat');
      if (panneau.some((p) => p.name === 'agent_chat:send')) {
        this.relireBientot();
        return true;
      }
      // Replié : son bouton pour le déplier. Fermé : le bouton de la barre de titre.
      const bouton = panneau.find((p) => p.name === 'agent_chat:unfold') ?? (await this.poignees('titlebar:assistant'))[0];
      if (!bouton) return false;
      await this.cliquer(bouton);
      await pause(350);
    }
    return false;
  }

  /** Écrit un message dans le champ de l'assistant et l'envoie. */
  async envoyerAgent(texte: string): Promise<void> {
    if (!(await this.ouvrirAgent())) throw new Error('panneau de l’assistant introuvable dans NØDE CAD');
    const panneau = await this.poignees('agent_chat');
    const envoi = panneau.find((p) => p.name === 'agent_chat:send');
    if (!envoi) throw new Error('bouton Envoyer introuvable');
    const plus = panneau.find((p) => p.name === 'agent_chat:add');
    // Le champ est juste au-dessus de la rangée des boutons (+, mode, Envoyer).
    await this.cliquer({ x: plus ? (plus.x + envoi.x) / 2 : envoi.x - 150, y: envoi.y - 38 });
    await pause(150);
    for (let i = 0; i < texte.length; i += 300) await this.canal.requete('ui.text', { text: texte.slice(i, i + 300) }, 10_000);
    await pause(150);
    // Le champ a pu grandir : le bouton est relu avant le clic.
    await this.cliquer((await this.poignees('agent_chat:send'))[0] ?? envoi);
    this.relireBientot();
  }

  /** Après un geste du casque : les zones sont relues tout de suite, puis un peu après. */
  private relireBientot(): void {
    for (const ms of [90, 380]) setTimeout(() => void this.lireDisposition(), ms).unref();
  }

  private async lireDisposition(): Promise<void> {
    if (this.demandes === 0 || !this.canal.relie) return;
    try {
      const poignees = await this.canal.requete<Poignee[]>('ui.handles', {}, 10_000);
      const inspection = await this.canal.requete<{ viewport?: number[]; dialog?: { title?: string } | null }>('ui.inspect', {}, 10_000);
      // Taille de la fenêtre en points : celle de la capture, sinon le bord de la vue 3D.
      const v = inspection.viewport;
      const taille = this.taille ?? (v && v.length === 4 ? { lp: v[0] + v[2], hp: v[1] + v[3] } : null);
      if (!taille || !Array.isArray(poignees)) return;
      this.taille ??= taille;
      const propres = poignees.filter((p) => typeof p?.name === 'string' && nombre(p.x) !== null && nombre(p.y) !== null);
      const disposition: Disposition = {
        type: 'disposition',
        lp: taille.lp,
        hp: taille.hp,
        zones: calculerZones(propres, taille.lp, taille.hp),
        dialogue: typeof inspection.dialog?.title === 'string' ? inspection.dialog.title : null,
      };
      const texte = JSON.stringify(disposition);
      if (texte !== this.derniereDisposition) {
        this.derniereDisposition = texte;
        this.disposition = disposition;
        this.emit('disposition', disposition);
      }
    } catch {
      // NØDE CAD occupé : on relira au prochain tour.
    }
  }

  /** Ce que le casque demande de faire dans NØDE CAD, vérifié avant d'être transmis. */
  saisie(m: Record<string, unknown>): void {
    if (!this.canal.relie || !this.taille) return;
    const { lp, hp } = this.taille;
    const point = (cx: string, cy: string): { x: number; y: number } | null => {
      const x = nombre(m[cx]);
      const y = nombre(m[cy]);
      return x !== null && y !== null && x >= 0 && y >= 0 && x <= lp && y <= hp ? { x, y } : null;
    };
    const envoyer = (methode: string, params: object) => {
      this.canal.requete(methode, params, 10_000).catch((e: Error) => this.o.journal(`Écran : ${methode} refusé (${e.message})`));
    };
    switch (m.action) {
      case 'deplacer': {
        const p = point('x', 'y');
        if (!p) return;
        // Au plus un déplacement toutes les 30 ms : le dernier gagne.
        this.mouvement = p;
        this.mouvementPrevu ??= setTimeout(() => {
          this.mouvementPrevu = null;
          if (this.mouvement) envoyer('ui.move', this.mouvement);
          this.mouvement = null;
        }, 30);
        return;
      }
      case 'cliquer': {
        const p = point('x', 'y');
        if (!p) return;
        this.mouvement = null;
        envoyer('ui.click', { ...p, button: m.bouton === 'droit' ? 'right' : 'left', double: m.double === true });
        this.relireBientot();
        return;
      }
      case 'glisser': {
        const a = point('x0', 'y0');
        const b = point('x1', 'y1');
        if (a && b) envoyer('ui.drag', { x0: a.x, y0: a.y, x1: b.x, y1: b.y, steps: 12 });
        this.relireBientot();
        return;
      }
      case 'defiler': {
        const p = point('x', 'y');
        const delta = nombre(m.delta);
        if (p && delta !== null) envoyer('ui.scroll', { ...p, delta: Math.max(-2000, Math.min(2000, delta)), unit: 'point' });
        return;
      }
      case 'texte': {
        // Le texte tapé au clavier du casque arrive d'un coup : par morceaux de 300 signes.
        if (typeof m.texte !== 'string' || m.texte.length === 0 || m.texte.length > 2000) return;
        for (let i = 0; i < m.texte.length; i += 300) envoyer('ui.text', { text: m.texte.slice(i, i + 300) });
        return;
      }
      case 'touche': {
        const t = m.touche;
        if (typeof t !== 'string' || !(TOUCHES.has(t) || /^[A-Z0-9]$/.test(t))) return;
        envoyer('ui.key', { key: t, cmd: m.cmd === true, shift: m.shift === true });
        if (t === 'Enter' || t === 'Escape') this.relireBientot();
        return;
      }
      default:
    }
  }
}
