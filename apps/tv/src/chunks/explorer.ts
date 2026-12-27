import { createExplorer, EXPLORER_CSS, ExplorerArg, ExplorerTab } from '../../../../packages/artframes/src/ui/explorer';

// Chunk explorer.js : injecté par artframes.js à la première ouverture de l'onglet Explorer. Son CSS part avec lui.
var styled = false;

(function (w: any) {
  (w.__cimaiseChunks || (w.__cimaiseChunks = {})).explorer = {
    createExplorer: function (arg: ExplorerArg): ExplorerTab {
      if (!styled) {
        styled = true;
        var s = document.createElement('style');
        s.textContent = EXPLORER_CSS;
        document.head.appendChild(s);
      }
      return createExplorer(arg);
    }
  };
})(window);
