Issue : codé

**Fait** (types, build, ES5, CSS et tests verts : 928 réussis, 1 ignoré)
- Quatre rangées qui défilent vers le bas : Ma sélection, Playlists, Découvertes (cachée si vide), Écrans. Pas d'onglets.
- OK sur une playlist ouvre sa fiche ; « Lancer sur la Frame » l'envoie et suit le résultat. Pas prête : la fiche le dit, sans bouton.
- Garder met l'œuvre en tête de Ma sélection (au retour de la fiche), Ne plus montrer la retire. Aucune liste n'est relue.
- Radio en cours : « Plus comme « … » » et l'heure de fin en tête ; « Revenir à l'automatique » l'arrête.
- Maquette de l'API complétée : elle retient ce qu'on lui demande. Tests complétés, captures 1920 × 1080 sur la carte, recette écrite ; recette de la carte « choisir une œuvre ou un écran » mise à jour.

**Écarts avec la maquette, faute de donnée dans l'API**
- Le nombre d'œuvres de Ma sélection ne s'affiche qu'une fois la dernière page lue (tout de suite jusqu'à 24 œuvres).
- Pas de « 5 œuvres » sous une playlist : `/playlists` ne donne pas de nombre.

**Pas fait**
- Rien n'a été essayé sur la Frame ni contre un vrai Art Frames. Playlists, radio et refus de la maquette sont écrits d'après `docs/api.md`, pas enregistrés.
- L'œuvre du jour n'est plus en tête : elle n'est pas dans la maquette validée.
- Pas de commit : les changements sont dans le worktree.
