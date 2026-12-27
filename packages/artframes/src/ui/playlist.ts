import { Panel } from '../../../tv-core/src/router/router';
import { Artwork, ArtFramesConfig, Http, Playlist } from '../api/types';
import { listPlaylistArtworks, show } from '../api/client';
import { TileLoader } from '../api/tile';
import { createGridPanel } from './grid';
import { Timers, Tracker } from './job';

// Une playlist : la grille de ses œuvres (grid.ts) et « Lancer sur la Frame » (POST /show avec playlist). L'ouvrir n'envoie rien.
// Pas prête : elle le dit et n'a pas de bouton.

export interface PlaylistArg {
  http: Http;
  tiles: TileLoader;
  config: () => ArtFramesConfig | null;
  artMode: boolean;
  tv: string;
  doc: Document;
  timers: Timers;
  tracker: Tracker;            // celui de l'écran d'origine
  nav: { push(p: Panel): void; pop(): void };
  playlist: Playlist;
  kept: (a: Artwork) => void;
  hidden: (id: string) => void;
}

var DISCOVERY = 'discovery';
var DISCOVERY_MAX = 120;       // Découverte cherche d'abord une œuvre : suivi plus long

export function playlistNote(p: Playlist): string {
  return !p.ready ? 'Pas encore prête' : p.id === DISCOVERY ? 'Proche de vos goûts' : '';
}

export function createPlaylistPanel(arg: PlaylistArg): Panel {
  var p = arg.playlist;

  function launch(): void {
    var what = 'playlist « ' + p.name + ' »', found = p.id === DISCOVERY;
    arg.tracker.run('Envoi : ' + what + '…', function (done) {
      return show(arg.http, arg.config(), { tv: arg.tv, playlist: p.id, artMode: arg.artMode }, function (err, job) {
        done(err, job, found ? { what: what, wait: 'Recherche d’une œuvre à découvrir…', max: DISCOVERY_MAX } : { what: what });
      });
    });
  }

  return createGridPanel({
    http: arg.http, tiles: arg.tiles, config: arg.config, artMode: arg.artMode, tv: arg.tv, doc: arg.doc, timers: arg.timers,
    tracker: arg.tracker, nav: arg.nav,
    title: p.name,
    note: playlistNote(p),
    empty: 'Aucune œuvre dans cette playlist',
    buttons: p.ready ? [{ label: 'Lancer sur la Frame', run: launch }] : [],
    load: function (cursor, cb) { return listPlaylistArtworks(arg.http, arg.config(), p.id, cursor, cb); },
    kept: arg.kept,
    hidden: arg.hidden
  });
}
