# Le moteur : classement et chiffrage

Ce document explique **comment** TERRA classe les associations et calcule le gain affiché.
Les **valeurs** (prix, rendements, charges, facteurs régionaux) et leurs **sources** sont dans
[sources-moteur.md](sources-moteur.md). Ici, chaque règle renvoie au code par `fichier:ligne`.

> Les numéros de ligne correspondent à la branche `main` au 6 décembre 2026. Après une modification du
> moteur, mettre à jour les renvois de la section concernée.

## Vue d'ensemble

| Étape | Fonction | Fichier |
|---|---|---|
| 1. Note de chaque plante (0 à 100) | `scorePlant` | `Recommendation/suitability.ts:165` |
| 2. Bilan d'eau par plante | `computeWaterBalance` | `Recommendation/waterBalance.ts:181` |
| 3. Note et classement des associations | `recommendCrops` | `Recommendation/matcher.ts:113` |
| 4. Rendements et marge brute du mélange | `estimateAssociationEconomics` | `Recommendation/economics.ts:428` |
| 5. Marge de la culture principale seule | `estimatePureCropEconomics` | `Recommendation/economics.ts:385` |
| 6. Gain affiché, azote et CO₂ évités | `economie` | `src/lib/decision.ts:177` |
| 7. Année sèche et très sèche | `resilience` | `src/lib/decision.ts:376` |
| 8. Verdict | `decision` | `src/lib/decision.ts:423` |

Le catalogue compte 64 plantes (`Recommendation/data/plants.json`) et 28 associations
(`Recommendation/data/associations.json`). L'interface appelle toujours `recommendCrops(profil)` avec
l'objectif par défaut `rendement` et sans option (`src/App.tsx:636`).

## 1. Note d'une plante sur la parcelle

`scorePlant` (`Recommendation/suitability.ts:165-395`) suit la logique FAO EcoCrop du facteur limitant :
un bon sol ne compense pas un mauvais climat.

**Courbe trapèze EcoCrop** (`suitability.ts:10-20`) : 100 entre l'optimum bas et l'optimum haut, 0 hors
des bornes absolues, linéaire entre les deux. Une valeur absente vaut 70.

**Sol** : note = minimum des facteurs (`suitability.ts:221`), 80 s'il n'y en a aucun.

| Facteur | Règle | Ligne |
|---|---|---|
| pH | trapèze EcoCrop | `suitability.ts:175-179` |
| Texture | 100 si texture préférée, sinon 70 | `suitability.ts:181-186` |
| Drainage | 100 si accepté ; sur sol hydromorphe 20, 35 ou 60 selon la sensibilité ; sinon 70 | `suitability.ts:188-211` |
| Cailloux | 75 si plus de 25 % et enracinement profond | `suitability.ts:213-219` |

**Climat** : note = minimum des facteurs (`suitability.ts:324`), 80 s'il n'y en a aucun.

| Facteur | Règle | Ligne |
|---|---|---|
| Température de saison | trapèze EcoCrop sur les mois actifs | `suitability.ts:225-234` |
| Pluie annuelle hors bornes absolues | 20 (garde-fou, sans double compte) | `suitability.ts:240-248` |
| Eau (bilan mensuel) | rétention de rendement FAO-33, si non irrigué | `suitability.ts:250-257` |
| Repli sans série mensuelle | trapèze sur la pluie annuelle et déficit estival | `suitability.ts:258-288` |
| Gel d'hiver | 20 si culture d'hiver sensible et plus de 35 jours de gel | `suitability.ts:296-298` |
| Saison courte ou fraîche | 25 ou 45 pour une espèce gélive | `suitability.ts:299-308` |
| Gelée tardive au semis | 65 | `suitability.ts:309-316` |
| Échaudage | 78 si plus de 18 jours au-dessus de 32 °C (céréale d'hiver) | `suitability.ts:318-322` |

**Relief** : facteur 0,78 si la pente dépasse 8 % et que la plante ne couvre pas le sol
(`suitability.ts:327-338`).

**Rotation** (`suitability.ts:341-374`), d'après l'historique RPG :

| Cas | Facteur |
|---|---|
| Même famille que le précédent, famille sensible (`SENSITIVE_RETURN_FAMILIES`, `suitability.ts:104-114` : légumineuses, crucifères, solanacées, astéracées, lin, amarantacées, apiacées, alliacées, cucurbitacées) | 0,55 |
| Même famille que le précédent, autre famille (céréale après céréale) | 0,85 |
| Même famille sensible dans les deux années d'avant | 0,75 |
| Légumineuse après céréale, ou céréale après légumineuse | 1,05 |

**Note finale** (`suitability.ts:376-377`) :

```
note = min(sol, climat) × relief × rotation, bornée entre 0 et 100
```

## 2. Bilan d'eau (FAO-56 et FAO-33)

`computeWaterBalance` (`Recommendation/waterBalance.ts:181-228`), mois par mois sur le cycle de la plante :

- besoin de la culture : `ETc = Kc × ET0` (`waterBalance.ts:197-198`) ;
- pluie efficace (méthode USDA) : `P × (125 − 0,2 P) / 125` jusqu'à 250 mm, `125 + 0,1 P` au-delà
  (`waterBalance.ts:118-121`) ;
- réserve du sol utilisable : `0,5 × RU × profondeur racinaire` (0,45 m, 0,85 m ou 1,15 m), RU par défaut
  150 mm/m (`waterBalance.ts:210-214`) ;
- besoin d'irrigation : déficit total moins cette réserve (`waterBalance.ts:215`) ;
- rétention de rendement : `Ya/Ym = 1 − Ky × (besoin d'irrigation / ETc)` (`waterBalance.ts:217-219`).

## 3. Note et classement des associations

`recommendCrops` (`Recommendation/matcher.ts:113-272`) :

1. **Exclusion** des associations dont deux espèces sont incompatibles (`matcher.ts:141-148`). Une
   incompatibilité de famille ne joue qu'entre familles différentes (`matcher.ts:46-55`).
2. **Aptitude du groupe** : `0,65 × moyenne des notes + 0,35 × note la plus faible` (`matcher.ts:154`).
3. **Synergies** (`matcher.ts:57-87`) : complémentarité des racines et des ports, apport d'azote,
   protection contre les ravageurs, résistance à la sécheresse.
4. **Note du LER** : `(LER moyen − 1,05) / 0,35 × 100`, bornée entre 0 et 100 (`matcher.ts:94`). Le LER
   moyen est le milieu de la fourchette du catalogue (`matcher.ts:156`).
5. **Synergie pondérée** selon l'objectif (`matcher.ts:95-105`). Pour `rendement` :
   `0,30 complémentarité + 0,25 azote + 0,15 protection + 0,30 LER`.
6. **Note brute** : `0,74 × aptitude + 0,26 × synergie pondérée` (`matcher.ts:162`). Le LER n'est compté
   qu'une fois.
7. **Ajustements** (`matcher.ts:172-196`) :
   - maraîchage sur 2 ha ou plus (hors objectif maraîchage) : −35 ;
   - maraîchage sur moins de 0,35 ha : +6 ;
   - couvert d'interculture en objectif `rendement` : −25 ;
   - couvert ou fourrage pur en objectif `rendement` sur grande parcelle plate et saine : −5 ;
   - couvert ou fourrage pur sur pente de 8 % ou plus, ou sol hydromorphe : +4 ;
   - objectif sécheresse, sans irrigation, déficit estival > 200 mm, espèce d'été gourmande en eau : −18.
8. **Filières de niche** (chanvre + trèfle blanc, cameline + lentille) : écartées sauf option
   `includeNiche` (`matcher.ts:19`, `matcher.ts:198-200`). L'interface ne passe pas cette option.
9. **Plafond** : si une espèce a 42 ou moins, la note ne dépasse pas `note de cette espèce + 8`
   (`matcher.ts:207-210`).
10. **Tri** par note arrondie, puis note brute, puis aptitude moyenne, puis identifiant
    (`matcher.ts:251-256`). Le résultat garde les 9 premières associations et les 8 meilleures plantes
    (`matcher.ts:269-270`).

## 4. Rendements du mélange

`estimateAssociationEconomics` (`Recommendation/economics.ts:428-584`).

**Rendement de chaque espèce seule sur la parcelle** (`rendementPur`, `economics.ts:339-365`) :

```
rendement seul = rendement national × facteur régional × facteur eau × facteur sol et relief
```

- rendement national et prix : tables `CROP_ECONOMICS` (`economics.ts:34-80`) et `LEGUMES`
  (`economics.ts:137-147`), repli par catégorie (`economics.ts:89-113`) ;
- facteur régional : zone Agreste déduite de la latitude, de la longitude et de l'altitude
  (`economics.ts:241-269`), choisi par espèce (`economics.ts:280-288`) ;
- facteur eau : `min(1, rétention / 80 %)`, rétention bornée entre 40 et 100, 100 si irrigué
  (`economics.ts:294`, `economics.ts:348-353`) ;
- facteur sol et relief : `0,55 + 0,5 × (0,6 sol + 0,4 relief) / 100`, borné entre 0,60 et 1,05
  (`economics.ts:357-360`).

**Part de chaque espèce dans le mélange** (`partsSemees`, `economics.ts:197-218`) : fraction de la dose
pure semée (lentille 1 et tuteur 0,2 ; légume 0,5 et plante de service 0,15 ; colza 1 avec compagnes
gélives ; compagne gélive ou couvert 0,25, ou 0,5 en prairie ; céréale ou oléagineux 0,6 ; légumineuse
0,45 ; sinon 0,5).

**Espèces récoltées** (`economics.ts:447-450`) : ni couvert d'interculture, ni compagne gélive, ni plante
sans récolte.

**LER ramené à la récolte** (`economics.ts:452-456`) :

```
LER récolté = 1 + (LER moyen − 1) × (parts des espèces récoltées / parts totales)
rendement dans le mélange = rendement seul × (part de l'espèce / parts récoltées) × LER récolté
```

Cas de la lentille tuteurée : la lentille garde 0,66 de son rendement seul, le tuteur reçoit
`LER moyen − 0,66` (`economics.ts:413`, `economics.ts:466-472`).

## 5. Marge brute

Marge brute au sens des chambres d'agriculture : produit moins charges opérationnelles. La mécanisation
de base n'y entre pas (`economics.ts:425-426`).

| Poste | Règle | Ligne |
|---|---|---|
| Produit | somme des `rendement (t) × prix` par espèce | `economics.ts:474`, `492` |
| Semences | dose de chaque espèce × coût pleine dose (au prorata de la surface en maraîchage) | `economics.ts:521-528` |
| Engrais | poste de l'espèce principale × (1 − économie d'azote) | `economics.ts:532-538` |
| Phytos | poste de l'espèce principale × (1 − économie de phytos) | `economics.ts:535-539` |
| Économie d'azote | seulement avec une légumineuse associée ; colza : `min(0,31 ; 38 € / poste)` ; sinon au plus 31 % | `economics.ts:506-511` |
| Économie de phytos | seulement avec au moins deux familles ; colza 10 % ; sinon au plus 50 % | `economics.ts:514-519` |
| Triage | 20 €/t, ou 40 €/t au trieur alvéolaire, si deux grains au moins sont récoltés | `economics.ts:417-419`, `542-547` |
| Passage de semis en plus | 50 €/ha si semis en deux passages | `economics.ts:416`, `550-551` |

```
marge brute du mélange = produit − (semences + engrais + phytos + triage + passage de semis)
```

(`economics.ts:553-555`)

**Culture seule de comparaison** (`estimatePureCropEconomics`, `economics.ts:385-410`) : l'espèce
principale (la lentille si elle est tuteurée, sinon la première espèce, `economics.ts:188-191`), avec le
même rendement seul et le même prix, semences, engrais et phytos à pleine dose, sans triage.

## 6. Gain affiché

`economie` (`src/lib/decision.ts:177-302`) produit le gain affiché dans la fiche, la synthèse, le parcours,
le PDF et le dossier de l'assistant.

**Avec le profil de la parcelle** (cas normal, `decision.ts:214-260`) :

```
gain (€/ha) = marge brute du mélange − marge brute de la culture principale seule
```

(`decision.ts:240-249`). Si la culture seule ne peut pas être chiffrée, la base est le repère
`HYPOTHESES_DEFAUT.profitHa` (`decision.ts:34`, `decision.ts:241`).

**Cas particuliers** :

- association maraîchère sans référence pour un légume, ou sans profil : rien n'est chiffré
  (`nonChiffre`, `decision.ts:190-192`, règle `estChiffrable` dans `economics.ts:153-161`) ;
- couvert d'interculture : le gain est le coût des semences, en négatif (`decision.ts:216-235`) ;
- sans profil : ordre de grandeur à partir du LER, des économies d'intrants et d'un surcoût forfaitaire
  (`decision.ts:262-301`, constantes `decision.ts:48` et `decision.ts:59`) ;
- tout montant non fini est remplacé par une économie nulle (`decision.ts:164-169`).

**Azote et CO₂ évités** :

- dose d'azote de la culture seule : table Agreste par culture, sinon au prorata du poste engrais, 0 pour
  une légumineuse (`decision.ts:53`, `decision.ts:129-135`) ;
- azote évité : taux d'économie ramené à la part azote du poste (`PART_AZOTE_ENGRAIS`), ou forfait colza
  (`decision.ts:55-57`, `decision.ts:138-144`) ;
- CO₂e évité : azote évité × `CO2E_PAR_KG_N` (`decision.ts:43`, `decision.ts:256`).

**Échelle de l'exploitation** : `exploitation` multiplie le gain, l'azote et le CO₂ par la surface passée
en culture mixte, et ajoute les aides couplées (`decision.ts:547-570`).

## 7. Année sèche

`resilience` (`src/lib/decision.ts:376-409`) relance le bilan d'eau avec un climat modifié
(`ANNEES`, `decision.ts:327-331`) : année sèche (pluie × 0,7, ET0 × 1,1) et très sèche (pluie × 0,5,
ET0 × 1,2). Chaque espèce est rapportée à son rendement en année normale. Dans le mélange, les espèces
qui tiennent le mieux prennent la place des autres (moyenne pondérée par le maintien), multipliée par le
LER moyen (`decision.ts:397-405`).

## 8. Verdict

`decision` (`src/lib/decision.ts:498-505`) :

| Cas | Semez (`recommande`) | Essayez sur une bande (`tester`) | Plutôt pas ici (`deconseille`) |
|---|---|---|---|
| Couvert d'interculture | note ≥ 65 | note ≥ 50 | sinon |
| Association non chiffrée | jamais | note ≥ 50 | sinon |
| Autre association | note ≥ 65, gain ≥ 0 et mélange au moins égal à la culture seule en année très sèche | note ≥ 50 | sinon |

## Autres modules du moteur

| Module | Rôle | Fichier |
|---|---|---|
| Itinéraire technique | doses, stratégie de semis, tri | `Recommendation/itinerary.ts:51` |
| Rotation sur plusieurs années | plan de rotation | `Recommendation/rotation.ts:53` |
| Climat 2040 et 2050 | deltas TRACC (+2 °C et +2,7 °C) appliqués au profil, puis nouveau classement | `Recommendation/climateProjection.ts:51`, `211` |
| Aides PAC | écorégime, aides couplées, code telepac (campagne 2026) | `src/lib/aides.ts:14`, `99` |

## Tests

- `Recommendation/recommendation.test.ts` : notes EcoCrop, champs vides, classement, incompatibilités.
- `src/lib/decision.test.ts` : gain, verdict, cas particuliers.
- `src/lib/aides.test.ts`, `src/lib/decisionPdf.test.ts`, `ReportPdf/reportPdf.test.ts`.

Lancer : `bun --bun vitest run`.

## Limites

Voir la section « Limites connues » de [sources-moteur.md](sources-moteur.md#limites-connues).
