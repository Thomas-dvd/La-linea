/**
 * Non-régression du bilan hydrique FAO-56 / FAO-33 sur des climats réels : pluies et ET0 mensuelles
 * NASA POWER 2016–2025 et RU SoilGrids (Saxton et Rawls) telles que Soildata les renvoie pour la Pévèle
 * (50,48 N ; 3,15 E) et le Gers (43,7 N ; 0,5 E), relevées en décembre 2026.
 */
import { describe, expect, it } from "vitest";
import { PLANTS, type ParcelProfile } from "./index";
import { computeWaterBalance, kcDay } from "./waterBalance";
import { PROFILE_NORD_PEVELE } from "./fixtures.nord-sud";

const plant = (id: string) => PLANTS.find((p) => p.id === id)!;

function profil(ru: number, pluie: number[], et0: number[]): ParcelProfile {
  const p = structuredClone(PROFILE_NORD_PEVELE);
  p.soil.drainage.available_water_capacity_mm = ru;
  p.climate.precipitation.monthly_mm = pluie;
  p.climate.precipitation.annual_mm = Math.round(pluie.reduce((a, b) => a + b, 0));
  (p.climate.evapotranspiration as { monthly_et0_mm?: number[] }).monthly_et0_mm = et0;
  p.climate.evapotranspiration.annual_etp_mm = Math.round(et0.reduce((a, b) => a + b, 0));
  return p;
}

const PEVELE = profil(
  156,
  [72, 56.1, 58.6, 40.6, 57.6, 68.8, 51.6, 51.3, 54.9, 70.5, 69.4, 68.6],
  [12, 23, 47, 73, 98, 113, 120, 105, 72, 40, 17, 10],
);
const GERS = profil(
  137,
  [68.8, 53.2, 57.3, 57.3, 73.3, 69.3, 43.9, 37.8, 57.9, 58.3, 79.4, 69.4],
  [22, 33, 59, 83, 112, 136, 167, 157, 105, 66, 31, 21],
);
/** Année sèche : pluie −30 %, ET0 +10 % */
const sec = (p: ParcelProfile) =>
  profil(
    p.soil.drainage.available_water_capacity_mm!,
    p.climate.precipitation.monthly_mm.map((x) => x * 0.7),
    (p.climate.evapotranspiration as { monthly_et0_mm: number[] }).monthly_et0_mm.map((x) => x * 1.1),
  );
const retention = (p: ParcelProfile, id: string) => computeWaterBalance(p, plant(id))!.yield_retention_pct;

describe("bilan hydrique : limons profonds du Nord en sec", () => {
  it("ne prête pas de perte structurelle au blé, à la betterave et au maïs en année normale", () => {
    // Rendements Agreste du Nord parmi les plus hauts de France, sans irrigation : écart faible à l'année type
    expect(retention(PEVELE, "ble_tendre")).toBeGreaterThanOrEqual(95);
    expect(retention(PEVELE, "betterave")).toBeGreaterThanOrEqual(80);
    expect(retention(PEVELE, "mais")).toBeGreaterThanOrEqual(85);
    expect(retention(PEVELE, "tournesol")).toBeGreaterThanOrEqual(85);
    expect(retention(PEVELE, "pois")).toBeGreaterThanOrEqual(85);
  });

  it("garde une perte nettement plus forte pour le maïs du Gers, surtout en année sèche", () => {
    expect(retention(GERS, "mais")).toBeLessThanOrEqual(retention(PEVELE, "mais") - 20);
    expect(retention(sec(GERS), "mais")).toBeLessThan(50);
    expect(retention(sec(PEVELE), "mais")).toBeLessThan(retention(PEVELE, "mais"));
  });

  it("borne le cycle du maïs à la durée FAO-56 (Tableau 11, 170 j) au lieu de toute la fenêtre avril-octobre", () => {
    // L'ancienne fenêtre du 1er avril au 31 octobre (214 j) donnait 563 mm d'ETc en Pévèle
    const wb = computeWaterBalance(PEVELE, plant("mais"))!;
    expect(wb.etc_mm).toBeLessThan(500);
    expect(wb.etc_mm).toBeGreaterThan(400);
  });

  it("donne à la pomme de terre la racine courte de FAO-56 (0,4-0,6 m) : plus sensible que la betterave", () => {
    expect(retention(PEVELE, "pomme_de_terre")).toBeLessThan(retention(PEVELE, "betterave"));
  });
});

describe("courbe de Kc FAO-56 (éq. 66)", () => {
  const kc = { ini: 0.3, mid: 1.2, end: 0.35 };
  const phases = [30, 40, 50, 50];
  it("tient les paliers et interpole développement et arrière-saison", () => {
    expect(kcDay(0, phases, kc)).toBe(0.3);
    expect(kcDay(50, phases, kc)).toBeCloseTo(0.75);
    expect(kcDay(100, phases, kc)).toBe(1.2);
    expect(kcDay(145, phases, kc)).toBeCloseTo(0.775);
    expect(kcDay(170, phases, kc)).toBeCloseTo(0.35);
  });
});
