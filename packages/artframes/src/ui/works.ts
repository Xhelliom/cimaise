import { Abortable, ArtFramesError, Artwork, ArtworkPage, Callback } from '../api/types';

// Liste d'œuvres lue page par page (curseur d'Art Frames) : Ma sélection, Découvertes, une playlist. Une page à la fois, sans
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
  more(): void;
  near(i: number): void;       // le focus en est là
  indexOf(id: string): number;
  remove(id: string): number;  // rend la place qu'elle avait, ou -1
  abort(): void;
}

export function createWorks(arg: WorksArg): Works {
  var items: Artwork[] = [], cursor: string | null = null, done = false, busy = false, gone = false;
  var req: Abortable | null = null;

  function indexOf(id: string): number {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return i;
    return -1;
  }

  function more(): void {
    if (busy || done || gone) return;
    var from = cursor;
    busy = true;
    req = arg.load(from, function (err, p) {
      busy = false;
      if (gone) return;
      if (err && err.reason === 'bad-cursor' && from) { cursor = null; more(); return; }
      if (err || !p) { if (!items.length) arg.failed(err!); return; }
      var have: { [id: string]: boolean } = {}, added = 0, i: number;
      for (i = 0; i < items.length; i++) have[items[i].id] = true;
      for (i = 0; i < p.artworks.length; i++) {
        var a = p.artworks[i];
        if (have[a.id] || (arg.skip && arg.skip(a))) continue;
        have[a.id] = true;
        items.push(a);
        added++;
      }
      cursor = p.nextCursor;
      done = !cursor;
      arg.changed();
      if (!added) more();
    });
  }

  return {
    items: items,
    done: function () { return done; },
    more: more,
    near: function (i) { if (i >= items.length - arg.ahead) more(); },
    indexOf: indexOf,
    remove: function (id) {
      var i = indexOf(id);
      if (i >= 0) { items.splice(i, 1); arg.changed(); }
      return i;
    },
    abort: function () { gone = true; if (req) req.abort(); }
  };
}

// « 42 œuvres », une fois la dernière page lue : l'API ne donne pas de total.
export function countText(w: Works): string {
  var n = w.items.length;
  return w.done() && n ? n + (n > 1 ? ' œuvres' : ' œuvre') : '';
}
