import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  notificationsAPartirDeRendezvous,
  genererAlertes,
  aPermissionNotifications,
  demanderPermissionNotifications,
  creerNotification
} from '../js/modele/notifications.js';

const enfants = [{ id: 1, nom: 'NGOMA', prenom: 'Amina', telephone: '06 123 4567' }];

test('notifications : rendez-vous du jour et retards, sans les vaccinations futures ou faites', () => {
  const rendezvous = [
    { id: 'a', enfantId: 1, codeVaccin: 'PENTA1', datePrevue: '2026-12-10', statut: 'prévu' },
    { id: 'b', enfantId: 1, codeVaccin: 'PENTA2', datePrevue: '2026-12-14', statut: 'prévu' },
    { id: 'c', enfantId: 1, codeVaccin: 'PENTA3', datePrevue: '2026-12-15', statut: 'prévu' },
    { id: 'd', enfantId: 1, codeVaccin: 'BCG', datePrevue: '2026-10-01', statut: 'fait' }
  ];
  const alertes = notificationsAPartirDeRendezvous(rendezvous, [], '2026-12-14', enfants);
  assert.deepEqual(alertes.map((alerte) => alerte.codeVaccin), ['PENTA1', 'PENTA2']);
  assert.equal(alertes[0].statut, 'manqué');
  assert.equal(alertes[0].retard, 4);
  assert.match(alertes[0].message, /EN RETARD de 4 jours/);
  assert.equal(alertes[1].statut, 'prévu');
  assert.equal(alertes[1].enfant.telephone, '06 123 4567');
  assert.deepEqual(genererAlertes(rendezvous, [], '2026-12-14', enfants), alertes);
});

test('notifications : une administration fait disparaître l’alerte de retard', () => {
  const rendezvous = [{ enfantId: 1, codeVaccin: 'PENTA1', datePrevue: '2026-12-10', statut: 'prévu' }];
  const administrations = [{ enfantId: 1, codeVaccin: 'PENTA1', date: '2026-12-11' }];
  assert.deepEqual(notificationsAPartirDeRendezvous(rendezvous, administrations, '2026-12-14', enfants), []);
});

test('permission navigateur : demande, création et repli si la permission est refusée', async (t) => {
  const notificationOriginale = globalThis.Notification;
  t.after(() => {
    if (notificationOriginale === undefined) delete globalThis.Notification;
    else globalThis.Notification = notificationOriginale;
  });
  class NotificationSimulee {
    static permission = 'default';
    static async requestPermission() {
      this.permission = 'granted';
      return this.permission;
    }
    constructor(titre, options) {
      this.titre = titre;
      this.options = options;
    }
  }
  globalThis.Notification = NotificationSimulee;
  assert.equal(aPermissionNotifications(), false);
  assert.equal(await demanderPermissionNotifications(), 'granted');
  assert.equal(aPermissionNotifications(), true);
  const notification = creerNotification({ titre: 'Retard', message: 'PENTA1', cle: 'cle-test' });
  assert.equal(notification.titre, 'Retard');
  assert.equal(notification.options.tag, 'cle-test');
  NotificationSimulee.permission = 'denied';
  assert.equal(creerNotification({ titre: 'Retard' }), null);
});
