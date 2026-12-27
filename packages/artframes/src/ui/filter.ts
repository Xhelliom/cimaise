import { Key } from '../../../tv-core/src/keys';
import { createGrid } from '../../../tv-core/src/virtual/list';
import { FilterValue } from '../api/types';
import { countOf } from './works';

// Liste des valeurs d'un filtre, posée à droite sur la grille assombrie (maquette 3-filtre.png). « Toutes » ou « Tous » d'abord,
// puis chaque valeur avec son nombre d'œuvres. OK choisit ; Retour ferme sans rien changer (explorer.ts).

export interface FilterArg {
  doc: Document;
  list: typeof createGrid;       // prêté par le chunk artframes.js : pas de deuxième copie dans explorer.js
  title: string;
  all: string;                   // « Toutes » ou « Tous »
  current: string;               // key choisie, ou vide
  choose: (key: string) => void;
}

export interface FilterMenu {
  el: HTMLElement;
  fill(total: number, values: FilterValue[]): void;
  fail(text: string): void;
  key(k: Key): void;
}

var W = 632, H = 88, GAP = 8, TOP = 151;

export var FILTER_CSS =
  '.afm{position:absolute;left:0;top:0;width:1920px;height:1080px;background:rgba(0,0,0,.6);z-index:2}' +
  '.afm-panel{position:absolute;right:0;top:0;width:720px;height:1080px;background:#211c18;overflow:hidden}' +
  '.afm-title{position:absolute;left:72px;top:64px;font-size:44px;font-weight:500;line-height:56px}' +
  '.afm-msg{position:absolute;left:72px;top:176px;width:576px;font-size:28px;line-height:36px;color:#a89f92}' +
  '.afm-view{position:absolute;left:44px;top:' + TOP + 'px;width:' + W + 'px;height:' + (1080 - TOP) + 'px;overflow:hidden}' +
  '.afm .vtile{display:flex;flex-direction:column;justify-content:center;border-radius:14px;background:none}' +
  '.afm .vtile:before{display:none}' +
  '.afm .vimg{display:none}' +
  '.afm .vlabel,.afm .vtile.focus .vlabel{position:static;width:420px;height:36px;margin-left:28px;font-size:30px;font-weight:500;line-height:36px;color:#f4eee4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.afm .vsub{width:420px;margin-left:28px;font-size:24px;line-height:34px;color:#a89f92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.afm .vbadge{position:absolute;left:auto;right:28px;top:26px;height:36px;padding:0;background:none;font-size:28px;font-weight:300;line-height:36px;color:#a89f92}' +
  '.afm .vtile.sel .vlabel{color:#d6b679}' +
  '.afm .vtile.focus{background:#f4eee4}' +
  '.afm .vtile.focus .vlabel{color:#15120f}' +
  '.afm .vtile.focus .vsub,.afm .vtile.focus .vbadge{color:#5c544a}';

export function createFilterMenu(arg: FilterArg): FilterMenu {
  function div(cls: string, parent: HTMLElement | null, text?: string): HTMLElement {
    var d = arg.doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    if (parent) parent.appendChild(d);
    return d;
  }
  var root = div('afm', null), panel = div('afm-panel', root);
  div('afm-title', panel, arg.title);
  var msg = div('afm-msg', panel, 'Chargement…');
  var lines: FilterValue[] = [];
  var list = arg.list({
    container: div('afm-view', panel), doc: arg.doc, count: 0, cols: 1, itemW: W, itemH: H, gap: GAP, viewportW: W, viewportH: 1080 - TOP,
    render: function (i) {
      var v = lines[i];
      return v ? { title: v.name, sub: v.style, selected: v.key === arg.current, badge: { text: countOf(v.count), cls: 'n' } } : null;
    },
    onSelect: function (i) { arg.choose(lines[i].key); }
  });

  return {
    el: root,
    fill: function (total, values) {
      lines = [{ key: '', name: arg.all, style: '', count: total, tileUrl: '' }].concat(values);
      msg.textContent = '';
      list.setCount(lines.length);
      for (var i = 0; i < lines.length; i++) if (lines[i].key === arg.current) list.setFocus(i);
    },
    fail: function (text) { msg.textContent = text; },
    key: function (k) { list.handleKey(k); }
  };
}
