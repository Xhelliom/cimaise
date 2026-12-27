import { Panel } from '../../../tv-core/src/router/router';
import { Key } from '../../../tv-core/src/keys';
import { Abortable, ArtFramesConfig, Artwork, Http } from '../api/types';
import { hideArtwork, keepArtwork, keepWork, ownArtwork, show, startRadio } from '../api/client';
import { revokeTile, TileLoader } from '../api/tile';
import { JobTexts, Timers, Tracker } from './job';

// Fiche d'une œuvre (maquette 5-fiche.png) : image à gauche, titre, artiste, année, musée, puis les boutons. L'ouvrir n'envoie
// rien à la Frame. Haut et Bas : les boutons ; Gauche et Droite : l'œuvre voisine de la liste d'origine ; Retour n'est pas
// consommé : le routeur rend cette liste telle qu'elle était. Une œuvre d'Explorer (work) est téléchargée par Art Frames à la
// première demande : quelques secondes, dites pendant l'attente. L'afficher ne la garde pas. Une seule image en mémoire, libérée à chaque changement.

// Liste d'où vient l'œuvre (rangée, grille) : lue en direct, elle peut s'allonger (pages) pendant que la fiche est ouverte.
export interface ArtworkSource {
  title: string;
  back?: string;               // ce que Retour rend (« la liste » par défaut)
  count(): number;
  get(i: number): Artwork | null;
  near(i: number): void;       // la fiche en est là : demander la page suivante si la fin approche
  kept(a: Artwork): void;      // « Garder » accepté : l'œuvre est désormais dans « Ma sélection »
  hidden(id: string): void;    // « Ne plus montrer » accepté : retirer l'œuvre
}

export interface ArtworkArg {
  http: Http;
  tiles: TileLoader;
  config: () => ArtFramesConfig | null;
  artMode: boolean;
  tv: string;
  doc: Document;
  timers: Timers;
  tracker: Tracker;            // celui de l'écran d'origine
  source: ArtworkSource;
  index: number;
  close: () => void;           // plus aucune œuvre à montrer
}

var SETTLE_MS = 150;           // Gauche ou Droite maintenue : seule l'image de l'œuvre où l'on s'arrête est lue
var WORK_MAX = 120;            // œuvre d'Explorer : le musée envoie d'abord l'image
var RADIO_MAX = 120;           // la radio cherche d'abord une œuvre dans les musées : suivi plus long

export var ARTWORK_CSS =
  '.afw-pic{position:absolute;left:120px;top:120px;width:1040px;height:780px;display:flex;align-items:center;justify-content:center}' +
  '.afw-img{display:block;max-width:1040px;max-height:780px;border-radius:8px}' +
  '.afw-img.tile{width:1040px;height:585px}' +
  '.afw-img.whole{width:1040px;height:780px;object-fit:contain}' +   // vignette du catalogue : œuvre entière, agrandie

  '.afw-img:not([src]){visibility:hidden}' +
  '.afw-col{position:absolute;left:1240px;top:120px;width:560px;height:780px;display:flex;flex-direction:column;justify-content:center}' +
  '.afw-sur{flex:none;font-size:24px;font-weight:500;letter-spacing:.12em;text-transform:uppercase;color:#d6b679}' +
  '.afw-title{flex:none;margin-top:14px;max-height:171px;font-size:52px;font-weight:500;letter-spacing:-.01em;line-height:57px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3}' +
  '.afw-by{flex:none;margin-top:12px;font-size:30px;line-height:38px;color:#d8cfc2}' +
  '.afw-mus{flex:none;margin-top:6px;font-size:26px;line-height:34px;color:#a89f92}' +
  '.afw-btns{flex:none;margin-top:30px}' +
  '.afw-btn{height:84px;margin-top:20px;padding:0 40px;border-radius:42px;font-size:32px;font-weight:500;line-height:84px;white-space:nowrap;background:#2a241e;color:#f4eee4}' +
  '.afw-btn.focus{background:#f4eee4;color:#15120f}' +
  '.afw-msg{position:absolute;left:120px;top:926px;width:1680px;height:40px;font-size:30px;font-weight:500;color:#d6b679;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.afw-hint{position:absolute;top:994px;font-size:26px;color:#a89f92}' +
  '.afw-hint.l{left:120px}.afw-hint.r{right:120px}';

interface Button { label: string; run: (a: Artwork) => void; }

export function createArtworkPanel(arg: ArtworkArg): Panel {
  var doc = arg.doc, src = arg.source, tracker = arg.tracker;
  function div(cls: string, parent: HTMLElement, text?: string): HTMLElement {
    var d = doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    parent.appendChild(d);
    return d;
  }
  var root = doc.createElement('div');
  root.className = 'af';
  var img = doc.createElement('img');
  img.className = 'afw-img';
  div('afw-pic', root).appendChild(img);
  var col = div('afw-col', root);
  div('afw-sur', col, src.title);
  var titleEl = div('afw-title', col), byEl = div('afw-by', col), musEl = div('afw-mus', col);
  var btnBox = div('afw-btns', col);
  var msg = div('afw-msg', root);
  var hint = div('afw-hint l', root);
  div('afw-hint r', root, 'Retour : ' + (src.back || 'la liste') + ', au même endroit');

  var index = arg.index, art: Artwork | null = null, gone = false;
  var buttons: Button[] = [], btnEls: HTMLElement[] = [], focus = 0;
  var loading: Abortable | null = null, blob = '', settleId: any = null;

  // --- Image : l'image entière si Art Frames la donne, sinon (ou si elle échoue) la vignette agrandie.
  function dropImage(): void {
    if (settleId !== null) { arg.timers.clearTimeout(settleId); settleId = null; }
    if (loading) { loading.abort(); loading = null; }
    img.removeAttribute('src');
    if (blob) { revokeTile(blob); blob = ''; }
  }

  function loadImage(a: Artwork, url: string): void {
    var cfg = arg.config();
    if (!cfg || !url) return;
    loading = arg.tiles(cfg, url, function (err, u) {
      loading = null;
      if (gone || art !== a) { if (u) revokeTile(u); return; }
      if (err || !u) { if (url !== a.tileUrl) loadImage(a, a.tileUrl); return; }
      blob = u;
      img.className = url === a.tileUrl ? 'afw-img ' + (a.work ? 'whole' : 'tile') : 'afw-img';
      img.setAttribute('src', u);
    });
  }

  function line(el: HTMLElement, text: string): void {
    el.textContent = text;
    el.style.display = text ? '' : 'none';
  }

  function paintHint(): void { hint.textContent = src.count() > 1 ? '← → Œuvre précédente ou suivante' : ''; }

  function paintFocus(): void {
    for (var i = 0; i < btnEls.length; i++) btnEls[i].className = i === focus ? 'afw-btn focus' : 'afw-btn';
  }

  // « Afficher » reprend toujours le focus : « Ne plus montrer » ne se retrouve jamais sous OK sur une autre œuvre.
  function paintButtons(): void {
    var found = art !== null && art.kind === 'discovery', explored = art !== null && !!art.work;
    buttons = [{ label: 'Afficher sur la Frame', run: showNow }];
    if (found || (explored && art!.kind !== 'selection')) buttons.push({ label: 'Garder dans Ma sélection', run: keep });
    buttons.push({ label: 'Plus comme celle-ci', run: radio });
    if (found && !explored) buttons.push({ label: 'Ne plus montrer', run: hide });
    while (btnEls.length) btnBox.removeChild(btnEls.pop()!);
    for (var i = 0; i < buttons.length; i++) btnEls.push(div('afw-btn', btnBox, buttons[i].label));
    focus = 0;
    paintFocus();
  }

  function open(i: number, wait: boolean): void {
    var a = src.get(i);
    if (!a) return;
    index = i;
    art = a;
    dropImage();
    titleEl.textContent = a.title || 'Sans titre';
    line(byEl, a.artist && a.year ? a.artist + ', ' + a.year : a.artist || a.year);
    line(musEl, a.museum);
    paintButtons();
    paintHint();
    if (wait) settleId = arg.timers.setTimeout(function () { settleId = null; loadImage(a!, a!.pictureUrl || a!.tileUrl); }, SETTLE_MS);
    else loadImage(a, a.pictureUrl || a.tileUrl);
    src.near(i);
  }

  function move(d: number): void {
    var n = index + d;
    if (n < 0 || n >= src.count()) return;
    if (!tracker.busy()) tracker.say('');
    open(n, true);
  }

  // --- Boutons
  function name(a: Artwork): string { return '« ' + (a.title || 'Sans titre') + ' »'; }

  // Pas encore dans Art Frames : l'image vient du musée, l'attente se compte en secondes.
  function downloading(a: Artwork): string { return a.work && !a.id ? 'Téléchargement de ' + name(a) + ' depuis le musée, quelques secondes…' : ''; }

  // Fin d'une tâche sur une œuvre d'Explorer : elle est dans Art Frames, même si la TV l'a refusée.
  function arrived(a: Artwork, id: string | undefined, kind: 'selection' | 'discovery'): void {
    if (!id) return;
    a.id = id;
    if (a.kind !== 'selection') a.kind = kind;
  }

  function showNow(a: Artwork): void {
    var wait = downloading(a), texts: JobTexts = { what: name(a) };
    if (wait) texts.wait = wait;
    if (a.work) { texts.max = WORK_MAX; texts.ended = function (j) { arrived(a, j.artwork, 'discovery'); }; }
    tracker.run(wait || 'Envoi : ' + name(a) + '…', function (done) {
      return show(arg.http, arg.config(), a.work ? { tv: arg.tv, work: a.work, artMode: arg.artMode } : { tv: arg.tv, artwork: a.id, artMode: arg.artMode }, function (err, job) {
        done(err, job, texts);
      });
    });
  }

  function radio(a: Artwork): void {
    var wait = 'Recherche d’œuvres proches de ' + name(a) + '…';
    tracker.run(wait, function (done) {
      return startRadio(arg.http, arg.config(), a.work ? { tv: arg.tv, work: a.work, artMode: arg.artMode } : { tv: arg.tv, artwork: a.id, artMode: arg.artMode }, function (err, job) {
        done(err, job, { what: 'des œuvres proches de ' + name(a), wait: wait, max: RADIO_MAX });
      });
    });
  }

  function isKept(a: Artwork, own: Artwork): void {
    src.kept(own);
    if (!gone && art === a) paintButtons();
  }

  function keep(a: Artwork): void {
    var first = 'Ajout à Ma sélection : ' + name(a) + '…', wait = downloading(a) || first;
    if (a.work) {
      tracker.run(wait, function (done) {
        return keepWork(arg.http, arg.config(), a.work!, function (err, job) {
          done(err, job, { what: name(a), wait: wait, max: WORK_MAX, ended: function (j) {
            if (j.state !== 'kept') return;
            a.kind = 'selection';
            arrived(a, j.artwork, 'selection');
            var cfg = arg.config();
            if (cfg && a.id) isKept(a, ownArtwork(cfg, a));
          } });
        });
      });
      return;
    }
    tracker.run(first, function (done) {
      return keepArtwork(arg.http, arg.config(), a.id, function (err) {
        if (!err) {
          a.kind = 'selection';
          isKept(a, a);
        }
        done(err, null, undefined, 'Dans Ma sélection : ' + name(a));
      });
    });
  }

  function hide(a: Artwork): void {
    tracker.run('Retrait : ' + name(a) + '…', function (done) {
      return hideArtwork(arg.http, arg.config(), a.id, function (err, jobs) {
        var end = name(a) + ' ne sera plus montrée', job: string | null = null;
        for (var i = 0; jobs && i < jobs.length; i++) if (jobs[i].tv === arg.tv) job = jobs[i].job;
        if (!err) src.hidden(a.id);
        // Affichée sur cette Frame : Art Frames la remplace, et cette tâche se suit comme les autres.
        done(err, job, { what: 'une autre œuvre', wait: end + ' ; la Frame change d’œuvre…', refused: end + ' ; la Frame changera d’œuvre en mode Art' }, end);
        if (!err && !gone) afterHide(a);
      });
    });
  }

  function afterHide(a: Artwork): void {
    if (!src.count()) { arg.close(); return; }
    if (art === a) { open(Math.min(index, src.count() - 1), false); return; }
    // On a changé d'œuvre pendant la demande : seule sa place dans la liste a pu bouger.
    for (var i = 0; i < src.count(); i++) if (src.get(i) === art) index = i;
    paintHint();
  }

  function say(t: string): void { msg.textContent = t; }
  if (!tracker.busy()) tracker.say('');
  tracker.listen(say);
  say(tracker.text());
  open(index, false);

  return {
    el: root,
    onKey: function (k: Key): boolean {
      if (k === 'back') return false;
      if (k === 'left') move(-1);
      else if (k === 'right') move(1);
      else if (k === 'up' && focus > 0) { focus--; paintFocus(); }
      else if (k === 'down' && focus < buttons.length - 1) { focus++; paintFocus(); }
      else if (k === 'enter' && art) buttons[focus].run(art);
      return true;
    },
    suspend: dropImage,
    resume: function () { if (art) loadImage(art, art.pictureUrl || art.tileUrl); },
    destroy: function () { gone = true; dropImage(); }
  };
}
