import { Abortable, Item } from '../api/types';
import { Panel } from '../../../tv-core/src/router/router';
import { Key } from '../../../tv-core/src/keys';
import { createRow, VirtualList } from '../../../tv-core/src/virtual/list';
import { Ctx, el, PlexArg, realTimers, RESUME, resolve } from './context';
import { createPlayerPanel } from './player';
import { recordMeasure } from '../../../tv-core/src/diag';
import { backdropUrl, detailPosterUrl, EPISODE, episodeThumbUrl } from './images';
import { scrobble, unscrobble } from '../api/media';
import { findNextEpisode } from '../playback/next';
import { LastPlayed } from './data';
import { techBadges } from '../playback/badges';
import { langPrefsFor } from '../../../tv-core/src/langprefs';
import { noteEvent } from '../../../tv-core/src/diag';
import { ageLabel } from './age';

type Zone = 'play' | 'seasons' | 'episodes';

var SEASON_FOLLOW_MS = 300;

export function duration(ms?: number): string {
  if (!ms) return '';
  var m = Math.floor(ms / 60000);
  return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60 < 10 ? '0' : '') + (m % 60) + ' min' : m + ' min';
}

// Part déjà vue (0 à 1) d'un film ou d'un épisode : sa position de reprise sur sa durée. 0 s'il n'est pas entamé, sans durée
// connue, ou fini (position au-delà de la durée : plus de reprise). Remplit le bouton Reprendre et la barre des vignettes d'épisode.
export function resumePart(it: Item | null): number {
  return it && it.duration && it.viewOffset && it.viewOffset > 0 && it.viewOffset < it.duration ? it.viewOffset / it.duration : 0;
}

// Temps restant affiché dans Reprendre : « reste 18 min », « reste 1 h 05 min » ; sans durée connue, la position « 12:34 ».
export function remaining(it: Item, off: number): string {
  if (!it.duration) return clock(off);
  return 'reste ' + duration(Math.max(60000, it.duration - off));   // même arrondi (minute entamée non comptée) que le bandeau de l'accueil
}

// Vu : compté vu et pas entamé de nouveau (une reprise en cours propose encore « Marquer vu »).
function seen(it: Item): boolean { return !!it.viewCount && !(it.viewOffset && it.viewOffset > 0); }

// Copie après un marquage réussi : vu = compté vu sans reprise ; non vu = ni vue ni reprise.
function markedCopy(it: Item, watched: boolean): Item {
  var o: any = {};
  for (var k in it) if (it.hasOwnProperty(k) && k !== 'viewOffset' && k !== 'viewCount') o[k] = (it as any)[k];
  if (watched) o.viewCount = it.viewCount || 1;
  return o;
}

// Épisode que vise la fiche d'une série au retour du lecteur, d'après le dernier épisode quitté (l'enchaînement a pu aller
// au-delà de l'épisode lancé) : entamé ou à peine commencé → lui, à sa position ; fini → le suivant connu du lecteur.
// null : rien à imposer (aucune lecture notée, suivant inconnu, ou fin de série) → l'« à suivre » du serveur.
export function targetAfterPlay(last: LastPlayed | null): Item | null {
  if (!last) return null;
  if (last.watched) return last.next || null;
  var o: any = {};
  for (var k in last.item) if (last.item.hasOwnProperty(k) && k !== 'viewOffset') o[k] = (last.item as any)[k];
  if (last.offset > 0) o.viewOffset = last.offset;
  return o;
}

// Saison dont tous les épisodes sont vus (info absente : non).
function seasonSeen(s: Item): boolean { return !!s.leafCount && s.viewedLeafCount === s.leafCount; }

// Nombre d’épisodes, en petit après le nom de l’onglet de saison : « 8 ép. » (rien si le serveur ne l’a pas donné).
function seasonCount(s: Item): { text: string; cls: string } | null {
  return s.leafCount ? { text: s.leafCount + ' ép.', cls: 'count' } : null;
}

// Position de reprise d'une pastille : « 12:34 » ou « 1:02:10 ».
function clock(ms: number): string {
  var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
  return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (ss < 10 ? '0' : '') + ss;
}

// Fiche film ou série : fond flou du transcodeur, affiche, titre, méta, Lire ou Reprendre + Depuis le début + Marquer vu, résumé ; pour une série, saisons puis épisodes.
// `stub` (déjà connu par la liste) s'affiche tout de suite ; la fiche complète le remplace à son arrivée.
// `focus` : épisode visé (ouvert depuis « En cours ») ; sinon, pour une série, Lire = l'épisode « à suivre » du serveur,
// à défaut le premier. Le lecteur ne reçoit jamais une série ni une saison.
export function createDetailPanel(arg: PlexArg, stub: Item, focus?: Item): Panel {
  var c = resolve(arg) as Ctx;
  var doc = c.doc;
  var item = stub;
  var root = el(doc, 'plex-panel plex-detail');
  // Fond flou précalculé par le serveur ; apparaît en fondu d'opacité une fois chargé.
  var backdrop = doc.createElement('img');
  backdrop.className = 'plex-dbg';
  backdrop.onload = function () { backdrop.className = 'plex-dbg on'; };
  var poster = doc.createElement('img');
  poster.className = 'plex-dposter';
  var title = el(doc, 'plex-dtitle', stub.title);
  var meta = el(doc, 'plex-dmeta', '');
  // Sous le titre : la méta, l'âge en clair, puis les pastilles techniques (texte seul), sur une ligne.
  var info = el(doc, 'plex-dinfo'), badges = el(doc, 'plex-dbadges');
  var age = el(doc, 'plex-age', ''), ageCode: string | undefined = '';
  info.appendChild(meta);
  info.appendChild(age);
  info.appendChild(badges);
  var btns = el(doc, 'plex-btns');
  // Lire / Reprendre porte la progression de ce qu'il lit : remplissage + filet ambre (scaleX de la part vue), puis libellé et temps restant.
  var play = el(doc, 'plex-play');
  var fill = el(doc, 'plex-fill'), rail = el(doc, 'plex-rail'), playT = el(doc, 'plex-play-t', 'Lire'), playW = el(doc, 'plex-when', '');
  play.appendChild(fill);
  play.appendChild(rail);
  play.appendChild(playT);
  play.appendChild(playW);
  var restart = el(doc, 'plex-restart');
  restart.appendChild(el(doc, 'plex-ic-restart'));
  restart.appendChild(el(doc, 'plex-restart-t', 'Depuis le début'));
  var mark = el(doc, 'plex-mark', 'Marquer vu');
  btns.appendChild(play);
  var summary = el(doc, 'plex-dsummary', '');
  var msg = el(doc, 'plex-msg', '');
  var seasonsBox = el(doc, 'plex-seasons');
  var epTitle = el(doc, 'plex-ep-title', '');
  var episodesBox = el(doc, 'plex-episodes');
  // Indices de débordement des deux rangées d'une série (chevron à droite tant que des éléments suivent hors de l'écran)
  var seasonsMore = el(doc, 'plex-more plex-seasons-more'), episodesMore = el(doc, 'plex-more plex-episodes-more');
  var parts = [backdrop, poster, title, info, btns, summary, seasonsBox, epTitle, episodesBox, seasonsMore, episodesMore, msg];
  for (var p = 0; p < parts.length; p++) root.appendChild(parts[p]);

  var seasons: Item[] = [], episodes: Item[] = [];
  var target: Item | null = stub.type === 'show' && focus ? focus : null;   // l'épisode que lit Lire
  var wanted: Item | null = target;   // épisode qui désigne la saison à ouvrir : celui de l'appelant, sinon l'« à suivre » du serveur
  var auto = true;   // tant qu'aucune touche n'a été pressée, la saison et l'épisode à suivre se placent seuls
  var pinned = !!target;   // visé par l'appelant : ni « à suivre » ni premier épisode ne le remplacent
  var cancels: Array<() => void> = [], epCancel: (() => void) | null = null;
  var zone: Zone = 'play';
  var held = false;
  var sel = play;   // bouton focalisé dans la zone des boutons : Lire/Reprendre, Depuis le début ou Marquer vu
  var marking: { abort(): void } | null = null, dead = false;   // scrobble en cours (une seule demande à la fois) ; fiche détruite
  var t0 = Date.now(), measured = false;   // mesure (diagnostic) : ouverture → fiche complète affichée

  function paint(): void {
    title.textContent = item.title;
    var bits: string[] = [];
    if (item.year) bits.push(String(item.year));
    if (item.duration) bits.push(duration(item.duration));
    if (item.type === 'show' && item.leafCount) bits.push(item.leafCount + ' épisodes');
    meta.textContent = bits.join(' · ');
    // Âge de la série pour une série (la fiche ne montre jamais celui d'un épisode) ; code inconnu : rien, noté au diagnostic.
    if (item.contentRating !== ageCode) {
      ageCode = item.contentRating;
      var a = ageLabel(ageCode);
      if (!a && ageCode) noteEvent('âge inconnu ' + ageCode);
      age.textContent = a || '';
      age.style.display = a ? '' : 'none';
    }
    summary.textContent = item.summary || '';
    var off = resumeAt();
    var ep = stub.type === 'show' ? target : null;
    var se = ep && ep.parentIndex !== undefined && ep.index !== undefined ? ' S' + ep.parentIndex + ' E' + ep.index : '';
    // Remplissage = avancement de ce que lit le bouton (l'épisode visé d'une série, jamais la part d'épisodes vus de la série).
    var sx = 'scaleX(' + (off ? resumePart(playable()) : 0) + ')';
    if (fill.style.transform !== sx) { fill.style.transform = sx; rail.style.transform = sx; }
    playT.textContent = (off ? 'Reprendre' : 'Lire') + se;
    playW.textContent = off ? remaining(playable()!, off) : '';
    // Ordre fixe Lire · Depuis le début · Marquer vu : on rajoute à la fin, Marquer vu est replacé derrière.
    if (off && !restart.parentNode) { btns.appendChild(restart); if (mark.parentNode) btns.appendChild(mark); }
    if (!off && restart.parentNode) { btns.removeChild(restart); if (sel === restart) sel = play; }
    var it = playable();
    if (it && !mark.parentNode) btns.appendChild(mark);
    if (!it && mark.parentNode) { btns.removeChild(mark); if (sel === mark) sel = play; }
    mark.textContent = it && seen(it) ? 'Marquer non vu' : 'Marquer vu';
    if (!held) {
      var u = detailPosterUrl(c.session, item); if (u) poster.setAttribute('src', u);
      var b = backdropUrl(c.session, item);
      if (b && backdrop.getAttribute('src') !== b) { backdrop.className = 'plex-dbg'; backdrop.setAttribute('src', b); }
    }
    play.className = zone === 'play' && sel === play ? 'plex-play focus' : 'plex-play';
    restart.className = zone === 'play' && sel === restart ? 'plex-restart focus' : 'plex-restart';
    mark.className = zone === 'play' && sel === mark ? 'plex-mark focus' : 'plex-mark';
  }

  // Pastilles de la fiche complète (Media/Stream), avec les réglages de langue du lecteur : « Transcodé » dit ce que fera Lire.
  // Recalculées à l'arrivée de la fiche seulement, pas à chaque touche.
  function paintBadges(): void {
    while (badges.firstChild) badges.removeChild(badges.firstChild);
    var b = techBadges(item, langPrefsFor(item.grandparentRatingKey, arg.store));
    if (!b) return;
    for (var i = 0; i < b.labels.length; i++) {
      badges.appendChild(el(doc, i === b.labels.length - 1 ? 'plex-badge ' + b.mode : 'plex-badge', b.labels[i]));
    }
  }

  function buttons(): HTMLElement[] {
    var l = [play];
    if (restart.parentNode) l.push(restart);
    if (mark.parentNode) l.push(mark);
    return l;
  }

  // Marquer vu / non vu ce que lit Lire (le film, ou l'épisode visé d'une série) : la fiche, la liste des épisodes
  // et « En cours » sont corrigés dès la réponse du serveur, puis redemandés (même mécanisme que le retour de lecture).
  function toggleSeen(): void {
    var it = playable();
    if (!it || marking) return;
    var watched = !seen(it), key = it.ratingKey;
    var ref: Item = { ratingKey: key, type: it.type, title: it.title, parentRatingKey: it.parentRatingKey,
      grandparentRatingKey: it.grandparentRatingKey || (stub.type === 'show' ? stub.ratingKey : undefined) };
    marking = (watched ? scrobble : unscrobble)(c.http, c.id, c.session, key, function (err) {
      marking = null;
      if (!err) c.data.marked(ref, watched);
      if (dead) return;
      if (err) { say(watched ? 'Impossible de marquer comme vu' : 'Impossible de marquer comme non vu'); return; }
      if (stub.type === 'show') { if (target && target.ratingKey === key) target = markedCopy(target, watched); }
      else item = markedCopy(item, watched);
      paint();
      loadMeta();
      if (seasonList) loadSeasons();
      if (curSeason) loadEpisodes(curSeason);
    });
  }

  // Ce que lit Lire : l'épisode visé d'une série, sinon la fiche ; null tant que l'épisode n'est pas connu.
  function playable(): Item | null { return stub.type === 'show' ? target : item; }
  // Position de reprise (ms) de l'élément à lire, 0 s'il n'est pas entamé.
  function resumeAt(): number {
    var it = playable();
    return it && it.viewOffset && it.viewOffset > 0 && (!it.duration || it.viewOffset < it.duration) ? it.viewOffset : 0;
  }

  var seasonList: VirtualList | null = null, episodeList: VirtualList | null = null;
  if (stub.type === 'show') {
    seasonList = createRow({
      container: seasonsBox, doc: doc, count: 0, itemW: 240, itemH: 56, gap: 24, viewportW: 1400, viewportH: 56, edge: seasonsMore,
      render: function (i) { return seasons[i] ? { title: seasons[i].title, image: null, selected: !!curSeason && seasons[i].ratingKey === curSeason.ratingKey, done: seasonSeen(seasons[i]), badge: seasonCount(seasons[i]) } : null; },
      onSelect: function (i) { settle(); loadEpisodes(seasons[i]); }
    });
    episodeList = createRow({
      container: episodesBox, doc: doc, count: 0, itemW: EPISODE.w, itemH: EPISODE.h + 72, gap: 48, viewportW: 1800, viewportH: EPISODE.h + 72, edge: episodesMore,
      render: function (i) {
        var e = episodes[i];
        return e ? { title: (e.index ? e.index + '. ' : '') + e.title, image: episodeThumbUrl(c.session, e), done: !!e.viewCount && e.viewCount > 0, progress: resumePart(e) } : null;
      },
      onSelect: function (i) { startPlay(episodes[i], RESUME); }
    });
  }

  function say(text: string): void { msg.textContent = text; }

  // Lire : l'écran lecteur, sauf si l'appelant fournit son propre `onPlay`.
  // `startMs` : 0 ou RESUME (le lecteur relit la position sur le serveur) ; le lecteur ne pose plus la question.
  function startPlay(it: Item, startMs: number): void {
    if (stub.type === 'show') { c.data.forgetPlayed(stub.ratingKey); played = true; }
    if (arg.onPlay) c.play(it, startMs); else c.nav.push(createPlayerPanel(arg, it, startMs));
  }

  // Retour de lecture d'une série : Lire, la saison affichée et l'épisode présélectionné suivent le dernier épisode lu,
  // pas celui lancé depuis la fiche. Le serveur peut ne pas encore connaître la position : on part de ce qu'a noté le lecteur.
  var played = false, nextCancel: Abortable | null = null;
  function retarget(): void {
    if (!played) return;
    played = false;
    var last = c.data.lastPlayed(stub.ratingKey);
    if (!last) return;
    if (last.watched && last.next === undefined) {   // fini avant que le lecteur ait trouvé le suivant : on le cherche
      if (nextCancel) nextCancel.abort();
      nextCancel = findNextEpisode(c.http, c.id, c.session, last.item, function (n) { nextCancel = null; if (!dead) aim(n); });
      return;
    }
    aim(targetAfterPlay(last));
  }
  function aim(t: Item | null): void {
    auto = true;   // saison et épisode se replacent seuls jusqu'à la prochaine touche
    if (t) { target = t; wanted = t; pinned = true; }
    else { pinned = false; wanted = null; target = null; }
    paint();
    openSeason();
  }

  var curSeason: Item | null = null;
  var timers = arg.timers || realTimers();
  var follow: any = null;   // le focus se pose sur une saison : elle s'affiche après un court délai, sans Entrée
  function settle(): void { if (follow !== null) { timers.clearTimeout(follow); follow = null; } }
  function followFocus(): void {
    settle();
    follow = timers.setTimeout(function () {
      follow = null;
      var s = seasons[seasonList!.focus.index];
      if (s && s !== curSeason) loadEpisodes(s);
    }, SEASON_FOLLOW_MS);
  }
  // `fresh` : autre saison que celle affichée (focus au premier épisode) ; sinon rechargement de la même (retour de lecture).
  function loadEpisodes(season: Item): void {
    var fresh = !curSeason || season.ratingKey !== curSeason.ratingKey;
    curSeason = season;
    if (epCancel) epCancel();
    epTitle.textContent = season.title;
    seasonList!.refresh();   // repère « sélectionnée » sur la saison affichée
    if (fresh) { episodes = []; episodeList!.setCount(0); }   // l'ancienne saison ne reste pas affichée pendant le chargement
    epCancel = c.data.children(season.ratingKey, function (l) {
      if (curSeason !== season) return;   // réponse d'une saison quittée entre-temps
      episodes = l;
      episodeList!.setCount(l.length);
      if (fresh) episodeList!.setFocus(0);
      var t = target ? target.ratingKey : '', hit = false;
      for (var i = 0; i < l.length; i++) if (l[i].ratingKey === t) { target = l[i]; episodeList!.setFocus(i); hit = true; break; }   // version à jour
      if (!hit && l.length && (!target || (auto && !wanted))) {   // ni visé ni « à suivre » : premier épisode non vu, à défaut le premier
        var u = 0;
        while (u < l.length - 1 && l[u].viewCount) u++;
        if (l[u].viewCount) u = 0;
        target = l[u];
        episodeList!.setFocus(u);
      }
      paint();
    });
  }

  paint();
  var metaCancel: (() => void) | null = null;
  function loadMeta(): void {
    if (metaCancel) metaCancel();
    metaCancel = c.data.metadata(stub.ratingKey, function (full) {
      item = full;
      var d = full.OnDeck && full.OnDeck.Metadata;
      var next: Item | undefined = d instanceof Array ? d[0] : d;
      if (stub.type === 'show' && !pinned) {
        if (next && next.type === 'episode') { target = next; wanted = next; } else if (!next) { wanted = null; if (target && !(target.ratingKey && episodes.length)) target = null; }
      }
      paint();
      paintBadges();
      if (stub.type === 'show') openSeason();
      if (!measured) { measured = true; recordMeasure('fiche', Date.now() - t0); }
    }, undefined, stub.type === 'show');
  }
  loadMeta();
  // La saison à ouvrir : celle de l'épisode visé ou à suivre (par clé puis par numéro), sinon la première non terminée,
  // sinon la première ; « Épisodes spéciaux » (0) en dernier recours.
  function seasonToOpen(): number {
    var l = seasons, first = 0, i;
    for (i = 0; i < l.length; i++) if ((l[i].index || 0) > 0) { first = i; break; }
    if (wanted) {
      for (var j = 0; j < l.length; j++) {
        if (wanted.parentRatingKey ? l[j].ratingKey === wanted.parentRatingKey : (wanted.parentIndex !== undefined && l[j].index === wanted.parentIndex)) return j;
      }
      return first;
    }
    for (i = first; i < l.length; i++) if ((l[i].index || 0) > 0 && !seasonSeen(l[i])) return i;
    return first;
  }
  // Ouvre la saison à suivre et y présélectionne l'épisode ; rappelée quand la fiche de la série ou ses saisons arrivent.
  function openSeason(): void {
    if (!auto || !seasonList || !seasons.length) return;
    var i = seasonToOpen();
    seasonList.setFocus(i);
    if (!curSeason || curSeason.ratingKey !== seasons[i].ratingKey) { loadEpisodes(seasons[i]); return; }
    if (wanted) for (var k = 0; k < episodes.length; k++) if (episodes[k].ratingKey === wanted.ratingKey) { episodeList!.setFocus(k); break; }
  }
  var seasonsCancel: (() => void) | null = null;
  function loadSeasons(): void {
    if (seasonsCancel) seasonsCancel();
    seasonsCancel = c.data.children(stub.ratingKey, function (l) {
      seasons = l;
      seasonList!.setCount(l.length);
      seasonList!.refresh();
      openSeason();
    });
  }
  if (seasonList) loadSeasons();

  function setZone(z: Zone): void {
    zone = z;
    paint();
    if (seasonList) { seasonsBox.className = z === 'seasons' ? 'plex-seasons on' : 'plex-seasons'; seasonList.setActive(z === 'seasons'); }
    if (episodeList) { episodesBox.className = z === 'episodes' ? 'plex-episodes on' : 'plex-episodes'; episodeList.setActive(z === 'episodes'); }
  }
  function zones(): Zone[] {
    var z: Zone[] = ['play'];
    if (seasonList && seasons.length) z.push('seasons');
    if (episodeList && episodes.length) z.push('episodes');
    return z;
  }
  setZone('play');

  return {
    el: root,
    onKey: function (k: Key): boolean {
      say('');
      auto = false;
      var z = zones(), at = z.indexOf(zone);
      if (k === 'down') { if (at >= z.length - 1) return false; setZone(z[at + 1]); return true; }
      if (k === 'up') { if (at <= 0) return false; setZone(z[at - 1]); return true; }
      if (zone === 'play') {
        if (k === 'left' || k === 'right') {
          var l = buttons(), to = l.indexOf(sel) + (k === 'right' ? 1 : -1);
          if (to < 0 || to >= l.length) return false;
          sel = l[to];
          paint();
          return true;
        }
        if (k !== 'enter') return false;
        if (sel === mark) { toggleSeen(); return true; }
        var it = playable();
        if (!it) { say('Chargement de l’épisode…'); return true; }
        startPlay(it, sel === restart || !resumeAt() ? 0 : RESUME);
        return true;
      }
      if (zone === 'seasons') {
        var moved = seasonList!.handleKey(k);
        if (moved && (k === 'left' || k === 'right')) followFocus();
        return moved;
      }
      return episodeList!.handleKey(k);
    },
    suspend: function () {
      held = true;
      poster.removeAttribute('src');
      backdrop.removeAttribute('src');
      if (seasonList) { seasonList.release(); episodeList!.release(); }
    },
    resume: function () {
      held = false;
      retarget();
      paint();
      loadMeta();   // retour de lecture : progression et « Reprendre » à jour
      if (seasonList) loadSeasons();   // coches de saison à jour
      if (curSeason) loadEpisodes(curSeason);
      if (seasonList) { seasonList.restore(); episodeList!.restore(); }
    },
    destroy: function () {
      settle();
      for (var i = 0; i < cancels.length; i++) cancels[i]();
      if (metaCancel) metaCancel();
      if (epCancel) epCancel();
      if (seasonsCancel) seasonsCancel();
      if (nextCancel) nextCancel.abort();
      dead = true;   // un marquage parti va au bout : le cache partagé reste juste pour « En cours »
      if (seasonList) { seasonList.release(); episodeList!.release(); }
    }
  };
}
