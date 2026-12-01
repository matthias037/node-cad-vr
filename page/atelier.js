// L'atelier virtuel : un décor calme à la place de la vraie pièce.
//
// Trois états, qu'un bouton fait tourner :
//  - « reel » : la vraie pièce, comme d'habitude (rien n'est dessiné) ;
//  - « penombre » : la vraie pièce reste visible mais très assombrie (on garde ses repères) ;
//  - « atelier » : plus rien de la vraie pièce. Un dôme sombre en dégradé, un sol quadrillé sous
//    les pieds, un horizon doux, et une grande baie de lumière d'un seul côté pour s'orienter.
//
// On passe de l'un à l'autre en fondu (0,6 s). Le décor ne bouge jamais : il est fixe par rapport
// à la vraie pièce, la vue de l'utilisateur n'est jamais déplacée. Le dôme est « à l'infini »
// (dessiné tout au fond, derrière tout le reste), le sol est au niveau du vrai sol.
//
// Sécurité : on ne voit plus les meubles autour de soi. Dès qu'on s'éloigne de plus de 80 cm de
// l'endroit où l'on a choisi le décor, la vraie pièce réapparaît peu à peu ; elle se recache
// quand on revient.
//
// Deux dessins en tout (le dôme, le sol), sans texture. Rien ici ne se vise ni ne fait d'ombre.

import * as THREE from 'three';

/** Les trois décors, dans l'ordre où le bouton les fait tourner. */
export const DECORS = ['reel', 'penombre', 'atelier'];
/** Leur nom, pour les boutons et la bulle. */
export const NOMS_DECORS = { reel: 'Pièce réelle', penombre: 'Pénombre', atelier: 'Atelier' };

const CLE = 'nodecad-vr-decor';
/** Durée du fondu d'un état à l'autre (secondes). */
const DUREE = 0.6;
/** Ce que le voile cache de la vraie pièce, pour chaque état (0 = rien, 1 = tout). */
const VOILE = { reel: 0, penombre: 0.8, atelier: 1 };
const RAYON_SOL = 12;
/** Jusqu'à cette distance de son point de départ (m), le décor cache tout ; au-delà, la vraie pièce revient. */
const RAYON_SUR = 0.8;
/** La baie de lumière est à 60° sur la gauche de là où l'on regarde en entrant. */
const ANGLE_BAIE = THREE.MathUtils.degToRad(60);

const SOMMET_DOME = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // Le dôme tourne avec le monde mais ne se rapproche jamais : il est à l'infini, tout au fond.
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

const FRAGMENT_DOME = /* glsl */ `
uniform float uVoile;
uniform float uDecor;
uniform vec2 uCap;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSol;
uniform vec3 uPenombre;
uniform vec3 uBaieBas;
uniform vec3 uBaieHaut;
varying vec3 vDir;

float hasard(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
// Distance à un rectangle aux coins arrondis (négative dedans).
float rectangle(vec2 p, vec2 demi, float coin) {
  vec2 q = abs(p) - demi + coin;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - coin;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // Le fond : sombre en haut, plus clair vers l'horizon ; sous l'horizon, le sol.
  vec3 ciel = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.42));
  vec3 terre = mix(uHorizon * 0.72, uSol, pow(clamp(-h, 0.0, 1.0), 0.3));
  vec3 c = mix(terre, ciel, smoothstep(-0.012, 0.012, h));

  // La baie : un grand rectangle de lumière douce sur un mur lointain, d'un seul côté.
  vec3 avant = vec3(uCap.x, 0.0, uCap.y);
  vec3 droite = vec3(-uCap.y, 0.0, uCap.x);
  float z = dot(d, avant);
  if (z > 0.05) {
    vec2 p = vec2(dot(d, droite), abs(h)) / z;
    float dist = rectangle(p - vec2(0.0, 0.33), vec2(0.56, 0.29), 0.035);
    float dedans = 1.0 - smoothstep(-0.008, 0.008, dist);
    // Les montants : trois barres fines et une traverse.
    float barres = smoothstep(0.004, 0.009, abs(fract(p.x / 0.28 + 0.5) - 0.5) * 0.28);
    barres *= smoothstep(0.004, 0.009, abs(p.y - 0.44));
    vec3 lumiere = mix(uBaieBas, uBaieHaut, smoothstep(0.04, 0.62, p.y)) * mix(0.35, 1.0, barres);
    // Une lueur autour, qui éclaire ce côté de l'atelier.
    float lueur = exp(-max(dist, 0.0) * 4.5) * 0.16 * smoothstep(0.05, 0.4, z);
    if (h >= 0.0) {
      c = mix(c, lumiere, dedans);
      c += uBaieHaut * lueur * (1.0 - dedans);
    } else {
      // Sous l'horizon : son reflet sur le sol, plus flou et bien plus faible.
      float reflet = (1.0 - smoothstep(-0.05, 0.09, dist)) * exp(h * 5.0) * 0.2;
      c += uBaieBas * (reflet + lueur * 0.5);
    }
  }

  // En pénombre, un simple voile sombre ; le décor vient par-dessus en fondu.
  c = mix(uPenombre, c, uDecor);
  gl_FragColor = vec4(c, uVoile);
  #include <colorspace_fragment>
  // Un grain très fin : sans lui, un dégradé sombre fait des marches dans le casque.
  gl_FragColor.rgb += (hasard(gl_FragCoord.xy) - 0.5) / 160.0;
}`;

const SOMMET_SOL = /* glsl */ `
varying vec3 vMonde;
void main() {
  vec4 m = modelMatrix * vec4(position, 1.0);
  vMonde = m.xyz;
  gl_Position = projectionMatrix * viewMatrix * m;
}`;

const FRAGMENT_SOL = /* glsl */ `
uniform float uDecor;
uniform vec2 uPieds;
uniform vec4 uHalo;
uniform vec3 uTrait;
uniform vec3 uLueur;
varying vec3 vMonde;

void main() {
  vec2 p = vMonde.xz;
  // Le quadrillage : un trait fin tous les 50 cm (3 mm de large, 1,3 pixel au moins), lissé.
  vec2 g = p / 0.5;
  vec2 dg = fwidth(g);
  vec2 ecart = abs(fract(g - 0.5) - 0.5);
  vec2 demi = max(vec2(0.003), dg * 0.65);
  vec2 couvert = 1.0 - smoothstep(demi - dg * 0.5, demi + dg * 0.5, ecart);
  float trait = max(couvert.x, couvert.y);
  // Il s'efface au loin, et là où les cases deviennent trop petites pour être nettes.
  float loin = distance(p, uPieds);
  trait *= (1.0 - smoothstep(1.5, 7.0, loin)) * (1.0 - smoothstep(0.22, 0.55, max(dg.x, dg.y)));
  // Le halo de lumière sous le présentoir.
  float r = distance(p, uHalo.xy) / max(uHalo.z, 0.001);
  float halo = exp(-r * r * 1.6) * uHalo.w;
  vec3 c = uTrait * trait * 0.17 + uLueur * halo;
  gl_FragColor = vec4(c * uDecor, 1.0);
  #include <colorspace_fragment>
}`;

/** Un fondu qui part et arrive en douceur. */
const doux = (x) => x * x * (3 - 2 * x);
/** Avance `x` vers `cible`, de `pas` au plus. */
const vers = (x, cible, pas) => (x < cible ? Math.min(cible, x + pas) : Math.max(cible, x - pas));

function lireChoix() {
  try {
    const e = localStorage.getItem(CLE);
    return DECORS.includes(e) ? e : 'reel';
  } catch {
    return 'reel';
  }
}

export class Atelier {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {THREE.WebGLRenderer} [o.renderer]
   */
  constructor({ scene, renderer = null }) {
    this.scene = scene;
    this.renderer = renderer;
    /** Le décor choisi : 'reel', 'penombre' ou 'atelier' (gardé d'une fois sur l'autre). */
    this.etat = lireChoix();
    /** Sans réalité mixte (casque en réalité virtuelle seule), il n'y a pas de vraie pièce : toujours l'atelier. */
    this.force = false;
    this.present = false;
    /** Ce qui est affiché en ce moment (0 à 1) : le voile qui cache la vraie pièce, et le décor. */
    this.voile = 0;
    this.decor = 0;
    /** Là où l'on se tenait en choisissant le décor (x, z), et ce que l'éloignement en laisse (1 à 0,25). */
    this.ancre = new THREE.Vector2();
    this.ancree = false;
    this.securite = 1;
    this.oriente = false;

    const couleur = (hex) => new THREE.Color(hex);
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 40, 20),
      new THREE.ShaderMaterial({
        vertexShader: SOMMET_DOME,
        fragmentShader: FRAGMENT_DOME,
        uniforms: {
          uVoile: { value: 0 },
          uDecor: { value: 0 },
          uCap: { value: new THREE.Vector2(-Math.sin(ANGLE_BAIE), -Math.cos(ANGLE_BAIE)) },
          uZenith: { value: couleur(0x0b0d13) },
          uHorizon: { value: couleur(0x2b3140) },
          uSol: { value: couleur(0x14161b) },
          uPenombre: { value: couleur(0x07080b) },
          uBaieBas: { value: couleur(0x566178) },
          uBaieHaut: { value: couleur(0x8a95ab) },
        },
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.dome.name = 'atelier (dôme)';
    // Avant tout ce qui est transparent ; tout au fond, il ne passe jamais devant un objet.
    this.dome.renderOrder = -100;

    this.sol = new THREE.Mesh(
      new THREE.CircleGeometry(RAYON_SOL, 48),
      new THREE.ShaderMaterial({
        vertexShader: SOMMET_SOL,
        fragmentShader: FRAGMENT_SOL,
        uniforms: {
          uDecor: { value: 0 },
          uPieds: { value: new THREE.Vector2() },
          uHalo: { value: new THREE.Vector4(0, 0, 0.5, 0) },
          uTrait: { value: couleur(0x8f9bb5) },
          uLueur: { value: couleur(0x7c88a3) },
        },
        transparent: true,
        depthWrite: false,
        // Le quadrillage et le halo s'ajoutent à la couleur du sol (celle du dôme, dessous), sans
        // toucher à ce qui cache la vraie pièce (le voile du dôme reste seul maître du fondu).
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      }),
    );
    this.sol.name = 'atelier (sol)';
    this.sol.rotation.x = -Math.PI / 2;
    this.sol.renderOrder = -99;

    for (const m of [this.dome, this.sol]) {
      m.visible = false;
      m.frustumCulled = false;
      m.raycast = () => {};
      scene.add(m);
    }

    // L'éclairage de la pièce : dans le noir de l'atelier, la même lumière paraît trop forte.
    this.ciel = scene.children.find((o) => o.isHemisphereLight) ?? null;
    this.cielBase = this.ciel?.intensity ?? 0;
    this.ambianceBase = scene.environmentIntensity;
    this.haloVu = 0;
  }

  /** Le nom du décor choisi (« Pièce réelle », « Pénombre », « Atelier »). */
  get nom() {
    return NOMS_DECORS[this.etat];
  }

  /** Ce qui est caché de la vraie pièce en ce moment (0 = rien, 1 = tout) : pour dessiner les mains. */
  get cache() {
    return this.present ? this.voile * this.securite : 0;
  }

  /** Choisit un décor ; il est gardé pour la fois suivante. Rend l'état choisi. */
  choisir(etat) {
    if (!DECORS.includes(etat)) return this.etat;
    this.etat = etat;
    // Le point de départ (pour la sécurité) : là où l'on se tient en choisissant.
    this.ancree = false;
    try {
      localStorage.setItem(CLE, etat);
    } catch {
      // Navigation privée : le choix ne sera pas gardé, tant pis.
    }
    return etat;
  }

  /** Passe au décor suivant : pièce réelle → pénombre → atelier → pièce réelle. */
  suivant() {
    return this.choisir(DECORS[(DECORS.indexOf(this.etat) + 1) % DECORS.length]);
  }

  /**
   * On entre dans le casque. `mixte` : le casque montre la vraie pièce (sinon, toujours l'atelier).
   * Le décor choisi la dernière fois arrive en fondu.
   */
  entrer(mixte) {
    this.present = true;
    this.force = !mixte;
    this.voile = 0;
    this.decor = 0;
    this.securite = 1;
    this.ancree = false;
    this.oriente = false;
  }

  /**
   * Quand la pièce se place devant soi (entrée dans le casque, remise à zéro). La première fois
   * de la séance, la baie se met à gauche de là où l'on regarde : ensuite elle ne bouge plus,
   * c'est le repère. Le sol se met au niveau du vrai sol (`ySol`, 0 quand le casque le connaît).
   * `tete` : là où l'on se tient (le point de départ, pour la sécurité).
   */
  poser(lacet, ySol = 0, tete = null) {
    if (!this.oriente) {
      const a = lacet + ANGLE_BAIE;
      this.dome.material.uniforms.uCap.value.set(-Math.sin(a), -Math.cos(a));
      this.oriente = true;
    }
    this.sol.position.y = ySol;
    if (tete) {
      this.ancre.set(tete.x, tete.z);
      this.ancree = true;
    }
  }

  /** On sort du casque : plus de décor. */
  sortir() {
    this.present = false;
    this.voile = 0;
    this.decor = 0;
    this.appliquer();
  }

  /**
   * À chaque image, dans le casque.
   * @param {number} dt
   * @param {THREE.Vector3} tete la tête (monde)
   * @param {{groupe: THREE.Object3D, rayon: number} | null} presentoir le présentoir (page/presentoir.js) :
   *   un halo de lumière se pose au sol, dessous
   */
  mettreAJour(dt, tete, presentoir) {
    if (!this.present) return;
    const etat = this.force ? 'atelier' : this.etat;
    const pas = dt / DUREE;
    this.voile = vers(this.voile, VOILE[etat], pas);
    this.decor = vers(this.decor, etat === 'atelier' ? 1 : 0, pas);
    // Sécurité : on s'éloigne de son point de départ, la vraie pièce revient (sauf sur un casque
    // sans réalité mixte, qui a sa propre limite de zone).
    if (!this.ancree) {
      this.ancre.set(tete.x, tete.z);
      this.ancree = true;
    }
    const loin = Math.hypot(tete.x - this.ancre.x, tete.z - this.ancre.y);
    const securite = this.force ? 1 : 1 - 0.75 * THREE.MathUtils.smoothstep(loin, RAYON_SUR, RAYON_SUR + 0.7);
    this.securite += (securite - this.securite) * (1 - Math.exp(-dt * 5));
    const u = this.sol.material.uniforms;
    u.uPieds.value.set(tete.x, tete.z);
    // Le halo suit le présentoir, et s'éteint doucement quand il n'y en a pas.
    const halo = presentoir?.groupe.visible ? presentoir.groupe.position : null;
    this.haloVu += ((halo ? 1 : 0) - this.haloVu) * (1 - Math.exp(-dt * 6));
    if (halo) u.uHalo.value.set(halo.x, halo.z, Math.max(0.45, presentoir.rayon * 2.6), 0);
    u.uHalo.value.w = 0.24 * this.haloVu;
    this.appliquer();
  }

  appliquer() {
    const voile = doux(this.voile) * this.securite;
    const decor = doux(this.decor);
    this.dome.visible = voile > 0.001;
    this.sol.visible = decor > 0.001;
    this.dome.material.uniforms.uVoile.value = voile;
    this.dome.material.uniforms.uDecor.value = decor;
    // Le quadrillage et le halo s'effacent avec le voile quand la vraie pièce revient (sécurité).
    this.sol.material.uniforms.uDecor.value = decor * this.securite;
    // Dans l'atelier, un peu moins de lumière d'ambiance : la pièce garde du relief et ne brûle pas.
    if (this.ciel) this.ciel.intensity = this.cielBase * (1 - 0.3 * decor);
    this.scene.environmentIntensity = this.ambianceBase * (1 - 0.12 * decor);
    // Avec « ?profondeur », three.js ne dessine rien derrière les vrais murs : le décor, tout au
    // fond, n'apparaîtrait jamais. Tant que le voile cache la vraie pièce, ce masque est coupé.
    const masque = this.renderer?.xr.isPresenting ? this.renderer.xr.getDepthSensingMesh() : null;
    if (masque) masque.visible = voile < 0.5;
  }
}
