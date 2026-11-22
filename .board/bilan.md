Issue : partiel

**Fait**
- Diagnostic sur le serveur réel (Haunt + 130 films à plusieurs pistes audio) : la VO était déduite du drapeau `default` du fichier ; pour Haunt et 35 films américains c'est le français → le réglage par défaut « VO + sous-titres FR » donnait audio fra sans sous-titres.
- Correctif : la VO vient du pays de production (`Country`) quand une piste audio dans cette langue existe, sinon ancien repli (`tracks.ts`, `decide.ts`, type `Item.Country`).
- 4 tests sur les pistes réelles de Haunt (défaut, personnalisé, explicite, doublé, Ma langue, replis). `npm run check` vert (821 tests).
- Journal AVPlay (touche 0) : pistes voulues vs pistes proposées par AVPlay avant `setSelectTrack`. Écart consigné dans `docs/tv-status.md`.

**Pas fait / pourquoi**
- « anglais coché → film en français » : `chooseTracks` rend eng pour un choix explicite ou personnalisé. Cause AVPlay (piste jugée déjà active et non réappliquée) non démontrable sans la Frame ; rien corrigé à l'aveugle. À vérifier par Stéphane avec le nouveau journal. Si c'était « Ma langue = anglais » en mode VO, le correctif ci-dessus suffit.
- Pas d'installation sur la TV (consigne). Aucun besoin d'écran de pré-lecture constaté.
