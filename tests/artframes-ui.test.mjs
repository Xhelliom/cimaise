// Écran Art Frames (packages/artframes/src/ui/home.ts) : en tête, rangées « Ma sélection » et « Écrans », OK = afficher puis
// suivi de la tâche, « Revenir à l'œuvre du jour », Retour sans rien envoyer, vignettes en blob: libérées. Transport, vignettes,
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
    'POST /show': rec('show'), 'GET /jobs': rec('job-shown'), 'POST /resume': rec('resume'), ...over
  };
  const http = (req, cb) => {
    calls.push(req);
    const path = req.url.replace(CFG.url + '/api/v1', '').replace(/[?/][^/]*$/, (m) => (m.charAt(0) === '?' ? '' : m));
    const key = req.method + ' ' + (path.startsWith('/jobs') ? '/jobs' : path.replace(/\?.*$/, ''));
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
  const p = U.createArtFramesPanel({ http: f.http, tiles: t.tiles, timers, doc, config: opts.config || (() => CFG), artMode: opts.artMode !== false });
  return { p, f, t, timers, root: p.el };
}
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

test('OK sur une œuvre : POST /show avec artMode, suivi de la tâche, « Sur la Frame maintenant », état relu', () => {
  const { p, f, timers, root } = open({ routes: { 'GET /state': [rec('state'), rec('state-held')] } });
  f.flush();
  p.onKey('right');
  p.onKey('enter');
  const show = f.calls[3];
  assert.equal(show.method + ' ' + show.url, 'POST http://af.test:8765/api/v1/show');
  assert.deepEqual(body(show), { tv: 'main', artwork: RED.id, artMode: true });
  assert.equal(text(root, 'af-msg'), 'Envoi : « Red »…');
  p.onKey('enter');
  assert.equal(f.calls.length, 4, 'une seule demande à la fois');
  assert.equal(text(root, 'af-msg'), 'Une demande est déjà en cours');
  f.flush();
  assert.equal(timers.q[0].ms, 1000);
  timers.run();
  assert.equal(f.calls[4].url, 'http://af.test:8765/api/v1/jobs/' + FX.show.body.job);
  f.flush();
  assert.equal(text(root, 'af-msg'), 'Sur la Frame maintenant : « Red »');
  assert.match(f.calls[5].url, /\/state\?tv=main$/, 'état relu après le résultat');
  assert.equal(text(root, 'af-now'), '« Red »');
  assert.match(text(root, 'af-mode'), /^En mode Art · choisi jusqu’à \d\d:\d\d$/);
  assert.deepEqual(byClass(byClass(root, 'af-r1')[0], 'vbadge').map((b) => b.parent.children[1].textContent), ['Red'], 'badge déplacé');
});

test('suivi : en file puis en cours, la tâche est relue chaque seconde jusqu’au résultat', () => {
  const running = { status: 200, body: JSON.stringify({ id: 'j', tv: 'main', state: 'running', reason: null, message: '' }) };
  const { p, f, timers, root } = open({ routes: { 'GET /jobs': [running, running, rec('job-shown')] } });
  f.flush();
  p.onKey('enter');
  f.flush(); timers.run(); f.flush();
  assert.equal(text(root, 'af-msg'), 'Passage en mode Art : « Blue »…');
  timers.run(); f.flush(); timers.run(); f.flush();
  assert.equal(text(root, 'af-msg'), 'Sur la Frame maintenant : « Blue »');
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
  const { p, f, root } = open({ routes: { 'POST /show': { status: 0, body: '' } } });
  f.flush();
  p.onKey('enter');
  f.flush();
  assert.equal(text(root, 'af-msg'), 'Art Frames injoignable');
});

test('non confirmé (AF4) et tâche oubliée', () => {
  const unconf = { status: 200, body: JSON.stringify({ id: 'j', tv: 'main', state: 'unconfirmed', reason: 'unconfirmed', message: 'x', art_mode: 'unconfirmed' }) };
  const a = open({ routes: { 'GET /jobs': unconf } });
  a.f.flush(); a.p.onKey('enter'); a.f.flush(); a.timers.run(); a.f.flush();
  assert.equal(text(a.root, 'af-msg'), 'Envoyé, mais la TV n’a pas confirmé le mode Art : « Blue »');
  const b = open({ routes: { 'GET /jobs': rec('job-unknown') } });
  b.f.flush(); b.p.onKey('enter'); b.f.flush(); b.timers.run(); b.f.flush();
  assert.equal(text(b.root, 'af-msg'), 'Résultat inconnu : Art Frames a oublié la demande');
});

test('sans bascule en mode Art (artMode faux) : rien de plus envoyé, « s’affichera en mode Art »', () => {
  const { p, f, timers, root } = open({ artMode: false });
  f.flush();
  p.onKey('enter');
  assert.deepEqual(body(f.calls[3]), { tv: 'main', artwork: BLUE.id });
  f.flush(); timers.run(); f.flush();
  assert.equal(text(root, 'af-msg'), 'S’affichera en mode Art : « Blue »');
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
