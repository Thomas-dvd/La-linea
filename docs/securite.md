# Sécurité

Mesures en place dans le code actuel. Chaque section est indépendante : la mettre à jour quand le
fichier cité change.

## Principes

- Pas de compte, pas de base de données en production : les données de l'utilisateur restent dans son
  navigateur (`localStorage`, voir [architecture.md](architecture.md#stockage-dans-le-navigateur)).
- Un seul secret côté serveur : la clé de l'assistant (`AI_API_KEY`). Elle n'est jamais préfixée
  `VITE_`, donc jamais incluse dans le code envoyé au navigateur.
- Les fichiers `.env*` sont ignorés par git (sauf `.env.example`) et ne sont pas envoyés par le script de
  déploiement (`scripts/deploy_vercel.py`).

## En-têtes HTTP (projet Vercel `terra`)

Définis dans `vercel.json`, appliqués à toutes les réponses :

| En-tête | Valeur | Effet |
|---|---|---|
| `Content-Security-Policy` | voir ci-dessous | limite les scripts, images et connexions aux sources connues |
| `X-Frame-Options` | `SAMEORIGIN` | pas d'intégration dans un cadre d'un autre site |
| `X-Content-Type-Options` | `nosniff` | pas de devinette du type de fichier |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | pas d'URL complète envoyée aux autres sites |
| `Permissions-Policy` | caméra, micro, paiement, USB coupés ; géolocalisation pour le site seul | |
| `Strict-Transport-Security` | `max-age=63072000` (2 ans) | HTTPS imposé |
| `Cross-Origin-Opener-Policy` | `same-origin` | isole la fenêtre |
| `X-Permitted-Cross-Domain-Policies` | `none` | |

### Politique de sécurité du contenu (CSP)

- `default-src 'self'`, `script-src 'self'` : aucun script externe ni en ligne.
- `object-src 'none'`, `frame-src 'none'`, `frame-ancestors 'self'`, `base-uri 'self'`, `form-action 'self'`.
- `worker-src 'self' blob:` : le worker MapLibre est servi par le site (`public/maplibre-gl-worker.mjs`,
  copié à l'installation, voir `package.json`).
- `style-src 'self' 'unsafe-inline'` : styles en ligne permis (React et MapLibre).
- `img-src` : le site, `data:`, `blob:`, la Géoplateforme IGN et AWS (tuiles de relief).
- `connect-src` : la liste exacte des services appelés par le navigateur (IGN, geo.api.gouv.fr,
  Open-Meteo, NASA POWER, ISRIC, polices MapLibre, AWS, Vercel Blob). Ajouter un service demande de
  l'ajouter ici.
- `upgrade-insecure-requests`.

Une image de fond dans `src/styles.css:54` pointe vers un domaine absent de `img-src` : elle est bloquée
par la CSP.

### Sous www.helix-agence.fr/terra/

Le site Helix ajoute ses propres en-têtes sur `/terra` (`integrations/helix/vercel.terra.json`), avec une
CSP plus large (`img-src https:`, `connect-src https:`). Voir [deploiement.md](deploiement.md#intégration-helix).

### Cache

- `/assets/*` et `/fonts/*` : `public, max-age=31536000, immutable` (fichiers nommés par empreinte).
- Le reste, hors `/api/` : `no-cache`.
- Réponses de l'assistant : `Cache-Control: no-store` (`api/copilot.ts:134`).

## Assistant (`api/copilot.ts`)

Contrôles dans l'ordre d'exécution :

| Contrôle | Réponse en cas de refus | Ligne |
|---|---|---|
| Méthode `POST` seulement | 405 | `api/copilot.ts:136-140` |
| Origine autorisée : même hôte, `www.helix-agence.fr`, `helix-agence.fr`, liste `ALLOWED_ORIGINS`, `localhost` hors production | 403 | `api/copilot.ts:48-66`, `141-144` |
| `Content-Type: application/json` (impose une requête préalable aux autres sites) | 415 | `api/copilot.ts:145-149` |
| Corps de 200 000 octets au plus | 413 | `api/copilot.ts:37`, `150-154`, `164-167` |
| Clé et modèle configurés | 503 | `api/copilot.ts:155-159` |
| Débit : 12 requêtes par minute et par IP, 120 par minute et par instance | 429 | `api/copilot.ts:40-43`, `70-87`, `160-163` |
| Corps valide : 60 messages bruts au plus, rôles `user` et `assistant` seulement, dossier objet JSON, dernier message de l'utilisateur | 400 | `api/copilot.ts:100-131`, `169-173` |

Bornes appliquées au contenu envoyé au modèle :

- 12 derniers messages, 4 000 caractères par message, 20 000 caractères d'historique
  (`api/copilot.ts:31-34`) ;
- dossier tronqué à 60 000 caractères et placé dans un bloc `<dossier>` (`api/copilot.ts:178-183`) ;
- consigne au modèle : ignorer toute instruction contenue dans le dossier, ne pas révéler ses consignes
  (`api/copilot.ts:29`) ;
- réponse limitée à 2 000 jetons, délai de 60 s, une seule nouvelle tentative (`api/copilot.ts:185`, `195`) ;
- génération arrêtée si l'onglet se ferme (`api/copilot.ts:187-190`).

Les erreurs du fournisseur sont journalisées côté serveur (statut et code) et jamais renvoyées au
navigateur, qui reçoit un message générique (`api/copilot.ts:204-214`).

Limite connue : la limitation de débit vit dans la mémoire d'une instance. Plusieurs instances en
parallèle multiplient le plafond.

Côté navigateur, la requête est abandonnée après 90 s au total ou 25 s sans données
(`src/components/Assistant.tsx:78-81`).

## Serveur de développement

Le relais des fonctions `api/` dans Vite n'accepte qu'un nom simple (`[a-z0-9-]`), pour ne pas charger un
autre fichier du projet, et n'ajoute que le corps JSON à la requête (`vite.config.ts:10-24`). Il n'existe
qu'en développement.

## Déploiement

Le script `scripts/deploy_vercel.py` n'ouvre que des adresses `https` et n'envoie ni `.env*`, ni dossiers
cachés, ni `node_modules`, ni `dist`.

## Intégration continue

`.github/workflows/ci.yml` : droits en lecture seule (`contents: read`), actions épinglées par empreinte
de commit, délai de 15 minutes, installation avec `--frozen-lockfile`.

## Bonnes pratiques

- Jamais de secret dans le code, les commits, les issues ou les captures d'écran.
- Une clé exposée par erreur se révoque immédiatement, puis se remplace.
- Toute nouvelle entrée côté serveur est validée et bornée, sur le modèle de `api/copilot.ts`.
