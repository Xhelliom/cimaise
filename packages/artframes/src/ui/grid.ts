import { Panel } from '../../../tv-core/src/router/router';
import { Key } from '../../../tv-core/src/keys';
import { createGrid } from '../../../tv-core/src/virtual/list';
import { Abortable, ArtFramesConfig, Artwork, ArtworkPage, Callback, Http } from '../api/types';
import { TileLoader } from '../api/tile';
import { createArtworkPanel } from './artwork';
import { errorText, Timers, Tracker } from './job';
import { createThumbs } from './thumbs';
import { countText, createWorks } from './works';

// Grille d'œuvres (maquette 4-grille.png), quatre par ligne : un titre, une ligne de boutons, puis les œuvres, page par page.
// Ne sait pas d'où elles viennent : l'appelant donne la lecture d'une page et les boutons (une playlist : « Lancer sur la
// Frame », playlist.ts ; Explorer : un par filtre, explorer.ts). Le premier bouton a le focus à l'ouverture, sauf startOnWorks. OK sur une œuvre ouvre sa fiche ; Retour rend la grille au
// même endroit.

export interface GridButton { label: string; run: () => void; on?: boolean; }   // on : doré (filtre actif)

export interface GridPanel extends Panel {
  setButtons(buttons: GridButton[]): void;   // même nombre, le focus ne bouge pas
  reload(): void;                            // load rend désormais autre chose : retour en haut, première page
}

export interface GridArg {
  http: Http;
  tiles: TileLoader;
  config: () => ArtFramesConfig | null;
  artMode: boolean;
  tv: string;
  doc: Document;
  timers: Timers;
  tracker: Tracker;            // celui de l'écran d'origine
  nav: { push(p: Panel): void; pop(): void };
  title: string;
  note?: string;               // à côté du titre, avant le nombre d'œuvres
  empty: string;               // dit à la place des œuvres quand il n'y en a aucune
  buttons: GridButton[];       // aucun : le focus va aux œuvres
  startOnWorks?: boolean;      // focus sur la première œuvre à l'ouverture
  load: (cursor: string | null, cb: Callback<ArtworkPage>) => Abortable;
  kept: (a: Artwork) => void;      // gardée ou écartée depuis la fiche : l'écran d'origine met ses listes à jour
  hidden: (id: string) => void;
}

var COLS = 4, W = 390, H = 219, LABEL = 42, GAP = 40;
var TOP = 248;                 // première ligne, dans l'écran
var RING = 12;                 // place de l'anneau de focus au-dessus de la première ligne
var AHEAD = 6 * COLS;          // une page d'avance : Bas maintenu ne bute pas sur la fin de la liste
var ABOVE = 3, BELOW = 4;      // lignes de vignettes gardées autour du focus (les tuiles posées en couvrent 2 et 3)

export var GRID_CSS =
  '.afg-head{position:absolute;left:120px;top:44px;width:1680px;height:72px;display:flex;align-items:baseline;white-space:nowrap}' +
  '.afg-title{flex:0 1 auto;min-width:0;font-size:56px;font-weight:500;letter-spacing:-.01em;line-height:72px;overflow:hidden;text-overflow:ellipsis}' +
  '.afg-note{flex:none;margin-left:20px;font-size:28px;color:#a89f92}' +
  '.afg-bar{position:absolute;left:120px;top:140px;width:1680px;height:64px;display:flex;line-height:64px;white-space:nowrap}' +
  '.afg-btn{flex:none;margin-right:20px;padding:0 32px;border-radius:32px;font-size:28px;font-weight:500;background:#2a241e;color:#d8cfc2}' +
  '.afg-btn.focus{background:#f4eee4;color:#15120f}' +
  '.afg-btn.on{background:#d6b679;color:#15120f}' +
  '.afg-btn.on.focus{box-shadow:0 0 0 6px #f4eee4}' +
  '.afg-msg{flex:1 1 0;min-width:0;margin-left:12px;font-size:28px;font-weight:500;color:#d6b679;overflow:hidden;text-overflow:ellipsis}' +
  '.afg-view{position:absolute;left:0;top:' + (TOP - RING) + 'px;width:1920px;height:' + (1080 - TOP + RING) + 'px;overflow:hidden}' +
  '.afg-box{position:absolute;left:120px;top:' + RING + 'px}' +
  '.afg-empty{position:absolute;left:120px;top:' + TOP + 'px;font-size:28px;color:#a89f92}' +
  // La tuile porte l'image et le titre dessous : carte vide et anneau de focus autour de l'image seule.
  '.afg .vtile{border-radius:0;background:none}' +
  '.afg .vtile:before{content:"";position:absolute;left:0;top:0;width:390px;height:219px;border-radius:12px;background:#2a241e}' +
  '.afg .vtile.focus:before{box-shadow:0 0 0 6px #f4eee4}' +
  '.afg .vimg{width:390px;height:219px;object-fit:cover}' +
  '.afg .vlabel{position:absolute;left:0;top:229px;width:390px;height:36px;font-size:26px;font-weight:300;line-height:36px;color:#a89f92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.afg .vtile.focus .vlabel{font-weight:500;color:#f4eee4}';

export function createGridPanel(arg: GridArg): GridPanel {
  var buttons = arg.buttons, doc = arg.doc, tracker = arg.tracker;
  function div(cls: string, parent: HTMLElement, text?: string): HTMLElement {
    var d = doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    parent.appendChild(d);
    return d;
  }
  var root = doc.createElement('div');
  root.className = 'af afg';
  var head = div('afg-head', root);
  div('afg-title', head, arg.title);
  var note = div('afg-note', head, arg.note);
  var bar = div('afg-bar', root), btnEls: HTMLElement[] = [];
  for (var b = 0; b < buttons.length; b++) btnEls.push(div('afg-btn', bar));
  var msg = div('afg-msg', bar);
  var box = div('afg-box', div('afg-view', root)), empty = div('afg-empty', root, 'Chargement…');

  var button = 0, onButtons = btnEls.length > 0 && !arg.startOnWorks;

  var works = createWorks({
    load: arg.load,
    ahead: AHEAD,
    changed: function () {
      var n = works.items.length, count = countText(works);
      list.setCount(n);
      keepNear();
      empty.textContent = n ? '' : works.done() ? arg.empty : 'Chargement…';
      note.textContent = (arg.note || '') + (arg.note && count ? ' · ' : '') + count;
      if (!n && btnEls.length && !onButtons) { onButtons = true; paint(); }
    },
    failed: function (err) { empty.textContent = errorText(err); }
  });

  var thumbs = createThumbs({
    tiles: arg.tiles, config: arg.config,
    url: function (i) { return works.items[i] ? works.items[i].tileUrl : ''; },
    loaded: function () { list.refresh(); }
  });

  var list = createGrid({
    container: box, doc: doc, count: 0, cols: COLS, itemW: W, itemH: H + LABEL, gap: GAP, viewportW: 1680, viewportH: 1080 - TOP,
    render: function (i) {
      var a = works.items[i];
      return a ? { title: (a.title || 'Sans titre') + (a.artist ? ' — ' + a.artist : ''), image: thumbs.get(i) } : null;
    },
    onSelect: open
  });

  function keepNear(): void {
    var row = Math.floor(list.focus.index / COLS);
    thumbs.keep((row - ABOVE) * COLS, (row + BELOW + 1) * COLS - 1);
  }

  function paint(): void {
    for (var i = 0; i < btnEls.length; i++) {
      btnEls[i].textContent = buttons[i].label;
      btnEls[i].className = 'afg-btn' + (buttons[i].on ? ' on' : '') + (onButtons && i === button ? ' focus' : '');
    }
    list.setActive(!onButtons);
  }

  // Fiche d'une œuvre : elle lit la grille en direct, et demande la page suivante près de la fin.
  function open(i: number): void {
    if (!works.items[i]) return;
    arg.nav.push(createArtworkPanel({
      http: arg.http, tiles: arg.tiles, config: arg.config, artMode: arg.artMode, tv: arg.tv, doc: doc, timers: arg.timers, tracker: tracker,
      index: i,
      close: arg.nav.pop,
      source: {
        title: arg.title,
        back: 'la grille',
        count: function () { return works.items.length; },
        get: function (k) { return works.items[k] || null; },
        near: works.near,
        kept: arg.kept,
        hidden: function (id) {
          var f = list.focus.index, at = works.remove(id);
          if (at >= 0 && at < f) list.setFocus(f - 1);
          arg.hidden(id);
        }
      }
    }));
  }

  function say(t: string): void { msg.textContent = t; }

  if (!tracker.busy()) tracker.say('');
  tracker.listen(say);
  say(tracker.text());
  paint();
  works.more();

  return {
    el: root,
    setButtons: function (bs) { buttons = bs; paint(); },
    reload: function () {
      list.reset();
      thumbs.keep(0, -1);
      note.textContent = arg.note || '';
      empty.textContent = 'Chargement…';
      works.reset();
    },
    onKey: function (k: Key): boolean {
      if (k === 'back') return false;
      if (onButtons) {
        if (k === 'left' && button > 0) { button--; paint(); }
        else if (k === 'right' && button < btnEls.length - 1) { button++; paint(); }
        else if (k === 'down' && works.items.length) { onButtons = false; paint(); }
        else if (k === 'enter') buttons[button].run();
        return true;
      }
      if (k === 'up' && list.focus.index < COLS && btnEls.length) { onButtons = true; paint(); return true; }
      list.handleKey(k);
      if (k !== 'enter') { keepNear(); works.near(list.focus.index); }
      return true;
    },
    suspend: function () { list.release(); thumbs.hold(); },
    resume: function () {
      tracker.listen(say);
      say(tracker.text());
      thumbs.resume();
      list.refresh();
      list.restore();
    },
    destroy: function () { works.abort(); list.release(); thumbs.hold(); }
  };
}
