// Le paquet binaire qui porte la pièce jusqu'au casque, par WebSocket.
//
//   octets 0-3  « NVR1 »
//   octets 4-7  longueur L de l'en-tête (entier 32 bits, petit-boutiste, multiple de 4)
//   L octets    en-tête JSON (UTF-8, complété par des espaces)
//   puis        les données, chaque bloc aligné sur 4 octets ; les positions dans l'en-tête
//               ([début, longueur] en octets) comptent depuis le début des données.
//
// Chaque corps a une clé (empreinte de sa forme et de sa couleur). Un corps que le casque a déjà
// (même clé dans la pièce précédente) part sans ses données : « donnees »: null.
// La page lit ce paquet dans page/reception.js (decoderPiece).

import { createHash } from 'node:crypto';
import type { CorpsMaillage, Point } from './obj.ts';
import type { Etape } from './fonctions.ts';

export interface CorpsCle extends CorpsMaillage {
  cle: string;
}

/** Un paramètre de la conception, que le casque peut régler avec un curseur. */
export interface Parametre {
  nom: string;
  /** Valeur en mm, en degrés ou sans unité. */
  valeur: number;
  unite: string;
  expression: string;
  /** Pour une cote de fonction : ce qu'on affiche (« Cylinder1 · Rayon ») et sa fonction. */
  libelle?: string;
  fonction?: string;
}

export interface InfoPiece {
  /** Révision de la conception dans NØDE CAD (null pour un fichier). */
  revision: number | null;
  document: string | null;
  nom: string;
  /** Les paramètres numériques de l'utilisateur (vide pour un fichier). */
  parametres?: Parametre[];
  /** Le casque peut-il changer la conception (paramètres, clics) ? */
  modifiable?: boolean;
  /** Nombre d'étapes qu'on peut annuler et rétablir dans NØDE CAD. */
  annulable?: number;
  retablissable?: number;
  /** L'arbre de construction : ses étapes, et combien sont actives (le marqueur de NØDE CAD). */
  arbre?: { marqueur: number; etapes: Etape[] };
  /**
   * Pièce trop lourde pour le casque : `simplifies` corps ont été simplifiés et, en dernier
   * recours, `laisses` petits corps sont restés de côté. `triangles` : le total d'origine ;
   * `envoyes` : les triangles qui partent au casque.
   */
  allegee?: { laisses: number; triangles: number; simplifies: number; envoyes: number };
}

export const MAGIE = 'NVR1';

/**
 * Une image de la fenêtre de NØDE CAD : « NVRE », longueur L (u32), L octets d'en-tête JSON
 * (complété par des espaces), puis l'image (JPEG ou PNG). Lu par page/reception.js.
 */
export function encoderImage(entete: object, octets: Uint8Array): Buffer {
  let json = Buffer.from(JSON.stringify(entete), 'utf8');
  const bourrage = (4 - (json.length % 4)) % 4;
  if (bourrage) json = Buffer.concat([json, Buffer.alloc(bourrage, 0x20)]);
  const tete = Buffer.alloc(8);
  tete.write('NVRE', 0, 'ascii');
  tete.writeUInt32LE(json.length, 4);
  return Buffer.concat([tete, json, octets]);
}

/** L'empreinte d'un corps : la même forme, la même couleur et le même nom donnent la même clé. */
export function cleDuCorps(c: CorpsMaillage): string {
  const h = createHash('sha1');
  h.update(c.nom);
  h.update(JSON.stringify([c.couleur, c.opacite]));
  for (const t of [c.positions, c.normales, c.indices, c.aretes]) h.update(new Uint8Array(t.buffer, t.byteOffset, t.byteLength));
  return h.digest('base64url').slice(0, 22);
}

export function avecCles(corps: CorpsMaillage[]): CorpsCle[] {
  return corps.map((c) => ({ ...c, cle: cleDuCorps(c) }));
}

/** La boîte qui englobe tous les corps (mm), ou null sans corps. */
export function boiteGlobale(corps: CorpsMaillage[]): { min: Point; max: Point } | null {
  if (corps.length === 0) return null;
  const min: Point = [Infinity, Infinity, Infinity];
  const max: Point = [-Infinity, -Infinity, -Infinity];
  for (const c of corps) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], c.min[a]);
      max[a] = Math.max(max[a], c.max[a]);
    }
  }
  return { min, max };
}

/** Le paquet d'une pièce ; les corps dont la clé est dans `connus` partent sans données. */
export function encoderPiece(info: InfoPiece, corps: CorpsCle[], connus: ReadonlySet<string> = new Set()): Buffer {
  const blocs: Uint8Array[] = [];
  let decalage = 0;
  const ajouter = (t: ArrayBufferView): [number, number] => {
    const octets = new Uint8Array(t.buffer, t.byteOffset, t.byteLength);
    const debut = decalage;
    blocs.push(octets);
    decalage += octets.byteLength;
    const bourrage = (4 - (decalage % 4)) % 4;
    if (bourrage) {
      blocs.push(new Uint8Array(bourrage));
      decalage += bourrage;
    }
    return [debut, octets.byteLength];
  };
  const liste = corps.map((c) => ({
    cle: c.cle,
    nom: c.nom,
    couleur: c.couleur,
    opacite: c.opacite,
    sommets: c.positions.length / 3,
    triangles: c.triangles,
    min: c.min,
    max: c.max,
    donnees: connus.has(c.cle)
      ? null
      : {
          positions: ajouter(c.positions),
          normales: ajouter(c.normales),
          indices: [...ajouter(c.indices), c.indices instanceof Uint16Array ? 16 : 32],
          aretes: ajouter(c.aretes),
        },
  }));
  const entete = { type: 'piece', ...info, unites: 'mm', boite: boiteGlobale(corps), corps: liste };
  let json = Buffer.from(JSON.stringify(entete), 'utf8');
  const bourrage = (4 - (json.length % 4)) % 4;
  if (bourrage) json = Buffer.concat([json, Buffer.alloc(bourrage, 0x20)]);
  const tete = Buffer.alloc(8);
  tete.write(MAGIE, 0, 'ascii');
  tete.writeUInt32LE(json.length, 4);
  return Buffer.concat([tete, json, ...blocs]);
}
