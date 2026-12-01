// Client du canal de contrôle de NØDE CAD (docs/control-protocol.md dans les sources de NØDE CAD).
//
// - NØDE CAD écoute sur 127.0.0.1 (port 27878 par défaut), une ligne JSON par requête :
//   {"id": 1, "method": "…", "params": {…}}, et répond {"id": 1, "ok": true, "result": …}.
// - La première requête d'une connexion porte le jeton du lancement (« token »). Le jeton est
//   dans <dossier de contrôle>/<port>.token, lisible seulement par l'utilisateur.
// - Après « control.subscribe », l'appli envoie une ligne {"event": "design.changed", …} dès que
//   la conception change (au plus une dizaine par seconde).
//
// Ce client ne fait que lire : il ne change jamais la conception.

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

/** Où trouver NØDE CAD : un port et son jeton. */
export interface Cible {
  port: number;
  jeton: string;
  /** D'où vient le jeton (fichier ou option), pour les messages. */
  origine: string;
}

export interface OptionsCible {
  /** Port du canal de contrôle (sinon celui du fichier « current.port »). */
  port?: number;
  /** Dossier des fichiers de jeton (sinon les dossiers habituels de NØDE CAD). */
  dossier?: string;
  /** Jeton donné à la main (sinon SOLIDCRAFT_CONTROL_TOKEN, sinon le fichier du port). */
  jeton?: string;
}

/** Les dossiers où NØDE CAD écrit ses jetons, le plus probable d'abord. */
export function dossiersControle(dossier?: string): string[] {
  if (dossier) return [dossier];
  const liste: string[] = [];
  const env = process.env.SOLIDCRAFT_CONTROL_DIR;
  if (env) liste.push(env);
  const maison = os.homedir();
  if (process.platform === 'darwin') {
    // « NODE CAD » (l'appli installée) et les copies à part, comme « NODE CAD 0.40 essai ».
    const base = path.join(maison, 'Library', 'Application Support');
    try {
      for (const nom of fs.readdirSync(base)) {
        if (nom.startsWith('NODE CAD')) liste.push(path.join(base, nom, 'control'));
      }
    } catch {
      // Pas de dossier : rien à chercher ici.
    }
  } else if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) liste.push(path.join(process.env.LOCALAPPDATA, 'NODE CAD', 'control'));
  } else {
    const donnees = process.env.XDG_DATA_HOME || path.join(maison, '.local', 'share');
    liste.push(path.join(donnees, 'solidcraft', 'control'));
  }
  return [...new Set(liste)];
}

function lireTexte(fichier: string): string | null {
  try {
    const texte = fs.readFileSync(fichier, 'utf8');
    return texte.length <= 4096 ? texte.trim() : null;
  } catch {
    return null;
  }
}

/** Le numéro de processus d'un fichier « .pid » (son premier nombre). */
function lirePid(fichier: string): number | null {
  const texte = lireTexte(fichier);
  const n = texte ? Number.parseInt(texte, 10) : Number.NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

function processusVivant(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Les NØDE CAD qu'on peut joindre, le plus récent d'abord, ou un message qui dit pourquoi il
 * n'y en a pas. Un jeton laissé par une appli fermée (son processus n'existe plus) est écarté.
 */
export function trouverNodeCad(o: OptionsCible): Cible[] | string {
  const jetonDonne = (o.jeton ?? process.env.SOLIDCRAFT_CONTROL_TOKEN ?? '').trim();
  if (o.port && jetonDonne) return [{ port: o.port, jeton: jetonDonne, origine: 'jeton donné' }];
  const dossiers = dossiersControle(o.dossier);
  const trouves: (Cible & { date: number })[] = [];
  for (const dossier of dossiers) {
    const port = o.port ?? Number.parseInt(lireTexte(path.join(dossier, 'current.port')) ?? '', 10);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    const fichierJeton = path.join(dossier, `${port}.token`);
    const jeton = jetonDonne || lireTexte(fichierJeton);
    if (!jeton) continue;
    const pid = lirePid(path.join(dossier, `${port}.pid`)) ?? (o.port ? null : lirePid(path.join(dossier, 'current.pid')));
    if (pid !== null && !processusVivant(pid)) continue;
    let date = 0;
    try {
      date = fs.statSync(fichierJeton).mtimeMs;
    } catch {
      // Jeton donné à la main : pas de fichier.
    }
    trouves.push({ port, jeton, origine: jetonDonne ? 'jeton donné' : fichierJeton, date });
  }
  if (trouves.length === 0) {
    const ou = dossiers.length ? dossiers.join(', ') : 'aucun dossier connu';
    return o.port
      ? `pas de jeton pour le port ${o.port} (cherché dans ${ou})`
      : `NØDE CAD n'a pas l'air ouvert (aucun canal de contrôle dans ${ou})`;
  }
  trouves.sort((a, b) => b.date - a.date);
  return trouves.map(({ port, jeton, origine }) => ({ port, jeton, origine }));
}

/** Une erreur rendue par NØDE CAD (« ok »: false). */
export class ErreurNodeCad extends Error {
  readonly occupe: boolean;
  readonly enCours: boolean;
  constructor(message: string, reponse: Record<string, unknown>) {
    super(message);
    this.occupe = reponse.busy === true;
    this.enCours = reponse.running === true;
  }
}

interface Attente {
  resoudre: (resultat: unknown) => void;
  rejeter: (erreur: Error) => void;
  minuterie: NodeJS.Timeout;
}

export interface EtatConception {
  document_id: string;
  revision: number;
}

/**
 * La liaison avec NØDE CAD. Événements :
 * - « relie » (cible, état de la conception) une fois abonné ;
 * - « change » (état de la conception) à chaque changement ;
 * - « attente » (message) tant que NØDE CAD est introuvable ou fermé.
 * Elle se reconnecte seule (toutes les 2 s) et relit le jeton à chaque fois, car un nouveau
 * lancement de NØDE CAD en fait un nouveau.
 */
export class CanalNodeCad extends EventEmitter {
  private prise: net.Socket | null = null;
  private tampon = '';
  private prochainId = 1;
  private attentes = new Map<number, Attente>();
  private relance: NodeJS.Timeout | null = null;
  private arrete = false;
  private dernierMessage = '';
  private readonly options: OptionsCible;
  cible: Cible | null = null;

  constructor(options: OptionsCible) {
    super();
    this.options = options;
  }

  demarrer(): void {
    this.arrete = false;
    void this.connecter();
  }

  arreter(): void {
    this.arrete = true;
    if (this.relance) clearTimeout(this.relance);
    this.prise?.destroy();
  }

  get relie(): boolean {
    return this.prise !== null && this.cible !== null;
  }

  private attendre(message: string): void {
    if (message !== this.dernierMessage) {
      this.dernierMessage = message;
      this.emit('attente', message);
    }
    if (!this.arrete && !this.relance) {
      this.relance = setTimeout(() => {
        this.relance = null;
        void this.connecter();
      }, 2000);
    }
  }

  private async connecter(): Promise<void> {
    if (this.arrete) return;
    const cibles = trouverNodeCad(this.options);
    if (typeof cibles === 'string') return this.attendre(cibles);
    let derniere = '';
    for (const cible of cibles) {
      try {
        await this.ouvrir(cible);
        return;
      } catch (e) {
        derniere = `NØDE CAD (port ${cible.port}) : ${(e as Error).message}`;
      }
    }
    this.attendre(derniere);
  }

  /** Ouvre la connexion et s'abonne aux changements ; échoue si le jeton est refusé. */
  private ouvrir(cible: Cible): Promise<void> {
    return new Promise((resoudre, rejeter) => {
      const prise = net.connect({ host: '127.0.0.1', port: cible.port });
      let abonne = false;
      prise.setNoDelay(true);
      prise.setEncoding('utf8');
      prise.on('connect', () => {
        this.prise = prise;
        this.tampon = '';
        this.envoyer('control.subscribe', {}, cible.jeton, 15_000)
          .then((etat) => {
            abonne = true;
            this.cible = cible;
            this.dernierMessage = '';
            resoudre();
            this.emit('relie', cible, etat as EtatConception);
          })
          .catch((e: Error) => {
            prise.destroy();
            rejeter(e);
          });
      });
      prise.on('data', (morceau: string) => this.lire(morceau));
      prise.on('error', (e) => {
        if (!abonne) rejeter(new Error(e.message));
      });
      prise.on('close', () => {
        if (this.prise === prise) this.prise = null;
        for (const [, a] of this.attentes) {
          clearTimeout(a.minuterie);
          a.rejeter(new Error('connexion fermée'));
        }
        this.attentes.clear();
        if (abonne) {
          this.cible = null;
          this.attendre('NØDE CAD a fermé la connexion (appli quittée ?)');
        } else {
          rejeter(new Error('connexion fermée avant la réponse'));
        }
      });
    });
  }

  private lire(morceau: string): void {
    this.tampon += morceau;
    let fin: number;
    while ((fin = this.tampon.indexOf('\n')) >= 0) {
      const ligne = this.tampon.slice(0, fin).trim();
      this.tampon = this.tampon.slice(fin + 1);
      if (!ligne) continue;
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(ligne) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (typeof message.event === 'string') {
        if (message.event === 'design.changed') this.emit('change', message.params as EtatConception);
        continue;
      }
      const id = typeof message.id === 'number' ? message.id : null;
      const attente = id === null ? undefined : this.attentes.get(id);
      if (!attente || id === null) continue;
      this.attentes.delete(id);
      clearTimeout(attente.minuterie);
      if (message.ok === true) attente.resoudre(message.result);
      else attente.rejeter(new ErreurNodeCad(String(message.error ?? 'erreur inconnue'), message));
    }
  }

  private envoyer(methode: string, params: object, jeton: string | null, delaiMs: number): Promise<unknown> {
    const prise = this.prise;
    if (!prise) return Promise.reject(new Error('NØDE CAD n’est pas relié'));
    const id = this.prochainId++;
    const requete: Record<string, unknown> = { id, method: methode, params };
    if (jeton) requete.token = jeton;
    return new Promise((resoudre, rejeter) => {
      const minuterie = setTimeout(() => {
        this.attentes.delete(id);
        rejeter(new Error(`pas de réponse à ${methode} après ${Math.round(delaiMs / 1000)} s`));
      }, delaiMs);
      this.attentes.set(id, { resoudre, rejeter, minuterie });
      prise.write(`${JSON.stringify(requete)}\n`);
    });
  }

  /** Une requête sur la connexion déjà ouverte (le jeton est passé avec l'abonnement). */
  requete<T = unknown>(methode: string, params: object = {}, delaiMs = 120_000): Promise<T> {
    return this.envoyer(methode, params, null, delaiMs) as Promise<T>;
  }

  /**
   * Une requête qui peut durer plus d'une minute (l'export d'une grande maquette, surtout quand
   * NØDE CAD est en arrière-plan : macOS le ralentit alors beaucoup). Au bout d'une minute,
   * NØDE CAD répond « encore en cours » et continue son travail : on attend sa fin en lui
   * demandant `control.pending` sur la même connexion, au lieu de relancer la commande.
   * Renvoie le résultat, ou null si NØDE CAD a fini sans le redonner.
   */
  async requeteLongue<T = unknown>(methode: string, params: object = {}, delaiMs = 900_000, pauseMs = 1500): Promise<T | null> {
    const fin = Date.now() + delaiMs;
    try {
      return await this.requete<T>(methode, params, delaiMs);
    } catch (e) {
      if (!(e instanceof ErreurNodeCad) || !(e.enCours || /still running/i.test(e.message))) throw e;
    }
    for (;;) {
      await new Promise((suite) => setTimeout(suite, pauseMs));
      const r = await this.requete<{ pending?: unknown; done?: boolean; lost?: boolean; reply?: unknown }>('control.pending', {}, 120_000);
      if (r.pending === null || r.pending === undefined) return null;
      if (r.lost === true) throw new Error(`la réponse de NØDE CAD à ${methode} s’est perdue`);
      if (r.done === true) {
        // La réponse d'origine : { ok, result } ou { ok: false, error }.
        const reponse = (r.reply ?? null) as Record<string, unknown> | null;
        if (reponse && reponse.ok === false) throw new ErreurNodeCad(String(reponse.error ?? 'erreur inconnue'), reponse);
        return ((reponse && 'result' in reponse ? reponse.result : reponse) ?? null) as T | null;
      }
      if (Date.now() > fin) throw new Error(`NØDE CAD n’a pas fini ${methode} après ${Math.round(delaiMs / 1000)} s`);
    }
  }
}
