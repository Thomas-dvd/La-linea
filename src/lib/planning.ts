import { CROPS } from "./engine/crops";
import type { ParcelContext } from "./engine/economics";
import { assessCrop } from "./engine/suitability";
import type { Campaign } from "./store";
import type { Parcel, SiteDiagnostic } from "./types";
import { effectiveDiagnostic } from "./soilAnalysis";

/** Construit le contexte d'optimisation d'une parcelle : adéquation + rendements mesurés. */
export function buildContext(p: Parcel, rawDiag: SiteDiagnostic, campaigns: Campaign[]): ParcelContext {
  const diag = effectiveDiagnostic(p, rawDiag);
  const measured: Record<string, number[]> = {};
  campaigns
    .filter((c) => c.parcelId === p.id && c.yieldTPerHa > 0)
    .forEach((c) => (measured[c.cropId] = [...(measured[c.cropId] ?? []), c.yieldTPerHa]));
  return {
    parcelId: p.id,
    name: p.name,
    areaHa: p.areaHa,
    irrigable: p.irrigable,
    previousCropId: p.currentCropId ?? p.previousCropId,
    currentCropId: p.currentCropId,
    lockedCropId: p.lockedCropId,
    suitability: Object.fromEntries(CROPS.map((c) => [c.id, assessCrop(c, diag, p.irrigable)])),
    measuredYields: Object.fromEntries(Object.entries(measured).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length])),
  };
}

/**
 * Contexte pour évaluer l'assolement ACTUEL : le précédent est le précédent réel de la parcelle.
 * (Pour planifier la campagne suivante, la culture actuelle devient le précédent.)
 */
export function buildBaselineContext(p: Parcel, diag: SiteDiagnostic, campaigns: Campaign[]): ParcelContext {
  return { ...buildContext(p, diag, campaigns), previousCropId: p.previousCropId, lockedCropId: undefined };
}

export function toCsv(rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    // Texte commençant par = + - @ : préfixé d'une apostrophe pour qu'un tableur ne l'exécute pas comme formule
    const s = typeof v === "number" ? v.toLocaleString("fr-FR", { maximumFractionDigits: 2, useGrouping: false }) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(esc).join(";")).join("\n");
}

export function download(name: string, content: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
