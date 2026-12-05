# Comparatif des deux Programme 2 : Medhi (`main`) et Thomas (branche `Recommendation`)

Décembre 2026. Script reproductible dans `scripts/bench/`, voir la fin du document.

Le but n'est pas de désigner un gagnant. Il s'agit de savoir ce que chaque moteur fait mieux, ce qu'ils ratent tous les deux, et comment les assembler.

## Méthode

1. **12 régions agricoles** couvrant tous les grands contextes français :
   - grandes cultures du Bassin parisien (Beauce, Champagne crayeuse, Santerre) ;
   - Ouest (Léon en Finistère, plaine de Vendée) ;
   - Sud-Ouest (coteaux du Gers, Landes de Gascogne) ;
   - Est (plateau lorrain, plaine d'Alsace) ;
   - Massif central (Limagne, Cantal) ;
   - Provence (Bouches-du-Rhône).
2. **Une seule entrée pour les deux moteurs.** Un profil `parcel_profile` par région, construit par le **Programme 1 de Thomas** (`Soildata/profile.ts`, données SoilGrids, Open-Meteo ou NASA POWER, IGN).
3. **Vérité terrain : ce que les agriculteurs cultivent vraiment.**
   - Toutes les parcelles déclarées au RPG 2024 dans un carré d'environ 5 km × 5 km autour de chaque point : 5 715 parcelles, pondérées par la surface.
   - L'historique 2022-2024 des 8 plus grandes parcelles de chaque région, pour le test de rotation (62 cas exploitables).
4. **Périmètre commun.** Seules les 15 cultures présentes dans les deux catalogues sont comparées : blé tendre, blé dur, orge, maïs, sorgho, tournesol, colza, soja, pois, féverole, lentille, pois chiche, luzerne, betterave, pomme de terre. Le chanvre est noté par les deux moteurs, mais il n'est cultivé dans aucune des 12 zones.
5. **Indicateurs.**
   - **AUC** : probabilité qu'une culture réellement cultivée dans la région soit mieux notée qu'une culture absente. 0,5 correspond au hasard, 1 à un classement parfait.
   - **Rotation** : avec l'historique 2022-2023 en entrée, rang centile de la culture réellement semée en 2024. 0,5 correspond au hasard.

Le moteur de Thomas ne gère pas l'irrigation. Celui de Medhi a été évalué en sec et en irrigué.

## Résultats

| Indicateur | Medhi, en sec | Medhi, en irrigué | Thomas |
|---|---|---|---|
| AUC moyenne, 11 régions | 0,52 | **0,82** | 0,48 |
| Rotation : rang de la culture semée en 2024 | 0,48 | **0,67** | 0,39 |
| AUC avec la marge économique intégrée (note × marge de référence) | 0,59 | 0,73 | 0,56 |

Le Cantal n'entre pas dans l'AUC : il compte 94 % de prairies, et aucune culture commune aux deux catalogues n'y est cultivée.

| Région | Cultures communes, en % de la surface | Principales cultures | AUC Medhi sec | AUC Medhi irrigué | AUC Thomas |
|---|---|---|---|---|---|
| Beauce | 87 % | blé tendre, colza, blé dur, orge | **0,77** | 0,76 | 0,40 |
| Champagne crayeuse | 96 % | blé, orge, betterave, luzerne | 0,71 | **0,74** | 0,73 |
| Santerre | 79 % | blé, pomme de terre, betterave | 0,56 | 0,51 | **0,62** |
| Léon (Finistère) | 69 % | maïs, blé, pomme de terre | 0,33 | **0,73** | 0,34 |
| Coteaux du Gers | 78 % | tournesol, blé, luzerne, sorgho | 0,68 | **0,92** | 0,74 |
| Landes de Gascogne | 72 % | maïs | 0,27 | **0,93** | 0,30 |
| Plateau lorrain | 58 % | blé, maïs, orge, colza | 0,74 | **0,90** | 0,49 |
| Provence | 1 % | prairies, surfaces pastorales | n.s. | n.s. | n.s. |
| Plaine d'Alsace | 86 % | maïs | 0,36 | **0,99** | 0,30 |
| Plaine de Vendée | 52 % | maïs, blé dur, tournesol | 0,59 | **0,91** | 0,42 |
| Limagne | 84 % | blé, maïs | 0,22 | **0,61** | 0,54 |

n.s. : non significatif, car 1 % seulement de la surface est dans le périmètre commun.

### Ce qu'il faut en retenir

1. **En sec, aucun des deux moteurs ne fait mieux que le hasard** pour prédire ce que les agriculteurs cultivent : 0,52 pour Medhi et 0,48 pour Thomas. Une note EcoCrop dit ce qu'une plante *tolère*, pas ce qui est *rentable et pratiqué*. Les deux moteurs surclassent la lentille et le pois chiche, très tolérants mais rares.
2. **Le bilan hydrique FAO-56/33 de Medhi est le facteur le plus discriminant**, à condition de savoir si la parcelle est irrigable : 0,82. Le maïs d'Alsace, des Landes et de Vendée n'existe que parce qu'il est irrigué.
3. **La marge économique améliore les deux moteurs en sec**, de 0,52 à 0,59 et de 0,48 à 0,56. La rentabilité explique une partie de l'assolement réel.
4. **Rotation.** Le moteur de Thomas fait moins bien que le hasard (0,39). Sa pénalité « même famille botanique » repousse le blé après le maïs, alors que c'est la succession la plus courante en France.
5. **Le catalogue de Thomas couvre ce que celui de Medhi ignore.**
   - **Cantal** (1 422 m, 94 % de prairies) : Thomas propose ray-grass, trèfles et dactyle, ce qui est juste. Medhi propose du pois chiche et du blé, ce qui est absurde.
   - **Léon** (ceinture légumière) : Thomas fait ressortir poireau et chou, ce qui est cohérent avec la région. Le catalogue de Medhi n'a pas de légumes.

## Défauts trouvés, par moteur

### Programme 1 (`Soildata`), l'entrée commune
- **Hydromorphie.** `hydromorphe` se déduit de la seule règle `argile ≥ 40 %`, sans regarder la pluie ni la topographie. La Limagne (40,1 % d'argile, terres noires parmi les meilleures terres à blé de France) est ainsi classée hydromorphe, et les deux moteurs y pénalisent le blé.
- **Réserve utile.** `1,1 × limon + 0,8 × argile + 0,3 × sable` donne 68 à 74 mm sur des limons profonds. Les références GEPPA donnent 150 à 200 mm sur 1 m. Le déficit hydrique est donc surestimé partout.

### Moteur de Thomas
- **Gel appliqué aux cultures d'été.** La règle « gel : saison trop courte » se déclenche sur le nombre de jours de gel par an, plus de 45, même pour des cultures d'été : le maïs perd des points en Alsace et en Limagne, où il domine.
- **Rotation.** Pénalité forte (35/100) pour toute même famille, sans distinguer blé après maïs (courant) et blé après blé (à éviter).
- **Notes saturées** à 93-96 pour la moitié du catalogue : le classement discrimine peu.
- Pas de bilan hydrique ni d'irrigation, pas d'économie.

### Moteur de Medhi
- **Catalogue limité aux grandes cultures** : pas de prairies, pas de légumes, pas de couverts en culture principale.
- **Maïs non irrigué trop pénalisé** quand la réserve utile est sous-estimée en entrée, par exemple le maïs ensilage breton.
- **Légumineuses rares surclassées en sec**, faute d'information sur les débouchés.

## Proposition de collaboration

| Qui | Quoi |
|---|---|
| **Thomas** | Corriger le Programme 1 : hydromorphie (argile **et** pluie ou topographie), réserve utile sur 1 m (GEPPA ou pédotransfert de Saxton et Rawls). Ce sont les entrées des deux moteurs. |
| **Thomas** | Fusionner son catalogue (64 espèces, prairies, maraîchage, couverts, 28 associations) dans `faoData.ts`. C'est le format déjà lu par le copilote. |
| **Medhi** | Garder le bilan hydrique FAO-56/33, l'économie, la PAC et l'impact (déjà en règle du minimum sur les facteurs EcoCrop). Utiliser l'irrigabilité réelle des parcelles (saisie, ou à défaut part irriguée de la commune, Agreste RA 2020). |
| **Les deux** | Rotation fondée sur les règles agronomiques (délais de retour par culture et par maladie, Arvalis et Terres Inovia) plutôt que sur la famille botanique. |
| **Les deux** | Ajouter un *a priori* régional : la part de chaque culture dans les parcelles RPG à moins de 5 km. C'est un signal fort et gratuit, puisque l'application charge déjà le RPG. |
| **Les deux** | Garder ce banc d'essai comme test de non-régression : toute modification doit faire monter l'AUC et le score de rotation. |

Une seule base de code évite de maintenir deux Programme 2. La branche `Recommendation` supprime par ailleurs les pages de l'application (simulation, exploitation, copilote) : elle ne peut pas être fusionnée telle quelle. En revanche, `plants.json`, `associations.json` et les règles de `suitability.ts` s'intègrent bien dans `src/lib/engine/programme2/`.

## Reproduire

```bash
# Checkout de la branche de Thomas à côté du dépôt
git worktree add ../thomas origin/Recommendation
# 1. Profils (Programme 1 de Thomas) — réseau, ~2 min ; résultat dans scripts/bench/data/profiles.json
THOMAS_DIR=../thomas bun run scripts/bench/1_profiles.ts
# 2. Vérité terrain RPG 2024 + historiques — réseau ; résultat dans scripts/bench/data/rpg.json
bun run scripts/bench/2_rpg.ts
# 3. Comparaison (hors ligne) ; MODE=eco pour intégrer la marge économique
THOMAS_DIR=../thomas bun run scripts/bench/3_compare.ts
```

Les données des étapes 1 et 2 du 5 décembre 2026 sont versionnées dans `scripts/bench/data/`. L'étape 3 se rejoue donc sans réseau.
