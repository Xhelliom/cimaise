Issue : partiel

Fait (commit 040f0aa) : packages/plex/src/ui/detail.ts, packages/plex/src/plex.css, tests/plex-ui.test.mjs.
- Bug de la barre corrigé : `progress()` (viewedLeafCount/leafCount pour une série) est remplacé par `resumePart()`
  = viewOffset/duration de ce que lit le bouton (`playable()`). Comme il est recalculé à chaque paint(), il suit
  `target` après un enchaînement (test : retour E3→E6 à 5:00 → scaleX(0.25)).
- Style « A + progression » : boutons 84 px sobres, focus blanc + ombre douce (plus d'anneau 6 px) ; remplissage
  ambre .30/.38 + filet 5 px en scaleX dans Lire/Reprendre ; libellé « Reprendre S1 E6 » + « reste N min »
  (même arrondi que le bandeau de l'accueil) ; icônes CSS flèche circulaire et coche. La barre .plex-prog est retirée,
  y compris pour les films.
- Saisons : onglets texte « Season N  8 ép. », saison affichée en blanc 500 + soulignement ambre 4 px, focus fond blanc
  arrondi 12 px. Le compteur « 7/10 vus » devient « N ép. » (demandé) ; une saison entièrement vue garde une petite
  coche ambre après le compteur (le disque en coin ne tenait plus sur un onglet texte).
- Épisodes : anneau de focus 5 px.
- Tests : resumePart/remaining, série entamée (remplissage = épisode visé, pas la série), série non entamée, film,
  règles CSS de la maquette ; anciens tests adaptés. npm run check : 817/817.
- Aperçu vérifié sur le vrai serveur, en lecture seule (Futurama entamée, Rings of Power jamais vue, Kung Fu Panda
  entamé) : captures fiche-*.png publiées sur la carte.

Pas fait :
- Installation sur la Frame : paquet signé (dist/cimaise.wgt, mêmes certificats), mais la TV ne répondait ni au ping
  ni sur le port 26101 (23 h 45, sans doute en veille). À relancer TV allumée en mode développeur :
  `CIMAISE_LOCAL_DIR=~/git/cimaise/.local scripts/tizen/install.sh` puis `launch.sh`.
  Second essai le 13/11 à 23 h 50 : ping 192.168.1.70 sans réponse, port 26101 fermé. Arrêté là, sans boucle.
- Vérification par Stéphane sur la Frame : à faire (recette sur la carte). Coût à surveiller sur la TV : l'ombre floue
  du bouton focalisé (box-shadow statique, pas animée).
