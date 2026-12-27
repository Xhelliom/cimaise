// Écran Art Frames (packages/artframes/src/ui/home.ts) et fiche d'une œuvre (artwork.ts) : en tête, rangées « Ma sélection »
// et « Écrans », OK sur une œuvre = sa fiche, puis afficher et suivi de la tâche, « Revenir à l'œuvre du jour », Retour sans rien envoyer, vignettes en blob: libérées. Transport, vignettes,
// minuteries et DOM factices, nourris des réponses enregistrées sur art-frames (mocks/artframes/api.json).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

let U;
before(async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'af-ui-')), 'ui.cjs');
  await build({ entryPoints: ['packages/artframes/src/ui/home.ts'], bundle: true, format: 'cjs', target: 'es2017', outfile: out, logLevel: 'warning' });
  U = createRequire(import.meta.url)(out);
});

const FX = JSON.parse(readFileSync('mocks/artframes/api.json', 'utf8'));
const CFG = { url: 'http://af.test:8765', token: 'FAKE-TOKEN' };
const [BLUE, RED] = FX.artworks.body.artworks;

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
    'POST /show': rec('show'), 'GET /jobs': rec('job-shown'), 'POST /resume': rec('resume'),
    'POST /keep': rec('keep'), 'POST /hide': rec('hide'), 'POST /radio': rec('radio'), ...over
  };
  const http = (req, cb) => {
    calls.push(req);
    const path = req.url.replace(CFG.url + '/api/v1', '').replace(/[?/][^/]*$/, (m) => (m.charAt(0) === '?' ? '' : m));
    const act = /\/artworks\/[^/]+\/(keep|hide)$/.exec(req.url);
    const key = act ? req.method + ' /' + act[1] : req.method + ' ' + (path.startsWith('/jobs') ? '/jobs' : path.replace(/\?.*$/, ''));
    let r = routes[key];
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
  const f = fakeHttp(opts.routes), t = fakeTiles(), timers = fakeTimers(), doc = fakeDoc();
  // Routeur réduit à sa pile : mêmes appels suspend, resume et destroy que tv-core.
  const stack = [];
  const nav = {
    push: (x) => { stack[stack.length - 1].suspend(); stack.push(x); },
    pop: () => { stack.pop().destroy(); stack[stack.length - 1].resume(); },
  };
  const p = U.createArtFramesPanel({ http: f.http, tiles: opts.tiles || t.tiles, timers, doc, config: opts.config || (() => CFG), artMode: opts.artMode !== false, nav });
  stack.push(p);
  const top = () => stack[stack.length - 1];
  const key = (...ks) => ks.forEach((k) => { if (!top().onKey(k) && k === 'back') nav.pop(); });
  return { p, f, t, timers, root: p.el, key, top, stack };
}
const buttons = (root) => byClass(root, 'afw-btn').map((b) => b.textContent);
const focused = (root) => byClass(root, 'afw-btn').filter((b) => b.className.includes('focus')).map((b) => b.textContent);
const list = (name, kind) => ({ status: 200, body: JSON.stringify({ next_cursor: null, artworks: FX[name].body.artworks.map((a) => ({ ...a, ...(kind ? { kind } : {}) })) }) });
const posts = (f) => f.calls.filter((c) => c.method === 'POST');
const body = (call) => JSON.parse(call.body);

test('ouverture : état, Ma sélection et écrans demandés avec le jeton ; en tête ce que la Frame montre et l’œuvre du jour', () => {
  const { f, root } = open();
  assert.deepEqual(f.calls.map((c) => c.method + ' ' + c.url), [
    'GET http://af.test:8765/api/v1/state?tv=main', 'GET http://af.test:8765/api/v1/artworks', 'GET http://af.test:8765/api/v1/layouts']);
  assert.ok(f.calls.every((c) => c.headers.Authorization === 'Bearer FAKE-TOKEN'));
  assert.equal(text(root, 'af-now'), 'Chargement…');
  f.flush();
  assert.equal(text(root, 'af-sur'), 'Sur la Frame');
  assert.equal(text(root, 'af-now'), '« Blue »');
  assert.equal(text(root, 'af-mode'), 'En mode Art');
  assert.equal(text(root, 'af-dt'), '« Blue »');
  assert.deepEqual(byClass(root, 'af-t').map((t) => t.textContent), ['Ma sélection', 'Écrans']);
  assert.equal(text(root, 'af-pill'), 'Revenir à l’œuvre du jour');
});

test('Ma sélection : titres, badge « Affichée » sur l’œuvre montrée, vignettes 480×270 lues avec le jeton puis posées en blob:', () => {
  const { f, t, root } = open();
  f.flush();
  const row = byClass(root, 'af-r1')[0];
  assert.deepEqual(byClass(row, 'vlabel').map((l) => l.textContent), ['Blue', 'Red']);
  assert.deepEqual(byClass(row, 'vbadge').map((b) => b.textContent), ['Affichée']);
  assert.deepEqual(t.asked, [{ url: CFG.url + BLUE.tile_url, token: CFG.token }, { url: CFG.url + RED.tile_url, token: CFG.token }]);
  assert.equal(byClass(row, 'vimg').filter((i) => i.getAttribute('src')).length, 0, 'pas d’image avant la vignette');
  t.flush();
  assert.deepEqual(byClass(row, 'vimg').map((i) => i.getAttribute('src')), ['blob:1', 'blob:2']);
});

test('Écrans : Matin, Météo, Actualités, Photos, prêts seulement, dans cet ordre et en français', () => {
  const layouts = { layouts: [{ id: 'photos', name: 'Photos', ready: true }, { id: 'weather', name: 'Weather', ready: false },
    { id: 'clock', name: 'Clock', ready: true }, { id: 'news', name: 'News', ready: true }, { id: 'morning', name: 'Morning', ready: true }] };
  const { f, root } = open({ routes: { 'GET /layouts': { status: 200, body: JSON.stringify(layouts) } } });
  f.flush();
  assert.deepEqual(byClass(byClass(root, 'af-r2')[0], 'vlabel').map((l) => l.textContent), ['Matin', 'Actualités', 'Photos']);
});

test('OK sur une œuvre : la fiche s’ouvre, rien n’est envoyé ; un deuxième OK l’affiche, suit la tâche et relit l’état', () => {
  const { p, f, timers, root, key, top } = open({ routes: { 'GET /state': [rec('state'), rec('state-held')] } });
  f.flush();
  key('right', 'enter');
  assert.notEqual(top(), p, 'fiche empilée');
  assert.equal(f.calls.length, 3, 'ouvrir la fiche n’envoie rien');
  const fiche = top().el;
  assert.equal(text(fiche, 'afw-title'), 'Red');
  assert.equal(text(fiche, 'afw-sur'), 'Ma sélection');
  assert.deepEqual(focused(fiche), ['Afficher sur la Frame']);
  key('enter');
  const show = f.calls[3];
  assert.equal(show.method + ' ' + show.url, 'POST http://af.test:8765/api/v1/show');
  assert.deepEqual(body(show), { tv: 'main', artwork: RED.id, artMode: true });
  assert.equal(text(fiche, 'afw-msg'), 'Envoi : « Red »…');
  key('enter');
  assert.equal(f.calls.length, 4, 'une seule demande à la fois');
  assert.equal(text(fiche, 'afw-msg'), 'Une demande est déjà en cours');
  f.flush();
  assert.equal(timers.q[0].ms, 1000);
  timers.run();
  assert.equal(f.calls[4].url, 'http://af.test:8765/api/v1/jobs/' + FX.show.body.job);
  f.flush();
  assert.equal(text(fiche, 'afw-msg'), 'Sur la Frame maintenant : « Red »');
  assert.match(f.calls[5].url, /\/state\?tv=main$/, 'état relu après le résultat');
  key('back');
  assert.equal(top(), p);
  assert.equal(text(root, 'af-now'), '« Red »');
  assert.match(text(root, 'af-mode'), /^En mode Art · choisi jusqu’à \d\d:\d\d$/);
  assert.deepEqual(byClass(byClass(root, 'af-r1')[0], 'vbadge').map((b) => b.parent.children[1].textContent), ['Red'], 'badge déplacé');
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
  assert.equal(byClass(byClass(root, 'af-r1')[0], 'focus')[0].children[1].textContent, 'Under the Wave off Kanagawa');
});

test('Droite près de la fin : la page suivante est demandée et la fiche continue dessus', () => {
  const page = (from, next) => ({ status: 200, body: JSON.stringify({ next_cursor: next, artworks: Array.from({ length: 24 }, (_, k) => ({ id: 'a' + (from + k), title: 'Œuvre ' + (from + k), tile_url: '/t' + (from + k) })) }) });
  const { f, key, top } = open({ routes: { 'GET /artworks': [page(0, 'c2'), page(24, null)] } });
  f.flush();
  key('enter');
  for (let i = 0; i < 30; i++) { key('right'); f.flush(); }
  assert.equal(text(top().el, 'afw-title'), 'Œuvre 30');
  assert.equal(f.calls.filter((c) => /artworks/.test(c.url)).length, 2);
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
  assert.equal(byClass(root, 'af-r1')[0].children[2].textContent, 'Aucune œuvre dans « Ma sélection »');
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
  p.onKey('right');
  p.onKey('enter');
  assert.deepEqual(body(f.calls[3]), { tv: 'main', layout: 'news', artMode: true });
  assert.equal(text(root, 'af-msg'), 'Envoi : écran Actualités…');
  f.flush(); timers.run(); f.flush();
  assert.equal(text(root, 'af-msg'), 'Refusé : la TV est en veille');
});

test('refus immédiats de /show (écran à régler, file pleine) et Art Frames injoignable', () => {
  for (const [name, msg] of [['show-needs-setup', 'Refusé : écran à régler sur sa page Art Frames'], ['show-queue-full', 'Refusé : trop de commandes en attente pour cette TV']]) {
    const { p, f, root } = open({ routes: { 'POST /show': rec(name) } });
    f.flush();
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
  assert.deepEqual(body(f.calls[3]), { tv: 'main', artwork: BLUE.id });
  f.flush(); timers.run(); f.flush();
  assert.equal(text(top().el, 'afw-msg'), 'S’affichera en mode Art : « Blue »');
});

test('« Revenir à l’œuvre du jour » : Haut puis OK, POST /resume, le programme reprend', () => {
  const { p, f, root } = open({ routes: { 'GET /state': [rec('state-held'), rec('state')] } });
  f.flush();
  assert.match(text(root, 'af-mode'), /choisi jusqu’à/);
  p.onKey('up');
  assert.equal(byClass(root, 'af-pill')[0].className, 'af-pill focus');
  p.onKey('enter');
  const r = f.calls[3];
  assert.equal(r.method + ' ' + r.url, 'POST http://af.test:8765/api/v1/resume');
  assert.deepEqual(body(r), { tv: 'main' });
  f.flush();
  assert.equal(text(root, 'af-msg'), 'Le programme reprend : l’œuvre du jour revient au prochain passage');
  assert.equal(text(root, 'af-mode'), 'En mode Art', 'état relu : plus de pause');
});

test('Retour : non consommé, rien envoyé ; quitter coupe le suivi et libère les vignettes', () => {
  const { p, f, t, timers, root } = open();
  f.flush(); t.flush();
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
  assert.deepEqual(revoked.sort(), ['blob:1', 'blob:2']);
  assert.equal(all(root).filter((x) => x.tag === 'img' && x.getAttribute('src')).length, 0);
});

test('écran recouvert puis rendu : vignettes libérées, puis relues', () => {
  const { p, f, t, root } = open();
  f.flush(); t.flush();
  const revoked = [];
  globalThis.URL.revokeObjectURL = (u) => revoked.push(u);
  p.suspend();
  assert.equal(revoked.length, 2);
  assert.equal(all(root).filter((x) => x.tag === 'img' && x.getAttribute('src')).length, 0);
  p.resume();
  t.flush();
  assert.deepEqual(byClass(byClass(root, 'af-r1')[0], 'vimg').map((i) => i.getAttribute('src')), ['blob:3', 'blob:4']);
});

test('pagination : la page suivante (curseur) est demandée en approchant de la fin ; vignettes lointaines libérées', () => {
  const page = (from, next) => ({ status: 200, body: JSON.stringify({ next_cursor: next, artworks: Array.from({ length: 24 }, (_, k) => ({
    id: 'a' + (from + k), title: 'Œuvre ' + (from + k), artist: '', tile_url: '/api/v1/artworks/a' + (from + k) + '/tile.jpg?v=0' })) }) });
  const { p, f, t } = open({ routes: { 'GET /artworks': [page(0, 'c2'), page(24, null)] } });
  f.flush(); t.flush();
  assert.ok(t.asked.length <= 6, 'vignettes des tuiles posées seulement : ' + t.asked.length);
  const revoked = [];
  globalThis.URL.revokeObjectURL = (u) => revoked.push(u);
  for (let i = 0; i < 17; i++) { p.onKey('right'); t.flush(); }
  assert.equal(f.calls.filter((c) => /artworks/.test(c.url)).length, 1);
  p.onKey('right');
  const more = f.calls.filter((c) => /artworks/.test(c.url));
  assert.equal(more.length, 2);
  assert.equal(more[1].url, 'http://af.test:8765/api/v1/artworks?cursor=c2');
  f.flush();
  for (let i = 0; i < 40; i++) p.onKey('right');
  assert.equal(f.calls.filter((c) => /artworks/.test(c.url)).length, 2, 'dernière page : plus de requête');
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
    artwork: j.artwork && { id: j.artwork.id, title: j.artwork.title, artist: '', tileUrl: '' }, pause: j.pause, artworkOfDay: null };
}
