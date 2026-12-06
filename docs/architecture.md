# Architecture

TERRA est une application web monopage (React 19, TypeScript, Vite). Presque tout se calcule dans le
navigateur : profil de la parcelle, classement, chiffrage, PDF. Le serveur ne sert que l'assistant
(`api/copilot.ts`).

> Les numéros de ligne correspondent à la branche `main` au 6 décembre 2026. Les sections sont
> indépendantes : mettre à jour celle qui change.

## Flux de données

```mermaid
flowchart TD
    U[Agriculteur] -->|commune, adresse ou GPS| G[Géocodage IGN<br/>src/lib/data/geocode.ts]
    G --> M[Carte MapLibre<br/>src/components/SearchMap.tsx]
    M -->|clic sur une parcelle| RPG[RPG IGN API Carto<br/>src/lib/data/rpg.ts]
    M -->|parcelle hors PAC| RPGC[RPG complété 2023, PMTiles<br/>src/lib/data/rpgComplement.ts]
    RPG --> P[Profil de la parcelle<br/>Soildata/profile.ts]
    RPGC --> P
    P --> S1[Sol : SoilGrids]
    P --> S2[Climat : Open-Meteo, repli NASA POWER]
    P --> S3[Relief : IGN RGE ALTI, repli Copernicus]
    P --> S4[Historique : RPG 2022 à 2024]
    P --> ST[Profil stable mémorisé<br/>src/lib/profilStable.ts]
    ST --> R[Classement<br/>Recommendation/matcher.ts]
    R --> E[Chiffrage<br/>Recommendation/economics.ts]
    E --> D[Gain et verdict<br/>src/lib/decision.ts]
    D --> UI[Écrans<br/>src/components/]
    D --> PDF[Rapport PDF<br/>ReportPdf/ + src/lib/decisionPdf.ts]
    D --> DOS[Dossier de l'assistant<br/>src/lib/assistantDossier.ts]
    DOS -->|POST /api/copilot| API[api/copilot.ts]
    API -->|clé côté serveur| LLM[Modèle de langage]
```

### Étapes

1. **Recherche** : `geocode` interroge la Géoplateforme IGN (`src/lib/data/geocode.ts:30-36`). Des
   coordonnées GPS saisies sont reconnues sans appel (`geocode.ts:20`).
2. **Parcelles** : `fetchRpgInBbox` lit le RPG de l'IGN par emprise, par pages, jusqu'à 3 000 parcelles
   (`src/lib/data/rpg.ts:115-137`). Millésimes lus : 2024, 2023, 2022 (`rpg.ts:10`). Les parcelles hors
   PAC viennent de tuiles PMTiles statiques (`src/lib/data/rpgComplement.ts:11-13`).
3. **Profil** : `ensureProfile` (`src/App.tsx:525`) réutilise d'abord un profil mémorisé
   (`App.tsx:538`), sinon appelle `buildParcelProfile` (`App.tsx:553`). Celui-ci lance en parallèle sol,
   climat, relief et historique et émet le profil au fur et à mesure (`Soildata/profile.ts:61`,
   `profile.ts:247-276`). Une source en échec est remplacée par `Soildata/fallbackProfile.json` et notée
   dans `errors`.
4. **Profil stable** : `stabiliserProfil` garde, pour chaque parcelle, le meilleur profil obtenu (le moins
   de sources de repli), pour que le même champ donne toujours la même réponse (`src/lib/profilStable.ts:87`,
   appelé dans `App.tsx:570`).
5. **Classement** : `recommendCrops(profil)` (`App.tsx:636`). Détail dans [moteur.md](moteur.md).
6. **Chiffrage et verdict** : `economie`, `resilience` et `decision` (`src/lib/decision.ts`), appelés par
   les écrans (`DecisionCard.tsx:57-59`, `FicheCard.tsx:87-89`, `SyntheseCard.tsx:23-25`,
   `Parcours.tsx:171-173`).
7. **PDF** : `buildReportPdf` (4 pages, `ReportPdf/generator.ts:233`) puis `addDecisionPage` (page
   « Votre décision », `src/lib/decisionPdf.ts:143`), enregistré par `doc.save` (`App.tsx:646-690`).
8. **Assistant** : le navigateur calcule un dossier de chiffres (`src/lib/assistantDossier.ts:15`) et
   l'envoie avec les 12 derniers messages à `/api/copilot` (`src/components/Assistant.tsx:83-88`). La
   réponse arrive en flux texte.

## Dossiers

| Dossier | Rôle |
|---|---|
| `src/` | application React : `App.tsx` (état et navigation), points d'entrée `main*.tsx`, styles |
| `src/components/` | écrans et cartes : carte, fiche, décision, comparatif, aides, suivi, assistant, parcours |
| `src/lib/` | logique hors moteur : décision et gain, aides PAC, implantation et bandes, plan 3D, suivi de saison, stockage local, PDF de décision |
| `src/lib/data/` | connecteurs : RPG IGN, RPG complété, géocodage, aides régionales |
| `Soildata/` | profil de la parcelle : sol, climat, relief, historique ; cache HTTP |
| `Recommendation/` | moteur : notes des plantes, bilan d'eau, associations, économie, itinéraire, rotation, climat 2050 ; données `data/plants.json` et `data/associations.json` |
| `ReportPdf/` | rapport PDF de 4 pages (jsPDF) |
| `api/` | fonction serverless Vercel de l'assistant |
| `docs/` | documentation ; `agriculture_mixte_dossier_complet.md` est affiché dans l'onglet Documentation (`src/lib/docSections.ts:1`) |
| `integrations/helix/` | intégration au site Helix (réécritures, page de présentation) |
| `scripts/` | déploiement Vercel, serveur local du RPG complété |
| `legacy/` | scripts Python de génération des données (EcoCrop, RPG) |
| `supabase/migrations/` | schéma SQL des comptes ; pas utilisé par le code actuel |
| `public/` | favicon, images |

### Fichiers clés

| Fichier | Rôle |
|---|---|
| `src/App.tsx` | état global, choix de la parcelle, calcul du profil et du classement, export PDF |
| `src/components/SearchMap.tsx` | carte MapLibre : ortho-photos IGN, relief 3D, parcelles RPG |
| `Soildata/profile.ts` | assemble le profil `parcel_profile` lu par le moteur |
| `Soildata/http.ts` | `fetchJson` : délai, nouvelle tentative, cache mémoire et `localStorage` |
| `Recommendation/matcher.ts` | classement des associations |
| `Recommendation/economics.ts` | rendements et marge brute |
| `src/lib/decision.ts` | gain affiché, année sèche, verdict, échelle de l'exploitation |
| `src/lib/aides.ts` | aides PAC 2026 (écorégime, aides couplées) |
| `src/lib/stockage.ts` | budget du cache local, purge quand le quota est plein |
| `api/copilot.ts` | relais de l'assistant |

### Variantes de l'interface

| Page | Point d'entrée | Rôle |
|---|---|---|
| `index.html` | `src/main.tsx` | version en production (v1) |
| `agriculteur.html`, `fiche.html` | `src/main-agriculteur.tsx`, `src/main-fiche.tsx` | v2 et v3 |
| `v4.html` à `v10.html` | `src/main-v4.tsx` à `src/main-v10.tsx` | essais d'interface |
| `versions.html` | aucun | page qui liste les variantes |

Toutes rendent `App` avec une propriété `variant` (`src/App.tsx:231`). En développement, `/v1` à `/v10` et
`/versions` mènent à ces pages (`vite.config.ts:36-62`). Le build ne contient que la v1, sauf avec
`TERRA_VERSIONS=1` (`vite.config.ts:64-69`).

## API serverless

Une seule fonction : `POST /api/copilot` (`api/copilot.ts`). Elle relaie la question et le dossier vers un
modèle compatible avec le SDK `openai`, en flux texte. Elle ne calcule aucun chiffre. Les protections
sont décrites dans [securite.md](securite.md).

En développement, Vite sert les fonctions de `api/` sans Vercel (`vite.config.ts:4-34`). La route
`/api/rpg-complement` est relayée vers un serveur Python local (`scripts/rpg_complement_server.py`, port
8001), appelé seulement en développement (`src/lib/data/rpg.ts:98-112`).

## Sources de données externes

Tous les appels partent du navigateur, sauf l'assistant.

| Donnée | Source | Code | Limites |
|---|---|---|---|
| Géocodage | Géoplateforme IGN | `src/lib/data/geocode.ts:36` | France uniquement |
| Parcelles déclarées | IGN API Carto, RPG v2 | `src/lib/data/rpg.ts:8` | déclarations PAC seulement ; délai 40 s ; cache 30 jours |
| Parcelles hors PAC | RPG complété 2023 (INRAE), PMTiles sur Vercel Blob | `src/lib/data/rpgComplement.ts:11-13` | millésime 2023 ; adresse modifiable par `VITE_RPGC_PMTILES_URL` |
| Fonds de carte | ortho-photos et BD TOPO IGN, relief AWS Terrarium, polices MapLibre | `src/components/SearchMap.tsx:30-59` | |
| Sol | SoilGrids 2.0 (ISRIC), moyenne 0 à 30 cm | `Soildata/soil.ts:44` | estimation à 250 m ; service lent et limité ; abandon après 10 s (`Soildata/profile.ts:248`), puis profil de secours |
| Climat (10 ans) | Open-Meteo Historical (ERA5) | `Soildata/climate.ts:146` | quota gratuit ; après un refus 429, NASA POWER pendant 1 h (`climate.ts:204-213`) |
| Climat (repli) | NASA POWER (MERRA-2), ET0 Hargreaves | `Soildata/climate.ts:184` | moins précis qu'ERA5 |
| Prévisions 7 jours | Open-Meteo Forecast | `Soildata/climate.ts:222`, `src/components/SuiviSaison.tsx:141` | |
| Relief | IGN RGE ALTI, repli Copernicus DEM via Open-Meteo | `Soildata/relief.ts:41`, `relief.ts:52` | 100 points au plus |
| Région de la parcelle | geo.api.gouv.fr | `src/lib/data/subsidies.ts:375` | |
| Assistant | fournisseur du modèle (clé côté serveur) | `api/copilot.ts:185-196` | désactivé sans `AI_API_KEY` et `AI_MODEL` |

Le climat couvre les 10 dernières années complètes (`Soildata/climate.ts:18-19`).

L'interface mentionne aussi le BRGM comme source de sol (`src/components/FicheCard.tsx:328`,
`src/components/Onboarding.tsx:223`), mais aucun appel au BRGM n'existe dans le code actuel.

## Stockage dans le navigateur

Pas de compte ni de base de données : tout reste dans le navigateur.

| Donnée | Clé ou mécanisme | Code |
|---|---|---|
| Réponses des services (cache) | `terra:cache:<url>`, 7 jours par défaut | `Soildata/http.ts:3-4` |
| Budget du cache | 3 millions de caractères, entrées de plus de 30 jours supprimées | `src/lib/stockage.ts:10-12`, `47` |
| Profil stable par parcelle | `terra:profil:v1`, 40 parcelles au plus | `src/lib/profilStable.ts:13-14` |
| Parcelles enregistrées | `localStorage` | `src/lib/parcellesSauvees.ts:49` |
| Suivi de saison | `localStorage` | `src/lib/suivi.ts:32` |
| Accueil déjà vu | `sessionStorage` | `src/App.tsx:346` |
