import { describe, expect, it } from "vitest";
import {
  buildMultiYearRotation,
  rotationPenaltyFromHistory,
  rotationReturnPenalty,
  buildTechnicalItinerary,
  compareClimateHorizons,
  computeWaterBalance,
  ecocropTrapScore,
  estimateAssociationEconomics,
  PLANTS,
  recommendCrops,
  scorePlant,
  type ParcelProfile,
} from "./index";
import { areIncompatible, ASSOCIATIONS } from "./matcher";
import { growingSeasonMeanTemp } from "./suitability";
import { projectParcelClimate } from "./climateProjection";
import { PROFILE_NORD_PEVELE } from "./fixtures.nord-sud";
import type { PlantSpec } from "./types";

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

describe("Recommendation engine (Programme 2)", () => {
  it("computes EcoCrop trapezoidal suitability accurately", () => {
    const range = { abs_min: 5.0, opt_min: 6.0, opt_max: 7.5, abs_max: 8.5 };
    expect(ecocropTrapScore(6.8, range)).toBe(100);
    expect(ecocropTrapScore(5.5, range)).toBe(50);
    expect(ecocropTrapScore(4.2, range)).toBe(0);
    expect(ecocropTrapScore(9.0, range)).toBe(0);
  });

  it("handles null fields gracefully without NaN", () => {
    const sparse = makeProfile({
      soil: {
        ph: null,
        texture: { clay_pct: null, silt_pct: null, sand_pct: null, texture_class: null },
        drainage: { class: null, available_water_capacity_mm: null, hydromorphic: null },
        depth_and_stoniness: { useful_depth_cm: null, coarse_fragments_pct: null },
        fertility: {
          organic_matter_pct: null,
          organic_carbon_g_kg: null,
          nitrogen_g_kg: null,
          phosphorus_mg_kg: null,
          potassium_mg_kg: null,
          cec_cmol_kg: null,
        },
        salinity_and_limestone: { salinity_ds_m: null, active_limestone_pct: null },
        compaction: { bulk_density_g_cm3: null },
      },
    });
    const res = recommendCrops(sparse);
    expect(res.top_crops.length).toBeGreaterThan(0);
    expect(res.top_associations).toHaveLength(9);
    for (const c of res.top_crops) expect(Number.isNaN(c.score)).toBe(false);
    for (const a of res.top_associations) expect(Number.isNaN(a.score)).toBe(false);
  });

  it("penalizes Poaceae when previous crop was wheat", () => {
    const profile = makeProfile();
    const wheat = PLANTS.find((p) => p.id === "ble_tendre")!;
    const faba = PLANTS.find((p) => p.id === "feverole")!;
    const wheatScore = scorePlant(wheat, profile);
    const fabaScore = scorePlant(faba, profile);
    expect(wheatScore.subscores.rotation).toBeLessThan(fabaScore.subscores.rotation);
    expect(wheatScore.warnings.some((w) => w.includes("Même famille"))).toBe(true);
  });

  it("differentiates maraichage objective from rendement", () => {
    const profile = makeProfile();
    const resField = recommendCrops(profile, "rendement");
    const resGarden = recommendCrops(profile, "maraichage");
    expect(resGarden.top_associations[0].id).not.toBe(resField.top_associations[0].id);
  });

  it("uses growing-season monthly temperature so summer crops are not penalized by winter months", () => {
    const profile = makeProfile();
    const maize = PLANTS.find((p) => p.id === "mais")!;
    const s = scorePlant(maize, profile, { irrigated: true });
    expect(s.subscores.climate).toBeGreaterThanOrEqual(75);
  });

  it("applies Liebig minimum law when pH is blocking", () => {
    const alkaline = makeProfile({
      soil: {
        ...makeProfile().soil,
        ph: 8.5,
      },
    });
    const lupin = PLANTS.find((p) => p.id === "lupin_blanc")!;
    const s = scorePlant(lupin, alkaline);
    expect(s.score).toBeLessThanOrEqual(25);
    const res = recommendCrops(alkaline, "rendement");
    expect(res.top_associations.slice(0, 3).some((a) => a.id === "avoine_lupin")).toBe(false);
  });

  it("excludes pure market gardening from Top 3 on large 25 ha field unless objective is maraichage", () => {
    const largeField = makeProfile({
      parcel: { ...makeProfile().parcel, surface_ha: 25, surface_m2: 250000 },
    });
    const resField = recommendCrops(largeField, "rendement");
    const marketIds = new Set(["tomate_basilic_oeillet", "carotte_poireau", "chou_laitue_trefle", "carotte_radis"]);
    expect(resField.top_associations.slice(0, 3).some((a) => marketIds.has(a.id))).toBe(false);
  });

  it("penalizes non-cover crops on steep slopes", () => {
    const steep = makeProfile({
      relief_and_environment: { ...makeProfile().relief_and_environment, slope_pct: 12 },
    });
    const wheat = PLANTS.find((p) => p.id === "ble_tendre")!;
    const clover = PLANTS.find((p) => p.id === "trefle_blanc")!;
    expect(scorePlant(clover, steep).subscores.relief).toBeGreaterThan(scorePlant(wheat, steep).subscores.relief);
  });

  it("handles Brittany hydromorphic acid soil without waterlogging-sensitive crops", () => {
    const brittany = makeProfile({
      parcel: { ...makeProfile().parcel, surface_ha: 8, surface_m2: 80000 },
      soil: {
        ...makeProfile().soil,
        ph: 5.4,
        texture: { clay_pct: 42, silt_pct: 38, sand_pct: 20, texture_class: "Argile" },
        drainage: { class: "hydromorphe", available_water_capacity_mm: 160, hydromorphic: true },
      },
      climate: {
        ...makeProfile().climate,
        precipitation: { ...makeProfile().climate.precipitation, annual_mm: 1150 },
        evapotranspiration: { ...makeProfile().climate.evapotranspiration, summer_deficit_mm: 50 },
      },
      history: {
        previous_crop: { year: null, code_cultu: null, label: null, botanical_family: null, catch_crops: [] },
        rotation_history: [],
        local_sanitary_pressures: { pests: [], diseases: [] },
      },
    });
    const res = recommendCrops(brittany, "rendement");
    const ids = res.top_associations.slice(0, 3).map((a) => a.id);
    // Prairie temporaire attendue en tête (le mélange lotier + ray-grass + trèfle, conçu pour les
    // sols hydromorphes et acides, n'est plus exclu depuis la correction de areIncompatible)
    expect(["ray_grass_trefle_violet", "lotier_ray_grass_trefle"]).toContain(ids[0]);
    expect(ids).not.toContain("trois_soeurs");
    expect(ids).not.toContain("ble_dur_pois_chiche");
  });

  it("recommends drought-tolerant calcareous mixes in dry Provence without water-demanding maize", () => {
    const provence = makeProfile({
      parcel: { ...makeProfile().parcel, surface_ha: 10, surface_m2: 100000 },
      soil: {
        ...makeProfile().soil,
        ph: 8.1,
        texture: { clay_pct: 18, silt_pct: 32, sand_pct: 50, texture_class: "Limon sableux" },
        drainage: { class: "filtrant", available_water_capacity_mm: 90, hydromorphic: false },
      },
      climate: {
        ...makeProfile().climate,
        temperatures: {
          ...makeProfile().climate.temperatures,
          annual_mean_c: 15.2,
          monthly_mean_c: [7, 8, 11, 14, 18, 22, 25, 25, 21, 16, 11, 8],
        },
        precipitation: { ...makeProfile().climate.precipitation, annual_mm: 520 },
        evapotranspiration: { ...makeProfile().climate.evapotranspiration, summer_deficit_mm: 340 },
      },
      history: {
        previous_crop: { year: null, code_cultu: null, label: null, botanical_family: null, catch_crops: [] },
        rotation_history: [],
        local_sanitary_pressures: { pests: [], diseases: [] },
      },
    });
    const res = recommendCrops(provence, "resilience_secheresse");
    const ids = res.top_associations.slice(0, 3).map((a) => a.id);
    expect(ids).toContain("ble_dur_pois_chiche");
    expect(ids).not.toContain("trois_soeurs");
    expect(ids).not.toContain("avoine_lupin");
  });

  it("excludes forage covers from Top 3 in maraichage objective", () => {
    const garden = makeProfile({
      parcel: { ...makeProfile().parcel, surface_ha: 0.15, surface_m2: 1500 },
      soil: { ...makeProfile().soil, ph: 6.6 },
    });
    const res = recommendCrops(garden, "maraichage");
    const ids = res.top_associations.slice(0, 3).map((a) => a.id);
    expect(ids).not.toContain("luzerne_dactyle");
    expect(ids).not.toContain("ray_grass_trefle_violet");
    expect(res.top_associations.slice(0, 3).every((a) => a.score <= 100 && a.score >= 70)).toBe(true);
  });

  it("penalizes rapeseed association when previous crop was rapeseed (CZH)", () => {
    const afterRapeseed = makeProfile({
      parcel: { ...makeProfile().parcel, surface_ha: 15, surface_m2: 150000 },
      history: {
        previous_crop: { year: 2024, code_cultu: "CZH", label: "Colza d'hiver", botanical_family: null, catch_crops: [] },
        rotation_history: [],
        local_sanitary_pressures: { pests: [], diseases: [] },
      },
    });
    const res = recommendCrops(afterRapeseed, "rendement");
    expect(res.top_associations[0].id).not.toBe("colza_feverole_trefle");
  });

  it("applies N-2 rotation warning for sensitive families (Fabaceae)", () => {
    const profile = makeProfile({
      history: {
        previous_crop: { year: 2024, code_cultu: "BTH", label: "Blé tendre", botanical_family: "Poaceae", catch_crops: [] },
        rotation_history: [
          { year: 2024, code_cultu: "BTH", label: "Blé tendre" },
          { year: 2023, code_cultu: "POI", label: "Pois protéagineux" },
        ],
        local_sanitary_pressures: { pests: [], diseases: [] },
      },
    });
    const soy = PLANTS.find((p) => p.id === "soja")!;
    const s = scorePlant(soy, profile);
    expect(s.subscores.rotation).toBe(75);
    expect(s.warnings.some((w) => w.includes("Retour rapide"))).toBe(true);
  });

  it("lifts drought penalty when irrigated=true and applies phOverride cleanly", () => {
    const dryProvence = makeProfile({
      soil: { ...makeProfile().soil, ph: 7.0 },
      climate: {
        ...makeProfile().climate,
        precipitation: { ...makeProfile().climate.precipitation, annual_mm: 480 },
        evapotranspiration: {
          ...makeProfile().climate.evapotranspiration,
          summer_deficit_mm: 340,
          max_consecutive_dry_days: 35,
        },
      },
    });
    const maize = PLANTS.find((p) => p.id === "mais")!;
    const rainfed = scorePlant(maize, dryProvence, { irrigated: false });
    const irrigated = scorePlant(maize, dryProvence, { irrigated: true });
    expect(irrigated.score).toBeGreaterThan(rainfed.score + 30);

    const resAcidOverride = recommendCrops(makeProfile(), "rendement", { phOverride: 5.4 });
    expect(resAcidOverride.site_constraints.some((c) => c.includes("5.4"))).toBe(true);
    expect(resAcidOverride.top_associations.some((a) => a.id === "avoine_lupin")).toBe(true);
  });

  it("excludes niche crops when includeNiche=false and ranks them purely agronomically when includeNiche=true", () => {
    const beauce = makeProfile({ parcel: { ...makeProfile().parcel, surface_ha: 20, surface_m2: 200000 } });
    const standard = recommendCrops(beauce, "rendement", { includeNiche: false });
    const withNiche = recommendCrops(beauce, "rendement", { includeNiche: true });
    expect(standard.top_associations.some((a) => a.id === "chanvre_trefle_blanc")).toBe(false);
    expect(withNiche.top_associations[0].id).toBe("chanvre_trefle_blanc");
  });

  it("computes FAO-56/33 monthly water balance and distinguishes dry Provence vs wet Brittany", () => {
    const maize = PLANTS.find((p) => p.id === "mais")!;
    const wheat = PLANTS.find((p) => p.id === "ble_tendre")!;

    const dryProvence = makeProfile({
      parcel: { ...makeProfile().parcel, lat: 43.9, lon: 5.0 },
      soil: { ...makeProfile().soil, drainage: { class: "filtrant", available_water_capacity_mm: 90, hydromorphic: false } },
      climate: {
        ...makeProfile().climate,
        temperatures: {
          ...makeProfile().climate.temperatures,
          annual_mean_c: 15.2,
          monthly_mean_c: [7, 8, 11, 14, 18, 22, 25, 25, 21, 16, 11, 8],
        },
        precipitation: {
          ...makeProfile().climate.precipitation,
          annual_mm: 520,
          monthly_mm: [50, 40, 45, 50, 45, 25, 12, 18, 60, 75, 55, 45],
        },
        evapotranspiration: {
          ...makeProfile().climate.evapotranspiration,
          annual_etp_mm: 1120,
          summer_deficit_mm: 340,
        },
      },
    });

    const wbMaize = computeWaterBalance(dryProvence, maize);
    const wbWheat = computeWaterBalance(dryProvence, wheat);
    expect(wbMaize).not.toBeNull();
    expect(wbWheat).not.toBeNull();
    // En Provence sèche, le maïs d'été a un gros besoin d'irrigation et une forte perte FAO-33 sans irrigation
    expect(wbMaize!.irrigation_needed_mm).toBeGreaterThan(200);
    expect(wbMaize!.yield_retention_pct).toBeLessThan(55);
    // Le blé d'hiver esquive la sécheresse estivale -> besoin bien moindre
    expect(wbWheat!.irrigation_needed_mm).toBeLessThan(wbMaize!.irrigation_needed_mm);

    // FAO-33 : blé d'hiver Ky = 1,0, le déficit (ETm − ETa) n'entre qu'une fois dans la perte
    const attendu = Math.round((1 - wbWheat!.irrigation_needed_mm / wbWheat!.etc_mm) * 100);
    expect(Math.abs(wbWheat!.yield_retention_pct - attendu)).toBeLessThanOrEqual(1);
    // FAO-56 : une RU plus grande ne peut qu'abaisser le déficit
    const solProfond = { ...dryProvence, soil: { ...dryProvence.soil, drainage: { ...dryProvence.soil.drainage, available_water_capacity_mm: 220 } } };
    expect(computeWaterBalance(solProfond, maize)!.irrigation_needed_mm).toBeLessThan(wbMaize!.irrigation_needed_mm);

    // L'intégration dans scorePlant pénalise le maïs sans irrigation et le relève avec irrigation
    const sDry = scorePlant(maize, dryProvence, { irrigated: false });
    const sIrr = scorePlant(maize, dryProvence, { irrigated: true });
    expect(sDry.water_balance?.irrigation_needed_mm).toBe(wbMaize!.irrigation_needed_mm);
    expect(sIrr.score).toBeGreaterThan(sDry.score + 20);
  });

  it("builds a multi-year rotation compliant with BCAE 7 without immediate repetition", () => {
    const profile = makeProfile();
    const recs = recommendCrops(profile, "rendement");
    const plan = buildMultiYearRotation(profile, recs, 4);

    expect(plan.steps).toHaveLength(4);
    expect(plan.bcae7GlobalCompliant).toBe(true);
    expect(plan.distinctFamiliesCount).toBeGreaterThanOrEqual(2);
    expect(plan.sanitaryBreakScore).toBeGreaterThan(50);
    for (let i = 1; i < plan.steps.length; i++) {
      expect(plan.steps[i].association.id).not.toBe(plan.steps[i - 1].association.id);
    }
  });

  it("generates a complete technical itinerary with seeding doses, sorting, and non-chemical weeding", () => {
    const profile = makeProfile();
    const recs = recommendCrops(profile, "rendement");
    const assoc = recs.top_associations[0];
    const itinerary = buildTechnicalItinerary(assoc, profile);

    expect(itinerary.seedingDensities).toHaveLength(assoc.species.length);
    expect(itinerary.seedingDensities.every((d) => d.pureDosePct.includes("%"))).toBe(true);
    expect(itinerary.harvestCompatibility.status).toBeTruthy();
    expect(itinerary.sortingAndSeparation.method.length).toBeGreaterThan(5);
    expect(itinerary.nonChemicalWeeding.preSowing.length).toBeGreaterThan(10);
    expect(itinerary.nonChemicalWeeding.mechanicalPasses.length).toBeGreaterThan(10);
  });

  it("estimates real yield (q/ha) and gross margin from FAO-33 water balance, Agreste and prices", () => {
    const profile = makeProfile();
    const recs = recommendCrops(profile, "rendement");
    // Association céréale + légumineuse récoltée en mélange (donc triée) : blé + féverole, sinon orge + pois
    const cerealLegume =
      recs.top_associations.find((a) => a.id === "ble_feverole") ??
      recs.top_associations.find((a) => a.id === "orge_pois")!;
    expect(cerealLegume).toBeDefined();
    const econ = estimateAssociationEconomics(cerealLegume, profile, 12.2);

    expect(econ.totalYieldQha).toBeGreaterThan(20);
    expect(econ.grossRevenueEurHa).toBeGreaterThan(500);
    expect(econ.costs.sortingEurHa).toBeGreaterThan(0);
    expect(econ.grossMarginTotalEur).toBe(Math.round(econ.grossMarginEurHa * 12.2));

    const frostPartnerAssoc = recs.top_associations.find((a) => a.id === "colza_feverole_trefle");
    if (frostPartnerAssoc) {
      const econFrost = estimateAssociationEconomics(frostPartnerAssoc, profile, 10);
      expect(econFrost.costs.sortingEurHa).toBe(0);
    }
  });

  it("projects TRACC 2050 climate deltas and compares today vs 2050 top associations", () => {
    const profile = makeProfile();
    const comp = compareClimateHorizons(profile, "2050");

    expect(comp.horizon).toBe("2050");
    expect(comp.climateDeltas.futureMeanTempC - comp.climateDeltas.todayMeanTempC).toBeCloseTo(0.8, 1);
    expect(comp.warmingVsTodayC).toBeCloseTo(0.8, 5);
    expect(comp.scenarioLabel).toContain("TRACC");
    expect(comp.referenceLabel).toContain("Horizon 2050");
    expect(comp.climateDeltas.futureSummerRainMm).toBeLessThan(comp.climateDeltas.todaySummerRainMm);
    expect(comp.climateDeltas.futureSummerDeficitMm).toBeGreaterThan(comp.climateDeltas.todaySummerDeficitMm);
    expect(comp.todayTop3).toHaveLength(3);
    expect(comp.futureTop3).toHaveLength(3);
  });
  describe("corrections agronomiques du moteur", () => {
    const plant = (id: string) => PLANTS.find((p) => p.id === id)!;
    const monthlyRain = [50, 45, 48, 52, 62, 55, 58, 50, 52, 62, 58, 58];
    const withRain = (overrides: Partial<ParcelProfile> = {}) => {
      const base = makeProfile(overrides);
      return {
        ...base,
        climate: { ...base.climate, precipitation: { ...base.climate.precipitation, monthly_mm: monthlyRain } },
      };
    };

    it("n'exclut pas une association de deux espèces de la même famille (règle de rotation, pas de co-culture)", () => {
      expect(areIncompatible(plant("feverole"), plant("trefle_blanc"))).toBe(false);
      expect(areIncompatible(plant("lotier"), plant("trefle_blanc"))).toBe(false);
      expect(areIncompatible(plant("aubergine"), plant("poivron"))).toBe(false);
      // les incompatibilités entre familles et par espèce restent actives
      expect(areIncompatible(plant("pois"), plant("oignon"))).toBe(true);
      expect(areIncompatible(plant("tomate"), plant("pomme_de_terre"))).toBe(true);

      const afterMaize = makeProfile({
        parcel: { ...makeProfile().parcel, surface_ha: 15, surface_m2: 150000 },
        history: {
          previous_crop: { year: 2024, code_cultu: "MIS", label: "Maïs", botanical_family: null, catch_crops: [] },
          rotation_history: [],
          local_sanitary_pressures: { pests: [], diseases: [] },
        },
      });
      const ids = recommendCrops(afterMaize, "rendement").top_associations.map((a) => a.id);
      expect(ids).toContain("colza_feverole_trefle");
      // aucune paire incompatible dans les trois associations auparavant toujours écartées
      for (const id of ["colza_feverole_trefle", "lotier_ray_grass_trefle", "aubergine_poivron_basilic"]) {
        const specs = ASSOCIATIONS.find((a) => a.id === id)!.species_ids.map(plant);
        for (let i = 0; i < specs.length; i++)
          for (let j = i + 1; j < specs.length; j++) expect(areIncompatible(specs[i], specs[j])).toBe(false);
      }
    });

    it("termine le cycle d'une culture d'hiver au premier mois de récolte et le démarre à l'automne", () => {
      const profile = withRain();
      const wheat = plant("ble_tendre"); // récolte [7, 8]
      const wheatJuly: PlantSpec = { ...wheat, harvest_months: [7] };
      expect(computeWaterBalance(profile, wheat)).toEqual(computeWaterBalance(profile, wheatJuly));
      const wheatAugust: PlantSpec = { ...wheat, harvest_months: [8] };
      expect(computeWaterBalance(profile, wheat)!.etc_mm).toBeLessThan(computeWaterBalance(profile, wheatAugust)!.etc_mm);

      const barley = plant("orge"); // semis [10, 3] : l'orge d'hiver part en octobre
      const barleyOct: PlantSpec = { ...barley, sowing_months: [10] };
      const barleyMarch: PlantSpec = { ...barley, sowing_months: [3] };
      expect(computeWaterBalance(profile, barley)).toEqual(computeWaterBalance(profile, barleyOct));
      expect(computeWaterBalance(profile, barley)).not.toEqual(computeWaterBalance(profile, barleyMarch));
    });

    it("pénalise modérément une paille après une paille, fortement une famille sensible", () => {
      const after = (code: string, label: string) =>
        makeProfile({
          history: {
            previous_crop: { year: 2024, code_cultu: code, label, botanical_family: null, catch_crops: [] },
            rotation_history: [],
            local_sanitary_pressures: { pests: [], diseases: [] },
          },
        });
      const afterWheat = after("BTH", "Blé tendre d'hiver");
      const barley = scorePlant(plant("orge"), afterWheat);
      expect(barley.subscores.rotation).toBe(85);
      expect(barley.warnings.some((w) => w.includes("Même famille"))).toBe(true);
      // Maïs sur maïs : même groupe, pénalité modérée conservée
      expect(scorePlant(plant("mais"), after("MIS", "Maïs")).subscores.rotation).toBe(85);

      const afterRapeseed = makeProfile({
        history: {
          previous_crop: { year: 2024, code_cultu: "CZH", label: "Colza d'hiver", botanical_family: null, catch_crops: [] },
          rotation_history: [],
          local_sanitary_pressures: { pests: [], diseases: [] },
        },
      });
      expect(scorePlant(plant("colza"), afterRapeseed).subscores.rotation).toBe(55);
      const afterPea = makeProfile({
        history: {
          previous_crop: { year: 2024, code_cultu: "POI", label: "Pois", botanical_family: null, catch_crops: [] },
          rotation_history: [],
          local_sanitary_pressures: { pests: [], diseases: [] },
        },
      });
      expect(scorePlant(plant("feverole"), afterPea).subscores.rotation).toBe(55);
    });

    it("évalue la température d'une culture d'été sur le cœur de cycle, sans règle de gel d'hiver", () => {
      // Profil alsacien : hiver froid (70 j de gel), été chaud
      const temps = [0.5, 2.0, 6.0, 10.5, 15.0, 18.5, 20.5, 20.0, 15.5, 10.5, 5.0, 1.5];
      const alsace = makeProfile({
        climate: {
          ...makeProfile().climate,
          temperatures: { ...makeProfile().climate.temperatures, annual_mean_c: 10.5, monthly_mean_c: temps },
          frost: { ...makeProfile().climate.frost, frost_days_per_year: 70, frost_free_days: 175 },
        },
      });
      const maize = plant("mais"); // semis [4, 5], récolte [9, 10] → mai à septembre
      const expected = Math.round(((15.0 + 18.5 + 20.5 + 20.0 + 15.5) / 5) * 10) / 10;
      expect(growingSeasonMeanTemp(maize, temps, 10.5)).toBe(expected);
      const s = scorePlant(maize, alsace, { irrigated: true });
      expect(s.warnings.some((w) => w.includes("Saison trop courte"))).toBe(false);
      expect(s.subscores.climate).toBeGreaterThanOrEqual(90);
      // en climat réellement froid (montagne), la règle « saison trop fraîche » s'applique toujours
      const coldTemps = temps.map((t) => t - 3);
      const mountain = makeProfile({
        climate: {
          ...alsace.climate,
          temperatures: { ...alsace.climate.temperatures, annual_mean_c: 7.5, monthly_mean_c: coldTemps },
        },
      });
      const cold = scorePlant(maize, mountain, { irrigated: true });
      expect(cold.warnings.some((w) => w.includes("Saison trop courte"))).toBe(true);
    });

    it("ne classe pas un couvert d'interculture en tête de l'objectif rendement", () => {
      const cover = ASSOCIATIONS.find((a) => a.id === "sarrasin_phacelie_trefle")!;
      expect(cover.kind).toBe("interculture");
      const acidMaize = makeProfile({
        parcel: { ...makeProfile().parcel, surface_ha: 12, surface_m2: 120000 },
        soil: { ...makeProfile().soil, ph: 5.9 },
        history: {
          previous_crop: { year: 2024, code_cultu: "MIS", label: "Maïs", botanical_family: null, catch_crops: [] },
          rotation_history: [],
          local_sanitary_pressures: { pests: [], diseases: [] },
        },
      });
      const scoreOf = (obj: "rendement" | "zero_intrant") =>
        recommendCrops(acidMaize, obj).top_associations.find((a) => a.id === "sarrasin_phacelie_trefle")?.score ?? 0;
      const top3 = recommendCrops(acidMaize, "rendement").top_associations.slice(0, 3).map((a) => a.id);
      expect(top3).not.toContain("sarrasin_phacelie_trefle");
      // les autres objectifs ne sont pas touchés par cette pénalité
      expect(scoreOf("zero_intrant")).toBeGreaterThan(scoreOf("rendement") + 15);
    });

    it("applique la hausse d'ETP projetée à l'ET0 mensuelle utilisée par le bilan hydrique", () => {
      const et0 = [10, 20, 45, 70, 100, 120, 135, 115, 75, 40, 15, 10];
      const base = withRain();
      const profile = {
        ...base,
        climate: {
          ...base.climate,
          evapotranspiration: { ...base.climate.evapotranspiration, monthly_et0_mm: et0 },
        },
      } as ParcelProfile;
      const future = projectParcelClimate(profile, "2050");
      const factor = future.climate.evapotranspiration.annual_etp_mm! / profile.climate.evapotranspiration.annual_etp_mm!;
      const futureEt0 = (future.climate.evapotranspiration as { monthly_et0_mm?: number[] }).monthly_et0_mm!;
      expect(futureEt0).toHaveLength(12);
      futureEt0.forEach((v, i) => expect(v).toBeCloseTo(et0[i] * factor, 0));
      const wheat = plant("ble_tendre");
      expect(computeWaterBalance(future, wheat)!.etc_mm).toBeGreaterThan(computeWaterBalance(profile, wheat)!.etc_mm);
    });
  });
});

describe("rotation : délais de retour et classement", () => {
  const withHistory = (rows: { year: number; code_cultu: string; label: string }[]) =>
    makeProfile({
      history: {
        previous_crop: { ...rows[0], botanical_family: null, catch_crops: [] },
        rotation_history: rows,
        local_sanitary_pressures: { pests: [], diseases: [] },
      },
    } as Partial<ParcelProfile>);

  it("une même culture que le précédent fait baisser le classement", () => {
    const afterWheat = withHistory([{ year: 2025, code_cultu: "BTH", label: "Blé tendre" }]);
    const afterSunflower = withHistory([{ year: 2025, code_cultu: "TRN", label: "Tournesol" }]);
    const rank = (p: ParcelProfile) => {
      const res = recommendCrops(p, "rendement");
      const i = res.top_associations.findIndex((a) => a.id === "ble_feverole");
      return { i: i < 0 ? Infinity : i, assoc: res.top_associations[i] };
    };
    const wheat = rank(afterWheat);
    const sunflower = rank(afterSunflower);
    expect(wheat.i).toBeGreaterThan(sunflower.i);
    expect(rotationReturnPenalty(["ble_tendre", "feverole"], afterWheat).penalty).toBeGreaterThan(0);
    expect(rotationReturnPenalty(["ble_tendre", "feverole"], afterWheat).warnings.join(" ")).toContain("piétin-échaudage");
    expect(rotationReturnPenalty(["ble_tendre", "feverole"], afterSunflower).penalty).toBe(0);
  });

  it("applique les délais de retour pois (5 ans), féverole (6 ans) et colza (3 ans)", () => {
    expect(rotationPenaltyFromHistory(["orge", "pois"], [["ble_tendre"], [], [], ["pois"]]).penalty).toBeGreaterThan(0);
    expect(rotationPenaltyFromHistory(["orge", "pois"], [["ble_tendre"], [], [], [], ["colza"], ["pois"]]).penalty).toBe(0);
    expect(rotationPenaltyFromHistory(["ble_tendre", "feverole"], [["colza"], [], [], [], ["feverole"]]).penalty).toBeGreaterThan(0);
    expect(rotationPenaltyFromHistory(["colza", "feverole"], [["ble_tendre"], ["colza"]]).penalty).toBeGreaterThan(0);
    expect(rotationPenaltyFromHistory(["colza"], [["ble_tendre"], ["orge"], ["colza"]]).penalty).toBe(0);
  });

  it("pénalise une céréale à paille après maïs (fusariose, Arvalis)", () => {
    const res = rotationPenaltyFromHistory(["seigle", "pois"], [["mais"], ["mais"], ["mais"]]);
    expect(res.penalty).toBeGreaterThan(0);
    expect(res.warnings.some((w) => w.includes("fusariose"))).toBe(true);
  });

  it("BCAE 7 : signale une parcelle restée en une seule culture principale sur 4 ans", () => {
    const profile = withHistory([
      { year: 2025, code_cultu: "BTH", label: "Blé tendre" },
      { year: 2024, code_cultu: "BTH", label: "Blé tendre" },
      { year: 2023, code_cultu: "BTH", label: "Blé tendre" },
    ]);
    // Associations à base de blé prises sur une parcelle sans historique : sur celle-ci, le
    // moteur les écarte déjà du classement à cause des délais de retour.
    const recs = recommendCrops(withHistory([]), "rendement");
    const onlyWheat = { ...recs, top_associations: recs.top_associations.filter((a) => a.species[0].id === "ble_tendre") };
    const plan = buildMultiYearRotation(profile, onlyWheat, 3);
    expect(plan.steps[0].bcae7Compliant).toBe(false);
    expect(plan.bcae7GlobalCompliant).toBe(false);
  });
});

describe("itinéraire : doses, dates et valeurs supposées", () => {
  const assocById = (id: string) => {
    const afterSunflower = makeProfile({
      history: {
        previous_crop: { year: 2025, code_cultu: "TRN", label: "Tournesol", botanical_family: null, catch_crops: [] },
        rotation_history: [{ year: 2025, code_cultu: "TRN", label: "Tournesol" }],
        local_sanitary_pressures: { pests: [], diseases: [] },
      },
    } as Partial<ParcelProfile>);
    const recs = recommendCrops(afterSunflower, "rendement");
    const a = recs.top_associations.find((x) => x.id === id);
    if (!a) throw new Error(`association ${id} absente du top`);
    return a;
  };
  const kgRange = (s: string | null) =>
    s?.match(/(\d+)–(\d+) kg\/ha/)?.slice(1, 3).map(Number);

  it("donne des doses en kg/ha plausibles pour blé + féverole", () => {
    const itin = buildTechnicalItinerary(assocById("ble_feverole"), makeProfile());
    const ble = itin.seedingDensities.find((d) => d.speciesId === "ble_tendre")!;
    const fev = itin.seedingDensities.find((d) => d.speciesId === "feverole")!;
    const [bLo, bHi] = kgRange(ble.kgPerHa)!;
    const [fLo, fHi] = kgRange(fev.kgPerHa)!;
    // Jamais au-delà de la dose pure de référence : 250 grains/m² × 45 g = 112 kg/ha (Arvalis)
    // et 30 grains/m² × 525 g = 158 kg/ha (Terres Inovia).
    expect(bLo).toBeGreaterThan(30);
    expect(bHi).toBeLessThanOrEqual(115);
    expect(fLo).toBeGreaterThan(30);
    expect(fHi).toBeLessThanOrEqual(160);
    expect(ble.grainsPerM2).toMatch(/grains\/m²/);
    expect(fev.seedSource).toContain("Terres Inovia");
  });

  it("n'invente pas de kg/ha sans PMG sourcé", () => {
    const itin = buildTechnicalItinerary(assocById("orge_pois"), makeProfile());
    expect(itin.seedingDensities.every((d) => d.kgPerHa == null || d.referencePmgG != null)).toBe(true);
    const pois = itin.seedingDensities.find((d) => d.speciesId === "pois")!;
    expect(pois.kgPerHa).toBeNull();
    expect(pois.seedSource).toContain("PMG du lot");
  });

  it("sème la féverole d'hiver fin octobre à mi-novembre au nord de la Loire", () => {
    const itin = buildTechnicalItinerary(assocById("ble_feverole"), makeProfile());
    const fev = itin.seedingDensities.find((d) => d.speciesId === "feverole")!;
    expect(fev.sowingWindow).toContain("fin octobre à mi-novembre");
  });

  it("signale les valeurs d'argile et de pente supposées", () => {
    const p = makeProfile();
    const partial = {
      ...p,
      soil: { ...p.soil, texture: { ...p.soil.texture, clay_pct: null } },
      relief_and_environment: { ...p.relief_and_environment, slope_pct: null },
    } as unknown as ParcelProfile;
    const itin = buildTechnicalItinerary(assocById("ble_feverole"), partial);
    expect(itin.nonChemicalWeeding.mechanicalPasses).toContain("24 % supposés");
    expect(itin.nonChemicalWeeding.mechanicalPasses).toContain("2 % supposés");
    const measured = buildTechnicalItinerary(assocById("ble_feverole"), p);
    expect(measured.nonChemicalWeeding.mechanicalPasses).not.toContain("supposé");
  });

  it("sépare céréale et lentille au trieur alvéolaire, pas à la grille ronde", () => {
    const itin = buildTechnicalItinerary(assocById("ble_lentille"), makeProfile());
    expect(itin.sortingAndSeparation.method).toContain("alvéolaire");
  });
});

describe("Besoin en eau d'une association", () => {
  it("ne compte que les espèces récoltées : le trèfle blanc sous le colza associé n'est pas irrigué", () => {
    // Climat réel de la Pévèle (NASA POWER 2016-2025), RU SoilGrids 156 mm/m
    const profile = structuredClone(PROFILE_NORD_PEVELE);
    profile.soil.drainage.available_water_capacity_mm = 156;
    profile.climate.precipitation.monthly_mm = [72, 56.1, 58.6, 40.6, 57.6, 68.8, 51.6, 51.3, 54.9, 70.5, 69.4, 68.6];
    (profile.climate.evapotranspiration as { monthly_et0_mm?: number[] }).monthly_et0_mm = [
      12, 23, 47, 73, 98, 113, 120, 105, 72, 40, 17, 10,
    ];
    const besoin = (id: string) =>
      scorePlant(PLANTS.find((p) => p.id === id)!, profile).water_balance?.irrigation_needed_mm ?? null;
    const trefle = besoin("trefle_blanc");
    // Le cas testé : le couvert a un déficit d'été plus fort que le colza récolté
    expect(trefle).not.toBeNull();
    expect(trefle!).toBeGreaterThan(besoin("colza") ?? 0);

    const colzaAssocie = recommendCrops(profile, "rendement").top_associations.find(
      (a) => a.id === "colza_feverole_trefle",
    );
    expect(colzaAssocie).toBeDefined();
    expect(colzaAssocie!.irrigation_needed_mm).toBe(besoin("colza"));
    expect(colzaAssocie!.warnings.some((w) => w.startsWith(`Déficit hydrique FAO-56 : ${trefle} mm`))).toBe(false);
  });
});
