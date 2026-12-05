/**
 * Référentiel cultures TERRA.
 *
 * Les valeurs économiques sont des RÉFÉRENCES NATIONALES INDICATIVES (France, moyennes récentes)
 * destinées à pré-remplir les hypothèses. Chaque exploitant doit les remplacer par ses propres
 * rendements, prix de vente et charges (écran « Hypothèses » et « Suivi »), qui priment toujours.
 *
 * Sources principales :
 *  - Rendements : Agreste, Statistique agricole annuelle (moyennes 2019–2023, France métropolitaine).
 *  - Prix : FranceAgriMer / cotations rendu-port, moyennes campagnes 2023-24 et 2024-25 (ordre de grandeur).
 *  - Charges opérationnelles (semences, engrais, phytos) : Arvalis / Terres Inovia / chambres d'agriculture,
 *    fiches coûts de production — ordres de grandeur grandes cultures conventionnelles.
 *  - Exigences agronomiques : Arvalis, Terres Inovia, Terres Univia, GNIS ; synthèses FAO Ecocrop.
 *  - Associations céréales–légumineuses (LER) : Bedoussac et al. 2015, Agron. Sustain. Dev. 35:911–935 ;
 *    Pelzer et al. 2012, Eur. J. Agron. 40:39–53.
 */

export type CropFamily =
  | "cereale_hiver"
  | "cereale_ete"
  | "oleagineux"
  | "legumineuse"
  | "fourrage"
  | "racine"
  | "association";

export type Season = "hiver" | "printemps" | "ete";

export interface CropEconomics {
  yieldTPerHa: number;
  /** Rendement si irrigué (si différent) */
  irrigatedYieldTPerHa?: number;
  pricePerT: number;
  /** Charges opérationnelles hors irrigation, €/ha */
  variableCostPerHa: number;
  /** Besoin net d'irrigation en année moyenne si irrigué, mm */
  irrigationMm?: number;
}

export interface CropRequirements {
  phMin: number;
  phMax: number;
  /** Argile max tolérée (%) avant pénalité */
  clayMax: number;
  /** Sable max toléré (%) avant pénalité */
  sandMax: number;
  /** Pluie avril–septembre minimale en sec (mm) */
  growingRainMin: number;
  /** 0 = très sensible à la sécheresse, 1 = très tolérante */
  droughtTolerance: number;
  /** Somme de températures nécessaire (base 6 °C, avr–sept) pour les cultures d'été */
  gddSummerMin?: number;
  /** Sensible aux gelées tardives de printemps */
  springFrostSensitive: boolean;
  /** Tolérance à l'excès d'eau (0–1) */
  waterloggingTolerance: number;
  /** Pente max conseillée (%) — au-delà risque d'érosion fort (sols nus l'hiver / cultures sarclées) */
  slopeMax: number;
}

export interface Crop {
  id: string;
  label: string;
  family: CropFamily;
  season: Season;
  /** Codes RPG correspondants (pour reconnaître la culture déclarée) */
  rpgCodes: string[];
  nFixing: boolean;
  /** Délai de retour minimal conseillé sur la même parcelle (années) */
  returnYears: number;
  /** Sensibilité du rendement à une sécheresse sévère (fraction de perte, 0–1) */
  droughtSensitivity: number;
  econ: CropEconomics;
  req: CropRequirements;
  color: string;
  /** Pour les associations : composantes et rendement relatif de chacune vs culture pure */
  components?: { cropId: string; relativeYield: number }[];
  /** « contrat » : filière de niche, débouché à sécuriser avant semis (moins de 1 % de la sole nationale) */
  market?: "contrat";
  notes?: string;
}

export const CROPS: Crop[] = [
  {
    id: "ble_tendre", label: "Blé tendre d'hiver", family: "cereale_hiver", season: "hiver",
    rpgCodes: ["BTH"], nFixing: false, returnYears: 1, droughtSensitivity: 0.25, color: "#e9c46a",
    econ: { yieldTPerHa: 7.0, pricePerT: 200, variableCostPerHa: 720 },
    req: { phMin: 5.8, phMax: 8.3, clayMax: 45, sandMax: 75, growingRainMin: 250, droughtTolerance: 0.5, springFrostSensitive: false, waterloggingTolerance: 0.4, slopeMax: 12 },
  },
  {
    id: "ble_dur", label: "Blé dur d'hiver", family: "cereale_hiver", season: "hiver",
    rpgCodes: ["BDH", "BDP"], nFixing: false, returnYears: 2, droughtSensitivity: 0.25, color: "#d4a373",
    econ: { yieldTPerHa: 5.3, pricePerT: 290, variableCostPerHa: 780 },
    req: { phMin: 6.5, phMax: 8.5, clayMax: 50, sandMax: 65, growingRainMin: 200, droughtTolerance: 0.6, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 12 },
  },
  {
    id: "orge_hiver", label: "Orge d'hiver", family: "cereale_hiver", season: "hiver",
    rpgCodes: ["ORH"], nFixing: false, returnYears: 1, droughtSensitivity: 0.2, color: "#d9b86c",
    econ: { yieldTPerHa: 6.5, pricePerT: 180, variableCostPerHa: 620 },
    req: { phMin: 6.0, phMax: 8.5, clayMax: 40, sandMax: 75, growingRainMin: 220, droughtTolerance: 0.55, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 12 },
  },
  {
    id: "orge_printemps", label: "Orge de printemps", family: "cereale_hiver", season: "printemps",
    rpgCodes: ["ORP"], nFixing: false, returnYears: 1, droughtSensitivity: 0.3, color: "#e6cc8a",
    econ: { yieldTPerHa: 5.8, pricePerT: 205, variableCostPerHa: 520 },
    req: { phMin: 6.0, phMax: 8.5, clayMax: 40, sandMax: 70, growingRainMin: 250, droughtTolerance: 0.4, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 10 },
  },
  {
    id: "triticale", label: "Triticale", family: "cereale_hiver", season: "hiver",
    rpgCodes: ["TTH", "TTP"], nFixing: false, returnYears: 1, droughtSensitivity: 0.2, color: "#c9a227",
    econ: { yieldTPerHa: 5.5, pricePerT: 175, variableCostPerHa: 480 },
    req: { phMin: 5.0, phMax: 8.3, clayMax: 45, sandMax: 85, growingRainMin: 200, droughtTolerance: 0.6, springFrostSensitive: false, waterloggingTolerance: 0.4, slopeMax: 14 },
  },
  {
    id: "mais_grain", label: "Maïs grain", family: "cereale_ete", season: "ete",
    rpgCodes: ["MIS"], nFixing: false, returnYears: 1, droughtSensitivity: 0.45, color: "#f4a261",
    econ: { yieldTPerHa: 8.5, irrigatedYieldTPerHa: 11.5, pricePerT: 190, variableCostPerHa: 950, irrigationMm: 200 },
    req: { phMin: 5.8, phMax: 8.0, clayMax: 40, sandMax: 75, growingRainMin: 380, droughtTolerance: 0.2, gddSummerMin: 1500, springFrostSensitive: true, waterloggingTolerance: 0.3, slopeMax: 6 },
  },
  {
    id: "sorgho", label: "Sorgho grain", family: "cereale_ete", season: "ete",
    rpgCodes: ["SOG"], nFixing: false, returnYears: 1, droughtSensitivity: 0.25, color: "#e76f51",
    econ: { yieldTPerHa: 5.8, irrigatedYieldTPerHa: 7.5, pricePerT: 180, variableCostPerHa: 450, irrigationMm: 90 },
    req: { phMin: 5.5, phMax: 8.5, clayMax: 50, sandMax: 75, growingRainMin: 220, droughtTolerance: 0.7, gddSummerMin: 1500, springFrostSensitive: true, waterloggingTolerance: 0.3, slopeMax: 6 },
  },
  {
    id: "tournesol", label: "Tournesol", family: "oleagineux", season: "ete",
    rpgCodes: ["TRN"], nFixing: false, returnYears: 3, droughtSensitivity: 0.25, color: "#f9c74f",
    econ: { yieldTPerHa: 2.4, irrigatedYieldTPerHa: 3.0, pricePerT: 420, variableCostPerHa: 390, irrigationMm: 60 },
    req: { phMin: 6.0, phMax: 8.5, clayMax: 45, sandMax: 75, growingRainMin: 200, droughtTolerance: 0.7, gddSummerMin: 1300, springFrostSensitive: true, waterloggingTolerance: 0.2, slopeMax: 8 },
  },
  {
    id: "colza", label: "Colza d'hiver", family: "oleagineux", season: "hiver",
    rpgCodes: ["CZH"], nFixing: false, returnYears: 4, droughtSensitivity: 0.3, color: "#f6e05e",
    econ: { yieldTPerHa: 3.3, pricePerT: 440, variableCostPerHa: 750 },
    req: { phMin: 6.0, phMax: 8.3, clayMax: 45, sandMax: 65, growingRainMin: 230, droughtTolerance: 0.4, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 12 },
  },
  {
    id: "soja", label: "Soja", family: "legumineuse", season: "ete",
    rpgCodes: ["SOJ"], nFixing: true, returnYears: 3, droughtSensitivity: 0.4, color: "#90be6d",
    econ: { yieldTPerHa: 2.6, irrigatedYieldTPerHa: 3.4, pricePerT: 410, variableCostPerHa: 430, irrigationMm: 150 },
    req: { phMin: 6.0, phMax: 7.8, clayMax: 40, sandMax: 70, growingRainMin: 330, droughtTolerance: 0.3, gddSummerMin: 1300, springFrostSensitive: true, waterloggingTolerance: 0.3, slopeMax: 6 },
  },
  {
    id: "pois", label: "Pois protéagineux", family: "legumineuse", season: "printemps",
    rpgCodes: ["PPR", "PHI", "PH", "PPO"], nFixing: true, returnYears: 5, droughtSensitivity: 0.35, color: "#76c893",
    econ: { yieldTPerHa: 3.5, pricePerT: 250, variableCostPerHa: 430 },
    req: { phMin: 6.0, phMax: 8.3, clayMax: 40, sandMax: 70, growingRainMin: 200, droughtTolerance: 0.35, springFrostSensitive: false, waterloggingTolerance: 0.2, slopeMax: 10 },
  },
  {
    id: "feverole", label: "Féverole", family: "legumineuse", season: "hiver",
    rpgCodes: ["FVL", "FEV", "FVT"], nFixing: true, returnYears: 4, droughtSensitivity: 0.35, color: "#52b788",
    econ: { yieldTPerHa: 3.0, pricePerT: 265, variableCostPerHa: 400 },
    req: { phMin: 6.2, phMax: 8.5, clayMax: 55, sandMax: 60, growingRainMin: 230, droughtTolerance: 0.35, springFrostSensitive: false, waterloggingTolerance: 0.4, slopeMax: 12 },
  },
  {
    id: "pois_chiche", label: "Pois chiche", family: "legumineuse", season: "printemps",
    rpgCodes: ["PCH"], nFixing: true, returnYears: 4, droughtSensitivity: 0.2, color: "#b5e48c",
    market: "contrat",
    econ: { yieldTPerHa: 1.8, pricePerT: 600, variableCostPerHa: 420 },
    req: { phMin: 6.5, phMax: 8.5, clayMax: 40, sandMax: 70, growingRainMin: 150, droughtTolerance: 0.8, springFrostSensitive: false, waterloggingTolerance: 0.1, slopeMax: 10 },
  },
  {
    id: "lentille", label: "Lentille", family: "legumineuse", season: "printemps",
    rpgCodes: ["LEC"], nFixing: true, returnYears: 5, droughtSensitivity: 0.25, color: "#a3b18a",
    market: "contrat",
    econ: { yieldTPerHa: 1.5, pricePerT: 750, variableCostPerHa: 380 },
    req: { phMin: 6.5, phMax: 8.5, clayMax: 35, sandMax: 65, growingRainMin: 160, droughtTolerance: 0.7, springFrostSensitive: false, waterloggingTolerance: 0.1, slopeMax: 10 },
  },
  {
    id: "luzerne", label: "Luzerne (foin)", family: "fourrage", season: "printemps",
    rpgCodes: ["LUZ", "LUD"], nFixing: true, returnYears: 5, droughtSensitivity: 0.2, color: "#40916c",
    econ: { yieldTPerHa: 10, irrigatedYieldTPerHa: 14, pricePerT: 140, variableCostPerHa: 380, irrigationMm: 150 },
    req: { phMin: 6.5, phMax: 8.5, clayMax: 45, sandMax: 75, growingRainMin: 250, droughtTolerance: 0.75, springFrostSensitive: false, waterloggingTolerance: 0.1, slopeMax: 25 },
    notes: "Culture pluriannuelle (3 ans) : marge annuelle moyenne, couvre le sol (anti-érosion).",
  },
  {
    id: "betterave", label: "Betterave sucrière", family: "racine", season: "printemps",
    rpgCodes: ["BTN"], nFixing: false, returnYears: 4, droughtSensitivity: 0.35, color: "#dda15e",
    econ: { yieldTPerHa: 82, pricePerT: 40, variableCostPerHa: 1350, irrigatedYieldTPerHa: 95, irrigationMm: 120 },
    req: { phMin: 6.5, phMax: 8.3, clayMax: 35, sandMax: 60, growingRainMin: 330, droughtTolerance: 0.35, springFrostSensitive: true, waterloggingTolerance: 0.2, slopeMax: 6 },
  },
  {
    id: "pomme_de_terre", label: "Pomme de terre de consommation", family: "racine", season: "printemps",
    rpgCodes: ["PTC", "PTF"], nFixing: false, returnYears: 4, droughtSensitivity: 0.4, color: "#bc6c25",
    econ: { yieldTPerHa: 42, irrigatedYieldTPerHa: 50, pricePerT: 170, variableCostPerHa: 4300, irrigationMm: 150 },
    req: { phMin: 5.2, phMax: 7.5, clayMax: 30, sandMax: 80, growingRainMin: 330, droughtTolerance: 0.25, springFrostSensitive: true, waterloggingTolerance: 0.1, slopeMax: 6 },
  },
  {
    id: "chanvre", label: "Chanvre", family: "oleagineux", season: "printemps",
    rpgCodes: ["CHV", "CHA"], nFixing: false, returnYears: 3, droughtSensitivity: 0.3, color: "#606c38",
    market: "contrat",
    econ: { yieldTPerHa: 7.5, pricePerT: 150, variableCostPerHa: 520 },
    req: { phMin: 6.0, phMax: 8.0, clayMax: 40, sandMax: 65, growingRainMin: 280, droughtTolerance: 0.45, springFrostSensitive: true, waterloggingTolerance: 0.2, slopeMax: 10 },
    notes: "Paille + chènevis valorisés en contrat ; vérifier la présence d'un débouché local.",
  },
  // --- Espèces reprises du catalogue de Thomas (Recommendation/data/plants.json, fiches FAO EcoCrop) ---
  {
    id: "avoine", label: "Avoine", family: "cereale_hiver", season: "printemps",
    rpgCodes: ["AVH", "AVP"], nFixing: false, returnYears: 2, droughtSensitivity: 0.3, color: "#e9d8a6",
    market: "contrat",
    econ: { yieldTPerHa: 4.6, pricePerT: 195, variableCostPerHa: 420 },
    req: { phMin: 5.0, phMax: 7.8, clayMax: 45, sandMax: 80, growingRainMin: 230, droughtTolerance: 0.45, springFrostSensitive: false, waterloggingTolerance: 0.5, slopeMax: 12 },
    notes: "Rustique, tolère les sols acides et un peu humides ; bonne céréale de diversification (avoine nue ou floconnerie sous contrat).",
  },
  {
    id: "seigle", label: "Seigle", family: "cereale_hiver", season: "hiver",
    rpgCodes: ["SGH", "SGP"], nFixing: false, returnYears: 1, droughtSensitivity: 0.15, color: "#cbb279",
    market: "contrat",
    econ: { yieldTPerHa: 4.8, pricePerT: 180, variableCostPerHa: 380 },
    req: { phMin: 4.8, phMax: 8.2, clayMax: 40, sandMax: 90, growingRainMin: 180, droughtTolerance: 0.7, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 14 },
    notes: "Céréale des sols pauvres, sableux ou acides, et de l'altitude.",
  },
  {
    id: "epeautre", label: "Épeautre", family: "cereale_hiver", season: "hiver",
    rpgCodes: ["EPE"], nFixing: false, returnYears: 2, droughtSensitivity: 0.2, color: "#d6b88a",
    market: "contrat",
    econ: { yieldTPerHa: 4.0, pricePerT: 300, variableCostPerHa: 380 },
    req: { phMin: 5.5, phMax: 8.3, clayMax: 40, sandMax: 80, growingRainMin: 200, droughtTolerance: 0.6, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 14 },
    notes: "Blé vêtu rustique, peu d'intrants ; prix lié au décorticage et à la filière.",
  },
  {
    id: "lin", label: "Lin oléagineux", family: "oleagineux", season: "printemps",
    rpgCodes: ["LIH", "LIP"], nFixing: false, returnYears: 6, droughtSensitivity: 0.3, color: "#8fb8de",
    market: "contrat",
    econ: { yieldTPerHa: 1.9, pricePerT: 500, variableCostPerHa: 400 },
    req: { phMin: 5.5, phMax: 7.8, clayMax: 40, sandMax: 65, growingRainMin: 200, droughtTolerance: 0.45, springFrostSensitive: false, waterloggingTolerance: 0.2, slopeMax: 10 },
    notes: "Retour sur la même parcelle tous les 6 à 7 ans (fusariose).",
  },
  {
    id: "sarrasin", label: "Sarrasin", family: "cereale_ete", season: "ete",
    rpgCodes: ["SRS"], nFixing: false, returnYears: 2, droughtSensitivity: 0.35, color: "#b07d62",
    market: "contrat",
    econ: { yieldTPerHa: 1.5, pricePerT: 600, variableCostPerHa: 250 },
    req: { phMin: 4.5, phMax: 7.5, clayMax: 35, sandMax: 85, growingRainMin: 250, droughtTolerance: 0.35, gddSummerMin: 900, springFrostSensitive: true, waterloggingTolerance: 0.2, slopeMax: 12 },
    notes: "Cycle court (moins de 100 jours), sans engrais ni traitement ; sensible au gel et à la sécheresse à la floraison.",
  },
  {
    id: "lupin", label: "Lupin blanc", family: "legumineuse", season: "printemps",
    rpgCodes: ["LDH", "LDP"], nFixing: true, returnYears: 5, droughtSensitivity: 0.35, color: "#c7d59f",
    market: "contrat",
    econ: { yieldTPerHa: 2.6, pricePerT: 340, variableCostPerHa: 420 },
    req: { phMin: 5.0, phMax: 7.0, clayMax: 35, sandMax: 80, growingRainMin: 230, droughtTolerance: 0.4, springFrostSensitive: false, waterloggingTolerance: 0.2, slopeMax: 10 },
    notes: "Calcifuge : à éviter au-dessus de pH 7 ou en présence de calcaire actif.",
  },
  {
    id: "prairie_temporaire", label: "Prairie temporaire (ray-grass, trèfle, dactyle)", family: "fourrage", season: "printemps",
    rpgCodes: ["PTR", "RGA", "FET", "MLG", "TRE", "PRL"], nFixing: false, returnYears: 1, droughtSensitivity: 0.3, color: "#74c69d",
    econ: { yieldTPerHa: 8.5, pricePerT: 110, variableCostPerHa: 280 },
    req: { phMin: 5.0, phMax: 8.4, clayMax: 60, sandMax: 85, growingRainMin: 300, droughtTolerance: 0.45, springFrostSensitive: false, waterloggingTolerance: 0.6, slopeMax: 35 },
    notes: "Rendement en tonnes de matière sèche, valorisé au prix de l'herbe sur pied : la marge réelle dépend de l'élevage. Couvre le sol toute l'année, restaure la matière organique.",
  },
  // --- Cultures associées (intercropping) ---
  {
    id: "assoc_ble_pois", label: "Association blé tendre + pois d'hiver", family: "association", season: "hiver",
    rpgCodes: ["MCR", "MPC"], nFixing: true, returnYears: 2, droughtSensitivity: 0.2, color: "#cdb4db",
    components: [{ cropId: "ble_tendre", relativeYield: 0.72 }, { cropId: "pois", relativeYield: 0.5 }],
    econ: { yieldTPerHa: 0, pricePerT: 0, variableCostPerHa: 560 },
    req: { phMin: 6.0, phMax: 8.3, clayMax: 40, sandMax: 70, growingRainMin: 220, droughtTolerance: 0.55, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 12 },
    notes: "LER ≈ 1,2 (Bedoussac et al. 2015). Fertilisation N réduite d'environ 40 %. Prévoir le triage du grain (coût inclus dans les charges).",
  },
  {
    id: "assoc_ble_dur_pois", label: "Association blé dur + pois d'hiver", family: "association", season: "hiver",
    rpgCodes: [], nFixing: true, returnYears: 2, droughtSensitivity: 0.2, color: "#b8c0ff",
    components: [{ cropId: "ble_dur", relativeYield: 0.75 }, { cropId: "pois", relativeYield: 0.45 }],
    econ: { yieldTPerHa: 0, pricePerT: 0, variableCostPerHa: 600 },
    req: { phMin: 6.5, phMax: 8.5, clayMax: 45, sandMax: 65, growingRainMin: 200, droughtTolerance: 0.6, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 12 },
    notes: "Associations blé dur–pois étudiées dans le Sud-Ouest (INRAE Toulouse, Bedoussac & Justes 2010) : LER ≈ 1,2 et teneur en protéines du blé améliorée.",
  },
  {
    id: "assoc_orge_pois", label: "Association orge + pois de printemps", family: "association", season: "printemps",
    rpgCodes: [], nFixing: true, returnYears: 2, droughtSensitivity: 0.25, color: "#ffc8dd",
    components: [{ cropId: "orge_printemps", relativeYield: 0.65 }, { cropId: "pois", relativeYield: 0.6 }],
    econ: { yieldTPerHa: 0, pricePerT: 0, variableCostPerHa: 430 },
    req: { phMin: 6.0, phMax: 8.3, clayMax: 40, sandMax: 70, growingRainMin: 230, droughtTolerance: 0.45, springFrostSensitive: false, waterloggingTolerance: 0.3, slopeMax: 10 },
    notes: "LER ≈ 1,25 (Hauggaard-Nielsen et al. 2009 ; Pelzer et al. 2012).",
  },
  {
    id: "assoc_triticale_feverole", label: "Association triticale + féverole", family: "association", season: "hiver",
    rpgCodes: [], nFixing: true, returnYears: 2, droughtSensitivity: 0.2, color: "#a2d2ff",
    components: [{ cropId: "triticale", relativeYield: 0.7 }, { cropId: "feverole", relativeYield: 0.5 }],
    econ: { yieldTPerHa: 0, pricePerT: 0, variableCostPerHa: 420 },
    req: { phMin: 6.0, phMax: 8.5, clayMax: 50, sandMax: 65, growingRainMin: 220, droughtTolerance: 0.55, springFrostSensitive: false, waterloggingTolerance: 0.4, slopeMax: 14 },
    notes: "Valorisation fréquente en autoconsommation (méteil grain). LER ≈ 1,2.",
  },
  {
    id: "jachere_mellifere", label: "Jachère mellifère / bande fleurie", family: "fourrage", season: "printemps",
    rpgCodes: ["JNO", "J5M", "J6P", "J6S", "JMP"], nFixing: false, returnYears: 1, droughtSensitivity: 0, color: "#ffafcc",
    econ: { yieldTPerHa: 0, pricePerT: 0, variableCostPerHa: 150 },
    req: { phMin: 4.5, phMax: 9, clayMax: 100, sandMax: 100, growingRainMin: 0, droughtTolerance: 1, springFrostSensitive: false, waterloggingTolerance: 0.8, slopeMax: 100 },
    notes: "Infrastructure agroécologique : aucune marge de production. Peut ouvrir droit à l'éco-régime PAC (non chiffré ici).",
  },
];

export const CROP_BY_ID: Record<string, Crop> = Object.fromEntries(CROPS.map((c) => [c.id, c]));

/** Retrouve la culture TERRA correspondant à un code RPG. */
export function cropFromRpgCode(code?: string | null): Crop | undefined {
  if (!code) return undefined;
  return CROPS.find((c) => c.rpgCodes.includes(code));
}

/** Rendement équivalent (LER) d'une association. */
export function landEquivalentRatio(c: Crop): number | null {
  if (!c.components) return null;
  return c.components.reduce((s, x) => s + x.relativeYield, 0);
}

export const FAMILY_LABELS: Record<CropFamily, string> = {
  cereale_hiver: "Céréales à paille",
  cereale_ete: "Céréales d'été",
  oleagineux: "Oléagineux / industrielles",
  legumineuse: "Légumineuses",
  fourrage: "Fourrages / couverts",
  racine: "Plantes sarclées",
  association: "Cultures associées",
};
