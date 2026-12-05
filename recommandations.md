# Programme 2 — Moteur de Recommandation (`Recommendation/`)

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

## 3. Comment fonctionne le calcul (`Recommendation/`)

1. **Aptitude pédoclimatique ([`suitability.ts`](Recommendation/suitability.ts) & [`waterBalance.ts`](Recommendation/waterBalance.ts)) :**
   * Courbe trapézoïdale EcoCrop (`100` dans la plage optimale, décroissance linéaire jusqu'aux bornes absolues, `0` au-delà).
   * **Bilan hydrique mensuel FAO-56 / FAO-33** ($ET_c = K_c \times ET_0$, pluie efficace USDA/CROPWAT, réserve utile du sol $0{,}5 \times RU$, besoin net d'irrigation en mm et perte de rendement $K_y$).
   * **Température sur la vraie saison de croissance** (moyenne de `monthly_mean_c` entre semis et récolte).
   * **Loi du minimum de Liebig** : un facteur bloquant (< 25/100 sur pH, T°, pluie, gel ou hydromorphie) plafonne la note globale.
   * Pondération : **Sol (35 %)** + **Climat (40 %)** + **Relief / pente (10 %)** + **Rotation (15 %)**.
   * Pénalité automatique si la culture appartient à la même famille botanique que le précédent cultural (`history.previous_crop`).
   * Les champs `null` du `parcel_profile.json` sont ignorés proprement sans produire de `NaN`.
2. **Synergies & classement ([`matcher.ts`](Recommendation/matcher.ts)) :**
   * Exclut toute paire présentant une incompatibilité allélopathique ou de famille (ex. Alliacées × Fabacées).
   * Tient compte de la **surface de la parcelle** (`surface_ha >= 2 ha` déclasse le maraîchage pur hors objectif `maraichage`, et le mode `maraichage` exclut grandes cultures et prairies fourragères).
   * Score 4 mécanismes pondérés par l'objectif + LER sourcé sans saturation artificielle à `100/100`.
   * Applique également la loi du minimum de Liebig au niveau de l'association si un membre est limitant (`<= 42/100`).

---

## 4. Étendre le catalogue

* **Cible recommandée pour la France :** **60 à 80 espèces** et **25 à 40 associations documentées** couvrent la quasi-totalité des besoins en grandes cultures, maraîchage, fourrages et couverts sans diluer la qualité des traits sourcés.
* Pour ajouter une espèce : l'ajouter dans `SPECIES_CATALOG` dans [`legacy/build_plants_from_ecocrop.py`](legacy/build_plants_from_ecocrop.py) puis relancer le script pour régénérer `plants.json` depuis `EcoCrop_DB.csv`.
