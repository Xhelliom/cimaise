import { Abortable, ArtFramesConfig } from './types';

// Vignette 480×270 : la route exige « Authorization: Bearer », qu'un <img src> ne sait pas envoyer. Elle est donc lue en XHR
// (responseType blob) puis montrée par une adresse blob: (URL.createObjectURL), à libérer par revokeTile dès que l'écran la
// quitte. Rappel : (erreur, adresse blob:). Jamais de jeton dans l'adresse ni dans un message.
export type TileLoader = (cfg: ArtFramesConfig, url: string, cb: (err: Error | null, objectUrl?: string) => void) => Abortable;

export var xhrTile: TileLoader = function (cfg, url, cb) {
  var x = new XMLHttpRequest(), done = false;
  x.open('GET', url, true);
  x.responseType = 'blob';
  x.setRequestHeader('Authorization', 'Bearer ' + cfg.token);
  x.timeout = 10000;
  function end(err: Error | null) {
    if (done) return;
    done = true;
    if (err) return cb(err);
    if (x.status < 200 || x.status >= 300 || !x.response) return cb(new Error('vignette : HTTP ' + x.status));
    cb(null, URL.createObjectURL(x.response));
  }
  x.onload = function () { end(null); };
  x.onerror = function () { end(new Error('vignette : réseau')); };
  x.ontimeout = function () { end(new Error('vignette : délai dépassé')); };
  x.send(null);
  return { abort: function () { done = true; x.abort(); } };
};

export function revokeTile(objectUrl: string): void {
  try { URL.revokeObjectURL(objectUrl); } catch (e) { /* adresse déjà libérée */ }
}
