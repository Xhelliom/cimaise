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
// tâche) ; needs-setup : 409 (écran à régler sur sa page) ; empty-playlist : 409 (playlist sans œuvre prête) ; too-little-known : 409 de /radio, message d'Art Frames tel quel ; http : autre code ; unreachable : réseau ou délai ; format : JSON illisible.
// reason : le champ status du corps JSON d'un refus (« unknown-artwork », « bad-hold »…), quand il existe.
export interface ArtFramesError extends Error {
  code: 'config' | 'unauthorized' | 'throttled' | 'busy' | 'invalid' | 'not-found' | 'needs-setup' | 'empty-playlist' | 'too-little-known' | 'http' | 'unreachable' | 'format';
  status?: number;
  reason?: string;
}
export type Callback<T> = (err: ArtFramesError | null, value?: T) => void;

// Œuvre de « Ma sélection ». tileUrl : vignette 480×270 en adresse absolue ; elle exige l'en-tête Authorization (un <img src>
// ne suffit pas). artist peut être vide. year (texte du musée, « c. 1665 »), museum et pictureUrl (image entière, 1040×780 au
// plus, même en-tête) viennent du lot art-frames « AJ » : vides avec un Art Frames plus ancien ou pour une image ajoutée à la main.
// kind : discovery (proposée par Art Frames, à garder ou à écarter), selection (« Ma sélection ») ou vide (inconnu).
export interface Artwork {
  id: string; title: string; artist: string; tileUrl: string;
  year: string; museum: string; pictureUrl: string; kind: 'selection' | 'discovery' | ''; work?: string;
}
// work : nom de l'œuvre dans Explorer (« commons:29840616 »), présent seulement pour une œuvre lue par /explorer/works. Son id est vide
// tant qu'Art Frames ne l'a pas téléchargée ; tileUrl est alors la vignette du catalogue : l'œuvre entière, 400 px au plus.
export type ArtworkKind = 'selection' | 'discovery';
// total : nombre d'œuvres de toutes les pages (Explorer seulement).
export interface ArtworkPage { artworks: Artwork[]; nextCursor: string | null; total?: number; }

// Explorer : ce qui se choisit (un thème, un genre, un musée, une époque) et les choix déjà faits, par leur key.
export type FilterName = 'theme' | 'genre' | 'museum' | 'epoch';
export type Filters = { [name: string]: string };
export interface FilterValue { key: string; name: string; style: string; count: number; tileUrl: string; }   // style : époques seulement
// Pour chaque filtre : ses valeurs d'après les AUTRES choix, et total, le nombre d'œuvres sans lui (« Toutes »).
export type FilterLists = { [name: string]: { total: number; values: FilterValue[] } };

// Écran installé (Météo, Actualités…). ready faux : un réglage privé manque, à saisir sur sa page web.
export interface Layout { id: string; name: string; ready: boolean; }

// Playlist que /show sait lancer. « discovery » (Découverte) vient en tête et cherche une œuvre au lancement. ready faux : aucune œuvre
// prête, /show répond empty-playlist. on : allumée dans l'affichage continu du foyer. tileUrl : vignette d'une de ses œuvres, ou vide.
export interface Playlist { id: string; name: string; ready: boolean; on: boolean; tileUrl: string; }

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
  radio: { name: string; until: string | null } | null;   // « Plus comme « … » » en cours ; until null : jusqu'à « resume »
  playlist: { id: string; name: string } | null;          // playlist tenue sur cette TV, ou nommée par l'œuvre affichée
}

// Durée de l'affichage choisi : jusqu'au prochain changement (défaut, 4 h au plus), une heure, ou jusqu'à « reprendre ».
export type Hold = 'next-change' | 'hour' | 'resumed';
// Une œuvre, une œuvre d'Explorer (work), un écran OU une playlist, un seul des quatre. artMode : une TV allumée en mode TV (Cimaise affichée) passe en mode Art pour
// montrer le choix (AF4, branche « Basculer en mode Art » d'art-frames) ; un Art Frames plus ancien ignore le champ.
export interface ShowRequest { tv?: string; artwork?: string; work?: string; layout?: string; playlist?: string; hold?: Hold; artMode?: boolean; }

// Radio « Plus comme celle-ci » : des œuvres proches de celle-ci, l'une après l'autre.
export interface RadioRequest { tv?: string; artwork?: string; work?: string; artMode?: boolean; }
// Tâche lancée sur une TV par « Ne plus montrer » (l'œuvre y était affichée).
export interface TvJob { tv: string; job: string; }

// Suivi d'un « afficher » : queued, running, shown, refused (reason : watching, asleep, unknown, unpaired, changed…) ou,
// kept (« Garder » d'une œuvre d'Explorer) ; avec artMode seulement, unconfirmed (la TV n'a pas répondu). artMode : switched, already, tv-mode, unconfirmed, ou null.
export interface Job {
  id: string; tv: string; state: 'queued' | 'running' | 'shown' | 'kept' | 'refused' | 'unconfirmed'; reason: string | null; message: string;
  artMode: string | null;
  artwork?: string;            // œuvre d'Explorer téléchargée : son id dans Art Frames
}
