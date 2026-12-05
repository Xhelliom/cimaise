// Section « Art Frames » des Réglages : adresse et jeton d'appareil saisis au clavier à l'écran, bouton « Tester » (GET /api/v1/ping).
// Même vue que les réglages Overseerr (createServiceView) : seuls les libellés changent. Le jeton n'est jamais affiché hors saisie.
// Chargée avec le chunk Réglages, jamais au démarrage.
import { OverseerrSettings, ServiceLabels, createServiceView } from './overseerr';
import { ScenesView } from './scenes';
import { RelaisDeps } from './pairing';

// url : adresse enregistrée (vide sinon, pas d'adresse par défaut) ; key : jeton saisi dans les Réglages (vide sinon) ;
// packaged : le paquet fournit un jeton (artframes.env), jamais transmis à la vue.
export type ArtFramesSettings = OverseerrSettings;

// Art Frames sert du HTTP simple sur le réseau local (docs/api.md) : « http:// » ajouté sans schéma, pas de « / » final.
export function normalizeArtFramesUrl(v: string): string {
  var u = v.replace(/\s+/g, '');
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  return u.replace(/\/+$/, '');
}

var LABELS: ServiceLabels = {
  service: 'Art Frames', urlPrompt: 'Adresse d’Art Frames (ex. frames.maison.lan)', keyName: 'Jeton',
  keyPrompt: 'Jeton d’appareil (Art Frames › Serveur › Appareils)', missing: 'Renseigne l’adresse et le jeton.',
  normalizeUrl: normalizeArtFramesUrl
};

export function createArtFramesView(doc: Document, s: ArtFramesSettings, redraw: () => void, relais?: RelaisDeps): ScenesView {
  return createServiceView(doc, s, LABELS, redraw, relais);
}
