import { Key } from '../../../tv-core/src/keys';
import { createRow, TileInfo, VirtualList } from '../../../tv-core/src/virtual/list';
import { ArtFramesConfig } from '../api/types';
import { TileLoader } from '../api/tile';
import { createThumbs, Thumbs } from './thumbs';

// Rangées virtualisées qui défilent vers le bas d'un bloc (transform), communes à « Chez moi » (home.ts) et à Explorer
// (explorer.ts). La rangée d'avant reste au-dessus de la rangée active. Vignettes bornées autour du focus.

export interface RowSpec {
  title: string; cls: string; w: number; h: number;
  url: (i: number) => string;                 // vignette d'un élément
  render: (i: number) => TileInfo | null;
  onSelect: (i: number) => void;
}

export interface Row {
  wrap: HTMLElement; box: HTMLElement; note: HTMLElement; empty: HTMLElement; list: VirtualList;
  hidden: boolean;
  thumbs: Thumbs;
  key: (k: Key) => void;
}

export interface Rows {
  el: HTMLElement;
  add(spec: RowSpec): Row;
  active(): Row;
  focus(on: boolean): void;                   // false : le focus est ailleurs (barre du haut)
  key(k: Key): boolean;                       // false : Haut sur la première rangée
  setHidden(row: Row, hidden: boolean): void;
  prune(row: Row): void;                      // libère les vignettes loin du focus, ou d'un élément parti
  refresh(): void;
  hold(): void;                               // recouvert ou quitté : toutes les images sont libérées
  wake(): void;
}

export interface RowsArg {
  doc: Document;
  tiles: TileLoader;
  config: () => ArtFramesConfig | null;
  cls: string;
  pitch: number;                              // pas des rangées
}

var GAP = 40;
var KEEP = 12;         // vignettes gardées de part et d'autre du focus ; au-delà, l'adresse blob: est libérée

export function createRows(arg: RowsArg): Rows {
  var doc = arg.doc, rows: Row[] = [], at: Row, on = true;
  function div(cls: string, parent: HTMLElement, text?: string): HTMLElement {
    var d = doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    parent.appendChild(d);
    return d;
  }
  var view = doc.createElement('div');
  view.className = 'af-view ' + arg.cls;
  var layer = div('af-rows', view);

  function shown(): Row[] { return rows.filter(function (r) { return !r.hidden; }); }

  function prune(row: Row): void { row.thumbs.keep(row.list.focus.index - KEEP, row.list.focus.index + KEEP); }

  function paint(): void {
    var vis = shown();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], here = on && r === at;
      r.wrap.style.display = r.hidden ? 'none' : '';
      if (!r.hidden) r.wrap.style.transform = 'translate3d(0,' + vis.indexOf(r) * arg.pitch + 'px,0)';
      r.box.className = here ? 'af-box on' : 'af-box';
      r.list.setActive(here);
    }
    layer.style.transform = 'translate3d(0,' + -Math.max(0, vis.indexOf(at) - 1) * arg.pitch + 'px,0)';
  }

  return {
    el: view,
    add: function (spec) {
      var wrap = div('af-row ' + spec.cls, layer), t = div('af-t', wrap, spec.title), note = doc.createElement('span');
      note.className = 'af-n';
      t.appendChild(note);
      var box = div('af-box', wrap), empty = div('af-empty', wrap, 'Chargement…');
      var row: Row = {
        wrap: wrap, box: box, note: note, empty: empty, hidden: false,
        thumbs: createThumbs({ tiles: arg.tiles, config: arg.config, url: spec.url, loaded: function () { row.list.refresh(); } }),
        list: createRow({
          container: box, doc: doc, count: 0, itemW: spec.w, itemH: spec.h, gap: GAP, viewportW: 1800, viewportH: spec.h,
          render: function (i) {
            var info = spec.render(i);
            if (info) info.image = row.thumbs.get(i);
            return info;
          },
          onSelect: spec.onSelect
        }),
        key: function (k) { row.list.handleKey(k); prune(row); }
      };
      rows.push(row);
      if (!at) at = row;
      paint();
      return row;
    },
    active: function () { return at; },
    focus: function (f) { on = f; paint(); },
    key: function (k) {
      if (k === 'up' || k === 'down') {
        var vis = shown(), next = vis.indexOf(at) + (k === 'up' ? -1 : 1);
        if (next < 0) return false;
        if (next < vis.length) { at = vis[next]; paint(); }
        return true;
      }
      if (k === 'left' || k === 'right' || k === 'enter') at.key(k);
      return true;
    },
    // Cachée sous le focus, il passe à la rangée du dessus, sinon à celle du dessous.
    setHidden: function (row, hidden) {
      if (row.hidden === hidden) return;
      if (hidden && at === row) { var vis = shown(), i = vis.indexOf(row); at = vis[i - 1] || vis[i + 1] || row; }
      row.hidden = hidden;
      paint();
    },
    prune: prune,
    refresh: function () { for (var i = 0; i < rows.length; i++) rows[i].list.refresh(); },
    hold: function () { for (var i = 0; i < rows.length; i++) { rows[i].list.release(); rows[i].thumbs.hold(); } },
    wake: function () { for (var i = 0; i < rows.length; i++) { rows[i].thumbs.resume(); rows[i].list.refresh(); rows[i].list.restore(); } }
  };
}
