import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { CanalNodeCad } from '../src/nodecad.ts';

/** Un faux NØDE CAD : il répond à chaque requête par ce que rend `repondre` (ou rien). */
function fauxNodeCad(repondre: (methode: string, n: number) => Record<string, unknown> | null): Promise<{ port: number; fermer: () => void; recues: string[] }> {
  const recues: string[] = [];
  const compte = new Map<string, number>();
  const serveur = net.createServer((prise) => {
    let tampon = '';
    prise.setEncoding('utf8');
    prise.on('data', (morceau: string) => {
      tampon += morceau;
      let fin: number;
      while ((fin = tampon.indexOf('\n')) >= 0) {
        const m = JSON.parse(tampon.slice(0, fin)) as { id: number; method: string };
        tampon = tampon.slice(fin + 1);
        recues.push(m.method);
        const n = (compte.get(m.method) ?? 0) + 1;
        compte.set(m.method, n);
        const r = m.method === 'control.subscribe' ? { ok: true, result: { document_id: 'd', revision: 1 } } : repondre(m.method, n);
        if (r) prise.write(`${JSON.stringify({ id: m.id, ...r })}\n`);
      }
    });
  });
  return new Promise((pret) => {
    serveur.listen(0, '127.0.0.1', () => {
      const port = (serveur.address() as net.AddressInfo).port;
      pret({ port, recues, fermer: () => serveur.close() });
    });
  });
}

async function relier(port: number): Promise<CanalNodeCad> {
  const canal = new CanalNodeCad({ port, jeton: 'jeton-de-test' });
  await new Promise<void>((pret) => {
    canal.once('relie', () => pret());
    canal.demarrer();
  });
  return canal;
}

test('une commande longue : NØDE CAD dit « encore en cours », le pont attend sa fin sans la relancer', async () => {
  const faux = await fauxNodeCad((methode, n) => {
    if (methode === 'engine.script') return { ok: false, running: true, error: 'timeout: `engine.script` is still running in the app and will still apply when it finishes' };
    if (methode === 'control.pending') {
      return n < 3
        ? { ok: true, result: { pending: 'engine.script', done: false, running_s: 60 + n } }
        : { ok: true, result: { pending: 'engine.script', done: true, reply: { ok: true, result: [{ feature: 7, name: 'Hole2' }] } } };
    }
    return { ok: true, result: null };
  });
  const canal = await relier(faux.port);
  try {
    const r = await canal.requeteLongue<{ feature: number }[]>('engine.script', { commands: [] }, 5000, 20);
    assert.deepEqual(r, [{ feature: 7, name: 'Hole2' }]);
    // La commande n'est partie qu'une fois ; le reste, ce sont des questions « où en es-tu ? ».
    assert.deepEqual(faux.recues, ['control.subscribe', 'engine.script', 'control.pending', 'control.pending', 'control.pending']);
  } finally {
    canal.arreter();
    faux.fermer();
  }
});

test('une commande longue : finie sans redonner sa réponse, refusée à la fin, ou une vraie erreur', async () => {
  let cas = 'sans-reponse';
  const faux = await fauxNodeCad((methode) => {
    if (methode === 'engine.script') return cas === 'erreur' ? { ok: false, error: 'invalid parameters' } : { ok: false, running: true, error: 'timeout: still running in the app' };
    if (methode === 'control.pending') {
      return cas === 'sans-reponse'
        ? { ok: true, result: { pending: null } }
        : { ok: true, result: { pending: 'engine.script', done: true, reply: { ok: false, error: 'step 1 (file.export_obj): nothing to export' } } };
    }
    return { ok: true, result: null };
  });
  const canal = await relier(faux.port);
  try {
    assert.equal(await canal.requeteLongue('engine.script', {}, 5000, 20), null);
    cas = 'refusee';
    await assert.rejects(canal.requeteLongue('engine.script', {}, 5000, 20), /nothing to export/);
    cas = 'erreur';
    await assert.rejects(canal.requeteLongue('engine.script', {}, 5000, 20), /invalid parameters/);
  } finally {
    canal.arreter();
    faux.fermer();
  }
});
