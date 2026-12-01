// Certificat local pour le mode réseau (--reseau) : WebXR n'ouvre la réalité mixte que sur une
// page sûre (HTTPS, ou « localhost »). Sans câble, le casque joint le Mac par son adresse sur le
// réseau : il faut alors du HTTPS. Le certificat est fait ici par openssl, signé par lui-même ;
// le navigateur du casque prévient une fois (« connexion non privée ») et on passe outre.

import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Les adresses IPv4 du Mac sur ses réseaux (Wi-Fi, Ethernet), sans la boucle locale. */
export function adressesReseau(): string[] {
  const adresses: string[] = [];
  for (const liste of Object.values(os.networkInterfaces())) {
    for (const a of liste ?? []) {
      if (a.family === 'IPv4' && !a.internal) adresses.push(a.address);
    }
  }
  return adresses;
}

export interface Certificat {
  key: Buffer;
  cert: Buffer;
  /** Empreinte SHA-256, pour la reconnaître dans l'avertissement du navigateur. */
  empreinte: string;
  neuf: boolean;
}

/** Le certificat du dossier s'il couvre ces adresses et vaut encore un jour ; sinon un nouveau. */
export function certificatLocal(dossier: string, adresses: string[]): Certificat {
  const fichierCle = path.join(dossier, 'cle.pem');
  const fichierCert = path.join(dossier, 'certificat.pem');
  try {
    const cert = fs.readFileSync(fichierCert);
    const x = new X509Certificate(cert);
    const san = x.subjectAltName ?? '';
    const valable = new Date(x.validTo).getTime() > Date.now() + 86_400_000;
    if (valable && adresses.every((a) => san.includes(`IP Address:${a}`))) {
      return { key: fs.readFileSync(fichierCle), cert, empreinte: x.fingerprint256, neuf: false };
    }
  } catch {
    // Pas encore de certificat : on le fait.
  }
  fs.mkdirSync(dossier, { recursive: true, mode: 0o700 });
  const noms = ['DNS:localhost', `DNS:${os.hostname()}`, 'IP:127.0.0.1', ...adresses.map((a) => `IP:${a}`)];
  execFileSync(
    'openssl',
    [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
      '-days', '397', '-subj', '/CN=NODE CAD VR (certificat local)',
      '-addext', `subjectAltName=${[...new Set(noms)].join(',')}`,
      '-addext', 'extendedKeyUsage=serverAuth',
      '-keyout', fichierCle, '-out', fichierCert,
    ],
    { stdio: 'pipe' },
  );
  fs.chmodSync(fichierCle, 0o600);
  const cert = fs.readFileSync(fichierCert);
  return { key: fs.readFileSync(fichierCle), cert, empreinte: new X509Certificate(cert).fingerprint256, neuf: true };
}
