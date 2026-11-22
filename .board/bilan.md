Issue : codé

Fait : `cleanSubtitle` (packages/plex/src/ui/player.ts) retirait `<br>` avec les autres balises (aucun saut produit) et effaçait les `\r` seuls. Il normalise maintenant `\r\n`, `\r`, `<br>`, `\N`/`\n` littéraux ASS et U+2028/2029 en `\n`, avant de retirer balises et codes de style. L'affichage reste en `textContent` avec `white-space: pre-line` (déjà en CSS) : rien n'est injecté en HTML.
Journal : les 6 premiers événements contenant un séparateur/balise sont consignés bruts (JSON) dans le journal AVPlay de l'écran de diagnostic (`sous-titre brut …`), pour confirmer sur la Frame le séparateur réel.
Tests : cas de découpage ajoutés dans tests/plex-player.test.mjs ; `npm run check` vert (822 tests).
Non fait / à vérifier : le séparateur réellement émis par AVPlay sur la Frame n'a pas été observé (pas d'installation sur la TV, consigne). Stéphane vérifie sur un épisode à deux lignes et lit la ligne « sous-titre brut » si le défaut persiste.
