import { applyIcon } from '../../../tv-core/src/icon';
import { Key } from '../../../tv-core/src/keys';
import { Panel } from '../../../tv-core/src/router/router';
import { AppEntry, DiscoveredApp, removeAt, moveItem, setTint, nextTint, addDiscovered, ROW_H, scrollOffset } from './model';
import { HomeMode, normalizeMode, normalizeTiles, TILES_CHOICES } from '../home/model';
import { fillIds } from '../catalog/model';
import { knownApp } from '../catalog/known-apps';
import { HaSettings, ScenesView, createScenesView } from './scenes';
import { OverseerrSettings, createOverseerrView } from './overseerr';
import { ArtFramesSettings, createArtFramesView } from './artframes';
import { WallpaperSettings, createWallpaperView } from './wallpaper';
import { RelaisDeps } from './pairing';

// Une ligne de la section « Apps intégrées » : l'état vient du registre (modules/), le propriétaire persiste.
export interface ModuleRow { id: string; name: string; enabled: boolean; hasSettings: boolean; }

export interface SettingsOptions {
  catalog: AppEntry[];
  // Appelé seulement quand l'utilisateur presse « Découvrir » ; échoue hors TV (DeviceError explicite).
  listInstalledApps: (ok: (apps: DiscoveredApp[]) => void, fail: (err: Error) => void) => void;
  onChange: (catalog: AppEntry[]) => void;   // le propriétaire persiste
  mode?: HomeMode;                           // affichage de l'accueil ; défaut : grille
  onMode?: (mode: HomeMode) => void;         // le propriétaire persiste
  tiles?: number;                            // tuiles à l'écran : 4 (défaut), 5 ou 6
  onTiles?: (n: number) => void;             // le propriétaire persiste
  modules?: ModuleRow[];                     // section « Apps intégrées » ; absente ou vide = ligne non proposée
  // Interrupteur Activé / Masqué ; le propriétaire persiste et peut renvoyer le catalogue visible à jour (la tuile d'un module apparaît ou disparaît).
  onModule?: (id: string, enabled: boolean) => AppEntry[] | void;
  onModuleSettings?: (id: string) => void;   // réglages propres d'un module autre que Scènes (ex. Plex) : le propriétaire les ouvre
  ha?: HaSettings;                           // réglages du module Scènes (Home Assistant), ouverts depuis « Apps intégrées »
  ov?: OverseerrSettings;                    // réglages du module Overseerr (adresse, clé, test), ouverts depuis « Apps intégrées »
  af?: ArtFramesSettings;                    // réglages du module Art Frames (adresse, jeton, test), ouverts depuis « Apps intégrées »
  wp?: WallpaperSettings;                    // section « Fond d'écran » (Unsplash) ; absente sans clé = ligne non proposée
  relais?: RelaisDeps;                       // relais LAN (cimaise.v1 relaisUrl) : ligne « Depuis le téléphone » ; absent = pas de ligne
  moduleEnabled?: (id: string) => boolean;   // état relu en quittant les réglages d'un module (la saisie peut le rendre « configuré »)
  onClose: () => void;
  doc?: Document;
}

// Même langage que le Dock v2 : fond #0b0b0d, Outfit 300/500, tuiles de teinte, anneau blanc 6 px statique
// au focus, scale 1.1 (transform seul). Aucun flou, aucune image sauf l'icône d'une app qui en a une.
var CSS =
  '.reglages{position:absolute;left:0;top:0;width:1920px;height:1080px;background:#0b0b0d;color:#fff;font-family:Outfit,sans-serif;overflow:hidden}' +
  '.reglages h1{margin:72px 0 0 120px;font-size:56px;font-weight:300}' +
  '.reglages .vue{position:absolute;left:120px;top:190px;width:1200px;height:756px;overflow:hidden}' +
  '.reglages .liste{position:absolute;left:0;top:0;width:1200px}' +
  '.reglages .ligne{position:absolute;left:0;width:1200px;box-sizing:border-box;display:flex;align-items:center;height:96px;padding:0 24px;border-radius:28px;font-size:34px;font-weight:300;color:rgba(255,255,255,.7)}' +
  '.reglages .ligne.focus{background:rgba(255,255,255,.1);color:#fff}' +
  '.reglages .ligne.saisie{background:rgba(255,255,255,.2)}' +
  '.reglages .tuile{width:112px;height:64px;margin-right:28px;border-radius:16px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:20px;line-height:1.1;font-weight:500;overflow:hidden}' +
  '.reglages .tuile img{width:80%;height:80%;object-fit:contain}' +
  '.reglages .nom{flex:1;min-width:0}' +
  '.reglages .nom .desc{margin-top:6px;font-size:22px;color:rgba(255,255,255,.5);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.reglages .puce{margin-left:16px;padding:10px 24px;border-radius:24px;font-size:26px;font-weight:500;background:rgba(255,255,255,.08)}' +
  '.reglages .puce.focus{background:rgba(255,255,255,.9);color:#111;transform:scale(1.1)}' +
  '.reglages .bouton{font-weight:500;color:#fff}' +
  '.reglages .etat{position:absolute;left:120px;bottom:72px;font-size:28px;font-weight:300;color:rgba(255,255,255,.6)}' +
  '.reglages .titre-section{position:absolute;left:24px;height:96px;display:flex;align-items:center;font-size:26px;font-weight:500;color:rgba(255,255,255,.5)}' +
  '.reglages .ligne.titre{height:64px;padding-top:16px;font-size:26px;font-weight:500;color:rgba(255,255,255,.5);background:none;pointer-events:none}' +
  '.reglages .ligne.titre .puce{background:none;font-size:22px;font-weight:300;color:rgba(255,255,255,.4)}' +
  '.reglages .ligne.choisie{background:rgba(255,255,255,.06);box-shadow:inset 6px 0 0 rgba(255,255,255,.5);color:#fff}' +
  '.reglages .ligne.choisie.focus{background:rgba(255,255,255,.14)}' +
  '.reglages .deja{font-size:26px;color:rgba(255,255,255,.5)}' +
  '.reglages .clavier-zone{position:absolute;left:120px;top:190px}' +   // clavier à l'écran (Scènes, Overseerr) sous le titre
  '.reglages .rang{width:48px;font-size:28px;font-weight:500;color:rgba(255,255,255,.5)}' +
  // « Depuis le téléphone » : QR (SVG du relais, net à toute taille) et code, sans animation.
  '.reglages .appairage{position:absolute;left:120px;top:190px;display:flex;align-items:center}' +
  '.reglages .appairage .qr{width:480px;height:480px;border-radius:24px;background:#fff}' +
  '.reglages .appairage .texte{margin-left:72px;width:880px}' +
  '.reglages .appairage .consigne{font-size:40px;font-weight:300}' +
  '.reglages .appairage .code{margin:32px 0;font-size:96px;font-weight:500;letter-spacing:12px}' +
  '.reglages .appairage .aide{font-size:28px;font-weight:300;color:rgba(255,255,255,.6)}' +
  '.reglages .champ{flex:none;width:720px;height:64px;box-sizing:border-box;padding:0 24px;border:0;border-radius:20px;background:#fff;color:#111;font:500 30px Outfit,sans-serif}';

var CHIPS = ['Couleur', 'Déplacer', 'Retirer'];

function monogram(name: string): string { return name ? name.charAt(0).toUpperCase() : '?'; }

export function createSettings(opts: SettingsOptions): Panel {
  var doc = opts.doc || document;
  var catalog = opts.catalog.slice(0);
  var found: DiscoveredApp[] = [];
  var mode: HomeMode = normalizeMode(opts.mode);
  var tiles = normalizeTiles(opts.tiles);
  var view: ScenesView | null = null;   // réglages d'un module (Scènes, Overseerr) ouverts
  var viewTitle = '';
  var mods = (opts.modules || []).map(function (m) { return { id: m.id, name: m.name, enabled: m.enabled, hasSettings: m.hasSettings }; });
  var modView = false;                  // section « Apps intégrées » ouverte
  var modRow = 0, modChip = 0;          // module focalisé ; 0 = interrupteur, 1 = Réglages
  var lead = opts.wp ? 1 : 0;   // ligne « Fond d'écran » tout en haut : décale la liste d'une ligne
  var row = 0;      // -4 = Fond d'écran ; -3 = Apps intégrées ; -2 = affichage de l'accueil ; -1 = tuiles à l'écran ; 0 = bouton Découvrir ; 1..n = catalogue ; ensuite apps découvertes
  var chip = 0;
  var grabbed = false;
  var status = '';
  var offset = 0;   // défilement de la liste, en px

  var style = doc.createElement('style');
  style.textContent = CSS;
  (doc.head || doc.createElement('head')).appendChild(style);

  var el = doc.createElement('div');
  el.className = 'reglages';

  function div(cls: string, text?: string): HTMLElement {
    var d = doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    return d;
  }

  function tile(name: string, tint: string | null, icon?: string): HTMLElement {
    var t = div('tuile');
    var k = knownApp(name);
    if (k && k.logoUrl) t.style.background = k.bg;
    else if (tint) t.style.background = tint;
    // Sans logo large : le nom, jamais l'icône carrée de la TV (sauf app sans nom).
    if (k && k.logoUrl) applyIcon(doc, t, icon || '', name, monogram(name), k.logoUrl);
    else if (name) t.textContent = name;
    else applyIcon(doc, t, icon || '', '', monogram(name));
    return t;
  }

  function rowCount(): number { return 1 + catalog.length + found.length; }

  // Ligne sélectionnable -> position dans la liste (le titre de section occupe une ligne non sélectionnable).
  function posOf(r: number): number {
    return r + 3 + lead + (found.length && r > catalog.length ? 1 : 0);
  }
  function totalPos(): number { return 4 + lead + catalog.length + (found.length ? 1 + found.length : 0); }

  function absRow(node: HTMLElement, pos: number): HTMLElement {
    node.style.top = pos * ROW_H + 'px';
    return node;
  }

  // Fenêtrage : seules les lignes visibles (± 1) existent dans le DOM, même avec ~300 apps découvertes.
  function render(): void {
    while (el.firstChild) el.removeChild(el.firstChild);
    var h = doc.createElement('h1');
    h.textContent = view ? viewTitle : modView ? 'Apps intégrées' : 'Réglages';
    el.appendChild(h);
    if (view) {
      el.appendChild(view.render());
      if (view.status()) el.appendChild(div('etat', view.status()));
      return;
    }
    if (modView) { el.appendChild(modList()); return; }
    offset = row <= 0 ? 0 : scrollOffset(offset, posOf(row), totalPos()); // la section Accueil et Découvrir restent en haut
    var vue = div('vue'), list = div('liste');
    list.style.transform = 'translateY(' + (offset ? -offset : 0) + 'px)';
    var total = totalPos();
    var from = Math.max(-3 - lead, Math.floor(offset / ROW_H) - 5 - lead), to = Math.min(total - 4 - lead, Math.ceil(offset / ROW_H) + 7 - lead); // pos = position visuelle - 3 - lead
    var inCat: { [id: string]: boolean } = {};
    for (var q = 0; q < catalog.length; q++) if (catalog[q].id) inCat[catalog[q].id] = true;
    for (var pos = from; pos <= to; pos++) {
      if (pos === -4) {
        var wl = div('ligne bouton' + (row === -4 ? ' focus' : ''));
        wl.appendChild(div('nom', 'Fond d’écran'));
        list.appendChild(absRow(wl, 0));
      } else if (pos === -3) {
        if (!mods.length) continue; // aucun module intégré : la ligne n'existe pas
        var sl = div('ligne bouton' + (row === -3 ? ' focus' : ''));
        sl.appendChild(div('nom', 'Apps intégrées'));
        list.appendChild(absRow(sl, lead));
      } else if (pos === -2) {
        var ml = div('ligne bouton' + (row === -2 ? ' focus' : ''));
        ml.appendChild(div('nom', 'Affichage de l’accueil'));
        ml.appendChild(div('puce' + (row === -2 ? ' focus' : ''), mode === 'grille' ? 'Grille' : 'Une rangée'));
        list.appendChild(absRow(ml, 1 + lead));
      } else if (pos === -1) {
        var tl = div('ligne bouton' + (row === -1 ? ' focus' : ''));
        tl.appendChild(div('nom', 'Tuiles à l’écran'));
        tl.appendChild(div('puce' + (row === -1 ? ' focus' : ''), '' + tiles));
        list.appendChild(absRow(tl, 2 + lead));
      } else if (pos === 0) {
        list.appendChild(absRow(div('ligne bouton' + (row === 0 ? ' focus' : ''), 'Découvrir les apps installées'), 3 + lead));
      } else if (pos <= catalog.length) {
        var i = pos - 1, on = row === pos;
        var line = div('ligne' + (on ? ' focus' : '') + (on && grabbed ? ' saisie' : ''));
        line.appendChild(tile(catalog[i].name, catalog[i].tint, catalog[i].icon));
        line.appendChild(div('nom', catalog[i].name));
        for (var c = 0; c < CHIPS.length; c++) {
          if (on) line.appendChild(div('puce' + (chip === c ? ' focus' : ''), CHIPS[c]));
        }
        list.appendChild(absRow(line, pos + 3 + lead));
      } else if (pos === catalog.length + 1) {
        list.appendChild(absRow(div('titre-section', 'Apps installées'), pos + 3 + lead));
      } else {
        var f = pos - catalog.length - 2, fon = row === catalog.length + 1 + f;
        var fl = div('ligne' + (fon ? ' focus' : ''));
        fl.appendChild(tile(found[f].name, null, found[f].icon));
        var fk = knownApp(found[f].name), nom = div('nom', fk ? undefined : found[f].name);
        if (fk) { nom.appendChild(div('', found[f].name)); nom.appendChild(div('desc', fk.desc)); }
        fl.appendChild(nom);
        if (inCat[found[f].id]) fl.appendChild(div('deja', 'Au catalogue'));
        else if (fon) fl.appendChild(div('puce focus', 'Ajouter'));
        list.appendChild(absRow(fl, pos + 3 + lead));
      }
    }
    list.style.height = total * ROW_H + 'px';
    vue.appendChild(list);
    el.appendChild(vue);
    if (status) el.appendChild(div('etat', status));
  }

  // Section « Apps intégrées » : une ligne par module, interrupteur Activé / Masqué et accès à ses réglages propres.
  function modList(): HTMLElement {
    var vue = div('vue'), list = div('liste');
    for (var i = 0; i < mods.length; i++) {
      var on = i === modRow, line = div('ligne' + (on ? ' focus' : ''));
      line.appendChild(div('nom', mods[i].name));
      if (on && mods[i].hasSettings) line.appendChild(div('puce' + (modChip === 1 ? ' focus' : ''), 'Réglages'));
      line.appendChild(div('puce' + (on && modChip === 0 ? ' focus' : ''), mods[i].enabled ? 'Activé' : 'Masqué'));
      list.appendChild(absRow(line, i));
    }
    list.style.height = mods.length * ROW_H + 'px';
    vue.appendChild(list);
    return vue;
  }

  function pressMods(k: Key): boolean {
    var m = mods[modRow];
    if (k === 'back') { modView = false; }
    else if (k === 'up' || k === 'down') { modRow = Math.max(0, Math.min(mods.length - 1, modRow + (k === 'up' ? -1 : 1))); modChip = 0; }
    else if (k === 'left' || k === 'right') { modChip = k === 'right' && m.hasSettings ? 1 : 0; }
    else if (k === 'enter') {
      if (modChip === 0) {
        m.enabled = !m.enabled;
        var next = opts.onModule ? opts.onModule(m.id, m.enabled) : undefined;
        if (next) catalog = next.slice(0);
      }
      else if (m.id === 'scenes' && opts.ha) openScenes();
      else if (m.id === 'overseerr' && opts.ov) openOverseerr();
      else if (m.id === 'artframes' && opts.af) openArtFrames();
      else if (opts.onModuleSettings) opts.onModuleSettings(m.id);
    } else return false;
    render();
    return true;
  }

  function toggleMode(): void {
    mode = mode === 'grille' ? 'rangee' : 'grille';
    if (opts.onMode) opts.onMode(mode);
  }

  // Un pas dans 4 / 5 / 6 (borné) ; Entrée avance et revient à 4 après 6.
  function stepTiles(d: number, wrap: boolean): void {
    var i = TILES_CHOICES.indexOf(tiles) + d;
    if (i >= TILES_CHOICES.length) i = wrap ? 0 : TILES_CHOICES.length - 1;
    if (i < 0) i = 0;
    if (TILES_CHOICES[i] === tiles) return;
    tiles = TILES_CHOICES[i];
    if (opts.onTiles) opts.onTiles(tiles);
  }

  function changed(): void { opts.onChange(catalog.slice(0)); }

  function discover(): void {
    status = 'Recherche des apps installées…';
    opts.listInstalledApps(
      function (apps) {
        var filled = fillIds(catalog, apps);
        var n = 0;
        for (var i = 0; i < filled.length; i++) if (filled[i] !== catalog[i]) n++;
        if (n) { catalog = filled; changed(); }
        found = apps;
        status = n ? n + (n > 1 ? ' ID complétés.' : ' ID complété.') : apps.length ? '' : 'Aucune app trouvée.';
        row = 0;
        render();
      },
      function (err) { status = err.message; found = []; render(); }
    );
    render();
  }

  function openScenes(): void {
    if (!opts.ha) return;
    view = createScenesView(doc, opts.ha, render, opts.relais);
    viewTitle = 'Scènes';
    view.open();
    render();
  }

  function openOverseerr(): void {
    if (!opts.ov) return;
    view = createOverseerrView(doc, opts.ov, render, opts.relais);
    viewTitle = 'Overseerr';
    render();
  }

  function openArtFrames(): void {
    if (!opts.af) return;
    view = createArtFramesView(doc, opts.af, render, opts.relais);
    viewTitle = 'Art Frames';
    render();
  }

  function openWallpaper(): void {
    if (!opts.wp) return;
    view = createWallpaperView(doc, opts.wp, render);
    viewTitle = 'Fond d’écran';
    view.open();
    render();
  }

  // Retour depuis les réglages d'un module : l'interrupteur reflète l'état enregistré (saisir la clé peut activer le module).
  function closeView(): void {
    if (view && view.close) view.close();   // arrête l'interrogation du relais si un QR était affiché
    view = null;
    if (opts.moduleEnabled) for (var i = 0; i < mods.length; i++) mods[i].enabled = opts.moduleEnabled(mods[i].id);
  }

  function clampRow(): void {
    if (row >= rowCount()) row = rowCount() - 1;
    var min = opts.wp ? -4 : mods.length ? -3 : -2;
    if (row < min) row = min;
  }

  function press(k: Key): boolean {
    var idx = row - 1; // index dans le catalogue si 1 ≤ row ≤ n
    var inCatalog = row >= 1 && row <= catalog.length;
    if (view) {
      // Retour : referme le champ de saisie, sinon la section ; le reste est géré par la section.
      if (k === 'back' && !view.editing() && !view.menuOpen()) { closeView(); render(); return true; }
      var wasEditing = view.editing();
      var handled = view.press(k);
      // Pendant la saisie, pas de reconstruction : le champ garderait son focus et le clavier à l'écran resterait ouvert.
      if (wasEditing && view.editing()) return handled;
      render();
      return handled;
    }
    if (modView) return pressMods(k);
    if (k === 'back') {
      if (grabbed) grabbed = false; else opts.onClose();
      render();
      return true;
    }
    if (grabbed) {
      if (k === 'up' || k === 'down') {
        var moved = moveItem(catalog, idx, k === 'up' ? -1 : 1);
        if (moved[idx] !== catalog[idx]) { catalog = moved; row += k === 'up' ? -1 : 1; changed(); }
      } else if (k === 'enter') grabbed = false;
      render();
      return true;
    }
    if (k === 'up' || k === 'down') {
      row += k === 'up' ? -1 : 1;
      if (row === -3 && !mods.length) row += k === 'up' ? -1 : 1;   // pas de modules : la ligne n'existe pas
      clampRow();
      chip = 0;
    } else if (k === 'left' || k === 'right') {
      if (row === -2) toggleMode();
      else if (row === -1) stepTiles(k === 'left' ? -1 : 1, false);
      else if (inCatalog) chip = Math.max(0, Math.min(CHIPS.length - 1, chip + (k === 'left' ? -1 : 1)));
    } else if (k === 'enter') {
      if (row === -4) { openWallpaper(); return true; }
      if (row === -3) { modView = true; modRow = 0; modChip = 0; render(); return true; }
      if (row === -2) { toggleMode(); render(); return true; }
      if (row === -1) { stepTiles(1, true); render(); return true; }
      if (row === 0) { discover(); return true; }
      if (inCatalog) {
        if (chip === 0) { catalog = setTint(catalog, idx, nextTint(catalog[idx].tint)); changed(); }
        else if (chip === 1) grabbed = true;
        else { catalog = removeAt(catalog, idx); chip = 0; clampRow(); changed(); }
      } else {
        var app = found[row - 1 - catalog.length];
        var before = catalog.length;
        catalog = addDiscovered(catalog, app);
        if (catalog.length !== before) { row++; changed(); } // le catalogue grandit d'une ligne : le focus reste sur l'app
        clampRow();
      }
    } else return false;
    render();
    return true;
  }

  render();
  return {
    el: el,
    onKey: press,
    destroy: function () { closeView(); if (style.parentNode) style.parentNode.removeChild(style); }
  };
}
