import { Http, HttpBinary, Identity, Item, ServerRef, Timers } from '../api/types';
import { xhrHttp } from '../api/xhr';
import { getClientId } from '../api/identity';
import { isCustomUri, isLanUri, liveSession, withLanFallback } from '../api/lan';
import { loadStored } from '../../../tv-core/src/storage';
import { Panel } from '../../../tv-core/src/router/router';
import { TileInfo } from '../../../tv-core/src/virtual/list';
import { Cache, createCache } from './cache';
import { createData, Data } from './data';
import { posterUrl } from './images';
import { Player, PlayerOptions } from '../../../tv-core/src/player';
import { SearchIndex } from './search-index';
import { el } from './dom';

// Pile d'écrans : celle du routeur de l'app (Retour dépile).
// `replace` (facultatif) : remplace le sommet sans réveiller l'écran du dessous ; à défaut, pop puis push.
export interface Nav { push(p: Panel): void; pop(): void; replace?(p: Panel): void; }

// Tout est injectable pour les tests ; les valeurs par défaut sont celles de la TV.
export interface PlexArg {
  nav: Nav;
  doc?: Document;
  http?: Http;
  httpBinary?: HttpBinary;   // index de prévisualisation (BIF)
  // Image d'aperçu : octets JPEG → URL d'objet (une seule vivante à la fois), puis révocation. Défaut : Blob + URL.createObjectURL.
  blobUrl?: { create(jpeg: ArrayBuffer): string; revoke(url: string): void };
  store?: Storage;
  session?: ServerRef | null;   // null = pas de session ; absent = lue dans le stockage (prefs.plexSession)
  id?: Identity;
  now?: () => number;
  // startMs : 0 (depuis le début), RESUME (reprendre à la position du serveur) ou une position en ms.
  onPlay?: (item: Item, startMs?: number) => void;
  timers?: Timers;   // connexion par PIN : interrogation périodique ; minuteries du lecteur
  createPlayer?: (o: PlayerOptions) => Player;   // défaut : wrapper AVPlay de tv-core
  // App Plex officielle de la TV, cherchée par nom dans le catalogue (jamais un ID en dur) ; null = introuvable.
  officialApp?: () => OfficialApp | null;
  // Index des titres pour la recherche : posé par le premier écran qui en a besoin, puis partagé (ne pas fournir sauf test).
  search?: SearchIndex;
}

export interface OfficialApp { open(done: (err: Error | null) => void): void; }

// Intention « reprendre » : le lecteur lit la position à jour sur le serveur (la fiche peut être en cache).
export const RESUME = -1;

export interface Ctx {
  doc: Document; data: Data; session: ServerRef; nav: Nav; play(item: Item, startMs?: number): void;
  http: Http; id: Identity; cache: Cache;
}

export function storedSession(store?: Storage): ServerRef | null {
  var s = loadStored(store).prefs.plexSession;
  if (!s || typeof s.uri !== 'string' || typeof s.token !== 'string') return null;
  var out: ServerRef = { uri: s.uri, token: s.token };
  if (typeof s.local === 'string') out.local = isLanUri(s.local) ? s.local : '';
  if (typeof s.custom === 'string') out.custom = isCustomUri(s.custom) ? s.custom : '';
  return out;
}

export function identityOf(arg: PlexArg): Identity {
  return arg.id || { clientId: getClientId(arg.store), product: 'Cimaise', version: '0.0.0', platform: 'Tizen', device: 'Frame' };
}

export function realTimers(): Timers {
  return {
    now: function () { return new Date().getTime(); },
    setTimeout: function (fn, ms) { return window.setTimeout(fn, ms); },
    clearTimeout: function (id) { window.clearTimeout(id); }
  };
}

export function resolve(arg: PlexArg): Ctx | null {
  var session = arg.session === undefined ? storedSession(arg.store) : arg.session;
  if (!session) return null;
  session = liveSession(session);
  var doc = arg.doc || document;
  var id = identityOf(arg);
  // Espace de noms = URI plex.direct, même après bascule : le cache reste lisible hors ligne.
  var cache = createCache({ store: arg.store, ns: session.primary || session.uri, now: arg.now });
  var http = withLanFallback(arg.http || xhrHttp, id, session, doc);
  var data = createData(http, id, session, cache);
  return { doc: doc, data: data, session: session, nav: arg.nav, play: arg.onPlay || function () { /* message de la fiche */ }, http: http, id: id, cache: cache };
}

export { el };

// Libellé d'une tuile : « Série · S1 E8 » pour un épisode, « Série · Saison 2 » pour une saison.
export function tileTitle(it: Item): string {
  if (it.type === 'episode') {
    var se = (it.parentIndex !== undefined ? 'S' + it.parentIndex + ' ' : '') + (it.index !== undefined ? 'E' + it.index : '');
    return (it.grandparentTitle || it.title) + (se ? ' · ' + se.replace(/\s+$/, '') : '');
  }
  if (it.type === 'season') return (it.parentTitle ? it.parentTitle + ' · ' : '') + it.title;
  return it.title;
}

export function tileInfo(s: ServerRef, it: Item, withImage: boolean): TileInfo {
  return { title: tileTitle(it), image: withImage ? posterUrl(s, it) : null };
}

// Ce qu'ouvre une tuile : un film ou une série ; un épisode ou une saison ouvre sa série.
export function openable(it: Item): Item | null {
  if (it.type === 'movie' || it.type === 'show') return it;
  if (it.type === 'episode' && it.grandparentRatingKey) {
    return { ratingKey: it.grandparentRatingKey, type: 'show', title: it.grandparentTitle || it.title, thumb: it.grandparentThumb };
  }
  if (it.type === 'season' && it.parentRatingKey) {
    return { ratingKey: it.parentRatingKey, type: 'show', title: it.parentTitle || it.title, thumb: it.parentThumb };
  }
  return null;
}
