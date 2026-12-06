# Déploiement

TERRA est hébergé sur Vercel. Ce document ne contient aucun identifiant ni secret : les valeurs se
trouvent dans le tableau de bord Vercel.

## Projets Vercel

| Projet | Rôle | Source | Adresse |
|---|---|---|---|
| `terra` | production | branche `main` | https://terra-three-woad.vercel.app, servi aussi sous https://www.helix-agence.fr/terra/ |
| `terra-pr` | prévisualisation : branches de travail, variantes d'interface | branches de travail (PR) | adresse donnée par chaque déploiement |
| `helix` | site Helix, qui relaie `/terra/` vers le projet `terra` | source du site Helix | https://www.helix-agence.fr |

## Build

- Commande : `bun run build` (`package.json`). Elle copie le worker MapLibre dans `public/`, vérifie les
  types (`tsc -b`) puis lance `vite build`.
- Base des URL : `/terra/` par défaut, modifiable par `TERRA_BASE` (`vite.config.ts:76`). Le projet `terra`
  répond aussi à la racine : `vercel.json` réécrit `/terra/*` vers `/*`.
- Pages construites : la v1 seule (`index.html`). Avec `TERRA_VERSIONS=1`, le build ajoute les variantes
  v2 à v10 et `versions.html` (`vite.config.ts:64-69`). À réserver au projet de prévisualisation.
- Routes : toute adresse sans extension, hors `/api/`, `/assets/` et `/fonts/`, renvoie `index.html`
  (`vercel.json`).

## Déployer en production

Depuis `main` à jour, après une CI verte :

```bash
git switch main && git pull --ff-only
bun --bun tsc -b && bun --bun vitest run && bun --bun vite build
VERCEL_TEAM_ID=<identifiant de l'équipe> python3 scripts/deploy_vercel.py . terra vite
```

Le script `scripts/deploy_vercel.py` :

- passe par l'API REST de Vercel, sans le CLI ;
- lit le jeton dans `VERCEL_TOKEN`, sinon dans le fichier d'authentification du CLI Vercel ;
- envoie les fichiers du dépôt, sauf `.env*`, dossiers cachés, `node_modules`, `dist` et `data/` ;
- crée un déploiement de production (le build se fait chez Vercel) et attend l'état `READY`.

Vérifier ensuite https://www.helix-agence.fr/terra/ et https://terra-three-woad.vercel.app.

## Variables d'environnement

Noms seulement. Toute modification demande un redéploiement.

| Variable | Où | Rôle | Obligatoire |
|---|---|---|---|
| `AI_API_KEY` | serveur (`api/copilot.ts`) | clé du fournisseur du modèle de l'assistant | pour l'assistant |
| `AI_MODEL` | serveur | nom du modèle | pour l'assistant |
| `AI_REASONING_EFFORT` | serveur | `none`, `low`, `medium` ou `high` ; `none` par défaut (`api/copilot.ts:44-45`) | non |
| `ALLOWED_ORIGINS` | serveur | origines supplémentaires autorisées à appeler l'assistant, séparées par des virgules | non |
| `VITE_RPGC_PMTILES_URL` | navigateur, au build | adresse des tuiles du RPG complété (`src/lib/data/rpgComplement.ts:11-13`) | non |
| `TERRA_BASE` | build | base des URL, `/terra/` par défaut | non |
| `TERRA_VERSIONS` | build | `1` pour construire toutes les variantes | non |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | navigateur | prévues pour les comptes ; lues par aucun fichier du code actuel | non |
| `VERCEL_ENV` | fourni par Vercel | `production` interdit l'origine `localhost` pour l'assistant | automatique |

Pour le script de déploiement (poste local, jamais dans le dépôt) : `VERCEL_TOKEN`, `VERCEL_TEAM_ID`.

Sans `AI_API_KEY` ni `AI_MODEL`, l'assistant répond 503 et le reste de l'application fonctionne.
Une variable préfixée `VITE_` est intégrée au code du navigateur : n'y mettre aucun secret.

## En-têtes de sécurité

Définis dans `vercel.json` : CSP, `X-Frame-Options`, `Strict-Transport-Security`, etc. Détail dans
[securite.md](securite.md#en-têtes-http-projet-vercel-terra). Un nouveau service appelé par le navigateur
doit être ajouté à `connect-src` (ou `img-src` pour des images), sinon il est bloqué.

## Intégration Helix

TERRA est servi sous `https://www.helix-agence.fr/terra/` par une réécriture du projet `helix` vers le
projet `terra` : même domaine pour l'utilisateur, aucun nouveau domaine. La page de présentation est
`https://www.helix-agence.fr/fr/terra/`.

Fichiers dans `integrations/helix/` (mode d'emploi complet dans
[integrations/helix/README.md](../integrations/helix/README.md)) :

| Fichier | Rôle |
|---|---|
| `vercel.terra.json` | en-têtes propres à `/terra` et réécritures, à fusionner dans le `vercel.json` du site Helix |
| `build_terra_page.py` | génère la page de présentation à partir d'une page du site Helix |

Points d'attention :

- la règle d'en-têtes générale du site Helix doit exclure `/terra` (source `/((?!terra).*)`), sinon sa CSP
  bloque la carte ;
- la CSP de `vercel.terra.json` est plus large que celle de `vercel.json` (`img-src https:`,
  `connect-src https:`). Contrôler les en-têtes réellement reçus :

```bash
curl -sI https://www.helix-agence.fr/terra/ | grep -i content-security-policy
```

## Intégration continue

`.github/workflows/ci.yml` lance sur chaque PR et chaque push sur `main` : `bun install --frozen-lockfile`,
`bun run typecheck`, `bun run test`, `bun run build`.
