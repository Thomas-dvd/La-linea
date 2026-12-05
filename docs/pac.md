# Conformité PAC 2023-2027 (France) — module `pac.ts`

Le module `src/lib/engine/pac.ts` vérifie si un assolement respecte les règles de la PAC
2023-2027 appliquées en France métropolitaine. Il sert au copilote TERRA, qui l'appelle par
« appel d'outil ».

Les règles appliquées sont celles de la **campagne 2026**. C'est la dernière campagne dont les
textes nationaux étaient publiés le 05/12/2026, date à laquelle les sources ont été vérifiées.

## Utilisation

```ts
import { checkPac } from "./pac.js";

const res = checkPac({
  parcels: [
    { id: "p1", name: "Grande pièce", areaHa: 40, cropId: "ble_tendre", previousCropIds: ["colza", "ble_tendre", "orge_hiver"] },
    { id: "p2", name: "Les Noues", areaHa: 20, cropId: "pois" },
  ],
  totalArableHa: 60, // facultatif
});
```

- `previousCropIds[0]` est la culture principale de N-1, `[1]` celle de N-2 et `[2]` celle de N-3.
  On peut y mettre des identifiants TERRA (`crops.ts`) ou les mots-clés `prairie_temporaire`,
  `prairie` et `jachere`.
- `isGrassland: true` désigne une prairie temporaire (5 ans ou moins) comptée en terre arable.
  Dans ce cas, `cropId` est ignoré.
- `totalArableHa` sert si l'exploitation a plus de terres arables que les parcelles fournies.
  La surface sans culture connue ne rapporte aucun point, et la diversification BCAE 7 passe
  alors « à vérifier ».

Retour :

- `regles[]` : `{ id, libelle, statut, detail, conseil, source }`. Le `statut` vaut
  « conforme », « non conforme », « à vérifier » ou « non applicable ».
- `ecoRegime` : `{ niveau: "aucun" | "standard" | "superieur", points, detail[], bonus[], terresArablesHa, remarques[], source }`.
  Chaque élément de `detail` correspond à une catégorie : `{ categorie, libelle, surfaceHa, part, points, bareme }`.
- `campagne` (2026) et `avertissements[]` (données invalides, cultures inconnues).

## Règles retenues

### BCAE 7 : rotation ou diversification des cultures

Source : fiche conditionnalité 2026 (Métropole), « BCAE 7 – La rotation et la diversification des
cultures », publiée par le ministère de l'Agriculture sur telepac.

**Exploitations exemptées** (statut « non applicable ») :

- terres arables de 10 ha ou moins ;
- plus de 75 % des terres arables en herbe, en légumineuses (liste 1.3 de la notice « Cultures et
  précisions ») ou en jachère ;
- plus de 75 % de la SAU en prairies, en herbe ou en cultures sous eau (calcul limité aux
  parcelles fournies) ;
- exploitations en agriculture biologique (information non disponible : seulement signalé).

Depuis 2026, les exploitations de moins de 30 ha de SAU ne sont plus contrôlées au titre de la
BCAE 7, mais l'obligation demeure. Le module le signale sans changer le statut.

**Deux critères au choix**, à indiquer lors de la télédéclaration (possible depuis 2025). La
synthèse `bcae7` est conforme si l'un des deux est respecté.

1. **Diversification** (`bcae7-diversification`), § 5 de la fiche :
   - de 10 à 30 ha de terres arables : au moins 2 cultures, et la principale ne dépasse pas 75 % ;
   - plus de 30 ha : au moins 3 cultures, la principale ne dépasse pas 75 % et les deux
     principales ne dépassent pas 95 % ensemble ;
   - les cultures sont comptées par catégorie de l'annexe 3. Prairies temporaires et jachères
     forment une seule catégorie, « Herbe prédominante ».
2. **Rotation**, avec deux critères cumulatifs :
   - **annuel** (`bcae7-rotation-annuelle`), § 3.A : sur au moins 35 % des terres arables
     cultivées, la culture principale diffère de celle de N-1 (ou une culture secondaire est
     implantée). Sont exclues des terres arables cultivées les prairies temporaires, les jachères
     et les cultures pluriannuelles de l'annexe 1, dont la luzerne et la betterave ;
   - **pluriannuel** (`bcae7-rotation-pluriannuelle`), § 3.B : chaque parcelle cultivée porte au
     moins 2 cultures principales différentes sur 2023-2026 (ou une culture secondaire chaque
     année). Une prairie temporaire, une jachère ou une culture pluriannuelle dans la fenêtre
     suffit à respecter ce critère.

La grille de sanctions (§ 6) ne prévoit qu'une « alerte informative » pour les petits écarts :
3 % ou 2 ha pour la rotation, 0,5 ha (exploitations de 10 à 30 ha) ou 2 ha (plus de 30 ha) pour la
diversification. Ces écarts restent « non conforme », avec une mention dans `detail`.

### BCAE 8 : maintien des éléments du paysage

- **Part minimale de terres non productives** (ancienne exigence de 4 % de jachère ou
  d'infrastructures agroécologiques) : **supprimée depuis la campagne 2024** par le règlement (UE)
  2024/1468 du 14 mai 2024. Elle est absente de la fiche BCAE 8 de 2026. Statut
  « non applicable ».
- **Maintien des haies, bosquets et mares et interdiction de taille du 16 mars au 15 août** :
  toujours en vigueur (fiche conditionnalité 2026 BCAE 8, qui intègre le régime unique de la
  haie). Ces obligations ne se déduisent pas d'un assolement : statut « à vérifier ».

### BCAE 6 : couverture des sols en période sensible

Source : fiche conditionnalité 2026 BCAE 6, article D. 614-50 du CRPM et décret n° 2026-991 du
23/10/2026 (dérogation sécheresse pour 2026).

- Hors zone vulnérable, les terres arables en interculture longue (avant une culture de printemps
  ou d'été) doivent rester couvertes 6 semaines entre le 1er septembre et le 30 novembre.
- Les jachères doivent avoir un couvert au 31 mai, présent au moins 6 mois, de façon à couvrir le
  31 mai et le 31 août.
- En zone vulnérable, ce sont les règles du programme d'actions nitrates (PAN/PAR) qui
  s'appliquent.

Le module ne connaît ni la zone, ni les couverts réellement semés, ni l'arrêté de zonage de la
dérogation sécheresse. Il liste les surfaces concernées et renvoie « à vérifier ».

### Éco-régime, voie des pratiques : diversification des terres arables

Sources : instruction technique **DGPE/SDPAC/2026-438 du 27/07/2026** relative à l'écorégime
(§ II.1.b et § VIII.1), qui abroge l'instruction 2025-498 du 01/08/2025 ; arrêté du 17 mars 2023
modifié ; article D. 614-111 du CRPM.

| Catégorie | Barème |
|---|---|
| Prairies temporaires et jachères IAE | ≥ 5 % des TA : 2 pts ; ≥ 30 % : 3 ; ≥ 50 % : 4 |
| Légumineuses à graines et fourragères | ≥ 5 % des TA ou > 5 ha : 2 pts ; ≥ 10 % : 3 |
| Céréales d'hiver | ≥ 10 % : 1 pt |
| Céréales de printemps | ≥ 10 % : 1 pt |
| Plantes sarclées | ≥ 10 % : 1 pt |
| Oléagineux d'hiver | ≥ 7 % : 1 pt |
| Oléagineux de printemps | ≥ 5 % : 1 pt |
| *Bloc des 5 catégories ci-dessus* | plafonné à 4 pts ; si aucune n'atteint son seuil mais que l'ensemble fait ≥ 10 % : 1 pt |
| Autres cultures | ≥ 5 % : 1 ; ≥ 10 % : 2 ; ≥ 25 % : 3 ; ≥ 50 % : 4 ; ≥ 75 % : 5 |
| Terres arables < 10 ha | 2 pts |

**4 points donnent le niveau de base** (appelé `standard` dans le module) ; **5 points ou plus
donnent le niveau supérieur**.

Depuis 2025, une jachère ne compte que si elle est déclarée IAE. Elle doit alors être présente et
non valorisée, sans produit phytosanitaire, du 1er mars au 31 août (du 15 avril au 15 octobre pour
une jachère mellifère).

### Correspondance cultures TERRA → catégories

Sources : colonne « Catégorie écorégime » de la notice telepac « Cultures et précisions »
(campagne 2026) et annexes 3 et 4 de la fiche BCAE 7.

| TERRA | Code RPG | Éco-régime | BCAE 7 |
|---|---|---|---|
| ble_tendre | BTH | Céréales d'hiver | Blé tendre d'hiver |
| ble_dur | BDH | Céréales d'hiver | Blé dur d'hiver |
| orge_hiver | ORH | Céréales d'hiver | Orge d'hiver |
| orge_printemps | ORP | Céréales de printemps | Orge de printemps |
| triticale | TTH | Céréales d'hiver | Triticale d'hiver |
| mais_grain | MIS | Céréales de printemps | Maïs |
| sorgho | SOG | Céréales de printemps | Sorgho |
| tournesol | TRN | Oléagineux de printemps | Tournesol |
| colza | CZH | Oléagineux d'hiver | Colza d'hiver |
| soja, pois, feverole, pois_chiche, lentille, luzerne | SOJ, PPR, FVL, PCH, LEC, LUZ | Légumineuses | une catégorie chacune |
| betterave, pomme_de_terre | BTN, PTC | Plantes sarclées | une catégorie chacune |
| chanvre | CHV | Autres cultures | Chanvre |
| assoc_* (céréale prépondérante) | MCR / MCS | Céréales d'hiver ou de printemps | Autres céréales et mélanges |
| jachere_mellifere | JAC | Prairies temporaires et jachères (si IAE) | Herbe prédominante |

Les tables sont exportées : `ECO_CATEGORIE_PAR_CULTURE` et `BCAE7_CATEGORIE_PAR_CULTURE`.
Un test vérifie que chaque culture de `crops.ts` y figure.

## Limites (statut « à vérifier » ou hypothèses)

- **Cultures secondaires** : elles ne sont pas fournies. Le module suppose qu'il n'y en a aucune,
  ce qui peut conclure à tort à une non-conformité de la rotation. Le conseil rappelle cette voie.
- **Historique incomplet** : sans culture N-1, le critère annuel est « à vérifier ». Sans les trois
  précédents, le critère pluriannuel l'est aussi, sauf si deux cultures différentes sont déjà
  connues.
- **Agriculture biologique, plaine du Rhin, maïs semence, monocultures dérogatoires** : non
  renseignés. Le module les signale dans `detail` sans en tenir compte.
- **SAU, prairies permanentes et cultures permanentes** : absentes de l'entrée. Les exemptions
  « > 75 % de la SAU » et les points PP de l'éco-régime (≥ 10 % de la SAU : 1 ; ≥ 40 % : 2 ;
  ≥ 75 % : 3) ne sont pas calculés. Seul le compartiment terres arables de l'éco-régime est évalué,
  alors que le niveau versé est le plus bas atteint parmi tous les compartiments.
- **Associations** : elles sont classées en mélange de céréales, ce qui est prudent. Déclarées MPC
  (légumineuses prépondérantes), elles rapporteraient des points légumineuses.
- **Jachères** : comptées comme IAE, sous réserve que les conditions ci-dessus soient respectées
  (rappel dans `remarques`).
- **BCAE 6 et BCAE 8 (éléments du paysage)** : jamais calculées, toujours « à vérifier ».
- **Hiver ou printemps** : la distinction dépend de la date de semis (avant ou après le 31/12),
  pas de la variété. Le module retient la saison du référentiel TERRA.
- **Campagne 2027** : à mettre à jour quand les fiches 2027 et la nouvelle instruction écorégime
  paraîtront.
