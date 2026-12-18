import { ouvrirBase, obtenirBase, req, fin, tous, compter } from './db.js';
import { chiffrerObjet, dechiffrerObjet, estPayloadChiffre, creerVerrou } from './securite.js';
import { genererRendezvous, calculerDatePrevue } from './modele/calendrier.js';
import { validerCalendrier, validerAdministration, validerEnfant } from './modele/validation.js';

const MAGASINS_SENSIBLES = ['enfants', 'administrations', 'rendezvous'];

function exigerCle(cle) {
  if (!cle) throw new Error('Déverrouillez l’application avec votre code PIN.');
}

function nouvelIdentifiant() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function sansId(enregistrement) {
  const copie = { ...enregistrement };
  delete copie.id;
  return copie;
}

function idRendezvous(rdv) {
  return rdv.id ?? `${rdv.enfantId}|${rdv.codeVaccin}`;
}

// Les premières versions ne chiffraient que certains champs. Ce décodeur
// accepte ces payloads anciens et les enregistrements encore en clair.
async function decoderEnregistrement(enregistrement, cle, magasin) {
  exigerCle(cle);
  if (!enregistrement.payload) return { ...enregistrement };
  if (!estPayloadChiffre(enregistrement)) throw new Error('Payload chiffré invalide.');
  const dechiffre = await dechiffrerObjet(cle, enregistrement.payload);
  if (magasin === 'administrations' && !dechiffre.codeVaccin) {
    return {
      enfantId: enregistrement.enfantId,
      codeVaccin: enregistrement.codeVaccin,
      date: enregistrement.date,
      ...dechiffre,
      id: enregistrement.id
    };
  }
  if (magasin === 'rendezvous' && !dechiffre.codeVaccin) {
    return {
      enfantId: enregistrement.enfantId,
      codeVaccin: enregistrement.codeVaccin,
      datePrevue: enregistrement.datePrevue,
      statut: enregistrement.statut,
      ...dechiffre,
      id: enregistrement.id
    };
  }
  return { ...dechiffre, id: enregistrement.id };
}

async function decoderTous(magasin, cle) {
  const enregistrements = await tous(magasin);
  return Promise.all(enregistrements.map((enregistrement) =>
    decoderEnregistrement(enregistrement, cle, magasin)));
}

export async function initialiser() {
  const db = await ouvrirBase();
  const reponse = await fetch('donnees.json');
  if (!reponse.ok) throw new Error('Impossible de charger donnees.json');
  const donnees = await reponse.json();
  if ((await compter('vaccins')) === 0) {
    const transaction = db.transaction('vaccins', 'readwrite');
    for (const vaccin of donnees.vaccins) transaction.objectStore('vaccins').put(vaccin);
    await fin(transaction);
  }
  return donnees;
}

export async function lireVaccins() {
  return tous('vaccins');
}

export async function remplacerVaccins(vaccins) {
  const erreurs = validerCalendrier(vaccins);
  if (erreurs.length) throw new Error(erreurs.join(' · '));
  const transaction = obtenirBase().transaction('vaccins', 'readwrite');
  const magasin = transaction.objectStore('vaccins');
  magasin.clear();
  for (const vaccin of vaccins) magasin.put(vaccin);
  await fin(transaction);
}

export async function lireParametre(cle) {
  const resultat = await req(obtenirBase().transaction('parametres').objectStore('parametres').get(cle));
  return resultat || null;
}

export async function ecrireParametre(parametre) {
  const transaction = obtenirBase().transaction('parametres', 'readwrite');
  transaction.objectStore('parametres').put(parametre);
  await fin(transaction);
}

// Migre tous les formats vers un enregistrement { id, payload }. Toutes les
// lectures sont validées avant la transaction : une erreur n’efface rien.
export async function migrerDonnees(cle, parametresPin = null) {
  exigerCle(cle);
  const bruts = await Promise.all(MAGASINS_SENSIBLES.map((magasin) => tous(magasin)));
  const misesAJour = [];
  const verrous = [];
  for (let index = 0; index < MAGASINS_SENSIBLES.length; index += 1) {
    const magasin = MAGASINS_SENSIBLES[index];
    for (const enregistrement of bruts[index]) {
      const donnees = await decoderEnregistrement(enregistrement, cle, magasin);
      const payload = await chiffrerObjet(cle, sansId(donnees));
      misesAJour.push({ magasin, enregistrement: { id: enregistrement.id, payload } });
      if (magasin === 'administrations') {
        verrous.push({ cle: await creerVerrou(cle, 'admin', donnees.enfantId, donnees.codeVaccin) });
      }
      if (magasin === 'rendezvous') {
        verrous.push({ cle: await creerVerrou(cle, 'rdv', donnees.enfantId, donnees.codeVaccin) });
      }
    }
  }
  const magasinsTransaction = parametresPin
    ? [...MAGASINS_SENSIBLES, 'verrous', 'parametres']
    : [...MAGASINS_SENSIBLES, 'verrous'];
  const transaction = obtenirBase().transaction(magasinsTransaction, 'readwrite');
  for (const { magasin, enregistrement } of misesAJour) {
    transaction.objectStore(magasin).put(enregistrement);
  }
  const magasinVerrous = transaction.objectStore('verrous');
  magasinVerrous.clear();
  for (const verrou of verrous) magasinVerrous.add(verrou);
  if (parametresPin) transaction.objectStore('parametres').put(parametresPin);
  await fin(transaction);
  return {
    enfants: bruts[0].length,
    administrations: bruts[1].length,
    rendezvous: bruts[2].length
  };
}

// Permet au contrôleur de signaler une récupération impossible sans effacer
// les données si d’anciennes payloads ont perdu leurs paramètres PIN.
export async function analyserStockage() {
  const bruts = await Promise.all(MAGASINS_SENSIBLES.map((magasin) => tous(magasin)));
  const enregistrements = bruts.flat();
  return {
    total: enregistrements.length,
    chiffrees: enregistrements.filter(estPayloadChiffre).length,
    enClair: enregistrements.filter((enregistrement) => !estPayloadChiffre(enregistrement)).length
  };
}

export async function creerEnfant(donnees, vaccins, cle) {
  const erreurs = validerEnfant(donnees);
  if (erreurs.length) throw new Error(erreurs.join(' · '));
  exigerCle(cle);
  const id = nouvelIdentifiant();
  const enfant = { id, ...donnees };
  const rendezvous = genererRendezvous(enfant, vaccins).map((rdv) => ({
    ...rdv,
    id: `${id}|${rdv.codeVaccin}`
  }));
  const [payloadEnfant, ...payloadsRendezvous] = await Promise.all([
    chiffrerObjet(cle, sansId(enfant)),
    ...rendezvous.map((rdv) => chiffrerObjet(cle, sansId(rdv)))
  ]);
  const verrous = await Promise.all(rendezvous.map((rdv) =>
    creerVerrou(cle, 'rdv', rdv.enfantId, rdv.codeVaccin)));
  const transaction = obtenirBase().transaction(['enfants', 'rendezvous', 'verrous'], 'readwrite');
  transaction.objectStore('enfants').add({ id, payload: payloadEnfant });
  rendezvous.forEach((rdv, index) => {
    transaction.objectStore('rendezvous').add({ id: rdv.id, payload: payloadsRendezvous[index] });
    transaction.objectStore('verrous').add({ cle: verrous[index] });
  });
  await fin(transaction);
  return id;
}

export async function modifierEnfant(id, donnees, vaccins, cle) {
  exigerCle(cle);
  const brutEnfant = await req(obtenirBase().transaction('enfants').objectStore('enfants').get(id));
  if (!brutEnfant) throw new Error('Fiche enfant introuvable.');
  const actuel = await decoderEnregistrement(brutEnfant, cle, 'enfants');
  const enfant = { ...actuel, ...donnees, id };
  const erreurs = validerEnfant(enfant);
  if (erreurs.length) throw new Error(erreurs.join(' · '));

  const [brutsRendezvous, administrations] = await Promise.all([
    tous('rendezvous'),
    lireAdministrations(cle)
  ]);
  const dosesFaites = new Set(administrations.map((a) => `${a.enfantId}|${a.codeVaccin}`));
  const rendezvousModifies = [];
  for (const brut of brutsRendezvous) {
    const rdv = await decoderEnregistrement(brut, cle, 'rendezvous');
    if (String(rdv.enfantId) !== String(id)) continue;
    if (rdv.statut === 'fait' || dosesFaites.has(`${rdv.enfantId}|${rdv.codeVaccin}`)) continue;
    const vaccin = vaccins.find((v) => v.code === rdv.codeVaccin);
    if (!vaccin) continue;
    const datePrevue = calculerDatePrevue(enfant.dateNaissance, vaccin);
    if (datePrevue !== rdv.datePrevue) {
      rendezvousModifies.push({ brut, donnees: { ...rdv, datePrevue } });
    }
  }

  const [payloadEnfant, ...payloadsRendezvous] = await Promise.all([
    chiffrerObjet(cle, sansId(enfant)),
    ...rendezvousModifies.map(({ donnees: rdv }) => chiffrerObjet(cle, sansId(rdv)))
  ]);
  const verrous = await Promise.all(rendezvousModifies.map(({ donnees: rdv }) =>
    creerVerrou(cle, 'rdv', rdv.enfantId, rdv.codeVaccin)));
  const transaction = obtenirBase().transaction(['enfants', 'rendezvous', 'verrous'], 'readwrite');
  transaction.objectStore('enfants').put({ id, payload: payloadEnfant });
  rendezvousModifies.forEach(({ brut }, index) => {
    transaction.objectStore('rendezvous').put({ id: brut.id, payload: payloadsRendezvous[index] });
    transaction.objectStore('verrous').put({ cle: verrous[index] });
  });
  await fin(transaction);
}

export async function lireEnfants(cle) {
  return decoderTous('enfants', cle);
}

export async function creerAdministration(donnees, cle) {
  const erreurs = validerAdministration(donnees);
  if (erreurs.length) throw new Error(erreurs.join(' · '));
  exigerCle(cle);
  const [administrations, rendezvous] = await Promise.all([
    lireAdministrations(cle),
    lireRendezvous(cle)
  ]);
  const doublon = administrations.some((a) =>
    String(a.enfantId) === String(donnees.enfantId) && a.codeVaccin === donnees.codeVaccin);
  if (doublon) throw new Error('Ce vaccin a déjà été administré à cet enfant.');

  const rdv = rendezvous.find((r) =>
    String(r.enfantId) === String(donnees.enfantId) && r.codeVaccin === donnees.codeVaccin);
  if (!rdv) throw new Error('Aucun rendez-vous correspondant à ce vaccin.');
  if (rdv.statut === 'fait') throw new Error('Ce vaccin a déjà été administré à cet enfant.');

  const administration = {
    id: nouvelIdentifiant(),
    enfantId: rdv.enfantId,
    codeVaccin: rdv.codeVaccin,
    date: donnees.date,
    lot: donnees.lot.trim(),
    agent: String(donnees.agent || '').trim()
  };
  const rdvFait = { ...rdv, statut: 'fait' };
  const [payloadAdministration, payloadRendezvous, verrouAdministration, verrouRendezvous] = await Promise.all([
    chiffrerObjet(cle, sansId(administration)),
    chiffrerObjet(cle, sansId(rdvFait)),
    creerVerrou(cle, 'admin', administration.enfantId, administration.codeVaccin),
    creerVerrou(cle, 'rdv', rdv.enfantId, rdv.codeVaccin)
  ]);
  const transaction = obtenirBase().transaction(['administrations', 'rendezvous', 'verrous'], 'readwrite');
  transaction.objectStore('administrations').add({ id: administration.id, payload: payloadAdministration });
  transaction.objectStore('rendezvous').put({ id: idRendezvous(rdv), payload: payloadRendezvous });
  transaction.objectStore('verrous').add({ cle: verrouAdministration });
  transaction.objectStore('verrous').put({ cle: verrouRendezvous });
  try {
    await fin(transaction);
  } catch (erreur) {
    if (erreur?.name === 'ConstraintError') {
      throw new Error('Ce vaccin a déjà été administré à cet enfant.');
    }
    throw erreur;
  }
}

export async function lireAdministrations(cle) {
  return decoderTous('administrations', cle);
}

export async function lireRendezvous(cle) {
  return decoderTous('rendezvous', cle);
}

export async function modifierAgentAdministration(id, agent, cle) {
  exigerCle(cle);
  const nomAgent = String(agent || '').trim();
  const brut = await req(obtenirBase().transaction('administrations').objectStore('administrations').get(id));
  if (!brut) throw new Error('Vaccination introuvable.');
  const administration = await decoderEnregistrement(brut, cle, 'administrations');
  const miseAJour = { ...administration, agent: nomAgent };
  const payload = await chiffrerObjet(cle, sansId(miseAJour));
  const transaction = obtenirBase().transaction('administrations', 'readwrite');
  transaction.objectStore('administrations').put({ id, payload });
  await fin(transaction);
}

export async function supprimerEnfant(id, cle) {
  exigerCle(cle);
  const [brutsEnfants, brutsAdministrations, brutsRendezvous] = await Promise.all([
    tous('enfants'),
    tous('administrations'),
    tous('rendezvous')
  ]);
  const brutEnfant = brutsEnfants.find((enregistrement) => String(enregistrement.id) === String(id));
  if (!brutEnfant) throw new Error('Fiche enfant introuvable.');

  const administrations = [];
  for (const brut of brutsAdministrations) {
    const donnees = await decoderEnregistrement(brut, cle, 'administrations');
    if (String(donnees.enfantId) === String(id)) administrations.push({ brut, donnees });
  }
  const rendezvous = [];
  for (const brut of brutsRendezvous) {
    const donnees = await decoderEnregistrement(brut, cle, 'rendezvous');
    if (String(donnees.enfantId) === String(id)) rendezvous.push({ brut, donnees });
  }

  const verrous = new Set();
  for (const { donnees } of administrations) {
    verrous.add(await creerVerrou(cle, 'admin', donnees.enfantId, donnees.codeVaccin));
  }
  for (const { donnees } of rendezvous) {
    verrous.add(await creerVerrou(cle, 'rdv', donnees.enfantId, donnees.codeVaccin));
  }

  const transaction = obtenirBase().transaction(
    ['enfants', 'administrations', 'rendezvous', 'verrous'], 'readwrite'
  );
  transaction.objectStore('enfants').delete(brutEnfant.id);
  for (const { brut } of administrations) transaction.objectStore('administrations').delete(brut.id);
  for (const { brut } of rendezvous) transaction.objectStore('rendezvous').delete(brut.id);
  const magasinVerrous = transaction.objectStore('verrous');
  for (const cleVerrou of verrous) magasinVerrous.delete(cleVerrou);
  await fin(transaction);
  return { administrations: administrations.length, rendezvous: rendezvous.length };
}
