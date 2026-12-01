// Le présentoir : ce qui pose la pièce dans la pièce où l'on est.
//
// Sous la pièce, un anneau de lumière et une plaque de verre à peine visible ; dessus, l'ombre
// douce de la pièce (plus sombre là où elle est près du plateau) ; devant, une étiquette comme
// dans un musée : son nom, ses dimensions, son échelle. Le tout suit la pièce quand on la
// prend, s'efface un peu pendant qu'on la tient, et disparaît pour une très grande pièce.
//
// L'ombre : la pièce est dessinée vue d'en dessous dans une petite image (256 × 256), où chaque
// point est d'autant plus noir qu'il est près du plateau ; l'image est floutée deux fois, puis
// posée sur le plateau. Elle n'est refaite que quand la pièce bouge (même méthode que l'exemple
// webgl_shadow_contact de three.js).

import * as THREE from 'three';
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';
import { CALQUE_OMBRE } from './rendu.js';

const TAILLE = 256;
const POLICE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
/** Au-delà de ce rayon (m), plus de présentoir : la pièce est trop grande pour un plateau. */
const RAYON_MAX = 0.8;

export class Presentoir {
  /**
   * @param {object} o
   * @param {THREE.WebGLRenderer} o.renderer
   * @param {THREE.Scene} o.scene
   * @param {THREE.Object3D} o.centre le groupe des corps, dans le repère de NØDE CAD (mm)
   * @param {() => THREE.Box3 | null} o.boite la boîte de la pièce dans ce repère
   * @param {() => number} o.version change quand un corps bouge, se cache ou arrive (page/rendu.js)
   * @param {() => number} o.triangles le nombre de triangles de la pièce
   */
  constructor({ renderer, scene, centre, boite, version, triangles }) {
    this.renderer = renderer;
    this.scene = scene;
    this.centre = centre;
    this.boite = boite;
    this.version = version;
    this.triangles = triangles;
    this.groupe = new THREE.Group();
    this.groupe.name = 'présentoir';
    this.groupe.visible = false;
    scene.add(this.groupe);

    // La plaque de verre : un disque à peine visible, plus clair au milieu.
    const verre = document.createElement('canvas');
    verre.width = verre.height = 128;
    const c = verre.getContext('2d');
    const degrade = c.createRadialGradient(64, 64, 4, 64, 64, 64);
    degrade.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    degrade.addColorStop(0.8, 'rgba(255, 255, 255, 0.05)');
    degrade.addColorStop(1, 'rgba(255, 255, 255, 0)');
    c.fillStyle = degrade;
    c.fillRect(0, 0, 128, 128);
    const plat = (geometrie, materiau, y, ordre) => {
      const m = new THREE.Mesh(geometrie, materiau);
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      m.renderOrder = ordre;
      m.raycast = () => {};
      this.groupe.add(m);
      return m;
    };
    // Un seul passage pour les deux faces (sinon three.js dessine chaque voile deux fois).
    const voile = (plus) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false, ...plus });
    this.disque = plat(new THREE.CircleGeometry(1, 96), voile({ map: new THREE.CanvasTexture(verre) }), 0, 1);
    this.anneau = plat(new THREE.RingGeometry(0.972, 1, 128), voile({ color: 0xffffff, opacity: 0.6 }), 0.0012, 3);
    this.repere = plat(new THREE.RingGeometry(0.596, 0.6, 96), voile({ color: 0xffffff, opacity: 0.16 }), 0.0012, 3);

    // L'ombre : vue d'en dessous, floutée, posée sur le plateau.
    this.cible = new THREE.WebGLRenderTarget(TAILLE, TAILLE, { generateMipmaps: false });
    this.cibleFlou = new THREE.WebGLRenderTarget(TAILLE, TAILLE, { generateMipmaps: false });
    this.ombre = plat(new THREE.PlaneGeometry(2, 2), voile({ map: this.cible.texture, opacity: 0.85 }), 0.0006, 2);
    // La caméra regarde vers le haut : l'image est à l'envers sur le plateau.
    this.ombre.scale.y = -1;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.camera.rotation.x = Math.PI / 2;
    this.camera.layers.set(CALQUE_OMBRE);
    this.groupe.add(this.camera);
    this.matProfondeur = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    this.matProfondeur.userData.noirceur = { value: 0.9 };
    this.matProfondeur.onBeforeCompile = (shader) => {
      shader.uniforms.noirceur = this.matProfondeur.userData.noirceur;
      shader.fragmentShader = `uniform float noirceur;\n${shader.fragmentShader.replace(
        'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
        'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * noirceur );',
      )}`;
    };
    // Sans tri par la profondeur : on garde le plus noir (le plus près du plateau) en chaque point.
    this.matProfondeur.depthTest = false;
    this.matProfondeur.depthWrite = false;
    this.matProfondeur.blending = THREE.CustomBlending;
    this.matProfondeur.blendEquation = THREE.MaxEquation;
    this.matProfondeur.blendSrc = THREE.OneFactor;
    this.matProfondeur.blendDst = THREE.OneFactor;
    this.flouH = new THREE.ShaderMaterial({ ...HorizontalBlurShader, uniforms: THREE.UniformsUtils.clone(HorizontalBlurShader.uniforms), depthTest: false });
    this.flouV = new THREE.ShaderMaterial({ ...VerticalBlurShader, uniforms: THREE.UniformsUtils.clone(VerticalBlurShader.uniforms), depthTest: false });
    this.carre = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.flouH);
    this.cameraCarre = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // L'étiquette, devant le plateau, penchée vers soi.
    this.canevas = document.createElement('canvas');
    this.canevas.width = 832;
    this.canevas.height = 176;
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.etiquette = new THREE.Mesh(new THREE.PlaneGeometry(0.26, (0.26 * 176) / 832), voile({ map: this.texture }));
    this.etiquette.name = 'étiquette de la pièce';
    this.etiquette.renderOrder = 4;
    this.etiquette.visible = false;
    this.etiquette.raycast = () => {};
    scene.add(this.etiquette);
    this.cle = null;

    this.pose = false;
    this.rayon = 0.2;
    this.opacite = 0;
    this.verre = 1; // 1 : la plaque de verre du présentoir ; 0 : une vraie surface
    this.vu ={ version: -1, quand: 0, matrice: new THREE.Matrix4(), y: 0, rayon: 0 };
    this.v = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.fond = new THREE.Color();
  }

  /** Le texte de l'étiquette : le nom de la pièce et une ligne de détails. */
  ecrire(nom, details) {
    const cle = `${nom}|${details}`;
    if (cle === this.cle) return;
    this.cle = cle;
    const c = this.canevas.getContext('2d');
    const L = this.canevas.width;
    const H = this.canevas.height;
    c.clearRect(0, 0, L, H);
    c.beginPath();
    c.roundRect(3, 3, L - 6, H - 6, 30);
    c.fillStyle = 'rgba(16, 18, 24, 0.84)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    c.stroke();
    c.fillStyle = '#ef4a68';
    c.fillRect(36, 40, 8, H - 80);
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    const ligne = (texte, y, taille, poids, couleur) => {
      let t = taille;
      do {
        c.font = `${poids} ${t}px ${POLICE}`;
        t -= 2;
      } while (c.measureText(texte).width > L - 110 && t > 20);
      c.fillStyle = couleur;
      c.fillText(texte, 68, y);
    };
    ligne(nom, 80, 54, 700, '#ffffff');
    ligne(details, 132, 32, 400, '#b9bec8');
    this.texture.needsUpdate = true;
  }

  cacher() {
    this.groupe.visible = false;
    this.etiquette.visible = false;
    this.pose = false;
    this.opacite = 0;
  }

  /**
   * À chaque image, dans le casque : le plateau se met sous la pièce, l'étiquette devant, l'ombre
   * est refaite si la pièce a bougé. `tenue` : on tient la pièce (le présentoir s'efface un peu).
   * `surface` : la hauteur d'une vraie table ou du vrai sol où la pièce repose (page/reel.js) ;
   * l'ombre tombe alors dessus, sans plaque de verre.
   */
  mettreAJour(dt, tete, tenue, surface = null) {
    const boite = this.boite();
    if (!boite) return this.cacher();
    this.centre.updateWorldMatrix(true, false);
    const m = this.centre.matrixWorld;
    const echelle = m.getMaxScaleOnAxis();
    const rayonPiece = (boite.getSize(this.v[0]).length() / 2) * echelle;
    if (rayonPiece > RAYON_MAX) return this.cacher();
    // Le point le plus bas et le plus haut de la pièce, là où elle est et comme elle est tournée.
    let bas = Infinity;
    let haut = -Infinity;
    for (let k = 0; k < 8; k++) {
      const p = this.v[1].set(k & 1 ? boite.max.x : boite.min.x, k & 2 ? boite.max.y : boite.min.y, k & 4 ? boite.max.z : boite.min.z).applyMatrix4(m);
      bas = Math.min(bas, p.y);
      haut = Math.max(haut, p.y);
    }
    const milieu = boite.getCenter(this.v[1]).applyMatrix4(m);
    const reel = surface !== null;
    // Sur une vraie surface : juste au-dessus d'elle (un cheveu, pour ne pas scintiller avec elle).
    const cible = this.v[2].set(milieu.x, reel ? surface + 0.0015 : bas - 0.014, milieu.z);
    const rayon = THREE.MathUtils.clamp(rayonPiece * 0.86, 0.07, RAYON_MAX);
    const k = this.pose ? 1 - Math.exp(-dt * 12) : 1;
    this.groupe.position.lerp(cible, k);
    this.rayon += (rayon - this.rayon) * k;
    this.groupe.scale.setScalar(this.rayon);
    this.pose = true;
    this.groupe.visible = true;
    // Il apparaît doucement, et s'efface à moitié pendant qu'on tient la pièce.
    this.opacite += ((tenue && !reel ? 0.4 : 1) - this.opacite) * (1 - Math.exp(-dt * 6));
    // Sur une vraie table, pas de plaque de verre : un anneau discret et l'ombre.
    this.verre += ((reel ? 0 : 1) - this.verre) * (1 - Math.exp(-dt * 8));
    this.anneau.material.opacity = (0.28 + 0.32 * this.verre) * this.opacite;
    this.repere.material.opacity = 0.16 * this.opacite * this.verre;
    this.disque.material.opacity = this.opacite * this.verre;
    this.ombre.material.opacity = 0.85 * this.opacite;

    // L'étiquette : au bord du plateau, du côté de la tête, penchée vers les yeux.
    const vers = this.v[3].copy(tete).sub(this.groupe.position).setY(0);
    if (vers.lengthSq() < 1e-6) vers.set(0, 0, 1);
    vers.normalize();
    this.etiquette.visible = this.cle !== null;
    this.etiquette.material.opacity = this.opacite;
    this.etiquette.position.copy(this.groupe.position).addScaledVector(vers, this.rayon + 0.04);
    this.etiquette.position.y += 0.02;
    this.etiquette.lookAt(this.v[0].copy(this.etiquette.position).addScaledVector(vers, 0.55).setY(this.etiquette.position.y + 0.83));

    // L'ombre : refaite quand la pièce ou le plateau a bougé (moins souvent pour une grosse pièce).
    const hauteur = Math.max(0.02, haut - this.groupe.position.y + 0.01);
    const u = this.vu;
    // (À un cheveu près : la pièce finit de glisser vers sa place pendant longtemps, sans que ça se voie.)
    const avant = u.matrice.elements;
    const bouge =
      u.version !== this.version() ||
      Math.abs(u.y - this.groupe.position.y) > 2e-4 ||
      Math.abs(u.rayon - this.rayon) > 2e-4 ||
      m.elements.some((x, i) => Math.abs(x - avant[i]) > (i >= 12 ? 1e-4 : 1e-7));
    const maintenant = performance.now();
    const attente = this.triangles() > 200000 ? 90 : 22;
    if (bouge && maintenant - u.quand >= attente) {
      u.version = this.version();
      u.matrice.copy(m);
      u.y = this.groupe.position.y;
      u.rayon = this.rayon;
      u.quand = maintenant;
      // La caméra voit tout le plateau, du plateau jusqu'au haut de la pièce (en mètres : three.js
      // ne compte pas la taille du plateau dans la vue d'une caméra).
      this.camera.left = this.camera.bottom = -this.rayon;
      this.camera.right = this.camera.top = this.rayon;
      this.camera.far = hauteur;
      this.camera.updateProjectionMatrix();
      this.dessinerOmbre();
    }
  }

  /** Dessine la pièce vue d'en dessous dans la petite image, puis la floute. */
  dessinerOmbre() {
    const R = this.renderer;
    const scene = this.scene;
    const cible0 = R.getRenderTarget();
    const yeux = R.xr.enabled;
    const fond0 = scene.background;
    const matiere0 = scene.overrideMaterial;
    const alpha0 = R.getClearAlpha();
    R.getClearColor(this.fond);
    // Dans le casque, three.js dessine avec les deux yeux : pas pour cette image-là.
    R.xr.enabled = false;
    scene.background = null;
    scene.overrideMaterial = this.matProfondeur;
    R.setClearColor(0x000000, 0);
    this.groupe.updateWorldMatrix(true, true);
    R.setRenderTarget(this.cible);
    R.clear();
    R.render(scene, this.camera);
    scene.overrideMaterial = matiere0;
    this.flouter(3.2);
    this.flouter(1.3);
    R.setRenderTarget(cible0);
    R.setClearColor(this.fond, alpha0);
    scene.background = fond0;
    R.xr.enabled = yeux;
  }

  flouter(force) {
    const R = this.renderer;
    this.carre.material = this.flouH;
    this.flouH.uniforms.tDiffuse.value = this.cible.texture;
    this.flouH.uniforms.h.value = force / TAILLE;
    R.setRenderTarget(this.cibleFlou);
    R.render(this.carre, this.cameraCarre);
    this.carre.material = this.flouV;
    this.flouV.uniforms.tDiffuse.value = this.cibleFlou.texture;
    this.flouV.uniforms.v.value = force / TAILLE;
    R.setRenderTarget(this.cible);
    R.render(this.carre, this.cameraCarre);
  }
}
