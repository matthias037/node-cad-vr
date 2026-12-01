// Les mains dessinées.
//
// En réalité mixte, on voit ses vraies mains : rien à dessiner. Mais quand le décor cache la
// vraie pièce (pénombre, atelier : page/atelier.js), on ne les voit plus. On les dessine alors
// d'après les articulations que suit le casque : chaque os est un petit volume arrondi (une
// gélule), dans une matière claire un peu translucide, plus lumineuse sur les bords. Le bout de
// l'index et du pouce est marqué en blanc, et devient carmin quand on pince.
//
// Aux manettes, la manette cachée par le décor est remplacée par un simple manche.
//
// Deux dessins pour les deux mains : un premier passage note seulement ce qui est devant (rien
// n'est peint), le second peint. Sans cela, on verrait chaque phalange à travers la suivante.

import * as THREE from 'three';
import { ARTICULATIONS } from './stand.js';

const CARMIN = new THREE.Color(0xef4a68);
const PEAU = new THREE.Color(0xc4cee4);
const BOUT = new THREE.Color(0xffffff);
/** Rayon des doigts quand le casque ne le donne pas (m). */
const R_DOIGT = 0.0082;
const R_PAUME = 0.0122;

/**
 * Les gélules d'une main : [point de départ, d'arrivée, rayon (m), bout marqué ?].
 * Les points 0 à 24 sont les articulations, dans l'ordre de WebXR (page/stand.js) : poignet,
 * pouce (1 à 4), index (5 à 9), majeur (10 à 14), annulaire (15 à 19), auriculaire (20 à 24).
 * Les points 25 à 28 sont le milieu des os de la paume (index, majeur, annulaire, auriculaire).
 */
const GELULES = [];
GELULES.push([1, 2, 0.0112, false], [2, 3, 0.0098, false], [3, 4, 0.0088, true]);
for (const [base, k] of [[5, 1], [10, 1.02], [15, 0.95], [20, 0.84]]) {
  // L'os de la paume, puis les trois phalanges.
  GELULES.push([base, base + 1, R_PAUME, false]);
  GELULES.push([base + 1, base + 2, R_DOIGT * 1.06 * k, false]);
  GELULES.push([base + 2, base + 3, R_DOIGT * 0.96 * k, false]);
  GELULES.push([base + 3, base + 4, R_DOIGT * 0.88 * k, base === 5]);
}
// La paume, pour qu'elle soit pleine : en travers aux jointures, au milieu et au talon de la
// main ; du poignet vers le milieu ; et la chair entre le pouce et l'index.
GELULES.push([6, 11, 0.0098, false], [11, 16, 0.0098, false], [16, 21, 0.009, false]);
GELULES.push([25, 26, R_PAUME, false], [26, 27, R_PAUME, false], [27, 28, 0.011, false]);
GELULES.push([5, 10, R_PAUME, false], [10, 15, R_PAUME, false], [15, 20, 0.011, false]);
GELULES.push([0, 10, 0.0135, false], [1, 5, 0.0115, false], [2, 25, 0.0105, false]);
/** Les milieux d'os ajoutés aux 25 articulations : [point, articulation, articulation]. */
const MILIEUX = [[25, 5, 6], [26, 10, 11], [27, 15, 16], [28, 20, 21]];

const PAR_MAIN = GELULES.length;
// Les mêmes, à plat : la boucle de chaque image ne crée rien en mémoire.
const G_A = Int8Array.from(GELULES, (g) => g[0]);
const G_B = Int8Array.from(GELULES, (g) => g[1]);
const G_R = Float32Array.from(GELULES, (g) => g[2]);
const G_BOUT = Uint8Array.from(GELULES, (g) => (g[3] ? 1 : 0));
/** Deux mains, plus deux gélules par manette (le manche). */
const MAXIMUM = 2 * PAR_MAIN + 4;

const SOMMET = /* glsl */ `
attribute float demi;
varying vec3 vNormale;
varying vec3 vVue;
varying vec3 vTeinte;
void main() {
  // Une gélule : une boule coupée en deux, dont les moitiés s'écartent le long de l'os.
  vec3 p = position;
  p.y += sign(position.y) * (demi - 0.5);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vNormale = normalMatrix * mat3(instanceMatrix) * normal;
  vVue = -mv.xyz;
  #ifdef USE_INSTANCING_COLOR
  vTeinte = instanceColor;
  #else
  vTeinte = vec3(1.0);
  #endif
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
uniform float uOpacite;
varying vec3 vNormale;
varying vec3 vVue;
varying vec3 vTeinte;
void main() {
  vec3 n = normalize(vNormale);
  float face = clamp(dot(n, normalize(vVue)), 0.0, 1.0);
  // Plus claire et plus opaque sur les bords : on lit bien la forme, on voit un peu à travers.
  float bord = pow(1.0 - face, 2.2);
  vec3 c = vTeinte * (0.34 + 0.3 * face) + vec3(0.7, 0.82, 1.0) * bord * 0.5;
  gl_FragColor = vec4(c, uOpacite * mix(0.58, 0.95, bord));
  #include <colorspace_fragment>
}`;

const FRAGMENT_VIDE = /* glsl */ `
void main() {
  gl_FragColor = vec4(0.0);
}`;

export class MainsDessinees {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {THREE.WebGLRenderer} o.renderer
   */
  constructor({ scene, renderer }) {
    this.renderer = renderer;
    // Une gélule de rayon 1, avec 1 de long entre les deux bouts ronds (étirée par instance).
    const geometrie = new THREE.CapsuleGeometry(1, 1, 4, 12);
    this.demi = new THREE.InstancedBufferAttribute(new Float32Array(MAXIMUM), 1);
    this.demi.setUsage(THREE.DynamicDrawUsage);
    geometrie.setAttribute('demi', this.demi);
    this.opacite = { value: 0 };
    // Premier passage : seulement « ce qui est devant » (rien n'est peint).
    this.devant = new THREE.InstancedMesh(
      geometrie,
      new THREE.ShaderMaterial({ vertexShader: SOMMET, fragmentShader: FRAGMENT_VIDE, colorWrite: false, transparent: true }),
      MAXIMUM,
    );
    // Second passage : la couleur, là où la main est la plus proche de l'œil.
    this.peau = new THREE.InstancedMesh(
      geometrie,
      new THREE.ShaderMaterial({ vertexShader: SOMMET, fragmentShader: FRAGMENT, uniforms: { uOpacite: this.opacite }, transparent: true, depthWrite: false }),
      MAXIMUM,
    );
    // Les deux passages partagent les mêmes gélules.
    this.devant.instanceMatrix = this.peau.instanceMatrix;
    this.peau.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.peau.setColorAt(0, PEAU);
    this.peau.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.devant.renderOrder = 28;
    this.peau.renderOrder = 29;
    for (const m of [this.devant, this.peau]) {
      m.name = 'mains dessinées';
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      m.raycast = () => {};
      scene.add(m);
    }
    this.points = Array.from({ length: 29 }, () => new THREE.Vector3());
    this.rayons = new Float32Array(29);
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.v = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.un = new THREE.Vector3();
    this.teinte = new THREE.Color();
  }

  /** Pose une gélule de `a` à `b` (monde), de rayon `r`, à la place `n`. */
  gelule(n, a, b, r, couleur) {
    const axe = this.v[0].subVectors(b, a);
    const long = axe.length();
    this.q.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, long > 1e-6 ? axe.divideScalar(long) : THREE.Object3D.DEFAULT_UP);
    this.m4.compose(this.v[1].addVectors(a, b).multiplyScalar(0.5), this.q, this.un.setScalar(r));
    this.peau.setMatrixAt(n, this.m4);
    this.peau.setColorAt(n, couleur);
    this.demi.array[n] = long / (2 * r);
  }

  /** Lit les 25 articulations d'une main suivie (et les milieux de la paume) ; faux s'il en manque. */
  lireMain(d) {
    const joints = d.main.joints;
    if (!joints) return false;
    for (let k = 0; k < 25; k++) {
      const j = joints[ARTICULATIONS[k]];
      if (!j) return false;
      j.getWorldPosition(this.points[k]);
      this.rayons[k] = j.jointRadius > 0.003 && j.jointRadius < 0.02 ? j.jointRadius : 0;
    }
    for (let k = 0; k < MILIEUX.length; k++) {
      const m = MILIEUX[k];
      this.points[m[0]].addVectors(this.points[m[1]], this.points[m[2]]).multiplyScalar(0.5);
    }
    return true;
  }

  /**
   * À chaque image, dans le casque.
   * @param {{mains: any[]}} doigts les mains suivies (page/doigts.js)
   * @param {number} cache ce que le décor cache de la vraie pièce (0 à 1, page/atelier.js)
   */
  mettreAJour(doigts, cache) {
    // Rien tant qu'on voit bien ses vraies mains ; elles viennent en fondu avec le décor.
    const opacite = THREE.MathUtils.smoothstep(cache, 0.45, 0.95);
    if (opacite <= 0.001) return this.cacher();
    let n = 0;
    for (let i = 0; i < doigts.mains.length; i++) {
      const d = doigts.mains[i];
      if (d.suivi) {
        if (!this.lireMain(d)) continue;
        const pince = d.ecart < 0.016;
        for (let g = 0; g < PAR_MAIN; g++) {
          // Le rayon mesuré par le casque quand il est plausible, sinon celui du modèle.
          const r = G_R[g];
          const mesure = this.rayons[G_B[g]];
          const rayon = mesure && Math.abs(mesure - r) < 0.004 ? (mesure + r) / 2 : r;
          this.gelule(n++, this.points[G_A[g]], this.points[G_B[g]], rayon, G_BOUT[g] ? (pince ? CARMIN : BOUT) : PEAU);
        }
      } else if (d.cote === null) {
        // Une manette : un manche à la place (elle est cachée par le décor).
        const poigne = this.renderer.xr.getControllerGrip(i);
        if (!poigne.visible) continue;
        poigne.updateWorldMatrix(true, false);
        const m = poigne.matrixWorld;
        this.gelule(n++, this.v[2].set(0, -0.012, 0.075).applyMatrix4(m), this.v[3].set(0, 0.006, -0.03).applyMatrix4(m), 0.019, PEAU);
        this.gelule(n++, this.v[2].set(0, 0.012, -0.045).applyMatrix4(m), this.v[3].set(0, 0.012, -0.046).applyMatrix4(m), 0.03, BOUT);
      }
    }
    this.opacite.value = opacite;
    this.peau.count = this.devant.count = n;
    this.peau.visible = this.devant.visible = n > 0;
    this.peau.instanceMatrix.needsUpdate = true;
    this.peau.instanceColor.needsUpdate = true;
    this.demi.needsUpdate = true;
  }

  cacher() {
    if (!this.peau.visible) return;
    this.peau.visible = this.devant.visible = false;
    this.peau.count = this.devant.count = 0;
  }
}
