# Contribuer à TERRA

Une règle : **rien ne part en production sans une PR à la CI verte.**

## Installer

```bash
git clone https://github.com/Thomas-dvd/La-linea.git terra && cd terra
bun install
cp .env.example .env.local   # facultatif : seulement pour l'assistant
bun run dev                  # http://localhost:5173
```

Sans `.env.local`, toute l'application fonctionne, sauf l'assistant. Variables : voir
[docs/deploiement.md](docs/deploiement.md#variables-denvironnement).

Pour ajouter un paquet : `bun add <paquet>`, puis commiter `package.json` et `bun.lock`.

## Vérifier avant chaque push

```bash
bun --bun tsc -b
bun --bun vitest run
bun --bun vite build
```

La suite compte 283 tests. La CI (`.github/workflows/ci.yml`) relance types, tests et build sur chaque PR
et sur `main`.

## Branches et PR

- `main` = production. On n'y pousse jamais directement.
- Une branche par sujet, créée depuis `main` : `feat/…`, `fix/…`, `docs/…`, `opti/…`.
- PR petite et ciblée, description en français : quoi, pourquoi, comment tester (le modèle
  `.github/PULL_REQUEST_TEMPLATE.md` se remplit tout seul). Les issues ont leurs modèles dans
  `.github/ISSUE_TEMPLATE/`.
- Attendre la CI verte et une relecture.
- Fusionner par un commit de fusion :

  ```bash
  gh pr merge N --merge
  ```

- **Ne jamais supprimer de branche** (ni avec `--delete-branch`, ni sur GitHub) et ne jamais fermer la PR
  d'un autre membre.
- Ne pas modifier la branche d'un autre membre : proposer ses changements sur sa propre branche.
- Après la fusion : `git switch main && git pull --ff-only`, puis déployer
  ([docs/deploiement.md](docs/deploiement.md)).

## Conventions

- **Français** partout : interface, code (commentaires, noms quand c'est naturel), commits, PR.
- **Commits clairs** : un sujet par commit, message court qui dit ce qui change
  (« Moteur : chiffrage des cultures mixtes », « Corrige l'export PDF sur Safari »).
- **Textes de l'interface** simples, pour un exploitant non technicien.
- **Chiffres** : toute valeur du moteur a une source, notée dans [docs/sources-moteur.md](docs/sources-moteur.md).
  Une valeur sans source est marquée « non vérifiée » dans le code.
- **Tests** : toute règle du moteur ou de la décision a un test (`*.test.ts`, Vitest).

## Où mettre le code

| Dossier | Contenu | Règle |
|---|---|---|
| `Recommendation/` | moteur agronomique et économique | fonctions pures et nommées, testées, aucune requête réseau ; ne pas modifier sans accord de l'équipe |
| `Soildata/` | profil de la parcelle | toujours un repli en cas d'échec d'une source ; ne pas modifier sans accord de l'équipe |
| `src/lib/` | décision, aides, implantation, suivi, PDF | fonctions pures et testées quand c'est possible |
| `src/lib/data/` | connecteurs aux données publiques | source citée et repli en cas d'échec |
| `src/hooks/` | état de l'application, un hook par sujet | pas de rendu ; voir [docs/architecture.md](docs/architecture.md#organisation-du-code-front) |
| `src/components/app/` | squelette des écrans (barre latérale, contenu, panneau de la carte, second site) | `App.tsx` assemble, ne calcule pas |
| `src/components/carte/` | modules de la carte MapLibre | un module par rôle (style, couches, événements, chargement) |
| `src/components/parcours/` | étapes du parcours (verdict, duel, fiche A4) | textes simples |
| `src/components/` | autres écrans et cartes | textes simples |
| `src/demo/` | démos jouées seules | logique de lecture dans `moteur.ts`, testée |
| `api/` | fonctions serverless Vercel, tests dans `api/_tests/` | secrets uniquement par variables d'environnement, entrées validées et bornées |
| `docs/` | documentation | à jour avec le code (voir [docs/README.md](docs/README.md)) |

Un nouveau service appelé par le navigateur doit être ajouté à la CSP de `vercel.json`
([docs/securite.md](docs/securite.md)).

## Sécurité

- Jamais de secret dans le code, les commits, les issues ou les captures d'écran. `.env*` est ignoré par
  git.
- Une clé exposée par erreur se révoque immédiatement, puis se remplace.
- Une variable préfixée `VITE_` finit dans le code du navigateur : jamais de secret dedans.
- Signaler une faille : voir [SECURITY.md](SECURITY.md).
