import { describe, expect, it } from "vitest";
import {
  OBSERVED_FRANCE_WARMING_C,
  projectParcelClimate,
  referenceLabel,
  regionalWarmingVsTodayC,
  scenarioLabel,
  TRACC_FRANCE_2050_C,
  traccLevelC,
  warmingVsTodayC,
} from "./climateProjection";
import type { ParcelProfile } from "./types";

const MONTHLY_T = [4.2, 5.1, 8.2, 11.0, 14.8, 18.2, 20.5, 20.3, 16.9, 12.6, 7.8, 4.9];
const MONTHLY_RAIN = [50, 45, 48, 52, 62, 55, 58, 50, 52, 62, 58, 58];

function profileAt(lat: number, lon = 1.0): ParcelProfile {
  const annual = Math.round((MONTHLY_T.reduce((a, b) => a + b, 0) / 12) * 10) / 10;
  return {
    parcel: { lat, lon },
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
    expect(OBSERVED_FRANCE_WARMING_C).toBe(1.9);
    expect(warmingVsTodayC("2050")).toBeCloseTo(0.8, 5);
  });

  it("interpole 2040 entre les jalons TRACC 2030 et 2050", () => {
    expect(traccLevelC("2040")).toBeCloseTo(2.35, 5);
    expect(warmingVsTodayC("2040")).toBeCloseTo(0.45, 5);
    expect(warmingVsTodayC("2040")).toBeLessThan(warmingVsTodayC("2050"));
  });

  it("relève la moyenne annuelle d'environ +0,8 °C en 2050, et non de +2,7 °C", () => {
    for (const lat of [48.3, 43.6]) {
      const today = profileAt(lat);
      const future = projectParcelClimate(today, "2050");
      const diff = future.climate.temperatures.annual_mean_c! - today.climate.temperatures.annual_mean_c!;
      expect(diff).toBeGreaterThan(0.7);
      expect(diff).toBeLessThan(0.9);
    }
  });

  it("applique en Hauts-de-France le reste régional Météo-France (1,9 - 1,4 = +0,5 °C)", () => {
    const lille = profileAt(50.63, 3.06);
    expect(regionalWarmingVsTodayC(lille, "2050")).toBeCloseTo(0.5, 5);
    expect(regionalWarmingVsTodayC(lille, "2040")).toBeCloseTo(0.28, 2);
    const future = projectParcelClimate(lille, "2050");
    const diff = future.climate.temperatures.annual_mean_c! - lille.climate.temperatures.annual_mean_c!;
    expect(diff).toBeCloseTo(0.5, 1);
    // pluies d'hiver +20 % et d'été -6 % (réf. 1976-2005), ramenées à la part restante 0,5 / 1,9
    const rain = future.climate.precipitation.monthly_mm!;
    expect(rain[0] / MONTHLY_RAIN[0]).toBeCloseTo(1 + 0.2 * (0.5 / 1.9), 2);
    expect(rain[6] / MONTHLY_RAIN[6]).toBeCloseTo(1 - 0.06 * (0.5 / 1.9), 2);
    // hors région (Paris), le delta national s'applique
    expect(regionalWarmingVsTodayC(profileAt(48.85, 2.35), "2050")).toBeCloseTo(0.8, 5);
  });

  it("garde la moyenne annuelle des deltas saisonniers égale au delta annuel", () => {
    for (const [lat, lon] of [[48.3, 1.0], [50.63, 3.06]]) {
      const today = profileAt(lat, lon);
      const future = projectParcelClimate(today, "2050").climate.temperatures.monthly_mean_c!;
      const meanDelta = future.reduce<number>((a, t, i) => a + ((t ?? 0) - MONTHLY_T[i]), 0) / 12;
      expect(meanDelta).toBeCloseTo(regionalWarmingVsTodayC(today, "2050"), 1);
    }
  });

  it("ne compte pas deux fois la chaleur : le déficit d'été suit l'ET0 de juin à août et la pluie perdue", () => {
    const et0 = [10, 20, 45, 70, 100, 120, 135, 115, 75, 40, 15, 10];
    const base = profileAt(48.3);
    const today = {
      ...base,
      climate: { ...base.climate, evapotranspiration: { ...base.climate.evapotranspiration, monthly_et0_mm: et0 } },
    } as unknown as ParcelProfile;
    const future = projectParcelClimate(today, "2050").climate;
    const etpFactor = 1 + 0.03 * 0.8;
    const summerEtp = Math.round((120 + 135 + 115) * (etpFactor - 1));
    const rainLoss = Math.round(163 - future.precipitation.seasonal_mm.summer!);
    expect(future.evapotranspiration.summer_deficit_mm).toBe(200 + summerEtp + rainLoss);
    expect(future.evapotranspiration.annual_etp_mm).toBe(Math.round(800 * etpFactor));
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
    expect(label).toContain("environ +0,8 °C par rapport à 2016-2025");
    expect(label).not.toContain("—");
    expect(scenarioLabel("2040")).not.toContain("—");
  });

  it("précise la période de référence et la source régionale", () => {
    const lille = profileAt(50.63, 3.06);
    const label = referenceLabel(lille, "2050");
    expect(label).toContain("2016-2025");
    expect(label).toContain("Hauts-de-France");
    expect(label).toContain("+0,5 °C");
    expect(label).not.toContain("—");
    expect(referenceLabel(profileAt(48.3), "2050")).toContain("médiane nationale");
  });
});
