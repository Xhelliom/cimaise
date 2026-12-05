Issue : codé

Fait :
- Ligne « Depuis le téléphone » dans Réglages > Overseerr, Art Frames et Scènes (packages/launcher/src/settings/pairing.ts,
  overseerr.ts, scenes.ts, screen.ts), seulement si cimaise.v1 a relaisUrl. QR + code + « Scanne avec ton téléphone » ;
  interrogation toutes les 2 s ; arrêt au Retour, à la sortie de la section / fermeture des Réglages, à l'expiration (délai ou 404).
  À réception : adresse + clé enregistrées, puis Tester (HA : chargement des scènes). Secret jamais affiché ni journalisé.
- relaisUrl : .local/relais.env RELAIS_URL → scripts/build/local-config.mjs (pré-rempli si vide, origine au config.xml
  de la copie) ← scripts/tizen/package.sh.
- Aperçu : vrai relais monté sous /__relais dans scripts/dev/server.mjs, relaisUrl pré-rempli ; page téléphone = lien du QR.
- Art Frames : exemple d'adresse « ex. frames.maison.lan ».
- app.js identique à l'octet (SHA-256) ; settings.js +4,3 Ko (docs/decisions.md).
- tests/relais-settings.test.mjs (14 tests) ; npm test : 890 ok, 0 échec ; check:es5 et check:css ok.

Commité sur la branche board/tv-depuis-le-telephone-dans-les-reglages-art-fra (non poussé, non mergé).

Non fait :
- Unsplash : la section Fond d'écran n'a pas de saisie de clé (clé du paquet seulement) → pas « simple », laissé.
- Aucune capture : pas de navigateur headless ici et Chrome n'atteint pas le serveur local.
- Pas d'essai sur la Frame (affichage du SVG en <img> sous Tizen 5 à confirmer).
