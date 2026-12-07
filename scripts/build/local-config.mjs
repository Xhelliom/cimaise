// Prépare la copie À EMPAQUETER d'une app : y ajoute local-config.js (URL et jeton Home Assistant lus dans ha.env ; URL et clé
// Overseerr lues dans overseerr.env) et le branche dans index.html avant app.js. Jamais appelé par le build : apps/tv/dist reste
// sans jeton. Avec overseerr.env, l'origine Overseerr est aussi déclarée (<access origin>) dans le config.xml de la copie seulement.
// Avec unsplash.env (UNSPLASH_ACCESS_KEY), la clé est posée en mémoire (window.__cimaiseUnsplash) et les origines
// api.unsplash.com et images.unsplash.com sont déclarées dans le config.xml de la copie (fond d'écran de l'accueil).
// Avec artframes.env (ARTFRAMES_URL, ARTFRAMES_TOKEN), adresse et jeton d'appareil sont posés en mémoire (window.__cimaiseArtFrames)
// et l'origine Art Frames est déclarée dans le config.xml de la copie (Art Frames n'envoie aucun en-tête CORS).
// Avec relais.env (RELAIS_URL, adresse du relais LAN server/relais), relaisUrl est pré-rempli dans cimaise.v1 s'il est vide (ligne
// « Depuis le téléphone » des Réglages) et l'origine du relais est déclarée dans le config.xml de la copie.
// Avec plex.env dont PLEX_SERVER_URL est une IP privée, l'origine http://<ip>:<port> (repli sans internet) est déclarée dans le
// config.xml de la copie, ainsi que celle de PLEX_CUSTOM_URL (facultative, URL https personnalisée) ; rien d'autre n'est repris.
// Usage : node scripts/build/local-config.mjs <dossier-app> <dossier-copie> [ha.env] [overseerr.env] [unsplash.env] [artframes.env] [relais.env] [plex.env]
// Sans fichier lisible et complet, la copie est identique à la source. Rien n'est jamais affiché.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [src, dst, envFile = '.local/ha.env', ovEnvFile, usEnvFile, afEnvFile, rlEnvFile, pxEnvFile] = process.argv.slice(2);
if (!src || !dst) { console.error('usage : local-config.mjs <dossier-app> <dossier-copie> [ha.env] [overseerr.env] [unsplash.env] [artframes.env] [relais.env] [plex.env]'); process.exit(2); }

rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });

function readEnv(file, keys) {
  if (!file) return null;
  try {
    const env = {};
    for (const l of readFileSync(file, 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
    return keys.every((k) => env[k]) ? env : null;
  } catch { return null; }
}
const env = readEnv(envFile, ['HA_URL', 'HA_TOKEN']);
const ov = readEnv(ovEnvFile, ['OVERSEERR_URL', 'OVERSEERR_API_KEY']);
const us = readEnv(usEnvFile, ['UNSPLASH_ACCESS_KEY']);
// ARTFRAMES_TOKEN facultatif : sans lui, seule l'origine est déclarée (le jeton arrive par « Depuis le téléphone »).
const af = readEnv(afEnvFile, ['ARTFRAMES_URL']);
const rl = readEnv(rlEnvFile, ['RELAIS_URL']);
let rlOrigin = null;
if (rl) {
  try { const u = new URL(rl.RELAIS_URL); if (!/^https?:$/.test(u.protocol)) throw 0; rlOrigin = u.origin; rl.RELAIS_URL = rl.RELAIS_URL.replace(/\/+$/, ''); }
  catch { console.error('local-config : RELAIS_URL illisible'); process.exit(1); }
}

const px = readEnv(pxEnvFile, ['PLEX_SERVER_URL']);
let pxOrigin = null, pxCustom = null;
if (px) {
  try {
    const u = new URL(px.PLEX_SERVER_URL);
    if (/^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(u.hostname) && /^[\d.]+$/.test(u.hostname)) pxOrigin = `http://${u.hostname}:${u.port || 32400}`;
    if (px.PLEX_CUSTOM_URL) { const c = new URL(px.PLEX_CUSTOM_URL); if (c.protocol === 'https:') pxCustom = c.origin; }
  } catch { console.error('local-config : PLEX_SERVER_URL ou PLEX_CUSTOM_URL illisible'); process.exit(1); }
}

if (!env && !ov && !us && !af && !rl && !pxOrigin && !pxCustom) { console.log('local-config : ni ha.env, ni overseerr.env, ni unsplash.env, ni artframes.env, ni relais.env complet, paquet sans pré-remplissage'); process.exit(0); }

let code = '';
// Pré-remplit seulement les valeurs vides : la saisie manuelle des Réglages reste prioritaire.
if (env) code += `try{var k='cimaise.v1',d=JSON.parse(localStorage.getItem(k)||'null')||{version:2,prefs:{}};d.prefs=d.prefs||{};if(!d.prefs.haUrl)d.prefs.haUrl=${JSON.stringify(env.HA_URL)};if(!d.prefs.haToken)d.prefs.haToken=${JSON.stringify(env.HA_TOKEN)};localStorage.setItem(k,JSON.stringify(d));}catch(e){}\n`;
// Overseerr : en mémoire seulement (window), jamais dans localStorage.
if (ov) code += `window.__cimaiseOverseerr={url:${JSON.stringify(ov.OVERSEERR_URL)},key:${JSON.stringify(ov.OVERSEERR_API_KEY)}};\n`;
// Unsplash : clé d'accès en mémoire seulement, comme Overseerr.
if (us) code += `window.__cimaiseUnsplash={key:${JSON.stringify(us.UNSPLASH_ACCESS_KEY)}};\n`;
// Art Frames : en mémoire seulement, comme Overseerr ; la saisie des Réglages (cimaise.v1) reste prioritaire.
if (af && af.ARTFRAMES_TOKEN) code += `window.__cimaiseArtFrames={url:${JSON.stringify(af.ARTFRAMES_URL)},token:${JSON.stringify(af.ARTFRAMES_TOKEN)}};\n`;
// Relais : adresse non secrète, dans cimaise.v1 comme une saisie (vide seulement : un réglage existant reste prioritaire).
if (rl) code += `try{var k='cimaise.v1',d=JSON.parse(localStorage.getItem(k)||'null')||{version:2,prefs:{}};d.prefs=d.prefs||{};if(!d.prefs.relaisUrl)d.prefs.relaisUrl=${JSON.stringify(rl.RELAIS_URL)};localStorage.setItem(k,JSON.stringify(d));}catch(e){}\n`;
if (code) {
writeFileSync(join(dst, 'local-config.js'), code);
const idx = join(dst, 'index.html');
const html = readFileSync(idx, 'utf8');
if (!/<script src="app\.js"><\/script>/.test(html)) { console.error('local-config : <script src="app.js"> introuvable dans index.html'); process.exit(1); }
writeFileSync(idx, html.replace('<script src="app.js"></script>', '<script src="local-config.js"></script>\n<script src="app.js"></script>'));
}

const origins = [];
if (ov) {
  try { origins.push(new URL(ov.OVERSEERR_URL).origin); } catch { console.error('local-config : OVERSEERR_URL illisible'); process.exit(1); }
}
// http://images… : repli quand la TV refuse le certificat de https://images.unsplash.com (Frame 2019, relevé le 10/11/2026).
if (af) {
  // http et https du même hôte : l'adresse saisie depuis le téléphone peut prendre l'un ou l'autre.
  try { const a = new URL(af.ARTFRAMES_URL); origins.push('http://' + a.host, 'https://' + a.host); } catch { console.error('local-config : ARTFRAMES_URL illisible'); process.exit(1); }
}
if (rlOrigin) origins.push(rlOrigin);
if (pxOrigin) origins.push(pxOrigin);
if (pxCustom) origins.push(pxCustom);
if (us) origins.push('https://api.unsplash.com', 'https://images.unsplash.com', 'http://images.unsplash.com');
const cfg = join(dst, 'config.xml');
if (origins.length && existsSync(cfg)) {
  const xml = readFileSync(cfg, 'utf8');
  if (!xml.includes('</widget>')) { console.error('local-config : </widget> introuvable dans config.xml'); process.exit(1); }
  writeFileSync(cfg, xml.replace('</widget>', origins.map((o) => `  <access origin="${o}" subdomains="false"/>\n`).join('') + '</widget>'));
}
console.log('local-config :' + (env ? ' Home Assistant pré-rempli' : '') + (ov ? ' Overseerr configuré (origine déclarée)' : '') + (us ? ' Unsplash configuré (origines déclarées)' : '') + (af ? (af.ARTFRAMES_TOKEN ? ' Art Frames configuré (origine déclarée)' : ' Art Frames : origine déclarée, jeton à saisir') : '') + (rl ? ' relais pré-rempli (origine déclarée)' : '') + (pxOrigin || pxCustom ? ' Plex en réseau local (origine déclarée)' : '') + ' dans la copie empaquetée');
