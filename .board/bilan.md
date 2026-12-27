Issue : codé

**Fait** (types, build, ES5, CSS et tests verts : 915 réussis, 1 ignoré)
- OK sur une œuvre ouvre sa fiche sans rien envoyer à la Frame ; un deuxième OK (« Afficher sur la Frame ») l'affiche. Un écran (Matin, Météo) s'affiche toujours au premier OK.
- Garder et Ne plus montrer : pour une découverte seulement. « Plus comme celle-ci » : même suivi ; trop peu connue, le message d'Art Frames est dit tel quel.
- Gauche et Droite changent d'œuvre (pages suivantes comprises). Retour rend la rangée comme elle était : le focus reste sur l'œuvre de départ, pas sur la dernière regardée.
- Sans year, museum ni picture_url (Art Frames actuel) : lignes cachées, vignette agrandie.
- Suivi de tâche sorti dans `ui/job.ts`, partagé : quitter la fiche ne perd pas le résultat.
- Maquette de l'API et tests complétés, 7 captures 1920 × 1080 sur la carte, recette écrite ; recette de la carte « choisir une œuvre ou un écran » mise à jour.
- Corrigé au passage : le titre des œuvres était invisible dans la rangée, et l'aperçu ne servait pas `artframes.js`.

**Pas fait**
- Rien n'a été essayé sur la Frame ni contre un vrai Art Frames.
- Aucune découverte n'est encore atteignable à la télécommande : la rangée Découvertes vient avec la carte « Chez moi ». Garder et Ne plus montrer sont vérifiés par les tests ; captures 6 et 7 : découvertes injectées dans la rangée « Ma sélection », et pour la 6 l'image vient de la maquette.
- Réponses du lot « AJ » et de keep, hide, radio : écrites d'après `docs/api.md`, pas enregistrées.
- Pas de commit : les changements sont dans le worktree.
