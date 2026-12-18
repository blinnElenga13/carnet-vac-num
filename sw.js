// Service worker du Carnet de vaccination : coquille disponible hors connexion.
const VERSION = 'v10';
const CACHE = `carnet-vaccination-${VERSION}`;
const COQUILLE = [
  './', 'index.html', 'hors-ligne.html', 'manifest.json', 'donnees.json', 'css/style.css',
  'js/app.js', 'js/db.js', 'js/stockage.js', 'js/securite.js',
  'js/modele/calendrier.js', 'js/modele/validation.js', 'js/modele/notifications.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];

async function mettreEnCache(requete, reponse) {
  if (reponse.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(requete, reponse.clone());
  }
  return reponse;
}

self.addEventListener('install', (evenement) => {
  evenement.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(COQUILLE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (evenement) => {
  evenement.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles
        .filter((cle) => cle.startsWith('carnet-vaccination-') && cle !== CACHE)
        .map((cle) => caches.delete(cle))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (evenement) => {
  const requete = evenement.request;
  const url = new URL(requete.url);
  if (requete.method !== 'GET' || url.origin !== location.origin) return;
  if (requete.mode === 'navigate') {
    evenement.respondWith(
      fetch(requete)
        .then((reponse) => mettreEnCache(requete, reponse))
        .catch(async () => {
          const enCache = await caches.match(requete, { ignoreSearch: true });
          if (enCache) return enCache;
          if (url.pathname.endsWith('/')) {
            return (await caches.match('./')) || (await caches.match('index.html'))
              || caches.match('hors-ligne.html');
          }
          return caches.match('hors-ligne.html');
        })
    );
    return;
  }
  // Le manifest et les icônes sont actualisés en ligne pour éviter qu’un
  // téléphone conserve durablement l’ancienne icône après une mise à jour.
  if (url.pathname.endsWith('/manifest.json') || /\/icons\/icon-[^/]+\.png$/.test(url.pathname)) {
    evenement.respondWith(
      fetch(requete)
        .then((reponse) => mettreEnCache(requete, reponse))
        .catch(() => caches.match(requete, { ignoreSearch: true }))
    );
    return;
  }
  evenement.respondWith(
    caches.match(requete).then((enCache) => enCache || fetch(requete).then((reponse) => mettreEnCache(requete, reponse)))
  );
});
