import { Abortable, ArtFramesConfig, ArtFramesError, Artwork, ArtworkKind, ArtworkPage, Callback, FilterLists, Filters, FilterValue, Http, Job, Layout, Playlist, RadioRequest, ShowRequest, TvJob, TvState } from './types';

// Client de l'API JSON d'Art Frames (/api/v1) : rappels à la Node, ni Promise ni fetch (Tizen 5, ES5).
// Contrat : docs/api.md du dépôt art-frames (branche du lot « API de pilotage »).

var TIMEOUT_MS = 10000;
var NOOP: Abortable = { abort: function () {} };

function fail(code: ArtFramesError['code'], msg: string, status?: number, reason?: string): ArtFramesError {
  var e = new Error(msg) as ArtFramesError;
  e.code = code;
  if (status !== undefined) e.status = status;
  if (reason) e.reason = reason;
  return e;
}

function str(v: any): string { return typeof v === 'string' ? v : ''; }

// Code d'un refus, d'après le code HTTP et le status du corps JSON ({"status": "unknown-tv"}).
function refusal(s: number, reason: string, message: string): ArtFramesError {
  if (s === 401) return fail('unauthorized', reason === 'setup' ? 'Art Frames n’a pas encore de mot de passe' : 'jeton refusé', s, reason);
  if (s === 429) return reason === 'queue-full' ? fail('busy', 'trop de commandes en attente pour cette TV', s, reason) : fail('throttled', 'trop d’essais, réessayer plus tard', s, reason);
  if (s === 503 && reason === 'unreadable-catalogue') return fail('http', 'le catalogue d’Explorer est illisible pour l’instant', s, reason);
  if (s === 400) return fail('invalid', reason === 'bad-filter' ? 'ce filtre n’existe plus dans Art Frames' : 'requête refusée' + (reason ? ' (' + reason + ')' : ''), s, reason);
  if (s === 404) return fail('not-found', reason === 'unknown-tv' ? 'TV inconnue' : reason === 'unknown-artwork' || reason === 'unknown-work' ? 'œuvre introuvable' :
    reason === 'unknown-layout' ? 'écran introuvable' : reason === 'unknown-playlist' ? 'playlist introuvable' : reason === 'unknown-job' ? 'commande oubliée par Art Frames' : 'introuvable', s, reason);
  if (s === 409 && reason === 'too-little-known') return fail('too-little-known', message || 'Œuvre trop peu connue pour en trouver de proches', s, reason);
  if (s === 409 && reason === 'empty-playlist') return fail('empty-playlist', 'la playlist n’a aucune œuvre prête', s, reason);
  if (s === 409) return fail('needs-setup', 'écran à régler sur sa page Art Frames', s, reason);
  return fail('http', 'HTTP ' + s + (reason ? ' (' + reason + ')' : ''), s, reason);
}

// Appel JSON authentifié par « Authorization: Bearer ». Le jeton n'apparaît jamais dans un message d'erreur.
function call(http: Http, cfg: ArtFramesConfig | null, method: string, path: string, body: any, cb: Callback<any>): Abortable {
  if (!cfg || !cfg.url || !cfg.token) { cb(fail('config', 'Art Frames non configuré (adresse ou jeton absent)')); return NOOP; }
  var headers: { [k: string]: string } = { Accept: 'application/json', Authorization: 'Bearer ' + cfg.token };
  var txt: string | undefined;
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; txt = JSON.stringify(body); }
  return http({ method: method, url: cfg.url + '/api/v1' + path, headers: headers, body: txt, timeoutMs: TIMEOUT_MS }, function (err, res) {
    if (err || !res) return cb(fail('unreachable', 'Art Frames injoignable : ' + (err ? err.message : 'pas de réponse')));
    var s = res.status, data: any = null, ok = true;
    if (s === 0) return cb(fail('unreachable', 'Art Frames injoignable'));
    try { data = JSON.parse(res.body); } catch (e) { ok = false; }
    if (s < 200 || s >= 300) return cb(refusal(s, ok && data ? str(data.status) : '', ok && data ? str(data.message) : ''));
    if (!ok || !data || typeof data !== 'object') return cb(fail('format', 'réponse illisible : est-ce bien Art Frames ?'));
    cb(null, data);
  });
}

// Adresse absolue d'une vignette : tile_url est relative à l'adresse d'Art Frames ; gardée telle quelle (son « v » rend l'URL immuable).
export function absoluteUrl(cfg: ArtFramesConfig, rel: string): string {
  return /^https?:\/\//i.test(rel) ? rel : cfg.url + (rel.charAt(0) === '/' ? '' : '/') + rel;
}

// kind : celui de l'œuvre, sinon celui de la liste demandée.
function toArtwork(cfg: ArtFramesConfig, a: any, kind: Artwork['kind']): Artwork | null {
  var work = a ? str(a.work) : '';
  if (!a || !(str(a.id) || work)) return null;
  var out: Artwork = {
    id: str(a.id), title: str(a.title), artist: str(a.artist), tileUrl: str(a.tile_url) ? absoluteUrl(cfg, a.tile_url) : '',
    year: str(a.year), museum: str(a.museum), pictureUrl: str(a.picture_url) ? absoluteUrl(cfg, a.picture_url) : '',
    kind: a.kind === 'discovery' || a.kind === 'selection' ? a.kind : kind
  };
  if (work) out.work = work;
  return out;
}

// Œuvre d'Explorer devenue une œuvre d'Art Frames : ses propres images, comme dans /artworks (sans « v » : l'image actuelle).
export function ownArtwork(cfg: ArtFramesConfig, a: Artwork): Artwork {
  var base = cfg.url + '/api/v1/artworks/' + encodeURIComponent(a.id);
  return { id: a.id, title: a.title, artist: a.artist, tileUrl: base + '/tile.jpg', year: a.year, museum: a.museum, pictureUrl: base + '/picture.jpg', kind: a.kind };
}

function toNamed(v: any): { id: string; name: string } | null {
  return v && typeof v.id === 'string' ? { id: v.id, name: str(v.name) || v.id } : null;
}

// GET /state?tv= : ce que la TV montre d'après Art Frames (jamais contactée). checkedAt dit l'âge de la lecture.
export function getState(http: Http, cfg: ArtFramesConfig | null, tv: string, cb: Callback<TvState>): Abortable {
  return call(http, cfg, 'GET', '/state?tv=' + encodeURIComponent(tv || 'main'), undefined, function (err, j) {
    if (err) return cb(err);
    var t = toNamed(j.tv);
    if (!t) return cb(fail('format', 'état illisible'));
    var p = j.pause, r = j.radio;
    cb(null, {
      tv: t,
      power: j.power === 'on' || j.power === 'standby' ? j.power : null,
      artMode: typeof j.art_mode === 'boolean' ? j.art_mode : null,
      checkedAt: typeof j.checked_at === 'string' ? j.checked_at : null,
      screen: toNamed(j.screen),
      artwork: toArtwork(cfg!, j.artwork, ''),
      pause: p && typeof p.reason === 'string' ? { reason: p.reason, until: typeof p.until === 'string' ? p.until : null } : null,
      artworkOfDay: toArtwork(cfg!, j.artwork_of_day, ''),
      radio: r && typeof r === 'object' ? { name: str(r.name), until: typeof r.until === 'string' ? r.until : null } : null,
      playlist: toNamed(j.playlist)
    });
  });
}

// GET /artworks?kind=&cursor= : « Ma sélection » ou les découvertes, la plus récente d'abord, 24 par page. cursor null : première
// page. Un curseur dont l'œuvre a disparu (gardée, supprimée) est refusé (bad-cursor) : reprendre à la première page.
export function listArtworks(http: Http, cfg: ArtFramesConfig | null, kind: ArtworkKind, cursor: string | null, cb: Callback<ArtworkPage>): Abortable {
  var q = (kind === 'discovery' ? '&kind=discovery' : '') + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
  return artworkPage(http, cfg, '/artworks' + (q ? '?' + q.slice(1) : ''), kind, cb);
}

// GET /playlists/<id>/artworks?cursor= : les œuvres d'une playlist, dans son ordre, mêmes pages et même bad-cursor. Le contrat n'y
// donne pas kind : il reste vide, on ne sait pas si l'œuvre est une découverte à garder ou à écarter.
export function listPlaylistArtworks(http: Http, cfg: ArtFramesConfig | null, id: string, cursor: string | null, cb: Callback<ArtworkPage>): Abortable {
  return artworkPage(http, cfg, '/playlists/' + encodeURIComponent(id) + '/artworks' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), '', cb);
}

function artworkPage(http: Http, cfg: ArtFramesConfig | null, path: string, kind: Artwork['kind'], cb: Callback<ArtworkPage>): Abortable {
  return call(http, cfg, 'GET', path, undefined, function (err, j) {
    if (err) return cb(err);
    var list = j.artworks || j.works;
    if (!(list instanceof Array)) return cb(fail('format', 'liste d’œuvres illisible'));
    var out: Artwork[] = [];
    for (var i = 0; i < list.length; i++) { var a = toArtwork(cfg!, list[i], kind); if (a) out.push(a); }
    var page: ArtworkPage = { artworks: out, nextCursor: typeof j.next_cursor === 'string' && j.next_cursor ? j.next_cursor : null };
    if (typeof j.total === 'number') page.total = j.total;
    cb(null, page);
  });
}

// --- Explorer : le catalogue qu'Art Frames a rassemblé dans les musées (aucune de ces lectures n'interroge un musée).
function filterValues(cfg: ArtFramesConfig, vs: any): FilterValue[] {
  var out: FilterValue[] = [];
  for (var i = 0; vs instanceof Array && i < vs.length; i++) {
    var v = vs[i];
    if (v && str(v.key)) out.push({
      key: v.key, name: str(v.name) || v.key, style: str(v.style), count: typeof v.count === 'number' ? v.count : 0,
      tileUrl: str(v.tile_url) ? absoluteUrl(cfg, v.tile_url) : ''
    });
  }
  return out;
}

function filterQuery(f: Filters, cursor?: string | null): string {
  var q = '';
  for (var k in f) if (f[k]) q += '&' + k + '=' + encodeURIComponent(f[k]);
  if (cursor) q += '&cursor=' + encodeURIComponent(cursor);
  return q ? '?' + q.slice(1) : '';
}

// GET /explorer : les quatre rangées. Une rangée est vide tant que le catalogue n'est pas rempli.
export function getExplorer(http: Http, cfg: ArtFramesConfig | null, cb: Callback<{ [name: string]: FilterValue[] }>): Abortable {
  return call(http, cfg, 'GET', '/explorer', undefined, function (err, j) {
    if (err) return cb(err);
    if (!(j.themes instanceof Array)) return cb(fail('format', 'Explorer illisible'));
    cb(null, { theme: filterValues(cfg!, j.themes), genre: filterValues(cfg!, j.genres), museum: filterValues(cfg!, j.museums), epoch: filterValues(cfg!, j.epochs) });
  });
}

// GET /explorer/works : les œuvres que tous les filtres donnés laissent passer, 24 par page, avec leur total.
export function listExplorerWorks(http: Http, cfg: ArtFramesConfig | null, f: Filters, cursor: string | null, cb: Callback<ArtworkPage>): Abortable {
  return artworkPage(http, cfg, '/explorer/works' + filterQuery(f, cursor), '', cb);
}

// GET /explorer/filters : ce que chaque filtre peut encore valoir, avec les mêmes filtres.
export function getExplorerFilters(http: Http, cfg: ArtFramesConfig | null, f: Filters, cb: Callback<FilterLists>): Abortable {
  return call(http, cfg, 'GET', '/explorer/filters' + filterQuery(f), undefined, function (err, j) {
    if (err) return cb(err);
    var out: FilterLists = {}, names = ['theme', 'genre', 'museum', 'epoch'];
    for (var i = 0; i < names.length; i++) {
      var l = j[names[i]];
      if (!l || typeof l.total !== 'number') return cb(fail('format', 'filtres illisibles'));
      out[names[i]] = { total: l.total, values: filterValues(cfg!, l.values) };
    }
    cb(null, out);
  });
}

// POST /explorer/keep : une œuvre d'Explorer entre dans « Ma sélection ». Rend une tâche (le musée donne l'image), finie par « kept ».
export function keepWork(http: Http, cfg: ArtFramesConfig | null, work: string, cb: Callback<string>): Abortable {
  return command(http, cfg, '/explorer/keep', { work: work }, cb);
}

// GET /playlists : Découverte d'abord, puis celles du foyer. « Ma sélection » n'y est pas.
export function listPlaylists(http: Http, cfg: ArtFramesConfig | null, cb: Callback<Playlist[]>): Abortable {
  return call(http, cfg, 'GET', '/playlists', undefined, function (err, j) {
    if (err) return cb(err);
    if (!(j.playlists instanceof Array)) return cb(fail('format', 'liste de playlists illisible'));
    var out: Playlist[] = [];
    for (var i = 0; i < j.playlists.length; i++) {
      var p = j.playlists[i];
      if (p && typeof p.id === 'string' && p.id) out.push({
        id: p.id, name: str(p.name) || p.id, ready: p.ready !== false, on: p.on === true,
        tileUrl: str(p.tile_url) ? absoluteUrl(cfg!, p.tile_url) : ''
      });
    }
    cb(null, out);
  });
}

// GET /layouts : écrans installés (l'écran intégré « Artwork » n'y est pas).
export function listLayouts(http: Http, cfg: ArtFramesConfig | null, cb: Callback<Layout[]>): Abortable {
  return call(http, cfg, 'GET', '/layouts', undefined, function (err, j) {
    if (err) return cb(err);
    if (!(j.layouts instanceof Array)) return cb(fail('format', 'liste d’écrans illisible'));
    var out: Layout[] = [];
    for (var i = 0; i < j.layouts.length; i++) {
      var l = j.layouts[i];
      if (l && typeof l.id === 'string') out.push({ id: l.id, name: str(l.name) || l.id, ready: l.ready !== false });
    }
    cb(null, out);
  });
}

// POST /show : une œuvre, un écran ou une playlist, tout de suite, puis tenu (hold). Rend l'identifiant de la tâche (202), à suivre par getJob.
// Ne réveille jamais la TV et ne quitte pas un programme : en mode TV, la tâche finit « refused » (watching).
export function show(http: Http, cfg: ArtFramesConfig | null, req: ShowRequest, cb: Callback<string>): Abortable {
  if (!req || (req.artwork ? 1 : 0) + (req.work ? 1 : 0) + (req.layout ? 1 : 0) + (req.playlist ? 1 : 0) !== 1) { cb(fail('invalid', 'une œuvre, un écran ou une playlist, un seul')); return NOOP; }
  var body: any = { tv: req.tv || 'main' };
  if (req.artwork) body.artwork = req.artwork; else if (req.work) body.work = req.work; else if (req.layout) body.layout = req.layout; else body.playlist = req.playlist;
  if (req.hold) body.hold = req.hold;
  if (req.artMode) body.artMode = true;
  return command(http, cfg, '/show', body, cb);
}

// Demande qui rend une tâche (202 {"job"}).
function command(http: Http, cfg: ArtFramesConfig | null, path: string, body: any, cb: Callback<string>): Abortable {
  return call(http, cfg, 'POST', path, body, function (err, j) {
    if (err) return cb(err);
    if (typeof j.job !== 'string' || !j.job) return cb(fail('format', 'tâche illisible'));
    cb(null, j.job);
  });
}

// POST /radio : « Plus comme celle-ci ». Rend la tâche ; elle cherche une première œuvre avant de l'afficher (plus longue que
// /show). 409 too-little-known : le message rendu, dans la langue du foyer.
export function startRadio(http: Http, cfg: ArtFramesConfig | null, req: RadioRequest, cb: Callback<string>): Abortable {
  var body: any = { tv: req.tv || 'main' };
  if (req.work) body.work = req.work; else body.artwork = req.artwork;
  if (req.artMode) body.artMode = true;
  return command(http, cfg, '/radio', body, cb);
}

// POST /artworks/<id>/keep : une découverte passe dans « Ma sélection ». N'envoie rien à la TV ; répétable sans effet.
export function keepArtwork(http: Http, cfg: ArtFramesConfig | null, id: string, cb: Callback<void>): Abortable {
  return call(http, cfg, 'POST', '/artworks/' + encodeURIComponent(id) + '/keep', undefined, function (err) { err ? cb(err) : cb(null); });
}

// POST /artworks/<id>/hide : une découverte supprimée pour de bon. Les TV qui la montraient en changent : une tâche pour chacune.
export function hideArtwork(http: Http, cfg: ArtFramesConfig | null, id: string, cb: Callback<TvJob[]>): Abortable {
  return call(http, cfg, 'POST', '/artworks/' + encodeURIComponent(id) + '/hide', undefined, function (err, j) {
    if (err) return cb(err);
    var out: TvJob[] = [], js = j.jobs instanceof Array ? j.jobs : [];
    for (var i = 0; i < js.length; i++) if (js[i] && str(js[i].job)) out.push({ tv: str(js[i].tv), job: js[i].job });
    cb(null, out);
  });
}

// POST /resume : fin de la pause, le programme reprend au prochain passage du planificateur (œuvre du jour).
export function resume(http: Http, cfg: ArtFramesConfig | null, tv: string, cb: Callback<void>): Abortable {
  return call(http, cfg, 'POST', '/resume', { tv: tv || 'main' }, function (err) { err ? cb(err) : cb(null); });
}

// GET /jobs/<id> : suivi d'un « afficher ». Gardées en mémoire par Art Frames : un 404 (unknown-job) après un redémarrage.
export function getJob(http: Http, cfg: ArtFramesConfig | null, id: string, cb: Callback<Job>): Abortable {
  return call(http, cfg, 'GET', '/jobs/' + encodeURIComponent(id), undefined, function (err, j) {
    if (err) return cb(err);
    var st = j.state;
    if (st !== 'queued' && st !== 'running' && st !== 'shown' && st !== 'kept' && st !== 'refused' && st !== 'unconfirmed') return cb(fail('format', 'tâche illisible'));
    var out: Job = {
      id: str(j.id) || id, tv: str(j.tv), state: st, reason: typeof j.reason === 'string' ? j.reason : null, message: str(j.message),
      artMode: typeof j.art_mode === 'string' ? j.art_mode : null
    };
    if (str(j.artwork)) out.artwork = j.artwork;
    cb(null, out);
  });
}

// Bouton « Tester » des Réglages : GET /ping avec le jeton ({"status": "ok"}).
export function testConnection(http: Http, cfg: ArtFramesConfig | null, cb: Callback<void>): Abortable {
  return call(http, cfg, 'GET', '/ping', undefined, function (err, j) {
    if (err) return cb(err);
    if (j.status !== 'ok') return cb(fail('format', 'réponse inattendue : est-ce bien Art Frames ?'));
    cb(null);
  });
}
