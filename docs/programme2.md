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
