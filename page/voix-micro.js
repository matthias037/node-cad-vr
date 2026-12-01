// Le micro du casque, ramené à 16 kHz en entiers 16 bits (page/voix.js le charge comme
// « AudioWorklet » : ce code tourne sur le fil du son, pas sur celui de l'image).
//
// Tous les dixièmes de seconde, il rend un paquet de 1 600 échantillons et le niveau du son
// (de 0 à 1), pour le témoin qui bat avec la voix.

const FREQUENCE = 16000;
const PAQUET = 1600;

class VoixMicro extends AudioWorkletProcessor {
  constructor() {
    super();
    /** Combien d'échantillons du micro font un échantillon rendu (3 à 48 kHz). */
    this.pas = sampleRate / FREQUENCE;
    this.position = 0;
    this.somme = 0;
    this.compte = 0;
    this.paquet = new Int16Array(PAQUET);
    this.n = 0;
    this.energie = 0;
  }

  process(entrees) {
    const canal = entrees[0]?.[0];
    if (!canal) return true;
    for (let i = 0; i < canal.length; i++) {
      // Moyenne des échantillons d'un pas : un filtre simple, suffisant pour la parole.
      this.somme += canal[i];
      this.compte++;
      this.position += 1;
      if (this.position < this.pas) continue;
      this.position -= this.pas;
      const v = this.somme / this.compte;
      this.somme = 0;
      this.compte = 0;
      this.energie += v * v;
      this.paquet[this.n++] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
      if (this.n < PAQUET) continue;
      const pcm = this.paquet.slice();
      this.port.postMessage({ pcm: pcm.buffer, niveau: Math.sqrt(this.energie / PAQUET) }, [pcm.buffer]);
      this.n = 0;
      this.energie = 0;
    }
    return true;
  }
}

registerProcessor('voix-micro', VoixMicro);
