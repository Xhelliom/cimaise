import { Panel } from '../../tv-core/src/router/router';
import { Key } from '../../tv-core/src/keys';
import { ServerRef } from './api/types';
import { checkServer } from './api/lan';
import { findLocalAddress } from './api/resources';
import { loadStored, saveStored } from '../../tv-core/src/storage';
import { createHomePanel } from './ui/home';
import { createLoginPanel } from './ui/login';
import { el, PlexArg, resolve } from './ui/context';

// Point d'entrée du chunk plex.js : l'accueil du module si une session est stockée, sinon la connexion (PIN, puis
// choix du serveur) qui s'efface au profit de l'accueil. L'enveloppe transmet touches et cycle de vie au panneau courant.
export function createPlexPanel(arg: PlexArg): Panel {
  var shell = el(arg.doc || document, 'plex-shell');
  var cur: Panel;

  function mount(p: Panel): void { cur = p; shell.appendChild(p.el); }
  function enter(session?: ServerRef): void {
    var a: PlexArg = { nav: arg.nav };
    for (var k in arg) if (arg.hasOwnProperty(k)) (a as any)[k] = (arg as any)[k];
    if (session) a.session = session;
    check(a);
    mount(createHomePanel(a));
  }

  // Un /identity sur plex.direct à chaque ouverture : bascule sur le LAN s'il ne répond pas (api/lan.ts). S'il répond et
  // que la session date d'avant le repli, son adresse locale est demandée à plex.tv une fois, puis mémorisée.
  function check(a: PlexArg): void {
    var c = resolve(a)!, s = c.session;
    checkServer(c.http, c.id, s, function () {
      var token = loadStored(arg.store).prefs.plexToken;
      if (s.primary || s.local !== undefined || typeof token !== 'string' || !token) return;
      findLocalAddress(c.http, c.id, token, s.uri, function (err, local) {
        if (err || local === undefined) return;
        s.local = local;
        try {
          var st = loadStored(arg.store), p = st.prefs.plexSession;
          if (p && p.uri === (s.primary || s.uri)) { p.local = local; saveStored(st, arg.store); }
        } catch (e) { /* stockage refusé : redemandée à la prochaine ouverture */ }
      });
    });
  }

  if (resolve(arg)) enter();
  else mount(createLoginPanel(arg, function (ref) {
    shell.removeChild(cur.el);
    if (cur.destroy) cur.destroy();
    enter(ref);
  }));

  return {
    el: shell,
    onKey: function (k: Key): boolean { return !!cur.onKey && cur.onKey(k); },
    suspend: function () { if (cur.suspend) cur.suspend(); },
    resume: function () { if (cur.resume) cur.resume(); },
    destroy: function () { if (cur.destroy) cur.destroy(); }
  };
}
