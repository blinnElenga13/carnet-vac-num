import * as stockage from './stockage.js';
import {
  dateValide,
  formatterDate,
  preparerRendezvous,
  formaterCasImpose,
  rechercherEnfants,
  statistiquesMensuelles
} from './modele/calendrier.js';
import { validerEnfant, validerAdministration } from './modele/validation.js';
import { creerPin, verifierPin } from './securite.js';
import {
  notificationsAPartirDeRendezvous,
  aPermissionNotifications,
  demanderPermissionNotifications,
  creerNotification
} from './modele/notifications.js';

const $ = (selecteur) => document.querySelector(selecteur);
const VUES = ['tableau', 'enfants', 'jour', 'stats', 'calendrier'];
const etat = {
  cle: null,
  donneesInitiales: null,
  vaccinsExercice: [],
  vaccins: [],
  enfants: [],
  administrations: [],
  rendezvous: [],
  dateReference: dateReferenceInitiale(),
  ficheEnfantId: null,
  enfantEnModification: null,
  administrationEnModification: null,
  suppressionEnfantId: null,
  modePin: 'creation',
  notifications: [],
  notificationsNotifiees: new Set(),
  stockageAnalyse: null
};
let minuteurMessage;
let fileTheme = Promise.resolve();

function dateReferenceInitiale() {
  const dateInjectee = new URLSearchParams(location.search).get('date');
  return dateValide(dateInjectee) ? dateInjectee : dateDuJour();
}

function dateDuJour() {
  const maintenant = new Date();
  const mois = String(maintenant.getMonth() + 1).padStart(2, '0');
  const jour = String(maintenant.getDate()).padStart(2, '0');
  return `${maintenant.getFullYear()}-${mois}-${jour}`;
}

function element(tag, texte, classe) {
  const noeud = document.createElement(tag);
  if (texte !== undefined) noeud.textContent = texte;
  if (classe) noeud.className = classe;
  return noeud;
}

function message(texte) {
  const zone = $('#message-global');
  zone.textContent = texte;
  zone.classList.add('visible');
  clearTimeout(minuteurMessage);
  minuteurMessage = setTimeout(() => zone.classList.remove('visible'), 4500);
}

function enfantParId(id) {
  return etat.enfants.find((e) => String(e.id) === String(id));
}

function nomVaccin(code) {
  return etat.vaccins.find((v) => v.code === code)?.nom || code;
}

function texteSexe(sexe) {
  if (sexe === 'F') return 'Féminin';
  if (sexe === 'M') return 'Masculin';
  return sexe || 'non indiqué';
}

function rendezvousPreparer(date = etat.dateReference) {
  return etat.rendezvous.map((rdv) => preparerRendezvous(rdv, etat.administrations, date));
}

async function chargerDonnees() {
  const cleDemandee = etat.cle;
  const [enfants, administrations, rendezvous, vaccins] = await Promise.all([
    stockage.lireEnfants(etat.cle),
    stockage.lireAdministrations(etat.cle),
    stockage.lireRendezvous(etat.cle),
    stockage.lireVaccins()
  ]);
  if (etat.cle !== cleDemandee) return;
  Object.assign(etat, { enfants, administrations, rendezvous, vaccins });
  $('#date-reference').value = etat.dateReference;
  if (!$('#mois-stats').value) $('#mois-stats').value = etat.dateReference.slice(0, 7);
  await actualiserNotifications(true);
  if (etat.cle !== cleDemandee) return;
  renderTout();
}

function renderNotifications() {
  const conteneur = $('#liste-notifications');
  conteneur.replaceChildren();
  $('#notification-compteur').textContent = String(etat.notifications.length);
  $('#notification-compteur').hidden = etat.notifications.length === 0;
  if (!etat.notifications.length) {
    conteneur.append(carteVide('Aucune alerte pour cette date de référence.'));
    return;
  }
  for (const alerte of etat.notifications) {
    const carte = element('article', undefined, `carte-rdv${alerte.statut === 'manqué' ? ' retard' : ''}`);
    const nomEnfant = alerte.enfant ? `${alerte.enfant.prenom} ${alerte.enfant.nom}` : 'Enfant';
    carte.append(
      element('strong', `${nomEnfant} · ${alerte.titre}`),
      element('small', alerte.message),
      element('small', alerte.enfant?.telephone ? `Parent : Tél. ${alerte.enfant.telephone}` : '')
    );
    conteneur.append(carte);
  }
}

async function actualiserNotifications(notifier = false) {
  if (!etat.cle) {
    etat.notifications = [];
    renderNotifications();
    return;
  }
  etat.notifications = notificationsAPartirDeRendezvous(
    etat.rendezvous, etat.administrations, etat.dateReference, etat.enfants
  );
  renderNotifications();
  if (!notifier || !aPermissionNotifications()) return;
  for (const alerte of etat.notifications) {
    if (etat.notificationsNotifiees.has(alerte.cle)) continue;
    try {
      if (creerNotification(alerte)) etat.notificationsNotifiees.add(alerte.cle);
    } catch {
      // Une notification système refusée ne bloque jamais les alertes internes.
    }
  }
}

function carteVide(texte) {
  return element('p', texte, 'vide');
}

function renderCartesEnfants(conteneur, enfants) {
  conteneur.replaceChildren();
  if (!enfants.length) {
    conteneur.append(carteVide('Aucun enfant trouvé.'));
    return;
  }
  for (const enfant of enfants) {
    const carte = element('button', undefined, 'carte-enfant');
    carte.type = 'button';
    carte.append(
      element('strong', `${enfant.prenom} ${enfant.nom}`),
      element('small', `Né(e) le ${formatterDate(enfant.dateNaissance)} · ${enfant.quartier}`),
      element('small', `Parent : ${enfant.parent} · ${enfant.telephone}`)
    );
    carte.addEventListener('click', () => ouvrirFiche(enfant.id));
    conteneur.append(carte);
  }
}

function renderTableau() {
  const prepares = rendezvousPreparer();
  const attendus = prepares.filter((r) => r.datePrevue === etat.dateReference && r.statut === 'prévu');
  const retards = prepares.filter((r) => r.statut === 'manqué');
  const stats = statistiquesMensuelles(
    etat.administrations, etat.enfants, etat.vaccins, etat.dateReference.slice(0, 7)
  );
  $('#total-enfants').textContent = etat.enfants.length;
  $('#total-attendus').textContent = attendus.length;
  $('#total-retards').textContent = retards.length;
  $('#total-doses').textContent = stats.dosesTotal;
  const recent = [...etat.enfants].sort((a, b) => String(b.id).localeCompare(String(a.id))).slice(0, 4);
  renderCartesEnfants($('#recent-enfants'), recent);
  if (!$('#cas-test-resultat').textContent && etat.donneesInitiales?.casTest) {
    $('#cas-test-resultat').textContent = formaterCasImpose(etat.donneesInitiales.casTest, etat.vaccinsExercice);
  }
}

function renderEnfants() {
  const enfants = rechercherEnfants(etat.enfants, $('#recherche').value);
  $('#nombre-enfants').textContent = `${enfants.length} enfant(s) affiché(s) sur ${etat.enfants.length}`;
  renderCartesEnfants($('#liste-enfants'), enfants);
}

function carteRendezvous(rdv) {
  const enfant = enfantParId(rdv.enfantId);
  const carte = element('article', undefined, `carte-rdv${rdv.statut === 'manqué' ? ' retard' : ''}`);
  const titre = rdv.statut === 'manqué'
    ? `${enfant ? `${enfant.prenom} ${enfant.nom}` : 'Enfant'} · ${rdv.codeVaccin} · EN RETARD de ${rdv['retard']} j`
    : `${enfant ? `${enfant.prenom} ${enfant.nom}` : 'Enfant'} · ${rdv.codeVaccin}`;
  carte.append(
    element('strong', titre),
    element('small', `${nomVaccin(rdv.codeVaccin)} · prévu le ${formatterDate(rdv.datePrevue)}`),
    element('small', enfant ? `Parent : ${enfant.parent} · Tél : ${enfant.telephone} · ${enfant.quartier}` : '')
  );
  return carte;
}

function renderListeRendezvous(conteneur, rendezvous, texteVide) {
  conteneur.replaceChildren();
  if (!rendezvous.length) {
    conteneur.append(carteVide(texteVide));
    return;
  }
  for (const rdv of rendezvous) conteneur.append(carteRendezvous(rdv));
}

function renderJour() {
  const prepares = rendezvousPreparer();
  const attendus = prepares
    .filter((r) => r.datePrevue === etat.dateReference && r.statut === 'prévu')
    .sort((a, b) => String(a.enfantId).localeCompare(String(b.enfantId)));
  const retards = prepares.filter((r) => r.statut === 'manqué')
    .sort((a, b) => a.datePrevue.localeCompare(b.datePrevue));
  $('#date-jour').textContent = formatterDate(etat.dateReference);
  renderListeRendezvous($('#attendus-jour'), attendus, 'Aucun rendez-vous attendu à cette date.');
  renderListeRendezvous($('#retards-jour'), retards, 'Aucun retard à cette date.');
}

function cellule(texte) {
  return element('td', texte);
}

function renderStats() {
  const mois = $('#mois-stats').value || etat.dateReference.slice(0, 7);
  const stats = statistiquesMensuelles(etat.administrations, etat.enfants, etat.vaccins, mois);
  $('#stats-doses').textContent = stats.dosesTotal;
  $('#stats-enfants').textContent = stats.enfantsAvecDoses;
  $('#stats-couverture').textContent = `${String(stats.couvertureGenerale).replace('.', ',')} %`;
  const corps = $('#stats-vaccins');
  corps.replaceChildren();
  for (const vaccin of stats.parVaccin) {
    const ligne = document.createElement('tr');
    ligne.append(
      cellule(`${vaccin.code} — ${vaccin.nom}`),
      cellule(vaccin.doses),
      cellule(vaccin.enfants),
      cellule(`${String(vaccin.couverture).replace('.', ',')} %`)
    );
    corps.append(ligne);
  }
}

function renderCalendrier() {
  const corps = $('#liste-vaccins');
  corps.replaceChildren();
  for (const vaccin of etat.vaccins) {
    const ligne = document.createElement('tr');
    ligne.append(
      cellule(vaccin.code),
      cellule(vaccin.nom),
      cellule(vaccin.ageRecommande || (vaccin.mois ? `${vaccin.mois} mois` : `${vaccin.ageJours} j`)),
      cellule(vaccin.dose),
      cellule((vaccin.maladies || []).join(', '))
    );
    corps.append(ligne);
  }
}

function renderTout() {
  renderTableau();
  renderEnfants();
  renderJour();
  renderStats();
  renderCalendrier();
  renderNotifications();
  if ($('#dialog-fiche').open && etat.ficheEnfantId !== null) remplirFiche(etat.ficheEnfantId);
}

function naviguer() {
  const demandee = location.hash.replace('#/', '') || 'tableau';
  const vue = VUES.includes(demandee) ? demandee : 'tableau';
  for (const nom of VUES) $(`#vue-${nom}`).hidden = nom !== vue;
  for (const lien of document.querySelectorAll('.onglets a')) {
    lien.setAttribute('aria-current', lien.dataset.vue === vue ? 'page' : 'false');
  }
  if (vue === 'enfants') renderEnfants();
  if (vue === 'jour') renderJour();
  if (vue === 'stats') renderStats();
  if (vue === 'calendrier') renderCalendrier();
  fermerMenu();
}

function sectionFiche(titre, elements, classe = '') {
  const section = element('section', undefined, `fiche-section ${classe}`.trim());
  section.append(element('h3', titre));
  if (!elements.length) {
    section.append(element('p', 'Aucun élément.', 'note'));
  } else {
    const liste = document.createElement('ul');
    for (const texte of elements) liste.append(element('li', texte));
    section.append(liste);
  }
  return section;
}

function sectionVaccinsRecus(administrations) {
  const section = element('section', undefined, 'fiche-section');
  section.append(element('h3', 'Vaccins reçus'));
  if (!administrations.length) {
    section.append(element('p', 'Aucun élément.', 'note'));
    return section;
  }
  const liste = document.createElement('ul');
  for (const administration of administrations) {
    const ligne = element('li', undefined, 'vaccin-recu');
    const texte = `${administration.codeVaccin} — ${nomVaccin(administration.codeVaccin)} · ${formatterDate(administration.date)} · Lot : ${administration.lot || 'non indiqué'} · Agent : ${administration.agent || 'non indiqué'}`;
    ligne.append(element('span', texte));
    const bouton = element('button', 'Modifier l’agent', 'bouton-modifier bouton-petit');
    bouton.type = 'button';
    bouton.addEventListener('click', () => ouvrirModificationAgent(administration.id));
    ligne.append(bouton);
    liste.append(ligne);
  }
  section.append(liste);
  return section;
}

function remplirFiche(id) {
  const enfant = enfantParId(id);
  if (!enfant) return;
  etat.ficheEnfantId = id;
  $('#fiche-titre').textContent = `${enfant.prenom} ${enfant.nom}`;
  $('#fiche-infos').textContent = `Né(e) le ${formatterDate(enfant.dateNaissance)} · ${texteSexe(enfant.sexe)} · Parent : ${enfant.parent} · Tél : ${enfant.telephone} · Quartier : ${enfant.quartier}`;
  $('#fiche-agent').textContent = `Agent de la fiche : ${enfant.agent || 'non indiqué'}`;
  const administrations = etat.administrations
    .filter((a) => String(a.enfantId) === String(id))
    .sort((a, b) => a.date.localeCompare(b.date));
  const rendezvous = rendezvousPreparer()
    .filter((r) => String(r.enfantId) === String(id))
    .sort((a, b) => a.datePrevue.localeCompare(b.datePrevue));
  const aVenir = rendezvous
    .filter((r) => r.statut === 'prévu' && r.datePrevue >= etat.dateReference)
    .map((r) => `${r.codeVaccin} — prévu le ${formatterDate(r.datePrevue)}`);
  const retards = rendezvous
    .filter((r) => r.statut === 'manqué')
    .map((r) => `${r.codeVaccin} — prévu le ${formatterDate(r.datePrevue)} → EN RETARD de ${r['retard']} jours`);
  const contenu = $('#fiche-contenu');
  contenu.replaceChildren(
    sectionVaccinsRecus(administrations),
    sectionFiche('Vaccins à venir', aVenir),
    sectionFiche('Vaccins en retard', retards, 'retard')
  );
}

function ouvrirFiche(id) {
  remplirFiche(id);
  if (!$('#dialog-fiche').open) $('#dialog-fiche').showModal();
}

function ouvrirDialogEnfant() {
  etat.enfantEnModification = null;
  $('#form-enfant').reset();
  $('#titre-dialog-enfant').textContent = 'Enregistrer un enfant';
  $('#note-dialog-enfant').textContent = 'Les rendez-vous seront générés à partir de la date de naissance et du calendrier importé.';
  $('#enregistrer-enfant').textContent = 'Enregistrer et générer les rendez-vous';
  $('#enregistrer-enfant').classList.remove('bouton-modifier');
  $('#erreur-enfant').textContent = '';
  $('#dialog-enfant').showModal();
}

function ouvrirModificationEnfant(id) {
  const enfant = enfantParId(id);
  if (!enfant) {
    message('Cette fiche enfant est introuvable.');
    return;
  }
  etat.enfantEnModification = id;
  etat.ficheEnfantId = id;
  $('#dialog-fiche').close();
  const formulaire = $('#form-enfant');
  formulaire.reset();
  for (const champ of ['nom', 'prenom', 'sexe', 'dateNaissance', 'parent', 'telephone', 'quartier', 'agent']) {
    formulaire.elements[champ].value = enfant[champ] || '';
  }
  $('#titre-dialog-enfant').textContent = 'Modifier la fiche enfant';
  $('#note-dialog-enfant').textContent = 'Si la date de naissance change, les rendez-vous non administrés seront recalculés.';
  $('#enregistrer-enfant').textContent = 'Enregistrer les modifications';
  $('#enregistrer-enfant').classList.add('bouton-modifier');
  $('#erreur-enfant').textContent = '';
  $('#dialog-enfant').showModal();
}

function ouvrirModificationAgent(id) {
  const administration = etat.administrations.find((a) => String(a.id) === String(id));
  if (!administration) {
    message('Cette vaccination est introuvable.');
    return;
  }
  const enfant = enfantParId(administration.enfantId);
  etat.administrationEnModification = id;
  etat.ficheEnfantId = administration.enfantId;
  $('#dialog-fiche').close();
  const formulaire = $('#form-agent');
  formulaire.reset();
  formulaire.elements.id.value = id;
  formulaire.elements.agent.value = administration.agent || '';
  $('#agent-contexte').textContent = `${administration.codeVaccin} · ${enfant ? `${enfant.prenom} ${enfant.nom}` : 'Enfant'}`;
  $('#erreur-agent').textContent = '';
  $('#dialog-agent').showModal();
}

function demanderSuppressionEnfant(id) {
  const enfant = enfantParId(id);
  if (!enfant) {
    message('Cette fiche enfant est introuvable.');
    return;
  }
  etat.suppressionEnfantId = id;
  etat.ficheEnfantId = id;
  $('#dialog-fiche').close();
  $('#suppression-texte').textContent = `Supprimer la fiche de ${enfant.prenom} ${enfant.nom} ?`;
  $('#erreur-suppression').textContent = '';
  $('#dialog-suppression').showModal();
}

function doseDejaAdministree(enfantId, codeVaccin) {
  if (enfantId === undefined || enfantId === null || enfantId === '') return false;
  return etat.administrations.some((administration) =>
    String(administration.enfantId) === String(enfantId) && administration.codeVaccin === codeVaccin)
    || etat.rendezvous.some((rdv) =>
      String(rdv.enfantId) === String(enfantId) && rdv.codeVaccin === codeVaccin && rdv.statut === 'fait');
}

function remplirSelecteurVaccins() {
  const enfantId = $('#vaccination-enfant').value;
  const selectVaccin = $('#vaccination-vaccin');
  selectVaccin.replaceChildren(new Option('Choisir un vaccin', ''));
  for (const vaccin of etat.vaccins) {
    const dejaAdministree = doseDejaAdministree(enfantId, vaccin.code);
    const option = new Option(
      `${vaccin.code} — ${vaccin.nom}${dejaAdministree ? ' (déjà administré)' : ''}`,
      vaccin.code
    );
    option.disabled = dejaAdministree;
    if (dejaAdministree) option.classList.add('dose-deja-administree');
    selectVaccin.add(option);
  }
  selectVaccin.value = '';
}

function ouvrirVaccination(enfantId) {
  if (!etat.enfants.length) {
    message('Enregistrez d’abord un enfant.');
    ouvrirDialogEnfant();
    return;
  }
  $('#form-vaccination').reset();
  const selectEnfant = $('#vaccination-enfant');
  selectEnfant.replaceChildren(new Option('Choisir un enfant', ''));
  for (const enfant of etat.enfants) {
    selectEnfant.add(new Option(`${enfant.prenom} ${enfant.nom} (${enfant.quartier})`, enfant.id));
  }
  if (enfantId !== undefined) selectEnfant.value = String(enfantId);
  remplirSelecteurVaccins();
  $('#form-vaccination').elements.date.value = etat.dateReference;
  $('#erreur-vaccination').textContent = '';
  $('#dialog-vaccination').showModal();
}

function appliquerTheme(theme, persister = true) {
  const valeur = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = valeur;
  const texteBouton = valeur === 'dark' ? 'Mode clair' : 'Mode sombre';
  const action = valeur === 'dark' ? 'Activer le mode clair' : 'Activer le mode sombre';
  for (const selecteur of ['#theme', '#theme-menu', '#theme-pin']) {
    const bouton = $(selecteur);
    if (!bouton) continue;
    const libelle = bouton.querySelector('.libelle-theme');
    if (libelle) libelle.textContent = texteBouton;
    else bouton.textContent = texteBouton;
    bouton.setAttribute('aria-label', action);
    bouton.setAttribute('aria-pressed', String(valeur === 'dark'));
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', valeur === 'dark' ? '#182634' : '#0f766e');
  if (persister) {
    fileTheme = fileTheme
      .catch(() => {})
      .then(() => stockage.ecrireParametre({ cle: 'theme', valeur }))
      .catch(() => {});
  }
  return fileTheme;
}

async function initialiserTheme() {
  const parametre = await stockage.lireParametre('theme');
  const systemeSombre = globalThis.matchMedia && globalThis.matchMedia('(prefers-color-scheme: dark)').matches;
  appliquerTheme(parametre?.valeur || (systemeSombre ? 'dark' : 'light'), false);
}

function basculerTheme() {
  return appliquerTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}

async function entrerApplication() {
  await chargerDonnees();
  if (!etat.cle) return;
  $('#ecran-pin').hidden = true;
  $('#application').hidden = false;
  $('#pin').value = '';
  $('#pin-confirmation').value = '';
  if (!location.hash) history.replaceState(null, '', '#/tableau');
  naviguer();
}

function afficherPin(mode) {
  etat.modePin = mode;
  const creation = mode === 'creation';
  const recovery = mode === 'recovery';
  $('#pin-titre').textContent = creation ? 'Créer le code PIN' : recovery ? 'Données anciennes à récupérer' : 'Verrouillage sécurisé';
  $('#pin-description').textContent = creation
    ? 'Les données de santé sont sensibles. Créez un code PIN de 4 chiffres pour protéger l’application.'
    : recovery
      ? 'Des données chiffrées sont présentes, mais leurs paramètres PIN sont absents. Elles ne seront pas supprimées.'
      : 'Saisissez votre code PIN pour accéder aux données de santé.';
  $('#groupe-confirmation').hidden = !creation;
  $('#pin-confirmation').required = creation;
  $('#pin').disabled = recovery;
  $('#pin-confirmation').disabled = recovery;
  $('#bouton-pin').disabled = recovery;
  $('#bouton-pin').textContent = creation ? 'Créer le PIN' : recovery ? 'Récupération impossible' : 'Déverrouiller';
  $('#erreur-pin').textContent = recovery
    ? 'Restaurez les paramètres d’origine ou utilisez une sauvegarde ; aucune donnée n’a été effacée.'
    : '';
  $('#pin').value = '';
  $('#pin-confirmation').value = '';
  $('#ecran-pin').hidden = false;
  $('#application').hidden = true;
  if (!recovery) setTimeout(() => $('#pin').focus(), 0);
}

function verrouillerApplication() {
  etat.cle = null;
  Object.assign(etat, {
    enfants: [], administrations: [], rendezvous: [], vaccins: [],
    notifications: [], notificationsNotifiees: new Set(), ficheEnfantId: null,
    enfantEnModification: null, administrationEnModification: null, suppressionEnfantId: null
  });
  for (const dialogue of document.querySelectorAll('dialog[open]')) dialogue.close();
  for (const selecteur of [
    '#recent-enfants', '#liste-enfants', '#attendus-jour', '#retards-jour',
    '#stats-vaccins', '#liste-vaccins', '#fiche-contenu', '#cas-test-resultat'
  ]) $(selecteur).replaceChildren();
  $('#fiche-titre').textContent = '';
  $('#fiche-infos').textContent = '';
  $('#fiche-agent').textContent = '';
  $('#agent-contexte').textContent = '';
  $('#suppression-texte').textContent = '';
  for (const id of ['total-enfants', 'total-attendus', 'total-retards', 'total-doses', 'stats-doses', 'stats-enfants']) {
    $(`#${id}`).textContent = '0';
  }
  $('#stats-couverture').textContent = '—';
  $('#nombre-enfants').textContent = '';
  $('#date-jour').textContent = '';
  $('#date-reference').value = '';
  $('#mois-stats').value = '';
  $('#recherche').value = '';
  $('#form-enfant').reset();
  $('#form-vaccination').reset();
  $('#form-agent').reset();
  $('#vaccination-enfant').replaceChildren();
  $('#vaccination-vaccin').replaceChildren();
  $('#erreur-enfant').textContent = '';
  $('#erreur-vaccination').textContent = '';
  $('#erreur-agent').textContent = '';
  $('#erreur-suppression').textContent = '';
  $('#message-global').classList.remove('visible');
  $('#message-global').textContent = '';
  renderNotifications();
  fermerMenu();
  afficherPin('unlock');
}

async function demarrer() {
  try {
    etat.donneesInitiales = await stockage.initialiser();
    etat.vaccinsExercice = etat.donneesInitiales.vaccins;
    await initialiserTheme();
    const [pin, analyse] = await Promise.all([
      stockage.lireParametre('pin'),
      stockage.analyserStockage()
    ]);
    etat.stockageAnalyse = analyse;
    if (pin) afficherPin('unlock');
    else if (analyse.chiffrees > 0) afficherPin('recovery');
    else afficherPin('creation');
  } catch (erreur) {
    $('#ecran-pin').hidden = false;
    $('#application').hidden = true;
    $('#pin-titre').textContent = 'Erreur de démarrage';
    $('#pin-description').textContent = 'La base locale ou le calendrier n’a pas pu être chargé.';
    $('#erreur-pin').textContent = erreur.message;
    $('#bouton-pin').disabled = true;
  }
}

function majReseau() {
  const enLigne = navigator.onLine;
  $('#etat-reseau').textContent = enLigne ? 'En ligne' : 'Hors ligne';
  $('#etat-reseau').classList.toggle('ko', !enLigne);
}

function fermerMenu() {
  $('#navigation-principale').classList.remove('ouvert');
  $('#menu-overlay').hidden = true;
  $('#menu-hamburger').setAttribute('aria-expanded', 'false');
  $('#menu-hamburger').setAttribute('aria-label', 'Ouvrir le menu');
  document.body.classList.remove('menu-ouvert');
}

function ouvrirMenu() {
  $('#navigation-principale').classList.add('ouvert');
  $('#menu-overlay').hidden = false;
  $('#menu-hamburger').setAttribute('aria-expanded', 'true');
  $('#menu-hamburger').setAttribute('aria-label', 'Fermer le menu');
  document.body.classList.add('menu-ouvert');
}

function majEtatNotifications() {
  const permission = globalThis.Notification?.permission || 'unsupported';
  const textes = {
    granted: 'Notifications du navigateur activées.',
    denied: 'Permission refusée : les alertes restent disponibles dans l’application.',
    default: 'Activez les notifications du navigateur si vous le souhaitez.',
    unsupported: 'Notifications du navigateur non disponibles ; alertes internes actives.'
  };
  $('#notification-etat').textContent = textes[permission] || textes.default;
  $('#activer-notifications').disabled = permission === 'granted' || permission === 'unsupported';
}

function initialiserEvenements() {
  $('#form-pin').addEventListener('submit', async (evenement) => {
    evenement.preventDefault();
    if (etat.modePin === 'recovery') return;
    const pin = $('#pin').value.trim();
    const erreur = $('#erreur-pin');
    const bouton = $('#bouton-pin');
    erreur.textContent = '';
    if (!/^\d{4}$/.test(pin)) {
      erreur.textContent = 'Le code PIN doit contenir exactement 4 chiffres.';
      return;
    }
    bouton.disabled = true;
    try {
      let cle;
      if (etat.modePin === 'creation') {
        if (pin !== $('#pin-confirmation').value) {
          erreur.textContent = 'Les deux codes PIN ne correspondent pas.';
          return;
        }
        if (etat.stockageAnalyse?.chiffrees > 0) {
          erreur.textContent = 'Des données chiffrées anciennes nécessitent leur PIN d’origine.';
          return;
        }
        const resultat = await creerPin(pin);
        cle = resultat.cle;
        await stockage.migrerDonnees(cle, resultat.parametres);
      } else {
        const parametres = await stockage.lireParametre('pin');
        cle = await verifierPin(pin, parametres);
        if (!cle) {
          erreur.textContent = 'Code PIN incorrect.';
          return;
        }
        await stockage.migrerDonnees(cle);
      }
      etat.cle = cle;
      await entrerApplication();
    } catch (erreurPin) {
      erreur.textContent = erreurPin.message || 'Impossible de vérifier le PIN.';
    } finally {
      if (etat.modePin !== 'recovery') bouton.disabled = false;
    }
  });

  $('#verrouiller').addEventListener('click', verrouillerApplication);
  $('#theme').addEventListener('click', basculerTheme);
  $('#theme-menu').addEventListener('click', basculerTheme);
  $('#theme-pin').addEventListener('click', basculerTheme);
  $('#menu-hamburger').addEventListener('click', ouvrirMenu);
  $('#fermer-menu').addEventListener('click', fermerMenu);
  $('#menu-overlay').addEventListener('click', fermerMenu);
  document.addEventListener('keydown', (evenement) => {
    if (evenement.key === 'Escape') fermerMenu();
  });
  $('#notifications').addEventListener('click', () => {
    renderNotifications();
    majEtatNotifications();
    $('#dialog-notifications').showModal();
  });
  $('#activer-notifications').addEventListener('click', async () => {
    const permission = await demanderPermissionNotifications();
    majEtatNotifications();
    if (permission === 'granted') await actualiserNotifications(true);
  });

  $('#nouvel-enfant').addEventListener('click', ouvrirDialogEnfant);
  $('#ajouter-enfant').addEventListener('click', ouvrirDialogEnfant);
  $('#nouvelle-vaccination').addEventListener('click', () => ouvrirVaccination());
  $('#vaccination-enfant').addEventListener('change', remplirSelecteurVaccins);
  $('#recherche').addEventListener('input', renderEnfants);
  $('#date-reference').addEventListener('change', async (evenement) => {
    if (!dateValide(evenement.target.value)) return;
    etat.dateReference = evenement.target.value;
    await actualiserNotifications(true);
    renderTout();
  });
  $('#mois-stats').addEventListener('change', renderStats);
  $('#afficher-cas-test').addEventListener('click', () => {
    $('#cas-test-resultat').textContent = formaterCasImpose(etat.donneesInitiales.casTest, etat.vaccinsExercice);
  });

  $('#form-enfant').addEventListener('submit', async (evenement) => {
    evenement.preventDefault();
    const donnees = Object.fromEntries(new FormData(evenement.target));
    const erreurs = validerEnfant(donnees);
    $('#erreur-enfant').textContent = erreurs.join(' · ');
    if (erreurs.length) return;
    const idModification = etat.enfantEnModification;
    const bouton = $('#enregistrer-enfant');
    bouton.disabled = true;
    try {
      if (idModification !== null) {
        await stockage.modifierEnfant(idModification, donnees, etat.vaccins, etat.cle);
      } else {
        await stockage.creerEnfant(donnees, etat.vaccins, etat.cle);
      }
      await chargerDonnees();
      $('#dialog-enfant').close();
      etat.enfantEnModification = null;
      if (idModification !== null) {
        etat.ficheEnfantId = idModification;
        ouvrirFiche(idModification);
        message('Fiche enfant modifiée.');
      } else {
        message(`${etat.vaccins.length} rendez-vous ont été générés automatiquement.`);
      }
      location.hash = '#/enfants';
    } catch (erreur) {
      $('#erreur-enfant').textContent = erreur.message;
    } finally {
      bouton.disabled = false;
    }
  });

  $('#form-vaccination').addEventListener('submit', async (evenement) => {
    evenement.preventDefault();
    const donnees = Object.fromEntries(new FormData(evenement.target));
    const enfant = enfantParId(donnees.enfantId);
    const erreurs = validerAdministration(donnees);
    if (!enfant) erreurs.push('Enfant introuvable');
    if (enfant && doseDejaAdministree(enfant.id, donnees.codeVaccin)) {
      erreurs.push('Ce vaccin a déjà été administré à cet enfant.');
    }
    $('#erreur-vaccination').textContent = erreurs.join(' · ');
    if (erreurs.length) return;
    donnees.enfantId = enfant.id;
    try {
      await stockage.creerAdministration(donnees, etat.cle);
      await chargerDonnees();
      $('#dialog-vaccination').close();
      message('Vaccination enregistrée · rendez-vous passé à « fait ».');
      if (etat.ficheEnfantId !== null && $('#dialog-fiche').open) remplirFiche(etat.ficheEnfantId);
    } catch (erreur) {
      $('#erreur-vaccination').textContent = erreur.message;
    }
  });

  $('#fiche-vacciner').addEventListener('click', () => {
    const id = etat.ficheEnfantId;
    $('#dialog-fiche').close();
    ouvrirVaccination(id);
  });
  $('#fiche-modifier').addEventListener('click', () => {
    if (etat.ficheEnfantId !== null) ouvrirModificationEnfant(etat.ficheEnfantId);
  });
  $('#fiche-supprimer').addEventListener('click', () => {
    if (etat.ficheEnfantId !== null) demanderSuppressionEnfant(etat.ficheEnfantId);
  });

  $('#form-agent').addEventListener('submit', async (evenement) => {
    evenement.preventDefault();
    const id = etat.administrationEnModification;
    if (id === null) return;
    const agent = $('#form-agent').elements.agent.value.trim();
    const bouton = $('#form-agent button[type=submit]');
    bouton.disabled = true;
    try {
      await stockage.modifierAgentAdministration(id, agent, etat.cle);
      await chargerDonnees();
      $('#dialog-agent').close();
      etat.administrationEnModification = null;
      if (etat.ficheEnfantId !== null) ouvrirFiche(etat.ficheEnfantId);
      message('Nom de l’agent modifié.');
    } catch (erreur) {
      $('#erreur-agent').textContent = erreur.message;
    } finally {
      bouton.disabled = false;
    }
  });
  $('#annuler-agent').addEventListener('click', () => {
    $('#dialog-agent').close();
    etat.administrationEnModification = null;
    if (etat.ficheEnfantId !== null) ouvrirFiche(etat.ficheEnfantId);
  });

  $('#annuler-suppression').addEventListener('click', () => {
    const id = etat.suppressionEnfantId;
    $('#dialog-suppression').close();
    etat.suppressionEnfantId = null;
    if (id !== null && enfantParId(id)) ouvrirFiche(id);
  });
  $('#confirmer-suppression').addEventListener('click', async () => {
    const id = etat.suppressionEnfantId;
    if (id === null) return;
    const bouton = $('#confirmer-suppression');
    bouton.disabled = true;
    try {
      await stockage.supprimerEnfant(id, etat.cle);
      await chargerDonnees();
      $('#dialog-suppression').close();
      etat.suppressionEnfantId = null;
      etat.ficheEnfantId = null;
      message('Fiche enfant et données associées supprimées.');
      location.hash = '#/enfants';
    } catch (erreur) {
      $('#erreur-suppression').textContent = erreur.message;
    } finally {
      bouton.disabled = false;
    }
  });

  for (const bouton of document.querySelectorAll('[data-fermer]')) {
    bouton.addEventListener('click', () => $(`#${bouton.dataset.fermer}`).close());
  }

  $('#importer-calendrier').addEventListener('click', () => $('#fichier-calendrier').click());
  $('#fichier-calendrier').addEventListener('change', async (evenement) => {
    const fichier = evenement.target.files[0];
    if (!fichier) return;
    try {
      const donnees = JSON.parse(await fichier.text());
      const vaccins = Array.isArray(donnees) ? donnees : donnees.vaccins;
      await stockage.remplacerVaccins(vaccins);
      await chargerDonnees();
      message('Calendrier importé. Les rendez-vous existants sont conservés.');
    } catch (erreur) {
      message(`Import impossible : ${erreur.message}`);
    } finally {
      evenement.target.value = '';
    }
  });

  for (const lien of document.querySelectorAll('.onglets a')) {
    lien.addEventListener('click', fermerMenu);
  }
  window.addEventListener('hashchange', naviguer);
  window.addEventListener('online', majReseau);
  window.addEventListener('offline', majReseau);

  let invitation = null;
  window.addEventListener('beforeinstallprompt', (evenement) => {
    evenement.preventDefault();
    invitation = evenement;
    $('#installer').hidden = false;
  });
  $('#installer').addEventListener('click', async () => {
    if (!invitation) return;
    await invitation.prompt();
    invitation = null;
    $('#installer').hidden = true;
  });
}

initialiserEvenements();
majReseau();
demarrer();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {}));
}
