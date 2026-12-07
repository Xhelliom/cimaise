// Repli sans internet contre le vrai serveur (lecture seule) : plex.direct est simulé injoignable (transport qui échoue au
// niveau réseau), tout le reste doit passer par l'URL https personnalisée s'il y en a une, puis (elle aussi coupée) par
// http://<ip locale>:<port>. La sortie ne contient ni jeton ni IP.
import { spawnSync } from 'node:child_process';
import { call, loadClient, loadEnv, makeRedact, nodeHttp } from './lib.mjs';

const env = loadEnv();
const redact = makeRedact(env);
const api = await loadClient(['plex/src/playback/index']);
const ID = { clientId: env.PLEX_CLIENT_ID, product: 'Cimaise', version: '0.0.0', platform: 'Tizen', device: 'Frame' };
let failed = 0;
const check = (name, cond, detail) => { if (!cond) failed++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (detail ? ' — ' + redact(detail) : '')); };

const [e1, servers] = await call((cb) => api.getServers(nodeHttp, ID, env.PLEX_TOKEN, cb));
if (e1) throw new Error('getServers : ' + e1.message);
const server = servers.filter((s) => s.owned)[0] || servers[0];
const [e2, ref] = await call((cb) => api.chooseConnection(nodeHttp, ID, server, cb));
if (e2) throw new Error('chooseConnection : ' + e2.message);
check('adresse locale mémorisée avec la session', !!ref.local, ref.local);
if (!ref.local) process.exit(1);

const urls = [];
const cut = (extra) => (req, cb) => {
  urls.push(req.url);
  if (/\.plex\.direct|plex\.tv/.test(req.url) || (extra && req.url.startsWith(extra))) { setImmediate(() => cb(new Error('réseau'))); return { abort() {} }; }
  return nodeHttp(req, cb);
};
if (ref.custom) {
  const c = { ...ref };
  const [e, l] = await call((cb) => api.getSections(api.withLanFallback(cut(), ID, c), ID, c, cb));
  check('URL https personnalisée essayée en premier', !e && c.uri === c.custom, e ? e.message : l.length + ' bibliothèque(s)');
} else console.log('  --   aucune URL https personnalisée publiée par plex.tv');
const http = api.withLanFallback(cut(ref.custom), ID, ref);
const [e3, sections] = await call((cb) => api.getSections(http, ID, ref, cb));
check('bibliothèques après bascule', !e3 && sections.length > 0, e3 ? e3.message : sections.length + ' bibliothèque(s)');
check('session basculée sur http local', ref.uri === ref.local, ref.uri);
const [e4, deck] = await call((cb) => api.getOnDeck(http, ID, ref, cb));
const [e5, recent] = await call((cb) => api.getRecentlyAdded(http, ID, ref, cb));
check('accueil (En cours, Ajoutés récemment)', !e4 && !e5, e4 || e5 ? (e4 || e5).message : deck.length + ' + ' + recent.length);
check('aucun appel à plex.tv', !urls.some((u) => /plex\.tv/.test(u)));

// Information, pas un critère : un serveur qui liste ce poste dans « autorisés sans authentification » répond 200 sans jeton.
const anon = await fetch(ref.uri + '/library/sections');
const bad = await fetch(ref.uri + '/library/sections', { headers: { 'X-Plex-Token': 'jeton-faux' } });
console.log('  --   en http : sans jeton HTTP ' + anon.status + ', jeton faux HTTP ' + bad.status);

const films = sections.find((s) => s.type === 'movie');
const [, page] = await call((cb) => api.getSectionItems(http, ID, ref, films.key, 0, 30, cb));
const film = page.items.find((i) => i.thumb);
const img = await fetch(api.photoUrl(ref, film.thumb, 240, 360));
check('affiche par le transcodeur photo', img.ok && /^image\//.test(img.headers.get('content-type')), 'HTTP ' + img.status);

const [, meta] = await call((cb) => api.getMetadata(http, ID, ref, film.ratingKey, cb));
const part = meta.Media[0].Part[0];
const url = api.directPlaybackUrl(ref, { mode: 'direct', part });
const r = await fetch(url, { headers: { Range: 'bytes=0-65535' } });
const n = (await r.arrayBuffer()).byteLength;
check('lecture directe : partie servie en http (Range)', r.status === 206 && n === 65536, 'HTTP ' + r.status + ', ' + n + ' octets');
const ff = spawnSync('ffmpeg', ['-v', 'error', '-i', url, '-t', '5', '-f', 'null', '-'], { encoding: 'utf8', timeout: 90000 });
if (ff.error && ff.error.code === 'ENOENT') console.log('  --   décodage : ffmpeg absent, non vérifié');
else check('lecture directe : 5 s décodées par ffmpeg', ff.status === 0, (ff.stderr || '').split(url).join('<url>').slice(0, 300));

console.log(failed ? failed + ' échec(s)' : 'tout passe');
process.exit(failed ? 1 : 0);
