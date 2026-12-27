import { chunkLoader, lazy } from '../../../../packages/tv-core/src/router/lazy';
import { Panel } from '../../../../packages/tv-core/src/router/router';
import { loadStored } from '../../../../packages/tv-core/src/storage';
import { createArtFramesPanel, CSS } from '../../../../packages/artframes/src/ui/home';
import { ExplorerModule } from '../../../../packages/artframes/src/ui/explorer';
import { xhrHttp } from '../../../../packages/artframes/src/api/xhr';
import { xhrTile } from '../../../../packages/artframes/src/api/tile';
import { artframesConfigFrom } from '../../../../packages/artframes/src/api/config';
import { ArtFramesConfig } from '../../../../packages/artframes/src/api/types';

// Chunk artframes.js : injecté à la première ouverture de la tuile, jamais au démarrage. Son CSS part avec lui (rien dans app.css).
var styled = false;
var explorer = lazy<ExplorerModule>(chunkLoader('explorer'));   // injecté à la première ouverture de l'onglet

// Adresse et jeton relus dans cimaise.v1 (ou le paquet) à chaque requête.
function config(): ArtFramesConfig | null { return artframesConfigFrom(loadStored().prefs); }

// nav : routeur de l'app ; la fiche d'une œuvre s'empile sur l'écran, Retour la dépile.
function createPanel(arg: { nav: { push(p: Panel): void; pop(): void } }): Panel {
  if (!styled) {
    styled = true;
    var s = document.createElement('style');
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  // artMode : la bascule en mode Art (AF4, carte art-frames « Basculer en mode Art sur une demande d'affichage explicite de
  // l'API », a47b71f) existe. Un Art Frames sans AF4 ignore le champ : la tâche finit « refusée » (programme en cours).
  return createArtFramesPanel({ http: xhrHttp, tiles: xhrTile, config: config, artMode: true, nav: arg.nav, explorer: explorer });
}

(function (w: any) {
  (w.__cimaiseChunks || (w.__cimaiseChunks = {})).artframes = { createPanel: createPanel };
})(window);
