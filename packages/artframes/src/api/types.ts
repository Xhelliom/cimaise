// Types de l'API JSON d'Art Frames (/api/v1, docs/api.md du dépôt art-frames, branche du lot « API de pilotage »).
// Formes vérifiées contre des réponses enregistrées sur cette branche (tests/fixtures/artframes), pas contre un serveur réel.
export interface HttpRequest { method: string; url: string; headers: { [k: string]: string }; body?: string; timeoutMs?: number; }
export interface HttpResponse { status: number; body: string; }
export interface Abortable { abort(): void; }
// Transport injectable (XHR sur la TV, faux dans les tests). Rappel à la Node : (erreur, réponse).
export type Http = (req: HttpRequest, cb: (err: Error | null, res?: HttpResponse) => void) => Abortable;

// url : adresse d'Art Frames (http://hôte:8765, sans « / » final) ; token : jeton d'appareil (Serveur › Appareils).
export interface ArtFramesConfig { url: string; token: string; }

// config : adresse ou jeton absent ; unauthorized : 401 (jeton inconnu ou révoqué, ou Art Frames sans mot de passe : reason
// « setup ») ; throttled : 429 too-many-tries ; busy : 429 queue-full ; invalid : 400 ; not-found : 404 (TV, œuvre, écran,
// tâche) ; needs-setup : 409 (écran à régler sur sa page) ; http : autre code ; unreachable : réseau ou délai ; format : JSON illisible.
// reason : le champ status du corps JSON d'un refus (« unknown-artwork », « bad-hold »…), quand il existe.
export interface ArtFramesError extends Error {
  code: 'config' | 'unauthorized' | 'throttled' | 'busy' | 'invalid' | 'not-found' | 'needs-setup' | 'http' | 'unreachable' | 'format';
  status?: number;
  reason?: string;
}
export type Callback<T> = (err: ArtFramesError | null, value?: T) => void;

// Œuvre de « Ma sélection ». tileUrl : vignette 480×270 en adresse absolue ; elle exige l'en-tête Authorization (un <img src>
// ne suffit pas). artist peut être vide.
export interface Artwork { id: string; title: string; artist: string; tileUrl: string; }
export interface ArtworkPage { artworks: Artwork[]; nextCursor: string | null; }

// Écran installé (Météo, Actualités…). ready faux : un réglage privé manque, à saisir sur sa page web.
export interface Layout { id: string; name: string; ready: boolean; }

// pause.reason : hold, wake, blanked, screen-off, watching, standby, unknown, error. until : fin d'une pause « hold », sinon null.
export interface Pause { reason: string; until: string | null; }
// État d'une TV lu dans les enregistrements d'Art Frames (la route ne contacte jamais la TV) ; null = inconnu.
export interface TvState {
  tv: { id: string; name: string };
  power: 'on' | 'standby' | null;
  artMode: boolean | null;
  checkedAt: string | null;
  screen: { id: string; name: string } | null;
  artwork: Artwork | null;
  pause: Pause | null;
  artworkOfDay: Artwork | null;
}

// Durée de l'affichage choisi : jusqu'au prochain changement (défaut, 4 h au plus), une heure, ou jusqu'à « reprendre ».
export type Hold = 'next-change' | 'hour' | 'resumed';
// Une œuvre OU un écran, jamais les deux. artMode : une TV allumée en mode TV (Cimaise affichée) passe en mode Art pour
// montrer le choix (AF4, branche « Basculer en mode Art » d'art-frames) ; un Art Frames plus ancien ignore le champ.
export interface ShowRequest { tv?: string; artwork?: string; layout?: string; hold?: Hold; artMode?: boolean; }

// Suivi d'un « afficher » : queued, running, shown, refused (reason : watching, asleep, unknown, unpaired, changed…) ou,
// avec artMode seulement, unconfirmed (la TV n'a pas répondu). artMode : switched, already, tv-mode, unconfirmed, ou null.
export interface Job {
  id: string; tv: string; state: 'queued' | 'running' | 'shown' | 'refused' | 'unconfirmed'; reason: string | null; message: string;
  artMode: string | null;
}
