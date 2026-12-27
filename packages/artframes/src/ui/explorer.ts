import { Panel } from '../../../tv-core/src/router/router';
import { Key } from '../../../tv-core/src/keys';
import { createGrid } from '../../../tv-core/src/virtual/list';
import { Abortable, ArtFramesConfig, ArtFramesError, Artwork, FilterLists, FilterName, Filters, FilterValue, Http } from '../api/types';
import { getExplorer, getExplorerFilters, listExplorerWorks } from '../api/client';
import { TileLoader } from '../api/tile';
import { createFilterMenu, FilterMenu, FILTER_CSS } from './filter';
import { createGridPanel, GridButton, GridPanel } from './grid';
import { errorText, Timers, Tracker } from './job';
import { createRows, Row, Rows } from './rows';
import { worksText } from './works';

// Onglet Explorer (maquette 2-explorer.png) : quatre rangées, Thèmes, Genres, Musées, Époques. OK ouvre la grille des œuvres déjà
// filtrée ; au-dessus d'elle, un bouton par autre filtre (4-grille.png), dont OK ouvre la liste des valeurs (filter.ts). Les
// filtres se cumulent. Vit dans son propre chunk, explorer.js, injecté à la première ouverture de l'onglet ; les rangées, la
// grille et la liste virtualisée lui sont prêtées par artframes.js (kit), pour ne pas les embarquer deux fois.

export interface ExplorerArg {
  http: Http;
  tiles: TileLoader;
  config: () => ArtFramesConfig | null;
  artMode: boolean;
  tv: string;
  doc: Document;
  timers: Timers;
  tracker: Tracker;            // celui de l'écran Art Frames
  nav: { push(p: Panel): void; pop(): void };
  kept: (a: Artwork) => void;
  hidden: (id: string) => void;
  kit: { rows: typeof createRows; grid: typeof createGridPanel; list: typeof createGrid };
}

export interface ExplorerTab {
  rows: Rows;
  open(): void;                // l'onglet est montré : lit les rangées si elles ne sont pas là (première fois, ou échec)
  destroy(): void;
}

export interface ExplorerModule { createExplorer(arg: ExplorerArg): ExplorerTab; }

var W = 400, H = 225;

export var EXPLORER_CSS = FILTER_CSS +
  '.af-exp .af-row{height:320px}' +
  '.af-exp .af-t{margin-top:8px}' +
  '.af-exp .af-box{top:85px}' +
  '.af-exp .vimg{width:400px;height:225px;object-fit:cover}' +
  '.af-exp .vlabel{width:360px}' +
  '.af-exp .vsub{width:360px}';

interface Choice { name: FilterName; row: string; label: string; all: string; }
// Ordre des rangées, puis ordre des boutons au-dessus de la grille.
var ROWS: Choice[] = [
  { name: 'theme', row: 'Thèmes', label: 'Thème', all: 'Tous' },
  { name: 'genre', row: 'Genres', label: 'Genre', all: 'Tous' },
  { name: 'museum', row: 'Musées', label: 'Musée', all: 'Tous' },
  { name: 'epoch', row: 'Époques', label: 'Époque', all: 'Toutes' }
];
var BUTTONS = [ROWS[3], ROWS[1], ROWS[2], ROWS[0]];

function explain(err: ArtFramesError): string {
  return err.code === 'not-found' ? 'Cet Art Frames n’a pas encore Explorer : il faut le mettre à jour' : errorText(err);
}

export function createExplorer(arg: ExplorerArg): ExplorerTab {
  var req: Abortable | null = null, loaded = false;
  var values: { [name: string]: FilterValue[] } = {}, rowOf: { [name: string]: Row } = {};
  var rows = arg.kit.rows({ doc: arg.doc, tiles: arg.tiles, config: arg.config, cls: 'af-exp', pitch: 320 });

  function addRow(c: Choice): void {
    values[c.name] = [];
    rowOf[c.name] = rows.add({
      title: c.row, cls: 'af-pics af-' + c.name, w: W, h: H,
      url: function (i) { var v = values[c.name][i]; return v ? v.tileUrl : ''; },
      render: function (i) { var v = values[c.name][i]; return v ? { title: v.name, sub: worksText(v.count) } : null; },
      onSelect: function (i) { var v = values[c.name][i]; if (v) arg.nav.push(createWorksPanel(arg, c, v)); }
    });
  }
  for (var n = 0; n < ROWS.length; n++) addRow(ROWS[n]);

  // Rien à montrer : une seule rangée, qui dit pourquoi.
  function only(text: string): void {
    for (var i = 0; i < ROWS.length; i++) rows.setHidden(rowOf[ROWS[i].name], i > 0);
    rowOf[ROWS[0].name].empty.textContent = text;
  }

  function load(): void {
    if (loaded || req) return;
    var back = false;
    var r = getExplorer(arg.http, arg.config(), function (err, v) {
      back = true;
      req = null;
      if (err || !v) { only(explain(err!)); return; }
      var some = false;
      for (var i = 0; i < ROWS.length; i++) {
        var c = ROWS[i], row = rowOf[c.name], n = v[c.name].length;
        values[c.name] = v[c.name];
        some = some || n > 0;
        row.empty.textContent = '';
        row.note.textContent = n ? String(n) : '';
        rows.setHidden(row, !n);
        row.list.setCount(n);
      }
      loaded = some;           // catalogue pas encore rempli : relu à la prochaine ouverture de l'onglet
      if (!some) only('Explorer n’a encore aucune œuvre à proposer');
    });
    if (!back) req = r;
  }

  return {
    rows: rows,
    open: load,
    destroy: function () { if (req) req.abort(); rows.hold(); }
  };
}

// Grille des œuvres d'un thème, d'un genre, d'un musée ou d'une époque, avec ses autres filtres.
function createWorksPanel(arg: ExplorerArg, from: Choice, value: FilterValue): Panel {
  var filters: Filters = {}, names: { [name: string]: string } = {}, menu: FilterMenu | null = null, req: Abortable | null = null;
  var lists: FilterLists | null = null;      // ce que les filtres en cours laissent choisir : relu quand ils changent
  filters[from.name] = value.key;

  function buttons(): GridButton[] {
    return BUTTONS.filter(function (c) { return c !== from; }).map(function (c) {
      return { label: c.label + ' : ' + (filters[c.name] ? names[c.name] : c.all), on: !!filters[c.name], run: function () { openMenu(c); } };
    });
  }

  var grid: GridPanel = arg.kit.grid({
    http: arg.http, tiles: arg.tiles, config: arg.config, artMode: arg.artMode, tv: arg.tv, doc: arg.doc, timers: arg.timers,
    tracker: arg.tracker, nav: arg.nav,
    title: value.name,
    empty: 'Aucune œuvre',
    buttons: buttons(),
    startOnWorks: true,
    load: function (cursor, cb) { return listExplorerWorks(arg.http, arg.config(), filters, cursor, cb); },
    kept: arg.kept,
    hidden: arg.hidden
  });

  function closeMenu(): void {
    if (req) { req.abort(); req = null; }
    if (menu) { grid.el.removeChild(menu.el); menu = null; }
  }

  function openMenu(c: Choice): void {
    var m = menu = createFilterMenu({
      doc: arg.doc, list: arg.kit.list, title: c.label, all: c.all, current: filters[c.name] || '',
      choose: function (key) {
        closeMenu();
        if (key === (filters[c.name] || '')) return;
        var vs = lists![c.name].values;
        for (var i = 0; i < vs.length; i++) if (vs[i].key === key) names[c.name] = vs[i].name;
        if (key) filters[c.name] = key; else delete filters[c.name];
        lists = null;
        grid.setButtons(buttons());
        grid.reload();
      }
    });
    grid.el.appendChild(m.el);
    if (lists) { m.fill(lists[c.name].total, lists[c.name].values); return; }
    var back = false;
    var r = getExplorerFilters(arg.http, arg.config(), filters, function (err, ls) {
      back = true;
      req = null;
      if (err || !ls) { m.fail(explain(err!)); return; }
      lists = ls;
      m.fill(ls[c.name].total, ls[c.name].values);
    });
    if (!back) req = r;
  }

  return {
    el: grid.el,
    onKey: function (k: Key): boolean {
      if (!menu) return grid.onKey!(k);
      if (k === 'back') closeMenu(); else menu.key(k);
      return true;
    },
    suspend: grid.suspend,
    resume: grid.resume,
    destroy: function () { closeMenu(); grid.destroy!(); }
  };
}
