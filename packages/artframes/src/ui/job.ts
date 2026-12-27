import { Abortable, ArtFramesConfig, ArtFramesError, Http, Job } from '../api/types';
import { getJob } from '../api/client';

// Demandes faites à Art Frames et suivi de leur tâche (GET /jobs/<id> chaque seconde), communs à l'écran Art Frames et à la
// fiche d'une œuvre. Un seul suivi pour les deux : une demande à la fois, et quitter la fiche ne perd pas le résultat, dit
// par l'écran du dessus. Aucune minuterie sans tâche en cours.

export interface Timers { setTimeout(f: () => void, ms: number): any; clearTimeout(id: any): void; }
export var REAL_TIMERS: Timers = {
  setTimeout: function (f, ms) { return setTimeout(f, ms); },
  clearTimeout: function (id) { clearTimeout(id); }
};

// Motifs d'une tâche refusée ou non confirmée (docs/api.md d'art-frames), dits en clair ; sinon le message d'Art Frames.
var REASONS: { [r: string]: string } = {
  watching: 'un programme est en cours sur la TV',
  'tv-mode': 'la TV est restée en mode TV',
  'no-reply': 'la TV ne répond plus',
  asleep: 'la TV est en veille',
  unknown: 'l’état de la TV est inconnu',
  unpaired: 'la TV n’est pas appairée à Art Frames',
  changed: 'la TV a quitté le mode Art pendant l’envoi',
  blanked: 'l’écran est éteint (test)',
  'room-empty': 'l’écran est éteint : pièce vide',
  busy: 'une autre mise à jour dure trop longtemps',
  unconfirmed: 'la TV n’a pas confirmé',
  pending: 'Art Frames prépare encore les données de l’écran',
  'nothing-close': 'rien de nouveau n’est proche de cette œuvre pour l’instant',
  'no-catalogue': 'Explorer n’a encore aucune œuvre à proposer',
  'no-image': 'le musée ne donne pas d’image utilisable de cette œuvre',
  'museum-failed': 'un musée n’a pas répondu, réessayer dans quelques minutes',
  backoff: 'la dernière mise à jour a échoué, nouvel essai dans quelques minutes',
  cancelled: 'la commande a été annulée',
  failed: 'la mise à jour a échoué'
};

var POLL_MS = 1000;
var POLL_MAX = 45;     // avec artMode, Art Frames attend jusqu'à 15 s le mode Art, après la file : 45 s laissent de la marge

export function reasonText(j: Job): string {
  return (j.reason && REASONS[j.reason]) || j.message || j.reason || 'motif inconnu';
}

export function errorText(err: ArtFramesError): string {
  return err.code === 'config' ? 'Art Frames non configuré (Réglages > Apps intégrées)' : err.message;
}

// Refus d'une demande : Art Frames a répondu non (« Refusé : … ») ou n'a pas pu répondre (le message seul).
export function refusalText(err: ArtFramesError): string {
  var bare = err.code === 'unreachable' || err.code === 'config' || err.code === 'format' || err.code === 'too-little-known';
  return (bare ? '' : 'Refusé : ') + errorText(err);
}

export interface JobTexts {
  what: string;          // ce qui est demandé : « Blue », écran Météo…
  wait?: string;         // pendant la tâche (défaut : « Passage en mode Art : … »)
  refused?: string;      // remplace « Refusé : motif » (l'essentiel de la demande a déjà abouti)
  max?: number;          // relectures au plus
  ended?: (j: Job) => void;   // la tâche est finie, quel que soit le résultat (avant qu'il soit dit)
}

export interface TrackerArg {
  http: Http;
  config: () => ArtFramesConfig | null;
  timers: Timers;
  artMode: boolean;
  onSettled: () => void;   // la Frame a pu changer : l'état est à relire
}

export interface Tracker {
  text(): string;
  busy(): boolean;
  listen(f: (text: string) => void): void;   // l'écran du dessus dit les messages
  say(text: string): void;
  // Envoie une demande si aucune n'est en cours (sinon le dit, et rend false). send appelle done une fois : refus, tâche à
  // suivre, ou texte final sans tâche.
  run(first: string, send: (done: (err: ArtFramesError | null, job?: string | null, texts?: JobTexts, end?: string) => void) => Abortable): boolean;
  destroy(): void;         // suivi arrêté ; une demande déjà envoyée suit son cours côté Art Frames
}

export function createTracker(arg: TrackerArg): Tracker {
  var msg = '', busy = false, gone = false, pollId: any = null, req: Abortable | null = null;
  var out: (t: string) => void = function () {};

  function say(t: string): void { msg = t; out(t); }

  function finish(t: string): void {
    busy = false;
    say(t);
    arg.onSettled();
  }

  function follow(job: string, t: JobTexts, n: number): void {
    pollId = arg.timers.setTimeout(function () {
      pollId = null;
      req = getJob(arg.http, arg.config(), job, function (err, j) {
        req = null;
        if (gone) return;
        if (err || !j) {
          finish(err && err.reason === 'unknown-job' ? 'Résultat inconnu : Art Frames a oublié la demande' : 'Suivi impossible : ' + errorText(err!));
          return;
        }
        if (j.state !== 'queued' && j.state !== 'running' && t.ended) t.ended(j);
        if (j.state === 'kept') return finish('Dans Ma sélection : ' + t.what);
        if (j.state === 'shown') return finish((arg.artMode ? 'Sur la Frame maintenant : ' : 'S’affichera en mode Art : ') + t.what);
        if (j.state === 'refused') return finish(t.refused || 'Refusé : ' + reasonText(j));
        if (j.state === 'unconfirmed') return finish('Envoyé, mais la TV n’a pas confirmé le mode Art : ' + t.what);
        if (n + 1 >= (t.max || POLL_MAX)) return finish('Toujours en attente : voir la page Art Frames');
        say(t.wait || (arg.artMode ? 'Passage en mode Art : ' : 'Envoi : ') + t.what + '…');
        follow(job, t, n + 1);
      });
    }, POLL_MS);
  }

  return {
    text: function () { return msg; },
    busy: function () { return busy; },
    listen: function (f) { out = f; },
    say: say,
    run: function (first, send) {
      if (busy) { out('Une demande est déjà en cours'); return false; }
      busy = true;
      say(first);
      req = send(function (err, job, texts, end) {
        req = null;
        if (gone) return;
        if (err) { busy = false; say(refusalText(err)); return; }
        if (job && texts) follow(job, texts, 0);
        else finish(end || '');
      });
      return true;
    },
    destroy: function () {
      gone = true;
      if (pollId !== null) arg.timers.clearTimeout(pollId);
      if (req) req.abort();
    }
  };
}
