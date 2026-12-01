// Lecture de l'export OBJ de NØDE CAD (file.export_obj) : un objet « o » par corps, la couleur
// du corps dans la bibliothèque de matières (.mtl, « Kd »), des sommets soudés et une normale par
// coin de triangle, qui reste vive aux arêtes entre faces.
//
// Le résultat est prêt pour three.js : sommets uniques (position + normale), indices, et les
// arêtes vives (là où les deux faces d'une arête n'ont pas la même normale), à tracer en noir
// comme dans un logiciel de CAO. Les coordonnées restent en millimètres, Z vers le haut.
//
// Une grosse maquette (plus d'un gigaoctet, des millions de triangles) se lit par morceaux
// (lireObjFichier), puis ses corps trop finement maillés sont simplifiés pour le casque
// (repartirBudget, simplifierCorps).

import fs from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

export type Rgb = [number, number, number];
export type Point = [number, number, number];

export interface Materiau {
  couleur: Rgb;
  opacite: number;
}

export interface CorpsMaillage {
  nom: string;
  /** Couleur sRGB entre 0 et 1, ou null quand le corps n'en a pas (couleur par défaut). */
  couleur: Rgb | null;
  opacite: number;
  /** x, y, z par sommet, en mm. */
  positions: Float32Array;
  /** Normale par sommet, entiers sur 32767. */
  normales: Int16Array;
  indices: Uint16Array | Uint32Array;
  /** Segments des arêtes vives : deux points (6 nombres) par segment, en mm. */
  aretes: Float32Array;
  triangles: number;
  min: Point;
  max: Point;
  /**
   * Interne au pont (ne part pas au casque) : pour chaque sommet, le numéro de son sommet soudé
   * d'origine. Deux sommets au même endroit avec deux normales ont le même numéro : c'est ce qui
   * permet de retrouver les triangles voisins quand on simplifie le corps.
   */
  soudes?: Uint32Array;
}

/**
 * Allège une pièce trop lourde pour le casque : on garde les corps les plus grands, dans l'ordre,
 * tant que le total de triangles tient dans `max` ; les petits (visserie, détails) restent de
 * côté. Le plus grand corps est toujours gardé. `max` à 0 : pas de limite.
 */
export function allegerCorps<T extends { triangles: number; min: Point; max: Point }>(corps: T[], max: number): { gardes: T[]; laisses: number; triangles: number } {
  const total = corps.reduce((s, c) => s + c.triangles, 0);
  if (max <= 0 || total <= max) return { gardes: corps, laisses: 0, triangles: total };
  const taille = (c: T) => Math.hypot(c.max[0] - c.min[0], c.max[1] - c.min[1], c.max[2] - c.min[2]);
  const ordre = corps.map((c, i) => ({ c, i, t: taille(c) })).sort((a, b) => b.t - a.t);
  const garde = new Set<number>();
  let triangles = 0;
  for (const { c, i } of ordre) {
    if (garde.size > 0 && triangles + c.triangles > max) continue;
    garde.add(i);
    triangles += c.triangles;
  }
  return { gardes: corps.filter((_, i) => garde.has(i)), laisses: corps.length - garde.size, triangles };
}

/**
 * Partage un budget de triangles entre les corps d'une pièce trop lourde : rend le plafond de
 * chaque corps. Un corps a droit à `c × sa taille` triangles (la diagonale de sa boîte, en mm),
 * et jamais moins que `plancher` ; `c` est le plus grand qui fait tenir le total dans le budget.
 * Un corps déjà sous son plafond le garde tel quel (plafond = ses triangles) : seuls les corps
 * maillés trop finement pour leur taille sont à simplifier. Budget à 0 : pas de limite.
 * Quand les planchers seuls dépassent le budget (des milliers de petits corps), le total des
 * plafonds le dépasse aussi.
 */
export function repartirBudget(corps: readonly { triangles: number; min: Point; max: Point }[], budget: number, plancher = 300): number[] {
  const total = corps.reduce((s, c) => s + c.triangles, 0);
  if (budget <= 0 || total <= budget) return corps.map((c) => c.triangles);
  const poids = corps.map((c) => Math.hypot(c.max[0] - c.min[0], c.max[1] - c.min[1], c.max[2] - c.min[2]) || 0);
  const plafond = (k: number, c: number) => Math.min(corps[k].triangles, Math.max(plancher, Math.floor(c * poids[k])));
  const somme = (c: number) => corps.reduce((s, _, k) => s + plafond(k, c), 0);
  // Au-dessus de `haut`, plus aucun corps n'est plafonné : le total dépasse le budget.
  let bas = 0;
  let haut = corps.reduce((m, c, k) => (poids[k] > 0 ? Math.max(m, (c.triangles + 1) / poids[k]) : m), 0);
  for (let tour = 0; tour < 60 && somme(bas) <= budget; tour++) {
    const milieu = (bas + haut) / 2;
    if (somme(milieu) <= budget) bas = milieu;
    else haut = milieu;
  }
  return corps.map((_, k) => plafond(k, bas));
}

/** Un écart permis au simplificateur de mille fois la taille du corps : autant dire aucune limite. */
const ECART_SANS_LIMITE = 1000;

/**
 * Simplifie un corps jusqu'à `cible` triangles environ (meshoptimizer). Les sommets gardés ne
 * bougent pas et gardent leur normale d'origine, celle de la vraie surface ; ceux qui ne servent
 * plus sont retirés, et les arêtes vives sont cherchées de nouveau sur le maillage simplifié, avec
 * la même règle qu'à la lecture. On vise un nombre de triangles, pas un écart : un joint fin de
 * quelques millimètres reste là, avec moins de triangles. Un corps déjà sous la cible est rendu
 * tel quel.
 */
export async function simplifierCorps(c: CorpsMaillage, cible: number, angleAretes = 5): Promise<CorpsMaillage> {
  cible = Math.max(1, Math.floor(cible));
  if (c.triangles <= cible) return c;
  await MeshoptSimplifier.ready;
  const ns = c.positions.length / 3;
  const indices = c.indices instanceof Uint32Array ? c.indices : Uint32Array.from(c.indices);
  const attributs = new Float32Array(3 * ns);
  for (let q = 0; q < attributs.length; q++) attributs[q] = c.normales[q] / 32767;
  // D'abord en gardant les arêtes vives : un sommet à deux normales ne glisse que le long de son
  // arête. Là, aucune limite d'écart : la forme ne peut pas s'abîmer beaucoup, et on vise le
  // nombre de triangles. Si le maillage reste bloqué à plus de 10 % au-dessus de la cible (des
  // facettes sans normales lisses, où tout sommet est sur une arête), un second essai peut passer
  // les arêtes, avec un écart d'au plus 1 % de la taille du corps : sans cette limite, une roue
  // dentée finirait en galet. Un corps aux nombreuses petites faces planes peut donc rester
  // au-dessus de sa cible.
  let garde: Uint32Array | null = null;
  for (const [drapeaux, ecart] of [[[], ECART_SANS_LIMITE], [['Permissive'], 0.01]] as const) {
    const [essai] = MeshoptSimplifier.simplifyWithAttributes(indices, c.positions, 3, attributs, 3, [1, 1, 1], null, 3 * cible, ecart, [...drapeaux]);
    if (essai.length > 0 && (!garde || essai.length < garde.length)) garde = essai;
    if (garde && garde.length <= 3 * cible * 1.1) break;
  }
  if (!garde || garde.length >= indices.length) return c;

  // Les sommets qui servent encore, dans leur ordre d'origine.
  const numero = new Int32Array(ns).fill(-1);
  for (let q = 0; q < garde.length; q++) numero[garde[q]] = 0;
  let ns2 = 0;
  for (let q = 0; q < ns; q++) if (numero[q] === 0) numero[q] = ns2++;
  const soudesAvant = c.soudes && c.soudes.length === ns ? c.soudes : MeshoptSimplifier.generatePositionRemap(c.positions, 3);
  const positions = new Float32Array(3 * ns2);
  const normales = new Int16Array(3 * ns2);
  const soudes = new Uint32Array(ns2);
  for (let q = 0; q < ns; q++) {
    const q2 = numero[q];
    if (q2 < 0) continue;
    for (let a = 0; a < 3; a++) {
      positions[3 * q2 + a] = c.positions[3 * q + a];
      normales[3 * q2 + a] = c.normales[3 * q + a];
    }
    soudes[q2] = soudesAvant[q];
  }
  const t = garde.length / 3;
  const indices2 = ns2 <= 65535 ? new Uint16Array(3 * t) : new Uint32Array(3 * t);
  // Par coin : son sommet soudé et sa normale, pour retrouver les arêtes vives.
  const soude = new Uint32Array(3 * t);
  const cn = new Float32Array(9 * t);
  for (let q = 0; q < 3 * t; q++) {
    const s = numero[garde[q]];
    indices2[q] = s;
    soude[q] = soudes[s];
    for (let a = 0; a < 3; a++) cn[3 * q + a] = normales[3 * s + a] / 32767;
  }
  const min: Point = [Infinity, Infinity, Infinity];
  const max: Point = [-Infinity, -Infinity, -Infinity];
  for (let q = 0; q < positions.length; q += 3) {
    for (let a = 0; a < 3; a++) {
      const x = positions[q + a];
      if (x < min[a]) min[a] = x;
      if (x > max[a]) max[a] = x;
    }
  }
  const cosSeuil = Math.cos((angleAretes * Math.PI) / 180);
  return { ...c, positions, normales, indices: indices2, aretes: aretesVives(t, soude, cn, cosSeuil, positions, indices2), triangles: t, min, max, soudes };
}

/** Les couleurs d'une bibliothèque de matières (.mtl), par nom de matière. */
export function lireMtl(texte: string): Map<string, Materiau> {
  const materiaux = new Map<string, Materiau>();
  let courant: Materiau | null = null;
  for (const brute of texte.split(/\r?\n/)) {
    const ligne = brute.trim();
    if (ligne.startsWith('newmtl ')) {
      courant = { couleur: [0.75, 0.75, 0.75], opacite: 1 };
      materiaux.set(ligne.slice(7).trim(), courant);
    } else if (courant && ligne.startsWith('Kd ')) {
      const v = ligne.slice(3).trim().split(/\s+/).map(Number);
      if (v.length >= 3 && v.slice(0, 3).every(Number.isFinite)) courant.couleur = [v[0], v[1], v[2]];
    } else if (courant && ligne.startsWith('d ')) {
      const d = Number(ligne.slice(2).trim());
      if (Number.isFinite(d)) courant.opacite = Math.min(1, Math.max(0, d));
    } else if (courant && ligne.startsWith('Tr ')) {
      const t = Number(ligne.slice(3).trim());
      if (Number.isFinite(t)) courant.opacite = Math.min(1, Math.max(0, 1 - t));
    }
  }
  return materiaux;
}

interface CorpsEnCours {
  nom: string;
  materiau: string | null;
  /** Index (base 0) des sommets soudés, 3 par triangle. */
  fv: Int32Array;
  /** Index (base 0) des normales, 3 par triangle ; -1 quand le coin n'en a pas. */
  fn: Int32Array;
  /** Nombre de coins déjà écrits dans `fv` et `fn`. */
  n: number;
}

/** Lit un entier d'index OBJ (base 1, négatif = compté depuis la fin) ; NaN si illisible. */
function indexObj(texte: string, total: number): number {
  if (!texte) return Number.NaN;
  const n = Number.parseInt(texte, 10);
  if (!Number.isInteger(n) || n === 0) return Number.NaN;
  return n > 0 ? n - 1 : total + n;
}

/** Une copie du texte qui ne retient pas le grand morceau de fichier d'où il a été découpé. */
const copie = (texte: string): string => Buffer.from(texte, 'utf8').toString('utf8');

/** Mélange deux entiers en un numéro de case (tables à adressage ouvert). */
function melange(a: number, b: number): number {
  let h = (Math.imul(a, 0x9e3779b1) + Math.imul(b, 0x85ebca77)) | 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 13;
  return h;
}

/** La plus petite puissance de deux au moins égale à `n` (16 au moins). */
function puissanceDeDeux(n: number): number {
  let p = 16;
  while (p < n) p *= 2;
  return p;
}

/**
 * Le lecteur d'OBJ, ligne par ligne. Les sommets et les normales du fichier (index globaux) sont
 * dans des tableaux typés qui doublent quand ils sont pleins. Un corps est terminé dès que le
 * suivant commence : ses listes de faces ne restent pas en mémoire.
 */
class LecteurObj {
  materiaux: Map<string, Materiau>;
  cosSeuil: number;
  vs = new Float64Array(3 * 1024);
  /** Nombre de coordonnées écrites dans `vs` (3 par sommet). */
  nvs = 0;
  vns = new Float64Array(3 * 1024);
  nvns = 0;
  courant: CorpsEnCours | null = null;
  /** Nombre de corps commencés, vides compris (pour le nom « Corps 3 »). */
  commences = 0;
  finis: CorpsMaillage[] = [];
  /** Les coins de la face en cours de lecture (chemin rapide). */
  coinsV: number[] = [];
  coinsN: number[] = [];
  /** Les trois nombres de la ligne en cours de lecture (chemin rapide). */
  trois: [number, number, number] = [0, 0, 0];

  constructor(materiaux: Map<string, Materiau>, angleAretes: number) {
    this.materiaux = materiaux;
    this.cosSeuil = Math.cos((angleAretes * Math.PI) / 180);
  }

  nouveau(nom: string): CorpsEnCours {
    this.terminer();
    this.commences++;
    this.courant = { nom, materiau: null, fv: new Int32Array(3 * 256), fn: new Int32Array(3 * 256), n: 0 };
    return this.courant;
  }

  /** Termine le corps en cours : son maillage est prêt, ses listes de faces sont lâchées. */
  terminer(): void {
    const c = this.courant;
    this.courant = null;
    if (c && c.n > 0) this.finis.push(finir(c, this.vs, this.vns, this.materiaux, this.cosSeuil));
  }

  /**
   * Lit les lignes de `texte`. Avec `dernier`, tout est lu (la dernière ligne peut finir sans
   * retour à la ligne) ; sinon la ligne inachevée de la fin est laissée : la fonction rend
   * l'endroit où elle commence, à relire avec la suite du fichier.
   */
  avaler(texte: string, dernier: boolean): number {
    const n = texte.length;
    let i = 0;
    while (i < n) {
      let fin = texte.indexOf('\n', i);
      if (fin < 0) {
        if (!dernier) return i;
        fin = n;
      }
      const c0 = texte.charCodeAt(i);
      const c1 = texte.charCodeAt(i + 1);
      if (c0 === 118 /* v */ && (c1 === 32 || c1 === 9)) {
        const p = this.troisNombres(texte, i + 2, fin);
        if (this.nvs + 3 > this.vs.length) this.vs = grandirF64(this.vs);
        this.vs[this.nvs++] = p[0];
        this.vs[this.nvs++] = p[1];
        this.vs[this.nvs++] = p[2];
      } else if (c0 === 118 && c1 === 110 /* n */) {
        const p = this.troisNombres(texte, i + 3, fin);
        if (this.nvns + 3 > this.vns.length) this.vns = grandirF64(this.vns);
        this.vns[this.nvns++] = p[0];
        this.vns[this.nvns++] = p[1];
        this.vns[this.nvns++] = p[2];
      } else if (c0 === 102 /* f */ && (c1 === 32 || c1 === 9)) {
        this.face(this.courant ?? this.nouveau('Pièce'), texte, i + 2, fin);
      } else if (c0 === 111 /* o */ && (c1 === 32 || c1 === 9)) {
        this.nouveau(copie(texte.slice(i + 2, fin).trim()) || `Corps ${this.commences + 1}`);
      } else if (c0 === 117 /* u */ && texte.startsWith('usemtl', i)) {
        const c = this.courant ?? this.nouveau('Pièce');
        c.materiau ??= copie(texte.slice(i + 6, fin).trim());
      }
      i = fin + 1;
    }
    return n;
  }

  /**
   * Les trois premiers nombres de la ligne, entre `debut` et `fin`. Le chemin rapide ne prend que
   * des mots séparés par des espaces ; tout autre cas repasse par le découpage général, pour
   * rendre exactement les mêmes nombres.
   */
  troisNombres(texte: string, debut: number, fin: number): [number, number, number] {
    const p = this.trois;
    let i = debut;
    let k = 0;
    while (k < 3) {
      let c = i < fin ? texte.charCodeAt(i) : -1;
      while (c === 32 || c === 9 || c === 13) c = ++i < fin ? texte.charCodeAt(i) : -1;
      const a = i;
      while (c > 32 && c < 127) c = ++i < fin ? texte.charCodeAt(i) : -1;
      // Un caractère rare (autre blanc, accent) ou pas assez de mots : découpage général.
      if (i === a || !(c === -1 || c === 32 || c === 9 || c === 13)) break;
      p[k++] = Number(texte.slice(a, i));
    }
    if (k < 3) {
      const mots = texte.slice(debut, fin).trim().split(/\s+/);
      p[0] = Number(mots[0]);
      p[1] = Number(mots[1]);
      p[2] = Number(mots[2]);
    }
    return p;
  }

  /** Une face : ses coins « sommet/texture/normale », découpés en éventail. */
  face(c: CorpsEnCours, texte: string, debut: number, fin: number): void {
    const totalV = this.nvs / 3;
    const totalN = this.nvns / 3;
    let v = this.coinsV;
    let nn = this.coinsN;
    v.length = 0;
    nn.length = 0;
    // Chemin rapide : des coins « 12 », « 12/5 », « 12//7 » ou « 12/5/7 » séparés par des espaces.
    let simple = true;
    let i = debut;
    while (i < fin) {
      let ch = texte.charCodeAt(i);
      if (ch === 32 || ch === 9 || ch === 13) {
        i++;
        continue;
      }
      // Le sommet.
      const a = i;
      let vi = 0;
      while (ch >= 48 && ch <= 57) {
        vi = vi * 10 + (ch - 48);
        ch = ++i < fin ? texte.charCodeAt(i) : -1;
      }
      if (i === a || i - a > 15) {
        simple = false;
        break;
      }
      // La texture (ignorée) et la normale.
      let ni = 0;
      let barres = 0;
      while (ch === 47 /* / */ && barres < 2) {
        barres++;
        const b = ++i;
        ch = i < fin ? texte.charCodeAt(i) : -1;
        let x = 0;
        while (ch >= 48 && ch <= 57) {
          x = x * 10 + (ch - 48);
          ch = ++i < fin ? texte.charCodeAt(i) : -1;
        }
        // Seule la texture peut être vide (« 12//7 »).
        if (i - b > 15 || (i === b && barres === 2)) simple = false;
        if (barres === 2) ni = x;
      }
      if (!simple || !(ch === -1 || ch === 32 || ch === 9 || ch === 13)) {
        simple = false;
        break;
      }
      // Les index commencent à 1 ; zéro ou hors du fichier : le coin est sauté (sommet) ou sans normale.
      if (vi < 1 || vi > totalV) continue;
      v.push(vi - 1);
      nn.push(barres === 2 && ni >= 1 && ni <= totalN ? ni - 1 : -1);
    }
    if (!simple) {
      // Cas général (index négatifs, écritures rares).
      v = [];
      nn = [];
      for (const coin of texte.slice(debut, fin).trim().split(/\s+/)) {
        const parts = coin.split('/');
        const vi = indexObj(parts[0], totalV);
        if (!(vi >= 0 && vi < totalV)) continue;
        const ni = parts.length >= 3 ? indexObj(parts[2], totalN) : Number.NaN;
        v.push(vi);
        nn.push(ni >= 0 && ni < totalN ? ni : -1);
      }
    }
    // Polygones découpés en éventail.
    for (let k = 1; k + 1 < v.length; k++) {
      if (c.n + 3 > c.fv.length) {
        c.fv = grandirI32(c.fv);
        c.fn = grandirI32(c.fn);
      }
      c.fv[c.n] = v[0];
      c.fv[c.n + 1] = v[k];
      c.fv[c.n + 2] = v[k + 1];
      c.fn[c.n] = nn[0];
      c.fn[c.n + 1] = nn[k];
      c.fn[c.n + 2] = nn[k + 1];
      c.n += 3;
    }
  }

  /** La fin du fichier : le dernier corps est terminé, tous les corps sont rendus. */
  fin(): CorpsMaillage[] {
    this.terminer();
    return this.finis;
  }
}

function grandirF64(t: Float64Array) {
  const g = new Float64Array(t.length * 2);
  g.set(t);
  return g;
}

function grandirF32(t: Float32Array) {
  const g = new Float32Array(t.length * 2);
  g.set(t);
  return g;
}

function grandirI32(t: Int32Array) {
  const g = new Int32Array(t.length * 2);
  g.set(t);
  return g;
}

/**
 * Les corps d'un fichier OBJ. `angleAretes` (degrés) : au-delà de cet écart entre les normales
 * des deux faces d'une arête, l'arête est tracée.
 */
export function lireObj(texte: string, materiaux: Map<string, Materiau> = new Map(), angleAretes = 5): CorpsMaillage[] {
  const lecteur = new LecteurObj(materiaux, angleAretes);
  lecteur.avaler(texte, true);
  return lecteur.fin();
}

/**
 * Les corps d'un fichier OBJ, lu par morceaux : le même résultat que `lireObj`, sans jamais
 * tenir tout le fichier dans une chaîne (une maquette de plus d'un gigaoctet passe).
 * `morceau` : le nombre d'octets lus à la fois.
 */
export async function lireObjFichier(fichier: string, materiaux: Map<string, Materiau> = new Map(), angleAretes = 5, morceau = 4 << 20): Promise<CorpsMaillage[]> {
  const lecteur = new LecteurObj(materiaux, angleAretes);
  // Le décodeur garde pour le morceau suivant un caractère accentué coupé en deux.
  const decodeur = new StringDecoder('utf8');
  let reste = '';
  for await (const octets of fs.createReadStream(fichier, { highWaterMark: morceau })) {
    const texte = reste + decodeur.write(octets as Buffer);
    reste = texte.slice(lecteur.avaler(texte, false));
  }
  lecteur.avaler(reste + decodeur.end(), true);
  return lecteur.fin();
}

function finir(c: CorpsEnCours, vs: Float64Array, vns: Float64Array, materiaux: Map<string, Materiau>, cosSeuil: number): CorpsMaillage {
  const t = c.n / 3;
  const { fv, fn } = c;
  // Normale de chaque coin (unitaire), pour les sommets et pour trouver les arêtes vives.
  const cn = new Float32Array(t * 9);
  // Les sommets déjà faits, retrouvés par leur paire (sommet soudé, normale). Une table à
  // adressage ouvert sur des tableaux typés : bien plus rapide qu'une Map pour des millions de
  // sommets. Une case porte le numéro du sommet + 1 (0 : case libre).
  let taille = puissanceDeDeux(2 * t);
  let table = new Int32Array(taille);
  let place = Math.max(16, t);
  let pos = new Float32Array(3 * place);
  let nor = new Int16Array(3 * place);
  let soudes = new Uint32Array(place);
  let numN = new Int32Array(place);
  let ns = 0;
  const idx = new Uint32Array(t * 3);
  for (let k = 0; k < t; k++) {
    let face: Point | null = null;
    for (let j = 0; j < 3; j++) {
      const v = fv[3 * k + j];
      const ni = fn[3 * k + j];
      let nx: number;
      let ny: number;
      let nz: number;
      if (ni >= 0) {
        nx = vns[3 * ni];
        ny = vns[3 * ni + 1];
        nz = vns[3 * ni + 2];
      } else {
        face ??= normaleFace(vs, fv[3 * k], fv[3 * k + 1], fv[3 * k + 2]);
        [nx, ny, nz] = face;
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      cn[9 * k + 3 * j] = nx;
      cn[9 * k + 3 * j + 1] = ny;
      cn[9 * k + 3 * j + 2] = nz;
      // Un sommet par paire (position, normale) ; un coin sans normale a son propre sommet.
      let li = -1;
      let h = 0;
      if (ni >= 0) {
        h = melange(v, ni) & (taille - 1);
        for (let e = table[h]; e !== 0; e = table[h]) {
          if (soudes[e - 1] === v && numN[e - 1] === ni) {
            li = e - 1;
            break;
          }
          h = (h + 1) & (taille - 1);
        }
      }
      if (li < 0) {
        if (ns === place) {
          place *= 2;
          pos = grandirF32(pos);
          const nor2 = new Int16Array(3 * place);
          nor2.set(nor);
          nor = nor2;
          const soudes2 = new Uint32Array(place);
          soudes2.set(soudes);
          soudes = soudes2;
          numN = grandirI32(numN);
        }
        li = ns++;
        pos[3 * li] = vs[3 * v];
        pos[3 * li + 1] = vs[3 * v + 1];
        pos[3 * li + 2] = vs[3 * v + 2];
        nor[3 * li] = Math.round(Math.max(-1, Math.min(1, nx)) * 32767);
        nor[3 * li + 1] = Math.round(Math.max(-1, Math.min(1, ny)) * 32767);
        nor[3 * li + 2] = Math.round(Math.max(-1, Math.min(1, nz)) * 32767);
        soudes[li] = v;
        numN[li] = ni;
        if (ni >= 0) {
          table[h] = li + 1;
          // Table à moitié pleine : on la double et on y range de nouveau les sommets.
          if (2 * ns > taille) {
            taille *= 2;
            table = new Int32Array(taille);
            for (let q = 0; q < ns; q++) {
              if (numN[q] < 0) continue;
              let g = melange(soudes[q], numN[q]) & (taille - 1);
              while (table[g] !== 0) g = (g + 1) & (taille - 1);
              table[g] = q + 1;
            }
          }
        }
      }
      idx[3 * k + j] = li;
    }
  }

  const positions = pos.slice(0, 3 * ns);
  const min: Point = [Infinity, Infinity, Infinity];
  const max: Point = [-Infinity, -Infinity, -Infinity];
  for (let q = 0; q < positions.length; q += 3) {
    for (let a = 0; a < 3; a++) {
      const x = positions[q + a];
      if (x < min[a]) min[a] = x;
      if (x > max[a]) max[a] = x;
    }
  }
  const materiau = c.materiau ? materiaux.get(c.materiau) : undefined;
  return {
    nom: c.nom,
    couleur: materiau ? materiau.couleur : null,
    opacite: materiau ? materiau.opacite : 1,
    positions,
    normales: nor.slice(0, 3 * ns),
    indices: ns <= 65535 ? Uint16Array.from(idx) : idx,
    aretes: aretesVives(t, fv, cn, cosSeuil, vs, fv),
    triangles: t,
    min,
    max,
    soudes: soudes.slice(0, ns),
  };
}

/**
 * Les arêtes vives de `t` triangles. Deux triangles partagent une arête quand ils ont les deux
 * mêmes sommets soudés (`soude` : 3 par triangle). Elle est vive si, à l'un de ses deux bouts,
 * leurs normales (`cn` : une normale unitaire par coin) s'écartent de plus du seuil. Une arête
 * d'un seul triangle (bord d'une surface ouverte) est tracée aussi. Le point d'un coin est lu
 * dans `points`, à l'index `coin`.
 */
function aretesVives(t: number, soude: ArrayLike<number>, cn: Float32Array, cosSeuil: number, points: ArrayLike<number>, coin: ArrayLike<number>): Float32Array {
  // Les demi-arêtes qui attendent leur voisine, retrouvées par leurs deux sommets soudés : une
  // table à adressage ouvert (numéro de la demi-arête + 1 ; 0 : case libre). Une demi-arête qui a
  // trouvé sa voisine reste dans la table, mais n'est plus « ouverte ».
  const taille = puissanceDeDeux(4 * t);
  const masque = taille - 1;
  const table = new Int32Array(taille);
  const ouverte = new Uint8Array(3 * t);
  let seg = new Float32Array(Math.max(96, 6 * Math.ceil(t / 8)));
  let nseg = 0;
  const pousser = (a: number, b: number) => {
    if (nseg + 6 > seg.length) seg = grandirF32(seg);
    const pa = 3 * coin[a];
    const pb = 3 * coin[b];
    seg[nseg++] = points[pa];
    seg[nseg++] = points[pa + 1];
    seg[nseg++] = points[pa + 2];
    seg[nseg++] = points[pb];
    seg[nseg++] = points[pb + 1];
    seg[nseg++] = points[pb + 2];
  };
  const proches = (a: number, b: number) => cn[a] * cn[b] + cn[a + 1] * cn[b + 1] + cn[a + 2] * cn[b + 2] >= cosSeuil;
  for (let k = 0; k < t; k++) {
    for (let j = 0; j < 3; j++) {
      const j2 = j === 2 ? 0 : j + 1;
      const d = 3 * k + j;
      const va = soude[d];
      const vb = soude[3 * k + j2];
      if (va === vb) continue;
      const bas = va < vb ? va : vb;
      const haut = va < vb ? vb : va;
      let h = melange(bas, haut) & masque;
      let autre = -1;
      for (let e = table[h]; e !== 0; e = table[h]) {
        // Les deux sommets de la demi-arête rangée dans cette case.
        const q = e - 1;
        const r = q % 3;
        const qa = soude[q];
        const qb = soude[r === 2 ? q - 2 : q + 1];
        if ((qa === bas && qb === haut) || (qa === haut && qb === bas)) {
          autre = q;
          break;
        }
        h = (h + 1) & masque;
      }
      if (autre < 0 || ouverte[autre] === 0) {
        // Pas de voisine en attente : cette demi-arête attend la sienne.
        table[h] = d + 1;
        ouverte[d] = 1;
        continue;
      }
      ouverte[autre] = 0;
      const ja = autre % 3;
      const k2 = (autre - ja) / 3;
      const jb = ja === 2 ? 0 : ja + 1;
      // Le coin de l'autre triangle posé sur `va`, et celui posé sur `vb`.
      const surA = soude[autre] === va ? ja : jb;
      const surB = soude[autre] === va ? jb : ja;
      if (!proches(9 * k + 3 * j, 9 * k2 + 3 * surA) || !proches(9 * k + 3 * j2, 9 * k2 + 3 * surB)) pousser(d, 3 * k + j2);
    }
  }
  // Les bords : les demi-arêtes restées sans voisine, dans l'ordre où elles sont arrivées.
  for (let d = 0; d < 3 * t; d++) {
    if (ouverte[d] === 0) continue;
    pousser(d, d % 3 === 2 ? d - 2 : d + 1);
  }
  return seg.slice(0, nseg);
}

function normaleFace(vs: Float64Array, a: number, b: number, c: number): Point {
  const ux = vs[3 * b] - vs[3 * a];
  const uy = vs[3 * b + 1] - vs[3 * a + 1];
  const uz = vs[3 * b + 2] - vs[3 * a + 2];
  const wx = vs[3 * c] - vs[3 * a];
  const wy = vs[3 * c + 1] - vs[3 * a + 1];
  const wz = vs[3 * c + 2] - vs[3 * a + 2];
  return [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
}
