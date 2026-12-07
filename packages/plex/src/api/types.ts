// Types de l'API Plex (HANDOFF §5.2). Formes vérifiées contre un vrai serveur par scripts/plex/verify.mjs (docs/decisions.md).
export interface Identity { clientId: string; product: string; version: string; platform: string; device: string; }

export interface HttpRequest { method: string; url: string; headers: { [k: string]: string }; timeoutMs?: number; }
export interface HttpResponse { status: number; body: string; }
export interface HttpBinaryResponse { status: number; body: ArrayBuffer; }
export interface Abortable { abort(): void; }
// Transport injectable (XHR sur la TV, faux dans les tests). Rappel à la Node : (erreur, réponse).
export type Http = (req: HttpRequest, cb: (err: Error | null, res?: HttpResponse) => void) => Abortable;
// Transport binaire (index de prévisualisation) : même contrat que Http, corps en ArrayBuffer.
export type HttpBinary = (req: HttpRequest, cb: (err: Error | null, res?: HttpBinaryResponse) => void) => Abortable;
export type Callback<T> = (err: PlexError | null, value?: T) => void;

export interface PlexError extends Error { status?: number; }

// Horloge injectable pour le flux PIN.
export interface Timers {
  now(): number;
  setTimeout(fn: () => void, ms: number): any;
  clearTimeout(id: any): void;
}

// Adresses de secours sans internet ('' = cherchée, aucune ; absent = jamais cherchée) : local = http://<ip LAN>:<port>,
// custom = URL https personnalisée du serveur. primary : URI d'origine, posée seulement quand `uri` a basculé sur l'une
// des deux (api/lan.ts) ; jamais stockée.
export interface ServerRef { uri: string; token: string; local?: string; custom?: string; primary?: string; }

export interface Connection { uri: string; local: boolean; relay: boolean; address?: string; port?: number; }
// owned : serveur du compte (false = partagé par un autre compte) ; plex.tv en liste plusieurs.
export interface Server { name: string; accessToken: string; owned: boolean; connections: Connection[]; }

export interface Section { key: string; title: string; type: string; }
// Piste d'une partie (/library/metadata/{id}) : streamType 1 = vidéo, 2 = audio, 3 = sous-titres. key n'existe que pour un sous-titre externe.
export interface Stream {
  id: number; streamType: number; codec?: string; index?: number; languageCode?: string; default?: boolean; selected?: boolean; forced?: boolean;
  key?: string; format?: string; channels?: number; profile?: string; bitDepth?: number; colorTrc?: string; width?: number; height?: number;
  DOVIPresent?: boolean; DOVIProfile?: number; hearingImpaired?: boolean; level?: number;
}
export interface Part { id: number; key: string; indexes?: string; duration?: number; container?: string; Stream?: Stream[]; }
export interface Media {
  id: number; container?: string; videoCodec?: string; audioCodec?: string; videoProfile?: string; width?: number; height?: number;
  bitrate?: number; audioChannels?: number; Part?: Part[];
}
// Marqueur (?includeMarkers=1) : type « intro » ou « credits », bornes en ms. Absent de la réponse quand l'épisode n'en a pas.
export interface Marker { type: string; startTimeOffset: number; endTimeOffset: number; final?: boolean; }
export interface Item {
  ratingKey: string; title: string; type: string; thumb?: string; art?: string; summary?: string;
  duration?: number; viewOffset?: number; viewCount?: number; index?: number; leafCount?: number; viewedLeafCount?: number;
  year?: number;
  // Pays de production (étiquettes en anglais : « United States of America »…), le premier est le principal.
  Country?: Array<{ tag: string }>;
  // Classification du pays d’origine (PG-13, TV-MA, fr/12…) ; affichée en clair par ageLabel().
  contentRating?: string;
  // Épisodes (onDeck, children) : série et saison parentes.
  grandparentTitle?: string; grandparentRatingKey?: string; grandparentThumb?: string; grandparentArt?: string; parentTitle?: string; parentIndex?: number;
  // Saisons (recentlyAdded) : série parente.
  parentRatingKey?: string; parentThumb?: string;
  Media?: Media[];
  Marker?: Marker[];
  // Série interrogée avec ?includeOnDeck=1 : l'épisode « à suivre » du serveur.
  OnDeck?: { Metadata?: Item | Item[] };
}
// Rayon de /hubs ; Metadata n'est présent que pour /hubs/sections/{id}.
export interface Hub { key: string; title: string; type: string; hubIdentifier: string; size: number; Metadata?: Item[]; }
export interface Letter { title: string; size: number; }
export interface Page { items: Item[]; total: number; offset: number; }
