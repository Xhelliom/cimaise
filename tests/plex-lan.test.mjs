// Repli sur le réseau local quand plex.direct ne répond plus (sans internet) : api/lan.ts et son branchement dans le module.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

let px;
before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plexlan-'));
  const es5 = join(dir, 'es5');
  const t = spawnSync('node_modules/.bin/tsc', ['-p', 'packages/plex/tsconfig.json', '--outDir', es5], { encoding: 'utf8' });
  assert.equal(t.status, 0, t.stdout + t.stderr);
  const out = join(dir, 'px.cjs');
  await build({
    stdin: { resolveDir: es5, contents: "export * from './plex/src/index.js'; export * from './plex/src/playback/index.js'; export * as diag from './tv-core/src/diag.js';" },
    bundle: true, format: 'cjs', target: 'es5', outfile: out, logLevel: 'warning',
  });
  px = createRequire(import.meta.url)(out);
});
// La session partagée vit tant que l'app : on la remplace entre deux tests.
beforeEach(() => { if (px) px.liveSession({ uri: 'x', token: 'x' }); });

const DIRECT = 'https://192-168-1-20.' + '0'.repeat(32) + '.plex.direct:32400';
const LAN = 'http://192.168.1.20:32400';
const ID = { clientId: 'test-client-uuid', product: 'Cimaise', version: '0.0.0', platform: 'Tizen', device: 'Frame' };
const session = () => ({ uri: DIRECT, token: 'TOK', local: LAN });
const SECTIONS = readFileSync('tests/fixtures/plex/sections.json', 'utf8');

// direct / lan : 'down' (erreur réseau), un statut HTTP, ou un corps 200.
function net({ direct = 'down', lan = SECTIONS, resources } = {}) {
  const calls = [];
  const http = (req, cb) => {
    calls.push(req.url);
    const a = /plex\.tv/.test(req.url) ? resources : req.url.startsWith(LAN) ? lan : direct;
    setImmediate(() => {
      if (a === 'down' || a === undefined) return cb(new Error('réseau'));
      cb(null, typeof a === 'number' ? { status: a, body: '' } : { status: 200, body: a });
    });
    return { abort() {} };
  };
  http.calls = calls;
  return http;
}
const call = (fn) => new Promise((res) => fn((err, v) => res([err, v])));
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 2)); };
const get = (http, s) => call((cb) => px.getSections(px.withLanFallback(http, ID, s), ID, s, cb));

test('erreur réseau : /identity en local, puis requête rejouée ; session basculée, aucun appel à plex.tv', async () => {
  const s = session(), http = net();
  const [err, list] = await get(http, s);
  assert.equal(err, null);
  assert.ok(list.length > 0);
  assert.deepEqual(http.calls, [DIRECT + '/library/sections', LAN + '/identity', LAN + '/library/sections']);
  assert.equal(s.uri, LAN);
  assert.equal(s.primary, DIRECT);
  assert.ok(px.diag.report().includes('plex: hors ligne (réseau local) · http'));
});

test('une fois basculée : plus aucun essai sur plex.direct, même pour une URL construite avant', async () => {
  const s = session(), http = net();
  const wrapped = px.withLanFallback(http, ID, s);
  await get(http, s);
  http.calls.length = 0;
  await call((cb) => wrapped({ method: 'GET', url: DIRECT + '/library/onDeck', headers: {} }, cb));
  await get(http, s);
  assert.deepEqual(http.calls, [LAN + '/library/onDeck', LAN + '/library/sections']);
});

test('requêtes simultanées : un seul /identity local', async () => {
  const s = session(), http = net();
  const all = await Promise.all([get(http, s), get(http, s), get(http, s)]);
  assert.ok(all.every(([e]) => e === null));
  assert.equal(http.calls.filter((u) => u === LAN + '/identity').length, 1);
});

test('401, 404, 500 : pas de repli', async () => {
  for (const status of [401, 404, 500]) {
    const s = session(), http = net({ direct: status });
    const [err] = await get(http, s);
    assert.equal(err.status, status);
    assert.deepEqual(http.calls, [DIRECT + '/library/sections']);
    assert.equal(s.uri, DIRECT);
  }
});

test('session sans adresse locale : pas de repli', async () => {
  for (const local of [undefined, '']) {
    const s = { uri: DIRECT, token: 'TOK', local }, http = net();
    const [err] = await get(http, s);
    assert.equal(err.message, 'réseau');
    assert.deepEqual(http.calls, [DIRECT + '/library/sections']);
  }
});

test('repli refusé : l’erreur nomme le réglage « Connexions sécurisées », sans l’adresse ; session inchangée', async () => {
  const s = session(), http = net({ lan: 'down' });
  const [err] = await get(http, s);
  assert.match(err.message, /Connexions sécurisées sur « Préférées »/);
  assert.ok(!err.message.includes('192.168'));
  assert.equal(s.uri, DIRECT);
});

test('lecture : URL directe et sous-titre sur l’URI de repli', async () => {
  const s = session();
  await get(net(), s);
  const plan = { mode: 'direct', part: { key: '/library/parts/11/1/file.mkv' }, subtitleMode: 'external', subtitle: { key: '/library/streams/7' } };
  assert.equal(px.directPlaybackUrl(s, plan), LAN + '/library/parts/11/1/file.mkv?X-Plex-Token=TOK');
  assert.equal(px.subtitleUrl(s, plan), LAN + '/library/streams/7?X-Plex-Token=TOK');
});

test('assertPlexDirect : seule l’adresse locale mémorisée est admise en http, jamais une autre IP', () => {
  assert.doesNotThrow(() => px.assertPlexDirect({ uri: LAN, token: 'T', local: LAN }));
  for (const s of [{ uri: 'http://192.168.1.21:32400', local: LAN }, { uri: LAN }, { uri: 'http://203.0.113.5:32400', local: 'http://203.0.113.5:32400' }]) {
    assert.throws(() => px.assertPlexDirect({ token: 'T', ...s }), /plex\.direct/);
  }
});

const CUSTOM = 'https://plex.example.lan:443';
// Comme net(), avec une URL personnalisée : `custom` = 'down' ou un corps 200 ; le reste de plex.direct est coupé.
function net3(custom, lan = SECTIONS) {
  const base = net({ lan });
  const http = (req, cb) => {
    if (!req.url.startsWith(CUSTOM)) return base(req, cb);
    base.calls.push(req.url);
    setImmediate(() => (custom === 'down' ? cb(new Error('réseau')) : cb(null, { status: 200, body: custom })));
    return { abort() {} };
  };
  http.calls = base.calls;
  return http;
}

test('URL https personnalisée essayée avant l’IP : plex.direct → https → http', async () => {
  const s = { ...session(), custom: CUSTOM }, http = net3(SECTIONS);
  assert.equal((await get(http, s))[0], null);
  assert.deepEqual(http.calls, [DIRECT + '/library/sections', CUSTOM + '/identity', CUSTOM + '/library/sections']);
  assert.equal(s.uri, CUSTOM);
  assert.equal(px.directPlaybackUrl(s, { mode: 'direct', part: { key: '/library/parts/1/f.mkv' } }), CUSTOM + '/library/parts/1/f.mkv?X-Plex-Token=TOK');

  const t = { ...session(), custom: CUSTOM }, h2 = net3('down');
  assert.equal((await get(h2, t))[0], null);
  assert.deepEqual(h2.calls, [DIRECT + '/library/sections', CUSTOM + '/identity', LAN + '/identity', LAN + '/library/sections']);
  assert.equal(t.uri, LAN);
});

test('connexion : URL personnalisée marquée local=false retenue, IP prise sur la connexion locale même non choisie', async () => {
  const connections = [
    { uri: DIRECT, local: true, relay: false, address: '192.168.1.20', port: 32400 },
    { uri: CUSTOM, local: false, relay: false, address: 'plex.example.lan', port: 443 },
  ];
  const choose = async (http) => (await call((cb) => px.chooseConnection(http, ID, { name: 's', accessToken: 'TOK', owned: true, connections }, cb)))[1];
  assert.deepEqual(await choose(net({ direct: '{}' })), { ...session(), custom: CUSTOM });
  const viaCustom = await choose(net3('{}', 'down'));
  assert.deepEqual(viaCustom, { uri: CUSTOM, token: 'TOK', local: LAN, custom: CUSTOM });
  assert.doesNotThrow(() => px.assertPlexDirect(viaCustom));
  assert.throws(() => px.assertPlexDirect({ uri: 'https://autre.example.lan', token: 'T', custom: CUSTOM }), /plex\.direct/);
});

test('connexion : l’adresse de la connexion locale choisie est mémorisée, si elle est privée', async () => {
  const choose = async (c) => (await call((cb) => px.chooseConnection(net({ direct: '{}' }), ID,
    { name: 's', accessToken: 'TOK', owned: true, connections: [{ uri: DIRECT, local: true, relay: false, ...c }] }, cb)))[1];
  assert.deepEqual(await choose({ address: '192.168.1.20', port: 32400 }), session());
  assert.equal((await choose({ address: '203.0.113.5', port: 32400 })).local, undefined);
  assert.equal((await choose({ address: '192.168.1.20', port: 32400, local: false })).local, undefined);
});

const memStore = (prefs) => {
  const m = { 'cimaise.v1': JSON.stringify({ version: 1, prefs }) };
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } };
};
const doc = () => {
  const imgs = [];
  const mk = (tag) => {
    const attrs = {};
    const el = {
      tag, children: [], style: {}, textContent: '', className: '',
      classList: { add() {}, remove() {}, contains: () => false },
      appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
      removeChild(c) { el.children.splice(el.children.indexOf(c), 1); return c; },
      setAttribute(k, v) { attrs[k] = String(v); }, getAttribute: (k) => (k in attrs ? attrs[k] : null), removeAttribute(k) { delete attrs[k]; },
      getElementsByTagName: () => [], addEventListener() {},
    };
    if (tag === 'img') imgs.push(el);
    return el;
  };
  return { createElement: mk, getElementsByTagName: () => imgs, imgs };
};
const open = (prefs, http) => {
  const store = memStore(prefs), d = doc();
  const p = px.createPlexPanel({ doc: d, http, store, id: ID, now: () => 1000, nav: { push() {}, pop() {} } });
  return { p, store, d, prefs: () => JSON.parse(store.getItem('cimaise.v1')).prefs };
};

test('module hors ligne : l’accueil se charge en local, rien vers plex.tv, le stockage garde plex.direct', async () => {
  const lan = JSON.stringify({ MediaContainer: { size: 1, Metadata: [{ ratingKey: '1', type: 'movie', title: 'Film', thumb: '/library/metadata/1/thumb/9' }], Directory: [] } });
  const http = net({ lan });
  const o = open({ plexToken: 'ACCOUNT', plexSession: session() }, http);
  await flush();
  assert.ok(http.calls.some((u) => u.startsWith(LAN + '/library/onDeck')));
  assert.ok(!http.calls.some((u) => /plex\.tv/.test(u)));
  const srcs = o.d.imgs.map((i) => i.getAttribute('src')).filter(Boolean);
  assert.ok(srcs.length > 0 && srcs.every((u) => u.startsWith(LAN + '/photo/:/transcode?')), srcs.join('\n'));
  assert.deepEqual(o.prefs().plexSession, session());
  o.p.destroy();
});

test('session d’avant le repli : adresse locale demandée à plex.tv quand plex.direct répond, puis mémorisée', async () => {
  const resources = JSON.stringify([{ name: 's', provides: 'server', accessToken: 'TOK', owned: true,
    connections: [{ uri: DIRECT, address: '192.168.1.20', port: 32400, local: true, relay: false }] }]);
  const http = net({ direct: '{"MediaContainer":{}}', resources });
  const o = open({ plexToken: 'ACCOUNT', plexSession: { uri: DIRECT, token: 'TOK' } }, http);
  await flush();
  assert.deepEqual(o.prefs().plexSession, { ...session(), custom: '' });
  o.p.destroy();
});

test('session d’avant le repli, hors ligne : ni repli ni appel à plex.tv', async () => {
  const http = net({ direct: 'down' });
  const o = open({ plexToken: 'ACCOUNT', plexSession: { uri: DIRECT, token: 'TOK' } }, http);
  await flush();
  assert.ok(!http.calls.some((u) => /plex\.tv/.test(u) || u.startsWith(LAN)));
  o.p.destroy();
});

test('paquet : l’origine http locale de plex.env est déclarée dans la copie, sans jeton ni *', () => {
  const d = mkdtempSync(join(tmpdir(), 'lancfg-')), app = join(d, 'app'), env = join(d, 'plex.env');
  mkdirSync(app);
  writeFileSync(join(app, 'index.html'), '<script src="app.js"></script>');
  writeFileSync(join(app, 'config.xml'), '<widget>\n</widget>');
  writeFileSync(env, 'PLEX_SERVER_URL=https://192.168.1.20:32400\nPLEX_TOKEN=SECRET\nPLEX_CUSTOM_URL=https://plex.example.lan\n');
  const stage = join(d, 'stage'), none = join(d, 'absent');
  const r = spawnSync('node', ['scripts/build/local-config.mjs', app, stage, none, none, none, none, none, env], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const xml = readFileSync(join(stage, 'config.xml'), 'utf8');
  assert.ok(xml.includes('<access origin="http://192.168.1.20:32400" subdomains="false"/>'), xml);
  assert.ok(xml.includes('<access origin="https://plex.example.lan" subdomains="false"/>'), xml);
  assert.ok(!xml.includes('"*"') && !xml.includes('SECRET') && !existsSync(join(stage, 'local-config.js')));
  assert.ok(!readFileSync('apps/tv/config.xml', 'utf8').includes('origin="*"'));
});
