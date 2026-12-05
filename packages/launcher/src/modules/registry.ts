// Registre des modules intégrés : chaque module déclare ce qu'il apporte à l'accueil (tuile, rangée) et à quoi il se
// rattache (chunk, section de réglages). Un module masqué n'a ni tuile ni rangée et son chunk n'est jamais chargé.
// Une entrée dans MODULES fournit l'interrupteur des Réglages, l'état par défaut (configured), le masquage de la tuile
// et le garde moduleEnabled. Ce registre ne câble PAS le reste : `chunk` et `settings` sont documentaires, rien ne les lit.
// Pour un nouveau module (ex. Overseerr), il faut en plus, dans apps/tv/src/index.ts :
//   - un `lazy(chunkLoader('<chunk>'))` et sa branche dans openInternal (avec le garde moduleEnabled avant tout chargement) ;
//   - sa branche dans onModuleSettings (ouverture de ses réglages propres) ;
//   - s'il a une tuile, son entrée interne dans catalog/defaults ; s'il a une rangée, son rafraîchissement gardé par moduleEnabled.
import { loadStored, saveStored } from '../../../tv-core/src/storage';
import { CatalogEntry } from '../catalog/model';
import { defaultCatalog } from '../catalog/defaults';
import { overseerrConfigFrom } from '../../../overseerr/src/api/config';

export interface ModuleDef {
  id: string;
  name: string;
  tileId: string | null;                            // id de l'entrée interne du catalogue ; null = pas de tuile (rangée, widget)
  chunk: string | null;                             // chunk chargé à la demande ; null = rien à charger
  settings: string;                                 // section de réglages propre au module
  configured: (prefs: { [k: string]: any }) => boolean;   // vrai : le module a de quoi fonctionner (défaut « activé »)
}

export var MODULES: ModuleDef[] = [
  { id: 'plex', name: 'Plex intégré', tileId: 'plex', chunk: 'plex', settings: 'plex', configured: function () { return true; } },
  {
    id: 'scenes', name: 'Scènes Home Assistant', tileId: null, chunk: null, settings: 'scenes',
    configured: function (p) { return typeof p.haUrl === 'string' && !!p.haUrl && typeof p.haToken === 'string' && !!p.haToken; }
  },
  {
    id: 'overseerr', name: 'Overseerr', tileId: 'overseerr', chunk: 'overseerr', settings: 'overseerr',
    // Réglages (prefs), sinon la clé fournie par le paquet (window.__cimaiseOverseerr) : installation à neuf sans saisie.
    configured: function (p) { return overseerrConfigFrom(p) !== null; }
  },
  {
    // Pilotage du mode Art (Art Frames, homelab) : tuile, chunk artframes.js (écran Ma sélection / Écrans) et réglages.
    // Sans adresse ni jeton (Réglages ou artframes.env du paquet), le module est masqué. Test en ligne plutôt qu'un import
    // de artframesConfigFrom (même règle, vérifiée par tests/modules.test.mjs) : ~0,25 Ko de moins dans app.js.
    id: 'artframes', name: 'Art Frames', tileId: 'artframes', chunk: 'artframes', settings: 'artframes',
    configured: function (p) {
      var w: any = typeof window !== 'undefined' ? window : {}, c = w.__cimaiseArtFrames;
      return !!(p.artframesUrl && p.artframesToken) || !!(c && c.url && c.token);
    }
  }
];

export function moduleById(id: string): ModuleDef | null {
  for (var i = 0; i < MODULES.length; i++) if (MODULES[i].id === id) return MODULES[i];
  return null;
}

// Choix explicite de l'utilisateur (prefs.modules[id]) ; à défaut, le module est activé s'il est configuré.
export function moduleEnabled(id: string, prefs: { [k: string]: any }): boolean {
  var def = moduleById(id);
  if (!def) return false;
  var m = prefs && prefs.modules;
  if (m && typeof m === 'object' && typeof m[id] === 'boolean') return m[id];
  return def.configured(prefs || {});
}

export function setModuleEnabled(id: string, on: boolean, store?: Storage): void {
  var s = loadStored(store);
  var m = s.prefs.modules && typeof s.prefs.modules === 'object' ? s.prefs.modules : {};
  m[id] = on;
  s.prefs.modules = m;
  saveStored(s, store);
}

function hiddenTile(e: CatalogEntry, prefs: { [k: string]: any }): boolean {
  if (e.type !== 'interne') return false;
  for (var i = 0; i < MODULES.length; i++) if (MODULES[i].tileId === e.id) return !moduleEnabled(MODULES[i].id, prefs);
  return false;
}

// Catalogue affiché : sans les tuiles des modules masqués.
export function visibleCatalog(c: CatalogEntry[], prefs: { [k: string]: any }): CatalogEntry[] {
  return c.filter(function (e) { return !hiddenTile(e, prefs); });
}

// Les Réglages renvoient le catalogue visible modifié : on y rattache les tuiles masquées pour ne rien perdre (couleur).
export function mergeHidden(full: CatalogEntry[], visible: CatalogEntry[], prefs: { [k: string]: any }): CatalogEntry[] {
  return visible.concat(full.filter(function (e) { return hiddenTile(e, prefs); }));
}

// Modules dont la tuile (visible) a disparu du catalogue : retirer la tuile revient à masquer le module.
export function removedModules(before: CatalogEntry[], after: CatalogEntry[]): string[] {
  var out: string[] = [];
  for (var i = 0; i < MODULES.length; i++) {
    var t = MODULES[i].tileId;
    if (t === null) continue;
    var had = false, has = false;
    for (var a = 0; a < before.length; a++) if (before[a].id === t && before[a].type === 'interne') had = true;
    for (var b = 0; b < after.length; b++) if (after[b].id === t && after[b].type === 'interne') has = true;
    if (had && !has) out.push(MODULES[i].id);
  }
  return out;
}

// Réactivation : la tuile du module revient en tête si le catalogue ne l'a plus ; sans doublon, sans effet sans tuile.
export function ensureTile(c: CatalogEntry[], moduleId: string): CatalogEntry[] {
  var def = moduleById(moduleId);
  if (!def || def.tileId === null) return c.slice(0);
  for (var i = 0; i < c.length; i++) if (c[i].id === def.tileId && c[i].type === 'interne') return c.slice(0);
  var d = defaultCatalog();
  for (var j = 0; j < d.length; j++) if (d[j].id === def.tileId) return [d[j]].concat(c);
  return c.slice(0);
}

// Catalogue enregistré avant l'arrivée d'une tuile de module (ex. Overseerr) : la tuile d'un module activé (configuré dans
// les Réglages) est ajoutée si elle manque. Retirer une tuile masque son module (removedModules) : une tuile absente d'un
// module activé n'a donc jamais été posée, et une tuile retirée ne revient pas d'elle-même. (Une tuile Plex retirée
// avant cette règle a été migrée en « masqué » : migration v3 → v4.) null : rien à ajouter.
export function addNewTiles(c: CatalogEntry[], prefs: { [k: string]: any }): CatalogEntry[] | null {
  var out: CatalogEntry[] | null = null;
  for (var i = 0; i < MODULES.length; i++) {
    var m = MODULES[i], t = m.tileId;
    if (t === null || !moduleEnabled(m.id, prefs)) continue;
    var cur = out || c, has = false;
    for (var j = 0; j < cur.length; j++) if (cur[j].id === t && cur[j].type === 'interne') has = true;
    if (!has) out = ensureTile(cur, m.id);
  }
  return out;
}
