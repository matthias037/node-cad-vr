// La taille que l'on a donnée à chaque fenêtre du casque (vitres de NØDE CAD, panneau de l'outil,
// pupitre, menu de la paume), gardée d'une séance à l'autre dans le navigateur du casque.
//
// Une fenêtre se règle à deux mains : on la tient par sa barre d'une main, on pince de l'autre et
// on écarte ou on rapproche les mains (page/saisie.js). Le menu de la paume a ses boutons − et +.

const CLE = 'nodecad-vr.tailles';
export const TAILLE_MIN = 0.4;
export const TAILLE_MAX = 3.5;

let tailles = null;

function lire() {
  if (tailles) return tailles;
  tailles = {};
  try {
    const brut = JSON.parse(localStorage.getItem(CLE) ?? '{}');
    for (const [nom, v] of Object.entries(brut ?? {})) if (typeof v === 'number' && Number.isFinite(v)) tailles[nom] = v;
  } catch {
    // Pas de mémoire dans ce navigateur (ou illisible) : tout reste à la taille de départ.
  }
  return tailles;
}

/** La taille gardée pour la fenêtre `nom` (1 : sa taille de départ). */
export function lireTaille(nom, min = TAILLE_MIN, max = TAILLE_MAX) {
  const v = lire()[nom];
  return typeof v === 'number' ? Math.min(max, Math.max(min, v)) : 1;
}

/** Retient la taille de la fenêtre `nom`. */
export function garderTaille(nom, valeur) {
  if (!nom || !Number.isFinite(valeur)) return;
  lire()[nom] = Math.round(valeur * 1000) / 1000;
  try {
    localStorage.setItem(CLE, JSON.stringify(tailles));
  } catch {
    // Mémoire pleine ou interdite : la taille tient jusqu'à la fin de la séance.
  }
}

/** Oublie toutes les tailles : chaque fenêtre retrouve sa taille de départ au prochain placement. */
export function oublierTailles() {
  tailles = {};
  try {
    localStorage.removeItem(CLE);
  } catch {
    // Rien à oublier.
  }
}
