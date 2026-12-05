# Relais LAN (`cimaise-relais`)

Petit service du homelab pour **saisir une clé depuis le téléphone** au lieu de la taper à la télécommande :
la TV demande un appairage, affiche un QR code et un code à 6 signes ; on scanne, on remplit le formulaire sur le
téléphone, la TV récupère la valeur **une seule fois**.

Un seul fichier (`server.mjs`), Node 20+, **aucune dépendance npm** (l'encodeur QR est écrit dans le fichier).
Tout est en mémoire : un redémarrage efface les appairages en cours, ce qui est voulu.

## Lancer

```sh
docker run -d --name cimaise-relais -p 8080:8080 \
  -e PUBLIC_URL=http://relais.lan:8080 ghcr.io/xhelliom/cimaise-relais:0.1.N
# ou, sans Docker :
PUBLIC_URL=http://192.168.1.10:8080 node server/relais/server.mjs
```

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `8080` | Port d'écoute |
| `PUBLIC_URL` | `http://<en-tête Host de la requête>` | Adresse **que le téléphone peut joindre**, mise dans le QR |
| `TRUST_PROXY` | (vide) | `1` : l'IP du client est lue dans `X-Forwarded-For` (derrière un proxy inverse seulement) |

## Protocole

| Appel | Qui | Réponse |
|---|---|---|
| `POST /api/pair` `{fields:[{id,label,secret,placeholder?}], service}` | TV | `{code, phoneUrl, qrUrl, tvSecret, expiresIn: 600}` |
| `GET /api/pair/<code>/qr.svg` | TV | QR (SVG) de `phoneUrl` |
| `GET /api/pair/<code>?s=<tvSecret>` | TV, toutes les 2 s | `204` rien encore · `200 {values}` **une seule fois**, puis effacé · `403` mauvais secret · `404` expiré/inconnu |
| `GET /p/<id>` · `POST /p/<id>` | téléphone | formulaire HTML (FR, sans script ni CDN) · « Envoyé à la TV, tu peux fermer » |
| `GET /healthz` | Docker | `ok` |

- `code` : 6 signes parmi `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (ni 0/O, ni 1/I), rappelé sur la page du téléphone
  pour vérifier qu'on remplit le bon appairage.
- `phoneUrl` : `<PUBLIC_URL>/p/<id>`, `id` aléatoire de 128 bits en base64url.
- `fields` : 1 à 10 champs, `id` en `[A-Za-z0-9_.-]`, `secret: true` → `type=password`. Les valeurs sont nettoyées des
  espaces autour et obligatoires. Le téléphone n'envoie qu'une fois (`410` ensuite).
- CORS ouvert (`Access-Control-Allow-Origin: *`) sur `/api/pair*`, pour l'aperçu navigateur.

## Limites

- 10 minutes de vie, 20 appairages en cours au plus (`503` au-delà).
- Par IP et par minute : 10 créations, 20 envois du téléphone, 120 autres requêtes (`429`).
- Rien n'est journalisé hormis la ligne de démarrage ; aucune valeur, aucun secret, aucun chemin.

## Sécurité

À n'exposer que **sur le LAN** (pas de redirection de port). Une valeur ne sort qu'avec le `tvSecret`, que seule la TV
a reçu, et une seule fois. Le QR (et donc `phoneUrl`) se lit avec le seul `code` : quelqu'un sur le LAN qui devinerait
un code (32⁶ ≈ 10⁹ possibilités, 120 essais/min) pourrait envoyer une fausse valeur à la TV, pas lire la vraie.
En HTTP simple, la clé passe en clair sur le Wi-Fi local, comme les appels de la TV vers Art Frames ou Home Assistant.

## Tests

`node --test tests/relais.test.mjs` (dans `npm test`) : usage unique, expiration, secret de la TV, limites, QR décodé
(décodeur minimal dans le test ; `zbarimg` en plus s'il est installé, comme en CI).
