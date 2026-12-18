import { test, expect } from '@playwright/test';

const resultatImpose = 'Enfant né le 01/10/2026, date du jour 14/12/2026\n'
  + 'PENTA1 prévu le 12/11/2026 (fait) · PENTA2 prévu le 10/12/2026 → EN RETARD de 4 jours\n'
  + 'PENTA3 prévu le 07/01/2027 · RR-FJ prévu le 01/07/2027';

test.setTimeout(60000);

async function entrerAvecPin(page, creation = false) {
  await expect(page.locator('#ecran-pin')).toBeVisible();
  await expect(page.locator('#bouton-pin')).toBeEnabled();
  await page.fill('#pin', '1234');
  if (creation) await page.fill('#pin-confirmation', '1234');
  await page.click('#bouton-pin');
  await expect(page.locator('#application')).toBeVisible();
}

async function aller(page, vue) {
  const hamburger = page.locator('#menu-hamburger');
  if (await hamburger.isVisible()) {
    if (await hamburger.getAttribute('aria-expanded') !== 'true') await hamburger.click();
  }
  await page.locator(`a[data-vue="${vue}"]`).click();
}

async function lireThemePersiste(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resoudre, rejeter) => {
      const demande = indexedDB.open('carnet-vaccination');
      demande.onsuccess = () => resoudre(demande.result);
      demande.onerror = () => rejeter(demande.error);
    });
    const parametre = await new Promise((resoudre, rejeter) => {
      const demande = db.transaction('parametres').objectStore('parametres').get('theme');
      demande.onsuccess = () => resoudre(demande.result);
      demande.onerror = () => rejeter(demande.error);
    });
    db.close();
    return parametre?.valeur || null;
  });
}

test('PIN, vaccination, notifications et persistance hors ligne', async ({ page, context }) => {
  const erreurs = [];
  page.on('pageerror', (erreur) => erreurs.push(erreur.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy|CSP/i.test(message.text())) erreurs.push(message.text());
  });

  await page.goto('./?date=2026-12-10');
  await expect(page.locator('#ecran-pin')).toBeVisible();
  await expect(page.locator('#application')).toBeHidden();
  await entrerAvecPin(page, true);
  expect(await page.locator('#cas-test-resultat').textContent()).toBe(resultatImpose);
  await expect(page.locator('#notifications .icone-cloche')).toBeVisible();
  await expect(page.locator('#notifications .texte-bouton')).toBeHidden();

  await page.click('#nouvel-enfant');
  await expect(page.locator('#form-enfant option[value="A"]')).toHaveCount(0);
  await page.fill('[name=nom]', 'NGOMA');
  await page.fill('[name=prenom]', 'Amina');
  await page.selectOption('[name=sexe]', 'F');
  await page.fill('[name=dateNaissance]', '2026-10-01');
  await page.fill('[name=parent]', 'Diallo');
  await page.fill('[name=telephone]', '06 123 4567');
  await page.fill('[name=quartier]', 'Mbou');
  await page.fill('[name=agent]', 'Agent fiche');
  await page.click('#form-enfant button[type=submit]');
  await expect(page.locator('#liste-enfants .carte-enfant')).toHaveCount(1);

  await aller(page, 'tableau');
  await page.fill('#date-reference', '2026-12-10');
  await aller(page, 'jour');
  await expect(page.locator('#attendus-jour')).toContainText('PENTA2');
  await expect(page.locator('#attendus-jour')).toContainText('06 123 4567');
  await expect(page.locator('#retards-jour')).toContainText('PENTA1');
  await expect(page.locator('#retards-jour')).toContainText('06 123 4567');

  await page.click('#notifications');
  await expect(page.locator('#dialog-notifications')).toBeVisible();
  await expect(page.locator('#liste-notifications')).toContainText('PENTA1');
  await expect(page.locator('#liste-notifications')).toContainText('PENTA2');
  await page.click('#dialog-notifications [data-fermer]');

  await aller(page, 'enfants');
  await page.locator('#liste-enfants .carte-enfant').first().click();
  await expect(page.locator('#dialog-fiche')).toBeVisible();
  await expect(page.locator('#fiche-contenu')).toContainText('BCG');
  await expect(page.locator('#fiche-contenu')).toContainText('RR-FJ');
  await expect(page.locator('#fiche-agent')).toContainText('Agent fiche');
  await expect(page.locator('#fiche-modifier')).toHaveClass(/bouton-modifier/);
  await expect(page.locator('#fiche-supprimer')).toHaveClass(/bouton-danger/);
  expect(await page.locator('#fiche-modifier').evaluate((bouton) => getComputedStyle(bouton).backgroundColor)).toBe('rgb(29, 78, 216)');
  expect(await page.locator('#fiche-supprimer').evaluate((bouton) => getComputedStyle(bouton).backgroundColor)).toBe('rgb(180, 35, 24)');

  await page.click('#fiche-vacciner');
  await page.selectOption('#vaccination-vaccin', 'PENTA1');
  await page.fill('#form-vaccination [name=date]', '2026-11-12');
  await page.fill('#form-vaccination [name=lot]', 'LOT-123');
  await page.fill('#form-vaccination [name=agent]', 'Agent vaccination');
  await page.click('#form-vaccination button[type=submit]');
  await expect(page.locator('#dialog-vaccination')).toBeHidden();

  await aller(page, 'stats');
  await page.fill('#mois-stats', '2026-11');
  await expect(page.locator('#stats-doses')).toHaveText('1');
  await expect(page.locator('#stats-couverture')).toHaveText('100 %');

  await aller(page, 'enfants');
  await page.locator('#liste-enfants .carte-enfant').first().click();
  await expect(page.locator('#fiche-contenu')).toContainText('LOT-123');
  await expect(page.locator('#fiche-contenu')).toContainText('Agent vaccination');
  await page.click('#fiche-vacciner');
  const optionPENTA1 = page.locator('#vaccination-vaccin option[value="PENTA1"]');
  await expect(optionPENTA1).toBeDisabled();
  await expect(optionPENTA1).toContainText('déjà administré');
  await expect(page.locator('#vaccination-vaccin option[value="PENTA2"]')).toBeEnabled();
  // Simule une tentative de contournement pour vérifier aussi la validation métier.
  await page.evaluate(() => {
    const select = document.querySelector('#vaccination-vaccin');
    select.querySelector('option[value="PENTA1"]').disabled = false;
    select.value = 'PENTA1';
  });
  await page.fill('#form-vaccination [name=date]', '2026-11-13');
  await page.fill('#form-vaccination [name=lot]', 'LOT-456');
  await page.fill('#form-vaccination [name=agent]', 'Agent vaccination');
  await page.click('#form-vaccination button[type=submit]');
  await expect(page.locator('#erreur-vaccination')).toHaveText('Ce vaccin a déjà été administré à cet enfant.');
  await page.click('#dialog-vaccination [data-fermer]');

  await page.click('#verrouiller');
  await expect(page.locator('#ecran-pin')).toBeVisible();
  await expect(page.locator('#application')).toBeHidden();
  await expect(page.locator('#liste-enfants .carte-enfant')).toHaveCount(0);
  await page.fill('#pin', '9999');
  await page.click('#bouton-pin');
  await expect(page.locator('#erreur-pin')).toHaveText('Code PIN incorrect.');
  await entrerAvecPin(page);
  await aller(page, 'enfants');
  await expect(page.locator('#liste-enfants .carte-enfant')).toHaveCount(1);

  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#ecran-pin')).toBeVisible();
  await entrerAvecPin(page);
  await aller(page, 'enfants');
  await expect(page.locator('#liste-enfants .carte-enfant')).toHaveCount(1);
  await expect(page.locator('#etat-reseau')).toHaveText('Hors ligne');
  expect(erreurs).toEqual([]);
});

test('modifier la fiche, changer l’agent et supprimer en cascade', async ({ page }) => {
  await page.goto('./?date=2026-12-10');
  await entrerAvecPin(page, true);
  await page.click('#nouvel-enfant');
  await page.fill('#form-enfant [name=nom]', 'NGOMA');
  await page.fill('#form-enfant [name=prenom]', 'Amina');
  await page.selectOption('#form-enfant [name=sexe]', 'F');
  await page.fill('#form-enfant [name=dateNaissance]', '2026-10-01');
  await page.fill('#form-enfant [name=parent]', 'Diallo');
  await page.fill('#form-enfant [name=telephone]', '06 123 4567');
  await page.fill('#form-enfant [name=quartier]', 'Mbou');
  await page.fill('#form-enfant [name=agent]', 'Agent initial');
  await page.click('#form-enfant button[type=submit]');
  await aller(page, 'enfants');
  await page.locator('#liste-enfants .carte-enfant').first().click();
  await expect(page.locator('#fiche-agent')).toContainText('Agent initial');

  await page.click('#fiche-modifier');
  await expect(page.locator('#dialog-enfant')).toBeVisible();
  await page.fill('#form-enfant [name=nom]', 'NGOMA-MODIFIE');
  await page.fill('#form-enfant [name=prenom]', 'Amina');
  await page.selectOption('#form-enfant [name=sexe]', 'M');
  await page.fill('#form-enfant [name=dateNaissance]', '2026-11-01');
  await page.fill('#form-enfant [name=parent]', 'Parent modifié');
  await page.fill('#form-enfant [name=telephone]', '07 999 8888');
  await page.fill('#form-enfant [name=quartier]', 'Centre');
  await page.fill('#form-enfant [name=agent]', 'Agent modifié');
  await page.click('#form-enfant button[type=submit]');
  await expect(page.locator('#dialog-enfant')).toBeHidden();
  await expect(page.locator('#fiche-titre')).toContainText('Amina NGOMA-MODIFIE');
  await expect(page.locator('#fiche-infos')).toContainText('Masculin');
  await expect(page.locator('#fiche-infos')).toContainText('Parent modifié');
  await expect(page.locator('#fiche-infos')).toContainText('07 999 8888');
  await expect(page.locator('#fiche-infos')).toContainText('Centre');
  await expect(page.locator('#fiche-agent')).toContainText('Agent modifié');
  await expect(page.locator('#fiche-contenu')).toContainText('01/11/2026');

  await page.click('#fiche-vacciner');
  await page.selectOption('#vaccination-vaccin', 'PENTA1');
  await page.fill('#form-vaccination [name=date]', '2026-12-13');
  await page.fill('#form-vaccination [name=lot]', 'LOT-MODIF');
  await page.fill('#form-vaccination [name=agent]', 'Agent avant');
  await page.click('#form-vaccination button[type=submit]');
  await aller(page, 'enfants');
  await page.locator('#liste-enfants .carte-enfant').first().click();
  await page.locator('#fiche-contenu button', { hasText: 'Modifier l’agent' }).click();
  await expect(page.locator('#dialog-agent')).toBeVisible();
  await page.fill('#form-agent [name=agent]', 'Agent après');
  await page.click('#form-agent button[type=submit]');
  await expect(page.locator('#dialog-agent')).toBeHidden();
  await expect(page.locator('#fiche-contenu')).toContainText('Agent après');
  await expect(page.locator('#fiche-contenu')).not.toContainText('Agent avant');

  await page.click('#fiche-supprimer');
  await expect(page.locator('#dialog-suppression')).toBeVisible();
  await page.click('#annuler-suppression');
  await expect(page.locator('#dialog-fiche')).toBeVisible();
  await page.click('#fiche-supprimer');
  await page.click('#confirmer-suppression');
  await expect(page.locator('#dialog-suppression')).toBeHidden();
  await aller(page, 'enfants');
  await expect(page.locator('#liste-enfants .carte-enfant')).toHaveCount(0);

  const compteurs = await page.evaluate(async () => {
    const db = await new Promise((resoudre, rejeter) => {
      const demande = indexedDB.open('carnet-vaccination');
      demande.onsuccess = () => resoudre(demande.result);
      demande.onerror = () => rejeter(demande.error);
    });
    const resultat = {};
    for (const magasin of ['enfants', 'administrations', 'rendezvous']) {
      resultat[magasin] = await new Promise((resoudre, rejeter) => {
        const demande = db.transaction(magasin).objectStore(magasin).count();
        demande.onsuccess = () => resoudre(demande.result);
        demande.onerror = () => rejeter(demande.error);
      });
    }
    db.close();
    return resultat;
  });
  expect(compteurs).toEqual({ enfants: 0, administrations: 0, rendezvous: 0 });
});

test('barre mobile GREENCARD et cadenas sans débordement', async ({ page }) => {
  await page.goto('./');
  await entrerAvecPin(page, true);
  await expect(page.locator('.titre-application h1')).toHaveText('GREENCARD');
  await expect(page.locator('.titre-application .sur-titre')).toHaveCount(0);
  await expect(page.locator('.barre')).not.toContainText('PEV');
  await expect(page.locator('.barre')).not.toContainText('Carnet de vaccination');
  await expect(page.locator('#verrouiller')).toHaveAttribute('aria-label', 'Verrouiller');
  await expect(page.locator('#verrouiller .icone-cadenas')).toBeVisible();
  await expect(page.locator('#verrouiller .texte-verrouiller')).toBeHidden();

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const barre = await page.locator('.barre').boundingBox();
    expect(barre.width).toBeLessThanOrEqual(width);
  }

  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.locator('#verrouiller .texte-verrouiller')).toBeVisible();
});

test('menu hamburger mobile, menu latéral desktop et thème persistant', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./');
  await entrerAvecPin(page, true);

  await expect(page.locator('#menu-hamburger')).toBeVisible();
  await expect(page.locator('#theme')).toBeHidden();
  await page.click('#menu-hamburger');
  await expect(page.locator('#menu-hamburger')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#navigation-principale')).toHaveClass(/ouvert/);
  await expect(page.locator('#theme-menu')).toBeVisible();
  await expect(page.locator('#theme-menu .icone-lampe')).toBeVisible();
  await expect(page.locator('#menu-hamburger .icone-bouton')).toBeVisible();
  await page.click('#theme-menu');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#theme-menu')).toHaveText('Mode clair');
  await expect(page.locator('#theme-menu .icone-lampe')).toBeVisible();
  await page.click('a[data-vue=enfants]');
  await expect(page.locator('#navigation-principale')).not.toHaveClass(/ouvert/);

  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(page.locator('#menu-hamburger')).toBeHidden();
  await expect(page.locator('#navigation-principale')).toBeVisible();
  await expect(page.locator('#theme')).toBeVisible();
  await expect(page.locator('#theme-menu')).toBeHidden();

  await page.click('#theme');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.click('#theme');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => lireThemePersiste(page)).toBe('dark');
  await page.reload();
  await expect(page.locator('#ecran-pin')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await entrerAvecPin(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
