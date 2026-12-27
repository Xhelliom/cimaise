// Aperçu navigateur : sert apps/tv avec les mocks injectés (jamais écrits dans dist/ ni dans le .wgt).
// Chaque requête recompile depuis les sources : recharger la page suffit.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createCatalogue } from './explorer.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const bundle = async (entry, extra = {}) =>
  (await build({ absWorkingDir: root, entryPoints: [entry], bundle: true, write: false, format: 'iife', logLevel: 'silent', ...extra })).outputFiles[0].text;

// Session Plex de l'aperçu : le jeton vit dans .local/plex.env (jamais dans git). Ce script, servi en local seulement,
// l'écrit dans le stockage de l'app comme le fera la connexion par PIN. Sans plex.env : vide, le module Plex le dit.
let plexSession;
const plexSessionScript = async () => {
  plexSession ??= (async () => {
    try {
      const { call, loadClient, loadEnv, nodeHttp } = await import('../plex/lib.mjs');
      const env = loadEnv(), api = await loadClient();
      const id = { clientId: env.PLEX_CLIENT_ID, product: 'Cimaise', version: '0.0.0', platform: 'Tizen', device: 'Frame' };
      const [, servers] = await call((cb) => api.getServers(nodeHttp, id, env.PLEX_TOKEN, cb));
      const server = servers.find((x) => x.owned) ?? servers[0];
      const [err, ref] = await call((cb) => api.chooseConnection(nodeHttp, id, server, cb));
      if (err) throw err;
      return `try{var k='cimaise.v1',d=JSON.parse(localStorage.getItem(k)||'null')||{version:1,prefs:{}};d.prefs=d.prefs||{};d.prefs.plexSession=${JSON.stringify(ref)};d.prefs.plexClientId=${JSON.stringify(env.PLEX_CLIENT_ID)};localStorage.setItem(k,JSON.stringify(d));}catch(e){}`;
    } catch (e) {
      return `console.warn(${JSON.stringify('[aperçu] pas de session Plex : ' + String(e.message).replace(/\S{24,}/g, '…'))});`;
    }
  })();
  return [await plexSession, 'text/javascript'];
};

// Home Assistant dans l'aperçu : HA refuse le cross-origin (préflight OPTIONS 403, pas de cors_allowed_origins) alors que la TV
// passe sans souci. Le script servi pointe donc prefs.haUrl sur le relais /__ha/ de CE serveur (même origine) ; le relais ajoute
// le jeton de .local/ha.env (chemin absolu, ou HA_ENV_FILE) CÔTÉ SERVEUR. Le navigateur ne reçoit jamais le jeton : prefs.haToken
// n'est qu'un marqueur non secret (le client exige une valeur non vide), et tout Authorization entrant est ignoré.
const HA_ENV = '/home/swetterwald/git/cimaise/.local/ha.env';
const readHaEnv = () => {
  const env = {};
  for (const l of readFileSync(process.env.HA_ENV_FILE || HA_ENV, 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  if (!env.HA_URL || !env.HA_TOKEN) throw new Error('HA_URL ou HA_TOKEN absent');
  return { url: env.HA_URL.replace(/\/+$/, ''), token: env.HA_TOKEN };
};
const haSessionScript = async () => {
  try {
    readHaEnv();
    return [`try{var k='cimaise.v1',d=JSON.parse(localStorage.getItem(k)||'null')||{version:1,prefs:{}};d.prefs=d.prefs||{};d.prefs.haUrl=location.origin+'/__ha';d.prefs.haToken='relais-apercu';localStorage.setItem(k,JSON.stringify(d));}catch(e){}`, 'text/javascript'];
  } catch (e) {
    return [`console.warn('[aperçu] pas de session Home Assistant (ha.env illisible ou incomplet)');`, 'text/javascript'];
  }
};
const haProxy = (req, res) => {
  let ha;
  try { ha = readHaEnv(); } catch { res.writeHead(503).end('ha.env absent'); return; }
  const path = req.url.slice('/__ha'.length);
  if (!/^\/api\//.test(path) || path.includes('..')) { res.writeHead(404).end('introuvable'); return; }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const headers = { authorization: 'Bearer ' + ha.token };
    if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
    const body = chunks.length && req.method !== 'GET' && req.method !== 'HEAD' ? Buffer.concat(chunks) : undefined;
    fetch(ha.url + path, { method: req.method, headers, body, signal: AbortSignal.timeout(8000) })
      .then(async (r) => {
        const out = Buffer.from((await r.text()).split(ha.token).join('…'));
        res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' }).end(out);
      })
      .catch(() => res.writeHead(502).end("Home Assistant injoignable depuis l'aperçu"));
  });
};

// Overseerr dans l'aperçu : adresse et clé viennent de .local/overseerr.env (jamais de git ni du build). Overseerr n'envoie
// pas d'en-tête CORS (la TV passe par <access origin>) : le script servi réécrit les XHR vers son origine en /__overseerr/…,
// relayées ici. Lecture seule : le relais refuse tout sauf GET (pas de demande envoyée depuis l'aperçu). Les réglages saisis
// dans l'aperçu priment : adresse et clé ne sont écrites dans cimaise.v1 que si elles y manquent.
const OV_ENV = '/home/swetterwald/git/cimaise/.local/overseerr.env';
const readOvEnv = () => {
  const env = {};
  for (const l of readFileSync(process.env.OVERSEERR_ENV_FILE || OV_ENV, 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  if (!env.OVERSEERR_URL || !env.OVERSEERR_API_KEY) throw new Error('OVERSEERR_URL ou OVERSEERR_API_KEY absent');
  return { url: env.OVERSEERR_URL.replace(/\/+$/, ''), key: env.OVERSEERR_API_KEY };
};
const overseerrSessionScript = async () => {
  try {
    const ov = readOvEnv(), origin = new URL(ov.url).origin;
    return [`try{var k='cimaise.v1',d=JSON.parse(localStorage.getItem(k)||'null')||{version:1,prefs:{}};d.prefs=d.prefs||{};if(!d.prefs.overseerrUrl||!d.prefs.overseerrKey){d.prefs.overseerrUrl=${JSON.stringify(ov.url)};d.prefs.overseerrKey=${JSON.stringify(ov.key)};localStorage.setItem(k,JSON.stringify(d));}}catch(e){}
(function(){var o=XMLHttpRequest.prototype.open,p=${JSON.stringify(origin)};XMLHttpRequest.prototype.open=function(m,u){if(typeof u==='string'&&u.indexOf(p+'/')===0)arguments[1]='/__overseerr'+u.slice(p.length);return o.apply(this,arguments);};})();`, 'text/javascript'];
  } catch (e) {
    return [`console.warn('[aperçu] pas d\\'Overseerr (overseerr.env illisible ou incomplet)');`, 'text/javascript'];
  }
};
const overseerrProxy = (req, res) => {
  if (req.method !== 'GET') { res.writeHead(405).end('aperçu : lecture seule'); return; }
  let ov;
  try { ov = readOvEnv(); } catch { res.writeHead(503).end('overseerr.env absent'); return; }
  const headers = { accept: 'application/json' };
  if (req.headers['x-api-key']) headers['x-api-key'] = req.headers['x-api-key'];
  fetch(new URL(ov.url).origin + req.url.slice('/__overseerr'.length), { headers })
    .then(async (r) => res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' }).end(Buffer.from(await r.arrayBuffer())))
    .catch(() => res.writeHead(502).end('Overseerr injoignable depuis l\'aperçu'));
};

// Unsplash dans l'aperçu : clé lue dans .local/unsplash.env (jamais de git ni du build), posée en mémoire comme dans le paquet.
// L'API Unsplash envoie les en-têtes CORS : pas de relais. Sans fichier : pas de fond photo, comme un paquet sans clé.
const US_ENV = '/home/swetterwald/git/cimaise/.local/unsplash.env';
const unsplashSessionScript = async () => {
  try {
    let key = '';
    for (const l of readFileSync(process.env.UNSPLASH_ENV_FILE || US_ENV, 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0 && l.slice(0, i).trim() === 'UNSPLASH_ACCESS_KEY') key = l.slice(i + 1).trim(); }
    if (!key) throw new Error('clé absente');
    return [`window.__cimaiseUnsplash={key:${JSON.stringify(key)}};`, 'text/javascript'];
  } catch (e) {
    return [`console.warn('[aperçu] pas d\\'Unsplash (unsplash.env illisible ou incomplet) : fond teinté');`, 'text/javascript'];
  }
};

const SHELL = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>cimaise — aperçu</title>
<style>
html,body{margin:0;height:100%;background:#111;overflow:hidden}
#scene{position:absolute;left:50%;top:50%;border:0;background:#000;transform-origin:center;margin:0}
#hud{position:fixed;left:8px;top:8px;z-index:2;color:#9f9;font:14px monospace;background:#000a;padding:2px 6px}
</style></head><body>
<div id="hud"></div>
<!-- scène 1920×1080 (touche S : 1280×720) ; R recharge ; flèches/Entrée/Échap=Retour -->
<iframe id="scene" src="/app/index.html" width="1920" height="1080"></iframe>
<script src="/__mocks/preview.js"></script>
</body></html>`;

// Art Frames dans l'aperçu : maquette de /api/v1 servie par CE serveur sous /__artframes, nourrie des réponses enregistrées sur
// la branche du lot « API de pilotage » d'art-frames (mocks/artframes/api.json). Aucun serveur réel, aucun secret : le jeton
// de la maquette (« maquette-apercu ») est pré-rempli si les Réglages sont vides ; un autre jeton reçoit 401 comme le vrai.
const AF_TOKEN = 'maquette-apercu';
const afSessionScript = async () => [`try{var k='cimaise.v1',d=JSON.parse(localStorage.getItem(k)||'null')||{version:1,prefs:{}};d.prefs=d.prefs||{};if(!d.prefs.artframesUrl||!d.prefs.artframesToken){d.prefs.artframesUrl=location.origin+'/__artframes';d.prefs.artframesToken=${JSON.stringify(AF_TOKEN)};localStorage.setItem(k,JSON.stringify(d));}}catch(e){}`, 'text/javascript'];
const afTile = (title, n) => `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="${['#6a7f73', '#8a4b3c', '#3c5a8a'][n % 3]}"/><text x="240" y="145" font-family="sans-serif" font-size="32" fill="#fff" text-anchor="middle">${title.replace(/[<&]/g, '')}</text></svg>`;
// Image entière : proportions variées, jamais plus de 1040×780 (contrat de picture.jpg).
const afPicture = (title, n) => { const [w, h] = [[900, 758], [1040, 640], [560, 780]][n % 3]; return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${['#6a7f73', '#8a4b3c', '#3c5a8a'][n % 3]}"/><text x="${w / 2}" y="${h / 2}" font-family="sans-serif" font-size="32" fill="#fff" text-anchor="middle">${title.replace(/[<&]/g, '')}</text></svg>`; };
// La maquette retient ce qu'on lui demande (affichage, radio, playlist, garder, ne plus montrer) jusqu'à l'arrêt du serveur ;
// createArtframesMock en rend une neuve. Explorer : catalogue inventé de quelques milliers d'œuvres (explorer.mjs) ; en afficher ou
// en garder une la « télécharge » d'abord : la tâche reste en cours deux relectures.
const afThumb = (title, n) => { const [w, h] = [[400, 337], [400, 246], [287, 400]][n % 3]; return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="hsl(${(n * 47) % 360},28%,${30 + (n % 4) * 7}%)"/><circle cx="${w * 0.7}" cy="${h * 0.35}" r="${h / 7}" fill="hsl(${(n * 47 + 40) % 360},45%,68%)"/><path d="M0 ${h * 0.7} L${w * 0.35} ${h * 0.4} L${w * 0.6} ${h * 0.68} L${w * 0.8} ${h * 0.52} L${w} ${h * 0.72} V${h} H0Z" fill="hsl(${(n * 47 + 20) % 360},30%,20%)"/></svg>`; };
export const createArtframesMock = () => {
  let live = null;                       // ce qui remplace l'état enregistré après un « afficher » ou une radio
  const kept = [], hidden = [];          // identifiants, le dernier gardé en tête
  const got = [];                        // œuvres d'Explorer téléchargées, la dernière en tête
  const jobs = {};                       // tâches d'Explorer : relectures restantes, puis effet et résultat
  let catalogue = null, jobCount = 0;
  return (method, url, auth, body) => {
    const fx = JSON.parse(readFileSync(`${root}mocks/artframes/api.json`, 'utf8'));
    const send = (name) => [fx[name].status, fx[name].body];
    const u = new URL(url, 'http://maquette'), path = u.pathname.replace(/^\/__artframes/, '');
    if (!path.startsWith('/api/v1/')) return [404, { status: 'not-found' }];
    if (auth !== 'Bearer ' + AF_TOKEN) return send('signed-out');
    // « Ma sélection » : les deux œuvres enregistrées (Art Frames d'aujourd'hui, sans year, museum ni picture_url), puis celles du
    // lot « AJ » d'après son contrat. Découvertes : ?kind=discovery.
    const base = [...fx.artworks.body.artworks, ...fx['artworks-aj'].body.artworks], found0 = fx['artworks-discovery'].body.artworks, proposed = [...got, ...found0];
    // Playlist « fleurs » : 56 œuvres sur trois pages, titres repris d'une page à l'autre (lot « AJ », d'après son contrat).
    const flowers = ['playlist-artworks', 'playlist-artworks-2', 'playlist-artworks-3'].flatMap((n) => fx[n].body.artworks);
    const arts = [...base, ...proposed, ...flowers];   // toutes, pour les images
    const mine = [...kept.map((id) => proposed.find((a) => a.id === id)), ...base];
    const found = proposed.filter((a) => !kept.includes(a.id) && !hidden.includes(a.id));
    const known = [...mine, ...found, ...flowers];
    // Œuvres d'une playlist, dans son ordre ; Découverte : ses trouvailles, gardées comprises.
    const inPlaylist = { discovery: found0.filter((a) => !hidden.includes(a.id)), 'pl-noel': fx['artworks-aj'].body.artworks.slice(1), 'pl-fleurs': flowers, 'pl-hiver': [] };
    const until = () => new Date(Date.now() + 2 * 3600e3).toISOString();
    const hold = (over) => { const end = until(); live = { artwork: null, playlist: null, radio: null, screen: { id: 'artwork', name: 'Artwork' }, pause: { reason: 'hold', until: end }, ...over(end) }; };
    // --- Explorer
    catalogue ??= createCatalogue(fx._explorer);
    const own = (w) => got.find((a) => a.work === w.work);
    const download = (w) => {
      if (!own(w)) { const id = 'ex-' + w.n; got.unshift({ id, work: w.work, title: w.title, artist: w.artist, year: w.year, museum: w.museum, tile_url: `/api/v1/artworks/${id}/tile.jpg?v=0`, picture_url: `/api/v1/artworks/${id}/picture.jpg?v=0` }); }
      return own(w);
    };
    const later = (w, state, effect) => {
      const id = 'explorer-' + (++jobCount);
      jobs[id] = { left: own(w) ? 0 : 2, end: () => { const a = download(w); effect(a); return { id, tv: 'main', state, reason: null, message: '', artwork: a.id }; } };
      return [202, { job: id }];
    };
    const thumb = method === 'GET' && path.startsWith('/api/v1/explorer/thumbs/');
    if (thumb) { const w = catalogue.byThumb(path); return w ? [200, afThumb(w.title, w.n), 'image/svg+xml'] : send('unknown-work'); }
    if (method === 'GET' && path === '/api/v1/explorer') return [200, catalogue.rows()];
    if (method === 'GET' && /^\/api\/v1\/explorer\/(works|filters)$/.test(path)) {
      const f = catalogue.filters(u.searchParams);
      if (!f) return send('bad-filter');
      if (path.endsWith('filters')) return [200, catalogue.choices(f)];
      const cursor = u.searchParams.get('cursor');
      if (cursor !== null && !/^\d+$/.test(cursor)) return send('artworks-bad-cursor');
      const p = catalogue.page(f, cursor);
      return [200, { ...p, works: p.works.map((w) => {
        const a = own(w), t = catalogue.tile(w);
        return { work: w.work, id: a ? a.id : null, kind: a ? (kept.includes(a.id) ? 'selection' : 'discovery') : null, title: w.title, artist: w.artist, year: w.year, museum: w.museum, tile_url: t, picture_url: a ? a.picture_url : t };
      }) }];
    }
    if (method === 'POST' && path === '/api/v1/explorer/keep') {
      let b; try { b = JSON.parse(body || ''); } catch { return send('show-bad-request'); }
      if (!b || !b.work) return send('show-bad-request');
      const w = catalogue.find(b.work);
      return w ? later(w, 'kept', (a) => { if (!kept.includes(a.id)) kept.unshift(a.id); }) : send('unknown-work');
    }
    const job = /^\/api\/v1\/jobs\/(explorer-\d+)$/.exec(path);
    if (job && method === 'GET' && jobs[job[1]]) {
      const j = jobs[job[1]];
      if (j.left-- > 0) return [200, { id: job[1], tv: 'main', state: 'running', reason: null, message: '' }];
      return [200, j.result ??= j.end()];
    }
    const pic = /^\/api\/v1\/artworks\/([^/]+)\/picture\.jpg$/.exec(path);
    if (pic && method === 'GET') {
      const i = arts.findIndex((a) => a.id === pic[1] && a.picture_url);
      return i < 0 ? [404, { status: 'unknown-artwork' }] : [200, afPicture(arts[i].title, i), 'image/svg+xml'];
    }
    const act = /^\/api\/v1\/artworks\/([^/]+)\/(keep|hide)$/.exec(path);
    if (act && method === 'POST') {
      const a = (act[2] === 'keep' ? known : found).find((x) => x.id === act[1]);
      if (!a) return send('show-unknown-artwork');
      if (act[2] === 'hide') { hidden.push(a.id); return send('hide'); }
      if (!mine.includes(a)) kept.unshift(a.id);
      return [200, { status: 'kept', artwork: a }];
    }
    const tile = /^\/api\/v1\/artworks\/([^/]+)\/tile\.jpg$/.exec(path);
    if (tile && method === 'GET') {
      const i = arts.findIndex((a) => a.id === tile[1]);
      return i < 0 ? [404, { status: 'unknown-artwork' }] : [200, afTile(arts[i].title, i), 'image/svg+xml'];
    }
    const pl = /^\/api\/v1\/playlists\/([^/]+)\/artworks$/.exec(path);
    if (pl && method === 'GET') {
      const works = inPlaylist[decodeURIComponent(pl[1])], cursor = u.searchParams.get('cursor');
      if (!works) return send('show-unknown-playlist');
      const from = cursor === null ? 0 : works.findIndex((a) => a.id === cursor) + 1;
      if (cursor !== null && !from) return send('artworks-bad-cursor');
      const page = works.slice(from, from + 24);
      return [200, { artworks: page, next_cursor: from + 24 < works.length ? page[23].id : null }];
    }
    const route = method + ' ' + path;
    if (route === 'GET /api/v1/ping') return send('ping');
    if (route === 'GET /api/v1/state') return u.searchParams.get('tv') && u.searchParams.get('tv') !== 'main' ? send('state-unknown-tv') : [200, live ? { ...fx.state.body, ...live } : fx.state.body];
    if (route === 'GET /api/v1/artworks') {
      if (u.searchParams.get('cursor')) return send('artworks-bad-cursor');
      return u.searchParams.get('kind') === 'discovery' ? [200, { artworks: found, next_cursor: null }] : [200, { artworks: mine, next_cursor: null }];
    }
    if (route === 'GET /api/v1/layouts') return send('layouts');
    if (route === 'GET /api/v1/playlists') return send('playlists');
    if (route === 'POST /api/v1/resume') { live = null; return send('resume'); }
    // Radio : l'œuvre « Blue » est trop peu connue (409), les autres partent.
    if (route === 'POST /api/v1/radio') {
      let b; try { b = JSON.parse(body || ''); } catch { return send('show-bad-request'); }
      if (!b || [b.artwork, b.work].filter(Boolean).length !== 1) return send('show-bad-request');
      const from = b.work ? catalogue.find(b.work) : known.find((a) => a.id === b.artwork);
      if (!from) return send(b.work ? 'unknown-work' : 'show-unknown-artwork');
      if (from.id === base[0].id) return send('radio-too-little-known');
      hold((end) => ({ artwork: base.find((a) => a.id !== from.id && a.picture_url), radio: { name: `Plus comme « ${from.title} »`, until: end } }));
      return [202, { job: 'maquette-1' }];
    }
    if (route === 'POST /api/v1/show') {
      let b; try { b = JSON.parse(body || ''); } catch { return send('show-bad-request'); }
      if (!b || [b.artwork, b.work, b.layout, b.playlist].filter(Boolean).length !== 1) return send('show-bad-request');
      if (b.hold && !['next-change', 'hour', 'resumed'].includes(b.hold)) return send('show-bad-hold');
      if (b.work) {
        const w = catalogue.find(b.work);
        return w ? later(w, 'shown', (a) => hold(() => ({ artwork: a }))) : send('unknown-work');
      }
      const art = known.find((a) => a.id === b.artwork), layout = fx.layouts.body.layouts.find((l) => l.id === b.layout);
      const list = fx.playlists.body.playlists.find((p) => p.id === b.playlist);
      if (b.artwork && !art) return send('show-unknown-artwork');
      if (b.layout && !layout) return [404, { status: 'unknown-layout' }];
      if (b.playlist && !list) return send('show-unknown-playlist');
      if (list && !list.ready) return send('show-empty-playlist');
      if (layout) hold(() => ({ screen: { id: layout.id, name: layout.name } }));
      else if (art) hold(() => ({ artwork: art }));
      else hold(() => ({ artwork: arts.find((a) => a.tile_url === list.tile_url), playlist: { id: list.id, name: list.name } }));
      return [202, { job: 'maquette-1' }];
    }
    if (route === 'GET /api/v1/jobs/maquette-1') return [200, { ...fx['job-shown'].body, id: 'maquette-1' }];
    if (method === 'GET' && path.startsWith('/api/v1/jobs/')) return send('job-unknown');
    return [404, { status: 'not-found' }];
  };
};
export const artframesMock = createArtframesMock();
const artframesRoute = (req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const [status, out, type] = artframesMock(req.method, req.url, req.headers.authorization, Buffer.concat(chunks).toString('utf8'));
    res.writeHead(status, { 'content-type': type || 'application/json', 'cache-control': 'no-store' }).end(type ? out : JSON.stringify(out));
  });
};

// Relais LAN dans l'aperçu : le vrai relais (server/relais, en mémoire) monté sous /__relais de CE serveur. relaisUrl est
// pré-rempli si vide ; la « page téléphone » est /__relais/p/<id> (lien du QR), à ouvrir dans un autre onglet. Aucun secret.
let relay;
const relaisRoute = async (req, res) => {
  if (!relay) {
    const { createRelay } = await import('../../server/relais/server.mjs');
    relay = createRelay({ publicUrl: `http://${req.headers.host}/__relais` });
  }
  req.url = req.url.slice('/__relais'.length) || '/';
  relay.server.emit('request', req, res);
};
const relaisSessionScript = async () => [`try{var k='cimaise.v1',d=JSON.parse(localStorage.getItem(k)||'null')||{version:1,prefs:{}};d.prefs=d.prefs||{};if(!d.prefs.relaisUrl){d.prefs.relaisUrl=location.origin+'/__relais';localStorage.setItem(k,JSON.stringify(d));}}catch(e){}`, 'text/javascript'];

const routes = {
  '/': async () => [SHELL, 'text/html'],
  '/__mocks/mocks.js': async () => [await bundle('mocks/src/index.ts'), 'text/javascript'],
  '/__mocks/plex-session.js': plexSessionScript,
  '/__mocks/ha-session.js': haSessionScript,
  '/__mocks/overseerr-session.js': overseerrSessionScript,
  '/__mocks/unsplash-session.js': unsplashSessionScript,
  '/__mocks/artframes-session.js': afSessionScript,
  '/__mocks/relais-session.js': relaisSessionScript,
  '/__mocks/preview.js': async () => [await bundle('mocks/src/preview.ts'), 'text/javascript'],
  '/app/index.html': async () => [
    readFileSync(`${root}apps/tv/index.html`, 'utf8').replace('<head>', '<head>\n<script src="/__mocks/mocks.js"></script>\n<script src="/__mocks/plex-session.js"></script>\n<script src="/__mocks/ha-session.js"></script>\n<script src="/__mocks/overseerr-session.js"></script>\n<script src="/__mocks/unsplash-session.js"></script>\n<script src="/__mocks/artframes-session.js"></script>\n<script src="/__mocks/relais-session.js"></script>'),
    'text/html',
  ],
  '/app/app.js': async () => [await bundle('apps/tv/src/index.ts'), 'text/javascript'],
  '/demo/virtual': async () => [readFileSync(`${root}packages/tv-core/demo/virtual.html`, 'utf8'), 'text/html'],
  '/demo/virtual.js': async () => [await bundle('packages/tv-core/demo/virtual.ts'), 'text/javascript'],
  // Démo de l'accueil Dock v2 (packages/launcher/demo) : aperçu seulement.
  '/demo/home': async () => [readFileSync(`${root}packages/launcher/demo/home.html`, 'utf8'), 'text/html'],
  '/demo/home.js': async () => [await bundle('packages/launcher/demo/home.ts'), 'text/javascript'],
  '/demo/home.css': async () => [await bundle('packages/launcher/src/home/home.css', { external: ['*.woff2'] }), 'text/css'],
  '/demo/fonts/outfit-latin.woff2': async () => [readFileSync(`${root}packages/launcher/src/home/fonts/outfit-latin.woff2`), 'font/woff2'],
  '/app/plex.js': async () => [await bundle('apps/tv/src/chunks/plex.ts'), 'text/javascript'],
  '/app/settings.js': async () => [await bundle('apps/tv/src/chunks/settings.ts'), 'text/javascript'],
  '/app/artframes.js': async () => [await bundle('apps/tv/src/chunks/artframes.ts'), 'text/javascript'],
  '/app/explorer.js': async () => [await bundle('apps/tv/src/chunks/explorer.ts'), 'text/javascript'],
  '/app/overseerr.js': async () => [await bundle('apps/tv/src/chunks/overseerr.ts'), 'text/javascript'],
  '/app/fonts/outfit-latin.woff2': async () => [readFileSync(`${root}packages/launcher/src/home/fonts/outfit-latin.woff2`), 'font/woff2'],
  '/app/app.css': async () => [await bundle('apps/tv/src/style.css', { external: ['*.woff2'] }), 'text/css'],
};

// Maquettes statiques de packages/launcher/mockups et, sous /mockups/overseerr/ et /mockups/plex/, de packages/<module>/mockups
// (aperçu seulement, jamais dans le .wgt).
const MIME = { html: 'text/html', css: 'text/css', woff2: 'font/woff2', jpg: 'image/jpeg' };
const BINARY = new Set(['woff2', 'jpg']);
const mockupRoute = (url) => {
  const m = /^\/mockups\/(?:(overseerr|plex)\/)?([\w-]*(?:\.(html|css|woff2|jpg))?)$/.exec(url);
  if (!m) return null;
  const name = m[2] || (m[1] ? 'accueil.html' : 'index.html');
  const file = `${root}packages/${m[1] || 'launcher'}/mockups/${name}`;
  if (!existsSync(file)) return null;
  const ext = name.split('.').pop();
  return async () => [readFileSync(file, BINARY.has(ext) ? undefined : 'utf8'), MIME[ext]];
};

// Logos d'apps (packages/launcher/src/catalog/known-apps/logos) : /app/logos/<nom>.png (et /demo/logos/ pour la démo de l'accueil), noms simples seulement.
const logoRoute = (url) => {
  const m = /^\/(?:app|demo)\/logos\/([\w-]+\.png)$/.exec(url);
  const file = m && `${root}packages/launcher/src/catalog/known-apps/logos/${m[1]}`;
  return file && existsSync(file) ? async () => [readFileSync(file), 'image/png'] : null;
};

export function startDevServer({ port = 5173 } = {}) {
  const srv = createServer(async (req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    if (url.startsWith('/__overseerr/')) { overseerrProxy(req, res); return; }
    if (url.startsWith('/__ha/')) { haProxy(req, res); return; }
    if (url.startsWith('/__artframes/')) { artframesRoute(req, res); return; }
    if (url.startsWith('/__relais/')) { relaisRoute(req, res); return; }
    const route = routes[url] ?? mockupRoute(url) ?? logoRoute(url);
    if (!route) { res.writeHead(404).end('introuvable'); return; }
    try {
      const [body, type] = await route();
      res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
    } catch (e) {
      res.writeHead(500).end(String(e));
    }
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok(srv)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const srv = await startDevServer({ port: Number(process.env.PORT ?? 5173) });
  console.log(`Aperçu : http://127.0.0.1:${srv.address().port}/`);
}
