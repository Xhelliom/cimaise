// Client Art Frames (packages/artframes) : compilé comme sur la TV (tsc ES5 puis bundle), contre un faux transport nourri des
// réponses enregistrées sur la branche du lot « API de pilotage » d'art-frames (mocks/artframes/api.json). Aucun serveur réel.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

let api, bundle, es5Dir;
before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'artframes-api-'));
  es5Dir = join(dir, 'es5');
  const t = spawnSync('node_modules/.bin/tsc', ['-p', 'packages/artframes/tsconfig.json', '--outDir', es5Dir], { encoding: 'utf8' });
  assert.equal(t.status, 0, t.stdout + t.stderr);
  bundle = join(dir, 'artframes.cjs');
  await build({ entryPoints: [join(es5Dir, 'artframes/src/index.js')], bundle: true, format: 'cjs', target: 'es5', outfile: bundle, logLevel: 'warning' });
  api = createRequire(import.meta.url)(bundle);
});

const FX = JSON.parse(readFileSync('mocks/artframes/api.json', 'utf8'));
const TOKEN = 'FAKE-ARTFRAMES-TOKEN-0123456789abcdef';
const CFG = { url: 'http://af.example.test:8765', token: TOKEN };
const rec = (name) => ({ status: FX[name].status, body: JSON.stringify(FX[name].body) });

// Faux transport : routes = [[regex sur « MÉTHODE url », réponse | fonction]] ; enregistre les requêtes.
function fakeHttp(routes) {
  const calls = [];
  const http = (req, cb) => {
    calls.push(req);
    const r = routes.find((x) => x[0].test(req.method + ' ' + req.url));
    let live = true;
    if (!r) { setImmediate(() => cb(new Error('pas de route ' + req.method + ' ' + req.url))); return { abort() {} }; }
    const res = typeof r[1] === 'function' ? r[1](req) : r[1];
    setImmediate(() => { if (live) res.error ? cb(new Error(res.error)) : cb(null, { status: res.status, body: res.body }); });
    return { abort() { live = false; } };
  };
  http.calls = calls;
  return http;
}
const sync = (fn) => new Promise((resolve) => fn((err, v) => resolve([err, v])));
const one = (name, re = /./) => fakeHttp([[re, rec(name)]]);

function srcFiles(d) {
  return readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? srcFiles(join(d, f)) : [join(d, f)]));
}

test('ES5 à rappels : ni Promise, ni fetch, ni async dans le client ; bundle validé par es-check', () => {
  for (const f of srcFiles('packages/artframes/src')) {
    const code = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bPromise\b|\bfetch\s*\(|\basync\b|\bawait\b/, f);
  }
  assert.doesNotMatch(readFileSync(bundle, 'utf8'), /\bPromise\b|\bfetch\s*\(/);
  const r = spawnSync('node_modules/.bin/es-check', ['es5', bundle], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('état : GET /api/v1/state?tv=main, en-tête Bearer, vignettes en adresse absolue', async () => {
  const http = one('state');
  const [err, s] = await sync((cb) => api.getState(http, CFG, 'main', cb));
  assert.equal(err, null);
  const req = http.calls[0];
  assert.equal(req.method, 'GET');
  assert.equal(req.url, 'http://af.example.test:8765/api/v1/state?tv=main');
  assert.equal(req.headers.Authorization, 'Bearer ' + TOKEN);
  assert.equal(req.headers.Accept, 'application/json');
  assert.equal(req.body, undefined);
  assert.ok(req.timeoutMs > 0);
  const art = FX.state.body.artwork;
  const more = { year: '', museum: '', pictureUrl: '', kind: '' };   // Art Frames sans ces champs : vides, jamais undefined
  assert.deepEqual(s, {
    tv: { id: 'main', name: 'Frame 1' }, power: 'on', artMode: true, checkedAt: '2026-12-05T08:00:00+01:00',
    screen: { id: 'artwork', name: 'Artwork' },
    artwork: { id: art.id, title: 'Blue', artist: '', tileUrl: 'http://af.example.test:8765' + art.tile_url, ...more },
    pause: null, artworkOfDay: { id: art.id, title: 'Blue', artist: '', tileUrl: 'http://af.example.test:8765' + art.tile_url, ...more },
    radio: null, playlist: null
  });
  const [, rd] = await sync((cb) => api.getState(one('state-radio'), CFG, 'main', cb));
  assert.deepEqual([rd.radio, rd.playlist, rd.artwork.kind], [FX['state-radio'].body.radio, null, 'selection']);
  const [, pl] = await sync((cb) => api.getState(one('state-playlist'), CFG, 'main', cb));
  assert.deepEqual([pl.radio, pl.playlist], [null, { id: 'pl-fleurs', name: 'fleurs' }]);
});

test('état : pause « hold » avec échéance, veille sans échéance ; tv vide → main', async () => {
  const [, held] = await sync((cb) => api.getState(one('state-held'), CFG, 'main', cb));
  assert.deepEqual(held.pause, FX['state-held'].body.pause);
  assert.notEqual(held.artwork.id, held.artworkOfDay.id, 'œuvre choisie ≠ œuvre du jour');
  const http = one('state-standby');
  const [, sb] = await sync((cb) => api.getState(http, CFG, '', cb));
  assert.match(http.calls[0].url, /\?tv=main$/);
  assert.deepEqual([sb.power, sb.artMode, sb.pause], ['standby', false, { reason: 'standby', until: null }]);
});

test('œuvres : GET /api/v1/artworks, curseur encodé, dernière page → nextCursor null', async () => {
  const http = one('artworks');
  const [err, p] = await sync((cb) => api.listArtworks(http, CFG, 'selection', null, cb));
  assert.equal(err, null);
  assert.equal(http.calls[0].url, 'http://af.example.test:8765/api/v1/artworks');
  assert.equal(p.nextCursor, null);
  assert.deepEqual(p.artworks.map((a) => a.title), ['Blue', 'Red']);
  assert.ok(p.artworks.every((a) => a.tileUrl.startsWith('http://af.example.test:8765/api/v1/artworks/') && /tile\.jpg\?v=0$/.test(a.tileUrl)));
  const h2 = fakeHttp([[/./, { status: 200, body: JSON.stringify({ artworks: [], next_cursor: 'a b/c' }) }]]);
  const [, p2] = await sync((cb) => api.listArtworks(h2, CFG, 'selection', 'x+y=', cb));
  assert.equal(h2.calls[0].url, 'http://af.example.test:8765/api/v1/artworks?cursor=x%2By%3D');
  assert.equal(p2.nextCursor, 'a b/c');
  const [e3] = await sync((cb) => api.listArtworks(one('artworks-bad-cursor'), CFG, 'selection', 'nope', cb));
  assert.deepEqual([e3.code, e3.status, e3.reason], ['invalid', 400, 'bad-cursor']);
});

test('œuvres : year, museum et picture_url lus s’ils sont là ; kind de l’œuvre, sinon « selection » pour cette liste', async () => {
  const [, old] = await sync((cb) => api.listArtworks(one('artworks'), CFG, 'selection', null, cb));
  assert.deepEqual(old.artworks.map((a) => [a.year, a.museum, a.pictureUrl, a.kind]), [['', '', '', 'selection'], ['', '', '', 'selection']]);
  const body = structuredClone(FX['artworks-aj'].body);
  body.artworks[0].kind = 'discovery';
  const [, p] = await sync((cb) => api.listArtworks(fakeHttp([[/./, { status: 200, body: JSON.stringify(body) }]]), CFG, 'selection', null, cb));
  assert.deepEqual([p.artworks[0].year, p.artworks[0].museum, p.artworks[0].kind], ['1889', 'J. Paul Getty Museum', 'discovery']);
  assert.equal(p.artworks[0].pictureUrl, 'http://af.example.test:8765/api/v1/artworks/aj-irises/picture.jpg?v=0');
  assert.deepEqual([p.artworks[2].year, p.artworks[2].museum], ['', ''], 'museum null : vide');
});

test('découvertes et playlists : routes, kind, ready et vignette', async () => {
  const h = one('artworks-discovery');
  const [, d] = await sync((cb) => api.listArtworks(h, CFG, 'discovery', null, cb));
  assert.equal(h.calls[0].url, 'http://af.example.test:8765/api/v1/artworks?kind=discovery');
  assert.ok(d.artworks.every((a) => a.kind === 'discovery'));
  const h2 = one('artworks-discovery');
  await sync((cb) => api.listArtworks(h2, CFG, 'discovery', 'c', cb));
  assert.match(h2.calls[0].url, /\/artworks\?kind=discovery&cursor=c$/);
  const l = one('playlists');
  const [err, ps] = await sync((cb) => api.listPlaylists(l, CFG, cb));
  assert.equal(err, null);
  assert.equal(l.calls[0].url, 'http://af.example.test:8765/api/v1/playlists');
  assert.deepEqual(ps.map((p) => [p.id, p.ready, p.on]), [['discovery', true, false], ['pl-noel', true, true], ['pl-fleurs', true, false], ['pl-hiver', false, true]]);
  assert.deepEqual([ps[2].tileUrl, ps[3].tileUrl], ['http://af.example.test:8765/api/v1/artworks/aj-irises/tile.jpg?v=0', '']);
  const s = one('show');
  await sync((cb) => api.show(s, CFG, { playlist: 'pl-fleurs' }, cb));
  assert.deepEqual(JSON.parse(s.calls[0].body), { tv: 'main', playlist: 'pl-fleurs' });
});

test('œuvres d’une playlist : route, curseur, kind inconnu, refus', async () => {
  const h = one('playlist-artworks');
  const [err, p] = await sync((cb) => api.listPlaylistArtworks(h, CFG, 'a/b', null, cb));
  assert.equal(err, null);
  assert.equal(h.calls[0].url, 'http://af.example.test:8765/api/v1/playlists/a%2Fb/artworks');
  assert.deepEqual([p.artworks.length, p.nextCursor, p.artworks[0].kind], [24, 'aj-fleur-24', '']);
  const h2 = one('playlist-artworks-3');
  const [, last] = await sync((cb) => api.listPlaylistArtworks(h2, CFG, 'pl-fleurs', 'x+y', cb));
  assert.match(h2.calls[0].url, /\/playlists\/pl-fleurs\/artworks\?cursor=x%2By$/);
  assert.equal(last.nextCursor, null);
  const [e] = await sync((cb) => api.listPlaylistArtworks(one('show-unknown-playlist'), CFG, 'x', null, cb));
  assert.deepEqual([e.code, e.reason, e.message], ['not-found', 'unknown-playlist', 'playlist introuvable']);
});

test('garder, ne plus montrer, radio : routes, corps, tâches rendues ; 409 too-little-known rend le message d’Art Frames', async () => {
  const k = one('keep');
  assert.equal((await sync((cb) => api.keepArtwork(k, CFG, 'a b', cb)))[0], null);
  assert.deepEqual([k.calls[0].method, k.calls[0].url, k.calls[0].body], ['POST', 'http://af.example.test:8765/api/v1/artworks/a%20b/keep', undefined]);
  const h = one('hide');
  assert.deepEqual((await sync((cb) => api.hideArtwork(h, CFG, 'x', cb)))[1], []);
  assert.deepEqual([h.calls[0].method, h.calls[0].url], ['POST', 'http://af.example.test:8765/api/v1/artworks/x/hide']);
  assert.deepEqual((await sync((cb) => api.hideArtwork(one('hide-on-screen'), CFG, 'x', cb)))[1], [{ tv: 'main', job: '7WePw6u5up_d' }]);
  const r = one('radio');
  assert.equal((await sync((cb) => api.startRadio(r, CFG, { artwork: 'x', artMode: true }, cb)))[1], '7WePw6u5up_d');
  assert.equal(r.calls[0].url, 'http://af.example.test:8765/api/v1/radio');
  assert.deepEqual(JSON.parse(r.calls[0].body), { tv: 'main', artwork: 'x', artMode: true });
  const [e] = await sync((cb) => api.startRadio(one('radio-too-little-known'), CFG, { artwork: 'x' }, cb));
  assert.deepEqual([e.code, e.message], ['too-little-known', FX['radio-too-little-known'].body.message]);
});

test('écrans : GET /api/v1/layouts, ready conservé', async () => {
  const http = one('layouts');
  const [err, l] = await sync((cb) => api.listLayouts(http, CFG, cb));
  assert.equal(err, null);
  assert.equal(http.calls[0].url, 'http://af.example.test:8765/api/v1/layouts');
  assert.deepEqual(l, FX.layouts.body.layouts);
  const [, l2] = await sync((cb) => api.listLayouts(fakeHttp([[/./, { status: 200, body: '{"layouts":[{"id":"photos","name":"Photos","ready":false}]}' }]]), CFG, cb));
  assert.equal(l2[0].ready, false);
});

test('afficher : POST /api/v1/show en JSON (œuvre ou écran, hold), 202 → identifiant de tâche', async () => {
  const id = FX.artworks.body.artworks[1].id;
  const http = one('show');
  const [err, job] = await sync((cb) => api.show(http, CFG, { artwork: id, hold: 'hour' }, cb));
  assert.equal(err, null);
  assert.equal(job, FX.show.body.job);
  const req = http.calls[0];
  assert.equal(req.method, 'POST');
  assert.equal(req.url, 'http://af.example.test:8765/api/v1/show');
  assert.equal(req.headers['Content-Type'], 'application/json');
  assert.equal(req.headers.Authorization, 'Bearer ' + TOKEN);
  assert.deepEqual(JSON.parse(req.body), { tv: 'main', artwork: id, hold: 'hour' });
  const h2 = one('show-layout');
  await sync((cb) => api.show(h2, CFG, { tv: 'salon', layout: 'photos' }, cb));
  assert.deepEqual(JSON.parse(h2.calls[0].body), { tv: 'salon', layout: 'photos' });
  const h3 = one('show');
  await sync((cb) => api.show(h3, CFG, { artwork: id, artMode: true }, cb));
  assert.deepEqual(JSON.parse(h3.calls[0].body), { tv: 'main', artwork: id, artMode: true }, 'bascule en mode Art (AF4)');
});

test('afficher : rien, ou plusieurs choix → refusé sans requête', async () => {
  for (const req of [{}, { artwork: 'a', layout: 'b' }, { artwork: 'a', playlist: 'p' }]) {
    const http = one('show');
    const [err] = await sync((cb) => api.show(http, CFG, req, cb));
    assert.equal(err.code, 'invalid');
    assert.equal(http.calls.length, 0);
  }
});

test('afficher : refus enregistrés ramenés à un code lisible', async () => {
  const cases = [
    ['show-bad-request', 'invalid', 'bad-request'], ['show-bad-hold', 'invalid', 'bad-hold'],
    ['show-unknown-artwork', 'not-found', 'unknown-artwork'], ['show-needs-setup', 'needs-setup', 'needs-setup'],
    ['show-queue-full', 'busy', 'queue-full'], ['show-empty-playlist', 'empty-playlist', 'empty-playlist'],
    ['show-unknown-playlist', 'not-found', 'unknown-playlist'], ['state-unknown-tv', 'not-found', 'unknown-tv']
  ];
  for (const [name, code, reason] of cases) {
    const [err] = await sync((cb) => api.show(one(name), CFG, { artwork: 'x' }, cb));
    assert.deepEqual([err.code, err.status, err.reason], [code, FX[name].status, reason], name);
  }
});

test('reprendre : POST /api/v1/resume {tv}', async () => {
  const http = one('resume');
  const [err] = await sync((cb) => api.resume(http, CFG, 'main', cb));
  assert.equal(err, null);
  assert.equal(http.calls[0].method, 'POST');
  assert.equal(http.calls[0].url, 'http://af.example.test:8765/api/v1/resume');
  assert.deepEqual(JSON.parse(http.calls[0].body), { tv: 'main' });
});

test('tâches : GET /api/v1/jobs/<id> affichée, refusée avec motif, oubliée (404)', async () => {
  const http = one('job-shown');
  const [err, j] = await sync((cb) => api.getJob(http, CFG, FX.show.body.job, cb));
  assert.equal(err, null);
  assert.equal(http.calls[0].url, 'http://af.example.test:8765/api/v1/jobs/' + FX.show.body.job);
  assert.deepEqual(j, { id: FX.show.body.job, tv: 'main', state: 'shown', reason: null, message: FX['job-shown'].body.message, artMode: null });
  // AF4 (docs/api.md de la branche « Basculer en mode Art ») : état unconfirmed et champ art_mode.
  const body = JSON.stringify({ id: 'u', tv: 'main', state: 'unconfirmed', reason: 'unconfirmed', message: 'm', art_mode: 'unconfirmed' });
  const [, u] = await sync((cb) => api.getJob(fakeHttp([[/jobs/, { status: 200, body }]]), CFG, 'u', cb));
  assert.deepEqual([u.state, u.reason, u.artMode], ['unconfirmed', 'unconfirmed', 'unconfirmed']);
  const [, r] = await sync((cb) => api.getJob(one('job-refused'), CFG, 'k', cb));
  assert.deepEqual([r.state, r.reason], ['refused', 'asleep']);
  assert.ok(r.message);
  const h3 = one('job-unknown');
  const [e3] = await sync((cb) => api.getJob(h3, CFG, 'a/b', cb));
  assert.equal(h3.calls[0].url, 'http://af.example.test:8765/api/v1/jobs/a%2Fb');
  assert.deepEqual([e3.code, e3.reason], ['not-found', 'unknown-job']);
});

test('tester : GET /api/v1/ping', async () => {
  const http = one('ping');
  const [err] = await sync((cb) => api.testConnection(http, CFG, cb));
  assert.equal(err, null);
  assert.equal(http.calls[0].url, 'http://af.example.test:8765/api/v1/ping');
  const [e2] = await sync((cb) => api.testConnection(fakeHttp([[/./, { status: 200, body: '{"version":"1"}' }]]), CFG, cb));
  assert.equal(e2.code, 'format');
});

test('Explorer : rangées, œuvres filtrées et total, valeurs des filtres, garder, afficher et radio par work', async () => {
  const base = 'http://af.example.test:8765/api/v1';
  const [, rows] = await sync((cb) => api.getExplorer(one('explorer'), CFG, cb));
  assert.deepEqual(rows.theme[0], { key: 'winter', name: 'Neige et hiver', style: '', count: 498, tileUrl: base + '/explorer/thumbs/commons/29840616.webp' });
  assert.equal(rows.epoch[0].style, 'Impressionnisme et Belle Époque');
  const h = one('explorer-works');
  const [, page] = await sync((cb) => api.listExplorerWorks(h, CFG, { theme: 'winter', epoch: '1870-1914' }, '24', cb));
  assert.equal(h.calls[0].url, base + '/explorer/works?theme=winter&epoch=1870-1914&cursor=24');
  assert.deepEqual([page.total, page.nextCursor], [215, '24']);
  assert.deepEqual(page.artworks.map((a) => [a.id, a.work, a.kind]), [['', 'commons:29840616', ''], ['aj-argenteuil', 'commons:7', 'selection']]);
  const h2 = one('explorer-filters');
  const [, fl] = await sync((cb) => api.getExplorerFilters(h2, CFG, { theme: 'winter' }, cb));
  assert.equal(h2.calls[0].url, base + '/explorer/filters?theme=winter');
  assert.deepEqual([fl.epoch.total, fl.epoch.values[0].count, fl.epoch.values[1].style], [498, 215, '']);
  const h3 = one('explorer-keep');
  const [, job] = await sync((cb) => api.keepWork(h3, CFG, 'commons:7', cb));
  assert.deepEqual([job, h3.calls[0].method + ' ' + h3.calls[0].url, h3.calls[0].body], ['keepWork1', 'POST ' + base + '/explorer/keep', '{"work":"commons:7"}']);
  const [, kept] = await sync((cb) => api.getJob(one('job-kept'), CFG, job, cb));
  assert.deepEqual([kept.state, kept.artwork], ['kept', 'new-1']);
  const h4 = one('show');
  await sync((cb) => api.show(h4, CFG, { work: 'commons:7' }, cb));
  await sync((cb) => api.startRadio(h4, CFG, { work: 'commons:7' }, cb));
  assert.deepEqual(h4.calls.map((c) => JSON.parse(c.body)), [{ tv: 'main', work: 'commons:7' }, { tv: 'main', work: 'commons:7' }]);
  const [e1] = await sync((cb) => api.show(h4, CFG, { work: 'a:1', artwork: 'b' }, cb));
  assert.equal(e1.code, 'invalid');
  const [e2] = await sync((cb) => api.keepWork(one('unknown-work'), CFG, 'x:1', cb));
  assert.deepEqual([e2.code, e2.message], ['not-found', 'œuvre introuvable']);
  const [e3] = await sync((cb) => api.getExplorer(one('unreadable-catalogue'), CFG, cb));
  assert.equal(e3.status, 503);
});

test('jeton refusé, Art Frames sans mot de passe, trop d’essais, injoignable, réponse non JSON, non configuré', async () => {
  const [e1] = await sync((cb) => api.getState(one('signed-out'), CFG, 'main', cb));
  assert.deepEqual([e1.code, e1.status, e1.reason], ['unauthorized', 401, 'signed-out']);
  const [e2] = await sync((cb) => api.getState(one('setup'), CFG, 'main', cb));
  assert.deepEqual([e2.code, e2.reason], ['unauthorized', 'setup']);
  const [e3] = await sync((cb) => api.listLayouts(one('too-many-tries'), CFG, cb));
  assert.equal(e3.code, 'throttled');
  const [e4] = await sync((cb) => api.listLayouts(fakeHttp([[/./, { error: 'réseau' }]]), CFG, cb));
  assert.equal(e4.code, 'unreachable');
  const [e5] = await sync((cb) => api.listLayouts(fakeHttp([[/./, { status: 0, body: '' }]]), CFG, cb));
  assert.equal(e5.code, 'unreachable');
  const [e6] = await sync((cb) => api.listLayouts(fakeHttp([[/./, { status: 200, body: '<html>' }]]), CFG, cb));
  assert.equal(e6.code, 'format');
  const [e7] = await sync((cb) => api.listLayouts(fakeHttp([[/./, { status: 502, body: '<html>' }]]), CFG, cb));
  assert.deepEqual([e7.code, e7.status], ['http', 502]);
  for (const cfg of [null, { url: CFG.url, token: '' }, { url: '', token: TOKEN }]) {
    const http = one('ping');
    const [e] = await sync((cb) => api.testConnection(http, cfg, cb));
    assert.equal(e.code, 'config');
    assert.equal(http.calls.length, 0);
  }
});

test('le jeton n’apparaît dans aucun message d’erreur ni dans la console', async () => {
  const logged = [];
  const saved = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) { saved[k] = console[k]; console[k] = (...a) => logged.push(a.join(' ')); }
  const errs = [];
  try {
    const names = Object.keys(FX).filter((k) => !k.startsWith('_') && FX[k].status >= 400);
    for (const n of names) for (const call of [
      (h, cb) => api.getState(h, CFG, 'main', cb), (h, cb) => api.listArtworks(h, CFG, 'selection', null, cb), (h, cb) => api.listLayouts(h, CFG, cb),
      (h, cb) => api.show(h, CFG, { artwork: 'x' }, cb), (h, cb) => api.resume(h, CFG, 'main', cb), (h, cb) => api.getJob(h, CFG, 'j', cb),
      (h, cb) => api.testConnection(h, CFG, cb)
    ]) errs.push((await sync((cb) => call(one(n), cb)))[0]);
    errs.push((await sync((cb) => api.getState(fakeHttp([[/./, { error: 'Bearer ' + 'x' }]]), CFG, 'main', cb)))[0]);
    errs.push((await sync((cb) => api.getState(fakeHttp([[/./, { status: 200, body: 'pas du json ' }]]), CFG, 'main', cb)))[0]);
  } finally { Object.assign(console, saved); }
  assert.ok(errs.length > 50 && errs.every(Boolean));
  for (const e of errs) assert.ok(!(e.message + JSON.stringify(e) + String(e.stack)).includes(TOKEN), e.message);
  assert.equal(logged.filter((l) => l.includes(TOKEN)).length, 0);
  assert.ok(!readFileSync(bundle, 'utf8').includes('console.'), 'le client ne journalise rien');
});

test('adresse et jeton : Réglages d’abord, sinon le paquet ; « / » final retiré ; saisie enregistrée ensemble', () => {
  assert.equal(api.artframesConfigFrom({}, {}), null);
  assert.equal(api.artframesConfigFrom({ artframesUrl: 'http://a', artframesToken: '' }, {}), null);
  assert.deepEqual(api.artframesConfigFrom({ artframesUrl: 'http://a:8765//', artframesToken: 't' }, {}), { url: 'http://a:8765', token: 't' });
  const w = { __cimaiseArtFrames: { url: 'http://pkg:8765/', token: 'p' } };
  assert.deepEqual(api.artframesConfigFrom({}, w), { url: 'http://pkg:8765', token: 'p' });
  assert.deepEqual(api.artframesConfigFrom({ artframesUrl: 'http://moi', artframesToken: 'm' }, w), { url: 'http://moi', token: 'm' });
  const m = new Map();
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  api.saveArtFramesConfig('http://af:8765', 'tok', store);
  const prefs = JSON.parse(m.get('cimaise.v1')).prefs;
  assert.deepEqual([prefs.artframesUrl, prefs.artframesToken], ['http://af:8765', 'tok']);
});

test('maquette de l’aperçu : mêmes réponses enregistrées, jeton de maquette exigé, show puis tâche affichée', async () => {
  const artframesMock = (await import('../scripts/dev/server.mjs')).createArtframesMock();
  const A = 'Bearer maquette-apercu';
  assert.deepEqual(artframesMock('GET', '/__artframes/api/v1/state', 'Bearer autre'), [401, { status: 'signed-out' }]);
  assert.deepEqual(artframesMock('GET', '/__artframes/api/v1/state?tv=main', A), [200, FX.state.body]);
  assert.deepEqual(artframesMock('GET', '/__artframes/api/v1/layouts', A), [200, FX.layouts.body]);
  const id = FX.artworks.body.artworks[0].id;
  const [s, b] = artframesMock('POST', '/__artframes/api/v1/show', A, JSON.stringify({ tv: 'main', artwork: id }));
  assert.equal(s, 202);
  assert.equal(artframesMock('GET', '/__artframes/api/v1/jobs/' + b.job, A)[1].state, 'shown');
  assert.equal(artframesMock('POST', '/__artframes/api/v1/show', A, '{"artwork":"x","layout":"y"}')[0], 400);
  const [ts, , tt] = artframesMock('GET', FX.artworks.body.artworks[0].tile_url.replace(/^/, '/__artframes').split('?')[0], A);
  assert.deepEqual([ts, tt], [200, 'image/svg+xml']);
  // Lot « AJ » : image entière, découvertes, garder, ne plus montrer, radio.
  const call = (m, p, b) => artframesMock(m, '/__artframes' + p, A, b);
  assert.equal(call('GET', '/api/v1/artworks/aj-irises/picture.jpg?v=0')[2], 'image/svg+xml');
  assert.equal(call('GET', `/api/v1/artworks/${id}/picture.jpg`)[0], 404, 'œuvre d’aujourd’hui : pas d’image entière');
  assert.deepEqual(call('GET', '/api/v1/artworks?kind=discovery')[1], FX['artworks-discovery'].body);
  assert.equal(call('POST', '/api/v1/artworks/aj-argenteuil/keep')[1].status, 'kept');
  assert.equal(call('GET', '/api/v1/artworks')[1].artworks[0].id, 'aj-argenteuil', 'gardée : en tête de Ma sélection');
  assert.equal(call('POST', '/api/v1/artworks/aj-argenteuil/hide')[0], 404, 'gardée : plus une découverte');
  assert.equal(call('POST', '/api/v1/artworks/aj-roros/hide')[1].status, 'hidden');
  assert.deepEqual(call('GET', '/api/v1/artworks?kind=discovery')[1].artworks, []);
  assert.equal(call('POST', '/api/v1/artworks/aj-irises/hide')[0], 404, 'seulement une découverte');
  assert.equal(call('POST', '/api/v1/radio', '{"artwork":"aj-irises"}')[0], 202);
  const state = () => call('GET', '/api/v1/state')[1];
  assert.equal(state().radio.name, 'Plus comme « Irises »');
  assert.equal(call('POST', '/api/v1/show', '{"playlist":"pl-fleurs"}')[0], 202);
  assert.deepEqual([state().radio, state().playlist.id], [null, 'pl-fleurs']);
  assert.deepEqual(call('POST', '/api/v1/show', '{"playlist":"pl-hiver"}'), [409, FX['show-empty-playlist'].body]);
  for (const [q, name] of [['', ''], ['?cursor=aj-fleur-24', '-2'], ['?cursor=aj-fleur-48', '-3']]) {
    assert.deepEqual(call('GET', '/api/v1/playlists/pl-fleurs/artworks' + q), [200, FX['playlist-artworks' + name].body]);
  }
  assert.equal(call('GET', '/api/v1/playlists/pl-fleurs/artworks?cursor=x')[0], 400);
  assert.equal(call('GET', '/api/v1/playlists/x/artworks')[0], 404);
  assert.deepEqual(call('GET', '/api/v1/playlists/discovery/artworks')[1].artworks.map((a) => a.id), ['aj-argenteuil'], 'gardée comprise, écartée partie');
  assert.equal(call('POST', '/api/v1/resume', '{}')[0], 200);
  assert.deepEqual(state(), FX.state.body, 'automatique');
  assert.equal(call('POST', '/api/v1/radio', JSON.stringify({ artwork: id }))[0], 409);
  // Explorer : filtres cumulés, refus, et une œuvre affichée n'est qu'une découverte.
  const works = (q) => call('GET', '/api/v1/explorer/works' + q);
  assert.ok(works('?genre=landscapes')[1].total > 5000);
  const both = works('?genre=landscapes&museum=rijks')[1], choices = call('GET', '/api/v1/explorer/filters?genre=landscapes')[1];
  assert.equal(both.total, choices.museum.values.find((v) => v.key === 'rijks').count);
  assert.deepEqual([works('?genre=x')[0], works('?cursor=x')[0]], [400, 400]);
  const w = both.works[0], run = (j) => { let r; do r = call('GET', '/api/v1/jobs/' + j.job)[1]; while (r.state === 'running'); return r; };
  assert.equal(run(call('POST', '/api/v1/show', JSON.stringify({ work: w.work }))[1]).state, 'shown');
  assert.equal(works('?genre=landscapes&museum=rijks')[1].works[0].kind, 'discovery');
  assert.equal(run(call('POST', '/api/v1/explorer/keep', JSON.stringify({ work: w.work }))[1]).state, 'kept');
  assert.equal(works('?genre=landscapes&museum=rijks')[1].works[0].kind, 'selection');
  assert.equal(call('POST', '/api/v1/show', '{"work":"x:1"}')[0], 404);
  // Le client tourne contre la maquette (transport branché sur artframesMock).
  const http = (req, cb) => { const [st, body] = artframesMock(req.method, req.url.replace('http://apercu', ''), req.headers.Authorization, req.body); setImmediate(() => cb(null, { status: st, body: JSON.stringify(body) })); return { abort() {} }; };
  const cfg = { url: 'http://apercu/__artframes', token: 'maquette-apercu' };
  const [e1, l] = await sync((cb) => api.listArtworks(http, cfg, 'selection', null, cb));
  assert.equal(e1, null);
  assert.equal(l.artworks[2].tileUrl, 'http://apercu/__artframes' + FX.artworks.body.artworks[0].tile_url);
  const [e2] = await sync((cb) => api.resume(http, cfg, 'main', cb));
  assert.equal(e2, null);
});
