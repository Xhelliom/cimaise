import { Abortable, ArtFramesError, Artwork, ArtworkPage, Callback } from '../api/types';

// Liste d'œuvres lue page par page (curseur d'Art Frames) : Ma sélection, Découvertes, une playlist,
// Explorer. Une page à la fois, sans
// doublon. Un curseur dont l'œuvre a disparu (bad-cursor) reprend à la première page, en sautant les œuvres déjà là.

export interface WorksArg {
  load: (cursor: string | null, cb: Callback<ArtworkPage>) => Abortable;
  ahead: number;                             // œuvres restantes avant la fin : la page suivante est demandée
  skip?: (a: Artwork) => boolean;            // œuvre à ne pas ajouter
  changed: () => void;                       // des œuvres sont arrivées ou parties, ou la fin est connue
  failed: (err: ArtFramesError) => void;     // rien à montrer. Une page suivante en échec est redemandée au prochain near()
}

export interface Works {
  items: Artwork[];
  done(): boolean;             // dernière page lue : items est complet
  total(): number;             // nombre d'œuvres de toutes les pages, ou -1 : pas encore connu
  more(): void;
  near(i: number): void;       // le focus en est là
  indexOf(id: string): number;
  prepend(a: Artwork): void;
  remove(id: string): number;  // rend la place qu'elle avait, ou -1
  reset(): void;               // autre lecture (filtre changé) : vide, puis première page
  abort(): void;
}

// Une œuvre d'Explorer peut ne pas avoir encore d'id : son nom dans le catalogue la désigne.
function keyOf(a: Artwork): string { return a.work || a.id; }

export function createWorks(arg: WorksArg): Works {
  // have : œuvres déjà là. Tenu à jour plutôt que refait à chaque page : une grille d'Explorer en compte des milliers.
  var items: Artwork[] = [], have: { [key: string]: boolean } = {}, cursor: string | null = null, done = false, busy = false, gone = false;
  var req: Abortable | null = null, total = -1, turn = 0;

  function indexOf(id: string): number {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return i;
    return -1;
  }

  function more(): void {
    if (busy || done || gone) return;
    var from = cursor, mine = turn;
    busy = true;
    req = arg.load(from, function (err, p) {
      if (gone || mine !== turn) return;
      busy = false;
      if (err && err.reason === 'bad-cursor' && from) { cursor = null; more(); return; }
      if (err || !p) { if (!items.length) arg.failed(err!); return; }
      var added = 0;
      for (var i = 0; i < p.artworks.length; i++) {
        var a = p.artworks[i];
        if (have[keyOf(a)] || (arg.skip && arg.skip(a))) continue;
        have[keyOf(a)] = true;
        items.push(a);
        added++;
      }
      cursor = p.nextCursor;
      done = !cursor;
      if (p.total !== undefined) total = p.total;
      arg.changed();
      if (!added) more();
    });
  }

  return {
    items: items,
    done: function () { return done; },
    total: function () { return total >= 0 ? total : done ? items.length : -1; },
    more: more,
    near: function (i) { if (i >= items.length - arg.ahead) more(); },
    indexOf: indexOf,
    prepend: function (a) { have[keyOf(a)] = true; items.unshift(a); arg.changed(); },
    remove: function (id) {
      var i = indexOf(id);
      if (i >= 0) { delete have[keyOf(items[i])]; items.splice(i, 1); if (total > 0) total--; arg.changed(); }
      return i;
    },
    reset: function () {
      turn++;
      if (req) req.abort();
      items.length = 0;
      have = {};
      cursor = null;
      done = busy = false;
      total = -1;
      more();
    },
    abort: function () { gone = true; if (req) req.abort(); }
  };
}

// « 1 979 » : espace insécable, présente dans la police embarquée.
export function countOf(n: number): string { return String(n).replace(/(\d)(?=(\d{3})+$)/g, '$1\u00a0'); }

export function worksText(n: number): string {
  return countOf(n) + (n > 1 ? ' œuvres' : ' œuvre');
}

// Nombre d'œuvres d'une liste, dès qu'il est connu : donné par Explorer, sinon une fois la dernière page lue.
export function countText(w: Works): string { return w.total() > 0 ? worksText(w.total()) : ''; }
