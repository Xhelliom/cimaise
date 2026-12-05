// Relais LAN de Cimaise : la TV demande un appairage, l'utilisateur scanne un QR et saisit la clé sur son téléphone,
// la TV relit la valeur une seule fois. Node 20+, aucune dépendance npm. Tout en mémoire ; aucune valeur journalisée.
//
//   POST /api/pair                 (TV)       → { code, phoneUrl, qrUrl, tvSecret, expiresIn }
//   GET  /api/pair/<code>?s=<sec>  (TV)       → 204 rien encore · 200 { values } une seule fois · 403 · 404
//   GET  /api/pair/<code>/qr.svg   (TV)       → QR de phoneUrl
//   GET  /p/<id> · POST /p/<id>    (tél.)     → formulaire, puis « Envoyé à la TV »
//
// Variables : PORT (8080), PUBLIC_URL (sinon http://<Host de la requête>), TRUST_PROXY=1 (IP lue dans X-Forwarded-For).
import { createServer } from 'node:http';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const TTL_MS = 10 * 60 * 1000;
export const MAX_PAIRS = 20;
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 signes : ni 0/O ni 1/I
const MAX_BODY = 16 * 1024;
const MAX_FIELDS = 10;
const MAX_VALUE = 4096;
// Requêtes par IP et par minute : création d'appairage, envoi du téléphone, le reste (la TV interroge toutes les 2 s).
const LIMITS = { create: 10, submit: 20, other: 120 };

// ───────────────────────────── Encodeur QR (mode octet, correction M, version 1 à 40) ─────────────────────────────
// D'après ISO/IEC 18004 ; même découpage que l'encodeur de référence de Nayuki (MIT), réécrit ici pour rester sans dépendance.
const ECC_PER_BLOCK_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

function rawDataModules(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (ver >= 7) r -= 36;
  }
  return r;
}
const dataCodewords = (ver) => Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK_M[ver] * BLOCKS_M[ver];

export function alignmentPositions(ver) {
  if (ver === 1) return [];
  const size = ver * 4 + 17;
  const n = Math.floor(ver / 7) + 2;
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const res = [6];
  for (let pos = size - 7; res.length < n; pos -= step) res.splice(1, 0, pos);
  return res;
}

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function rsDivisor(degree) {
  const r = new Array(degree).fill(0);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = gfMul(r[j], root);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return r;
}
function rsRemainder(data, div) {
  const r = new Array(div.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    for (let i = 0; i < r.length; i++) r[i] ^= gfMul(div[i], f);
  }
  return r;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Encode `text` (UTF-8) en QR ; rend la matrice modules[y][x] (true = sombre) et la version choisie. */
export function encodeQR(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  let ver = 1;
  for (; ver <= 40; ver++) {
    const bits = 4 + (ver <= 9 ? 8 : 16) + bytes.length * 8;
    if (bits <= dataCodewords(ver) * 8) break;
  }
  if (ver > 40) throw new Error('texte trop long pour un QR');
  const cap = dataCodewords(ver) * 8;

  // Flux de bits : mode octet (0100), longueur, données, terminateur, remplissage.
  const bb = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bb.push((val >>> i) & 1); };
  put(4, 4);
  put(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, cap - bb.length));
  put(0, (8 - (bb.length % 8)) % 8);
  for (let pad = 0xec; bb.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bb.length; i += 8) data.push(parseInt(bb.slice(i, i + 8).join(''), 2));

  // Blocs, correction Reed-Solomon, entrelacement.
  const nBlocks = BLOCKS_M[ver];
  const eccLen = ECC_PER_BLOCK_M[ver];
  const raw = Math.floor(rawDataModules(ver) / 8);
  const nShort = nBlocks - (raw % nBlocks);
  const shortLen = Math.floor(raw / nBlocks);
  const div = rsDivisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < nBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, div);
    if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const all = [];
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((b, j) => { if (i !== shortLen - eccLen || j >= nShort) all.push(b[i]); });
  }

  // Motifs fixes.
  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const al = alignmentPositions(ver);
  al.forEach((ay, i) => al.forEach((ax, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const drawFormat = (mask) => {
    const d = mask; // correction M = 00
    let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const bits = ((d << 10) | r) ^ 0x5412;
    const bit = (i) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    let r = ver;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const bits = (ver << 12) | r;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1, a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, dark); set(b, a, dark);
    }
  }

  // Placement en zigzag.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
      if (!fn[y][x] && i < all.length * 8) { mod[y][x] = ((all[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }

  // Masque de plus faible pénalité.
  const applyMask = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[m](x, y)) mod[y][x] = !mod[y][x]; };
  let best = 0, bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(m); drawFormat(m);
    const s = penalty(mod);
    if (s < bestScore) { best = m; bestScore = s; }
    applyMask(m);
  }
  applyMask(best); drawFormat(best);
  return { version: ver, size, modules: mod, mask: best };
}

function penalty(m) {
  const n = m.length;
  let score = 0, dark = 0;
  const line = (get) => {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) run++;
      else { if (run >= 5) score += run - 2; run = 1; }
    }
    for (let i = 0; i + 7 <= n; i++) {
      if (get(i) && !get(i + 1) && get(i + 2) && get(i + 3) && get(i + 4) && !get(i + 5) && get(i + 6)) {
        const light = (a, b) => { for (let k = a; k < b; k++) if (k >= 0 && k < n && get(k)) return false; return true; };
        if (light(i - 4, i) || light(i + 7, i + 11)) score += 40;
      }
    }
  };
  for (let y = 0; y < n; y++) line((i) => m[y][i]);
  for (let x = 0; x < n; x++) line((i) => m[i][x]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++;
    if (x + 1 < n && y + 1 < n && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  }
  const total = n * n;
  score += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

/** QR en SVG : un seul chemin (une ligne de modules contigus = un rectangle), marge de 4 modules, fond blanc. */
export function qrSvg(text) {
  const { size, modules } = encodeQR(text);
  const q = 4, dim = size + 2 * q;
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size;) {
      if (!modules[y][x]) { x++; continue; }
      let w = 1;
      while (x + w < size && modules[y][x + w]) w++;
      d += `M${x + q} ${y + q}h${w}v1h-${w}z`;
      x += w;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${dim * 8}" height="${dim * 8}" shape-rendering="crispEdges">` +
    `<rect width="${dim}" height="${dim}" fill="#fff"/><path fill="#000" d="${d}"/></svg>`;
}

// ───────────────────────────── Relais ─────────────────────────────

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sha = (s) => createHash('sha256').update(String(s)).digest();
const sameSecret = (a, b) => typeof a === 'string' && timingSafeEqual(sha(a), sha(b));

function newCode(taken) {
  for (;;) {
    let c = '';
    for (const b of randomBytes(6)) c += CODE_ALPHABET[b & 31];
    if (!taken.has(c)) return c;
  }
}

function validFields(f) {
  if (!Array.isArray(f) || f.length < 1 || f.length > MAX_FIELDS) return null;
  const seen = new Set(), out = [];
  for (const x of f) {
    if (!x || typeof x !== 'object') return null;
    if (typeof x.id !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(x.id) || seen.has(x.id)) return null;
    if (typeof x.label !== 'string' || !x.label || x.label.length > 100) return null;
    if (x.placeholder != null && (typeof x.placeholder !== 'string' || x.placeholder.length > 200)) return null;
    seen.add(x.id);
    out.push({ id: x.id, label: x.label, secret: x.secret === true, placeholder: x.placeholder || '' });
  }
  return out;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let len = 0;
    req.on('data', (c) => {
      len += c.length;
      if (len > MAX_BODY) { reject(Object.assign(new Error('corps trop gros'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const PAGE_CSS = 'body{font:17px/1.4 system-ui,sans-serif;margin:0;padding:24px;background:#111;color:#eee;max-width:32em;margin:auto}' +
  'h1{font-size:1.3em;margin:0 0 .3em}p{color:#aaa}label{display:block;margin:1.1em 0 .3em;font-weight:600}' +
  'input{box-sizing:border-box;width:100%;padding:.7em;font:inherit;border-radius:8px;border:1px solid #555;background:#222;color:#fff}' +
  'button{margin-top:1.5em;width:100%;padding:.9em;font:inherit;font-weight:700;border:0;border-radius:8px;background:#e5a00d;color:#111}' +
  '.code{font:700 1.2em ui-monospace,monospace;letter-spacing:.15em;color:#fff}.err{color:#f77}';

function page(title, body) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="referrer" content="no-referrer"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body>${body}</body></html>`;
}

function formPage(p, error) {
  const inputs = p.fields.map((f) =>
    `<label for="f-${esc(f.id)}">${esc(f.label)}</label>` +
    `<input id="f-${esc(f.id)}" name="${esc(f.id)}" type="${f.secret ? 'password' : 'text'}" required ` +
    `autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"` +
    (f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : '') + '>').join('');
  return page(`Cimaise — ${p.service}`,
    `<h1>${esc(p.service)}</h1><p>Code affiché sur la TV : <span class="code">${esc(p.code)}</span><br>` +
    `Vérifie qu'il correspond avant d'envoyer.</p>` + (error ? `<p class="err">${esc(error)}</p>` : '') +
    `<form method="post">${inputs}<button type="submit">Envoyer à la TV</button></form>`);
}

/**
 * Crée le relais. Options (tests) : publicUrl, now(), ttlMs, maxPairs, limits, trustProxy.
 * Rend { server, pairs } ; le serveur n'écoute pas encore.
 */
export function createRelay(opts = {}) {
  const now = opts.now || Date.now;
  const ttl = opts.ttlMs || TTL_MS;
  const maxPairs = opts.maxPairs || MAX_PAIRS;
  const limits = { ...LIMITS, ...(opts.limits || {}) };
  const trustProxy = !!opts.trustProxy;
  const byId = new Map(); // id → appairage
  const byCode = new Map(); // code → appairage
  const hits = new Map(); // "catégorie ip" → { n, reset }

  const drop = (p) => { byId.delete(p.id); byCode.delete(p.code); };
  const purge = () => {
    const t = now();
    for (const p of byId.values()) if (p.expiresAt <= t) drop(p);
    for (const [k, h] of hits) if (h.reset <= t) hits.delete(k);
  };
  const alive = (p) => { if (p && p.expiresAt > now()) return p; if (p) drop(p); return null; };
  const limited = (kind, ip) => {
    const t = now(), k = kind + ' ' + ip;
    let h = hits.get(k);
    if (!h || h.reset <= t) { h = { n: 0, reset: t + 60_000 }; hits.set(k, h); }
    return ++h.n > limits[kind];
  };
  const base = (req) => (opts.publicUrl || `http://${req.headers.host || 'localhost'}`).replace(/\/+$/, '');

  const send = (res, status, body, type, extra = {}) => {
    res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(type ? { 'Content-Type': type } : {}), ...extra });
    res.end(body);
  };
  const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');
  const html = (res, status, body) => send(res, status, body, 'text/html; charset=utf-8', {
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
  });

  async function handle(req, res) {
    const url = new URL(req.url, 'http://relais');
    const path = url.pathname;
    const ip = (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
    purge();

    if (path === '/healthz') return send(res, 200, 'ok', 'text/plain');

    if (path === '/api/pair' || path.startsWith('/api/pair/')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.method === 'OPTIONS') {
        return send(res, 204, '', null, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
      }
      if (path === '/api/pair') {
        if (req.method !== 'POST') return json(res, 405, { error: 'POST attendu' });
        if (limited('create', ip)) return json(res, 429, { error: 'trop de demandes' });
        let body;
        try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, e.status || 400, { error: 'JSON invalide' }); }
        const fields = validFields(body && body.fields);
        if (!fields) return json(res, 400, { error: 'fields invalide' });
        const service = typeof body.service === 'string' && body.service.trim() ? body.service.trim().slice(0, 60) : 'Cimaise';
        if (byId.size >= maxPairs) return json(res, 503, { error: 'trop d’appairages en cours' });
        const p = {
          id: randomBytes(16).toString('base64url'), code: newCode(byCode), tvSecret: randomBytes(24).toString('base64url'),
          fields, service, values: null, expiresAt: now() + ttl,
        };
        byId.set(p.id, p); byCode.set(p.code, p);
        const b = base(req);
        return json(res, 200, {
          code: p.code, phoneUrl: `${b}/p/${p.id}`, qrUrl: `${b}/api/pair/${p.code}/qr.svg`, tvSecret: p.tvSecret, expiresIn: Math.round(ttl / 1000),
        });
      }
      const m = /^\/api\/pair\/([A-Z0-9]{6})(\/qr\.svg)?$/.exec(path);
      if (!m) return json(res, 404, { error: 'inconnu' });
      if (req.method !== 'GET') return json(res, 405, { error: 'GET attendu' });
      if (limited('other', ip)) return json(res, 429, { error: 'trop de demandes' });
      const p = alive(byCode.get(m[1]));
      if (m[2]) {
        if (!p) return send(res, 404, 'inconnu ou expiré', 'text/plain; charset=utf-8');
        return send(res, 200, qrSvg(`${base(req)}/p/${p.id}`), 'image/svg+xml');
      }
      if (!p) return json(res, 404, { error: 'inconnu ou expiré' });
      if (!sameSecret(url.searchParams.get('s'), p.tvSecret)) return json(res, 403, { error: 'secret refusé' });
      if (!p.values) return send(res, 204, '');
      const values = p.values;
      drop(p); // usage unique : effacé dès la première lecture
      return json(res, 200, { values });
    }

    const pm = /^\/p\/([A-Za-z0-9_-]{22})$/.exec(path);
    if (pm) {
      if (limited(req.method === 'POST' ? 'submit' : 'other', ip)) return html(res, 429, page('Cimaise', '<h1>Trop de demandes</h1><p>Réessaie dans une minute.</p>'));
      const p = alive(byId.get(pm[1]));
      if (!p) return html(res, 404, page('Cimaise', '<h1>Lien expiré</h1><p>Relance l’appairage depuis la TV pour obtenir un nouveau QR code.</p>'));
      if (p.values) return html(res, 410, page('Cimaise', '<h1>Déjà envoyé</h1><p>La TV a reçu une valeur pour ce code. Tu peux fermer cette page.</p>'));
      if (req.method === 'GET') return html(res, 200, formPage(p));
      if (req.method !== 'POST') return html(res, 405, page('Cimaise', '<h1>Méthode refusée</h1>'));
      let form;
      try { form = new URLSearchParams(await readBody(req)); } catch (e) { return html(res, e.status || 400, page('Cimaise', '<h1>Envoi refusé</h1>')); }
      const values = {};
      for (const f of p.fields) {
        const v = (form.get(f.id) || '').trim();
        if (!v) return html(res, 400, formPage(p, `« ${f.label} » est vide.`));
        if (v.length > MAX_VALUE) return html(res, 400, formPage(p, `« ${f.label} » est trop long.`));
        values[f.id] = v;
      }
      p.values = values;
      return html(res, 200, page('Cimaise', `<h1>Envoyé à la TV, tu peux fermer</h1><p>${esc(p.service)} : la TV va récupérer la valeur dans quelques secondes.</p>`));
    }

    return send(res, 404, 'introuvable', 'text/plain; charset=utf-8');
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => { if (!res.headersSent) send(res, 500, 'erreur', 'text/plain'); else res.destroy(); });
  });
  const timer = setInterval(purge, 30_000);
  timer.unref();
  server.on('close', () => clearInterval(timer));
  return { server, pairs: byId };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8080;
  const { server } = createRelay({ publicUrl: process.env.PUBLIC_URL || '', trustProxy: process.env.TRUST_PROXY === '1' });
  server.listen(port, () => console.log(`relais Cimaise sur :${port}${process.env.PUBLIC_URL ? ' (' + process.env.PUBLIC_URL + ')' : ''}`));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
