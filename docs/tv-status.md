# État de NOTRE TV (Samsung The Frame 2019, LS03R, Tizen 5.0)

Modèle exact et firmware : à relever en M0.

## Observé physiquement

- **Mode Art demandé par le réseau pendant que cimaise est affichée (2026-12-05, carte C0, `observation-mode-art.md`).** Firmware : T-MSMDEUC-1500.9 (dernier relevé, 28/10 ; non relu ce jour, l'API REST répond `firmwareVersion: Unknown`). API Art de la TV : **0.97**. Client **distinct d'Art Frames** : nom « cimaise-c0 », jeton à part dans `.local/artmode/`, jamais celui de « Dayframe » ; aucune touche envoyée par le réseau. Stéphane devant la TV, une demande à la fois, réponses par choix proposés :
  1. **`set_artmode` avec cimaise affichée** — 14:22:14, cimaise à l'écran → « **Mode Art, < 3 s** ». Refait à 15:45:52 après l'envoi de l'image test → « **Mode Art, image test** ». (Un 1er envoi à 14:21:14 était parti avant le signal « canal prêt » de la TV : « Rien, Cimaise reste ». Il ne compte pas.)
  2. **Reprise d'état** — à la sortie du mode Art (Power) : « **Même écran, même focus** ». Revu après la question 5 : « Cimaise, même écran ».
  3. **Image envoyée en mode TV, cimaise ouverte** — 15:44:06 envoi, 15:44:37 sélection sans affichage → « **Oui, Cimaise inchangée** ». Puis la séquence A complète (`set_artmode`, ci-dessus) affiche bien cette image. Un 1er essai à 14:26 n'a reçu aucune réponse (voir « Réponse du SDK ») : « Rien, Cimaise reste ».
  4. **Sortie du mode Art** — Power court à la télécommande, depuis le mode Art obtenu par le réseau → « **Cimaise** » revient d'elle-même. Fait deux fois.
  5. **Power à la télécommande, cimaise au premier plan** → « **Mode Art** ».
  - *Ce que j'en déduis* (non dit par lui) : l'option A d'Art Frames (envoyer, sélectionner sans afficher, puis un seul `set_artmode`) **fonctionne sur la LS03R avec cimaise au premier plan**, et cimaise reste en mémoire sous le mode Art : la sortie par Power la rend telle quelle. Ce n'est pas un « autorun » au sens d'un relancement : rien n'indique que cimaise ait été fermée. Non testé : sortie du mode Art par un autre chemin (Home, coupure de courant), et un long séjour en mode Art (chaque passage n'a duré que quelques minutes).
  - **Limite à prévoir pour AF4** : le canal Art de cette TV **se tait par moments** (aucune réponse, ou pas de « canal prêt »), en mode TV comme en mode Art : 14:19–14:20, 14:26–14:39, puis à partir de 15:46. Il est revenu après un aller-retour Power en mode Art. Une demande sans réponse doit donc être traitée comme « inconnue », jamais comme un échec ou un succès.
  - **Effets de bord** : la sélection de l'image test a coupé la rotation automatique (`auto_rotation_changed: off`). L'image test `MY_F0033` n'a pas pu être supprimée (demande à 15:46:43 sans réponse) : elle reste affichée jusqu'au prochain changement d'Art Frames ou à une suppression depuis la TV.

- **Fiche Plex « A + progression » : Reprendre se remplit selon l’épisode visé (2026-11-14, build 040f0aa).** Installé par-dessus et lancé par script (voir « Réponse du SDK »). Recette demandée à Stéphane : série entamée (remplissage de Reprendre = épisode visé, y compris après un enchaînement), série non entamée (Lire sans remplissage), film entamé, style des boutons (focus blanc, icônes) et des saisons (onglets texte « N ép. », soulignement ambre), anneau 5 px des épisodes, coût de l’ombre floue au focus. Sa réponse : « **tout est OK sur la Frame, ombre fluide** ».
  - *Non relevé* : chiffres de latence du diagnostic avec ce build (fluidité jugée à l’œil).

- **Fiche série Plex : « Reprendre » suit l'épisode réellement atteint après un enchaînement (2026-11-13, build 8cd4e79).** Installation faite par l'orchestrateur (voir « Réponse du SDK »). Vérifié par Stéphane sur la Frame : après un enchaînement d'épisodes puis la sortie du lecteur, le bouton de la fiche affiche l'épisode atteint. Sa réponse : « **test OK, le bouton suit l'épisode** ».
  - *Non vérifié séparément sur la TV* (rien dans sa réponse ne le précise) : le cas « épisode fini → Lire l'épisode suivant » et le passage d'une saison à l'autre (saison affichée qui suit). Ces deux cas sont couverts par les tests sur DOM factice (`tests/plex-ui.test.mjs`).

- **Fond d'écran Unsplash sur la Frame : https refusé pour les images, affiché par http (2026-11-10).** Trois installations par-dessus (builds 46e4b4d, fca9b35, 763ef5c), réponses de Stéphane après chacune :
  1. Build 46e4b4d (lignes « fond » du diagnostic) : « tirage 200, image illisible », pas de photo ; diagnostic défilable par Haut/Bas jusqu'à la dernière ligne (« Oui, tout est atteignable »).
  2. Build fca9b35 (JPEG de base + repli 1280×720 + sonde HEAD) : pas de photo. **Photo du diagnostic** : `fond tirage: HTTP 200 (262 ms)` ; `fond: image illisible après 31 ms, sonde réseau ; repli image illisible après 32 ms`. Autres lignes lues sur la photo : firstPaint +366 ms, painted +504 ms, enriched +515 ms, logos +739 ms, latence min 13 / méd 18 / max 103 ms (20), mémoire JS 10 Mo.
  3. Build 763ef5c (repli `http://images.unsplash.com`) : « **Oui, photo et crédit** » ; la ligne « fond » commence par « par http (https illisible…) : 1920×1080… » (poids, durée et mémoire non recopiés).
  - Après chacune des trois installations : « **Oui, tout est conservé** » (lien Plex et réglages). L'effacement constaté à l'installation précédente (carte présence) ne s'est pas reproduit.
  - *Ce que j'en déduis* (non dit par lui) : la TV joint `api.unsplash.com` en https mais échoue en ~30 ms sur `https://images.unsplash.com`, en `<img>` comme en XHR, quelle que soit la taille ou le type de JPEG. Différence relevée depuis le PC : le certificat des images dépend de la chaîne GlobalSign **R46** (intermédiaire « Atlas R46 DV TLS CA 2026 Q3 », racine R46 contre-signée par R3), celui de l'API de la chaîne **R3** directe. Cause probable : chaîne R46 non validée par le moteur de 2019. **Non prouvé** : la TV ne donne pas le code d'erreur TLS ; `images.unsplash.com` a aussi une adresse IPv6, pas l'API (peu probable, le http passe sur le même hôte). Le JPEG progressif n'était pas la cause (non testé séparément depuis).

Ce qui a été vu à l'écran ou constaté sur la TV.

- **Pilule « Âge » sur l'accueil Plex, reprise par les bibliothèques (2026-11-08, build f1c334b).** App installée puis lancée (voir « Réponse du SDK »), puis deux questions posées à Stéphane, chacune avec des réponses proposées. **Accueil** — question : pilule « Âge : Tous » au bout de la ligne Accueil · Films · Séries ? en « -10 ans », les rangées En cours, Ajoutés récemment et Pas encore vus ne montrent-elles plus que du contenu enfant (saisons de séries enfants comprises, par ex. Grizzy) ? le bandeau suit-il ? Réponse de Stéphane, mot pour mot : « Tout est conforme » (réponse proposée, décrite ainsi : « Pilule au bout des onglets ; en -10 ans, les 3 rangées ne montrent que du contenu enfant, saisons comprises ; bandeau cohérent »). **Reprise** — question : en ouvrant Séries (ou Films) avec « -10 ans » à l'accueil, la pilule de la bibliothèque affiche-t-elle « Âge : -10 ans » d'office, grille réduite ? puis « Tous » à l'accueil rend-il les rangées complètes ? Réponse de Stéphane, mot pour mot : « Tout est conforme » (réponse proposée, décrite ainsi : « La bibliothèque reprend -10 ans d'office ; « Tous » à l'accueil rend les rangées complètes »). Pas de texte libre ni de photo.
- **Filtre par âge des bibliothèques Plex sur la Frame (2026-11-08, build 67083af).** App lancée par `launch.sh` (réponse du SDK : « launched »), puis deux questions posées à Stéphane, chacune avec des réponses proposées. **Films** — question : pilule « Âge » à côté de Tri et Non vus ? puis, après Entrée jusqu’à « Tous publics » ou « -10 ans », la grille, le compteur et les rangées En cours / Ajoutés récemment sont-ils réduits ? Réponse de Stéphane, mot pour mot : « Tout est conforme » (réponse proposée, décrite ainsi : « Pilule « Âge » à côté de Tri et Non vus ; après Entrée, grille, compteur et rangées réduits »). **Séries** — question : « -10 ans » (≈ 11 séries attendues), choix retrouvé en rouvrant la bibliothèque, retour à « Tous » = grille complète ? Réponse de Stéphane, mot pour mot : « Tout est conforme » (réponse proposée, décrite ainsi : « ≈ 11 séries en -10 ans, choix retrouvé à la réouverture, « Tous » rend la grille complète »). Pas de texte libre ni de photo : le nombre exact de séries affichées n’a pas été relevé.
- **Sous-titres sur la Frame, lecture directe (2026-10-30, build 0c099db + caa9407).** Stéphane a joué trois épisodes avec un sous-titre actif. Question posée pour chacun : texte affiché, synchrone avec la voix, toujours là après un saut (±10 s et saut long). Réponse de Stéphane (choix « OK partout » dans les trois cas, sans autre commentaire) :
  - SRT interne : *Bluey* S1E1, piste anglaise → « OK partout » ;
  - SRT externe : *Rick and Morty* S1E5 → « OK partout » ;
  - ASS converti en SRT par le serveur (sidecar) : *The Bear* S3E1, piste anglaise → « OK partout ».
  - *Ce que j'en déduis* (non dit par lui) : les trois chemins `setSelectTrack`, `setExternalSubtitlePath` et ASS → SRT sidecar fonctionnent sans transcodage. Pas de mesure de décalage ni de message d'erreur relevés ; mov_text, SSA, PGS, VobSub non testés.

- **Overseerr en HTTPS depuis la Frame (2026-10-30).** Paquet avec `<access origin>` de l'hôte Overseerr (Let's Encrypt, intermédiaire YR2, aucun en-tête CORS côté serveur). Diagnostic (0) puis Sonde Overseerr (2). Question posée : que montrent les 3 lignes (image /favicon.ico, XHR /api/v1/status sans clé, XHR /api/v1/discover/movies avec X-Api-Key) ? Réponse de Stéphane : « **Tout 200** » (choix « image 200, status 200 (version 1.33.2), discover 200 (N films) »), sans recopier les temps ni le nombre de films.
  - *Ce que j'en déduis* (non dit par lui) : Tizen 5 accepte la chaîne Let's Encrypt YR2, et l'app empaquetée n'est pas bloquée par l'absence de CORS ni par le pré-vol 405. Temps de réponse non relevés.

- **Overseerr : fiche et « Demander » depuis la Frame (2026-10-30, build 3fc810f).** Questions posées : la fiche d'un film sans badge s'ouvre-t-elle et que dit l'écran après « Demander » ; au retour, badge sur l'affiche et demande visible dans Overseerr ; une série demandée couvre-t-elle toutes les saisons. Réponses de Stéphane (choix proposés, sans autre commentaire) : « **Demande envoyée** » ; « **Badge + vu dans Overseerr** » ; « **Toutes les saisons** ». Titres demandés non relevés.
  - *Ce que j'en déduis* (non dit par lui) : `POST /api/v1/request` passe depuis l'app empaquetée (pré-vol compris), la réponse 201 est lue, le badge des rangées change sans requête, `seasons: "all"` est accepté ; les affiches TMDB (w185, w300) s'affichent probablement sur la Frame (le choix « fiche cassée, affiche absente » n'a pas été pris ; pas confirmé explicitement). Temps de réponse non mesurés ; erreurs (clé refusée, 409) non provoquées sur la TV.

- **Voie B, étape 1 : app native C (.tpk) vide sur la Frame (2026-10-31).** Paquet `org.cimaise.sondenative` (distinct de cimaise), signé avec le profil `cimaise` habituel, sans aucun privilège. Questions posées à Stéphane et réponses (choix proposés) :
  - après l'installation, « Sonde native » est-elle visible dans Apps ? → « **Vue** » ;
  - après le lancement (`was_execute`), que montre l'écran ? → « **Rien ou erreur** », précisé par écrit : « **ça charge à l'infini** ». Le texte attendu (« cimaise — sonde native OK ») ne s'est jamais affiché, et l'app ne s'est pas fermée seule au bout de 30 s ;
  - sortie avec Home ou Retour → « **Sorti** », écran revenu à la normale ;
  - suppression depuis la TV (menu Apps → Réglages → Supprimer, sdb ayant refusé) → « **Supprimée** ». Stéphane a aussi supprimé **`cimaise-blank`** (`cimaiseblk.Blank`, page vide de référence pour M1) dans la même opération (il l'a confirmé). À réinstaller si on refait la mesure plancher.
  - *Ce que j'en déduis* (non dit par lui) : **l'installation d'un .tpk natif signé avec notre certificat public est acceptée**, mais **le lancement n'aboutit pas** : le lanceur de la TV attend une fenêtre qui n'arrive jamais. Le processus n'a sans doute jamais atteint `app_create`, sinon la minuterie de 30 s l'aurait fermé. Causes possibles, non départagées faute de logs (`logcat` et `appinfo` sont `closed`) : refus d'exécution d'un binaire natif signé par un certificat public, plantage au chargement (bibliothèques EFL/appfw du rootstrap IoT 5.0 différentes de celles de la TV), ou fenêtre EFL non prise en charge par le compositeur de la TV.

- **Voie B, sonde v2 : app native sans fenêtre et lanceur web (2026-10-31).** La sonde `org.cimaise.sondenative` 1.0.1 ne crée aucune fenêtre ; elle doit rester vivante 60 s puis se fermer seule. Elle est lancée depuis un lanceur web jetable, `cmzlanceur.Lanceur`. Ce lanceur appelle `tizen.application.launch`, relève `getAppsContext` à intervalles réguliers et garde un journal qui survit à la sortie. Deux photos de l'écran ont été envoyées par Stéphane et publiées sur la carte : `sonde-native-journal-essai1.jpg` et `sonde-native-journal-essai2-90s.jpg`.
  - **Essai 1** (14:41:04, lanceur v0.0.1, relevés jusqu'à 30 s) : « avant : sonde absente des 41 apps en cours » ; la sonde est « EN COURS (contextId 3140) » de t+0,5 s à t+30 s ; « launch : succès (callback) » n'arrive qu'à **+5,0 s**.
  - **Essai 2** (14:44:33, lanceur v0.0.2, relevés jusqu'à 90 s) : dès le démarrage du lanceur, la sonde est « EN COURS (contextId **3140**) », c'est-à-dire le même contexte que l'essai 1, 3,5 min plus tôt. On lit ensuite « launch : ÉCHEC : UnknownError : Unknown error. » à +5,4 s, puis « EN COURS (contextId 3140) » à chaque relevé jusqu'à **t+90 s** inclus (t+55, 58, 62 et 65 s compris).
  - Écran : le lanceur est resté affiché pendant l'essai 2, sans écran de chargement (réponse de Stéphane, choix proposé, puis précisé par écrit : « je n'ai vu que le journal défiler »).
  - **Écart à noter** : entre les deux essais, Stéphane avait répondu « avant : sonde absente » à une question sur un nouvel appui sur OK. La photo de l'essai 2 montre au contraire le contexte 3140 toujours présent. C'est la photo qui est retenue.
  - Suppression : Stéphane a supprimé « Sonde native » et « Lanceur sonde » depuis le menu de la TV → « supprimées ».
  - *Ce que j'en déduis* (non dit par lui) : le même contexte 3140 a existé pendant au moins 5 min environ (14:41:04 → 14:46:03), alors que le code de la sonde se ferme à 60 s. **La minuterie de la sonde n'a donc jamais fonctionné.** Le processus est créé et enregistré, mais le code applicatif n'atteint pas sa boucle d'événements : il reste bloqué avant ou dans `ui_app_main`, ou n'est jamais exécuté. Cela explique aussi la v1 : le chargement infini n'était pas un problème d'affichage de fenêtre EFL, puisque la v2, sans fenêtre, se bloque de la même façon. Réserve : cette conclusion repose sur `getAppsContext`, qui dit que le contexte existe, pas ce que fait le processus. Aucune trace de l'exécution du code n'a été obtenue (pas de logs).

- **Lancement de cimaise par le réseau (API Smart View, port 8001), 2026-10-31 vers 15:01.** Un seul appel `POST /api/v2/applications/cimaise001.Cimaise` depuis le PC. Réponse de Stéphane, par écrit : « il y a eu une demande d'autorisation de Home Assistant, j'ai accepté, et ça a ouvert cimaise ».
  - *Ce que j'en déduis* (non dit par lui) : la Frame **accepte de lancer une app installée en mode développeur par le réseau**, ce qui rend possible un « bouton cimaise » externe (piste 5 de `docs/home-button.md`). La demande d'autorisation portait le nom « Home Assistant », pas celui de l'appel du PC : l'intégration `samsungtv` du homelab s'est sans doute connectée au même moment. **En acceptant, Stéphane a ajouté Home Assistant aux appareils autorisés de la TV.** C'est un réglage modifié par lui à l'écran, réversible dans le gestionnaire des appareils connectés. Reste à confirmer : que cimaise a bien été ouverte par l'appel du PC plutôt que par Home Assistant, et le délai entre l'appel et l'affichage.

- **Finitions Plex 2 sur la Frame (2026-11-07, build e995ee8).** Questions posées après l'installation et le lancement (22:12). Réponses de Stéphane (choix proposés, sans titre relevé) :
  - bibliothèque Films : qu'y a-t-il au-dessus de la grille ? → « **Les deux rangées** » (« En cours » et « Ajoutés récemment ») ;
  - bibliothèque Séries : même question → « **Les deux rangées** » ;
  - fiche d'un film : comment l'âge est-il affiché ? → « **En clair** » (du type « Tous publics », « -12 ans ») ; titre et texte exact non relevés ;
  - ouverture d'une bibliothèque, écran Diagnostic (valeurs recopiées par écrit) : « cache 19 et 20 ms », « réseau méd 202 max 202 ».
  - *Ce que j'en déduis* (non dit par lui) : le budget du §6 bis est tenu avec une large marge (cache ≈ 20 ms pour < 1 s, réseau ≈ 0,2 s pour < 2 s). La mesure va de l'ouverture du panneau aux premières affiches posées dans la grille : elle ne compte ni le décodage des images ni le chargement des rangées de tête. Une seule mesure réseau et deux en cache, sur une bibliothèque non précisée (c'est Films qui était demandé).
- **Bandeau de l'accueil Plex sur la Frame (2026-11-07, build e53bd5c, variante A).** Questions posées après l'installation et le lancement (23:09). Réponses de Stéphane (choix proposés, sans titre relevé) :
  - en haut de l'accueil Plex, bandeau avec image à droite, titre, année · durée · âge, 2 lignes de résumé ? → « **Oui, complet** » ;
  - en se déplaçant dans « En cours », le bandeau suit-il la tuile (texte puis image en fondu) ? → « **Oui, il suit** » ;
  - flèche droite maintenue, puis descente d'une rangée : aussi fluide qu'avant le bandeau ? → « **Aussi fluide** ».
  - *Ce que j'en déduis* (non dit par lui) : le délai de 300 ms sur l'image et de 100 ms sur le texte suffit pour que la touche maintenue ne soit pas ralentie sur la Frame. Ressenti seulement : ni latence chiffrée ni mémoire mesurées sur la TV (les chiffres de `docs/decisions.md` viennent de l'aperçu). Le délai réel du fondu n'a pas été chronométré.

- **« Bouton cimaise » par le réseau, trois états de la TV + un essai via HA (2026-11-07, 23:32 → 23:37).** Chaque appel annoncé avant, résultat demandé à Stéphane après (choix proposés). Délais : ressenti de Stéphane entre mon « go » et l'affichage, pas chronométrés.
  - (a) **Netflix au premier plan** (accueil Netflix), `POST` Smart View depuis le PC à 23:32:41 → « **Ouverte, reprise d'état** », « **moins de 2 s** ». Aucune demande d'autorisation.
  - (b) **Smart Hub ouvert** (après Home), `POST` à 23:33:47 → « **Ouverte, reprise d'état** », « **moins de 2 s** ». Aucune demande d'autorisation.
  - (c) **cimaise déjà au premier plan**, `POST` à 23:34:33 → « **Rien, même écran** » (pas de relance, focus inchangé). Aucune demande d'autorisation.
  - (d) **Netflix au premier plan**, service HA `media_player.play_media` (intégration SamsungTV Smart, type `app`) à 23:35:20 → « **Ouverte, reprise d'état** », « **moins de 2 s** ». Message de Stéphane : « y a eu une demande d'autorisation pour le truc avec HA » ; précisé ensuite (choix proposé) : « **Acceptée, cimaise après** » (cimaise ne s'est ouverte qu'une fois l'autorisation acceptée).
  - *Ce que j'en déduis* (non dit par lui) : le `POST` Smart View sans jeton ramène cimaise **depuis une autre app et depuis le Smart Hub**, et ne fait **rien** si cimaise est déjà affichée (pas de relance à froid). La reprise d'état dans (a) et (b) montre que cimaise est restée en mémoire après l'ouverture de Netflix (élément de réponse à HANDOFF §11 Q8, sur quelques minutes seulement). Le service HA passe par la connexion WebSocket de l'intégration, qui a redemandé une autorisation à l'écran (déjà vue le 31/10) : c'était sans doute aussi l'origine de celle du 31/10. Le `POST` du PC n'en demande aucune.
- **Samsung TV Plus au premier plan (2026-11-07, 23:36).** Stéphane a ouvert TV Plus (une chaîne qui joue) et confirmé « TV Plus à l'écran » avant les lectures. Relevés (voir « Réponse du SDK ») : HA affiche `source: TV/HDMI`, `app_id: TV/HDMI`, **exactement comme pendant (a), (b), (c) et (d)** ; l'API Smart View ne connaît pas l'app TV Plus (404).
  - *Ce que j'en déduis* : **ni HA ni l'API Smart View ne voient que TV Plus est au premier plan** ; HA ne distingue même pas Netflix, Smart Hub, cimaise et TV Plus.

## Réponse du SDK

- **2026-12-05, canal Art (`com.samsung.art-app`, wss 8002), client « cimaise-c0 »** : la 1re connexion a demandé une autorisation à l'écran (acceptée par Stéphane, deux fois). La bibliothèque `samsungtvws` 3.0.6 échoue à l'appairage : la TV envoie `ms.remote.touchDisable` avant `ms.channel.connect`, que la bibliothèque prend pour un refus ; jeton obtenu avec un client WebSocket brut. Ensuite, les lectures par `samsungtvws` sont restées bloquées ; tous les essais ont été faits en WebSocket brut. Réponses relevées : `api_version` → `0.97` ; `set_artmode_status on` → `art_mode_changed on` immédiat, puis `status: on` 2 s après (14:22:14→14:22:16, 15:45:52→15:45:54) ; envoi binaire 0.97 (en-tête JSON + JPEG 3840×2160, 192 Ko) → `image_added` `MY_F0033` (catégorie `MY-C0002`) en ~1 s ; `select_image show:false` → `image_selected`, `is_shown: No`, `get_current_artwork` = `MY_F0033`, `artmode_status off`. Sans réponse : 14:19:21–14:20:13 (8002 et 8001), 14:26:05 (lecture et envoi), 14:38:40–14:39:29 (pas de `ms.channel.ready`), 15:46:43–15:47:45 (suppression, lectures).

- **2026-11-13/14, fiche Plex « A + progression » (Frame, build 040f0aa)** : `package.sh apps/tv/dist` → `dist/cimaise.wgt` signé (220 966 o), le 13/11. Deux essais d’installation le 13/11 (≈ 23 h 45 et 23 h 50) : TV injoignable (ping sans réponse, port 26101 fermé). Le 14/11 à 13 h 41 : TV joignable ; `install.sh` → « install completed », `cmd_ret:0`, app `cimaise001` présente dans la liste ; `launch.sh` → « launched ».
- **2026-11-13, fiche série « Reprendre » (Frame, build 8cd4e79)** : `package.sh apps/tv/dist` → `dist/cimaise.wgt` signé (220 677 o, profil `cimaise`). Deux essais d'installation de ma part à 192.168.1.70 : TV injoignable (ping 100 % de pertes, port 26101 fermé, « failed to connect to remote target »). Installation ensuite par l'orchestrateur : `install.sh` → « install completed », app présente dans la liste.
- **2026-11-10, reprise des commits Unsplash du 08/11 (Frame, build c11095b : photo demandée après `load`, garde-fou `package.sh`)** : `package.sh apps/tv` (sources) → refusé, « apps/tv/app.js introuvable (index.html le charge) », aucun appel au packager. `package.sh apps/tv/dist` → `dist/cimaise.wgt` signé (220 Ko), `cimaise001.Cimaise`, empreintes des certificats identiques au paquet du 30/10. `install.sh` par-dessus → « install completed » (vd_appinstall, 3,1 s), `cmd_ret:0`, app présente. App non lancée par script.
  - *Observé par Stéphane (10/11, réponses à choix)* : au lancement, « Accueil normal » (pas de chargement infini) ; « Photo et crédit » affichés ; Plex « Toujours relié » (pas de code PIN) ; ligne `fond:` du diagnostic : « par http (https illisible…) », chiffres non recopiés. Un seul lancement constaté ; firstPaint et latence non relevés avec ce build.
  - *Observé (photo du diagnostic par Stéphane, 10/11, build c11095b)* : `fond tirage: aucun, image du 2026-11-10 en cache` ; `fond: par http (https illisible après 1568 ms) : 1920×1080, 177 Ko, 27 ms, décodée ≈ 7.9 Mo, JS avant 9.5 Mo / après 9.5 Mo` ; `homeBuilt / firstPaint / interactive +340 ms`, `painted +491`, `enriched +502`, `logos +1575`, `photo +2145 ms` ; `latence touche→frame min 8 / méd 20 / max 84 ms (12)` ; `mémoire JS 10 Mo`. Photo et tuiles visibles derrière le diagnostic.
  - *Ce que j'en déduis* : l'échec https a pris **1568 ms** à ce lancement, contre ~30 ms relevés plus tôt le 10/11 : il n'est donc pas toujours rapide (à froid ?), et retarde d'autant la photo (+2145 ms), sans toucher firstPaint ni la latence. Les 27 ms en http laissent penser à une image servie par le cache (non prouvé).
- **2026-11-10, fond d'écran : diagnostic puis repli http (Frame, builds 46e4b4d, fca9b35, 763ef5c)** : `package.sh apps/tv/dist` avec `CIMAISE_LOCAL_DIR` (dépôt principal) et `CIMAISE_TIZEN_IMAGE=cimaise-tizen:5.6-web` → `dist/cimaise.wgt` signé (220 Ko). Avant la 1re installation : empreintes SHA-256 des certificats de `author-signature.xml` et `signature1.xml` **identiques** à celles d'un paquet du 30/10 (même profil « cimaise »), même `cimaise001.Cimaise`. `install.sh`, trois fois : `sdb install` → « closed » (transfert seul), repli `vd_appinstall` → `was_install_app return WAS_TRUE`, « install completed » (2,9 s, 2,2 s, 3,7 s), `cmd_ret:0`, app présente. App jamais lancée par script.

Ce que `sdb`, le packager ou le SDK ont répondu. Ne prouve pas un succès visible.

- **2026-11-08, fond Unsplash, 3e essai (Frame, build 73ddfa5 ; branche restée hors de main, reporté le 10/11)** : après « ça fonctionne » (5d65d92), Stéphane signale un **chargement infini** au lancement. Hypothèse d'alors (non prouvée, puis écartée) : photo demandée avant l’événement `load`. Build 73ddfa5 : photo demandée après `load`, image en `http://` d’abord (ordre inversé le 10/11 : https d'abord, http en repli). `install.sh` → « install completed », `cmd_ret:0`, app présente.
  - *Observé par Stéphane (08/11)* : l’app se lance jusqu’à l’accueil (diagnostic ouvert). Lignes relevées : `fond état: image du jour en cache` ; `fond: http 1920x1080, 195 Ko, 763 ms, décodé 7,9 Mo, JS avant 9,5 Mo / après 9,5 Mo`.
  - *Observé par Stéphane (08/11)* : « ça marche bien », plusieurs lancements, « tout ok ». Diagnostic : `firstPaint +299 ms`, `latence touche→frame 17 30 85` (sans photo, cea2c64 : min 11 / méd 18 / max 89 ms ; sous les 100 ms du budget).
  - **Cause réelle du chargement infini (relevée après coup, 08/11)** : probablement pas le fond d’écran. À 21:51, entre l'install 5d65d92 (21:49) et 73ddfa5 (21:54), l’agent de la carte « cimaise prévient Home Assistant » a lancé `package.sh` **sans argument** : `APP_DIR=apps/tv` (`.local/tizen.env`) a empaqueté les **sources** (`.wgt` de 665 Ko, avec `build/` et `dist/` dedans), dont l’`index.html` charge un `app.js` absent de la racine du paquet. `install.sh` → « install completed », `cmd_ret:0`, app présente : la réponse du SDK était bonne, l’app ne pouvait pas démarrer. L’install 73ddfa5 l’a simplement remplacé. Garde-fou dans `package.sh` (refus si un script local de l’`index.html` manque) ; `APP_DIR` passé à `apps/tv/dist`.
- **2026-11-08, fond Unsplash, 2e essai (Frame, build 5d65d92 ; reporté le 10/11)** : Stéphane ne voyait **aucune photo** avec 41a7d95. Paquet relu : `local-config.js` avec la clé, chargé avant `app.js`, origines Unsplash déclarées. Piste : `images.unsplash.com` signé GlobalSign Atlas R46, `api.unsplash.com` GlobalSign R3. Ajout d’un repli `http://images.unsplash.com`. `install.sh` → « install completed », `cmd_ret:0`, app présente.
  - *Observé par Stéphane (08/11)* : « ca fonctionne » : la photo s’affiche avec ce build. Ligne `fond:` pas relevée ce jour-là ; le refus du https a été constaté le 10/11 (entrée ci-dessus).
- **2026-11-08, fond d’écran Unsplash du jour (Frame, builds 2faf55a puis 41a7d95 avec « Changer d’image »)** : `package.sh apps/tv/dist` (avec `unsplash.env` : clé en mémoire, origines api. et images.unsplash.com déclarées dans la copie) → `dist/cimaise.wgt` signé (214 Ko) ; `install.sh` → « install completed » (vd_appinstall, 2,4 s, `cmd_ret:0`) et `cimaise001.Cimaise` présent dans la liste. App non lancée par le script ; photo, crédit, firstPaint, latence et ligne `fond:` du diagnostic **à relever par Stéphane sur la TV** (non testé).
- **2026-11-08, pilule « Âge » sur l'accueil Plex (Frame, build f1c334b)** : `package.sh apps/tv/dist` → `dist/cimaise.wgt` signé (190 Ko) ; `install.sh` → « install completed » (repli vd_appinstall, 2,2 s, `cmd_ret:0`) et `cimaise001.Cimaise` présent dans la liste ; `launch.sh` → « launched ».
- **2026-11-08, filtre par âge des bibliothèques Plex (Frame)** : `package.sh apps/tv/dist` → `dist/cimaise.wgt` signé (190 Ko) ; `install.sh` → « install completed » (vd_appinstall, 2,3 s, `cmd_ret:0`) et `cimaise001.Cimaise` présent dans la liste. App non lancée par le script ; rendu à l’écran à confirmer par Stéphane.
- **2026-11-07, « bouton cimaise » (HTTP, aucune écriture sur la TV ni dans HA)** :
  - HA, lecture (`/api/states`, `/api/services`, `/api/config/config_entries/entry`) : la Frame est gérée par l'intégration **custom `samsungtv_smart`** (ollo69, v0.14.5, entrée « Samsung The Frame », chargée), entité **`media_player.samsung_the_frame`** (+ `remote.samsung_the_frame`, état `unknown`). L'entrée native `samsungtv` de la Frame existe mais est **ignorée** (`source: ignore`, non chargée) ; l'entrée native `samsungtv` chargée est celle de TV2. Attributs de la Frame : `source_list` = `TV`, `HDMI` seulement (aucune liste d'apps configurée), `art_mode_status`, `app_id`/`source` = `TV/HDMI`. Services : `media_player.play_media`, `select_source`, `remote.send_command`, `samsungtv_smart.set_art_mode`, `samsungtv_smart.select_picture_mode`.
  - `POST :8001/api/v2/applications/cimaise001.Cimaise` (a) 23:32:41 → `true`, 200, **5,19 s** ; (b) 23:33:47 → `true`, 200, 5,16 s ; (c) 23:34:33 → `true`, 200, 5,15 s. La réponse HTTP arrive après l'affichage (< 2 s vu par Stéphane) : ces 5 s ne mesurent pas la latence. `GET` de cimaise avant et 4 s après chaque `POST` : toujours `"running":false,"visible":false`, **même avec cimaise à l'écran** (confirmé : non fiable).
  - (d) `POST /api/services/media_player/play_media` (`entity_id: media_player.samsung_the_frame`, `media_content_type: app`, `media_content_id: cimaise001.Cimaise`) à 23:35:20 → 200, `[]`, 0,13 s (appel ponctuel, rien d'enregistré dans HA).
  - TV Plus à l'écran (23:36:46) : HA → `state: on`, `source`/`app_id` `TV/HDMI` (même valeur qu'avec Netflix, Smart Hub et cimaise). `0 applist` (`list-apps.sh`, 301 lignes) → `com.samsung.tv.tvPlusDeeplinker` (« Samsung TV Plus »), `com.samsung.tv.tvplus` (« tvplus »), `w2VwCK465D.OTApp` (paramètres de confidentialité). Smart View : `GET` sur `com.samsung.tv.tvplus` et `com.samsung.tv.tvPlusDeeplinker` → **404** ; `w2VwCK465D.OTApp` → 200, `running:false`. Netflix (`3201907018807`), Plex (`3201512006963`), YouTube (`111299001912`) → `running:true, visible:false` dans tous les relevés, quelle que soit l'app à l'écran : `running` reflète au mieux un processus en mémoire, `visible` ne bouge jamais. Les IDs Tizen de Netflix (`org.tizen.netflix-app`) → 404 : l'API attend l'ID Store numérique pour les apps du Store, l'ID Tizen pour les apps développeur.
- **2026-11-07, bandeau de l'accueil Plex** : `npm run build` sur `e53bd5c` (wgt non signé 172 Ko, `plex.js` 105,7 Ko en chunk différé) ; `package.sh apps/tv/dist` avec `CIMAISE_LOCAL_DIR` vers le `.local` du dépôt principal → `dist/cimaise.wgt` signé (189 Ko) ; `install.sh` → 1er essai : pas de « install completed » dans la sortie filtrée, repli `vd_appinstall` ; 2e essai complet → « install completed » (1,7 s), `cmd_ret:0`, app présente ; `launch.sh` → « Commande envoyée » (0,7 s).
- **2026-11-07, Finitions Plex 2 (rangées en tête de bibliothèque, âge en clair)** : `npm run build` sur `e995ee8` (wgt non signé 170 Ko, `plex.js` 101 Ko en chunk différé) ; `package.sh apps/tv/dist` depuis le worktree, avec `CIMAISE_LOCAL_DIR` pointant vers le `.local` du dépôt principal → `dist/cimaise.wgt` signé (182 Ko) ; `install.sh` → « install completed » (2,6 s), `cmd_ret:0`, app présente ; `launch.sh` → « launched » (0,3 s).

- **2026-10-31, API Smart View (port 8001, HTTP)** : `GET /api/v2/` → 200 (`modelName` QE49LS03RAUXXC, `model` 19_MUSEM_FRAME, `version` 2.0.25, `TokenAuthSupport` true, `developerMode` 1 ; identifiants masqués). `GET /api/v2/applications/cimaise001.Cimaise` → 200, `{"running":false,"visible":false,"version":"0.0.1"}` : l'API connaît l'app développeur. `POST` sur la même URL à 15:01:02 → `true`, HTTP 200, en 5,2 s. `GET` relu 4 s plus tard → toujours `"running":false` : cet indicateur ne reflète pas l'affichage (voir « Observé »).
- **2026-10-31, Voie B sonde v2 et lanceur** : `native-probe.sh build` → `dist/org.cimaise.sondenative-1.0.1-arm.tpk` (29,1 Ko ; dépend de `libcapi-appfw-application.so.0`, `libecore.so.1`, libc ; ni elementary ni evas). `native-probe.sh build-lanceur` → `dist/cmzlanceur.wgt` (9,9 Ko, puis 10,0 Ko en v0.0.2), signés avec le profil `cimaise`. `install` et `install-lanceur` (puis la mise à jour du lanceur en v0.0.2) → « install completed », `cmd_ret:0` (1,3 s environ) et les deux apps présentes dans `0 applist`. `launch-lanceur` → « launched » (0,2 s), deux fois. La sonde n'a pas été lancée par sdb en v2. `0 applist` relu après la suppression manuelle : ni `org.cimaise.sondenative` ni `cmzlanceur.Lanceur`, et `cimaise001.Cimaise` présent.
- **2026-10-31, Voie B étape 1 (sonde native `org.cimaise.sondenative`)** : `native-probe.sh build` → `dist/org.cimaise.sondenative-1.0.0-arm.tpk` (29,7 Ko ; ELF32 ARM, EABI5, v7 ; dépend de `libcapi-appfw-application.so.0`, `libelementary/evas/ecore.so.1`, libc), signé avec les **mêmes** certificats que `cimaise.wgt` (empreintes SHA-256 auteur et distributeur identiques). `native-probe.sh install` : `sdb install` → `pkg_type[tpk]`, « install completed », `cmd_ret:0` (1,3 s), « Sonde native » présente dans `0 applist`. Par erreur, la commande a été lancée deux fois : la seconde est une mise à jour (`val[update]`), elle aussi « install completed ». `native-probe.sh launch` (`0 was_execute`) → « launch start » puis « **resumed** » (5,3 s), alors que cimaise répond « launched ». Désinstallation : `sdb uninstall` → **`closed`**, `0 vd_appuninstall <pkg>` → **`closed`** (refusés par la liste blanche), d'où la suppression depuis le menu de la TV. `0 applist` relu ensuite : sonde absente, `cimaise001.Cimaise` présent, `cimaiseblk.Blank` absent (supprimé à la main, voir « Observé »). Aucune autre commande sdb, aucun réglage écrit.
- **2026-10-31, sondes sdb lecture seule (bouton Home, `docs/home-button.md`)** : aucune écriture sur la TV. Le shell sdb est un **dispatcheur à liste blanche**, pas un shell : `id`, `uname`, `cat`, `ls`, `mkdir`, `vconftool get` (5 clés Home) → **`closed`** ; `0 applist`, `0 vd_appinstall`, `0 appinstall` → vivants (tentatives réelles d'install sur fichiers inexistants : « download failed[16] », « Package not found [-5] »). Test marqueur par backticks dans le nom de tpk (`` `id; echo MARKER` ``) → `closed` **sans marqueur** : la TV valide la chaîne de commande avant exécution — le « package-name command workaround » de CleanFrame n'a aucun support sur ce firmware. Probes complémentaires : `loglevel`, `logcat`, `log`, `syslog`, `appinfo` → `closed` (pas de log système ni d'état « running » lisible via sdb). Piste Home native close : aucune voie d'exécution ni d'API pour écrire l'opération `main` ni les clés `db/`.
- **2026-10-31, logo Overseerr sur la tuile du Dock** : `package.sh apps/tv/dist` (depuis le worktree, wrapper `DOCKER` de `docs/decisions.md`) → `dist/cimaise.wgt` signé (185 Ko, contient `logos/overseerr.png`) ; `install.sh` → « install completed » (3,1 s) et app présente ; `launch.sh` → « launched ». Ce que montre l'écran : en attente de Stéphane.
- **2026-10-30, fiche Overseerr** : `package.sh apps/tv/dist` → `dist/cimaise.wgt` signé ; `install.sh` → « install completed » (3,5 s) et app présente ; `launch.sh` → « launched ».
- **2026-10-30, sonde Overseerr** : `package.sh` (copie de `apps/tv/dist` + `local-config.js` + `<access origin>`) → `dist/cimaise.wgt` signé (author + distributor) ; `install.sh` → « install completed » (vd_appinstall, 3,8 s) et `cimaise001.Cimaise` dans la liste ; `launch.sh` → « launched ».

## Non testé

Hypothèses et points à vérifier (voir HANDOFF §11).

- Modèle exact, firmware, version du moteur web
- `required_version` minimal accepté
- Codecs, HDR, pistes et sous-titres sous AVPlay
- HTTPS auto-signé (phase 2). HTTPS **Let's Encrypt** (Overseerr) : observé OK, voir plus haut.
- Overseerr **sans** `<access origin>` dans `config.xml` (Plex fonctionne sans) ; temps de réponse d'Overseerr sur la TV
- Affiches TMDB (`image.tmdb.org`, w185/w300) chargées par la Frame : pas confirmé explicitement, probable d'après l'essai de la fiche du 30/10 (voir plus haut). Repli possible : `/imageproxy/tmdb/t/p/` de l'instance (200 depuis le PC), via le 3e argument de `posterUrl`.
- Autorun après une coupure de courant ; sortie du mode Art autrement que par Power (le retour à cimaise par Power est observé le 05/12)
- Persistance de l'app en arrière-plan : reprise d'état observée après quelques minutes dans Netflix ou le Smart Hub (2026-11-07) ; après quelques minutes en mode Art : observée le 05/12 ; durée maximale non testée
- « Bouton cimaise » : autorisation WebSocket de HA (redemandée le 31/10 et le 07/11) : reviendra-t-elle ? `POST` Smart View depuis HA (`rest_command`) : non essayé (seulement depuis le PC) ; `POST` en mode Art, TV en veille, pendant une lecture Netflix ; SmartThings (`source`/app au premier plan) ; `tizen.application.getAppsContext()` pour voir TV Plus (non essayé, pas de changement de l'app)

- **Sous-titres et pistes (lecteur Plex)** : rendu maison des sous-titres, SRT externe par `setExternalSubtitlePath`, menu des pistes, relance du flux au changement de piste, langues par défaut : **non testé sur la TV**, uniquement avec faux AVPlay (voir `docs/decisions.md`, « Sous-titres et pistes audio »).

## Banc d'essai des formats (AVPlay) — à remplir devant la Frame

Échantillons **proposés** d'après le vrai serveur Plex (lecture seule, 2026-10-29). Les colonnes **Observé** et **Confirmé** restent vides tant que rien n'a été vu à l'écran (HANDOFF §10). « Attendu » = décision actuelle de `FRAME_2019_PROFILE` / `decidePlayback`, qui est une hypothèse, pas un résultat.

Un échantillon par cas quand c'est possible, choisi pour n'isoler qu'une variable (H.264 8 bits ≤ L4.1 pour les cas audio et sous-titres). Bibliothèque : AVI/MPEG-4 677 fiches, HEVC Main 10 4K 115, HDR10 70, DV p8 111, H.264 > L5.1 17, AC3 908, E-AC3 1457, Opus 19, FLAC 3.

| Cas | Échantillon (ratingKey) | Conteneur / codecs / niveau | Attendu (profil actuel) | Observé | Confirmé |
|---|---|---|---|---|---|
| AVI + MPEG-4 ASP | Kaamelott S4E99 (3387), 7 min ; alternative How I Met Your Mother S3E12 (2924) | avi, mpeg4 Advanced Simple L5, 640×352, ac3 5.1 / mp3 ; SRT externe sur 2924 | Transcodage (avi absent du profil) ; à tester en direct, puis ajouter `avi` et `mpeg4` si lu | | |
| HEVC Main 10 4K | The Bear S1E7 (17264), 20 min ; alternative Futurama S8E4 (14902) | mkv, hevc Main 10 L153, 3840×2160 SDR, eac3 5.1 | Direct | | |
| HDR10 | Still Up S1E5 (15252), 26 min ; alternative Widow's Bay S1E9 (30913) | mkv, hevc Main 10 L150, smpte2084, eac3 5.1 | Direct | | |
| Dolby Vision profil 8 (repli HDR10) | Hacks S4E10 (26018), 32 min ; alternative Hacks S5E1 (30773) | mkv, hevc Main 10 L153, DV p8 (compat 1 = HDR10), eac3 5.1 | Direct (seul le profil 5 est exclu) | | |
| H.264 niveau > 5.1 | Rick and Morty S1E5 (3763), 20 min ; alternative S1E6 (3764) | mp4, h264 High L5.2, 1280×720, aac stéréo, SRT externe en/fr | Direct (le niveau n'est pas vérifié par `decidePlayback`) | | |
| AC3 | Futurama S7E19 (2744), 20 min ; alternative Les Cités d'or S1E6 (32157) | mkv, h264 High L4.1, ac3 5.1 | Direct | | |
| E-AC3 | Bluey S3E39 (26265), 6 min ; alternative S3E1 (19745) | mkv, h264 High L4.0 1080p, eac3 5.1 fra/eng | Direct | | |
| Opus | **Aucun sans AV1.** Andor S1E2 (10025), 36 min : opus 5.1 mais vidéo AV1 L8 | mkv, av1 Main, opus 5.1 | Transcodage (opus et av1 absents) ; un échec ne dirait pas lequel des deux est en cause | | |
| FLAC | C'est arrivé près de chez vous (31451), 96 min ; alternative : FLAC secondaire dans IT: Welcome to Derry S1E4 (26408) | mkv, h264 High L4.1, flac stéréo fra | Transcodage (flac absent) | | |
| SRT interne | Bluey S1E1 (19691), 7 min ; alternative S1E2 (19692) | mkv, h264 L4.0, aac/eac3, 2 SRT internes en | Direct, `setSelectTrack` | | « OK partout » (Stéphane, 2026-10-30) : affiché, synchrone, survit aux sauts | Oui (`confirmed` : srt interne) |
| SRT externe | Rick and Morty S1E5 (3763), 20 min ; alternative Bluey S1E1 (19691) | mp4 ou mkv, SRT externes en/fr | Direct, `setExternalSubtitlePath` | | « OK partout » (Stéphane, 2026-10-30) : affiché, synchrone, survit aux sauts | Oui (`confirmed` : srt externe) |
| ASS converti en SRT (sidecar) | The Bear S3E1 (18301), 37 min ; alternatives S3E3 (18293), S3E5 (18299) | mkv, ASS interne en, lecture directe de la vidéo ; le serveur sert la piste en SRT (`/library/streams/N`), passée à `setExternalSubtitlePath` | Direct, sous-titres affichés (serveur : SRT confirmé 200 le 2026-10-30) | | « OK partout » (Stéphane, 2026-10-30) : affiché, synchrone, survit aux sauts | Oui (`confirmed` : ass converti ; ssa non vu) |

Cas sans échantillon propre : **Opus** seul (voir ligne). Rappel : un cas dont le lecteur échoue n'est retiré du profil qu'après observation à l'écran ; sinon `confirmed` reste à false.

## TV2 — banc d'essai Tizen 4 (pas une cible) : pourquoi la page vide signée est refusée (2026-10-31)

TV2 : UE49NU7175 (2018), `platform_version:4.0` (`sdb capability`), logiciel T-KTM2LDEUC-1360.0 (photo de Stéphane, 29/10).
Page vide `cimaiseblk.Blank`, profil Samsung « cimaise » : **installée sur la Frame**, **refusée par TV2**.

### Ce que disent les codes

Le code décimal est la forme courte de `install failed[118, -NN]` affiché par `sdb`/`tizen install` : 118 = échec d'installation, -NN = étape qui a refusé.

| Code | Forme longue | Signification | Source |
|---|---|---|---|
| **118019** | `[118, -19], reason: Parsing error` | Le `config.xml` est rejeté à la lecture, avant toute vérification de signature. | Vu sur **notre Frame** le 29/10 (package de 9 caractères, `docs/decisions.md`) ; [forum Samsung](https://forum.developer.samsung.com/t/install-failed-118-19-reason-parsing-error/20482) |
| **118012** | `[118, -12], reason: Check certificate error` (souvent suivi de `Invalid certificate chain with certificate in signature :<-3>`) | Le paquet est lu et décompressé, puis la **chaîne de certificats** de la signature n'est pas reconnue par la TV. | [forum Samsung, 118012](https://forum.developer.samsung.com/t/tizen-install-to-tv-error-code-118012/19689) ; [forum Samsung, chaîne invalide](https://forum.developer.samsung.com/t/check-certificate-error-invalid-certificate-chain/38782) ; [TizenBrew #239](https://github.com/reisxd/TizenBrew/issues/239) (TV 2017, Tizen 3, même texte) |

- **118019 avec `required_version="5.0"` : expliqué.** TV2 est en 4.0 ; une app qui exige 5.0 est refusée à la lecture du `config.xml`. Rien à corriger côté signature.
- **118012 avec `required_version="4.0"` : la lecture passe** (l'installation atteint 23 %), c'est la **vérification du certificat** qui échoue.

### Ce qui a été vérifié (lecture seule, sur le poste, 31/10)

- Le DUID de TV2 est **bien** dans le certificat distributeur (`URN:tizen:deviceid`, à côté de celui de la Frame) et dans le profil. Ce n'est donc pas un oubli de DUID.
- Certificats du profil : distributeur émis par `VD DEVELOPER Public CA Class` (racine `VD DEVELOPER Public Root Class`), auteur par `Samsung VD Author CA` (racine `Tizen Developers Root Class`). **Les deux CA intermédiaires datent de juin 2025** (17/06/2025 et 19/06/2025). Certificats valides du 29/10/2026 au 29/10/2027. Signature RSA-SHA512.
- Samsung a répondu en septembre 2026 ([Tizen.Issues #139](https://github.com/Samsung/Tizen.Issues/issues/139), appareil Tizen 5.5, même erreur « Invalid certificate chain ») : **la racine des certificats a changé ; les anciens modèles font confiance à l'ancienne racine et ne peuvent pas vérifier les certificats émis aujourd'hui ; les serveurs de l'ancienne CA sont retirés.** Seule voie annoncée : une mise à jour du firmware qui renouvelle le magasin de confiance, pour les modèles encore suivis.

### Hypothèses (de la plus probable à la moins probable)

1. **Nouvelle CA Samsung inconnue de TV2 (probable).** Le firmware 1360 de TV2 ne connaît pas la chaîne de 2025 ; la Frame (T-MSMDEUC-1500.9) la connaît. Tout colle : DUID présent, lecture du paquet passée, refus à l'étape certificat, réponse de Samsung. *Non vérifié* : le texte complet de l'erreur sur TV2 (on n'a que le code), ni l'existence d'un firmware plus récent pour TV2. *(08/11 : la TV ne donne que le code ; aucune mise à jour proposée. Voir « Résultat du test ».)*
2. **Horloge de TV2 fausse (peu probable, vérifiable en 10 s).** Les certificats ne sont valides qu'à partir du 29/10/2026 09:06 UTC ; une TV en retard les verrait « pas encore valides ».
3. **Algorithme SHA-512 non géré par Tizen 4 (peu probable).** Le packager actuel signe en RSA-SHA512 ; aucune source trouvée ne le relie à -12. À ne creuser que si 1 et 2 tombent.

Écarté : DUID manquant ; certificat « Tizen » au lieu de « Samsung » (le profil est bien Samsung, privilège Public) ; `required_version` (corrigé par l'essai en 4.0).

### Prochain test proposé (demande l'accord de Stéphane, une seule installation)

1. **Sans action sur la TV** : Stéphane lit l'heure et la date de TV2, et regarde si une mise à jour existe (Paramètres → Assistance → Mise à jour du logiciel → Mettre à jour maintenant ; ne pas l'installer sans décision).
2. **Une installation** de la page vide en `required_version="4.0"` (copie temporaire du `config.xml`, `apps/blank` non modifié), avec l'IP de TV2 passée par une **copie temporaire** de `.local/tizen.env.tv2` (jamais `.local/tizen.env`), en gardant **toute la sortie** de `sdb install` / `vd_appinstall` : on cherche `Invalid certificate chain …<-3>` (confirme l'hypothèse 1) ou `expired / not yet valid` (hypothèse 2).
3. Lecture : chaîne invalide + aucune mise à jour du firmware → TV2 ne pourra plus installer d'app signée aujourd'hui ; on arrête le banc Tizen 4.

### Résultat du test (2026-11-08)

**Observé physiquement (Stéphane, devant TV2, 08/11)** : TV2 affiche **15h33 le 8/11/26**, heure et date correctes. Paramètres → Assistance → Mise à jour du logiciel : **aucune mise à jour proposée** (rien installé).

**Réponse du SDK (une seule installation)** : page vide `cimaiseblk.Blank`, copie temporaire du `config.xml` en `required_version="4.0"` (`apps/blank` inchangé), signée par le packager officiel avec le profil « cimaise » (RSA-SHA512), IP de TV2 lue dans une copie temporaire de `.local/tizen.env.tv2` (`.local/tizen.env` non touché). `sdb connect` a échoué au premier essai, réussi au second (`UE49NU7175`, `platform_version:4.0`). Sortie complète (IP masquée) :

```
=== sdb install ===
WARNING: Your data are to be sent over an unencrypted connection and could be read by others.
pushed              cimaise-blank.wgt	100%	     13KB	    0KB/s
closed
1 file(s) pushed. 0 file(s) skipped.
/work/dist/cimaise-blank.wgt     48KB/s (14067 bytes in 0.283s)
[code retour sdb install: 1]
=== push + vd_appinstall ===
closed                                   ← mkdir via « sdb shell » refusé
pushed              cimaise-blank.wgt	100%	     13KB	    0KB/s
1 file(s) pushed. 0 file(s) skipped.
install cimaiseblk
package_path /home/owner/share/tmp/sdk_tools/cimaise-blank.wgt
was_install_app return WAS_TRUE
app_id[cimaiseblk] install start
app_id[cimaiseblk] installing[7]
app_id[cimaiseblk] installing[10]
app_id[cimaiseblk] installing[13]
app_id[cimaiseblk] installing[15]
app_id[cimaiseblk] installing[18]
app_id[cimaiseblk] installing[21]
app_id[cimaiseblk] installing[23]
app_id[cimaiseblk] install failed[118012]
spend time for wascmd is [1345]ms
cmd_ret:0
=== présence dans la liste ===
cimaiseblk absent de la liste
```

- **Texte exact de l'erreur de TV2 : `install failed[118012]`, rien de plus.** `vd_appinstall` sur Tizen 4 n'affiche que le code : ni « Check certificate error », ni « Invalid certificate chain », ni « expired / not yet valid ». `sdb install` s'arrête à `closed` (transfert seul, comme sur la Frame). `sdb shell 0 date` répond aussi `closed` : l'heure n'est lisible qu'à l'écran.
- Même code et même étape (23 %) que le 31/10 : résultat **reproduit**.

**Hypothèses après le test :**
1. **Nouvelle CA inconnue de TV2 : retenue, très probable, mais pas prouvée par le texte** (TV2 ne donne pas le message long). Faits concordants : -12 = vérification du certificat, DUID présent, lecture du paquet passée, firmware 1360 sans mise à jour disponible, réponse de Samsung (Tizen.Issues #139).
2. **Horloge fausse : écartée** (heure et date correctes à l'écran).
3. **SHA-512 non géré par Tizen 4 : seule alternative restante, non testée.**

**Conclusion** : en l'état (firmware 1360, aucune mise à jour proposée), **TV2 n'installe pas d'app signée avec nos certificats**. Rien à corriger côté projet ; la Frame n'est pas concernée.

**Pistes suivantes (non essayées, chacune demande l'accord de Stéphane) :**
- Obtenir le message long sans toucher à la TV autrement : `tizen install` (CLI du SDK) au lieu de `vd_appinstall` affiche d'ordinaire `[118, -12], reason: …` ; c'est une **nouvelle installation** sur TV2.
- Écarter l'hypothèse 3 : signer une copie en **RSA-SHA256**. Le packager actuel signe en SHA-512 sans option visible ; il faudrait une autre version du SDK ou une resignature, à étudier avant tout essai (une signature XML faite main a déjà été rejetée par la Frame).
- Sinon, arrêter le banc Tizen 4 (TV2 n'est pas une cible).

### `tizen install` essayé (2026-11-08, à la demande de Stéphane)

**Réponse du SDK (une installation, faite par l'orchestrateur)** : même page vide, copie temporaire du `config.xml` en `required_version="4.0"`, signée par le packager officiel (profil « cimaise », RSA-SHA512 pour l'auteur et le distributeur), IP de TV2 lue dans `.local/tizen.env.tv2`. `tizen install -n cimaise-blank.wgt -s <TV2>` → transfert OK, puis le même journal que `vd_appinstall` : `installing[7]` … `installing[23]`, **`install failed[118012]`**, « Failed to install Tizen application. » (code 1, 2,8 s). Pas de message long `[118, -12], reason: …` : sur ce firmware, la CLI relaie seulement le journal de la TV. `applist` : `cimaiseblk` absent. Copies temporaires supprimées.

**Conclusion** : la piste « message long » est épuisée. Il reste la piste SHA-256, mais elle n'y changerait probablement rien : même en SHA-256, les certificats sont émis par les CA intermédiaires de juin 2025, que Samsung dit inconnues des anciens modèles. **TV2 reste bloquée tant que Samsung ne propose pas de mise à jour du logiciel.**

### TV2 débloquée avec les anciens certificats « Tizen » du SDK (2026-11-08)

Piste trouvée en ligne ([Apps2Samsung PR #990](https://github.com/Apps2Samsung/Apps2Samsung/pull/990) : une TV Tizen 5.0 de 2019 refuse les chaînes récentes mais accepte l'ancien signataire public « Tizen Test CA » de 2012).

- **Signature** : certificat auteur **Tizen** créé par la CLI du SDK officiel (`tizen certificate`, Tizen Developers CA, sans compte Samsung ni DUID), distributeur = signataire **public historique** fourni par le SDK (`tools/certificate-generator/certificates/distributor/sdk-public/tizen-distributor-signer.p12`, « Tizen Public Distributor Signer », CA « Tizen Test CA » 2012, expirée en 2022). Profil temporaire hors de `.local/tizen-studio-data` : le profil « cimaise » (Samsung) de la Frame est inchangé. Auteur conservé dans `.local/certs/tv2-tizen-author.p12` (identité à garder pour les mises à jour sur TV2).
- **Réponse du SDK** : `tizen install` → « install completed », app dans `applist` ; `tizen run` → « successfully launched ». Premier essai par erreur avec le dossier source (`apps/blank` au lieu de `apps/blank/dist`) : écran noir, comme l'incident du 29/10 ; réinstallé depuis `dist`.
- **Observé physiquement (Stéphane)** : la page vide s'ouvre sur TV2 et affiche **l'heure et les horodatages**.
- **Conclusion** : le refus 118012 venait bien de la chaîne Samsung 2025 inconnue de TV2 ; une chaîne plus ancienne, fournie par le SDK officiel, passe. Aucun root, aucune modification de la TV.
- **Non testé** : cimaise elle-même sur TV2. Ce certificat est de niveau public Tizen (pas Samsung) : `webapis` (AVPlay), `tvinputdevice`, `application.launch` sont à vérifier.

### cimaise installée sur TV2 par les scripts (`CIMAISE_TV=tv2`, 2026-11-08)

- **Chaîne** : `CIMAISE_TV=tv2 scripts/tizen/{setup-profile,package,install,launch}.sh` (voir `scripts/tizen/README.md`). Profil `cimaise-tv2` ajouté à `.local/tizen-studio-data/profile/profiles.xml` (profil actif `cimaise` et son bloc inchangés, vérifié par empreinte du bloc). Paquet `dist/tv2/cimaise.wgt` (186 652 o, build `apps/tv/dist`) : auteur `CN=author` (Tizen, SHA-256 `8E:DF:E6:67…57:AA`), distributeur « Tizen Test CA » (`CD:D8:1C:11…90:08`), `required_version="4.0"` dans la copie seulement ; `apps/tv/config.xml` garde 5.0.
- **Réponse du SDK** : `sdb install` → « install completed » (3,6 s), `cimaise001.Cimaise` dans `applist` ; `was_execute` → « launched ».
- **Observé physiquement (Stéphane)** : l'accueil cimaise s'affiche sur TV2 et les flèches de la télécommande déplacent le focus.
- **Frame non touchée** : paquet Frame refait sans installation ; empreintes identiques au paquet Samsung du 30/10 (auteur `52:41:87…77:32`, distributeur `5B:7A:D6…58:F6`), `required_version="5.0"`.
- **Non testé sur TV2** : lancement des apps natives (`application.launch`), Plex/AVPlay (`webapis`), Home Assistant ; certificat de niveau public Tizen, pas Samsung.

### TV2 : lecture Plex en `PLAYER_ERROR_INVALID_OPERATION` — cause et correctif (2026-11-08)

Le lancement des apps et les touches marchaient sur TV2 (certificat public Tizen) ; la lecture Plex échouait sur certains films, pas sur tous. Un journal AVPlay a été ajouté au diagnostic (touche 0) : chaque appel, état avant→après, exception (nom#code: message), URL sans hôte ni token.

**Observé physiquement (Stéphane, photos du diagnostic de TV2)** :
- `webapis` se charge : `avplay 3.0`, `tizen 4.0`. `productinfo.getVersion/getFirmware/getRealModel` → `SecurityError` (privilège `productinfo` non déclaré dans `config.xml`, pas utilisé par l'app ; sans lien avec la lecture).
- Haunt (2019) (HEVC 8 bits, E-AC3 5.1) **se lit** : `open` NONE→IDLE, `setListener`, `setDisplayRect`, `setDisplayMethod` IDLE→IDLE, `prepareAsync ok (état READY)`, `play` READY→PLAYING, `setSelectTrack AUDIO2` PLAYING→PLAYING, 1re image.
- Longlegs (2024) (HEVC, E-AC3 5.1, 1re piste audio fr-CA par défaut) **échoue** : même suite jusqu'à `play` READY→PLAYING, puis
  **`setSelectTrack AUDIO1 PLAYING ✗ TypeMismatchError#17: PLAYER_ERROR_INVALID_OPERATION`**, puis `stop`, `close` (notre lecteur traitait ce refus comme fatal).
- **Cause** : TV2 refuse de **resélectionner la piste audio déjà active** (AUDIO1 = piste par défaut, `selected` côté serveur). Passer à une autre piste (AUDIO2 sur Haunt) marche. La Frame accepte la resélection (lisait déjà ces films).
- **Ce n'est pas le certificat** : `open`, `prepareAsync` et `play` réussissent sous le certificat public Tizen ; seul l'appel `setSelectTrack` sur la piste active est refusé, et il passe sur une autre piste. La doc Samsung AVPlay n'exige aucun privilège pour ces méthodes (seul `drmplay`, pour `setDrm`/`getUID`) ; le privilège `avplay` n'est plus utilisé depuis 2015.

**Correctif** (`packages/tv-core/src/player/avplay.ts`, commun aux deux TV) : `selectTrack` saute la piste déjà active (`getCurrentStreamInfo`) ; un refus de `setSelectTrack` n'arrête plus la lecture (`onTrackError` → « Piste audio indisponible » / « Sous-titres indisponibles », la lecture continue) ; plus d'appel de piste ou de sous-titres sur un lecteur fermé.

**Réponse du SDK** : TV2 (`CIMAISE_TV=tv2`) et Frame : « install completed », app dans la liste, lancement envoyé.

**Observé physiquement (Stéphane) après correctif** : **Longlegs se lit sur TV2** ; **la Frame lit toujours un film et le changement de piste audio y marche**.

**Non testé / non déclenché** :
- Le repli `<object type="application/avplayer">` (ajouté avant d'avoir le journal, sur l'hypothèse « pas de surface d'affichage sous Tizen 4 ») ne s'est **jamais déclenché** : aucun `INVALID_OPERATION` à l'ouverture sur TV2. Inactif tant que cette erreur n'arrive pas à l'ouverture ; à retirer si on veut un code sans hypothèse.
- Sur TV2 : sous-titres externes (`setExternalSubtitlePath`), reprise (`seekTo` avant `play`), transcodage HLS, changement de piste manuel.

### Accueil en grille sur TV2 : repli flexbox sans CSS Grid (2026-11-08)

- **Cause** : Chromium 56 (TV2) ne connaît pas CSS Grid (arrive en 57) ; `display:grid` ignoré → tuiles empilées en liste.
- **Correctif** : bloc `@supports not (display:grid)` dans `home.css` (flex-wrap, largeurs en px, marges à la place de `grid-gap`). La Frame (Grid) l'ignore : aperçu Chromium, rendu avant/après identique au pixel (4/5/6 tuiles, rangées 1 et 2).
- **Réponse du SDK** : `CIMAISE_TV=tv2` install → « install completed » ; launch → « resumed ».
- **Observé physiquement (Stéphane)** : l'accueil de TV2 s'affiche en grille de tuiles.
- **Frame non réinstallée** : son CSS ne gagne qu'un bloc qu'elle ignore ; pas de réinstallation nécessaire.

### Accueil : plus de nom avant le logo au démarrage (2026-11-08)

- **Réponse du SDK** : Frame et TV2, « install completed » + app présente dans la liste (mise à jour sur place, `cimaise001`).
- **Observé sur TV2 (photo du diagnostic par Stéphane, 08/11, user agent Tizen 4.0)**, version avec repli à 400 ms compté depuis
  `enrich()` : `storageRead +23`, `catalogLoaded +39`, `homeBuilt/firstPaint/interactive +627`, `painted +770`, `enriched +787`,
  **`noms en repli ×7 +1884`**, `logos +2083` ms ; mémoire JS 10 Mo. Les 7 noms se sont donc affichés ≈ 200 ms avant les
  logos. Latence non relevée (aucun appui avant la touche 0). Aucun relevé antérieur de `firstPaint` sur TV2 pour comparer.
  → délai porté à 3 s (voir decisions.md), réinstallé sur les deux TV.
- **Observé physiquement après le correctif (délai 3 s), lancement à froid, Stéphane, 08/11** : **Frame : aucun nom avant les
  logos. TV2 : aucun nom avant les logos.**
- **Diagnostic de la Frame après le correctif (photo, user agent Tizen 5.0)** : `storageRead +3`, `catalogLoaded +9`,
  `homeBuilt/firstPaint/interactive +449`, `painted +638`, `enriched +665`, `logos +1354` ms, **pas de `noms en repli`** ;
  mémoire JS 10 Mo. Comparaison : dernier relevé de `firstPaint` sur la Frame +583 ms (docs/decisions.md, « Avant ») →
  pas de recul. Les logos mettent ≈ 690 ms après `enrich()` sur la Frame : un délai de 400 ms aurait montré les noms ici aussi.
- **Latence touche→focus sur la Frame** (même version, ~20 appuis gauche/droite, recopiée par Stéphane) : **min 11 / méd 18 /
  max 89 ms**. Dernier relevé : méd 18 / max 298 ms → pas de recul, max sous la cible de 100 ms. Cause du max non relevée.

### Icône de l'app dans la barre du Smart Hub (Frame, 2026-11-08)

- **Constat de départ (photo de Stéphane, 08/11)** : la tuile cimaise de la barre est plus haute que large ; les autres apps
  (Plex, TV en direct…) ont une tuile paysage remplie par leur visuel. Icône d'alors : carré 117×117.
- **Essais, tous sur la Frame (TV2 non touchée)**, avec `apps/tv/icon.png` en 512×423 RVB :
  1. Installation par-dessus (version 0.0.1). SDK : « install completed » + app présente. **Vu : toujours l'ancienne tuile.**
  2. Redémarrage complet de la TV. **Vu : toujours l'ancienne.**
  3. Installation par-dessus en version 0.0.2. SDK : « install completed ». **Vu : toujours l'ancienne.**
  4. Avec l'accord explicite de Stéphane (perte du jeton Plex et des réglages acceptée) : **désinstallation depuis la TV**, puis
     installation propre. SDK : « install completed ». **Vu : tuile toujours verticale.** Stéphane pense voir encore l'icône
     carrée ; non tranché (les deux icônes se ressemblent : comparaison publiée sur la carte, photo demandée).
- **Non vérifiable par le SDK** : `sdb shell` (lecture de l'icône installée) répond `closed` sur la Frame.
- **Hypothèse (confirmée en partie, voir plus bas)** : le Smart Hub de 2019 donne une tuile de format fixe aux apps hors Store, quelle que soit l'icône de
  `config.xml` ; les tuiles paysage viennent des visuels du Seller Office. Non confirmé par une source Samsung.
- **Suite, même soir (installations par-dessus, pas de nouvelle désinstallation ; SDK « install completed » à chaque fois)** :
  5. Variante 1:1 transparente : pas de retour net. Stéphane précise alors qu'il attendait la **tuile avec le mot « cimaise »**,
     et que la tuile était en fait déjà plus large avec la 512×423 (symbole seul).
  6. Tuile avec le mot, 16:9 (640×360) : **vu : affichée, mais écrasée/déformée**.
  7. Tuile avec le mot, 512×423 : **vu : « comme les autres »**, puis précisé : le texte rend bien, mais la tuile reste
     **moins allongée** que celles de Netflix, Plex, etc. Acceptée « pour cette fois » (Stéphane, 08/11). Retenue.
- **Constat** : le Smart Hub de la Frame étire l'icône d'une app hors Store dans une tuile de format fixe ≈ 512×423, plus
  étroite que les tuiles des apps du Store (sans doute alimentées par les visuels 1920×1080 du Seller Office) ; une installation par-dessus
  rafraîchit l'icône depuis la désinstallation (avant : non). Réinitialisation du Smart Hub : jamais faite (écartée).

### Questions pour Stéphane

- Faire la mise à jour du firmware de TV2 si elle existe ? (Mise à jour officielle Samsung, pas un firmware modifié ; mais irréversible, et TV2 ne servirait alors plus de témoin « Tizen 4 d'origine ».)
- Si TV2 ne peut pas être débloquée : abandonner le banc Tizen 4 ? Il n'est pas une cible ; la Frame installe déjà.

### Ce que ça dit pour la Frame

La Frame accepte la nouvelle chaîne aujourd'hui. Risque à garder en tête : si un jour il faut **recréer** le certificat auteur, ce sera forcément avec la nouvelle CA (l'ancienne n'existe plus) ; garder `.local/SamsungCertificate/` sauvegardé, c'est l'identité de l'app (HANDOFF §10).
- Voie B : **où** se bloque le code natif. Le processus est créé (contexte présent plus de 5 min), mais la minuterie de 60 s ne se déclenche jamais. Les hypothèses restent ouvertes, faute de logs (`logcat` et `appinfo` sont `closed`) : refus d'exécution d'un natif signé par un certificat public, initialisation d'appfw ou d'ecore bloquée (rootstrap IoT 5.0 différent de la TV), ou `main` jamais atteint. Non testés : un binaire sans appfw (libc seule) ; une sonde qui laisse une trace lisible depuis le web ; la signification exacte de « UnknownError » au second `launch` ; ce que devient le processus après la suppression de l'app (supprimé avec elle selon toute vraisemblance, non vérifié).

### Présélection audio / sous-titres : Haunt (2019), écart consigné (2026-11-22)

**Observé sur le serveur (lecture seule, pas la TV)** — pistes de Haunt : audio `eng` (1re, `selected`), audio `fra` (`default`), sous-titres `fra` ×2 (le 2e `default`+`selected`), `eng`, `eng` externe.
- Avant correctif, `chooseTracks` : défaut (VO + sous-titres FR) → audio **fra**, aucun sous-titre ; `mode fr` → fra ; `audioLang eng` → eng + sous-titres fra ; mode personnalisé « eng » → eng. Seul le **défaut** était faux : la VO était déduite du drapeau `default` du fichier, ici le français.
- **Pas un cas isolé** : sur 130 films de la bibliothèque à plusieurs pistes audio, 35 films américains ont le français en 1re piste ET `default` (même erreur), 16 films américains ont l'anglais.
- **Correctif** : la VO vient d'abord du pays de production principal (`Country`, table courte), si une piste audio dans cette langue existe ; sinon repli sur l'ancien critère. Haunt donne désormais audio eng + sous-titres fra.

**Non expliqué par le choix de pistes, non vérifié sur la Frame** : « anglais coché → film en français ». `chooseTracks` rend bien eng pour ce réglage (testé sur les pistes réelles). Si Stéphane l'avait réglé en « Ma langue = anglais » (mode VO), le défaut ci-dessus l'explique ; en mode personnalisé / choix explicite, la cause serait côté AVPlay (`selectTrack` saute la piste que `getCurrentStreamInfo` dit active). Le journal AVPlay (touche 0) trace maintenant « pistes voulues … ; AVPlay a1:… » avant `setSelectTrack` : à relire après un lancement de Haunt.

### Plex sans internet : repli sur l'adresse locale (2026-12-07)

**Réponse du serveur (depuis le PC, `scripts/plex/probe-lan.mjs`, plex.direct simulé injoignable)** : bibliothèques, En cours,
Ajoutés récemment, une affiche (transcodeur photo) et les 64 premiers Ko d'un film passent en `http://<ip>:32400`. Ce PC est
servi **sans authentification** (sans jeton ou jeton faux : 200), donc l'acceptation du jeton en http n'est pas prouvée.

L'URL https personnalisée publiée par plex.tv répond aussi (bibliothèques lues par elle, plex.direct simulé injoignable).

**Non testé sur la Frame** : DNS coupé, URL personnalisée (certificat vu par XHR et par AVPlay), affiches et lecture AVPlay en http.
