// Écrire et dicter dans le casque, avec le clavier de Meta.
//
// Le navigateur du Quest sait montrer son clavier pendant la réalité mixte (« clavier système »
// de WebXR) : il suffit de donner la main à un champ de texte de la page. Ce clavier a une
// touche micro : on peut dicter au lieu de taper. Pendant qu'il est ouvert, la scène reste
// affichée mais les mains ne la pilotent plus ; on le referme avec sa touche « Terminé ».
//
// Ici : un champ de texte invisible, qu'on ouvre pour écrire (un message à l'assistant, une cote,
// un nom). Le texte arrive au fil de la frappe (surTexte), puis une dernière fois quand le
// clavier se referme (surFin). Chaque ouverture repart d'un champ vide : le clavier de Meta
// remplace de toute façon ce qu'il y trouve à la première touche.

export class SaisieTexte {
  /** @param {{renderer: import('three').WebGLRenderer}} o */
  constructor({ renderer }) {
    this.renderer = renderer;
    this.champ = document.createElement('input');
    this.champ.type = 'text';
    this.champ.autocomplete = 'off';
    this.champ.spellcheck = false;
    this.champ.enterKeyHint = 'done';
    this.champ.setAttribute('aria-label', 'Texte dicté ou tapé dans le casque');
    // Dans la page (sinon elle défile jusqu'à lui pendant la frappe), mais invisible et hors des clics.
    this.champ.style.cssText = 'position:fixed;left:12px;bottom:12px;width:50%;height:28px;opacity:0;pointer-events:none;z-index:-1;border:0;padding:0;';
    this.actif = null; // { surTexte, surFin }
    this.demande = 0;
    /** Pour les essais sans casque : fait comme si le clavier du casque était là. */
    this.forcer = false;
    this.champ.addEventListener('input', () => this.actif?.surTexte(this.champ.value));
    this.champ.addEventListener('blur', () => this.fermer());
    this.champ.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.fermer();
    });
  }

  /** Le clavier du casque est-il disponible ? (Hors du casque : le clavier de l'ordinateur.) */
  get possible() {
    const session = this.renderer.xr.getSession();
    return this.forcer || !session || session.isSystemKeyboardSupported === true;
  }

  /** Le clavier est-il ouvert (le champ a la main) ? */
  get ouvert() {
    return this.actif !== null && document.activeElement === this.champ;
  }

  /**
   * Ouvre le clavier. `surTexte(texte)` à chaque frappe ou mot dicté, `surFin(texte)` quand il
   * se referme. Renvoie vrai si le champ a bien pris la main.
   */
  ouvrir({ surTexte, surFin }) {
    this.fermer();
    if (!this.champ.isConnected) document.body.appendChild(this.champ);
    this.champ.value = '';
    this.actif = { surTexte, surFin };
    this.demande = performance.now();
    this.champ.focus({ preventScroll: true });
    return document.activeElement === this.champ;
  }

  /**
   * À appeler pendant un geste du casque (pincement, gâchette) : si le clavier n'est pas venu à
   * l'ouverture (demandée hors d'un geste, par un appui du doigt), il est redemandé là.
   */
  surGeste() {
    if (this.actif && document.activeElement !== this.champ && performance.now() - this.demande < 4000) this.champ.focus({ preventScroll: true });
  }

  /** La session redevient pleinement visible : le clavier vient de se fermer. */
  surVisibilite(etat) {
    if (etat === 'visible' && this.actif && performance.now() - this.demande > 600) this.fermer();
  }

  fermer() {
    const a = this.actif;
    if (!a) return;
    this.actif = null;
    a.surFin(this.champ.value);
    if (document.activeElement === this.champ) this.champ.blur();
  }

  /** La session est finie : le champ quitte la page. */
  retirer() {
    this.fermer();
    this.champ.remove();
  }

  /** Pour les essais : comme si le clavier avait écrit `texte`, puis s'était refermé. */
  simuler(texte) {
    if (!this.actif) return false;
    this.champ.value = texte;
    this.actif.surTexte(texte);
    this.fermer();
    return true;
  }
}
