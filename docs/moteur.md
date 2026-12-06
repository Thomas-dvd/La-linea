# Le moteur : classement et chiffrage

Ce document explique **comment** TERRA classe les associations et calcule le gain affiché.
Les **valeurs** (prix, rendements, charges, facteurs régionaux) et leurs **sources** sont dans
[sources-moteur.md](sources-moteur.md). Ici, chaque règle renvoie au code par le nom de la fonction ou de la constante qui l'applique.

> Le moteur est découpé en fonctions nommées : les renvois citent ces noms plutôt que des numéros de
> ligne. Après un renommage, mettre à jour la section concernée.

## Vue d'ensemble

| Étape | Fonction | Fichier |
|---|---|---|
| 1. Note de chaque plante (0 à 100) | `scorePlant` | `Recommendation/suitability.ts` |
| 2. Bilan d'eau par plante | `computeWaterBalance` | `Recommendation/waterBalance.ts` |
| 3. Note et classement des associations | `recommendCrops` | `Recommendation/matcher.ts` |
| 4. Rendements et marge brute du mélange | `estimateAssociationEconomics` | `Recommendation/economics.ts` |
| 5. Marge de la culture principale seule | `estimatePureCropEconomics` | `Recommendation/economics.ts` |
| 6. Gain affiché, azote et CO₂ évités | `economie` | `src/lib/decision.ts` |
| 7. Année sèche et très sèche | `resilience` | `src/lib/decision.ts` |
| 8. Verdict | `decision` | `src/lib/decision.ts` |

Le catalogue compte 64 plantes (`Recommendation/data/plants.json`) et 28 associations
(`Recommendation/data/associations.json`). L'interface appelle toujours `recommendCrops(profil)` avec
l'objectif par défaut `rendement` et sans option (`src/App.tsx`, dès que le profil est prêt, et
`src/hooks/useExportPdf.ts` pour le rapport).

## 1. Note d'une plante sur la parcelle

`scorePlant` (`Recommendation/suitability.ts`) suit la logique FAO EcoCrop du facteur limitant :
un bon sol ne compense pas un mauvais climat.

**Courbe trapèze EcoCrop** (`ecocropTrapScore`) : 100 entre l'optimum bas et l'optimum haut, 0 hors
des bornes absolues, linéaire entre les deux. Une valeur absente vaut 70.

**Sol** (`soilFactors`) : note = minimum des facteurs (`limitingScore`), 80 s'il n'y en a aucun.

| Facteur | Règle | Code |
|---|---|---|
| pH | trapèze EcoCrop | `soilFactors` |
| Texture | 100 si texture préférée, sinon 70 | `soilFactors` |
| Drainage | 100 si accepté ; sur sol hydromorphe 20, 35 ou 60 selon la sensibilité ; sinon 70 | `drainageFactor` |
| Cailloux | 75 si plus de 25 % et enracinement profond | `soilFactors` |

**Climat** (`climateFactors`) : note = minimum des facteurs (`limitingScore`), 80 s'il n'y en a aucun.

| Facteur | Règle | Code |
|---|---|---|
| Température de saison | trapèze EcoCrop sur les mois actifs | `climateFactors`, `growingSeasonMeanTemp` |
| Pluie annuelle hors bornes absolues | 20 (garde-fou, sans double compte) | `annualRainFactors` |
| Eau (bilan mensuel) | rétention de rendement FAO-33, si non irrigué | `waterBalanceFactors` |
| Repli sans série mensuelle | trapèze sur la pluie annuelle et déficit estival | `annualRainFactors`, `summerDeficitFactor` |
| Gel d'hiver | 20 si culture d'hiver sensible et plus de 35 jours de gel | `frostFactor` |
| Saison courte ou fraîche | 25 ou 45 pour une espèce gélive | `frostFactor` |
| Gelée tardive au semis | 65 | `frostFactor` |
| Échaudage | 78 si plus de 18 jours au-dessus de 32 °C (céréale d'hiver) | `heatFactor` |

**Relief** : facteur 0,78 si la pente dépasse 8 % et que la plante ne couvre pas le sol
(`reliefFactorFor`).

**Rotation** (`rotationAssessment`), d'après l'historique RPG :

| Cas | Facteur |
|---|---|
| Même famille que le précédent, famille sensible (`SENSITIVE_RETURN_FAMILIES` : légumineuses, crucifères, solanacées, astéracées, lin, amarantacées, apiacées, alliacées, cucurbitacées) | 0,55 |
| Même famille que le précédent, autre famille (céréale après céréale) | 0,85 |
| Même famille sensible dans les deux années d'avant | 0,75 |
| Légumineuse après céréale, ou céréale après légumineuse | 1,05 |

**Note finale** (`scorePlant`) :

```
note = min(sol, climat) × relief × rotation, bornée entre 0 et 100
```

## 2. Bilan d'eau (FAO-56 et FAO-33)

`computeWaterBalance` (`Recommendation/waterBalance.ts`), mois par mois sur le cycle de la plante :

- besoin de la culture : `ETc = Kc × ET0` (`kcAt`, `getMonthlyEt0`) ;
- pluie efficace (méthode USDA) : `P × (125 − 0,2 P) / 125` jusqu'à 250 mm, `125 + 0,1 P` au-delà
  (`effectiveRain`) ;
- réserve du sol utilisable : `0,5 × RU × profondeur racinaire` (0,45 m, 0,85 m ou 1,15 m), RU par défaut
  150 mm/m (`ROOT_DEPTH_M`) ;
- besoin d'irrigation : déficit total moins cette réserve (`computeWaterBalance`) ;
- rétention de rendement : `Ya/Ym = 1 − Ky × (besoin d'irrigation / ETc)` (`computeWaterBalance`, `defaultKy`).

## 3. Note et classement des associations

`recommendCrops` (`Recommendation/matcher.ts`) note chaque association avec `scoreAssociation` :

1. **Exclusion** des associations dont deux espèces sont incompatibles (`hasIncompatiblePair`). Une
   incompatibilité de famille ne joue qu'entre familles différentes (`areIncompatible`).
2. **Aptitude du groupe** : `0,65 × moyenne des notes + 0,35 × note la plus faible` (`scoreAssociation`).
3. **Synergies** (`scoreSynergies`) : complémentarité des racines et des ports, apport d'azote,
   protection contre les ravageurs, résistance à la sécheresse.
4. **Note du LER** : `(LER moyen − 1,05) / 0,35 × 100`, bornée entre 0 et 100 (`computeWeightedSynergy`). Le LER
   moyen est le milieu de la fourchette du catalogue (`scoreAssociation`).
5. **Synergie pondérée** selon l'objectif (`computeWeightedSynergy`). Pour `rendement` :
   `0,30 complémentarité + 0,25 azote + 0,15 protection + 0,30 LER`.
6. **Note brute** : `0,74 × aptitude + 0,26 × synergie pondérée` (`scoreAssociation`). Le LER n'est compté
   qu'une fois.
7. **Ajustements** (`applyFieldAdjustments`, `applyTypologyAdjustments`, `applyDroughtPenalty`) :
   - maraîchage sur 2 ha ou plus (hors objectif maraîchage) : −35 ;
   - maraîchage sur moins de 0,35 ha : +6 ;
   - couvert d'interculture en objectif `rendement` : −25 ;
   - couvert ou fourrage pur en objectif `rendement` sur grande parcelle plate et saine : −5 ;
   - couvert ou fourrage pur sur pente de 8 % ou plus, ou sol hydromorphe : +4 ;
   - objectif sécheresse, sans irrigation, déficit estival > 200 mm, espèce d'été gourmande en eau : −18.
8. **Filières de niche** (chanvre + trèfle blanc, cameline + lentille) : écartées sauf option
   `includeNiche` (`NICHE_ASSOCIATION_IDS`, `scoreAssociation`). L'interface ne passe pas cette option.
9. **Plafond** : si une espèce a 42 ou moins, la note ne dépasse pas `note de cette espèce + 8`
   (`scoreAssociation`).
10. **Tri** par note arrondie, puis note brute, puis aptitude moyenne, puis identifiant
    (`compareScoredAssociations`). Le résultat garde les 9 premières associations et les 8 meilleures
    plantes (`recommendCrops`).

## 4. Rendements du mélange

`estimateAssociationEconomics` (`Recommendation/economics.ts`).

**Rendement de chaque espèce seule sur la parcelle** (`rendementPur`) :

```
rendement seul = rendement national × facteur régional × facteur eau × facteur sol et relief
```

- rendement national et prix : tables `CROP_ECONOMICS` et `LEGUMES`, repli par catégorie
  (`fallbackCropRef`) ;
- facteur régional : zone Agreste déduite de la latitude, de la longitude et de l'altitude
  (`zoneAgreste`), choisi par espèce (`facteurEspece`) ;
- facteur eau : `min(1, rétention de la parcelle / rétention du même climat sur un sol de RU 150 mm/m)`,
  1 si irrigué : seul l'écart dû au sol réduit la moyenne Agreste, qui contient déjà le climat de la zone
  (`RU_TYPE_MM_PAR_M`, `rendementPur`) ;
- facteur sol et relief : `0,55 + 0,5 × (0,6 sol + 0,4 relief) / 100`, borné entre 0,60 et 1,05
  (`rendementPur`).

**Part de chaque espèce dans le mélange** (`partsSemees`) : fraction de la dose
pure semée (lentille 1 et tuteur 0,2 ; légume 0,5 et plante de service 0,15 ; colza 1 avec compagnes
gélives ; compagne gélive ou couvert 0,25, ou 0,5 en prairie ; céréale ou oléagineux 0,6 ; légumineuse
0,45 ; sinon 0,5).

**Espèces récoltées** (`harvestShares`) : ni couvert d'interculture, ni compagne gélive, ni plante
sans récolte.

**LER ramené à la récolte** (`harvestShares`, `speciesBreakdownFor`) :

```
LER récolté = 1 + (LER moyen − 1) × (parts des espèces récoltées / parts totales)
rendement dans le mélange = rendement seul × (part de l'espèce / parts récoltées) × LER récolté
```

Cas de la lentille tuteurée : la lentille garde 0,66 de son rendement seul, le tuteur reçoit
`LER moyen − 0,66` (`LENTILLE_ASSOCIEE_RELATIF`, `relatifLentilleTuteuree`).

## 5. Marge brute

Marge brute au sens des chambres d'agriculture : produit moins charges opérationnelles. La mécanisation
de base n'y entre pas (commentaire de `estimateAssociationEconomics`).

| Poste | Règle | Code |
|---|---|---|
| Produit | somme des `rendement (t) × prix` par espèce | `speciesBreakdownFor` |
| Semences | dose de chaque espèce × coût pleine dose (au prorata de la surface en maraîchage) | `inputCosts` |
| Engrais | poste de l'espèce principale × (1 − économie d'azote) | `inputCosts` |
| Phytos | poste de l'espèce principale × (1 − économie de phytos) | `inputCosts` |
| Économie d'azote | seulement avec une légumineuse associée ; colza : `min(0,31 ; 38 € / poste)` ; sinon au plus 31 % | `savingRates` |
| Économie de phytos | seulement avec au moins deux familles ; colza 10 % ; sinon au plus 50 % | `savingRates` |
| Triage | 20 €/t, ou 40 €/t au trieur alvéolaire, si deux grains au moins sont récoltés | `TRIAGE_EUR_T`, `TRIAGE_ALVEOLAIRE_EUR_T`, `sortingCost` |
| Passage de semis en plus | 50 €/ha si semis en deux passages | `PASSAGE_SEMIS_EUR_HA`, `inputCosts` |

```
marge brute du mélange = produit − (semences + engrais + phytos + triage + passage de semis)
```

(`estimateAssociationEconomics`)

**Culture seule de comparaison** (`estimatePureCropEconomics`) : l'espèce
principale (`principalIndex` : le rôle « culture principale » déclaré dans associations.json, sinon
l'espèce semée à la plus forte part de sa dose pure, donc la lentille face à son tuteur et la céréale
face à une légumineuse, à égalité la céréale puis la première espèce), avec le
même rendement seul et le même prix, semences, engrais et phytos à pleine dose, sans triage.

## 6. Gain affiché

`economie` (`src/lib/decision.ts`) produit le gain affiché dans la fiche, la synthèse, le parcours,
le PDF et le dossier de l'assistant.

**Avec le profil de la parcelle** (cas normal, `economieAvecProfil`) :

```
gain (€/ha) = marge brute du mélange − marge brute de la culture principale seule
```

(`economieAvecProfil`). Si la culture seule ne peut pas être chiffrée, la base est le repère
`HYPOTHESES_DEFAUT.profitHa`.

**Cas particuliers** :

- association maraîchère sans référence pour un légume, ou sans profil : rien n'est chiffré
  (`nonChiffre`, `economieBrute`, règle `estChiffrable` dans `economics.ts`) ;
- couvert d'interculture : le gain est le coût des semences, en négatif (`economieAvecProfil`), ou
  le forfait `SURCOUT_COUVERT_HA` sans profil (`economieBrute`) ;
- sans profil : ordre de grandeur à partir du LER, des économies d'intrants et d'un surcoût forfaitaire
  (`economieSansProfil`, `tauxAzoteSansProfil`, `tauxPhytosSansProfil`, constante
  `SURCOUT_SEMENCES_TRI_HA`) ;
- tout montant non fini est remplacé par une économie nulle (`fini`, `finiOu`).

**Azote et CO₂ évités** :

- dose d'azote de la culture seule : table Agreste par culture, sinon au prorata du poste engrais, 0 pour
  une légumineuse (`DOSE_AZOTE_KG_HA`, `doseAzote`) ;
- azote évité : taux d'économie ramené à la part azote du poste (`PART_AZOTE_ENGRAIS`), ou forfait colza
  (`AZOTE_EVITE_COLZA_KG_HA`, `azoteEvite`) ;
- CO₂e évité : azote évité × `CO2E_PAR_KG_N` (`CO2E_PAR_KG_N`).

**Échelle de l'exploitation** : `exploitation` multiplie le gain, l'azote et le CO₂ par la surface passée
en culture mixte, et ajoute les aides couplées (`exploitation`, `aidesCulturesMixtes`).

## 7. Année sèche

`resilience` (`src/lib/decision.ts`) relance le bilan d'eau avec un climat modifié
(`ANNEES`, `profilAnnee`) : année sèche (pluie × 0,7, ET0 × 1,1) et très sèche (pluie × 0,5,
ET0 × 1,2). Chaque espèce est rapportée à son rendement en année normale. Dans le mélange, les espèces
qui tiennent le mieux prennent la place des autres (moyenne pondérée par le maintien), multipliée par le
LER moyen (`resilience`).

## 8. Verdict

`decision` (`src/lib/decision.ts`), règle dans `verdictAssociation` :

| Cas | Semez (`recommande`) | Essayez sur une bande (`tester`) | Plutôt pas ici (`deconseille`) |
|---|---|---|---|
| Couvert d'interculture | note ≥ 65 | note ≥ 50 | sinon |
| Association non chiffrée | jamais | note ≥ 50 | sinon |
| Autre association | note ≥ 65, gain ≥ 0 et mélange au moins égal à la culture seule en année très sèche | note ≥ 50 | sinon |

## Autres modules du moteur

| Module | Rôle | Fichier |
|---|---|---|
| Itinéraire technique | doses, stratégie de semis, tri | `buildTechnicalItinerary` (`Recommendation/itinerary.ts`) |
| Rotation sur plusieurs années | plan de rotation | `buildMultiYearRotation` (`Recommendation/rotation.ts`) |
| Climat 2040 et 2050 | part du réchauffement TRACC restant depuis 2016-2025 (2050 : +0,8 °C France, +0,5 °C Hauts-de-France ; 2040 interpolé) appliquée au profil, puis nouveau classement | `projectParcelClimate`, `compareClimateHorizons` (`Recommendation/climateProjection.ts`) |
| Aides PAC | écorégime, aides couplées, code telepac (campagne 2026) | `computeAides` (`src/lib/aides.ts`) |

## Tests

- `Recommendation/recommendation.test.ts` : notes EcoCrop, champs vides, classement, incompatibilités.
- `src/lib/decision.test.ts` : gain, verdict, cas particuliers.
- `src/lib/aides.test.ts`, `src/lib/decisionPdf.test.ts`, `ReportPdf/reportPdf.test.ts`.

Lancer : `bun --bun vitest run` (283 tests pour tout le dépôt).

## Limites

Voir la section « Limites connues » de [sources-moteur.md](sources-moteur.md#limites-connues).
