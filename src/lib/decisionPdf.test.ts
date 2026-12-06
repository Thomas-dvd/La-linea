// Tests unitaires de lib/decisionPdf.
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recommendCrops, type ParcelProfile } from "../../Recommendation";
import { buildReportPdf } from "../../ReportPdf";
import { addDecisionPage, pdfSafe, uneLigne } from "./decisionPdf";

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

describe("page Votre décision du rapport PDF", () => {
  const recs = recommendCrops(beauce);
  const assoc = recs.top_associations[0];

  it("s'ajoute en tête du rapport détaillé", () => {
    const doc = buildReportPdf({ profile: beauce, recommendations: recs, surfaceHa: 21.92 });
    const avant = doc.getNumberOfPages();
    addDecisionPage(doc, { assoc, profile: beauce, parcelHa: 21.92, terresArablesHa: 80, lieu: "Beauce" });
    expect(doc.getNumberOfPages()).toBeGreaterThan(avant);
    const txt = doc.output();
    expect(txt).toContain("Synthese de la decision");
    expect(txt).toContain("Fiche de semis".toUpperCase());
    if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT, Buffer.from(doc.output("arraybuffer")));
  });

  it("met la réserve de la carte Aides PAC sur les points d'écorégime si la surface n'est pas saisie", () => {
    const doc = buildReportPdf({ profile: beauce, recommendations: recs, surfaceHa: 21.92 });
    addDecisionPage(doc, { assoc, profile: beauce, parcelHa: 21.92, terresArablesHa: 80, lieu: "Beauce" });
    // Les parenthèses sont échappées dans le flux PDF
    const txt = doc.output().replace(/\\([()])/g, "$1");
    expect(txt).toMatch(/Ecoregime : \d+ points? si cette parcelle était toute votre surface \(saisissez les terres arables de l'exploitation\)/);
    // Aucun point présenté sans réserve dans les chiffres clés ni dans les paliers
    expect(txt).not.toMatch(/points? d'ecoregime\)/);
    // Paliers d'exploitation : la surface retenue est annoncée comme une hypothèse, points à confirmer
    expect(txt).toContain("Terres arables de l'exploitation non saisies : 80,0 ha retenus par hypothese");
    expect(txt).toContain("points d'ecoregime a");
    expect(txt).not.toContain("de vos 80,0 ha de terres arables");
  });

  it("présente les points sans réserve quand l'agriculteur a saisi sa surface", () => {
    const doc = buildReportPdf({ profile: beauce, recommendations: recs, surfaceHa: 21.92, terresArablesHa: 80 });
    addDecisionPage(doc, { assoc, profile: beauce, parcelHa: 21.92, terresArablesHa: 80, surfaceExploitationConnue: true, lieu: "Beauce" });
    const txt = doc.output().replace(/\\([()])/g, "$1");
    expect(txt).not.toContain("toute votre surface");
    expect(txt).not.toContain("(hypothese)");
    expect(txt).toMatch(/points? d'ecoregime\)/);
    expect(txt).toContain("de vos 80,0 ha de terres arables");
  });

  it("remplace les caractères absents de la police", () => {
    expect(pdfSafe("4\u202f932 € · CO₂e − 3 %")).toBe("4 932 EUR | CO2e - 3 %");
  });

  it("ne laisse aucun caractère hors Latin-1 (noms étrangers, guillemets, symboles)", () => {
    const t = pdfSafe("Łódź “Le Pré” • Ørsted ✓ Ţară 1\u2011a");
    expect([...t].every((c) => c.charCodeAt(0) <= 0xff)).toBe(true);
    expect(t).toContain("Lódz");
    expect(t).toContain('"Le Pré"');
    expect(t).toContain("1-a");
  });

  it("tient un nom d'association ou de commune très long sur une ligne", async () => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    doc.setFontSize(13);
    const long = "Saint-Rémy-en-Bouzemont-Saint-Genest-et-Isson ".repeat(6);
    const ligne = uneLigne(doc, long, 170);
    expect(doc.getTextWidth(ligne)).toBeLessThanOrEqual(170);
    expect(ligne.endsWith("...")).toBe(true);
    expect(uneLigne(doc, "Court", 170)).toBe("Court");
    // Page de décision avec un lieu très long et des caractères spéciaux : pas d'erreur
    const pdf = buildReportPdf({ profile: beauce, recommendations: recs, surfaceHa: 0 });
    expect(() =>
      addDecisionPage(pdf, { assoc, profile: beauce, parcelHa: 0.004, terresArablesHa: 0, lieu: `${long} (28) - Œuvre « Ł »` }),
    ).not.toThrow();
  });
});
