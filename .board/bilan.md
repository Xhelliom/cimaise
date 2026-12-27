Issue : codé

**Fait** (types, build, ES5, CSS et tests verts : 935 réussis, 1 ignoré)
- OK sur une playlist ouvre la grille de ses œuvres, quatre par ligne ; « Lancer sur la Frame » a le focus et dit le résultat à côté.
- OK sur une œuvre ouvre sa fiche ; Retour rend la grille sur la même œuvre, au même défilement.
- Pages de 24 demandées en descendant ; 32 vignettes en mémoire au plus, le reste est libéré.
- Playlist pas prête, vide ou introuvable : l'écran le dit. Pas prête : pas de bouton.
- La grille ne connaît pas les playlists : Explorer lui donnera son titre, ses boutons et sa lecture. Il restera à lui ajouter le changement de filtre.
- Maquette de l'API et tests complétés, captures 1920 × 1080 et recette sur la carte.

**Écarts, faute de donnée dans l'API**
- Le nombre d'œuvres ne s'affiche qu'une fois la dernière page lue (tout de suite jusqu'à 24).
- Depuis une playlist, Découverte comprise, la fiche ne propose ni « Garder » ni « Ne plus montrer » : l'API n'y dit pas si l'œuvre est une découverte.

**Pas fait**
- Rien n'a été essayé sur la Frame ni contre un vrai Art Frames : l'aperçu suit `docs/api.md` (branche homelab).
- Pas de commit : les changements sont dans le worktree.
