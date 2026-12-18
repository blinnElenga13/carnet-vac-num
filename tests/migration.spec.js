import { test, expect } from '@playwright/test';

test.setTimeout(60000);

async function aller(page, vue) {
  const hamburger = page.locator('#menu-hamburger');
  if (await hamburger.isVisible()) await hamburger.click();
  await page.locator(`a[data-vue="${vue}"]`).click();
}

async function preparerAncienneBase(page, mode) {
  await page.goto('./hors-ligne.html');
  await page.evaluate(async (modeAncien) => {
    const db = await new Promise((resoudre, rejeter) => {
      const demande = indexedDB.open('carnet-vaccination', 1);
      demande.onupgradeneeded = () => {
        const base = demande.result;
        base.createObjectStore('enfants', { keyPath: 'id', autoIncrement: true });
        base.createObjectStore('vaccins', { keyPath: 'code' });
        base.createObjectStore('administrations', { keyPath: 'id', autoIncrement: true });
        base.createObjectStore('rendezvous', { keyPath: 'id', autoIncrement: true });
        if (modeAncien === 'legacy') base.createObjectStore('parametres', { keyPath: 'cle' });
      };
      demande.onsuccess = () => resoudre(demande.result);
      demande.onerror = () => rejeter(demande.error);
    });
    const base64 = (octets) => {
      let texte = '';
      for (const octet of octets) texte += String.fromCharCode(octet);
      return btoa(texte);
    };
    const hex = (tampon) => [...new Uint8Array(tampon)]
      .map((octet) => octet.toString(16).padStart(2, '0')).join('');
    const encodeur = new TextEncoder();
    let parametresPin = null;
    let payloadEnfant = null;
    let payloadAdministration = null;
    if (modeAncien === 'legacy') {
      const sel = crypto.getRandomValues(new Uint8Array(16));
      const selBase64 = base64(sel);
      const verifier = hex(await crypto.subtle.digest('SHA-256', encodeur.encode(`${selBase64}:1234`)));
      parametresPin = { cle: 'pin', sel: selBase64, verifier };
      const materiau = await crypto.subtle.importKey('raw', encodeur.encode('1234'), 'PBKDF2', false, ['deriveKey']);
      const cle = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: sel, iterations: 100000, hash: 'SHA-256' },
        materiau, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
      );
      const chiffrer = async (objet) => {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const donnees = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, encodeur.encode(JSON.stringify(objet)));
        return { iv: base64(iv), donnees: base64(new Uint8Array(donnees)) };
      };
      payloadEnfant = await chiffrer({
        nom: 'ANCIEN', prenom: 'Amina', sexe: 'F', dateNaissance: '2026-10-01',
        parent: 'Diallo', telephone: '06 123 4567', quartier: 'Mbou'
      });
      payloadAdministration = await chiffrer({ lot: 'LOT-ANCIEN', agent: 'Agent test' });
    }
    const transaction = db.transaction(
      modeAncien === 'legacy'
        ? ['enfants', 'administrations', 'rendezvous', 'parametres']
        : ['enfants', 'rendezvous'], 'readwrite'
    );
    if (modeAncien === 'legacy') {
      transaction.objectStore('parametres').put(parametresPin);
      transaction.objectStore('enfants').add({ id: 1, payload: payloadEnfant });
      transaction.objectStore('administrations').add({
        id: 1, enfantId: 1, codeVaccin: 'PENTA1', date: '2026-11-12', payload: payloadAdministration
      });
      transaction.objectStore('rendezvous').add({
        id: 1, enfantId: 1, codeVaccin: 'PENTA1', datePrevue: '2026-11-12', statut: 'fait'
      });
    } else {
      transaction.objectStore('enfants').add({
        id: 1, nom: 'NGOMA', prenom: 'Amina', sexe: 'F', dateNaissance: '2026-10-01',
        parent: 'Diallo', telephone: '06 123 4567', quartier: 'Mbou'
      });
      transaction.objectStore('rendezvous').add({
        id: 1, enfantId: 1, codeVaccin: 'PENTA1', datePrevue: '2026-11-12', statut: 'prévu'
      });
    }
    await new Promise((resoudre, rejeter) => {
      transaction.oncomplete = resoudre;
      transaction.onerror = () => rejeter(transaction.error);
      transaction.onabort = () => rejeter(transaction.error);
    });
    db.close();
  }, mode);
}

for (const mode of ['clair', 'legacy']) {
  test(`migration des données ${mode} vers le chiffrement PIN`, async ({ page }) => {
    await preparerAncienneBase(page, mode);
    await page.goto('./?date=2026-12-14');
    await expect(page.locator('#ecran-pin')).toBeVisible();
    await expect(page.locator('#bouton-pin')).toBeEnabled();
    await page.fill('#pin', '1234');
    if (mode === 'clair') await page.fill('#pin-confirmation', '1234');
    await page.click('#bouton-pin');
    await expect(page.locator('#application')).toBeVisible();
    await aller(page, 'enfants');
    await expect(page.locator('#liste-enfants')).toContainText(mode === 'legacy' ? 'ANCIEN' : 'NGOMA');
    await page.locator('#liste-enfants .carte-enfant').first().click();
    if (mode === 'legacy') await expect(page.locator('#fiche-contenu')).toContainText('LOT-ANCIEN');
    await page.click('#dialog-fiche [data-fermer]');

    const enregistrements = await page.evaluate(async () => {
      const db = await new Promise((resoudre, rejeter) => {
        const demande = indexedDB.open('carnet-vaccination');
        demande.onsuccess = () => resoudre(demande.result);
        demande.onerror = () => rejeter(demande.error);
      });
      const resultat = {};
      for (const magasin of ['enfants', 'administrations', 'rendezvous']) {
        resultat[magasin] = await new Promise((resoudre, rejeter) => {
          const demande = db.transaction(magasin).objectStore(magasin).getAll();
          demande.onsuccess = () => resoudre(demande.result);
          demande.onerror = () => rejeter(demande.error);
        });
      }
      db.close();
      return resultat;
    });
    for (const magasin of ['enfants', 'administrations', 'rendezvous']) {
      for (const enregistrement of enregistrements[magasin]) {
        expect(enregistrement.payload).toBeTruthy();
        expect(enregistrement.nom).toBeUndefined();
        expect(enregistrement.codeVaccin).toBeUndefined();
      }
    }

    await page.reload();
    await expect(page.locator('#ecran-pin')).toBeVisible();
    await expect(page.locator('#bouton-pin')).toBeEnabled();
    await page.fill('#pin', '1234');
    await page.click('#bouton-pin');
    await expect(page.locator('#application')).toBeVisible();
    await aller(page, 'enfants');
    await expect(page.locator('#liste-enfants')).toContainText(mode === 'legacy' ? 'ANCIEN' : 'NGOMA');
  });
}
