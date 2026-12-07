import { Callback, Connection, Http, Identity, Server, ServerRef } from './types';
import { requestJson } from './request';
import { isCustomUri, lanUri } from './lan';

export function getServers(http: Http, id: Identity, accountToken: string, cb: Callback<Server[]>) {
  return requestJson(http, id, 'GET', 'https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1', accountToken, null, function (err, j) {
    if (err) return cb(err);
    if (!(j instanceof Array)) return cb(new Error('réponse des ressources invalide'));
    var out: Server[] = [];
    for (var i = 0; i < j.length; i++) {
      var r = j[i];
      if (!r) continue;
      if (String(r.provides).split(',').indexOf('server') < 0) continue;
      var cs: Connection[] = [];
      var rc = r.connections instanceof Array ? r.connections : [];
      for (var k = 0; k < rc.length; k++) {
        var c = rc[k];
        cs.push({ uri: c.uri, local: !!c.local, relay: !!c.relay, address: c.address, port: c.port });
      }
      out.push({ name: r.name, accessToken: r.accessToken, owned: !!r.owned, connections: cs });
    }
    cb(null, out);
  });
}

// Ordre d'essai : locales, puis directes distantes, puis relais. S'arrête à la première qui répond sur /identity.
export function orderConnections(cs: Connection[]): Connection[] {
  function rank(c: Connection) { return c.relay ? 2 : c.local ? 0 : 1; }
  var out: Connection[] = [];
  for (var r = 0; r < 3; r++) for (var i = 0; i < cs.length; i++) if (rank(cs[i]) === r) out.push(cs[i]);
  return out;
}

// Adresses de secours d'un serveur : l'IP vient de la connexion local=true (celle choisie en priorité), l'URL https
// personnalisée de la première connexion https hors *.plex.direct. '' = aucune.
function fallbacksOf(cs: Connection[], chosen: string): { local: string; custom: string } {
  var local = '', custom = '';
  for (var i = 0; i < cs.length; i++) {
    var c = cs[i];
    if (c.relay) continue;
    var lan = c.local ? lanUri(c.address, c.port) : undefined;
    if (lan && (!local || c.uri === chosen)) local = lan;
    if (!custom && isCustomUri(c.uri)) custom = c.uri;
  }
  return { local: local, custom: custom };
}

// Session enregistrée avant le repli : adresses de secours du serveur déjà choisi. Appelle plex.tv, donc jamais pendant
// un repli (panel.ts ne le fait qu'après une réponse de l'URI de la session).
export function findFallbacks(http: Http, id: Identity, accountToken: string, uri: string, cb: Callback<{ local: string; custom: string }>) {
  getServers(http, id, accountToken, function (err, servers) {
    if (err || !servers) return cb(err || new Error('réponse vide'));
    for (var i = 0; i < servers.length; i++) {
      var cs = servers[i].connections;
      for (var k = 0; k < cs.length; k++) if (cs[k].uri === uri) return cb(null, fallbacksOf(cs, uri));
    }
    cb(null, { local: '', custom: '' });
  });
}

export function chooseConnection(http: Http, id: Identity, server: Server, cb: Callback<ServerRef>) {
  var list = orderConnections(server.connections), i = 0;
  function next() {
    if (i >= list.length) return cb(new Error('aucune connexion joignable'));
    var c = list[i++];
    requestJson(http, id, 'GET', c.uri + '/identity', server.accessToken, null, function (err) {
      if (err) return next();
      var ref: ServerRef = { uri: c.uri, token: server.accessToken };
      var other = fallbacksOf(server.connections, c.uri);
      if (other.local) ref.local = other.local;
      if (other.custom) ref.custom = other.custom;
      cb(null, ref);
    });
  }
  next();
}
