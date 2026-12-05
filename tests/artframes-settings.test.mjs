// Réglages > Apps intégrées > Art Frames : même vue que les réglages Overseerr (adresse, jeton d'appareil, Tester), libellés
// propres ; jeton jamais affiché hors saisie ; adresse en http:// par défaut (Art Frames sert du HTTP sur le réseau local).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

let S;
before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'af-set-'));
  const es5 = join(dir, 'es5');
  const t = spawnSync('node_modules/.bin/tsc', ['-p', 'packages/launcher/tsconfig.json', '--outDir', es5], { encoding: 'utf8' });
  assert.equal(t.status, 0, t.stdout + t.stderr);
  const out = join(dir, 'settings.cjs');
  await build({ entryPoints: [join(es5, 'launcher/src/settings/index.js')], bundle: true, format: 'cjs', target: 'es5', outfile: out, logLevel: 'warning' });
  S = createRequire(import.meta.url)(out);
  const out2 = join(dir, 'af.cjs');
  await build({ entryPoints: [join(es5, 'launcher/src/settings/artframes.js')], bundle: true, format: 'cjs', target: 'es5', outfile: out2, logLevel: 'warning' });
  S.normalizeArtFramesUrl = createRequire(import.meta.url)(out2).normalizeArtFramesUrl;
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

function open(ov = {}) {
  const doc = fakeDoc(), log = { cfg: [], tests: 0, enabled: false };
  const panel = S.createSettings({
    doc, catalog: [], listInstalledApps: (ok) => ok([]), onChange() {}, onClose() { log.closed = true; },
    modules: [{ id: 'plex', name: 'Plex intégré', enabled: true, hasSettings: true }, { id: 'overseerr', name: 'Overseerr', enabled: false, hasSettings: true },
      { id: 'artframes', name: 'Art Frames', enabled: false, hasSettings: true }],
    onModule() {}, onModuleSettings() {},
    moduleEnabled: (id) => (id === 'artframes' ? log.enabled : id === 'plex'),
    ov: { url: 'https://overseerr.wetter.land', key: '', onConfig() { throw new Error('Overseerr touché'); }, test() { throw new Error('Overseerr touché'); } },
    af: {
      url: '', key: '',
      onConfig: (u, k) => { log.cfg.push([u, k]); log.enabled = !!(u && k); },
      test: (u, k, cb) => { log.tests++; log.lastTest = [u, k]; (log.impl || ((c) => c(null, 'Art Frames joignable, jeton accepté.')))(cb); },
      ...ov,
    },
  });
  const press = (...ks) => ks.forEach((k) => assert.equal(panel.onKey(k), true, k));
  const enter = () => press('up', 'up', 'up', 'enter', 'down', 'down', 'right', 'enter');   // Apps intégrées > Art Frames > Réglages
  const t = () => texts(panel.el);
  // Saisie au clavier technique : tout effacer, puis chaque caractère atteint au D-pad depuis le coin haut gauche.
  const GRID = ['abcdefghij', 'klmnopqrst', 'uvwxyz.-/:', '0123456789'];
  const home = () => { for (let i = 0; i < 6; i++) panel.onKey('up'); for (let i = 0; i < 12; i++) panel.onKey('left'); };
  const bottom = (n) => { home(); for (let i = 0; i < 4; i++) panel.onKey('down'); for (let i = 0; i < n; i++) panel.onKey('right'); panel.onKey('enter'); };
  const type = (s) => {
    bottom(4);                                   // tout effacer
    let upper = false;
    for (const ch of s) {
      const lo = ch.toLowerCase(), isUp = ch !== lo;
      if (/[a-z]/.test(lo) && isUp !== upper) { bottom(0); upper = isUp; }   // maj
      if (ch === '=') { bottom(1); continue; }
      const r = GRID.findIndex((g) => g.includes(lo));
      home();
      for (let i = 0; i < r; i++) panel.onKey('down');
      for (let i = 0; i < GRID[r].indexOf(lo); i++) panel.onKey('right');
      panel.onKey('enter');
    }
    bottom(6);                                   // valider
  };
  return { panel, log, press, enter, t, type };
}


test('Apps intégrées : Art Frames masqué au départ ; sa section montre l’adresse et le jeton non définis', () => {
  const { t, press } = open();
  press('up', 'up', 'up', 'enter');
  assert.ok(t().includes('Art Frames'));
  press('down', 'down', 'right', 'enter');
  assert.ok(t().includes('Art Frames'), 'titre de la section');
  assert.ok(t().includes('Adresse') && t().includes('Jeton') && t().includes('Tester la connexion'));
  assert.equal(t().filter((x) => x === 'Non définie').length, 2);
});

test('jeton saisi au clavier à l’écran : enregistré, jamais affiché ensuite ; le module passe Activé', () => {
  const { t, enter, press, type, log } = open({ url: 'http://192.168.1.10:8765' });
  enter();
  press('down', 'enter');
  assert.ok(t().some((x) => /Serveur › Appareils/.test(x)), 'où trouver le jeton');
  type('Tok9=');
  assert.deepEqual(log.cfg.at(-1), ['http://192.168.1.10:8765', 'Tok9=']);
  assert.ok(!t().some((x) => x.includes('Tok9')), 'le jeton n’est pas affiché');
  assert.ok(t().includes('••••••••'));
  press('back');
  assert.ok(t().includes('Activé'));
});

test('adresse saisie : http:// ajouté (HTTP sur le réseau local), / final retiré', () => {
  const { t, enter, press, type, log } = open();
  enter();
  press('enter');
  type('af.lan:8765/');
  assert.deepEqual(log.cfg.at(-1), ['http://af.lan:8765', '']);
  assert.ok(t().includes('http://af.lan:8765'));
  assert.equal(S.normalizeArtFramesUrl(' https://a.b// '), 'https://a.b');
  assert.equal(S.normalizeArtFramesUrl(''), '');
});

test('Tester : sans jeton, rien n’est appelé ; jeton du paquet : permis sans saisie ; erreur affichée', () => {
  const a = open({ url: 'http://af:8765' });
  a.enter();
  a.press('down', 'down', 'enter');
  assert.equal(a.log.tests, 0);
  assert.ok(a.t().includes('Renseigne l’adresse et le jeton.'));
  const b = open({ url: 'http://af:8765', packaged: true });
  b.enter();
  assert.ok(b.t().includes('Fournie par le paquet'));
  b.press('down', 'down', 'enter');
  assert.deepEqual(b.log.lastTest, ['http://af:8765', '']);
  assert.ok(b.t().includes('Art Frames joignable, jeton accepté.'));
  const c = open({ url: 'http://af:8765', key: 'k' });
  c.log.impl = (cb) => cb(new Error('jeton refusé'));
  c.enter();
  c.press('down', 'down', 'enter');
  assert.ok(c.t().includes('Échec : jeton refusé'));
});
