import { loadStored, saveStored } from '../../../tv-core/src/storage';
import { ArtFramesConfig } from './types';

// Adresse et jeton : d'abord cimaise.v1 (prefs.artframesUrl, prefs.artframesToken, saisis dans les Réglages), sinon
// window.__cimaiseArtFrames, écrit seulement dans la copie empaquetée (scripts/build/local-config.mjs, artframes.env).
// Pas d'adresse par défaut : sans réglage, le module n'existe pas. Jamais affichés.
export function artframesConfigFrom(prefs: { [k: string]: any } | null | undefined, w?: any): ArtFramesConfig | null {
  var url: any = prefs && prefs.artframesUrl, token: any = prefs && prefs.artframesToken;
  if (!(typeof url === 'string' && url && typeof token === 'string' && token)) {
    var c = (w || (typeof window !== 'undefined' ? window : {})).__cimaiseArtFrames;
    if (!c || !c.url || !c.token) return null;
    url = String(c.url); token = String(c.token);
  }
  return { url: url.replace(/\/+$/, ''), token: token };
}

// Saisie des Réglages : les deux champs sont enregistrés ensemble.
export function saveArtFramesConfig(url: string, token: string, store?: Storage): void {
  var s = loadStored(store);
  s.prefs.artframesUrl = url;
  s.prefs.artframesToken = token;
  saveStored(s, store);
}
