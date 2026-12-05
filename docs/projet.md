# Projet de parcelle : projection pluriannuelle et culture mixte

Page `/projet` et classement de la page *Cultures associées*. Code : `src/lib/engine/projet/`.
Le Programme 2 (`programme2/evaluate.ts`, `profile.ts`) et `Soildata/` ne sont pas modifiés : le module les appelle.

## Ce que ça répond

« Si je mets telle culture, pure ou associée, sur cette parcelle, qu'est-ce que je récolte et qu'est-ce que je gagne,
la prochaine campagne et les suivantes ? » L'horizon est libre : de la prochaine campagne à 15 campagnes.

## Méthode

1. **Météo année par année** (`data/weatherYears.ts`) : la même requête Open-Meteo que le diagnostic (donc le même
   cache), mais chaque année est conservée au lieu d'être moyennée. Repli NASA POWER, puis années reconstruites à
   partir du climat moyen et de la variabilité de la pluie (`syntheticYears`).
2. **Campagnes analogues** (`weather.ts`) : chaque campagne future est rejouée avec la météo de chacune des
   campagnes passées. Pour une culture d'hiver, l'automne vient de l'année précédente. Résultat : une fourchette
   (une année sur dix en dessous de la valeur basse, une sur dix au-dessus de la valeur haute).
3. **Rendement** (`project.ts`) : pour chaque espèce et chaque année, `evaluateCrop` du Programme 2 donne le facteur le
   plus limitant (FAO EcoCrop + eau FAO-56 / FAO-33). Le rendement prévu vaut
   `référence × facteur de la parcelle cette année ÷ facteur de la parcelle de référence`, plafonné à +15 %.
   La parcelle de référence est un limon profond de Beauce au climat normal, où le rendement national est réputé
   atteint : les approximations communes du modèle se compensent. Les rendements mesurés dans le *Suivi*
   recalent le potentiel de la parcelle. Cultures d'été : contrôle de la chaleur disponible (somme de températures
   base 6 °C d'avril à septembre de l'année simulée, comparée au besoin `gddSummerMin` de `crops.ts`).
4. **Rotation** : les campagnes planifiées deviennent l'historique des suivantes (`rotationFit` du Programme 2).
   Note de rotation → rendement : `1 − 0,6 × (1 − note)` (blé sur blé ≈ −9 %). Même culture deux ans de suite
   alors qu'elle demande un délai de retour : exclue. Arrière-effet azote d'un précédent légumineuse : 40 kg N/ha.
   Luzerne et prairies restent en place (3 et 4 ans au plus) ; année d'implantation à 60 %.
5. **Culture mixte** (`mixes.ts`) : chaque espèce est simulée séparément puis comptée pour sa part du LER.
   Parts mesurées pour blé + pois, blé dur + pois, orge + pois, triticale + féverole (Bedoussac et al. 2015,
   Pelzer et al. 2012) ; pour les autres, LER moyen publié réparti selon la part de semis habituelle (signalé dans
   l'interface). Aptitude du mélange : méthode de Thomas (`Recommendation/matcher.ts`),
   `0,65 × moyenne + 0,35 × espèce la plus faible`, plafonnée si une espèce est ≤ 42/100.
   Charges : moyenne des espèces au prorata, moins l'azote économisé, plus 30 €/ha de triage.
6. **Marge** : produits × prix − charges − irrigation (eau et énergie), avec les hypothèses de l'exploitant.
7. **Meilleur plan** : recherche en faisceau (12 branches) sur l'horizon. Critère par campagne :
   `marge moyenne − prudence × (marge moyenne − marge d'une mauvaise année)`, prudence 0, 0,5 ou 1.
   L'exploitant peut imposer n'importe quelle campagne ; les autres sont recalculées autour.
   Exclues par défaut (cases à cocher) : filières de niche, betterave et pomme de terre (contrat d'usine, matériel),
   luzerne et prairies (élevage ou acheteur de foin).
8. **Fourchette cumulée** : 2 000 enchaînements d'années tirés au hasard (graine fixe, résultats reproductibles).

## Limites connues

- Les cultures associées sortent presque toujours devant la culture pure (+150 à +250 €/ha) : leur LER vient
  d'essais souvent menés en bas intrants, et le référentiel ne distingue pas les itinéraires. À confronter à des
  résultats d'exploitations avant d'en faire un argument.
- Humidité et maladies ne sont pas modélisées : le tournesol peut sortir en Bretagne alors qu'il n'y est presque
  pas cultivé.
- Le champ « culture en place » est lu comme la dernière culture récoltée : si elle est encore en terre, les années
  affichées sont décalées d'un an (les calculs, eux, restent cohérents).

- Pas de tendance climatique : le futur ressemble aux dix dernières années. Un scénario DRIAS pourrait remplacer
  la série observée sans changer le reste.
- Prix et charges constants ; pas de maladies, verse ou grêle liées à une année précise.
- Le maraîchage et l'agroforesterie gardent l'évaluation simplifiée de `associations.ts` (pas de références de rendement).
- La fonction testable contre des récoltes réelles est `simulateCampaign` avec la météo d'une année donnée :
  c'est elle qu'il faut confronter aux rendements Agreste par département.
