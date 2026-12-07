Issue : partiel

**Fait** (code, tests verts : 905 sur 906, 1 ignoré ; `app.js` 48,74 Ko sur 100)
- Adresses de secours mémorisées avec la session ; repli (URL https personnalisée, puis `http://<ip>:<port>`) sur erreur réseau seulement (pas 401/404), sans appel à plex.tv.
- API, images, lecture directe, sous-titres et transcodage suivent la bascule ; « hors ligne (réseau local) » dans le diagnostic.
- `assertPlexDirect` n'admet en plus que ces deux adresses mémorisées ; origine http déclarée dans le paquet (jamais `*`).
- Contre le vrai serveur, depuis le PC, plex.direct simulé injoignable : bibliothèques par l'URL personnalisée ; puis, elle aussi coupée, accueil, affiche et début de film en http.

**Pas fait**
- Essai sur la Frame (DNS coupé, accueil et lecture AVPlay) : rien n'a été installé sur la TV. C'est la recette.
- Si la Frame accepte l'URL personnalisée pour l'API mais qu'AVPlay la refuse, la lecture ne retombe pas sur le http.
- La lecture n'est vérifiée que par un téléchargement partiel du fichier (pas de ffmpeg sur ce poste).
- L'acceptation du jeton en http n'est pas prouvée : le serveur répond 200 à ce PC même sans jeton ou avec un jeton faux.

**À savoir**
- Après installation, ouvrir Plex **une fois avec internet** : la session actuelle n'a pas d'adresses de secours, elles sont alors demandées à plex.tv (une fois).
- Plex › Réseau : « Connexions sécurisées » sur « Préférées » (pour le dernier recours en http).
- Facultatif : ajouter `PLEX_CUSTOM_URL=https://…` à `.local/plex.env` avant d'empaqueter, pour déclarer son origine.
- Le jeton passe en clair sur le LAN pendant le repli http ; limites détaillées dans `docs/decisions.md`.
