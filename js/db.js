// Petite surcouche Promesses autour d’IndexedDB.
// Les versions successives ajoutent les paramètres et les verrous sans supprimer les données.
let base = null;
const VERSION_BASE = 3;

export function req(requete) {
  return new Promise((resoudre, rejeter) => {
    requete.onsuccess = () => resoudre(requete.result);
    requete.onerror = () => rejeter(requete.error);
  });
}

export function fin(transaction) {
  return new Promise((resoudre, rejeter) => {
    transaction.oncomplete = () => resoudre();
    transaction.onerror = () => rejeter(transaction.error);
    transaction.onabort = () => rejeter(transaction.error || new Error('Transaction annulée'));
  });
}

function creerIndexes(magasin, type) {
  if (type === 'administrations') {
    magasin.createIndex('par_enfant', 'enfantId');
    magasin.createIndex('par_vaccin', 'codeVaccin');
    magasin.createIndex('par_enfant_vaccin', ['enfantId', 'codeVaccin'], { unique: true });
  } else {
    magasin.createIndex('par_enfant', 'enfantId');
    magasin.createIndex('par_date', 'datePrevue');
    magasin.createIndex('par_enfant_vaccin', ['enfantId', 'codeVaccin'], { unique: true });
  }
}

export function ouvrirBase() {
  if (base) return Promise.resolve(base);
  return new Promise((resoudre, rejeter) => {
    const ouverture = indexedDB.open('carnet-vaccination', VERSION_BASE);
    ouverture.onupgradeneeded = () => {
      const db = ouverture.result;
      if (!db.objectStoreNames.contains('enfants')) {
        db.createObjectStore('enfants', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('vaccins')) db.createObjectStore('vaccins', { keyPath: 'code' });
      if (!db.objectStoreNames.contains('administrations')) {
        const administrations = db.createObjectStore('administrations', { keyPath: 'id', autoIncrement: true });
        creerIndexes(administrations, 'administrations');
      }
      if (!db.objectStoreNames.contains('rendezvous')) {
        const rendezvous = db.createObjectStore('rendezvous', { keyPath: 'id', autoIncrement: true });
        creerIndexes(rendezvous, 'rendezvous');
      }
      if (!db.objectStoreNames.contains('parametres')) db.createObjectStore('parametres', { keyPath: 'cle' });
      if (!db.objectStoreNames.contains('verrous')) db.createObjectStore('verrous', { keyPath: 'cle' });
    };
    ouverture.onsuccess = () => {
      base = ouverture.result;
      base.onversionchange = () => {
        base.close();
        base = null;
      };
      resoudre(base);
    };
    ouverture.onerror = () => rejeter(ouverture.error);
    ouverture.onblocked = () => rejeter(new Error('La base locale est utilisée par un autre onglet.'));
  });
}

export function obtenirBase() {
  if (!base) throw new Error('La base IndexedDB n’est pas ouverte');
  return base;
}

export function tous(magasin) {
  return req(obtenirBase().transaction(magasin).objectStore(magasin).getAll());
}

export function compter(magasin) {
  return req(obtenirBase().transaction(magasin).objectStore(magasin).count());
}
