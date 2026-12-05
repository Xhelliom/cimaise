// Relais LAN (server/relais) : appairage TV ↔ téléphone, usage unique, expiration, secret de la TV, QR SVG.
// Le serveur tourne sur un port libre ; l'horloge est injectée pour l'expiration.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRelay, encodeQR, alignmentPositions } from '../server/relais/server.mjs';

const PUBLIC = 'http://relais.lan:8080';
let clock = 1_000_000;
let relay, base;
before(async () => {
  relay = createRelay({ publicUrl: PUBLIC, now: () => clock, limits: { create: 1000, submit: 1000, other: 1000 } });
  await new Promise((r) => relay.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${relay.server.address().port}`;
});
after(() => new Promise((r) => relay.server.close(r)));

const FIELDS = [{ id: 'url', label: 'Adresse', secret: false, placeholder: 'http://…' }, { id: 'token', label: 'Jeton', secret: true }];
async function pair(body = { fields: FIELDS, service: 'Art Frames' }) {
  const r = await fetch(base + '/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: r.status === 200 ? await r.json() : await r.text(), headers: r.headers };
}
const local = (u) => u.replace(PUBLIC, base);
const poll = (p, s = p.tvSecret) => fetch(`${base}/api/pair/${p.code}?s=${encodeURIComponent(s)}`);
const submit = (p, values) => fetch(local(p.phoneUrl), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(values).toString() });

test('POST /api/pair : code lisible, phoneUrl 128 bits, qrUrl, tvSecret, expiresIn 600, CORS ouvert', async () => {
  const { status, body, headers } = await pair();
  assert.equal(status, 200);
  assert.match(body.code, /^[2-9A-HJ-NP-Z]{6}$/);
  assert.doesNotMatch(body.code, /[01OI]/);
  assert.match(body.phoneUrl, /^http:\/\/relais\.lan:8080\/p\/[A-Za-z0-9_-]{22}$/);
  assert.equal(body.qrUrl, `${PUBLIC}/api/pair/${body.code}/qr.svg`);
  assert.ok(body.tvSecret.length >= 32);
  assert.equal(body.expiresIn, 600);
  assert.equal(headers.get('access-control-allow-origin'), '*');
  const pre = await fetch(base + '/api/pair', { method: 'OPTIONS' });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
});

test('POST /api/pair refuse des champs invalides', async () => {
  for (const b of [{}, { fields: [] }, { fields: [{ id: 'a b', label: 'x' }] }, { fields: [{ id: 'a', label: '' }] }, { fields: [{ id: 'a', label: 'x' }, { id: 'a', label: 'y' }] }]) {
    assert.equal((await pair(b)).status, 400, JSON.stringify(b));
  }
});

test('page du téléphone : FR, autonome, password pour un secret, code rappelé, sans script', async () => {
  const { body: p } = await pair();
  const r = await fetch(local(p.phoneUrl));
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /<html lang="fr">/);
  assert.match(html, /name="url" type="text"[^>]*placeholder="http:\/\/…"/);
  assert.match(html, /name="token" type="password"/);
  assert.ok(html.includes(p.code));
  assert.doesNotMatch(html, /<script|<link|\b(src|href)=/i);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('usage unique : 204 tant que rien, 200 une seule fois, puis 404', async () => {
  const { body: p } = await pair();
  assert.equal((await poll(p)).status, 204);
  const s = await submit(p, { url: ' http://af.lan:8765 ', token: 'SECRET-123' });
  assert.equal(s.status, 200);
  assert.match(await s.text(), /Envoyé à la TV, tu peux fermer/);
  const first = await poll(p);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { values: { url: 'http://af.lan:8765', token: 'SECRET-123' } });
  assert.equal((await poll(p)).status, 404);
  assert.equal((await fetch(local(p.phoneUrl))).status, 404);
  assert.equal((await fetch(`${base}/api/pair/${p.code}/qr.svg`)).status, 404);
});

test('le téléphone ne peut pas renvoyer une seconde valeur ; un champ vide est refusé', async () => {
  const { body: p } = await pair();
  const empty = await submit(p, { url: 'x', token: '  ' });
  assert.equal(empty.status, 400);
  assert.match(await empty.text(), /Jeton/);
  assert.equal((await submit(p, { url: 'a', token: 'b' })).status, 200);
  assert.equal((await submit(p, { url: 'pirate', token: 'pirate' })).status, 410);
  assert.deepEqual((await (await poll(p)).json()).values, { url: 'a', token: 'b' });
});

test('tvSecret : 403 si absent ou faux, la valeur reste lisible avec le bon secret', async () => {
  const { body: p } = await pair();
  await submit(p, { url: 'a', token: 'b' });
  assert.equal((await fetch(`${base}/api/pair/${p.code}`)).status, 403);
  assert.equal((await poll(p, 'faux')).status, 403);
  assert.equal((await poll(p)).status, 200);
});

test('code inconnu : 404', async () => {
  assert.equal((await fetch(`${base}/api/pair/ZZZZZZ?s=x`)).status, 404);
});

test('expiration : après 10 min, plus rien (même avec une valeur envoyée)', async () => {
  const { body: p } = await pair();
  await submit(p, { url: 'a', token: 'b' });
  clock += 10 * 60 * 1000 - 1;
  const { body: q } = await pair();
  clock += 1;
  assert.equal((await poll(p)).status, 404);
  assert.equal((await fetch(local(p.phoneUrl))).status, 404);
  assert.equal((await poll(q)).status, 204, 'un appairage plus récent vit encore');
  assert.ok(!relay.pairs.has(p.phoneUrl.split('/p/')[1]), 'effacé de la mémoire');
});

test('20 appairages au plus en même temps', async () => {
  clock += 60 * 60 * 1000;
  for (let i = 0; i < 20; i++) assert.equal((await pair()).status, 200);
  assert.equal((await pair()).status, 503);
  clock += 10 * 60 * 1000;
  assert.equal((await pair()).status, 200);
});

test('limite de débit par IP', async () => {
  const r = createRelay({ publicUrl: PUBLIC, limits: { create: 2 } });
  await new Promise((ok) => r.server.listen(0, '127.0.0.1', ok));
  const u = `http://127.0.0.1:${r.server.address().port}/api/pair`;
  const post = () => fetch(u, { method: 'POST', body: JSON.stringify({ fields: FIELDS }) });
  assert.equal((await post()).status, 200);
  assert.equal((await post()).status, 200);
  assert.equal((await post()).status, 429);
  await new Promise((ok) => r.server.close(ok));
});

test('aucune dépendance npm ni journal des valeurs dans le relais', () => {
  const src = readFileSync('server/relais/server.mjs', 'utf8');
  for (const m of src.matchAll(/from '([^']+)'/g)) assert.match(m[1], /^node:/);
  const logs = src.match(/console\.\w+\([^;]*/g) || [];
  assert.equal(logs.length, 1);
  assert.doesNotMatch(logs[0], /values|tvSecret|token/);
});

// ───────────── QR : décodeur minimal (sans correction d'erreurs), plus zbarimg s'il est installé ─────────────

function svgToMatrix(svg) {
  const vb = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  assert.ok(vb && vb[1] === vb[2], 'viewBox carré');
  const size = +vb[1] - 8;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const d = /<path fill="#000" d="([^"]*)"/.exec(svg)[1];
  for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) for (let i = 0; i < +w; i++) m[+y - 4][+x - 4 + i] = true;
  assert.equal(d.replace(/M(\d+) (\d+)h(\d+)v1h-\3z/g, ''), '', 'chemin fait de rectangles seulement');
  return m;
}

function decodeMatrix(m) {
  const size = m.length, ver = (size - 17) / 4;
  assert.ok(Number.isInteger(ver) && ver >= 1 && ver <= 40);
  let fmt = 0;
  for (let i = 14; i >= 9; i--) fmt = (fmt << 1) | m[8][14 - i];
  fmt = (fmt << 1) | m[8][7]; fmt = (fmt << 1) | m[8][8]; fmt = (fmt << 1) | m[7][8];
  for (let i = 5; i >= 0; i--) fmt = (fmt << 1) | m[i][8];
  fmt ^= 0x5412;
  assert.equal(fmt >>> 13, 0, 'niveau de correction M');
  const mask = (fmt >>> 10) & 7;
  // Modules réservés.
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const box = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < size && y < size) fn[y][x] = true; };
  box(0, 0, 9, 9); box(size - 8, 0, 8, 9); box(0, size - 8, 9, 8);
  box(6, 0, 1, size); box(0, 6, size, 1);
  const al = alignmentPositions(ver);
  al.forEach((ay, i) => al.forEach((ax, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) return;
    box(ax - 2, ay - 2, 5, 5);
  }));
  if (ver >= 7) { box(size - 11, 0, 3, 6); box(0, size - 11, 6, 3); }
  const masks = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!fn[y][x]) bits.push(m[y][x] !== masks[mask](x, y) ? 1 : 0);
    }
  }
  const cw = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  // Désentrelacement (table M de la norme : blocs, codes de correction par bloc).
  const BL = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
  const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  const nb = BL[ver], total = cw.length, nShort = nb - (total % nb), shortData = Math.floor(total / nb) - EC[ver];
  const blocks = Array.from({ length: nb }, (_, j) => []);
  let k = 0;
  for (let i = 0; i < shortData + 1; i++) for (let j = 0; j < nb; j++) if (i < shortData || j >= nShort) blocks[j].push(cw[k++]);
  const data = blocks.flat();
  const db = data.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((s) => (b >>> s) & 1));
  const read = (p, n) => parseInt(db.slice(p, p + n).join(''), 2);
  assert.equal(read(0, 4), 4, 'mode octet');
  const lenBits = ver <= 9 ? 8 : 16, len = read(4, lenBits);
  const out = [];
  for (let i = 0; i < len; i++) out.push(read(4 + lenBits + i * 8, 8));
  return Buffer.from(out).toString('utf8');
}

test('qr.svg : SVG valide qui encode exactement phoneUrl', async () => {
  const { body: p } = await pair();
  const r = await fetch(`${base}/api/pair/${p.code}/qr.svg`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^image\/svg\+xml/);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  const svg = await r.text();
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" [^>]*>.*<\/svg>$/s);
  const m = svgToMatrix(svg);
  assert.deepEqual(m, encodeQR(p.phoneUrl).modules);
  assert.equal(decodeMatrix(m), p.phoneUrl);
});

test('encodeur : version auto et décodage sur plusieurs tailles', () => {
  for (const [len, ver] of [[10, 1], [14, 1], [15, 2], [60, 4], [180, 9], [300, 13], [2331, 40]]) {
    const t = 'h'.repeat(len);
    const q = encodeQR(t);
    assert.equal(q.version, ver, `longueur ${len}`);
    assert.equal(decodeMatrix(q.modules), t);
  }
  assert.throws(() => encodeQR('h'.repeat(2332)));
  assert.equal(decodeMatrix(encodeQR('é→ ✓').modules), 'é→ ✓');
});

test('zbarimg (si installé) lit le QR', { skip: spawnSync('zbarimg', ['--version']).error ? 'zbarimg absent' : false }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'relais-qr-'));
  for (const t of [`${PUBLIC}/p/AAAAAAAAAAAAAAAAAAAAAA`, 'x'.repeat(500)]) {
    const { size, modules } = encodeQR(t);
    const s = 4, dim = (size + 8) * s, px = Buffer.alloc(dim * dim, 255);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (modules[y][x]) {
      for (let dy = 0; dy < s; dy++) px.fill(0, ((y + 4) * s + dy) * dim + (x + 4) * s, ((y + 4) * s + dy) * dim + (x + 5) * s);
    }
    const f = join(dir, 'q.pgm');
    writeFileSync(f, Buffer.concat([Buffer.from(`P5\n${dim} ${dim}\n255\n`), px]));
    const r = spawnSync('zbarimg', ['-q', '--raw', f], { encoding: 'utf8' });
    assert.equal(r.stdout.trim(), t, r.stderr);
  }
});
