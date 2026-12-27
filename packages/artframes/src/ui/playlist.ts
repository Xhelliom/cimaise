import { Panel } from '../../../tv-core/src/router/router';
import { Key } from '../../../tv-core/src/keys';
import { Abortable, ArtFramesConfig, Http, Playlist } from '../api/types';
import { show } from '../api/client';
import { revokeTile, TileLoader } from '../api/tile';
import { Tracker } from './job';

// Fiche d'une playlist : sa vignette, son nom, « Lancer sur la Frame » (POST /show avec playlist). L'ouvrir n'envoie rien. Pas
// prête : elle le dit et n'a pas de bouton. Mêmes styles que la fiche d'une œuvre (artwork.ts).

export interface PlaylistArg {
  http: Http;
  tiles: TileLoader;
  config: () => ArtFramesConfig | null;
  artMode: boolean;
  tv: string;
  doc: Document;
  tracker: Tracker;            // celui de l'écran d'origine
  playlist: Playlist;
}

var DISCOVERY = 'discovery';
var DISCOVERY_MAX = 120;       // Découverte cherche d'abord une œuvre : suivi plus long

export function playlistNote(p: Playlist): string {
  return !p.ready ? 'Pas encore prête' : p.id === DISCOVERY ? 'Proche de vos goûts' : '';
}

export function createPlaylistPanel(arg: PlaylistArg): Panel {
  var doc = arg.doc, p = arg.playlist, tracker = arg.tracker;
  function div(cls: string, parent: HTMLElement, text?: string): HTMLElement {
    var d = doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    parent.appendChild(d);
    return d;
  }
  var root = doc.createElement('div');
  root.className = 'af';
  var img = doc.createElement('img');
  img.className = 'afw-img tile';
  div('afw-pic', root).appendChild(img);
  var col = div('afw-col', root);
  div('afw-sur', col, 'Playlist');
  div('afw-title', col, p.name);
  if (playlistNote(p)) div('afw-by', col, playlistNote(p));
  if (p.ready) div('afw-btn focus', div('afw-btns', col), 'Lancer sur la Frame');
  else div('afw-mus', col, 'Aucune de ses œuvres n’est prête à être montrée.');
  var msg = div('afw-msg', root);
  div('afw-hint r', root, 'Retour : la liste, au même endroit');

  var loading: Abortable | null = null, blob = '';

  function dropImage(): void {
    if (loading) { loading.abort(); loading = null; }
    img.removeAttribute('src');
    if (blob) { revokeTile(blob); blob = ''; }
  }

  function loadImage(): void {
    var cfg = arg.config();
    if (!cfg || !p.tileUrl) return;
    loading = arg.tiles(cfg, p.tileUrl, function (err, u) {
      loading = null;
      if (err || !u) return;   // sans vignette : le nom et le bouton suffisent
      blob = u;
      img.setAttribute('src', u);
    });
  }

  function launch(): void {
    var what = 'playlist « ' + p.name + ' »', found = p.id === DISCOVERY;
    tracker.run('Envoi : ' + what + '…', function (done) {
      return show(arg.http, arg.config(), { tv: arg.tv, playlist: p.id, artMode: arg.artMode }, function (err, job) {
        done(err, job, found ? { what: what, wait: 'Recherche d’une œuvre à découvrir…', max: DISCOVERY_MAX } : { what: what });
      });
    });
  }

  if (!tracker.busy()) tracker.say('');
  tracker.listen(function (t) { msg.textContent = t; });
  msg.textContent = tracker.text();
  loadImage();

  return {
    el: root,
    onKey: function (k: Key): boolean {
      if (k === 'back') return false;
      if (k === 'enter' && p.ready) launch();
      return true;
    },
    suspend: dropImage,
    resume: loadImage,
    destroy: dropImage
  };
}
