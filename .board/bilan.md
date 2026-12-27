Issue : codé

**Fait** (types, build, ES5, CSS et tests verts : 946 réussis, 1 ignoré)
- Deux onglets, « Chez moi » et « Explorer ». Explorer a son propre chunk (`explorer.js`, 9,3 Ko), chargé quand on ouvre l'onglet.
- Quatre rangées (Thèmes, Genres, Musées, Époques) avec nombre et vignette ; OK ouvre la grille déjà filtrée.
- Un bouton par autre filtre ; OK ouvre à droite les valeurs et leur nombre, « Toutes » ou « Tous » d'abord. Les filtres se cumulent, le nombre d'œuvres suit, un filtre actif est doré.
- Fiche d'une œuvre d'Explorer : le téléchargement est dit pendant l'attente. Afficher ne garde pas ; Garder met l'œuvre dans Ma sélection et n'est plus proposé ensuite.
- Grille de 5 212 œuvres parcourue jusqu'au bout dans les tests : 20 tuiles et 32 vignettes au plus.
- Retour : fiche, grille au même endroit, Explorer, accueil.
- Maquette de l'API (catalogue inventé de 9 000 œuvres), tests, captures 1920 × 1080 et recette sur la carte.

**À savoir**
- « Revenir à l'automatique » s'atteint maintenant par Haut puis Droite : Haut mène d'abord aux onglets. Deux recettes d'autres cartes sont corrigées en ce sens.
- Une œuvre d'Explorer seulement affichée devient une découverte ; la rangée Découvertes ne la montre qu'à la prochaine ouverture d'Art Frames.
- « Ne plus montrer » n'est pas proposé dans Explorer (absent de la maquette).
- Les captures montrent des dessins à la place des œuvres, et le bandeau « Pas de TV » de l'aperçu y est masqué.

**Pas fait**
- Rien n'a été essayé sur la Frame ni contre un vrai Art Frames. La fluidité de Bas maintenu reste à juger à l'œil (recette, Paysages).
- Ni push ni merge : le commit est sur la branche de la carte.
