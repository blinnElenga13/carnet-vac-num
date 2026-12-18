import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  creerPin,
  verifierPin,
  chiffrerObjet,
  dechiffrerObjet,
  octetsVersBase64
} from '../js/securite.js';

const encodeur = new TextEncoder();

function hex(tampon) {
  return [...new Uint8Array(tampon)].map((octet) => octet.toString(16).padStart(2, '0')).join('');
}

test('PIN : empreinte non lisible, chiffrement AES-GCM et refus d’un mauvais PIN', async () => {
  const { parametres, cle } = await creerPin('1234');
  assert.equal(parametres.pin, undefined);
  assert.equal(parametres.algorithme, 'pbkdf2-sha256');
  assert.ok(await verifierPin('1234', parametres));
  assert.equal(await verifierPin('9999', parametres), null);
  const objet = { nom: 'NGOMA', lot: 'LOT-123' };
  const payload = await chiffrerObjet(cle, objet);
  assert.notEqual(payload.donnees, JSON.stringify(objet));
  assert.deepEqual(await dechiffrerObjet(cle, payload), objet);
});

test('compatibilité : ancien vérificateur SHA-256 et ancienne payload AES-GCM', async () => {
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const selBase64 = octetsVersBase64(sel);
  const verifier = hex(await crypto.subtle.digest('SHA-256', encodeur.encode(`${selBase64}:1234`)));
  const parametres = { cle: 'pin', sel: selBase64, verifier };
  const materiau = await crypto.subtle.importKey('raw', encodeur.encode('1234'), 'PBKDF2', false, ['deriveKey']);
  const cleAncienne = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: sel, iterations: 100000, hash: 'SHA-256' },
    materiau, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const objet = { lot: 'LOT-ANCIEN', agent: 'Agent test' };
  const chiffre = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, cleAncienne, encodeur.encode(JSON.stringify(objet))
  );
  const payload = { iv: octetsVersBase64(iv), donnees: octetsVersBase64(new Uint8Array(chiffre)) };
  const cleRetrouvee = await verifierPin('1234', parametres);
  assert.ok(cleRetrouvee);
  assert.deepEqual(await dechiffrerObjet(cleRetrouvee, payload), objet);
});
