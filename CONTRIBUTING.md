# Contribuer à TERRA

Équipe : trois contributeurs, un dépôt, une règle : **rien ne part en production sans passer par une PR verte.**

## Installer

```bash
git clone https://github.com/Thomas-dvd/La-linea.git terra && cd terra
bun install            # ou npm install
cp .env.example .env.local
bun run dev            # http://localhost:5173
```

Sans `.env.local`, l'application fonctionne entièrement en local (données dans le navigateur).
Les valeurs Supabase publiques (URL + clé `sb_publishable_…`) se trouvent dans le tableau de bord
Supabase › Project Settings › API ; elles ne sont pas secrètes mais restent hors du dépôt.

## Avant chaque push

```bash
bun run typecheck && bun run test && bun run build
```

La CI GitHub (`.github/workflows/ci.yml`) relance exactement ces trois étapes sur chaque PR.

## Branches et PR

- `main` = ce qui est en production. On n'y pousse pas directement.
- Une branche par sujet : `feat/…`, `fix/…`, `docs/…`.
- PR petite et ciblée, description en français : quoi, pourquoi, comment tester.
- Une relecture d'un autre membre avant de fusionner (squash merge).
- Messages de commit en français, à l'impératif ou au présent descriptif.

## Organisation du code

| Dossier | Contenu | Règle |
|---|---|---|
| `src/lib/engine/` | moteur agronomique et économique | fonctions pures, testées (`*.test.ts`), aucune requête réseau |
| `src/lib/data/` | connecteurs aux données publiques | toujours une source citée et un repli en cas d'échec |
| `src/pages/`, `src/components/` | interface | textes simples, compréhensibles par un exploitant non technicien |
| `api/` | fonctions serverless Vercel | secrets uniquement via variables d'environnement |
| `supabase/migrations/` | schéma SQL | une migration numérotée par changement, jamais modifier une migration déjà appliquée |

## Base de données (Supabase)

1. Ajouter `supabase/migrations/000N_description.sql`.
2. Toute nouvelle table : `owner uuid default auth.uid()`, RLS **activé et forcé**, une politique par opération pour `authenticated`, rien pour `anon`.
3. L'exécuter dans le SQL Editor du projet Supabase, puis le mentionner dans la PR.

## Déployer

Production : projet Vercel `terra`, servi sous `https://www.helix-agence.fr/terra/`.

```bash
export VERCEL_TOKEN=…        # ou `vercel login` une fois
export VERCEL_TEAM_ID=…      # identifiant de l'équipe Vercel Helix
python3 scripts/deploy_vercel.py . terra vite
```

Variables d'environnement du projet Vercel : `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
`AI_API_KEY`, `AI_MODEL`, `ALLOWED_ORIGINS` (facultatif). L'intégration au site Helix est décrite
dans [`integrations/helix/`](integrations/helix/README.md).

## Sécurité

- Jamais de secret dans le code, les commits, les issues ou les captures d'écran. `.env*` est ignoré par git.
- Une clé exposée par erreur se **révoque immédiatement**, puis se remplace.
- Les entrées utilisateur côté serveur sont validées et bornées (voir `api/copilot.ts`).
