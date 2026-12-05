// Section « Overseerr » des Réglages : adresse et clé API saisies au clavier à l'écran (disposition technique : majuscules,
// . - / : =), bouton « Tester ». La clé n'est jamais affichée hors saisie, ni passée à un message. Chargée avec le chunk Réglages.
import { Key } from '../../../tv-core/src/keys';
import { createKeyboard, Keyboard } from '../../../tv-core/src/keyboard';
import { ROW_H } from './model';
import { ScenesView } from './scenes';
import { RelaisDeps, Pairing, PairValues, startPairing } from './pairing';

export interface OverseerrSettings {
  url: string;                                                        // adresse enregistrée, sinon l'adresse par défaut
  key: string;                                                        // clé saisie dans les Réglages ; vide sinon
  packaged?: boolean;                                                 // vrai : le paquet fournit une clé (jamais transmise ici)
  onConfig: (url: string, key: string) => void;                       // le propriétaire persiste
  // key vide avec packaged : le propriétaire teste avec la clé du paquet.
  test: (url: string, key: string, cb: (err: Error | null, text?: string) => void) => void;   // texte du résultat, sans la clé
}

type Field = 'url' | 'key';
type Row = Field | 'phone' | 'test';

// Adresse saisie à la télécommande : espaces retirés, « https:// » ajouté sans schéma, pas de « / » final ; vide reste vide.
export function normalizeOverseerrUrl(v: string): string {
  var u = v.replace(/\s+/g, '');
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u.replace(/\/+$/, '');
}

// Libellés d'une section « adresse + secret + Tester » : Overseerr (clé API) et Art Frames (jeton d'appareil) partagent la vue.
export interface ServiceLabels {
  service: string;                // nom affiché (« Overseerr répond. »)
  urlPrompt: string;              // titre du clavier pour l'adresse
  keyName: string;                // nom de la ligne du secret
  keyPrompt: string;              // titre du clavier pour le secret
  missing: string;                // « Tester » sans adresse ou sans secret
  normalizeUrl: (v: string) => string;
}

var OVERSEERR_LABELS: ServiceLabels = {
  service: 'Overseerr', urlPrompt: 'Adresse d’Overseerr', keyName: 'Clé API',
  keyPrompt: 'Clé API (Overseerr › Paramètres › Général)', missing: 'Renseigne l’adresse et la clé.', normalizeUrl: normalizeOverseerrUrl
};

export function createOverseerrView(doc: Document, ov: OverseerrSettings, redraw: () => void, relais?: RelaisDeps): ScenesView {
  return createServiceView(doc, ov, OVERSEERR_LABELS, redraw, relais);
}

// relais : adresse du relais LAN (cimaise.v1 relaisUrl) ; absent = pas de ligne « Depuis le téléphone ».
export function createServiceView(doc: Document, ov: OverseerrSettings, lb: ServiceLabels, redraw: () => void, relais?: RelaisDeps): ScenesView {
  var url = ov.url, key = ov.key;
  var sel = 0, status = '', busy = false;
  var kb: Keyboard | null = null, kbBox: HTMLElement | null = null, field: Field = 'url';
  var ROWS: Row[] = relais && relais.url ? ['url', 'key', 'phone', 'test'] : ['url', 'key', 'test'];
  var pair: Pairing | null = null;

  // Fin d'appairage (valeurs reçues, expiration, erreur) : le QR disparaît, son message d'état éventuel reste affiché.
  function settlePair(): void {
    if (pair && !pair.active()) { if (pair.status()) status = pair.status(); pair = null; }
  }

  function startPhone(): void {
    status = '';
    pair = startPairing(doc, relais as RelaisDeps, lb.service, [
      { id: 'url', label: 'Adresse', placeholder: url || lb.normalizeUrl('serveur.maison.lan') },
      { id: 'key', label: lb.keyName, secret: true }
    ], received, function () { settlePair(); redraw(); });
    settlePair();
  }

  // Valeurs du téléphone : mêmes normalisations qu'au clavier, enregistrées, puis « Tester » (le secret n'est jamais affiché).
  function received(v: PairValues): void {
    url = lb.normalizeUrl(v.url || '');
    key = (v.key || '').replace(/\s+/g, '');
    ov.onConfig(url, key);
    sel = ROWS.indexOf('test');
    test();
  }

  function div(cls: string, text?: string): HTMLElement {
    var d = doc.createElement('div');
    d.className = cls;
    if (text) d.textContent = text;
    return d;
  }

  function startKeyboard(f: Field): void {
    field = f;
    var box = div('clavier');
    box.appendChild(div('etat', f === 'url' ? lb.urlPrompt : lb.keyPrompt));
    var host = div('clavier-zone');
    box.appendChild(host);
    kbBox = box;
    kb = createKeyboard({
      container: host, doc: doc, layout: 'technique', value: f === 'url' ? url : key,
      placeholder: f === 'url' ? lb.normalizeUrl('…') : lb.keyName,
      onSubmit: function (v) { endKeyboard(v); },
      onCancel: function () { endKeyboard(null); }
    });
    redraw();
  }

  function endKeyboard(v: string | null): void {
    if (kb) kb.destroy();
    kb = null; kbBox = null;
    if (v !== null) {
      if (field === 'url') url = lb.normalizeUrl(v);
      else key = v.replace(/\s+/g, '');
      status = '';
      ov.onConfig(url, key);
    }
    redraw();
  }

  function test(): void {
    if (!url || (!key && !ov.packaged)) { status = lb.missing; return; }
    if (busy) return;
    busy = true;
    status = 'Test en cours…';
    ov.test(url, key, function (err, text) {
      busy = false;
      status = err ? 'Échec : ' + err.message : text || lb.service + ' répond.';
      redraw();
    });
  }

  function render(): HTMLElement {
    if (kbBox) return kbBox;
    if (pair) return pair.render();
    var vue = div('vue'), list = div('liste');
    for (var i = 0; i < ROWS.length; i++) {
      var r = ROWS[i], on = i === sel, line = div('ligne' + (on ? ' focus' : ''));
      if (r === 'test') line.appendChild(div('nom', 'Tester la connexion'));
      else if (r === 'phone') line.appendChild(div('nom', 'Depuis le téléphone'));
      else {
        line.appendChild(div('nom', r === 'url' ? 'Adresse' : lb.keyName));
        line.appendChild(div('puce' + (on ? ' focus' : ''), r === 'url' ? (url || 'Non définie') : (key ? '••••••••' : ov.packaged ? 'Fournie par le paquet' : 'Non définie')));
      }
      line.style.top = i * ROW_H + 'px';
      list.appendChild(line);
    }
    list.style.height = ROWS.length * ROW_H + 'px';
    vue.appendChild(list);
    return vue;
  }

  function press(k: Key): boolean {
    if (kb) { kb.handleKey(k); return true; }   // clavier à l'écran : maître jusqu'à « valider » ou Retour
    if (pair) {                                 // QR à l'écran : seul Retour compte (arrête l'interrogation)
      if (k === 'back') { pair.stop(); pair = null; status = ''; redraw(); }
      return true;
    }
    if (k === 'up' || k === 'down') sel = Math.max(0, Math.min(ROWS.length - 1, sel + (k === 'up' ? -1 : 1)));
    else if (k === 'enter') {
      var r = ROWS[sel];
      if (r === 'test') test();
      else if (r === 'phone') startPhone();
      else { startKeyboard(r); return true; }
    } else if (k !== 'left' && k !== 'right') return false;
    redraw();
    return true;
  }

  return {
    render: render,
    press: press,
    status: function () { return kb ? '' : pair ? pair.status() : status; },
    editing: function () { return kb !== null; },
    menuOpen: function () { return pair !== null; },   // Retour arrête l'appairage au lieu de quitter la section
    open: function () {},
    close: function () { if (pair) { pair.stop(); pair = null; } }
  };
}
