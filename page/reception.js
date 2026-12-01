// Réception de ce qu'envoie le pont VR (src/pont.ts), par un WebSocket sur /flux :
// - messages texte : l'état de la liaison (« etat »), le découpage de la fenêtre de NØDE CAD
//   (« disposition »), l'état de sa capture (« ecran-etat ») ;
// - paquets binaires : la pièce (« NVR1 », src/paquet.ts) ou une image de la fenêtre (« NVRE »).
// Dans l'autre sens, la page envoie au pont : montrer ou cacher l'écran, et les gestes faits
// sur ses vitres (pointer, cliquer, taper) ; et, en binaire, le son du micro (page/voix.js).

const magie = (vue) => String.fromCharCode(vue.getUint8(0), vue.getUint8(1), vue.getUint8(2), vue.getUint8(3));

/**
 * Lit un paquet « NVR1 ». Les tableaux renvoyés sont des vues sur `tampon` (pas de copie).
 * Un corps déjà envoyé avant arrive avec `donnees: null` : la page le garde de la fois d'avant.
 */
export function decoderPiece(tampon) {
  const vue = new DataView(tampon);
  if (magie(vue) !== 'NVR1') throw new Error(`paquet inconnu (${magie(vue)})`);
  const longueur = vue.getUint32(4, true);
  const entete = JSON.parse(new TextDecoder().decode(new Uint8Array(tampon, 8, longueur)));
  const base = 8 + longueur;
  const tranche = (Type, [debut, octets]) => new Type(tampon, base + debut, octets / Type.BYTES_PER_ELEMENT);
  const corps = entete.corps.map((c) => {
    const d = c.donnees;
    if (!d) return { ...c, donnees: null };
    return {
      ...c,
      donnees: {
        positions: tranche(Float32Array, d.positions),
        normales: tranche(Int16Array, d.normales),
        indices: tranche(d.indices[2] === 16 ? Uint16Array : Uint32Array, d.indices),
        aretes: tranche(Float32Array, d.aretes),
      },
    };
  });
  return { entete, corps };
}

/** Lit un paquet « NVRE » : l'en-tête ({n, l, h, lp, hp, type}) et l'image (JPEG ou PNG). */
export function decoderImage(tampon) {
  const vue = new DataView(tampon);
  if (magie(vue) !== 'NVRE') throw new Error(`paquet inconnu (${magie(vue)})`);
  const longueur = vue.getUint32(4, true);
  const entete = JSON.parse(new TextDecoder().decode(new Uint8Array(tampon, 8, longueur)));
  return { entete, octets: new Uint8Array(tampon, 8 + longueur) };
}

/**
 * Se relie au pont et rappelle `surPiece`, `surImage`, `surEtat` (messages texte du pont, selon
 * leur « type ») et `surLiaison(ouverte)`. Se reconnecte seul quand le pont redémarre.
 * Renvoie `envoyer(message)` et `envoyerSon(tampon)` ; le choix de montrer l'écran est redit au
 * pont après une reconnexion.
 */
export function relier({ surPiece, surImage, surEtat, surLiaison }) {
  const code = new URLSearchParams(location.search).get('code');
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/flux${code ? `?code=${encodeURIComponent(code)}` : ''}`;
  let ws = null;
  let essais = 0;
  let voirEcran = false;
  const envoyer = (message) => {
    if (message.type === 'ecran') voirEcran = message.voir === true;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };
  const ouvrir = () => {
    ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      essais = 0;
      surLiaison(true);
      if (voirEcran) ws.send(JSON.stringify({ type: 'ecran', voir: true }));
    };
    ws.onmessage = (ev) => {
      try {
        if (typeof ev.data === 'string') {
          surEtat(JSON.parse(ev.data));
          return;
        }
        const vue = new DataView(ev.data);
        if (magie(vue) === 'NVRE') surImage(decoderImage(ev.data));
        else surPiece(decoderPiece(ev.data));
      } catch (e) {
        console.error('Message du pont illisible', e);
      }
    };
    ws.onclose = () => {
      surLiaison(false);
      setTimeout(ouvrir, Math.min(5000, 400 * 2 ** essais++));
    };
  };
  ouvrir();
  /** Un paquet de son du micro (page/voix.js), tel quel. */
  const envoyerSon = (tampon) => {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(tampon);
  };
  return { envoyer, envoyerSon };
}
