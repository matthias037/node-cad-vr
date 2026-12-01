// Les fonctions de NØDE CAD que le casque lance à la main, directement sur la pièce :
// congé, chanfrein, esquisse extrudée (rectangle ou cercle), perçage, et l'arbre de construction
// (reculer, masquer, supprimer une étape).
//
// Ce sont les vraies fonctions de NØDE CAD, avec leurs vrais réglages : un perçage est simple,
// lamé ou fraisé, libre ou à la taille d'une vis (passage ou taraudé), débouchant ou borgne ; un
// congé suit ou non la chaîne d'arêtes ; un chanfrein a son angle ; une extrusion ajoute, enlève,
// traverse tout, part des deux côtés, prend une dépouille. Chaque fonction a sa « fiche » : ses
// réglages, que le casque montre en gros boutons. La fiche sert à la créer, puis à la régler
// (`regler` : l'étape est refaite sur place par timeline.redefine ou timeline.edit), et se relit
// sur une étape déjà là (`ficheDepuisDefinition`), qu'elle vienne du casque, de l'appli ou de l'IA.
//
// Le casque envoie un message « fonction » avec des points et des cotes en millimètres, dans le
// repère de NØDE CAD. Ici, on vérifie tout (rien d'autre ne part vers NØDE CAD) et on écrit les
// commandes du ruban qui font le travail : les mêmes que dans l'appli, elles restent donc dans
// l'historique, se règlent ensuite au curseur et s'annulent.

export interface Commande {
  command: string;
  params: Record<string, unknown>;
}

/** Les fonctions qui ont une fiche de réglages dans le casque. */
export type SorteFiche = 'trou' | 'conge' | 'chanfrein' | 'extrusion';

/** La fiche d'une fonction : ses réglages, tels que le casque les montre et les change. */
export interface Fiche {
  sorte: SorteFiche;
  r: Record<string, unknown>;
  /** Le numéro et le nom de l'étape dans NØDE CAD, une fois qu'elle existe. */
  id?: number;
  nom?: string;
}

export interface Demande {
  /** Les commandes de NØDE CAD, dans l'ordre. */
  commandes: Commande[];
  /** Ce qui a été demandé, en clair (journal du pont, bulle du casque). */
  texte: string;
  /** Les réglages de la fonction faite ou réglée, pour le panneau du casque. */
  fiche?: Fiche;
}

/** Ce que le pont sait de la pièce : pour refuser un corps ou une étape qui n'existent pas. */
export interface Connu {
  corps: ReadonlySet<string>;
  fonctions: ReadonlySet<number>;
}

type Point = [number, number, number];

/** Un nombre écrit pour une expression de NØDE CAD : point décimal, quatre décimales au plus. */
export const nombreExpression = (v: number): string => String(Number(v.toFixed(4)));
const mm = (v: number): string => `${nombreExpression(v)} mm`;
const fr = (v: number): string => nombreExpression(v).replace('.', ',');

const fini = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

/** Un point de la conception : trois nombres finis, en mm. */
export function estPoint(p: unknown): p is Point {
  return Array.isArray(p) && p.length === 3 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7);
}

/** Une direction : un point de longueur 1 (à un millième près). */
function estDirection(p: unknown): p is Point {
  return estPoint(p) && Math.abs(Math.hypot(p[0], p[1], p[2]) - 1) < 1e-3;
}

const arrondir = (p: Point): Point => [Number(p[0].toFixed(4)), Number(p[1].toFixed(4)), Number(p[2].toFixed(4))];
const direction = (p: Point): Point => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6)), Number(p[2].toFixed(6))];

/** Les cotes vont de 0,05 mm à 100 m : au-delà, c'est une erreur de geste. */
const COTE_MIN = 0.05;
const COTE_MAX = 1e5;

// --- Les fiches : les vrais réglages des fonctions ---------------------------------------------

/**
 * Les tailles de vis proposées dans le casque. `passage` : le trou de passage moyen (ISO 273) ;
 * `taraudage` : le foret avant taraudage. NØDE CAD connaît ces tables : on lui donne la taille,
 * il choisit ses diamètres. Ici, elles servent à dessiner l'aperçu et à reconnaître une taille.
 */
export const TAILLES_VIS: Record<string, { nominal: number; passage: number; taraudage: number }> = {
  M3: { nominal: 3, passage: 3.4, taraudage: 2.5 },
  M4: { nominal: 4, passage: 4.5, taraudage: 3.3 },
  M5: { nominal: 5, passage: 5.5, taraudage: 4.2 },
  M6: { nominal: 6, passage: 6.6, taraudage: 5 },
  M8: { nominal: 8, passage: 9, taraudage: 6.8 },
  M10: { nominal: 10, passage: 11, taraudage: 8.5 },
  M12: { nominal: 12, passage: 13.5, taraudage: 10.2 },
};

export interface ReglagesTrou {
  point: Point;
  corps: string | null;
  /** Le diamètre du trou (mm) : celui du geste, ou celui de la taille de vis choisie. */
  diametre: number;
  /** « M6 »… ou null : diamètre libre. */
  taille: string | null;
  /** Avec une taille de vis : trou de passage, ou trou taraudé. */
  usage: 'passage' | 'taraude';
  forme: 'simple' | 'lame' | 'fraise';
  /** Profondeur d'un trou borgne (mm), ou null : débouchant. */
  profondeur: number | null;
}

export interface ReglagesArete {
  points: Point[];
  corps: string | null;
  /** Le rayon du congé, ou la distance du chanfrein (mm). */
  rayon: number;
  /** Toute la chaîne d'arêtes tangentes (comme dans NØDE CAD par défaut), ou la seule arête prise. */
  chaine: boolean;
  /** Chanfrein : son angle en degrés (45 : les deux côtés égaux). */
  angle: number;
}

export interface ReglagesExtrusion {
  distance: number;
  sens: 'positive' | 'negative' | 'symmetric';
  operation: 'join' | 'cut' | 'new' | 'intersect';
  /** À travers tout (la distance ne compte plus). */
  travers: boolean;
  /** Dépouille en degrés (0 : parois droites). */
  depouille: number;
}

const ANGLES_CHANFREIN = [30, 45, 60];
const DEPOUILLES = [0, 1, 2, 3, 5, 10];

/** Lit les réglages d'un perçage envoyés par le casque. */
function lireTrou(m: Record<string, unknown>, corps: string | null): ReglagesTrou | string {
  if (!estPoint(m.point)) return 'endroit illisible';
  const taille = typeof m.taille === 'string' && m.taille ? m.taille : null;
  if (taille !== null && !TAILLES_VIS[taille]) return 'taille de vis inconnue';
  if (taille === null && !fini(m.diametre, COTE_MIN, COTE_MAX)) return 'diamètre illisible';
  const usage = m.usage === 'taraude' ? 'taraude' : 'passage';
  // Un trou taraudé est un trou simple : NØDE CAD ne lui donne pas de lamage tout seul.
  const forme = taille !== null && usage === 'taraude' ? 'simple' : m.forme === 'lame' ? 'lame' : m.forme === 'fraise' ? 'fraise' : 'simple';
  const borgne = m.profondeur !== undefined && m.profondeur !== null;
  if (borgne && !fini(m.profondeur, COTE_MIN, COTE_MAX)) return 'profondeur illisible';
  const vis = taille ? TAILLES_VIS[taille] : null;
  const diametre = vis ? (usage === 'taraude' ? vis.taraudage : vis.passage) : (m.diametre as number);
  return { point: arrondir(m.point), corps, diametre, taille, usage, forme, profondeur: borgne ? (m.profondeur as number) : null };
}

/** Les paramètres de `solid.hole` pour ces réglages. */
function paramsTrou(r: ReglagesTrou): Record<string, unknown> {
  const p: Record<string, unknown> = { position: r.point };
  if (r.corps) p.targets = [r.corps];
  if (r.taille && r.usage === 'taraude') p.thread = r.taille;
  else if (r.taille) {
    // Trou de passage : NØDE CAD prend le diamètre de la norme, et le logement d'une tête de vis.
    p.clearance = r.taille;
    if (r.forme === 'lame') p.type = 'counterbore';
    else if (r.forme === 'fraise') p.type = 'countersink';
  } else {
    p.diameter = mm(r.diametre);
    // Diamètre libre : un lamage de 1,8 fois le diamètre, profond d'un diamètre ; une fraisure à 90°.
    if (r.forme === 'lame') Object.assign(p, { type: 'counterbore', cb_diameter: mm(Math.round(r.diametre * 18) / 10), cb_depth: mm(r.diametre) });
    else if (r.forme === 'fraise') Object.assign(p, { type: 'countersink', cs_diameter: mm(r.diametre * 2), cs_angle: '90 deg' });
  }
  if (r.profondeur !== null) p.depth = mm(r.profondeur);
  return p;
}

function direTrou(r: ReglagesTrou): string {
  const quoi = r.taille ? `${r.taille} ${r.usage === 'taraude' ? 'taraudé' : 'de passage'}` : `Ø ${fr(r.diametre)} mm`;
  const forme = r.forme === 'lame' ? ' lamé' : r.forme === 'fraise' ? ' fraisé' : '';
  return `Perçage ${quoi}${forme} ${r.profondeur !== null ? `profond de ${fr(r.profondeur)} mm` : 'débouchant'}`;
}

/** Lit les réglages d'un congé ou d'un chanfrein envoyés par le casque. */
function lireArete(m: Record<string, unknown>, corps: string | null): ReglagesArete | string {
  const points = Array.isArray(m.points) ? m.points : [];
  if (points.length < 1 || points.length > 12 || !points.every(estPoint)) return 'arête illisible';
  if (!fini(m.rayon, COTE_MIN, COTE_MAX)) return 'cote illisible';
  const angle = typeof m.angle === 'number' && ANGLES_CHANFREIN.includes(m.angle) ? m.angle : 45;
  return { points: (points as Point[]).map(arrondir), corps, rayon: m.rayon, chaine: m.chaine !== false, angle };
}

function paramsArete(sorte: 'conge' | 'chanfrein', r: ReglagesArete): Record<string, unknown> {
  const p: Record<string, unknown> = sorte === 'conge' ? { edges: r.points, radius: mm(r.rayon) } : { edges: r.points, distance: mm(r.rayon) };
  if (r.corps) p.body = r.corps;
  if (!r.chaine) p.tangent_chain = false;
  if (sorte === 'chanfrein' && r.angle !== 45) p.angle = `${r.angle} deg`;
  return p;
}

function direArete(sorte: 'conge' | 'chanfrein', r: ReglagesArete): string {
  const seule = r.chaine ? '' : ', cette arête seulement';
  if (sorte === 'conge') return `Congé R ${fr(r.rayon)} mm${seule}`;
  return `Chanfrein ${fr(r.rayon)} mm${r.angle !== 45 ? ` à ${r.angle}°` : ''}${seule}`;
}

/** Lit les réglages d'une extrusion envoyés par le casque (pour régler une étape qui existe). */
function lireExtrusion(m: Record<string, unknown>): ReglagesExtrusion | string {
  if (!fini(m.distance, COTE_MIN, COTE_MAX)) return 'hauteur illisible';
  const sens = m.sens === 'negative' || m.sens === 'symmetric' ? m.sens : 'positive';
  const operation = m.operation === 'cut' || m.operation === 'new' || m.operation === 'intersect' ? m.operation : 'join';
  const travers = m.travers === true;
  // NØDE CAD ne fait pas de dépouille sur une extrusion des deux côtés.
  const depouille = sens !== 'symmetric' && typeof m.depouille === 'number' && DEPOUILLES.includes(m.depouille) ? m.depouille : 0;
  return { distance: m.distance, sens, operation, travers, depouille };
}

function direExtrusion(r: ReglagesExtrusion): string {
  const quoi = { join: 'ajoute', cut: 'enlève', new: 'corps neuf', intersect: 'garde le commun' }[r.operation];
  const combien = r.travers ? 'à travers tout' : `${fr(r.distance)} mm${r.sens === 'symmetric' ? ' des deux côtés' : ''}`;
  return `Extrusion : ${quoi}, ${combien}${r.depouille ? `, dépouille ${r.depouille}°` : ''}`;
}

const NOMBRE_SEUL = /^\s*(-?\d+(?:\.\d+)?)\s*(mm|deg)?\s*$/;

/** Une cote de NØDE CAD écrite comme un nombre (« 6 mm », « 90 deg », « 0 ») ; null si c'est une formule. */
function lireCote(expression: unknown): number | null {
  if (typeof expression === 'number' && Number.isFinite(expression)) return expression;
  const lu = typeof expression === 'string' ? NOMBRE_SEUL.exec(expression) : null;
  return lu ? Number(lu[1]) : null;
}

/**
 * La fiche d'une étape qui existe déjà, d'après sa définition dans NØDE CAD (timeline.inspect).
 * Renvoie une phrase quand l'étape ne se règle pas d'ici (elle suit une esquisse, une formule…).
 */
export function ficheDepuisDefinition(type: string, definition: unknown): Fiche | string {
  const d = (definition ?? {}) as Record<string, unknown>;
  if (type === 'hole') {
    if (!estPoint(d.position)) return 'ce perçage suit une esquisse : il se règle dans NØDE CAD';
    const diametre = lireCote(d.diameter);
    if (diametre === null || diametre <= 0) return 'son diamètre suit une formule : il se règle dans Cotes';
    const profondeur = d.depth === undefined || d.depth === null ? null : lireCote(d.depth);
    if (d.depth !== undefined && d.depth !== null && profondeur === null) return 'sa profondeur suit une formule : elle se règle dans Cotes';
    const trou = (d.hole ?? {}) as Record<string, unknown>;
    const forme = trou.type === 'counterbore' ? 'lame' : trou.type === 'countersink' ? 'fraise' : 'simple';
    // La taille de vis : celle du taraudage, ou celle dont c'est le trou de passage.
    let taille: string | null = null;
    let usage: 'passage' | 'taraude' = 'passage';
    if (typeof d.thread === 'string' && TAILLES_VIS[d.thread]) {
      taille = d.thread;
      usage = 'taraude';
    } else if (typeof d.thread !== 'string') taille = Object.keys(TAILLES_VIS).find((t) => Math.abs(TAILLES_VIS[t].passage - diametre) < 1e-6) ?? null;
    else return 'ce taraudage n’est pas une taille du casque : il se règle dans NØDE CAD';
    const r: ReglagesTrou = { point: arrondir(d.position), corps: null, diametre, taille, usage, forme, profondeur };
    return { sorte: 'trou', r: { ...r } };
  }
  if (type === 'fillet' || type === 'chamfer') {
    const aretes = Array.isArray(d.edges) ? d.edges : [];
    if (aretes.length < 1 || aretes.length > 12 || !aretes.every(estPoint)) return 'ses arêtes ne se relisent pas d’ici : il se règle dans NØDE CAD';
    if (type === 'fillet' && d.type !== undefined && d.type !== 'constant') return 'ce congé est d’un genre particulier : il se règle dans NØDE CAD';
    if (type === 'chamfer' && d.distance2 !== undefined) return 'ce chanfrein a deux distances : il se règle dans NØDE CAD';
    const rayon = lireCote(type === 'fillet' ? d.radius : d.distance);
    if (rayon === null || rayon <= 0) return 'sa cote suit une formule : elle se règle dans Cotes';
    const angle = d.angle === undefined ? 45 : lireCote(d.angle);
    if (angle === null || !ANGLES_CHANFREIN.includes(angle)) return 'son angle n’est pas un angle du casque : il se règle dans NØDE CAD';
    const r: ReglagesArete = { points: (aretes as Point[]).map(arrondir), corps: typeof d.body === 'string' ? d.body : null, rayon, chaine: d.tangent_chain !== false, angle };
    return { sorte: type === 'fillet' ? 'conge' : 'chanfrein', r: { ...r } };
  }
  if (type === 'extrude') {
    const e = (d.extent ?? {}) as Record<string, unknown>;
    if (e.direction !== 'positive' && e.direction !== 'negative' && e.direction !== 'symmetric') return 'cette extrusion a une étendue particulière : elle se règle dans NØDE CAD';
    const travers = e.through_all === true;
    const distance = lireCote(e.distance);
    if (distance === null || (!travers && distance <= 0)) return 'sa hauteur suit une formule : elle se règle dans Cotes';
    const depouille = e.taper === undefined || e.taper === null ? 0 : lireCote(e.taper);
    if (depouille === null || !DEPOUILLES.includes(depouille)) return 'sa dépouille n’est pas une valeur du casque : elle se règle dans NØDE CAD';
    const operation = d.operation === 'cut' || d.operation === 'new' || d.operation === 'intersect' ? d.operation : 'join';
    const r: ReglagesExtrusion = { distance: travers ? Math.max(distance, 1) : distance, sens: e.direction, operation, travers, depouille };
    return { sorte: 'extrusion', r: { ...r } };
  }
  return 'cette étape n’a pas de fiche dans le casque : elle se règle dans NØDE CAD';
}

/** Règle une étape qui existe : elle est refaite sur place, avec les réglages du casque. */
function reglerFonction(m: Record<string, unknown>, corps: string | null, connu: Connu): Demande | string {
  const id = m.fonction;
  if (typeof id !== 'number' || !connu.fonctions.has(id)) return 'étape inconnue';
  if (m.sorte === 'trou') {
    const r = lireTrou(m, corps);
    if (typeof r === 'string') return r;
    return { commandes: [{ command: 'timeline.redefine', params: { feature: id, command: 'solid.hole', params: paramsTrou(r) } }], texte: direTrou(r), fiche: { sorte: 'trou', r: { ...r }, id } };
  }
  if (m.sorte === 'conge' || m.sorte === 'chanfrein') {
    const r = lireArete(m, corps);
    if (typeof r === 'string') return r;
    const commande = m.sorte === 'conge' ? 'solid.fillet' : 'solid.chamfer';
    return { commandes: [{ command: 'timeline.redefine', params: { feature: id, command: commande, params: paramsArete(m.sorte, r) } }], texte: direArete(m.sorte, r), fiche: { sorte: m.sorte, r: { ...r }, id } };
  }
  if (m.sorte === 'extrusion') {
    const r = lireExtrusion(m);
    if (typeof r === 'string') return r;
    // timeline.edit garde le reste de la définition (son esquisse, ses profils) ; « null » retire un champ.
    const etendue = { direction: r.sens, distance: mm(r.distance), through_all: r.travers, taper: r.depouille ? `${r.depouille} deg` : null };
    return { commandes: [{ command: 'timeline.edit', params: { feature: id, set: { operation: r.operation, extent: etendue } } }], texte: direExtrusion(r), fiche: { sorte: 'extrusion', r: { ...r }, id } };
  }
  return 'cette étape n’a pas de fiche dans le casque';
}

/**
 * Lit un message « fonction » du casque. Renvoie les commandes de NØDE CAD à lancer, ou une
 * phrase qui dit pourquoi la demande est refusée.
 */
export function lireFonction(m: Record<string, unknown>, connu: Connu): Demande | string {
  const corps = typeof m.corps === 'string' ? m.corps : null;
  if (corps !== null && !connu.corps.has(corps)) return 'corps inconnu';

  // Régler une étape qui existe (la dernière faite à la main, ou une étape ouverte dans l'Arbre).
  if (m.action === 'regler') return reglerFonction(m, corps, connu);

  if (m.action === 'conge' || m.action === 'chanfrein') {
    if (!corps) return 'arête illisible';
    const r = lireArete(m, corps);
    if (typeof r === 'string') return r;
    const commande = m.action === 'conge' ? 'solid.fillet' : 'solid.chamfer';
    return { commandes: [{ command: commande, params: paramsArete(m.action, r) }], texte: direArete(m.action, r), fiche: { sorte: m.action, r: { ...r } } };
  }

  if (m.action === 'trou') {
    if (!corps) return 'endroit illisible';
    const r = lireTrou(m, corps);
    if (typeof r === 'string') return r;
    return { commandes: [{ command: 'solid.hole', params: paramsTrou(r) }], texte: direTrou(r), fiche: { sorte: 'trou', r: { ...r } } };
  }

  if (m.action === 'esquisse') {
    // Le plan de l'esquisse : son origine et ses deux axes, dans le repère de NØDE CAD. La
    // matière s'ajoute du côté de u × v (la normale sortante de la face), se retire de l'autre.
    if (!estPoint(m.origine) || !estDirection(m.u) || !estDirection(m.v)) return 'plan illisible';
    const [u, v] = [m.u, m.v];
    if (Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) > 1e-3) return 'plan illisible';
    const d = m.distance;
    if (typeof d !== 'number' || !fini(Math.abs(d), COTE_MIN, COTE_MAX)) return 'hauteur illisible';
    let dessin: Commande;
    let forme: string;
    if (m.forme === 'rectangle') {
      if (!fini(m.l, COTE_MIN, COTE_MAX) || !fini(m.h, COTE_MIN, COTE_MAX)) return 'rectangle illisible';
      dessin = { command: 'sketch.rectangle.two_point', params: { p0: [0, 0], p1: [Number(m.l.toFixed(4)), Number(m.h.toFixed(4))] } };
      forme = `Rectangle ${fr(m.l)} × ${fr(m.h)} mm`;
    } else if (m.forme === 'cercle') {
      if (!fini(m.rayon, COTE_MIN, COTE_MAX)) return 'cercle illisible';
      dessin = { command: 'sketch.circle.center', params: { center: [0, 0], radius: Number(m.rayon.toFixed(4)) } };
      forme = `Cercle Ø ${fr(m.rayon * 2)} mm`;
    } else return 'forme inconnue';
    const extrusion: Record<string, unknown> = { distance: mm(Math.abs(d)), direction: d > 0 ? 'positive' : 'negative', operation: corps ? (d > 0 ? 'join' : 'cut') : 'new' };
    if (corps) extrusion.targets = [corps];
    const reglages: ReglagesExtrusion = { distance: Math.abs(d), sens: d > 0 ? 'positive' : 'negative', operation: corps ? (d > 0 ? 'join' : 'cut') : 'new', travers: false, depouille: 0 };
    return {
      fiche: { sorte: 'extrusion', r: { ...reglages } },
      commandes: [
        { command: 'sketch.create', params: { plane: { origin: arrondir(m.origine), x_dir: direction(u), y_dir: direction(v) } } },
        dessin,
        { command: 'sketch.finish', params: {} },
        { command: 'solid.extrude', params: extrusion },
      ],
      texte: `${forme}, ${!corps ? 'nouveau corps de' : d > 0 ? 'ajouté sur' : 'creusé de'} ${fr(Math.abs(d))} mm`,
    };
  }

  if (m.action === 'arbre') {
    if (m.faire === 'reculer') {
      const fin = m.position === 'fin';
      if (!fin && !(typeof m.position === 'number' && Number.isInteger(m.position) && m.position >= 0 && m.position <= 100000)) return 'position illisible';
      return { commandes: [{ command: 'timeline.rollback', params: { position: fin ? 'end' : m.position } }], texte: fin ? 'Arbre : retour à la fin' : `Arbre : retour à l'étape ${m.position}` };
    }
    const id = m.fonction;
    if (typeof id !== 'number' || !connu.fonctions.has(id)) return 'étape inconnue';
    if (m.faire === 'masquer') return { commandes: [{ command: 'timeline.suppress', params: { feature: id } }], texte: `Arbre : étape ${id} masquée ou remise` };
    if (m.faire === 'supprimer') return { commandes: [{ command: 'timeline.delete', params: { feature: id } }], texte: `Arbre : étape ${id} supprimée` };
    return 'demande inconnue';
  }

  return 'fonction inconnue';
}

/** Le nom français d'une étape de l'arbre, d'après son type dans NØDE CAD (« BoxFeature »…). */
const TYPES_ETAPES: Record<string, string> = {
  box: 'Boîte',
  cylinder: 'Cylindre',
  sphere: 'Sphère',
  cone: 'Cône',
  torus: 'Tore',
  hole: 'Perçage',
  sketch: 'Esquisse',
  extrude: 'Extrusion',
  revolve: 'Révolution',
  sweep: 'Balayage',
  loft: 'Lissage',
  fillet: 'Congé',
  chamfer: 'Chanfrein',
  shell: 'Coque',
  draft: 'Dépouille',
  mirror: 'Symétrie',
  pattern: 'Répétition',
  linearpattern: 'Répétition',
  circularpattern: 'Répétition',
  boolean: 'Combinaison',
  combine: 'Combinaison',
  presspull: 'Appuyer / Tirer',
  move: 'Déplacement',
  thread: 'Filetage',
  plane: 'Plan',
  import: 'Import',
};

export interface Etape {
  id: number;
  nom: string;
  /** Le genre d'étape, en clair (« Perçage », « Congé »…). */
  sorte: string;
  /** Le type de NØDE CAD, en court (« hole », « fillet »…) : pour l'icône. */
  type: string;
  masquee?: boolean;
  reculee?: boolean;
  erreur?: string;
}

/** L'arbre de construction pour le casque, à partir de ce que dit document.inspect. */
export function lireArbre(timeline: unknown, marqueur: unknown): { marqueur: number; etapes: Etape[] } {
  const etapes: Etape[] = [];
  for (const brut of Array.isArray(timeline) ? timeline : []) {
    const f = brut as { id?: unknown; name?: unknown; type?: unknown; suppressed?: unknown; rolled_back?: unknown; error?: unknown };
    if (typeof f?.id !== 'number') continue;
    const type = (typeof f.type === 'string' ? f.type : '').replace(/Feature$/, '').toLowerCase();
    const etape: Etape = { id: f.id, nom: typeof f.name === 'string' && f.name ? f.name : `Étape ${f.id}`, sorte: TYPES_ETAPES[type] ?? 'Étape', type };
    if (f.suppressed === true) etape.masquee = true;
    if (f.rolled_back === true) etape.reculee = true;
    if (typeof f.error === 'string' && f.error) etape.erreur = f.error.slice(0, 160);
    etapes.push(etape);
  }
  // Les 300 dernières étapes suffisent au casque.
  const gardees = etapes.slice(-300);
  return { marqueur: typeof marqueur === 'number' ? marqueur : etapes.length, etapes: gardees };
}

/** Un avertissement de NØDE CAD, dit simplement. */
export function direAvertissement(texte: string): string {
  if (/removes nothing|does not meet any body/i.test(texte)) return 'rien à enlever à cet endroit';
  if (/adds nothing/i.test(texte)) return 'rien à ajouter à cet endroit';
  return texte.slice(0, 200);
}
