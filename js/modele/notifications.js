import { formatterDate, preparerRendezvous } from './calendrier.js';

// Alertes locales : rendez-vous du jour et retards, sans serveur push.
export function notificationsAPartirDeRendezvous(rendezvous, administrations, dateDuJour, enfants = []) {
  return rendezvous
    .map((rdv) => preparerRendezvous(rdv, administrations, dateDuJour))
    .filter((rdv) => rdv.statut === 'manqué' || (rdv.statut === 'prévu' && rdv.datePrevue === dateDuJour))
    .map((rdv) => {
      const enfant = enfants.find((e) => String(e.id) === String(rdv.enfantId));
      const retard = rdv.statut === 'manqué' ? ` · EN RETARD de ${rdv['retard']} jours` : '';
      return {
        cle: `${rdv.enfantId}|${rdv.codeVaccin}|${rdv.datePrevue}|${rdv.statut}`,
        codeVaccin: rdv.codeVaccin,
        datePrevue: rdv.datePrevue,
        statut: rdv.statut,
        retard: rdv['retard'],
        enfant: enfant ? { nom: enfant.nom, prenom: enfant.prenom, telephone: enfant.telephone } : null,
        titre: rdv.statut === 'manqué' ? `Retard : ${rdv.codeVaccin}` : `Aujourd’hui : ${rdv.codeVaccin}`,
        message: `${rdv.codeVaccin} prévu le ${formatterDate(rdv.datePrevue)}${retard}`
      };
    });
}

// Nom court conservé pour les imports des modules de modèle.
export const genererAlertes = notificationsAPartirDeRendezvous;

export function aPermissionNotifications() {
  return Boolean(globalThis.Notification && globalThis.Notification.permission === 'granted');
}

export async function demanderPermissionNotifications() {
  if (!globalThis.Notification) return 'unsupported';
  return globalThis.Notification.requestPermission();
}

export function creerNotification(alerte) {
  if (!aPermissionNotifications()) return null;
  return new globalThis.Notification(alerte.titre, {
    body: alerte.message,
    icon: 'icons/icon-192.png',
    tag: alerte.cle
  });
}
