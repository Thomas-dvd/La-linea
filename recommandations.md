# Programme 2 : Moteur de Recommandation (`Recommendation/`)

Ce document décrit les sources scientifiques, les jeux de données et le périmètre actuel du moteur de recommandation de cultures et d'associations mixtes.

---

## 1. Couverture actuelle du référentiel

* **Espèces cultivées :** **64 espèces** ([`Recommendation/data/plants.json`](Recommendation/data/plants.json)), réparties entre :
  * Céréales & pseudocéréales (blé tendre, orge, avoine, seigle, maïs, sarrasin)
  * Légumineuses / Fabacées (féverole, pois protéagineux, lentille, soja, pois chiche, luzerne, trèfle blanc, vesce, haricot)
  * Oléagineux & fibres (colza, tournesol, lin)
  * Maraîchage & tubercules (pomme de terre, tomate, courge, carotte, oignon, poireau, ail, chou, laitue, radis, épinard)
  * Plantes compagnes & couverts (basilic, œillet d'Inde, phacélie)
* **Associations documentées :** **28 associations** ([`Recommendation/data/associations.json`](Recommendation/data/associations.json)) couvrant les grandes cultures (blé/féverole, orge/pois, colza associé, seigle/pois, seigle/vesce, tournesol/soja, avoine/vesce, blé/lentille, blé dur/pois chiche, épeautre/lentille, sorgho/soja, avoine/lupin, cameline/lentille, prairies multi-espèces dont ray-grass/lotier/trèfle) et le maraîchage/agroécologie (Trois Sœurs, tomate/basilic/œillet d'Inde, carotte/poireau, chou/laitue/trèfle blanc, carotte/radis, fraisier/bourrache/ail, panais/poireau/mâche, etc.).

---

## 2. Sources exactes utilisées

### A. Exigences pédoclimatiques (`plants.json`)
* **FAO EcoCrop (`EcoCrop_DB.csv`)** via [OpenCLIM/ecocrop](https://github.com/OpenCLIM/ecocrop) :
  * **61 espèces sur 64** sont matchées directement par nom scientifique (y compris synonymes FAO) pour les plages `[abs_min, opt_min, opt_max, abs_max]` de **pH**, **température**, **pluviométrie**, ainsi que **texture**, **drainage** et **durée de cycle**.
  * Les **3 espèces restantes** (`mache`, `phacelie`, `oeillet_d_inde`) utilisent des valeurs calibrées issues de **PFAF** et de l'**ITAB**.
  * Le script de génération reproductible est conservé dans [`legacy/build_plants_from_ecocrop.py`](legacy/build_plants_from_ecocrop.py).

### B. Traits morphologiques, interactions & LER (`plants.json` & `associations.json`)
* **PFAF (Plants For A Future)** & **USDA PLANTS** : profondeur/type de racine, port, hauteur à maturité, fixation d'azote, rusticité au gel, compagnonnage.
* **ReMIX (Horizon 2020)** & **LEGUMINOSE** : plages de **LER** (*Land Equivalent Ratio*) et règles sur les associations céréales–légumineuses.
* **ITAB** & **Terres Inovia** & **Arvalis** : fiches techniques sur le colza associé, les couverts végétaux, le maraîchage associé et les effets *Push-Pull*.
* **Science Advances (Tamburini et al., 2020)** : synthèse sur la diversification et les services écosystémiques.

---

## 3. Processus complet de sélection (`Recommendation/`)

### Étape 1 : Évaluation individuelle de chaque espèce ([`suitability.ts`](Recommendation/suitability.ts) & [`waterBalance.ts`](Recommendation/waterBalance.ts))
Pour chacune des **64 espèces**, le moteur calcule une note de `0` à `100` à partir du `parcel_profile.json`.
Pas de moyenne pondérée : c'est le **facteur limitant** (logique FAO EcoCrop), `note = min(sol, climat) × relief × rotation`.
Détail des règles et des lignes de code : [docs/moteur.md](docs/moteur.md#1-note-dune-plante-sur-la-parcelle).
* **Sol (minimum des facteurs) :**
  * **pH** via courbe trapézoïdale FAO EcoCrop (`100` dans `[opt_min, opt_max]`, décroissance linéaire jusqu'aux bornes absolues, `0` au-delà), avec calibration française des plages dans `plants.json` (par exemple lupin blanc plafonné à pH `7,3`).
  * **Texture** (argile / limon / sable), **drainage / hydromorphie** (tolérance explicite pour ray-grass, trèfles, lotier, avoine, vesce, féverole…) et **pierrosité**.
* **Climat (minimum des facteurs) :**
  * **Température active de saison :** moyenne de `monthly_mean_c` sur les mois actifs.
  * **Bilan hydrique mensuel FAO-56 / FAO-33 :** $ET_c = K_c \times ET_0$, pluie efficace **USDA/CROPWAT**, réserve facilement utilisable ($0{,}5 \times RU$), besoin net d'irrigation en `mm` et rétention de rendement $Y_a/Y_m = 1 - K_y \cdot (\text{déficit}/ET_c)$.
  * **Gel, chaleur et sécheresse :** jours de gel, saison sans gel, gelée tardive au semis, échaudage, déficit estival et séquences sèches.
* **Relief (facteur multiplicatif) :** pente `> 8 %` : facteur `0,78` pour les cultures non couvrantes.
* **Rotation multi-annuelle (facteur multiplicatif) :**
  * Même famille botanique à **N-1** : `0,55` pour une famille sensible (légumineuses, crucifères, solanacées, astéracées…), `0,85` sinon (céréale après céréale).
  * Retour d'une famille sensible à **N-2 ou N-3** : `0,75`.
  * Alternance céréale ↔ légumineuse : bonus `1,05`.
* Les champs `null` du JSON sont ignorés proprement sans produire de `NaN`.

### Étape 2 : Filtrage & classement des associations ([`matcher.ts`](Recommendation/matcher.ts))
Pour chacune des **28 associations documentées** :
1. **Exclusion allélopathique :** rejette toute paire incompatible (ex. Alliacées × Fabacées).
2. **Aptitude du groupe (`74 %`) :** `0,65 × moyenne_espèces + 0,35 × espèce_la_plus_faible`. Si un membre a `42/100` ou moins, la note de l'association ne dépasse pas sa note `+ 8`.
3. **Synergies & LER (`26 %`) :** 4 mécanismes (complémentarité racinaire/strates, facilitation azotée, protection *push-pull*, résilience) + LER sourcé, pondérés selon l'objectif choisi (`rendement`, `resilience_secheresse`, `zero_intrant`, `maraichage`).
4. **Cohérence terrain & options utilisateur :**
   * **Surface (`surface_ha`) :** déclasse le maraîchage pur sur les parcelles `>= 2 ha` hors objectif `maraichage`, et exclut grandes cultures/prairies en mode `maraichage`.
   * **Irrigation (`irrigated`) :** lève la pénalité de déficit hydrique estival tout en conservant l'estimation du besoin en `mm`.
   * **Filières de niche (`includeNiche`) :** sans cette option, les associations chanvre + trèfle blanc et cameline + lentille sont écartées du classement.
   * **pH laboratoire (`phOverride`) :** permet de remplacer l'estimation SoilGrids par une analyse terrain.
   * L'interface actuelle appelle le moteur avec l'objectif `rendement` et sans option.

Le chiffrage (rendements, marge brute, gain affiché) est décrit dans [docs/moteur.md](docs/moteur.md) ; les valeurs et leurs sources dans [docs/sources-moteur.md](docs/sources-moteur.md).

### Validation
* Tests Vitest du moteur : [`Recommendation/recommendation.test.ts`](Recommendation/recommendation.test.ts) (`bun --bun vitest run`).

---

## 4. Étendre le catalogue

* **Cible recommandée pour la France :** **60 à 80 espèces** et **25 à 40 associations documentées** couvrent la quasi-totalité des besoins en grandes cultures, maraîchage, fourrages et couverts sans diluer la qualité des traits sourcés.
* Pour ajouter une espèce : l'ajouter dans `SPECIES_CATALOG` dans [`legacy/build_plants_from_ecocrop.py`](legacy/build_plants_from_ecocrop.py) puis relancer le script pour régénérer `plants.json` depuis `EcoCrop_DB.csv`.
