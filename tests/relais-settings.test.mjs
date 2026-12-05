// Réglages > « Depuis le téléphone » (Overseerr, Art Frames, Scènes) : QR et code du relais LAN, interrogation toutes les 2 s,
// arrêt au Retour / à la sortie de la vue / à l'expiration, valeurs enregistrées puis « Tester ». Le secret n'est jamais affiché.
// Aussi : relais.env dans local-config, maquette /__relais de l'aperçu, rien dans app.js.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { build } from 'esbuild';

let S;
before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relais-set-'));
  const es5 = join(dir, 'es5');
  const t = spawnSync('node_modules/.bin/tsc', ['-p', 'packages/launcher/tsconfig.json', '--outDir', es5], { encoding: 'utf8' });
  assert.equal(t.status, 0, t.stdout + t.stderr);
  const out = join(dir, 'settings.cjs');
  await build({ entryPoints: [join(es5, 'launcher/src/settings/index.js')], bundle: true, format: 'cjs', target: 'es5', outfile: out, logLevel: 'warning' });
  S = createRequire(import.meta.url)(out);
});

function fakeDoc() {
  const mk = (tag) => {
    const el = {
      tag, children: [], parent: null, className: '', textContent: '', attrs: {}, style: {}, value: '',
      appendChild(c) { c.parent = el; el.children.push(c); return c; },
      removeChild(c) { el.children.splice(el.children.indexOf(c), 1); c.parent = null; return c; },
      setAttribute(k, v) { el.attrs[k] = v; }, addEventListener() {}, focus() {}, blur() {},
    };
    Object.defineProperty(el, 'firstChild', { get: () => el.children[0] || null });
    Object.defineProperty(el, 'parentNode', { get: () => el.parent });
    return el;
  };
  return { createElement: mk, head: mk('head') };
}
const texts = (el) => [el.textContent, ...el.children.flatMap(texts)].filter(Boolean);
const find = (el, pred) => (pred(el) ? el : el.children.map((c) => find(c, pred)).find(Boolean) || null);

const SECRET = 'tv-SECRET-xyz_123';
const KEY = 'CLE-TRES-SECRETE-42';

// Relais simulé : chaque requête est mémorisée ; `reply` choisit la réponse. Minuteurs à la main (`tick`).
function fakeRelais() {
  const r = { reqs: [], aborted: 0, timers: new Map(), seq: 0, clock: 1000, pollReply: () => [204, ''] };
  r.http = (req, cb) => {
    r.reqs.push(req);
    if (req.method === 'POST') cb(null, { status: 200, body: JSON.stringify({ code: 'AB23CD', phoneUrl: 'http://r/p/x', qrUrl: 'http://autre/qr', tvSecret: SECRET, expiresIn: 600 }) });
    else { const [status, body] = r.pollReply(); if (status !== 'hang') cb(null, { status, body }); }
    return { abort() { r.aborted++; } };
  };
  r.deps = {
    url: 'http://relais.lan:8080/', http: r.http,
    timers: {
      set: (fn, ms) => { const id = ++r.seq; r.timers.set(id, { fn, ms }); return id; },
      clear: (id) => r.timers.delete(id),
      now: () => r.clock,
    },
  };
  r.tick = () => { const all = [...r.timers.entries()]; r.timers.clear(); for (const [, t] of all) { r.clock += t.ms; t.fn(); } };
  r.polls = () => r.reqs.filter((q) => q.method === 'GET').length;
  return r;
}

function open({ relais, ov = {}, af = {}, ha = {} } = {}) {
  const doc = fakeDoc(), log = { ov: [], af: [], ha: [], tests: [], loads: 0 };
  const panel = S.createSettings({
    doc, catalog: [], listInstalledApps: (ok) => ok([]), onChange() {}, onClose() {},
    modules: [{ id: 'overseerr', name: 'Overseerr', enabled: false, hasSettings: true }, { id: 'artframes', name: 'Art Frames', enabled: false, hasSettings: true },
      { id: 'scenes', name: 'Scènes', enabled: false, hasSettings: true }],
    onModule() {}, onModuleSettings() {}, moduleEnabled: () => false,
    ov: { url: 'https://overseerr.maison.lan', key: '', onConfig: (u, k) => log.ov.push([u, k]), test: (u, k, cb) => { log.tests.push(['ov', u, k]); cb(null, 'Overseerr répond.'); }, ...ov },
    af: { url: '', key: '', onConfig: (u, k) => log.af.push([u, k]), test: (u, k, cb) => { log.tests.push(['af', u, k]); cb(null, 'Art Frames joignable, jeton accepté.'); }, ...af },
    ha: { url: '', token: '', chosen: [], onConfig: (u, t) => log.ha.push([u, t]), onChosen() {}, listScenes: (cb) => { log.loads++; cb(null, [{ id: 'scene.a', name: 'Soir', area: null }]); }, ...ha },
    relais: relais && relais.deps,
  });
  const press = (...ks) => ks.forEach((k) => assert.equal(panel.onKey(k), true, k));
  const section = (i) => { press('up', 'up', 'up', 'enter'); for (let n = 0; n < i; n++) press('down'); press('right', 'enter'); };
  const t = () => texts(panel.el);
  return { panel, log, press, section, t };
}

test('sans relaisUrl, aucune ligne « Depuis le téléphone » (Overseerr, Art Frames, Scènes)', () => {
  for (const i of [0, 1, 2]) {
    const v = open();
    v.section(i);
    assert.ok(v.t().includes('Adresse'), 'section ouverte');
    assert.ok(!v.t().includes('Depuis le téléphone'), 'section ' + i);
  }
  // Adresse vide : pas de ligne non plus.
  const v = open({ relais: { deps: { url: '', http() {} } } });
  v.section(1);
  assert.ok(!v.t().includes('Depuis le téléphone'));
});

test('Art Frames : QR, code et consigne affichés ; le téléphone remplit adresse et jeton, enregistrés puis Tester', () => {
  const r = fakeRelais(), v = open({ relais: r });
  v.section(1);
  assert.ok(v.t().includes('Depuis le téléphone'));
  v.press('down', 'down', 'enter');
  const post = r.reqs[0];
  assert.equal(post.method, 'POST');
  assert.equal(post.url, 'http://relais.lan:8080/api/pair');
  const body = JSON.parse(post.body);
  assert.equal(body.service, 'Art Frames');
  assert.deepEqual(body.fields.map((f) => [f.id, !!f.secret]), [['url', false], ['key', true]]);
  assert.ok(v.t().includes('Scanne avec ton téléphone') && v.t().includes('AB23CD'));
  const img = find(v.panel.el, (e) => e.tag === 'img');
  assert.equal(img.attrs.src, 'http://relais.lan:8080/api/pair/AB23CD/qr.svg');
  assert.ok(!JSON.stringify(texts(v.panel.el)).includes(SECRET), 'secret de la TV affiché');
  // Rien encore (204) : on réessaie toutes les 2 s.
  assert.equal(r.timers.size, 1);
  assert.equal([...r.timers.values()][0].ms, 2000);
  r.tick();
  assert.equal(r.polls(), 1);
  assert.equal(r.reqs[1].url, 'http://relais.lan:8080/api/pair/AB23CD?s=' + encodeURIComponent(SECRET));
  assert.equal(r.timers.size, 1, 'interrogation reprogrammée');
  // Valeurs reçues : normalisées, enregistrées, Tester lancé ; plus d'interrogation.
  r.pollReply = () => [200, JSON.stringify({ values: { url: ' frames.maison.lan:8765/ ', key: ' ' + KEY + ' ' } })];
  r.tick();
  assert.deepEqual(v.log.af.at(-1), ['http://frames.maison.lan:8765', KEY]);
  assert.deepEqual(v.log.tests.at(-1), ['af', 'http://frames.maison.lan:8765', KEY]);
  assert.equal(r.timers.size, 0, 'interrogation arrêtée');
  assert.ok(v.t().includes('Art Frames joignable, jeton accepté.'));
  assert.ok(v.t().includes('http://frames.maison.lan:8765') && v.t().includes('••••••••'));
  const all = JSON.stringify(texts(v.panel.el));
  assert.ok(!all.includes(KEY) && !all.includes(SECRET), 'clé ou secret affiché');
});

test('Overseerr : même ligne, Tester avec la clé reçue', () => {
  const r = fakeRelais(), v = open({ relais: r });
  v.section(0);
  v.press('down', 'down', 'enter');
  assert.equal(JSON.parse(r.reqs[0].body).service, 'Overseerr');
  r.pollReply = () => [200, JSON.stringify({ values: { url: 'overseerr.maison.lan', key: KEY } })];
  r.tick();
  assert.deepEqual(v.log.ov.at(-1), ['https://overseerr.maison.lan', KEY]);
  assert.deepEqual(v.log.tests.at(-1), ['ov', 'https://overseerr.maison.lan', KEY]);
});

test('Scènes : le téléphone remplit adresse et jeton, enregistrés puis chargement des scènes', () => {
  const r = fakeRelais(), v = open({ relais: r });
  v.section(2);
  assert.ok(v.t().includes('Depuis le téléphone'));
  v.press('down', 'down', 'enter');
  assert.equal(JSON.parse(r.reqs[0].body).service, 'Home Assistant');
  assert.deepEqual(JSON.parse(r.reqs[0].body).fields.map((f) => f.id), ['url', 'token']);
  r.pollReply = () => [200, JSON.stringify({ values: { url: 'http://ha.lan:8123/', token: KEY } })];
  r.tick();
  assert.equal(v.log.ha.at(-1)[1], KEY);
  assert.equal(v.log.loads, 1, 'scènes chargées');
  assert.ok(v.t().includes('1 scène'));
  assert.ok(!JSON.stringify(texts(v.panel.el)).includes(KEY));
  // Les lignes suivantes restent à leur place : Pièce s'ouvre, une scène s'ajoute avec son rang 1.
  v.press('down', 'down', 'down', 'down', 'enter');
  assert.ok(v.t().includes('✓ 1'));
});

test('Retour pendant le QR : interrogation arrêtée (minuteur coupé, requête abandonnée), la section reste ouverte', () => {
  const r = fakeRelais(), v = open({ relais: r });
  v.section(1);
  v.press('down', 'down', 'enter');
  r.pollReply = () => ['hang'];
  r.tick();                                   // requête en cours, sans réponse
  v.press('back');
  assert.equal(r.aborted, 1, 'requête en cours abandonnée');
  assert.equal(r.timers.size, 0);
  assert.ok(v.t().includes('Depuis le téléphone') && !v.t().includes('Scanne avec ton téléphone'), 'retour à la liste de la section');
  const n = r.reqs.length;
  r.tick();
  assert.equal(r.reqs.length, n);
});

test('sortie de la vue (fermeture des Réglages) : interrogation arrêtée', () => {
  for (const i of [1, 2]) {
    const r = fakeRelais(), v = open({ relais: r });
    v.section(i);
    v.press('down', 'down', 'enter');
    assert.equal(r.timers.size, 1);
    v.panel.destroy();
    assert.equal(r.timers.size, 0, 'section ' + i);
  }
});

test('expiration (délai local ou 404 du relais) : arrêt et message ; pas de nouvelle requête', () => {
  const r = fakeRelais(), v = open({ relais: r });
  v.section(1);
  v.press('down', 'down', 'enter');
  r.clock += 600 * 1000;
  r.tick();
  assert.equal(r.polls(), 0, 'aucune requête après le délai');
  assert.equal(r.timers.size, 0);
  assert.ok(v.t().some((x) => /Code expiré/.test(x)));
  assert.ok(!v.t().includes('AB23CD'));
  const r2 = fakeRelais(), v2 = open({ relais: r2 });
  v2.section(0);
  v2.press('down', 'down', 'enter');
  r2.pollReply = () => [404, '{}'];
  r2.tick();
  assert.equal(r2.timers.size, 0);
  assert.ok(v2.t().some((x) => /Code expiré/.test(x)));
});

test('relais injoignable : message, pas de QR, aucune interrogation', () => {
  const r = fakeRelais();
  r.deps.http = (req, cb) => { r.reqs.push(req); cb(new Error('réseau')); };
  const v = open({ relais: r });
  v.section(1);
  v.press('down', 'down', 'enter');
  assert.ok(v.t().includes('Relais injoignable.'));
  assert.ok(!v.t().includes('Scanne avec ton téléphone'));
  assert.equal(r.timers.size, 0);
  v.press('back');
  assert.ok(!v.t().includes('Depuis le téléphone'), 'Retour quitte la section');
});

test('exemple d’adresse d’Art Frames : frames.maison.lan', () => {
  const src = readFileSync('packages/launcher/src/settings/artframes.ts', 'utf8');
  assert.ok(src.includes('ex. frames.maison.lan'));
  assert.ok(!src.includes('192.168.1.10'));
});

// ── local-config : relais.env ──
const mkApp = (d) => {
  const app = join(d, 'app'); mkdirSync(app);
  writeFileSync(join(app, 'index.html'), '<html><body><script src="app.js"></script></body></html>');
  writeFileSync(join(app, 'app.js'), '1');
  writeFileSync(join(app, 'config.xml'), '<widget>\n</widget>');
  return app;
};
const runCfg = (...a) => spawnSync('node', ['scripts/build/local-config.mjs', ...a], { encoding: 'utf8' });

test('local-config : RELAIS_URL pré-remplit relaisUrl s’il est vide et déclare l’origine du relais', () => {
  const d = mkdtempSync(join(tmpdir(), 'relais-cfg-')), app = mkApp(d), stage = join(d, 'stage'), x = join(d, 'absent.env');
  const env = join(d, 'relais.env'); writeFileSync(env, 'RELAIS_URL=http://relais.maison.lan:8080/\n');
  const r = runCfg(app, stage, x, x, x, x, env);
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(join(stage, 'config.xml'), 'utf8'), /<access origin="http:\/\/relais\.maison\.lan:8080" subdomains="false"\/>/);
  assert.ok(!existsSync(join(app, 'local-config.js')), 'source modifiée');
  const code = readFileSync(join(stage, 'local-config.js'), 'utf8');
  const play = (initial) => {
    const m = new Map(initial === null ? [] : [['cimaise.v1', JSON.stringify(initial)]]);
    vm.runInNewContext(code, { window: {}, localStorage: { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) } });
    return JSON.parse(m.get('cimaise.v1')).prefs;
  };
  assert.equal(play(null).relaisUrl, 'http://relais.maison.lan:8080');
  assert.equal(play({ version: 4, prefs: { relaisUrl: 'http://autre:1', a: 1 } }).relaisUrl, 'http://autre:1');
  assert.equal(play({ version: 4, prefs: { a: 1 } }).a, 1);
});

test('local-config : relais.env absent → pas de relaisUrl ; adresse illisible → refus', () => {
  const d = mkdtempSync(join(tmpdir(), 'relais-cfg-')), app = mkApp(d), x = join(d, 'absent.env');
  assert.equal(runCfg(app, join(d, 's1'), x, x, x, x, x).status, 0);
  assert.ok(!existsSync(join(d, 's1', 'local-config.js')));
  const bad = join(d, 'bad.env'); writeFileSync(bad, 'RELAIS_URL=ftp://x\n');
  assert.equal(runCfg(app, join(d, 's2'), x, x, x, x, bad).status, 1);
});

test('package.sh passe .local/relais.env à local-config', () => {
  assert.match(readFileSync('scripts/tizen/package.sh', 'utf8'), /local-config\.mjs.*"\$LOCAL_DIR\/artframes\.env" "\$LOCAL_DIR\/relais\.env"/);
});

// ── build et aperçu ──
test('build : le relais vit dans settings.js, rien dans app.js', () => {
  const r = spawnSync('npm', ['run', 'build'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const app = readFileSync('apps/tv/dist/app.js', 'utf8'), settings = readFileSync('apps/tv/dist/settings.js', 'utf8');
  for (const s of ['/api/pair', 'relaisUrl', 'appairage']) {
    assert.ok(!app.includes(s), s + ' dans app.js');
    assert.ok(settings.includes(s), s + ' absent de settings.js');
  }
});

test('aperçu : /__relais sert le vrai relais (QR, page téléphone, valeur relue une fois) et pré-remplit relaisUrl', async () => {
  const { startDevServer } = await import('../scripts/dev/server.mjs');
  const srv = await startDevServer({ port: 0 });
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    const p = await (await fetch(base + '/__relais/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ service: 'Art Frames', fields: [{ id: 'url', label: 'Adresse' }, { id: 'key', label: 'Jeton', secret: true }] }) })).json();
    assert.match(p.phoneUrl, /^http:\/\/127\.0\.0\.1:\d+\/__relais\/p\//);
    const qr = await fetch(`${base}/__relais/api/pair/${p.code}/qr.svg`);
    assert.equal(qr.headers.get('content-type'), 'image/svg+xml');
    assert.equal((await fetch(`${base}/__relais/api/pair/${p.code}?s=${p.tvSecret}`)).status, 204);
    const form = await (await fetch(p.phoneUrl)).text();
    assert.ok(form.includes(p.code) && form.includes('type="password"'));
    const sent = await fetch(p.phoneUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'url=frames.lan&key=K1' });
    assert.ok((await sent.text()).includes('Envoyé à la TV'));
    assert.deepEqual((await (await fetch(`${base}/__relais/api/pair/${p.code}?s=${p.tvSecret}`)).json()).values, { url: 'frames.lan', key: 'K1' });
    assert.equal((await fetch(`${base}/__relais/api/pair/${p.code}?s=${p.tvSecret}`)).status, 404);
    const html = await (await fetch(base + '/app/index.html')).text();
    assert.ok(html.includes('/__mocks/relais-session.js'));
    assert.ok((await (await fetch(base + '/__mocks/relais-session.js')).text()).includes("'/__relais'"));
  } finally { srv.close(); }
});
