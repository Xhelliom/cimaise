// Repli sur le réseau local : sans internet, le DNS public de *.plex.direct ne répond plus alors que le serveur est là.
// L'adresse locale vient de la connexion `local` choisie à la connexion (plex.tv), jamais d'ailleurs ; ce chemin n'appelle
// que le serveur, jamais plex.tv. La bascule vaut jusqu'à la fermeture de l'app : le stockage garde l'URI plex.direct.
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

export var OFFLINE_NOTE = 'hors ligne (réseau local)';
export var LAN_HINT = 'repli local sans réponse : si le serveur est allumé, régler Plex › Réseau › Connexions sécurisées sur « Préférées »';
// Délai du contrôle à l'ouverture du module : plus court que les 10 s des requêtes, un DNS muet ne doit pas les faire attendre.
var CHECK_MS = 4000;

// Un seul objet de session pour tous les écrans : la bascule s'applique alors à l'API, aux images et à la lecture.
var live: ServerRef | null = null;
export function liveSession(s: ServerRef): ServerRef {
  if (live && live !== s && (live.primary || live.uri) === s.uri && live.token === s.token) {
    if (s.local && !live.local) live.local = s.local;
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

var pending: { s: ServerRef; cbs: Array<(ok: boolean) => void> } | null = null;
function probe(http: Http, id: Identity, s: ServerRef, doc: Document | undefined, cb: (ok: boolean) => void): void {
  if (s.uri === s.local) return cb(true);
  if (pending && pending.s === s) { pending.cbs.push(cb); return; }
  var p = pending = { s: s, cbs: [cb] };
  requestJson(http, id, 'GET', s.local + '/identity', s.token, null, function (err) {
    if (pending === p) pending = null;
    if (!err && s.uri !== s.local) {
      s.primary = s.uri;
      s.uri = s.local!;
      diagNote('plex', OFFLINE_NOTE);
      repoint(doc, s.primary, s.uri);
    }
    for (var i = 0; i < p.cbs.length; i++) p.cbs[i](!err);
  });
}

// Transport du module : une requête vers l'URI plex.direct qui échoue au niveau réseau (jamais un statut HTTP : 401, 404…)
// est rejouée sur l'adresse locale si celle-ci répond à /identity.
export function withLanFallback(http: Http, id: Identity, s: ServerRef, doc?: Document): Http {
  return function (req, cb) {
    var primary = s.primary || s.uri;
    if (!s.local || req.url.indexOf(primary + '/') !== 0) return http(req, cb);
    var path = req.url.slice(primary.length);
    function lan(): HttpRequest { return { method: req.method, url: s.local + path, headers: req.headers, timeoutMs: req.timeoutMs }; }
    if (s.uri === s.local) return http(lan(), cb);
    var dead = false, cur: Abortable;
    cur = http(req, function (err, res) {
      if (dead) return;
      if (!err && res && res.status !== 0) return cb(null, res);
      probe(http, id, s, doc, function (ok) {
        if (dead) return;
        if (!ok) return cb(new Error((err ? err.message : 'réseau') + ' ; ' + LAN_HINT));
        cur = http(lan(), cb);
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
