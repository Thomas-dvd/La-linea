# Programme 2 : recommandations agronomiques FAO

Le Programme 1 (`Soildata/`) décrit une parcelle dans un JSON `parcel_profile` : sol, climat, relief et historique.
Le Programme 2 (`src/lib/engine/programme2/`) lit ce JSON et produit des recommandations chiffrées et sourcées.
Le calcul est pur et déterministe : il ne fait aucun appel réseau, s'exécute aussi bien dans le navigateur que sur le serveur, et il est testé.

## Entrée

`ParcelProfile` (`profile.ts`) reprend le format du Programme 1. Tous les champs peuvent être absents ou à `null`.

Les profils peuvent venir de deux endroits :

- `buildParcelProfile()` du Programme 1, qui interroge lui-même les sources ;
- `profileFromDiagnostic(diag, parcel, history)` ou `profileForParcel(parcel, diag)`, qui recalculent le profil à partir du diagnostic déjà chargé dans l'application.

Une extension est facultative : `climate.evapotranspiration.monthly_et0_mm`, l'ET0 sur 12 mois. Si elle manque, l'ET0 annuelle est répartie sur les mois selon la température et la durée du jour.

## Fonctions

| Fonction | Sortie |
|---|---|
| `recommendCrops(profil, { irrigable, limit })` | `CropRecommendation[]`, de la plus adaptée à la moins adaptée |
| `evaluateCrop(profil, cropId, irrigable)` | une `CropRecommendation` détaillée |
| `waterBalance(profil, cropId)` | bilan hydrique FAO-56 mois par mois |
| `recommendCatchCrops(profil, cultureSuivante)` | couverts d'interculture notés et justifiés |

`CropRecommendation` contient :

- `score`, sur 100, et `verdict` : recommandée (70 et plus), possible (40 et plus) ou déconseillée ;
- `ecocrop.factors` : un facteur FAO par ligne (température, pluviométrie, alimentation en eau, pH, texture, drainage, gel), avec un `score` de 0 à 1 et un `detail` lisible qui donne les seuils ;
- `ecocrop.limiting` : le facteur le plus contraignant, selon la règle du minimum d'EcoCrop ;
- `water` : `etcMm`, `effectiveRainMm`, `soilReserveMm`, `irrigationMm`, `peakMonth`, et `monthly[]` avec, pour chaque mois, Kc, ET0, ETc, pluie efficace et déficit ;
- `rotation.factor` et `rotation.notes` : précédent, délai de retour, arrière-effet des légumineuses, Aphanomyces ;
- `referenceMarginPerHa` : marge brute de référence nationale, que l'exploitant remplace par ses propres chiffres ;
- `actions[]` : ce qu'il faut faire concrètement, par exemple chauler, un volume d'irrigation, une date de semis, du drainage ou des aménagements anti-érosion ;
- `sources[]` : les références utilisées.

## Méthode

1. **Exigences des cultures (FAO EcoCrop).** On compare aux plages absolues et optimales de la FAO :
   - la température moyenne des mois de croissance active ;
   - le pH ;
   - la texture et le drainage ;
   - le gel au semis, pour les cultures gélives.

   La pluie annuelle n'est comparée qu'aux limites absolues. Son effet réel passe par l'étape 3.
2. **Besoins en eau (FAO-56).** Pour chaque mois du cycle : ETc = Kc × ET0. Le Kc suit la courbe ini → mi-saison → fin du tableau 12. La pluie efficace est calculée avec la méthode USDA-SCS, celle de CROPWAT. La réserve facilement utilisable vaut la moitié de la réserve utile.
3. **Perte de rendement en sec (FAO-33).** Ya/Ym = 1 − Ky × (1 − ETa/ETc).
4. **Rotation.** Les délais de retour viennent du référentiel TERRA (`crops.ts`), auxquels s'ajoutent les règles agronomiques suivantes :
   - même culture ou même famille que l'année précédente ;
   - arrière-effet d'une légumineuse ;
   - risque Aphanomyces.
5. **Note finale** = note EcoCrop (facteur le plus limitant) × facteur de rotation.

Les données FAO sont dans `faoData.ts`, chaque valeur avec sa source.
Le chanvre et le triticale n'ont pas de fiche EcoCrop exploitable. Ils reçoivent une note neutre, et leur évaluation détaillée reste celle du diagnostic existant.

## Assistant IA

`assistantTools.ts` expose les outils du copilote, et `api/copilot.ts` les exécute côté serveur. La liste complète et le fonctionnement sont décrits dans [copilote.md](copilote.md).

1. Le navigateur envoie les profils dans `context.profils`. Le serveur les valide.
2. Le modèle reçoit une synthèse (les 3 meilleures cultures par parcelle) et la liste des parcelles.
3. Il appelle les outils au besoin, jusqu'à 3 tours.
4. Il rédige sa réponse à partir des résultats, sans inventer de chiffre.

## Pour l'interface

Les fonctions ne dépendent d'aucun composant. Une page peut appeler `recommendCrops(profileForParcel(parcel, diag))` et afficher les champs ci-dessus.

## Impact environnemental

`impact.ts` chiffre l'impact environnemental d'un choix de culture par rapport à la situation actuelle.
Le calcul est pur et déterministe, comme le reste du Programme 2. Toutes les références sont dans l'objet `IMPACT_REFS`, en tête de fichier, avec leur source exacte.

### Fonctions

| Fonction | Sortie |
|---|---|
| `compareImpact(profil, currentCropId, proposedCropId, { irrigable, areaHa, catchCropId })` | `ImpactComparison` : un indicateur par thème, par hectare et pour la surface |
| `farmImpactSummary(entries)` | `FarmImpactSummary` : totaux d'exploitation et phrase de synthèse |
| `ghgPerKgN()` | émissions évitées par kg d'azote (fabrication, N2O au champ, total) |

Chaque indicateur (`ImpactIndicator`) contient :

- `perHa` et `unit` : la valeur par hectare, ou `null` si elle n'est pas calculable ;
- `total` et `totalUnit` : la valeur pour la surface, ou `null` quand l'indicateur ne s'additionne pas (mm, %, familles) ;
- `estimate` : `true` si la valeur repose en partie sur une estimation signalée ;
- `explanation` : une phrase en français, avec les chiffres utilisés ;
- `sources[]` : les références.

**Convention de signe** : une valeur positive est un gain pour l'environnement (eau économisée, azote économisé, émissions évitées, mois de sol couvert en plus).

Si `currentCropId` vaut `null`, la situation actuelle est la reconduction de la dernière culture de l'historique (`current.inferred = true`).
La surface vaut `areaHa`, sinon `parcel.surface_ha`, sinon 1 ha.

### Méthode

1. **Eau.** On utilise le besoin net d'irrigation FAO-56 de `waterBalance`.
   - Parcelle irrigable : économie = (irrigation actuelle − irrigation proposée) × 10, en m³/ha. Comme dans `evaluateCrop`, seules les cultures conduites en irrigué (`econ.irrigationMm`) sont arrosées.
   - Parcelle non irrigable : « déficit hydrique évité » = déficit actuel − déficit proposé, en mm.
2. **Azote minéral.** Pour chaque scénario, dose nette = dose moyenne Agreste 2021 − arrière-effet du précédent.
   - L'arrière-effet du précédent vaut 40 kg N/ha si la dernière culture de l'historique est une légumineuse à graines (pois, féverole, soja, lentille, pois chiche) et si la culture est une céréale à paille ou un colza.
   - Économie = dose nette actuelle − dose nette proposée + (crédit pour l'année suivante proposé − crédit actuel).
   - Le crédit pour l'année suivante vaut 40 kg N/ha quand la culture est une légumineuse à graines. On suppose alors qu'une céréale à paille ou un colza suivra.
3. **GES liés à l'azote.** Émissions évitées = azote économisé × (3,785 + 0,010 × 44/28 × 265) = azote économisé × 7,95 kg CO2e/kg N.
   - Le premier terme couvre la fabrication de l'ammonitrate.
   - Le second couvre le N2O direct émis au champ.
4. **Couverture du sol en hiver.** On compte les mois d'octobre à mars (période de drainage) entièrement compris entre le semis et la récolte de `CALENDAR`.
   - Un couvert d'interculture couvre le sol d'octobre jusqu'au semis d'une culture de printemps. Gélif ou non, ses résidus restent en mulch.
   - Devant une culture d'automne, le couvert n'occupe qu'une interculture courte, hors de cette période : il n'ajoute rien.
   - Cette fenêtre d'octobre à mars est une convention TERRA, pas une valeur de référence.
5. **Diversité de la rotation.**
   - `newFamily` indique si la famille de la culture proposée (référentiel `crops.ts`) manque dans l'historique RPG.
   - `perHa` = nombre de familles avec la culture proposée − nombre de familles avec la culture actuelle.
6. **Couvert (si `catchCropId`).**
   - Réduction de la concentration en nitrate de l'eau de drainage : 50 % pour un couvert non légumineux, 25 % pour une légumineuse (estimation), 0 après un maïs grain.
   - Bilan GES d'environ 1 t CO2e/ha l'année de l'implantation (estimation).

`farmImpactSummary` additionne les totaux de chaque parcelle :

- m³ d'eau, pour les parcelles irrigables ;
- kg N ;
- kg CO2e, côté azote et côté couverts ;
- hectares × mois de sol couvert ;
- nombre de parcelles où entre une nouvelle famille.

Pour les parcelles en sec, elle calcule aussi le déficit évité moyen, pondéré par la surface. Elle rédige enfin une phrase de synthèse, par exemple :

> Sur 2 parcelles (20 ha), le plan proposé économise 4 560 m³ d'eau d'irrigation par an, réduit les apports d'engrais azoté de 1 320 kg N, évite 22,5 t CO2e (fabrication de l'engrais, N2O au champ et couverts), […]

### Références

| Paramètre | Valeur | Source |
|---|---|---|
| Azote minéral moyen par culture, 2021 (kg N/ha, ensemble des parcelles) | blé tendre 166,2 ; blé dur 192,3 ; orge d'hiver 130,2 ; orge de printemps 118,2 ; triticale 93,7 ; maïs grain 143,0 ; sorgho 93,6 ; colza 155,5 ; tournesol 44,2 ; betterave 94,0 ; pomme de terre 145,0 ; pois 1,2 ; féverole 0,8 ; soja 2,7 ; mélange céréales-protéagineux 14,1 | SSP – Agreste, *Enquête Pratiques culturales en grandes cultures 2021 – Principaux résultats*, Chiffres et Données n° 13, sept. 2024, p. 9 ([PDF](https://www.agreste.agriculture.gouv.fr/agreste-web/download/publication/publie/Chd2413/cd2024-13_PK-GC2021.pdf)) |
| Arrière-effet d'une légumineuse à graines sur le blé | −40 kg N min/ha par rapport à un blé de blé | Terres Inovia (V. Lecomte), *Gazote* n° 4, oct. 2021, DRAAF Grand Est ([PDF](https://draaf.grand-est.agriculture.gouv.fr/IMG/pdf/gazote_4-202110-interet_economique_des_legumineuses_sur_la_culture_suivante.pdf)) |
| Fourchette et cultures concernées | 20 à 60 kg N/ha, sur céréales à paille ou colza | Terres Inovia, *Guide de culture Pois protéagineux 2025*, p. 2 ([PDF](https://www.terresinovia.fr/sites/default/files/2025-05/guide-de-culture-pois-conventionnel-2025.pdf)) |
| Fabrication de l'ammonitrate 33,5 % | 3 785 kg CO2e/t N (incertitude 30 %) | ADEME, Base Empreinte, élément n° 34924, « Valide générique », GES'TIM+ / Fertilizers Europe ([données](https://data.ademe.fr/datasets/base-carboner)) |
| N2O direct, EF1 | 0,010 kg N2O-N/kg N (plage 0,001–0,018) | GIEC, *2019 Refinement*, vol. 4, chap. 11, tableau 11.1 ([PDF](https://www.ipcc-nggip.iges.or.jp/public/2019rf/pdf/4_Volume4/19R_V4_Ch11_Soils_N2O_CO2.pdf)) |
| PRG à 100 ans du N2O | 265 | GIEC, AR5, groupe I, chap. 8, tableau 8.7 (2013) |
| Couverts non légumineux : nitrate de l'eau de drainage | réduction généralement > 50 % | INRA, Justes et al., *Réduire les fuites de nitrate au moyen de cultures intermédiaires*, synthèse, juin 2012 ([PDF](https://www.inrae.fr/sites/default/files/pdf/7798d22e917e162d38b96a4ace04ae47.pdf)) |
| Couverts légumineux | efficacité environ deux fois plus faible, soit 25 % (estimation déduite) | idem |
| Couverts après maïs grain | réduction < 10 %, comptée comme nulle | idem |
| Bilan GES d'un couvert | environ −1 t CO2e/ha l'année de l'implantation, forte variabilité (estimation) | idem |

### Ce qui a été écarté faute de source fiable

- **Azote restitué par un couvert à la culture suivante.** L'expertise INRA 2012 conclut que cet effet est très variable : positif, nul, voire négatif en interculture courte. Elle ne donne aucune valeur de référence, donc l'indicateur n'est pas chiffré.
- **Arrière-effet sur le maïs, le tournesol et les plantes sarclées, et arrière-effet après luzerne.** Aucune valeur publiée n'a été retenue, donc aucun crédit n'est appliqué.
- **Doses d'azote du chanvre, de la vigne et de la jachère.** Ces cultures ne figurent pas dans l'enquête Agreste 2021, et l'indicateur azote vaut `null`.
  - La lentille, le pois chiche et la luzerne sont aussi absents de l'enquête. Comme ce sont des légumineuses fixatrices, on leur attribue 0 kg N/ha, signalé comme estimation.
- **Émissions indirectes de N2O** (volatilisation et lixiviation, EF4 et EF5). Les valeurs n'ont pas pu être vérifiées dans le document primaire du GIEC. Elles sont exclues, et l'estimation des émissions évitées est donc prudente.
- **EF1 désagrégé selon le climat** (0,016 en climat humide, 0,005 en climat sec). Il n'est pas utilisé, faute d'un classement climatique fiable de la parcelle.
- **Grilles du COMIFER.** La méthode du bilan COMIFER est le cadre de référence, mais aucune valeur chiffrée du COMIFER n'a pu être consultée. Les arrière-effets viennent donc de Terres Inovia.
