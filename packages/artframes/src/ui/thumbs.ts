import { Abortable, ArtFramesConfig } from '../api/types';
import { revokeTile, TileLoader } from '../api/tile';

// Vignettes d'une rangée ou d'une grille : lues à la première demande d'une tuile posée (visible ou marge), tenues en adresses
// blob:, libérées loin du focus, et toutes quand l'écran est recouvert ou quitté.

export interface ThumbsArg {
  tiles: TileLoader;
  config: () => ArtFramesConfig | null;
  url: (i: number) => string;   // vignette d'un élément (vide : sans image)
  loaded: () => void;           // une vignette est arrivée : relier les tuiles
}

export interface Thumbs {
  get(i: number): string | null;       // adresse blob:, ou null (et la lecture part)
  keep(lo: number, hi: number): void;  // hors de cette plage : adresses libérées, lectures abandonnées
  hold(): void;                        // écran recouvert ou quitté : tout est libéré, plus rien n'est lu
  resume(): void;
}

export function createThumbs(arg: ThumbsArg): Thumbs {
  var blobs: { [url: string]: string } = {}, loading: { [url: string]: Abortable } = {};
  var held = false, binding = false;

  function keep(lo: number, hi: number): void {
    var near: { [url: string]: boolean } = {}, u: string;
    for (var i = Math.max(0, lo); i <= hi; i++) near[arg.url(i)] = true;
    for (u in blobs) if (!near[u]) { revokeTile(blobs[u]); delete blobs[u]; }
    for (u in loading) if (!near[u]) { loading[u].abort(); delete loading[u]; }
  }

  return {
    get: function (i) {
      var url = arg.url(i), cfg = arg.config();
      if (blobs[url]) return blobs[url];
      if (held || !url || loading[url] || !cfg) return null;
      var sync = false;
      binding = true;
      var req = arg.tiles(cfg, url, function (err, u) {
        sync = true;
        delete loading[url];
        if (err || !u) return;   // vignette absente : le titre reste sur la carte vide
        if (held) { revokeTile(u); return; }
        blobs[url] = u;
        if (!binding) arg.loaded();
      });
      binding = false;
      if (!sync) loading[url] = req;
      return blobs[url] || null;
    },
    keep: keep,
    hold: function () { held = true; keep(0, -1); },
    resume: function () { held = false; }
  };
}
