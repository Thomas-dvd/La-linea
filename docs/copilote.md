# Copilote TERRA

Le copilote répond aux questions de l'exploitant en **lançant les calculs de TERRA** avant de répondre : il ne produit aucun chiffre lui-même. Le modèle de langage choisit l'outil, le serveur exécute le calcul, le modèle explique le résultat.

```
navigateur ──(question + contexte)──▶ api/copilot.ts ──▶ modèle de langage
                                          ▲      │ appel d'outil
                                          │      ▼
                                   Programme 2 · moteur d'assolement
```

## Ce que le navigateur envoie

`src/components/Copilot.tsx` construit le contexte à chaque question :

| Champ | Contenu | Usage |
|---|---|---|
| `exploitation` | parcelles, cultures en place, précédents, irrigation | lu par le modèle |
| `parcelleSelectionnee` | diagnostic de la parcelle de l'exploitation ouverte | lu par le modèle |
| `parcelleOuverte` | parcelle RPG, hors PAC ou dessinée, ouverte sur la carte sans être dans l'exploitation | lu par le modèle |
| `profils` | profil `parcel_profile` de chaque parcelle diagnostiquée, plus la parcelle ouverte sur la carte | **outils seulement**, retiré avant l'envoi au modèle |
| `moteur_simulation` | contextes d'optimisation allégés (adéquation, rendements mesurés), hypothèses économiques et contraintes de la page Simulation | **outils seulement**, retiré avant l'envoi au modèle |
| autres clés | ce que publie la page affichée (`useCopilot().setContext`), par ex. le résultat de la simulation | lu par le modèle |

La parcelle ouverte sur la carte est publiée par `useMapParcelForCopilot` (`src/lib/copilotMapParcel.ts`), un simple appel depuis le panneau de la parcelle : la logique ne dépend pas du design.

Le serveur valide tout : profils filtrés, contextes et hypothèses bornés (`parseSimulation`), cultures inconnues ignorées, 60 parcelles au plus.

## Outils

| Outil | Calcul | Quand le modèle l'appelle |
|---|---|---|
| `classer_cultures` | Programme 2 : FAO EcoCrop, FAO-56, FAO-33, rotation | « que semer ici ? » |
| `evaluer_culture` | Programme 2, détail mois par mois | « et du maïs ? », « combien d'eau ? » |
| `couverts_interculture` | Programme 2, couverts | « quoi entre deux cultures ? » |
| `comparer_parcelles` | Programme 2 sur toutes les parcelles | « où mettre le colza ? » |
| `simuler_assolement` | moteur d'optimisation de la page Simulation (`optimize`, `summarize`) | « et si le blé baissait de 20 % ? », « avec 20 000 m³ d'eau ? », « si j'impose du tournesol sur la Mare ? » |
| `chiffrer_impact` | impact environnemental (`impact.ts`, voir la section « Impact environnemental » de [programme2.md](programme2.md)) : eau, azote, CO2e, nitrates, couverture hivernale, diversité ; pour une culture sur une parcelle ou tout le plan proposé | « combien d'eau et d'engrais j'économise ? », « quel impact pour le climat ? » |
| `verifier_pac` | moteur PAC campagne 2026 (`src/lib/engine/pac.ts`, voir [pac.md](pac.md)) : BCAE 7, 8, 6, points de l'éco-régime, sur l'assolement actuel ou le plan proposé | « suis-je conforme ? », « ce changement me fait-il perdre l'éco-régime ? » |
| `bilan_exploitation` | Programme 2 sur chaque parcelle + simulation par défaut | « fais le point », « par où commencer ? » |

Sans parcelle précisée, les outils portent sur la parcelle ouverte à l'écran : « ce champ », « ici ».

### `simuler_assolement`

Paramètres, tous facultatifs :

- `objectif` : `marge`, `diversite` ou `resilience` (même sens que la page Simulation) ;
- `part_max_culture_pct`, `eau_max_m3` (null = sans limite) ;
- `cultures_autorisees`, `cultures_exclues` ;
- `imposer` : `[{ parcelle, culture }]`, la parcelle par nom ou identifiant ;
- `prix` : multiplicateur par culture, par ex. `{ "ble_tendre": 0.8 }`, borné entre 0,2 et 3.

Les contraintes non précisées reprennent celles réglées par l'exploitant sur la page Simulation. Le résultat contient :

- le plan proposé : marge, eau, électricité, parts par culture, détail par parcelle, stress-tests, pire cas, alertes ;
- l'assolement actuel, calculé avec les mêmes hypothèses ;
- l'écart entre les deux ;
- des remarques, par exemple une part maximale relevée parce que la plus grande parcelle l'impose, ou une demande ignorée car inconnue.

Le code est dans `src/lib/engine/programme2/simulation.ts`.

### `bilan_exploitation`

Pour chaque parcelle de l'exploitation :

- la culture en place, avec sa note et son facteur limitant ;
- son déficit d'eau ;
- les 3 meilleures cultures suivantes ;
- le couvert d'interculture conseillé ;
- les 2 actions prioritaires.

Il ajoute ensuite l'écart entre l'assolement actuel et le plan optimisé. Les parcelles consultées sur la carte hors exploitation n'y figurent pas.

## Serveur

`api/copilot.ts` :

- jusqu'à 4 tours, le dernier sans outils pour forcer une réponse ;
- réponse diffusée au fil de l'eau ;
- résultat d'outil tronqué à 20 000 caractères ;
- erreurs du fournisseur journalisées côté serveur (`copilot_error`), jamais renvoyées au navigateur.

Les imports relatifs des fichiers atteints depuis `api/` portent l'extension `.js` : la fonction serverless s'exécute en ESM natif.

## Ajouter un outil

1. Écrire le calcul dans `src/lib/engine/` sans dépendance à l'interface, avec ses tests.
2. Déclarer l'outil dans `TOOL_DEFS` (`assistantTools.ts`) : nom, description qui dit **quand** l'utiliser, paramètres JSON Schema.
3. L'exécuter dans `runTool`, en renvoyant un objet compact avec des libellés en français et `{ erreur }` en cas de problème.
4. Ajouter une consigne au prompt système de `api/copilot.ts` si le modèle doit l'appeler dans un cas précis.
5. Vérifier : `bun --bun tsc -b` et `bun --bun vitest run`.
