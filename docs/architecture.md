# Architecture

TERRA est une application web monopage (React 19, TypeScript, Vite). Presque tout se calcule dans le
navigateur : profil de la parcelle, classement, chiffrage, PDF. Le serveur ne sert que l'assistant
(`api/copilot.ts`).

> Les numéros de ligne correspondent à la branche `docs/structure` au 6 décembre 2026. Quand un fichier
> est découpé en fonctions nommées, le renvoi cite le nom de la fonction. Les sections sont
> indépendantes : mettre à jour celle qui change.

## Flux de données

```mermaid
flowchart TD
    U[Agriculteur] -->|commune, adresse ou GPS| G[Géocodage IGN<br/>src/lib/data/geocode.ts]
    G --> M[Carte MapLibre<br/>src/components/SearchMap.tsx + carte/]
    M -->|clic sur une parcelle| RPG[RPG IGN API Carto<br/>src/lib/data/rpg.ts]
    M -->|parcelle hors PAC| RPGC[RPG complété 2023, PMTiles<br/>src/lib/data/rpgComplement.ts]
    RPG --> H[Parcelle active<br/>src/hooks/useParcelleActive.ts]
    RPGC --> H
    H --> P[Profil de la parcelle<br/>src/hooks/useProfilParcelle.ts<br/>Soildata/profile.ts]
    P --> S1[Sol : SoilGrids]
    P --> S2[Climat : Open-Meteo, repli NASA POWER]
    P --> S3[Relief : IGN RGE ALTI, repli Copernicus]
    P --> S4[Historique : RPG 2022 à 2024]
    P --> ST[Profil stable mémorisé<br/>src/lib/profilStable.ts]
    ST --> R[Classement<br/>Recommendation/matcher.ts]
    R --> E[Chiffrage<br/>Recommendation/economics.ts]
    E --> D[Gain et verdict<br/>src/lib/decision.ts]
    D --> UI[Écrans<br/>src/components/app/ et src/components/]
    D --> PDF[Rapport PDF<br/>src/hooks/useExportPdf.ts<br/>ReportPdf/ + src/lib/decisionPdf.ts]
    D --> DOS[Dossier de l'assistant<br/>src/lib/assistantDossier.ts]
    DOS -->|POST /api/copilot| API[api/copilot.ts]
    API -->|clé côté serveur, réponse encodée| SRV[Service de l'assistant]
    API -->|flux texte| DEC[Décodage<br/>src/lib/sortieAssistant.ts]
```

### Étapes

1. **Recherche** : `geocode` interroge la Géoplateforme IGN (`src/lib/data/geocode.ts:40-47`). Des
   coordonnées GPS saisies sont reconnues sans appel (`parseCoordinates`, `geocode.ts:30`). L'état de la
   recherche vit dans `useRecherche` (`src/components/BarreRecherche.tsx:32`).
2. **Parcelles** : `fetchRpgInBbox` lit le RPG de l'IGN par emprise, par pages, jusqu'à 3 000 parcelles
   (`src/lib/data/rpg.ts:98-120`). Millésimes lus : 2024, 2023, 2022 (`RPG_YEARS`, `rpg.ts:10`). La carte
   demande les parcelles case par case selon la vue (`src/components/carte/chargementRpg.ts`). Les
   parcelles hors PAC viennent de tuiles PMTiles statiques (`src/lib/data/rpgComplement.ts:11-13`).
3. **Parcelle active** : `useParcelleActive` garde la sélection (une parcelle ou un îlot de plusieurs) et
   la parcelle combinée qui en résulte (`src/hooks/useParcelleActive.ts`).
4. **Profil** : `ensureProfile` (`src/hooks/useProfilParcelle.ts:40`) réutilise d'abord un profil
   mémorisé, sinon appelle `buildParcelProfile` (`useProfilParcelle.ts:61`). Celui-ci lance en parallèle
   sol, climat, relief et historique et émet le profil au fur et à mesure (`Soildata/profile.ts:364`,
   `profile.ts:411-416`). Une source en échec est remplacée par `Soildata/fallbackProfile.json` et notée
   dans `metadata.fallback_sources`.
5. **Profil stable** : `stabiliserProfil` garde, pour chaque parcelle, le meilleur profil obtenu (le moins
   de sources de repli), pour que le même champ donne toujours la même réponse (`src/lib/profilStable.ts:91`,
   appelé dans `useProfilParcelle.ts:78`).
6. **Classement** : `recommendCrops(profil)` dès que le profil est complet (`src/App.tsx:241`). Détail
   dans [moteur.md](moteur.md).
7. **Chiffrage et verdict** : `economie`, `resilience` et `decision` (`src/lib/decision.ts`), appelés par
   les écrans (`DecisionCard.tsx:68-70`, `FicheCard.tsx:91-93`, `SyntheseCard.tsx:27-30`,
   `Parcours.tsx:164-166`).
8. **PDF** : `useExportPdf` (`src/hooks/useExportPdf.ts:99-122`) appelle `buildReportPdf` (4 pages,
   `ReportPdf/generator.ts:1067`) puis `addDecisionPage` (page « Votre décision »,
   `src/lib/decisionPdf.ts:396`), et enregistre le fichier par `doc.save`.
9. **Assistant** : le navigateur calcule un dossier de chiffres (`assistantDossier`,
   `src/lib/assistantDossier.ts:18`) et l'envoie avec les 12 derniers messages à `/api/copilot`
   (`src/components/Assistant.tsx:90-94`). La réponse arrive en flux texte, encodée par le serveur
   (`encoderSortie`, `api/copilot.ts`) et décodée par `decoderSortie` (`src/lib/sortieAssistant.ts`).

## Dossiers

| Dossier | Rôle |
|---|---|
| `src/` | application React : `App.tsx` (assemblage des hooks et des écrans), points d'entrée `main*.tsx`, styles |
| `src/hooks/` | état de l'application en hooks React : parcelle active, profil, navigation, export PDF, etc. (voir [Organisation du code front](#organisation-du-code-front)) |
| `src/components/app/` | squelette des écrans : barre latérale, partie centrale, panneau de la carte, second site (fiche) |
| `src/components/carte/` | modules de la carte MapLibre utilisés par `SearchMap.tsx` |
| `src/components/parcours/` | étapes du parcours V5 à V10 : verdict, duel, fiche A4 |
| `src/components/` | écrans et cartes : fiche, décision, comparatif, aides, suivi, assistant, parcours |
| `src/demo/` | démos jouées seules sur `/demo1`, `/demo2` et `/demo3` : scénarios, moteur de lecture testé, lecteur |
| `src/lib/` | logique hors moteur : décision et gain, aides PAC, implantation et bandes, plan 3D, suivi de saison, stockage local, PDF de décision, décodage de la réponse de l'assistant |
| `src/lib/data/` | connecteurs : RPG IGN, RPG complété, géocodage, aides régionales |
| `Soildata/` | profil de la parcelle : sol, climat, relief, historique ; cache HTTP ; un fichier par source |
| `Recommendation/` | moteur, découpé en fonctions nommées : notes des plantes, bilan d'eau, associations, économie, itinéraire, rotation, climat 2050 ; données `data/plants.json` et `data/associations.json` |
| `ReportPdf/` | rapport PDF de 4 pages (jsPDF), une fonction par section |
| `api/` | fonction serverless Vercel de l'assistant ; tests dans `api/_tests/` |
| `docs/` | documentation ; `agriculture_mixte_dossier_complet.md` est affiché dans l'onglet Documentation (`src/lib/docSections.ts:1`) |
| `integrations/helix/` | intégration au site Helix (réécritures, page de présentation) |
| `scripts/` | serveur local du RPG complété |
| `legacy/` | scripts Python de génération des données (EcoCrop, RPG) |
| `supabase/migrations/` | schéma SQL des comptes ; pas utilisé par le code actuel |
| `public/` | favicon, images |
| `.github/` | CI, modèles d'issue et de PR |

Les scripts de déploiement et d'enregistrement des démos sont gardés hors du dépôt.

### Fichiers clés

| Fichier | Rôle |
|---|---|
| `src/App.tsx` | lit la variante, assemble les hooks de `src/hooks/` et rend le squelette de `src/components/app/` |
| `src/components/SearchMap.tsx` | carte MapLibre : ortho-photos IGN, relief 3D, parcelles RPG ; chargée à part (`src/App.tsx:58`) |
| `Soildata/profile.ts` | assemble le profil `parcel_profile` lu par le moteur |
| `Soildata/http.ts` | `fetchJson` : délai, nouvelle tentative, cache mémoire et `localStorage` |
| `Recommendation/matcher.ts` | classement des associations |
| `Recommendation/economics.ts` | rendements et marge brute |
| `src/lib/decision.ts` | gain affiché, année sèche, verdict, échelle de l'exploitation |
| `src/lib/aides.ts` | aides PAC 2026 (écorégime, aides couplées) |
| `src/lib/stockage.ts` | budget du cache local, purge quand le quota est plein |
| `api/copilot.ts` | relais de l'assistant |
| `src/lib/sortieAssistant.ts` | décodage de la réponse de l'assistant |

### Variantes de l'interface

| Page | Point d'entrée | Rôle |
|---|---|---|
| `index.html` | `src/main.tsx` | version en production (v1) |
| `agriculteur.html`, `fiche.html` | `src/main-agriculteur.tsx`, `src/main-fiche.tsx` | v2 et v3 |
| `v4.html` à `v10.html` | `src/main-v4.tsx` à `src/main-v10.tsx` | essais d'interface |
| `versions.html` | aucun | page qui liste les variantes |

Toutes rendent `App` avec une propriété `variant` (`src/App.tsx:150`, lue par `lireVariante`,
`App.tsx:123`). En développement, `/v1` à `/v10` et `/versions` mènent à ces pages
(`vite.config.ts:36-58`). Le build ne contient que la v1, sauf avec `TERRA_VERSIONS=1`
(`entreesBuild`, `vite.config.ts:107-112`).

Les adresses `/demo1`, `/demo2` et `/demo3` ouvrent la même application avec le lecteur de démo
(`routeDemo`, `src/App.tsx:93-94`), chargé seulement à ces adresses.

## API serverless

Une seule fonction : `POST /api/copilot` (`api/copilot.ts`). Elle relaie la question et le dossier vers le
service de l'assistant (SDK `openai`), en flux texte encodé. Elle ne calcule aucun chiffre. Les protections
sont décrites dans [securite.md](securite.md).

En développement, Vite sert les fonctions de `api/` sans Vercel (`vite.config.ts:8-30`). La route
`/api/rpg-complement` est relayée vers un serveur Python local (`scripts/rpg_complement_server.py`, port
8001, `vite.config.ts:127`), appelé seulement en développement (`fetchComplementInBbox`,
`src/lib/data/rpg.ts:81-96`).

## Sources de données externes

Tous les appels partent du navigateur, sauf l'assistant.

| Donnée | Source | Code | Limites |
|---|---|---|---|
| Géocodage | Géoplateforme IGN | `src/lib/data/geocode.ts:46` | France uniquement |
| Parcelles déclarées | IGN API Carto, RPG v2 | `src/lib/data/rpg.ts:8` | déclarations PAC seulement ; délai 40 s ; cache 30 jours |
| Parcelles hors PAC | RPG complété 2023 (INRAE), PMTiles sur Vercel Blob | `src/lib/data/rpgComplement.ts:11-13` | millésime 2023 ; adresse modifiable par `VITE_RPGC_PMTILES_URL` |
| Fonds de carte | ortho-photos et BD TOPO IGN, relief AWS Terrarium, polices MapLibre | `src/components/carte/style.ts:14-44` | |
| Sol | SoilGrids 2.0 (ISRIC), moyenne 0 à 30 cm | `Soildata/soil.ts:65` | estimation à 250 m ; service lent et limité ; abandon après 15 s (`SOILGRIDS_DELAI_MS`, `Soildata/soil.ts:57`), puis profil de secours |
| Climat (10 ans) | Open-Meteo Historical (ERA5) | `Soildata/climate.ts:224` | quota gratuit ; après un refus 429, NASA POWER pendant 1 h (`climate.ts:299-313`, `336`) |
| Climat (repli) | NASA POWER (MERRA-2), ET0 Hargreaves | `Soildata/climate.ts:274` | moins précis qu'ERA5 |
| Prévisions 7 jours | Open-Meteo Forecast | `Soildata/climate.ts:348`, `src/components/SuiviSaison.tsx:163` | |
| Relief | IGN RGE ALTI, repli Copernicus DEM via Open-Meteo | `Soildata/relief.ts:73`, `relief.ts:91` | 100 points au plus |
| Région de la parcelle | geo.api.gouv.fr | `src/lib/data/subsidies.ts:385` | |
| Assistant | service de l'assistant (clé côté serveur) | `api/copilot.ts:337-354` | désactivé sans `AI_API_KEY` et `AI_MODEL` |

Le climat couvre les 10 dernières années complètes (`Soildata/climate.ts:18-19`).

## Stockage dans le navigateur

Pas de compte ni de base de données : tout reste dans le navigateur.

| Donnée | Clé ou mécanisme | Code |
|---|---|---|
| Réponses des services (cache) | `terra:cache:<url>`, 7 jours par défaut | `Soildata/http.ts:5-6` |
| Budget du cache | 3 millions de caractères, entrées de plus de 30 jours supprimées | `src/lib/stockage.ts:10-12`, `47` |
| Profil stable par parcelle | `terra:profil:v1`, 40 parcelles au plus | `src/lib/profilStable.ts:17-18` |
| Parcelles enregistrées | `localStorage` | `src/lib/parcellesSauvees.ts:52`, `src/hooks/useParcellesSauvees.ts` |
| Suivi de saison | `localStorage` | `src/lib/suivi.ts:36` |
| Accueil déjà vu | `sessionStorage` | `src/hooks/useAccueil.ts:12` |

## Organisation du code front

`src/App.tsx` ne contient presque plus de logique : il lit la variante, appelle les hooks de `src/hooks/`
puis rend le squelette de `src/components/app/`. Chaque hook porte un seul sujet et se lit seul.

### Hooks (`src/hooks/`)

| Hook | Rôle |
|---|---|
| `useParcelleActive` | sélection (une parcelle ou un îlot), parcelle combinée, surface, centre, titre, commune, identifiant |
| `useProfilParcelle` | profil de la parcelle (sol, climat, relief, historique) chargé au fil de l'eau par `Soildata`, état par source, profil de départ pour la réinitialisation, `ensureProfile` |
| `useExportPdf` | bouton du rapport PDF : préchargement du générateur, construction du rapport et de la page « Votre décision », état en cours et échec |
| `useNavigationApp` | page affichée, menu latéral (épinglé, replié, survolé), groupe « Pour aller plus loin », carte ancrée ou survolée, section de documentation |
| `useEtapeParcours` | étape du parcours V5 à V10 (verdict, champ, duel, fiche, saison) et animation « avant / après » |
| `useCommuneParcelle` | commune de la parcelle affichée, pour l'en-tête |
| `useParcellesSauvees` | parcelles enregistrées dans le navigateur et surface totale de l'exploitation |
| `useAccueil` | accueil plein écran affiché une fois par session |
| `useEcranEtroit` | vrai sur téléphone (760 px ou moins), mis à jour au redimensionnement |
| `useChargementDiffere` | précharge un module lourd (documentation, générateur PDF) après un délai |

Deux hooks vivent à côté de leur composant : `useRecherche` (`src/components/BarreRecherche.tsx`) et
`useMenuDeroulant` (`src/components/menuDeroulant.ts`).

### Squelette des écrans (`src/components/app/`)

| Fichier | Rôle |
|---|---|
| `BarreLaterale.tsx` | barre latérale des versions complète et agriculteur : logos, parcelle affichée et parcelles sauvegardées, menu des pages, assistant, rapport PDF |
| `ContenuPrincipal.tsx` | partie centrale : titre de la page, menu de l'association retenue, puis la page active ou les premiers pas |
| `ContenuPanneau.tsx` | contenu de la page ouverte : documentation, fiche, décision, informations, recommandations, organisation, économie ou climat |
| `PanneauCarte.tsx` | panneau de la carte : bouton pour la replier, recherche, carte, îlot sélectionné, parcelles sauvegardées |
| `SiteFiche.tsx` | second site (versions fiche et V4 à V10) : la parcelle à gauche, la fiche à droite, le détail en volets |
| `PageSite.tsx` | page principale du second site : accueil sans champ, analyse en cours, absence d'association, fiche |
| `DetailSite.tsx` | contenu d'un volet de détail du second site |
| `SuiviPanneau.tsx` | page « Suivi de saison » |
| `contexteApp.ts` | contexte partagé par ces fonctions de rendu : parcelle, profil, associations, actions de l'en-tête |

### Carte (`src/components/carte/`)

`SearchMap.tsx` assemble ces modules : `creation.ts` (objet carte et contrôles), `style.ts` (fonds IGN,
relief, bâtiments 3D, cadrage), `couches.ts` (sources et couches de parcelles), `evenements.ts` (survol et
clic), `chargementRpg.ts` (chargement des parcelles par cases), `trace.ts` (parcelle tracée à la main),
`hooks.ts` (effets React : création, chargement, synchronisation), `useCarteAgrandie.ts` (plein écran
animé), `useOrbite.ts` (rotation douce de la caméra) et `CommandesCarte.tsx` (commandes flottantes).

### Parcours (`src/components/parcours/`)

`Parcours.tsx` rend les étapes du parcours à partir de `blocsVerdict.tsx` (gain, arguments, points à
savoir, débouché, autres mélanges), `Duel.tsx` (culture seule contre mélange), `FicheA4.tsx` (fiche A4
imprimable) et `outils.tsx` (nombres et euros à la française, compteur animé).

### Démos (`src/demo/`)

`scenarios.ts` décrit les trois démos, `moteur.ts` porte la logique de lecture sans React (testée par
`moteur.test.ts`), `LecteurDemo.tsx` déroule le parcours réel de l'application avec légendes et contrôles.
