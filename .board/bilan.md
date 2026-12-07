Issue : codé

**Fait** (`npm run check` vert : 905 tests sur 906, 1 ignoré)
- Barre du lecteur : le bouton lecture/pause reste au centre ; Audio et Sous-titres passent sur deux lignes (nom, puis état), « Épisode suivant » aussi. Marges simples, pas de flex gap, aucune animation ajoutée.
- Le chevauchement touchait aussi les films, pas seulement les épisodes avec « Épisode suivant ».
- Aperçu Chromium à 1920×1080 et 1280×720 (vraies sources et CSS, faux serveur et faux AVPlay) : aucun chevauchement mesuré, film et épisode, libellés longs, message d'erreur.
- Captures avant/après publiées sur la carte (1920 et 1280).
- Au-delà de la largeur prévue, l'état finit par « … » au lieu de passer sous le bouton central.

**Pas fait**
- Rien n'a été installé sur la Frame : le rendu sur la TV reste à vérifier (recette).
- Les libellés les plus longs des captures sont posés à la main dans l'aperçu (test de largeur).
