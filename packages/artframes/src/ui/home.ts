import { Panel } from '../../../tv-core/src/router/router';
import { Key } from '../../../tv-core/src/keys';
import { createRow, TileInfo, VirtualList } from '../../../tv-core/src/virtual/list';
import { Abortable, ArtFramesConfig, Artwork, Http, Layout, TvState } from '../api/types';
import { getState, listArtworks, listLayouts, resume, show } from '../api/client';
import { revokeTile, TileLoader } from '../api/tile';
import { ARTWORK_CSS, createArtworkPanel } from './artwork';
import { createTracker, errorText, REAL_TIMERS, Timers } from './job';

// Écran Art Frames (V1 de docs/pilotage-tv.md d'art-frames) : en tête ce que la Frame montre et l'œuvre du jour ; rangée
// « Ma sélection » (vignettes 480×270 de l'API, virtualisée) ; rangée « Écrans » (Matin, Météo, Actualités, Photos, prêts
// seulement). OK sur une œuvre ouvre sa fiche (artwork.ts), sans rien envoyer ; OK sur un écran l'affiche aussitôt (POST /show
// puis suivi de la tâche, job.ts) ; pastille « Revenir à l'œuvre du jour » (POST /resume).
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

function quoted(a: Artwork): string { return '« ' + (a.title || 'Sans titre') + ' »' + (a.artist ? ' — ' + a.artist : ''); }

// Ce que la Frame montre (ou montrera en mode Art) et dans quel état, d'après Art Frames.
export function describeState(s: TvState): { now: string; mode: string } {
  var now = s.screen && s.screen.id !== 'artwork' ? 'Écran ' + (SCREENS[s.screen.id] || s.screen.name)
    : s.artwork ? quoted(s.artwork) : 'Rien d’affiché pour l’instant';
  var mode = s.power === 'standby' ? 'La Frame est en veille'
    : s.artMode === true ? 'En mode Art'
    : s.artMode === false ? 'En mode TV : visible en mode Art'
    : 'État de la Frame inconnu';
  var p = s.pause;
  if (p && p.reason === 'hold') mode += p.until ? ' · choisi jusqu’à ' + clock(p.until) : ' · choisi jusqu’à « Revenir à l’œuvre du jour »';
  return { now: now, mode: mode };
}

export var CSS = ARTWORK_CSS +
  '.af{position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden;background:#15120f;color:#f4eee4;font-family:Outfit,sans-serif;font-weight:300}' +
  '.af-head{position:absolute;left:120px;top:56px;width:1060px}' +
  '.af-sur{font-size:24px;font-weight:500;letter-spacing:.18em;text-transform:uppercase;color:#d6b679}' +
  '.af-now{margin-top:14px;font-size:52px;font-weight:500;letter-spacing:-.01em;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.af-mode{margin-top:10px;font-size:28px;color:#a89f92}' +
  '.af-day{position:absolute;right:120px;top:56px;width:560px;text-align:right}' +
  '.af-dl{font-size:24px;font-weight:500;letter-spacing:.18em;text-transform:uppercase;color:#a89f92}' +
  '.af-dt{margin-top:14px;font-size:32px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.af-pill{position:absolute;right:120px;top:180px;height:64px;padding:0 32px;border-radius:32px;font-size:26px;font-weight:500;line-height:64px;background:#2a241e;color:#d8cfc2}' +
  '.af-pill.focus{background:#f4eee4;color:#15120f}' +
  '.af-msg{position:absolute;left:120px;top:276px;width:1680px;height:40px;font-size:30px;font-weight:500;color:#d6b679;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.af-row{position:absolute;left:0;width:1920px;overflow:hidden}' +
  '.af-r1{top:336px;height:410px}.af-r2{top:770px;height:290px}' +
  '.af-t{margin-left:120px;height:52px;font-size:36px;font-weight:500}' +
  '.af-box{position:absolute;left:120px;top:72px}' +
  '.af-empty{position:absolute;left:120px;top:84px;font-size:28px;color:#a89f92}' +
  '.af .vtile{border-radius:12px;background:#2a241e}' +
  '.af .vimg{position:absolute;left:0;top:0;width:480px;height:270px;border-radius:12px}' +
  '.af .vimg:not([src]){visibility:hidden}' +
  // Titre de l'œuvre sur un dégradé fixe (image de fond, aucun filtre ; top:auto annule le top des affiches Plex d'app.css) ; nom de l'écran centré sur sa carte.
  '.af-r1 .vlabel{position:absolute;left:0;top:auto;bottom:0;width:440px;padding:40px 20px 16px;border-radius:0 0 12px 12px;font-size:26px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.7))}' +
  '.af-r2 .vlabel{position:absolute;left:0;top:0;width:360px;line-height:160px;text-align:center;font-size:36px;font-weight:500}' +
  '.af-box.on .vtile.focus{box-shadow:0 0 0 6px rgba(244,238,228,.95);z-index:1}' +
  '.af .vbadge{position:absolute;left:14px;top:14px;height:36px;padding:0 16px;border-radius:18px;font-size:22px;font-weight:500;line-height:36px;background:#d6b679;color:#15120f}';

var ART_W = 480, ART_H = 270, SCR_W = 360, SCR_H = 160, GAP = 40;

export function createArtFramesPanel(arg: ArtFramesArg): Panel {
  var doc = arg.doc || document, timers = arg.timers || REAL_TIMERS, tv = arg.tv || 'main';
  function div(cls: string, text?: string): HTMLElement {
    var d = doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    return d;
  }
  var root = div('af');
  var head = div('af-head');
  head.appendChild(div('af-sur', 'Sur la Frame'));
  var nowEl = div('af-now', 'Chargement…');
  var modeEl = div('af-mode');
  head.appendChild(nowEl);
  head.appendChild(modeEl);
  root.appendChild(head);
  var day = div('af-day');
  day.appendChild(div('af-dl', 'Œuvre du jour'));
  var dayEl = div('af-dt');
  day.appendChild(dayEl);
  root.appendChild(day);
  var pill = div('af-pill', 'Revenir à l’œuvre du jour');
  root.appendChild(pill);
  var msg = div('af-msg');
  root.appendChild(msg);

  var state: TvState | null = null;
  var arts: Artwork[] = [], cursor: string | null = null, artsDone = false;
  var screens: Layout[] = [];
  var thumbs: { [id: string]: string } = {}, loading: { [id: string]: Abortable } = {};
  var reqs: { [k: string]: Abortable | null } = {};
  var active = 0;            // -1 : pastille ; 0 : Ma sélection ; 1 : Écrans
  var gone = false, held = false, binding = false;

  function say(t: string): void { msg.textContent = t; }

  var tracker = createTracker({
    http: arg.http, config: arg.config, timers: timers, artMode: arg.artMode, onSettled: function () { loadState(); }
  });
  tracker.listen(say);

  // Vignette d'une œuvre : lue à la première demande d'une tuile posée (visible ou marge), jamais au-delà.
  function thumb(a: Artwork): string | null {
    if (thumbs[a.id]) return thumbs[a.id];
    var cfg = arg.config();
    if (held || gone || loading[a.id] || !a.tileUrl || !cfg) return null;
    loading[a.id] = arg.tiles(cfg, a.tileUrl, function (err, u) {
      delete loading[a.id];
      if (err || !u) return;   // vignette absente : le titre reste sur la carte vide
      if (gone || held) { revokeTile(u); return; }
      thumbs[a.id] = u;
      if (!binding) artRow.list.refresh();
    });
    return thumbs[a.id] || null;
  }

  // Adresses blob: des œuvres loin du focus libérées (mémoire bornée quelle que soit la longueur de « Ma sélection »).
  function prune(): void {
    var f = artRow.list.focus.index;
    for (var i = 0; i < arts.length; i++) {
      if (Math.abs(i - f) > KEEP && thumbs[arts[i].id]) { revokeTile(thumbs[arts[i].id]); delete thumbs[arts[i].id]; }
    }
  }

  function dropThumbs(): void {
    for (var k in loading) loading[k].abort();
    loading = {};
    for (var id in thumbs) revokeTile(thumbs[id]);
    thumbs = {};
  }

  function shownArtwork(): string { return state && state.artwork && (!state.screen || state.screen.id === 'artwork') ? state.artwork.id : ''; }
  function shownScreen(): string { return state && state.screen && state.screen.id !== 'artwork' ? state.screen.id : ''; }

  function addRow(title: string, cls: string, w: number, h: number, render: (i: number) => TileInfo | null, onSelect: (i: number) => void) {
    var wrap = div('af-row ' + cls);
    wrap.appendChild(div('af-t', title));
    var box = div('af-box');
    wrap.appendChild(box);
    var empty = div('af-empty', 'Chargement…');
    wrap.appendChild(empty);
    root.appendChild(wrap);
    var list: VirtualList = createRow({
      container: box, doc: doc, count: 0, itemW: w, itemH: h, gap: GAP, viewportW: 1800, viewportH: h,
      render: render, onSelect: onSelect
    });
    return { box: box, empty: empty, list: list };
  }

  var artRow = addRow('Ma sélection', 'af-r1', ART_W, ART_H, function (i) {
    var a = arts[i];
    if (!a) return null;
    binding = true;
    var img = thumb(a);
    binding = false;
    return { title: a.title || 'Sans titre', image: img, badge: a.id === shownArtwork() ? { text: 'Affichée', cls: 'on' } : null };
  }, function (i) { if (arts[i]) openArtwork(i); });

  var scrRow = addRow('Écrans', 'af-r2', SCR_W, SCR_H, function (i) {
    var l = screens[i];
    return l ? { title: SCREENS[l.id] || l.name, badge: l.id === shownScreen() ? { text: 'Affiché', cls: 'on' } : null } : null;
  }, function (i) { if (screens[i]) showScreen(screens[i].id, 'écran ' + (SCREENS[screens[i].id] || screens[i].name)); });

  var rows = [artRow, scrRow];

  function paint(): void {
    pill.className = active < 0 ? 'af-pill focus' : 'af-pill';
    for (var i = 0; i < rows.length; i++) {
      rows[i].box.className = i === active ? 'af-box on' : 'af-box';
      rows[i].list.setActive(i === active);
    }
  }

  function paintState(): void {
    if (!state) return;
    var d = describeState(state);
    nowEl.textContent = d.now;
    modeEl.textContent = d.mode;
    dayEl.textContent = state.artworkOfDay ? quoted(state.artworkOfDay) : 'Pas encore choisie';
    artRow.list.refresh();
    scrRow.list.refresh();
  }

  function loadState(): void {
    if (reqs.state) reqs.state.abort();
    reqs.state = getState(arg.http, arg.config(), tv, function (err, s) {
      reqs.state = null;
      if (err || !s) { nowEl.textContent = errorText(err!); return; }
      state = s;
      paintState();
    });
  }

  function moreArts(): void {
    if (reqs.arts || artsDone) return;
    reqs.arts = listArtworks(arg.http, arg.config(), cursor, function (err, p) {
      reqs.arts = null;
      if (err || !p) { if (!arts.length) artRow.empty.textContent = errorText(err!); return; }
      for (var i = 0; i < p.artworks.length; i++) arts.push(p.artworks[i]);
      cursor = p.nextCursor;
      artsDone = !cursor;
      artRow.empty.textContent = arts.length ? '' : 'Aucune œuvre dans « Ma sélection »';
      artRow.list.setCount(arts.length);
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

  // Fiche d'une œuvre de « Ma sélection ». La rangée garde son focus : Retour la rend au même endroit.
  function openArtwork(i: number): void {
    arg.nav.push(createArtworkPanel({
      http: arg.http, tiles: arg.tiles, config: arg.config, artMode: arg.artMode, tv: tv, doc: doc, timers: timers, tracker: tracker,
      index: i,
      close: arg.nav.pop,
      source: {
        title: 'Ma sélection',
        count: function () { return arts.length; },
        get: function (k) { return arts[k] || null; },
        near: function (k) { if (k >= arts.length - AHEAD) moreArts(); },
        hidden: removeArt
      }
    }));
  }

  function removeArt(id: string): void {
    var f = artRow.list.focus.index;
    for (var i = 0; i < arts.length; i++) {
      if (arts[i].id !== id) continue;
      arts.splice(i, 1);
      if (thumbs[id]) { revokeTile(thumbs[id]); delete thumbs[id]; }
      artRow.list.setCount(arts.length);
      if (i < f) artRow.list.setFocus(f - 1);
      if (!arts.length) artRow.empty.textContent = 'Aucune œuvre dans « Ma sélection »';
      return;
    }
  }

  function showScreen(layout: string, what: string): void {
    tracker.run('Envoi : ' + what + '…', function (done) {
      return show(arg.http, arg.config(), { tv: tv, layout: layout, artMode: arg.artMode }, function (err, job) { done(err, job, { what: what }); });
    });
  }

  function resumeProgram(): void {
    tracker.run('Retour au programme…', function (done) {
      return resume(arg.http, arg.config(), tv, function (err) {
        done(err, null, undefined, 'Le programme reprend : l’œuvre du jour revient au prochain passage');
      });
    });
  }

  paint();
  loadState();
  moreArts();
  loadScreens();

  return {
    el: root,
    onKey: function (k: Key): boolean {
      if (k === 'back') return false;   // Retour : le routeur dépile, rien n'est envoyé
      if (k === 'up' || k === 'down') {
        var next = k === 'up' ? active - 1 : active + 1;
        if (next >= -1 && next < rows.length) { active = next; paint(); }
        return true;
      }
      if (active < 0) { if (k === 'enter') resumeProgram(); return true; }
      if (k === 'left' || k === 'right' || k === 'enter') {
        rows[active].list.handleKey(k);
        if (active === 0) { prune(); if (artRow.list.focus.index >= arts.length - AHEAD) moreArts(); }
      }
      return true;
    },
    suspend: function () {
      held = true;
      for (var i = 0; i < rows.length; i++) rows[i].list.release();
      dropThumbs();
    },
    resume: function () {
      held = false;
      tracker.listen(say);
      say(tracker.text());
      for (var i = 0; i < rows.length; i++) { rows[i].list.refresh(); rows[i].list.restore(); }
    },
    // Retour : requêtes de lecture et suivi abandonnés ; une demande déjà envoyée suit son cours côté Art Frames.
    destroy: function () {
      gone = true;
      tracker.destroy();
      for (var k in reqs) if (reqs[k]) reqs[k]!.abort();
      for (var i = 0; i < rows.length; i++) rows[i].list.release();
      dropThumbs();
    }
  };
}
