# GREENCARD

PWA autonome **GREENCARD** pour le suivi PEV d’un centre de santé : enfants, calendrier des vaccins, administrations, rendez-vous, liste du jour, statistiques mensuelles, notifications locales et fonctionnement hors connexion.

## Lancer l’application

```bash
npm install
npm start
```

Ouvrir ensuite **http://localhost:5500** dans Chrome ou Edge.

### PIN obligatoire et données sensibles

Au premier lancement, créer un **code PIN de 4 chiffres** et le confirmer. À chaque ouverture ou rechargement, l’application demande ce PIN ; le bouton **Verrouiller** referme immédiatement l’accès aux données.

- Le PIN n’est pas stocké en clair : une empreinte PBKDF2-SHA256 (100 000 itérations) est conservée.
- Les dossiers d’enfants, vaccinations et rendez-vous sont chiffrés localement avec **AES-GCM**. La clé reste en mémoire pendant la session déverrouillée.
- Les verrous HMAC dérivés du PIN empêchent également les doubles administrations entre onglets.
- Au verrouillage, les clés, données en mémoire, formulaires et contenus affichés sont effacés.

La base IndexedDB passe à la version 3 pour ajouter `parametres` et `verrous` sans supprimer les magasins existants. Les données en clair de l’ancienne version sont chiffrées lors de la création du PIN. Les anciennes payloads AES-GCM et le vérificateur SHA-256 historique sont acceptés avec le **PIN d’origine**.

> Si d’anciennes données chiffrées ont perdu leurs paramètres PIN, l’application affiche un écran de récupération plutôt que d’effacer ou de réécrire ces données. Il faut restaurer les paramètres d’origine ou la base d’origine. Un PIN à quatre chiffres ne remplace pas le chiffrement et le mot de passe de l’appareil pour un usage réel.

## Navigation, thème et notifications

- **Desktop (à partir de 900 px)** : menu latéral gauche fixe.
- **Mobile** : menu hamburger avec overlay, bouton Fermer et fermeture après navigation.
- **Thème** : bouton **Mode sombre / Mode clair** dans le menu hamburger sur mobile et dans l’en-tête sur desktop, également accessible sur l’écran PIN ; le choix est persisté dans `parametres`.
- **Notifications** : alertes dans l’application pour les rendez-vous du jour et les retards. Le bouton **Activer les notifications du navigateur** demande la permission ; sans permission ou hors navigateur compatible, les alertes internes restent disponibles. Il ne s’agit pas d’un service push.
- **Icônes d’interface** : cloche pour les notifications, petite lampe pour le thème et icônes SVG inline pour le menu, sans emoji ni ressource externe.
- **Barre mobile GREENCARD** : le nom est simplifié pour limiter les largeurs ; le bouton de verrouillage devient un cadenas SVG accessible, sans texte visible sur mobile.
- **Fiches enfants** : le bouton bleu **Modifier** rouvre tous les champs, y compris le nom de l’agent. Le bouton rouge **Supprimer** demande une confirmation puis efface l’enfant, ses rendez-vous et ses vaccinations. Si la date de naissance change, seuls les rendez-vous non administrés sont recalculés.
- **Agents** : le nom de l’agent de la fiche est affiché en haut de la fiche enfant. Chaque vaccination affiche aussi son agent et propose un bouton bleu **Modifier l’agent**.

## Installation sur mobile

- Utilisez l’URL **HTTPS** de l’application ; l’installation en HTTP local peut empêcher la PWA et WebCrypto de fonctionner.
- Android utilise les icônes du manifest en **192 × 192** et **512 × 512**, avec une icône **maskable** séparée. Tous les PNG sont encodés en **8 bits** pour maximiser la compatibilité des lanceurs.
- iOS utilise `icons/icon-180.png` via `apple-touch-icon`, avec les métadonnées de mode standalone.
- Si l’ancienne icône reste affichée après une mise à jour, supprimez le raccourci ou désinstallez l’application, puis réinstallez-la. Le service worker **v10** actualise le manifest et les icônes en ligne, avec repli sur le cache hors connexion.

## Architecture inspirée du cours

- `index.html`, `css/style.css` : interface responsive, accessible et thème clair/sombre.
- `js/modele/calendrier.js` : règles pures de dates, statut, recherche et statistiques, testables sous Node.
- `js/modele/validation.js` : validation des enfants, vaccinations et calendriers.
- `js/modele/notifications.js` : génération des alertes et permission du navigateur.
- `js/securite.js` : PIN, dérivation des clés, chiffrement AES-GCM et verrous HMAC.
- `js/db.js` et `js/stockage.js` : IndexedDB, transactions, chiffrement et migration.
- `js/app.js` : contrôleur, verrouillage, vues, navigation et notifications.
- `manifest.json` et `sw.js` : installabilité et cache de la coquille pour le mode hors connexion.
- `tests/` : tests unitaires `node:test` et parcours Playwright.

Les magasins IndexedDB sont `enfants`, `vaccins`, `administrations`, `rendezvous`, `parametres` et `verrous`. Les calendriers ne contiennent pas de données de patients et restent lisibles. Les indexes historiques sont conservés pour la compatibilité ; les verrous HMAC assurent la règle enfant/vaccin lorsque les enregistrements sensibles sont chiffrés.

## Calendrier et règles de calcul

Le calendrier est chargé depuis **`donnees.json`**, et non codé en dur dans le JavaScript. Il peut être remplacé depuis le menu **Calendrier → Importer un JSON** avec un objet contenant une liste `vaccins`.

- `ageJours` : nombre de jours après la naissance (BCG 0, PENTA1 42, PENTA2 70, PENTA3 98).
- `mois` : nombre de mois calendaires (RR-FJ 9). Cette distinction permet d’obtenir exactement le 01/07/2027 dans le cas imposé.
- Une date prévue est calculée en UTC pour éviter les décalages de fuseau.
- Un rendez-vous non administré dont la date est strictement antérieure au jour de référence est `manqué` ; le jour de la date prévue il reste `prévu`.
- Une administration existante fait passer le rendez-vous à `fait` et interdit une seconde administration du même vaccin pour le même enfant.
- Dans le sélecteur de vaccination, les doses déjà administrées à **l’enfant sélectionné** restent visibles mais sont grisées et désactivées ; les autres doses restent disponibles. La validation côté stockage bloque également toute tentative de doublon.

L’extrait fourni est indicatif et destiné à l’exercice. Pour une utilisation réelle, importer le calendrier officiel modifiable fourni par les autorités sanitaires. Les rendez-vous déjà générés ne sont pas recalculés lors d’un import.

### Date de référence injectable pour les tests

L’interface permet de choisir la date dans **Tableau**. Pour un scénario automatisé, utiliser par exemple :

```text
http://localhost:5500/?date=2026-12-14
```

Le cas de test imposé reste figé au **14/12/2026** ; il n’est pas recalculé avec la date système.

## Cas de test imposé

Le tableau de bord affiche automatiquement le résultat attendu pour le scénario ciblé des quatre lignes demandées :

```text
Enfant né le 01/10/2026, date du jour 14/12/2026
PENTA1 prévu le 12/11/2026 (fait) · PENTA2 prévu le 10/12/2026 → EN RETARD de 4 jours
PENTA3 prévu le 07/01/2027 · RR-FJ prévu le 01/07/2027
```

Le BCG reste bien présent dans le calendrier général et est généré à la naissance ; le scénario visuel imposé est volontairement limité aux quatre codes listés dans `casTest.codes` du fichier `donnees.json`.

## Statistiques mensuelles

Pour un mois choisi, l’application affiche le nombre de doses par vaccin et la couverture :

- couverture d’un vaccin = enfants ayant reçu au moins une dose de ce vaccin dans le mois ÷ enfants enregistrés ;
- couverture générale = enfants ayant reçu au moins un vaccin dans le mois ÷ enfants enregistrés.

## Tests

```bash
npm test       # 13 tests unitaires
npm run e2e    # 6 tests Playwright
```

Pour installer le navigateur de test si nécessaire :

```bash
npx playwright install chromium
```

Les tests couvrent les règles de calendrier, les notifications, le PIN, AES-GCM, la compatibilité avec l’ancien format, la création et le mauvais PIN, la vaccination, les doses grisées et le refus du doublon, la modification complète d’une fiche, le recalcul des rendez-vous non administrés, la modification de l’agent, la suppression en cascade, les menus responsive, la barre mobile GREENCARD sans débordement et le cadenas accessible, le thème persistant depuis le menu mobile, les migrations en clair/ancien chiffré et le rechargement hors connexion.

## Publication GitHub Pages

Le workflow `.github/workflows/deploiement.yml` exécute les tests unitaires et Playwright avant de copier uniquement les fichiers statiques de l’application (`index.html`, `hors-ligne.html`, `manifest.json`, `donnees.json`, `sw.js`, `css`, `js` et `icons`). Il ne publie ni `node_modules`, ni les tests, ni le serveur de test.
