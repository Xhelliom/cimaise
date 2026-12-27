// Écran Art Frames (packages/artframes/src/ui/home.ts), fiche d'une œuvre (artwork.ts), grille d'une playlist (playlist.ts, grid.ts) : en tête
// (radio comprise), rangées Ma sélection, Playlists, Découvertes et Écrans, OK = la fiche, puis afficher et suivi de la tâche,
// Garder et Ne plus montrer sans recharger, « Revenir à l'automatique », Retour sans rien envoyer, vignettes en blob: libérées. Transport, vignettes,
// Onglet Explorer (explorer.ts, filter.ts) : contre la maquette de l'API (scripts/dev), 9000 œuvres. Minuteries et DOM factices, nourris des réponses enregistrées sur art-frames (mocks/artframes/api.json).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

let U, X, createArtframesMock;
before(async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'af-ui-')), 'ui.cjs');
  await build({ entryPoints: ['packages/artframes/src/ui/home.ts'], bundle: true, format: 'cjs', target: 'es2017', outfile: out, logLevel: 'warning' });
  U = createRequire(import.meta.url)(out);
  // Explorer dans son propre bundle, comme sur la TV (explorer.js).
  const ex = out.replace('ui.cjs', 'explorer.cjs');
  await build({ entryPoints: ['packages/artframes/src/ui/explorer.ts'], bundle: true, format: 'cjs', target: 'es2017', outfile: ex, logLevel: 'warning' });
  X = createRequire(import.meta.url)(ex);
  ({ createArtframesMock } = await import('../scripts/dev/server.mjs'));
});

const FX = JSON.parse(readFileSync('mocks/artframes/api.json', 'utf8'));
const CFG = { url: 'http://af.test:8765', token: 'FAKE-TOKEN' };
const [BLUE, RED] = FX.artworks.body.artworks;
const OPEN = 5;   // requêtes de l'ouverture

function fakeDoc() {
  const mk = (tag) => {
    const attrs = {};
    const el = {
      tag, children: [], parent: null, className: '', textContent: '', style: {},
      classList: {
        add: (c) => { if (!el.className.split(' ').includes(c)) el.className = (el.className + ' ' + c).trim(); },
        remove: (c) => { el.className = el.className.split(' ').filter((x) => x !== c).join(' '); },
      },
      appendChild(c) { c.parent = el; el.children.push(c); return c; },
      removeChild(c) { el.children.splice(el.children.indexOf(c), 1); c.parent = null; return c; },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => (k in attrs ? attrs[k] : null),
      removeAttribute: (k) => { delete attrs[k]; },
    };
    return el;
  };
  return { createElement: mk };
}
const all = (n, out = []) => { out.push(n); n.children.forEach((c) => all(c, out)); return out; };
const byClass = (n, cls) => all(n).filter((x) => (x.className || '').split(' ').includes(cls));
const text = (root, cls) => byClass(root, cls)[0].textContent;
const rec = (name) => ({ status: FX[name].status, body: JSON.stringify(FX[name].body) });

// Faux Art Frames : routes surchargeables par « MÉTHODE chemin » ; réponses retenues jusqu'à flush().
function fakeHttp(over = {}) {
  const calls = [], pending = [];
  const routes = {
    'GET /state': rec('state'), 'GET /artworks': rec('artworks'), 'GET /layouts': rec('layouts'),
    'GET /playlists': rec('playlists'), 'GET /discoveries': { status: 200, body: '{"artworks":[],"next_cursor":null}' },
    'POST /show': rec('show'), 'GET /jobs': rec('job-shown'), 'POST /resume': rec('resume'),
    'GET /playlist-artworks': ({ url }) => rec('playlist-artworks' + ({ 'aj-fleur-24': '-2', 'aj-fleur-48': '-3' }[(url.split('cursor=')[1])] || '')),
    'POST /keep': rec('keep'), 'POST /hide': rec('hide'), 'POST /radio': rec('radio'), ...over
  };
  const http = (req, cb) => {
    calls.push(req);
    const path = req.url.replace(CFG.url + '/api/v1', '').replace(/[?/][^/]*$/, (m) => (m.charAt(0) === '?' ? '' : m));
    const act = /\/artworks\/[^/]+\/(keep|hide)$/.exec(req.url);
    const key = act ? req.method + ' /' + act[1] : req.method + ' ' + (path.startsWith('/jobs') ? '/jobs' : path.replace(/\?.*$/, ''));
    let r = routes[/kind=discovery/.test(req.url) ? 'GET /discoveries' : /\/playlists\/[^/]+\/artworks/.test(req.url) ? 'GET /playlist-artworks' : key];
    if (typeof r === 'function') r = r(req);
    if (Array.isArray(r)) r = r.length > 1 ? r.shift() : r[0];
    let live = true;
    pending.push(() => { if (live) cb(null, r || { status: 404, body: '{"status":"not-found"}' }); });
    return { abort() { live = false; } };
  };
  return { http, calls, flush: () => { while (pending.length) pending.splice(0).forEach((f) => f()); } };
}

function fakeTiles() {
  const asked = [], pending = [], revoked = [];
  let n = 0;
  const tiles = (cfg, url, cb) => { asked.push({ url, token: cfg.token }); let live = true; pending.push(() => live && cb(null, 'blob:' + (++n))); return { abort() { live = false; } }; };
  return { tiles, asked, revoked, flush: () => pending.splice(0).forEach((f) => f()) };
}

function fakeTimers() {
  const q = [];
  return { setTimeout: (f, ms) => { q.push({ f, ms }); return q.length; }, clearTimeout: (id) => { if (q[id - 1]) q[id - 1].f = null; }, run: () => q.splice(0).forEach((t) => t.f && t.f()), q };
}

function open(opts = {}) {
  const f = opts.http || fakeHttp(opts.routes), t = fakeTiles(), timers = fakeTimers(), doc = fakeDoc();
  // Routeur réduit à sa pile : mêmes appels suspend, resume et destroy que tv-core.
  const stack = [];
  const nav = {
    push: (x) => { stack[stack.length - 1].suspend(); stack.push(x); },
    pop: () => { stack.pop().destroy(); stack[stack.length - 1].resume(); },
  };
  const p = U.createArtFramesPanel({ http: f.http, tiles: opts.tiles || t.tiles, timers, doc, config: opts.config || (() => CFG), artMode: opts.artMode !== false, nav, explorer: opts.explorer || { get: (ok) => ok(X) } });
  stack.push(p);
  const top = () => stack[stack.length - 1];
  const key = (...ks) => ks.forEach((k) => { if (!top().onKey(k) && k === 'back') nav.pop(); });
  return { p, f, t, timers, root: p.el, key, top, stack };
}
const tabs = (root) => byClass(root, 'af-tab').map((t) => t.textContent + t.className.replace('af-tab', ''));
const buttons = (root) => byClass(root, 'afw-btn').map((b) => b.textContent);
const focused = (root) => byClass(root, 'afw-btn').filter((b) => b.className.includes('focus')).map((b) => b.textContent);
const list = (name, kind) => ({ status: 200, body: JSON.stringify({ next_cursor: null, artworks: FX[name].body.artworks.map((a) => ({ ...a, ...(kind ? { kind } : {}) })) }) });
const posts = (f) => f.calls.filter((c) => c.method === 'POST');
const body = (call) => JSON.parse(call.body);

const FOUND = { 'GET /discoveries': list('artworks-discovery') };
const labels = (root, cls) => byClass(byClass(root, cls)[0], 'vlabel').map((l) => l.textContent);
const titles = (root) => byClass(root, 'af-row').filter((r) => r.style.display !== 'none').map((r) => byClass(r, 'af-t')[0].textContent);
const activeRow = (root) => byClass(root, 'af-row').filter((r) => byClass(r, 'on').some((x) => x.className === 'af-box on')).map((r) => byClass(r, 'af-t')[0].textContent)[0];
const hhmm = (iso) => { const d = new Date(iso); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

test('ouverture : état et quatre listes demandés avec le jeton ; en tête ce que la Frame montre et la pastille', () => {
  const { f, root } = open({ routes: FOUND });
  assert.deepEqual(f.calls.map((c) => c.method + ' ' + c.url.replace(CFG.url + '/api/v1', '')), [
    'GET /state?tv=main', 'GET /artworks', 'GET /playlists', 'GET /artworks?kind=discovery', 'GET /layouts']);
  assert.ok(f.calls.every((c) => c.headers.Authorization === 'Bearer FAKE-TOKEN'));
  assert.equal(text(root, 'af-now'), 'Chargement…');
  f.flush();
  assert.equal(text(root, 'af-now'), 'Blue');
  assert.equal(text(root, 'af-mode'), 'Sur la Frame');
  assert.equal(text(root, 'af-pill'), 'Revenir à l’automatique');
  assert.deepEqual(titles(root), ['Ma sélection', 'Playlists', 'Découvertes', 'Écrans']);
  assert.equal(text(byClass(root, 'af-mine')[0], 'af-n'), '2 œuvres');
  assert.equal(text(byClass(root, 'af-found')[0], 'af-n'), 'À garder ou à écarter');
  assert.deepEqual(byClass(byClass(root, 'af-found')[0], 'vsub').map((l) => l.textContent), ['Claude Monet', 'Harald Sohlberg']);
});

test('Découvertes : cachée s’il n’y en a pas ; Bas passe alors de Playlists à Écrans', () => {
  const { f, root, key } = open();
  assert.deepEqual(titles(root), ['Ma sélection', 'Playlists', 'Écrans'], 'cachée pendant le chargement');
  f.flush();
  assert.deepEqual(titles(root), ['Ma sélection', 'Playlists', 'Écrans']);
  key('down', 'down');
  assert.equal(activeRow(root), 'Écrans');
  key('down');
  assert.equal(activeRow(root), 'Écrans', 'dernière rangée');
});

test('les rangées défilent vers le bas (transform), la rangée d’avant reste au-dessus de la rangée active', () => {
  const { f, root, key } = open({ routes: FOUND });
  f.flush();
  const y = () => byClass(root, 'af-rows')[0].style.transform;
  assert.equal(y(), 'translate3d(0,0px,0)');
  key('down');
  assert.equal(y(), 'translate3d(0,0px,0)');
  key('down');
  assert.equal(y(), 'translate3d(0,-370px,0)');
  key('down');
  assert.equal(y(), 'translate3d(0,-740px,0)');
  key('up', 'up', 'up', 'up');
  assert.equal(y(), 'translate3d(0,0px,0)');
  assert.deepEqual(tabs(root), ['Chez moi on focus', 'Explorer']);
});

test('Ma sélection : nombre connu seulement une fois la dernière page lue', () => {
  const page = (n, next) => ({ status: 200, body: JSON.stringify({ next_cursor: next, artworks: Array.from({ length: n }, (_, k) => ({ id: (next || 'z') + k, title: 'x', tile_url: '' })) }) });
  const { f, root, key } = open({ routes: { 'GET /artworks': [page(24, 'c2'), page(18, null)] } });
  f.flush();
  const n = () => text(byClass(root, 'af-mine')[0], 'af-n');
  assert.equal(n(), '');
  for (let i = 0; i < 20; i++) key('right');
  f.flush();
  assert.equal(n(), '42 œuvres');
});

test('Playlists : Découverte d’abord, « Pas encore prête » dit, « En cours » sur celle de la Frame', () => {
  const { f, root } = open({ routes: { 'GET /state': rec('state-playlist') } });
  f.flush();
  const row = byClass(root, 'af-lists')[0];
  assert.deepEqual(labels(root, 'af-lists'), ['Découverte', 'Noel', 'fleurs', 'Hiver']);
  assert.deepEqual(byClass(row, 'vsub').map((l) => l.textContent), ['Proche de vos goûts', 'Pas encore prête']);
  assert.deepEqual(byClass(row, 'vbadge').map((b) => [b.textContent, b.parent.children[1].textContent]), [['En cours', 'fleurs']]);
  assert.equal(text(root, 'af-now'), 'Irises — Vincent van Gogh');
  assert.equal(text(root, 'af-mode'), 'Sur la Frame · playlist « fleurs » jusqu’à ' + hhmm(FX['state-playlist'].body.pause.until));
});

// Ouvre la playlist « fleurs » (56 œuvres, trois pages).
const flowers = (opts) => { const o = open(opts); o.f.flush(); o.key('down', 'right', 'right', 'enter'); o.f.flush(); return o; };
const btns = (root) => byClass(root, 'afg-btn').map((b) => [b.textContent, b.className.includes('focus')]);
const cell = (root) => byClass(root, 'vtile').filter((x) => x.className.includes('focus')).map((x) => byClass(x, 'vlabel')[0].textContent)[0];
const pages = (f) => f.calls.filter((c) => /\/playlists\/[^/]+\/artworks/.test(c.url)).map((c) => c.url.replace(CFG.url + '/api/v1', ''));

test('OK sur une playlist : ses œuvres en grille, rien d’envoyé ; « Lancer sur la Frame » a le focus : POST /show, puis suivi', () => {
  const { p, f, timers, root, key, top } = flowers({ routes: { 'GET /state': [rec('state'), rec('state-playlist')] } });
  const g = top().el;
  assert.notEqual(top(), p);
  assert.deepEqual(pages(f), ['/playlists/pl-fleurs/artworks']);
  assert.equal(posts(f).length, 0);
  assert.equal(text(g, 'afg-title'), 'fleurs');
  assert.deepEqual(btns(g), [['Lancer sur la Frame', true]]);
  assert.equal(cell(g), undefined, 'aucune œuvre sous le focus');
  assert.equal(byClass(g, 'vlabel')[0].textContent, 'Irises — Vincent van Gogh');
  key('enter');
  assert.match(posts(f)[0].url, /\/show$/);
  assert.deepEqual(body(posts(f)[0]), { tv: 'main', playlist: 'pl-fleurs', artMode: true });
  f.flush(); timers.run(); f.flush();
  assert.equal(text(g, 'afg-msg'), 'Sur la Frame maintenant : playlist « fleurs »');
  key('back');
  assert.equal(activeRow(root), 'Playlists');
  assert.deepEqual(byClass(byClass(root, 'af-lists')[0], 'vbadge').map((b) => b.textContent), ['En cours']);
});

test('grille : quatre œuvres par ligne ; Haut sur la première ligne rend le bouton', () => {
  const { key, top } = flowers();
  const g = top().el;
  const at = byClass(g, 'vtile').slice(0, 5).map((x) => x.style.transform);
  assert.deepEqual(at, [0, 430, 860, 1290].map((x) => `translate3d(${x}px,0px,0)`).concat('translate3d(0px,301px,0)'));
  key('down');
  assert.equal(cell(g), 'Irises — Vincent van Gogh');
  assert.deepEqual(btns(g), [['Lancer sur la Frame', false]]);
  key('right', 'right', 'right', 'right');
  assert.equal(cell(g), 'Roses — Vincent van Gogh', 'bord droit');
  key('down', 'up');
  assert.equal(cell(g), 'Roses — Vincent van Gogh');
  key('up');
  assert.deepEqual(btns(g), [['Lancer sur la Frame', true]]);
});

test('grille : OK sur une œuvre ouvre sa fiche ; Retour rend la grille au même endroit, vignettes relues', () => {
  const { f, t, key, top } = flowers();
  const g = top(), y = () => byClass(g.el, 'vlayer')[0].style.transform;
  key('down', 'down', 'down', 'down', 'right');
  t.flush();
  const name = cell(g.el), scroll = y();
  assert.notEqual(scroll, 'translate3d(0,0px,0)');
  key('enter');
  const fiche = top().el;
  assert.equal(name.split(' — ')[0], text(fiche, 'afw-title'));
  assert.equal(text(fiche, 'afw-sur'), 'fleurs');
  assert.match(text(fiche, 'afw-hint') + byClass(fiche, 'afw-hint')[1].textContent, /Retour : la grille, au même endroit/);
  assert.equal(byClass(g.el, 'vimg').filter((i) => i.getAttribute('src')).length, 0, 'recouverte : aucune image');
  assert.equal(posts(f).length, 0);
  key('right', 'back');
  assert.equal(top(), g);
  assert.deepEqual([cell(g.el), y()], [name, scroll]);
  t.flush();
  assert.ok(byClass(g.el, 'vimg').filter((i) => i.getAttribute('src')).length >= 12);
  key('up');
  assert.notEqual(cell(g.el), name, 'le focus est resté sur les œuvres');
});

test('longue playlist : une page à la fois en descendant, nombre dit à la fin, vignettes et tuiles bornées, tout libéré au retour', () => {
  const live = new Set();
  let n = 0;
  const tiles = (cfg, url, cb) => { let on = true; pend.push(() => { if (on) { const b = 'blob:g' + (++n); live.add(b); cb(null, b); } }); return { abort() { on = false; } }; };
  const pend = [], flush = () => pend.splice(0).forEach((x) => x());
  globalThis.URL.revokeObjectURL = (u) => live.delete(u);
  const { f, key, top } = flowers({ tiles });
  const g = top().el;
  flush();
  assert.equal(pages(f).length, 1, 'une seule page à l’ouverture');
  assert.equal(text(g, 'afg-note'), '');
  let most = 0;
  key('down');
  for (let i = 0; i < 16; i++) { key('down'); f.flush(); flush(); most = Math.max(most, live.size); }
  assert.deepEqual(pages(f), ['/playlists/pl-fleurs/artworks', '/playlists/pl-fleurs/artworks?cursor=aj-fleur-24', '/playlists/pl-fleurs/artworks?cursor=aj-fleur-48']);
  assert.equal(text(g, 'afg-note'), '56 œuvres');
  assert.ok(most <= 32, 'vignettes en mémoire : ' + most);
  assert.ok(byClass(g, 'vtile').length <= 20, 'tuiles dans le DOM');
  key('back');
  assert.equal([...live].length, 0, 'plus aucune adresse blob: (rangées comprises, relues ensuite)');
});

test('vignette encore en lecture quand le focus est déjà loin : lecture abandonnée', () => {
  let aborted = 0;
  const { f, key } = flowers({ tiles: () => ({ abort() { aborted++; } }) });
  aborted = 0;
  key('down');
  for (let i = 0; i < 6; i++) { key('down'); f.flush(); }
  assert.ok(aborted >= 4, 'abandonnées : ' + aborted);
});

test('page suivante en échec : la grille reste, redemandée au déplacement suivant ; curseur refusé : reprise sans doublon', () => {
  const pg = (name) => rec('playlist-artworks' + name);
  const { f, key, top } = flowers({ routes: { 'GET /playlist-artworks': [pg(''), { status: 0, body: '' }, rec('artworks-bad-cursor'), pg(''), pg('-2'), pg('-3')] } });
  const g = top().el;
  key('down', 'down', 'down', 'down');
  f.flush();
  assert.equal(pages(f).length, 2);
  for (let i = 0; i < 20; i++) { key('down'); f.flush(); }
  assert.equal(pages(f).length, 6);
  assert.equal(text(g, 'afg-note'), '56 œuvres');
});

test('playlist pas prête : la grille le dit, aucun bouton ; vide : dit aussi ; introuvable : dit, le bouton reste', () => {
  const none = { status: 200, body: '{"artworks":[],"next_cursor":null}' };
  const { f, key, top } = open({ routes: { 'GET /playlist-artworks': [none, { status: 404, body: '{"status":"unknown-playlist"}' }], 'POST /show': rec('show-empty-playlist') } });
  f.flush();
  key('down', 'right', 'right', 'right', 'enter');
  f.flush();
  assert.equal(text(top().el, 'afg-title'), 'Hiver');
  assert.equal(text(top().el, 'afg-note'), 'Pas encore prête');
  assert.equal(text(top().el, 'afg-empty'), 'Aucune œuvre dans cette playlist');
  assert.deepEqual(btns(top().el), []);
  key('enter', 'up', 'down', 'enter');
  assert.equal(posts(f).length, 0);
  key('back', 'left', 'enter');
  f.flush();
  assert.equal(text(top().el, 'afg-empty'), 'playlist introuvable');
  key('down', 'enter');
  f.flush();
  assert.equal(text(top().el, 'afg-msg'), 'Refusé : la playlist n’a aucune œuvre prête');
});

test('pas prête mais avec des œuvres : le focus va droit à la première', () => {
  const { f, key, top } = open();
  f.flush();
  key('down', 'right', 'right', 'right', 'enter');
  f.flush();
  assert.equal(cell(top().el), 'Irises — Vincent van Gogh');
  key('up');
  assert.equal(cell(top().el), 'Irises — Vincent van Gogh');
});

test('écartée ou gardée depuis la grille : la grille et « Chez moi » suivent', () => {
  const two = list('artworks-discovery', 'discovery');
  const { f, root, key, top } = open({ routes: { ...FOUND, 'GET /playlist-artworks': two } });
  f.flush();
  key('down', 'enter');
  f.flush();
  const g = top().el;
  assert.equal(text(g, 'afg-note'), 'Proche de vos goûts · 2 œuvres');
  key('down', 'enter', 'down', 'down', 'down', 'enter');
  f.flush();
  key('down', 'enter');
  f.flush();
  key('back');
  assert.equal(text(g, 'afg-note'), 'Proche de vos goûts · 1 œuvre');
  key('back');
  assert.deepEqual(labels(root, 'af-mine').sort(), ['Blue', 'Red', 'Street in Røros in Winter']);
  assert.deepEqual(titles(root), ['Ma sélection', 'Playlists', 'Écrans']);
});

test('Garder : l’œuvre passe des Découvertes en tête de Ma sélection, sans relire les listes ni bouger sous la fiche', () => {
  const { f, root, key, top } = open({ routes: FOUND });
  f.flush();
  key('down', 'down', 'enter', 'down', 'enter');
  assert.match(posts(f)[0].url, /\/artworks\/aj-argenteuil\/keep$/);
  f.flush();
  assert.equal(text(top().el, 'afw-title'), 'Snow Effect at Argenteuil');
  key('right');
  assert.equal(text(top().el, 'afw-title'), 'Street in Røros in Winter');
  key('back');
  assert.deepEqual(labels(root, 'af-mine').sort(), ['Blue', 'Red', 'Snow Effect at Argenteuil']);
  assert.equal(byClass(byClass(root, 'af-mine')[0], 'mark')[0].children[1].textContent, 'Snow Effect at Argenteuil', 'en tête');
  assert.equal(text(byClass(root, 'af-mine')[0], 'af-n'), '3 œuvres');
  assert.deepEqual(labels(root, 'af-found'), ['Street in Røros in Winter']);
  assert.equal(f.calls.filter((c) => /\/artworks(\?|$)/.test(c.url)).length, 2, 'aucune liste relue');
});

test('Garder, réponse arrivée après Retour : la rangée se met à jour aussitôt ; dernière découverte partie : rangée cachée', () => {
  const one = JSON.stringify({ next_cursor: null, artworks: FX['artworks-discovery'].body.artworks.slice(0, 1) });
  const { f, root, key } = open({ routes: { 'GET /discoveries': { status: 200, body: one } } });
  f.flush();
  key('down', 'down', 'enter', 'down', 'enter', 'back');
  assert.equal(activeRow(root), 'Découvertes');
  f.flush();
  assert.deepEqual(titles(root), ['Ma sélection', 'Playlists', 'Écrans']);
  assert.equal(activeRow(root), 'Playlists', 'le focus passe à la rangée du dessus');
  assert.equal(labels(root, 'af-mine').length, 3);
});

test('Ne plus montrer : l’œuvre quitte Découvertes, sans relire les listes', () => {
  const { f, root, key } = open({ routes: FOUND });
  f.flush();
  key('down', 'down', 'enter', 'down', 'down', 'down', 'enter');
  assert.match(posts(f)[0].url, /\/artworks\/aj-argenteuil\/hide$/);
  f.flush();
  key('back');
  assert.deepEqual(labels(root, 'af-found'), ['Street in Røros in Winter']);
  assert.deepEqual(labels(root, 'af-mine'), ['Blue', 'Red']);
  assert.equal(f.calls.filter((c) => /\/artworks(\?|$)/.test(c.url)).length, 2);
});

test('curseur refusé (son œuvre a été gardée ou écartée) : reprise à la première page, sans doublon', () => {
  const page = (from, n, next) => ({ status: 200, body: JSON.stringify({ next_cursor: next, artworks: Array.from({ length: n }, (_, k) => ({ id: 'd' + (from + k), title: 'D' + (from + k), tile_url: '' })) }) });
  const { f, key, top } = open({ routes: { 'GET /discoveries': [page(0, 7, 'mort'), rec('artworks-bad-cursor'), page(0, 7, 'c2'), page(7, 2, null)] } });
  f.flush();
  key('down', 'down', 'right');
  f.flush();
  key('enter');
  for (let i = 0; i < 12; i++) { key('right'); f.flush(); }
  assert.equal(text(top().el, 'afw-title'), 'D8');
  assert.equal(f.calls.filter((c) => /kind=discovery/.test(c.url)).length, 4);
});

test('radio en cours : « Plus comme « … » » et l’heure de fin en tête ; « Revenir à l’automatique » l’arrête', () => {
  const { f, root, key } = open({ routes: { 'GET /state': [rec('state-radio'), rec('state')] } });
  f.flush();
  assert.equal(text(root, 'af-now'), 'Plus comme « Irises »');
  assert.equal(text(root, 'af-mode'), 'Sur la Frame · jusqu’à ' + hhmm(FX['state-radio'].body.radio.until));
  key('up', 'right', 'right', 'enter');
  assert.match(posts(f)[0].url, /\/resume$/);
  f.flush();
  assert.equal(text(root, 'af-now'), 'Blue');
});

test('Ma sélection : titres, badge « Affichée » sur l’œuvre montrée, vignettes 480×270 lues avec le jeton puis posées en blob:', () => {
  const { f, t, root } = open();
  f.flush();
  const row = byClass(root, 'af-mine')[0];
  assert.deepEqual(byClass(row, 'vlabel').map((l) => l.textContent), ['Blue', 'Red']);
  assert.deepEqual(byClass(row, 'vbadge').map((b) => b.textContent), ['Affichée']);
  assert.deepEqual(t.asked.slice(0, 2), [{ url: CFG.url + BLUE.tile_url, token: CFG.token }, { url: CFG.url + RED.tile_url, token: CFG.token }]);
  assert.equal(byClass(row, 'vimg').filter((i) => i.getAttribute('src')).length, 0, 'pas d’image avant la vignette');
  t.flush();
  assert.deepEqual(byClass(row, 'vimg').map((i) => i.getAttribute('src')), ['blob:1', 'blob:2']);
});

test('Écrans : Matin, Météo, Actualités, Photos, prêts seulement, dans cet ordre et en français', () => {
  const layouts = { layouts: [{ id: 'photos', name: 'Photos', ready: true }, { id: 'weather', name: 'Weather', ready: false },
    { id: 'clock', name: 'Clock', ready: true }, { id: 'news', name: 'News', ready: true }, { id: 'morning', name: 'Morning', ready: true }] };
  const { f, root } = open({ routes: { 'GET /layouts': { status: 200, body: JSON.stringify(layouts) } } });
  f.flush();
  assert.deepEqual(byClass(byClass(root, 'af-scr')[0], 'vlabel').map((l) => l.textContent), ['Matin', 'Actualités', 'Photos']);
});

test('OK sur une œuvre : la fiche s’ouvre, rien n’est envoyé ; un deuxième OK l’affiche, suit la tâche et relit l’état', () => {
  const { p, f, timers, root, key, top } = open({ routes: { 'GET /state': [rec('state'), rec('state-held')] } });
  f.flush();
  key('right', 'enter');
  assert.notEqual(top(), p, 'fiche empilée');
  assert.equal(f.calls.length, OPEN, 'ouvrir la fiche n’envoie rien');
  const fiche = top().el;
  assert.equal(text(fiche, 'afw-title'), 'Red');
  assert.equal(text(fiche, 'afw-sur'), 'Ma sélection');
  assert.deepEqual(focused(fiche), ['Afficher sur la Frame']);
  key('enter');
  const show = f.calls[OPEN];
  assert.equal(show.method + ' ' + show.url, 'POST http://af.test:8765/api/v1/show');
  assert.deepEqual(body(show), { tv: 'main', artwork: RED.id, artMode: true });
  assert.equal(text(fiche, 'afw-msg'), 'Envoi : « Red »…');
  key('enter');
  assert.equal(f.calls.length, OPEN + 1, 'une seule demande à la fois');
  assert.equal(text(fiche, 'afw-msg'), 'Une demande est déjà en cours');
  f.flush();
  assert.equal(timers.q[0].ms, 1000);
  timers.run();
  assert.equal(f.calls[OPEN + 1].url, 'http://af.test:8765/api/v1/jobs/' + FX.show.body.job);
  f.flush();
  assert.equal(text(fiche, 'afw-msg'), 'Sur la Frame maintenant : « Red »');
  assert.match(f.calls[OPEN + 2].url, /\/state\?tv=main$/, 'état relu après le résultat');
  key('back');
  assert.equal(top(), p);
  assert.equal(text(root, 'af-now'), 'Red');
  assert.match(text(root, 'af-mode'), /^Sur la Frame · choisi à la main jusqu’à \d\d:\d\d$/);
  assert.deepEqual(byClass(byClass(root, 'af-mine')[0], 'vbadge').map((b) => b.parent.children[1].textContent), ['Red'], 'badge déplacé');
});

test('Retour pendant le suivi : le résultat est dit sur l’écran d’origine', () => {
  const { f, timers, root, key } = open();
  f.flush();
  key('enter', 'enter');
  f.flush();
  key('back');
  assert.equal(text(root, 'af-msg'), 'Envoi : « Blue »…');
  timers.run(); f.flush();
  assert.equal(text(root, 'af-msg'), 'Sur la Frame maintenant : « Blue »');
});

test('fiche avec l’Art Frames d’aujourd’hui : lignes sans donnée cachées, vignette à la place de l’image', () => {
  const { f, t, key, top } = open();
  f.flush();
  key('enter');
  const fiche = top().el;
  for (const c of ['afw-by', 'afw-mus']) assert.equal(byClass(fiche, c)[0].style.display, 'none', c);
  assert.equal(t.asked[t.asked.length - 1].url, CFG.url + BLUE.tile_url);
  t.flush();
  const img = byClass(fiche, 'afw-img')[0];
  assert.match(img.getAttribute('src'), /^blob:/);
  assert.equal(img.className, 'afw-img tile');
  assert.deepEqual(buttons(fiche), ['Afficher sur la Frame', 'Plus comme celle-ci']);
});

test('fiche avec year, museum et picture_url : « artiste, année », musée, image entière ; image en échec : la vignette', () => {
  const asked = [];
  const tiles = (cfg, url, cb) => { asked.push(url); if (/picture/.test(url)) cb(new Error('HTTP 404')); else cb(null, 'blob:v'); return { abort() {} }; };
  const { f, key, top } = open({ routes: { 'GET /artworks': list('artworks-aj') }, tiles });
  f.flush();
  asked.length = 0;
  key('enter');
  const fiche = top().el;
  assert.equal(text(fiche, 'afw-by'), 'Vincent van Gogh, 1889');
  assert.equal(text(fiche, 'afw-mus'), 'J. Paul Getty Museum');
  assert.deepEqual(asked.map((u) => u.replace(/.*\//, '')), ['picture.jpg?v=0', 'tile.jpg?v=0']);
  assert.equal(byClass(fiche, 'afw-img')[0].getAttribute('src'), 'blob:v');
});

test('Gauche et Droite : œuvre voisine, une seule image en mémoire ; Retour rend la rangée au même endroit', () => {
  const { f, t, timers, root, key, top } = open({ routes: { 'GET /artworks': list('artworks-aj') } });
  f.flush(); t.flush();
  key('right', 'enter');
  t.flush();
  const fiche = top().el, revoked = [];
  globalThis.URL.revokeObjectURL = (u) => revoked.push(u);
  const src = byClass(fiche, 'afw-img')[0].getAttribute('src'), n = t.asked.length;
  key('down', 'right');
  assert.equal(text(fiche, 'afw-title'), 'Le jardin');
  assert.deepEqual(focused(fiche), ['Afficher sur la Frame'], 'le premier bouton reprend le focus');
  assert.deepEqual(revoked, [src]);
  key('right');
  assert.equal(text(fiche, 'afw-title'), 'Le jardin', 'fin de la liste');
  key('left', 'left');
  assert.equal(text(fiche, 'afw-title'), 'Irises');
  assert.equal(t.asked.length, n, 'rien de lu en passant');
  timers.run();
  assert.deepEqual(t.asked.slice(n).map((a) => a.url), [CFG.url + '/api/v1/artworks/aj-irises/picture.jpg?v=0']);
  key('left');
  t.flush();
  assert.equal(posts(f).length, 0, 'rien d’envoyé à la Frame');
  key('back');
  assert.equal(byClass(fiche, 'afw-img')[0].getAttribute('src'), null);
  assert.equal(byClass(byClass(root, 'af-mine')[0], 'focus')[0].children[1].textContent, 'Under the Wave off Kanagawa');
});

test('Droite près de la fin : la page suivante est demandée et la fiche continue dessus', () => {
  const page = (from, next) => ({ status: 200, body: JSON.stringify({ next_cursor: next, artworks: Array.from({ length: 24 }, (_, k) => ({ id: 'a' + (from + k), title: 'Œuvre ' + (from + k), tile_url: '/t' + (from + k) })) }) });
  const { f, key, top } = open({ routes: { 'GET /artworks': [page(0, 'c2'), page(24, null)] } });
  f.flush();
  key('enter');
  for (let i = 0; i < 30; i++) { key('right'); f.flush(); }
  assert.equal(text(top().el, 'afw-title'), 'Œuvre 30');
  assert.equal(f.calls.filter((c) => /artworks(\?cursor|$)/.test(c.url)).length, 2);
});

test('découverte : Garder et Ne plus montrer présents ; gardée, elle ne les propose plus', () => {
  const { f, key, top } = open({ routes: { 'GET /artworks': list('artworks-discovery', 'discovery') } });
  f.flush();
  key('enter');
  const fiche = top().el;
  assert.deepEqual(buttons(fiche), ['Afficher sur la Frame', 'Garder dans Ma sélection', 'Plus comme celle-ci', 'Ne plus montrer']);
  key('up', 'down', 'enter');
  assert.match(posts(f)[0].url, /\/artworks\/aj-argenteuil\/keep$/);
  f.flush();
  assert.equal(text(fiche, 'afw-msg'), 'Dans Ma sélection : « Snow Effect at Argenteuil »');
  assert.deepEqual(buttons(fiche), ['Afficher sur la Frame', 'Plus comme celle-ci']);
});

test('Ne plus montrer : l’œuvre quitte la liste, la suivante s’ouvre ; affichée, la tâche est suivie ; plus rien : retour', () => {
  const { p, f, timers, root, key, top } = open({ routes: { 'GET /artworks': list('artworks-discovery', 'discovery'), 'POST /hide': [rec('hide'), rec('hide-on-screen')] } });
  f.flush();
  key('enter', 'down', 'down', 'down', 'down', 'enter');
  assert.match(posts(f)[0].url, /\/artworks\/aj-argenteuil\/hide$/);
  f.flush();
  assert.equal(text(top().el, 'afw-title'), 'Street in Røros in Winter');
  assert.equal(text(top().el, 'afw-msg'), '« Snow Effect at Argenteuil » ne sera plus montrée');
  assert.deepEqual(focused(top().el), ['Afficher sur la Frame']);
  key('down', 'down', 'down', 'enter');
  f.flush();
  assert.equal(top(), p, 'liste vide : retour à l’écran');
  assert.equal(byClass(root, 'af-mine')[0].children[2].textContent, 'Aucune œuvre dans « Ma sélection »');
  timers.run(); f.flush();
  assert.equal(text(root, 'af-msg'), 'Sur la Frame maintenant : une autre œuvre');
});

test('Plus comme celle-ci : POST /radio avec artMode, même suivi ; trop peu connue : le message d’Art Frames', () => {
  const { f, timers, key, top } = open({ routes: { 'POST /radio': [rec('radio'), rec('radio-too-little-known')] } });
  f.flush();
  key('enter', 'down', 'enter');
  assert.match(posts(f)[0].url, /\/radio$/);
  assert.deepEqual(body(posts(f)[0]), { tv: 'main', artwork: BLUE.id, artMode: true });
  f.flush(); timers.run(); f.flush();
  assert.equal(text(top().el, 'afw-msg'), 'Sur la Frame maintenant : des œuvres proches de « Blue »');
  key('enter');
  f.flush();
  assert.equal(text(top().el, 'afw-msg'), FX['radio-too-little-known'].body.message);
});

test('suivi : en file puis en cours, la tâche est relue chaque seconde jusqu’au résultat', () => {
  const running = { status: 200, body: JSON.stringify({ id: 'j', tv: 'main', state: 'running', reason: null, message: '' }) };
  const { f, timers, key, top } = open({ routes: { 'GET /jobs': [running, running, rec('job-shown')] } });
  f.flush();
  key('enter', 'enter');
  f.flush(); timers.run(); f.flush();
  assert.equal(text(top().el, 'afw-msg'), 'Passage en mode Art : « Blue »…');
  timers.run(); f.flush(); timers.run(); f.flush();
  assert.equal(text(top().el, 'afw-msg'), 'Sur la Frame maintenant : « Blue »');
  assert.equal(f.calls.filter((c) => /jobs/.test(c.url)).length, 3);
});

test('OK sur un écran : refusé, le motif est dit en clair', () => {
  const { p, f, timers, root } = open({ routes: { 'GET /jobs': rec('job-refused') } });
  f.flush();
  p.onKey('down');
  p.onKey('down');
  p.onKey('right');
  p.onKey('enter');
  assert.deepEqual(body(f.calls[OPEN]), { tv: 'main', layout: 'news', artMode: true });
  assert.equal(text(root, 'af-msg'), 'Envoi : écran Actualités…');
  f.flush(); timers.run(); f.flush();
  assert.equal(text(root, 'af-msg'), 'Refusé : la TV est en veille');
});

test('refus immédiats de /show (écran à régler, file pleine) et Art Frames injoignable', () => {
  for (const [name, msg] of [['show-needs-setup', 'Refusé : écran à régler sur sa page Art Frames'], ['show-queue-full', 'Refusé : trop de commandes en attente pour cette TV']]) {
    const { p, f, root } = open({ routes: { 'POST /show': rec(name) } });
    f.flush();
    p.onKey('down');
    p.onKey('down');
    p.onKey('enter');
    f.flush();
    assert.equal(text(root, 'af-msg'), msg, name);
    p.onKey('enter');
    assert.equal(f.calls.filter((c) => c.method === 'POST').length, 2, name + ' : on peut réessayer');
  }
  const { f, key, top } = open({ routes: { 'POST /show': { status: 0, body: '' } } });
  f.flush();
  key('enter', 'enter');
  f.flush();
  assert.equal(text(top().el, 'afw-msg'), 'Art Frames injoignable');
});

test('non confirmé (AF4) et tâche oubliée', () => {
  const unconf = { status: 200, body: JSON.stringify({ id: 'j', tv: 'main', state: 'unconfirmed', reason: 'unconfirmed', message: 'x', art_mode: 'unconfirmed' }) };
  const a = open({ routes: { 'GET /jobs': unconf } });
  a.f.flush(); a.key('enter', 'enter'); a.f.flush(); a.timers.run(); a.f.flush();
  assert.equal(text(a.top().el, 'afw-msg'), 'Envoyé, mais la TV n’a pas confirmé le mode Art : « Blue »');
  const b = open({ routes: { 'GET /jobs': rec('job-unknown') } });
  b.f.flush(); b.key('enter', 'enter'); b.f.flush(); b.timers.run(); b.f.flush();
  assert.equal(text(b.top().el, 'afw-msg'), 'Résultat inconnu : Art Frames a oublié la demande');
});

test('sans bascule en mode Art (artMode faux) : rien de plus envoyé, « s’affichera en mode Art »', () => {
  const { f, timers, key, top } = open({ artMode: false });
  f.flush();
  key('enter', 'enter');
  assert.deepEqual(body(f.calls[OPEN]), { tv: 'main', artwork: BLUE.id });
  f.flush(); timers.run(); f.flush();
  assert.equal(text(top().el, 'afw-msg'), 'S’affichera en mode Art : « Blue »');
});

test('« Revenir à l’automatique » : Haut, Droite deux fois puis OK, POST /resume, le programme reprend', () => {
  const { p, f, root } = open({ routes: { 'GET /state': [rec('state-held'), rec('state')] } });
  f.flush();
  assert.match(text(root, 'af-mode'), /choisi à la main jusqu’à/);
  p.onKey('up');
  p.onKey('right');
  p.onKey('right');
  p.onKey('right');
  assert.equal(byClass(root, 'af-pill')[0].className, 'af-pill focus');
  p.onKey('enter');
  const r = f.calls[OPEN];
  assert.equal(r.method + ' ' + r.url, 'POST http://af.test:8765/api/v1/resume');
  assert.deepEqual(body(r), { tv: 'main' });
  f.flush();
  assert.equal(text(root, 'af-msg'), 'Retour à l’automatique : la Frame change au prochain passage');
  assert.equal(text(root, 'af-mode'), 'Sur la Frame', 'état relu : plus de pause');
});

test('Retour : non consommé, rien envoyé ; quitter coupe le suivi et libère les vignettes', () => {
  const { p, f, t, timers, root } = open();
  f.flush(); t.flush();
  p.onKey('down');
  p.onKey('down');
  p.onKey('enter');
  f.flush();
  const n = f.calls.length;
  assert.equal(p.onKey('back'), false);
  assert.equal(f.calls.length, n, 'Retour seul : aucune requête');
  const revoked = [];
  globalThis.URL.revokeObjectURL = (u) => revoked.push(u);
  p.destroy();
  timers.run();
  assert.equal(f.calls.length, n, 'suivi arrêté');
  assert.equal(new Set(revoked).size, t.asked.length, 'toutes, rangées Playlists comprise');
  assert.equal(all(root).filter((x) => x.tag === 'img' && x.getAttribute('src')).length, 0);
});

test('écran recouvert puis rendu : vignettes libérées, puis relues', () => {
  const { p, f, t, root } = open();
  f.flush(); t.flush();
  const revoked = [];
  globalThis.URL.revokeObjectURL = (u) => revoked.push(u);
  p.suspend();
  assert.equal(revoked.length, t.asked.length);
  assert.equal(all(root).filter((x) => x.tag === 'img' && x.getAttribute('src')).length, 0);
  p.resume();
  t.flush();
  assert.deepEqual(byClass(byClass(root, 'af-mine')[0], 'vimg').map((i) => i.getAttribute('src')), ['blob:6', 'blob:7']);
});

test('pagination : la page suivante (curseur) est demandée en approchant de la fin ; vignettes lointaines libérées', () => {
  const page = (from, next) => ({ status: 200, body: JSON.stringify({ next_cursor: next, artworks: Array.from({ length: 24 }, (_, k) => ({
    id: 'a' + (from + k), title: 'Œuvre ' + (from + k), artist: '', tile_url: '/api/v1/artworks/a' + (from + k) + '/tile.jpg?v=0' })) }) });
  const { p, f, t } = open({ routes: { 'GET /artworks': [page(0, 'c2'), page(24, null)] } });
  f.flush(); t.flush();
  const mine = t.asked.filter((a) => /\/a\d+\//.test(a.url)).length;
  assert.ok(mine <= 6, 'vignettes des tuiles posées seulement : ' + mine);
  const revoked = [];
  globalThis.URL.revokeObjectURL = (u) => revoked.push(u);
  for (let i = 0; i < 17; i++) { p.onKey('right'); t.flush(); }
  assert.equal(f.calls.filter((c) => /artworks(\?cursor|$)/.test(c.url)).length, 1);
  p.onKey('right');
  const more = f.calls.filter((c) => /artworks(\?cursor|$)/.test(c.url));
  assert.equal(more.length, 2);
  assert.equal(more[1].url, 'http://af.test:8765/api/v1/artworks?cursor=c2');
  f.flush();
  for (let i = 0; i < 40; i++) p.onKey('right');
  assert.equal(f.calls.filter((c) => /artworks(\?cursor|$)/.test(c.url)).length, 2, 'dernière page : plus de requête');
  assert.ok(revoked.length > 0, 'vignettes loin du focus libérées');
});

test('non configuré ou injoignable : message, aucune requête sans configuration', () => {
  const { f, root } = open({ config: () => null });
  assert.equal(f.calls.length, 0);
  assert.equal(text(root, 'af-now'), 'Art Frames non configuré (Réglages > Apps intégrées)');
  const b = open({ routes: { 'GET /state': { status: 0, body: '' }, 'GET /artworks': { status: 0, body: '' } } });
  b.f.flush();
  assert.equal(text(b.root, 'af-now'), 'Art Frames injoignable');
  assert.equal(byClass(b.root, 'af-empty')[0].textContent, 'Art Frames injoignable');
});

test('état : veille, mode TV, heure de fin d’une pause', () => {
  assert.equal(U.describeState({ ...stateOf('state-standby') }).mode, 'La Frame est en veille');
  assert.equal(U.describeState({ ...stateOf('state'), artMode: false }).mode, 'En mode TV : visible en mode Art');
  assert.equal(U.describeState({ ...stateOf('state'), screen: { id: 'weather', name: 'Weather' } }).now, 'Écran Météo');
  const d = new Date(Date.UTC(2026, 11, 5, 16, 17));
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  assert.equal(U.clock('2026-12-05T16:17:12.603951+00:00'), hm);
  assert.equal(U.clock('2026-12-05T17:17:12+01:00'), hm);
  assert.equal(U.clock('2026-12-05T16:17Z'), hm);
  assert.equal(U.clock('pas une date'), '');
});

function stateOf(name) {
  const j = FX[name].body;
  return { tv: j.tv, power: j.power, artMode: j.art_mode, checkedAt: j.checked_at, screen: j.screen,
    radio: null, playlist: null, artwork: j.artwork && { id: j.artwork.id, title: j.artwork.title, artist: '', tileUrl: '' }, pause: j.pause, artworkOfDay: null };
}

// --- Explorer, contre la maquette de l'API : mêmes réponses que l'aperçu.
const AFTOKEN = 'maquette-apercu';
function mockHttp(over) {
  const api = createArtframesMock(), calls = [], pending = [];
  const http = (req, cb) => {
    calls.push(req);
    const path = req.url.replace('http://af.test:8765', '');
    const special = over && over(req, path);
    const [status, out] = special || api(req.method, '/__artframes' + path, req.headers.Authorization, req.body);
    let live = true;
    pending.push(() => { if (live) cb(null, { status, body: JSON.stringify(out) }); });
    return { abort() { live = false; } };
  };
  return { http, calls, flush: () => { while (pending.length) pending.splice(0).forEach((f) => f()); } };
}
const paths = (f, re) => f.calls.map((c) => c.method + ' ' + decodeURIComponent(c.url.replace('http://af.test:8765/api/v1', ''))).filter((x) => re.test(x));
function explore(opts = {}) {
  const o = open({ config: () => ({ url: CFG.url, token: AFTOKEN }), http: mockHttp(opts.over), ...opts });
  o.f.flush();
  o.key('up', 'right', 'enter');
  o.f.flush();
  return o;
}
const expl = (root) => byClass(root, 'af-exp')[0];
const row = (root, cls) => byClass(expl(root), 'af-' + cls)[0];
const lines = (g) => byClass(g, 'afm')[0] && byClass(byClass(g, 'afm')[0], 'vtile')
  .map((x) => [Number(/,(\d+)px,0\)$/.exec(x.style.transform)[1]), byClass(x, 'vlabel')[0].textContent, byClass(x, 'vbadge')[0].textContent.replace(/\u00a0/g, ''), x.className])
  .sort((a, b) => a[0] - b[0]).map((x) => x.slice(1));
const gridButtons = (g) => byClass(g, 'afg-btn').map((b) => b.textContent + b.className.replace('afg-btn', ''));
const total = (g) => Number(text(g, 'afg-note').replace(/\D/g, ''));

test('Explorer : rien n’est chargé avant l’ouverture de l’onglet, puis quatre rangées avec nombre et vignette', () => {
  let asked = 0, ready;
  const o = open({ config: () => ({ url: CFG.url, token: AFTOKEN }), http: mockHttp(), explorer: { get: (ok) => { asked++; ready = ok; } } });
  o.f.flush(); o.t.flush();
  assert.deepEqual(tabs(o.root), ['Chez moi on', 'Explorer']);
  o.key('up', 'right');
  assert.deepEqual(tabs(o.root), ['Chez moi on', 'Explorer focus'], 'le focus seul n’ouvre rien');
  assert.equal(asked, 0);
  assert.equal(paths(o.f, /explorer/).length, 0);
  o.key('enter');
  assert.equal(asked, 1);
  ready(X);
  o.f.flush(); o.t.flush();
  assert.deepEqual(paths(o.f, /explorer/), ['GET /explorer']);
  assert.deepEqual(tabs(o.root), ['Chez moi', 'Explorer on']);
  assert.equal(byClass(o.root, 'af-home')[0].style.display, 'none');
  assert.equal(byClass(byClass(o.root, 'af-home')[0], 'vimg').filter((i) => i.getAttribute('src')).length, 0, 'Chez moi : images libérées');
  assert.deepEqual(byClass(expl(o.root), 'af-t').map((x) => x.textContent + ' ' + byClass(x, 'af-n')[0].textContent), ['Thèmes 6', 'Genres 5', 'Musées 4', 'Époques 7']);
  assert.equal(byClass(row(o.root, 'genre'), 'vlabel')[0].textContent, 'Paysages');
  assert.equal(byClass(row(o.root, 'genre'), 'vsub')[0].textContent, '5\u00a0212 œuvres');
  assert.match(byClass(row(o.root, 'genre'), 'vimg')[0].getAttribute('src'), /^blob:/);
  o.key('up', 'left', 'enter');
  assert.deepEqual(tabs(o.root), ['Chez moi on', 'Explorer']);
  o.key('up', 'right', 'enter');
  assert.equal(paths(o.f, /explorer/).length, 1, 'déjà là : pas relu');
});

test('Explorer : chunk en échec, puis Art Frames sans Explorer, puis catalogue vide : dit, et réessayé en rouvrant l’onglet', () => {
  const o = open({ explorer: { get: (ok, fail) => fail(new Error('x')) } });
  o.f.flush();
  o.key('up', 'right', 'enter');
  assert.equal(text(o.root, 'af-msg'), 'Explorer : chargement impossible');
  assert.deepEqual(tabs(o.root), ['Chez moi on', 'Explorer focus']);
  const answers = [[404, { status: 'not-found' }], [200, FX['explorer-empty'].body]];
  const e = explore({ over: (req, p) => (p === '/api/v1/explorer' ? answers.shift() : null) });
  const said = () => byClass(row(e.root, 'theme'), 'af-empty')[0].textContent;
  assert.equal(said(), 'Cet Art Frames n’a pas encore Explorer : il faut le mettre à jour');
  e.key('enter', 'down', 'up', 'enter');
  e.f.flush();
  assert.equal(said(), 'Explorer n’a encore aucune œuvre à proposer');
  e.key('up', 'enter');
  e.f.flush();
  assert.equal(said(), '');
  assert.deepEqual(byClass(expl(e.root), 'af-row').map((r) => r.style.display), ['', '', '', '']);
});

test('d’Explorer à une œuvre affichée, sans rien taper : téléchargement dit, œuvre pas gardée ; puis Garder la met dans Ma sélection', () => {
  const { p, f, timers, root, key, top } = explore();
  key('enter');
  f.flush();
  const g = top().el;
  assert.equal(text(g, 'afg-title'), 'Neige et hiver');
  assert.equal(total(g), 2370, 'total connu dès la première page');
  assert.deepEqual(gridButtons(g), ['Époque : Toutes', 'Genre : Tous', 'Musée : Tous']);
  assert.equal(cell(g), 'Street in Røros in Winter — Harald Sohlberg', 'le focus est sur la première œuvre');
  key('enter');
  const fiche = top().el;
  assert.equal(text(fiche, 'afw-sur'), 'Neige et hiver');
  assert.deepEqual(buttons(fiche), ['Afficher sur la Frame', 'Garder dans Ma sélection', 'Plus comme celle-ci']);
  key('enter');
  assert.deepEqual(body(posts(f)[0]), { tv: 'main', work: 'commons:1000', artMode: true });
  const wait = 'Téléchargement de « Street in Røros in Winter » depuis le musée, quelques secondes…';
  assert.equal(text(fiche, 'afw-msg'), wait);
  f.flush(); timers.run(); f.flush();
  assert.equal(text(fiche, 'afw-msg'), wait, 'encore en cours');
  timers.run(); f.flush(); timers.run(); f.flush();
  assert.equal(text(fiche, 'afw-msg'), 'Sur la Frame maintenant : « Street in Røros in Winter »');
  assert.equal(paths(f, /keep/).length, 0);
  assert.ok(buttons(fiche).includes('Garder dans Ma sélection'), 'affichée, pas gardée');
  assert.ok(!buttons(fiche).includes('Ne plus montrer'));
  key('down', 'enter');
  assert.match(posts(f)[1].url, /\/explorer\/keep$/);
  assert.deepEqual(body(posts(f)[1]), { work: 'commons:1000' });
  assert.equal(text(fiche, 'afw-msg'), 'Ajout à Ma sélection : « Street in Røros in Winter »…', 'déjà téléchargée');
  f.flush(); timers.run(); f.flush();
  assert.equal(text(fiche, 'afw-msg'), 'Dans Ma sélection : « Street in Røros in Winter »');
  assert.deepEqual(buttons(fiche), ['Afficher sur la Frame', 'Plus comme celle-ci']);
  key('back', 'enter');
  assert.deepEqual(buttons(top().el), ['Afficher sur la Frame', 'Plus comme celle-ci'], 'rouverte : toujours gardée');
  key('back', 'back');
  assert.equal(top(), p);
  assert.deepEqual(tabs(root), ['Chez moi', 'Explorer on']);
  key('up', 'left', 'enter');
  const mine = byClass(byClass(root, 'af-mine')[0], 'vlabel').map((l) => l.textContent);
  assert.equal(mine.filter((x) => x === 'Street in Røros in Winter').length, 1);
});

test('Afficher seulement : l’œuvre n’entre pas dans Ma sélection', () => {
  const { f, timers, root, key } = explore();
  key('enter'); f.flush();
  key('enter', 'enter'); f.flush();
  for (let i = 0; i < 3; i++) { timers.run(); f.flush(); }
  key('back', 'back', 'up', 'left', 'enter');
  assert.equal(text(root, 'af-now'), 'Street in Røros in Winter — Harald Sohlberg');
  assert.ok(!byClass(byClass(root, 'af-mine')[0], 'vlabel').some((l) => /Røros/.test(l.textContent)));
});

test('Garder une œuvre jamais téléchargée, fiche quittée avant la fin : gardée quand même ; musée en panne : dit, on peut réessayer', () => {
  let broken = true;
  const { f, timers, root, key, top } = explore({ over: (req, p) => (broken && /\/jobs\//.test(p) ? [200, FX['job-museum-failed'].body] : null) });
  key('enter'); f.flush();
  key('enter', 'down', 'enter'); f.flush();
  timers.run(); f.flush();
  assert.equal(text(top().el, 'afw-msg'), 'Refusé : un musée n’a pas répondu, réessayer dans quelques minutes');
  assert.ok(buttons(top().el).includes('Garder dans Ma sélection'));
  broken = false;
  key('enter');
  assert.match(text(top().el, 'afw-msg'), /^Téléchargement de .* quelques secondes…$/);
  f.flush();
  key('back', 'back', 'up', 'left', 'enter');
  for (let i = 0; i < 3; i++) { timers.run(); f.flush(); }
  assert.equal(text(root, 'af-msg'), 'Dans Ma sélection : « Street in Røros in Winter »');
  assert.ok(byClass(byClass(root, 'af-mine')[0], 'vlabel').some((l) => l.textContent === 'Street in Røros in Winter'));
});

test('Plus comme celle-ci sur une œuvre d’Explorer : POST /radio avec work', () => {
  const { f, key } = explore();
  key('enter'); f.flush();
  key('enter', 'down', 'down', 'enter');
  assert.deepEqual(body(posts(f)[0]), { tv: 'main', work: 'commons:1000', artMode: true });
});

test('filtres : « Toutes » d’abord avec les nombres, ils se cumulent, le nombre d’œuvres suit, le bouton actif est doré', () => {
  const { f, t, key, top } = explore();
  key('enter'); f.flush(); t.flush();
  const g = top().el;
  key('down', 'down', 'up', 'up', 'up', 'enter');
  assert.equal(text(g, 'afm-title'), 'Époque');
  assert.equal(text(g, 'afm-msg'), 'Chargement…');
  f.flush();
  assert.deepEqual(lines(g).map((l) => l.slice(0, 2)), [['Toutes', '2370'], ['1600 – 1699', '474'], ['1870 – 1914', '1896']]);
  assert.match(lines(g)[0][2], /sel/, 'le choix en cours est marqué');
  const n = paths(f, /works/).length;
  key('down', 'down', 'enter');
  assert.equal(byClass(g, 'afm').length, 0, 'liste refermée');
  f.flush();
  assert.equal(paths(f, /works/).length, n + 1);
  assert.equal(paths(f, /works/).pop(), 'GET /explorer/works?theme=winter&epoch=1870-1914');
  assert.equal(total(g), 1896);
  assert.deepEqual(gridButtons(g), ['Époque : 1870 – 1914 on focus', 'Genre : Tous', 'Musée : Tous']);
  key('right', 'enter'); f.flush();
  assert.deepEqual(lines(g).map((l) => l.slice(0, 2)), [['Tous', '1896'], ['Paysages', '948'], ['Villes et monuments', '948'], ['Animaux', '474']]);
  key('down', 'enter'); f.flush();
  assert.equal(total(g), 948);
  assert.deepEqual(gridButtons(g), ['Époque : 1870 – 1914 on', 'Genre : Paysages on focus', 'Musée : Tous']);
  // Retour ferme la liste sans rien changer ; « Toutes » enlève le filtre.
  const before = paths(f, /works/).length;
  key('left', 'enter'); f.flush();
  assert.match(lines(g).find((l) => l[0] === '1870 – 1914')[2], /sel focus|focus sel/, 'ouverte sur le choix en cours');
  key('back');
  assert.equal(top().el, g);
  assert.equal(byClass(g, 'afm').length, 0);
  key('enter');
  assert.equal(paths(f, /filters/).length, 3, 'mêmes filtres : pas relu');
  key('enter');
  assert.equal(paths(f, /works/).length, before, 'même valeur : rien à relire');
  key('enter', 'up', 'up', 'up', 'enter'); f.flush();
  assert.equal(paths(f, /works/).pop(), 'GET /explorer/works?theme=winter&genre=landscapes');
  assert.deepEqual(gridButtons(g), ['Époque : Toutes focus', 'Genre : Paysages on', 'Musée : Tous']);
});

test('ouverte depuis une époque : les autres filtres sont Genre, Musée et Thème ; filtres en échec : dit', () => {
  const { f, key, top } = explore({ over: (req, p) => (/filters/.test(p) ? [503, FX['unreadable-catalogue'].body] : null) });
  key('down', 'down', 'down', 'right', 'enter'); f.flush();
  assert.equal(text(top().el, 'afg-title'), '1400 – 1599');
  assert.deepEqual(gridButtons(top().el), ['Genre : Tous', 'Musée : Tous', 'Thème : Tous']);
  key('up', 'enter'); f.flush();
  assert.equal(text(top().el, 'afm-msg'), 'le catalogue d’Explorer est illisible pour l’instant');
  key('enter', 'down', 'back');
  assert.equal(byClass(top().el, 'afm').length, 0);
});

test('filtre changé pendant une lecture : la page de l’ancien filtre n’entre pas dans la grille', () => {
  const { f, key, top } = explore();
  key('enter'); f.flush();
  key('up', 'enter'); f.flush();
  key('down', 'back');
  key('down', 'down', 'up', 'up');   // demande la page suivante, laissée en attente
  assert.match(paths(f, /works/).pop(), /cursor=24$/);
  key('enter', 'down', 'enter');
  f.flush();
  assert.equal(total(top().el), 474);
  key('down');
  assert.equal(cell(top().el), 'Winter Landscape with Skaters — Hendrick Avercamp');
});

test('Paysages, 5212 œuvres, Bas tenu : tuiles et vignettes bornées, une page à la fois ; Retour : fiche, grille au même endroit, Explorer, accueil', () => {
  const live = new Set(), pend = [], flush = () => pend.splice(0).forEach((x) => x());
  let n = 0;
  const tiles = (cfg, url, cb) => { let on = true; pend.push(() => { if (on) { const b = 'blob:x' + (++n); live.add(b); cb(null, b); } }); return { abort() { on = false; } }; };
  globalThis.URL.revokeObjectURL = (u) => live.delete(u);
  const { p, f, root, key, top } = explore({ tiles });
  key('down', 'enter');
  f.flush(); flush();
  const g = top();
  let most = 0, nodes = 0;
  for (let i = 0; i < 1400; i++) {
    key('down'); f.flush(); flush();
    most = Math.max(most, live.size); nodes = Math.max(nodes, all(g.el).length);
  }
  assert.ok(most <= 32, 'vignettes en mémoire : ' + most);
  assert.ok(nodes <= 90, 'éléments à l’écran : ' + nodes);
  assert.equal(paths(f, /explorer.works/).length, Math.ceil(5212 / 24), 'tout le genre, chaque page une fois');
  key('up', 'up', 'left');
  const y = () => byClass(g.el, 'vlayer')[0].style.transform, at = [cell(g.el), y()];
  key('enter', 'back');
  assert.equal(top(), g);
  assert.deepEqual([cell(g.el), y()], at);
  key('back');
  assert.equal(top(), p);
  assert.deepEqual(tabs(root), ['Chez moi', 'Explorer on']);
  assert.equal(byClass(row(root, 'genre'), 'focus')[0].children[1].textContent, 'Paysages');
  assert.equal(p.onKey('back'), false, 'Retour suivant : l’accueil');
  p.destroy();
  flush();
  assert.equal(live.size, 0);
});
