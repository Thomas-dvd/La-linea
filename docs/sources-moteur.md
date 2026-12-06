# Sources du moteur de chiffrage

Révision du 2026-12-06. Ce document justifie les valeurs et les règles de `Recommendation/economics.ts`,
`matcher.ts`, `suitability.ts`, `waterBalance.ts` et `src/lib/decision.ts`. Les annexes reprennent les
audits complets, avec chaque source.

> Le fonctionnement du moteur (formules, ordre des calculs, renvois aux fonctions nommées) est décrit
> dans [moteur.md](moteur.md). Les annexes A à E sont des audits : leurs numéros de ligne et certains
> constats renvoient à la version du code auditée, avant les corrections qui ont suivi.

## Règles retenues

- **Rendements** : moyennes nationales 2021-2025 (Agreste SAA, reprise par Eurostat), multipliées par un
  facteur régional (rendement régional / national, 2020-2024), par l'écart de la parcelle à une année type
  du bilan hydrique FAO-33 (rétention / 80 %, plafonné à 1 : la sécheresse moyenne est déjà dans les
  moyennes) et par un facteur sol et relief.
- **Facteurs régionaux** : un facteur par groupe de cultures et par zone (`zoneAgreste`). Céréales à paille
  et cultures d'hiver (blé) : Bassin parisien 1,17 ; Alsace 1,07 ; Grand Ouest 1,00 ; Centre et Grand Est
  0,92 ; Sud-Ouest 0,76 ; Méditerranée 0,55 ; montagne 0,78. Le maïs (Alsace 1,27, Méditerranée 0,69),
  le colza, le blé dur et les cultures d'été ont leur propre série. Légumes et couverts : facteur 1.
- **Maïs** : rendement de référence non irrigué (82 q/ha) ; l'irrigation n'est pas modélisée.
- **Prix** : départ ferme ou organisme stockeur, HT, moyenne indicative 2024-2026.
- **Marge brute** : produit moins charges opérationnelles (semences, engrais, phytos, triage, passage de
  semis supplémentaire à 50 €/ha). La mécanisation de base n'y entre pas (définition des chambres
  d'agriculture).
- **Mélange** : le LER publié inclut les compagnes ; les espèces récoltées n'en gardent que leur part
  semée. Les plantes de service (capucine, œillet d'Inde, bourrache, basilic) ne sont pas vendues. Un
  couvert d'interculture n'est pas récolté. Dans une prairie, toutes les fourragères sont fauchées.
- **Lentille associée** : la lentille est l'espèce principale, semée à pleine dose, et la culture seule de
  comparaison ; la céréale est un tuteur semé à 20 % de sa dose (Viguier et al. 2018, Agron. Sustain. Dev.
  38:39). Rendement relatif de la lentille associée : 0,66 (1,06 t/ha contre 1,61 t/ha seule, résumé de
  la publication). La céréale reçoit le reste du LER du catalogue (1,14 à 1,28, soit environ 0,55). C'est
  cohérent avec la valeur d'environ 0,56 qu'on déduit des résumés, mais le rendement du blé tuteur n'a pas
  été lu dans le texte intégral.
- **Colza associé** : colza à pleine dose, compagnes gélives en plus ; 30 kg N/ha évités (37,5 €/ha au prix
  2025 de l'azote) et 10 % de phytos en moins (Terres Inovia ; fermes DEPHY : différence non significative).
- **Engrais** : aucune économie sans légumineuse ; au plus 38 % d'azote en moins sur céréale associée
  (fermes DEPHY, Yan et al. 2024), appliqué à la part azote du poste (83 %), soit au plus 31,5 % en euros.
- **Phytos** : au plus 45 % en moins sur céréale associée (milieu de la fourchette −40 à −50 % des fermes
  DEPHY, Yan et al. 2024), 10 % pour le colza associé, rien pour un mélange d'une seule famille.
- **Triage** : 20 €/t au nettoyeur-séparateur, 40 €/t au trieur alvéolaire, seulement si deux grains au
  moins sont récoltés.
- **Gain affiché** : marge de l'association moins marge de l'espèce principale cultivée seule sur la même
  parcelle, chiffrée avec les mêmes références.
- **Valeurs sans source trouvée** : laissées telles quelles et marquées « non vérifiée » dans le code.

- **Légumes** : fiches technico-économiques de la chambre d'agriculture de Dordogne (2018, prix demi-gros,
  charges hors main-d'œuvre) pour carotte, courgette, poireau, courge, betterave, laitue et chou. Charges
  au prorata de la surface occupée par chaque légume. Les autres légumes (haricot, tomate…) ne sont pas
  chiffrés : l'application affiche « marge non chiffrée » et ne recommande jamais l'association. Même
  chose pour une association maraîchère sans profil de parcelle.
- **Engrais du blé (250 €/ha)** : 166 kg N/ha (dose minérale moyenne France 2021, Agreste) × 1,25 €/kg N
  (prix 2025) = 207,5 €/ha d'azote, soit 83 % du poste ; le reste (42,5 €/ha) couvre phosphore, potasse
  et soufre. Au prix de l'azote de fin 2026 (1,55 à 1,70 €/kg N), l'azote seul coûterait 257 à 282 €/ha :
  250 €/ha est donc une valeur basse, qui sous-estime un peu l'économie d'engrais des associations.

## Limites connues

- Les références légumes datent de 2018 et ne sont pas actualisées en euros 2026.
- Chaque association porte un champ `ler_source` (statut publié, analogie ou estimation, avec référence et URL). Au 2026-12-06 : 2 publiées, 6 par analogie, 20 estimations dont la fourchette reste à confirmer.
- Le blé dur associé au pois chiche peut encore remonter en Bretagne ou en Alsace : aucun critère
  d'humidité printanière n'est modélisé. La charge d'engrais du blé dur (205 €/ha) n'est pas vérifiée.
- Une seule rétention type (80 %) sert pour toutes les cultures : les cultures de printemps et d'été sont
  légèrement pénalisées.
- Aucun effet de la chaleur ou de l'altitude sur le rendement, en dehors de la zone montagne (au-dessus de
  500 m).
- Le rendement de la vesce en grain (15 q/ha, valeur prudente) n'est pas vérifié.
- Les fourchettes de LER du catalogue n'ont pas été revues une à une.
- Les prix sont des moyennes indicatives : ils ne suivent pas les cours du jour.

## Valeurs actuelles du code et sources (vérifié le 2026-12-06)

Cette section décrit les valeurs **telles qu'elles sont dans le code de la branche** (`algo/fiable`), avec
leur source. « NV » = non vérifié : aucune source trouvée, valeur prudente à revalider. « Lue » = page
réellement ouverte lors de la vérification ; « reprise » = URL relevée dans une annexe d'audit, non rouverte.
R = rendement (q/ha), P = prix (€/t), C = charges semences / engrais / phytos (€/ha).

### Azote et phytos (`Recommendation/economics.ts`)

| Paramètre | Valeur du code | Source (année, URL) | Statut |
|---|---|---|---|
| Dose d'azote du blé tendre (`DOSE_AZOTE_BLE_KG_HA`) | 166 kg N/ha | Agreste, enquête pratiques culturales blé tendre 2020-2021, tableau 2 « dose moyenne azote minéral, toutes situations », France 2021 (171 sans fumure organique ; 141 en Pays de la Loire). Agreste Essentiel Pays de la Loire n° 05, déc. 2024 : https://draaf.pays-de-la-loire.agriculture.gouv.fr/IMG/pdf/essentiel_2024_12_pkgc_ble_tendre.pdf | Lue, conforme |
| Prix de l'azote (`PRIX_AZOTE_EUR_KG`) | 1,25 €/kg N (prix 2025) | Ammonitrate 33,5 départ usine vrac : 435 €/t fin février et 405 €/t fin mars 2025, soit 1,30 et 1,21 €/kg N ; solution azotée (30 % N) 336 et 341 €/t, soit 1,12-1,14 €/kg N. Réussir, 8/4/2025 : https://www.reussir.fr/prix-des-engrais-azotes-2025-une-grande-incertitude-qui-oblige-les-agriculteurs-ajuster-leur | Lue, conforme pour le printemps 2025 (aucune moyenne de campagne publiée trouvée) |
| Repère 2026 (hors calcul) | 1,55-1,70 €/kg N | Ammonitrate 33,5 : 520-555 €/t en août-septembre 2026 ; solution azotée 390-450 €/t ; Agryco estime la solution « autour de 1,80 € » l'unité en octobre 2026. Réussir, 6/11/2026 : https://www.reussir.fr/articles/marche-des-engrais-les-prix-de-lazote-continuent-de-progresser-ceux-du-phosphore-se ; ammonitrate 567,5 €/t franco au 3/12/2026 (Argus), Pleinchamp : https://www.pleinchamp.com/les-cours/intrants/19-ammonitrate-33-5/court-terme | Lue |
| Poste engrais du blé (`ENGRAIS_BLE_EUR_HA`) | 250 €/ha | Azote 207,5 €/ha (166 × 1,25) + phosphore, potasse et soufre 42,5 €/ha. La même enquête Agreste donne en moyenne 18 u P2O5, 10 u K2O et 30 u SO3 par hectare, sans prix | Azote sourcé ; P, K, S : NV |
| Part azote du poste (`PART_AZOTE_POSTE_ENGRAIS`) | 0,83 (207,5 / 250) | Calcul, appliqué à toutes les céréales (hypothèse) | Calcul |
| Baisse d'azote max, céréale + légumineuse (`AZOTE_BAISSE_MAX`) | 38 % | Blé associé : « jusqu'à 38 % » d'azote en moins, fermes DEPHY. Yan, Munier-Jolain, Martin, Carozzi, *Intercropping on French farms: Reducing pesticide and N fertiliser use while maintaining gross margins*, Eur. J. Agron. 152, 127036 (2024), doi:10.1016/j.eja.2023.127036. Résumé : https://agris.fao.org/search/en/records/66e85508cd53c72de2caad4e | Résumé lu, conforme pour le blé ; étendu aux autres céréales (hypothèse) |
| Baisse max du poste engrais en euros | 31,5 % (0,38 × 0,83) | Calcul | Calcul |
| Taux appliqués selon la synergie (`matcher.ts`) | fixatrice + espèce exigeante (score 100) : 38 % d'azote, 31,5 % en euros ; fixatrice seule (75) : 28,5 % et 23,7 % ; sans légumineuse : 0 | Paramètres de calibrage du moteur | Choix de l'équipe |
| Colza associé (`COLZA_ASSOCIE_N_EVITE_KG`) | 30 kg N/ha évités, soit 37,5 €/ha à 1,25 €/kg N | Terres Inovia, essais 2011-2014 (Terre-net, « Le vrai du faux du colza associé ») : https://www.terre-net.fr/colza/amp/article/209718/le-vrai-du-faux-du-colza-associe | Reprise (annexe C) |
| Baisse de phytos max, céréale associée (`PHYTOS_BAISSE_MAX`) | 45 % | Milieu de la fourchette −40 à −50 % du blé et de l'orge associés, fermes DEPHY (Yan et al. 2024, ci-dessus). Même source : −72 % pour le pois associé, différence non significative pour le colza | Résumé lu, conforme |
| Taux de phytos appliqués | 45 % × score de protection / 100 : deux familles (65) 29 % ; trois familles (90) 40,5 % ; avec plante push-pull, jusqu'à 45 % ; colza associé 10 % ; une seule famille 0 | Calibrage ; colza : économie d'herbicide de 15 à 50 €/ha (Terres Inovia, Terre-net ci-dessus) | Choix de l'équipe |
| Réduction d'azote en bas intrants | non modélisée | Bedoussac et Justes, Plant and Soil 330:19-35 (2010) : l'avantage blé dur + pois est le plus net quand l'azote disponible en début de cycle est faible. Pelzer et al., *Pea-wheat intercrops in low-input conditions combine high economic performances and low environmental impacts*, Eur. J. Agron. 40:39-53 (2012) : ≈ 4,5 t/ha quelle que soit la dose d'azote. Aucun des deux ne donne de taux de réduction applicable au conventionnel | Résumés indexés seulement (pages HAL bloquées par un filtre anti-robot) |

### Lignes par culture

| Culture | Valeur du code (R ; P ; C) | Source indiquée dans le code | Statut |
|---|---|---|---|
| Vesce (grain) | 15 ; 155 ; 85 / 20 / 45 | R : aucune statistique Agreste ni référence Arvalis ou Terres Inovia en grain pur ; 15 = bas de la fourchette 15-25 relevée en recette (l'ancien 42 dépassait la féverole, 25,2). P et C : NV | NV |
| Seigle | 40 ; 160 ; 80 / 135 / 75 | R : Agreste SAA 2021-2025 (40,3). P : seigle meunier « incoté » (Réussir, déc. 2025) ; 160 = prix du triticale, référentiel CRIT DRAAF Grand Est 2026 (reprise, annexe A, S3) : https://draaf.grand-est.agriculture.gouv.fr/IMG/pdf/referentiel_des_prix_2026.pdf. C : NV | R sourcé ; P prudent ; C NV |
| Épeautre | 46 ; 185 ; 110 / 110 / 60 | R : NV (compté avec le blé tendre dans la SAA). P : l'ancien 320 était un prix bio (CRIT 2026 : épeautre bio 275-370) ; 185 = prix du blé tendre 2025 (Pleinchamp, reprise, annexe A, S7) : https://www.pleinchamp.com/actualite/ble-2025-il-manque-30-t-pour-couvrir-les-couts-de-production. C : NV | NV, prudent |
| Cameline | 14 ; 600 ; 75 / 65 / 45 | R : Terres Inovia, guide cameline 2021, potentiel indicatif en sec (guide non relu). P : prix contrat Saipol 600 €/t en 2024 et 2025, Réussir, 11/4/2025 (lue) : https://www.reussir.fr/grandes-cultures/cameline-une-interculture-pour-faire-voler-les-avions-de-demain. C : NV | P sourcé ; R à confirmer |
| Betterave sucrière (culture en place seulement, `BETTERAVE_SUCRIERE`) | 800 ; 35 ; 364 / 430 / 432 | R : Agreste 80 t/ha en 2024, 89 t/ha en 2025 provisoire (cité par Terre-net 2025). P : CGB, 30 à 35 €/t attendus en 2025-2026 (La France Agricole 2025). C : estimation France 2024 de l'ARTB avec Pluriagri (données CER, ITB), annexe 5 : https://www.artb-france.com/wp-content/uploads/2026/03/Cot_de_production_betteraves_France_2022_et_prvison_2023_et_2024_-_FINAL.pdf | Charges lues (projection 2024), prix et rendement 2025 non relus |
| Betterave potagère (`LEGUMES`) | 200 ; 1 000 ; 530 / 300 / 530 | Chambre d'agriculture de Dordogne, fiches technico-économiques 2018, prix demi-gros (annexe F) | Sourcé (2018, non actualisé) |

### Aides PAC (`src/lib/aides.ts`)

| Paramètre | Valeur du code | Source | Statut |
|---|---|---|---|
| Écorégime 2026 (montant utilisé) | base 46,34 ; supérieur 63,39 ; bio 110 €/ha ; bonus haies 20 €/ha | Arrêté du 20 novembre 2026 (JO du 27 novembre 2026), qui modifie l'arrêté du 16 septembre 2026 (45,46 ; 62,05) : https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000055150450 | Lue, conforme |
| Écorégime 2025 (comparaison) | 46,34 ; 63,39 ; 93,39 €/ha | Arrêté du 25 novembre 2025 (JO du 28 novembre 2025), cité dans le code | URL non relevée |
| Écorégime 2024 (comparaison) | 48,35 ; 66,17 ; 96,17 €/ha | Réussir, « Aides PAC 2025 : quels sont les montants réévalués », novembre 2025, cité dans le code | URL non relevée |
| Points de l'écorégime | 4 points pour le niveau de base, 5 pour le supérieur ; légumineuses ≥ 5 % des TA ou > 5 ha : 2 points, ≥ 10 % : 3 points | Instruction technique DGPE/SDPAC/2026-438 du 27/07/2026, p. 7-8, citée dans le code | URL non relevée |
| Aide couplée aux légumineuses à graines | 138,04 €/ha (campagne 2025) | Arrêté du 5 juin 2026 (JO du 12 juin 2026), article 1 : https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054237685 | Lue, conforme |
| Aide couplée aux légumineuses fourragères | plaine 141,01 ; montagne 154 €/ha (campagne 2025) | Même arrêté, article 1 | Lue, conforme |

### Rotation (`Recommendation/rotation.ts`, `suitability.ts`)

| Paramètre | Valeur du code | Source indiquée dans le code | Statut |
|---|---|---|---|
| Délai de retour de la féverole | 6 ans | Terres Inovia, guide de culture féverole (2019, 2025) | URL non relevée |
| Délai de retour du pois | 5 ans | Terres Inovia (relayé par Terre-net) : retour tous les 5 à 6 ans, Aphanomyces euteiches | URL non relevée |
| Délai de retour du colza | 3 ans | Terres Inovia : au plus une année sur trois | URL non relevée |
| Écart entre légumineuses à graines | 5 ans | Terres Inovia : 5 à 6 ans | URL non relevée |
| BCAE 7 | deux cultures principales différentes sur quatre ans, contrôlé à la parcelle | Fiche technique conditionnalité 2025 BCAE 7, telepac : https://isis.telepac.agriculture.gouv.fr/telepac/pdf/conditionnalite/2025/technique/Conditionnalite-2025_fiche-technique_BCAE7_rotation.pdf | URL du code, non rouverte |
| Pénalités de classement (points sur 100) | même espèce que le précédent 15 ; retour trop tôt 20 ; légumineuse à graines trop tôt 10 ; paille après maïs 10 ; pression des pailles 5 ; plafond 35 | Paramètres de calibrage, pas des données agronomiques | Choix de l'équipe |
| Facteur de rotation (`suitability.ts`) | même famille que le précédent : × 0,55 (famille sensible) ou × 0,85 (autre, dont céréale après céréale) ; famille sensible deux ou trois ans avant : × 0,75 ; précédent favorable : × 1,05 | Terres Inovia, Arvalis, ITB, CTIFL (familles sensibles) ; perte « de l'ordre de 10 % » en céréale après céréale (Arvalis) | Ordres de grandeur, URL non relevées |

### Sécheresse (`Recommendation/waterBalance.ts`, `economics.ts`, `src/lib/decision.ts`)

| Paramètre | Valeur du code | Source | Statut |
|---|---|---|---|
| Bilan hydrique | pas journalier, FAO-56 (Allen et al. 1998, chap. 8, éq. 84-86) ; Kc du tableau 12 ; enracinement 0,45 / 0,85 / 1,15 m (tableau 22) ; p = 0,5 | FAO-56 | Référence standard |
| Réponse du rendement | 1 − Ya/Ym = Ky × (1 − ETa/ETm) ; Ky du tableau 24 de FAO-33 (blé d'hiver 1,0 ; maïs 1,25 ; sorgho 0,9 ; tournesol 0,95 ; soja 0,85 ; pois 1,15 ; betterave 1,0…), analogies pour les espèces absentes | FAO-33 (Doorenbos et Kassam 1979) | Référence standard |
| Pluie efficace | méthode USDA Soil Conservation Service (FAO CROPWAT) | FAO CROPWAT | Référence standard |
| Sol de référence du facteur eau (`RU_TYPE_MM_PAR_M`) | 150 mm/m ; facteur eau = min(1, rétention de la parcelle / rétention du même climat avec cette RU) ; 1 si irrigué | Choix de modélisation : la moyenne Agreste contient déjà le climat de la zone, seul l'écart dû au sol est appliqué. 150 mm/m est la valeur par défaut du bilan hydrique | Choix de l'équipe |
| Culture d'été non conseillée en sec | rétention < 75 %, score plafonné à 45 | Seuil de l'équipe, pas de norme publiée | Choix de l'équipe |
| Simulateur d'année | sèche : −30 % de pluie, +10 % d'ETP ; très sèche : −50 % de pluie, +20 % d'ETP (« type 2022 ») | Scénarios de l'équipe ; « type 2022 » n'est pas rapproché des données Météo-France | NV |

### Sol (`Recommendation/suitability.ts`, `economics.ts`)

| Paramètre | Valeur du code | Source | Statut |
|---|---|---|---|
| pH | courbe trapézoïdale EcoCrop (100 entre les optimums, 0 hors des bornes absolues) | FAO EcoCrop | Référence standard |
| Texture | 100 si texture préférée, sinon 70 | Calibrage | Choix de l'équipe |
| Drainage | 70 hors hydromorphie si non accepté ; plus sévère en sol hydromorphe pour les xérophytes et les racines pivotantes | Calibrage | Choix de l'équipe |
| Pierrosité | plus de 25 % d'éléments grossiers et enracinement profond : 75 | Calibrage | Choix de l'équipe |
| Facteur sol et relief sur le rendement | 0,55 + 0,5 × (0,6 × score sol + 0,4 × score relief) / 100, borné entre 0,60 et 1,05 | Calibrage | Choix de l'équipe |

### Écarts restants

- **Prix de l'azote** : 1,25 €/kg N correspond aux cotations du printemps 2025 ; aucune moyenne de campagne 2025
  n'a été trouvée. Les cotations de fin 2026 sont 25 à 35 % plus hautes (1,55-1,70 €/kg N, jusqu'à 1,80 pour
  la solution azotée selon Agryco). Le choix 2025 reste cohérent avec les prix de vente 2025 (blé 185 €/t).
- **Poste engrais du blé** : 250 €/ha n'a pas de source globale ; seul l'azote (dose et prix) est sourcé. Le
  reste (42,5 €/ha de P, K, S) n'est chiffré par aucune source.
- **38 % étendu à toutes les céréales** : le résumé de Yan et al. 2024 ne chiffre que le blé. La part azote de
  83 % est aussi appliquée à toutes les céréales, faute de dose Agreste par culture (le blé dur atteint
  223 kg N/ha en Centre-Val de Loire, annexe C).
- **Pois associé** : la baisse de phytos publiée (−72 %) dépasse le plafond de 45 % appliqué ; le moteur est prudent.
- **Cameline** : le code retient 14 q/ha (guide Terres Inovia 2021, non relu) ; l'article Réussir de 2025 cite
  6 q/ha en interculture d'été et 5 à 20 q/ha en interculture d'hiver.
- **Betterave sucrière** : charges wallonnes 2024 non confirmées sur la fiche ; aucune référence ITB française.
- **Vesce, épeautre, seigle (prix et charges)** : NV, valeurs prudentes.
- **Simulateur « type 2022 »** : −50 % de pluie et +20 % d'ETP ne sont pas rapprochés des données de 2022.
- Les annexes A à F gardent les valeurs du code au moment de chaque audit (par exemple 82 % d'azote ou 50 % de
  phytos) : cette section fait foi.


## Annexe A : prix de vente

### 1 : Prix de vente producteur (audit de `CROP_ECONOMICS`)

Date : 2026-12-06. Périmètre : **prix de vente uniquement** (pas les rendements ni les charges). Dépôt non modifié.

Fichier audité : `La-linea/Recommendation/economics.ts`
- table `CROP_ECONOMICS` lignes 28-57 ;
- valeurs de repli `fallbackCropRef` lignes 60-80 (céréale 205, légumineuse 300, oléagineux 450, couvert 110, fourrage 140, **défaut maraîchage/aromatique 380 €/t**, l. 79).

## Conventions et précautions

- **Prix proposé** = prix **départ ferme / organisme stockeur, HT, €/t**, moyenne indicative 2024-2026. Pour passer d'un « rendu port » (Rouen, Saint-Nazaire, Bordeaux, Port-La-Nouvelle) à un départ ferme, retirer environ 15 à 30 €/t (transport et marge de l'OS). C'est un ordre de grandeur usuel, **pas une valeur sourcée**.
- **Je n'ai trouvé aucune série officielle de moyennes de campagne** (FranceAgriMer, Agreste) lisible en ligne. Les moyennes 2024-2026 sont donc reconstituées à partir de cotations ponctuelles (Réussir / La Dépêche, Pleinchamp) et des **référentiels de prix CRIT Grand Est 2025 et 2026** de la DRAAF. Ces référentiels sont des prix producteurs calculés en « moyennes olympiques », pensés pour les études économiques.
- **Légumes** : les cotations RNM sont des prix **à l'expédition** (départ station, produit trié et emballé). Elles incluent la marge de l'expéditeur et sont donc **supérieures au prix producteur**.
- **Fourrages** : le code exprime les rendements en q MS/ha (commentaire l. 10). Le prix doit donc être en **€/t MS**. 1 t de foin brut à 85 % de MS correspond à 0,85 t MS.
- Espèces marquées `harvestedForGrain: false` (trèfles blanc et incarnat, phacélie, moutarde) : leur prix **n'entre pas dans le produit brut**. Corriger leur prix n'a donc aucun impact.

### Sources principales (abrégées S1…S12 dans le tableau)
- **S1** Réussir / La Dépêche, *Marché des céréales et du sucre du 28 oct. au 4 nov. 2026* : https://www.reussir.fr/articles/marche-des-cereales-et-du-sucre-du-28-octobre-au-4-novembre-2026-les-primes-toujours-en
- **S2** Réussir / La Dépêche, *Marché des oléagineux et coproduits du 28 oct. au 4 nov. 2026* : https://www.reussir.fr/articles/marche-des-oleagineux-et-coproduits-du-28-octobre-au-4-novembre-2026-les-prix-du-colza-ont
- **S3** DRAAF Grand Est, *Référentiel des prix 2026* (CRIT) : https://draaf.grand-est.agriculture.gouv.fr/IMG/pdf/referentiel_des_prix_2026.pdf
- **S4** DRAAF Grand Est, *Référentiel des prix CRIT 2025* (16/04/2025) : https://draaf.grand-est.agriculture.gouv.fr/IMG/pdf/crit_16_avril_2025___annexe_2___referentiel_des_prix_crit_2025.pdf
- **S5** La France Agricole (09/09/2026), observatoire des prix producteurs des légumineuses à graines Terres Inovia / Terres Univia, campagne 2023-24 : https://www.lafranceagricole.fr/conjoncture-cultures/article/903223/les-prix-des-legumineuses-a-graines-ont-recule-sur-2023-2024
- **S6** Réussir, prix maïs 2025 (AGPM : 165 €/t) : https://www.reussir.fr/mais-grain-un-prix-2025-bien-inferieur-aux-charges-de-production-des-maisiculteurs-francais
- **S7** Pleinchamp, *Blé 2025 : il manque 30 €/t…* (prix départ ferme 2025 ≈ 185 €/t) : https://www.pleinchamp.com/actualite/ble-2025-il-manque-30-t-pour-couvrir-les-couts-de-production
- **S8** Agreste DRAAF Pays de la Loire, conjoncture F&L août 2025 (RNM) : https://draaf.pays-de-la-loire.agriculture.gouv.fr/IMG/pdf/conjoncture_2025_09_fl_08-2025.pdf
- **S9** Agreste DRAAF Pays de la Loire, conjoncture F&L janvier 2026 (RNM) : https://draaf.pays-de-la-loire.agriculture.gouv.fr/IMG/pdf/conjoncture_2026_02_fl_01-2026_v02.pdf
- **S10** RNM Sud-Est (DRAAF PACA), note de janvier 2026 : https://draaf.paca.agriculture.gouv.fr/IMG/pdf/2026-01_janvier_rnm_sud-est_note_de_conjoncture_mensuelle.pdf
- **S11** Chambre d'agriculture Pays de la Loire, *Vendre ou acheter de l'herbe sur pied ou récoltée* (2024) : https://rd-pays-de-la-loire.chambres-agriculture.fr/fileadmin/user_upload/National/FAL_commun/publications/Pays_de_la_Loire/2024/2024_Vendre_ou_acheter_de_l_herbe_sur_pied_ou_recoltee.pdf
- **S12** Agreste DRAAF Normandie, conjoncture mars 2026 (blé 20 €/q en février, 21 €/q en mars 2026) : https://draaf.normandie.agriculture.gouv.fr/IMG/pdf/mars-2026.pdf

## Tableau

| id | valeur actuelle (fichier:ligne) | proposé | fourchette | unité | source + date | confiance |
|---|---|---|---|---|---|---|
| ble_tendre | 215 (economics.ts:28) | **185** | 160-220 ; cotation actuelle ≈ 200-205 départ (rendu Rouen 224-225,5 début nov. 2026) | €/t | S1 (4/11/2026) ; S7 (départ 2025 ≈ 185) ; S3 (2026 : 180, plage 160-220) ; S12 (mars 2026 : 210 €/t) ; rendu Rouen janv. 2025 : 227 (Réussir, Haropa) | haute |
| ble_dur | 295 (:29) | **265** | 250-310 | €/t | Réussir : rendu Port-La-Nouvelle 280-285 (juil. 2025), 252 (oct. 2025), 300 (6/11/2026) ; https://www.reussir.fr/ladepeche/marche-des-cereales-et-du-sucre-du-22-au-29-octobre-2025 | moyenne |
| orge | 195 (:30) | **170** (fourragère) ; 200 si brassicole | 145-220 (escourgeon), 180-250 (orge de printemps brassicole) | €/t | S1 (orge fourragère rendu Rouen 206,5, nov. 2026) ; S3 (escourgeon 165, OP brassicole 200) ; S4 (orge d'hiver 175, OP 220, Meurthe-et-Moselle) | haute |
| avoine | 190 (:31) | **165** | 135-210 | €/t | S3 (155 en 2026) ; S4 (135-210) ; S1 (marché physique quasi non coté) | moyenne |
| seigle | 195 (:32) | **165** | non trouvé en conventionnel | €/t | non trouvé (seigle meunier « incoté », Réussir déc. 2025) ; S3 ne donne que le seigle bio : 325 (275-370) | basse |
| epeautre | 320 (:33) | **320 si bio** ; en conventionnel, non trouvé | bio 275-370 | €/t | S3 (épeautre bio 325, 275-370). Aucune cotation conventionnelle trouvée. 320 correspond à un prix **bio**. | basse |
| triticale | 195 (:34) | **160** | 140-200 | €/t | S3 (155 ; 140-200) ; S4 (165 en Meurthe-et-Moselle) | haute |
| mais | 205 (:35) | **190** (moyenne 3 ans) ; cotation actuelle ≈ 225-235 départ | 140-250 | €/t | S6 (165 €/t en 2025, au plus bas depuis 15 ans) ; S1 (rendu Bordeaux 250,5, nov. 2026) ; S3 (150 ; 140-200) | moyenne |
| sorgho | 195 (:36) | ≈ maïs − 10 % → **170** | : | €/t | non trouvé (pas de cotation Sud-Ouest publiée) | basse |
| millet | 310 (:37) | non trouvé | : | €/t | non trouvé | basse |
| sarrasin | 580 (:38) | **580** (garder) | conventionnel non trouvé ; bio 510-900 | €/t | S3 (sarrasin bio 600 ; 510-710) ; S4 (bio 675-900 ; 715 en Meurthe-et-Moselle). Négoce UE conventionnel 1,24 €/kg FCA (commodity-board, oct. 2026), ce n'est pas un prix producteur. | basse |
| colza | 445 (:39) | **480** (moyenne 3 ans) ; cotation actuelle ≈ 510-525 départ | 430-550 | €/t | S2 (FOB Moselle 529,5 ; rendu Rouen 547,5 au 29/10/2026) ; FOB Moselle 480 au 1/12/2025 (Réussir) ; S3 (450 ; 430-490) ; S4 (440 ; 380-480) | haute |
| tournesol | 460 (:40) | **500** (linoléique) ; oléique ≈ +40 | 450-600 | €/t | S2 (oléique rendu Saint-Nazaire 615, nov. 2026) ; 635 au 1/12/2025 (Réussir) ; S3 (450 ; 480-510). Le linoléique n'est coté qu'en écart (−50 à −85). | moyenne |
| lin | 520 (:41) | **630** | 500-710 | €/t | Réussir : départ Centre 675 (alimentation animale) et 710 (humaine), juin 2026 ; 650 en sept. 2026 ; https://www.reussir.fr/ladepeche/marche-des-oleagineux-et-coproduits-du-3-au-10-juin-2026-le-prix-du-colza-physique-comme-terme-est ; S3/S4 (500-700) | moyenne |
| cameline | 590 (:42) | **600** | 600 (prix contrat) | €/t | Réussir, prix contrat Saipol 600 €/t en 2024 et 2025 : https://www.reussir.fr/grandes-cultures/cameline-une-interculture-pour-faire-voler-les-avions-de-demain | moyenne |
| chanvre | 175 (:43) | **180** (équivalent paille + chènevis, sur 75 q/ha) | paille 110-250 ; chènevis 500-760 | €/t | S3 (paille 110-250, chènevis 500-700 / 560-760) ; S4 (paille 60-250). Recette garantie de 1 400 €/ha pour 8 t de paille + 10 q de chènevis (Chanvrière de l'Aube, article Réussir non daté). | moyenne |
| pois | 265 (:44) | **250** | 230-300 | €/t | S5 (2023-24 : 239 en alimentation animale, 270 en alimentation humaine) ; S2 (départ Marne 260, Bretagne 295-300, nov. 2026) ; S3 (230 ; 200-260) | haute |
| feverole | 260 (:45) | **250** | 220-280 | €/t | S5 (263 en 2023-24) ; Réussir (Bretagne 222, déc. 2025) ; S2 (280 pour janv.-mars 2027) ; S3 (200-260) | haute |
| soja | 430 (:46) | **460** | 400-540 | €/t | S5 (2023-24 : 443 en alimentation animale, 499 en humaine) ; Réussir (départ Sud-Ouest 435 en mars 2026 ; 530-537 en sept. 2026) ; S3 (400) | moyenne |
| lupin_blanc | 320 (:47) | non trouvé (garder 320) | : | €/t | non trouvé. S5 donne seulement une baisse de 29 €/t en 2023-24, sans niveau. S4 donne le lupin bleu **bio** à 420. | basse |
| lentille | 920 (:48) | **950** | 850-1 020 | €/t | S5 (850 en 2023-24) ; Réussir, Max Havelaar (1 019 en 2025-26, Poitou-Charentes) : https://www.reussir.fr/commerce-equitable-max-havelaar-garantit-des-prix-planchers-pour-des-bles-et-legumineuses-francais ; récolte 2026 très faible (Pleinchamp, 5/11/2026). S3 donne 400-650 (valeur Grand Est, probablement pour l'alimentation animale). | moyenne |
| pois_chiche | 780 (:49) | **750** | 730-770 | €/t | S5 (729 en 2023-24) ; Réussir, Max Havelaar (769 en 2025-26) | haute |
| vesce | 155 (:50) | non trouvé | : | €/t | non trouvé | basse |
| luzerne | 150 (:51) | **150 €/t MS** en vente de foin ; **90 €/t** si livrée en déshydratation | foin 110-190 €/t brut ; déshydratation 60-130 | €/t MS (rendement en q MS) | S11 (prix plancher du foin : 140 €/t MS = 110 €/t brut à 85 % MS) ; S3 (luzerne déshy payée producteur 90 ; 60-130). Annonces Réussir : 150-190 €/t brut, non datées. | moyenne |
| trefle_blanc | 135 (:52) | sans effet (non récolté) | : | €/t MS | : | : |
| trefle_incarnat | 130 (:53) | sans effet (non récolté) | : | €/t MS | : | : |
| ray_grass | 135 (:54) | **140** | 110-190 | €/t MS (foin) | S11 (plancher 140 €/t MS). Les valeurs CRIT « raygrass 900-1 300 » (S3, S4) concernent la **semence** : ne pas les utiliser. | moyenne |
| dactyle | 135 (:55) | **140** | 110-190 | €/t MS | S11 | moyenne |
| phacelie | 90 (:56) | sans effet (non récolté) | : | : | : | : |
| moutarde | 90 (:57) | sans effet (non récolté) | : | : | : | : |

### Espèces récoltées en association mais absentes de `CROP_ECONOMICS` (prix pris dans le repli)

Les 23 espèces ci-dessous sont dans `associations.json` sans entrée dans `CROP_ECONOMICS`. Celles des catégories légume et aromatique tombent dans le **`default` (l. 79) : 380 €/t, 140 q/ha, récolte = vrai**. Le haricot tombe dans le repli légumineuse (l. 69) : 300 €/t. Le lotier et le trèfle violet (catégorie couvert) sont non récoltés et n'ont donc aucun impact.

| id | valeur actuelle | proposé (prix à l'expédition, ≠ prix producteur) | fourchette | unité | source + date | confiance |
|---|---|---|---|---|---|---|
| tomate | 380 (repli :79) | **1 400** | 1 200-1 760 | €/t | S8 : tomate grappe Extra Pays de la Loire 1,76 €/kg (août 2025), 1,39 (août 2024), 1,23 (moyenne 5 ans) ; ronde 1,59 / 1,34 / 1,20 | moyenne |
| courgette | 380 | **850** | 720-1 000 | €/t | S8 : courgette Centre-Ouest 1,00 €/kg (août 2025), 0,72 (2024), 0,83 (moyenne 5 ans) | moyenne |
| poireau | 380 (×2 assoc.) | **1 100** | 1 000-1 230 | €/t | S9 : 1,00 €/kg (janv. 2026), 1,23 (janv. 2025), 1,11 (moyenne 5 ans) | moyenne |
| oignon | 380 | **350** | 320-370 | €/t | S9 : oignon jaune 60/80, 0,32 €/kg (janv. 2026), 0,37 (2025), 0,36 (moyenne 5 ans) | moyenne |
| mache | 380 | **5 500** | 5 340-6 000 | €/t | S9 : plateau de mâche nantaise 6,00 €/kg (janv. 2026), moyenne 5 ans 5,34 | moyenne |
| laitue (×2) | 380 | ≈ 0,6-0,8 €/pièce (soit environ 1 500-2 000 €/t pour des pièces de 400 g ; conversion non sourcée) | 0,46-0,79 €/pièce | €/pièce | S10 (batavia 0,62, laitue pommée 0,79, janv. 2026) ; S8 (batavia 0,67 en août 2025, moyenne 5 ans 0,60) | basse (unité) |
| radis | 380 | 0,57-0,96 €/botte (non converti en €/t) | : | €/botte | S8, S9 | basse |
| aubergine | 380 | ≈ 2 200-2 500 (**prix de gros MIN de Nantes**) | : | €/t | Agreste Pays de la Loire, conjoncture mai 2025 et mai 2026 (2,22 et 2,52 €/kg) | basse |
| carotte (×2) | 380 | non trouvé (prix en €) | : | €/t | FranceAgriMer, note F&L oct. 2025 : seulement −5 % par rapport à la référence 5 ans | basse |
| chou, betterave, ail, poivron, fraise, courge, panais | 380 | non trouvé | : | €/t | non trouvé (la synthèse régionale fraise PACA 2025 indique +17 à +24 % par rapport à la moyenne 5 ans, sans niveau) | basse |
| haricot (×2) | 300 (repli légumineuse :69) | non trouvé | : | €/t | non trouvé | basse |
| basilic (×2), bourrache, capucine, oeillet_d_inde | 380 (repli :79, **comptés comme récoltés**) | **0** si plante compagne non vendue | : | : | Point de modélisation, pas de prix : ces plantes de service génèrent aujourd'hui un produit fictif d'environ 380 €/t × 14 t/ha ≈ 5 300 €/ha, au prorata de leur part. | haute (sur le principe) |
| lotier, trefle_violet | 110 (repli couvert :73, non récolté) | sans effet | : | : | : | : |

## Les 10 plus grosses erreurs par impact sur la marge (écart de prix × rendement de référence du code)

Le rendement retenu est le rendement de référence du code, avant facteur régional, part dans l'association et LER. Le rendement des légumes (140 q/ha, repli) est lui-même très sous-estimé, mais il sort du périmètre de cette note.

1. **Mâche** : 380 au lieu d'environ 5 500 €/t à l'expédition, soit **≈ +72 000 €/ha** sous-évalués. Erreur d'un facteur 14.
2. **Tomate** : 380 au lieu d'environ 1 400, soit **≈ +14 300 €/ha**.
3. **Poireau** : 380 au lieu d'environ 1 100, soit **≈ +10 000 €/ha**.
4. **Courgette** : 380 au lieu d'environ 850, soit **≈ +6 600 €/ha**. L'aubergine est dans le même cas (≈ +25 000 €/ha au prix de gros).
5. **Aromatiques et fleurs compagnes** (basilic, bourrache, capucine, œillet d'Inde) : comptées comme récoltées, soit **≈ +5 300 €/ha de produit fictif** au prorata de leur part. C'est une erreur de signe : il faudrait 0.
6. **Épeautre** : 320 correspond à un prix bio. Si le moteur raisonne en conventionnel, la surévaluation est probable mais non chiffrable faute de source conventionnelle (≈ 90 €/t × 4,6 t ≈ 400 €/ha si le conventionnel est vers 230).
7. **Lin** : 520 au lieu d'environ 630, soit **≈ −230 €/ha** (sous-évalué).
8. **Blé tendre** : 215 au lieu d'environ 185, soit **≈ +216 €/ha** (surévalué). C'est l'espèce la plus fréquente : impact global le plus fort.
9. **Triticale** : 195 au lieu d'environ 160, soit **≈ +210 €/ha** ; **orge** : 195 au lieu d'environ 170, soit **≈ +170 €/ha**.
10. **Blé dur** : 295 au lieu d'environ 265, soit **≈ +175 €/ha** ; **colza** : 445 au lieu d'environ 480 (moyenne) ou 520 (cotation actuelle), soit **≈ −120 à −260 €/ha**.

À signaler aussi : la **luzerne**. Si elle est livrée en déshydratation (90 €/t) et non vendue en foin (150 €/t MS), la surévaluation atteint ≈ 570 €/ha. C'est un choix de valorisation à expliciter dans le code. Le commentaire de la l. 25 (« moyennes 2019-2023 ») est aussi daté : les céréales à paille y sont restées au niveau haut de 2022-2023, tandis que les oléagineux (colza, lin, soja, tournesol) sont sous les niveaux de 2025-2026.


## Annexe B : rendements et facteurs régionaux

### Rendements en culture pure et facteurs régionaux : vérification (6 décembre 2026)

Périmètre : `Recommendation/economics.ts`, c'est-à-dire `CROP_ECONOMICS` (l. 27-58), `fallbackCropRef` (l. 60-83) et `agresteRegionalFactor` (l. 88-112), ainsi que les espèces de `Recommendation/data/associations.json`. Analyse en lecture seule : aucun fichier du dépôt n'a été modifié.

## Sources utilisées

- **[S1] Agreste, *Statistique agricole annuelle 2025, chiffres provisoires*** (Chiffres et données n° 5, mai 2026, version révisée). Elle donne les rendements nationaux SAA 2024 (définitifs) et 2025 (provisoires). Copie DRAAF : https://draaf.pays-de-la-loire.agriculture.gouv.fr/IMG/pdf/cd2026-5_saa2025-provisoirev2-1.pdf (p. 10-15). Les céréales sont exprimées en q/ha au stade « arrivée ferme », à 15 % d'humidité pour le blé ; les fourrages en q de matière sèche (MS) par ha ; les légumes en q/ha de produit frais.
- **[S2] Eurostat `apro_cpsh1`** (France, rendement à l'humidité standard UE, en t/ha), mis à jour le 1er décembre 2026. Il reprend la SAA transmise par la France, sur la série 2019-2026. Les écarts avec la SAA sont de 2 % au plus : en 2024, par exemple, 60,2 contre 61 q/ha pour le blé et 29,7 contre 30 pour le colza. API : https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/apro_cpsh1?geo=FR&strucpro=YLD_HUMD_EU_T_HA
- **[S3] Eurostat `apro_cpshr`** (production et surfaces par région NUTS 2, anciennes et nouvelles régions, 2015-2025), qui sert à calculer les ratios régionaux. API : https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/apro_cpshr
- **[S4] Agreste, enquête Terres labourables 2022** (Agreste Primeur n° 8, juin 2023), écarts de rendement entre bio et conventionnel. Lue via la fiche Repère 01.06.R01 de l'Académie d'agriculture (novembre 2024) : https://academie-agriculture.fr/sites/default/files/publications/encyclopedie/01.06.r01_ab_ac_rendements_grandes_cultures.pdf
- **[S5] Terres Inovia, *Guide cameline 2021*** : https://wiki.tripleperformance.fr/images/fr/8/8d/Guide-cameline2021.pdf (cité d'après l'extrait de recherche, PDF non lu en entier).
- **[S6] DRAAF Hauts-de-France, bilan de campagne 2024** (contrôle de cohérence : blé régional à 71 q/ha en 2024, contre 70,2 q/ha d'après Eurostat) : https://draaf.hauts-de-france.agriculture.gouv.fr/IMG/pdf/bilan_de_campagne_2024.pdf

Le site Agreste (fichiers « SAA séries longues ») n'a pas pu être téléchargé : erreur serveur. Les séries 2020-2024 et 2021-2025 sont donc tirées de S2 et S3, qui reprennent la SAA.

**Remarque sur les dates.** Le commentaire du code (l. 25) annonce des « moyennes 2019-2023 ». Seul le blé tendre y correspond (moyenne Eurostat 2019-2023 : 71,9 q/ha, valeur du code : 72). L'année 2019 était exceptionnelle et 2024 catastrophique : la moyenne 2021-2025 est la base la plus récente et la plus représentative.

## Tableau 1 : rendements en culture pure (conventionnel, sauf mention contraire)

Notations utilisées dans les colonnes :
- « moy. 20-24 / 21-25 » : moyennes Eurostat (S2) sur 2020-2024 et 2021-2025, à l'humidité standard UE ;
- « SAA 24 / 25 » : valeurs Agreste (S1) pour 2024 et 2025 ;
- « bio » : estimation obtenue en appliquant au conventionnel l'écart moyen 2018-2022 de S4. C'est un **calcul de ma part**, pas une valeur publiée.

| id | actuel (economics.ts:ligne) | proposé | plage observée | unité | source + années | confiance |
|---|---|---|---|---|---|---|
| ble_tendre | 72 (l. 28) | **69** ; bio ≈ 31 (−55 %) | 60-73 (min. 2024, max. 2023) ; moy. 20-24 = 68,3, 21-25 = 69,5 ; SAA 24 = 61, 25 = 74 | q/ha à 15 % | S2 2020-2025 ; S1 ; S4 pour le bio | haute |
| ble_dur | 58 (l. 29) | **54** | 51-55 ; moy. 20-24 = 52,7, 21-25 = 54,0 ; SAA 24 = 52, 25 = 58 | q/ha | S2, S1 | haute |
| orge | 68 (l. 30) | **62** (orge d'hiver ≈ 64, orge de printemps ≈ 54) ; bio : hiver −42 %, printemps −49 % | 52-67 ; moy. 20-24 = 59,7, 21-25 = 62,4 ; SAA 24 = 54, 25 = 66 | q/ha | S2 (C1300, C1310, C1320), S1, S4 | haute |
| avoine | 52 (l. 31) | **42** | 39-45 ; moy. 20-24 = 40,9, 21-25 = 41,8 ; SAA 24 = 39, 25 = 44 | q/ha | S2 (C1410), S1 | haute |
| seigle | 54 (l. 32) | **40** | 37-45 ; moy. 21-25 = 40,3 ; SAA « seigle et méteil » 24 = 37, 25 = 39 | q/ha | S2 (C1210), S1 | haute |
| epeautre | 46 (l. 33) | non trouvé (l'épeautre est compté avec le blé tendre dans la SAA et dans Eurostat C1110) | - | q/ha, grain vêtu ou décortiqué : à préciser | non trouvé | basse |
| triticale | 60 (l. 34) | **48** ; bio ≈ 30 (−38 %) | 43-51 ; moy. 20-24 = 47,6, 21-25 = 48,7 ; SAA 24 = 43, 25 = 52 | q/ha | S2, S1, S4 | haute |
| mais (grain) | 92 (l. 35) | **89** (moyenne de tous les maïs). Non irrigué : SAA 24 = 87, 25 = 77. Irrigué : 114 / 112. Bio : −37 % en sec, −30 % en irrigué | 75-99 ; moy. 20-24 = 88,6, 21-25 = 89,8 | q/ha à 15 % | S2, S1, S4 | haute |
| sorgho | 64 (l. 36) | **48** | 42-57 ; moy. 20-24 = 49,0, 21-25 = 48,2 ; SAA 24 = 45, 25 = 42 | q/ha | S2 (C1700), S1 | haute |
| millet | 34 (l. 37) | non trouvé pour le millet seul. Repère : « autres céréales » 27-33 (moy. 20-24 = 30,4 ; SAA 24 = 27, 25 = 28) | - | q/ha | S2 (C1900), S1 (agrégat, pas le millet seul) | basse |
| sarrasin | 18 (l. 38) | **16** (une seule année publiée) | 2025 : 16,2 | q/ha | S2 (C1921, 2025 seulement) | moyenne |
| colza | 35 (l. 39) | **33** | 30-37 ; moy. 20-24 = 32,3, 21-25 = 33,7 ; SAA 24 = 30, 25 = 37 | q/ha à 9 % | S2, S1 | haute |
| tournesol | 25 (l. 40) | **23** ; bio ≈ 16 (−28 %) | 20-27 ; moy. 20-24 = 22,7, 21-25 = 22,7 ; SAA 24 = 20, 25 = 21 | q/ha à 9 % | S2, S1, S4 | haute |
| lin (oléagineux) | 21 (l. 41) | **17** | 15-18 ; moy. 20-24 = 17,1 ; SAA 24 = 15, 25 = 18 | q/ha | S2 (I1140), S1 | haute |
| cameline | 16 (l. 42) | 14 (garder 14-16) | 10-25 en culture seule ; potentiel indicatif 14 en sec, 17 en irrigué | q/ha | S5 (Terres Inovia, 2021, références peu nombreuses) | basse |
| chanvre | 75 (l. 43) | **64** (paille) ; le chènevis n'est pas couvert | 59-78 ; moy. 20-24 = 64,6, 21-25 = 63,3 ; SAA 24 = 59, 25 = 54 | q/ha de **paille**. Attention : le prix de 175 €/t doit porter sur la même unité | S2 (I2200), S1 | moyenne |
| pois | 38 (l. 44) | **31** | 29-36 ; moy. 20-24 = 30,3, 21-25 = 31,8 ; SAA pois purs 24 = 28, 25 = 36 | q/ha | S2 (P1100), S1 | haute |
| feverole | 36 (l. 45) | **25** | 19-27 ; moy. 20-24 = 24,0, 21-25 = 25,2 ; SAA 24 = 27, 25 = 25 | q/ha | S2 (P1200), S1 | haute |
| soja | 29 (l. 46) | **25** ; bio ≈ 19 (−24 %) | 20-28 ; moy. 20-24 = 24,3, 21-25 = 25,2 ; SAA 24 = 26, 25 = 26 | q/ha | S2, S1, S4 | haute |
| lupin_blanc | 28 (l. 47) | **22** (statistique « lupin doux », toutes espèces confondues) | 21-23 ; moy. 20-24 = 21,7 ; SAA 24 = 21, 25 = 22 | q/ha | S2 (P1300), S1 | moyenne |
| lentille | 14 (l. 48) | 14-15 (à garder) | SAA 24 = 17, 25 = 15 ; 2020 = 8 et 2021 environ moitié moins (Terres Univia, cité par la presse) | q/ha | S1 ; série 2020-2023 non trouvée en source primaire | moyenne |
| pois_chiche | 17 (l. 49) | 17 (à garder) | SAA 24 = 19, 25 = 16 ; Eurostat 2025 = 15,8 | q/ha | S1, S2 | moyenne |
| vesce | 42 (l. 50) | non trouvé en grain. Si la vesce est valorisée en fourrage, l'unité doit être des q MS/ha (repère : prairies artificielles) | - | à clarifier : grain ou MS ? | non trouvé | basse. **42 q/ha de grain paraît très élevé** (une féverole fait 25) |
| luzerne | 95 (l. 51) | **95-100** (à garder) | luzerne pour déshydratation SAA 24 = 110, 25 = 103 ; « autres prairies artificielles » 100 / 74 ; Eurostat 2025 = 80 | q MS/ha | S1, S2 (G2100) | moyenne |
| trefle_blanc | 45 (l. 52) | sans effet (non récolté) | - | q MS/ha | - | - |
| trefle_incarnat | 48 (l. 53) | sans effet (non récolté) | - | - | - | - |
| ray_grass | 85 (l. 54) | **80** | prairies temporaires SAA 24 = 88, 25 = 69 q MS/ha | q MS/ha | S1 | moyenne |
| dactyle | 82 (l. 55) | **80** | même agrégat que le ray-grass | q MS/ha | S1 | moyenne |
| phacelie, moutarde | 35, 36 (l. 56-57) | sans effet (non récoltées) | - | - | - | - |

### Espèces de associations.json absentes de CROP_ECONOMICS (elles passent par `fallbackCropRef`)

Dans `fallbackCropRef`, les catégories `legume_*` et `aromatique` tombent dans le cas `default` (l. 80-81) : **140 q/ha, soit 14 t/ha, à 380 €/t, compté comme récolté**. Les catégories `couvert` sont, elles, comptées comme **non récoltées**.

| id | traitement actuel | proposé, en t/ha de produit frais (SAA 2024 / 2025) | unité | source | confiance |
|---|---|---|---|---|---|
| tomate | 14 t/ha (défaut) | **37** en plein air pour le frais (37,3 / 37,1) ; industrie 66 / 72 ; serre 226 / 227 | t/ha | S1 p. 14 | haute |
| carotte | 14 | **38** pour le frais (37,9 / 37,5) | t/ha | S1 p. 15 | haute |
| poireau | 14 | **28** (29,7 / 26,2) | t/ha | S1 p. 14 | haute |
| laitue | 14 | **23** (22,6 / 24,0) | t/ha | S1 p. 14 | haute |
| mache | 14 | **5,5** (5,4 / 5,5) | t/ha | S1 p. 14 | haute |
| chou | 14 | **16-17** (« choux autres » 17,1 / 15,7 ; chou-fleur 16,9 / 15,6) | t/ha | S1 p. 14 | haute |
| oignon | 14 | **40** pour l'oignon de couleur (41,8 / 39,8) ; oignon blanc 23 | t/ha | S1 p. 15 | haute |
| ail | 14 | **6,6** (6,8 / 6,4) | t/ha | S1 p. 15 | haute |
| radis | 14 | **12** (11,9 / 12,6) | t/ha | S1 p. 15 | haute |
| betterave (potagère) | 14 | **37** (36,5 / 38,0). À ne pas confondre avec la betterave sucrière, à 79 / 90 t/ha | t/ha | S1 p. 12 et 15 | haute |
| panais | 14 | non trouvé (classé dans « autres légumes », sans rendement publié) | t/ha | - | basse |
| courgette | 14 | **32** (32,9 / 31,1) | t/ha | S1 p. 14 | haute |
| aubergine | 14 | **30** (29,3 / 32,0 ; surtout sous abri) | t/ha | S1 p. 14 | moyenne |
| poivron | 14 | **16** (16,4 / 15,9) | t/ha | S1 p. 14 | haute |
| courge | 14 | **29** (29,1 / 28,8) | t/ha | S1 p. 14 | haute |
| fraise | 14 | **12,5** en plein air (12,3 / 12,6) ; toutes conduites 19,5 / 20,0 | t/ha | S1 p. 14 | haute |
| haricot | catégorie `legumineuse` : 32 q/ha à 300 €/t | Selon l'usage : **haricot sec 24 q/ha** (25 / 23) ; **haricot vert 11,7 t/ha** (11,9 / 11,4) ; à écosser 5,3 t/ha. Dans `trois_soeurs` et `courgette_haricot_capucine`, il s'agit de maraîchage : 32 q/ha à 300 €/t est faux dans les deux cas | q/ha ou t/ha | S1 p. 10 et 15 | haute |
| basilic | 14 t/ha, compté comme récolté | non trouvé (plantes aromatiques et médicinales, sans rendement SAA) | - | - | basse |
| oeillet_d_inde, bourrache, capucine | **14 t/ha à 380 €/t, comptés comme récoltés** | **Non récoltés** (plantes compagnes ou pièges). Aujourd'hui, chacun produit un chiffre d'affaires fictif de l'ordre de 1 000 à 2 000 €/ha (estimation : 140 q × facteurs ≈ 0,77 × part ≈ 1/3 × LER ≈ 1,2 × 380 €/t) et prend une part du rendement à l'espèce principale | - | logique du code | haute |
| trefle_violet | catégorie `couvert` : **non récolté** | **Récolté en fourrage**, environ 80-90 q MS/ha (« autres prairies artificielles » 100 / 74) | q MS/ha | S1 p. 11 | moyenne |
| lotier | catégorie `couvert` : non récolté | Récolté en fourrage dans `lotier_ray_grass_trefle`. Pas de rendement spécifique ; prairies temporaires 88 / 69 | q MS/ha | S1 (agrégat) | basse |

## Tableau 2 : facteurs régionaux (`agresteRegionalFactor`, economics.ts:88-112)

Méthode : ratio = (somme des productions 2020-2024 de la région / somme des surfaces) ÷ même calcul pour la France (S3, blé tendre C1110). Pour retrouver chaque zone du code, j'ai regroupé les anciennes régions NUTS 2 qui tombent dans ses limites de latitude et de longitude. Ces regroupements sont approximatifs : la Charente-Maritime, par exemple, est coupée en deux.

| zone du code | règle du code | facteur actuel | ratio réel, blé 2020-24 (2021-25 identique à ±0,02) | régions utilisées (ratio blé) | autres cultures, ratio de la zone | proposé (blé et céréales à paille) | confiance |
|---|---|---|---|---|---|---|---|
| Bassin parisien et Hauts-de-France | lat ≥ 48 et 0,5 ≤ lon ≤ 4,5 (l. 98) | 1,12 | **1,17** | Île-de-France 1,12 ; Nord-Pas-de-Calais 1,26 ; Picardie 1,19 ; Haute-Normandie 1,20 ; Champagne-Ardenne 1,10 | orge 1,14 ; colza 1,08 ; maïs 0,99 ; féverole 1,38 ; pois 1,08 | **1,17** | haute |
| Grand Ouest et Bretagne | lat ≥ 47 et lon < 0,5 (l. 101) | 1,05 | **1,01** | Bretagne 1,03 ; Pays de la Loire 0,95 ; Basse-Normandie 1,08 | orge 1,06 ; maïs 0,98 ; colza 0,98 ; pois 1,18 | **1,00** | haute |
| Arc méditerranéen | lat < 44,5 et lon ≥ 3,2 (l. 104) | 0,86 | **0,55** | Languedoc-Roussillon 0,59 ; Provence-Alpes-Côte d'Azur 0,49 | blé dur 0,73 ; orge 0,66 ; tournesol 0,79 ; maïs 0,69 | **0,55** pour le blé tendre, **0,73** pour le blé dur | haute (mais petites surfaces : 27 000 ha de blé) |
| Sud-Ouest et Aquitaine | lat < 45,8 et lon < 3,2 (l. 107) | 0,94 | **0,76** | Aquitaine 0,78 ; Midi-Pyrénées 0,69 ; Poitou-Charentes 0,85 (comptée pour moitié) | maïs 0,98 ; tournesol 0,94 ; soja 0,97 ; blé dur 0,94 ; colza 0,88 | **0,76** pour les céréales à paille ; **≈ 0,97** pour le maïs, le tournesol et le soja | haute |
| Centre et Grand Est (défaut) | tout le reste (l. 110) | 1,00 | **0,91** | Centre-Val de Loire 0,96 ; Bourgogne 0,85 ; Franche-Comté 0,91 ; Lorraine 0,92 ; Alsace 1,07 ; Rhône-Alpes 0,85 ; Limousin 0,67 ; Poitou-Charentes 0,85 (comptée pour moitié) | maïs 1,05 ; orge 0,94 ; colza 0,97 | **0,92** | moyenne (zone très hétérogène) |
| Montagne (> 500 m) | altitude ≥ 500 m (l. 95) | 0,84 | **≈ 0,76** (approximation par l'Auvergne et le Limousin, faute de données départementales) | Auvergne 0,79 ; Limousin 0,67 | maïs 0,93 ; tournesol 1,06 | 0,75-0,80 | basse (approximation régionale, pas d'altitude) |


### Problèmes dans la façon dont les régions sont découpées

1. **Un seul facteur pour toutes les cultures.** Ce facteur ressemble à un ratio du blé, mais le maïs, le soja et le tournesol varient beaucoup moins d'une région à l'autre (0,93-1,05 hors Méditerranée). Appliquer 0,76 ou 1,17 au maïs serait faux. Il faudrait des facteurs par groupe de cultures : céréales à paille, maïs et cultures d'été, oléagineux, protéagineux.
2. **Limites de longitude.**
   - Lon < 0,5 envoie Le Havre et le Pays de Caux (Haute-Normandie, ratio 1,20) ainsi que Caen dans le « Grand Ouest » à 1,05.
   - Lon ≤ 4,5 coupe la Champagne : l'est de la Marne passe dans la zone par défaut à 1,00.
   - Perpignan et Narbonne (lon < 3,2) tombent dans le « Sud-Ouest » au lieu de la Méditerranée.
3. **Zone par défaut à 1,00.** Elle regroupe le Centre au sud de 48° de latitude, le Poitou au nord de 45,8°, la Bourgogne, la Lorraine, Rhône-Alpes et le Limousin, dont les ratios vont de 0,67 à 1,07. Le Centre-Val de Loire est donc coupé en deux : l'Eure-et-Loir est à 1,12, le Loiret et le Cher à 1,00.
4. **Méditerranée.** Le facteur 0,86 surestime le blé tendre d'environ 55 %. Le seul tri par latitude et longitude ne permet pas de distinguer le blé dur, qui est la céréale réellement cultivée dans cette zone.
5. **Montagne.** Un seuil fixe de 500 m traite de la même façon le Jura (élevage) et les plateaux du Massif central.

## Problème de construction qui dépasse les chiffres (economics.ts:209-210)

`pureYieldQha = baseYieldQha × agresteFactor × (waterRetentionPct/100) × soilReliefFactor`. Le commentaire de l. 10 parle de « rendement potentiel », mais les valeurs sont des **moyennes nationales réalisées**, qui intègrent déjà le stress hydrique, les sols et les accidents moyens. Elles sont ensuite multipliées par la rétention hydrique (40-100 %, 85 % par défaut) puis par le facteur sol et relief (0,60-1,05). Pour une parcelle moyenne, cela donne environ 0,85 × 0,9 ≈ 0,77 fois la moyenne nationale : **le rendement est sous-estimé d'environ 20 % parce que le stress est compté deux fois**. Ce biais compense en partie la surestimation des bases, ce qui masque les deux erreurs.

Deux solutions possibles :
- partir d'un **rendement potentiel**, par exemple la moyenne en irrigué (maïs 113 q/ha) ou le 8e décile départemental ;
- ou **normaliser la rétention hydrique** par sa valeur moyenne en France.

Toute modification relève du moteur et suppose un feu vert : non modifié ici.


## Annexe C : charges opérationnelles

### 3. Charges opérationnelles : audit de `Recommendation/economics.ts`

Date : 2026-12-06. Lecture seule du dépôt. Fichier audité : `La-linea/Recommendation/economics.ts` (297 lignes), plus `itinerary.ts` et `matcher.ts` pour les règles de mélange.

Conventions :
- **Confiance** : H = source française récente et chiffrée sur le poste ; M = source partielle, ou calcul à partir d'une source ; F = ordre de grandeur sans référence directe.
- « non vérifié » : je n'ai trouvé aucune source fiable. La valeur actuelle est conservée et à revalider. Aucune source n'a été inventée.
- Les références Landes (Chambre d'agriculture des Landes / FDGEDA, bulletin « Les 4 saisons ») sont des moyennes d'échantillons de fermes du Sud-Ouest. Elles sont utiles pour la structure des coûts, mais elles ne sont pas nationales.

## 0. Rappel du calcul actuel

| Élément | Code (economics.ts) | Comportement |
|---|---|---|
| Semences | l.245-253 | Σ `seedCostEurHa` × `rawWeights` (céréale/oléagineux 0,6 ; légumineuse 0,45 ; couvert/gélive 0,25 ; autre 0,5), borné à [0,25 ; 0,85] |
| Engrais | l.242, l.255 | `fertCost(espèce principale) × (1 − nSaving)`, avec nSaving = min(0,62 ; nitrogen_facilitation/100 × 0,6) |
| Phyto | l.243, l.256 | `phytoCost(principale) × (1 − pSaving)`, avec pSaving = min(0,52 ; pest_protection/100 × 0,5) |
| Triage | l.258-261 | 12 €/t × tonnage total, sauf si l'itinéraire indique « Aucun triage » |
| Mécanisation | l.263-264 | 115 €/ha, ou 130 €/ha si « double passage » |
| Marge | l.266-268 | Produit − (semences + engrais + phyto + triage + mécanisation), affichée comme « marge brute » |

Les scores de synergie sont calculés dans `matcher.ts` (l.65-70) :
- `nitrogen_facilitation` vaut 100 si le mélange associe une fixatrice et une espèce exigeante, 75 s'il n'a qu'une fixatrice, 30 s'il n'a aucune légumineuse. L'économie d'azote est donc toujours de 60 %, 45 % ou 18 %, et le plafond de 0,62 n'est jamais atteint.
- `pest_protection` vaut 40 + 25 par famille supplémentaire, + 30 en cas de push-pull. L'économie de phyto est donc d'au moins 20 %, même pour un mélange d'une seule famille botanique.

## 1. Prix des intrants (base de calcul)

| Intrant | Valeur retenue | Fourchette | Source |
|---|---|---|---|
| Ammonitrate 33,5 | ≈ 570-585 €/t, soit **≈ 1,70-1,75 €/kg N** | 542 €/t sortie usine (sept. 2026) à 585 €/t franco (nov. 2026) | Pleinchamp, cotation 12/11/2026 https://www.pleinchamp.com/les-cours/intrants/19-ammonitrate-33-5 ; Agryco, 18/11/2026 https://www.agryco.com/blog/cours-et-marches/actu-engrais-18-11-2026 ; Chambres d'agriculture de Normandie https://normandie.chambres-agriculture.fr/sinformer/rechercher-innover/economie-et-politiques-publiques/conjoncture-des-marches/detail-du-dossier-conjoncture/conjoncture-prix-engrais-azotes |
| Solution azotée (390, 30 % N) | ≈ 450-455 €/t FOT Rouen, soit **≈ 1,50 €/kg N** (calcul) | 451-487 €/t (offres nov. 2026 à févr. 2027) | Pleinchamp, Agryco (nov. 2026), Itinera https://app.itinera.ag/engrais/4 |
| Prix moyen de l'unité d'azote retenu | **1,60 €/kg N** | 1,45-1,75 | Moyenne des deux produits ci-dessus (calcul) |
| Tendance pour la récolte 2027 | Hausse des engrais : +135 €/ha blé, +157 colza, +158 maïs irrigué, +54 tournesol, +50 pois (2026 à 2027) | : | Simulations Terres Inovia sur données Cerfrance, citées par Réussir le 30/06/2026 : https://www.reussir.fr/articles/assolement-2027-comment-faire-les-bons-choix-dans-un-contexte-de-prix-eleve-des-engrais |

Doses d'azote :
- Blé tendre : **166 kg N/ha** de dose minérale moyenne (France, Agreste PKGC 2021). Source : https://draaf.pays-de-la-loire.agriculture.gouv.fr/IMG/pdf/essentiel_2024_12_pkgc_ble_tendre.pdf
- Autres cultures : je n'ai pas trouvé de doses nationales 2021 dans des documents exploitables.

## 2. Tableau par culture et par poste

Unités : €/ha en culture pure. « l. » renvoie à `Recommendation/economics.ts`.

| id | Poste | Actuel (fichier:ligne) | Proposé | Fourchette | Source + année | Confiance |
|---|---|---|---|---|---|---|
| ble_tendre | Engrais | 210 (l.28) | **≈ 310** (166 kg N × 1,6 = 266, + P/K ≈ 45) | 260-360 ; +135 €/ha prévus pour 2027 | Agreste PKGC 2021 (dose) ; cotations nov. 2026 (prix) ; Terres Inovia/Réussir 2026 (hausse). P/K : estimation non sourcée | M |
| ble_tendre | Phyto | 155 (l.28) | 150 (inchangé) | 120-190. Les fongicides seuls valaient 61 €/ha en 2025, contre 75-80 €/ha en 2024 | Réseau Arvalis, cité par Bayer et Réussir 2025 : https://agro.bayer.fr/informations-agronomiques-et-actualites/seo-folder/programme-fongicide-ble-a-prix-fixe-maitriser-le-budget-de-la-protection ; https://www.reussir.fr/grandes-cultures/maladie-des-cereales-2025-une-faible-pression-qui-permis-des-economies-de-traitements-fongicides | F-M |
| ble_tendre | Semences | 95 (l.28) | 95 en certifiées ; ≈ 65-70 en semences de ferme (jusqu'à −30 %) | Dose 140-180 kg/ha | Réussir 2017 (dose 180 kg, tri à façon 5 €/q, traitement 6 €/q, royalties 7,70 €/q) : https://www.reussir.fr/grandes-cultures/semences-certifiees-ou-fermieres-faire-le-bon-choix-0 | F |
| colza | Semences | 115 (l.39) | **≈ 65** | 55-80 | Terres Inovia, guide Colza 2026 : 655 €/ha de charges opérationnelles projetées pour la récolte 2025, dont semences 10 %, engrais 46 %, phyto 44 % (campagne 2024-25). Répartition en €/ha calculée | M-H |
| colza | Engrais | 225 (l.39) | **≈ 300** | 250-460 (+157 €/ha prévus pour 2027) | Même source ; Terres Inovia/Réussir 2026 | M-H |
| colza | Phyto | 195 (l.39) | **≈ 285** | 230-320 | Même source | M-H |
| tournesol | Semences | 135 (l.40) | 126 | 116-136 | Chambre d'agriculture des Landes, marge brute tournesol 2025 : https://landes.chambres-agriculture.fr/fileadmin/user_upload/296_chambre_dagriculture_des_landes/DOCUMENTS/informer/Gerer_entreprise/marges_brutes/tournesol_marge_brute.pdf | H (Sud-Ouest) |
| tournesol | Engrais | 95 (l.40) | 110 (fertilisation 93 + amendement 18) | 40-170 | Idem | H (Sud-Ouest) |
| tournesol | Phyto | 105 (l.40) | **148** (herbicides 90 + autres 58) | 80-225 | Idem. Le poste « traitements » vaut 142 €/ha en moyenne sur 5 ans | H (Sud-Ouest) |
| soja | Semences | 140 (l.46) | **≈ 225** (sec) à 275 (irrigué) | 200-275 | Chambre d'agriculture des Landes, marge brute soja 2025 : https://landes.chambres-agriculture.fr/fileadmin/user_upload/296_chambre_dagriculture_des_landes/DOCUMENTS/informer/Gerer_entreprise/marges_brutes/soja_marge_brute.pdf (semences 226 €/ha en sec, 274 en irrigué ; 243 en moyenne sur 5 ans) | H (Sud-Ouest) |
| soja | Engrais | 35 (l.46) | ≈ 50, + 50 d'amendement | 50-150 | Idem (fertilisation 49 + amendement 49 en sec) | M |
| soja | Phyto | 110 (l.46) | ≈ 95 | 90-120 | Idem (herbicides 91 + autres 5) | H (Sud-Ouest) |
| triticale | Semences | 85 (l.34) | ≈ 120 (moyenne) ; ≈ 42 en semences de ferme | 42-186 | Chambre d'agriculture des Landes, marge brute triticale 2026 (bulletin n° 96, oct. 2026) : https://landes.chambres-agriculture.fr/fileadmin/user_upload/296_chambre_dagriculture_des_landes/DOCUMENTS/informer/Gerer_entreprise/marges_brutes/triticale_marge_brute.pdf | H (Sud-Ouest) |
| triticale | Engrais | 165 (l.34) | **≈ 260** | 153-390 | Idem (263 €/ha en 2026 ; 292 en moyenne sur 5 ans) | H (Sud-Ouest) |
| triticale | Phyto | 105 (l.34) | **≈ 65** | 35-105 | Idem (herbicides 40 + autres 24) | H (Sud-Ouest) |
| orge, avoine, seigle, epeautre, ble_dur | Engrais | 185 / 130 / 135 / 110 / 205 (l.29-33) | Recaler avec la même méthode que le blé (dose N × 1,6 + P/K). Au prix actuel de l'azote, les valeurs actuelles sont probablement 25-40 % trop basses | : | Doses non vérifiées. Pour le blé dur, la seule donnée trouvée est 223 kg N/ha en Centre-Val de Loire (infographie Agreste 2021 : https://draaf.centre-val-de-loire.agriculture.gouv.fr/IMG/pdf/infographie_ble_dur.pdf), ce qui donnerait ≈ 400 €/ha au lieu de 205 | F |
| mais | Engrais, semences, phyto | 225 / 185 / 135 (l.35) | Engrais : à revoir à la hausse (+158 €/ha prévus pour 2027, maïs irrigué). Semences et phyto : non vérifiés | : | Terres Inovia/Réussir 2026 | F |
| pois, feverole | Engrais | 35 / 30 (l.44-45) | Garder (0 N ; P/K seulement). Hausse 2027 sur pois : +50 €/ha | : | Terres Inovia/Réussir 2026 | M |
| pois, feverole, lentille, pois_chiche, lupin, lin, cameline, chanvre, sorgho, millet, sarrasin, vesce, fourragères, couverts | Tous les postes | l.36-57 | **Non vérifiés.** Repère disponible en bio uniquement (Wallonie, AssoBIO) : féverole 2,5 €/kg en semence du commerce contre 0,61 €/kg en semence de ferme triée ; lentille verte 3,7 contre 2 €/kg à 100 kg/ha | : | CRA-W, projet AssoBIO, annexe 7 « bilan économique des cultures associées » (2026) : https://www.cra.wallonie.be/uploads/2026/07/annexe7-assobio-couts-.pdf | F |
| *toutes* | Triage | 12 €/t (l.261) | **20 €/t** pour un trieur-séparateur ; **40 €/t** si un alvéolaire est nécessaire (lentille + cameline, graines de taille proche) | 12-40 €/t | (1) Surcoût des mélanges pour les organismes stockeurs ≈ **22 €/t**, souvent refacturé à l'agriculteur : FranceAgriMer/CERESCO, déc. 2024, récolte 2023 bio : https://www.franceagrimer.fr/sites/default/files/rdd/documents/ETU_COUT_LOGISTIQUE_Grandes%20Cultures_BIOVF_2.pdf ; (2) séparation à façon facturée 12 €/t (Grand Est) : Réussir 2020, https://www.reussir.fr/machinisme/mon-objectif-creer-de-la-plus-value-avec-ma-station-de-triage ; (3) 20 €/t pour un trieur-séparateur, 40 €/t avec alvéolaire : AssoBIO 2026 (Wallonie) | M-H |
| *toutes* | Mécanisation | 115 / 130 (l.264) | **À retirer de la « marge brute »** (voir §4). Si on veut un indicateur après mécanisation, il faut un coût complet de **≈ 300-600 €/ha** (606 €/ha dans la Somme), pas 115 | 256-606 €/ha | La France Agricole (Somme : 606 €/ha, +23 % en 5 ans) : https://www.lafranceagricole.fr/filieres-vegetales/article/890667/troisieme-annee-dans-le-rouge-pour-les-cerealiers ; barème des coûts des opérations culturales 2025, Chambre d'agriculture des Hautes-Alpes (combiné de semis 4 m ≈ 44-61 €/ha par passage, moissonneuse-batteuse ≈ 106-157 €/ha) : https://paca.chambres-agriculture.fr/fileadmin/user_upload/257_chambres_dagriculture_provence-alpes-cote_dazur/CA05/Documents/2025/CA05_2025_materiels_agricoles_couts_operations_culturales.pdf | M |
| *mélange* | Passage de semis supplémentaire | +15 €/ha (130 − 115, l.264) | **+45 à +60 €/ha** si le semis se fait en deux passages et que l'on compte la mécanisation ; 0 € dans une marge brute stricte, sauf si le passage est confié à une entreprise (ETA) | 44-61 €/ha | Barème CA05 2025 (combiné de semis) | M |
| colza associé | Semences des compagnes | Couvert à 0,25 × 45-55 ≈ 12-14 €/ha (l.56-57, l.250) | **+40 à 60 €/ha**, colza semé à **100 %** de sa dose | 40-60 €/ha | Terres Inovia, « Le vrai du faux du colza associé » (Terre-net, ≈ 2022) : https://www.terre-net.fr/colza/amp/article/209718/le-vrai-du-faux-du-colza-associe | M-H |

Coût d'une semence de ferme par rapport à une semence du commerce, d'après AssoBIO 2026 (bio, Wallonie) :
- froment : 0,45 contre 1,2 €/kg ;
- escourgeon : 0,44 contre 1,2 €/kg ;
- pois : 0,59 contre 1,75 €/kg ;
- féverole : 0,61 contre 2,5 €/kg.

La semence de ferme coûte donc 25 à 40 % du prix commercial. En conventionnel, l'écart cité est plutôt d'environ −30 % (Réussir 2017). Le moteur n'a pas de paramètre « semence de ferme », alors que les mélanges sont souvent semés avec des semences de ferme.

## 3. Réalisme des règles de mélange

### 3.1 Doses de semis (`rawWeights` l.169-178 et `itinerary.ts` l.73-99)

- **Céréale + légumineuse**, références Agrobio Bretagne / GAB 56 (fiche « mélanges céréaliers », mise à jour 2015) : https://www.agrobio-bretagne.org/wp-content/uploads/2017/07/FICHE_MELANGES_CEREALIERS_BD.pdf
  - Si l'objectif est la céréale : céréale à **60-70 %** de la dose pure et protéagineux à **≈ 30 %**.
  - Si l'objectif est le protéagineux : protéagineux à **60-70 %** et céréale à **40 %**.
  - Dans le schéma additif des chambres d'agriculture des Pays de la Loire (Prograilive 2020), le pois est à 100 % et la céréale à 30 %.
  - Dans les essais de Picardie (2015), la céréale est à 20-50 % et la féverole à 60 %.
- Le moteur (céréale 0,6, légumineuse 0,45, total 1,05) reste **dans la plage**. Il ne distingue pas l'objectif de production : la légumineuse principale devrait monter à 0,6-0,7 et la céréale descendre à 0,3-0,4.
- **Erreur colza associé** :
  - Le colza (oléagineux) reçoit un coefficient de 0,6, alors qu'il est semé à pleine dose en association avec des légumineuses gélives. `itinerary.ts` l.94 annonce d'ailleurs 80-90 %.
  - Les compagnes ne coûtent que ≈ 12 €/ha dans le modèle, contre 40-60 €/ha selon Terres Inovia.
  - Résultat : les semences d'un colza associé sont sous-estimées d'environ 80-90 €/ha.
- Les bornes [0,25 ; 0,85] (l.250) ne servent à rien, car les poids sont toujours compris entre 0,25 et 0,6.

### 3.2 Réduction d'engrais (l.242, l.255)

| Situation | Moteur | Référence | Source |
|---|---|---|---|
| Blé ou orge + légumineuse récoltée, en conventionnel (fermes DEPHY) | −60 % sur tout le poste engrais | Blé : **jusqu'à −38 %** d'azote | Yan, Munier-Jolain, Martin, Carozzi, *European Journal of Agronomy* 152 (2024) 127036. Résumé : https://agris.fao.org/search/en/records/66e85508cd53c72de2caad4e |
| Colza + légumineuses compagnes | −60 % (100 × 0,6) | **−30 kg N/ha**, soit ≈ −48 €/ha à 1,6 €/kg N. Pas de différence significative de fertilisation selon les fermes DEPHY | Terres Inovia (essais 2011-2014, Terre-net) ; Yan et al. 2024 |
| Mélange sans légumineuse | −18 % (score 30) | **0** : aucun mécanisme connu | : |
| Bas intrants ou bio | : | Association conduite à 0 N, mais la référence pure est alors elle aussi peu fertilisée | Bedoussac (INRAE), DinABio 2013 : https://hal.inrae.fr/hal-02750206v1/file/2013_bedoussac_Resume_DINABIO_3.pdf ; Pelzer et al., *Eur. J. Agron.* 40 (2012) 39-53 (moins de la moitié de l'engrais N par tonne de grain) |

Autres défauts de la réduction d'engrais :
- Elle s'applique aussi au phosphore et à la potasse, que la légumineuse ne remplace pas.
- Elle se calcule sur le coût de l'espèce principale. Si l'espèce principale est déjà une légumineuse (pois : 35 €), l'effet est presque nul, ce qui est cohérent. En revanche, un mélange légumineuse + légumineuse obtient quand même 45 %.

**Proposition :**
- Ne réduire que la part azote : N_cost = dose_N × 1,6 €/kg.
- Plafonner la réduction à **35-40 %** pour une association céréale + légumineuse récoltée en conventionnel.
- Appliquer **−30 kg N** fixe pour le colza associé.
- Appliquer **0** sans légumineuse.

### 3.3 Réduction de phyto (l.243, l.256)

| Situation | Moteur | Référence (Yan et al. 2024, fermes DEPHY) |
|---|---|---|
| Blé ou orge associés | 32-50 % | **−40 à −50 %** : cohérent |
| Pois associé | 32-50 % | **−72 %** : le moteur est trop prudent |
| Colza associé | jusqu'à 50 % | **Non significatif** selon les fermes DEPHY. Terres Inovia donne une économie d'herbicide de 15 à 50 €/ha sans gros problème d'adventices, et 10-15 % d'attaques d'altises et de charançon en moins. Le moteur surestime donc l'économie (soit ≈ 100 €/ha sur 195) |
| Mélange d'une seule famille | 20 % minimum | Aucune référence |

**Proposition :** une table de taux par espèce principale :
- céréale : 0,45 ;
- pois ou féverole : 0,70 ;
- colza : 15-50 €/ha en absolu, soit environ 0,10 ;
- une seule famille botanique : 0.

### 3.4 Triage (l.258-261)

- Le principe est bon : on paie à la tonne, et rien lorsque la compagne est gélive ou valorisée en fourrage.
- Le montant de 12 €/t correspond au bas de fourchette d'une prestation à façon datant de 2020. Le surcoût actuel chez un organisme stockeur est d'environ 22 €/t (FranceAgriMer 2024), et un trieur-séparateur coûte 20 €/t en Wallonie (2026).
- Il faut une valeur différente selon la méthode choisie dans `itinerary.ts` :
  - « Nettoyeur-séparateur plan » : 20 €/t ;
  - « Trieur alvéolaire / table densimétrique » : 40 €/t.
- Selon FranceAgriMer, environ un tiers des organismes stockeurs n'acceptent pas les mélanges. Ce frein mérite d'être signalé dans l'interface.

## 4. Définitions : que doit contenir la « marge brute » ?

- **Marge brute (MB)** : produit brut de la culture (ventes, plus éventuellement les aides couplées) moins les **charges opérationnelles**. Ce sont les charges proportionnelles à l'hectare, directement affectables à la culture : semences, engrais et amendements, produits phytosanitaires. Selon les référentiels, on y ajoute aussi les frais directement liés au lot : énergie d'irrigation, séchage, assurance récolte, « frais de récolte » ou travaux spécifiques par une entreprise, triage, analyses.
  - Exemple : les fiches de la Chambre d'agriculture des Landes 2025-2026 incluent l'assurance (13-73 €/ha) et les « frais de récolte » (≈ 120-140 €/ha) dans les charges opérationnelles.
  - Définition rapportée par Réussir Grandes Cultures (« Analyser son compte de résultat… ») : https://reussir.fr/grandes-cultures/analyser-son-compte-de-resultat-pour-piloter-ses-charges-et-ses-marges
  - **La mécanisation (amortissement, entretien, carburant, main-d'œuvre) n'en fait pas partie** : ce sont des charges de structure.
- **Marge directe** (terme Arvalis rapporté par la presse) : MB + aides découplées − **charges de mécanisation**. Les charges de mécanisation se calculent comme amortissement technique + entretien et location + carburant (Chambre d'agriculture de l'Ain).
- **Marge semi-nette** : je n'ai pas trouvé de définition Arvalis ou chambre d'agriculture publiée. Je ne l'utilise pas, faute de source.
- **Marge nette** : on affecte toutes les charges de l'exploitation (fermage, main-d'œuvre, frais généraux) à chaque culture.

**Conséquences pour TERRA :**
1. Pour rester une « marge brute », il faut **retirer les 115/130 €/ha de mécanisation** (l.264, l.267). En compensation, il faut inclure le triage, qui est une vraie charge opérationnelle propre au mélange. Si le second passage de semis est confié à une entreprise, il peut entrer comme « travaux par tiers ».
2. Si l'on veut montrer l'effet d'un passage en plus, il faut afficher une **« marge directe »** séparée, avec un coût de mécanisation complet (≈ 300-600 €/ha) et +45-60 €/ha par passage de semis supplémentaire. Le montant actuel de 115 €/ha ne correspond à aucune définition : il est trop élevé pour une marge brute et beaucoup trop bas pour une marge directe.
3. Il faut dater et sourcer `CROP_ECONOMICS` (l.24-26). Le commentaire actuel cite des sources générales sans année de charges.
4. Hors de mon périmètre, mais visible au passage : le prix du blé (215 €/t, l.28) est élevé.
   - Arvalis-Unigrains prévoit ≈ 165 €/t (± 15) pour 2025.
   - Le référentiel CRIT Grand Est retient 160-220 €/t en avril 2025 : https://draaf.grand-est.agriculture.gouv.fr/IMG/pdf/crit_16_avril_2025___annexe_2___referentiel_des_prix_crit_2025.pdf

## 5. Limites

- Je n'ai trouvé aucun référentiel national 2025-2026 de marges brutes par culture pour le blé, le maïs, l'orge et les protéagineux. Les observatoires Arvalis-Unigrains et Terres Univia ne sont pas publics par poste.
- Plusieurs PDF de chambres d'agriculture sont inaccessibles (erreur 404) ou protégés contre les robots (HAL INRAE).
- Les doses d'azote par culture, autres que celle du blé tendre, ne sont pas vérifiées.


## Annexe D : réalisme des associations (LER)

### 4 : Réalisme agronomique des associations (LER, répartition des espèces, azote, protéines)

Date : 2026-12-06. Analyse en lecture seule de `La-linea/Recommendation/` (`data/associations.json`,
`economics.ts`, `matcher.ts`, `itinerary.ts`). Aucune modification du dépôt.

Avertissement sur les sources : plusieurs sites (HAL/INRAE, Springer, PMC, wikis CE) bloquent la lecture
automatique. Les chiffres ci-dessous viennent des résumés ou des notices lus via la recherche web. Quand un
chiffre n'a pas pu être vérifié dans le texte intégral, c'est indiqué. Aucune source n'a été inventée. Les
valeurs proposées marquées « à calibrer » sont des propositions d'ordre de grandeur, pas des valeurs publiées.

---

## 1. Ce que fait le code (comment le LER devient un rendement par espèce)

1. `associations.json` ne contient **ni parts d'espèces ni LER partiels** : seulement `estimated_ler {min,max}`,
   les rôles (texte libre), la disposition, des raisons et des sources nommées sans référence précise.
2. `matcher.ts` : `lerMid = (min+max)/2`. Il entre dans la note : `lerScore = (lerMid − 1,05)/0,35 × 100`
   (pondéré 10 à 30 % selon l'objectif) et un bonus `min(10, (lerMid − 1) × 20)` si les espèces sont adaptées.
   Les scores de synergie (`scoreSynergies`) sont **génériques** (calculés sur les attributs des plantes, pas
   sur des données d'essai) : `nitrogen_facilitation` = 100 si légumineuse + espèce exigeante, 75 si
   légumineuse seule, 30 sinon ; `pest_protection` = 40 + 25 × (familles − 1) + 30 si rôle push-pull.
3. `economics.ts`, `estimateAssociationEconomics` :
   - **Poids par espèce** (`rawWeights`) déduits du rôle et de la catégorie, pas des données :
     rôle contenant « gélive » ou « couvre-sol », ou catégorie `couvert` → 0,25 ; céréale ou oléagineux → 0,60 ;
     légumineuse → 0,45 ; tout le reste (légumes, aromatiques) → 0,50.
   - **Espèce récoltée** si son rôle ne contient pas « gélive » et si `harvestedForGrain` est vrai dans
     `CROP_ECONOMICS` ; une espèce absente de cette table prend un `fallbackCropRef` par catégorie. Le repli
     `default` (légumes **et aromatiques/fleurs**) vaut 140 q/ha à 380 €/t et est compté comme récolté.
   - `share_i = poids_i / Σ poids des espèces récoltées`.
   - **Rendement en mélange** : `mixYield_i = pureYield_i × share_i × lerMid`, où `pureYield_i` = rendement
     Agreste de référence × facteur régional × rétention en eau FAO-33 × facteur sol/relief.
     Autrement dit, le LER partiel attribué à chaque espèce vaut `share_i × lerMid` et la somme des LER
     partiels vaut toujours `lerMid`.
   - **Conséquence clé** : quand la compagne n'est pas récoltée (gélive, trèfle, phacélie, lotier, trèfle
     violet), la culture principale reçoit `share = 100 %`, donc **un LER partiel égal au LER total**
     (ex. colza à 1,185 × son rendement pur, chanvre à 1,205 ×, ray-grass à 1,25 ×, sarrasin à 1,275 ×).
   - **Économies d'intrants** : `nSaving = min(62 %, nitrogen_facilitation/100 × 0,6)` appliqué à l'engrais de
     la culture principale (donc **60 %** dès qu'il y a une légumineuse et une espèce exigeante, 45 % sinon) ;
     `pSaving = min(52 %, pest_protection/100 × 0,5)` (32 à 50 %). Aucun lien avec le niveau de rendement :
     le rendement pur de référence (conduite conventionnelle fertilisée) est gardé intact.
   - **Aucun effet protéine** : le prix de la céréale est le même en pur et en mélange.
   - Densités (`itinerary.ts`) : céréale 60-70 % de la dose pure + légumineuse 45-55 % (additif ≈ 110 %).

### Parts obtenues par le code (LER partiels et part de légumineuse dans le grain)

Calcul sur les rendements de référence de `CROP_ECONOMICS`, avant facteurs régionaux, eau et sol (qui
modifient peu le rapport entre espèces).

| Association | LER partiel céréale / principale | LER partiel compagne(s) | Récolte en mélange (q/ha) | Part de légumineuse dans le grain |
|---|---|---|---|---|
| ble_feverole | 0,71 | 0,53 | 51 blé + 19 féverole | 27 % |
| orge_pois | 0,72 | 0,54 | 49 + 20,5 | 30 % |
| ble_lentille | 0,69 | 0,52 | 50 + 7,3 | 13 % |
| seigle_pois | 0,69 | 0,52 | 37 + 20 | 35 % |
| ble_dur_pois_chiche | 0,70 | 0,53 | 41 + 9 | 18 % |
| epeautre_lentille | 0,70 | 0,52 | 32 + 7,3 | 18 % |
| avoine_lupin | 0,69 | 0,52 | 36 + 15 | 29 % |
| cameline_lentille | 0,71 | 0,54 | 11,4 + 7,6 | 40 % |
| tournesol_soja | 0,67 | 0,51 | 17 + 15 | 47 % |
| sorgho_soja | 0,69 | 0,51 | 44 + 15 | 25 % |
| avoine_vesce / seigle_vesce | 0,87 | 0,36 (vesce en grain à 42 q/ha pur) | ≈ 45-47 + 15 | 24-25 % |
| colza_feverole_trefle | **1,185** (colza seul) | 0 | : | : |
| chanvre_trefle_blanc | **1,205** | 0 | : | : |
| sarrasin_phacelie_trefle | **1,275** (sarrasin grain) | 0 | : | : |
| ray_grass_trefle_violet | **1,255** (ray-grass seul) | 0 | : | : |
| lotier_ray_grass_trefle | **1,25** (ray-grass seul) | 0 | : | : |
| luzerne_dactyle | 0,64 | 0,64 | ≈ 61 + 52 q MS | : |
| trois_soeurs | maïs 0,62 | haricot 0,47 ; courge 0,26 | | |
| tomate_basilic_oeillet | tomate 0,43 | **basilic 0,43 ; œillet d'Inde 0,43** (valorisés comme légumes) | | |
| courgette_haricot_capucine | **courgette 0,26** | haricot 0,47 ; **capucine 0,52** (premier poste de revenu) | | |
| fraise_bourrache_ail | fraise 0,41 | **bourrache 0,41** ; ail 0,41 | | |
| aubergine_poivron_basilic | 0,40 / 0,40 | basilic 0,40 | | |

Remarque : par hasard, les poids 0,60 / 0,45 donnent pour les couples céréale + pois/féverole une part de
légumineuse dans le grain de 27-35 %, ce qui est dans l'ordre de grandeur courant des associations à
dominante céréale. En revanche, ces parts sont **fixes** : la littérature montre qu'elles dépendent fortement de
l'azote, de la densité et de l'année (voir §2).

---

## 2. Repères publiés (France / Europe tempérée)

| Repère | Valeur publiée | Source |
|---|---|---|
| LER moyen, méta-analyse mondiale | 1,30 (IC 95 % 1,27-1,32) | Martin-Guay et al. 2018, *Sci. Total Environ.* 615:767-772 : https://www.pubmed.gov/28992501/ |
| Économie de terre, 226 essais | −19 % de surface pour la même production (2 espèces) ; en moyenne ≈ 4 % **sous** la meilleure culture pure en grain (pas de surproduction transgressive) | Li et al. 2023, *PNAS* (doi 10.1073/pnas.2201886120) : https://www.inrae.fr/en/news/using-intercropping-systems-sustainable-global-agricultural-production ; https://wur.nl/en/newsarticle/the-productive-performance-of-intercropping.htm |
| Effet du décalage temporel | LER croît avec la différenciation temporelle, mais seulement pour les mélanges C3/C4 | Yu et al. 2015, *Field Crops Res.* 184:133-144 : https://hal.archives-ouvertes.fr/hal-01536543 (page bloquée ; résumé via recherche) |
| Céréale-légumineuse, Europe bio, 58 essais | Grain : 0,33 vs 0,27 kg/m² (moyenne des purs) ; protéine céréale 11,1 % vs 9,8 % ; marge 702 vs 577 €/ha. LER moyen 1,27 cité pour ce jeu de 58 essais dans une présentation INRAE (non vérifié dans le texte intégral) | Bedoussac et al. 2015, *Agron. Sustain. Dev.* 35:911-935 : https://orgprints.org/id/eprint/41567 |
| Effet de l'azote | La fertilisation N réduit la part de légumineuse dans le grain et son LER partiel ; LER partiel de la légumineuse > 0,5 dans seulement 53 % des cas ; LER légumineuse généralement < LER céréale | Pelzer et al. 2014, *Agron. J.* : https://hal.archives-ouvertes.fr/hal-01173352 (chiffre 53 % via fiche de synthèse CE) |
| Idem (méta-analyse) | Le rendement relatif de la céréale augmente et celui de la légumineuse baisse avec la dose d'azote ; atténué si la légumineuse est semée avant | Yu et al. 2016 : https://hal.archives-ouvertes.fr/hal-01532678 (revue à vérifier) |
| Blé dur-pois d'hiver, Sud-Ouest | Jusqu'à +19 % (rendement) et +32 % (N) sans N ou avec N tardif ; **moins efficace à forte dose d'N** ; protéine du blé +14 % (relatif) ; fixation du pois 88 % vs 58 % | Bedoussac & Justes 2010, *Plant Soil* 330:19-35 : https://hal.inrae.fr/hal-02666583 |
| Blé-pois, bas intrants, France | ≈ 4,5 t/ha quelle que soit la dose d'engrais ; protéine et marge maintenues | Pelzer et al. 2012, *Eur. J. Agron.* 40:39-53 : https://hal.archives-ouvertes.fr/hal-01019458 |
| Orge-pois, 5 pays dont la France, bio | LER ≈ 1,4 à floraison, ≈ 1,3 à maturité ; orge dominante pour l'N du sol | Hauggaard-Nielsen et al. 2009, *Field Crops Res.* 113:64-71 : https://research.aber.ac.uk/en/publications/pea-barley-intercropping-for-efficient-symbiotic-n-2-fixation-soi/ |
| Féverole en mélange (Pays-Bas, conventionnel) | Féverole l'espèce la plus compétitive, LER partiel élevé au détriment du blé/pois ; LER 1,14-1,22 en 2018 | Essai « species combinability », *Field Crops Res.* 2023 (WUR) : https://edepot.wur.nl/585476 (PDF non lisible ici ; chiffres via résumé de recherche) |
| Arvalis, céréales-protéagineux | Céréale +0,5 à 1 point de protéine ; adventices ÷ 2 à 5 ; teneur en protéagineux de la récolte peut varier d'un facteur 10 d'une année à l'autre | Arvalis via Terre-net (2020, maj. 2024) : https://www.terre-net.fr/observatoire-technique-culturale/strategie-technique-culturale/article/les-multiples-interets-des-associations-cereales-proteagineux-217-171780.html |
| Lentille-blé de printemps, bio, Sud-Ouest | Grain total 1,91 vs 1,57 t/ha (moyenne des purs) ; lentille 1,06 t/ha en mélange vs 1,61 en pur ; verse de la lentille très réduite ; récolte mécanique 75 % vs 50 % ; blé conseillé à **15-20 % de sa densité**, lentille à pleine densité | Viguier et al. 2018, *Agron. Sustain. Dev.* 38:39 : https://hal.inrae.fr/hal-02733713 |
| Colza associé (Terres Inovia) | Dose d'azote de printemps réduite de **30 uN** ; compagnes conseillées : lentille, fenugrec, gesse, trèfle d'Alexandrie ; vesce et féverole peuvent gêner si elles ne gèlent pas ; semences +40 à 60 €/ha | https://www.terre-net.fr/colza/amp/article/209718/le-vrai-du-faux-du-colza-associe |
| Colza associé, rendement | Gain de 0 à 5 q/ha selon Terres Inovia Bourgogne-Franche-Comté (chiffre trouvé dans les résultats de recherche ; document exact non vérifié, voir fiches Chambre de l'Ain : https://ain.chambres-agriculture.fr/fileadmin/user_upload/Auvergne-Rhone-Alpes/111_Extr-Ain_img/Pages_thematiques/Cultures/ColzasAssocies_melangelegumineuses2019.pdf) | : |
| Prairies multi-espèces, Europe | Mélange / meilleure monoculture = 1,18 (surproduction transgressive sur ≈ 60 % des sites) | Finn et al. 2013, *J. Appl. Ecol.* 50:365-375 : https://research.aber.ac.uk/en/publications/ecosystem-function-enhanced-by-combining-four-functional-types-of/ |
| Luzerne-dactyle | Association +11 à 18 % vs luzerne pure (toutes coupes) | Chambre d'agriculture Hauts-de-France : https://old-hautsdefrance.chambres-agriculture.fr/fileadmin/user_upload/National/FAL_commun/publications/Hauts-de-France/Dacyle_luzerne_Fiche_2.pdf |
| Cameline-lentille | La cameline sert de tuteur à la lentille (pratique en bio) ; associée, elle est semée à faible densité et son rendement est souvent inférieur au pur | Guide cameline Terres Inovia 2024 : https://www.germineo.com/storage/cms/FT%20-%20Semences%20Ol%C3%A9agineux,%20prot%C3%A9agineux/CAMELINE-2024-Guide-culture-TERRES-INOVIA.pdf |
| Pois d'hiver en bio | Reste peu recommandé en bio même en association (maladies) | PROGRAILIVE 2020, Chambres Pays de la Loire : https://rd-pays-de-la-loire.chambres-agriculture.fr/fileadmin/user_upload/National/FAL_commun/publications/Pays_de_la_Loire/2020/2020_PROGRAILIVE_Fiche_technique_Bio_Pois_Hiver.pdf |
| Maïs-haricot (Allemagne, ensilage) | Rendement MS inférieur ou proche du maïs pur ; protéine de l'ensilage plus élevée (81 vs 72 g/kg) | Farmers Weekly (rapporte Jilg et al. 2020) : https://www.fwi.co.uk/livestock/beef/how-growing-maize-with-beans-can-improve-silage-quality |
| Trois sœurs | LER > 1 dans les essais nord-américains, mais **haricot et courge rendent beaucoup moins** qu'en pur ; maïs peu affecté ; courge meilleure en pur ; rendement par heure de travail meilleur en pur | Journal of Ethnobiology 30(1) : https://bioone.org/journals/Journal-of-Ethnobiology/volume-30/issue-1/0278-0771-30.1.52/Estimating-Productivity-of-Traditional-Iroquoian-Cropping-Systems-from-Field-Experiments/10.2993/0278-0771-30.1.52.full ; *Plants People Planet* 2025 : https://doaj.org/article/663da9efc106471984dadf3436c028eb |
| Tomate-basilic | Résultats contradictoires : en bio (KU Leuven) le rendement de la tomate baisse jusqu'à 64 % avec basilic ; tomate-laitue LER 1,3, tomate-haricot 1,2 ; une étude éthiopienne donne au contraire +15 % de tomate | https://lirias.kuleuven.be/1066956 ; étude éthiopienne : https://repository.ju.edu.et/handle/123456789/740 (attribution à vérifier) |
| Carotte-oignon (et non poireau) | Moins de mouche de la carotte et de thrips en mélange ; **aucun LER carotte-poireau publié trouvé** | Uvah & Coaker 1984 : https://agris.fao.org/search/en/records/65df81c463b8185d9cad0af2 (notice à vérifier) |
| Blé dur-pois chiche | Peu de données européennes ; une étude (probablement Algérie) donne +11 % de grain et d'N en mélange, blé plus compétitif en climat sec | https://hal.inrae.fr/hal-03281433v1/file/2021_Ouaret_agronomy-11-01225.pdf (attribution via résumé de recherche, non vérifiée) |

---

## 3. Tableau par association

Légende confiance : **A** = sources françaises ou européennes directes ; **B** = littérature indirecte
(autre couple d'espèces, autre climat) ; **C** = aucune donnée trouvée, valeur du code non étayée.

| id | LER du code | LER publié (fourchette) | Part des espèces : code vs littérature | Source(s) | Conf. | Correction proposée |
|---|---|---|---|---|---|---|
| ble_feverole | 1,15-1,32 (mid 1,235) | ≈ 1,1-1,3 pour céréale-légumineuse en Europe ; 1,14-1,22 en conditions conventionnelles NL | Code : 73 % blé / 27 % féverole en grain. Littérature : la féverole est souvent l'espèce **dominante** (LER partiel élevé, blé pénalisé) ; part très variable selon l'année | Bedoussac 2015 ; edepot.wur.nl/585476 ; Arvalis/Terre-net | B | Garder 1,10-1,25. Ne pas fixer la part : prévoir une fourchette (féverole 25-50 %). Supprimer « meilleure tenue à la verse » (non étayé pour ce couple). |
| orge_pois | 1,18-1,35 | ≈ 1,3 à maturité (orge-pois bio, 5 pays dont la France) | Code : 70 / 30. Cohérent avec une orge dominante ; part de pois plus faible si N apporté | Hauggaard-Nielsen 2009 ; Pelzer 2014 | A | LER 1,15-1,30 en bas intrants ; réduire vers 1,05-1,15 si conduite fertilisée (voir §4). |
| colza_feverole_trefle | 1,12-1,25 | Pas un LER : la compagne n'est pas récoltée. Gain de rendement du colza 0 à 5 q/ha (≈ 0-14 % sur 35 q) | Code : colza à **118,5 %** de son rendement pur. Réaliste : 100-105 %. Le trèfle blanc pérenne n'est pas une compagne de colza associé citée par Terres Inovia (lentille, fenugrec, gesse, trèfle d'Alexandrie) ; la féverole peut ne pas geler | Terres Inovia via Terre-net ; Chambre de l'Ain | A | Remplacer le LER par un « gain sur la culture principale » de 1,00-1,08. Économie d'azote = 30 uN (≈ 15-20 % de la dose), pas 60 %. Remplacer trèfle blanc par une compagne gélive. |
| avoine_vesce | 1,16-1,30 | Pas de LER en grain trouvé pour la France ; le code lui-même le décrit comme « fourrage ou couvert productif » | Code : avoine **à 87 % de son pur** + vesce en grain à 42 q/ha pur (rendement de vesce grain très élevé) vendue 155 €/t | : | C | Traiter comme fourrage (t MS/ha) ou comme couvert non récolté. Si grain : LER 1,05-1,20 à calibrer, vesce en grain bien plus faible. |
| ble_lentille | 1,14-1,28 | ≈ 1,2 avant récolte (1,91 vs 1,57 t/ha) ; bénéfice surtout via la récolte mécanique (75 % vs 50 %) | Code : **blé dominant** (50 q blé + 7 q lentille). Réel : **lentille culture principale** à pleine densité, blé à 15-20 % ; lentille ≈ 0,66 de son pur, blé ≈ 0,5-0,6 | Viguier 2018 | A | Inverser les rôles : lentille principale, blé « tuteur ». LER 1,10-1,25. Utiliser un rendement de blé de **printemps** (le code prend le blé tendre d'hiver 72 q/ha alors que la disposition dit « semis de printemps »). Valoriser la verse réduite (taux de récolte). |
| seigle_pois | 1,15-1,28 | Aucune donnée spécifique trouvée | Code : 65 / 35. Seigle très haut et compétitif : part de pois probablement plus faible (non chiffré) | : | C | LER 1,05-1,20 à calibrer ; marquer « non documenté ». |
| tournesol_soja | 1,12-1,24 | Aucun essai européen trouvé | Code : 53 / 47. Maturités et hauteurs différentes ; en bandes il s'agit de deux récoltes séparées | : | C | Marquer expérimental ; LER 1,00-1,10 tant que rien n'est publié. |
| trois_soeurs | 1,25-1,45 (le plus haut du jeu) | LER > 1 en Amérique du Nord, mais haricot et courge très pénalisés ; maïs-haricot en Allemagne = ensilage, rendement ≤ maïs pur | Code : maïs 0,62, haricot 0,47, courge 0,26 de leurs purs. Littérature : maïs proche de 1, compagnes faibles. Système manuel, non mécanisable en grande culture | Ethnobiology ; Plants People Planet 2025 ; Farmers Weekly | B | Limiter au maraîchage / petite surface. LER 1,05-1,25. Partiels : maïs ≈ 0,9, haricot et courge faibles (à calibrer). |
| tomate_basilic_oeillet | 1,20-1,38 | Tomate-basilic : de « tomate −64 % » (bio, KU Leuven) à LER 1,9 (Éthiopie) | Code : 3 × 0,43 ; **basilic et œillet d'Inde valorisés comme légumes** (140 q/ha à 380 €/t). L'œillet d'Inde est une plante de service, non vendue | KU Leuven ; Jimma (à vérifier) | B | Œillet d'Inde non récolté (revenu 0). Basilic : revenu propre, petite surface. Tomate ≈ 0,9-1,0 de son pur. LER retenu ≈ 1,0-1,2. |
| carotte_poireau | 1,18-1,32 | Pas de LER carotte-poireau trouvé ; effet répulsif montré pour carotte-**oignon** | Code : 50 / 50 | Uvah & Coaker 1984 | C | Garder l'association pour l'argument ravageurs, LER ≈ 1,0-1,15 « non documenté ». |
| chou_laitue_trefle | 1,22-1,36 | Pas de valeur vérifiée ; la source « Science Advances 2020 » n'a pas pu être identifiée | Code : chou 0,65, laitue 0,65 ; trèfle non récolté (correct) | : | C | Préciser la référence exacte ou retirer. Un paillage vivant de trèfle concurrence souvent le chou (à vérifier) ; LER ≈ 1,0-1,2. |
| carotte_radis | 1,15-1,28 | Pas de valeur trouvée | Code : radis = 50 % de la valeur, au même rendement que la carotte (140 q/ha) | : | C | Radis = culture marqueur, faible part du revenu ; LER ≈ 1,0-1,1 ; part radis 10-20 %. |
| ble_dur_pois_chiche | 1,16-1,30 | +11 % (grain et N) dans une étude méditerranéenne (probablement Algérie) ; pas de donnée française trouvée | Code : 82 / 18 ; blé plus compétitif en sec, cohérent | Ouaret 2021 (à vérifier) | B | LER 1,05-1,15. |
| epeautre_lentille | 1,15-1,29 | Aucune donnée spécifique ; par analogie avec blé-lentille ≈ 1,2 | Code : épeautre dominant (82 / 18). Même problème que blé-lentille : en pratique la lentille est principale | Viguier 2018 (analogie) | B | Mêmes corrections que ble_lentille. |
| sorgho_soja | 1,14-1,26 | Pas d'essai européen trouvé ; le couple C4/C3 est en principe favorable (Yu 2015) | Code : 75 / 25 | Yu 2015 (principe) | C | LER 1,00-1,15, marquer expérimental. |
| avoine_lupin | 1,15-1,28 | Aucun LER européen trouvé pour avoine-lupin blanc (ReMIX cite lupin **bleu**-avoine) | Code : 71 / 29 | : | C | LER 1,05-1,20 à calibrer. |
| cameline_lentille | 1,18-1,32 | Pas de LER chiffré ; Terres Inovia : cameline tuteur à faible densité, rendement inférieur au pur | Code : **cameline principale** (0,71) + lentille 0,54. Réel : lentille principale, cameline secondaire | Terres Inovia 2024 | B | Inverser les rôles : lentille ≈ 0,8-0,9, cameline ≈ 0,2-0,4 (à calibrer) ; LER 1,05-1,20. |
| luzerne_dactyle | 1,20-1,35 | Association +11 à 18 % vs luzerne pure ; mélanges prairiaux ≈ 1,18 × meilleure monoculture | Code : +19 % vs luzerne pure, cohérent | Chambre HdF ; Finn 2013 | A | Garder, éventuellement 1,10-1,25. Exprimer en t MS/ha. |
| ray_grass_trefle_violet | 1,18-1,33 | Prairies : ≈ 1,18 (Finn 2013) | Code : trèfle violet **non compté** (repli `couvert` → non récolté) mais ray-grass gonflé à 125 % de son pur | Finn 2013 | B | Compter le trèfle violet comme fourrage récolté et répartir (≈ 50 / 50 en MS au début). |
| sarrasin_phacelie_trefle | 1,20-1,35 | Sans objet : c'est un couvert d'interculture / jachère fleurie | Code : **sarrasin vendu en grain à 127,5 % de son pur** (≈ 23 q × 580 €/t) | : | A (sur le principe) | Mettre revenu 0 (couvert) ou, si récolté, sarrasin ≤ son pur. Ne pas appliquer de LER. |
| chanvre_trefle_blanc | 1,15-1,26 | Pas de donnée trouvée ; trèfle sous-semé non récolté | Code : chanvre à **120 %** de son pur | : | C | Chanvre à 95-100 % de son pur ; bénéfice = couverture du sol, pas de rendement. |
| aubergine_poivron_basilic | 1,15-1,28 | Pas de donnée trouvée | Code : basilic = 1/3 du revenu au prix d'un légume | : | C | Basilic à part (aromatique, petite surface) ; LER ≈ 1,0-1,1. |
| courgette_haricot_capucine | 1,18-1,32 | Pas de donnée trouvée | Code : **capucine 42 %**, haricot 38 %, **courgette 21 %** (car rôle « couvre-sol » → poids 0,25). La capucine est une plante piège, non vendue | : | A (sur le principe) | Capucine non récoltée ; courgette principale ; corriger le mot-clé « couvre-sol » qui pénalise une culture vendue. |
| fraise_bourrache_ail | 1,16-1,30 | Pas de donnée trouvée | Code : bourrache = 1/3 du revenu au prix d'un légume | : | A (sur le principe) | Bourrache non récoltée ; fraise ≈ 0,9-1,0 ; ail en complément. |
| betterave_oignon_laitue | 1,18-1,30 | Pas de donnée trouvée | Code : 40 / 40 / 20 | : | C | LER ≈ 1,0-1,15, « non documenté ». |
| panais_poireau_mache | 1,18-1,32 | Pas de donnée trouvée | Code : 40 / 40 / 20 | : | C | Idem. |
| lotier_ray_grass_trefle | 1,18-1,32 | Prairies ≈ 1,18 (Finn 2013) | Code : lotier et trèfle blanc **non comptés**, ray-grass à 125 % | Finn 2013 | B | Compter le mélange comme un fourrage unique (t MS/ha) avec un gain de 1,05-1,20. |
| seigle_vesce | 1,16-1,30 | Pas de LER en grain trouvé ; typiquement méteil fourrager / couvert | Code : seigle à 87 % + vesce grain 42 q/ha | : | C | Comme avoine_vesce : fourrage ou couvert. |

---

## 4. Points transversaux

### 4.1 LER et niveau d'azote (incohérence la plus importante en grandes cultures)
- Le LER > 1 des associations céréale-légumineuse est obtenu surtout **à bas niveau d'azote** : Bedoussac &
  Justes 2010 (« moins efficace à forte dose d'N »), Pelzer 2014 et Yu 2016 (l'N augmente la part de céréale et
  fait chuter celle de la légumineuse). Pelzer 2012 : ≈ 4,5 t/ha quelle que soit la dose.
- Le code fait l'inverse d'une hypothèse cohérente : il garde le rendement pur **conventionnel fertilisé**
  (blé 72 q/ha), le multiplie par le LER, **et** retire 60 % de l'engrais. Il additionne donc le gain d'un
  système bas intrants et le rendement d'un système intensif.
- Correction : deux régimes. (a) Bas intrants / bio : LER 1,15-1,30, engrais réduit fortement, rendement de
  référence bas intrants (≈ −15 à −30 % du conventionnel, à calibrer). (b) Conventionnel fertilisé : LER
  ≈ 1,0-1,1, économie d'engrais limitée.

### 4.2 Économie d'azote
- Colza associé : Terres Inovia chiffre **30 uN** de réduction (≈ 15-20 % d'une dose de 150-180 uN), le code
  applique **60 %**.
- Céréale-légumineuse : réduire la dose est la pratique (souvent 0 à 50 uN), mais l'effet doit être relié au
  rendement (voir 4.1).
- Avoine, seigle, épeautre (`nitrogen_demand: faible`) + légumineuse : le code donne 45 % d'économie sur un
  poste engrais déjà bas ; peu d'impact mais non étayé.

### 4.3 Prime protéine du blé (absente du code)
- Publié : +0,5 à 1 point (Arvalis), 11,1 % vs 9,8 % (Bedoussac 2015), +14 % en relatif pour le blé dur
  (Bedoussac & Justes 2010).
- Le code ne valorise pas ce gain. Proposition : +0,5 à 1 point de protéine sur la céréale associée et une
  grille de prix par teneur (à définir avec les données de prix ; hors périmètre de cette note).

### 4.4 Verse
- Seule réduction chiffrée trouvée : la **lentille** (Viguier 2018 : verse très réduite, récolte mécanique 75 %
  vs 50 %). Pour le pois, l'« effet tuteur » de la céréale est décrit par Arvalis sans chiffre.
- « Meilleure tenue à la verse » pour blé + féverole n'est pas étayé : à retirer ou à sourcer.
- Le code ne modélise pas la verse ; le gain lentille devrait passer par un taux de récolte (0,5 → 0,75).

### 4.5 Associations à revoir en tant que « mélange récolté »
1. **Plantes de service comptées comme légumes** : œillet d'Inde, capucine, bourrache (et basilic au prix
   d'un légume). Cause : catégorie `aromatique` absente de `fallbackCropRef` → repli `default` 140 q/ha ×
   380 €/t, récolté. Dans courgette_haricot_capucine, la capucine devient le premier revenu.
2. **Mot-clé « couvre-sol »** : la courgette (vendue) est réduite au poids 0,25 parce que son rôle est
   « couvre-sol productif ».
3. **Couverts traités comme cultures de vente** : sarrasin_phacelie_trefle (sarrasin grain à 127,5 %),
   avoine_vesce et seigle_vesce (vesce grain à 42 q/ha), chanvre_trefle_blanc (chanvre à 120 %).
4. **Compagnes non récoltées → LER entier sur la culture principale** (colza, chanvre, ray-grass, sarrasin) :
   un LER > 1 sur une seule espèce est une surproduction transgressive, rare (Li 2023 : en moyenne les mélanges
   restent ≈ 4 % sous la meilleure culture pure).
5. **Prairies** : trèfle violet, lotier, trèfle blanc tombent dans le repli `couvert` (non récolté) alors qu'ils
   font partie du fourrage récolté.
6. **Rôles inversés** : blé-lentille, épeautre-lentille et cameline-lentille sont, en pratique, des cultures de
   lentille avec un tuteur à faible densité.
7. **Sources nommées sans référence** : « ReMIX H2020 », « ITAB », « Arvalis », « Science Advances 2020 » sont
   cités pour chaque association sans document précis ; plusieurs couples (tournesol-soja, sorgho-soja,
   avoine-lupin, seigle-pois, tous les couples maraîchers) n'ont aucune donnée publiée trouvée.

### 4.6 Correction structurelle proposée (à valider avec l'équipe, `Recommendation/` n'a pas été modifié)
- Ajouter dans `associations.json`, par espèce : `partial_ler {min,max}`, `harvested: true|false`,
  `system: "grain" | "fourrage" | "couvert" | "maraichage"`, et `n_regime: "bas_intrants" | "conventionnel"`,
  plus une vraie référence (auteur, année, URL) par association.
- `mixYield_i = pureYield_i × partial_ler_i`, sans renormalisation par des poids génériques.
- Pour une compagne non récoltée : `partial_ler` de la principale ≤ 1,05 et revenu de la compagne = 0.
- Ajouter `aromatique` / plante de service au repli avec `harvestedForGrain: false`.
- Afficher un niveau de confiance (A/B/C ci-dessus) dans l'interface pour les associations sans données.


## Annexe E : audit de la logique du moteur

### Audit 5 : bugs de logique et mécanismes irréalistes du moteur

Périmètre : `Recommendation/` (economics, matcher, suitability, waterBalance, itinerary, rotation, climateProjection, data/*.json), en lecture seule, branche `feat/carte-3d` (commit 45eb9d0).
Les valeurs de référence (rendements, prix, charges) ne sont pas jugées ici : seulement la façon dont le code les utilise.

**Remarque** : `programme2/` (evaluate.ts, profile.ts) n'existe ni dans ce dépôt ni dans son historique git (`git log --all -- programme2/` est vide). Le seul « profile.ts » présent est `Soildata/profile.ts`. Il n'a donc pas été audité.


---

## 0. Top 3 obtenus sur les 5 profils (objectif « rendement »)

| Profil (précédent) | Top 3 actuel | Avis agronomique |
|---|---|---|
| Beauce, limon profond (blé) | tournesol+soja 69, orge+pois 57, épeautre+lentille 47 | Partiellement sensé. Le **colza associé** (féverole gélive + trèfle), tête de rotation n° 1 après un blé en Beauce, **est exclu à tort** (§1). Un soja en sec à 235 mm de déficit en n° 1 n'est pas crédible. |
| Bretagne, pH 5,9 (maïs) | **couvert mellifère sarrasin+phacélie+trèfle** 74, seigle+vesce 73, tournesol+soja 70 | Peu sensé. En objectif « rendement », un couvert d'interculture arrive en n° 1 (§7). Tournesol+soja en Ille-et-Vilaine est marginal. Le blé ou le méteil après maïs, succession standard, est écrasé (§5). |
| Sud-Ouest sec, argilo-calcaire (tournesol) | blé dur+pois chiche 75, épeautre+lentille 64, blé+féverole 63 | Sensé. |
| Alsace, lœss (maïs) | orge+pois 57, blé dur+pois chiche 50, épeautre+lentille 47 | Peu sensé. Blé dur+pois chiche en Alsace (70 j de gel) n'est pas crédible. Colza associé exclu (§1). Maïs et soja pénalisés à tort (§6). |
| Montagne 950 m, acide, pente 9 % (prairie) | ray-grass+trèfle violet 83, seigle+vesce 71, seigle+pois 71 | Sensé. Lotier+ray-grass+trèfle, tout aussi pertinent, est exclu (§1). |

Avec les correctifs §1, §5 et §6 simulés (`run3.ts`), le colza associé passe 1er en Alsace (75) et 3e en Beauce (70). Il est pénalisé en Beauce par un colza en 2024, ce qui est voulu. Le seigle et le méteil remontent en Bretagne. Restent aberrants : blé dur+pois chiche en Bretagne et en Alsace (§19).

---

## Problèmes classés par priorité

### P1. Gros impact sur le classement ou sur les €/ha affichés

#### 1. Une association de deux espèces de la même famille est rejetée : 3 associations sur 28 ne sortent jamais
`Recommendation/matcher.ts:46-53` (appelé l. 139-146).
Toutes les Fabacées ont `incompatible_families: ["Fabaceae"]`, et `trefle_blanc` aussi. Ce champ sert à la rotation (ne pas faire suivre deux légumineuses), mais le matcher l'applique *à l'intérieur* d'une association.
- Entrée : n'importe quel profil.
- Sortie fausse : `colza_feverole_trefle` (féverole × trèfle), `lotier_ray_grass_trefle` (lotier × trèfle) et `aubergine_poivron_basilic` (deux Solanacées) sont toujours écartés (`dbg.ts` : CONFLICT).
- Impact : le colza associé à des légumineuses gélives, l'association la plus répandue en France, n'est jamais proposé. En Beauce, sa marge chiffrée serait de 1 507 €/ha (contre 701 €/ha pour le n° 1 actuel).
```diff
 function areIncompatible(a: PlantSpec, b: PlantSpec): boolean {
   return (
     a.incompatible_ids.includes(b.id) ||
     b.incompatible_ids.includes(a.id) ||
-    a.incompatible_families.includes(b.botanical_family) ||
-    b.incompatible_families.includes(a.botanical_family)
+    // l'auto-incompatibilité de famille est une règle de rotation, pas de co-culture
+    (a.botanical_family !== b.botanical_family &&
+      (a.incompatible_families.includes(b.botanical_family) ||
+        b.incompatible_families.includes(a.botanical_family)))
   );
 }
```

#### 2. Tout le LER va à la seule espèce récoltée quand les compagnes ne sont pas récoltées
`Recommendation/economics.ts:188-215`.
`share` est renormalisé sur les seules espèces récoltées, puis multiplié par `lerMid`. Si une seule espèce est récoltée, `share = 1` et `mixYield = pure × LER`, donc **plus que la culture pure**. Or le LER publié pour ces associations inclut la biomasse des compagnes.

| Association, profil | Rendement pur | Rendement « en mélange » | Produit en trop |
|---|---|---|---|
| colza+féverole gélive+trèfle, Beauce | colza 36,6 q | 43,4 q (+18,5 %) | ≈ +303 €/ha |
| chanvre+trèfle blanc, Beauce | 60,4 q | 72,8 q | ≈ +217 €/ha |
| sarrasin+phacélie+trèfle, Bretagne | 12,5 q | 15,9 q | ≈ +197 €/ha |
| ray-grass+trèfle violet, montagne | 62,2 q MS | 78,1 q MS | ≈ +215 €/ha |

Sur la ligne ray-grass, le trèfle violet n'est pas valorisé (§3) et c'est le ray-grass qui reçoit tout le bonus.

Le gain affiché contre `cultureSeule` (decision.ts) reprend cet écart en entier.

L'UI affiche aussi `sharePct` (55 % pour le colza) alors que le calcul utilise 100 % (l. 224).
```diff
-  const share = harvested ? rawWeights[idx] / harvestedWeightSum : 0;
-  const mixYieldQha = harvested
-    ? Math.round(pureYieldQha * share * lerMid * 10) / 10
-    : 0;
+  const share = harvested ? rawWeights[idx] / harvestedWeightSum : 0;
+  // Le LER inclut les compagnes : on n'en garde que la part semée des espèces récoltées
+  const harvestedFrac = harvestedWeightSum / totalWeightSum;
+  const lerHarvested = 1 + (lerMid - 1) * harvestedFrac;
+  const mixYieldQha = harvested
+    ? Math.round(pureYieldQha * share * lerHarvested * 10) / 10
+    : 0;
```
Ce correctif suppose `harvestedWeightSum` sans le `|| 1` quand aucune espèce n'est récoltée. Avec lui, le colza passe à ≈ 1,10 × pur au lieu de 1,185.

#### 3. Plantes compagnes (aromatiques, fleurs) et légumes : référence générique, comptées comme récoltées
`Recommendation/economics.ts:60-80` (branche `default`).
Toutes les catégories `aromatique`, `legume_*` et l'id `haricot` tombent sur le repli. Pour aromatique et legume_*, c'est `{140 q/ha, 380 €/t, semences 420 €, harvestedForGrain: true}`.
- `capucine` (plante piège) : 103,7 q × 380 €/t, soit **2 052 €/ha**, 62 % du produit de courgette+haricot+capucine.
- `oeillet_d_inde` : 1 938 €/ha. `bourrache` : 1 877 €/ha. `basilic` : 1 611 €/ha.
- Tomate « pure » : 8,7 t/ha. La même référence sert à la courge, la carotte, la fraise, l'ail, etc.
- Semences : 3 × 420 × 0,5 = 630 €/ha, quels que soient les légumes.

Impact : le produit des associations maraîchères (3 300 à 5 100 €/ha) n'a aucun sens. Il est faux à la hausse pour les compagnes et sans rapport avec le légume lui-même.
`trefle_violet` et `lotier` (prairie, donc fauchés) tombent au contraire sur `couvert` avec `harvestedForGrain: false`. Ils ne sont pas valorisés, alors que `ray_grass`, `dactyle` et `luzerne` (même catégorie `couvert` dans plants.json) le sont.
Ids absents de `CROP_ECONOMICS` : haricot, courge, tomate, basilic, oeillet_d_inde, carotte, poireau, chou, laitue, radis, aubergine, poivron, courgette, capucine, fraise, bourrache, ail, betterave, oignon, panais, mache, trefle_violet, lotier.
Inversement, `triticale` et `moutarde` ont une référence mais aucune plante.
```diff
 function fallbackCropRef(spec: PlantSpec | undefined): CropEconomicRef {
   ...
   switch (spec.category) {
+    case "aromatique":
+      // plantes compagnes (capucine, œillet d'Inde, bourrache, basilic) : non vendues
+      return { baseYieldQha: 0, priceEurPerT: 0, seedCostEurHa: 60, fertCostEurHa: 0, phytoCostEurHa: 0, harvestedForGrain: false };
     ...
-    default:
-      return { baseYieldQha: 140, priceEurPerT: 380, ... harvestedForGrain: true };
+    case "legume_fruit": case "legume_racine": case "legume_feuille":
+      // pas de référence fiable : ne pas inventer un chiffre (l'UI doit afficher « non chiffré »)
+      return { baseYieldQha: 0, priceEurPerT: 0, seedCostEurHa: 0, fertCostEurHa: 0, phytoCostEurHa: 0, harvestedForGrain: false };
+    default: ...
   }
 }
```
Il faut aussi ajouter `trefle_violet` et `lotier` à `CROP_ECONOMICS` comme fourrage récolté, comme `luzerne`. Sinon, chiffrer les légumes avec des références par espèce (t/ha et €/t).

#### 4. Bilan hydrique : pénalité comptée deux fois, et cycle des cultures d'hiver trop long
**4a. Double pénalité.** `economics.ts:197-210`.
`pureYield = baseYieldQha (moyenne Agreste) × agresteFactor × retentionFAO33 × soilRelief`. Or la formule FAO-33 Ya/Ym = 1 − Ky·(1 − ETa/ETm) s'applique à un rendement **potentiel** Ym. La moyenne Agreste est déjà un rendement réel, qui intègre le stress hydrique moyen.
- Beauce : blé 72 × 1,12 × 0,64 × 1,05 = **54 q/ha**, au lieu d'environ 75 en réalité.
- Alsace : blé 51 q.
- Sud-Ouest : blé 37,7 q.

**4b. Fin de cycle des cultures d'hiver.** `waterBalance.ts:156-160`.
La fin de cycle d'une culture d'hiver est `Math.max(...harvest_months ∈ [5..8])`. Pour le blé (`harvest_months [7,8]`), le cycle court donc jusqu'en **août**. Cela ajoute un mois de déficit et décale la courbe de Kc : le Kc « mid » tombe de février à mai.
L'orge, `sowing [10,3]`, démarre en mars parce que `start = max(sowing)`, mais l'effet est faible.

Sortie `wbtest.ts` (rétention FAO-33, avant puis après correctif) :

| | Blé | Orge | Colza | Féverole |
|---|---|---|---|---|
| Beauce | 64 → 74 | 80 → 95 | 89 → 100 | 66 → 79 |
| Sud-Ouest | 58 → 68 | : | : | : |

Impact :
- Le produit des céréales et oléoprotéagineux d'hiver est sous-estimé de 15 à 35 %, soit environ −150 à −400 €/ha.
- La même rétention sert de sous-note climat (`suitability.ts:229-231`) : le blé est plafonné à 64/100 en Beauce et ne peut jamais être en tête dans sa meilleure région.
- La réserve de 0,5 × RU (l. 208) suppose qu'aucun stress ne s'exerce avant la RFU et que le reste de la RU est inaccessible : c'est conservateur.
```diff
 // waterBalance.ts getCycleMonths
-    end = springHarvest.length ? Math.max(...springHarvest) : Math.min(...plant.harvest_months);
+    end = springHarvest.length ? Math.min(...springHarvest) : Math.min(...plant.harvest_months);
```
```diff
 // economics.ts : la moyenne Agreste inclut déjà une rétention « typique » (~0,8)
+const AGRESTE_TYPICAL_RETENTION = 80;
-  const waterRetentionPct = options.irrigated ? 98 : Math.max(40, Math.min(100, wb?.yield_retention_pct ?? 85));
+  const rawRet = options.irrigated ? 100 : Math.max(40, Math.min(100, wb?.yield_retention_pct ?? AGRESTE_TYPICAL_RETENTION));
+  const waterRetentionPct = Math.min(115, (rawRet / AGRESTE_TYPICAL_RETENTION) * 100);
```

#### 5. Rotation : ×0,55 sur toute céréale après une céréale
`suitability.ts:331-334`, combiné au plafond `matcher.ts:202-205` (`minMemberScore ≤ 42` → score ≤ min + 8).
Toute Poacée après une Poacée prend ×0,55 : blé après maïs, orge d'hiver après blé, seigle après maïs. Ce sont les successions les plus courantes en France. La perte réelle est de l'ordre de −5 à −15 %, et non −45 %.
- Bretagne, Alsace (précédent maïs) : blé 37, orge 45, seigle 50. Toutes les associations à céréale sont plafonnées vers 45, et un couvert ou tournesol+soja passe devant.
- Beauce (précédent blé) : orge+pois tombe à 57 alors que l'orge seule vaut 80.

Le retour de colza, pois ou tournesol, lui, justifie bien une forte pénalité.
```diff
   if (prevFamily && prevFamily === plant.botanical_family) {
-    rotationFactor = 0.55;
-    rotationScore = 55;
+    // retour fréquent toléré pour les céréales (perte ~10 %), sévère pour les familles sensibles
+    const sensitive = SENSITIVE_RETURN_FAMILIES.has(plant.botanical_family);
+    rotationFactor = sensitive ? 0.55 : 0.85;
+    rotationScore = sensitive ? 55 : 85;
```
Effet simulé (`run3.ts`) : Bretagne → seigle+vesce 86, seigle+pois 76. Alsace → colza associé 75, orge+pois 73.

#### 6. Cultures d'été : température moyennée sur une saison trop large, et règle de gel d'hiver appliquée à tort
`suitability.ts:113-115` et `278-285`.
La température de saison des cultures d'été va de `min(sowing)` à `max(harvest)`. Pour le maïs (`[4,5]→[9,10]`), cela donne avril à octobre et une moyenne de 16,0 °C en Alsace, sous le TOPMN de 18.
La branche « saison trop courte ou fraîche » se déclenche aussi sur `fd > 45`, c'est-à-dire sur des **jours de gel d'hiver**, ce qui n'a rien à voir avec une culture semée en mai.
- Alsace, région majeure du maïs : sous-note climat du maïs = 45, soja = 25, tournesol = 45.
- Correctif : avec mai à septembre, la moyenne est de 18,0 °C, soit 100.
```diff
   if (plant.season === "ete") {
-    start = Math.min(...plant.sowing_months);
-    end = Math.max(...plant.harvest_months);
+    // cœur de cycle : dernier mois de semis → premier mois de récolte
+    start = Math.max(...plant.sowing_months);
+    end = Math.min(...plant.harvest_months);
```
```diff
-  } else if (
-    (fd > 45 || tAnn < 9.0) &&
+  } else if (
+    ((plant.season !== "ete" && fd > 45) || tAnn < 9.0) &&
     plant.frost_tolerance === "sensible" &&
```

#### 7. Couvert mellifère « sarrasin+phacélie+trèfle » : n° 1 en « rendement » et chiffré comme une récolte de grain
- `matcher.ts:168-182` : il ne prend que −5, puis se classe **n° 1 en Bretagne** (74).
- `decision.ts` (`estCouvert` vrai, à cause de « interculture / jachère fleurie ») : le même choix y est traité comme un couvert, gain = −74 €/ha.

Deux écrans affichent donc des chiffres contradictoires pour la même recommandation.
```diff
 // economics.ts : partager la règle de decision.ts (estCouvert) ou un champ `cover: true` dans associations.json
+  const isCover = /interculture|jachère|mellif/i.test(`${assoc.layout_suggestion} ${assoc.name}`);
   const harvestedFlags = assoc.species.map((s) => {
     ...
-    return !isFrostKilled && ref.harvestedForGrain;
+    return !isCover && !isFrostKilled && ref.harvestedForGrain;
   });
```
```diff
 // matcher.ts : un couvert d'interculture n'est pas une réponse « rendement »
-        if (isPureCoverOrForage) rawScore -= 5;
+        if (isPureCoverOrForage) rawScore -= rule.id === "sarrasin_phacelie_trefle" ? 25 : 5;
```
Mieux : un drapeau `kind: "interculture"` dans associations.json.

### P2. Impact modéré

#### 8. 18 % d'engrais économisé sans aucune légumineuse
`economics.ts:242` combiné à `matcher.ts:67`.
`nitrogen_facilitation` vaut 30 par défaut s'il n'y a pas de fixatrice, d'où `nSaving = 0,3 × 0,6 = 18 %`.
- Entrée : carotte+poireau, tomate+basilic+œillet, fraise+bourrache+ail, betterave+oignon+laitue, panais+poireau+mâche, carotte+radis, aubergine+poivron+basilic.
- Sortie : engrais 148 au lieu de 180 €/ha, soit **+32 €/ha** de marge fictive.

Le même mécanisme donne 60 % d'économie au colza avec une féverole *gélive* (225 → 90 €/ha), autant qu'une légumineuse présente toute la saison.
```diff
-  const nSavingRate = Math.min(0.62, (assoc.synergy_breakdown.nitrogen_facilitation / 100) * 0.6);
+  const hasFixer = assoc.species.some((s) => PLANT_BY_ID.get(s.id)?.nitrogen_fixer);
+  const nSavingRate = hasFixer ? Math.min(0.62, (assoc.synergy_breakdown.nitrogen_facilitation / 100) * 0.6) : 0;
```

#### 9. Triage facturé quand il n'y a rien à séparer
`itinerary.ts:161-185` combiné à `economics.ts:259-261`.
Le triage n'est exclu que pour « compagne gélive » ou « tout fourrage ». Il est donc compté :
- quand **une seule espèce est récoltée** : chanvre+trèfle blanc, 87 €/ha ; sarrasin+phacélie+trèfle, 16 à 19 €/ha ;
- sur les **légumes**, récoltés à la main ou séparément : tomate+basilic, 157 €/ha ; carotte+poireau, 138 €/ha.
```diff
-  const needsSorting = !itinerary.sortingAndSeparation.method.toLowerCase().includes("aucun");
+  const harvestedCount = harvestedFlags.filter(Boolean).length;
+  const isGrainMix = assoc.species.every((s) => !PLANT_BY_ID.get(s.id)?.category.startsWith("legume"));
+  const needsSorting = harvestedCount >= 2 && isGrainMix &&
+    !itinerary.sortingAndSeparation.method.toLowerCase().includes("aucun");
```

#### 10. Facteur régional : frontières lat/lon approximatives
`economics.ts:97-109`. Sortie `region.ts` :
- Perpignan (42,70 ; 2,90) et Narbonne (43,18 ; 3,00) → « Sud-Ouest » 0,94 au lieu de « Méditerranée » 0,86, soit +9 % de rendement, environ +60 à +90 €/ha sur un blé dur.
- Clermont, Limagne (45,78 ; 3,08) → « Sud-Ouest ».
- Poitiers, Vendée, Lyon, Valence → libellé « Centre / Grand Est ». Le facteur 1,0 est acceptable, le libellé est faux.
```diff
-  if (lat < 44.5 && lon >= 3.2) {
+  if ((lat < 44.5 && lon >= 3.2) || (lat < 43.5 && lon >= 2.6)) {
     return { factor: 0.86, zoneLabel: "Agreste · Arc méditerranéen" };
   }
```
Le libellé de repli est à renommer en « Centre-Ouest, Centre-Est & Grand Est ». Pour l'Auvergne, ajouter un cas `lon >= 2.5 && lat >= 45 && lat < 46.5`.

#### 11. Projection climatique : la hausse d'ETP n'atteint pas le bilan hydrique
`climateProjection.ts:185-195`.
`annual_etp_mm` est multiplié par 1,20 ou 1,25, mais `monthly_et0_mm`, que Soildata fournit dès que les 12 mois existent, est recopié tel quel. Or `getMonthlyEt0` le lit en priorité.
- Sud-Ouest, blé à l'horizon 2050 : besoin d'irrigation 321 mm (au lieu de 483 mm si l'ET0 était projetée), rétention 52 % (au lieu de 43 %).
- Les « associations en déclin » et le besoin d'eau futur sont donc sous-estimés.
```diff
       evapotranspiration: {
         ...profile.climate.evapotranspiration,
         annual_etp_mm: nextEtp,
+        ...((profile.climate.evapotranspiration as { monthly_et0_mm?: number[] }).monthly_et0_mm
+          ? { monthly_et0_mm: (profile.climate.evapotranspiration as { monthly_et0_mm: number[] }).monthly_et0_mm
+              .map((v) => Math.round(v * cfg.etpFactor * 10) / 10) }
+          : {}),
```

#### 12. La mécanisation est comptée dans la « marge brute »
`economics.ts:263-268`. ComparatorCard affiche « Marge brute réelle estimée ».
Au sens Agreste, RICA ou chambres d'agriculture, la marge brute est le produit moins les seules charges opérationnelles. Les 115 ou 130 €/ha forfaitaires de mécanisation (identiques pour une prairie, un légume ou un colza) en font une marge **semi-nette**.
Le gain contre `cultureSeule` reste cohérent, à 15 €/ha près pour le double passage. En revanche, toute comparaison avec un référentiel de marge brute est faussée de −115 à −130 €/ha.
```diff
-  const totalOperationalEurHa = seedsEurHa + fertilizerEurHa + phytoEurHa + sortingEurHa + mechanizationEurHa;
-  const grossMarginEurHa = grossRevenueEurHa - totalOperationalEurHa;
+  const totalOperationalEurHa = seedsEurHa + fertilizerEurHa + phytoEurHa + sortingEurHa;
+  const grossMarginEurHa = grossRevenueEurHa - totalOperationalEurHa;
+  const semiNetMarginEurHa = grossMarginEurHa - mechanizationEurHa; // à afficher séparément
```
Il faut alors aligner `cultureSeule` (decision.ts:127-129), qui ajoute `seule.costs.mechanizationEurHa`.

### P3. Faible impact, ou défauts de cohérence

13. **Le LER compte deux fois dans le classement.** `matcher.ts:92` (lerScore, 30 % de la synergie en « rendement ») plus le bonus l. 160-162 (jusqu'à +10). Cela ne touche pas les €/ha, mais favorise les LER élevés.
    Correctif : supprimer le bonus, ou retirer `lerScore` de `computeWeightedSynergy`.
14. **Irrigation sans coût.** `economics.ts:198-199` : `irrigated` donne 98 % de rendement sans aucune charge d'eau ni d'énergie. Le paramètre n'est pas utilisé par l'app aujourd'hui (aucun appel avec `{ irrigated }`).
    Correctif : `irrigationEurHa = wb.irrigation_needed_mm × 0,1 €/m³ × 10 m³/mm`.
15. **Plancher de rétention incohérent.** `economics.ts:200` : 40 % minimum pour l'économie, alors que la note de la même espèce peut tomber à 0. Une espèce jugée non viable garde 40 % de rendement.
16. **Dose de semis à 3 espèces.** `economics.ts:249-251` : le commentaire annonce 30 à 45 % par espèce à partir de 3 espèces, mais le code garde 0,6, 0,5 ou 0,45. Trois légumes à 0,5 font 1,5 dose.
    Correctif : `doseRatio *= count >= 3 ? 0.75 : 1`.
17. **Repli silencieux à 85 %.** `economics.ts:200` : sans pluies mensuelles (`monthly_mm: []`, comme la fixture de `decision.test.ts`), la rétention vaut 85 % quelle que soit la parcelle. C'est acceptable, mais ce n'est pas signalé à l'utilisateur.
18. **Surface manquante.** `grossMarginTotalEur = Math.round(x * surfaceHa)` vaut 0, et non null, si `surfaceHa` est null. Pas de NaN observé sur les 5 profils ni sur les 28 associations.
19. **Lacunes de notation.** La pluie n'est testée que contre les bornes absolues annuelles (`suitability.ts:219-227`). Aucun critère d'excès d'humidité ou de maladie, et les GDD du profil (`growing_degree_days_base10`) ne sont jamais utilisés.
    Conséquences : pois chiche 82/100 en Bretagne (pH 5,9, 740 mm), blé dur+pois chiche n° 2 en Alsace et n° 4 en Bretagne une fois §5 corrigé.
    Correctif minimal : pénaliser `drought_tolerance === "elevee"` quand la pluie d'avril à juin dépasse 200 mm, et utiliser les GDD contre un besoin par espèce.

**Unités.** Aucune erreur q/t ou €/q/€/t : `q/10 × €/t` est appliqué partout, et le triage utilise `t = q/10`. Les arrondis à 0,1 q avant le calcul du produit causent au plus environ 5 €/ha d'écart.
**Bilan FAO.** La pluie efficace USDA-SCS est correctement codée, ainsi que la forme FAO-33 `1 − Ky·(déficit/ETc)`, les mm mensuels et la RU en mm/m × profondeur racinaire (Soildata fournit bien des mm/m).


## Annexe F : références des légumes

### 6. Références économiques par légume (maraîchage plein champ)

Recherche du 2026-12-06. Aucune valeur n'a été inventée : « non trouvé » signale une valeur absente des sources lues.
Les calculs faits ici (produit brut = rendement × prix, conversions à l'hectare) sont marqués **(calc.)**.

## 0. Sources principales (lues en entier)

| Code | Source | Année | Ce qu'elle donne | Canal / statut du prix |
|---|---|---|---|---|
| **PACA18** | Chambres d'agriculture PACA, « Les légumes et produits maraîchers en agriculture biologique » (livret 02). Copie archivée : https://web.archive.org/web/20240629183701/https://paca.chambres-agriculture.fr/fileadmin/user_upload/National/FAL_commun/publications/Provence-Alpes-Cote_d_Azur/2018_Livret_02_Legumes_Maraichage_Bio.pdf (l'URL d'origine renvoie 404) | 2018 | Coûts de production par culture, en €/ha : approvisionnements détaillés, main-d'œuvre, mécanisation. Donne aussi le rendement de la campagne et le « rendement pour couvrir les charges » | **Bio, circuit long**. Méthode p. 7 : prix = cotation RNM « Bio Méditerranée Expédition » **÷ 1,25** (marge de l'expéditeur). C'est le seul **ratio prix producteur / prix expédition documenté** trouvé. Le prix n'est pas imprimé ; je le déduis de la fiche : prix = total des charges ÷ rendement pour couvrir les charges. Vérifié sur la grille de marge de la fiche carotte (25 t × 0,85 − 11 709 = 9 541 €, valeur du tableau). |
| **CAB18** | Chambre d'agriculture de Dordogne / DRAAF Nouvelle-Aquitaine, « Fiches technico-économiques : betterave rouge, carotte, choux, courges, courgette, poireau, pomme de terre, salade » : https://www.la-cab.fr/wp-content/uploads/2020/10/touteslesfiches.pdf | MAJ 04/12/2018 | Rendement par ha, prix de vente moyen **demi-gros** et **détail**, charges par ha (engrais, semences/plants, phyto, paillage, irrigation, emballages, main-d'œuvre à 15 €/h) | Exploitations de Dordogne en vente directe sur les marchés et en demi-gros. Le prix demi-gros est le plus proche d'un prix producteur. Pas de mention du mode (bio ou conventionnel). |
| **IDF19** | Chambre d'agriculture d'Île-de-France, « Fiches de références techniques des exploitations légumières d'Île-de-France » (PNA) : https://driaaf.ile-de-france.agriculture.gouv.fr/IMG/pdf/PNA_refTech_rapport_final_ChambreAgri2019_cle41e1f1.pdf | 2019 | **Rendements seulement**, en conventionnel plein champ. Pas de prix ni de charges par culture. | : |
| **INTERFEL25** | Interfel / Agrex Consulting, « Étude sur l'évolution des rendements en fruits et légumes frais issus de l'agriculture biologique » : https://www.interfel.com/services/documentation/etude-sur-les-rendements-en-fruits-et-legumes-frais-issus-de-lagriculture-biologique | 4 avril 2025 (récolte 2023) | Rendements nationaux en conventionnel et en bio (Agreste et enquêtes) : carotte, courge, poireau, tomate, fraise, melon | : |
| **GAB** | Fiches techniques Agrobio Bretagne (GAB/FRAB) : oignon (FicheFL29, 2014), panais, radis, fiche filière légumes 2017 : liens dans le tableau | 2011-2017 | Rendements bio ; pour l'oignon, prix filière longue, charges opérationnelles et marge brute ; prix moyens sur les marchés bretons en 2015 (vente directe) | Bio |

Sources visées mais **inaccessibles** (404 ou 403 après la refonte des sites des chambres et des DRAAF) : réf. AURA « maraîchage < 1 ha » 2017, Fermoscopies Dordogne 2021 (lue, mais résultats par ferme et non par culture), fiche ail CA31 2019, fiche fraise CA24, note CRAB « prix et charges PED » de décembre 2025, observatoire FranceAgriMer des exploitations légumières, SAA Agreste régionales. **Non trouvés** : coûts de production CTIFL, références DEPHY maraîchage et RICA OTEX par culture, prix producteur Agreste en €/t (l'IPPAP ne publie que des indices, base 100 en 2020).

## 1. Tableau principal

Abréviations : PB = produit brut ; Ch. op. = charges opérationnelles (approvisionnements, **hors main-d'œuvre et mécanisation**, sauf mention contraire) ; PC = plein champ.

| Légume | Rendement t/ha (frais) | Prix producteur €/t | Produit brut €/ha | Charges opérationnelles €/ha (détail) | Source + année | Confiance |
|---|---|---|---|---|---|---|
| **Tomate (plein champ, frais)** | **non trouvé** en PC frais. Conventionnel : industrie 72 t/ha, serre ~230 t/ha. Bio : industrie 44,9, tunnel froid 62,4 t/ha (INTERFEL25). Tunnel froid bio : 120 t/ha (PACA18) | Tunnel froid bio, circuit long : **1 520** (PACA18, dérivé) | Tunnel : 182 400 (calc.) : **non transposable au plein champ** | Tunnel froid bio : approvisionnements 30 009 (plants 6 950, engrais 2 771, emballages 13 461, PBI 1 726, pollinisation 1 726, paillage 605, gaines 461, eau 583…) ; total avec main-d'œuvre et amortissement 100 557 | PACA18 (2018) ; INTERFEL25 (2025) | Faible pour le plein champ |
| **Courgette** | 35 (PACA18, bio PC) ; 24 (CAB18) | **1 440** (PACA18, bio circuit long) ; **1 000** demi-gros, 1 800-2 000 détail (CAB18) | **50 400** (PACA18, calc.) ; 24 000 demi-gros (CAB18, calc.) | PACA18 : **13 581** = plants 5 444, engrais 1 987, analyse de sol 66, fongicides 77, eau 473, gaines 360, paillage 847, voile P17 755, pollinisation 292, emballages 3 280 (total avec MO 26 724). CAB18 : 13 130 = engrais 800, plants 11 400, phyto 150, paillage 500, irrigation 280 | PACA18 (2018), CAB18 (2018) | Moyenne-bonne |
| **Poireau** | 25 (PACA18 : 6,25 t pour 2 500 m²) ; 25 (CAB18) ; conventionnel 25-40 (IDF19) ; national 2023 : conv. 34,5, bio 20,1 (INTERFEL25) | **2 400** (PACA18, dérivé ; élevé pour un circuit long) ; **1 000** demi-gros, 1 500-1 800 détail (CAB18) | 60 000 (PACA18, calc.) ; 25 000 (CAB18, calc.) | PACA18 ramené à l'ha (×4) : **5 908** = plants 3 908, engrais 1 096, fongicides 176, insecticides 220, eau 508 (une ligne « emballages 1 111 » est un doublon de la fiche oignon, hors total). Total avec MO 23 104. CAB18 : **6 920** = engrais 700, plants 4 000, phyto 800, emballages 1 350, irrigation 70 (+ MO récolte 15 000) | PACA18, CAB18 (2018), IDF19, INTERFEL25 | Moyenne |
| **Oignon** | Conventionnel conservation 40-50 (IDF19) ; bio 15-20, conservation 30-40, blanc 40-60 (GAB) | Bio filière longue : **800-1 200** (GAB) | non trouvé directement (GAB donne une marge brute de 4 000-5 400 €/ha) | Bio : **8 000-9 000** (semences/plants, paillage, loyer compris), soit 300-450 h/ha de MO | GAB FicheFL29 (2014, synthèse CTIFL 2005) https://www.agrobio-bretagne.org/wp-content/uploads/2014/03/FicheFL29_oignon.pdf ; IDF19 | Faible-moyenne |
| **Mâche** | PC : non trouvé dans une fiche. Environ 5,1 t/ha (calc. 40 000 t / 7 800 ha, article Réussir non daté et non vérifié). Tunnel bio : 10 t/ha (PACA18) | Tunnel bio : 6 000 (PACA18). PC : cours de gros nantais 4 670 €/t en décembre 2024 (DRAAF PdL, RNM) ; ÷ 1,25 ≈ 3 740 (calc., ratio PACA18) | Tunnel : 60 000 (calc.) | Tunnel bio : 15 315 (semences 12 600, engrais 1 740…) | PACA18 ; https://www.reussir.fr/fruits-legumes/focus-sur-la-mache ; https://draaf.pays-de-la-loire.agriculture.gouv.fr/IMG/pdf/conjoncture_2025_01_fl_12-2024.pdf | Faible |
| **Carotte** | 25 (PACA18, conservation bio) ; 22-26 (CAB18) ; conventionnel 30-50 (IDF19) ; national 2023 : conv. 42,8, bio 34,4 (INTERFEL25) | **850** (PACA18, bio circuit long) ; **800** demi-gros, 1 400 détail (CAB18) | **21 250** (PACA18, calc.) ; ~19 200 (CAB18, calc. sur 24 t) | PACA18 : **2 911** = semences 986, engrais 548, fongicides 90, filets anti-mouche 680 (amortis sur 3 ans), eau 389, gaz de désherbage thermique 219. Total avec MO 11 709. CAB18 : **2 480** = engrais 700, semences 1 450, phyto 240, irrigation 90 | PACA18, CAB18 (2018) ; IDF19 ; INTERFEL25 | **Bonne** |
| **Chou (cabus / milan)** | PACA18 : 15 200 choux/ha (poids non indiqué) ; CAB18 : 31 500 choux/ha ; conventionnel 25-80 t/ha (IDF19) | **1,40 €/chou** (PACA18, bio circuit long) ; **0,70 €/pièce** demi-gros, 1,20-2 détail (CAB18) | **21 280** (PACA18, calc.) ; 22 050 (CAB18, calc.) | PACA18 cabus : **8 011** = plants 1 952, engrais 540, fongicides 232, insecticides 303, paillage biodégradable 1 655, eau 659, équipement d'irrigation 480, emballages 2 158 (milan : 9 022 avec filet anti-insectes 3 001). CAB18 : **1 530** = engrais 500, plants 700 (motte produite sur la ferme), phyto 250, irrigation 80 | PACA18, CAB18 (2018) | Moyenne (unité « pièce ») |
| **Laitue** | PACA18 : 84 175 salades/ha (PC sous bâche, bio) ; CAB18 : 120 000 salades/ha | **0,40 €/salade** (PACA18) ; **0,41 €/pièce** demi-gros, 0,60 détail (CAB18) | **33 670** (PACA18, calc.) ; 49 200 (CAB18, calc.) | PACA18 : **16 787** = plants 5 349, engrais 1 015, semences d'engrais vert 356, paillage 1 198, voile 1 510, engrais foliaire 81, anti-limaces 681, eau 169, emballages 6 428. CAB18 : **6 400** = engrais 350, plants 4 800, terreau 700, phyto 150, irrigation 400 | PACA18, CAB18 (2018) | **Bonne** |
| **Radis (botte)** | 4-8 bottes/m² (GAB) ; 5-8 bottes/m² (IDF19), soit **50 000-80 000 bottes/ha** (calc.) | Cours de gros 0,72 €/botte en février 2025 (DRAAF PdL) ; ÷ 1,25 ≈ 0,58 (calc.) | ~29 000-46 000 (calc., non publié) | non trouvé | https://www.agrobio-bretagne.org/wp-content/uploads/2012/04/fiche_radis.pdf ; IDF19 ; https://draaf.pays-de-la-loire.agriculture.gouv.fr/IMG/pdf/conjoncture_2025_03_fl_02-2025.pdf | Faible |
| **Aubergine** | PC : non trouvé. Tunnel froid bio : 110 t/ha (PACA18) | Tunnel : 1 600 (PACA18, dérivé) | Tunnel : 176 000 (calc.) : non transposable | Tunnel : total 141 816 (dont amortissement du tunnel 39 600) | PACA18 | Non trouvé pour le PC |
| **Poivron** | PC : non trouvé. Tunnel froid bio : 55 t/ha (PACA18) | Tunnel : 2 000 (PACA18, dérivé) | Tunnel : 110 000 (calc.) | Tunnel : approvisionnements 36 034 (plants 11 360, PBI 8 250, emballages 8 800…) | PACA18 | Non trouvé pour le PC |
| **Courge** | Musquée bio : 30 (PACA18) ; potimarron : 35 (CAB18) ; national 2023 : conv. 31,9, bio 13 (INTERFEL25) | **950** (PACA18, bio circuit long) ; **900** demi-gros, 1 500 détail (CAB18) | **28 500** (PACA18, calc.) ; 31 500 (CAB18, calc.) | PACA18 : **3 127** = engrais 1 740, semences 202, fongicides 24, matériel d'irrigation 651, eau 510. Total avec MO 6 929. CAB18 : 12 170, dont plants 11 400 : valeur identique à la fiche courgette, sans doute une erreur de copie, à ne pas retenir | PACA18, CAB18, INTERFEL25 | Bonne (PACA18) |
| **Fraise** | Plein air : conv. **14**, bio 7,4 t/ha (INTERFEL25, récolte 2023) | non trouvé | non trouvé | non trouvé (fiche CA24 inaccessible) | INTERFEL25 | Faible |
| **Ail** | Drôme, essais : 6 t/ha ; 9,3-13,2 t/ha selon le désherbage (résultats de recherche, PDF non lus) | non trouvé (seule donnée : coût de production de 2,20 €/kg en 2012, question parlementaire, obsolète) | non trouvé | non trouvé | Chambre d'agriculture de la Drôme 2023 (fiche ITK économe, essai désherbage) | Faible |
| **Betterave potagère** | 20 (CAB18 ; fourchette agronomique 20-40) | **1 000** demi-gros crue (2 000 détail) ; cuite : 2 000 demi-gros, 4 500 détail (CAB18) | 20 000 (calc., crue en demi-gros) | **1 360** = engrais 300, semences 530, phyto 80, irrigation 450 (+ MO 780) | CAB18 (2018) | Moyenne |
| **Panais** | 25-40 t/ha (bio, GAB) | non trouvé | non trouvé | non trouvé | https://www.agrobio-bretagne.org/wp-content/uploads/2011/05/fiche_panais.pdf | Faible |
| **Haricot vert** | Conv. PC : 8-15 t/ha en récolte manuelle, 10-15 t/ha en récolte mécanique (IDF19) ; tunnel bio : 22,5 t/ha (PACA18) | Frais PC : non trouvé. Tunnel bio : 6 000 (PACA18, dérivé) | non trouvé pour le PC | Tunnel bio : semences 17 600, approvisionnements 26 119 | IDF19, PACA18 | Faible |
| **Maïs doux** | ~19,5-20 t/ha en 2025, conv., industrie (résultats de recherche Réussir / Terre-net, non vérifiés) | non trouvé (prix contrat industrie non publié) | non trouvé | non trouvé | : | Faible ; culture industrielle, hors maraîchage diversifié |

### Repères de prix en vente directe (bio, marchés bretons 2015, €/kg : **pas des prix de gros**)
Poireau 2,60 ; carotte 2,50 ; courge 2,60 ; courgette 2,70 ; tomate 2,90 ; aubergine 4,00 ; mâche 11,00. Prix moyen Rungis 2015 : poireau 2,04 ; carotte 1,59 ; courge 1,55 ; courgette 2,14 ; tomate 2,85 ; aubergine 3,12 ; mâche 10,04.
Source : https://www.agrobio-bretagne.org/wp-content/uploads/2017/07/FICHE_LEGUMESV2.pdf (mercuriale GAB/FRAB, 260 relevés).

## 2. Remarques pour le modèle

1. **Ratio producteur / expédition** : PACA18 retient prix producteur = prix RNM expédition ÷ 1,25 (soit un producteur à environ 80 % du prix expédition). C'est le seul ratio documenté trouvé ; il vaut pour le bio méditerranéen en 2018.
2. **Deux circuits, deux niveaux de prix** : en circuit long bio (PACA18), les prix vont de 0,85 €/kg pour la carotte à 1,44 €/kg pour la courgette. En demi-gros (CAB18), ils vont de 0,8 à 1 €/kg. En vente directe, le prix est environ 1,5 à 2 fois le demi-gros (CAB18 ; mercuriale GAB 2015).
3. **Charges opérationnelles** : le poste principal est presque toujours celui des **plants** (courgette, poireau, laitue, chou) ou des **emballages** (laitue, chou, courgette). Sur les cultures récoltées à la main, la **main-d'œuvre** pèse souvent plus que l'ensemble des approvisionnements (carotte : 8 327 €/ha de MO contre 2 911 €/ha d'approvisionnements).
4. Les deux sources CAB18 et PACA18 datent de 2018. Pour une valeur de 2026, il faudrait les actualiser par l'IPPAP (prix) et l'IPAMPA (charges) d'Agreste ; je n'ai pas fait ce calcul.

## 3. Plantes de service : basilic, capucine, œillet d'Inde, bourrache

**Aucune source chiffrée n'a été trouvée ni cherchée en détail ; ce qui suit est un jugement d'expert non sourcé.**
- **Œillet d'Inde (Tagetes)** et **bourrache** : plantes de service (attraction des pollinisateurs et des auxiliaires, effet nématicide pour le tagetes). Elles ne sont **pas vendues** dans ces systèmes. Produit = 0 ; charge = semences ou plants.
- **Capucine** : surtout une plante-piège à pucerons. Ses fleurs se vendent parfois comme fleurs comestibles dans des niches (restaurants, paniers), mais pas dans une association de plein champ standard. Valeur par défaut : non vendue.
- **Basilic** : souvent associé à la tomate pour son effet de service. Il **peut** être vendu en bottes en vente directe, de façon marginale. Valeur par défaut dans le modèle : non vendu, avec une option « vendu ». **Aucune référence de rendement ni de prix trouvée.**


## Annexe G : bornes des plantes (`Recommendation/data/plants.json`)

### Bornes des plantes : révision du 2026-12-06

Le moteur prend la note la plus basse des facteurs (`suitability.ts`) : une borne absolue EcoCrop dépassée donne 0 et sort la culture, quels que soient les autres facteurs. Sur douze vraies parcelles, des bornes trop étroites excluaient des cultures majeures de leur propre région. Les valeurs ci-dessous ont été changées ; toutes les autres restent celles d'EcoCrop ou des calibrations précédentes.

Sources lues :
- **EcoCrop** : copie de la base FAO EcoCrop, `https://raw.githubusercontent.com/OpenCLIM/ecocrop/main/EcoCrop_DB.csv` (codes EcoPort cités ci-dessous ; colonnes PHMIN/PHOPMN/PHOPMX/PHMAX, RMIN…RMAX, TEXT/TEXTR, DEP).
- **Holland 2019** : Holland J.E. et al., « Yield responses of arable crops to liming », *European Journal of Agronomy* 105 : 176-188, `https://pmc.ncbi.nlm.nih.gov/articles/PMC6472519` (essai de chaulage longue durée Rothamsted et Woburn, pH 4,4 à 8,0).
- **Réussir 2023** : M.-P. Crosnier, « pH du sol : les cinq conseils pour bien le piloter », *Réussir Grandes cultures*, 2 octobre 2023, `https://www.reussir.fr/ph-du-sol-les-cinq-conseils-pour-bien-le-piloter` (cite Arvalis, l'ITB et le Comifer).
- **Réussir/Terrena** : « Grandes cultures : pilotez le pH de vos sols », `https://www.reussir.fr/grandes-cultures/maitriser-le-ph-pour-optimiser-les-rendements` (étude Terrena : environ +6 % de rendement entre les sols les plus acides, pH < 6, et les plus basiques, pH > 6,9 ; Arvalis : pH eau 6 à 6,5 suffit).
- **Arvalis chaulage** : « Fumure de fonds : les vrai/faux du chaulage », Terre-net/Arvalis, `https://www.terre-net.fr/arvalis/article/180773/les-vrai-faux-du-chaulage` (chaulage urgent sous pH eau 5,5).
- **FAO-56 tableau 22** : `https://www.fao.org/4/x0490e/x0490e0e.htm` (profondeur racinaire maximale Zr).
- **Réussir 2021 sorgho** : « Sorgho grain ou fourrage : un développement inexorable », `https://www.reussir.fr/ladepeche/sorgho-grain-ou-fourrage-un-developpement-inexorable` (Lot-et-Garonne puis Indre-et-Loire en tête, extension vers le Centre et le nord de la Loire).

| Espèce | Champ | Avant | Après | Justification |
|---|---|---|---|---|
| lin | `ph.opt_max` / `ph.abs_max` | 6,5 / 7,0 | 7,0 / 8,0 | Holland 2019 : pH critique (90 % du rendement maximal) du lin 7,0 à Rothamsted et 8,4 à Woburn, sans baisse décrite jusqu'à pH 8,0 (haut de la plage testée). La borne EcoCrop 7,0 (code 7336) sortait tout le Nord. |
| betterave | `ph.opt_max` / `ph.abs_max` | 7,0 / 7,5 | 7,5 / 8,5 | Réussir 2023 : l'ITB peut préconiser un pH de 7 à 7,5 ; le Comifer exclut les rotations betteravières de son seuil haut 6,5-6,8. Borne absolue 8,5 : entrée EcoCrop de la betterave sucrière (*Beta vulgaris* var. *saccharifera*, code 48742) ; l'entrée 514 utilisée jusqu'ici est *Beta vulgaris* au sens large. |
| blé tendre | `ph.abs_min` / `ph.opt_min` | 5,5 / 6,0 | 5,0 / 5,8 | Réussir 2023 : selon l'Institut du végétal (Arvalis), le risque de perte de rendement reste faible tant que le pH eau ne descend pas sous 5,8 (5,5 en sols sableux). Étude Terrena : environ 6 % d'écart moyen entre les sols à pH < 6 et à pH > 6,9, donc pas d'exclusion. |
| orge | `ph.abs_min` / `ph.opt_min` | 6,0 / 6,5 | 5,0 / 6,0 | Arvalis (Réussir/Terrena) : pH eau 6 à 6,5 suffit pour les céréales. L'orge reste la céréale la plus sensible (toxicité aluminique, Réussir 2023), d'où un optimum plus haut que le blé (pH 5,6 : 60 contre 75). |
| sorgho | `rain_mm.opt_max` / `rain_mm.abs_max` | 600 / 700 | 1 000 / 3 000 | EcoCrop, autre entrée de la même espèce (*Sorghum bicolor* var. sweet, code 1982) : optimum 500-1 000 mm, absolu 300-3 000 mm. L'entrée 48747 (700 mm) excluait le Sud-Ouest et le Centre, où le sorgho est cultivé (Réussir 2021). Le froid reste le facteur limitant dans le Nord (bilan thermique). |
| blé tendre, orge | `preferred_textures` | équilibré | équilibré, lourd | EcoCrop, plage absolue de texture (TEXTR) : blé « heavy, medium » (code 2114), orge « heavy, medium, light » (code 1232). Le moteur ne distingue pas optimum et absolu pour la texture. |
| blé tendre, blé dur | `root_depth` | moyenne | profonde | FAO-56 tableau 22 : blé d'hiver 1,5-1,8 m. Les classes de `waterBalance.ts` valent 0,45 / 0,85 / 1,15 m ; « profonde » (1,15 m) reste prudente. |
| orge, avoine | `root_depth` | moyenne | profonde | FAO-56 tableau 22 : 1,0-1,5 m ; 0,85 m était sous la plage. |
| lin | `root_depth` | superficielle | profonde | FAO-56 tableau 22 : lin 1,0-1,5 m. |
| pois chiche | `root_depth` | profonde | moyenne | FAO-56 tableau 22 : pois chiche 0,6-1,0 m ; 1,15 m surestimait sa réserve en eau. |

Non modifiés :
- **betterave `root_depth`** : reste « moyenne » (0,85 m). FAO-56 donne 0,7-1,2 m pour la betterave sucrière ; 0,85 m est dans la plage et plus proche du milieu que 1,15 m.
- **blé dur `rain_mm`** (abs_max 800 mm, EcoCrop 10582) : aucune source lue ne justifie une autre valeur, et l'excès de pluie est un vrai problème du blé dur dans l'Ouest-Océan (moucheture, excès d'eau ; Arvalis cité par Réussir). Le seuil reste abrupt (optimum 700, absolu 800).
- **pois chiche, humidité** : le schéma n'a pas de champ d'humidité ni de sensibilité aux maladies (ascochytose). Abaisser `rain_mm.abs_max` sous 750 mm exclurait aussi le Sud-Ouest ; le problème relève du moteur, pas des données.
- Plusieurs bornes de pH du catalogue diffèrent déjà d'EcoCrop (calibration « sols calcaires français » antérieure, non sourcée ici) : blé tendre opt_max 8,0 (EcoCrop 7,0), orge 8,1/8,6 (7,5/8,0), féverole, lentille, luzerne, vesce, colza, tournesol, blé dur, épeautre, sorgho, sainfoin, moutarde. Elles n'ont pas été touchées.

Choix de l'équipe (pas de valeur publiée) : la borne absolue basse 5,0 du blé et de l'orge. Les sources disent que la perte de rendement augmente sous 5,8-6,0 et qu'il faut chauler d'urgence sous 5,5, pas qu'aucune récolte n'est possible ; l'essai de Holland 2019 couvre des pH de 4,4 à 8,0 et ajuste des courbes de rendement continues, sans seuil d'échec.
