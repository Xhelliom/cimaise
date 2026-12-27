import { Panel } from '../../../tv-core/src/router/router';
import { Key } from '../../../tv-core/src/keys';
import { createRow, TileInfo, VirtualList } from '../../../tv-core/src/virtual/list';
import { Abortable, ArtFramesConfig, Artwork, ArtworkKind, Http, Layout, Playlist, TvState } from '../api/types';
import { getState, listArtworks, listLayouts, listPlaylists, resume, show } from '../api/client';
import { revokeTile, TileLoader } from '../api/tile';
import { ARTWORK_CSS, createArtworkPanel } from './artwork';
import { createPlaylistPanel, playlistNote } from './playlist';
import { createTracker, errorText, REAL_TIMERS, Timers } from './job';

// Écran Art Frames, « Chez moi » (maquette 1-chez-moi.png). En tête : ce que la Frame montre, ou la radio en cours, et la pastille
// « Revenir à l'automatique » (POST /resume). Dessous, quatre rangées virtualisées qui défilent vers le bas : Ma sélection,
// Playlists, Découvertes (cachée si vide), Écrans. OK sur une œuvre ou une playlist ouvre sa fiche, sans rien envoyer ; OK sur
// un écran l'affiche aussitôt (POST /show puis suivi de la tâche, job.ts). Garder et Ne plus montrer (fiche) déplacent l'œuvre
// ici, sans relire les listes.
// Retour n'est pas consommé : le routeur dépile, rien n'est envoyé. Aucune minuterie hors du suivi d'une tâche.

export interface ArtFramesArg {
  http: Http;
  tiles: TileLoader;                        // vignettes (XHR blob sur la TV)
  config: () => ArtFramesConfig | null;     // relue à chaque requête (les Réglages peuvent l'avoir changée)
  artMode: boolean;                         // true : AF4 présent, la TV passe en mode Art pour montrer le choix
  tv?: string;                              // TV d'Art Frames (« main » par défaut)
  doc?: Document;
  timers?: Timers;
  nav: { push(p: Panel): void; pop(): void };   // routeur : la fiche s'empile sur cet écran
}

// Écrans de la V1, dans cet ordre, avec leur nom français (l'API rend le nom anglais du site).
var SCREENS: { [id: string]: string } = { morning: 'Matin', weather: 'Météo', news: 'Actualités', photos: 'Photos' };
var SCREEN_ORDER = ['morning', 'weather', 'news', 'photos'];

var AHEAD = 6;         // œuvres restantes avant la fin de la rangée : la page suivante est demandée
var KEEP = 12;         // vignettes gardées de part et d'autre du focus ; au-delà, l'adresse blob: est libérée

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

var ART_W = 480, ART_H = 270, SCR_W = 360, SCR_H = 160, GAP = 40;
var ROW_H = 370;       // pas des rangées de vignettes (maquette)

export var CSS = ARTWORK_CSS +
  '.af{position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden;background:#15120f;color:#f4eee4;font-family:Outfit,sans-serif;font-weight:300}' +
  '.af-head{position:absolute;right:505px;top:44px;width:640px;text-align:right}' +
  '.af-now{font-size:30px;font-weight:500;line-height:38px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.af-mode{margin-top:1px;font-size:24px;line-height:32px;color:#a89f92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.af-pill{position:absolute;right:120px;top:48px;width:357px;height:64px;border-radius:32px;font-size:28px;font-weight:500;line-height:64px;text-align:center;white-space:nowrap;background:#2a241e;color:#d8cfc2}' +
  '.af-pill.focus{background:#f4eee4;color:#15120f}' +
  '.af-msg{position:absolute;left:120px;top:44px;width:620px;max-height:72px;font-size:28px;font-weight:500;line-height:36px;color:#d6b679;overflow:hidden}' +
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
  '.af .vbadge{position:absolute;left:14px;top:14px;height:36px;padding:0 16px;border-radius:18px;font-size:22px;font-weight:500;line-height:36px;background:#d6b679;color:#15120f}';

// Rangée de l'écran. items est lu en direct ; url : la vignette d'un élément (vide : sans image).
interface Row {
  wrap: HTMLElement; box: HTMLElement; note: HTMLElement; empty: HTMLElement; list: VirtualList;
  hidden: boolean;
  thumbs: { [url: string]: string }; loading: { [url: string]: Abortable }; binding: boolean;
  url: (i: number) => string;
  key: (k: Key) => void;
}

// Liste d'œuvres paginée : Ma sélection ou Découvertes.
interface Works { kind: ArtworkKind; items: Artwork[]; cursor: string | null; done: boolean; }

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
  var view = div('af-view'), layer = div('af-rows');
  view.appendChild(layer);
  root.appendChild(msg);
  root.appendChild(head);
  root.appendChild(pill);
  root.appendChild(view);

  var state: TvState | null = null;
  var mine: Works = { kind: 'selection', items: [], cursor: null, done: false };
  var found: Works = { kind: 'discovery', items: [], cursor: null, done: false };
  var playlists: Playlist[] = [], screens: Layout[] = [];
  var settled: { [id: string]: boolean } = {};   // gardées ou écartées ici : une page demandée avant ne les ramène pas en Découvertes
  var kept: Artwork[] = [];                       // gardées pendant que la fiche est ouverte : déplacées à son retour
  var reqs: { [k: string]: Abortable | null } = {};
  var active: Row | null;    // null : pastille
  var gone = false, held = false;

  function say(t: string): void { msg.textContent = t; }

  var tracker = createTracker({
    http: arg.http, config: arg.config, timers: timers, artMode: arg.artMode, onSettled: function () { loadState(); }
  });
  tracker.listen(say);

  // --- Vignettes : lues à la première demande d'une tuile posée (visible ou marge), jamais au-delà.
  function thumb(row: Row, i: number): string | null {
    var url = row.url(i), cfg = arg.config();
    if (row.thumbs[url]) return row.thumbs[url];
    if (held || gone || !url || row.loading[url] || !cfg) return null;
    row.binding = true;
    row.loading[url] = arg.tiles(cfg, url, function (err, u) {
      delete row.loading[url];
      if (err || !u) return;   // vignette absente : le titre reste sur la carte vide
      if (gone || held) { revokeTile(u); return; }
      row.thumbs[url] = u;
      if (!row.binding) row.list.refresh();
    });
    row.binding = false;
    return row.thumbs[url] || null;
  }

  // Adresses blob: loin du focus, ou d'une œuvre partie, libérées (mémoire bornée quelle que soit la longueur de la rangée).
  function prune(row: Row): void {
    var f = row.list.focus.index, near: { [url: string]: boolean } = {};
    for (var i = Math.max(0, f - KEEP); i <= f + KEEP && i < row.list.count; i++) near[row.url(i)] = true;
    for (var u in row.thumbs) if (!near[u]) { revokeTile(row.thumbs[u]); delete row.thumbs[u]; }
  }

  function dropThumbs(row: Row): void {
    row.list.release();
    for (var k in row.loading) row.loading[k].abort();
    row.loading = {};
    for (var u in row.thumbs) revokeTile(row.thumbs[u]);
    row.thumbs = {};
  }

  // --- Rangées
  function addRow(title: string, cls: string, w: number, h: number, url: (i: number) => string,
    render: (i: number) => TileInfo | null, onSelect: (i: number) => void): Row {
    var wrap = div('af-row ' + cls), t = div('af-t', title), note = doc.createElement('span');
    note.className = 'af-n';
    t.appendChild(note);
    wrap.appendChild(t);
    var box = div('af-box'), empty = div('af-empty', 'Chargement…');
    wrap.appendChild(box);
    wrap.appendChild(empty);
    layer.appendChild(wrap);
    var row: Row = {
      wrap: wrap, box: box, note: note, empty: empty, hidden: false, thumbs: {}, loading: {}, binding: false, url: url,
      list: createRow({
        container: box, doc: doc, count: 0, itemW: w, itemH: h, gap: GAP, viewportW: 1800, viewportH: h,
        render: function (i) {
          var info = render(i);
          if (info) info.image = thumb(row, i);
          return info;
        },
        onSelect: onSelect
      }),
      key: function (k) { row.list.handleKey(k); prune(row); }
    };
    return row;
  }

  function worksRow(title: string, cls: string, w: Works): Row {
    var row = addRow(title, 'af-pics ' + cls, ART_W, ART_H, function (i) { return w.items[i] ? w.items[i].tileUrl : ''; }, function (i) {
      var a = w.items[i];
      return a ? { title: a.title || 'Sans titre', sub: a.artist, badge: a.id === shownArtwork() ? { text: 'Affichée', cls: 'on' } : null } : null;
    }, function (i) { if (w.items[i]) openArtwork(title, w, i); });
    var key = row.key;
    row.key = function (k) { key(k); near(w, row.list.focus.index); };
    return row;
  }

  function shownArtwork(): string { return state && state.artwork && (!state.screen || state.screen.id === 'artwork') ? state.artwork.id : ''; }
  function shownScreen(): string { return state && state.screen && state.screen.id !== 'artwork' ? state.screen.id : ''; }

  var mineRow = worksRow('Ma sélection', 'af-mine', mine);
  var listRow = addRow('Playlists', 'af-pics af-lists', ART_W, ART_H, function (i) { return playlists[i] ? playlists[i].tileUrl : ''; }, function (i) {
    var p = playlists[i];
    return p ? { title: p.name, sub: playlistNote(p), badge: state && state.playlist && state.playlist.id === p.id ? { text: 'En cours', cls: 'on' } : null } : null;
  }, function (i) {
    if (playlists[i]) arg.nav.push(createPlaylistPanel({
      http: arg.http, tiles: arg.tiles, config: arg.config, artMode: arg.artMode, tv: tv, doc: doc, tracker: tracker, playlist: playlists[i]
    }));
  });
  var foundRow = worksRow('Découvertes', 'af-found', found);
  foundRow.note.textContent = 'À garder ou à écarter';
  foundRow.hidden = true;
  var scrRow = addRow('Écrans', 'af-scr', SCR_W, SCR_H, function () { return ''; }, function (i) {
    var l = screens[i];
    return l ? { title: SCREENS[l.id] || l.name, badge: l.id === shownScreen() ? { text: 'Affiché', cls: 'on' } : null } : null;
  }, function (i) { if (screens[i]) showScreen(screens[i].id, 'écran ' + (SCREENS[screens[i].id] || screens[i].name)); });

  var rows = [mineRow, listRow, foundRow, scrRow];
  active = mineRow;

  function shownRows(): Row[] { return rows.filter(function (r) { return !r.hidden; }); }

  // Focus et défilement : la rangée active, et celle d'avant au-dessus d'elle.
  function paint(): void {
    var vis = shownRows(), at = active ? vis.indexOf(active) : 0;
    pill.className = active ? 'af-pill' : 'af-pill focus';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      r.wrap.style.display = r.hidden ? 'none' : '';
      if (!r.hidden) r.wrap.style.transform = 'translate3d(0,' + vis.indexOf(r) * ROW_H + 'px,0)';
      r.box.className = r === active ? 'af-box on' : 'af-box';
      r.list.setActive(r === active);
    }
    layer.style.transform = 'translate3d(0,' + -Math.max(0, at - 1) * ROW_H + 'px,0)';
  }

  // Cache ou montre une rangée ; cachée sous le focus, il passe à celle du dessus.
  function setHidden(row: Row, hidden: boolean): void {
    if (row.hidden === hidden) return;
    if (hidden && active === row) { var vis = shownRows(); active = vis[Math.max(0, vis.indexOf(row) - 1)]; }
    row.hidden = hidden;
    paint();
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
      for (var i = 0; i < rows.length; i++) rows[i].list.refresh();
    });
  }

  function paintWorks(w: Works): void {
    var row = w === mine ? mineRow : foundRow, n = w.items.length;
    row.list.setCount(n);
    prune(row);
    if (w === found) { row.empty.textContent = ''; setHidden(row, !n); return; }
    row.empty.textContent = n ? '' : 'Aucune œuvre dans « Ma sélection »';
    // L'API ne donne pas de total : le nombre est connu une fois la dernière page lue.
    row.note.textContent = w.done && n ? n + (n > 1 ? ' œuvres' : ' œuvre') : '';
  }

  function near(w: Works, i: number): void { if (i >= w.items.length - AHEAD) more(w); }

  function more(w: Works): void {
    if (reqs[w.kind] || w.done) return;
    var from = w.cursor;
    reqs[w.kind] = listArtworks(arg.http, arg.config(), w.kind, from, function (err, p) {
      reqs[w.kind] = null;
      if (gone) return;
      // L'œuvre du curseur est partie (gardée ou écartée) : reprise à la première page, les œuvres déjà là sont sautées.
      if (err && err.reason === 'bad-cursor' && from) { w.cursor = null; more(w); return; }
      if (err || !p) {
        if (w.items.length) return;   // la rangée reste ; la page sera redemandée au prochain déplacement
        var row = w === mine ? mineRow : foundRow;
        row.empty.textContent = errorText(err!);
        setHidden(row, false);
        return;
      }
      var have: { [id: string]: boolean } = {}, added = 0, i: number;
      for (i = 0; i < w.items.length; i++) have[w.items[i].id] = true;
      for (i = 0; i < p.artworks.length; i++) {
        var a = p.artworks[i];
        if (have[a.id] || (w === found && settled[a.id])) continue;
        w.items.push(a);
        added++;
      }
      w.cursor = p.nextCursor;
      w.done = !p.nextCursor;
      paintWorks(w);
      if (!added) more(w);
    });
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
        near: function (k) { near(w, k); },
        // La liste ne bouge pas sous la fiche ouverte (Gauche et Droite) : l'œuvre change de rangée au retour.
        kept: function (a) { settled[a.id] = true; kept.push(a); if (!held) moveKept(); },
        hidden: function (id) { settled[id] = true; remove(mine, id); remove(found, id); }
      }
    }));
  }

  function indexOf(w: Works, id: string): number {
    for (var i = 0; i < w.items.length; i++) if (w.items[i].id === id) return i;
    return -1;
  }

  function remove(w: Works, id: string): void {
    var i = indexOf(w, id), list = (w === mine ? mineRow : foundRow).list, f = list.focus.index;
    if (i < 0) return;
    w.items.splice(i, 1);
    paintWorks(w);
    if (i < f) list.setFocus(f - 1);
    near(w, list.focus.index);
  }

  // Gardées : retirées des Découvertes, en tête de Ma sélection (la plus récente d'abord), dont le focus reste sur la même œuvre.
  function moveKept(): void {
    var ks = kept, list = mineRow.list;
    kept = [];
    for (var i = 0; i < ks.length; i++) {
      remove(found, ks[i].id);
      if (indexOf(mine, ks[i].id) >= 0) continue;
      var f = mine.items.length ? list.focus.index + 1 : 0;
      mine.items.unshift(ks[i]);
      paintWorks(mine);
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
  more(mine);
  loadPlaylists();
  more(found);
  loadScreens();

  return {
    el: root,
    onKey: function (k: Key): boolean {
      if (k === 'back') return false;   // Retour : le routeur dépile, rien n'est envoyé
      if (k === 'up' || k === 'down') {
        var vis = shownRows(), at = active ? vis.indexOf(active) : -1, next = k === 'up' ? at - 1 : at + 1;
        if (next >= -1 && next < vis.length) { active = next < 0 ? null : vis[next]; paint(); }
        return true;
      }
      if (!active) { if (k === 'enter') resumeProgram(); return true; }
      if (k === 'left' || k === 'right' || k === 'enter') active.key(k);
      return true;
    },
    suspend: function () {
      held = true;
      for (var i = 0; i < rows.length; i++) dropThumbs(rows[i]);
    },
    resume: function () {
      held = false;
      tracker.listen(say);
      say(tracker.text());
      moveKept();
      for (var i = 0; i < rows.length; i++) { rows[i].list.refresh(); rows[i].list.restore(); }
    },
    // Retour : requêtes de lecture et suivi abandonnés ; une demande déjà envoyée suit son cours côté Art Frames.
    destroy: function () {
      gone = true;
      tracker.destroy();
      for (var k in reqs) if (reqs[k]) reqs[k]!.abort();
      for (var i = 0; i < rows.length; i++) dropThumbs(rows[i]);
    }
  };
}
