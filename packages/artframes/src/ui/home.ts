import { Panel } from '../../../tv-core/src/router/router';
import { Lazy } from '../../../tv-core/src/router/lazy';
import { Key } from '../../../tv-core/src/keys';
import { createGrid } from '../../../tv-core/src/virtual/list';
import { Abortable, ArtFramesConfig, Artwork, ArtworkKind, Http, Layout, Playlist, TvState } from '../api/types';
import { getState, listArtworks, listLayouts, listPlaylists, resume, show } from '../api/client';
import { TileLoader } from '../api/tile';
import { ARTWORK_CSS, createArtworkPanel } from './artwork';
import { ExplorerModule, ExplorerTab } from './explorer';
import { createGridPanel, GRID_CSS } from './grid';
import { createPlaylistPanel, playlistNote } from './playlist';
import { createTracker, errorText, REAL_TIMERS, Timers } from './job';
import { createRows, Row } from './rows';
import { countText, createWorks, Works } from './works';

// Écran Art Frames. En haut : deux onglets, « Chez moi » (maquette 1-chez-moi.png) et « Explorer » (explorer.ts, dans son propre
// chunk, chargé quand on l'ouvre), ce que la Frame montre ou la radio en cours, et la pastille « Revenir à l'automatique » (POST
// /resume). « Chez moi » : quatre rangées virtualisées (rows.ts), Ma sélection, Playlists, Découvertes (cachée si vide), Écrans.
// OK sur une œuvre ouvre sa fiche, sur une playlist la grille de ses œuvres, sans rien envoyer ; OK sur un écran l'affiche
// aussitôt (POST /show puis suivi de la tâche, job.ts). Garder et Ne plus montrer (fiche) déplacent l'œuvre ici, sans relire
// les listes. Retour n'est pas consommé : le routeur dépile, rien n'est envoyé. Aucune minuterie hors du suivi d'une tâche.

export interface ArtFramesArg {
  http: Http;
  tiles: TileLoader;                        // vignettes (XHR blob sur la TV)
  config: () => ArtFramesConfig | null;     // relue à chaque requête (les Réglages peuvent l'avoir changée)
  artMode: boolean;                         // true : AF4 présent, la TV passe en mode Art pour montrer le choix
  tv?: string;                              // TV d'Art Frames (« main » par défaut)
  doc?: Document;
  timers?: Timers;
  nav: { push(p: Panel): void; pop(): void };   // routeur : la fiche s'empile sur cet écran
  explorer: Lazy<ExplorerModule>;           // chunk de l'onglet Explorer
}

// Écrans de la V1, dans cet ordre, avec leur nom français (l'API rend le nom anglais du site).
var SCREENS: { [id: string]: string } = { morning: 'Matin', weather: 'Météo', news: 'Actualités', photos: 'Photos' };
var SCREEN_ORDER = ['morning', 'weather', 'news', 'photos'];

var AHEAD = 6;         // œuvres restantes avant la fin de la rangée : la page suivante est demandée

// Heure locale « 17:17 » d'un horodatage ISO 8601 d'Art Frames (« 2026-12-05T16:17:12.603951+00:00 », microsecondes
// comprises : analysé à la main plutôt que par Date.parse, dont le moteur de 2019 n'est pas garanti sur ce format).
export function clock(iso: string | null): string {
  var m = iso ? /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?(?:\.\d+)?(Z|([+-])(\d\d):?(\d\d))$/.exec(iso) : null;
  if (!m) return '';
  var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  if (m[7] !== 'Z') t -= (m[8] === '-' ? -1 : 1) * (+m[9] * 60 + +m[10]) * 60000;
  var d = new Date(t), h = d.getHours(), mn = d.getMinutes();
  return (h < 10 ? '0' : '') + h + ':' + (mn < 10 ? '0' : '') + mn;
}

// Ce que la Frame montre (ou montrera en mode Art), pourquoi et jusqu'à quand, d'après Art Frames.
export function describeState(s: TvState): { now: string; mode: string } {
  var a = s.artwork, p = s.pause, held = p !== null && p.reason === 'hold';
  var now = s.radio ? s.radio.name || 'Plus comme celle-ci'
    : s.screen && s.screen.id !== 'artwork' ? 'Écran ' + (SCREENS[s.screen.id] || s.screen.name)
    : a ? (a.title || 'Sans titre') + (a.artist ? ' — ' + a.artist : '') : 'Rien d’affiché pour l’instant';
  var mode = s.power === 'standby' ? 'La Frame est en veille'
    : s.artMode === true ? 'Sur la Frame'
    : s.artMode === false ? 'En mode TV : visible en mode Art'
    : 'État de la Frame inconnu';
  var until = s.radio ? s.radio.until : held ? p!.until : null;
  if (!s.radio && held) mode += s.playlist ? ' · playlist « ' + s.playlist.name + ' »' : ' · choisi à la main';
  if (s.radio || held) mode += (s.radio ? ' · ' : ' ') + (clock(until) ? 'jusqu’à ' + clock(until) : s.radio ? 'jusqu’à « Revenir à l’automatique »' : '');
  return { now: now, mode: mode.replace(/ $/, '') };
}

var ART_W = 480, ART_H = 270, SCR_W = 360, SCR_H = 160;
var ROW_H = 370;       // pas des rangées de vignettes (maquette)

export var CSS = ARTWORK_CSS +
  '.af{position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden;background:#15120f;color:#f4eee4;font-family:Outfit,sans-serif;font-weight:300}' +
  '.af-head{position:absolute;right:505px;top:44px;width:640px;text-align:right}' +
  '.af-now{font-size:30px;font-weight:500;line-height:38px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.af-mode{margin-top:1px;font-size:24px;line-height:32px;color:#a89f92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.af-tabs{position:absolute;left:120px;top:48px;height:64px;display:flex;font-size:28px;font-weight:500;line-height:64px;white-space:nowrap}' +
  '.af-tab{flex:none;margin-right:20px;padding:0 32px;border-radius:32px;background:#2a241e;color:#d8cfc2}' +
  '.af-tab.focus{background:#f4eee4;color:#15120f}' +
  '.af-tab.on{background:#d6b679;color:#15120f}' +
  '.af-tab.on.focus{box-shadow:0 0 0 6px #f4eee4}' +
  '.af-pill{position:absolute;right:120px;top:48px;width:357px;height:64px;border-radius:32px;font-size:28px;font-weight:500;line-height:64px;text-align:center;white-space:nowrap;background:#2a241e;color:#d8cfc2}' +
  '.af-pill.focus{background:#f4eee4;color:#15120f}' +
  '.af-msg{position:absolute;left:120px;top:118px;width:1680px;height:32px;font-size:26px;font-weight:500;line-height:32px;color:#d6b679;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  // Rangées : une couche qui défile (transform) sous l'en-tête, coupée par .af-view.
  '.af-view{position:absolute;left:0;top:150px;width:1920px;height:930px;overflow:hidden}' +
  '.af-rows{position:absolute;left:0;top:0;width:1920px;transition:transform .2s ease-out}' +
  '.af-row{position:absolute;left:0;top:0;width:1920px;height:372px;overflow:hidden}' +
  '.af-t{margin:18px 0 0 120px;height:48px;font-size:38px;font-weight:500;line-height:48px;white-space:nowrap}' +
  '.af-n{margin-left:18px;font-size:30px;font-weight:300;color:#a89f92}' +
  '.af-box{position:absolute;left:120px;top:95px}' +
  '.af-empty{position:absolute;left:120px;top:100px;font-size:28px;color:#a89f92}' +
  '.af .vtile{border-radius:12px;background:#2a241e}' +
  '.af .vimg{position:absolute;left:0;top:0;width:480px;height:270px;border-radius:12px}' +
  '.af .vimg:not([src]){visibility:hidden}' +
  // Titre et deuxième ligne sur un dégradé fixe (image de fond, aucun filtre ; top:auto annule le top des affiches Plex d'app.css).
  '.af-pics .vlabel{position:absolute;left:0;top:auto;bottom:0;width:440px;height:36px;line-height:36px;padding:70px 20px 40px;border-radius:0 0 12px 12px;font-size:28px;font-weight:500;color:#f4eee4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.75))}' +
  '.af-pics .vsub{position:absolute;left:20px;bottom:12px;width:440px;font-size:24px;line-height:32px;color:#d8cfc2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.af-scr .vlabel{position:absolute;left:0;top:0;width:360px;line-height:160px;text-align:center;font-size:36px;font-weight:500}' +
  '.af-box.on .vtile.focus{box-shadow:0 0 0 6px #f4eee4;z-index:1}' +
  '.af .vbadge{position:absolute;left:14px;top:14px;height:36px;padding:0 16px;border-radius:18px;font-size:22px;font-weight:500;line-height:36px;background:#d6b679;color:#15120f}' +
  GRID_CSS;

export function createArtFramesPanel(arg: ArtFramesArg): Panel {
  var doc = arg.doc || document, timers = arg.timers || REAL_TIMERS, tv = arg.tv || 'main';
  function div(cls: string, text?: string): HTMLElement {
    var d = doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    return d;
  }
  var root = div('af'), msg = div('af-msg'), head = div('af-head');
  var nowEl = div('af-now', 'Chargement…'), modeEl = div('af-mode');
  head.appendChild(nowEl);
  head.appendChild(modeEl);
  var pill = div('af-pill', 'Revenir à l’automatique');
  var tabBox = div('af-tabs'), tabEls = [div('af-tab', 'Chez moi'), div('af-tab', 'Explorer')];
  tabBox.appendChild(tabEls[0]);
  tabBox.appendChild(tabEls[1]);
  var home = createRows({ doc: doc, tiles: arg.tiles, config: arg.config, cls: 'af-home', pitch: ROW_H });
  root.appendChild(tabBox);
  root.appendChild(msg);
  root.appendChild(head);
  root.appendChild(pill);
  root.appendChild(home.el);

  var state: TvState | null = null;
  var mine = loadWorks('selection'), found = loadWorks('discovery');
  var playlists: Playlist[] = [], screens: Layout[] = [];
  var settled: { [id: string]: boolean } = {};   // gardées ou écartées ici : une page demandée avant ne les ramène pas en Découvertes
  var kept: Artwork[] = [];                       // gardées pendant que la fiche est ouverte : déplacées à son retour
  var reqs: { [k: string]: Abortable | null } = {};
  var explorer: ExplorerTab | null = null, tab = 0;   // onglet montré : 0 « Chez moi », 1 « Explorer »
  var bar = -1;                                        // focus en haut : 0 et 1 les onglets, 2 la pastille ; -1 : les rangées
  var held = false, gone = false;

  function say(t: string): void { msg.textContent = t; }

  var tracker = createTracker({
    http: arg.http, config: arg.config, timers: timers, artMode: arg.artMode, onSettled: function () { loadState(); }
  });
  tracker.listen(say);

  function loadWorks(kind: ArtworkKind): Works {
    var w: Works = createWorks({
      load: function (cursor, cb) { return listArtworks(arg.http, arg.config(), kind, cursor, cb); },
      ahead: AHEAD,
      skip: function (a) { return kind === 'discovery' && !!settled[a.id]; },
      changed: function () { paintWorks(w); },
      failed: function (err) {
        var row = w === mine ? mineRow : foundRow;
        row.empty.textContent = errorText(err);
        home.setHidden(row, false);
      }
    });
    return w;
  }

  // --- Rangées
  function worksRow(title: string, cls: string, w: Works): Row {
    var row = home.add({ title: title, cls: 'af-pics ' + cls, w: ART_W, h: ART_H, url: function (i) { return w.items[i] ? w.items[i].tileUrl : ''; }, render: function (i) {
      var a = w.items[i];
      return a ? { title: a.title || 'Sans titre', sub: a.artist, badge: a.id === shownArtwork() ? { text: 'Affichée', cls: 'on' } : null } : null;
    }, onSelect: function (i) { if (w.items[i]) openArtwork(title, w, i); } });
    var key = row.key;
    row.key = function (k) { key(k); w.near(row.list.focus.index); };
    return row;
  }

  function shownArtwork(): string { return state && state.artwork && (!state.screen || state.screen.id === 'artwork') ? state.artwork.id : ''; }
  function shownScreen(): string { return state && state.screen && state.screen.id !== 'artwork' ? state.screen.id : ''; }

  var mineRow = worksRow('Ma sélection', 'af-mine', mine);
  var listRow = home.add({ title: 'Playlists', cls: 'af-pics af-lists', w: ART_W, h: ART_H, url: function (i) { return playlists[i] ? playlists[i].tileUrl : ''; }, render: function (i) {
    var p = playlists[i];
    return p ? { title: p.name, sub: playlistNote(p), badge: state && state.playlist && state.playlist.id === p.id ? { text: 'En cours', cls: 'on' } : null } : null;
  }, onSelect: function (i) {
    if (playlists[i]) arg.nav.push(createPlaylistPanel({
      http: arg.http, tiles: arg.tiles, config: arg.config, artMode: arg.artMode, tv: tv, doc: doc, timers: timers, tracker: tracker, nav: arg.nav,
      playlist: playlists[i], kept: keptWork, hidden: hiddenWork
    }));
  } });
  var foundRow = worksRow('Découvertes', 'af-found', found);
  foundRow.note.textContent = 'À garder ou à écarter';
  home.setHidden(foundRow, true);
  var scrRow = home.add({ title: 'Écrans', cls: 'af-scr', w: SCR_W, h: SCR_H, url: function () { return ''; }, render: function (i) {
    var l = screens[i];
    return l ? { title: SCREENS[l.id] || l.name, badge: l.id === shownScreen() ? { text: 'Affiché', cls: 'on' } : null } : null;
  }, onSelect: function (i) { if (screens[i]) showScreen(screens[i].id, 'écran ' + (SCREENS[screens[i].id] || screens[i].name)); } });

  // --- Onglets et barre du haut
  function shown() { return tab && explorer ? explorer.rows : home; }

  function paint(): void {
    for (var i = 0; i < 2; i++) tabEls[i].className = 'af-tab' + (i === tab ? ' on' : '') + (i === bar ? ' focus' : '');
    pill.className = bar === 2 ? 'af-pill focus' : 'af-pill';
    shown().focus(bar < 0);
  }

  // L'onglet quitté libère ses images ; ses rangées et leur focus restent.
  function openTab(i: number): void {
    if (i === 1 && !explorer) { loadExplorer(); return; }
    if (i !== tab) {
      shown().hold();
      shown().el.style.display = 'none';
      tab = i;
      shown().el.style.display = '';
      shown().wake();
    }
    bar = -1;
    paint();
    if (i === 1) explorer!.open();
  }

  function loadExplorer(): void {
    arg.explorer.get(function (m) {
      if (gone || held || explorer) return;
      explorer = m.createExplorer({
        http: arg.http, tiles: arg.tiles, config: arg.config, artMode: arg.artMode, tv: tv, doc: doc, timers: timers, tracker: tracker, nav: arg.nav,
        kept: keptWork, hidden: hiddenWork,
        kit: { rows: createRows, grid: createGridPanel, list: createGrid }
      });
      root.appendChild(explorer.rows.el);
      openTab(1);
    }, function () { if (!gone) say('Explorer : chargement impossible'); });
  }

  // --- Lectures
  function loadState(): void {
    if (reqs.state) reqs.state.abort();
    reqs.state = getState(arg.http, arg.config(), tv, function (err, s) {
      reqs.state = null;
      if (err || !s) { nowEl.textContent = errorText(err!); modeEl.textContent = ''; return; }
      state = s;
      var d = describeState(s);
      nowEl.textContent = d.now;
      modeEl.textContent = d.mode;
      home.refresh();
    });
  }

  function paintWorks(w: Works): void {
    var row = w === mine ? mineRow : foundRow, n = w.items.length;
    row.list.setCount(n);
    home.prune(row);
    if (w === found) { row.empty.textContent = ''; home.setHidden(row, !n); return; }
    row.empty.textContent = n ? '' : 'Aucune œuvre dans « Ma sélection »';
    row.note.textContent = countText(w);
  }

  function loadPlaylists(): void {
    reqs.playlists = listPlaylists(arg.http, arg.config(), function (err, ps) {
      reqs.playlists = null;
      if (err || !ps) { listRow.empty.textContent = errorText(err!); return; }
      playlists = ps;
      listRow.empty.textContent = ps.length ? '' : 'Aucune playlist';
      listRow.list.setCount(ps.length);
    });
  }

  function loadScreens(): void {
    reqs.screens = listLayouts(arg.http, arg.config(), function (err, ls) {
      reqs.screens = null;
      if (err || !ls) { scrRow.empty.textContent = errorText(err!); return; }
      screens = [];
      for (var k = 0; k < SCREEN_ORDER.length; k++) {
        for (var i = 0; i < ls.length; i++) if (ls[i].id === SCREEN_ORDER[k] && ls[i].ready) screens.push(ls[i]);
      }
      scrRow.empty.textContent = screens.length ? '' : 'Aucun écran prêt (Matin, Météo, Actualités, Photos)';
      scrRow.list.setCount(screens.length);
    });
  }

  // --- Fiche d'une œuvre. La rangée garde son focus : Retour la rend au même endroit.
  function openArtwork(title: string, w: Works, i: number): void {
    arg.nav.push(createArtworkPanel({
      http: arg.http, tiles: arg.tiles, config: arg.config, artMode: arg.artMode, tv: tv, doc: doc, timers: timers, tracker: tracker,
      index: i,
      close: arg.nav.pop,
      source: {
        title: title,
        count: function () { return w.items.length; },
        get: function (k) { return w.items[k] || null; },
        near: w.near,
        kept: keptWork,
        hidden: hiddenWork
      }
    }));
  }

  // La liste ne bouge pas sous la fiche ouverte (Gauche et Droite) : l'œuvre change de rangée au retour.
  function keptWork(a: Artwork): void { settled[a.id] = true; kept.push(a); if (!held) moveKept(); }
  function hiddenWork(id: string): void { settled[id] = true; remove(mine, id); remove(found, id); }

  function remove(w: Works, id: string): void {
    var list = (w === mine ? mineRow : foundRow).list, f = list.focus.index, i = w.remove(id);
    if (i < 0) return;
    if (i < f) list.setFocus(f - 1);
    w.near(list.focus.index);
  }

  // Gardées : retirées des Découvertes, en tête de Ma sélection (la plus récente d'abord), dont le focus reste sur la même œuvre.
  function moveKept(): void {
    var ks = kept, list = mineRow.list;
    kept = [];
    for (var i = 0; i < ks.length; i++) {
      remove(found, ks[i].id);
      if (mine.indexOf(ks[i].id) >= 0) continue;
      var f = mine.items.length ? list.focus.index + 1 : 0;
      mine.prepend(ks[i]);
      if (f > 1) list.setFocus(f);   // rangée au début : la nouvelle venue se voit
    }
  }

  // --- Demandes
  function showScreen(layout: string, what: string): void {
    tracker.run('Envoi : ' + what + '…', function (done) {
      return show(arg.http, arg.config(), { tv: tv, layout: layout, artMode: arg.artMode }, function (err, job) { done(err, job, { what: what }); });
    });
  }

  function resumeProgram(): void {
    tracker.run('Retour à l’automatique…', function (done) {
      return resume(arg.http, arg.config(), tv, function (err) {
        done(err, null, undefined, 'Retour à l’automatique : la Frame change au prochain passage');
      });
    });
  }

  paint();
  loadState();
  mine.more();
  loadPlaylists();
  found.more();
  loadScreens();

  return {
    el: root,
    onKey: function (k: Key): boolean {
      if (k === 'back') return false;   // Retour : le routeur dépile, rien n'est envoyé
      if (bar < 0) {
        if (!shown().key(k)) { bar = tab; paint(); }   // Haut sur la première rangée : l'onglet ouvert
        return true;
      }
      if (k === 'left' && bar > 0) { bar--; paint(); }
      else if (k === 'right' && bar < 2) { bar++; paint(); }
      else if (k === 'down') { bar = -1; paint(); }
      else if (k === 'enter') { if (bar === 2) resumeProgram(); else openTab(bar); }
      return true;
    },
    suspend: function () { held = true; shown().hold(); },
    resume: function () {
      held = false;
      tracker.listen(say);
      say(tracker.text());
      moveKept();
      shown().wake();
    },
    // Retour : requêtes de lecture et suivi abandonnés ; une demande déjà envoyée suit son cours côté Art Frames.
    destroy: function () {
      gone = true;
      tracker.destroy();
      mine.abort();
      found.abort();
      for (var k in reqs) if (reqs[k]) reqs[k]!.abort();
      home.hold();
      if (explorer) explorer.destroy();
    }
  };
}
