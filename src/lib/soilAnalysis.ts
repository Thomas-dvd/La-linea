import type { Parcel, SiteDiagnostic, SoilProfile } from "./types";
import { textureClass } from "../../Soildata/soil";

/** Diagnostic effectif : l'analyse de sol de l'exploitant remplace les estimations SoilGrids champ par champ. */
export function effectiveDiagnostic(parcel: Parcel, d: SiteDiagnostic): SiteDiagnostic {
  const a = parcel.soilAnalysis;
  if (!a) return d;
  const base: SoilProfile = d.soil ?? { ph: 7, clayPct: 20, sandPct: 40, siltPct: 40, socGkg: 10, nitrogenGkg: 1, bulkDensity: 1.4, textureClass: "", source: "" };
  const clay = a.clayPct ?? base.clayPct;
  const sand = a.sandPct ?? base.sandPct;
  const silt = a.siltPct ?? base.siltPct;
  return {
    ...d,
    soil: {
      ...base,
      ph: a.ph ?? base.ph,
      clayPct: clay,
      sandPct: sand,
      siltPct: silt,
      socGkg: a.organicMatterPct != null ? (a.organicMatterPct * 10) / 1.72 : base.socGkg,
      cec: a.cec ?? base.cec,
      textureClass: textureClass(clay, sand, silt),
      source: `Analyse de laboratoire${a.lab ? ` (${a.lab})` : ""} du ${new Date(a.date).toLocaleDateString("fr-FR")}${d.soil ? " — complétée par SoilGrids pour les valeurs non mesurées" : ""}`,
    },
  };
}
