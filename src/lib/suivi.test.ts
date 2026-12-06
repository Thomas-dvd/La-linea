// Tests unitaires de lib/suivi.
import { describe, expect, it } from "vitest";
import { ASSOCIATIONS, recommendCrops, type AssociationRecommendation, type ParcelProfile } from "../../Recommendation";
import { chargerSuivis, etapesSaison, etatsEtapes, moisLabel, plages, type EtapeSaison } from "./suivi";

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

/** Une association du catalogue mise au format du moteur, avec un calendrier imposé. */
function assocAvecCalendrier(semis: number[], recolte: number[]): AssociationRecommendation {
  const reco = recommendCrops(makeProfile());
  const base = reco.top_associations.find((a) => !/interculture|jachère|mellif/i.test(a.layout_suggestion + a.name));
  if (!base) throw new Error("pas d'association récoltée");
  return { ...base, calendar: { sowing_months: semis, harvest_months: recolte } };
}

describe("plages de mois", () => {
  it("sépare printemps et automne", () => {
    expect(plages([3, 4, 10, 11])).toEqual([[3, 4], [10, 11]]);
  });
  it("traverse le passage de décembre à janvier", () => {
    expect(plages([1, 11, 12])).toEqual([[11, 12, 1]]);
  });
  it("gère la liste vide et l'année entière", () => {
    expect(plages([])).toEqual([]);
    expect(plages([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toHaveLength(1);
  });
});

describe("libellé des mois", () => {
  it("dit « à » pour une plage et « et » sinon", () => {
    expect(moisLabel([9, 10])).toBe("septembre à octobre");
    expect(moisLabel([11, 12, 1])).toBe("novembre à janvier");
    expect(moisLabel([11, 3])).toBe("novembre et mars");
  });
});

describe("étapes de la saison", () => {
  it("garde une seule période de semis cohérente avec le mois de départ", () => {
    expect(ASSOCIATIONS.length).toBeGreaterThan(0);
    const assoc = assocAvecCalendrier([3, 4, 10, 11], [7, 8]);
    const semis = (mois: number) => etapesSaison(assoc, 3, null, mois).find((e) => e.id === "semis")!;
    // La fenêtre réelle dépend des espèces ; elle reste d'un seul tenant
    for (const m of [1, 5, 9, 12]) expect(plages(semis(m).mois)).toHaveLength(1);
  });

  it("ordonne commande, semis puis récolte dans le temps", () => {
    const assoc = assocAvecCalendrier([10], [7]);
    const etapes = etapesSaison(assoc, 3, null, 9);
    const ids = etapes.map((e) => e.id);
    expect(ids[0]).toBe("commande");
    expect(ids.indexOf("semis")).toBeLessThan(ids.indexOf("recolte"));
  });
});

describe("état des étapes", () => {
  const etapes = [
    { id: "commande", titre: "", detail: "", mois: [8] },
    { id: "semis", titre: "", detail: "", mois: [9, 10] },
    { id: "recolte", titre: "", detail: "", mois: [7] },
  ];
  it("met le semis à « maintenant » en octobre", () => {
    expect(etatsEtapes(etapes, { commande: "x" }, 10)).toEqual(["faite", "maintenant", "plus-tard"]);
  });
  it("reporte à la campagne suivante si rien n'est fait après le semis", () => {
    expect(etatsEtapes(etapes, {}, 12)).toEqual(["bientot", "plus-tard", "plus-tard"]);
  });
  it("signale une étape oubliée", () => {
    expect(etatsEtapes(etapes, { commande: "x" }, 12)[1]).toBe("en-retard");
  });
});

describe("suivi : campagne qui chevauche deux années", () => {
  // Luzerne + dactyle : commande en juillet, semis août-septembre, récolte mai à juillet de l'année suivante
  const etapes: EtapeSaison[] = [
    { id: "commande", titre: "", detail: "", mois: [7] },
    { id: "semis", titre: "", detail: "", mois: [8, 9] },
    { id: "recolte", titre: "", detail: "", mois: [5, 6, 7] },
  ];
  it("une récolte en juillet n'est pas « maintenant » en août, juste après la commande", () => {
    expect(etatsEtapes(etapes, { commande: "x" }, 8)).toEqual(["faite", "maintenant", "plus-tard"]);
  });
  it("après le semis, la récolte n'arrive qu'au printemps suivant", () => {
    const faites = { commande: "x", semis: "x" };
    expect(etatsEtapes(etapes, faites, 1)[2]).toBe("bientot");
    expect(etatsEtapes(etapes, faites, 6)[2]).toBe("maintenant");
    expect(etatsEtapes(etapes, faites, 12)[2]).toBe("bientot");
  });
});

describe("suivi : stockage abîmé", () => {
  const base = {
    assocId: "a",
    assocName: "A",
    depuis: "2026-03-01T00:00:00.000Z",
    faites: {},
    parcel: { id: "p", feature: { geometry: {} } },
  };
  function charger(entrees: Record<string, unknown>) {
    const m = new Map([["terra:suivi:v1", JSON.stringify(entrees)]]);
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => {
        m.set(k, v);
      },
      removeItem: (k: string) => {
        m.delete(k);
      },
    };
    return chargerSuivis();
  }
  it("écarte une association d'ancien format, un historique abîmé ou une date illisible", () => {
    const r = charger({
      ok: base,
      ancien: { ...base, assoc: { id: "a", species: [] } },
      histo: { ...base, historique: [null] },
      date: { ...base, depuis: "pas une date" },
    });
    expect(Object.keys(r)).toEqual(["ok"]);
  });
});
