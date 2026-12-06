// Tests unitaires de lib/decision.
import { readFileSync } from "node:fs";
import { estCouvert } from "./implantation";
import { computeAides } from "./aides";
import { describe, expect, it } from "vitest";
import { agresteRegionalFactor, ASSOCIATIONS, partsSemees, principalIndex, estimateAssociationEconomics, PLANTS, recommendCrops, type AssociationRecommendation, type ParcelProfile } from "../../Recommendation";
import { aidesCulturesMixtes, baissesRelatives, comparaisonsMarge, conclusionSecheresse, cultureSeule, decision, economie, exploitation, HYPOTHESES_DEFAUT, RESERVE_SURFACE_INCONNUE, resilience, type Resilience } from "./decision";

function makeProfile(overrides: Partial<ParcelProfile> = {}): ParcelProfile {
  return {
    parcel: {
      id_parc: "TEST_1",
      lat: 48.35,
      lon: 1.55,
      surface_ha: 5.2,
      surface_m2: 52000,
      commune_insee: "28001",
      bio: false,
    },
    soil: {
      ph: 6.8,
      texture: { clay_pct: 22, silt_pct: 48, sand_pct: 30, texture_class: "Limon équilibré" },
      drainage: { class: "modere", available_water_capacity_mm: 140, hydromorphic: false },
      depth_and_stoniness: { useful_depth_cm: null, coarse_fragments_pct: 5 },
      fertility: {
        organic_matter_pct: 2.8,
        organic_carbon_g_kg: 16,
        nitrogen_g_kg: 1.5,
        phosphorus_mg_kg: null,
        potassium_mg_kg: null,
        cec_cmol_kg: 15,
      },
      salinity_and_limestone: { salinity_ds_m: null, active_limestone_pct: null },
      compaction: { bulk_density_g_cm3: 1.35 },
    },
    climate: {
      temperatures: {
        annual_mean_c: 11.5,
        min_extreme_c: null,
        max_extreme_c: null,
        growing_degree_days_base10: 1200,
        gdd_winter_crops: 2800,
        heat_days_per_year: 5,
        monthly_mean_c: [4.2, 5.1, 8.2, 11.0, 14.8, 18.2, 20.5, 20.3, 16.9, 12.6, 7.8, 4.9],
      },
      frost: {
        last_spring_frost_mm_dd: "04-10",
        first_autumn_frost_mm_dd: "11-05",
        frost_free_days: 209,
        frost_days_per_year: 38,
      },
      precipitation: {
        annual_mm: 680,
        heavy_rain_days_per_year: 1,
        rain_variability: 0.18,
        seasonal_mm: { spring: 170, summer: 140, autumn: 190, winter: 180 },
        monthly_mm: [],
      },
      evapotranspiration: {
        annual_etp_mm: 760,
        water_balance_mm: -80,
        summer_deficit_mm: 160,
        drought_events_per_year: null,
        max_consecutive_dry_days: null,
      },
      sunshine: {
        annual_hours: 1850,
        solar_radiation_mj_m2_day: null,
        photoperiod_min_winter_hours: 8.2,
        photoperiod_max_summer_hours: 16.0,
      },
      wind: { mean_speed_kmh: null, max_gust_kmh: null, dominant_direction_deg: null },
    },
    relief_and_environment: {
      altitude_m: 140,
      slope_pct: 1.5,
      aspect_deg: 180,
      hedgerows_present: null,
      shade_level: null,
      windbreak_present: null,
      wetland_proximity: null,
    },
    history: {
      previous_crop: { year: 2024, code_cultu: "BTH", label: "Blé tendre", botanical_family: "Poaceae", catch_crops: [] },
      rotation_history: [{ year: 2024, code_cultu: "BTH", label: "Blé tendre" }],
      local_sanitary_pressures: { pests: [], diseases: [] },
    },
    metadata: {
      generated_at: "2026-12-05T18:00:00Z",
      sources: { soil: "SoilGrids", climate: "Open-Meteo", relief: "IGN", history: "RPG" },
    },
    ...overrides,
  };
}


// Climat de Beauce : pluies mensuelles et ETP renseignées
const beauce = makeProfile({
  climate: {
    ...makeProfile().climate,
    precipitation: {
      ...makeProfile().climate.precipitation,
      monthly_mm: [50, 45, 48, 52, 62, 55, 58, 50, 52, 62, 58, 58],
    },
  },
});

describe("Aide à la décision", () => {
  const result = recommendCrops(beauce);
  const assoc = result.top_associations[0];

  it("chiffre le gain de marge et l'azote évité", () => {
    const eco = economie(assoc);
    expect(eco.margeMixteHa).toBeGreaterThan(0);
    expect(eco.co2eEviteKgHa).toBe(Math.round(eco.azoteEviteKgHa * 5.9));
  });

  it("en année sèche, la monoculture baisse et l'association reste au moins à la hauteur de son espèce la plus touchée", () => {
    const res = resilience(beauce, assoc)!;
    expect(res).not.toBeNull();
    const [normale, , tresSeche] = res.annees;
    expect(normale.mono).toBe(100);
    expect(tresSeche.mono).toBeLessThanOrEqual(normale.mono);
    // Compensation : l'association garde au moins le LER fois le maintien de l'espèce la plus touchée.
    // Elle ne perd pas forcément moins que la monoculture : un pois associé souffre plus du sec qu'une orge.
    const pire = Math.min(...tresSeche.especes.map((e) => e.maintien)) / 100;
    expect(tresSeche.mixte / 100).toBeGreaterThanOrEqual(((assoc.estimated_ler.min + assoc.estimated_ler.max) / 2) * pire - 0.01);
  });

  it("choisit la phrase de conclusion Sécheresse d'après les chiffres", () => {
    const res = (mono: number, mixte: number): Resilience => ({
      reference: { id: "ble_tendre", nom: "Blé tendre" },
      annees: [
        { annee: "normale", mono: 100, mixte: 120, especes: [] },
        { annee: "seche", mono, mixte, especes: [] },
        { annee: "tres_seche", mono, mixte, especes: [] },
      ],
    });
    // Le mélange perd 25 % contre 40 % : il tient mieux
    const mieux = res(60, 90);
    expect(baissesRelatives(mieux, "tres_seche")).toEqual({ mono: 40, mixte: 25 });
    expect(conclusionSecheresse(mieux, "tres_seche")).toContain("tient mieux");
    // Cas de la recette : 54 contre 65, même baisse relative (46 %) : au-dessus grâce au rendement combiné
    const combine = res(54, 65);
    const phrase = conclusionSecheresse(combine, "tres_seche");
    expect(phrase).toContain("seulement grâce à son rendement combiné");
    expect(phrase).not.toContain("compensent");
    expect(phrase).not.toContain("tient mieux");
    // Le mélange finit en dessous : il fait moins bien
    expect(conclusionSecheresse(res(70, 66), "tres_seche")).toContain("fait moins bien");
    // Année normale : écart de points, signe compris
    expect(conclusionSecheresse(mieux, "normale")).toContain("20 points de plus");
  });

  it("rend un verdict argumenté", () => {
    const eco = economie(assoc);
    const d = decision(assoc, eco, resilience(beauce, assoc), 20);
    expect(["recommande", "tester", "deconseille"]).toContain(d.verdict);
    expect(d.pour.length).toBeGreaterThan(0);
    expect(d.questions.length).toBeGreaterThan(0);
  });

  it("fait monter les aides avec la part de la ferme en culture mixte", () => {
    // un mélange récolté : un couvert, lui, coûte ses semences et son « gain » baisse avec la surface
    const recolte = result.top_associations.find((a) => !estCouvert(a)) ?? assoc;
    const p5 = exploitation(recolte, 150, 0.05);
    const p20 = exploitation(recolte, 150, 0.2);
    expect(p20.surfaceHa).toBeCloseTo(30);
    expect(p20.gainMargeEur).toBeGreaterThanOrEqual(p5.gainMargeEur);
    expect(p20.points).toBeGreaterThanOrEqual(p5.points);
  });
});

describe("Couvert non récolté", () => {
  const couvert = recommendCrops(beauce).top_associations.find((a) => /mellif/i.test(a.name));
  it.runIf(!!couvert)("ne compte ni récolte ni azote évité, seulement le coût des semences", () => {
    const eco = economie(couvert!, undefined, beauce);
    expect(eco.gainHa).toBeLessThan(0);
    expect(eco.azoteEviteKgHa).toBe(0);
    expect(eco.rendementQha).toBeNull();
    const dec = decision(couvert!, eco, null, 10);
    expect(dec.phrase).toMatch(/non récolté/);
  });
});

describe("Cas limites", () => {
  const ASSOCIATIONS_RECO = recommendCrops(beauce).top_associations;
  const couvert = ASSOCIATIONS_RECO.find((a) => estCouvert(a));
  it.runIf(!!couvert)("un couvert sans profil coûte ses semences, sans azote évité", () => {
    const eco = economie(couvert!);
    expect(eco.gainHa).toBeLessThan(0);
    expect(eco.azoteEviteKgHa).toBe(0);
  });
  it("rien n'est compté sur une ferme sans surface", () => {
    const p = exploitation(ASSOCIATIONS_RECO[0], 0, 0.2);
    expect(p).toMatchObject({ surfaceHa: 0, gainMargeEur: 0, aidesEur: 0, points: 0 });
  });
});

describe("Base du gain : la culture principale seule sur ce champ", () => {
  const assocs = recommendCrops(beauce).top_associations.filter((a) => !estCouvert(a));
  const fixatrice = new Set(PLANTS.filter((p) => p.nitrogen_fixer).map((p) => p.id));
  const recoltee = assocs.find((a) => cultureSeule(a, beauce) !== null);

  it("trouve au moins une association récoltée chiffrable", () => {
    expect(recoltee).toBeDefined();
  });

  it.runIf(!!recoltee)("gain = marge mixte − marge de la culture seule, pas le repère de 450 €/ha", () => {
    const eco = economie(recoltee!, undefined, beauce);
    expect(eco.cultureSeule).not.toBeNull();
    expect(eco.margeActuelleHa).toBe(eco.cultureSeule!.margeHa);
    expect(eco.margeActuelleHa).not.toBe(HYPOTHESES_DEFAUT.profitHa);
    expect(eco.gainHa).toBe(eco.margeMixteHa - eco.margeActuelleHa);
    expect(eco.margeMixteHa).toBe(Math.round(estimateAssociationEconomics(recoltee!, beauce, 1).grossMarginEurHa));
  });

  it.runIf(!!recoltee)("la culture seule reprend le rendement pur et le prix du moteur", () => {
    const seule = cultureSeule(recoltee!, beauce)!;
    const b0 = estimateAssociationEconomics(recoltee!, beauce, 1).speciesBreakdown[0];
    expect(seule.rendementQha).toBe(b0.pureYieldQha);
    expect(seule.produitHa).toBeCloseTo((b0.pureYieldQha / 10) * b0.priceEurPerT, 0);
    expect(seule.margeHa).toBe(Math.round(seule.produitHa - seule.chargesHa));
    expect(seule.chargesHa).toBeGreaterThan(0);
  });

  it("aucun azote évité sans légumineuse associée, ni quand la légumineuse est la culture principale", () => {
    for (const a of assocs) {
      const eco = economie(a, undefined, beauce);
      const ids = a.species.map((s) => s.id);
      const ip = principalIndex(a);
      if (fixatrice.has(ids[ip]) || !ids.some((id, i) => i !== ip && fixatrice.has(id))) {
        expect(eco.azoteEviteKgHa).toBe(0);
      }
      expect(eco.co2eEviteKgHa).toBe(Math.round(eco.azoteEviteKgHa * 5.9));
    }
  });

  it("un couvert n'a pas de culture seule : le Comparatif reprend la base du verdict", () => {
    for (const a of recommendCrops(beauce).top_associations.filter((x) => estCouvert(x))) {
      expect(cultureSeule(a, beauce)).toBeNull();
    }
  });

  it("une légumineuse principale n'achète pas d'azote ; l'azote évité ne dépasse jamais la dose", () => {
    for (const a of assocs) {
      const eco = economie(a, undefined, beauce);
      if (fixatrice.has(a.species[0].id)) expect(eco.azoteDoseKgHa).toBe(0);
      expect(eco.azoteEviteKgHa).toBeLessThanOrEqual(eco.azoteDoseKgHa);
    }
  });

  it("tous les chiffres restent finis, profil ou non", () => {
    for (const a of assocs) {
      for (const eco of [economie(a), economie(a, undefined, beauce)]) {
        for (const v of [eco.gainHa, eco.margeMixteHa, eco.margeActuelleHa, eco.azoteEviteKgHa, eco.co2eEviteKgHa]) {
          expect(Number.isFinite(v)).toBe(true);
        }
      }
    }
  });
});

describe("Gardes", () => {
  const modele = recommendCrops(beauce).top_associations.find((a) => !estCouvert(a))!;
  const avec = (o: Partial<AssociationRecommendation>) => ({ ...modele, ...o }) as AssociationRecommendation;

  it("une seule espèce ou aucune : rien à chiffrer", () => {
    for (const species of [[], modele.species.slice(0, 1)]) {
      const eco = economie(avec({ species }));
      expect(eco).toMatchObject({ gainHa: 0, azoteEviteKgHa: 0, co2eEviteKgHa: 0 });
    }
  });

  it("un LER illisible ne produit pas de NaN", () => {
    const eco = economie(avec({ estimated_ler: { ...modele.estimated_ler, min: Number.NaN, max: Number.NaN } }));
    expect(eco.gainHa).toBe(0);
    expect(Number.isFinite(eco.margeMixteHa)).toBe(true);
  });

  it("sans profil, un LER < 1 rapporte moins qu'un LER de 1", () => {
    const ler = (v: number) => economie(avec({ estimated_ler: { ...modele.estimated_ler, min: v, max: v } })).gainHa;
    expect(ler(0.8)).toBeLessThan(ler(1));
    expect(ler(1.2)).toBeGreaterThan(ler(1));
  });

  it("sans profil ni synergie, le mélange coûte son surcoût de semences et de tri", () => {
    const zero = Object.fromEntries(Object.keys(modele.synergy_breakdown).map((k) => [k, 0])) as AssociationRecommendation["synergy_breakdown"];
    const eco = economie(avec({ synergy_breakdown: zero, estimated_ler: { ...modele.estimated_ler, min: 1, max: 1 } }));
    expect(eco.gainHa).toBeLessThan(0);
  });
});

describe("Moteur : règles de chiffrage sourcées", () => {
  const top = recommendCrops(beauce).top_associations;
  const modele = top.find((a) => !estCouvert(a))!;
  const sp = (id: string, role = "compagne") => ({ id, common_name: id, role, individual_score: 70 });
  const assoc = (ids: [string, string?][], ler = 1.2) =>
    ({ ...modele, id: ids.map((x) => x[0]).join("_"), name: ids.map((x) => x[0]).join(" + "), layout_suggestion: "rangs alternés", species: ids.map(([id, role]) => sp(id, role)), estimated_ler: { min: ler, max: ler } }) as AssociationRecommendation;

  it("une plante de service n'est pas vendue", () => {
    const e = estimateAssociationEconomics(assoc([["tomate", "principale"], ["basilic"]]), beauce, 1);
    const basilic = e.speciesBreakdown.find((b) => b.speciesId === "basilic")!;
    expect(basilic.harvested).toBe(false);
    expect(basilic.revenueEurHa).toBe(0);
  });

  it("le LER ne gonfle pas une espèce récoltée seule au-delà de sa part", () => {
    const a = assoc([["colza", "culture principale"], ["feverole", "compagne gélive"], ["trefle_blanc", "couvre-sol"]], 1.2);
    const e = estimateAssociationEconomics(a, beauce, 1);
    const colza = e.speciesBreakdown[0];
    expect(colza.mixYieldQha).toBeLessThan(colza.pureYieldQha * 1.2);
    expect(colza.mixYieldQha).toBeGreaterThanOrEqual(colza.pureYieldQha);
    expect(e.costs.sortingEurHa).toBe(0);
  });

  it("aucune économie d'engrais sans légumineuse, et la marge brute exclut la mécanisation de base", () => {
    const e = estimateAssociationEconomics(assoc([["ble_tendre", "principale"], ["orge", "compagne"]]), beauce, 1);
    expect(e.nSavingRatePct).toBe(0);
    expect([0, 50]).toContain(e.costs.mechanizationEurHa);
    expect(e.grossMarginEurHa).toBe(e.grossRevenueEurHa - e.costs.totalOperationalEurHa);
  });

  it("un couvert d'interculture n'est pas récolté", () => {
    const a = { ...assoc([["sarrasin", "implantation rapide"], ["phacelie"]]), name: "Couvert mellifère", kind: "interculture" } as AssociationRecommendation;
    const e = estimateAssociationEconomics(a, beauce, 1);
    expect(e.grossRevenueEurHa).toBe(0);
  });

  it("lentille associée : la lentille est l'espèce principale de comparaison", () => {
    const a = assoc([["ble_tendre", "tuteur"], ["lentille", "légumineuse"]]);
    expect(cultureSeule(a, beauce)?.espece).toBe("lentille");
  });

  it("zones Agreste : Perpignan en Languedoc-Roussillon, Colmar en Alsace, Beauce en Centre-Val de Loire", () => {
    const at = (lat: number, lon: number) =>
      agresteRegionalFactor({ ...beauce, parcel: { ...beauce.parcel, lat, lon, commune_insee: null } }).zoneLabel;
    expect(at(42.7, 2.9)).toMatch(/Languedoc-Roussillon/);
    expect(at(48.08, 7.36)).toMatch(/Alsace/);
    expect(at(48.35, 1.55)).toMatch(/Centre-Val de Loire/);
  });

  it("blé de Beauce dans la fourchette Agreste régionale (70 à 85 q/ha)", () => {
    const e = estimateAssociationEconomics(assoc([["ble_tendre", "principale"], ["feverole"]]), beauce, 1);
    expect(e.speciesBreakdown[0].pureYieldQha).toBeGreaterThanOrEqual(70);
    expect(e.speciesBreakdown[0].pureYieldQha).toBeLessThanOrEqual(85);
  });
});

describe("Maraîchage", () => {
  const modele = recommendCrops(beauce).top_associations.find((a) => !estCouvert(a))!;
  const assoc = (ids: string[]) =>
    ({ ...modele, id: ids.join("_"), name: ids.join(" + "), species: ids.map((id) => ({ id, common_name: id, role: "culture", individual_score: 70 })) }) as AssociationRecommendation;
  it("un légume sans référence n'est pas chiffré et n'est jamais « recommandé »", () => {
    const a = assoc(["tomate", "basilic"]);
    const eco = economie(a, undefined, beauce);
    expect(eco.nonChiffre).toBe(true);
    expect(eco.gainHa).toBe(0);
    expect(decision({ ...a, score: 90 }, eco, null, 1).verdict).not.toBe("recommande");
  });
  it("carotte + poireau est chiffré avec les références des fiches légumes", () => {
    const eco = economie(assoc(["carotte", "poireau"]), undefined, beauce);
    expect(eco.nonChiffre).toBeFalsy();
    expect(eco.cultureSeule?.espece).toBe("carotte");
    expect(Number.isFinite(eco.gainHa)).toBe(true);
  });
});

describe("Comparatif : culture en place et culture principale seule", () => {
  const avecPrecedent = (code: string | null, label: string | null) =>
    makeProfile({
      ...beauce,
      history: {
        ...beauce.history,
        previous_crop: code
          ? { year: 2024, code_cultu: code, label: label ?? code, botanical_family: null, catch_crops: [] }
          : { year: null, code_cultu: null, label: null, botanical_family: null, catch_crops: [] },
      },
    });
  const betterave = avecPrecedent("BTN", "Betterave non fourragère");
  const recoltee = recommendCrops(betterave).top_associations.find(
    (a) => estimateAssociationEconomics(a, betterave, 1).principalAloneReference !== null,
  );

  it("trouve une association récoltée", () => {
    expect(recoltee).toBeDefined();
  });

  it.runIf(!!recoltee)("affiche les deux repères quand la culture en place est chiffrée, culture en place d'abord", () => {
    const econ = estimateAssociationEconomics(recoltee!, betterave, 11);
    const comps = comparaisonsMarge(econ, 11);
    expect(comps.map((c) => c.kind)).toEqual(["culture_en_place", "principale_seule"]);
    const [enPlace, seule] = comps;
    expect(enPlace.libelle).toBe("Betterave sucrière (supposée) en place (RPG 2024)");
    expect(enPlace.titre).toBe("Face à votre culture en place");
    expect(enPlace.rendementNonAjuste).toBe(true);
    expect(enPlace.margeRefHa).toBe(Math.round(econ.currentCropReference!.margeBruteEurHa));
    expect(seule.rendementNonAjuste).toBe(false);
    expect(seule.libelle).toBe(econ.principalAloneReference!.referenceLabel);
    for (const c of comps) {
      expect(c.ecartHa).toBe(Math.round(econ.grossMarginEurHa) - c.margeRefHa);
      expect(c.ecartTotalEur).toBe(Math.round(c.ecartHa * 11));
    }
  });

  it.runIf(!!recoltee)("la culture principale seule est la même base que le verdict", () => {
    const seule = comparaisonsMarge(estimateAssociationEconomics(recoltee!, betterave, 1), 1).at(-1)!;
    expect(seule.margeRefHa).toBe(Math.round(cultureSeule(recoltee!, betterave)!.margeHa));
  });

  it.runIf(!!recoltee)("une seule ligne quand la culture en place est la principale du mélange", () => {
    const id = estimateAssociationEconomics(recoltee!, betterave, 1).principalAloneReference!.speciesId;
    const codes: Record<string, string> = { ble_tendre: "BTH", orge: "ORH", avoine: "AVH", seigle: "SGH", triticale: "TTH", colza: "CZH", pois: "PPR", feverole: "FVL" };
    const code = codes[id];
    expect(code).toBeDefined();
    const comps = comparaisonsMarge(estimateAssociationEconomics(recoltee!, avecPrecedent(code, null), 1), 1);
    expect(comps).toHaveLength(1);
    expect(comps[0].kind).toBe("culture_en_place");
    expect(comps[0].titre).toContain("aussi la principale");
  });

  it.runIf(!!recoltee)("sans culture en place connue, seul le repère de la principale seule", () => {
    const comps = comparaisonsMarge(estimateAssociationEconomics(recoltee!, avecPrecedent(null, null), 1), 1);
    expect(comps.map((c) => c.kind)).toEqual(["principale_seule"]);
  });

  it("un couvert n'a aucun repère chiffré", () => {
    for (const a of recommendCrops(betterave).top_associations.filter((x) => estCouvert(x))) {
      expect(comparaisonsMarge(estimateAssociationEconomics(a, betterave, 1), 1)).toEqual([]);
    }
  });
});

describe("Écorégime hors de la carte Aides PAC : surface de l'exploitation non saisie", () => {
  const assoc = recommendCrops(beauce).top_associations[0];

  it("porte la même réserve que la carte quand la surface n'est pas saisie", () => {
    const a = aidesCulturesMixtes(assoc, 10, 40, false);
    expect(a.surfaceConnue).toBe(false);
    expect(a.reservePoints).toBe(RESERVE_SURFACE_INCONNUE);
    // Même calcul que la carte sans saisie : la parcelle tenue pour toute la surface
    const carte = computeAides(assoc, 10, { terresArablesHa: 10, surfaceExploitationConnue: false });
    expect(a.points).toBe(carte.ecoRegime.points);
    expect(carte.ecoRegime.surfaceConnue).toBe(false);
  });

  it("ne tient pas une surface déduite (parcelles enregistrées) pour une saisie", () => {
    const a40 = aidesCulturesMixtes(assoc, 10, 40, false);
    const a400 = aidesCulturesMixtes(assoc, 10, 400, false);
    expect(a400.points).toBe(a40.points);
    expect(a400.reservePoints).toBe(a40.reservePoints);
  });

  it("garde les aides couplées, propres à la parcelle, quelle que soit la surface", () => {
    expect(aidesCulturesMixtes(assoc, 10, 40, false).eur).toBe(aidesCulturesMixtes(assoc, 10, 40, true).eur);
  });

  it("retire la réserve quand la surface est saisie", () => {
    const a = aidesCulturesMixtes(assoc, 10, 40, true);
    expect(a.surfaceConnue).toBe(true);
    expect(a.reservePoints).toBeNull();
  });

  it("reprend mot pour mot le texte de la carte Aides PAC, sans tiret cadratin", () => {
    const carte = readFileSync(new URL("../components/AidesCard.tsx", import.meta.url), "utf8");
    expect(carte).toContain(RESERVE_SURFACE_INCONNUE);
    expect(RESERVE_SURFACE_INCONNUE).not.toContain("—");
  });
});

describe("Espèce principale et référence de comparaison, sur les 28 associations", () => {
  const modele = recommendCrops(beauce).top_associations.find((a) => !estCouvert(a))!;
  const nomDe = new Map(PLANTS.map((p) => [p.id, p.common_name]));
  const depuisRegle = (r: (typeof ASSOCIATIONS)[number]) =>
    ({
      ...modele,
      kind: (r as { kind?: string }).kind,
      id: r.id,
      name: r.name,
      layout_suggestion: r.layout_suggestion,
      estimated_ler: r.estimated_ler,
      species: r.species_ids.map((id) => ({ id, common_name: nomDe.get(id) ?? id, role: r.roles[id] ?? "", individual_score: 70 })),
    }) as AssociationRecommendation;
  const parId = new Map(ASSOCIATIONS.map((r) => [r.id, depuisRegle(r)]));
  const principale = (id: string) => {
    const a = parId.get(id)!;
    return a.species[principalIndex(a)].id;
  };

  // Rôle « culture principale » déclaré, sinon espèce semée à la plus forte part de sa dose (lentille à pleine
  // dose face à un tuteur à 20 %, Viguier et al. 2018 ; céréale à 60 % face à une légumineuse à 45 %)
  const ATTENDU: Record<string, string> = {
    ble_feverole: "ble_tendre",
    orge_pois: "orge",
    colza_feverole_trefle: "colza",
    avoine_vesce: "avoine",
    ble_lentille: "lentille",
    seigle_pois: "seigle",
    tournesol_soja: "tournesol",
    trois_soeurs: "mais",
    tomate_basilic_oeillet: "tomate",
    carotte_poireau: "carotte",
    chou_laitue_trefle: "chou",
    carotte_radis: "carotte",
    ble_dur_pois_chiche: "ble_dur",
    epeautre_lentille: "lentille",
    sorgho_soja: "sorgho",
    avoine_lupin: "avoine",
    cameline_lentille: "lentille",
    luzerne_dactyle: "luzerne",
    ray_grass_trefle_violet: "ray_grass",
    sarrasin_phacelie_trefle: "sarrasin",
    chanvre_trefle_blanc: "chanvre",
    aubergine_poivron_basilic: "aubergine",
    courgette_haricot_capucine: "courgette",
    fraise_bourrache_ail: "fraise",
    betterave_oignon_laitue: "betterave",
    panais_poireau_mache: "panais",
    lotier_ray_grass_trefle: "ray_grass",
    seigle_vesce: "seigle",
  };

  it("couvre les 28 associations du catalogue", () => {
    expect(ASSOCIATIONS).toHaveLength(28);
    expect(Object.keys(ATTENDU).sort()).toEqual(ASSOCIATIONS.map((r) => r.id).sort());
  });

  it.each(Object.entries(ATTENDU))("%s : principale %s", (id, attendu) => {
    expect(principale(id)).toBe(attendu);
  });

  it("le rôle « culture principale » déclaré l'emporte, même face à une lentille", () => {
    const a = {
      ...parId.get("ble_lentille")!,
      species: [
        { id: "lentille", common_name: "Lentille", role: "légumineuse compagne", individual_score: 70 },
        { id: "ble_tendre", common_name: "Blé tendre", role: "culture principale", individual_score: 70 },
      ],
    } as AssociationRecommendation;
    expect(a.species[principalIndex(a)].id).toBe("ble_tendre");
    // le mélange n'est alors plus chiffré comme une lentille tuteurée : le blé n'est plus semé à 20 %
    expect(partsSemees(a)[1]).toBeGreaterThan(partsSemees(a)[0]);
    expect(cultureSeule(a, beauce)?.speciesId).toBe("ble_tendre");
  });

  it("à part semée égale, la céréale passe avant les autres espèces", () => {
    const a = {
      ...parId.get("trois_soeurs")!,
      species: [
        { id: "haricot", common_name: "Haricot", role: "grimpante", individual_score: 70 },
        { id: "mais", common_name: "Maïs", role: "tuteur vertical", individual_score: 70 },
        { id: "courge", common_name: "Courge", role: "couvre-sol", individual_score: 70 },
      ],
    } as AssociationRecommendation;
    expect(a.species[principalIndex(a)].id).toBe("mais");
  });

  const avec = (code: string | null, label: string | null) =>
    makeProfile({
      ...beauce,
      history: {
        ...beauce.history,
        previous_crop: code
          ? { year: 2024, code_cultu: code, label: label ?? code, botanical_family: null, catch_crops: [] }
          : { year: null, code_cultu: null, label: null, botanical_family: null, catch_crops: [] },
      },
    });
  const inconnue = avec(null, null);

  const SEPT = ["ble_lentille", "epeautre_lentille", "cameline_lentille", "ble_feverole", "orge_pois", "colza_feverole_trefle", "tournesol_soja"];
  it.each(SEPT)("%s : Décision, Comparatif, PDF et assistant partent de la même culture seule", (id) => {
    const a = parId.get(id)!;
    const econ = estimateAssociationEconomics(a, inconnue, 1);
    const seule = cultureSeule(a, inconnue, econ);
    const eco = economie(a, undefined, inconnue);
    const ref = econ.principalAloneReference;
    expect(ref?.speciesId).toBe(ATTENDU[id]);
    expect(seule?.speciesId).toBe(ATTENDU[id]);
    expect(seule?.margeHa).toBe(ref?.margeBruteEurHa);
    expect(eco.cultureSeule?.margeHa).toBe(ref?.margeBruteEurHa);
    expect(eco.margeActuelleHa).toBe(ref?.margeBruteEurHa);
    // sans culture en place connue (parcelle de test), la référence retenue est la principale seule
    expect(econ.reference).toEqual(ref);
    const ligne = comparaisonsMarge(econ, 1).at(-1)!;
    expect(ligne.kind).toBe("principale_seule");
    expect(ligne.margeRefHa).toBe(Math.round(ref!.margeBruteEurHa));
    expect(ligne.libelle).toBe(`${nomDe.get(ATTENDU[id])} en culture pure`);
    expect(ligne.note).toBeUndefined();
  });

  it("blé tendre en place (BTH) : blé + lentille est d'abord comparé au blé, puis à la lentille seule", () => {
    const comps = comparaisonsMarge(estimateAssociationEconomics(parId.get("ble_lentille")!, avec("BTH", "Blé tendre d'hiver"), 1), 1);
    expect(comps.map((c) => c.libelle)).toEqual(["Blé tendre en place (RPG 2024)", "Lentille en culture pure"]);
  });

  describe("culture en place non chiffrable (pomme de terre, PTC)", () => {
    const ptc = avec("PTC", "Pomme de terre de consommation");
    const a = parId.get("ble_lentille")!;

    it("le moteur le signale au lieu de comparer en silence à la principale seule", () => {
      const econ = estimateAssociationEconomics(a, ptc, 1);
      expect(econ.currentCropReference).toBeNull();
      expect(econ.currentCropUnpricedLabel).toBe("Pomme de terre de consommation (RPG 2024)");
      expect(econ.reference?.kind).toBe("principale_seule");
    });

    it("le Comparatif et le PDF l'écrivent sous la ligne de comparaison", () => {
      const comps = comparaisonsMarge(estimateAssociationEconomics(a, ptc, 1), 1);
      expect(comps).toHaveLength(1);
      expect(comps[0].kind).toBe("principale_seule");
      expect(comps[0].note).toMatch(/Pomme de terre de consommation \(RPG 2024\).*pas de référence économique/);
    });

    it("la Décision et l'assistant reçoivent la même précision", () => {
      expect(economie(a, undefined, ptc).cultureSeule?.enPlaceNonChiffree).toBe("Pomme de terre de consommation (RPG 2024)");
    });

    it("aucune note quand la culture en place est chiffrée ou inconnue", () => {
      const ble = estimateAssociationEconomics(a, avec("BTH", "Blé tendre d'hiver"), 1);
      expect(ble.currentCropUnpricedLabel).toBeNull();
      expect(comparaisonsMarge(ble, 1).every((c) => !c.note)).toBe(true);
      expect(estimateAssociationEconomics(a, inconnue, 1).currentCropUnpricedLabel).toBeNull();
    });
  });
});
