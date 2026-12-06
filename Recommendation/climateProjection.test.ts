import { describe, expect, it } from "vitest";
import {
  OBSERVED_FRANCE_WARMING_C,
  projectParcelClimate,
  scenarioLabel,
  TRACC_FRANCE_2050_C,
  traccLevelC,
  warmingVsTodayC,
} from "./climateProjection";
import type { ParcelProfile } from "./types";

const MONTHLY_T = [4.2, 5.1, 8.2, 11.0, 14.8, 18.2, 20.5, 20.3, 16.9, 12.6, 7.8, 4.9];
const MONTHLY_RAIN = [50, 45, 48, 52, 62, 55, 58, 50, 52, 62, 58, 58];

function profileAt(lat: number): ParcelProfile {
  const annual = Math.round((MONTHLY_T.reduce((a, b) => a + b, 0) / 12) * 10) / 10;
  return {
    parcel: { lat, lon: 1.5 },
    climate: {
      temperatures: { annual_mean_c: annual, monthly_mean_c: MONTHLY_T, heat_days_per_year: 6 },
      frost: { frost_days_per_year: 40 },
      precipitation: {
        annual_mm: MONTHLY_RAIN.reduce((a, b) => a + b, 0),
        seasonal_mm: { spring: 162, summer: 163, autumn: 172, winter: 153 },
        monthly_mm: MONTHLY_RAIN,
      },
      evapotranspiration: { annual_etp_mm: 800, summer_deficit_mm: 200, max_consecutive_dry_days: 20 },
    },
  } as unknown as ParcelProfile;
}

describe("delta de température TRACC appliqué au climat récent", () => {
  it("retire le réchauffement déjà observé du niveau TRACC 2050", () => {
    expect(TRACC_FRANCE_2050_C).toBe(2.7);
    expect(OBSERVED_FRANCE_WARMING_C).toBe(1.7);
    expect(warmingVsTodayC("2050")).toBeCloseTo(1.0, 5);
  });

  it("interpole 2040 entre les jalons TRACC 2030 et 2050", () => {
    expect(traccLevelC("2040")).toBeCloseTo(2.35, 5);
    expect(warmingVsTodayC("2040")).toBeCloseTo(0.65, 5);
    expect(warmingVsTodayC("2040")).toBeLessThan(warmingVsTodayC("2050"));
  });

  it("relève la moyenne annuelle d'environ +1 °C en 2050, et non de +2,7 °C", () => {
    for (const lat of [48.3, 43.6]) {
      const today = profileAt(lat);
      const future = projectParcelClimate(today, "2050");
      const diff = future.climate.temperatures.annual_mean_c! - today.climate.temperatures.annual_mean_c!;
      expect(diff).toBeGreaterThan(0.85);
      expect(diff).toBeLessThan(1.15);
    }
  });

  it("réchauffe plus l'été que l'hiver", () => {
    const today = profileAt(48.3);
    const future = projectParcelClimate(today, "2050").climate.temperatures.monthly_mean_c!;
    const julyDelta = future[6]! - MONTHLY_T[6];
    const januaryDelta = future[0]! - MONTHLY_T[0];
    expect(julyDelta).toBeGreaterThan(januaryDelta);
    expect(julyDelta).toBeLessThan(1.35);
  });

  it("assèche l'été et humidifie légèrement l'hiver au nord seulement", () => {
    const north = projectParcelClimate(profileAt(48.3), "2050").climate.precipitation.monthly_mm!;
    const south = projectParcelClimate(profileAt(43.6), "2050").climate.precipitation.monthly_mm!;
    expect(north[6]).toBeLessThan(MONTHLY_RAIN[6]);
    expect(north[6]).toBeGreaterThan(MONTHLY_RAIN[6] * 0.9);
    expect(north[0]).toBeGreaterThan(MONTHLY_RAIN[0]);
    expect(south[0]).toBe(MONTHLY_RAIN[0]);
  });

  it("affiche la référence du scénario sans tiret cadratin", () => {
    const label = scenarioLabel("2050");
    expect(label).toContain("+2,7 °C par rapport au préindustriel");
    expect(label).toContain("environ +1 °C par rapport à aujourd'hui");
    expect(label).not.toContain("—");
    expect(scenarioLabel("2040")).not.toContain("—");
  });
});
