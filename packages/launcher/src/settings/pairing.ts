// « Depuis le téléphone » : la TV demande un appairage au relais LAN (server/relais), affiche le QR et le code, puis interroge
// le relais toutes les 2 s jusqu'à recevoir les valeurs saisies sur le téléphone (une seule fois), l'expiration, ou l'arrêt
// (sortie de la vue, Retour). XHR à rappels injecté (pas de Promise sur Tizen 5). Le secret de la TV et les valeurs reçues
// ne sont jamais affichés ni journalisés : les messages d'état sont des textes fixes. Chargé avec le chunk Réglages.
import { Http } from '../../../widgets/src/ha';

export interface RelaisDeps {
  url: string;                                                  // adresse du relais (cimaise.v1 relaisUrl), sans « / » final
  http: Http;
  timers?: { set: (fn: () => void, ms: number) => any; clear: (id: any) => void; now: () => number };   // tests
}

export interface PairField { id: string; label: string; secret?: boolean; placeholder?: string; }
export type PairValues = { [id: string]: string };

export interface Pairing {
  render(): HTMLElement;
  status(): string;
  active(): boolean;      // vrai tant que le QR est à l'écran (demande ou interrogation en cours)
  stop(): void;           // idempotent : coupe le minuteur et la requête en cours
}

export var POLL_MS = 2000;
var TIMEOUT_MS = 5000;

export function relaisBase(url: string): string { return url.replace(/\s+/g, '').replace(/\/+$/, ''); }

export function startPairing(doc: Document, deps: RelaisDeps, service: string, fields: PairField[],
                             onValues: (v: PairValues) => void, redraw: () => void): Pairing {
  var base = relaisBase(deps.url);
  var t = deps.timers || {
    set: function (fn: () => void, ms: number) { return setTimeout(fn, ms); },
    clear: function (id: any) { clearTimeout(id); },
    now: function () { return Date.now(); }
  };
  var on = true, code = '', secret = '', deadline = 0, timer: any = null, req: { abort(): void } | null = null;
  var status = 'Demande au relais…';

  function end(msg: string): void {
    stop();
    status = msg;
    redraw();
  }

  function stop(): void {
    on = false;
    if (timer !== null) { t.clear(timer); timer = null; }
    var r = req;
    req = null;
    if (r) r.abort();
  }

  function send(method: string, path: string, body: string | undefined, cb: (status: number, text: string) => void): void {
    var headers: { [k: string]: string } = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    var r = deps.http({ method: method, url: base + path, headers: headers, body: body, timeoutMs: TIMEOUT_MS }, function (err, res) {
      req = null;
      if (!on) return;
      cb(err || !res ? 0 : res.status, res ? res.body : '');
    });
    if (on && r) req = r;
  }

  function parse(text: string): any { try { return JSON.parse(text); } catch (e) { return null; } }

  function schedule(): void {
    if (!on) return;
    timer = t.set(function () { timer = null; poll(); }, POLL_MS);
  }

  function poll(): void {
    if (!on) return;
    if (t.now() >= deadline) { end('Code expiré : relance « Depuis le téléphone ».'); return; }
    send('GET', '/api/pair/' + code + '?s=' + encodeURIComponent(secret), undefined, function (st, text) {
      if (st === 200) {
        var d = parse(text), v = d && d.values;
        if (!v || typeof v !== 'object') { end('Relais : réponse illisible.'); return; }
        var out: PairValues = {};
        for (var i = 0; i < fields.length; i++) out[fields[i].id] = typeof v[fields[i].id] === 'string' ? v[fields[i].id] : '';
        stop();
        status = '';
        onValues(out);
        redraw();
        return;
      }
      if (st === 404) { end('Code expiré : relance « Depuis le téléphone ».'); return; }
      if (st === 403) { end('Relais : appairage refusé.'); return; }
      schedule();   // 204 (rien encore), 429, panne passagère : on réessaie jusqu'à l'expiration
    });
  }

  send('POST', '/api/pair', JSON.stringify({ service: service, fields: fields }), function (st, text) {
    var d = st === 200 ? parse(text) : null;
    if (!d || typeof d.code !== 'string' || !/^[A-Z0-9]{6}$/.test(d.code) || typeof d.tvSecret !== 'string') {
      end(st ? 'Relais : demande refusée (' + st + ').' : 'Relais injoignable.');
      return;
    }
    code = d.code; secret = d.tvSecret;
    deadline = t.now() + (typeof d.expiresIn === 'number' && d.expiresIn > 0 ? d.expiresIn : 600) * 1000;
    status = '';
    schedule();
    redraw();
  });

  function div(cls: string, text?: string): HTMLElement {
    var e = doc.createElement('div');
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function render(): HTMLElement {
    var box = div('appairage');
    if (code && on) {
      var img = doc.createElement('img');
      img.className = 'qr';
      img.setAttribute('alt', '');
      img.setAttribute('src', base + '/api/pair/' + code + '/qr.svg');
      box.appendChild(img);
      var txt = div('texte');
      txt.appendChild(div('consigne', 'Scanne avec ton téléphone'));
      txt.appendChild(div('code', code));
      txt.appendChild(div('aide', 'Vérifie ce code sur le téléphone, puis remplis le formulaire. Retour pour annuler.'));
      box.appendChild(txt);
    }
    return box;
  }

  return {
    render: render,
    status: function () { return status; },
    active: function () { return on; },
    stop: stop
  };
}
