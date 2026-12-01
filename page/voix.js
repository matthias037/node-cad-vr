// Commander à la voix dans le casque.
//
// Le bouton « Voix » (menu de la paume) allume l'écoute : le micro du casque part au pont, qui le
// fait reconnaître par le Mac (src/voix.ts, outils/dictee.swift) et renvoie l'ordre compris :
// « mesure », « éclate », « annule », « plus grand »… L'ordre fait ce que ferait le bouton du même
// nom. Rien n'est obligatoire : tout reste faisable sans la voix.
//
// Pendant l'écoute, un sous-titre flotte au-dessus de la bulle d'aide : un micro qui bat avec la
// voix, les mots entendus, puis l'ordre compris (coche verte) ou « ? » si ce n'en est pas un.
// L'écoute s'éteint seule après une minute sans parole. La voix ne parle jamais à l'assistant de
// NØDE CAD (un message à l'assistant coûte de l'argent).

import * as THREE from 'three';

const CARMIN = '#ef4a68';
const VERT = '#3ccf7a';
const AMBRE = '#ffb020';
const POLICE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
/** Sans parole pendant ce temps, l'écoute s'éteint (ms). */
const REPOS_MAX = 60000;
/** Le sous-titre : 26 cm de large, comme la bulle. */
const L = 1040;
const H = 136;
const LARGEUR = 0.26;
const INVITE = 'Dites « mesure », « éclate », « annule »';

export class Voix {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {(message: object) => void} o.envoyer un message au pont
   * @param {(tampon: ArrayBuffer) => void} o.envoyerSon un paquet de son au pont
   * @param {{jouer: Function, activer: Function}} o.son les petits sons de la page (page/doigts.js)
   * @param {(ordre: object) => boolean} o.surOrdre exécute un ordre ; faux s'il n'a rien pu faire
   */
  constructor({ scene, envoyer, envoyerSon, son, surOrdre }) {
    this.envoyer = envoyer;
    this.envoyerSon = envoyerSon;
    this.son = son;
    this.surOrdre = surOrdre;
    /** 'eteinte', 'demande' (micro), 'preparation' (le Mac), 'attente' (autorisation du Mac), 'ecoute', 'indisponible'. */
    this.etat = 'eteinte';
    /** Pourquoi la voix ne marche pas (état « indisponible » ou « attente »). */
    this.raison = null;
    this.flux = null;
    this.contexte = null;
    this.noeud = null;
    this.niveau = 0;
    this.niveauLisse = 0;
    this.dernierMot = 0;
    this.temps = 0;
    /** Ce que montre le sous-titre : {sorte, texte, jusqua}. */
    this.ligne = null;
    this.cle = null;
    /** Pour les essais : les phrases reçues, avec l'heure. */
    this.journal = [];

    this.canevas = document.createElement('canvas');
    this.canevas.width = L;
    this.canevas.height = H;
    this.texture = new THREE.CanvasTexture(this.canevas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sousTitre = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthTest: false, transparent: true, toneMapped: false }));
    this.sousTitre.scale.set(LARGEUR, (LARGEUR * H) / L, 1);
    this.sousTitre.renderOrder = 36;
    this.sousTitre.visible = false;
    this.sousTitre.name = 'sous-titre de la voix';
    // Le halo du micro : il bat avec la voix (on voit que le casque entend).
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: textureHalo(), depthTest: false, transparent: true, toneMapped: false, opacity: 0.8 }));
    this.halo.renderOrder = 35.5;
    this.halo.visible = false;
    this.halo.name = 'témoin de la voix';
    for (const o of [this.sousTitre, this.halo]) {
      o.raycast = () => {};
      scene.add(o);
    }
    this.droite = new THREE.Vector3();
  }

  /** L'écoute est allumée ou en train de s'allumer. */
  get active() {
    return this.etat === 'demande' || this.etat === 'preparation' || this.etat === 'attente' || this.etat === 'ecoute';
  }

  /** Le bouton « Voix ». */
  basculer() {
    if (this.active) this.eteindre();
    else void this.allumer();
  }

  /** Allume l'écoute : le micro d'abord (le casque demande l'accord une fois), puis le Mac. */
  async allumer() {
    if (this.active) return;
    this.raison = null;
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      return this.echouer('Ce navigateur ne donne pas accès au micro');
    }
    this.etat = 'demande';
    this.dire('info', 'Micro : répondez « Autoriser » dans le casque', 0);
    try {
      const flux = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      if (this.etat !== 'demande') {
        // Éteinte pendant la demande.
        for (const piste of flux.getTracks()) piste.stop();
        return;
      }
      this.flux = flux;
      const contexte = new AudioContext({ latencyHint: 'interactive' });
      this.contexte = contexte;
      await contexte.audioWorklet.addModule('/voix-micro.js');
      if (this.etat !== 'demande') return this.couperMicro();
      if (contexte.state === 'suspended') await contexte.resume().catch(() => {});
      const source = contexte.createMediaStreamSource(flux);
      const noeud = new AudioWorkletNode(contexte, 'voix-micro', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
      noeud.port.onmessage = (e) => {
        this.niveau = e.data.niveau;
        // Rien ne part tant que le Mac n'est pas prêt.
        if (this.etat === 'ecoute') this.envoyerSon(e.data.pcm);
      };
      // Relié à la sortie, muet : le navigateur fait alors tourner le micro sans rien faire entendre.
      const muet = contexte.createGain();
      muet.gain.value = 0;
      source.connect(noeud).connect(muet).connect(contexte.destination);
      this.noeud = noeud;
    } catch (e) {
      this.couperMicro();
      const refus = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
      const absent = e?.name === 'NotFoundError' || e?.name === 'NotSupportedError' || e?.name === 'OverconstrainedError';
      return this.echouer(
        refus ? 'Micro refusé : autorisez-le dans le navigateur du casque' : absent ? 'Pas de micro dans ce navigateur' : `Micro indisponible (${e?.message ?? e})`,
      );
    }
    this.etat = 'preparation';
    this.dire('info', 'La voix se prépare sur le Mac…', 0);
    this.envoyer({ type: 'voix', ecoute: true });
  }

  /** Éteint l'écoute et rend le micro. `mot` : ce qu'on en dit un instant dans le sous-titre. */
  eteindre(mot = 'Écoute éteinte') {
    if (!this.active) return;
    this.couperMicro();
    this.envoyer({ type: 'voix', ecoute: false });
    this.etat = 'eteinte';
    this.son.jouer(660, 0.1, 0.05, { glisse: 0.6 });
    this.dire('info', mot, 2200);
  }

  couperMicro() {
    for (const piste of this.flux?.getTracks() ?? []) piste.stop();
    this.flux = null;
    this.noeud?.disconnect();
    this.noeud = null;
    void this.contexte?.close().catch(() => {});
    this.contexte = null;
    this.niveau = 0;
  }

  echouer(raison) {
    this.etat = 'indisponible';
    this.raison = raison;
    this.dire('alerte', raison, 7000);
  }

  /** Le pont s'est relié de nouveau (il a redémarré) : on lui redit qu'on écoute. */
  surLiaison(ouverte) {
    if (!ouverte || !this.active || this.etat === 'demande') return;
    this.etat = 'preparation';
    this.envoyer({ type: 'voix', ecoute: true });
  }

  /** Un message « voix » du pont. */
  recevoir(m) {
    const maintenant = performance.now();
    if (m.etat === 'pret') {
      if (this.etat !== 'preparation' && this.etat !== 'attente') return;
      this.etat = 'ecoute';
      this.dernierMot = maintenant;
      this.son.jouer(660, 0.09, 0.05, { glisse: 1.5 });
      this.dire('invite', INVITE, 0);
    } else if (m.etat === 'attente') {
      if (!this.active) return;
      this.etat = 'attente';
      this.raison = m.raison ?? null;
      this.dire('alerte', m.raison ?? 'Autorisation à donner sur le Mac', 0);
    } else if (m.etat === 'indisponible') {
      if (!this.active) return;
      this.couperMicro();
      this.echouer(m.raison ?? 'La voix ne marche pas sur ce pont');
    } else if (this.etat !== 'ecoute') {
      // Une réponse arrivée après l'extinction.
    } else if (m.etat === 'parole') {
      this.dernierMot = maintenant;
      if (!this.ligne || this.ligne.sorte === 'invite') this.dire('partiel', '…', 0);
    } else if (m.etat === 'partiel') {
      this.dernierMot = maintenant;
      this.dire('partiel', m.texte, 0);
    } else if (m.etat === 'phrase') {
      this.dernierMot = maintenant;
      const fait = m.ordre ? this.surOrdre(m.ordre) !== false : false;
      this.journal.push({ t: maintenant, texte: m.texte, ordre: m.ordre ?? null, fait, ms: m.ms });
      if (this.journal.length > 50) this.journal.shift();
      if (!this.active) return; // l'ordre était « stop »
      if (fait) {
        this.son.jouer(880, 0.07, 0.06);
        this.son.jouer(1320, 0.1, 0.06, { delai: 0.07 });
        this.dire('compris', m.dit ?? m.texte, 2200);
      } else if (m.ordre) {
        this.dire('alerte', `${m.dit ?? m.texte} : pas encore possible`, 3000);
      } else {
        this.son.jouer(300, 0.1, 0.03);
        this.dire('inconnu', m.texte, 2600);
      }
    } else if (m.etat === 'rien') {
      if (this.ligne?.sorte === 'partiel') this.dire('invite', INVITE, 0);
    }
  }

  /** Hors du casque : plus de sous-titre. */
  cacher() {
    this.ligne = null;
    this.cle = null;
    this.sousTitre.visible = false;
    this.halo.visible = false;
  }

  /** Montre une ligne dans le sous-titre ; `duree` (ms) : 0 pour la garder. */
  dire(sorte, texte, duree) {
    this.ligne = { sorte, texte, jusqua: duree ? performance.now() + duree : 0 };
  }

  /**
   * À chaque image, dans le casque. `ancre` : la place de la bulle d'aide (le sous-titre se pose
   * juste au-dessus) ; `camera` : la caméra du casque.
   */
  mettreAJour(dt, ancre, camera) {
    const maintenant = performance.now();
    if (this.etat === 'ecoute' && maintenant - this.dernierMot > REPOS_MAX) this.eteindre('Écoute éteinte (silence)');
    if (this.ligne?.jusqua && maintenant > this.ligne.jusqua) {
      this.ligne = this.etat === 'ecoute' ? { sorte: 'invite', texte: INVITE, jusqua: 0 } : null;
    }
    const visible = this.ligne !== null;
    this.sousTitre.visible = visible;
    this.halo.visible = visible && this.etat === 'ecoute';
    if (!visible) {
      this.cle = null;
      return;
    }
    const cle = `${this.ligne.sorte}|${this.ligne.texte}|${this.etat}`;
    if (cle !== this.cle) {
      this.cle = cle;
      this.dessiner();
    }
    this.sousTitre.position.copy(ancre);
    this.sousTitre.position.y += 0.05;
    if (!this.halo.visible) return;
    // Le halo, derrière le micro (à gauche du sous-titre), grandit avec la voix et bat doucement.
    this.temps += dt;
    this.niveauLisse += (Math.min(1, this.niveau * 9) - this.niveauLisse) * Math.min(1, dt * 14);
    const hauteur = (LARGEUR * H) / L;
    this.droite.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this.halo.position.copy(this.sousTitre.position).addScaledVector(this.droite, -LARGEUR / 2 + hauteur / 2);
    this.halo.scale.setScalar(hauteur * (1.25 + 0.12 * Math.sin(this.temps * 5) + 1.5 * this.niveauLisse));
    this.halo.material.opacity = 0.45 + 0.5 * this.niveauLisse;
  }

  dessiner() {
    const { sorte, texte } = this.ligne;
    const c = this.canevas.getContext('2d');
    c.clearRect(0, 0, L, H);
    c.beginPath();
    c.roundRect(4, 4, L - 8, H - 8, (H - 8) / 2);
    c.fillStyle = 'rgba(16, 18, 24, 0.9)';
    c.fill();
    const teinte = sorte === 'compris' ? VERT : sorte === 'alerte' || sorte === 'inconnu' ? AMBRE : this.etat === 'ecoute' ? CARMIN : '#8a909c';
    c.lineWidth = 4;
    c.strokeStyle = sorte === 'compris' || sorte === 'alerte' || sorte === 'inconnu' ? teinte : 'rgba(255, 255, 255, 0.18)';
    c.stroke();
    // La pastille : un micro, une coche (compris) ou un point d'interrogation (pas un ordre).
    const cx = H / 2;
    const cy = H / 2;
    c.beginPath();
    c.arc(cx, cy, H / 2 - 16, 0, Math.PI * 2);
    c.fillStyle = teinte;
    c.fill();
    c.strokeStyle = '#ffffff';
    c.fillStyle = '#ffffff';
    c.lineWidth = 9;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (sorte === 'compris') {
      c.beginPath();
      c.moveTo(cx - 22, cy + 2);
      c.lineTo(cx - 6, cy + 18);
      c.lineTo(cx + 24, cy - 16);
      c.stroke();
    } else if (sorte === 'inconnu') {
      c.font = `800 64px ${POLICE}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('?', cx, cy + 4);
    } else {
      dessinerMicro(c, cx, cy, 0.62);
    }
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    const largeur = L - H - 46;
    let taille = sorte === 'compris' ? 58 : 46;
    const graisse = sorte === 'compris' ? 700 : sorte === 'partiel' || sorte === 'invite' ? 400 : 600;
    do {
      c.font = `${sorte === 'partiel' ? 'italic ' : ''}${graisse} ${taille}px ${POLICE}`;
      taille -= 2;
    } while (c.measureText(texte).width > largeur && taille > 30);
    let t = texte;
    while (t.length > 1 && c.measureText(t).width > largeur) t = `${t.slice(0, -2)}…`;
    c.fillStyle = sorte === 'invite' ? '#aeb4bf' : sorte === 'partiel' ? '#d6d9df' : '#ffffff';
    c.fillText(sorte === 'inconnu' ? `« ${t} »` : t, H + 8, cy + 3);
    this.texture.needsUpdate = true;
  }
}

/** Un micro au trait, centré en (cx, cy) ; `k` : sa taille (1 = 100 px de haut). */
export function dessinerMicro(c, cx, cy, k) {
  c.save();
  c.translate(cx, cy);
  c.scale(k, k);
  c.lineWidth = 9 / k;
  c.beginPath();
  c.roundRect(-13, -42, 26, 50, 13);
  c.fill();
  c.beginPath();
  c.arc(0, 0, 27, Math.PI * 0.08, Math.PI * 0.92);
  c.stroke();
  c.beginPath();
  c.moveTo(0, 27);
  c.lineTo(0, 42);
  c.moveTo(-16, 42);
  c.lineTo(16, 42);
  c.stroke();
  c.restore();
}

/** Un disque carmin qui s'efface vers le bord. */
function textureHalo() {
  const canevas = document.createElement('canvas');
  canevas.width = canevas.height = 128;
  const c = canevas.getContext('2d');
  const g = c.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(239, 74, 104, 0.85)');
  g.addColorStop(0.55, 'rgba(239, 74, 104, 0.35)');
  g.addColorStop(1, 'rgba(239, 74, 104, 0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canevas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
