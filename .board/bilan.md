Issue : partiel

**Fait** (code, tests verts : 903 sur 904, 1 ignoré ; `app.js` 48,74 Ko sur 100)
- Adresse locale mémorisée avec la session ; repli sur `http://<ip>:<port>` sur erreur réseau seulement (pas 401/404), sans appel à plex.tv.
- API, images, lecture directe, sous-titres et transcodage suivent la bascule ; « hors ligne (réseau local) » dans le diagnostic.
- `assertPlexDirect` admet la seule adresse locale mémorisée ; origine http déclarée dans le paquet (jamais `*`).
- Contre le vrai serveur, depuis le PC, plex.direct simulé injoignable : bibliothèques, accueil, affiche et début de film en http.

**Pas fait**
- Essai sur la Frame (DNS coupé, accueil et lecture AVPlay) : rien n'a été installé sur la TV. C'est la recette.
- La lecture n'est vérifiée que par un téléchargement partiel du fichier (pas de ffmpeg sur ce poste).
- L'acceptation du jeton en http n'est pas prouvée : le serveur répond 200 à ce PC même sans jeton ou avec un jeton faux.

**À savoir**
- Après installation, ouvrir Plex **une fois avec internet** : la session actuelle n'a pas d'adresse locale, elle est alors demandée à plex.tv (une fois).
- Plex › Réseau : « Connexions sécurisées » sur « Préférées ». À vérifier aussi : la liste des adresses autorisées sans authentification.
- Le jeton passe en clair sur le LAN pendant le repli ; limites détaillées dans `docs/decisions.md`.
