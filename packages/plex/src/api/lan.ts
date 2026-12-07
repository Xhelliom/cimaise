// Repli sur le réseau local : sans internet, le DNS public de *.plex.direct ne répond plus alors que le serveur est là.
// Deux adresses de secours, toutes deux données par plex.tv à la connexion, essayées dans l'ordre : l'URL https
// personnalisée du serveur (résolue par un DNS local), puis http://<ip LAN>:<port>. Ce chemin n'appelle que le serveur,
// jamais plex.tv. La bascule vaut jusqu'à la fermeture de l'app : le stockage garde l'URI plex.direct.
import { Http, HttpRequest, Identity, ServerRef, Abortable } from './types';
import { plexHeaders } from './identity';
import { requestJson } from './request';
import { diagNote } from '../../../tv-core/src/diag';

// Seules les plages privées IPv4 : le jeton part en clair sur ce chemin.
var LAN = /^http:\/\/(10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}):\d{1,5}$/;
export function isLanUri(u: any): boolean { return typeof u === 'string' && LAN.test(u); }
export function lanUri(address: any, port: any): string | undefined {
  var u = 'http://' + address + ':' + port;
  return LAN.test(u) ? u : undefined;
}

// URL de connexion personnalisée : https hors *.plex.direct. plex.tv la marque local=false, ne pas filtrer là-dessus.
export function isCustomUri(u: any): boolean {
  return typeof u === 'string' && /^https:\/\/[^\/@?#]+$/.test(u) && !/\.plex\.direct(:\d+)?$/.test(u);
}

export var OFFLINE_NOTE = 'hors ligne (réseau local)';
export var LAN_HINT = 'repli local sans réponse : si le serveur est allumé, régler Plex › Réseau › Connexions sécurisées sur « Préférées »';
// Délai du contrôle à l'ouverture du module et des essais de secours : plus court que les 10 s des requêtes, un DNS muet ne doit pas les faire attendre.
var CHECK_MS = 4000;

// Un seul objet de session pour tous les écrans : la bascule s'applique alors à l'API, aux images et à la lecture.
var live: ServerRef | null = null;
export function liveSession(s: ServerRef): ServerRef {
  if (live && live !== s && (live.primary || live.uri) === s.uri && live.token === s.token) {
    if (s.local && !live.local) live.local = s.local;
    if (s.custom && !live.custom) live.custom = s.custom;
    return live;
  }
  live = s;
  return s;
}

// Les <img> déjà posées (cache affiché avant la bascule) sont réadressées ; `data-src` suit (listes virtualisées).
function repoint(doc: Document | undefined, from: string, to: string): void {
  if (!doc || !doc.getElementsByTagName) return;
  var imgs = doc.getElementsByTagName('img');
  for (var i = 0; i < imgs.length; i++) {
    var names = ['data-src', 'src'];
    for (var k = 0; k < names.length; k++) {
      var v = imgs[i].getAttribute(names[k]);
      if (v && v.indexOf(from + '/') === 0) imgs[i].setAttribute(names[k], to + v.slice(from.length));
    }
  }
}

function fallbacks(s: ServerRef): string[] {
  var out: string[] = [];
  if (s.custom && s.custom !== s.uri) out.push(s.custom);
  if (s.local) out.push(s.local);
  return out;
}

var pending: { s: ServerRef; cbs: Array<(ok: boolean) => void> } | null = null;
function probe(http: Http, id: Identity, s: ServerRef, doc: Document | undefined, cb: (ok: boolean) => void): void {
  if (s.primary) return cb(true);
  if (pending && pending.s === s) { pending.cbs.push(cb); return; }
  var p = pending = { s: s, cbs: [cb] }, list = fallbacks(s), i = 0;
  function done(ok: boolean): void {
    if (pending === p) pending = null;
    for (var k = 0; k < p.cbs.length; k++) p.cbs[k](ok);
  }
  function next(): void {
    if (i >= list.length) return done(false);
    var uri = list[i++];
    requestJson(http, id, 'GET', uri + '/identity', s.token, null, function (err) {
      if (err) return next();
      s.primary = s.uri;
      s.uri = uri;
      diagNote('plex', OFFLINE_NOTE + (uri === s.local ? ' · http' : ' · https personnalisée'));
      repoint(doc, s.primary, uri);
      done(true);
    }, CHECK_MS);
  }
  next();
}

// Transport du module : une requête vers l'URI plex.direct qui échoue au niveau réseau (jamais un statut HTTP : 401, 404…)
// est rejouée sur la première adresse de secours qui répond à /identity.
export function withLanFallback(http: Http, id: Identity, s: ServerRef, doc?: Document): Http {
  return function (req, cb) {
    var primary = s.primary || s.uri;
    if ((!s.primary && !fallbacks(s).length) || req.url.indexOf(primary + '/') !== 0) return http(req, cb);
    var path = req.url.slice(primary.length);
    function other(): HttpRequest { return { method: req.method, url: s.uri + path, headers: req.headers, timeoutMs: req.timeoutMs }; }
    if (s.primary) return http(other(), cb);
    var dead = false, cur: Abortable;
    cur = http(req, function (err, res) {
      if (dead) return;
      if (!err && res && res.status !== 0) return cb(null, res);
      probe(http, id, s, doc, function (ok) {
        if (dead) return;
        if (!ok) return cb(new Error((err ? err.message : 'réseau') + ' ; ' + LAN_HINT));
        cur = http(other(), cb);
      });
    });
    return { abort: function () { dead = true; cur.abort(); } };
  };
}

// Contrôle à l'ouverture du module : sans lui, un accueil servi par le cache n'émet aucune requête et ses images resteraient
// sur plex.direct. `http` est le transport avec repli ; `ok` n'est appelé que si plex.direct (ou le repli) répond.
export function checkServer(http: Http, id: Identity, s: ServerRef, ok: () => void): void {
  http({ method: 'GET', url: s.uri + '/identity', headers: plexHeaders(id, s.token), timeoutMs: CHECK_MS }, function (err, res) {
    if (!err && res && res.status >= 200 && res.status < 300) ok();
  });
}
