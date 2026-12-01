// Une salle simulée, pour essayer sur ordinateur (« ?emulateur&salle ») ce que la page fait d'une
// vraie pièce scannée par le casque : un sol, un plafond, quatre murs et une table devant soi.
//
// Le casque simulé (iwer) demande ses surfaces à un « environnement » ; celui-ci ne fait que les
// lui donner (il ne dessine rien : page/salle.js montre les surfaces quand on le lui demande).

const DEMI = Math.SQRT1_2;

/** Les surfaces de la salle simulée : milieu, tour (quaternion), largeur, profondeur, étiquette. */
export const SURFACES = [
  // Le sol et le plafond : 5 m sur 4,5 m, on est à 1,5 m du mur du fond.
  { nom: 'sol', label: 'floor', centre: [0, 0, -0.75], tour: [0, 0, 0, 1], l: 5, p: 4.5 },
  { nom: 'plafond', label: 'ceiling', centre: [0, 2.5, -0.75], tour: [1, 0, 0, 0], l: 5, p: 4.5 },
  // Une table de 1,4 m sur 0,7 m, haute de 74 cm, à 50 cm devant soi.
  { nom: 'table', label: 'table', centre: [0, 0.74, -0.85], tour: [0, 0, 0, 1], l: 1.4, p: 0.7 },
  // Les murs : devant (z = -3), derrière (z = 1,5), à gauche (x = -2,5), à droite (x = 2,5).
  { nom: 'mur devant', label: 'wall', centre: [0, 1.25, -3], tour: [DEMI, 0, 0, DEMI], l: 5, p: 2.5 },
  { nom: 'mur derrière', label: 'wall', centre: [0, 1.25, 1.5], tour: [-DEMI, 0, 0, DEMI], l: 5, p: 2.5 },
  { nom: 'mur gauche', label: 'wall', centre: [-2.5, 1.25, -0.75], tour: [0, 0, -DEMI, DEMI], l: 2.5, p: 4.5 },
  { nom: 'mur droit', label: 'wall', centre: [2.5, 1.25, -0.75], tour: [0, 0, DEMI, DEMI], l: 2.5, p: 4.5 },
];

/**
 * Donne la salle simulée au casque simulé.
 * @param {object} appareil le casque simulé (XRDevice d'iwer)
 * @param {object} iwer le module iwer (pour NativePlane et XRRigidTransform)
 */
export function installerSalle(appareil, iwer) {
  const { NativePlane, XRRigidTransform } = iwer;
  const plans = new Set();
  for (const s of SURFACES) {
    const [x, y, z] = s.centre;
    const [qx, qy, qz, qw] = s.tour;
    const transform = new XRRigidTransform({ x, y, z, w: 1 }, { x: qx, y: qy, z: qz, w: qw });
    // Le contour, dans le repère de la surface : x et z, y vaut 0 (la surface regarde vers +Y).
    const polygone = [
      [-s.l / 2, -s.p / 2],
      [s.l / 2, -s.p / 2],
      [s.l / 2, s.p / 2],
      [-s.l / 2, s.p / 2],
    ].map(([px, pz]) => new DOMPointReadOnly(px, 0, pz, 1));
    const plan = new NativePlane(transform, polygone, s.label);
    plan.nom = s.nom;
    plans.add(plan);
  }
  appareil.installSEM(
    class {
      constructor() {
        this.trackedPlanes = plans;
        this.trackedMeshes = new Set();
        // iwer accroche cette image à la page ; elle reste vide et cachée.
        this.environmentCanvas = document.createElement('canvas');
        this.environmentCanvas.style.display = 'none';
      }

      /** iwer l'appelle à chaque image pour dessiner la salle : ici, rien à dessiner. */
      render() {}
    },
  );
  return plans;
}
