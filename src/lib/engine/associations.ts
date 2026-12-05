import type { SiteDiagnostic } from "../types";

/**
 * Base de connaissances des cultures associées (culture mixte / intercropping).
 * Chaque association indique son niveau de preuve : les synergies céréale–légumineuse sont
 * solidement établies (méta-analyses) ; beaucoup d'associations potagères relèvent du savoir
 * empirique — elles sont présentées comme telles.
 */

export type Evidence = "forte" | "modérée" | "empirique";
export type Scale = "grandes cultures" | "maraîchage" | "agroforesterie";
export type Mechanism = "azote" | "tuteur" | "couverture du sol" | "push-pull / ravageurs" | "complémentarité racinaire" | "lumière" | "pollinisateurs" | "brise-vent";

export interface AssocMember {
  name: string;
  /** Hauteur à maturité (m) — pour la vue 3D */
  heightM: number;
  color: string;
  /** Largeur de bande conseillée en culture en bandes (m) */
  stripWidthM: number;
  sowMonths: number[];
  harvestMonths: number[];
}

export interface Association {
  id: string;
  label: string;
  scale: Scale;
  members: AssocMember[];
  /** Fourchette du rapport d'équivalence de surface observée */
  ler: [number, number];
  mechanisms: Mechanism[];
  evidence: Evidence;
  /** Mode de conduite : mélange sur le rang, rangs alternés, bandes */
  layout: "mélange" | "rangs alternés" | "bandes";
  phMin: number;
  phMax: number;
  /** Pluie avril–sept minimale sans irrigation (mm) ; maraîchage : irrigation supposée */
  growingRainMin: number;
  needsIrrigation: boolean;
  /** Somme de températures base 6 °C requise (cultures d'été) */
  gddSummerMin?: number;
  frostSensitive: boolean;
  benefits: string;
  watchouts: string;
  sources: string;
  /** Id de l'association correspondante dans le catalogue économique de l'optimiseur */
  economicCropId?: string;
}

export const ASSOCIATIONS: Association[] = [
  {
    id: "ble_pois", label: "Blé tendre + pois d'hiver", scale: "grandes cultures", economicCropId: "assoc_ble_pois",
    members: [
      { name: "Blé tendre", heightM: 0.9, color: "#e9c46a", stripWidthM: 0, sowMonths: [10, 11], harvestMonths: [7] },
      { name: "Pois d'hiver", heightM: 0.6, color: "#76c893", stripWidthM: 0, sowMonths: [10, 11], harvestMonths: [7] },
    ],
    ler: [1.1, 1.3], mechanisms: ["azote", "tuteur", "push-pull / ravageurs"], evidence: "forte", layout: "mélange",
    phMin: 6, phMax: 8.3, growingRainMin: 220, needsIrrigation: false, frostSensitive: false,
    benefits: "Le blé sert de tuteur au pois (moins de verse), le pois fixe l'azote : −30 à −50 % d'engrais N, protéines du blé améliorées, moins de maladies et d'adventices.",
    watchouts: "Triage du grain à la récolte, débouché à sécuriser (collecteur acceptant les mélanges), réglage de la moissonneuse.",
    sources: "Bedoussac et al. 2015 (Agron. Sustain. Dev.) ; Pelzer et al. 2012 (Eur. J. Agron.) ; projet PerfCom (INRAE).",
  },
  {
    id: "ble_dur_pois", label: "Blé dur + pois d'hiver", scale: "grandes cultures", economicCropId: "assoc_ble_dur_pois",
    members: [
      { name: "Blé dur", heightM: 0.85, color: "#d4a373", stripWidthM: 0, sowMonths: [11], harvestMonths: [6, 7] },
      { name: "Pois d'hiver", heightM: 0.6, color: "#76c893", stripWidthM: 0, sowMonths: [11], harvestMonths: [6, 7] },
    ],
    ler: [1.1, 1.3], mechanisms: ["azote", "tuteur"], evidence: "forte", layout: "mélange",
    phMin: 6.5, phMax: 8.5, growingRainMin: 200, needsIrrigation: false, frostSensitive: false,
    benefits: "Référence pour le Sud-Ouest : teneur en protéines du blé dur augmentée (moins de mitadinage) avec moins d'azote.",
    watchouts: "Triage indispensable (exigences de pureté du blé dur).",
    sources: "Bedoussac & Justes 2010 (Plant and Soil) — INRAE Toulouse.",
  },
  {
    id: "orge_pois", label: "Orge de printemps + pois", scale: "grandes cultures", economicCropId: "assoc_orge_pois",
    members: [
      { name: "Orge de printemps", heightM: 0.75, color: "#e6cc8a", stripWidthM: 0, sowMonths: [2, 3], harvestMonths: [7] },
      { name: "Pois de printemps", heightM: 0.6, color: "#76c893", stripWidthM: 0, sowMonths: [2, 3], harvestMonths: [7] },
    ],
    ler: [1.15, 1.35], mechanisms: ["azote", "tuteur", "complémentarité racinaire"], evidence: "forte", layout: "mélange",
    phMin: 6, phMax: 8.3, growingRainMin: 230, needsIrrigation: false, frostSensitive: false,
    benefits: "Une des associations les mieux étudiées en Europe ; bonne maîtrise des adventices et rendement plus stable.",
    watchouts: "Proportion de semis à ajuster (souvent 50 % orge / 80 % pois de la dose pure).",
    sources: "Hauggaard-Nielsen et al. 2009 (Field Crops Res.) — essais européens INTERCROP.",
  },
  {
    id: "triticale_feverole", label: "Triticale + féverole (méteil)", scale: "grandes cultures", economicCropId: "assoc_triticale_feverole",
    members: [
      { name: "Triticale", heightM: 1.1, color: "#c9a227", stripWidthM: 0, sowMonths: [10, 11], harvestMonths: [7] },
      { name: "Féverole", heightM: 1.0, color: "#52b788", stripWidthM: 0, sowMonths: [10, 11], harvestMonths: [7] },
    ],
    ler: [1.05, 1.25], mechanisms: ["azote", "tuteur"], evidence: "modérée", layout: "mélange",
    phMin: 6, phMax: 8.5, growingRainMin: 220, needsIrrigation: false, frostSensitive: false,
    benefits: "Méteil rustique pour l'autonomie protéique des élevages, faible niveau d'intrants.",
    watchouts: "Valorisation surtout en autoconsommation animale.",
    sources: "Chambres d'agriculture (fiches méteils) ; Arvalis.",
  },
  {
    id: "colza_compagnes", label: "Colza + légumineuses compagnes gélives", scale: "grandes cultures",
    members: [
      { name: "Colza", heightM: 1.5, color: "#f6e05e", stripWidthM: 0, sowMonths: [8, 9], harvestMonths: [7] },
      { name: "Féverole / lentille / fenugrec (gélives)", heightM: 0.5, color: "#52b788", stripWidthM: 0, sowMonths: [8, 9], harvestMonths: [12] },
    ],
    ler: [1.0, 1.1], mechanisms: ["azote", "couverture du sol", "push-pull / ravageurs"], evidence: "forte", layout: "mélange",
    phMin: 6, phMax: 8.3, growingRainMin: 230, needsIrrigation: false, frostSensitive: false,
    benefits: "Les compagnes détruites par le gel restituent ~30 kg N/ha au colza, perturbent les insectes d'automne (altises, charançons) et couvrent le sol.",
    watchouts: "Nécessite un hiver assez froid pour détruire les compagnes ; sinon désherbage spécifique.",
    sources: "Terres Inovia — colza associé (Cadoux et al. 2015, OCL).",
  },
  {
    id: "mais_soja", label: "Maïs + soja en bandes", scale: "grandes cultures",
    members: [
      { name: "Maïs", heightM: 2.4, color: "#f4a261", stripWidthM: 6, sowMonths: [4, 5], harvestMonths: [10] },
      { name: "Soja", heightM: 0.9, color: "#90be6d", stripWidthM: 6, sowMonths: [5], harvestMonths: [9, 10] },
    ],
    ler: [1.05, 1.25], mechanisms: ["azote", "lumière", "complémentarité racinaire"], evidence: "modérée", layout: "bandes",
    phMin: 6, phMax: 7.8, growingRainMin: 380, needsIrrigation: false, gddSummerMin: 1450, frostSensitive: true,
    benefits: "Effet de bordure : les rangs de maïs en lisière profitent de plus de lumière ; le soja diversifie la rotation et ne demande pas d'azote. Bandes adaptées au matériel existant.",
    watchouts: "Largeur des bandes = multiple de la largeur du semoir et du pulvérisateur ; ombrage du soja en bordure.",
    sources: "Li et al. 2023 (Nature Plants, méta-analyse strip intercropping) ; essais Chine/États-Unis.",
  },
  {
    id: "ble_feverole", label: "Blé tendre + féverole d'hiver", scale: "grandes cultures",
    members: [
      { name: "Blé tendre", heightM: 0.9, color: "#e9c46a", stripWidthM: 0, sowMonths: [10, 11], harvestMonths: [7] },
      { name: "Féverole d'hiver", heightM: 1.0, color: "#52b788", stripWidthM: 0, sowMonths: [10, 11], harvestMonths: [7] },
    ],
    ler: [1.15, 1.32], mechanisms: ["azote", "complémentarité racinaire", "tuteur"], evidence: "forte", layout: "mélange",
    phMin: 6.2, phMax: 8.5, growingRainMin: 230, needsIrrigation: false, frostSensitive: false,
    benefits: "La féverole fixe l'azote et le restitue au blé ; pivot profond de la féverole et racines fasciculées du blé explorent des horizons différents ; moins de maladies foliaires et meilleure tenue à la verse.",
    watchouts: "Triage du grain ; débouché à sécuriser pour le mélange ; densité de féverole à réduire (environ 30 % de la dose pure).",
    sources: "Projet européen ReMIX (H2020) ; ITAB ; Arvalis. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "ble_dur_pois_chiche", label: "Blé dur + pois chiche", scale: "grandes cultures",
    members: [
      { name: "Blé dur", heightM: 0.85, color: "#d4a373", stripWidthM: 0, sowMonths: [11], harvestMonths: [6, 7] },
      { name: "Pois chiche", heightM: 0.5, color: "#b5e48c", stripWidthM: 0, sowMonths: [2, 3], harvestMonths: [7] },
    ],
    ler: [1.16, 1.3], mechanisms: ["azote", "complémentarité racinaire"], evidence: "modérée", layout: "rangs alternés",
    phMin: 6.5, phMax: 8.5, growingRainMin: 150, needsIrrigation: false, frostSensitive: false,
    benefits: "Deux espèces tolérantes au déficit hydrique d'été, adaptées au Sud et aux sols séchants ; le pois chiche fixe l'azote et explore les horizons profonds.",
    watchouts: "Dates de semis décalées (pois chiche au printemps) : semis en deux passages ; récolte à caler sur la maturité du pois chiche.",
    sources: "Projet ReMIX (H2020) ; programme LEGUMINOSE. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "ble_lentille", label: "Blé tendre + lentille", scale: "grandes cultures",
    members: [
      { name: "Blé tendre", heightM: 0.9, color: "#e9c46a", stripWidthM: 0, sowMonths: [3], harvestMonths: [7] },
      { name: "Lentille", heightM: 0.4, color: "#a3b18a", stripWidthM: 0, sowMonths: [3], harvestMonths: [7] },
    ],
    ler: [1.14, 1.28], mechanisms: ["tuteur", "azote"], evidence: "modérée", layout: "mélange",
    phMin: 6.5, phMax: 8.5, growingRainMin: 160, needsIrrigation: false, frostSensitive: false,
    benefits: "Le blé empêche la lentille de verser avant la récolte : récolte nettement facilitée ; association résiliente sur sols filtrants ou secs.",
    watchouts: "Lentille : filière sous contrat ; triage indispensable (exigences de pureté de la lentille).",
    sources: "Projet ReMIX (H2020) ; ITAB. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "epeautre_lentille", label: "Épeautre + lentille", scale: "grandes cultures",
    members: [
      { name: "Épeautre", heightM: 1.1, color: "#d6b88a", stripWidthM: 0, sowMonths: [10, 11], harvestMonths: [7, 8] },
      { name: "Lentille", heightM: 0.4, color: "#a3b18a", stripWidthM: 0, sowMonths: [3], harvestMonths: [7] },
    ],
    ler: [1.15, 1.29], mechanisms: ["tuteur", "azote"], evidence: "modérée", layout: "mélange",
    phMin: 6, phMax: 8.5, growingRainMin: 160, needsIrrigation: false, frostSensitive: false,
    benefits: "Adaptée aux sols pauvres, calcaires ou caillouteux, sans engrais azoté ; l'épeautre limite les adventices et soutient la lentille.",
    watchouts: "Deux filières de niche : débouchés à sécuriser avant semis ; triage.",
    sources: "ITAB ; projet ReMIX (H2020). Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "seigle_pois", label: "Seigle + pois protéagineux", scale: "grandes cultures",
    members: [
      { name: "Seigle", heightM: 1.4, color: "#cbb279", stripWidthM: 0, sowMonths: [10], harvestMonths: [7] },
      { name: "Pois d'hiver", heightM: 0.6, color: "#76c893", stripWidthM: 0, sowMonths: [10], harvestMonths: [7] },
    ],
    ler: [1.15, 1.28], mechanisms: ["tuteur", "azote", "couverture du sol"], evidence: "modérée", layout: "mélange",
    phMin: 5, phMax: 8, growingRainMin: 200, needsIrrigation: false, frostSensitive: false,
    benefits: "Pour les sols acides, pauvres ou froids où le blé peine ; le seigle protège de l'érosion et étouffe les adventices.",
    watchouts: "Seigle très haut : risque de verse du mélange ; débouché du seigle à vérifier.",
    sources: "ITAB ; projet ReMIX (H2020). Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "seigle_vesce", label: "Seigle + vesce (méteil)", scale: "grandes cultures",
    members: [
      { name: "Seigle", heightM: 1.4, color: "#cbb279", stripWidthM: 0, sowMonths: [9, 10], harvestMonths: [5, 6] },
      { name: "Vesce commune", heightM: 0.8, color: "#8fbc8f", stripWidthM: 0, sowMonths: [9, 10], harvestMonths: [5, 6] },
    ],
    ler: [1.16, 1.3], mechanisms: ["tuteur", "azote", "couverture du sol"], evidence: "modérée", layout: "mélange",
    phMin: 5, phMax: 8, growingRainMin: 180, needsIrrigation: false, frostSensitive: false,
    benefits: "Excellente tenue au gel et aux sols acides ou froids ; le seigle sert de tuteur à la vesce ; fourrage riche en protéines ou couvert productif.",
    watchouts: "Valorisation surtout en fourrage (ensilage, enrubannage) ; vesce envahissante si elle grène.",
    sources: "ITAB ; projet ReMIX (H2020). Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "avoine_vesce", label: "Avoine + vesce", scale: "grandes cultures",
    members: [
      { name: "Avoine", heightM: 1.0, color: "#e9d8a6", stripWidthM: 0, sowMonths: [3, 9], harvestMonths: [6, 7] },
      { name: "Vesce commune", heightM: 0.8, color: "#8fbc8f", stripWidthM: 0, sowMonths: [3, 9], harvestMonths: [6, 7] },
    ],
    ler: [1.16, 1.3], mechanisms: ["tuteur", "azote", "couverture du sol"], evidence: "modérée", layout: "mélange",
    phMin: 5, phMax: 7.8, growingRainMin: 200, needsIrrigation: false, frostSensitive: false,
    benefits: "L'avoine soutient la vesce et capte l'azote en excès ; très peu d'intrants et bonne maîtrise des adventices ; fourrage ou couvert productif.",
    watchouts: "Surtout valorisée en fourrage ; récolte grain délicate (maturités décalées).",
    sources: "ITAB ; Arvalis. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "avoine_lupin", label: "Avoine + lupin blanc", scale: "grandes cultures",
    members: [
      { name: "Avoine", heightM: 1.0, color: "#e9d8a6", stripWidthM: 0, sowMonths: [3], harvestMonths: [7, 8] },
      { name: "Lupin blanc", heightM: 0.8, color: "#c7d59f", stripWidthM: 0, sowMonths: [3], harvestMonths: [8] },
    ],
    ler: [1.15, 1.28], mechanisms: ["azote", "complémentarité racinaire", "tuteur"], evidence: "modérée", layout: "mélange",
    phMin: 5, phMax: 6.8, growingRainMin: 230, needsIrrigation: false, frostSensitive: false,
    benefits: "Association des sols acides ou sableux (pH < 6,5) où pois et féverole souffrent ; le lupin fixe l'azote et mobilise le phosphore.",
    watchouts: "Lupin calcifuge : à proscrire en sol calcaire ; filière lupin sous contrat.",
    sources: "ITAB ; Terres Inovia. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "tournesol_soja", label: "Tournesol + soja en bandes", scale: "grandes cultures",
    members: [
      { name: "Tournesol", heightM: 1.8, color: "#f9c74f", stripWidthM: 3, sowMonths: [4], harvestMonths: [9] },
      { name: "Soja", heightM: 0.9, color: "#90be6d", stripWidthM: 6, sowMonths: [5], harvestMonths: [9, 10] },
    ],
    ler: [1.12, 1.24], mechanisms: ["lumière", "azote", "pollinisateurs"], evidence: "empirique", layout: "bandes",
    phMin: 6, phMax: 7.8, growingRainMin: 300, needsIrrigation: false, gddSummerMin: 1350, frostSensitive: true,
    benefits: "Lumière partagée entre le tournesol haut et le soja bas ; le soja ne demande pas d'azote ; le tournesol attire les pollinisateurs.",
    watchouts: "Références françaises encore rares ; bandes calées sur la largeur du semoir et du pulvérisateur.",
    sources: "Terres Inovia ; programme LEGUMINOSE. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "sorgho_soja", label: "Sorgho grain + soja en bandes", scale: "grandes cultures",
    members: [
      { name: "Sorgho grain", heightM: 1.4, color: "#e76f51", stripWidthM: 3, sowMonths: [5], harvestMonths: [10] },
      { name: "Soja", heightM: 0.9, color: "#90be6d", stripWidthM: 6, sowMonths: [5], harvestMonths: [9, 10] },
    ],
    ler: [1.14, 1.26], mechanisms: ["lumière", "azote"], evidence: "empirique", layout: "bandes",
    phMin: 5.8, phMax: 7.8, growingRainMin: 280, needsIrrigation: false, gddSummerMin: 1450, frostSensitive: true,
    benefits: "Alternative au maïs + soja nettement plus économe en eau l'été ; complémentarité de lumière et d'azote.",
    watchouts: "Références françaises encore rares ; récoltes séparées par bande.",
    sources: "Terres Inovia ; programme LEGUMINOSE. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "luzerne_dactyle", label: "Prairie luzerne + dactyle", scale: "grandes cultures",
    members: [
      { name: "Luzerne", heightM: 0.8, color: "#40916c", stripWidthM: 0, sowMonths: [3, 4, 8], harvestMonths: [5, 6, 7, 9] },
      { name: "Dactyle", heightM: 0.9, color: "#95d5b2", stripWidthM: 0, sowMonths: [3, 4, 8], harvestMonths: [5, 6, 7, 9] },
    ],
    ler: [1.2, 1.35], mechanisms: ["azote", "complémentarité racinaire", "couverture du sol"], evidence: "forte", layout: "mélange",
    phMin: 6.2, phMax: 8.5, growingRainMin: 250, needsIrrigation: false, frostSensitive: false,
    benefits: "Prairie de 3 à 5 ans pour sols secs ou en pente : la luzerne nourrit le dactyle en azote, le dactyle limite la météorisation et l'érosion ; autonomie fourragère et protéique sans engrais azoté.",
    watchouts: "Luzerne exigeante en pH (au-dessus de 6,2) et en drainage ; débouché fourrager (élevage, déshydratation) nécessaire.",
    sources: "Arvalis ; ITAB. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "ray_grass_trefle_violet", label: "Prairie ray-grass + trèfle violet", scale: "grandes cultures",
    members: [
      { name: "Ray-grass anglais", heightM: 0.5, color: "#74c69d", stripWidthM: 0, sowMonths: [3, 4, 8, 9], harvestMonths: [5, 6, 7, 9] },
      { name: "Trèfle violet", heightM: 0.6, color: "#b5838d", stripWidthM: 0, sowMonths: [3, 4, 8, 9], harvestMonths: [5, 6, 7, 9] },
    ],
    ler: [1.18, 1.33], mechanisms: ["azote", "couverture du sol", "complémentarité racinaire"], evidence: "forte", layout: "mélange",
    phMin: 5.5, phMax: 8.2, growingRainMin: 300, needsIrrigation: false, frostSensitive: false,
    benefits: "Prairie temporaire des sols frais ou un peu humides : le trèfle apporte l'azote au ray-grass ; forte structuration du sol et stockage de carbone.",
    watchouts: "Trèfle violet peu pérenne (2 à 3 ans) ; sécheresse d'été marquée : préférer luzerne + dactyle.",
    sources: "Arvalis ; ITAB. Catalogue d'associations de Thomas (branche Recommendation).",
  },
  {
    id: "trois_soeurs", label: "Trois sœurs : maïs + haricot + courge", scale: "maraîchage",
    members: [
      { name: "Maïs", heightM: 2.2, color: "#f4a261", stripWidthM: 1.2, sowMonths: [5], harvestMonths: [9] },
      { name: "Haricot grimpant", heightM: 1.8, color: "#90be6d", stripWidthM: 0, sowMonths: [5, 6], harvestMonths: [8, 9] },
      { name: "Courge", heightM: 0.5, color: "#e76f51", stripWidthM: 1.2, sowMonths: [5, 6], harvestMonths: [9, 10] },
    ],
    ler: [1.1, 1.5], mechanisms: ["tuteur", "azote", "couverture du sol", "complémentarité racinaire"], evidence: "modérée", layout: "rangs alternés",
    phMin: 5.8, phMax: 7.5, growingRainMin: 0, needsIrrigation: true, gddSummerMin: 1300, frostSensitive: true,
    benefits: "Le maïs sert de tuteur, le haricot apporte de l'azote, les grandes feuilles de courge couvrent le sol (humidité, adventices).",
    watchouts: "Récolte manuelle ; semer le haricot quand le maïs fait 15–20 cm.",
    sources: "Postma & Lynch 2012 (Annals of Botany) ; savoirs autochtones d'Amérique du Nord.",
  },
  {
    id: "carotte_poireau", label: "Carotte + poireau (rangs alternés)", scale: "maraîchage",
    members: [
      { name: "Carotte", heightM: 0.35, color: "#f28c28", stripWidthM: 0.4, sowMonths: [3, 4, 5], harvestMonths: [7, 8, 9, 10] },
      { name: "Poireau", heightM: 0.6, color: "#74c69d", stripWidthM: 0.4, sowMonths: [4, 5, 6], harvestMonths: [9, 10, 11, 12] },
    ],
    ler: [1.0, 1.2], mechanisms: ["push-pull / ravageurs", "complémentarité racinaire"], evidence: "modérée", layout: "rangs alternés",
    phMin: 6, phMax: 7.5, growingRainMin: 0, needsIrrigation: true, frostSensitive: false,
    benefits: "Réduction observée des attaques de mouche de la carotte et de la teigne du poireau (brouillage olfactif).",
    watchouts: "L'effet varie selon les essais ; à combiner avec des filets anti-insectes si forte pression.",
    sources: "Uvah & Coaker 1984 (Entomol. Exp. Appl.) ; ITAB — fiches associations.",
  },
  {
    id: "laitue_tomate", label: "Tomate + laitue / basilic intercalaires", scale: "maraîchage",
    members: [
      { name: "Tomate (palissée)", heightM: 1.8, color: "#e63946", stripWidthM: 0.8, sowMonths: [5], harvestMonths: [7, 8, 9] },
      { name: "Laitue / basilic", heightM: 0.25, color: "#a7c957", stripWidthM: 0.4, sowMonths: [4, 5, 6], harvestMonths: [6, 7, 8] },
    ],
    ler: [1.1, 1.3], mechanisms: ["lumière", "couverture du sol"], evidence: "empirique", layout: "rangs alternés",
    phMin: 6, phMax: 7.5, growingRainMin: 0, needsIrrigation: true, gddSummerMin: 1200, frostSensitive: true,
    benefits: "Valorise l'espace entre les rangs de tomates avant leur pleine croissance (cycle court de la laitue).",
    watchouts: "Gain surtout spatial ; l'effet répulsif du basilic sur les ravageurs reste peu démontré.",
    sources: "Pratiques maraîchères ; ITAB. Niveau de preuve limité.",
  },
  {
    id: "chou_trefle", label: "Chou + trèfle blanc (sous-couvert)", scale: "maraîchage",
    members: [
      { name: "Chou", heightM: 0.5, color: "#5e9e6e", stripWidthM: 0.6, sowMonths: [5, 6], harvestMonths: [9, 10, 11] },
      { name: "Trèfle blanc", heightM: 0.15, color: "#b7e4c7", stripWidthM: 0, sowMonths: [4, 5], harvestMonths: [] },
    ],
    ler: [0.9, 1.1], mechanisms: ["push-pull / ravageurs", "couverture du sol", "azote"], evidence: "forte", layout: "mélange",
    phMin: 6, phMax: 7.8, growingRainMin: 0, needsIrrigation: true, frostSensitive: false,
    benefits: "Le sous-couvert réduit fortement la ponte de la mouche du chou et des piérides, protège le sol.",
    watchouts: "Concurrence pour l'eau et l'azote : tondre le trèfle, calibre parfois plus faible.",
    sources: "Finch & Collier 2003 (Entomol. Exp. Appl.) ; Theunissen 1994.",
  },
  {
    id: "agroforesterie", label: "Alignements d'arbres + grandes cultures (agroforesterie)", scale: "agroforesterie",
    members: [
      { name: "Lignes d'arbres (noyer, merisier, cormier…)", heightM: 8, color: "#606c38", stripWidthM: 3, sowMonths: [11, 12, 1, 2], harvestMonths: [] },
      { name: "Grandes cultures (rotation)", heightM: 0.9, color: "#e9c46a", stripWidthM: 27, sowMonths: [10], harvestMonths: [7] },
    ],
    ler: [1.1, 1.4], mechanisms: ["brise-vent", "complémentarité racinaire", "pollinisateurs"], evidence: "forte", layout: "bandes",
    phMin: 5.5, phMax: 8.5, growingRainMin: 200, needsIrrigation: false, frostSensitive: false,
    benefits: "Brise-vent, ombrage limitant l'échaudage, stockage de carbone, bois d'œuvre à long terme ; LER ≈ 1,3 sur une rotation complète.",
    watchouts: "Investissement initial (plants, protections) et perte de surface cultivée ~3–5 % ; retour économique à 20–40 ans. Aides plantation possibles (vérifier les dispositifs en vigueur).",
    sources: "Dupraz et al. 2005 — projet SAFE / INRAE Restinclières ; Agroof.",
  },
];

export const ANTAGONISMS: { a: string; b: string; why: string; evidence: Evidence }[] = [
  { a: "Tournesol", b: "Cultures suivantes sensibles", why: "Résidus allélopathiques (composés phénoliques) pouvant freiner la levée.", evidence: "modérée" },
  { a: "Seigle (couvert)", b: "Semis de petites graines (carotte, laitue)", why: "Benzoxazinoïdes allélopathiques libérés par les résidus.", evidence: "forte" },
  { a: "Noyer", b: "Tomate, pomme de terre", why: "Juglone libérée par les racines et les feuilles.", evidence: "forte" },
  { a: "Pois / légumineuses", b: "Pois / légumineuses (retour rapproché)", why: "Aphanomyces et autres maladies racinaires : 5–6 ans entre deux pois.", evidence: "forte" },
  { a: "Colza / choux (crucifères)", b: "Crucifères (retour rapproché)", why: "Hernie des crucifères, sclérotinia : allonger les rotations.", evidence: "forte" },
  { a: "Ail / oignon", b: "Pois / haricot", why: "Freinage de croissance rapporté par les jardiniers.", evidence: "empirique" },
];

export interface AssocScore {
  assoc: Association;
  score: number;
  reasons: string[];
  blockers: string[];
}

/** Adéquation d'une association aux conditions réelles de la parcelle. */
export function scoreAssociation(a: Association, d: SiteDiagnostic, irrigable: boolean): AssocScore {
  let score = 100;
  const reasons: string[] = [];
  const blockers: string[] = [];
  if (d.soil) {
    if (d.soil.ph < a.phMin) {
      score -= Math.min(40, (a.phMin - d.soil.ph) * 30);
      reasons.push(`pH ${d.soil.ph.toFixed(1)} sous l'optimum (${a.phMin}) — chaulage conseillé`);
    } else if (d.soil.ph > a.phMax) {
      score -= Math.min(40, (d.soil.ph - a.phMax) * 30);
      reasons.push(`pH ${d.soil.ph.toFixed(1)} au-dessus de l'optimum (${a.phMax})`);
    } else reasons.push(`pH ${d.soil.ph.toFixed(1)} adapté`);
  }
  if (d.climate) {
    if (a.needsIrrigation && !irrigable) {
      score -= 35;
      blockers.push("Maraîchage : accès à l'eau indispensable");
    } else if (!a.needsIrrigation && d.climate.growingRainMm < a.growingRainMin) {
      score -= Math.min(35, ((a.growingRainMin - d.climate.growingRainMm) / a.growingRainMin) * 80);
      reasons.push(`Pluie de printemps-été ${Math.round(d.climate.growingRainMm)} mm < ${a.growingRainMin} mm`);
    }
    if (a.gddSummerMin && d.climate.gddSummerCrops < a.gddSummerMin) {
      const r = d.climate.gddSummerCrops / a.gddSummerMin;
      score -= Math.min(50, (1 - r) * 120);
      if (r < 0.8) blockers.push("Saison trop fraîche pour les cultures d'été de l'association");
      else reasons.push("Somme de températures juste suffisante");
    }
    if (a.frostSensitive && (d.climate.lastSpringFrostDoy ?? 0) > 125) {
      score -= 10;
      reasons.push("Gelées tardives : semis à retarder");
    }
    if (a.mechanisms.includes("brise-vent") && d.climate.heatDaysPerYear > 6) {
      score += 5;
      reasons.push(`Arbres utiles contre l'échaudage (${d.climate.heatDaysPerYear.toFixed(0)} j > 32 °C/an)`);
    }
    if (a.mechanisms.includes("couverture du sol") && d.climate.summerDeficitMm > 300) {
      score += 3;
      reasons.push("Couverture du sol précieuse face au déficit hydrique estival");
    }
  }
  if (d.relief && d.relief.slopePct > 6 && a.layout === "bandes") {
    score += 5;
    reasons.push(`Bandes à implanter en courbes de niveau (pente ${d.relief.slopePct.toFixed(1)} %) contre l'érosion`);
  }
  return { assoc: a, score: Math.max(0, Math.min(100, Math.round(score))), reasons, blockers };
}

export function rankAssociations(d: SiteDiagnostic, irrigable: boolean, scale?: Scale): AssocScore[] {
  return ASSOCIATIONS.filter((a) => !scale || a.scale === scale)
    .map((a) => scoreAssociation(a, d, irrigable))
    .sort((x, y) => Number(x.blockers.length > 0) - Number(y.blockers.length > 0) || y.score - x.score || y.assoc.ler[1] - x.assoc.ler[1]);
}
